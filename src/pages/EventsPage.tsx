import { useState } from 'react';
import { Link } from 'react-router-dom';
import { eventTypeById, GATES } from '../../shared/constants';
import { phaseOf } from '../features/events/Overview';
import { NewEventDialog } from '../features/events/NewEventDialog';
import { cssVar, Empty, Icon, Progress, Spinner } from '../components/ui';
import { countdown, fmtRange, money, num, pct } from '../lib/format';
import { useEvents } from '../lib/queries';
import { canLead, useCurrentUser } from '../lib/session';

export function EventsPage() {
  const me = useCurrentUser();
  const [archived, setArchived] = useState(false);
  const [creating, setCreating] = useState(false);
  const { data: events = [], isLoading } = useEvents(archived);
  const list = archived ? events.filter((e) => e.archived) : events;

  return (
    <div className="page">
      <div className="page-head">
        <div className="titles">
          <h1>Events</h1>
          <p className="muted">Hackathons, datathons, ideathons, workshops and one-day events — each with its own brainstorm, tasks and department workspaces.</p>
        </div>
        <div className="seg">
          <button className={!archived ? 'on' : ''} onClick={() => setArchived(false)}>
            Active
          </button>
          <button className={archived ? 'on' : ''} onClick={() => setArchived(true)}>
            Archived
          </button>
        </div>
        {canLead(me) && (
          <button className="btn" onClick={() => setCreating(true)}>
            <Icon name="add" />
            New event
          </button>
        )}
      </div>
      {isLoading && <Spinner center />}
      {!isLoading && list.length === 0 && (
        <Empty
          icon="celebration"
          title={archived ? 'No archived events' : 'No events yet'}
          body="Create an event: the platform opens a brainstorm board and prepares every recurring task for each department."
          action={canLead(me) && !archived ? <button className="btn" onClick={() => setCreating(true)}>Create the first event</button> : undefined}
        />
      )}
      <div className="grid auto" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))' }}>
        {list.map((e) => {
          const type = eventTypeById(e.type);
          const phase = phaseOf(e);
          const gates = e.gates.filter((g) => g.done).length;
          return (
            <Link key={e.id} to={`/events/${e.id}`} className="card click col" style={{ gap: 14, color: 'inherit', textDecoration: 'none', borderTop: `4px solid ${e.color}` }}>
              <div className="row">
                <span className="dept-icon md" style={cssVar('--c', e.color)}>
                  <Icon name={type.icon} />
                </span>
                <span className="small muted grow">{type.label}</span>
                <span className="tag round" style={cssVar('--c', phase.color)}>
                  {phase.label}
                </span>
              </div>
              <div className="col" style={{ gap: 2 }}>
                <h2>{e.name}</h2>
                <span className="small muted">
                  {fmtRange(e.startDate, e.endDate)} · {countdown(e.startDate, e.endDate)}
                </span>
                {e.theme && <span className="small">Theme: {e.theme}</span>}
              </div>
              <div className="col" style={{ gap: 6 }}>
                <div className="row small between">
                  <span className="muted">Tasks</span>
                  <span>
                    {e.stats.tasksDone}/{e.stats.tasksTotal}
                    {e.stats.tasksOverdue > 0 && <span className="danger"> · {e.stats.tasksOverdue} late</span>}
                  </span>
                </div>
                <Progress value={pct(e.stats.tasksDone, e.stats.tasksTotal)} color={e.color} />
              </div>
              <div className="row small muted wrap" style={{ gap: 14 }}>
                <span className="row" style={{ gap: 4 }}>
                  <Icon name="flag" size={16} />
                  {gates}/{GATES.length} milestones
                </span>
                <span className="row" style={{ gap: 4 }}>
                  <Icon name="payments" size={16} />
                  {money(e.stats.fundingSecured)}
                </span>
                {e.expectedAttendees > 0 && (
                  <span className="row" style={{ gap: 4 }}>
                    <Icon name="group" size={16} />
                    {num(e.expectedAttendees)}
                  </span>
                )}
              </div>
            </Link>
          );
        })}
      </div>
      {creating && <NewEventDialog onClose={() => setCreating(false)} />}
    </div>
  );
}
