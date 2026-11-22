import { deptById, TASK_STATUSES } from '../../../shared/constants';
import type { Task } from '../../../shared/types';
import { Avatar, cssVar, DeptTag, Due, Icon, PriorityTag } from '../../components/ui';
import { useUserMap } from '../../lib/queries';

/** "Waiting on Design: Publish the brand kit" — the core coordination signal. */
export function BlockedNote({ task, all }: { task: Task; all?: Map<number, Task> }) {
  if (!task.blockedBy.length || task.status === 'done') return null;
  const first = all?.get(task.blockedBy[0]);
  const more = task.blockedBy.length - 1;
  return (
    <div className="blocked-note" title="This task depends on work that is not done yet">
      <Icon name="lock" fill />
      <span className="ellipsis">
        {first ? (
          <>
            Waiting on {deptById(first.department)?.name}: {first.title}
          </>
        ) : (
          <>Waiting on {task.blockedBy.length} task{task.blockedBy.length > 1 ? 's' : ''}</>
        )}
        {first && more > 0 ? ` +${more}` : ''}
      </span>
    </div>
  );
}

export function TaskCard({
  task,
  all,
  onOpen,
  showDept = true,
  eventName,
  draggable,
}: {
  task: Task;
  all?: Map<number, Task>;
  onOpen: (t: Task) => void;
  showDept?: boolean;
  eventName?: string;
  draggable?: boolean;
}) {
  const users = useUserMap();
  const done = task.status === 'done';
  const checks = task.checklist.length;
  const checked = task.checklist.filter((c) => c.done).length;
  const blocked = task.blockedBy.length > 0 && !done;
  return (
    <div
      className={`kcard ${blocked ? 'blocked' : ''}`}
      onClick={() => onOpen(task)}
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/task', String(task.id));
        e.currentTarget.classList.add('dragging');
      }}
      onDragEnd={(e) => e.currentTarget.classList.remove('dragging')}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && onOpen(task)}
    >
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <Icon
          name={done ? 'check_circle' : blocked ? 'lock' : TASK_STATUSES.find((s) => s.id === task.status)!.icon}
          fill={done}
          size={18}
          style={{ color: done ? 'var(--success)' : blocked ? 'var(--text-3)' : TASK_STATUSES.find((s) => s.id === task.status)!.color, marginTop: 1 }}
        />
        <span className="title grow" style={done ? { textDecoration: 'line-through', color: 'var(--text-3)' } : undefined}>
          {task.title}
        </span>
      </div>
      <BlockedNote task={task} all={all} />
      {eventName && <span className="small faint ellipsis">{eventName}</span>}
      <div className="meta">
        {showDept && <DeptTag dept={task.department} short />}
        {task.kind === 'request' && task.requestedByDept && (
          <span className="tag" style={cssVar('--c', deptById(task.requestedByDept)!.color)} title={`Requested by ${deptById(task.requestedByDept)!.name}`}>
            <Icon name="call_received" />
            {deptById(task.requestedByDept)!.short}
          </span>
        )}
        <PriorityTag priority={task.priority} hideMedium />
        <Due date={task.dueDate} done={done} />
        {checks > 0 && (
          <span className="row" style={{ gap: 2 }}>
            <Icon name="checklist" />
            {checked}/{checks}
          </span>
        )}
        {task.commentCount > 0 && (
          <span className="row" style={{ gap: 2 }}>
            <Icon name="chat_bubble" />
            {task.commentCount}
          </span>
        )}
        <span className="grow" />
        <Avatar user={task.assigneeId ? users.get(task.assigneeId) : null} size={24} />
      </div>
    </div>
  );
}
