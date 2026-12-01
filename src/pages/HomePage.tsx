import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { deptById, DEPT_REQUIRES, gateById } from '../../shared/constants';
import type { EventSummary, Task } from '../../shared/types';
import { phaseOf } from '../features/events/Overview';
import { NewTaskDialog } from '../features/tasks/NewTaskDialog';
import { BlockedNote } from '../features/tasks/TaskCard';
import { cssVar, DeptTag, Due, Empty, Icon, InfinityAura, PriorityTag, Progress, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { countdown, fmtRange, firstName, greeting, pct, todayIso } from '../lib/format';
import { useEvents, useMut, useMyWork } from '../lib/queries';
import { isLead, useCurrentUser } from '../lib/session';
import { AnnounceDialog, Announcements } from '../features/club/Announcements';
import { MemberHome } from './MemberHome';

export function HomePage() {
  const me = useCurrentUser();
  return isLead(me) ? <LeadHome /> : <MemberHome />;
}

function LeadHome() {
  const me = useCurrentUser();
  const navigate = useNavigate();
  const { data: work, isLoading } = useMyWork();
  const { data: events = [] } = useEvents();
  const [newTask, setNewTask] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const [announce, setAnnounce] = useState(false);
  const dept = deptById(me.department);
  const today = todayIso();
  const week = todayIso(7);
  const eventNames = useMemo(() => new Map(events.map((e) => [e.id, e.name])), [events]);

  const open = (work?.assigned ?? []).filter((t) => t.status !== 'done');
  const done = (work?.assigned ?? []).filter((t) => t.status === 'done').sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''));
  const groups: { id: string; label: string; icon: string; tone?: string; list: Task[] }[] = [
    { id: 'late', label: 'Overdue', icon: 'event_busy', tone: 'var(--error)', list: open.filter((t) => t.dueDate && t.dueDate < today) },
    { id: 'today', label: 'Today', icon: 'today', tone: 'var(--warning)', list: open.filter((t) => t.dueDate === today) },
    { id: 'week', label: 'Next 7 days', icon: 'date_range', list: open.filter((t) => t.dueDate && t.dueDate > today && t.dueDate <= week) },
    { id: 'later', label: 'Later', icon: 'event_upcoming', list: open.filter((t) => t.dueDate && t.dueDate > week) },
    { id: 'none', label: 'No date', icon: 'event', list: open.filter((t) => !t.dueDate) },
  ];
  const blocked = open.filter((t) => t.blockedBy.length).length;
  const ready = open.filter((t) => !t.blockedBy.length).length;
  const upcoming = events.filter((e) => e.endDate >= today).slice(0, 3);

  const take = useMut((id: number) => api.patch(`/tasks/${id}`, { assigneeId: me.id }), { invalidate: ['tasks'], success: 'It’s yours' });

  return (
    <div className="page">
      <div className="page-head">
        <div className="titles">
          <h1>
            {greeting()}, {firstName(me.name)} {me.infiniteAura && <InfinityAura size={30} />}
          </h1>
          <p className="muted">
            {new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}
            {dept ? ` · ${me.role === 'manager' ? 'Manager, ' : ''}${dept.name}` : me.role === 'admin' ? ' · Super admin' : ''}
          </p>
        </div>
        <button className="btn outlined" onClick={() => setAnnounce(true)}>
          <Icon name="campaign" />
          Announce
        </button>
        <button className="btn tonal" onClick={() => setNewTask(true)}>
          <Icon name="add_task" />
          New task
        </button>
      </div>

      <Announcements />

      <div className="grid cols-4">
        <Stat icon="event_busy" label="Overdue" value={groups[0].list.length} tone={groups[0].list.length ? 'var(--error)' : undefined} />
        <Stat icon="today" label="Due in 7 days" value={groups[1].list.length + groups[2].list.length} />
        <Stat icon="play_circle" label="Ready to start" value={ready} tone="var(--success)" />
        <Stat icon="lock" label="Waiting on another team" value={blocked} />
      </div>

      <div className="grid split wide">
        <div className="card">
          <div className="card-title">
            <Icon name="task_alt" style={{ color: 'var(--primary)' }} />
            <h3>My tasks</h3>
            <span className="small faint">{open.length} open</span>
          </div>
          {isLoading && <Spinner center />}
          {!isLoading && open.length === 0 && (
            <Empty icon="celebration" title="Nothing assigned to you" body={dept ? `Pick something from the ${dept.name} queue, or ask your manager.` : 'Create a task or open an event to get started.'} />
          )}
          {groups.map(
            (g) =>
              g.list.length > 0 && (
                <div key={g.id} style={{ marginBottom: 8 }}>
                  <div className="row overline" style={{ padding: '8px 12px 4px', color: g.tone }}>
                    <Icon name={g.icon} size={16} />
                    {g.label} · {g.list.length}
                  </div>
                  {g.list.map((t) => (
                    <TaskRow key={t.id} t={t} eventName={eventNames.get(t.eventId ?? 0)} onOpen={() => navigate({ search: `?task=${t.id}` })} />
                  ))}
                </div>
              ),
          )}
          {done.length > 0 && (
            <button className="btn text small" onClick={() => setShowDone(!showDone)}>
              <Icon name={showDone ? 'expand_less' : 'expand_more'} />
              {done.length} completed
            </button>
          )}
          {showDone && done.slice(0, 15).map((t) => <TaskRow key={t.id} t={t} eventName={eventNames.get(t.eventId ?? 0)} onOpen={() => navigate({ search: `?task=${t.id}` })} />)}
        </div>

        <div className="col" style={{ gap: 16 }}>
          {upcoming.map((e) => (
            <EventHero key={e.id} e={e} myDept={me.department} />
          ))}
          {events.length === 0 && (
            <div className="card">
              <Empty icon="celebration" title="No events yet" body="The admin or a department manager can start one with “New event”." />
            </div>
          )}
          <div className="card">
            <div className="card-title">
              <Icon name="inbox" style={{ color: dept?.color ?? 'var(--primary)' }} />
              <h3>{dept ? `${dept.name} queue` : 'Unassigned priorities'}</h3>
              <span className="small faint">{work?.queue.length ?? 0}</span>
            </div>
            <p className="small faint" style={{ marginTop: -8, marginBottom: 8 }}>
              {dept ? 'Tasks and requests for your department that nobody has taken yet.' : 'High-priority tasks without an owner, across all departments.'}
            </p>
            {(work?.queue ?? []).slice(0, 12).map((t) => (
              <div key={t.id} className="list-row" onClick={() => navigate({ search: `?task=${t.id}` })}>
                <div className="col grow" style={{ gap: 2, minWidth: 0 }}>
                  <span className="ellipsis">{t.title}</span>
                  <span className="row small faint" style={{ gap: 6 }}>
                    {!dept && <DeptTag dept={t.department} short />}
                    {t.kind === 'request' && t.requestedByDept && <span>Requested by {deptById(t.requestedByDept)?.name}</span>}
                    <Due date={t.dueDate} />
                  </span>
                </div>
                {dept && t.department === me.department && (
                  <button
                    className="btn tonal small"
                    onClick={(e) => {
                      e.stopPropagation();
                      take.mutate(t.id);
                    }}
                  >
                    Take it
                  </button>
                )}
              </div>
            ))}
            {work && work.queue.length === 0 && <p className="muted small">The queue is empty.</p>}
          </div>
        </div>
      </div>
      {newTask && <NewTaskDialog onClose={() => setNewTask(false)} />}
      {announce && <AnnounceDialog onClose={() => setAnnounce(false)} />}
    </div>
  );
}

function Stat({ icon, label, value, tone }: { icon: string; label: string; value: number; tone?: string }) {
  return (
    <div className="card">
      <div className="stat">
        <span className="label row">
          <Icon name={icon} size={18} style={{ color: tone }} />
          {label}
        </span>
        <span className="value" style={{ color: value ? tone : undefined }}>
          {value}
        </span>
      </div>
    </div>
  );
}

function TaskRow({ t, eventName, onOpen }: { t: Task; eventName?: string; onOpen: () => void }) {
  const done = t.status === 'done';
  return (
    <div className="list-row" onClick={onOpen}>
      <Icon name={done ? 'check_circle' : t.blockedBy.length ? 'lock' : 'radio_button_unchecked'} fill={done} size={20} style={{ color: done ? 'var(--success)' : 'var(--text-3)' }} />
      <div className="col grow" style={{ gap: 2, minWidth: 0 }}>
        <span className="ellipsis" style={done ? { textDecoration: 'line-through', color: 'var(--text-3)' } : undefined}>
          {t.title}
        </span>
        {!done && <BlockedNote task={t} />}
        {eventName && <span className="small faint ellipsis">{eventName}</span>}
      </div>
      <PriorityTag priority={t.priority} hideMedium />
      <DeptTag dept={t.department} short />
      <Due date={t.dueDate} done={done} />
    </div>
  );
}

function EventHero({ e, myDept }: { e: EventSummary; myDept: string | null }) {
  const phase = phaseOf(e);
  const done = new Set(e.gates.filter((g) => g.done).map((g) => g.id));
  const waiting = myDept ? DEPT_REQUIRES[myDept as keyof typeof DEPT_REQUIRES].filter((g) => !done.has(g)) : [];
  return (
    <Link to={`/events/${e.id}`} className="hero-event" style={cssVar('--c', e.color)}>
      <div className="row">
        <span className="tag round" style={cssVar('--c', phase.color)}>
          <Icon name={phase.icon} />
          {phase.label}
        </span>
        <span className="grow" />
        <span className="countdown">{countdown(e.startDate, e.endDate)}</span>
      </div>
      <div className="col" style={{ gap: 2 }}>
        <h2>{e.name}</h2>
        <span className="small muted">{fmtRange(e.startDate, e.endDate)}</span>
      </div>
      <div className="col" style={{ gap: 6 }}>
        <div className="row small between">
          <span className="muted">
            {e.stats.tasksDone}/{e.stats.tasksTotal} tasks
          </span>
          {e.stats.tasksOverdue > 0 && <span className="danger strong">{e.stats.tasksOverdue} late</span>}
        </div>
        <Progress value={pct(e.stats.tasksDone, e.stats.tasksTotal)} color={e.color} />
      </div>
      {myDept && (
        <span className={`small row ${waiting.length ? '' : 'ok'}`} style={{ gap: 4 }}>
          <Icon name={waiting.length ? 'hourglass_top' : 'play_circle'} size={16} />
          {waiting.length ? `Your department waits on: ${waiting.map((g) => gateById(g).label).join(', ')}` : 'Your department can work now'}
        </span>
      )}
    </Link>
  );
}
