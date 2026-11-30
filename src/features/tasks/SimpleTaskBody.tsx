// What a member sees when a manager assigns them a task:
// what to do, by when, what it waits on, who waits on it — and three big buttons.
import { useEffect, useState } from 'react';
import { deptById, type TaskStatus } from '../../../shared/constants';
import type { ChecklistItem, TaskDetail } from '../../../shared/types';
import { Avatar, Icon } from '../../components/ui';
import { api } from '../../lib/api';
import { dueLabel, fmtDate, timeAgo } from '../../lib/format';
import { useMut, useUserMap } from '../../lib/queries';
import { useCurrentUser } from '../../lib/session';

const STEPS: { id: TaskStatus; label: string; icon: string }[] = [
  { id: 'todo', label: 'Not started', icon: 'radio_button_unchecked' },
  { id: 'in_progress', label: 'Working on it', icon: 'progress_activity' },
  { id: 'done', label: 'Done', icon: 'check_circle' },
];

export function SimpleTaskBody({ task }: { task: TaskDetail }) {
  const users = useUserMap();
  const me = useCurrentUser();
  const [list, setList] = useState<ChecklistItem[]>(task.checklist);
  const [comment, setComment] = useState('');
  useEffect(() => setList(task.checklist), [task.checklist]);
  const patch = useMut((b: object) => api.patch(`/tasks/${task.id}`, b), { invalidate: ['tasks', 'events'] });
  const send = useMut(() => api.post(`/tasks/${task.id}/comments`, { body: comment }), { invalidate: ['tasks'], onSuccess: () => setComment(''), success: 'Sent' });
  const dept = deptById(task.department);
  const due = dueLabel(task.dueDate, task.status === 'done');
  const waiting = task.dependencies.filter((d) => d.status !== 'done');
  const assignee = task.assigneeId ? users.get(task.assigneeId) : null;
  const status: TaskStatus = task.status === 'review' ? 'in_progress' : task.status;

  return (
    <>
      <div className="col" style={{ gap: 6 }}>
        <span className="small faint row" style={{ gap: 6 }}>
          {task.eventName ?? 'Club task'} · {dept?.name}
        </span>
        <h2 style={{ fontSize: 24, lineHeight: '32px' }}>{task.title}</h2>
        {task.dueDate && (
          <span className={`due ${due.tone}`} style={{ fontSize: 15 }}>
            <Icon name="event" />
            Due {fmtDate(task.dueDate, { weekday: 'long', day: 'numeric', month: 'long' })}
            {task.status !== 'done' && due.text !== fmtDate(task.dueDate) && ` · ${due.text}`}
          </span>
        )}
      </div>

      {waiting.length > 0 && task.status !== 'done' && (
        <div className="banner">
          <Icon name="lock" fill />
          <div className="col" style={{ gap: 4 }}>
            <strong>Don't start yet</strong>
            {waiting.map((w) => (
              <span key={w.id} className="small">
                Waiting for <strong>{deptById(w.department)?.name}</strong> to finish “{w.title}”
              </span>
            ))}
            <span className="small">You'll get a notification when you can start.</span>
          </div>
        </div>
      )}

      {assignee?.id === me.id && (
      <div className="big-status">
        {STEPS.map((s) => (
          <button key={s.id} className={`${status === s.id ? 'on' : ''} ${s.id === 'done' ? 'done' : ''}`} onClick={() => status !== s.id && patch.mutate({ status: s.id })}>
            <Icon name={s.icon} fill={status === s.id && s.id === 'done'} />
            {s.label}
          </button>
        ))}
      </div>
      )}
      {!assignee && task.department === me.department && (
        <button className="btn" onClick={() => patch.mutate({ assigneeId: me.id })}>Take this task</button>
      )}

      <section className="col" style={{ gap: 6 }}>
        <h4>What to do</h4>
        {task.description ? (
          <p style={{ whiteSpace: 'pre-wrap', lineHeight: '22px' }}>{task.description}</p>
        ) : (
          <p className="muted">No details yet — ask in the comments below if something is unclear.</p>
        )}
      </section>

      {list.length > 0 && (
        <section className="col" style={{ gap: 2 }}>
          <h4>
            Steps <span className="faint small">{list.filter((c) => c.done).length}/{list.length}</span>
          </h4>
          {list.map((c) => (
            <label key={c.id} className={`checklist-row ${c.done ? 'done' : ''}`} style={{ cursor: 'pointer' }}>
              <input
                type="checkbox"
                className="check"
                checked={c.done}
                disabled={assignee?.id !== me.id}
                onChange={() => {
                  const next = list.map((x) => (x.id === c.id ? { ...x, done: !x.done } : x));
                  setList(next);
                  patch.mutate({ checklist: next });
                }}
              />
              <span style={c.done ? { textDecoration: 'line-through', color: 'var(--text-3)' } : undefined}>{c.text}</span>
            </label>
          ))}
        </section>
      )}

      {task.dependents.length > 0 && (
        <section className="col" style={{ gap: 4 }}>
          <h4>Who is waiting for you</h4>
          {task.dependents.map((d) => (
            <div key={d.id} className="row small" style={{ padding: '4px 0' }}>
              <Icon name="arrow_forward" size={16} className="faint" />
              <span>
                <strong>{deptById(d.department)?.name}</strong> can start “{d.title}” once you're done.
              </span>
            </div>
          ))}
        </section>
      )}

      {assignee?.id !== me.id && (
        <p className="small muted row" style={{ gap: 6 }}>
          <Avatar user={assignee} size={20} /> {assignee ? `Assigned to ${assignee.name}` : 'Not assigned yet'}
        </p>
      )}

      <section className="col" style={{ gap: 10 }}>
        <h4>Questions & updates</h4>
        {task.comments.map((c) => {
          const u = users.get(c.userId);
          return (
            <div className="comment" key={c.id}>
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
        <textarea className="textarea" style={{ minHeight: 64 }} placeholder="Stuck? Ask your manager here, or share a link to your work." value={comment} onChange={(e) => setComment(e.target.value)} />
        <button className="btn small" style={{ alignSelf: 'flex-end' }} disabled={!comment.trim() || send.isPending} onClick={() => send.mutate(undefined)}>
          Send
        </button>
      </section>
    </>
  );
}
