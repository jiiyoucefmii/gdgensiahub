import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CLUB, DEPARTMENTS } from '../../shared/constants';
import { GdgLogo } from '../components/pickers';
import { cssVar, Field, Icon } from '../components/ui';
import { api, errMsg } from '../lib/api';

function AuthLayout({ title, subtitle, children, aside }: { title: string; subtitle: ReactNode; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="auth-wrap">
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%' }}>
        <div className="auth-card">
          <div className="col" style={{ gap: 12 }}>
            <GdgLogo size={48} />
            <h1>{title}</h1>
            <p className="muted" style={{ fontSize: 16, lineHeight: '24px' }}>
              {subtitle}
            </p>
            {aside}
          </div>
          <div className="col" style={{ gap: 20, justifyContent: 'center' }}>
            {children}
          </div>
        </div>
        <div className="auth-foot">
          <span>
            {CLUB.fullName} · {CLUB.school}
          </span>
          <span>Event workspace</span>
        </div>
      </div>
    </div>
  );
}

const DeptStrip = () => (
  <div className="row wrap" style={{ marginTop: 20, gap: 6 }}>
    {DEPARTMENTS.map((d) => (
      <span key={d.id} className="tag lg round" style={cssVar('--c', d.color)}>
        <Icon name={d.icon} />
        {d.name}
      </span>
    ))}
  </div>
);

/** Official Google button (Google Identity Services). Only accounts the admin created can sign in. */
function GoogleButton({ clientId, domain, onError }: { clientId: string; domain: string; onError: (m: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const qc = useQueryClient();
  useEffect(() => {
    const w = window as unknown as { google?: { accounts: { id: any } } };
    const init = () => {
      const g = w.google?.accounts?.id;
      if (!g || !ref.current) return;
      g.initialize({
        client_id: clientId,
        hd: domain,
        callback: async (r: { credential: string }) => {
          try {
            await api.post('/auth/google', { credential: r.credential });
            await qc.invalidateQueries();
          } catch (e) {
            onError(errMsg(e));
          }
        },
      });
      g.renderButton(ref.current, { theme: 'outline', size: 'large', shape: 'pill', text: 'signin_with', width: 320 });
    };
    if (w.google?.accounts) return init();
    const sc = document.createElement('script');
    sc.src = 'https://accounts.google.com/gsi/client';
    sc.async = true;
    sc.onload = init;
    document.head.appendChild(sc);
  }, [clientId, domain, qc, onError]);
  return <div ref={ref} style={{ minHeight: 44 }} />;
}

export function LoginPage({ domain, googleClientId }: { domain: string; googleClientId?: string | null }) {
  const qc = useQueryClient();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const full = email.includes('@') ? email : `${email}@${domain}`;
      await api.post('/auth/login', { email: full, password });
      await qc.invalidateQueries();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      title="Sign in"
      subtitle={<>to continue to the {CLUB.name} workspace. Use the school account created for you by the club admin.</>}
      aside={<DeptStrip />}
    >
      <form className="col" style={{ gap: 16 }} onSubmit={submit}>
        {import.meta.env.VITE_DEMO_MODE === 'true' && (
          <div className="banner">
            <Icon name="info" />
            <span>
              Demo accounts use <strong>president@{domain}</strong> (admin) or a manager/member listed below.
              {' '}Password: <strong>Demo-ensia-2026</strong>
            </span>
          </div>
        )}
        {googleClientId && (
          <>
            <GoogleButton clientId={googleClientId} domain={domain} onError={setError} />
            <div className="row small faint" style={{ gap: 12 }}>
              <span className="divider grow" style={{ margin: 0 }} />
              or with your password
              <span className="divider grow" style={{ margin: 0 }} />
            </div>
          </>
        )}
        <Field label="School email" hint={`Your @${domain} address`}>
          <input className="input" style={{ height: 52 }} autoFocus autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={`name@${domain}`} />
        </Field>
        <Field label="Password" error={error}>
          <input
            className="input"
            style={{ height: 52 }}
            type={show ? 'text' : 'password'}
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <label className="row small muted" style={{ cursor: 'pointer' }}>
          <input type="checkbox" className="check" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show password
        </label>
        <div className="row between" style={{ marginTop: 8 }}>
          <span className="small faint">Forgot it? Ask the club admin to reset it.</span>
          <button className="btn" disabled={busy || !email || !password}>
            {busy ? 'Signing in…' : 'Next'}
          </button>
        </div>
      </form>
    </AuthLayout>
  );
}

export function SetupPage({ domain }: { domain: string }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ name: '', email: '', password: '', confirm: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.password !== form.confirm) return setError('The passwords do not match.');
    setBusy(true);
    setError(null);
    try {
      await api.post('/setup', { name: form.name, email: form.email, password: form.password });
      await qc.invalidateQueries();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      title="Set up your club workspace"
      subtitle={
        <>
          Create the admin account for the club president. You will then add every department manager and member with their @{domain} email and a
          first password.
        </>
      }
      aside={<DeptStrip />}
    >
      <form className="col" style={{ gap: 16 }} onSubmit={submit}>
        <Field label="Full name">
          <input className="input" autoFocus value={form.name} onChange={set('name')} placeholder="President's name" />
        </Field>
        <Field label="School email" hint={`Must end with @${domain}`}>
          <input className="input" value={form.email} onChange={set('email')} placeholder={`president@${domain}`} autoComplete="username" />
        </Field>
        <div className="form-grid">
          <Field label="Password" hint="8+ characters, letters and numbers">
            <input className="input" type="password" value={form.password} onChange={set('password')} autoComplete="new-password" />
          </Field>
          <Field label="Confirm password">
            <input className="input" type="password" value={form.confirm} onChange={set('confirm')} autoComplete="new-password" />
          </Field>
        </div>
        {error && <div className="banner"><Icon name="error" />{error}</div>}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn" disabled={busy || !form.name || !form.email || !form.password}>
            {busy ? 'Creating…' : 'Create admin account'}
          </button>
        </div>
      </form>
    </AuthLayout>
  );
}

export function ChangePasswordForm({ onDone }: { onDone?: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.newPassword !== form.confirm) return setError('The new passwords do not match.');
    setBusy(true);
    setError(null);
    try {
      await api.post('/auth/password', { currentPassword: form.currentPassword, newPassword: form.newPassword });
      await qc.invalidateQueries({ queryKey: ['users'] });
      setForm({ currentPassword: '', newPassword: '', confirm: '' });
      onDone?.();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="col" style={{ gap: 16 }} onSubmit={submit}>
      <Field label="Current password">
        <input className="input" type="password" value={form.currentPassword} onChange={set('currentPassword')} autoComplete="current-password" />
      </Field>
      <div className="form-grid">
        <Field label="New password" hint="8+ characters, letters and numbers">
          <input className="input" type="password" value={form.newPassword} onChange={set('newPassword')} autoComplete="new-password" />
        </Field>
        <Field label="Confirm new password">
          <input className="input" type="password" value={form.confirm} onChange={set('confirm')} autoComplete="new-password" />
        </Field>
      </div>
      {error && <div className="banner"><Icon name="error" />{error}</div>}
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button className="btn" disabled={busy || !form.currentPassword || !form.newPassword}>
          {busy ? 'Saving…' : 'Change password'}
        </button>
      </div>
    </form>
  );
}

export function ChangePasswordPage({ forced }: { forced?: boolean }) {
  return (
    <AuthLayout
      title="Choose your own password"
      subtitle={forced ? 'Your account was created with a temporary password from the admin. Replace it before you start.' : 'Update your password.'}
    >
      <ChangePasswordForm />
    </AuthLayout>
  );
}
