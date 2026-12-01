// HR: attendance per event and contribution points.
// Points = finished tasks (by priority) + events attended + bonuses given by HR.
import { useMemo, useState } from 'react';
import { DEPARTMENTS, POINTS, type AttendanceStatus } from '../../../shared/constants';
import { Avatar, Dialog, Field, Icon, InfinityAura } from '../../components/ui';
import { api } from '../../lib/api';
import { timeAgo } from '../../lib/format';
import { useAttendance, useEvents, useMut, usePointAdjustments, usePoints, useUsers } from '../../lib/queries';
import { canLead, useCurrentUser } from '../../lib/session';

export function PointsPanel() {
  const me = useCurrentUser();
  const canEdit = canLead(me, 'hr');
  const [tab, setTab] = useState<'board' | 'attendance'>('board');
  return (
    <div className="card">
      <div className="card-title">
        <Icon name="stars" fill style={{ color: 'var(--g-yellow)' }} />
        <h3>Members' contribution</h3>
        <div className="seg">
          <button className={tab === 'board' ? 'on' : ''} onClick={() => setTab('board')}>
            Points
          </button>
          <button className={tab === 'attendance' ? 'on' : ''} onClick={() => setTab('attendance')}>
            Attendance
          </button>
        </div>
      </div>
      {tab === 'board' ? <Leaderboard canEdit={canEdit} /> : <AttendanceSheet canEdit={canEdit} />}
    </div>
  );
}

function Leaderboard({ canEdit }: { canEdit: boolean }) {
  const { data: points = [] } = usePoints();
  const { data: users = [] } = useUsers();
  const { data: history = [] } = usePointAdjustments();
  const [give, setGive] = useState(false);
  const byId = new Map(users.map((u) => [u.id, u]));
  return (
    <div className="col" style={{ gap: 4 }}>
      <p className="small faint" style={{ marginTop: -6 }}>
        Finished task: {POINTS.task.low}–{POINTS.task.urgent} pts by priority · event attended: {POINTS.present} pts · plus bonuses from HR.
      </p>
      {points.slice(0, 15).map((p, i) => {
        const u = byId.get(p.userId);
        if (!u) return null;
        return (
          <div key={p.userId} className="row" style={{ padding: '5px 0' }}>
            <span className="faint small" style={{ width: 20, textAlign: 'right' }}>
              {i + 1}
            </span>
            <Avatar user={u} size={28} />
            <span className="col grow" style={{ gap: 0, minWidth: 0 }}>
              <span className="ellipsis">{u.name}</span>
              <span className="small faint">
                {p.tasksDone} tasks · {p.attended} events{p.bonus ? ` · ${p.bonus > 0 ? '+' : ''}${p.bonus} bonus` : ''}
              </span>
            </span>
            {p.infinite ? <InfinityAura size={24} /> : <strong>{p.total}</strong>}
          </div>
        );
      })}
      {canEdit && (
        <button className="btn tonal small" style={{ alignSelf: 'flex-start', marginTop: 8 }} onClick={() => setGive(true)}>
          <Icon name="add" />
          Give or remove points
        </button>
      )}
      {history.length > 0 && (
        <details style={{ marginTop: 8 }}>
          <summary className="small muted" style={{ cursor: 'pointer' }}>
            Recent bonuses
          </summary>
          {history.slice(0, 10).map((h) => (
            <div key={h.id} className="small row" style={{ padding: '4px 0' }}>
              <strong className={h.points > 0 ? 'ok' : 'danger'}>
                {h.points > 0 ? '+' : ''}
                {h.points}
              </strong>
              <span className="grow">
                {byId.get(h.userId)?.name} — {h.reason}
              </span>
              <span className="faint">{timeAgo(h.createdAt)}</span>
            </div>
          ))}
        </details>
      )}
      {give && <GivePoints onClose={() => setGive(false)} />}
    </div>
  );
}

function GivePoints({ onClose }: { onClose: () => void }) {
  const { data: users = [] } = useUsers();
  const [userId, setUserId] = useState<number>(0);
  const [points, setPoints] = useState(5);
  const [reason, setReason] = useState('');
  const save = useMut(() => api.post('/points', { userId, points, reason }), { invalidate: ['points'], success: 'Points saved — the member is notified', onSuccess: onClose });
  return (
    <Dialog
      title="Give or remove points"
      icon="stars"
      size="narrow"
      onClose={onClose}
      onSubmit={() => userId && points && reason.trim().length >= 2 && save.mutate(undefined)}
      actions={
        <>
          <button type="button" className="btn text" onClick={onClose}>
            Cancel
          </button>
          <button className="btn" disabled={!userId || !points || reason.trim().length < 2}>
            Save
          </button>
        </>
      }
    >
      <Field label="Member">
        <select className="select" value={userId} onChange={(e) => setUserId(Number(e.target.value))}>
          <option value={0}>Choose…</option>
          {users
            .filter((u) => u.active)
            .map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
        </select>
      </Field>
      <Field label="Points" hint="Negative to remove, between -50 and 50.">
        <input type="number" className="input" min={-50} max={50} value={points} onChange={(e) => setPoints(Number(e.target.value))} />
      </Field>
      <Field label="Reason">
        <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Stayed until the end of setup" />
      </Field>
    </Dialog>
  );
}

const STATUS: { id: AttendanceStatus; label: string; color: string }[] = [
  { id: 'present', label: 'Present', color: '#188038' },
  { id: 'excused', label: 'Excused', color: '#E37400' },
  { id: 'absent', label: 'Absent', color: '#D93025' },
];

function AttendanceSheet({ canEdit }: { canEdit: boolean }) {
  const { data: events = [] } = useEvents(true);
  const { data: users = [] } = useUsers();
  const sorted = useMemo(() => [...events].sort((a, b) => b.startDate.localeCompare(a.startDate)), [events]);
  const [eventId, setEventId] = useState<number | null>(null);
  const current = eventId ?? sorted[0]?.id ?? null;
  const { data: marks = [] } = useAttendance(current);
  const mark = useMut((b: { userId: number; status: AttendanceStatus | null }) => api.put(`/events/${current}/attendance`, b), { invalidate: ['points'] });
  const status = new Map(marks.map((m) => [m.userId, m.status]));
  const active = users.filter((u) => u.active);
  return (
    <div className="col" style={{ gap: 10 }}>
      <select className="select" value={current ?? ''} onChange={(e) => setEventId(Number(e.target.value))}>
        {sorted.map((e) => (
          <option key={e.id} value={e.id}>
            {e.name}
          </option>
        ))}
      </select>
      <span className="small faint">
        {marks.filter((m) => m.status === 'present').length} present of {active.length} members{canEdit ? '' : ' · only HR managers can change this'}
      </span>
      {DEPARTMENTS.map((d) => {
        const list = active.filter((u) => u.department === d.id);
        if (!list.length) return null;
        return (
          <div key={d.id} className="col" style={{ gap: 2 }}>
            <span className="overline" style={{ color: d.color }}>
              {d.name}
            </span>
            {list.map((u) => {
              const s = status.get(u.id) ?? null;
              return (
                <div key={u.id} className="row" style={{ padding: '3px 0' }}>
                  <Avatar user={u} size={24} />
                  <span className="grow ellipsis small">{u.name}</span>
                  <div className="row" style={{ gap: 4 }}>
                    {STATUS.map((st) => (
                      <button
                        key={st.id}
                        className={`chip ${s === st.id ? 'selected' : ''}`}
                        style={{ height: 26, padding: '0 8px', fontSize: 12, ...(s === st.id ? { background: st.color, color: '#fff' } : {}) }}
                        disabled={!canEdit}
                        onClick={() => mark.mutate({ userId: u.id, status: s === st.id ? null : st.id })}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
