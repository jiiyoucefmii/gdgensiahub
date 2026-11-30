// Department workspaces that are simple lists per event:
// needs & budget (Logistics), brand kit (Design), content (Media),
// communications (HR) and agenda (Logistics). One generic CRUD factory.
import { Router, type Request } from 'express';
import { canEditArea, type Area } from '../../shared/permissions';
import { z } from 'zod';
import {
  AGENDA_KINDS,
  ASSET_KINDS,
  COMM_KINDS,
  COMM_STATUSES,
  CONTENT_STATUSES,
  CONTENT_TYPES,
  DEPT_IDS,
  NEED_CATEGORIES,
  NEED_STATUSES,
} from '../../shared/constants';
import { nowIso, sql } from '../db';
import { forbidden, HttpError, intParam, notFound, parse, parsePatch, zDate, zDateTime, zId, zTime, zUrl } from '../http';
import { toAgenda, toAsset, toComm, toContent, toNeed } from '../mappers';
import { logActivity } from '../notify';
import { changed } from '../realtime';
import { loadTask } from '../services';
import { createTask } from './tasks';

export const resourcesRouter = Router();

const ids = <T extends { id: string }>(list: readonly T[]) => list.map((x) => x.id) as [string, ...string[]];

interface Resource {
  path: string;
  table: string;
  scope: string;
  label: (row: any) => string;
  map: (row: any) => unknown;
  schema: z.ZodObject<any>;
  /** camelCase field -> column; JSON fields are stringified. */
  columns: Record<string, string>;
  json?: string[];
  order: string;
  clubWide?: boolean; // allows eventId = null (club-level brand assets)
  touch?: boolean; // has updated_at
}

const RESOURCES: Resource[] = [
  {
    path: 'needs',
    table: 'needs',
    scope: 'needs',
    label: (r) => r.name,
    map: toNeed,
    order: 'category, id',
    schema: z.object({
      category: z.enum(ids(NEED_CATEGORIES)).default('other'),
      name: z.string().trim().min(1).max(200),
      quantity: z.number().min(0).max(1e6).default(1),
      unitCost: z.number().int().min(0).max(1e9).default(0),
      status: z.enum(ids(NEED_STATUSES)).default('planned'),
      department: z.enum(DEPT_IDS as [string, ...string[]]).default('logistics'),
      vendor: z.string().max(200).default(''),
      notes: z.string().max(2000).default(''),
    }),
    columns: { category: 'category', name: 'name', quantity: 'quantity', unitCost: 'unit_cost', status: 'status', department: 'department', vendor: 'vendor', notes: 'notes' },
  },
  {
    path: 'assets',
    table: 'assets',
    scope: 'assets',
    label: (r) => r.name,
    map: toAsset,
    order: 'kind, id',
    clubWide: true,
    schema: z.object({
      kind: z.enum(ids(ASSET_KINDS)),
      name: z.string().trim().min(1).max(200),
      value: z.string().max(200).default(''),
      url: zUrl.default(''),
      notes: z.string().max(2000).default(''),
    }),
    columns: { kind: 'kind', name: 'name', value: 'value', url: 'url', notes: 'notes' },
  },
  {
    path: 'content',
    table: 'content_items',
    scope: 'content',
    label: (r) => r.title,
    map: toContent,
    order: '(scheduled_at IS NULL), scheduled_at, id',
    touch: true,
    schema: z.object({
      type: z.enum(ids(CONTENT_TYPES)).default('post'),
      title: z.string().trim().min(1).max(200),
      caption: z.string().max(5000).default(''),
      platforms: z.array(z.string().max(20)).max(10).default([]),
      status: z.enum(ids(CONTENT_STATUSES)).default('idea'),
      scheduledAt: zDateTime.default(null),
      location: z.string().max(200).default(''),
      crew: z.string().max(500).default(''),
      ownerId: zId.nullable().default(null),
      assetIds: z.array(zId).max(50).default([]),
    }),
    columns: { type: 'type', title: 'title', caption: 'caption', platforms: 'platforms', status: 'status', scheduledAt: 'scheduled_at', location: 'location', crew: 'crew', ownerId: 'owner_id', assetIds: 'asset_ids' },
    json: ['platforms', 'assetIds'],
  },
  {
    path: 'comms',
    table: 'comms',
    scope: 'comms',
    label: (r) => r.title,
    map: toComm,
    order: '(send_date IS NULL), send_date, id',
    touch: true,
    schema: z.object({
      kind: z.enum(ids(COMM_KINDS)).default('email'),
      title: z.string().trim().min(1).max(200),
      audience: z.string().max(80).default('Participants'),
      link: zUrl.default(''),
      status: z.enum(ids(COMM_STATUSES)).default('draft'),
      sendDate: zDate.default(null),
      body: z.string().max(10000).default(''),
      ownerId: zId.nullable().default(null),
      assetIds: z.array(zId).max(50).default([]),
    }),
    columns: { kind: 'kind', title: 'title', audience: 'audience', link: 'link', status: 'status', sendDate: 'send_date', body: 'body', ownerId: 'owner_id', assetIds: 'asset_ids' },
    json: ['assetIds'],
  },
  {
    path: 'agenda',
    table: 'agenda_items',
    scope: 'agenda',
    label: (r) => r.title,
    map: toAgenda,
    order: 'day, start_time, id',
    schema: z.object({
      day: zDate.unwrap(),
      startTime: zTime,
      endTime: zTime,
      title: z.string().trim().min(1).max(200),
      kind: z.enum(ids(AGENDA_KINDS)).default('session'),
      location: z.string().max(200).default(''),
      department: z.enum(DEPT_IDS as [string, ...string[]]).nullable().default(null),
      ownerId: zId.nullable().default(null),
      notes: z.string().max(2000).default(''),
    }),
    columns: { day: 'day', startTime: 'start_time', endTime: 'end_time', title: 'title', kind: 'kind', location: 'location', department: 'department', ownerId: 'owner_id', notes: 'notes' },
  },
];

function toRow(r: Resource, body: Record<string, unknown>) {
  const row: Record<string, unknown> = {};
  for (const [field, col] of Object.entries(r.columns)) {
    if (body[field] === undefined) continue;
    row[col] = r.json?.includes(field) ? JSON.stringify(body[field]) : body[field];
  }
  return row;
}

for (const r of RESOURCES) {
  resourcesRouter.get(`/${r.path}`, (req, res) => {
    const ev = req.query.eventId;
    if (ev === 'club' && r.clubWide) return res.json(sql.all(`SELECT * FROM ${r.table} WHERE event_id IS NULL ORDER BY ${r.order}`).map(r.map));
    if (ev) return res.json(sql.all(`SELECT * FROM ${r.table} WHERE event_id = ? ORDER BY ${r.order}`, intParam(ev)).map(r.map));
    // No event filter: everything from active events (used by department pages).
    res.json(
      sql
        .all(`SELECT * FROM ${r.table} WHERE ${r.clubWide ? 'event_id IS NULL OR ' : ''}event_id IN (SELECT id FROM events WHERE archived = 0) ORDER BY ${r.order}`)
        .map(r.map),
    );
  });

  const allow = (req: Request) => {
    if (!canEditArea(req.user!, r.path as Area)) throw forbidden('Only the owning department can change this. You can view it.');
  };

  resourcesRouter.post(`/${r.path}`, (req, res) => {
    allow(req);
    const body = parse(r.schema.extend({ eventId: r.clubWide ? zId.nullable() : zId }), req.body) as Record<string, any>;
    if (body.eventId && !sql.get('SELECT id FROM events WHERE id = ?', body.eventId)) throw notFound('Event');
    if (r.path === 'agenda' && body.endTime <= body.startTime) throw new HttpError(400, 'The slot must end after it starts.');
    // Content and communications belong to whoever created them unless an owner is chosen.
    if ((r.path === 'content' || r.path === 'comms') && !body.ownerId) body.ownerId = req.user!.id;
    const id = sql.insert(r.table, { event_id: body.eventId ?? null, ...toRow(r, body), ...(r.path === 'assets' ? { created_by: req.user!.id } : {}) });
    const row = sql.get(`SELECT * FROM ${r.table} WHERE id = ?`, id);
    if (r.path === 'assets' || r.path === 'comms') logActivity(body.eventId ?? null, req.user!.id, `added ${r.path === 'assets' ? 'the asset' : ''} “${r.label(row)}”`);
    changed(r.scope, 'events');
    res.json(r.map(row));
  });

  resourcesRouter.patch(`/${r.path}/:id`, (req, res) => {
    allow(req);
    const id = intParam(req.params.id);
    const before = sql.get(`SELECT * FROM ${r.table} WHERE id = ?`, id);
    if (!before) throw notFound();
    const sent = parsePatch(r.schema, req.body) as Record<string, any>;
    sql.update(r.table, id, { ...toRow(r, sent), ...(r.touch ? { updated_at: nowIso() } : {}) });
    const after = sql.get(`SELECT * FROM ${r.table} WHERE id = ?`, id);
    if (r.path === 'agenda' && after.end_time <= after.start_time) {
      sql.update(r.table, id, { start_time: before.start_time, end_time: before.end_time });
      throw new HttpError(400, 'The slot must end after it starts.');
    }
    if (r.path === 'comms' && sent.status === 'sent' && before.status !== 'sent')
      logActivity(after.event_id, req.user!.id, `sent “${after.title}” to ${after.audience}`, `/events/${after.event_id}/comms`);
    if (r.path === 'content' && sent.status === 'published' && before.status !== 'published')
      logActivity(after.event_id, req.user!.id, `published “${after.title}”`, `/events/${after.event_id}/media`);
    changed(r.scope, 'events');
    res.json(r.map(after));
  });

  resourcesRouter.delete(`/${r.path}/:id`, (req, res) => {
    allow(req);
    sql.run(`DELETE FROM ${r.table} WHERE id = ?`, intParam(req.params.id));
    changed(r.scope, 'events');
    res.json({ ok: true });
  });
}

// Media -> Design: turn a content item into a design request with a deadline.
resourcesRouter.post('/content/:id/request-design', (req, res) => {
  const id = intParam(req.params.id);
  const item = sql.get('SELECT * FROM content_items WHERE id = ?', id);
  if (!item) throw notFound('Content');
  if (!canEditArea(req.user!, 'content')) throw forbidden('Only Media can send design requests from the content plan.');
  if (item.design_task_id && sql.get(`SELECT id FROM tasks WHERE id = ? AND status <> 'done'`, item.design_task_id))
    throw new HttpError(409, 'A design request is already open for this item.');
  const body = parse(
    z.object({
      brief: z.string().max(8000).default(''),
      dueDate: zDate.default(null),
      priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
      assigneeId: zId.nullable().default(null),
    }),
    req.body,
  );
  const type = CONTENT_TYPES.find((t) => t.id === item.type)?.label ?? 'Visual';
  const taskId = createTask(
    {
      eventId: item.event_id,
      department: 'design',
      title: `${type}: ${item.title}`,
      description: [body.brief, item.caption ? `Caption draft:\n${item.caption}` : ''].filter(Boolean).join('\n\n'),
      status: 'todo',
      priority: body.priority,
      assigneeId: body.assigneeId,
      dueDate: body.dueDate,
      checklist: [],
      dependsOn: [],
      kind: 'request',
      requestedByDept: 'media',
      sourceItemId: null,
    },
    req.user!.id,
  );
  sql.run(`UPDATE content_items SET design_task_id = ?, status = 'waiting_design', updated_at = ? WHERE id = ?`, taskId, nowIso(), id);
  changed('content', 'tasks', 'events');
  res.json({ content: toContent(sql.get('SELECT * FROM content_items WHERE id = ?', id)), task: loadTask(taskId) });
});
