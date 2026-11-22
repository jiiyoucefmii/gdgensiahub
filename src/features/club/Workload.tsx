import type { DeptId } from '../../../shared/constants';
import type { Task, User } from '../../../shared/types';
import { Avatar, cssVar, Icon } from '../../components/ui';
import { todayIso } from '../../lib/format';

/** Who has how much work — so managers spread tasks fairly. */
export function Workload({ members, tasks, color }: { dept: DeptId; members: User[]; tasks: Task[]; color: string }) {
  const today = todayIso();
  const week = todayIso(7);
  const open = tasks.filter((t) => t.status !== 'done');
  const rows = members
    .map((u) => {
      const mine = open.filter((t) => t.assigneeId === u.id);
      return {
        u,
        open: mine.length,
        late: mine.filter((t) => t.dueDate && t.dueDate < today).length,
        week: mine.filter((t) => t.dueDate && t.dueDate >= today && t.dueDate <= week).length,
        done: tasks.filter((t) => t.assigneeId === u.id && t.status === 'done').length,
      };
    })
    .sort((a, b) => b.open - a.open);
  const max = Math.max(1, ...rows.map((r) => r.open));
  const unassigned = open.filter((t) => !t.assigneeId).length;
  return (
    <div className="card">
      <div className="card-title">
        <Icon name="balance" style={{ color }} />
        <h3>Workload</h3>
        {unassigned > 0 && (
          <span className="tag" style={cssVar('--c', 'var(--warning)')}>
            {unassigned} unassigned
          </span>
        )}
      </div>
      {rows.length === 0 && <p className="small muted">No members in this department yet.</p>}
      {rows.map((r) => (
        <div key={r.u.id} className="row" style={{ padding: '6px 0' }}>
          <Avatar user={r.u} size={28} />
          <div className="col grow" style={{ gap: 4, minWidth: 0 }}>
            <div className="row small between">
              <span className="ellipsis">{r.u.name}</span>
              <span className="faint">
                {r.open} open{r.week ? ` · ${r.week} this week` : ''}
                {r.late ? <span className="danger"> · {r.late} late</span> : null}
              </span>
            </div>
            <div className="progress" style={cssVar('--c', r.late ? 'var(--error)' : color)}>
              <span style={{ width: `${(r.open / max) * 100}%` }} />
            </div>
          </div>
        </div>
      ))}
      <p className="small faint" style={{ marginTop: 8 }}>
        Open tasks across active events. Done so far: {rows.reduce((a, r) => a + r.done, 0)}.
      </p>
    </div>
  );
}
