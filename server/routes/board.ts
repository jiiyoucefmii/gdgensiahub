// Brainstorm board: stickies, text, sections, shapes, connectors, votes and
// comment pins. Item changes are pushed live to everyone on the same board.
import { Router } from 'express';
import { z } from 'zod';
import { DEPT_IDS } from '../../shared/constants';
import { canAssignIn } from '../../shared/permissions';
import type { BoardItem } from '../../shared/types';
import { nowIso, sql, tx } from '../db';
import { forbidden, intParam, notFound, parse, zDate, zId } from '../http';
import { toBoardComment, toBoardItem } from '../mappers';
import { notify, userName } from '../notify';
import { broadcastBoard, changed } from '../realtime';
import { loadTask } from '../services';
import { createTask } from './tasks';

export const boardRouter = Router();

function loadItems(where: string, ...params: unknown[]): BoardItem[] {
  const rows = sql.all(`SELECT * FROM board_items WHERE ${where} ORDER BY z, id`, ...params);
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const votes = sql.all<{ item_id: number; user_id: number }>(
    `SELECT item_id, user_id FROM board_votes WHERE item_id IN (${ids.map(() => '?').join(',')})`,
    ...ids,
  );
  return rows.map((r) => toBoardItem(r, votes.filter((v) => v.item_id === r.id).map((v) => v.user_id)));
}

const pushItems = (eventId: number, ids: number[]) => {
  if (!ids.length) return;
  broadcastBoard(eventId, { type: 'board:items', eventId, items: loadItems(`id IN (${ids.map(() => '?').join(',')})`, ...ids) });
};

const ensureEvent = (id: number) => {
  if (!sql.get('SELECT id FROM events WHERE id = ?', id)) throw notFound('Event');
};

boardRouter.get('/events/:id/board', (req, res) => {
  const eventId = intParam(req.params.id);
  ensureEvent(eventId);
  res.json({
    items: loadItems('event_id = ?', eventId),
    comments: sql.all('SELECT * FROM board_comments WHERE event_id = ? ORDER BY id', eventId).map(toBoardComment),
  });
});

const zItem = z.object({
  type: z.enum(['sticky', 'text', 'section', 'shape', 'connector']),
  x: z.number().finite(),
  y: z.number().finite(),
  w: z.number().finite().min(1).max(20000).default(200),
  h: z.number().finite().min(1).max(20000).default(200),
  color: z.string().max(40).default('yellow'),
  text: z.string().max(5000).default(''),
  shape: z.string().max(20).default(''),
  fromId: zId.nullable().default(null),
  toId: zId.nullable().default(null),
  z: z.number().int().optional(),
});

boardRouter.post('/events/:id/board/items', (req, res) => {
  const eventId = intParam(req.params.id);
  ensureEvent(eventId);
  const items = parse(z.array(zItem).min(1).max(200), Array.isArray(req.body) ? req.body : [req.body]);
  const ids = tx(() => {
    let top = sql.get<{ z: number }>('SELECT COALESCE(MAX(z), 0) AS z FROM board_items WHERE event_id = ?', eventId)!.z;
    return items.map((it) =>
      sql.insert('board_items', {
        event_id: eventId,
        type: it.type,
        x: it.x,
        y: it.y,
        w: it.w,
        h: it.h,
        color: it.color,
        text: it.text,
        shape: it.shape,
        from_id: it.fromId,
        to_id: it.toId,
        // sections sit below everything else
        z: it.z ?? (it.type === 'section' ? -1000 + top : ++top),
        author_id: req.user!.id,
      }),
    );
  });
  pushItems(eventId, ids);
  res.json(loadItems(`id IN (${ids.map(() => '?').join(',')})`, ...ids));
});

boardRouter.patch('/board/items', (req, res) => {
  const patches = parse(
    z
      .array(
        z.object({
          id: zId,
          x: z.number().finite().optional(),
          y: z.number().finite().optional(),
          w: z.number().finite().min(1).max(20000).optional(),
          h: z.number().finite().min(1).max(20000).optional(),
          color: z.string().max(40).optional(),
          text: z.string().max(5000).optional(),
          shape: z.string().max(20).optional(),
          z: z.number().int().optional(),
        }),
      )
      .min(1)
      .max(500),
    req.body,
  );
  const byEvent = new Map<number, number[]>();
  tx(() => {
    for (const p of patches) {
      const row = sql.get<{ event_id: number }>('SELECT event_id FROM board_items WHERE id = ?', p.id);
      if (!row) continue;
      sql.update('board_items', p.id, { x: p.x, y: p.y, w: p.w, h: p.h, color: p.color, text: p.text, shape: p.shape, z: p.z, updated_at: nowIso() });
      byEvent.set(row.event_id, [...(byEvent.get(row.event_id) ?? []), p.id]);
    }
  });
  for (const [eventId, ids] of byEvent) pushItems(eventId, ids);
  res.json({ ok: true });
});

boardRouter.delete('/board/items', (req, res) => {
  const { ids } = parse(z.object({ ids: z.array(zId).min(1).max(500) }), req.body);
  const ph = ids.map(() => '?').join(',');
  const rows = sql.all<{ id: number; event_id: number }>(`SELECT id, event_id FROM board_items WHERE id IN (${ph})`, ...ids);
  if (!rows.length) return res.json({ ok: true });
  const eventId = rows[0].event_id;
  // Connectors attached to deleted items go too.
  const connectors = sql
    .all<{ id: number }>(`SELECT id FROM board_items WHERE type = 'connector' AND (from_id IN (${ph}) OR to_id IN (${ph}))`, ...ids, ...ids)
    .map((r) => r.id);
  const all = [...new Set([...rows.map((r) => r.id), ...connectors])];
  sql.run(`DELETE FROM board_items WHERE id IN (${all.map(() => '?').join(',')})`, ...all);
  broadcastBoard(eventId, { type: 'board:deleted', eventId, ids: all });
  res.json({ ok: true, ids: all });
});

boardRouter.post('/board/items/:id/vote', (req, res) => {
  const id = intParam(req.params.id);
  const item = sql.get('SELECT * FROM board_items WHERE id = ?', id);
  if (!item) throw notFound('Item');
  const has = sql.get('SELECT 1 FROM board_votes WHERE item_id = ? AND user_id = ?', id, req.user!.id);
  if (has) sql.run('DELETE FROM board_votes WHERE item_id = ? AND user_id = ?', id, req.user!.id);
  else sql.run('INSERT INTO board_votes (item_id, user_id) VALUES (?, ?)', id, req.user!.id);
  pushItems(item.event_id, [id]);
  res.json(loadItems('id = ?', id)[0]);
});

// Turn a sticky into a real task for a department.
boardRouter.post('/board/items/:id/convert', (req, res) => {
  const id = intParam(req.params.id);
  const item = sql.get('SELECT * FROM board_items WHERE id = ?', id);
  if (!item) throw notFound('Item');
  const body = parse(
    z.object({
      department: z.enum(DEPT_IDS as [string, ...string[]]),
      title: z.string().trim().min(2).max(200),
      description: z.string().max(8000).default(''),
      assigneeId: zId.nullable().default(null),
      dueDate: zDate.default(null),
      priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
    }),
    req.body,
  );
  if (body.assigneeId && body.assigneeId !== req.user!.id && !canAssignIn(req.user!, body.department))
    throw forbidden('Only that department’s manager can assign this task to someone else.');
  const taskId = createTask(
    {
      eventId: item.event_id,
      department: body.department,
      title: body.title,
      description: body.description || `From the brainstorm board: “${item.text.slice(0, 400)}”`,
      status: 'todo',
      priority: body.priority,
      assigneeId: body.assigneeId,
      dueDate: body.dueDate,
      checklist: [],
      dependsOn: [],
      kind: 'task',
      requestedByDept: null,
      sourceItemId: id,
    },
    req.user!.id,
  );
  sql.run('UPDATE board_items SET task_id = ?, updated_at = ? WHERE id = ?', taskId, nowIso(), id);
  pushItems(item.event_id, [id]);
  changed('tasks', 'events');
  res.json({ item: loadItems('id = ?', id)[0], task: loadTask(taskId) });
});

// ---------------------------------------------------------------- comment pins
boardRouter.post('/events/:id/board/comments', (req, res) => {
  const eventId = intParam(req.params.id);
  ensureEvent(eventId);
  const body = parse(
    z.object({ x: z.number().finite().default(0), y: z.number().finite().default(0), body: z.string().trim().min(1).max(4000), parentId: zId.nullable().default(null) }),
    req.body,
  );
  const id = sql.insert('board_comments', { event_id: eventId, x: body.x, y: body.y, body: body.body, parent_id: body.parentId, user_id: req.user!.id });
  if (body.parentId) {
    const thread = sql.all<{ user_id: number }>('SELECT DISTINCT user_id FROM board_comments WHERE id = ? OR parent_id = ?', body.parentId, body.parentId);
    notify(
      thread.map((t) => t.user_id),
      {
        type: 'comment',
        title: `${userName(req.user!.id)} replied on the brainstorm board`,
        body: body.body.slice(0, 160),
        link: `/events/${eventId}/brainstorm?comment=${body.parentId}`,
        eventId,
      },
      req.user!.id,
    );
  }
  broadcastBoard(eventId, { type: 'board:comments', eventId });
  res.json(toBoardComment(sql.get('SELECT * FROM board_comments WHERE id = ?', id)));
});

boardRouter.patch('/board/comments/:id', (req, res) => {
  const id = intParam(req.params.id);
  const c = sql.get('SELECT * FROM board_comments WHERE id = ?', id);
  if (!c) throw notFound('Comment');
  const body = parse(z.object({ resolved: z.boolean().optional(), x: z.number().optional(), y: z.number().optional(), body: z.string().trim().min(1).max(4000).optional() }), req.body);
  if (body.body !== undefined && c.user_id !== req.user!.id) throw forbidden('You can only edit your own comments.');
  sql.update('board_comments', id, { resolved: body.resolved === undefined ? undefined : body.resolved ? 1 : 0, x: body.x, y: body.y, body: body.body });
  broadcastBoard(c.event_id, { type: 'board:comments', eventId: c.event_id });
  res.json(toBoardComment(sql.get('SELECT * FROM board_comments WHERE id = ?', id)));
});

boardRouter.delete('/board/comments/:id', (req, res) => {
  const id = intParam(req.params.id);
  const c = sql.get('SELECT * FROM board_comments WHERE id = ?', id);
  if (!c) throw notFound('Comment');
  if (c.user_id !== req.user!.id && req.user!.role === 'member') throw forbidden('You can only delete your own comments.');
  sql.run('DELETE FROM board_comments WHERE id = ?', id);
  broadcastBoard(c.event_id, { type: 'board:comments', eventId: c.event_id });
  res.json({ ok: true });
});
