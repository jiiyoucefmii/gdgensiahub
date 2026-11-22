import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { DEPARTMENTS, EVENT_TYPES, type EventType } from '../../../shared/constants';
import type { EventDetail } from '../../../shared/types';
import { cssVar, Dialog, Field, Icon } from '../../components/ui';
import { api } from '../../lib/api';
import { addDays, todayIso } from '../../lib/format';
import { useMut } from '../../lib/queries';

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
    generatePlaybook: true,
  });
  const { data: playbook = [] } = useQuery({
    queryKey: ['playbook', form.type],
    queryFn: () => api.get<{ key: string; dept: string; title: string }[]>(`/playbook?type=${form.type}`),
  });
  const create = useMut(() => api.post<EventDetail>('/events', form), {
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
      <label className="card flat tight row" style={{ cursor: 'pointer', alignItems: 'flex-start' }}>
        <input type="checkbox" className="check" checked={form.generatePlaybook} onChange={(e) => setForm({ ...form, generatePlaybook: e.target.checked })} style={{ marginTop: 2 }} />
        <span className="col grow" style={{ gap: 6 }}>
          <strong>Generate the club playbook — {playbook.length} tasks</strong>
          <span className="small muted">
            Every recurring task, assigned to its department, with deadlines fitted to the event date and the dependencies between departments.
          </span>
          <span className="row wrap" style={{ gap: 6 }}>
            {DEPARTMENTS.map((d) => (
              <span key={d.id} className="tag" style={cssVar('--c', d.color)}>
                <Icon name={d.icon} />
                {playbook.filter((p) => p.dept === d.id).length}
              </span>
            ))}
          </span>
        </span>
      </label>
    </Dialog>
  );
}
