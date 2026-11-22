// FigJam-style collaborative brainstorm board.
// Infinite canvas · stickies · text · shapes · sections · connectors · votes ·
// comment pins · live cursors & presence · turn ideas into department tasks.
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { DEPARTMENTS, deptById, PRIORITIES, SECTION_COLORS, STICKY_COLORS, type DeptId, type Priority } from '../../../shared/constants';
import type { Board as BoardData, BoardComment, BoardItem, BoardItemType, EventDetail } from '../../../shared/types';
import { UserPicker } from '../../components/pickers';
import { Avatar, AvatarStack, cssVar, Dialog, Field, Icon, IconButton, Spinner } from '../../components/ui';
import { api, errMsg } from '../../lib/api';
import { timeAgo } from '../../lib/format';
import { useBoard, useTasks, useUserMap } from '../../lib/queries';
import { joinBoard, onServerMessage, sendRealtime } from '../../lib/realtime';
import { useCurrentUser } from '../../lib/session';
import { toast } from '../../lib/toast';
import { BoardItemView, stickyBg } from './BoardItemView';
import { boundsOf, centerOf, clamp, containsPt, edgePoint, intersects, normRect, rectOf, type Pt, type Rect } from './geometry';
import { exportBoardPng } from './exportImage';
import './board.css';

type Tool = 'select' | 'hand' | 'sticky' | 'text' | 'shape' | 'section' | 'connector' | 'comment';
interface View {
  x: number;
  y: number;
  zoom: number;
}
type Gesture =
  | { kind: 'pan'; sx: number; sy: number; ox: number; oy: number }
  | { kind: 'move'; start: Pt; ids: number[]; orig: Map<number, Pt>; moved: boolean; clickedId: number; shift: boolean; wasSelected: boolean }
  | { kind: 'resize'; id: number; start: Pt; orig: Rect }
  | { kind: 'marquee'; start: Pt; base: Set<number> }
  | { kind: 'draw'; type: 'section' | 'shape'; start: Pt }
  | { kind: 'connect'; fromId: number };

const upsert = (list: BoardItem[], next: BoardItem[]) => {
  const map = new Map(list.map((i) => [i.id, i]));
  for (const n of next) map.set(n.id, n);
  return [...map.values()];
};
const firstLine = (s: string) => s.split('\n').map((l) => l.trim()).find(Boolean)?.slice(0, 190) ?? '';

const TEMPLATE = [
  { text: 'Event ideas', color: 'yellow' },
  { text: 'Themes', color: 'red' },
  { text: 'Potential sponsors', color: 'green' },
  { text: 'Talks, workshops & challenges', color: 'blue' },
  { text: 'Questions & risks', color: 'gray' },
  { text: 'Next steps → tasks', color: 'green' },
];

export function Board({ event }: { event: EventDetail }) {
  const eventId = event.id;
  const qc = useQueryClient();
  const navigate = useNavigate();
  const me = useCurrentUser();
  const users = useUserMap();
  const { data, isLoading } = useBoard(eventId);
  const { data: tasks = [] } = useTasks({ eventId });
  const taskMap = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);

  const vpRef = useRef<HTMLDivElement>(null);
  const [view, setViewState] = useState<View>({ x: 0, y: 0, zoom: 1 });
  const viewRef = useRef(view);
  const setView = useCallback((v: View) => {
    viewRef.current = v;
    setViewState(v);
  }, []);

  const [tool, setTool] = useState<Tool>('select');
  const [stickyColor, setStickyColor] = useState('yellow');
  const [shapeKind, setShapeKind] = useState('rect');
  const [selected, setSelectedState] = useState<Set<number>>(new Set());
  const selectedRef = useRef(selected);
  const setSelected = useCallback((s: Set<number>) => {
    selectedRef.current = s;
    setSelectedState(s);
  }, []);
  const [editing, setEditing] = useState<number | null>(null);
  const [overrides, setOverrides] = useState<Map<number, Partial<BoardItem>>>(new Map());
  const [remote, setRemote] = useState<Map<number, Pt>>(new Map());
  const [cursors, setCursors] = useState<Map<number, Pt & { t: number }>>(new Map());
  const [presence, setPresence] = useState<number[]>([]);
  const [marquee, setMarquee] = useState<Rect | null>(null);
  const [draft, setDraft] = useState<Rect | null>(null);
  const [connectLine, setConnectLine] = useState<{ from: number; to: Pt } | null>(null);
  const [openThread, setOpenThread] = useState<number | null>(null);
  const [newComment, setNewComment] = useState<Pt | null>(null);
  const [showResolved, setShowResolved] = useState(false);
  const [convert, setConvert] = useState<BoardItem[] | null>(null);
  const [space, setSpace] = useState(false);
  const [gestureKind, setGestureKind] = useState<Gesture['kind'] | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const lastCursor = useRef(0);
  const lastMove = useRef(0);
  const fitted = useRef(false);

  // ---------------------------------------------------------------- data
  const items = useMemo(() => {
    const base = data?.items ?? [];
    return base.map((i) => {
      const r = remote.get(i.id);
      const o = overrides.get(i.id);
      return r || o ? { ...i, ...r, ...o } : i;
    });
  }, [data, remote, overrides]);
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const comments = data?.comments ?? [];

  const setItems = useCallback(
    (fn: (l: BoardItem[]) => BoardItem[]) => qc.setQueryData<BoardData>(['board', eventId], (old) => (old ? { ...old, items: fn(old.items) } : old)),
    [qc, eventId],
  );

  // ---------------------------------------------------------------- realtime
  useEffect(() => {
    joinBoard(eventId);
    return () => joinBoard(null);
  }, [eventId]);

  useEffect(
    () =>
      onServerMessage((msg) => {
        if (!('eventId' in msg) || msg.eventId !== eventId) return;
        switch (msg.type) {
          case 'board:items':
            setItems((l) => upsert(l, msg.items));
            setRemote((r) => {
              if (!msg.items.some((i) => r.has(i.id))) return r;
              const n = new Map(r);
              msg.items.forEach((i) => n.delete(i.id));
              return n;
            });
            break;
          case 'board:deleted':
            setItems((l) => l.filter((i) => !msg.ids.includes(i.id)));
            setSelected(new Set([...selectedRef.current].filter((id) => !msg.ids.includes(id))));
            break;
          case 'board:comments':
            qc.invalidateQueries({ queryKey: ['board', eventId] });
            break;
          case 'board:moving':
            setRemote((r) => {
              const n = new Map(r);
              msg.moves.forEach((m) => n.set(m.id, { x: m.x, y: m.y }));
              return n;
            });
            break;
          case 'board:cursor':
            setCursors((c) => new Map(c).set(msg.userId, { x: msg.x, y: msg.y, t: Date.now() }));
            break;
          case 'board:presence':
            setPresence(msg.userIds);
            setCursors((c) => new Map([...c].filter(([id]) => msg.userIds.includes(id))));
            break;
        }
      }),
    [eventId, qc, setItems, setSelected],
  );

  useEffect(() => {
    const t = setInterval(() => setCursors((c) => (c.size ? new Map([...c].filter(([, v]) => Date.now() - v.t < 10_000)) : c)), 3000);
    return () => clearInterval(t);
  }, []);

  // ---------------------------------------------------------------- view helpers
  const toWorld = useCallback((cx: number, cy: number): Pt => {
    const r = vpRef.current!.getBoundingClientRect();
    const v = viewRef.current;
    return { x: (cx - r.left - v.x) / v.zoom, y: (cy - r.top - v.y) / v.zoom };
  }, []);

  const zoomAt = useCallback(
    (factor: number, sx: number, sy: number) => {
      const v = viewRef.current;
      const z = clamp(v.zoom * factor, 0.1, 4);
      setView({ zoom: z, x: sx - (sx - v.x) * (z / v.zoom), y: sy - (sy - v.y) * (z / v.zoom) });
    },
    [setView],
  );
  const zoomCenter = useCallback(
    (factor: number) => {
      const el = vpRef.current;
      if (el) zoomAt(factor, el.clientWidth / 2, el.clientHeight / 2);
    },
    [zoomAt],
  );

  const fit = useCallback(
    (list: BoardItem[] = itemsRef.current) => {
      const el = vpRef.current;
      if (!el) return;
      const W = el.clientWidth;
      const H = el.clientHeight;
      const b = boundsOf(list.filter((i) => i.type !== 'connector').map(rectOf));
      if (!b) return setView({ x: W / 2, y: H / 2, zoom: 1 });
      const zoom = clamp(Math.min((W - 120) / b.w, (H - 200) / b.h), 0.1, 1.2);
      setView({ zoom, x: W / 2 - (b.x + b.w / 2) * zoom, y: H / 2 - (b.y + b.h / 2) * zoom + 8 });
    },
    [setView],
  );

  useEffect(() => {
    if (!data || fitted.current) return;
    fitted.current = true;
    fit(data.items);
  }, [data, fit]);

  useEffect(() => {
    const el = vpRef.current;
    if (!el) return;
    const h = (e: WheelEvent) => {
      if ((e.target as HTMLElement).closest('.b-thread, textarea')) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top);
      else {
        const v = viewRef.current;
        setView({ ...v, x: v.x - (e.shiftKey ? e.deltaY : e.deltaX), y: v.y - (e.shiftKey ? 0 : e.deltaY) });
      }
    };
    el.addEventListener('wheel', h, { passive: false });
    return () => el.removeEventListener('wheel', h);
  }, [zoomAt, setView, isLoading]);

  // ---------------------------------------------------------------- undo / redo (your own actions)
  type Patch = { id: number } & Partial<BoardItem>;
  type Op = { kind: 'create'; items: BoardItem[] } | { kind: 'delete'; items: BoardItem[] } | { kind: 'patch'; before: Patch[]; after: Patch[] };
  const undoStack = useRef<Op[]>([]);
  const redoStack = useRef<Op[]>([]);
  const [, setHistoryTick] = useState(0);
  const record = useCallback((op: Op) => {
    undoStack.current.push(op);
    if (undoStack.current.length > 100) undoStack.current.shift();
    redoStack.current = [];
    setHistoryTick((t) => t + 1);
  }, []);
  // Re-created items get new ids from the server: update every pending step that points at them.
  const remap = (map: Map<number, number>) => {
    const m = (id: number | null) => (id && map.has(id) ? map.get(id)! : id);
    for (const stack of [undoStack.current, redoStack.current])
      for (const op of stack) {
        if (op.kind === 'patch') [...op.before, ...op.after].forEach((p) => (p.id = m(p.id)!));
        else op.items = op.items.map((i) => ({ ...i, id: m(i.id)!, fromId: m(i.fromId), toId: m(i.toId) }));
      }
  };
  const baseItems = () => qc.getQueryData<BoardData>(['board', eventId])?.items ?? [];

  // ---------------------------------------------------------------- mutations
  const createItems = useCallback(
    async (list: Partial<BoardItem>[], edit = false, rec = true) => {
      try {
        const created = await api.post<BoardItem[]>(`/events/${eventId}/board/items`, list);
        setItems((l) => upsert(l, created));
        if (created.length) {
          setSelected(new Set(created.filter((c) => c.type !== 'connector').map((c) => c.id)));
          if (edit) setEditing(created[0].id);
          if (rec) record({ kind: 'create', items: created });
        }
        return created;
      } catch (e) {
        toast(errMsg(e), undefined, 'error');
        return [];
      }
    },
    [eventId, setItems, setSelected, record],
  );

  const patchItems = useCallback(
    (patches: Patch[], rec = true) => {
      if (!patches.length) return;
      if (rec) {
        // "before" comes from saved data, not from the live drag preview.
        const base = qc.getQueryData<BoardData>(['board', eventId])?.items ?? [];
        const before = patches.map((p) => {
          const cur = base.find((i) => i.id === p.id) as Record<string, unknown> | undefined;
          return Object.fromEntries(Object.keys(p).map((k) => [k, k === 'id' ? p.id : cur?.[k]])) as Patch;
        });
        record({ kind: 'patch', before, after: patches.map((p) => ({ ...p })) });
      }
      setItems((l) =>
        l.map((i) => {
          const p = patches.find((x) => x.id === i.id);
          return p ? { ...i, ...p } : i;
        }),
      );
      api.patch('/board/items', patches).catch((e) => {
        toast(errMsg(e), undefined, 'error');
        qc.invalidateQueries({ queryKey: ['board', eventId] });
      });
    },
    [setItems, qc, eventId, record],
  );

  const deleteItems = useCallback(
    (ids: number[], rec = true) => {
      if (!ids.length) return;
      const gone = (i: BoardItem) => ids.includes(i.id) || (i.type === 'connector' && (ids.includes(i.fromId!) || ids.includes(i.toId!)));
      if (rec) record({ kind: 'delete', items: (qc.getQueryData<BoardData>(['board', eventId])?.items ?? []).filter(gone) });
      setItems((l) => l.filter((i) => !gone(i)));
      setSelected(new Set());
      setEditing(null);
      api.del('/board/items', { ids }).catch((e) => toast(errMsg(e), undefined, 'error'));
    },
    [setItems, setSelected, record, qc, eventId],
  );

  const recreate = async (list: BoardItem[]) => {
    const map = new Map<number, number>();
    const strip = ({ type, x, y, w, h, color, text, shape, z }: BoardItem) => ({ type, x, y, w, h, color, text, shape, z });
    const solid = list.filter((i) => i.type !== 'connector');
    const conns = list.filter((i) => i.type === 'connector');
    if (solid.length) (await createItems(solid.map(strip), false, false)).forEach((c, k) => map.set(solid[k].id, c.id));
    const live = new Set(baseItems().map((i) => i.id));
    const okConns = conns
      .map((c) => ({ src: c, from: map.get(c.fromId!) ?? c.fromId, to: map.get(c.toId!) ?? c.toId }))
      .filter((c) => c.from && c.to && live.has(c.from) && live.has(c.to));
    if (okConns.length) (await createItems(okConns.map((c) => ({ ...strip(c.src), fromId: c.from, toId: c.to })), false, false)).forEach((c, k) => map.set(okConns[k].src.id, c.id));
    return map;
  };

  const undo = async () => {
    const op = undoStack.current.pop();
    if (!op) return;
    setEditing(null);
    let map = new Map<number, number>();
    if (op.kind === 'create') deleteItems(op.items.map((i) => i.id), false);
    else if (op.kind === 'delete') map = await recreate(op.items);
    else patchItems(op.before, false);
    redoStack.current.push(op);
    remap(map);
    setHistoryTick((t) => t + 1);
  };
  const redo = async () => {
    const op = redoStack.current.pop();
    if (!op) return;
    let map = new Map<number, number>();
    if (op.kind === 'create') map = await recreate(op.items);
    else if (op.kind === 'delete') deleteItems(op.items.map((i) => i.id), false);
    else patchItems(op.after, false);
    undoStack.current.push(op);
    remap(map);
    setHistoryTick((t) => t + 1);
  };
  const history = useRef({ undo, redo });
  history.current = { undo, redo };

  const [exporting, setExporting] = useState(false);
  const exportImage = async () => {
    setExporting(true);
    try {
      const ok = await exportBoardPng(itemsRef.current, `${event.name.replace(/[^\w-]+/g, '-')}-brainstorm.png`);
      if (!ok) toast('The board is empty.');
    } catch (e) {
      toast(errMsg(e), undefined, 'error');
    } finally {
      setExporting(false);
    }
  };

  const vote = useCallback(
    (id: number) =>
      api
        .post<BoardItem>(`/board/items/${id}/vote`)
        .then((it) => setItems((l) => upsert(l, [it])))
        .catch((e) => toast(errMsg(e))),
    [setItems],
  );

  const commitText = useCallback((id: number, text: string) => patchItems([{ id, text }]), [patchItems]);
  const stopEditing = useCallback(() => setEditing(null), []);
  const openTask = useCallback((taskId: number) => navigate({ search: `?task=${taskId}` }), [navigate]);

  const topZ = () => Math.max(0, ...itemsRef.current.map((i) => i.z));

  const duplicate = useCallback(() => {
    const src = [...selectedRef.current].map((id) => itemsRef.current.find((i) => i.id === id)).filter((i): i is BoardItem => !!i && i.type !== 'connector');
    if (src.length) createItems(src.map(({ type, x, y, w, h, color, text, shape }) => ({ type, x: x + 32, y: y + 32, w, h, color, text, shape })));
  }, [createItems]);

  const addTemplate = async () => {
    const W = 760;
    const H = 560;
    const G = 80;
    const list: Partial<BoardItem>[] = [{ type: 'text', x: 0, y: -150, w: 1400, h: 60, text: `${event.name} — brainstorm`, color: 'gray' }];
    TEMPLATE.forEach((s, i) => list.push({ type: 'section', x: (i % 3) * (W + G), y: Math.floor(i / 3) * (H + G), w: W, h: H, text: s.text, color: s.color }));
    list.push({ type: 'sticky', x: 40, y: 80, w: 200, h: 200, color: 'yellow', text: 'Press S and click to add a sticky. Vote with 👍, then turn the best ones into tasks.' });
    const created = await createItems(list);
    setSelected(new Set());
    fit([...itemsRef.current, ...created]);
  };

  // ---------------------------------------------------------------- pointer gestures
  const withContents = (ids: number[]) => {
    const set = new Set(ids);
    for (const id of ids) {
      const s = byId.get(id);
      if (s?.type !== 'section') continue;
      for (const it of items) if (it.type !== 'section' && it.type !== 'connector' && containsPt(rectOf(s), centerOf(rectOf(it)))) set.add(it.id);
    }
    return [...set].filter((id) => byId.get(id)?.type !== 'connector');
  };

  const beginGesture = (g: Gesture) => {
    gesture.current = g;
    setGestureKind(g.kind);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as Element;
    if (target.closest('[data-ui], textarea, input, button, .b-thread')) return;
    vpRef.current?.focus({ preventScroll: true });
    setOpenThread(null);
    const p = toWorld(e.clientX, e.clientY);

    if (e.button === 1 || tool === 'hand' || space) {
      const v = viewRef.current;
      return beginGesture({ kind: 'pan', sx: e.clientX, sy: e.clientY, ox: v.x, oy: v.y });
    }
    if (e.button !== 0) return;

    const handle = target.closest('[data-handle]') as HTMLElement | null;
    if (handle) {
      const it = byId.get(Number(handle.dataset.handle));
      if (it) return beginGesture({ kind: 'resize', id: it.id, start: p, orig: rectOf(it) });
    }
    const el = target.closest('[data-item]') as HTMLElement | null;
    const hitId = el ? Number(el.dataset.item) : null;
    const hit = hitId ? byId.get(hitId) : undefined;

    switch (tool) {
      case 'sticky':
        setTool('select');
        createItems([{ type: 'sticky', x: p.x - 100, y: p.y - 100, w: 200, h: 200, color: stickyColor, text: '' }], true);
        return;
      case 'text':
        setTool('select');
        createItems([{ type: 'text', x: p.x, y: p.y - 20, w: 320, h: 40, text: '' }], true);
        return;
      case 'section':
      case 'shape':
        return beginGesture({ kind: 'draw', type: tool, start: p });
      case 'comment':
        setTool('select');
        setNewComment(p);
        return;
      case 'connector':
        if (hit && hit.type !== 'connector') {
          beginGesture({ kind: 'connect', fromId: hit.id });
          setConnectLine({ from: hit.id, to: p });
        }
        return;
    }

    // select tool
    if (hit) {
      if (editing && editing !== hit.id) setEditing(null);
      const wasSelected = selectedRef.current.has(hit.id);
      let next = new Set(selectedRef.current);
      if (e.shiftKey) wasSelected ? next.delete(hit.id) : next.add(hit.id);
      else if (!wasSelected) next = new Set([hit.id]);
      setSelected(next);
      if (hit.type === 'connector') return;
      const ids = withContents([...next].filter((id) => byId.get(id)?.type !== 'connector'));
      const orig = new Map(ids.map((id) => [id, { x: byId.get(id)!.x, y: byId.get(id)!.y }]));
      beginGesture({ kind: 'move', start: p, ids, orig, moved: false, clickedId: hit.id, shift: e.shiftKey, wasSelected });
    } else {
      setEditing(null);
      const base = e.shiftKey ? new Set(selectedRef.current) : new Set<number>();
      if (!e.shiftKey) setSelected(new Set());
      beginGesture({ kind: 'marquee', start: p, base });
    }
  };

  // Moves and releases are tracked on window so a drag keeps working outside
  // the canvas, without pointer capture (which would retarget dblclick events).
  type PointerLike = { clientX: number; clientY: number };
  const onPointerMove = (e: PointerLike) => {
    const vp = vpRef.current;
    if (!vp) return;
    const p = toWorld(e.clientX, e.clientY);
    const now = performance.now();
    const r = vp.getBoundingClientRect();
    const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    if (inside && now - lastCursor.current > 50) {
      lastCursor.current = now;
      sendRealtime({ type: 'board:cursor', x: Math.round(p.x), y: Math.round(p.y) });
    }
    const g = gesture.current;
    if (!g) return;
    switch (g.kind) {
      case 'pan':
        setView({ ...viewRef.current, x: g.ox + e.clientX - g.sx, y: g.oy + e.clientY - g.sy });
        break;
      case 'move': {
        const dx = p.x - g.start.x;
        const dy = p.y - g.start.y;
        if (!g.moved && Math.hypot(dx, dy) * viewRef.current.zoom < 3) return;
        g.moved = true;
        const next = new Map(overrides);
        const moves: { id: number; x: number; y: number }[] = [];
        for (const id of g.ids) {
          const o = g.orig.get(id)!;
          const pos = { x: Math.round(o.x + dx), y: Math.round(o.y + dy) };
          next.set(id, pos);
          moves.push({ id, ...pos });
        }
        setOverrides(next);
        if (now - lastMove.current > 50) {
          lastMove.current = now;
          sendRealtime({ type: 'board:moving', moves });
        }
        break;
      }
      case 'resize': {
        const it = byId.get(g.id);
        if (!it) return;
        const min = it.type === 'text' ? 60 : it.type === 'section' ? 200 : 80;
        let w = Math.max(min, Math.round(g.orig.w + p.x - g.start.x));
        let h = Math.max(it.type === 'text' ? 20 : min, Math.round(g.orig.h + p.y - g.start.y));
        if (it.type === 'sticky') h = w = Math.max(w, h);
        setOverrides(new Map(overrides).set(g.id, { w, h }));
        break;
      }
      case 'marquee': {
        const r = normRect(g.start, p);
        setMarquee(r);
        const hits = items.filter((i) => i.type !== 'connector' && intersects(r, rectOf(i))).map((i) => i.id);
        setSelected(new Set([...g.base, ...hits]));
        break;
      }
      case 'draw':
        setDraft(normRect(g.start, p));
        break;
      case 'connect':
        setConnectLine({ from: g.fromId, to: p });
        break;
    }
  };

  const onPointerUp = (e: PointerLike) => {
    const g = gesture.current;
    gesture.current = null;
    setGestureKind(null);
    if (!g) return;
    const p = toWorld(e.clientX, e.clientY);
    switch (g.kind) {
      case 'move':
        if (g.moved) {
          const patches = g.ids.map((id) => ({ id, ...(overrides.get(id) as Pt) })).filter((x) => x.x !== undefined);
          patchItems(patches);
          setOverrides(new Map());
        } else if (!g.shift && g.wasSelected && selectedRef.current.size > 1) {
          setSelected(new Set([g.clickedId]));
        }
        break;
      case 'resize': {
        const o = overrides.get(g.id);
        if (o) patchItems([{ id: g.id, w: o.w!, h: o.h! }]);
        setOverrides(new Map());
        break;
      }
      case 'marquee':
        setMarquee(null);
        break;
      case 'draw': {
        setDraft(null);
        setTool('select');
        let r = normRect(g.start, p);
        if (r.w < 20 || r.h < 20) r = g.type === 'section' ? { x: p.x - 300, y: p.y - 200, w: 600, h: 400 } : { x: p.x - 90, y: p.y - 60, w: 180, h: 120 };
        if (g.type === 'section') createItems([{ type: 'section', ...r, color: 'gray', text: 'Section' }], true);
        else createItems([{ type: 'shape', ...r, color: 'blue', shape: shapeKind, text: '' }], true);
        break;
      }
      case 'connect': {
        setConnectLine(null);
        const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-item]') as HTMLElement | null;
        const toId = el ? Number(el.dataset.item) : null;
        const to = toId ? byId.get(toId) : undefined;
        if (to && to.id !== g.fromId && to.type !== 'connector') {
          createItems([{ type: 'connector', x: 0, y: 0, w: 1, h: 1, fromId: g.fromId, toId: to.id, color: 'gray' }]).then(() => setSelected(new Set()));
        }
        break;
      }
    }
  };

  const handlers = useRef({ move: onPointerMove, up: onPointerUp });
  handlers.current = { move: onPointerMove, up: onPointerUp };
  useEffect(() => {
    const mv = (e: PointerEvent) => handlers.current.move(e);
    const up = (e: PointerEvent) => handlers.current.up(e);
    window.addEventListener('pointermove', mv);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', mv);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, []);

  const onDoubleClick = (e: React.MouseEvent) => {
    const el = (e.target as Element).closest('[data-item]') as HTMLElement | null;
    if (!el) {
      if ((e.target as Element).closest('[data-ui]')) return;
      const p = toWorld(e.clientX, e.clientY);
      createItems([{ type: 'sticky', x: p.x - 100, y: p.y - 100, w: 200, h: 200, color: stickyColor, text: '' }], true);
      return;
    }
    const it = byId.get(Number(el.dataset.item));
    if (it && it.type !== 'connector') {
      setSelected(new Set([it.id]));
      setEditing(it.id);
    }
  };

  // ---------------------------------------------------------------- keyboard
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const t = e.target;
      if ((t instanceof Element && t.closest('input, textarea, select, [contenteditable="true"]')) || document.querySelector('.scrim, .sheet')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        setSpace(true);
        return;
      }
      const k = e.key.toLowerCase();
      if (e.ctrlKey || e.metaKey) {
        if (k === 'z') {
          e.preventDefault();
          void (e.shiftKey ? history.current.redo() : history.current.undo());
        } else if (k === 'y') {
          e.preventDefault();
          void history.current.redo();
        } else if (k === 'a') {
          e.preventDefault();
          setSelected(new Set(itemsRef.current.filter((i) => i.type !== 'connector').map((i) => i.id)));
        } else if (k === 'd') {
          e.preventDefault();
          duplicate();
        } else if (k === '=' || k === '+') {
          e.preventDefault();
          zoomCenter(1.25);
        } else if (k === '-') {
          e.preventDefault();
          zoomCenter(0.8);
        }
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') return deleteItems([...selectedRef.current]);
      if (e.key === 'Escape') {
        setSelected(new Set());
        setTool('select');
        setNewComment(null);
        setOpenThread(null);
        return;
      }
      if (e.shiftKey && e.code === 'Digit1') return fit();
      if (e.shiftKey && e.code === 'Digit0') return setView({ ...viewRef.current, zoom: 1 });
      if (e.key === 'Enter' && selectedRef.current.size === 1) {
        e.preventDefault();
        return setEditing([...selectedRef.current][0]);
      }
      const arrows: Record<string, Pt> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } };
      if (arrows[e.key] && selectedRef.current.size) {
        e.preventDefault();
        const d = e.shiftKey ? 20 : 2;
        patchItems(
          itemsRef.current
            .filter((i) => selectedRef.current.has(i.id) && i.type !== 'connector')
            .map((i) => ({ id: i.id, x: i.x + arrows[e.key].x * d, y: i.y + arrows[e.key].y * d })),
        );
        return;
      }
      const map: Record<string, Tool> = { v: 'select', h: 'hand', s: e.shiftKey ? 'section' : 'sticky', t: 'text', r: 'shape', o: 'shape', x: 'connector', l: 'connector', c: 'comment' };
      if (map[k]) {
        if (k === 'o') setShapeKind('ellipse');
        if (k === 'r') setShapeKind('rect');
        setTool(map[k]);
      }
    };
    const up = (e: KeyboardEvent) => e.code === 'Space' && setSpace(false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [deleteItems, duplicate, fit, patchItems, setSelected, setView, zoomCenter]);

  // ---------------------------------------------------------------- derived render data
  const sel = items.filter((i) => selected.has(i.id));
  const selBounds = boundsOf(sel.filter((i) => i.type !== 'connector').map(rectOf));
  const toScreen = (p: Pt) => ({ x: p.x * view.zoom + view.x, y: p.y * view.zoom + view.y });
  const grid = 24 * view.zoom < 10 ? 96 * view.zoom : 24 * view.zoom;
  const dot = Math.max(0.8, Math.min(1.6, view.zoom * 1.2));
  const roots = comments.filter((c) => !c.parentId && (showResolved || !c.resolved));
  const repliesOf = (id: number) => comments.filter((c) => c.parentId === id);
  const nonConnectors = items.filter((i) => i.type !== 'connector');
  const connectors = items.filter((i) => i.type === 'connector');
  const online = presence.map((id) => users.get(id)).filter((u): u is NonNullable<typeof u> => !!u);

  const boardCls = [
    'board',
    space || tool === 'hand' ? 'tool-hand' : '',
    gestureKind === 'pan' ? 'panning' : '',
    ['sticky', 'text', 'shape', 'section', 'connector'].includes(tool) ? 'tool-create' : '',
    tool === 'comment' ? 'tool-comment' : '',
  ].join(' ');

  if (isLoading) return <Spinner center />;

  return (
    <div style={{ position: 'relative', flex: 1, display: 'flex', minHeight: 0 }}>
      <div
        ref={vpRef}
        className={boardCls}
        tabIndex={0}
        style={{
          backgroundImage: `radial-gradient(circle, var(--board-dot) ${dot}px, transparent ${dot + 0.6}px)`,
          backgroundSize: `${grid}px ${grid}px`,
          backgroundPosition: `${view.x}px ${view.y}px`,
        }}
        onPointerDown={onPointerDown}
        onDoubleClick={onDoubleClick}
      >
        <div className="board-world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`, ...cssVar('--z', String(view.zoom)) }}>
          {nonConnectors.map((it) => (
            <BoardItemView
              key={it.id}
              item={it}
              selected={selected.has(it.id)}
              editing={editing === it.id}
              remoteMoving={remote.has(it.id)}
              author={it.type === 'sticky' && it.authorId ? users.get(it.authorId) : undefined}
              meId={me.id}
              task={it.taskId ? taskMap.get(it.taskId) : undefined}
              showHandle={selected.size === 1 && selected.has(it.id) && editing !== it.id}
              onCommitText={commitText}
              onStopEditing={stopEditing}
              onVote={vote}
              onOpenTask={openTask}
            />
          ))}
          <svg className="b-connectors" style={{ zIndex: 0 }}>
            <defs>
              <marker id="b-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--text-2)" />
              </marker>
              <marker id="b-arrow-sel" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" fill="#0D99FF" />
              </marker>
            </defs>
            {connectors.map((c) => {
              const a = c.fromId ? byId.get(c.fromId) : undefined;
              const b = c.toId ? byId.get(c.toId) : undefined;
              if (!a || !b) return null;
              const ra = rectOf(a);
              const rb = rectOf(b);
              const p1 = edgePoint(ra, centerOf(rb));
              const p2 = edgePoint(rb, centerOf(ra));
              const on = selected.has(c.id);
              const d = `M ${p1.x} ${p1.y} L ${p2.x} ${p2.y}`;
              return (
                <g key={c.id}>
                  <path d={d} stroke={on ? '#0D99FF' : 'var(--text-2)'} strokeWidth={2.5} fill="none" markerEnd={`url(#b-arrow${on ? '-sel' : ''})`} />
                  <path d={d} className="hit" data-item={c.id} stroke="transparent" strokeWidth={16} fill="none" />
                </g>
              );
            })}
            {connectLine &&
              (() => {
                const a = byId.get(connectLine.from);
                if (!a) return null;
                const p1 = edgePoint(rectOf(a), connectLine.to);
                return <path d={`M ${p1.x} ${p1.y} L ${connectLine.to.x} ${connectLine.to.y}`} stroke="#0D99FF" strokeWidth={2.5} strokeDasharray="6 4" fill="none" markerEnd="url(#b-arrow-sel)" />;
              })()}
          </svg>
          {draft && (
            <div
              className="b-item"
              style={{
                left: draft.x,
                top: draft.y,
                width: draft.w,
                height: draft.h,
                border: `${2 / view.zoom}px dashed #0D99FF`,
                borderRadius: tool === 'shape' && shapeKind === 'ellipse' ? '50%' : 10,
                zIndex: 99999,
              }}
            />
          )}
        </div>

        {/* screen-space overlays */}
        {marquee &&
          (() => {
            const s = toScreen(marquee);
            return <div className="b-marquee" style={{ left: s.x, top: s.y, width: marquee.w * view.zoom, height: marquee.h * view.zoom }} />;
          })()}

        {[...cursors].map(([uid, c]) => {
          const u = users.get(uid);
          if (!u || uid === me.id) return null;
          const s = toScreen(c);
          return (
            <div key={uid} className="b-cursor" style={{ left: s.x, top: s.y }}>
              <svg width="18" height="20" viewBox="0 0 18 20">
                <path d="M1 1 L1 16 L5.5 12 L8.5 19 L11 18 L8 11 L14 11 Z" fill={u.color} stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" />
              </svg>
              <span className="name" style={{ background: u.color }}>
                {u.name.split(' ')[0]}
              </span>
            </div>
          );
        })}

        {roots.map((c) => {
          const s = toScreen(c);
          const author = users.get(c.userId);
          const n = repliesOf(c.id).length;
          return (
            <div
              key={c.id}
              data-ui
              className={`b-pin ${openThread === c.id ? 'open' : ''} ${c.resolved ? 'resolved' : ''}`}
              style={{ left: s.x, top: s.y }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => {
                setNewComment(null);
                setOpenThread(openThread === c.id ? null : c.id);
              }}
              title={`${author?.name ?? ''}: ${c.body}`}
            >
              <Avatar user={author} size={26} />
              {n > 0 && <span className="count">{n + 1}</span>}
            </div>
          );
        })}

        {openThread &&
          (() => {
            const root = comments.find((c) => c.id === openThread);
            if (!root) return null;
            const s = toScreen(root);
            return <Thread root={root} replies={repliesOf(root.id)} eventId={eventId} pos={{ x: s.x + 44, y: s.y - 36 }} onClose={() => setOpenThread(null)} />;
          })()}

        {newComment &&
          (() => {
            const s = toScreen(newComment);
            return (
              <NewCommentBox
                eventId={eventId}
                at={newComment}
                pos={{ x: s.x + 12, y: s.y - 12 }}
                onClose={() => setNewComment(null)}
                onPosted={(c) => {
                  setNewComment(null);
                  setOpenThread(c.id);
                }}
              />
            );
          })()}

        {selBounds && !editing && !gestureKind && sel.length > 0 && (
          <ContextToolbar
            items={sel}
            all={items}
            pos={{ x: toScreen(selBounds).x + (selBounds.w * view.zoom) / 2, y: toScreen(selBounds).y - 14 }}
            meId={me.id}
            onColor={(color) => patchItems(sel.filter((i) => i.type !== 'connector' && i.type !== 'text').map((i) => ({ id: i.id, color })))}
            onShape={(shape) => patchItems(sel.filter((i) => i.type === 'shape').map((i) => ({ id: i.id, shape })))}
            onVote={() => sel.filter((i) => i.type === 'sticky' || i.type === 'shape').forEach((i) => vote(i.id))}
            onConvert={(list) => setConvert(list)}
            onDuplicate={duplicate}
            onFront={() => patchItems(sel.filter((i) => i.type !== 'section').map((i, k) => ({ id: i.id, z: topZ() + 1 + k })))}
            onDelete={() => deleteItems(sel.map((i) => i.id))}
            onEdit={() => sel.length === 1 && setEditing(sel[0].id)}
          />
        )}
        {connectors.length > 0 && sel.length === 1 && sel[0].type === 'connector' && (
          <div className="b-ctx" data-ui style={{ left: '50%', top: 72, transform: 'translateX(-50%)' }} onPointerDown={(e) => e.stopPropagation()}>
            <button onClick={() => deleteItems([sel[0].id])}>
              <Icon name="delete" />
              Delete connector
            </button>
          </div>
        )}

        {!isLoading && items.length === 0 && (
          <div className="b-empty card" data-ui onPointerDown={(e) => e.stopPropagation()}>
            <Icon name="lightbulb" fill size={40} style={{ color: 'var(--g-yellow)' }} />
            <h2 style={{ margin: '8px 0' }}>Start the brainstorm</h2>
            <p className="muted" style={{ marginBottom: 16 }}>
              Everyone in the workspace can add ideas here at the same time. Vote on the best ones, then turn them into tasks for each department.
            </p>
            <div className="row" style={{ justifyContent: 'center' }}>
              <button className="btn" onClick={addTemplate}>
                <Icon name="dashboard_customize" />
                Use the brainstorm template
              </button>
              <button className="btn text" onClick={() => setTool('sticky')}>
                Blank board
              </button>
            </div>
          </div>
        )}
      </div>

      {/* top bar */}
      <div className="b-topbar">
        <div className="b-panel">
          <Icon name="lightbulb" fill style={{ color: 'var(--g-yellow)' }} />
          <span className="strong">Brainstorm</span>
          <span className="faint small hide-sm">· {nonConnectors.filter((i) => i.type === 'sticky').length} stickies · {roots.length} comments</span>
        </div>
        <span className="grow" />
        <div className="b-panel">
          <label className="row small muted" style={{ cursor: 'pointer' }}>
            <input type="checkbox" className="check" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} />
            <span className="hide-sm">Resolved comments</span>
          </label>
        </div>
        <div className="b-panel" title={online.map((u) => u.name).join(', ')}>
          {online.length ? <AvatarStack users={online} size={26} /> : <Avatar user={me} size={26} />}
          <span className="small muted hide-sm">{Math.max(1, online.length)} here</span>
        </div>
      </div>

      {/* main toolbar */}
      <Toolbar tool={tool} setTool={setTool} stickyColor={stickyColor} setStickyColor={setStickyColor} shapeKind={shapeKind} setShapeKind={setShapeKind} />

      {/* zoom */}
      <div className="b-panel b-zoom" style={{ padding: 4, gap: 0 }}>
        <IconButton icon="undo" label="Undo (Ctrl Z)" size="sm" disabled={!undoStack.current.length} onClick={() => void undo()} />
        <IconButton icon="redo" label="Redo (Ctrl Shift Z)" size="sm" disabled={!redoStack.current.length} onClick={() => void redo()} />
        <IconButton icon="download" label="Download the board as an image" size="sm" disabled={exporting} onClick={() => void exportImage()} />
        <span className="b-tool-sep" style={{ height: 20, margin: '0 2px' }} />
        <IconButton icon="remove" label="Zoom out (Ctrl -)" size="sm" onClick={() => zoomCenter(0.8)} />
        <button className="zv" onClick={() => setView({ ...view, zoom: 1 })} title="Reset to 100% (Shift 0)">
          {Math.round(view.zoom * 100)}%
        </button>
        <IconButton icon="add" label="Zoom in (Ctrl +)" size="sm" onClick={() => zoomCenter(1.25)} />
        <IconButton icon="fit_screen" label="Zoom to fit (Shift 1)" size="sm" onClick={() => fit()} />
      </div>

      {convert && <ConvertDialog items={convert} onClose={() => setConvert(null)} onDone={() => setConvert(null)} />}
    </div>
  );
}

// ---------------------------------------------------------------- toolbar
function Toolbar({
  tool,
  setTool,
  stickyColor,
  setStickyColor,
  shapeKind,
  setShapeKind,
}: {
  tool: Tool;
  setTool: (t: Tool) => void;
  stickyColor: string;
  setStickyColor: (c: string) => void;
  shapeKind: string;
  setShapeKind: (s: string) => void;
}) {
  const T = ({ id, icon, label, k }: { id: Tool; icon: React.ReactNode; label: string; k: string }) => (
    <button className={`b-tool ${tool === id ? 'on' : ''}`} onClick={() => setTool(id)} title={`${label} (${k})`} aria-label={label}>
      {typeof icon === 'string' ? <Icon name={icon} /> : icon}
      <span className="kbd-hint">{k}</span>
    </button>
  );
  return (
    <>
      {(tool === 'sticky' || tool === 'shape') && (
        <div className="b-toolbar" style={{ bottom: 78, padding: 6 }} data-ui>
          {tool === 'sticky' &&
            STICKY_COLORS.map((c) => (
              <button key={c.id} className={`b-tool ${stickyColor === c.id ? 'on' : ''}`} style={{ width: 36, height: 36 }} onClick={() => setStickyColor(c.id)} title={c.label}>
                <span className="mini-sticky" style={{ background: c.bg, width: 20, height: 20 }} />
              </button>
            ))}
          {tool === 'shape' &&
            [
              ['rect', 'crop_square', 'Rectangle'],
              ['ellipse', 'circle', 'Ellipse'],
              ['diamond', 'change_history', 'Diamond'],
            ].map(([id, icon, label]) => (
              <button key={id} className={`b-tool ${shapeKind === id ? 'on' : ''}`} style={{ width: 36, height: 36 }} onClick={() => setShapeKind(id)} title={label}>
                <Icon name={id === 'diamond' ? 'diamond' : icon} />
              </button>
            ))}
        </div>
      )}
      <div className="b-toolbar" data-ui>
        <T id="select" icon="arrow_selector_tool" label="Move" k="V" />
        <T id="hand" icon="pan_tool" label="Hand (or hold Space)" k="H" />
        <span className="b-tool-sep" />
        <T id="sticky" icon={<span className="mini-sticky" style={{ background: stickyBg(stickyColor) }} />} label="Sticky note" k="S" />
        <T id="text" icon="text_fields" label="Text" k="T" />
        <T id="shape" icon={shapeKind === 'ellipse' ? 'circle' : shapeKind === 'diamond' ? 'diamond' : 'crop_square'} label="Shape" k="R" />
        <T id="section" icon="crop_free" label="Section" k="⇧S" />
        <T id="connector" icon="arrow_right_alt" label="Connector — drag from one item to another" k="X" />
        <span className="b-tool-sep" />
        <T id="comment" icon="add_comment" label="Comment" k="C" />
      </div>
    </>
  );
}

// ---------------------------------------------------------------- selection toolbar
function ContextToolbar({
  items,
  all,
  pos,
  meId,
  onColor,
  onShape,
  onVote,
  onConvert,
  onDuplicate,
  onFront,
  onDelete,
  onEdit,
}: {
  items: BoardItem[];
  all: BoardItem[];
  pos: Pt;
  meId: number;
  onColor: (c: string) => void;
  onShape: (s: string) => void;
  onVote: () => void;
  onConvert: (list: BoardItem[]) => void;
  onDuplicate: () => void;
  onFront: () => void;
  onDelete: () => void;
  onEdit: () => void;
}) {
  const types = new Set<BoardItemType>(items.map((i) => i.type));
  const onlySections = types.size === 1 && types.has('section');
  const ideaTypes = items.filter((i) => i.type === 'sticky' || i.type === 'shape' || i.type === 'text');
  const convertible = ideaTypes.filter((i) => !i.taskId && i.text.trim());
  const inSection =
    onlySections && items.length === 1
      ? all.filter((i) => i.type === 'sticky' && !i.taskId && i.text.trim() && containsPt(rectOf(items[0]), centerOf(rectOf(i))))
      : [];
  const colorable = items.filter((i) => i.type !== 'connector' && i.type !== 'text');
  const current = colorable[0]?.color;
  const voted = ideaTypes.length > 0 && ideaTypes.every((i) => i.votes.includes(meId));
  return (
    <div className="b-ctx" data-ui style={{ left: pos.x, top: Math.max(56, pos.y) }} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      {colorable.length > 0 &&
        (onlySections ? SECTION_COLORS.map((c) => ({ id: c.id, bg: c.border })) : STICKY_COLORS.slice(0, 7)).map((c) => (
          <button key={c.id} className={`swatch-dot ${current === c.id ? 'on' : ''}`} style={{ background: c.bg }} onClick={() => onColor(c.id)} title={c.id} />
        ))}
      {colorable.length > 0 && <span className="sep" />}
      {items.length === 1 && items[0].type === 'shape' && (
        <>
          {['rect', 'ellipse', 'diamond'].map((s) => (
            <button key={s} className={items[0].shape === s ? 'on' : ''} onClick={() => onShape(s)} title={s}>
              <Icon name={s === 'rect' ? 'crop_square' : s === 'ellipse' ? 'circle' : 'diamond'} />
            </button>
          ))}
          <span className="sep" />
        </>
      )}
      {items.length === 1 && items[0].type !== 'connector' && (
        <button onClick={onEdit} title="Edit text (Enter)">
          <Icon name="edit" />
        </button>
      )}
      {ideaTypes.some((i) => i.type !== 'text') && (
        <button className={voted ? 'on' : ''} onClick={onVote} title="Vote">
          <Icon name="thumb_up" fill={voted} />
          {items.length === 1 && ideaTypes[0]?.votes.length ? ideaTypes[0].votes.length : ''}
        </button>
      )}
      {convertible.length > 0 && (
        <button onClick={() => onConvert(convertible)} title="Turn into department tasks">
          <Icon name="add_task" />
          {convertible.length > 1 ? `Make ${convertible.length} tasks` : 'Make task'}
        </button>
      )}
      {inSection.length > 0 && (
        <button onClick={() => onConvert(inSection)} title="Turn every sticky in this section into a task">
          <Icon name="add_task" />
          Make tasks ({inSection.length})
        </button>
      )}
      <span className="sep" />
      <button onClick={onDuplicate} title="Duplicate (Ctrl D)">
        <Icon name="content_copy" />
      </button>
      {!onlySections && (
        <button onClick={onFront} title="Bring to front">
          <Icon name="flip_to_front" />
        </button>
      )}
      <button onClick={onDelete} title="Delete (Del)">
        <Icon name="delete" />
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- comments
function Thread({ root, replies, eventId, pos, onClose }: { root: BoardComment; replies: BoardComment[]; eventId: number; pos: Pt; onClose: () => void }) {
  const qc = useQueryClient();
  const users = useUserMap();
  const me = useCurrentUser();
  const [body, setBody] = useState('');
  const refresh = () => qc.invalidateQueries({ queryKey: ['board', eventId] });
  const reply = async () => {
    if (!body.trim()) return;
    try {
      await api.post(`/events/${eventId}/board/comments`, { body, parentId: root.id, x: root.x, y: root.y });
      setBody('');
      refresh();
    } catch (e) {
      toast(errMsg(e));
    }
  };
  const resolve = async () => {
    await api.patch(`/board/comments/${root.id}`, { resolved: !root.resolved });
    refresh();
    if (!root.resolved) onClose();
  };
  const remove = async () => {
    await api.del(`/board/comments/${root.id}`);
    refresh();
    onClose();
  };
  return (
    <div className="b-thread" data-ui style={{ left: pos.x, top: pos.y }} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <div className="head">
        <span className="strong grow">Comment</span>
        <IconButton icon={root.resolved ? 'unpublished' : 'check_circle'} label={root.resolved ? 'Reopen' : 'Resolve'} size="sm" onClick={resolve} />
        {(root.userId === me.id || me.role !== 'member') && <IconButton icon="delete" label="Delete thread" size="sm" onClick={remove} />}
        <IconButton icon="close" label="Close" size="sm" onClick={onClose} />
      </div>
      <div className="msgs">
        {[root, ...replies].map((c) => {
          const u = users.get(c.userId);
          return (
            <div key={c.id} className="comment">
              <Avatar user={u} size={26} />
              <div className="bubble">
                <div className="row small">
                  <strong>{u?.name}</strong>
                  <span className="faint">{timeAgo(c.createdAt)}</span>
                </div>
                <p>{c.body}</p>
              </div>
            </div>
          );
        })}
      </div>
      <div className="compose">
        <textarea
          className="textarea"
          style={{ minHeight: 40, height: 40 }}
          placeholder="Reply"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              reply();
            }
          }}
        />
        <IconButton icon="send" label="Reply" onClick={reply} disabled={!body.trim()} />
      </div>
    </div>
  );
}

function NewCommentBox({ eventId, at, pos, onClose, onPosted }: { eventId: number; at: Pt; pos: Pt; onClose: () => void; onPosted: (c: BoardComment) => void }) {
  const qc = useQueryClient();
  const me = useCurrentUser();
  const [body, setBody] = useState('');
  const post = async () => {
    if (!body.trim()) return;
    try {
      const c = await api.post<BoardComment>(`/events/${eventId}/board/comments`, { body, x: at.x, y: at.y });
      await qc.invalidateQueries({ queryKey: ['board', eventId] });
      onPosted(c);
    } catch (e) {
      toast(errMsg(e));
    }
  };
  return (
    <>
      <div className="b-pin open" style={{ left: pos.x - 12, top: pos.y + 12 }} data-ui>
        <Avatar user={me} size={26} />
      </div>
      <div className="b-thread" data-ui style={{ left: pos.x + 32, top: pos.y - 24 }} onPointerDown={(e) => e.stopPropagation()}>
        <div className="compose" style={{ borderTop: 'none' }}>
          <textarea
            className="textarea"
            autoFocus
            style={{ minHeight: 56 }}
            placeholder="Add a comment"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                post();
              }
              if (e.key === 'Escape') onClose();
            }}
          />
          <div className="col" style={{ gap: 4 }}>
            <IconButton icon="send" label="Post" onClick={post} disabled={!body.trim()} />
            <IconButton icon="close" label="Cancel" size="sm" onClick={onClose} />
          </div>
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- stickies -> tasks
function ConvertDialog({ items, onClose, onDone }: { items: BoardItem[]; onClose: () => void; onDone: () => void }) {
  const qc = useQueryClient();
  const me = useCurrentUser();
  const [dept, setDept] = useState<DeptId>(me.department ?? 'design');
  const [title, setTitle] = useState(firstLine(items[0]?.text ?? ''));
  const [assigneeId, setAssignee] = useState<number | null>(null);
  const [dueDate, setDue] = useState('');
  const [priority, setPriority] = useState<Priority>('medium');
  const [busy, setBusy] = useState(false);
  const single = items.length === 1;

  const submit = async () => {
    setBusy(true);
    let n = 0;
    for (const it of items) {
      try {
        await api.post(`/board/items/${it.id}/convert`, {
          department: dept,
          title: single ? title.trim() || 'Idea from the brainstorm' : firstLine(it.text) || 'Idea from the brainstorm',
          assigneeId,
          dueDate: dueDate || null,
          priority,
        });
        n++;
      } catch (e) {
        toast(errMsg(e));
      }
    }
    setBusy(false);
    qc.invalidateQueries({ queryKey: ['tasks'] });
    qc.invalidateQueries({ queryKey: ['events'] });
    toast(`${n} task${n > 1 ? 's' : ''} sent to ${deptById(dept)?.name}`);
    onDone();
  };

  return (
    <Dialog
      title={single ? 'Turn this idea into a task' : `Turn ${items.length} ideas into tasks`}
      icon="add_task"
      onClose={onClose}
      onSubmit={submit}
      actions={
        <>
          <button type="button" className="btn text" onClick={onClose}>
            Cancel
          </button>
          <button className="btn" disabled={busy}>
            {busy ? 'Creating…' : `Send to ${deptById(dept)?.name}`}
          </button>
        </>
      }
    >
      <div className="field">
        <span className="field-label">Which department?</span>
        <div className="row wrap" style={{ gap: 6 }}>
          {DEPARTMENTS.map((d) => (
            <button type="button" key={d.id} className={`chip ${dept === d.id ? 'selected' : ''}`} onClick={() => setDept(d.id)}>
              <span className="dot-c" style={cssVar('--c', d.color)} />
              {d.name}
            </button>
          ))}
        </div>
      </div>
      {single ? (
        <Field label="Task title">
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
      ) : (
        <div className="card flat tight col" style={{ gap: 4, maxHeight: 160, overflow: 'auto' }}>
          {items.map((i) => (
            <span key={i.id} className="row small">
              <span className="mini-sticky" style={{ width: 12, height: 12, background: stickyBg(i.color), borderRadius: 2, flexShrink: 0 }} />
              <span className="ellipsis">{firstLine(i.text)}</span>
            </span>
          ))}
        </div>
      )}
      <div className="form-grid">
        <Field label="Assignee">
          <div>
            <UserPicker value={assigneeId} dept={dept} onChange={setAssignee} placeholder="Let the manager assign" />
          </div>
        </Field>
        <Field label="Due date">
          <input type="date" className="input" value={dueDate} onChange={(e) => setDue(e.target.value)} />
        </Field>
        <Field label="Priority">
          <select className="select" value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
            {PRIORITIES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <p className="small faint">Each sticky keeps a link to its task, so the board shows which ideas are already in progress.</p>
    </Dialog>
  );
}
