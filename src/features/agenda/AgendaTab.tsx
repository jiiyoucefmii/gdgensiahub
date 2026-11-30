import { useState } from 'react';
import { AGENDA_KINDS, deptById, type AgendaKind, type DeptId } from '../../../shared/constants';
import type { AgendaItem, EventDetail } from '../../../shared/types';
import { DeptSelect, UserPicker } from '../../components/pickers';
import { Avatar, confirmDialog, cssVar, DeptTag, Dialog, Empty, Field, Icon } from '../../components/ui';
import { api } from '../../lib/api';
import { addDays, fmtDate } from '../../lib/format';
import { useMut, useResource, useUserMap } from '../../lib/queries';
import { canLead, useCurrentUser, useCanEdit } from '../../lib/session';

export function AgendaTab({ event }: { event: EventDetail }) {
  const me = useCurrentUser();
  const canEdit = useCanEdit('agenda');
  const users = useUserMap();
  const { data: slots = [] } = useResource('agenda', event.id);
  const days: string[] = [];
  for (let d = event.startDate; d <= event.endDate && days.length < 14; d = addDays(d, 1)) days.push(d);
  const [day, setDay] = useState(days[0]);
  const [editing, setEditing] = useState<AgendaItem | 'new' | null>(null);
  const final = event.gates.find((g) => g.id === 'run_of_show')!.done;
  const list = slots.filter((s) => s.day === day);
  const unowned = slots.filter((s) => !s.ownerId).length;
  const finalize = useMut((done: boolean) => api.post(`/events/${event.id}/gates/run_of_show`, { done }), {
    invalidate: ['events'],
    success: (r: any) => (r?.gates?.find((g: any) => g.id === 'run_of_show')?.done ? 'Run of show is final — the whole team is notified' : 'Run of show reopened'),
  });

  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="row wrap">
        <div className="col grow" style={{ gap: 4 }}>
          <h3>Timeline & run of show</h3>
          <p className="small muted">Every slot has a time, a place and one responsible person. That is what makes event day calm.</p>
        </div>
        {unowned > 0 && (
          <span className="tag lg" style={cssVar('--c', 'var(--error)')}>
            <Icon name="person_off" />
            {unowned} slot{unowned > 1 ? 's' : ''} without an owner
          </span>
        )}
        {canLead(me, 'logistics') &&
          (final ? (
            <button className="btn tonal" style={{ background: 'var(--success-container)', color: 'var(--success)' }} onClick={async () => (await confirmDialog({ title: 'Reopen the run of show?', confirm: 'Reopen' })) && finalize.mutate(false)}>
              <Icon name="flag" fill />
              Final
            </button>
          ) : (
            <button
              className="btn"
              disabled={!slots.length}
              onClick={async () => {
                if (unowned && !(await confirmDialog({ title: `${unowned} slot(s) have no owner`, body: 'Mark the run of show final anyway?', confirm: 'Mark final' }))) return;
                finalize.mutate(true);
              }}
            >
              <Icon name="flag" />
              Mark run of show final
            </button>
          ))}
        {canEdit && (
          <button className="btn tonal" onClick={() => setEditing('new')}>
            <Icon name="add" />
            Add slot
          </button>
        )}
      </div>

      {days.length > 1 && (
        <div className="tabs">
          {days.map((d, i) => (
            <button key={d} className={`tab ${day === d ? 'active' : ''}`} onClick={() => setDay(d)}>
              Day {i + 1}
              <span className="count">{fmtDate(d, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
            </button>
          ))}
        </div>
      )}

      {list.length === 0 ? (
        <Empty icon="view_timeline" title="Nothing planned for this day" body="Add check-in, opening ceremony, talks, meals, judging…" action={canEdit ? <button className="btn" onClick={() => setEditing('new')}>Add the first slot</button> : undefined} />
      ) : (
        <div className="col" style={{ gap: 2 }}>
          {list.map((s) => {
            const k = AGENDA_KINDS.find((x) => x.id === s.kind)!;
            const owner = s.ownerId ? users.get(s.ownerId) : null;
            return (
              <div key={s.id} className="agenda-slot" style={cssVar('--c', k.color)} onClick={() => canEdit && setEditing(s)}>
                <div className="time col" style={{ gap: 0 }}>
                  <span className="strong">{s.startTime}</span>
                  <span className="small faint">{s.endTime}</span>
                </div>
                <div className="bar" />
                <div className="col" style={{ gap: 4, minWidth: 0 }}>
                  <span className="row">
                    <Icon name={k.icon} size={18} style={{ color: k.color }} />
                    <span className="strong">{s.title}</span>
                  </span>
                  <span className="row small muted wrap">
                    {s.location && (
                      <span className="row" style={{ gap: 2 }}>
                        <Icon name="location_on" size={16} />
                        {s.location}
                      </span>
                    )}
                    {s.department && <DeptTag dept={s.department} />}
                    {s.notes && <span className="ellipsis">{s.notes}</span>}
                  </span>
                </div>
                <div className="row">
                  {owner ? (
                    <>
                      <Avatar user={owner} size={28} />
                      <span className="small hide-sm">{owner.name}</span>
                    </>
                  ) : (
                    <span className="tag" style={cssVar('--c', 'var(--error)')}>
                      No owner
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {editing && <SlotDialog eventId={event.id} day={day} days={days} item={editing === 'new' ? null : editing} last={list.at(-1)} onClose={() => setEditing(null)} />}
    </div>
  );
}

function SlotDialog({ eventId, day, days, item, last, onClose }: { eventId: number; day: string; days: string[]; item: AgendaItem | null; last?: AgendaItem; onClose: () => void }) {
  const [f, setF] = useState({
    day: item?.day ?? day,
    startTime: item?.startTime ?? last?.endTime ?? '09:00',
    endTime: item?.endTime ?? (last ? plus(last.endTime, 60) : '10:00'),
    title: item?.title ?? '',
    kind: (item?.kind ?? 'talk') as AgendaKind,
    location: item?.location ?? last?.location ?? '',
    department: (item?.department ?? 'logistics') as DeptId | null,
    ownerId: item?.ownerId ?? null,
    notes: item?.notes ?? '',
  });
  const save = useMut(() => (item ? api.patch(`/agenda/${item.id}`, f) : api.post('/agenda', { eventId, ...f })), { invalidate: ['agenda'], success: 'Saved', onSuccess: onClose });
  const del = useMut(() => api.del(`/agenda/${item!.id}`), { invalidate: ['agenda'], onSuccess: onClose });
  return (
    <Dialog
      title={item ? 'Edit slot' : 'New slot'}
      icon="schedule"
      onClose={onClose}
      onSubmit={() => f.title.trim() && save.mutate(undefined)}
      actions={
        <>
          {item && (
            <button type="button" className="btn text" style={{ color: 'var(--error)', marginRight: 'auto' }} onClick={() => del.mutate(undefined)}>
              Delete
            </button>
          )}
          <button type="button" className="btn text" onClick={onClose}>
            Cancel
          </button>
          <button className="btn" disabled={!f.title.trim()}>
            Save
          </button>
        </>
      }
    >
      <Field label="Title">
        <input className="input" autoFocus value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Opening ceremony" />
      </Field>
      <div className="row wrap" style={{ gap: 6 }}>
        {AGENDA_KINDS.map((k) => (
          <button type="button" key={k.id} className={`chip ${f.kind === k.id ? 'selected' : ''}`} onClick={() => setF({ ...f, kind: k.id })}>
            <Icon name={k.icon} style={{ color: f.kind === k.id ? undefined : k.color }} />
            {k.label}
          </button>
        ))}
      </div>
      <div className="form-grid">
        {days.length > 1 && (
          <Field label="Day" className="full">
            <select className="select" value={f.day} onChange={(e) => setF({ ...f, day: e.target.value })}>
              {days.map((d, i) => (
                <option key={d} value={d}>
                  Day {i + 1} — {fmtDate(d, { weekday: 'long', day: 'numeric', month: 'short' })}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Starts">
          <input type="time" className="input" value={f.startTime} onChange={(e) => setF({ ...f, startTime: e.target.value })} />
        </Field>
        <Field label="Ends">
          <input type="time" className="input" value={f.endTime} onChange={(e) => setF({ ...f, endTime: e.target.value })} />
        </Field>
        <Field label="Location">
          <input className="input" value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} placeholder="Main hall" />
        </Field>
        <Field label="Department in charge">
          <DeptSelect value={f.department} onChange={(department) => setF({ ...f, department })} allowNone />
        </Field>
        <Field label="Responsible person" className="full">
          <div>
            <UserPicker value={f.ownerId} dept={f.department} onChange={(ownerId) => setF({ ...f, ownerId })} placeholder="Choose who is in charge" />
          </div>
        </Field>
      </div>
      <Field label="Notes">
        <textarea className="textarea" style={{ minHeight: 64 }} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="Speaker, materials, mic, who to call…" />
      </Field>
      {f.department && <span className="small faint">{deptById(f.department)?.name} sees this slot on its department page.</span>}
    </Dialog>
  );
}

function plus(time: string, minutes: number) {
  const [h, m] = time.split(':').map(Number);
  const t = Math.min(23 * 60 + 59, h * 60 + m + minutes);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}
