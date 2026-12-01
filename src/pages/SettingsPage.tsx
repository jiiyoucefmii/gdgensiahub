import { useState } from 'react';
import { CLUB, deptById } from '../../shared/constants';
import { Avatar, Field, Icon, InfinityAura } from '../components/ui';
import { api } from '../lib/api';
import { useCalendarLink, useMut, usePoints } from '../lib/queries';
import { POINTS, ROLES } from '../../shared/constants';
import { useCurrentUser } from '../lib/session';
import { ChangePasswordForm } from './AuthPages';
import { toast } from '../lib/toast';

type Theme = 'system' | 'light' | 'dark';
const readTheme = (): Theme => {
  try {
    return (localStorage.getItem('hub-theme') as Theme) || 'system';
  } catch {
    return 'system';
  }
};

export function SettingsPage() {
  const me = useCurrentUser();
  const [name, setName] = useState(me.name);
  const [title, setTitle] = useState(me.title);
  const [theme, setTheme] = useState<Theme>(readTheme);
  const save = useMut(() => api.patch(`/users/${me.id}`, { name, title }), { invalidate: ['users'], success: 'Profile saved' });

  const applyTheme = (t: Theme) => {
    setTheme(t);
    try {
      if (t === 'system') localStorage.removeItem('hub-theme');
      else localStorage.setItem('hub-theme', t);
    } catch {
      /* private mode */
    }
    if (t === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = t;
  };

  return (
    <div className="page" style={{ maxWidth: 880 }}>
      <div className="page-head">
        <div className="titles">
          <h1>Settings</h1>
          <p className="muted">Your profile, password and appearance.</p>
        </div>
      </div>
      <div className="card">
        <div className="card-title">
          <Icon name="person" style={{ color: 'var(--primary)' }} />
          <h3>Profile</h3>
        </div>
        <div className="row" style={{ gap: 16, alignItems: 'flex-start' }}>
          <Avatar user={me} size={72} />
          <div className="col grow" style={{ gap: 14 }}>
            <div className="form-grid">
              <Field label="Name">
                <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
              <Field label="Title">
                <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Design member" />
              </Field>
              <Field label="School email" hint="Only the admin can change it.">
                <input className="input" value={me.email} disabled />
              </Field>
              <Field label="Department & role" hint="Assigned by the admin.">
                <input className="input" value={`${deptById(me.department)?.name ?? 'No department'} · ${ROLES.find((r) => r.id === me.role)?.label}`} disabled />
              </Field>
            </div>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button className="btn" disabled={name.trim().length < 2 || (name === me.name && title === me.title)} onClick={() => save.mutate(undefined)}>
                Save profile
              </button>
            </div>
          </div>
        </div>
      </div>
      <div className="card">
        <div className="card-title">
          <Icon name="lock" style={{ color: 'var(--primary)' }} />
          <h3>Password</h3>
        </div>
        <ChangePasswordForm onDone={() => toast('Password changed. Other devices were signed out.')} />
      </div>
      <ContributionCard />
      <CalendarCard />
      <div className="card">
        <div className="card-title">
          <Icon name="contrast" style={{ color: 'var(--primary)' }} />
          <h3>Appearance</h3>
        </div>
        <div className="seg">
          {(['system', 'light', 'dark'] as Theme[]).map((t) => (
            <button key={t} className={theme === t ? 'on' : ''} onClick={() => applyTheme(t)}>
              <Icon name={t === 'system' ? 'brightness_auto' : t === 'light' ? 'light_mode' : 'dark_mode'} />
              {t[0].toUpperCase() + t.slice(1)}
            </button>
          ))}
        </div>
      </div>
      <p className="small faint">
        {CLUB.fullName} · {CLUB.school} — event workspace
      </p>
    </div>
  );
}

function ContributionCard() {
  const me = useCurrentUser();
  const { data = [] } = usePoints();
  const p = data.find((x) => x.userId === me.id);
  if (!p) return null;
  return (
    <div className="card">
      <div className="card-title">
        <Icon name="stars" fill style={{ color: 'var(--g-yellow)' }} />
        <h3>Your contribution</h3>
        {p.infinite ? <InfinityAura size={34} /> : <strong style={{ fontSize: 22 }}>{p.total} pts</strong>}
      </div>
      <div className="grid cols-3">
        <div className="stat">
          <span className="label">Tasks finished</span>
          <span className="value sm">{p.tasksDone}</span>
          <span className="small faint">{p.taskPoints} pts</span>
        </div>
        <div className="stat">
          <span className="label">Events attended</span>
          <span className="value sm">{p.attended}</span>
          <span className="small faint">{p.attended * POINTS.present} pts</span>
        </div>
        <div className="stat">
          <span className="label">Bonus from HR</span>
          <span className="value sm">{p.bonus}</span>
        </div>
      </div>
    </div>
  );
}

function CalendarCard() {
  const { data, refetch } = useCalendarLink();
  const create = useMut(() => api.post<{ url: string }>('/me/calendar'), { onSuccess: () => refetch() });
  const url = data?.url;
  const webcal = url?.replace(/^https?:/, 'webcal:');
  return (
    <div className="card">
      <div className="card-title">
        <Icon name="calendar_month" style={{ color: 'var(--primary)' }} />
        <h3>Your calendar</h3>
      </div>
      <p className="muted small" style={{ marginBottom: 12 }}>
        See your deadlines, the event dates, the agenda slots you're in charge of and your shoots in Google Calendar (or any calendar app). It stays in sync by itself.
      </p>
      {url ? (
        <div className="col" style={{ gap: 10 }}>
          <div className="row">
            <input className="input mono grow" readOnly value={url} onFocus={(e) => e.target.select()} />
            <button
              className="btn outlined"
              onClick={() => {
                navigator.clipboard?.writeText(url);
                toast('Link copied');
              }}
            >
              Copy
            </button>
          </div>
          <div className="row wrap">
            <a className="btn tonal" href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal ?? '')}`} target="_blank" rel="noreferrer">
              <Icon name="add" />
              Add to Google Calendar
            </a>
            <button className="btn text" onClick={() => create.mutate(undefined)}>
              Make a new link
            </button>
          </div>
          <span className="small faint">Keep this link private — anyone with it can read your schedule. “Make a new link” disables the old one. Google Calendar needs the platform to be online (hosted) to read it.</span>
        </div>
      ) : (
        <button className="btn tonal" onClick={() => create.mutate(undefined)}>
          <Icon name="link" />
          Create my calendar link
        </button>
      )}
    </div>
  );
}
