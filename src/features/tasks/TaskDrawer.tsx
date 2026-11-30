import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { deptById, PRIORITIES, TASK_STATUSES, type Priority, type TaskStatus } from '../../../shared/constants';
import type { ChecklistItem, TaskDetail, TaskRef } from '../../../shared/types';
import { DeptSelect, OptionPill, UserPicker } from '../../components/pickers';
import { Avatar, confirmDialog, cssVar, DeptTag, Due, Icon, IconButton, MenuItem, Popover, Sheet, Spinner, useAnchor } from '../../components/ui';
import { api } from '../../lib/api';
import { timeAgo } from '../../lib/format';
import { useMut, useTask, useTasks, useUserMap } from '../../lib/queries';
import { useCurrentUser } from '../../lib/session';
import { canManageTask } from '../../../shared/permissions';
import { SimpleTaskBody } from './SimpleTaskBody';
import { toast } from '../../lib/toast';

const uid = () => Math.random().toString(36).slice(2, 10);

export function TaskDrawer({ id, onClose }: { id: number; onClose: () => void }) {
  const { data: task, isLoading, error } = useTask(id);
  const me = useCurrentUser();
  // Members see a simple view of work assigned to them; leaders (and authors) get every field.
  const fullView = (t: TaskDetail) => canManageTask(me, t);
  return (
    <Sheet
      onClose={onClose}
      actions={task ? <DrawerActions task={task} onClose={onClose} simple={!fullView(task)} /> : null}
    >
      {isLoading && <Spinner center />}
      {error && <p className="muted">This task does not exist anymore.</p>}
      {task && (fullView(task) ? <TaskBody key={task.id} task={task} /> : <SimpleTaskBody key={task.id} task={task} />)}
    </Sheet>
  );
}

function DrawerActions({ task, onClose, simple }: { task: TaskDetail; onClose: () => void; simple: boolean }) {
  const me = useCurrentUser();
  const done = task.status === 'done';
  const patch = useMut((b: object) => api.patch(`/tasks/${task.id}`, b), { invalidate: ['tasks', 'events'] });
  const del = useMut(() => api.del(`/tasks/${task.id}`), { invalidate: ['tasks', 'events'], success: 'Task deleted', onSuccess: onClose });
  const complete = async () => {
    if (!done && task.blockedBy.length) {
      const ok = await confirmDialog({
        title: 'Complete a blocked task?',
        body: `This task is still waiting on ${task.blockedBy.length} other task(s). Mark it done anyway?`,
        confirm: 'Mark done',
      });
      if (!ok) return;
    }
    patch.mutate({ status: done ? 'todo' : 'done' });
  };
  return (
    <>
      {!simple && (<button className={`btn small ${done ? 'tonal' : 'outlined'}`} onClick={complete} style={done ? { background: 'var(--success-container)', color: 'var(--success)' } : undefined}>
        <Icon name={done ? 'check_circle' : 'check'} fill={done} />
        {done ? 'Completed' : 'Mark complete'}
      </button>)}
      <span className="grow" />
      <IconButton
        icon="link"
        label="Copy link"
        onClick={() => {
          navigator.clipboard?.writeText(location.origin + (task.eventId ? `/events/${task.eventId}/tasks?task=${task.id}` : `/?task=${task.id}`));
          toast('Link copied');
        }}
      />
      {canManageTask(me, task) && (
        <IconButton
          icon="delete"
          label="Delete task"
          onClick={async () => {
            if (await confirmDialog({ title: 'Delete this task?', body: `“${task.title}” and its comments will be removed.`, confirm: 'Delete', danger: true })) del.mutate(undefined);
          }}
        />
      )}
    </>
  );
}

function TaskBody({ task }: { task: TaskDetail }) {
  const navigate = useNavigate();
  const users = useUserMap();
  const [title, setTitle] = useState(task.title);
  const [desc, setDesc] = useState(task.description);
  useEffect(() => setTitle(task.title), [task.title]);
  useEffect(() => setDesc(task.description), [task.description]);

  const patch = useMut((b: object) => api.patch(`/tasks/${task.id}`, b), { invalidate: ['tasks', 'events'] });
  const setDeps = useMut((dependsOn: number[]) => api.put(`/tasks/${task.id}/deps`, { dependsOn }), { invalidate: ['tasks', 'events'] });
  const creator = task.createdBy ? users.get(task.createdBy) : null;
  const blocked = task.blockedBy.length > 0 && task.status !== 'done';

  const saveChecklist = (list: ChecklistItem[]) => patch.mutate({ checklist: list });

  return (
    <>
      <div className="col" style={{ gap: 4 }}>
        <div className="row small faint wrap">
          {task.eventName && (
            <Link to={`/events/${task.eventId}`} className="row" style={{ gap: 4 }}>
              <Icon name="calendar_month" size={16} />
              {task.eventName}
            </Link>
          )}
          {task.kind === 'request' && task.requestedByDept && (
            <span className="tag" style={cssVar('--c', deptById(task.requestedByDept)!.color)}>
              <Icon name="call_received" />
              Requested by {deptById(task.requestedByDept)!.name}
            </span>
          )}
          {task.templateKey && (
            <span className="tag" title="Created automatically from the club event playbook">
              <Icon name="auto_awesome" />
              Playbook
            </span>
          )}
        </div>
        <textarea
          className="textarea ghost"
          style={{ fontFamily: 'var(--font-display)', fontSize: 22, lineHeight: '30px', minHeight: 0, resize: 'none', padding: '4px 8px', marginLeft: -8 }}
          rows={Math.min(4, Math.ceil(title.length / 38) || 1)}
          value={title}
          onChange={(e) => setTitle(e.target.value.replace(/\n/g, ''))}
          onBlur={() => title.trim() && title !== task.title && patch.mutate({ title: title.trim() })}
        />
      </div>

      {blocked && (
        <div className="banner">
          <Icon name="lock" fill />
          <div className="col" style={{ gap: 2 }}>
            <strong>Waiting on {task.blockedBy.length} task{task.blockedBy.length > 1 ? 's' : ''}</strong>
            <span className="small">You will get a notification as soon as everything this task depends on is done.</span>
          </div>
        </div>
      )}

      <div className="props">
        <span className="k">
          <Icon name="radio_button_checked" />
          Status
        </span>
        <div>
          <OptionPill<TaskStatus>
            value={task.status}
            options={TASK_STATUSES.map((s) => ({ id: s.id, label: s.label, color: s.color, icon: s.icon }))}
            onChange={(status) => patch.mutate({ status })}
          />
        </div>
        <span className="k">
          <Icon name="person" />
          Assignee
        </span>
        <div>
          <UserPicker value={task.assigneeId} dept={task.department} onChange={(assigneeId) => patch.mutate({ assigneeId })} />
        </div>
        <span className="k">
          <Icon name="event" />
          Due date
        </span>
        <div className="row">
          <input type="date" className="input" style={{ width: 170, height: 34 }} value={task.dueDate ?? ''} onChange={(e) => patch.mutate({ dueDate: e.target.value || null })} />
          <Due date={task.dueDate} done={task.status === 'done'} />
        </div>
        <span className="k">
          <Icon name="groups" />
          Department
        </span>
        <div>
          <DeptSelect className="select" value={task.department} onChange={(department) => department && patch.mutate({ department })} />
        </div>
        <span className="k">
          <Icon name="flag" />
          Priority
        </span>
        <div>
          <OptionPill<Priority>
            value={task.priority}
            options={PRIORITIES.map((p) => ({ id: p.id, label: p.label, color: p.color, icon: 'flag' }))}
            onChange={(priority) => patch.mutate({ priority })}
          />
        </div>
      </div>

      <section className="col" style={{ gap: 6 }}>
        <h4>Description</h4>
        <textarea
          className="textarea ghost"
          style={{ marginLeft: -8, minHeight: 72 }}
          placeholder="Add the brief, links, specs…"
          value={desc}
          onChange={(e) => setDesc(e.target.value)}
          onBlur={() => desc !== task.description && patch.mutate({ description: desc })}
        />
      </section>

      <Checklist items={task.checklist} onChange={saveChecklist} />

      <Dependencies task={task} onChange={(ids) => setDeps.mutate(ids)} />

      {task.dependents.length > 0 && (
        <section className="col" style={{ gap: 4 }}>
          <h4 className="row">
            <Icon name="arrow_forward" size={18} />
            Blocking {task.dependents.length} task{task.dependents.length > 1 ? 's' : ''}
          </h4>
          <p className="small faint">These teams are waiting for this task to be done.</p>
          {task.dependents.map((d) => (
            <RefRow key={d.id} r={d} onOpen={() => navigate({ search: `?task=${d.id}` })} />
          ))}
        </section>
      )}

      <Comments task={task} />

      <p className="small faint">
        Created {timeAgo(task.createdAt)}
        {creator ? ` by ${creator.name}` : ''}
        {task.completedAt ? ` · completed ${timeAgo(task.completedAt)}` : ''}
      </p>
    </>
  );
}

function RefRow({ r, onOpen, onRemove }: { r: TaskRef; onOpen: () => void; onRemove?: () => void }) {
  const users = useUserMap();
  const s = TASK_STATUSES.find((x) => x.id === r.status)!;
  return (
    <div className="list-row" style={{ padding: '6px 8px' }} onClick={onOpen}>
      <Icon name={s.icon} fill={r.status === 'done'} size={18} style={{ color: s.color }} />
      <span className="grow ellipsis" style={r.status === 'done' ? { textDecoration: 'line-through', color: 'var(--text-3)' } : undefined}>
        {r.title}
      </span>
      <DeptTag dept={r.department} short />
      <Due date={r.dueDate} done={r.status === 'done'} />
      <Avatar user={r.assigneeId ? users.get(r.assigneeId) : null} size={22} />
      {onRemove && (
        <IconButton
          icon="close"
          label="Remove dependency"
          size="xs"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
        />
      )}
    </div>
  );
}

function Dependencies({ task, onChange }: { task: TaskDetail; onChange: (ids: number[]) => void }) {
  const navigate = useNavigate();
  const { anchor, open, close } = useAnchor();
  const [q, setQ] = useState('');
  const { data: siblings = [] } = useTasks({ eventId: task.eventId ?? undefined }, !!anchor && !!task.eventId);
  const options = useMemo(
    () =>
      siblings.filter(
        (t) => t.id !== task.id && !task.dependsOn.includes(t.id) && !task.blocking.includes(t.id) && (!q || t.title.toLowerCase().includes(q.toLowerCase())),
      ),
    [siblings, task, q],
  );
  return (
    <section className="col" style={{ gap: 4 }}>
      <div className="row">
        <h4 className="row grow">
          <Icon name="account_tree" size={18} />
          Depends on
        </h4>
        {task.eventId && (
          <button className="btn text small" onClick={open}>
            <Icon name="add" />
            Add
          </button>
        )}
      </div>
      {task.dependencies.length === 0 && <p className="small faint">Nothing — this task can start right away.</p>}
      {task.dependencies.map((d) => (
        <RefRow key={d.id} r={d} onOpen={() => navigate({ search: `?task=${d.id}` })} onRemove={() => onChange(task.dependsOn.filter((x) => x !== d.id))} />
      ))}
      {anchor && (
        <Popover anchor={anchor} onClose={close} width={380}>
          <div style={{ padding: '4px 12px 8px' }}>
            <input className="input" autoFocus placeholder="Search tasks of this event" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {options.slice(0, 40).map((t) => (
            <MenuItem
              key={t.id}
              icon={<span className="dept-icon" style={cssVar('--c', deptById(t.department)!.color)}><Icon name={deptById(t.department)!.icon} /></span>}
              onClick={() => {
                onChange([...task.dependsOn, t.id]);
                close();
              }}
            >
              <span className="ellipsis" style={{ display: 'block' }}>{t.title}</span>
            </MenuItem>
          ))}
          {options.length === 0 && <p className="small faint" style={{ padding: '8px 16px' }}>No matching task.</p>}
        </Popover>
      )}
    </section>
  );
}

function Checklist({ items, onChange }: { items: ChecklistItem[]; onChange: (l: ChecklistItem[]) => void }) {
  const [list, setList] = useState(items);
  const [draft, setDraft] = useState('');
  useEffect(() => setList(items), [items]);
  const done = list.filter((i) => i.done).length;
  const commit = (l: ChecklistItem[]) => {
    setList(l);
    onChange(l);
  };
  return (
    <section className="col" style={{ gap: 4 }}>
      <h4 className="row">
        <Icon name="checklist" size={18} />
        Checklist
        {list.length > 0 && (
          <span className="faint small" style={{ fontWeight: 400 }}>
            {done}/{list.length}
          </span>
        )}
      </h4>
      {list.map((it) => (
        <div key={it.id} className={`checklist-row ${it.done ? 'done' : ''}`}>
          <input type="checkbox" className="check" checked={it.done} onChange={() => commit(list.map((x) => (x.id === it.id ? { ...x, done: !x.done } : x)))} />
          <input
            className="input ghost"
            style={{ height: 32 }}
            value={it.text}
            onChange={(e) => setList(list.map((x) => (x.id === it.id ? { ...x, text: e.target.value } : x)))}
            onBlur={() => {
              const cur = list.find((x) => x.id === it.id);
              if (cur && cur.text.trim() && cur.text !== items.find((x) => x.id === it.id)?.text) onChange(list);
            }}
          />
          <IconButton icon="close" label="Remove" size="xs" onClick={() => commit(list.filter((x) => x.id !== it.id))} />
        </div>
      ))}
      <div className="checklist-row">
        <Icon name="add" size={18} className="faint" />
        <input
          className="input ghost"
          style={{ height: 32 }}
          placeholder="Add an item"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && draft.trim()) {
              commit([...list, { id: uid(), text: draft.trim(), done: false }]);
              setDraft('');
            }
          }}
        />
      </div>
    </section>
  );
}

function Comments({ task }: { task: TaskDetail }) {
  const users = useUserMap();
  const me = useCurrentUser();
  const [body, setBody] = useState('');
  const send = useMut(() => api.post(`/tasks/${task.id}/comments`, { body }), { invalidate: ['tasks'], onSuccess: () => setBody('') });
  return (
    <section className="col" style={{ gap: 12 }}>
      <h4 className="row">
        <Icon name="forum" size={18} />
        Comments
      </h4>
      {task.comments.map((c) => {
        const u = users.get(c.userId);
        return (
          <div className="comment" key={c.id}>
            <Avatar user={u} size={28} />
            <div className="bubble">
              <div className="row small">
                <strong>{u?.name ?? 'Former member'}</strong>
                <span className="faint">{timeAgo(c.createdAt)}</span>
              </div>
              <p>{c.body}</p>
            </div>
          </div>
        );
      })}
      <div className="comment">
        <Avatar user={me} size={28} />
        <div className="bubble col" style={{ gap: 8 }}>
          <textarea
            className="textarea"
            style={{ minHeight: 64 }}
            placeholder="Write a comment… use @firstname to mention someone"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && body.trim()) send.mutate(undefined);
            }}
          />
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <span className="small faint grow">Ctrl + Enter to send</span>
            <button className="btn small" disabled={!body.trim() || send.isPending} onClick={() => send.mutate(undefined)}>
              Comment
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
