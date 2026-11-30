import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CONTENT_STATUSES, CONTENT_TYPES, PLATFORMS, TASK_STATUSES, type ContentStatus, type ContentType } from '../../../shared/constants';
import type { ContentItem, EventDetail } from '../../../shared/types';
import { UserPicker } from '../../components/pickers';
import { Avatar, confirmDialog, cssVar, Dialog, Empty, Field, Icon, IconButton } from '../../components/ui';
import { api } from '../../lib/api';
import { addDays, fmtDate, isoOf, parseDay, todayIso } from '../../lib/format';
import { useMut, useResource, useTask, useUserMap } from '../../lib/queries';
import { useCanEdit } from '../../lib/session';

const statusOf = (id: string) => CONTENT_STATUSES.find((s) => s.id === id)!;
const typeOf = (id: string) => CONTENT_TYPES.find((t) => t.id === id)!;

export function MediaTab({ event }: { event: EventDetail }) {
  const canEdit = useCanEdit('content');
  const [params, setParams] = useSearchParams();
  const { data: items = [] } = useResource('content', event.id);
  const [view, setView] = useState<'calendar' | 'pipeline'>('calendar');
  const [editing, setEditing] = useState<ContentItem | 'new' | null>(null);
  const [newDate, setNewDate] = useState<string | null>(null);
  const brandReady = event.gates.find((g) => g.id === 'brand_kit')!.done;

  useEffect(() => {
    const id = Number(params.get('item'));
    if (id && items.length) {
      const it = items.find((i) => i.id === id);
      if (it) setEditing(it);
      const p = new URLSearchParams(params);
      p.delete('item');
      setParams(p, { replace: true });
    }
  }, [params, items, setParams]);

  const waiting = items.filter((i) => i.status === 'waiting_design').length;
  const scheduled = items.filter((i) => i.status === 'scheduled').length;
  const shoots = items.filter((i) => i.type === 'shoot' && i.scheduledAt && i.scheduledAt.slice(0, 10) >= todayIso()).length;

  return (
    <div className="col" style={{ gap: 16 }}>
      {!brandReady && (
        <div className="banner">
          <Icon name="hourglass_top" />
          <span className="grow">
            <strong>Waiting on Design: the brand kit is not published yet.</strong> Plan the calendar and brief Design now — publish only with the official assets.
          </span>
        </div>
      )}
      <div className="row wrap">
        <div className="row wrap grow" style={{ gap: 8 }}>
          <span className="tag lg">
            <Icon name="lightbulb" />
            {items.filter((i) => i.status === 'idea').length} ideas
          </span>
          <span className="tag lg" style={cssVar('--c', '#D93025')}>
            <Icon name="palette" />
            {waiting} waiting on Design
          </span>
          <span className="tag lg" style={cssVar('--c', '#E37400')}>
            <Icon name="schedule" />
            {scheduled} scheduled
          </span>
          <span className="tag lg" style={cssVar('--c', '#4285F4')}>
            <Icon name="videocam" />
            {shoots} upcoming shoots
          </span>
        </div>
        <div className="seg">
          <button className={view === 'calendar' ? 'on' : ''} onClick={() => setView('calendar')}>
            <Icon name="calendar_month" />
            Calendar
          </button>
          <button className={view === 'pipeline' ? 'on' : ''} onClick={() => setView('pipeline')}>
            <Icon name="view_kanban" />
            Pipeline
          </button>
        </div>
        {canEdit && <button
          className="btn"
          onClick={() => {
            setNewDate(null);
            setEditing('new');
          }}
        >
          <Icon name="add" />
          New content
        </button>}
      </div>

      {view === 'calendar' ? (
        <ContentCalendar
          items={items}
          eventDays={[event.startDate, event.endDate]}
          onOpen={setEditing}
          onNew={canEdit ? (d) => {
            setNewDate(d);
            setEditing('new');
          } : undefined}
        />
      ) : (
        <ContentPipeline items={items} onOpen={setEditing} />
      )}

      {editing && editing !== 'new' && !canEdit && (
        <Dialog title={editing.title} icon="visibility" onClose={() => setEditing(null)}>
          <p className="muted" style={{ whiteSpace: 'pre-wrap', paddingBottom: 20 }}>{editing.caption || 'No caption yet.'}</p>
        </Dialog>
      )}
      {editing && canEdit && <ContentDialog eventId={event.id} item={editing === 'new' ? null : (items.find((i) => i.id === editing.id) ?? editing)} defaultDate={newDate} onClose={() => setEditing(null)} />}
    </div>
  );
}

export function ContentCalendar({
  items,
  eventDays,
  onOpen,
  onNew,
  eventNames,
}: {
  items: ContentItem[];
  eventDays?: [string, string];
  onOpen: (c: ContentItem) => void;
  onNew?: (date: string) => void;
  eventNames?: Map<number, string>;
}) {
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1, 12);
  });
  const days = useMemo(() => {
    const first = new Date(month);
    const start = new Date(first);
    start.setDate(1 - ((first.getDay() + 6) % 7));
    return Array.from({ length: 42 }, (_, i) => isoOf(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i, 12)));
  }, [month]);
  const today = todayIso();
  const shift = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1, 12));
  const unscheduled = items.filter((i) => !i.scheduledAt);

  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="row">
        <button className="btn outlined small" onClick={() => setMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1, 12))}>
          Today
        </button>
        <IconButton icon="chevron_left" label="Previous month" size="sm" onClick={() => shift(-1)} />
        <IconButton icon="chevron_right" label="Next month" size="sm" onClick={() => shift(1)} />
        <h3 style={{ fontWeight: 400 }}>{month.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</h3>
        <span className="grow" />
        {eventDays && (
          <button className="btn text small" onClick={() => setMonth(new Date(parseDay(eventDays[0]).getFullYear(), parseDay(eventDays[0]).getMonth(), 1, 12))}>
            <Icon name="celebration" />
            Event month
          </button>
        )}
      </div>
      <div className="calendar">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
          <div key={d} className="dow">
            {d}
          </div>
        ))}
        {days.map((d) => {
          const list = items.filter((i) => i.scheduledAt?.slice(0, 10) === d).sort((a, b) => a.scheduledAt!.localeCompare(b.scheduledAt!));
          const isEvent = eventDays && d >= eventDays[0] && d <= eventDays[1];
          return (
            <div
              key={d}
              className={`day ${parseDay(d).getMonth() !== month.getMonth() ? 'other' : ''} ${d === today ? 'today' : ''} ${isEvent ? 'event-day' : ''}`}
              onDoubleClick={() => onNew?.(d)}
            >
              <span className="num">{parseDay(d).getDate()}</span>
              {isEvent && d === eventDays![0] && (
                <span className="cal-item" style={cssVar('--c', '#EA4335')}>
                  <Icon name="celebration" />
                  Event
                </span>
              )}
              {list.map((c) => (
                <button key={c.id} className="cal-item" style={cssVar('--c', statusOf(c.status).color)} onClick={() => onOpen(c)} title={`${typeOf(c.type).label} · ${statusOf(c.status).label}${eventNames ? ' · ' + eventNames.get(c.eventId) : ''}`}>
                  <Icon name={typeOf(c.type).icon} />
                  <span className="ellipsis">
                    {c.scheduledAt!.slice(11, 16)} {c.title}
                  </span>
                </button>
              ))}
              {onNew && list.length === 0 && <span style={{ flex: 1 }} />}
            </div>
          );
        })}
      </div>
      {onNew && <p className="small faint">Double-click a day to plan content on it.</p>}
      {unscheduled.length > 0 && (
        <div className="card flat tight col" style={{ gap: 6 }}>
          <span className="label">Not scheduled yet · {unscheduled.length}</span>
          <div className="row wrap" style={{ gap: 6 }}>
            {unscheduled.map((c) => (
              <button key={c.id} className="chip" onClick={() => onOpen(c)}>
                <Icon name={typeOf(c.type).icon} />
                {c.title}
                <span className="dot-c" style={cssVar('--c', statusOf(c.status).color)} />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function ContentPipeline({ items, onOpen }: { items: ContentItem[]; onOpen: (c: ContentItem) => void }) {
  const users = useUserMap();
  const [over, setOver] = useState<string | null>(null);
  const move = useMut(({ id, status }: { id: number; status: ContentStatus }) => api.patch(`/content/${id}`, { status }), { invalidate: ['content'] });
  if (!items.length) return <Empty icon="photo_camera" title="No content planned" body="Add posts, stories, reels and production shoots. Request the visuals from Design in one click." />;
  return (
    <div className="kanban" style={{ gridAutoColumns: 'minmax(230px, 1fr)' }}>
      {CONTENT_STATUSES.map((s) => (
        <div
          key={s.id}
          className={`kcol ${over === s.id ? 'drop' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(s.id);
          }}
          onDragLeave={() => setOver(null)}
          onDrop={(e) => {
            setOver(null);
            const id = Number(e.dataTransfer.getData('text/content'));
            if (id) move.mutate({ id, status: s.id });
          }}
        >
          <div className="kcol-head">
            <span className="dot-c" style={cssVar('--c', s.color)} />
            <span className="grow">{s.label}</span>
            <span className="count">{items.filter((i) => i.status === s.id).length}</span>
          </div>
          {items
            .filter((i) => i.status === s.id)
            .map((c) => (
              <div key={c.id} className="kcard" draggable onDragStart={(e) => e.dataTransfer.setData('text/content', String(c.id))} onClick={() => onOpen(c)}>
                <div className="row">
                  <Icon name={typeOf(c.type).icon} size={18} className="faint" />
                  <span className="title grow">{c.title}</span>
                </div>
                <div className="meta">
                  {c.scheduledAt && (
                    <span className="due">
                      <Icon name="schedule" />
                      {fmtDate(c.scheduledAt)} {c.scheduledAt.slice(11, 16)}
                    </span>
                  )}
                  {c.platforms.map((p) => (
                    <span key={p} className="tag">
                      {PLATFORMS.find((x) => x.id === p)?.label}
                    </span>
                  ))}
                  <span className="grow" />
                  <Avatar user={c.ownerId ? users.get(c.ownerId) : null} size={22} />
                </div>
              </div>
            ))}
        </div>
      ))}
    </div>
  );
}

function ContentDialog({ eventId, item, defaultDate, onClose }: { eventId: number; item: ContentItem | null; defaultDate: string | null; onClose: () => void }) {
  const navigate = useNavigate();
  const { data: assets = [] } = useResource('assets', eventId);
  const [f, setF] = useState({
    type: (item?.type ?? 'post') as ContentType,
    title: item?.title ?? '',
    caption: item?.caption ?? '',
    platforms: item?.platforms ?? ['instagram', 'linkedin'],
    status: (item?.status ?? 'idea') as ContentStatus,
    date: item?.scheduledAt?.slice(0, 10) ?? defaultDate ?? '',
    time: item?.scheduledAt?.slice(11, 16) ?? '18:00',
    location: item?.location ?? '',
    crew: item?.crew ?? '',
    ownerId: item?.ownerId ?? null,
    assetIds: item?.assetIds ?? [],
  });
  const [brief, setBrief] = useState('');
  const [briefDue, setBriefDue] = useState(f.date ? addDays(f.date, -3) : '');
  const designTask = useTask(item?.designTaskId ?? null);
  const body = {
    type: f.type,
    title: f.title,
    caption: f.caption,
    platforms: f.type === 'shoot' ? [] : f.platforms,
    status: f.status,
    scheduledAt: f.date ? `${f.date}T${f.time || '12:00'}` : null,
    location: f.location,
    crew: f.crew,
    ownerId: f.ownerId,
    assetIds: f.assetIds,
  };
  const save = useMut(() => (item ? api.patch(`/content/${item.id}`, body) : api.post('/content', { eventId, ...body })), { invalidate: ['content'], success: 'Saved', onSuccess: onClose });
  const del = useMut(() => api.del(`/content/${item!.id}`), { invalidate: ['content'], success: 'Deleted', onSuccess: onClose });
  const request = useMut(() => api.post(`/content/${item!.id}/request-design`, { brief, dueDate: briefDue || null }), {
    invalidate: ['content', 'tasks'],
    success: 'Design request sent — the Design manager is notified',
  });
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const isShoot = f.type === 'shoot';

  return (
    <Dialog
      title={item ? 'Edit content' : 'Plan content'}
      icon={typeOf(f.type).icon}
      size="wide"
      onClose={onClose}
      onSubmit={() => f.title.trim() && save.mutate(undefined)}
      actions={
        <>
          {item && (
            <button
              type="button"
              className="btn text"
              style={{ color: 'var(--error)', marginRight: 'auto' }}
              onClick={async () => (await confirmDialog({ title: 'Delete this content?', confirm: 'Delete', danger: true })) && del.mutate(undefined)}
            >
              Delete
            </button>
          )}
          <button type="button" className="btn text" onClick={onClose}>
            Cancel
          </button>
          <button className="btn" disabled={!f.title.trim()}>
            Save
          </button>
        </>
      }
    >
      <div className="row wrap" style={{ gap: 6 }}>
        {CONTENT_TYPES.map((t) => (
          <button type="button" key={t.id} className={`chip ${f.type === t.id ? 'selected' : ''}`} onClick={() => setF({ ...f, type: t.id })}>
            <Icon name={t.icon} />
            {t.label}
          </button>
        ))}
      </div>
      <Field label="Title">
        <input className="input" autoFocus={!item} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder={isShoot ? 'Interview with the winners' : 'Registrations are open!'} />
      </Field>
      <div className="form-grid">
        <Field label="Status">
          <select className="select" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as ContentStatus })}>
            {CONTENT_STATUSES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Owner">
          <div>
            <UserPicker value={f.ownerId} dept="media" onChange={(ownerId) => setF({ ...f, ownerId })} />
          </div>
        </Field>
        <Field label={isShoot ? 'Shoot date' : 'Publish date'}>
          <input type="date" className="input" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
        </Field>
        <Field label="Time">
          <input type="time" className="input" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} />
        </Field>
        {isShoot && (
          <>
            <Field label="Location">
              <input className="input" value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} placeholder="ENSIA amphitheater" />
            </Field>
            <Field label="Crew & gear">
              <input className="input" value={f.crew} onChange={(e) => setF({ ...f, crew: e.target.value })} placeholder="2 camera, 1 sound, lights" />
            </Field>
          </>
        )}
      </div>
      {!isShoot && (
        <div className="field">
          <span className="field-label">Platforms</span>
          <div className="row wrap" style={{ gap: 6 }}>
            {PLATFORMS.map((p) => (
              <button type="button" key={p.id} className={`chip ${f.platforms.includes(p.id) ? 'selected' : ''}`} onClick={() => setF({ ...f, platforms: toggle(f.platforms, p.id) })}>
                {f.platforms.includes(p.id) && <Icon name="check" />}
                {p.label}
              </button>
            ))}
          </div>
        </div>
      )}
      <Field label={isShoot ? 'Shot list & notes' : 'Caption'}>
        <textarea className="textarea" value={f.caption} onChange={(e) => setF({ ...f, caption: e.target.value })} />
      </Field>
      {assets.length > 0 && (
        <div className="field">
          <span className="field-label">Brand assets used</span>
          <div className="row wrap" style={{ gap: 6 }}>
            {assets.map((a) => (
              <button type="button" key={a.id} className={`chip ${f.assetIds.includes(a.id) ? 'selected' : ''}`} onClick={() => setF({ ...f, assetIds: toggle(f.assetIds, a.id) })}>
                {a.kind === 'color' ? <span className="dot-c" style={cssVar('--c', a.value)} /> : <Icon name="palette" />}
                {a.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {item && !isShoot && (
        <div className="card flat col" style={{ gap: 10 }}>
          <div className="row">
            <span className="dept-icon md" style={cssVar('--c', '#EA4335')}>
              <Icon name="palette" />
            </span>
            <h4 className="grow">Visual from Design</h4>
          </div>
          {designTask.data && designTask.data.status !== 'done' ? (
            <div className="row">
              <span className="tag" style={cssVar('--c', TASK_STATUSES.find((s) => s.id === designTask.data!.status)!.color)}>
                {TASK_STATUSES.find((s) => s.id === designTask.data!.status)!.label}
              </span>
              <span className="grow ellipsis">{designTask.data.title}</span>
              <button type="button" className="btn text small" onClick={() => navigate({ search: `?task=${designTask.data!.id}` })}>
                Open request
              </button>
            </div>
          ) : designTask.data?.status === 'done' ? (
            <div className="row ok">
              <Icon name="check_circle" fill />
              <span className="grow">Delivered by Design.</span>
              <button type="button" className="btn text small" onClick={() => navigate({ search: `?task=${designTask.data!.id}` })}>
                View
              </button>
            </div>
          ) : (
            <>
              <textarea className="textarea" style={{ minHeight: 64 }} placeholder="Brief for Design: format (1080×1350, story 9:16…), message, references…" value={brief} onChange={(e) => setBrief(e.target.value)} />
              <div className="row">
                <Field label="Needed by" className="grow">
                  <input type="date" className="input" value={briefDue} onChange={(e) => setBriefDue(e.target.value)} />
                </Field>
                <button type="button" className="btn tonal" style={{ alignSelf: 'flex-end' }} onClick={() => request.mutate(undefined)} disabled={request.isPending}>
                  <Icon name="send" />
                  Request design
                </button>
              </div>
            </>
          )}
        </div>
      )}
      {!item && !isShoot && <p className="small faint">Save the item, then use “Request design” to send a brief to the Design department.</p>}
    </Dialog>
  );
}
