// Event-day view, made for a phone in an organizer's pocket:
// what is happening now, what is next, who is in charge, and my own slots.
import { useEffect, useState } from 'react';
import { AGENDA_KINDS, deptById } from '../../../shared/constants';
import type { AgendaItem, EventDetail } from '../../../shared/types';
import { Avatar, cssVar, Empty, Icon } from '../../components/ui';
import { addDays, fmtDate, todayIso } from '../../lib/format';
import { useResource, useUserMap } from '../../lib/queries';
import { useCurrentUser } from '../../lib/session';

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

export function DayOf({ event }: { event: EventDetail }) {
  const me = useCurrentUser();
  const users = useUserMap();
  const { data: slots = [] } = useResource('agenda', event.id);
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  const days: string[] = [];
  for (let d = event.startDate; d <= event.endDate && days.length < 14; d = addDays(d, 1)) days.push(d);
  const today = todayIso();
  const [day, setDay] = useState(days.includes(today) ? today : days[0]);
  const list = slots.filter((s) => s.day === day).sort((a, b) => a.startTime.localeCompare(b.startTime));
  const isToday = day === today;
  const t = hhmm(now);
  const current = isToday ? list.filter((s) => s.startTime <= t && t < s.endTime) : [];
  const next = isToday ? list.find((s) => s.startTime > t) : list[0];
  const mine = slots.filter((s) => s.ownerId === me.id && s.day >= today).sort((a, b) => (a.day + a.startTime).localeCompare(b.day + b.startTime));

  const Slot = ({ s, big }: { s: AgendaItem; big?: boolean }) => {
    const k = AGENDA_KINDS.find((x) => x.id === s.kind)!;
    const owner = s.ownerId ? users.get(s.ownerId) : null;
    const past = isToday && s.endTime <= t;
    return (
      <div className={big ? 'live-now col' : 'agenda-slot'} style={{ ...cssVar('--c', k.color), opacity: past ? 0.45 : 1, gap: big ? 10 : undefined, cursor: 'default' }}>
        {big ? (
          <>
            <span className="row small strong" style={{ color: k.color }}>
              <Icon name={k.icon} size={18} />
              {s.startTime}–{s.endTime}
            </span>
            <span style={{ fontFamily: 'var(--font-display)', fontSize: 22, lineHeight: '28px' }}>{s.title}</span>
            <span className="row small muted wrap" style={{ gap: 12 }}>
              {s.location && (
                <span className="row" style={{ gap: 4 }}>
                  <Icon name="location_on" size={16} />
                  {s.location}
                </span>
              )}
              <span className="row" style={{ gap: 6 }}>
                <Avatar user={owner} size={22} />
                {owner ? `${owner.name} is in charge` : 'Nobody in charge yet'}
              </span>
            </span>
            {s.notes && <span className="small">{s.notes}</span>}
          </>
        ) : (
          <>
            <div className="time col" style={{ gap: 0 }}>
              <span className="strong">{s.startTime}</span>
              <span className="small faint">{s.endTime}</span>
            </div>
            <div className="bar" />
            <div className="col" style={{ gap: 2, minWidth: 0 }}>
              <span className="strong">{s.title}</span>
              <span className="small muted">
                {s.location}
                {s.department ? ` · ${deptById(s.department)?.short}` : ''}
              </span>
            </div>
            <span className="row">
              <Avatar user={owner} size={26} />
            </span>
          </>
        )}
      </div>
    );
  };

  if (!slots.length) return <Empty icon="live_tv" title="No agenda yet" body="Events & Logistics builds the agenda in the Agenda tab. It shows up here, live, on the day." />;

  return (
    <div className="col" style={{ gap: 18 }}>
      {days.length > 1 && (
        <div className="seg" style={{ alignSelf: 'flex-start', maxWidth: '100%', overflowX: 'auto' }}>
          {days.map((d, i) => (
            <button key={d} className={day === d ? 'on' : ''} onClick={() => setDay(d)}>
              Day {i + 1}
              {d === today && ' · today'}
            </button>
          ))}
        </div>
      )}
      <div className="row between">
        <h2>{fmtDate(day, { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
        {isToday && <span className="countdown" style={{ fontSize: 16 }}>{t}</span>}
      </div>

      {isToday && (
        <section className="col" style={{ gap: 10 }}>
          <span className="overline">Happening now</span>
          {current.length ? current.map((s) => <Slot key={s.id} s={s} big />) : <p className="muted">Nothing scheduled right now.</p>}
        </section>
      )}
      {next && (
        <section className="col" style={{ gap: 10 }}>
          <span className="overline">{isToday ? 'Up next' : 'First slot'}</span>
          <Slot s={next} big />
        </section>
      )}

      {mine.length > 0 && (
        <section className="col" style={{ gap: 6 }}>
          <span className="overline">You are in charge of</span>
          {mine.map((s) => (
            <div key={s.id} className="row card tight" style={cssVar('--c', '#4285F4')}>
              <Icon name="person_pin_circle" style={{ color: 'var(--primary)' }} />
              <span className="grow">
                <strong>{s.title}</strong>
                <span className="small muted">
                  {' '}
                  · {s.day === today ? 'today' : fmtDate(s.day, { weekday: 'short', day: 'numeric' })} {s.startTime}–{s.endTime}
                  {s.location ? ` · ${s.location}` : ''}
                </span>
              </span>
            </div>
          ))}
        </section>
      )}

      <section className="col" style={{ gap: 2 }}>
        <span className="overline">Full day</span>
        {list.map((s) => (
          <Slot key={s.id} s={s} />
        ))}
      </section>
    </div>
  );
}
