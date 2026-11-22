import { useState } from 'react';
import { DEPARTMENTS, EVENT_TYPES, RETRO_COLUMNS, type DeptId, type EventType, type RetroKind } from '../../../shared/constants';
import type { EventDetail, RetroItem } from '../../../shared/types';
import { Avatar, cssVar, Dialog, Field, Icon, IconButton } from '../../components/ui';
import { api } from '../../lib/api';
import { daysUntil } from '../../lib/format';
import { useMut, useRetro, useUserMap } from '../../lib/queries';
import { canLead, useCurrentUser } from '../../lib/session';

/** After the event: what went well, what to improve, and what to change in the playbook. */
export function RetroTab({ event }: { event: EventDetail }) {
  const { data: items = [] } = useRetro(event.id);
  const [toPlaybook, setToPlaybook] = useState<RetroItem | null>(null);
  const ended = daysUntil(event.endDate) < 0;
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="col" style={{ gap: 4 }}>
        <h3>Retrospective</h3>
        <p className="small muted">
          {ended
            ? 'Everyone adds notes and votes. The admin turns the best actions into tasks every future event gets automatically.'
            : 'Open after the event. Leaders can already note things during preparation.'}
        </p>
      </div>
      <div className="grid cols-3">
        {RETRO_COLUMNS.map((c) => (
          <RetroColumn key={c.id} eventId={event.id} kind={c.id} items={items.filter((i) => i.kind === c.id)} onPlaybook={setToPlaybook} />
        ))}
      </div>
      {toPlaybook && <ToPlaybookDialog item={toPlaybook} eventType={event.type} onClose={() => setToPlaybook(null)} />}
    </div>
  );
}

function RetroColumn({ eventId, kind, items, onPlaybook }: { eventId: number; kind: RetroKind; items: RetroItem[]; onPlaybook: (i: RetroItem) => void }) {
  const me = useCurrentUser();
  const users = useUserMap();
  const col = RETRO_COLUMNS.find((c) => c.id === kind)!;
  const [text, setText] = useState('');
  const add = useMut(() => api.post(`/events/${eventId}/retro`, { kind, text }), { invalidate: ['retro'], onSuccess: () => setText('') });
  const vote = useMut((id: number) => api.post(`/retro/${id}/vote`), { invalidate: ['retro'] });
  const del = useMut((id: number) => api.del(`/retro/${id}`), { invalidate: ['retro'] });
  const sorted = [...items].sort((a, b) => b.votes.length - a.votes.length);
  return (
    <div className="kcol" style={{ ...cssVar('--c', col.color), borderTop: `4px solid ${col.color}` }}>
      <div className="kcol-head">
        <Icon name={col.icon} size={18} style={{ color: col.color }} />
        <span className="grow">{col.label}</span>
        <span className="count">{items.length}</span>
      </div>
      <span className="small faint" style={{ padding: '0 8px' }}>
        {col.hint}
      </span>
      {sorted.map((i) => {
        const mine = i.votes.includes(me.id);
        return (
          <div key={i.id} className="kcard" style={{ cursor: 'default' }}>
            <span style={{ whiteSpace: 'pre-wrap' }}>{i.text}</span>
            <div className="meta">
              <Avatar user={i.userId ? users.get(i.userId) : null} size={20} />
              <button className={`chip ${mine ? 'selected' : ''}`} style={{ height: 26, padding: '0 8px' }} onClick={() => vote.mutate(i.id)}>
                <Icon name="thumb_up" fill={mine} />
                {i.votes.length || ''}
              </button>
              {i.playbookId && (
                <span className="tag" style={cssVar('--c', '#188038')} title="Every future event gets this as a task">
                  <Icon name="menu_book" />
                  In playbook
                </span>
              )}
              <span className="grow" />
              {kind === 'action' && !i.playbookId && me.role === 'admin' && (
                <button className="btn text small" onClick={() => onPlaybook(i)}>
                  Add to playbook
                </button>
              )}
              {(i.userId === me.id || canLead(me)) && <IconButton icon="close" label="Remove" size="xs" onClick={() => del.mutate(i.id)} />}
            </div>
          </div>
        );
      })}
      <textarea
        className="textarea"
        style={{ minHeight: 56 }}
        placeholder="Add a note… (Enter to add)"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && text.trim().length >= 2) {
            e.preventDefault();
            add.mutate(undefined);
          }
        }}
      />
    </div>
  );
}

function ToPlaybookDialog({ item, eventType, onClose }: { item: RetroItem; eventType: EventType; onClose: () => void }) {
  const [f, setF] = useState({ dept: 'logistics' as DeptId, title: item.text.split('\n')[0].slice(0, 190), offsetDays: -14, types: [] as EventType[], priority: 'medium' });
  const save = useMut(() => api.post(`/retro/${item.id}/playbook`, f), { invalidate: ['retro', 'playbook'], success: 'Added — every future event gets this task', onSuccess: onClose });
  return (
    <Dialog
      title="Add to the club playbook"
      icon="menu_book"
      onClose={onClose}
      onSubmit={() => save.mutate(undefined)}
      actions={
        <>
          <button type="button" className="btn text" onClick={onClose}>
            Cancel
          </button>
          <button className="btn">Add to playbook</button>
        </>
      }
    >
      <Field label="Task title">
        <input className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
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
        <Field label="When" hint="Days before the event starts (for a full-size event).">
          <input type="number" className="input" min={1} max={180} value={-f.offsetDays} onChange={(e) => setF({ ...f, offsetDays: -Math.abs(Number(e.target.value) || 0) })} />
        </Field>
      </div>
      <div className="field">
        <span className="field-label">For which events</span>
        <div className="row wrap" style={{ gap: 6 }}>
          <button type="button" className={`chip ${f.types.length === 0 ? 'selected' : ''}`} onClick={() => setF({ ...f, types: [] })}>
            All events
          </button>
          {EVENT_TYPES.map((t) => (
            <button
              type="button"
              key={t.id}
              className={`chip ${f.types.includes(t.id) ? 'selected' : ''}`}
              onClick={() => setF({ ...f, types: f.types.includes(t.id) ? f.types.filter((x) => x !== t.id) : [...f.types, t.id] })}
            >
              {t.label}
              {t.id === eventType && ' (this one)'}
            </button>
          ))}
        </div>
      </div>
    </Dialog>
  );
}
