import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { DEPARTMENTS, deptById, EVENT_TYPES, PRIORITIES, type DeptId, type EventType, type Priority } from '../../shared/constants';
import type { Playbook, PlaybookTaskDef } from '../../shared/types';
import { confirmDialog, cssVar, DeptIcon, Dialog, Empty, Field, Icon, IconButton, PriorityTag, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useMut, usePlaybooks } from '../lib/queries';
import { useCurrentUser } from '../lib/session';

const when = (o: number) => (o < 0 ? `${-o} day${o === -1 ? '' : 's'} before` : o === 0 ? 'Event day' : `${o} day${o === 1 ? '' : 's'} after`);

/** The task lists an event can start from. Editing one never changes events already created. */
export function PlaybookPage() {
  const me = useCurrentUser();
  const { data: playbooks = [], isLoading } = usePlaybooks();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState<{ copyFrom: number | null } | null>(null);
  const [editing, setEditing] = useState<PlaybookTaskDef | DeptId | null>(null);
  if (me.role !== 'admin') return <Empty icon="lock" title="Only super admins edit the playbooks" />;
  const current = playbooks.find((p) => p.id === Number(params.get('id'))) ?? playbooks[0];
  const open = (id: number) => setParams({ id: String(id) }, { replace: true });

  return (
    <div className="page">
      <div className="page-head">
        <div className="titles">
          <h1>Playbooks</h1>
          <p className="muted">
            A playbook is the list of tasks a new event starts with. Make as many as you like and pick one when you create an event. Changes apply to new events only.
          </p>
        </div>
        <button className="btn" onClick={() => setCreating({ copyFrom: null })}>
          <Icon name="add" />
          New playbook
        </button>
      </div>

      {isLoading && <Spinner center />}
      {!isLoading && !current && <Empty icon="menu_book" title="No playbooks yet" body="Create one, then add the tasks each department should get." />}

      {current && (
        <>
          <div className="row wrap" style={{ gap: 6 }}>
            {playbooks.map((p) => (
              <button key={p.id} className={`chip ${p.id === current.id ? 'selected' : ''}`} onClick={() => open(p.id)}>
                <Icon name="menu_book" />
                {p.name}
                <span className="faint">{p.tasks.length}</span>
              </button>
            ))}
          </div>

          <PlaybookDetails key={current.id} playbook={current} onCopy={() => setCreating({ copyFrom: current.id })} />

          <div className="grid cols-3">
            {DEPARTMENTS.map((d) => {
              const list = current.tasks.filter((t) => t.dept === d.id);
              return (
                <div key={d.id} className="kcol">
                  <div className="kcol-head">
                    <DeptIcon dept={d.id} />
                    <span className="grow">{d.name}</span>
                    <span className="count">{list.length}</span>
                  </div>
                  {list.map((t) => (
                    <button key={t.id} className="kcard" style={{ textAlign: 'left', gap: 4 }} onClick={() => setEditing(t)}>
                      <span>{t.title}</span>
                      <span className="meta">
                        <span>{when(t.offsetDays)}</span>
                        <PriorityTag priority={t.priority} hideMedium />
                        {t.dependsOn.length > 0 && (
                          <span className="row" style={{ gap: 2 }} title="Waits on other tasks">
                            <Icon name="lock" />
                            {t.dependsOn.length}
                          </span>
                        )}
                        {t.checklist.length > 0 && (
                          <span className="row" style={{ gap: 2 }}>
                            <Icon name="checklist" />
                            {t.checklist.length}
                          </span>
                        )}
                      </span>
                    </button>
                  ))}
                  <button className="btn text small" style={{ alignSelf: 'flex-start' }} onClick={() => setEditing(d.id)}>
                    <Icon name="add" />
                    Add task
                  </button>
                </div>
              );
            })}
          </div>
        </>
      )}

      {creating && <NewPlaybookDialog playbooks={playbooks} copyFrom={creating.copyFrom} onClose={() => setCreating(null)} onCreated={open} />}
      {editing && current && (
        <TaskDialog
          playbook={current}
          task={typeof editing === 'string' ? null : editing}
          dept={typeof editing === 'string' ? editing : editing.dept}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function PlaybookDetails({ playbook, onCopy }: { playbook: Playbook; onCopy: () => void }) {
  const [name, setName] = useState(playbook.name);
  const [description, setDescription] = useState(playbook.description);
  useEffect(() => setName(playbook.name), [playbook.name]);
  useEffect(() => setDescription(playbook.description), [playbook.description]);
  const patch = useMut((b: object) => api.patch(`/playbooks/${playbook.id}`, b), { invalidate: ['playbook'], success: 'Saved' });
  const del = useMut(() => api.del(`/playbooks/${playbook.id}`), { invalidate: ['playbook'], success: 'Playbook deleted' });
  const toggle = (t: EventType) =>
    patch.mutate({ defaultTypes: playbook.defaultTypes.includes(t) ? playbook.defaultTypes.filter((x) => x !== t) : [...playbook.defaultTypes, t] });
  return (
    <div className="card col" style={{ gap: 12 }}>
      <div className="row">
        <input
          className="input ghost title-input grow"
          aria-label="Playbook name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => (name.trim().length >= 2 ? name.trim() !== playbook.name && patch.mutate({ name: name.trim() }) : setName(playbook.name))}
        />
        <button className="btn outlined small" onClick={onCopy}>
          <Icon name="content_copy" />
          Duplicate
        </button>
        <IconButton
          icon="delete"
          label="Delete playbook"
          onClick={async () =>
            (await confirmDialog({ title: `Delete “${playbook.name}”?`, body: 'Events already created keep their tasks. This cannot be undone.', confirm: 'Delete', danger: true })) &&
            del.mutate(undefined)
          }
        />
      </div>
      <input
        className="input"
        aria-label="Description"
        placeholder="What is this playbook for?"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        onBlur={() => description !== playbook.description && patch.mutate({ description })}
      />
      <div className="row wrap" style={{ gap: 6 }}>
        <span className="label">Preselected for:</span>
        {EVENT_TYPES.map((t) => {
          const on = playbook.defaultTypes.includes(t.id);
          return (
            <button key={t.id} className={`chip ${on ? 'selected' : ''}`} onClick={() => toggle(t.id)} aria-pressed={on}>
              <Icon name={on ? 'check' : t.icon} />
              {t.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function NewPlaybookDialog({ playbooks, copyFrom, onClose, onCreated }: { playbooks: Playbook[]; copyFrom: number | null; onClose: () => void; onCreated: (id: number) => void }) {
  const source = playbooks.find((p) => p.id === copyFrom);
  const [name, setName] = useState(source ? `${source.name} (copy)` : '');
  const [from, setFrom] = useState(copyFrom);
  const create = useMut(() => api.post<Playbook>('/playbooks', { name, copyFrom: from, description: playbooks.find((p) => p.id === from)?.description ?? '' }), {
    invalidate: ['playbook'],
    success: 'Playbook created',
    onSuccess: (p) => {
      onCreated(p.id);
      onClose();
    },
  });
  return (
    <Dialog
      title="New playbook"
      icon="menu_book"
      size="narrow"
      onClose={onClose}
      onSubmit={() => name.trim().length >= 2 && create.mutate(undefined)}
      actions={
        <>
          <button type="button" className="btn text" onClick={onClose}>
            Cancel
          </button>
          <button className="btn" disabled={name.trim().length < 2 || create.isPending}>
            Create
          </button>
        </>
      }
    >
      <Field label="Name">
        <input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Study jam" />
      </Field>
      <Field label="Start from">
        <select className="select" value={from ?? ''} onChange={(e) => setFrom(Number(e.target.value) || null)}>
          <option value="">An empty playbook</option>
          {playbooks.map((p) => (
            <option key={p.id} value={p.id}>
              A copy of {p.name} ({p.tasks.length} task{p.tasks.length === 1 ? '' : 's'})
            </option>
          ))}
        </select>
      </Field>
    </Dialog>
  );
}

function TaskDialog({ playbook, task, dept, onClose }: { playbook: Playbook; task: PlaybookTaskDef | null; dept: DeptId; onClose: () => void }) {
  const [f, setF] = useState({
    dept,
    title: task?.title ?? '',
    description: task?.description ?? '',
    priority: (task?.priority ?? 'medium') as Priority,
    dependsOn: task?.dependsOn ?? [],
  });
  const initial = task?.offsetDays ?? -14;
  const [timing, setTiming] = useState<'before' | 'day' | 'after'>(initial < 0 ? 'before' : initial > 0 ? 'after' : 'day');
  const [days, setDays] = useState(Math.abs(initial) || 7);
  const [steps, setSteps] = useState((task?.checklist ?? []).join('\n'));
  const body = () => ({
    ...f,
    offsetDays: timing === 'day' ? 0 : timing === 'before' ? -days : days,
    checklist: steps.split('\n').map((s) => s.trim()).filter(Boolean),
  });
  const save = useMut(() => (task ? api.patch(`/playbook-tasks/${task.id}`, body()) : api.post(`/playbooks/${playbook.id}/tasks`, body())), {
    invalidate: ['playbook'],
    success: 'Saved',
    onSuccess: onClose,
  });
  const del = useMut(() => api.del(`/playbook-tasks/${task!.id}`), { invalidate: ['playbook'], success: 'Task removed', onSuccess: onClose });
  const others = playbook.tasks.filter((t) => t.id !== task?.id);
  const valid = f.title.trim().length >= 2 && (timing === 'day' || days >= 1);

  return (
    <Dialog
      title={task ? 'Edit task' : 'Add task'}
      icon="task_alt"
      size="wide"
      onClose={onClose}
      onSubmit={() => valid && save.mutate(undefined)}
      actions={
        <>
          {task && (
            <button
              type="button"
              className="btn text"
              style={{ color: 'var(--error)', marginRight: 'auto' }}
              onClick={async () =>
                (await confirmDialog({ title: 'Remove this task from the playbook?', body: 'Events already created keep it.', confirm: 'Remove', danger: true })) && del.mutate(undefined)
              }
            >
              Remove
            </button>
          )}
          <button type="button" className="btn text" onClick={onClose}>
            Cancel
          </button>
          <button className="btn" disabled={!valid || save.isPending}>
            Save
          </button>
        </>
      }
    >
      <Field label="Title">
        <input className="input" autoFocus={!task} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Book the venue" />
      </Field>
      <div className="form-grid">
        <Field label="Department">
          <select className="select" value={f.dept} onChange={(e) => setF({ ...f, dept: e.target.value as DeptId })}>
            {DEPARTMENTS.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Priority">
          <select className="select" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value as Priority })}>
            {PRIORITIES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Deadline">
          <select className="select" value={timing} onChange={(e) => setTiming(e.target.value as typeof timing)}>
            <option value="before">Before the event starts</option>
            <option value="day">On the first event day</option>
            <option value="after">After the event ends</option>
          </select>
        </Field>
        {timing !== 'day' && (
          <Field label="Number of days">
            <input type="number" className="input" min={1} max={timing === 'before' ? 365 : 90} value={days} onChange={(e) => setDays(Number(e.target.value))} />
          </Field>
        )}
      </div>
      <Field label="Instructions">
        <textarea className="textarea" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      </Field>
      <Field label="Checklist (one step per line)">
        <textarea className="textarea" style={{ minHeight: 72 }} value={steps} onChange={(e) => setSteps(e.target.value)} />
      </Field>
      <Field label="Waits on" hint="The task stays locked until these are done.">
        <select className="select" value="" onChange={(e) => e.target.value && setF({ ...f, dependsOn: [...f.dependsOn, Number(e.target.value)] })}>
          <option value="">Add a task it depends on…</option>
          {others
            .filter((t) => !f.dependsOn.includes(t.id))
            .map((t) => (
              <option key={t.id} value={t.id}>
                [{deptById(t.dept)?.short}] {t.title}
              </option>
            ))}
        </select>
      </Field>
      {f.dependsOn.length > 0 && (
        <div className="row wrap" style={{ gap: 6 }}>
          {f.dependsOn.map((id) => {
            const t = others.find((x) => x.id === id);
            return (
              <span key={id} className="tag lg" style={cssVar('--c', deptById(t?.dept)?.color ?? '#5F6368')}>
                <Icon name="lock" />
                {t?.title ?? 'Removed task'}
                <IconButton icon="close" label="Remove dependency" size="xs" onClick={() => setF({ ...f, dependsOn: f.dependsOn.filter((d) => d !== id) })} />
              </span>
            );
          })}
        </div>
      )}
    </Dialog>
  );
}
