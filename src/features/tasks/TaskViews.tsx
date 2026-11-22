import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { DEPARTMENTS, deptById, TASK_STATUSES, type DeptId, type TaskStatus } from '../../../shared/constants';
import type { Task } from '../../../shared/types';
import { Avatar, confirmDialog, cssVar, DeptIcon, DeptTag, Due, Empty, Icon, StatusTag } from '../../components/ui';
import { api } from '../../lib/api';
import { addDays, fmtDate, isoOf, parseDay, todayIso } from '../../lib/format';
import { useMut, useUserMap } from '../../lib/queries';
import { BlockedNote, TaskCard } from './TaskCard';

export type TaskView = 'status' | 'department' | 'list' | 'timeline';

export const VIEW_OPTIONS: { id: TaskView; label: string; icon: string }[] = [
  { id: 'department', label: 'Departments', icon: 'view_week' },
  { id: 'status', label: 'Board', icon: 'view_kanban' },
  { id: 'list', label: 'List', icon: 'view_list' },
  { id: 'timeline', label: 'Timeline', icon: 'calendar_view_week' },
];

function useOpenTask() {
  const navigate = useNavigate();
  return (t: Task) => navigate({ search: `?task=${t.id}` });
}

export function TaskViews({
  tasks,
  view,
  eventNames,
  endDate,
}: {
  tasks: Task[];
  view: TaskView;
  eventNames?: Map<number, string>;
  endDate?: string;
}) {
  const all = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);
  if (!tasks.length) return <Empty icon="task_alt" title="No tasks here" body="Create a task, or turn brainstorm stickies into tasks for each department." />;
  if (view === 'status') return <StatusBoard tasks={tasks} all={all} eventNames={eventNames} />;
  if (view === 'department') return <DepartmentBoard tasks={tasks} all={all} eventNames={eventNames} />;
  if (view === 'timeline') return <Timeline tasks={tasks} endDate={endDate} />;
  return <TaskList tasks={tasks} all={all} eventNames={eventNames} />;
}

const sortTasks = (a: Task, b: Task) => {
  const ab = a.blockedBy.length > 0 ? 1 : 0;
  const bb = b.blockedBy.length > 0 ? 1 : 0;
  if (ab !== bb) return ab - bb;
  return (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999');
};

function StatusBoard({ tasks, all, eventNames }: { tasks: Task[]; all: Map<number, Task>; eventNames?: Map<number, string> }) {
  const open = useOpenTask();
  const [over, setOver] = useState<TaskStatus | null>(null);
  const patch = useMut(({ id, status }: { id: number; status: TaskStatus }) => api.patch(`/tasks/${id}`, { status }), { invalidate: ['tasks', 'events'] });

  const drop = async (status: TaskStatus, id: number) => {
    setOver(null);
    const t = all.get(id);
    if (!t || t.status === status) return;
    if (t.blockedBy.length && status !== 'todo') {
      const ok = await confirmDialog({
        title: 'This task is still blocked',
        body: `“${t.title}” waits on ${t.blockedBy.length} unfinished task(s). Move it to “${TASK_STATUSES.find((s) => s.id === status)!.label}” anyway?`,
        confirm: 'Move anyway',
      });
      if (!ok) return;
    }
    patch.mutate({ id, status });
  };

  return (
    <div className="kanban">
      {TASK_STATUSES.map((s) => {
        const list = tasks.filter((t) => t.status === s.id).sort(sortTasks);
        return (
          <div
            key={s.id}
            className={`kcol ${over === s.id ? 'drop' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(s.id);
            }}
            onDragLeave={() => setOver(null)}
            onDrop={(e) => drop(s.id, Number(e.dataTransfer.getData('text/task')))}
          >
            <div className="kcol-head">
              <Icon name={s.icon} size={18} style={{ color: s.color }} />
              {s.label}
              <span className="count">{list.length}</span>
            </div>
            {list.map((t) => (
              <TaskCard key={t.id} task={t} all={all} onOpen={open} draggable eventName={eventNames?.get(t.eventId ?? 0)} />
            ))}
          </div>
        );
      })}
    </div>
  );
}

function DepartmentBoard({ tasks, all, eventNames }: { tasks: Task[]; all: Map<number, Task>; eventNames?: Map<number, string> }) {
  const open = useOpenTask();
  const [showDone, setShowDone] = useState(false);
  const depts = DEPARTMENTS.filter((d) => tasks.some((t) => t.department === d.id));
  return (
    <div className="col" style={{ gap: 8 }}>
      <label className="row small muted" style={{ alignSelf: 'flex-end', cursor: 'pointer' }}>
        <input type="checkbox" className="check" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />
        Show completed
      </label>
      <div className="kanban">
        {depts.map((d) => {
          const mine = tasks.filter((t) => t.department === d.id);
          const done = mine.filter((t) => t.status === 'done').length;
          const list = mine.filter((t) => showDone || t.status !== 'done').sort(sortTasks);
          return (
            <div key={d.id} className="kcol">
              <div className="kcol-head">
                <DeptIcon dept={d.id} />
                <span className="ellipsis grow">{d.name}</span>
                <span className="count">
                  {done}/{mine.length}
                </span>
              </div>
              <div className="progress" style={{ ...cssVar('--c', d.color), margin: '0 8px 4px' }}>
                <span style={{ width: `${mine.length ? (done / mine.length) * 100 : 0}%` }} />
              </div>
              {list.map((t) => (
                <TaskCard key={t.id} task={t} all={all} onOpen={open} showDept={false} eventName={eventNames?.get(t.eventId ?? 0)} />
              ))}
              {list.length === 0 && <p className="small faint" style={{ padding: 8 }}>All done here.</p>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TaskList({ tasks, all, eventNames }: { tasks: Task[]; all: Map<number, Task>; eventNames?: Map<number, string> }) {
  const open = useOpenTask();
  const users = useUserMap();
  const groups = DEPARTMENTS.map((d) => ({ d, list: tasks.filter((t) => t.department === d.id).sort(sortTasks) })).filter((g) => g.list.length);
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Task</th>
            <th className="hide-sm">Status</th>
            <th className="hide-sm">Assignee</th>
            <th>Due</th>
          </tr>
        </thead>
        <tbody>
          {groups.map(({ d, list }) => (
            <DeptRows key={d.id} dept={d.id} count={list.length}>
              {list.map((t) => (
                <tr key={t.id} className="click" onClick={() => open(t)}>
                  <td style={{ maxWidth: 520 }}>
                    <div className="col" style={{ gap: 2, padding: '4px 0' }}>
                      <span className={t.status === 'done' ? 'faint' : ''} style={t.status === 'done' ? { textDecoration: 'line-through' } : undefined}>
                        {t.title}
                      </span>
                      <BlockedNote task={t} all={all} />
                      {eventNames && t.eventId && <span className="small faint">{eventNames.get(t.eventId)}</span>}
                    </div>
                  </td>
                  <td className="hide-sm">
                    <StatusTag status={t.status} />
                  </td>
                  <td className="hide-sm">
                    <span className="row">
                      <Avatar user={t.assigneeId ? users.get(t.assigneeId) : null} size={24} />
                      <span className="small ellipsis">{t.assigneeId ? users.get(t.assigneeId)?.name : ''}</span>
                    </span>
                  </td>
                  <td>
                    <Due date={t.dueDate} done={t.status === 'done'} />
                  </td>
                </tr>
              ))}
            </DeptRows>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DeptRows({ dept, count, children }: { dept: DeptId; count: number; children: React.ReactNode }) {
  return (
    <>
      <tr>
        <td colSpan={4} style={{ background: 'var(--surface-1)', padding: '8px 12px' }}>
          <span className="row strong">
            <DeptIcon dept={dept} />
            {deptById(dept)?.name}
            <span className="faint small" style={{ fontWeight: 400 }}>
              {count}
            </span>
          </span>
        </td>
      </tr>
      {children}
    </>
  );
}

/** Week-by-week grid: departments as lanes, tasks placed by due date. */
function Timeline({ tasks, endDate }: { tasks: Task[]; endDate?: string }) {
  const open = useOpenTask();
  const dated = tasks.filter((t) => t.dueDate);
  const min = [todayIso(), ...dated.map((t) => t.dueDate!)].sort()[0];
  const max = [endDate ?? todayIso(14), ...dated.map((t) => t.dueDate!)].sort().at(-1)!;
  const start = (() => {
    const d = parseDay(min);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // Monday
    return isoOf(d);
  })();
  const weeks: string[] = [];
  for (let w = start; w <= max && weeks.length < 30; w = addDays(w, 7)) weeks.push(w);
  const weekOf = (iso: string) => Math.min(weeks.length - 1, Math.floor((parseDay(iso).getTime() - parseDay(start).getTime()) / (7 * 864e5)));
  const today = todayIso();
  const depts = DEPARTMENTS.filter((d) => tasks.some((t) => t.department === d.id));

  return (
    <div className="table-wrap">
      <div style={{ display: 'grid', gridTemplateColumns: `180px repeat(${weeks.length}, minmax(150px, 1fr))`, minWidth: 180 + weeks.length * 150 }}>
        <div style={{ position: 'sticky', left: 0, background: 'var(--surface)', zIndex: 1, borderBottom: '1px solid var(--divider)' }} />
        {weeks.map((w) => {
          const current = today >= w && today < addDays(w, 7);
          return (
            <div key={w} className="label" style={{ padding: '10px 8px', borderBottom: '1px solid var(--divider)', borderLeft: '1px solid var(--divider)', color: current ? 'var(--primary)' : undefined }}>
              {current ? 'This week' : `Week of ${fmtDate(w)}`}
            </div>
          );
        })}
        {depts.map((d) => (
          <TimelineLane key={d.id} dept={d.id} weeks={weeks} tasks={tasks.filter((t) => t.department === d.id)} weekOf={weekOf} onOpen={open} />
        ))}
        {tasks.some((t) => !t.dueDate) && (
          <p className="small faint" style={{ gridColumn: '1 / -1', padding: 12 }}>
            {tasks.filter((t) => !t.dueDate).length} task(s) without a due date are not shown.
          </p>
        )}
      </div>
    </div>
  );
}

function TimelineLane({ dept, weeks, tasks, weekOf, onOpen }: { dept: DeptId; weeks: string[]; tasks: Task[]; weekOf: (iso: string) => number; onOpen: (t: Task) => void }) {
  const d = deptById(dept)!;
  return (
    <>
      <div className="row" style={{ position: 'sticky', left: 0, background: 'var(--surface)', padding: '10px 12px', borderBottom: '1px solid var(--divider)', zIndex: 1, alignItems: 'flex-start' }}>
        <DeptTag dept={dept} />
      </div>
      {weeks.map((w, i) => (
        <div key={w} style={{ borderLeft: '1px solid var(--divider)', borderBottom: '1px solid var(--divider)', padding: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
          {tasks
            .filter((t) => t.dueDate && weekOf(t.dueDate) === i)
            .map((t) => (
              <button
                key={t.id}
                className="cal-item"
                style={{
                  ...cssVar('--c', t.status === 'done' ? '#80868B' : d.color),
                  whiteSpace: 'normal',
                  padding: '4px 6px',
                  textDecoration: t.status === 'done' ? 'line-through' : undefined,
                }}
                onClick={() => onOpen(t)}
                title={`${t.title} — due ${t.dueDate}`}
              >
                {t.blockedBy.length > 0 && t.status !== 'done' ? <Icon name="lock" /> : t.status === 'done' ? <Icon name="check" /> : null}
                <span className="clamp2">{t.title}</span>
              </button>
            ))}
        </div>
      ))}
    </>
  );
}
