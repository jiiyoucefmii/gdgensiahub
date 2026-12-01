// The member home: one calm list of what to do, in plain words.
// Managers assign the work; members only need to see it and move it forward.
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { deptById, DEPT_REQUIRES } from '../../shared/constants';
import type { Task, TaskRef } from '../../shared/types';
import { Announcements } from '../features/club/Announcements';
import { cssVar, Empty, Icon, InfinityAura, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { countdown, dueLabel, firstName, fmtDate, greeting, todayIso } from '../lib/format';
import { useEvents, useMut, useMyWork, usePoints } from '../lib/queries';
import { useCurrentUser } from '../lib/session';

export function MemberHome() {
  const me = useCurrentUser();
  const navigate = useNavigate();
  const { data: work, isLoading } = useMyWork();
  const { data: events = [] } = useEvents();
  const { data: points = [] } = usePoints();
  const [showDone, setShowDone] = useState(false);
  const dept = deptById(me.department);
  const eventNames = useMemo(() => new Map(events.map((e) => [e.id, e.name])), [events]);
  const refs = useMemo(() => new Map((work?.waitingOn ?? []).map((r) => [r.id, r])), [work]);
  const myPoints = points.find((p) => p.userId === me.id);

  const open = (work?.assigned ?? []).filter((t) => t.status !== 'done');
  const byDue = (a: Task, b: Task) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999');
  const ready = open.filter((t) => !t.blockedBy.length).sort(byDue);
  const waiting = open.filter((t) => t.blockedBy.length).sort(byDue);
  const done = (work?.assigned ?? []).filter((t) => t.status === 'done');
  const late = ready.filter((t) => t.dueDate && t.dueDate < todayIso()).length;
  const openTask = (t: Task) => navigate({ search: `?task=${t.id}` });

  const summary = !open.length
    ? 'Nothing to do right now.'
    : `You have ${ready.length} task${ready.length === 1 ? '' : 's'} to do${late ? ` — ${late} ${late === 1 ? 'is' : 'are'} late` : ''}${waiting.length ? `, and ${waiting.length} waiting on another team` : ''}.`;

  return (
    <div className="page" style={{ maxWidth: 860 }}>
      <div className="page-head">
        <div className="titles">
          <h1>
            {greeting()}, {firstName(me.name)}
          </h1>
          <p className="muted" style={{ fontSize: 16 }}>
            {summary}
          </p>
        </div>
        {myPoints?.infinite && <InfinityAura size={32} />}
        {myPoints && !myPoints.infinite && (
          <Link to="/settings" className="tag lg round" style={{ ...cssVar('--c', '#F9AB00'), textDecoration: 'none' }} title="Your contribution points">
            <Icon name="stars" fill />
            {myPoints.total} pts
          </Link>
        )}
      </div>

      <Announcements />

      {isLoading && <Spinner center />}

      {!isLoading && !open.length && (
        <div className="card">
          <Empty
            icon="celebration"
            title="You're all caught up"
            body={`When your ${dept ? dept.name + ' ' : ''}manager gives you a task, it appears here and you get a notification.`}
          />
        </div>
      )}

      {ready.length > 0 && (
        <section className="col" style={{ gap: 10 }}>
          <h3 className="row">
            <Icon name="play_circle" fill style={{ color: 'var(--success)' }} />
            To do now
          </h3>
          {ready.map((t) => (
            <FocusTask key={t.id} t={t} eventName={eventNames.get(t.eventId ?? 0)} onOpen={() => openTask(t)} />
          ))}
        </section>
      )}

      {waiting.length > 0 && (
        <section className="col" style={{ gap: 10 }}>
          <h3 className="row">
            <Icon name="hourglass_top" style={{ color: 'var(--text-3)' }} />
            Not yet — waiting on another team
          </h3>
          <p className="small muted" style={{ marginTop: -6 }}>
            Don't start these yet. You'll get a notification the moment you can.
          </p>
          {waiting.map((t) => (
            <WaitingTask key={t.id} t={t} refs={refs} eventName={eventNames.get(t.eventId ?? 0)} onOpen={() => openTask(t)} />
          ))}
        </section>
      )}

      {done.length > 0 && (
        <section>
          <button className="disclosure" onClick={() => setShowDone(!showDone)}>
            <Icon name={showDone ? 'expand_less' : 'expand_more'} />
            You finished {done.length} task{done.length > 1 ? 's' : ''} 🎉
          </button>
          {showDone &&
            done.slice(0, 20).map((t) => (
              <div key={t.id} className="list-row" onClick={() => openTask(t)}>
                <Icon name="check_circle" fill style={{ color: 'var(--success)' }} />
                <span className="grow ellipsis faint" style={{ textDecoration: 'line-through' }}>
                  {t.title}
                </span>
              </div>
            ))}
        </section>
      )}

      {events.length > 0 && (
        <section className="col" style={{ gap: 10 }}>
          <h3>Upcoming events</h3>
          <div className="grid cols-2">
            {events
              .filter((e) => e.endDate >= todayIso())
              .slice(0, 4)
              .map((e) => {
                const doneGates = new Set(e.gates.filter((g) => g.done).map((g) => g.id));
                const teamWaiting = dept ? DEPT_REQUIRES[dept.id].some((g) => !doneGates.has(g)) : false;
                return (
                  <Link key={e.id} to={`/events/${e.id}`} className="hero-event" style={{ ...cssVar('--c', e.color), padding: 16 }}>
                    <div className="row">
                      <strong className="grow ellipsis" style={{ fontSize: 16 }}>
                        {e.name}
                      </strong>
                      <span className="countdown">{countdown(e.startDate, e.endDate)}</span>
                    </div>
                    <span className="small muted">{fmtDate(e.startDate, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
                    {dept && (
                      <span className={`small row ${teamWaiting ? 'faint' : 'ok'}`} style={{ gap: 4 }}>
                        <Icon name={teamWaiting ? 'hourglass_top' : 'play_circle'} size={16} />
                        {teamWaiting ? 'Your team is waiting to start' : 'Your team is working on it'}
                      </span>
                    )}
                  </Link>
                );
              })}
          </div>
        </section>
      )}
    </div>
  );
}

function FocusTask({ t, eventName, onOpen }: { t: Task; eventName?: string; onOpen: () => void }) {
  const d = dueLabel(t.dueDate);
  const advance = useMut((status: string) => api.patch(`/tasks/${t.id}`, { status }), {
    invalidate: ['tasks', 'events'],
    success: (r: any) => (r?.status === 'done' ? 'Done — the team waiting on you has been notified' : 'Started'),
  });
  const started = t.status === 'in_progress' || t.status === 'review';
  const checks = t.checklist.length;
  return (
    <div className={`focus-task ${d.tone === 'late' ? 'late' : ''}`} onClick={onOpen} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onOpen()}>
      <Icon name={started ? 'progress_activity' : 'radio_button_unchecked'} size={24} style={{ color: started ? 'var(--primary)' : 'var(--text-3)' }} />
      <div className="col grow" style={{ gap: 2, minWidth: 0 }}>
        <span className="t">{t.title}</span>
        <span className="small muted">
          {eventName ?? 'Club task'}
          {checks > 0 && ` · ${t.checklist.filter((c) => c.done).length}/${checks} steps`}
        </span>
      </div>
      {t.dueDate && <span className={`due ${d.tone}`} style={{ fontSize: 13 }}>{d.text}</span>}
      <button
        className={`btn small ${started ? '' : 'tonal'}`}
        onClick={(e) => {
          e.stopPropagation();
          advance.mutate(started ? 'done' : 'in_progress');
        }}
        disabled={advance.isPending}
      >
        {started ? 'Done' : 'Start'}
      </button>
    </div>
  );
}

function WaitingTask({ t, refs, eventName, onOpen }: { t: Task; refs: Map<number, TaskRef>; eventName?: string; onOpen: () => void }) {
  const blockers = t.blockedBy.map((id) => refs.get(id)).filter((r): r is TaskRef => !!r);
  const first = blockers[0];
  return (
    <div className="focus-task" style={{ background: 'var(--surface-1)', borderColor: 'transparent' }} onClick={onOpen} role="button" tabIndex={0}>
      <Icon name="lock" size={22} style={{ color: 'var(--text-3)' }} />
      <div className="col grow" style={{ gap: 2, minWidth: 0 }}>
        <span className="t" style={{ color: 'var(--text-2)' }}>
          {t.title}
        </span>
        <span className="small muted">
          {first ? (
            <>
              Starts when <strong>{deptById(first.department)?.name}</strong> finishes “{first.title}”
              {blockers.length > 1 ? ` (+${blockers.length - 1} more)` : ''}
            </>
          ) : (
            'Waiting on another task'
          )}
          {eventName ? ` · ${eventName}` : ''}
        </span>
      </div>
    </div>
  );
}
