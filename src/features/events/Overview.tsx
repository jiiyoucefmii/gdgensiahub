import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { GATES, deptById } from '../../../shared/constants';
import type { EventDetail } from '../../../shared/types';
import { Avatar, confirmDialog, cssVar, DeptTag, Due, Field, Icon, Progress, Ring } from '../../components/ui';
import { api } from '../../lib/api';
import { daysUntil, money, pct, timeAgo, todayIso } from '../../lib/format';
import { useActivity, useMut, useTasks, useUserMap } from '../../lib/queries';
import { canLead, isLead, useCurrentUser } from '../../lib/session';
import { WorkflowMap } from './WorkflowMap';

export function Overview({ event }: { event: EventDetail }) {
  const me = useCurrentUser();
  return isLead(me) ? <LeadOverview event={event} /> : <MemberOverview event={event} />;
}

function LeadOverview({ event }: { event: EventDetail }) {
  const navigate = useNavigate();
  const { data: tasks = [] } = useTasks({ eventId: event.id });
  const s = event.stats;
  const progress = pct(s.tasksDone, s.tasksTotal);
  const soon = tasks
    .filter((t) => t.status !== 'done' && t.dueDate && t.dueDate <= todayIso(10))
    .sort((a, b) => a.dueDate!.localeCompare(b.dueDate!))
    .slice(0, 8);
  const gatesDone = event.gates.filter((g) => g.done).length;

  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="grid split">
        <ConceptCard event={event} />
        <div className="grid cols-2" style={{ alignContent: 'start' }}>
          <div className="card row" style={{ gap: 16 }}>
            <Ring value={progress} />
            <div className="stat">
              <span className="label">Tasks done</span>
              <span className="value sm">
                {s.tasksDone}/{s.tasksTotal}
              </span>
            </div>
          </div>
          <div className="card row" style={{ gap: 16 }}>
            <Ring value={pct(gatesDone, GATES.length)} color="var(--g-green)" label={`${gatesDone}/${GATES.length}`} />
            <div className="stat">
              <span className="label">Milestones</span>
              <span className="value sm">{gatesDone === GATES.length ? 'All set' : `${GATES.length - gatesDone} to go`}</span>
            </div>
          </div>
          <div className="card click" onClick={() => navigate(`/events/${event.id}/tasks?filter=late`)}>
            <div className="stat">
              <span className="label row">
                <Icon name="event_busy" size={18} className={s.tasksOverdue ? 'danger' : ''} />
                Overdue
              </span>
              <span className={`value ${s.tasksOverdue ? 'danger' : ''}`}>{s.tasksOverdue}</span>
            </div>
          </div>
          <div className="card click" onClick={() => navigate(`/events/${event.id}/tasks?filter=blocked`)}>
            <div className="stat">
              <span className="label row">
                <Icon name="lock" size={18} />
                Blocked by another team
              </span>
              <span className="value">{s.tasksBlocked}</span>
            </div>
          </div>
          <div className="card click" style={{ gridColumn: '1 / -1' }} onClick={() => navigate(`/events/${event.id}/budget`)}>
            <div className="row between" style={{ marginBottom: 10 }}>
              <span className="label row">
                <Icon name="payments" size={18} />
                Funding secured
              </span>
              <span className="small faint">{event.fundingGoal ? `Goal ${money(event.fundingGoal)}` : 'No goal set'}</span>
            </div>
            <div className="row between" style={{ alignItems: 'baseline' }}>
              <span className="stat">
                <span className="value sm">{money(s.fundingSecured)}</span>
              </span>
              <span className={`small ${s.plannedSpend > s.fundingSecured ? 'danger' : 'muted'}`}>Planned spend {money(s.plannedSpend)}</span>
            </div>
            <Progress thick value={pct(s.fundingSecured, event.fundingGoal || Math.max(s.plannedSpend, 1))} color="var(--g-green)" />
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-title">
          <Icon name="account_tree" style={{ color: 'var(--primary)' }} />
          <h3>Who can work, who is waiting</h3>
          <span className="small faint hide-sm">Click a milestone to validate it · click a department to see its tasks</span>
        </div>
        <WorkflowMap event={event} />
      </div>

      <div className="grid cols-2">
        <div className="card">
          <div className="card-title">
            <Icon name="alarm" style={{ color: 'var(--warning)' }} />
            <h3>Due in the next 10 days</h3>
            <Link to={`/events/${event.id}/tasks?view=timeline`} className="small">
              Timeline
            </Link>
          </div>
          {soon.length === 0 && <p className="muted">Nothing due soon. 🎉</p>}
          {soon.map((t) => (
            <div key={t.id} className="list-row" onClick={() => navigate({ search: `?task=${t.id}` })}>
              <Icon name={t.blockedBy.length ? 'lock' : 'radio_button_unchecked'} size={18} className="faint" />
              <span className="grow ellipsis">{t.title}</span>
              <DeptTag dept={t.department} short />
              <Due date={t.dueDate} />
            </div>
          ))}
        </div>
        <ActivityCard eventId={event.id} />
      </div>
    </div>
  );
}

function ConceptCard({ event }: { event: EventDetail }) {
  const me = useCurrentUser();
  const [idea, setIdea] = useState(event.idea);
  const [theme, setTheme] = useState(event.theme);
  const [file, setFile] = useState(event.sponsoringFileUrl);
  useEffect(() => {
    setIdea(event.idea);
    setTheme(event.theme);
    setFile(event.sponsoringFileUrl);
  }, [event.idea, event.theme, event.sponsoringFileUrl]);
  const locked = event.gates.find((g) => g.id === 'concept')!.done;
  const patch = useMut((b: object) => api.patch(`/events/${event.id}`, b), { invalidate: ['events'], success: 'Saved' });
  const lock = useMut((done: boolean) => api.post(`/events/${event.id}/gates/concept`, { done }), {
    invalidate: ['events'],
    success: (r: any) => (r?.gates?.find((g: any) => g.id === 'concept')?.done ? 'Concept locked — departments are notified' : 'Concept reopened'),
  });
  const save = (field: string, value: string, current: string) => value !== current && patch.mutate({ [field]: value });

  return (
    <div className="card" style={locked ? { borderColor: 'color-mix(in srgb, var(--success) 40%, transparent)' } : undefined}>
      <div className="card-title">
        <Icon name="lightbulb" fill style={{ color: 'var(--g-yellow)' }} />
        <h3>Concept</h3>
        {locked ? (
          <span className="tag ok round" style={cssVar('--c', 'var(--success)')}>
            <Icon name="lock" />
            Locked
          </span>
        ) : (
          <span className="tag round" style={cssVar('--c', 'var(--warning)')}>
            <Icon name="edit" />
            Brainstorming
          </span>
        )}
      </div>
      <div className="col" style={{ gap: 14 }}>
        <Field label="The idea" hint={!locked ? 'Summarize what came out of the brainstorm board.' : undefined}>
          <textarea className="textarea" style={{ minHeight: 72 }} value={idea} disabled={locked && !canLead(me)} onChange={(e) => setIdea(e.target.value)} onBlur={() => save('idea', idea, event.idea)} />
        </Field>
        <div className="form-grid">
          <Field label="Selected theme">
            <input className="input" value={theme} disabled={locked && !canLead(me)} onChange={(e) => setTheme(e.target.value)} onBlur={() => save('theme', theme, event.theme)} placeholder="e.g. AI for climate" />
          </Field>
          <Field label="Sponsoring file" hint={file ? <a href={file} target="_blank" rel="noreferrer">Open the file</a> : 'Link (Drive, Canva, Figma…). Unlocks the sponsor outreach.'}>
            <input className="input" value={file} onChange={(e) => setFile(e.target.value)} onBlur={() => save('sponsoringFileUrl', file.trim(), event.sponsoringFileUrl)} placeholder="https://…" />
          </Field>
        </div>
        {canLead(me) && (
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            {locked ? (
              <button
                className="btn text"
                onClick={async () => (await confirmDialog({ title: 'Reopen the concept?', body: 'Departments will show as waiting again until it is locked.', confirm: 'Reopen' })) && lock.mutate(false)}
              >
                Reopen concept
              </button>
            ) : (
              <button className="btn" disabled={!theme.trim()} onClick={() => lock.mutate(true)} title={!theme.trim() ? 'Choose a theme first' : undefined}>
                <Icon name="lock" />
                Lock concept & notify departments
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function ActivityCard({ eventId }: { eventId: number }) {
  const { data = [] } = useActivity(eventId);
  const users = useUserMap();
  return (
    <div className="card">
      <div className="card-title">
        <Icon name="history" style={{ color: 'var(--primary)' }} />
        <h3>Activity</h3>
      </div>
      {data.length === 0 && <p className="muted">No activity yet.</p>}
      <div className="col" style={{ gap: 10, maxHeight: 360, overflow: 'auto' }}>
        {data.slice(0, 25).map((a) => {
          const u = a.userId ? users.get(a.userId) : null;
          return (
            <div key={a.id} className="row" style={{ alignItems: 'flex-start' }}>
              <Avatar user={u} size={24} />
              <span className="grow small">
                <strong>{u?.name ?? 'Someone'}</strong> {a.link ? <Link to={a.link}>{a.summary}</Link> : a.summary}
                <span className="faint"> · {timeAgo(a.createdAt)}</span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function phaseOf(event: { archived: boolean; startDate: string; endDate: string; gates: { id: string; done: boolean }[] }) {
  const g = (id: string) => event.gates.find((x) => x.id === id)?.done;
  if (event.archived) return { label: 'Archived', color: '#5F6368', icon: 'archive' };
  if (daysUntil(event.endDate) < 0) return { label: 'Wrap-up', color: '#5F6368', icon: 'inventory' };
  if (daysUntil(event.startDate) <= 0) return { label: 'Live now', color: '#EA4335', icon: 'radio_button_checked' };
  if (!g('concept')) return { label: 'Ideation', color: '#F9AB00', icon: 'lightbulb' };
  if (!g('funding')) return { label: 'Sponsoring', color: '#34A853', icon: 'handshake' };
  if (!g('run_of_show')) return { label: 'Production', color: '#4285F4', icon: 'construction' };
  return { label: 'Ready', color: '#188038', icon: 'verified' };
}

export const deptColor = (d: string) => deptById(d)?.color ?? '#5F6368';

/** Members get the essentials: the idea, where their team stands, and their own tasks here. */
function MemberOverview({ event }: { event: EventDetail }) {
  const me = useCurrentUser();
  const navigate = useNavigate();
  const [showMap, setShowMap] = useState(false);
  const { data: tasks = [] } = useTasks({ eventId: event.id });
  const mine = tasks.filter((t) => t.assigneeId === me.id && t.status !== 'done');
  const dept = deptById(me.department);
  const r = event.readiness.find((x) => x.department === me.department);
  return (
    <div className="col" style={{ gap: 16, maxWidth: 900 }}>
      <div className="card col" style={{ gap: 10 }}>
        <div className="row">
          <Icon name="lightbulb" fill style={{ color: 'var(--g-yellow)' }} />
          <h3 className="grow">The idea</h3>
          {event.theme && <span className="tag lg round">Theme: {event.theme}</span>}
        </div>
        <p style={{ whiteSpace: 'pre-wrap' }}>{event.idea || event.description || 'The idea is still being brainstormed — add yours on the Brainstorm board.'}</p>
      </div>

      {dept && r && (
        <div className="card row" style={{ gap: 14, ...cssVar('--c', dept.color) }}>
          <span className="dept-icon lg" style={cssVar('--c', dept.color)}>
            <Icon name={dept.icon} />
          </span>
          <div className="col grow" style={{ gap: 2 }}>
            <strong>{dept.name}</strong>
            {r.ready ? (
              <span className="ok">Your team can work on this event now.</span>
            ) : (
              <span className="muted">Your team is waiting for: {r.waitingOn.map((g) => GATES.find((x) => x.id === g)!.label).join(', ')}.</span>
            )}
          </div>
          <span className="small faint">{r.done}/{r.total} team tasks done</span>
        </div>
      )}

      <div className="card">
        <div className="card-title">
          <Icon name="task_alt" style={{ color: 'var(--primary)' }} />
          <h3>My tasks for this event</h3>
        </div>
        {mine.length === 0 && <p className="muted">Nothing assigned to you here yet.</p>}
        {mine.map((t) => (
          <div key={t.id} className="list-row" onClick={() => navigate({ search: `?task=${t.id}` })}>
            <Icon name={t.blockedBy.length ? 'lock' : 'radio_button_unchecked'} size={20} className="faint" />
            <span className="grow">{t.title}</span>
            <Due date={t.dueDate} />
          </div>
        ))}
      </div>

      <button className="disclosure" onClick={() => setShowMap(!showMap)}>
        <Icon name={showMap ? 'expand_less' : 'expand_more'} />
        How the departments depend on each other
      </button>
      {showMap && (
        <div className="card">
          <WorkflowMap event={event} />
        </div>
      )}
    </div>
  );
}
