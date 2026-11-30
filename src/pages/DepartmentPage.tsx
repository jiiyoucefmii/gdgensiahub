import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { COMM_KINDS, COMM_STATUSES, deptById, DEPT_REQUIRES, gateById, SPONSOR_STAGES, type DeptId } from '../../shared/constants';
import { AssetDialog, AssetGrid } from '../features/brand/BrandKit';
import { ContentCalendar } from '../features/media/MediaTab';
import { NewTaskDialog } from '../features/tasks/NewTaskDialog';
import { TaskViews, VIEW_OPTIONS, type TaskView } from '../features/tasks/TaskViews';
import { Avatar, cssVar, Empty, Icon, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { dueLabel, money } from '../lib/format';
import { useEvents, useResource, useTasks, useUsers } from '../lib/queries';
import { useQuery } from '@tanstack/react-query';
import { isLead, useCurrentUser, useCanEdit } from '../lib/session';
import { Workload } from '../features/club/Workload';
import { PointsPanel } from '../features/club/PointsPanel';
import type { EventSponsor } from '../../shared/types';

export function DepartmentPage() {
  const { deptId } = useParams();
  const dept = deptById(deptId);
  const me = useCurrentUser();
  const lead = isLead(me);
  const { data: users = [] } = useUsers();
  const { data: events = [] } = useEvents();
  const { data: tasks = [], isLoading } = useTasks({ department: deptId, activeEvents: true }, !!dept);
  const [view, setView] = useState<TaskView>(lead ? 'status' : 'list');
  const [newTask, setNewTask] = useState(false);
  const eventNames = useMemo(() => new Map(events.map((e) => [e.id, e.name])), [events]);
  if (!dept) return <Empty icon="error" title="Unknown department" />;

  const members = users.filter((u) => u.active && u.department === dept.id).sort((a, b) => (a.role === 'manager' ? -1 : 1) - (b.role === 'manager' ? -1 : 1));
  const open = tasks.filter((t) => t.status !== 'done');
  const requests = open.filter((t) => t.kind === 'request');
  const late = open.filter((t) => t.dueDate && dueLabel(t.dueDate).tone === 'late');

  return (
    <div className="page">
      <div className="page-head">
        <span className="dept-icon lg" style={cssVar('--c', dept.color)}>
          <Icon name={dept.icon} />
        </span>
        <div className="titles">
          <h1>{dept.name}</h1>
          <p className="muted">{dept.mission}</p>
        </div>
        {lead && (
          <button className="btn tonal" onClick={() => setNewTask(true)}>
            <Icon name="add_task" />
            New task
          </button>
        )}
      </div>

      <div className="grid split-rev">
        <div className="col" style={{ gap: 16 }}>
          <div className="card">
            <div className="card-title">
              <Icon name="group" style={{ color: dept.color }} />
              <h3>Team</h3>
              <span className="small faint">{members.length}</span>
            </div>
            {members.length === 0 && <p className="small muted">No members yet. The admin adds them from Members.</p>}
            {members.map((u) => (
              <div key={u.id} className="row" style={{ padding: '6px 0' }}>
                <Avatar user={u} size={32} />
                <span className="col grow" style={{ gap: 0, minWidth: 0 }}>
                  <span className="ellipsis">{u.name}</span>
                  <span className="small faint ellipsis">{u.title || u.email}</span>
                </span>
                {u.role !== 'member' && (
                  <span className="tag" style={cssVar('--c', dept.color)}>
                    {u.role === 'admin' ? 'Super admin' : 'Manager'}
                  </span>
                )}
                <span className="small faint">{open.filter((t) => t.assigneeId === u.id).length} open</span>
              </div>
            ))}
          </div>

          <div className="card">
            <div className="card-title">
              <Icon name="account_tree" style={{ color: dept.color }} />
              <h3>Can we start?</h3>
            </div>
            <p className="small faint" style={{ marginTop: -8, marginBottom: 10 }}>
              {dept.name} waits on: {DEPT_REQUIRES[dept.id].map((g) => gateById(g).label).join(' + ')}
            </p>
            {events.length === 0 && <p className="small muted">No active events.</p>}
            {events.map((e) => {
              const done = new Set(e.gates.filter((g) => g.done).map((g) => g.id));
              const waiting = DEPT_REQUIRES[dept.id].filter((g) => !done.has(g));
              return (
                <Link key={e.id} to={`/events/${e.id}`} className="list-row" style={{ color: 'inherit', textDecoration: 'none', padding: '8px 6px' }}>
                  <span className="dot-c" style={cssVar('--c', e.color)} />
                  <span className="grow ellipsis">{e.name}</span>
                  {waiting.length ? (
                    <span className="tag" style={cssVar('--c', 'var(--error)')} title={waiting.map((g) => gateById(g).label).join(', ')}>
                      <Icon name="hourglass_top" />
                      Waiting
                    </span>
                  ) : (
                    <span className="tag" style={cssVar('--c', 'var(--success)')}>
                      <Icon name="play_circle" />
                      Go
                    </span>
                  )}
                </Link>
              );
            })}
          </div>

          {lead && <Workload dept={dept.id} members={members} tasks={tasks} color={dept.color} />}
          {lead && (<div className="grid cols-2">
            <div className="card tight">
              <div className="stat">
                <span className="label">Requests in</span>
                <span className="value sm">{requests.length}</span>
              </div>
            </div>
            <div className="card tight">
              <div className="stat">
                <span className="label">Late</span>
                <span className={`value sm ${late.length ? 'danger' : ''}`}>{late.length}</span>
              </div>
            </div>
          </div>)}
        </div>

        <div className="col" style={{ gap: 16 }}>
          <DeptSpecial dept={dept.id} eventNames={eventNames} />
          {dept.id === 'hr' && lead && <PointsPanel />}
          <div className="card">
            <div className="card-title">
              <Icon name="task_alt" style={{ color: dept.color }} />
              <h3>Tasks across active events</h3>
              <div className="seg">
                {VIEW_OPTIONS.filter((v) => v.id !== 'department').map((v) => (
                  <button key={v.id} className={view === v.id ? 'on' : ''} onClick={() => setView(v.id)} title={v.label}>
                    <Icon name={v.icon} />
                  </button>
                ))}
              </div>
            </div>
            {isLoading ? <Spinner center /> : <TaskViews tasks={tasks} view={view} eventNames={eventNames} />}
          </div>
        </div>
      </div>
      {newTask && <NewTaskDialog department={dept.id} onClose={() => setNewTask(false)} />}
    </div>
  );
}

/** Each department gets its own working surface next to its tasks. */
function DeptSpecial({ dept, eventNames }: { dept: DeptId; eventNames: Map<number, string> }) {
  if (dept === 'design') return <ClubBrand />;
  if (dept === 'media') return <MediaAcross eventNames={eventNames} />;
  if (dept === 'ext') return <SponsorsAcross eventNames={eventNames} />;
  if (dept === 'hr') return <CommsAcross eventNames={eventNames} />;
  return null;
}

function ClubBrand() {
  const { data: club = [] } = useResource('assets', 'club');
  const [adding, setAdding] = useState(false);
  const canEdit = useCanEdit('assets');
  return (
    <div className="card">
      <div className="card-title">
        <Icon name="corporate_fare" style={{ color: 'var(--g-red)' }} />
        <h3>Club brand library</h3>
        {canEdit && (
          <button className="btn text small" onClick={() => setAdding(true)}>
            <Icon name="add" />
            Add
          </button>
        )}
      </div>
      <p className="small faint" style={{ marginTop: -8, marginBottom: 12 }}>
        GDG on Campus ENSIA logos, colors, fonts and templates shared by every event. Each event also has its own brand kit.
      </p>
      {club.length ? <AssetGrid assets={club} /> : <p className="muted small">Nothing yet — add the club logos and the GDG colors.</p>}
      {adding && <AssetDialog eventId={null} kind="logo" onClose={() => setAdding(false)} />}
    </div>
  );
}

function MediaAcross({ eventNames }: { eventNames: Map<number, string> }) {
  const navigate = useNavigate();
  const { data: items = [] } = useResource('content');
  return (
    <div className="card">
      <div className="card-title">
        <Icon name="calendar_month" style={{ color: 'var(--g-yellow)' }} />
        <h3>Content calendar — all events</h3>
      </div>
      <ContentCalendar items={items} onOpen={(c) => navigate(`/events/${c.eventId}/media?item=${c.id}`)} eventNames={eventNames} />
    </div>
  );
}

function SponsorsAcross({ eventNames }: { eventNames: Map<number, string> }) {
  const ids = [...eventNames.keys()];
  const { data = [] } = useQuery({
    queryKey: ['sponsors', 'across', ids],
    queryFn: async () => (await Promise.all(ids.map((id) => api.get<EventSponsor[]>(`/events/${id}/sponsors`)))).flat(),
    enabled: ids.length > 0,
  });
  const followups = data.filter((p) => p.nextFollowup && !['confirmed', 'declined'].includes(p.stage)).sort((a, b) => a.nextFollowup!.localeCompare(b.nextFollowup!));
  return (
    <div className="card">
      <div className="card-title">
        <Icon name="handshake" style={{ color: 'var(--g-green)' }} />
        <h3>Sponsor pipeline — all events</h3>
        <Link to="/sponsors" className="small">
          Directory
        </Link>
      </div>
      <div className="row wrap" style={{ gap: 8, marginBottom: 12 }}>
        {SPONSOR_STAGES.map((s) => {
          const list = data.filter((p) => p.stage === s.id);
          return (
            <span key={s.id} className="tag lg" style={cssVar('--c', s.color)}>
              {s.label} · {list.length}
              {list.some((p) => p.amount) ? ` · ${money(list.reduce((a, p) => a + p.amount, 0))}` : ''}
            </span>
          );
        })}
      </div>
      <span className="label">Follow-ups</span>
      {followups.length === 0 && <p className="small muted">No follow-up planned.</p>}
      {followups.slice(0, 8).map((p) => {
        const d = dueLabel(p.nextFollowup);
        return (
          <Link key={p.id} to={`/events/${p.eventId}/sponsors`} className="list-row" style={{ color: 'inherit', textDecoration: 'none' }}>
            <span className="grow ellipsis">
              {p.sponsor.name} <span className="faint small">· {eventNames.get(p.eventId)}</span>
            </span>
            <span className={`due ${d.tone}`}>{d.text}</span>
          </Link>
        );
      })}
    </div>
  );
}

function CommsAcross({ eventNames }: { eventNames: Map<number, string> }) {
  const { data = [] } = useResource('comms');
  const pending = data.filter((c) => c.status !== 'sent');
  return (
    <div className="card">
      <div className="card-title">
        <Icon name="mail" style={{ color: '#A142F4' }} />
        <h3>Forms & emails to send</h3>
        <span className="small faint">{pending.length}</span>
      </div>
      {pending.length === 0 && <p className="small muted">Nothing pending.</p>}
      {pending.slice(0, 10).map((c) => {
        const k = COMM_KINDS.find((x) => x.id === c.kind)!;
        const s = COMM_STATUSES.find((x) => x.id === c.status)!;
        return (
          <Link key={c.id} to={`/events/${c.eventId}/comms`} className="list-row" style={{ color: 'inherit', textDecoration: 'none' }}>
            <Icon name={k.icon} className="faint" />
            <span className="grow ellipsis">
              {c.title} <span className="faint small">· {eventNames.get(c.eventId)}</span>
            </span>
            <span className="tag" style={cssVar('--c', s.color)}>
              {s.label}
            </span>
            {c.sendDate && <span className={`due ${dueLabel(c.sendDate).tone}`}>{dueLabel(c.sendDate).text}</span>}
          </Link>
        );
      })}
    </div>
  );
}
