// Playbooks: anyone signed in can read them (to start an event);
// super admins create, edit and delete them. Events already created never change.
import { Router } from 'express';
import { z } from 'zod';
import { DEPT_IDS, EVENT_TYPES } from '../../shared/constants';
import { requireAdmin } from '../auth';
import { parseJson, sql, tx } from '../db';
import { HttpError, intParam, notFound, parse, parsePatch, zId } from '../http';
import { listPlaybooks, toPlaybookTask } from '../playbooks';
import { changed } from '../realtime';

export const playbooksRouter = Router();

const zTypes = z.array(z.enum(EVENT_TYPES.map((t) => t.id) as [string, ...string[]]));
const zName = z.string().trim().min(2).max(80);

const zTask = z.object({
  dept: z.enum(DEPT_IDS as [string, ...string[]]),
  title: z.string().trim().min(2).max(200),
  description: z.string().max(4000).default(''),
  offsetDays: z.number().int().min(-365).max(90).default(-14),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
  checklist: z.array(z.string().trim().min(1).max(300)).max(50).default([]),
  dependsOn: z.array(zId).max(30).default([]),
});

const findPlaybook = (id: number) => {
  const p = sql.get('SELECT * FROM playbooks WHERE id = ?', id);
  if (!p) throw notFound('Playbook');
  return p;
};
const freeName = (name: string, except = 0) => {
  if (sql.get('SELECT id FROM playbooks WHERE name = ? AND id <> ?', name, except)) throw new HttpError(409, 'Another playbook already has this name.');
};
/** Each event type has at most one default playbook. */
const takeDefaults = (playbookId: number, types: string[]) => {
  for (const other of sql.all('SELECT id, default_types FROM playbooks WHERE id <> ?', playbookId)) {
    const kept = parseJson<string[]>(other.default_types, []).filter((t) => !types.includes(t));
    sql.run('UPDATE playbooks SET default_types = ? WHERE id = ?', JSON.stringify(kept), other.id);
  }
};

playbooksRouter.get('/playbooks', (_req, res) => res.json(listPlaybooks()));

playbooksRouter.post('/playbooks', requireAdmin, (req, res) => {
  const b = parse(z.object({ name: zName, description: z.string().max(500).default(''), defaultTypes: zTypes.default([]), copyFrom: zId.nullable().default(null) }), req.body);
  freeName(b.name);
  if (b.copyFrom) findPlaybook(b.copyFrom);
  const id = tx(() => {
    const id = sql.insert('playbooks', { name: b.name, description: b.description, default_types: JSON.stringify(b.defaultTypes), created_by: req.user!.id });
    takeDefaults(id, b.defaultTypes);
    if (b.copyFrom) {
      const rows = sql.all('SELECT * FROM playbook_tasks WHERE playbook_id = ? ORDER BY id', b.copyFrom);
      const ids = new Map<number, number>();
      for (const { id: old, playbook_id: _, ...row } of rows) ids.set(old, sql.insert('playbook_tasks', { ...row, playbook_id: id, depends_on: '[]' }));
      for (const r of rows)
        sql.run('UPDATE playbook_tasks SET depends_on = ? WHERE id = ?', JSON.stringify(parseJson<number[]>(r.depends_on, []).map((d) => ids.get(d)).filter(Boolean)), ids.get(r.id));
    }
    return id;
  });
  changed('playbook');
  res.json(listPlaybooks().find((p) => p.id === id));
});

playbooksRouter.patch('/playbooks/:id', requireAdmin, (req, res) => {
  const id = intParam(req.params.id);
  findPlaybook(id);
  const b = parsePatch(z.object({ name: zName, description: z.string().max(500), defaultTypes: zTypes }), req.body);
  if (b.name) freeName(b.name, id);
  tx(() => {
    sql.update('playbooks', id, { name: b.name, description: b.description, default_types: b.defaultTypes ? JSON.stringify(b.defaultTypes) : undefined });
    if (b.defaultTypes) takeDefaults(id, b.defaultTypes);
  });
  changed('playbook');
  res.json(listPlaybooks().find((p) => p.id === id));
});

playbooksRouter.delete('/playbooks/:id', requireAdmin, (req, res) => {
  const id = intParam(req.params.id);
  findPlaybook(id);
  sql.run('DELETE FROM playbooks WHERE id = ?', id);
  changed('playbook', 'retro');
  res.json({ ok: true });
});

// ---------------------------------------------------------------- tasks inside a playbook
/** Dependencies must be tasks of the same playbook and must never form a loop. */
function checkDeps(playbookId: number, taskId: number | null, deps: number[]) {
  const graph = new Map(
    sql.all('SELECT id, depends_on FROM playbook_tasks WHERE playbook_id = ?', playbookId).map((r) => [r.id as number, parseJson<number[]>(r.depends_on, [])]),
  );
  if (deps.some((d) => !graph.has(d))) throw new HttpError(400, 'A task can only wait on tasks of the same playbook.');
  if (!taskId) return;
  const seen = new Set<number>();
  const stack = [...deps];
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === taskId) throw new HttpError(400, 'These dependencies would make tasks wait on each other in a loop.');
    if (seen.has(cur)) continue;
    seen.add(cur);
    stack.push(...(graph.get(cur) ?? []));
  }
}

const taskRow = (b: Partial<z.infer<typeof zTask>>) => ({
  dept: b.dept,
  title: b.title,
  description: b.description,
  offset_days: b.offsetDays,
  priority: b.priority,
  checklist: b.checklist ? JSON.stringify(b.checklist) : undefined,
  depends_on: b.dependsOn ? JSON.stringify([...new Set(b.dependsOn)]) : undefined,
});
const taskById = (id: number) => toPlaybookTask(sql.get('SELECT * FROM playbook_tasks WHERE id = ?', id));

playbooksRouter.post('/playbooks/:id/tasks', requireAdmin, (req, res) => {
  const playbookId = intParam(req.params.id);
  findPlaybook(playbookId);
  const b = parse(zTask, req.body);
  checkDeps(playbookId, null, b.dependsOn);
  const id = sql.insert('playbook_tasks', { playbook_id: playbookId, ...taskRow(b) });
  changed('playbook');
  res.json(taskById(id));
});

playbooksRouter.patch('/playbook-tasks/:id', requireAdmin, (req, res) => {
  const id = intParam(req.params.id);
  const row = sql.get('SELECT * FROM playbook_tasks WHERE id = ?', id);
  if (!row) throw notFound('Task');
  const b = parsePatch(zTask, req.body);
  if (b.dependsOn) checkDeps(row.playbook_id, id, b.dependsOn);
  sql.update('playbook_tasks', id, taskRow(b));
  changed('playbook');
  res.json(taskById(id));
});

playbooksRouter.delete('/playbook-tasks/:id', requireAdmin, (req, res) => {
  const id = intParam(req.params.id);
  const row = sql.get('SELECT * FROM playbook_tasks WHERE id = ?', id);
  if (!row) throw notFound('Task');
  tx(() => {
    sql.run('DELETE FROM playbook_tasks WHERE id = ?', id);
    for (const other of sql.all('SELECT id, depends_on FROM playbook_tasks WHERE playbook_id = ?', row.playbook_id)) {
      const deps = parseJson<number[]>(other.depends_on, []);
      if (deps.includes(id)) sql.run('UPDATE playbook_tasks SET depends_on = ? WHERE id = ?', JSON.stringify(deps.filter((d) => d !== id)), other.id);
    }
  });
  changed('playbook', 'retro');
  res.json({ ok: true });
});

// Turn a retrospective action into a task of a playbook.
playbooksRouter.post('/retro/:id/playbook', requireAdmin, (req, res) => {
  const r = sql.get('SELECT r.*, e.name AS event_name FROM retro_items r JOIN events e ON e.id = r.event_id WHERE r.id = ?', intParam(req.params.id));
  if (!r) throw notFound();
  const b = parse(zTask.omit({ dependsOn: true }).extend({ playbookId: zId }), req.body);
  findPlaybook(b.playbookId);
  const id = tx(() => {
    const id = sql.insert('playbook_tasks', {
      playbook_id: b.playbookId,
      ...taskRow({ ...b, description: b.description || `Learned at ${r.event_name}: ${r.text}` }),
    });
    sql.run('UPDATE retro_items SET added_task_id = ? WHERE id = ?', id, r.id);
    return id;
  });
  changed('playbook', 'retro');
  res.json(taskById(id));
});
