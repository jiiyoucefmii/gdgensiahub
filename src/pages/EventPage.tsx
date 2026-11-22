import { lazy, Suspense, useMemo, useState } from 'react';
import { NavLink, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { deptById, EVENT_TYPES, eventTypeById, type DeptId } from '../../shared/constants';
import type { EventDetail, User } from '../../shared/types';
import { DayOf } from '../features/agenda/DayOf';
import { RetroTab } from '../features/events/RetroTab';
import { DuplicateEventDialog } from '../features/events/DuplicateEventDialog';
import { AgendaTab } from '../features/agenda/AgendaTab';
import { BrandKitTab } from '../features/brand/BrandKit';
import { BudgetTab } from '../features/budget/BudgetTab';
import { CommsTab } from '../features/comms/CommsTab';
import { Overview, phaseOf } from '../features/events/Overview';
import { MediaTab } from '../features/media/MediaTab';
import { SponsorsTab } from '../features/sponsors/SponsorsTab';
import { NewTaskDialog } from '../features/tasks/NewTaskDialog';
import { TaskViews, VIEW_OPTIONS, type TaskView } from '../features/tasks/TaskViews';
import { DeptFilter, UserPicker } from '../components/pickers';
import { confirmDialog, cssVar, Dialog, Empty, Field, Icon, IconButton, MenuItem, Popover, Spinner, useAnchor } from '../components/ui';
import { api } from '../lib/api';
import { countdown, fmtRange, todayIso } from '../lib/format';
import { useEvent, useMut, useTasks } from '../lib/queries';
import { canLead, isLead, useCurrentUser } from '../lib/session';

// The whiteboard is the heaviest screen: load it only when opened.
const Board = lazy(() => import('../features/board/Board').then((m) => ({ default: m.Board })));

const TABS: { id: string; label: string; icon: string; dept?: DeptId }[] = [
  { id: '', label: 'Overview', icon: 'space_dashboard' },
  { id: 'brainstorm', label: 'Brainstorm', icon: 'lightbulb' },
  { id: 'tasks', label: 'Tasks', icon: 'task_alt' },
  { id: 'sponsors', label: 'Sponsors', icon: 'handshake', dept: 'ext' },
  { id: 'budget', label: 'Budget', icon: 'payments', dept: 'logistics' },
  { id: 'brand', label: 'Brand kit', icon: 'palette', dept: 'design' },
  { id: 'media', label: 'Media', icon: 'photo_camera', dept: 'media' },
  { id: 'comms', label: 'HR comms', icon: 'mail', dept: 'hr' },
  { id: 'agenda', label: 'Agenda', icon: 'view_timeline', dept: 'logistics' },
  { id: 'retro', label: 'Retro', icon: 'psychology_alt' },
];

// Members see the tabs they need: their department's workspace plus the shared ones.
const MEMBER_TABS: Record<DeptId, string[]> = { ext: ['sponsors'], design: [], media: ['media'], hr: ['comms'], logistics: ['budget'], it: [] };
function visibleTabs(me: User, event: EventDetail) {
  const ended = event.endDate < todayIso();
  if (isLead(me)) return TABS; // leaders see everything, including the retro before the event ends
  const mine = me.department ? MEMBER_TABS[me.department] : [];
  return TABS.filter((t) => ['', 'brainstorm', 'tasks', 'brand', 'agenda'].includes(t.id) || mine.includes(t.id) || (t.id === 'retro' && ended));
}

export function EventPage() {
  const { eventId, tab = '' } = useParams();
  const id = Number(eventId);
  const { data: event, isLoading, error } = useEvent(id);

  if (isLoading) return <Spinner center />;
  if (error || !event) return <Empty icon="event_busy" title="Event not found" body="It may have been deleted." />;

  if (tab === 'live')
    return (
      <>
        <EventHeader event={event} tab={tab} compact />
        <div className="page" style={{ paddingTop: 20, maxWidth: 760 }}>
          <DayOf event={event} />
        </div>
      </>
    );

  if (tab === 'brainstorm')
    return (
      <>
        <EventHeader event={event} tab={tab} compact />
        <Suspense fallback={<Spinner center />}>
          <Board event={event} />
        </Suspense>
      </>
    );

  return (
    <>
      <EventHeader event={event} tab={tab} />
      <div className="page" style={{ paddingTop: 20 }}>
        {tab === '' && <Overview event={event} />}
        {tab === 'tasks' && <TasksTab event={event} />}
        {tab === 'sponsors' && <SponsorsTab event={event} />}
        {tab === 'budget' && <BudgetTab event={event} />}
        {tab === 'brand' && <BrandKitTab event={event} />}
        {tab === 'media' && <MediaTab event={event} />}
        {tab === 'comms' && <CommsTab event={event} />}
        {tab === 'agenda' && <AgendaTab event={event} />}
        {tab === 'retro' && <RetroTab event={event} />}
      </div>
    </>
  );
}

function EventHeader({ event, tab, compact }: { event: EventDetail; tab: string; compact?: boolean }) {
  const me = useCurrentUser();
  const navigate = useNavigate();
  const menu = useAnchor();
  const [edit, setEdit] = useState(false);
  const [dup, setDup] = useState(false);
  const type = eventTypeById(event.type);
  const phase = phaseOf(event);
  const archive = useMut(() => api.patch(`/events/${event.id}`, { archived: !event.archived }), { invalidate: ['events'], success: event.archived ? 'Event restored' : 'Event archived' });
  const del = useMut(() => api.del(`/events/${event.id}`), {
    invalidate: ['events', 'tasks'],
    success: 'Event deleted',
    onSuccess: () => navigate('/events'),
  });

  return (
    <header className="event-head" style={compact ? { paddingTop: 12, position: 'relative', borderBottom: '1px solid var(--divider)' } : undefined}>
      <div className="row wrap" style={{ gap: 12 }}>
        <span className="dept-icon lg" style={{ ...cssVar('--c', event.color), ...(compact ? { width: 36, height: 36, borderRadius: 10 } : {}) }}>
          <Icon name={type.icon} />
        </span>
        <div className="col grow" style={{ gap: 2, minWidth: 200 }}>
          <h1 style={compact ? { fontSize: 22, lineHeight: '28px' } : undefined}>{event.name}</h1>
          {!compact && (
            <div className="row wrap small muted" style={{ gap: 12 }}>
              <span className="row" style={{ gap: 4 }}>
                <Icon name={type.icon} size={16} />
                {type.label}
              </span>
              <span className="row" style={{ gap: 4 }}>
                <Icon name="event" size={16} />
                {fmtRange(event.startDate, event.endDate)}
              </span>
              {event.venue && (
                <span className="row" style={{ gap: 4 }}>
                  <Icon name="location_on" size={16} />
                  {event.venue}
                </span>
              )}
              {event.theme && (
                <span className="row" style={{ gap: 4 }}>
                  <Icon name="auto_awesome" size={16} />
                  {event.theme}
                </span>
              )}
            </div>
          )}
        </div>
        <span className="tag lg round" style={cssVar('--c', phase.color)}>
          <Icon name={phase.icon} />
          {phase.label}
        </span>
        <span className="countdown">{countdown(event.startDate, event.endDate)}</span>
        <NavLink to={`/events/${event.id}/live`} className={`btn small ${tab === 'live' ? '' : 'outlined'}`} title="Event-day view: what is happening now and who is in charge">
          <Icon name="live_tv" />
          Day-of
        </NavLink>
        {canLead(me) && <IconButton icon="more_vert" label="Event options" onClick={menu.open} />}
        {menu.anchor && (
          <Popover anchor={menu.anchor} onClose={menu.close} align="end" width={220}>
            <MenuItem icon="edit" onClick={() => (menu.close(), setEdit(true))}>
              Edit details
            </MenuItem>
            <MenuItem icon="content_copy" onClick={() => (menu.close(), setDup(true))}>
              Duplicate as new event
            </MenuItem>
            <MenuItem icon={event.archived ? 'unarchive' : 'archive'} onClick={() => (menu.close(), archive.mutate(undefined))}>
              {event.archived ? 'Restore' : 'Archive'}
            </MenuItem>
            {me.role === 'admin' && (
              <MenuItem
                icon="delete"
                danger
                onClick={async () => {
                  menu.close();
                  if (await confirmDialog({ title: `Delete ${event.name}?`, body: 'Every task, sponsor link, board item and asset of this event will be deleted. This cannot be undone.', confirm: 'Delete event', danger: true }))
                    del.mutate(undefined);
                }}
              >
                Delete event
              </MenuItem>
            )}
          </Popover>
        )}
      </div>
      <nav className="tabs" aria-label="Event sections">
        {visibleTabs(me, event).map((t) => {
          const d = t.dept ? deptById(t.dept) : null;
          return (
            <NavLink key={t.id} to={`/events/${event.id}${t.id ? '/' + t.id : ''}`} end className={() => `tab ${tab === t.id ? 'active' : ''}`} title={d ? `Owned by ${d.name}` : undefined}>
              <Icon name={t.icon} style={d && tab !== t.id ? { color: d.color } : undefined} />
              {t.label}
            </NavLink>
          );
        })}
      </nav>
      {edit && <EditEventDialog event={event} onClose={() => setEdit(false)} />}
      {dup && <DuplicateEventDialog event={event} onClose={() => setDup(false)} />}
    </header>
  );
}

function TasksTab({ event }: { event: EventDetail }) {
  const me = useCurrentUser();
  const lead = isLead(me);
  const [params, setParams] = useSearchParams();
  const { data: tasks = [], isLoading } = useTasks({ eventId: event.id });
  const [newTask, setNewTask] = useState(false);
  const [q, setQ] = useState('');
  const [assignee, setAssignee] = useState<number | null>(null);
  // Members open on a simple list of their own department; leaders on the department board.
  const view = (params.get('view') as TaskView) || (lead ? 'department' : 'list');
  const rawDept = params.get('dept');
  const dept = rawDept === 'all' ? null : ((rawDept as DeptId) || (lead ? null : me.department));
  const filter = params.get('filter');
  const setParam = (k: string, v: string | null) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    setParams(p, { replace: true });
  };

  const shown = useMemo(
    () =>
      tasks.filter(
        (t) =>
          (!dept || t.department === dept) &&
          (!assignee || t.assigneeId === assignee) &&
          (!q || t.title.toLowerCase().includes(q.toLowerCase())) &&
          (filter !== 'late' || (t.status !== 'done' && !!t.dueDate && t.dueDate < todayIso())) &&
          (filter !== 'blocked' || (t.status !== 'done' && t.blockedBy.length > 0)) &&
          (filter !== 'mine' || t.assigneeId !== null),
      ),
    [tasks, dept, assignee, q, filter],
  );

  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="row wrap" style={{ gap: 12 }}>
        <div className="seg">
          {VIEW_OPTIONS.map((v) => (
            <button key={v.id} className={view === v.id ? 'on' : ''} onClick={() => setParam('view', v.id)}>
              <Icon name={v.icon} />
              <span className="hide-sm">{v.label}</span>
            </button>
          ))}
        </div>
        <input className="input" style={{ width: 220, height: 36 }} placeholder="Filter tasks" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="row" style={{ gap: 4 }}>
          <span className="small muted">Assignee</span>
          <UserPicker value={assignee} onChange={setAssignee} placeholder="Anyone" compact />
        </div>
        <div className="row" style={{ gap: 6 }}>
          <button className={`chip ${filter === 'late' ? 'selected' : ''}`} onClick={() => setParam('filter', filter === 'late' ? null : 'late')}>
            <Icon name="event_busy" />
            Late
          </button>
          <button className={`chip ${filter === 'blocked' ? 'selected' : ''}`} onClick={() => setParam('filter', filter === 'blocked' ? null : 'blocked')}>
            <Icon name="lock" />
            Blocked
          </button>
        </div>
        <span className="grow" />
        <button className="btn" onClick={() => setNewTask(true)}>
          <Icon name="add_task" />
          New task
        </button>
      </div>
      <DeptFilter value={dept} onChange={(d) => setParam('dept', d ?? (lead ? null : 'all'))} />
      {isLoading ? <Spinner center /> : <TaskViews tasks={shown} view={view} endDate={event.endDate} />}
      {newTask && <NewTaskDialog eventId={event.id} department={dept} onClose={() => setNewTask(false)} />}
    </div>
  );
}

function EditEventDialog({ event, onClose }: { event: EventDetail; onClose: () => void }) {
  const [f, setF] = useState({
    name: event.name,
    type: event.type,
    startDate: event.startDate,
    endDate: event.endDate,
    venue: event.venue,
    expectedAttendees: event.expectedAttendees,
    fundingGoal: event.fundingGoal,
    description: event.description,
    color: event.color,
  });
  const save = useMut(() => api.patch(`/events/${event.id}`, f), { invalidate: ['events'], success: 'Event updated', onSuccess: onClose });
  return (
    <Dialog
      title="Edit event"
      icon="edit"
      onClose={onClose}
      onSubmit={() => save.mutate(undefined)}
      actions={
        <>
          <button type="button" className="btn text" onClick={onClose}>
            Cancel
          </button>
          <button className="btn">Save</button>
        </>
      }
    >
      <Field label="Name">
        <input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      </Field>
      <div className="form-grid">
        <Field label="Type">
          <select className="select" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as EventDetail['type'] })}>
            {EVENT_TYPES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Color">
          <div className="row" style={{ gap: 6 }}>
            {['#4285F4', '#EA4335', '#34A853', '#F9AB00', '#A142F4', '#12B5CB'].map((c) => (
              <button type="button" key={c} onClick={() => setF({ ...f, color: c })} style={{ width: 28, height: 28, borderRadius: '50%', border: f.color === c ? '3px solid var(--text)' : 'none', background: c, cursor: 'pointer' }} aria-label={c} />
            ))}
          </div>
        </Field>
        <Field label="Start date">
          <input type="date" className="input" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} />
        </Field>
        <Field label="End date">
          <input type="date" className="input" value={f.endDate} min={f.startDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} />
        </Field>
        <Field label="Venue">
          <input className="input" value={f.venue} onChange={(e) => setF({ ...f, venue: e.target.value })} />
        </Field>
        <Field label="Expected attendees">
          <input type="number" className="input" value={f.expectedAttendees} onChange={(e) => setF({ ...f, expectedAttendees: Number(e.target.value) || 0 })} />
        </Field>
        <Field label="Funding goal (DZD)">
          <input type="number" className="input" step={10000} value={f.fundingGoal} onChange={(e) => setF({ ...f, fundingGoal: Number(e.target.value) || 0 })} />
        </Field>
      </div>
      <Field label="Description">
        <textarea className="textarea" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      </Field>
      <p className="small faint">Changing the dates does not move existing task deadlines.</p>
    </Dialog>
  );
}
