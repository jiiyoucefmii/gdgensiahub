import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { deptById, PRIORITIES, type DeptId, type Priority } from '../../../shared/constants';
import type { Task } from '../../../shared/types';
import { DeptSelect, UserPicker } from '../../components/pickers';
import { cssVar, Dialog, Field, Icon, IconButton } from '../../components/ui';
import { api } from '../../lib/api';
import { useEvents, useMut, useTasks } from '../../lib/queries';
import { useCurrentUser } from '../../lib/session';
import { toast } from '../../lib/toast';
import { canAssignIn } from '../../../shared/permissions';

export function NewTaskDialog({
  eventId: initialEvent,
  department,
  onClose,
}: {
  eventId?: number | null;
  department?: DeptId | null;
  onClose: () => void;
}) {
  const me = useCurrentUser();
  const navigate = useNavigate();
  const { data: events = [] } = useEvents();
  const [eventId, setEventId] = useState<number | null>(initialEvent ?? events[0]?.id ?? null);
  const [form, setForm] = useState({
    title: '',
    description: '',
    department: (department ?? me.department ?? 'logistics') as DeptId,
    assigneeId: null as number | null,
    dueDate: '',
    priority: 'medium' as Priority,
  });
  const [deps, setDeps] = useState<number[]>([]);
  const isRequest = !!me.department && form.department !== me.department;
  const { data: siblings = [] } = useTasks({ eventId: eventId ?? undefined }, !!eventId);

  const create = useMut(
    () =>
      api.post<Task>('/tasks', {
        ...form,
        eventId,
        dueDate: form.dueDate || null,
        dependsOn: deps,
        kind: isRequest ? 'request' : 'task',
        requestedByDept: isRequest ? me.department : null,
      }),
    {
      invalidate: ['tasks', 'events'],
      success: isRequest ? `Request sent to ${deptById(form.department)?.name}` : 'Task created',
      onSuccess: (t) => {
        onClose();
        navigate({ search: `?task=${t.id}` });
      },
    },
  );

  return (
    <Dialog
      title={isRequest ? 'Request work from another department' : 'New task'}
      icon={isRequest ? 'call_made' : 'add_task'}
      onClose={onClose}
      size="wide"
      onSubmit={() => form.title.trim().length >= 2 && create.mutate(undefined)}
      actions={
        <>
          <button type="button" className="btn text" onClick={onClose}>
            Cancel
          </button>
          <button className="btn" disabled={form.title.trim().length < 2 || create.isPending}>
            {isRequest ? 'Send request' : 'Create task'}
          </button>
        </>
      }
    >
      <Field label="Title">
        <input className="input" autoFocus value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="What needs to be done?" />
      </Field>
      <div className="form-grid">
        <Field label="Event">
          <select className="select" value={eventId ?? ''} onChange={(e) => setEventId(Number(e.target.value) || null)}>
            <option value="">No event (department task)</option>
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Department" hint={isRequest ? `Sent as a request from ${deptById(me.department)?.name}. Its manager is notified.` : undefined}>
          <DeptSelect value={form.department} onChange={(d) => d && setForm({ ...form, department: d })} />
        </Field>
        <Field label="Assignee">
          <div>
            <UserPicker value={form.assigneeId} dept={form.department} onChange={(assigneeId) => (!assigneeId || assigneeId === me.id || canAssignIn(me, form.department) ? setForm({ ...form, assigneeId }) : toast('Only that department’s manager can assign others.'))} placeholder="Let the manager assign" />
          </div>
        </Field>
        <Field label="Due date">
          <input type="date" className="input" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
        </Field>
        <Field label="Priority">
          <select className="select" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as Priority })}>
            {PRIORITIES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </Field>
        {eventId && (
          <Field label="Depends on" hint="It stays locked until these are done.">
            <select className="select" value="" onChange={(e) => e.target.value && setDeps([...new Set([...deps, Number(e.target.value)])])}>
              <option value="">Add a dependency…</option>
              {siblings
                .filter((t) => !deps.includes(t.id))
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    [{deptById(t.department)?.short}] {t.title}
                  </option>
                ))}
            </select>
          </Field>
        )}
      </div>
      {deps.length > 0 && (
        <div className="row wrap" style={{ gap: 6 }}>
          {deps.map((id) => {
            const t = siblings.find((x) => x.id === id);
            return (
              <span key={id} className="tag lg" style={cssVar('--c', deptById(t?.department)?.color ?? '#5F6368')}>
                <Icon name="lock" />
                {t?.title ?? `#${id}`}
                <IconButton icon="close" label="Remove" size="xs" onClick={() => setDeps(deps.filter((d) => d !== id))} />
              </span>
            );
          })}
        </div>
      )}
      <Field label="Description / brief">
        <textarea className="textarea" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Specs, sizes, deadlines, links…" />
      </Field>
    </Dialog>
  );
}
