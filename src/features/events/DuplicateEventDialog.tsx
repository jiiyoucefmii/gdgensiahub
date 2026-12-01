import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { EventDetail } from '../../../shared/types';
import { Dialog, Field, Icon } from '../../components/ui';
import { api } from '../../lib/api';
import { addDays, daysUntil } from '../../lib/format';
import { useMut, usePlaybooks } from '../../lib/queries';

/** Start next year's edition from this one: same type, sponsors to re-contact, needs list, agenda. */
export function DuplicateEventDialog({ event, onClose }: { event: EventDetail; onClose: () => void }) {
  const navigate = useNavigate();
  const length = daysUntil(event.endDate) - daysUntil(event.startDate);
  const nextYear = addDays(event.startDate, 364);
  const [f, setF] = useState({
    name: event.name.replace(/\b(20\d\d)\b/, (y) => String(Number(y) + 1)) + (/\b20\d\d\b/.test(event.name) ? '' : ' (next edition)'),
    startDate: nextYear,
    endDate: addDays(nextYear, length),
    sponsors: true,
    needs: true,
    agenda: true,
    assets: false,
  });
  const { data: playbooks = [] } = usePlaybooks();
  const [choice, setChoice] = useState<number | null | undefined>(undefined);
  const preselected = playbooks.find((p) => p.defaultTypes.includes(event.type))?.id ?? null;
  const dup = useMut(() => api.post<EventDetail>(`/events/${event.id}/duplicate`, { ...f, playbookId: choice !== undefined ? choice : preselected }), {
    invalidate: ['events', 'tasks'],
    success: (e) => `${e.name} created`,
    onSuccess: (e) => {
      onClose();
      navigate(`/events/${e.id}`);
    },
  });
  const opt = (k: 'sponsors' | 'needs' | 'agenda' | 'assets', label: string, hint: string) => (
    <label className="row" style={{ cursor: 'pointer', alignItems: 'flex-start' }}>
      <input type="checkbox" className="check" checked={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.checked })} style={{ marginTop: 2 }} />
      <span className="col" style={{ gap: 0 }}>
        <span>{label}</span>
        <span className="small faint">{hint}</span>
      </span>
    </label>
  );
  return (
    <Dialog
      title={`New edition of ${event.name}`}
      icon="content_copy"
      onClose={onClose}
      onSubmit={() => dup.mutate(undefined)}
      actions={
        <>
          <button type="button" className="btn text" onClick={onClose}>
            Cancel
          </button>
          <button className="btn" disabled={dup.isPending || f.name.trim().length < 2}>
            <Icon name="content_copy" />
            Create
          </button>
        </>
      }
    >
      <Field label="Name">
        <input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      </Field>
      <div className="form-grid">
        <Field label="Start date">
          <input type="date" className="input" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value, endDate: addDays(e.target.value, length) })} />
        </Field>
        <Field label="End date">
          <input type="date" className="input" min={f.startDate} value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} />
        </Field>
      </div>
      <div className="card flat col" style={{ gap: 10 }}>
        <span className="label">Bring along</span>
        {opt('sponsors', 'Sponsors', 'Back to “To contact”, with a note of what they gave last time. Declined ones are left out.')}
        {opt('needs', 'List of needs', 'Same items and prices, all back to “Planned”.')}
        {opt('agenda', 'Agenda', 'Same slots, moved to the new dates. People in charge are cleared.')}
        {opt('assets', 'Brand kit', 'Copy the assets as a starting point (Design usually makes a new identity).')}
        <span className="small faint">A fresh brainstorm board and task list are always created.</span>
      </div>
      <Field label="Playbook for the new tasks">
        <select className="select" value={(choice !== undefined ? choice : preselected) ?? ''} onChange={(e) => setChoice(Number(e.target.value) || null)}>
          <option value="">No playbook — start empty</option>
          {playbooks.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} — {p.tasks.length} task{p.tasks.length === 1 ? '' : 's'}
            </option>
          ))}
        </select>
      </Field>
    </Dialog>
  );
}
