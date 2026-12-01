import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { DEPARTMENTS, EVENT_TYPES, type EventType } from '../../../shared/constants';
import type { EventDetail } from '../../../shared/types';
import { cssVar, Dialog, Field, Icon } from '../../components/ui';
import { api } from '../../lib/api';
import { addDays, todayIso } from '../../lib/format';
import { useMut, usePlaybooks } from '../../lib/queries';

export function NewEventDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const [form, setForm] = useState({
    name: '',
    type: 'hackathon' as EventType,
    startDate: todayIso(60),
    endDate: addDays(todayIso(60), 2),
    venue: 'ENSIA',
    expectedAttendees: 150,
    fundingGoal: 0,
    description: '',
  });
  const { data: playbooks = [] } = usePlaybooks();
  // undefined = follow the type's default until the person picks one; null = no playbook.
  const [choice, setChoice] = useState<number | null | undefined>(undefined);
  const playbookId = choice !== undefined ? choice : (playbooks.find((p) => p.defaultTypes.includes(form.type))?.id ?? null);
  const playbook = playbooks.find((p) => p.id === playbookId);
  const create = useMut(() => api.post<EventDetail>('/events', { ...form, playbookId: choice }), {
    invalidate: ['events', 'tasks'],
    success: (e) => `${e.name} created — brainstorming is open`,
    onSuccess: (e) => {
      onClose();
      navigate(`/events/${e.id}/brainstorm`);
    },
  });

  const setType = (type: EventType) => {
    const days = type === 'workshop' || type === 'one_day' ? 0 : type === 'ideathon' ? 1 : 2;
    setForm({ ...form, type, endDate: addDays(form.startDate, days) });
  };

  return (
    <Dialog
      title="Start a new event"
      icon="celebration"
      size="wide"
      onClose={onClose}
      onSubmit={() => form.name.trim().length >= 2 && create.mutate(undefined)}
      actions={
        <>
          <button type="button" className="btn text" onClick={onClose}>
            Cancel
          </button>
          <button className="btn" disabled={form.name.trim().length < 2 || create.isPending}>
            <Icon name="rocket_launch" />
            Create & open brainstorm
          </button>
        </>
      }
    >
      <Field label="Event name">
        <input className="input" autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. ENSIA Hack 2027" />
      </Field>
      <div className="field">
        <span className="field-label">Type</span>
        <div className="row wrap" style={{ gap: 6 }}>
          {EVENT_TYPES.map((t) => (
            <button type="button" key={t.id} className={`chip ${form.type === t.id ? 'selected' : ''}`} onClick={() => setType(t.id)}>
              <Icon name={t.icon} />
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div className="form-grid">
        <Field label="Start date">
          <input
            type="date"
            className="input"
            value={form.startDate}
            onChange={(e) => setForm({ ...form, startDate: e.target.value, endDate: e.target.value > form.endDate ? e.target.value : form.endDate })}
          />
        </Field>
        <Field label="End date">
          <input type="date" className="input" min={form.startDate} value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} />
        </Field>
        <Field label="Venue">
          <input className="input" value={form.venue} onChange={(e) => setForm({ ...form, venue: e.target.value })} />
        </Field>
        <Field label="Expected attendees">
          <input type="number" min={0} className="input" value={form.expectedAttendees} onChange={(e) => setForm({ ...form, expectedAttendees: Number(e.target.value) || 0 })} />
        </Field>
        <Field label="Funding goal (DZD)" hint="Optional — what you hope sponsors will cover">
          <input type="number" min={0} step={10000} className="input" value={form.fundingGoal} onChange={(e) => setForm({ ...form, fundingGoal: Number(e.target.value) || 0 })} />
        </Field>
      </div>
      <Field label="Short description">
        <textarea className="textarea" style={{ minHeight: 64 }} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="One or two lines. The idea and theme are decided on the brainstorm board." />
      </Field>
      <div className="card flat tight col" style={{ gap: 8 }}>
        <Field label="Playbook" hint={playbook ? playbook.description : 'The event starts without tasks.'}>
          <select className="select" value={playbookId ?? ''} onChange={(e) => setChoice(Number(e.target.value) || null)}>
            <option value="">No playbook — start empty</option>
            {playbooks.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {p.tasks.length} task{p.tasks.length === 1 ? '' : 's'}
              </option>
            ))}
          </select>
        </Field>
        {playbook && (
          <span className="row wrap" style={{ gap: 6 }}>
            {DEPARTMENTS.map((d) => (
              <span key={d.id} className="tag" style={cssVar('--c', d.color)} title={d.name}>
                <Icon name={d.icon} />
                {playbook.tasks.filter((t) => t.dept === d.id).length}
              </span>
            ))}
          </span>
        )}
      </div>
    </Dialog>
  );
}
