// Business logic shared by several routes: tasks with dependencies, event gates
// and department readiness.
import {
  DEPT_IDS,
  DEPT_REQUIRES,
  FUNDED_STAGES,
  GATES,
  deptById,
  type DeptId,
  type GateId,
} from '../shared/constants';
import type { DeptReadiness, EventDetail, EventSummary, GateState, Task, TaskRef } from '../shared/types';
import { parseJson, sql, today } from './db';
import { notify, managersOf, userName, logActivity } from './notify';
import { changed } from './realtime';

// ---------------------------------------------------------------- tasks
const placeholders = (n: number) => Array(n).fill('?').join(',');

export function loadTasks(where = '1=1', ...params: unknown[]): Task[] {
  const rows = sql.all(`SELECT * FROM tasks WHERE ${where} ORDER BY (due_date IS NULL), due_date, id`, ...params);
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id as number);
  const ph = placeholders(ids.length);
  const deps = sql.all<{ task_id: number; depends_on: number; status: string }>(
    `SELECT d.task_id, d.depends_on, t.status FROM task_deps d JOIN tasks t ON t.id = d.depends_on WHERE d.task_id IN (${ph})`,
    ...ids,
  );
  const dependents = sql.all<{ task_id: number; depends_on: number }>(
    `SELECT task_id, depends_on FROM task_deps WHERE depends_on IN (${ph})`,
    ...ids,
  );
  const comments = sql.all<{ task_id: number; n: number }>(
    `SELECT task_id, COUNT(*) AS n FROM task_comments WHERE task_id IN (${ph}) GROUP BY task_id`,
    ...ids,
  );
  const cc = new Map(comments.map((c) => [c.task_id, c.n]));
  return rows.map((r) => {
    const mine = deps.filter((d) => d.task_id === r.id);
    return {
      id: r.id,
      eventId: r.event_id ?? null,
      department: r.department,
      title: r.title,
      description: r.description,
      status: r.status,
      priority: r.priority,
      assigneeId: r.assignee_id ?? null,
      dueDate: r.due_date ?? null,
      checklist: parseJson(r.checklist, []),
      kind: r.kind,
      requestedByDept: r.requested_by_dept ?? null,
      templateKey: r.template_key ?? null,
      sourceItemId: r.source_item_id ?? null,
      createdBy: r.created_by ?? null,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      completedAt: r.completed_at ?? null,
      dependsOn: mine.map((d) => d.depends_on),
      blockedBy: mine.filter((d) => d.status !== 'done').map((d) => d.depends_on),
      blocking: dependents.filter((d) => d.depends_on === r.id).map((d) => d.task_id),
      commentCount: cc.get(r.id) ?? 0,
    } satisfies Task;
  });
}

export const loadTask = (id: number) => loadTasks('id = ?', id)[0];

export function taskRefs(ids: number[]): TaskRef[] {
  if (!ids.length) return [];
  return sql
    .all(`SELECT id, title, department, status, assignee_id, due_date FROM tasks WHERE id IN (${placeholders(ids.length)})`, ...ids)
    .map((r) => ({
      id: r.id,
      title: r.title,
      department: r.department,
      status: r.status,
      assigneeId: r.assignee_id ?? null,
      dueDate: r.due_date ?? null,
    }));
}

/** Would adding "task depends on candidate" create a cycle? */
export function createsCycle(taskId: number, candidate: number): boolean {
  if (taskId === candidate) return true;
  const seen = new Set<number>();
  const stack = [candidate];
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === taskId) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const r of sql.all<{ depends_on: number }>('SELECT depends_on FROM task_deps WHERE task_id = ?', cur)) stack.push(r.depends_on);
  }
  return false;
}

export const taskLink = (t: { id: number; event_id?: number | null; eventId?: number | null }) => {
  const ev = t.event_id ?? t.eventId;
  return ev ? `/events/${ev}/tasks?task=${t.id}` : `/?task=${t.id}`;
};

/**
 * Side effects after a task changes: unblock notifications, Media content
 * waiting on a design request, assignment notifications.
 */
export function afterTaskChange(before: any | null, after: any, actorId: number) {
  const becameDone = after.status === 'done' && before?.status !== 'done';
  const actor = userName(actorId);

  if (after.assignee_id && after.assignee_id !== before?.assignee_id) {
    notify(
      [after.assignee_id],
      {
        type: 'assigned',
        title: `${actor} assigned you “${after.title}”`,
        body: after.due_date ? `Due ${after.due_date}` : '',
        link: taskLink(after),
        eventId: after.event_id,
      },
      actorId,
    );
  }

  if (becameDone) {
    logActivity(after.event_id, actorId, `completed “${after.title}”`, taskLink(after));
    // Who was waiting on this task?
    const dependents = sql.all(
      `SELECT t.* FROM task_deps d JOIN tasks t ON t.id = d.task_id WHERE d.depends_on = ? AND t.status <> 'done'`,
      after.id,
    );
    for (const dep of dependents) {
      const remaining = sql.get<{ n: number }>(
        `SELECT COUNT(*) AS n FROM task_deps d JOIN tasks t ON t.id = d.depends_on WHERE d.task_id = ? AND t.status <> 'done'`,
        dep.id,
      )!.n;
      const who = dep.assignee_id ? [dep.assignee_id] : managersOf(dep.department);
      const fromDept = deptById(after.department)?.name ?? after.department;
      notify(
        who,
        remaining === 0
          ? {
              type: 'unblocked',
              title: `You can start “${dep.title}”`,
              body: `${fromDept} finished “${after.title}”. Nothing is blocking this task anymore.`,
              link: taskLink(dep),
              eventId: dep.event_id,
            }
          : {
              type: 'progress',
              title: `“${after.title}” is done`,
              body: `“${dep.title}” still waits on ${remaining} other task${remaining > 1 ? 's' : ''}.`,
              link: taskLink(dep),
              eventId: dep.event_id,
            },
        actorId,
      );
    }
    // Media content waiting on this design request becomes ready.
    const contents = sql.all(`SELECT * FROM content_items WHERE design_task_id = ? AND status = 'waiting_design'`, after.id);
    for (const c of contents) {
      sql.run(`UPDATE content_items SET status = 'ready', updated_at = ? WHERE id = ?`, new Date().toISOString(), c.id);
      notify(
        [c.owner_id, after.created_by, ...managersOf('media')],
        {
          type: 'design_delivered',
          title: `Design delivered “${c.title}”`,
          body: 'The content item is now ready to schedule.',
          link: `/events/${c.event_id}/media?item=${c.id}`,
          eventId: c.event_id,
        },
        actorId,
      );
    }
    if (contents.length) changed('content');
  }
}

// ---------------------------------------------------------------- events
function gatesOf(ev: any, funded: boolean): GateState[] {
  const map: Record<GateId, string | null> = {
    concept: ev.concept_locked_at,
    sponsoring_file: ev.sponsoring_file_url ? ev.concept_locked_at ?? ev.created_at : null,
    funding: funded ? 'yes' : null,
    brand_kit: ev.brand_kit_published_at,
    needs: ev.needs_approved_at,
    run_of_show: ev.run_of_show_final_at,
  };
  return GATES.map((g) => ({ id: g.id, done: !!map[g.id], doneAt: map[g.id] && map[g.id] !== 'yes' ? map[g.id] : null }));
}

export function eventSummaries(where = '1=1', ...params: unknown[]): EventSummary[] {
  const rows = sql.all(`SELECT * FROM events WHERE ${where} ORDER BY start_date`, ...params);
  if (!rows.length) return [];
  const t = today();
  const taskStats = new Map(
    sql
      .all(
        `SELECT event_id, COUNT(*) AS total, SUM(status = 'done') AS done,
                SUM(status <> 'done' AND due_date < ?) AS overdue
           FROM tasks WHERE event_id IS NOT NULL GROUP BY event_id`,
        t,
      )
      .map((r) => [r.event_id, r]),
  );
  const blocked = new Map(
    sql
      .all(
        `SELECT t.event_id, COUNT(DISTINCT t.id) AS n FROM tasks t
           JOIN task_deps d ON d.task_id = t.id JOIN tasks dt ON dt.id = d.depends_on
          WHERE t.status <> 'done' AND dt.status <> 'done' GROUP BY t.event_id`,
      )
      .map((r) => [r.event_id, r.n]),
  );
  const funding = new Map(
    sql
      .all(
        `SELECT event_id,
                SUM(CASE WHEN stage IN (${FUNDED_STAGES.map(() => '?').join(',')}) THEN amount ELSE 0 END) AS secured,
                SUM(CASE WHEN stage = 'confirmed' THEN amount ELSE 0 END) AS confirmed,
                SUM(stage IN (${FUNDED_STAGES.map(() => '?').join(',')})) AS funded_count
           FROM event_sponsors GROUP BY event_id`,
        ...FUNDED_STAGES,
        ...FUNDED_STAGES,
      )
      .map((r) => [r.event_id, r]),
  );
  const spend = new Map(
    sql.all(`SELECT event_id, SUM(quantity * unit_cost) AS total FROM needs GROUP BY event_id`).map((r) => [r.event_id, r.total]),
  );
  return rows.map((ev) => {
    const ts = taskStats.get(ev.id);
    const f = funding.get(ev.id);
    return {
      id: ev.id,
      name: ev.name,
      type: ev.type,
      description: ev.description,
      idea: ev.idea,
      theme: ev.theme,
      venue: ev.venue,
      startDate: ev.start_date,
      endDate: ev.end_date,
      expectedAttendees: ev.expected_attendees,
      fundingGoal: ev.funding_goal,
      sponsoringFileUrl: ev.sponsoring_file_url,
      color: ev.color,
      archived: !!ev.archived,
      createdBy: ev.created_by ?? null,
      createdAt: ev.created_at,
      gates: gatesOf(ev, (f?.funded_count ?? 0) > 0),
      stats: {
        tasksTotal: ts?.total ?? 0,
        tasksDone: ts?.done ?? 0,
        tasksOverdue: ts?.overdue ?? 0,
        tasksBlocked: blocked.get(ev.id) ?? 0,
        fundingSecured: f?.secured ?? 0,
        fundingConfirmed: f?.confirmed ?? 0,
        plannedSpend: Math.round(spend.get(ev.id) ?? 0),
      },
    };
  });
}

export function eventDetail(id: number): EventDetail | undefined {
  const ev = eventSummaries('id = ?', id)[0];
  if (!ev) return undefined;
  const t = today();
  const byDept = new Map(
    sql
      .all(
        `SELECT department, COUNT(*) AS total, SUM(status = 'done') AS done, SUM(status <> 'done' AND due_date < ?) AS overdue
           FROM tasks WHERE event_id = ? GROUP BY department`,
        t,
        id,
      )
      .map((r) => [r.department, r]),
  );
  const blockedByDept = new Map(
    sql
      .all(
        `SELECT t.department, COUNT(DISTINCT t.id) AS n FROM tasks t
           JOIN task_deps d ON d.task_id = t.id JOIN tasks dt ON dt.id = d.depends_on
          WHERE t.event_id = ? AND t.status <> 'done' AND dt.status <> 'done' GROUP BY t.department`,
        id,
      )
      .map((r) => [r.department, r.n]),
  );
  const done = new Set(ev.gates.filter((g) => g.done).map((g) => g.id));
  const readiness: DeptReadiness[] = DEPT_IDS.map((d: DeptId) => {
    const waitingOn = DEPT_REQUIRES[d].filter((g) => !done.has(g));
    const s = byDept.get(d);
    return {
      department: d,
      ready: waitingOn.length === 0,
      waitingOn,
      total: s?.total ?? 0,
      done: s?.done ?? 0,
      overdue: s?.overdue ?? 0,
      blocked: blockedByDept.get(d) ?? 0,
    };
  });
  return { ...ev, readiness };
}

export function eventName(id: number | null | undefined) {
  return id ? (sql.get<{ name: string }>('SELECT name FROM events WHERE id = ?', id)?.name ?? '') : '';
}

export function hasFunding(eventId: number) {
  return (
    (sql.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM event_sponsors WHERE event_id = ? AND stage IN (${FUNDED_STAGES.map(() => '?').join(',')})`,
      eventId,
      ...FUNDED_STAGES,
    )?.n ?? 0) > 0
  );
}
