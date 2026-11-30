import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { DEPT_IDS, deptById } from '../../shared/constants';
import { canAssignIn, canManageTask } from '../../shared/permissions';
import type { TaskDetail } from '../../shared/types';
import { nowIso, sql, tx } from '../db';
import { forbidden, HttpError, intParam, notFound, parse, zDate, zId } from '../http';
import { logActivity, managersOf, notify, userName } from '../notify';
import { changed } from '../realtime';
import { afterTaskChange, createsCycle, eventName, loadTask, loadTasks, taskLink, taskRefs } from '../services';

export const tasksRouter = Router();

const zDept = z.enum(DEPT_IDS as [string, ...string[]]);
const zStatus = z.enum(['todo', 'in_progress', 'review', 'done']);
const zPriority = z.enum(['low', 'medium', 'high', 'urgent']);
const zChecklist = z
  .array(z.object({ id: z.string().max(40).optional(), text: z.string().trim().min(1).max(300), done: z.boolean().default(false) }))
  .max(100);

const withIds = (list: z.infer<typeof zChecklist>) => list.map((c) => ({ ...c, id: c.id || crypto.randomUUID().slice(0, 8) }));

tasksRouter.get('/tasks', (req, res) => {
  const where: string[] = [];
  const params: unknown[] = [];
  if (req.query.eventId) {
    where.push('event_id = ?');
    params.push(intParam(req.query.eventId));
  }
  if (req.query.department) {
    where.push('department = ?');
    params.push(String(req.query.department));
  }
  if (req.query.assigneeId) {
    where.push('assignee_id = ?');
    params.push(intParam(req.query.assigneeId));
  }
  if (req.query.open === '1') where.push(`status <> 'done'`);
  if (req.query.activeEvents === '1') where.push('(event_id IS NULL OR event_id IN (SELECT id FROM events WHERE archived = 0))');
  res.json(loadTasks(where.join(' AND ') || '1=1', ...params));
});

// Everything the signed-in person should look at, in one request.
tasksRouter.get('/me/work', (req, res) => {
  const me = req.user!;
  const active = '(event_id IS NULL OR event_id IN (SELECT id FROM events WHERE archived = 0))';
  const assigned = loadTasks(`assignee_id = ? AND ${active}`, me.id);
  const queue = me.department
    ? loadTasks(`department = ? AND assignee_id IS NULL AND status <> 'done' AND ${active}`, me.department)
    : loadTasks(`assignee_id IS NULL AND status <> 'done' AND priority IN ('high','urgent') AND ${active}`);
  // What my blocked tasks are waiting on, so the UI can say it in plain words.
  const waitingOn = taskRefs([...new Set(assigned.flatMap((t) => t.blockedBy))]);
  res.json({ assigned, queue, waitingOn });
});

tasksRouter.get('/tasks/:id', (req, res) => {
  const t = loadTask(intParam(req.params.id));
  if (!t) throw notFound('Task');
  const detail: TaskDetail = {
    ...t,
    dependencies: taskRefs(t.dependsOn),
    dependents: taskRefs(t.blocking),
    comments: sql
      .all('SELECT * FROM task_comments WHERE task_id = ? ORDER BY id', t.id)
      .map((c) => ({ id: c.id, taskId: c.task_id, userId: c.user_id, body: c.body, createdAt: c.created_at })),
    eventName: eventName(t.eventId) || null,
  };
  res.json(detail);
});

const zTaskCreate = z.object({
  eventId: zId.nullable().default(null),
  department: zDept,
  title: z.string().trim().min(2).max(200),
  description: z.string().max(8000).default(''),
  status: zStatus.default('todo'),
  priority: zPriority.default('medium'),
  assigneeId: zId.nullable().default(null),
  dueDate: zDate.default(null),
  checklist: zChecklist.default([]),
  dependsOn: z.array(zId).max(50).default([]),
  kind: z.enum(['task', 'request']).default('task'),
  requestedByDept: zDept.nullable().default(null),
  sourceItemId: zId.nullable().default(null),
});

export function createTask(input: z.infer<typeof zTaskCreate>, actorId: number) {
  return tx(() => {
    const id = sql.insert('tasks', {
      event_id: input.eventId,
      department: input.department,
      title: input.title,
      description: input.description,
      status: input.status,
      priority: input.priority,
      assignee_id: input.assigneeId,
      due_date: input.dueDate,
      checklist: JSON.stringify(withIds(input.checklist)),
      kind: input.kind,
      requested_by_dept: input.requestedByDept,
      source_item_id: input.sourceItemId,
      created_by: actorId,
      completed_at: input.status === 'done' ? nowIso() : null,
    });
    for (const dep of input.dependsOn) sql.run('INSERT OR IGNORE INTO task_deps (task_id, depends_on) VALUES (?, ?)', id, dep);
    const row = sql.get('SELECT * FROM tasks WHERE id = ?', id);
    afterTaskChange(null, row, actorId);
    if (input.kind === 'request') {
      const from = deptById(input.requestedByDept)?.name ?? 'Another department';
      notify(
        managersOf(input.department as any),
        {
          type: 'request',
          title: `${from} requested: ${input.title}`,
          body: input.dueDate ? `Needed by ${input.dueDate}.` : 'Open it to see the brief.',
          link: taskLink(row),
          eventId: input.eventId,
        },
        actorId,
      );
    }
    logActivity(input.eventId, actorId, `created “${input.title}” for ${deptById(input.department)?.name}`, taskLink(row));
    return id;
  });
}

tasksRouter.post('/tasks', (req, res) => {
  const body = parse(zTaskCreate, req.body);
  if (body.assigneeId && body.assigneeId !== req.user!.id && !canAssignIn(req.user!, body.department))
    throw forbidden('Only that department’s manager can assign this task to someone else.');
  const id = createTask(body, req.user!.id);
  changed('tasks', 'events');
  res.json(loadTask(id));
});

tasksRouter.patch('/tasks/:id', (req, res) => {
  const id = intParam(req.params.id);
  const before = sql.get('SELECT * FROM tasks WHERE id = ?', id);
  if (!before) throw notFound('Task');
  const body = parse(
    z.object({
      department: zDept.optional(),
      title: z.string().trim().min(2).max(200).optional(),
      description: z.string().max(8000).optional(),
      status: zStatus.optional(),
      priority: zPriority.optional(),
      assigneeId: zId.nullable().optional(),
      dueDate: zDate.optional(),
      checklist: zChecklist.optional(),
    }),
    req.body,
  );
  const actor = req.user!;
  if (!canManageTask(actor, { department: before.department, createdBy: before.created_by })) {
    const sent = Object.entries(body).filter(([, v]) => v !== undefined).map(([k]) => k);
    const mine = before.assignee_id === actor.id && sent.every((k) => k === 'status' || k === 'checklist');
    // "Take it": a member picks up an unassigned task of their own department.
    const taking = !before.assignee_id && before.department === actor.department && body.assigneeId === actor.id && sent.length === 1;
    if (!mine && !taking) throw forbidden('You can only update the progress of tasks assigned to you.');
  }
  sql.update('tasks', id, {
    department: body.department,
    title: body.title,
    description: body.description,
    status: body.status,
    priority: body.priority,
    assignee_id: body.assigneeId,
    due_date: body.dueDate,
    checklist: body.checklist ? JSON.stringify(withIds(body.checklist)) : undefined,
    updated_at: nowIso(),
    completed_at: body.status === undefined ? undefined : body.status === 'done' ? (before.completed_at ?? nowIso()) : null,
  });
  const after = sql.get('SELECT * FROM tasks WHERE id = ?', id);
  afterTaskChange(before, after, req.user!.id);
  if (body.status && body.status !== before.status && body.status !== 'done')
    logActivity(after.event_id, req.user!.id, `moved “${after.title}” to ${body.status.replace('_', ' ')}`, taskLink(after));
  changed('tasks', 'events', 'content');
  res.json(loadTask(id));
});

tasksRouter.delete('/tasks/:id', (req, res) => {
  const id = intParam(req.params.id);
  const t = sql.get('SELECT * FROM tasks WHERE id = ?', id);
  if (!t) throw notFound('Task');
  const me = req.user!;
  if (!canManageTask(me, { department: t.department, createdBy: t.created_by })) throw forbidden('Only the department manager or the task creator can delete a task.');
  sql.run('DELETE FROM tasks WHERE id = ?', id);
  sql.run('UPDATE board_items SET task_id = NULL WHERE task_id = ?', id);
  logActivity(t.event_id, me.id, `deleted “${t.title}”`);
  changed('tasks', 'events', 'board');
  res.json({ ok: true });
});

// Replace the full list of dependencies of a task (with cycle detection).
tasksRouter.put('/tasks/:id/deps', (req, res) => {
  const id = intParam(req.params.id);
  const t = sql.get('SELECT department, created_by FROM tasks WHERE id = ?', id);
  if (!t) throw notFound('Task');
  if (!canManageTask(req.user!, { department: t.department, createdBy: t.created_by })) throw forbidden('Only the department manager can change dependencies.');
  const { dependsOn } = parse(z.object({ dependsOn: z.array(zId).max(50) }), req.body);
  tx(() => {
    sql.run('DELETE FROM task_deps WHERE task_id = ?', id);
    for (const dep of dependsOn) {
      if (createsCycle(id, dep)) {
        const name = sql.get<{ title: string }>('SELECT title FROM tasks WHERE id = ?', dep)?.title;
        throw new HttpError(400, `“${name}” already depends on this task — that would create a loop.`);
      }
      sql.run('INSERT OR IGNORE INTO task_deps (task_id, depends_on) VALUES (?, ?)', id, dep);
    }
  });
  changed('tasks', 'events');
  res.json(loadTask(id));
});

tasksRouter.post('/tasks/:id/comments', (req, res) => {
  const id = intParam(req.params.id);
  const t = sql.get('SELECT * FROM tasks WHERE id = ?', id);
  if (!t) throw notFound('Task');
  const { body } = parse(z.object({ body: z.string().trim().min(1).max(4000) }), req.body);
  sql.insert('task_comments', { task_id: id, user_id: req.user!.id, body });
  sql.run('UPDATE tasks SET updated_at = ? WHERE id = ?', nowIso(), id);
  const participants = sql.all<{ user_id: number }>('SELECT DISTINCT user_id FROM task_comments WHERE task_id = ?', id).map((r) => r.user_id);
  const mentioned = sql
    .all<{ id: number; name: string }>('SELECT id, name FROM users WHERE active = 1')
    .filter((u) => body.toLowerCase().includes('@' + u.name.split(' ')[0].toLowerCase()))
    .map((u) => u.id);
  notify(
    [t.assignee_id, t.created_by, ...participants, ...mentioned],
    {
      type: 'comment',
      title: `${userName(req.user!.id)} commented on “${t.title}”`,
      body: body.slice(0, 160),
      link: taskLink(t),
      eventId: t.event_id,
    },
    req.user!.id,
  );
  changed('tasks');
  res.json({ ok: true });
});
