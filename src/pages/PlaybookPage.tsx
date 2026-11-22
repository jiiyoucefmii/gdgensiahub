import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { DEPARTMENTS, EVENT_TYPES, PRIORITIES, type DeptId, type EventType, type Priority } from '../../shared/constants';
import type { PlaybookEntry } from '../../shared/types';
import { confirmDialog, cssVar, DeptIcon, Dialog, Empty, Field, Icon, IconButton } from '../components/ui';
import { api } from '../lib/api';
import { useMut, usePlaybookExtras } from '../lib/queries';
import { useCurrentUser } from '../lib/session';

/** The recurring tasks every new event gets. Built-in ones plus what the club learned. */
export function PlaybookPage() {
  const me = useCurrentUser();
  const [type, setType] = useState<EventType>('hackathon');
  const [adding, setAdding] = useState(false);
  const { data: entries = [] } = useQuery({ queryKey: ['playbook', type], queryFn: () => api.get<PlaybookEntry[]>(`/playbook?type=${type}`) });
  const { data: extras = [] } = usePlaybookExtras();
  const del = useMut((id: number) => api.del(`/playbook/extras/${id}`), { invalidate: ['playbook'], success: 'Removed from the playbook' });
  if (me.role !== 'admin') return <Empty icon="lock" title="Only the admin edits the club playbook" />;
  const days = (o: number) => (o < 0 ? `${-o} days before` : o === 0 ? 'Event day' : `${o} days after`);

  return (
    <div className="page" style={{ maxWidth: 1100 }}>
      <div className="page-head">
        <div className="titles">
          <h1>Club playbook</h1>
          <p className="muted">
            Every new event automatically gets these tasks, with deadlines fitted to its date. Add what the club learns in retrospectives so the next team never forgets it.
          </p>
        </div>
        <button className="btn" onClick={() => setAdding(true)}>
          <Icon name="add" />
          Add a task
        </button>
      </div>

      <div className="card">
        <div className="card-title">
          <Icon name="auto_awesome" style={{ color: 'var(--primary)' }} />
          <h3>Club additions</h3>
          <span className="small faint">{extras.length}</span>
        </div>
        {extras.length === 0 && <p className="muted small">None yet. Add one here, or from an event's Retro tab (“Add to playbook”).</p>}
        {extras.map((x) => (
          <div key={x.id} className="row" style={{ padding: '8px 0', borderTop: '1px solid var(--divider)' }}>
            <DeptIcon dept={x.dept} />
            <span className="col grow" style={{ gap: 0, minWidth: 0 }}>
              <span>{x.title}</span>
              <span className="small faint">
                {days(x.offsetDays)} · {x.types.length ? x.types.map((t) => EVENT_TYPES.find((e) => e.id === t)?.label).join(', ') : 'all events'}
                {x.source ? ` · learned at ${x.source}` : ''}
              </span>
            </span>
            <IconButton icon="delete" label="Remove" size="sm" onClick={async () => (await confirmDialog({ title: 'Remove from the playbook?', body: 'Existing events keep their task.', confirm: 'Remove', danger: true })) && del.mutate(x.id)} />
          </div>
        ))}
      </div>

      <div className="col" style={{ gap: 12 }}>
        <div className="row wrap" style={{ gap: 6 }}>
          <span className="label">Preview for:</span>
          {EVENT_TYPES.map((t) => (
            <button key={t.id} className={`chip ${type === t.id ? 'selected' : ''}`} onClick={() => setType(t.id)}>
              <Icon name={t.icon} />
              {t.label}
            </button>
          ))}
        </div>
        <div className="grid cols-3">
          {DEPARTMENTS.map((d) => {
            const list = entries.filter((e) => e.dept === d.id).sort((a, b) => a.offset - b.offset);
            return (
              <div key={d.id} className="kcol" style={cssVar('--c', d.color)}>
                <div className="kcol-head">
                  <DeptIcon dept={d.id} />
                  <span className="grow">{d.name}</span>
                  <span className="count">{list.length}</span>
                </div>
                {list.map((e) => (
                  <div key={e.key} className="kcard" style={{ cursor: 'default', gap: 4 }}>
                    <span className="small">{e.title}</span>
                    <span className="small faint row" style={{ gap: 6 }}>
                      {days(e.offset)}
                      {e.key.startsWith('x') && (
                        <span className="tag" style={cssVar('--c', '#188038')}>
                          Club
                        </span>
                      )}
                      {e.deps.length > 0 && (
                        <span title="Waits on other tasks">
                          <Icon name="lock" size={14} /> {e.deps.length}
                        </span>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
        <p className="small faint">Built-in tasks and their dependencies live in the code (server/playbooks.ts); ask IT to change those.</p>
      </div>
      {adding && <ExtraDialog onClose={() => setAdding(false)} />}
    </div>
  );
}

function ExtraDialog({ onClose }: { onClose: () => void }) {
  const [f, setF] = useState({ dept: 'logistics' as DeptId, title: '', description: '', offsetDays: -14, types: [] as EventType[], priority: 'medium' as Priority });
  const save = useMut(() => api.post('/playbook/extras', f), { invalidate: ['playbook'], success: 'Added to the playbook', onSuccess: onClose });
  return (
    <Dialog
      title="Add a playbook task"
      icon="menu_book"
      onClose={onClose}
      onSubmit={() => f.title.trim().length >= 2 && save.mutate(undefined)}
      actions={
        <>
          <button type="button" className="btn text" onClick={onClose}>
            Cancel
          </button>
          <button className="btn" disabled={f.title.trim().length < 2}>
            Add
          </button>
        </>
      }
    >
      <Field label="Task title">
        <input className="input" autoFocus value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Ask the administration for the night authorization" />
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
        <Field label="Days before the event" hint="For a full-size event; shorter events scale it down.">
          <input type="number" className="input" min={0} max={180} value={-f.offsetDays} onChange={(e) => setF({ ...f, offsetDays: -Math.abs(Number(e.target.value) || 0) })} />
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
      </div>
      <div className="field">
        <span className="field-label">For which events</span>
        <div className="row wrap" style={{ gap: 6 }}>
          <button type="button" className={`chip ${!f.types.length ? 'selected' : ''}`} onClick={() => setF({ ...f, types: [] })}>
            All events
          </button>
          {EVENT_TYPES.map((t) => (
            <button type="button" key={t.id} className={`chip ${f.types.includes(t.id) ? 'selected' : ''}`} onClick={() => setF({ ...f, types: f.types.includes(t.id) ? f.types.filter((x) => x !== t.id) : [...f.types, t.id] })}>
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <Field label="Instructions (optional)">
        <textarea className="textarea" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      </Field>
    </Dialog>
  );
}
