import { Router } from 'express';
import { z } from 'zod';
import { DEPT_IDS } from '../../shared/constants';
import {
  ALLOWED_DOMAIN,
  COOKIE,
  createSession,
  destroySession,
  destroyUserSessions,
  hashPassword,
  isAllowedEmail,
  loginThrottle,
  pickColor,
  readCookie,
  requireAdmin,
  requireAuth,
  validatePasswordStrength,
  verifyPassword,
} from '../auth';
import { clearInitialPasswords } from '../bootstrap';
import { sql } from '../db';
import { HttpError, intParam, notFound, parse } from '../http';
import { toUser } from '../mappers';
import { logActivity } from '../notify';
import { changed } from '../realtime';

export const authRouter = Router();
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID ?? '';

const zEmail = z
  .string()
  .trim()
  .toLowerCase()
  .refine(isAllowedEmail, `Use a school email ending with @${ALLOWED_DOMAIN}`);
const zPassword = z.string().superRefine((pw, ctx) => {
  const err = validatePasswordStrength(pw);
  if (err) ctx.addIssue({ code: 'custom', message: err });
});

const userCount = () => sql.get<{ n: number }>('SELECT COUNT(*) AS n FROM users')!.n;

// ---------------------------------------------------------------- first-run setup
authRouter.get('/setup', (_req, res) => {
  res.json({ needsSetup: userCount() === 0, domain: ALLOWED_DOMAIN, googleClientId: GOOGLE_CLIENT_ID || null });
});

authRouter.post('/setup', (req, res) => {
  if (process.env.SUPER_ADMINS) throw new HttpError(403, 'Accounts are created by the super admins.');
  if (userCount() > 0) throw new HttpError(409, 'The workspace is already set up.');
  const body = parse(z.object({ name: z.string().trim().min(2).max(80), email: zEmail, password: zPassword }), req.body);
  const id = sql.insert('users', {
    email: body.email,
    name: body.name,
    password_hash: hashPassword(body.password),
    role: 'admin',
    department: null,
    title: 'President',
    color: pickColor(body.email),
    must_change_password: 0,
  });
  createSession(res, id);
  res.json({ user: toUser(sql.get('SELECT * FROM users WHERE id = ?', id)) });
});

// ---------------------------------------------------------------- sign in / out
authRouter.post('/auth/login', (req, res) => {
  const body = parse(z.object({ email: z.string().trim().toLowerCase(), password: z.string() }), req.body);
  // Azure appends the client port to X-Forwarded-For: strip it so attempts group per address.
  const ip = (req.ip ?? '').replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, '$1').replace(/^\[(.+)\]:\d+$/, '$1');
  const throttle = loginThrottle(`${body.email}|${ip}`);
  if (throttle.blocked) throw new HttpError(429, 'Too many attempts. Try again in 15 minutes.');
  const row = sql.get('SELECT * FROM users WHERE email = ?', body.email);
  if (!row || !verifyPassword(body.password, row.password_hash)) {
    throttle.fail();
    throw new HttpError(401, 'Wrong email or password.');
  }
  if (!row.active) throw new HttpError(403, 'This account is deactivated. Contact the club admin.');
  throttle.reset();
  createSession(res, row.id);
  res.json({ user: toUser(row) });
});

// Sign in with the school Google account. Only accounts the admin created can sign in.
authRouter.post('/auth/google', async (req, res) => {
  if (!GOOGLE_CLIENT_ID) throw new HttpError(404, 'Google sign-in is not configured.');
  const { credential } = parse(z.object({ credential: z.string().min(20).max(5000) }), req.body);
  const r = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(credential));
  const info = (await r.json().catch(() => ({}))) as { aud?: string; email?: string; email_verified?: string | boolean; exp?: string };
  const verified = info.email_verified === true || info.email_verified === 'true';
  if (!r.ok || info.aud !== GOOGLE_CLIENT_ID || !verified || !info.email || Number(info.exp) * 1000 < Date.now())
    throw new HttpError(401, 'Google could not confirm your account. Try again.');
  const email = info.email.toLowerCase();
  if (!isAllowedEmail(email)) throw new HttpError(403, `Use your @${ALLOWED_DOMAIN} Google account.`);
  const row = sql.get('SELECT * FROM users WHERE email = ?', email);
  if (!row) throw new HttpError(403, 'There is no account for this email yet. Ask the club admin to add you.');
  if (!row.active) throw new HttpError(403, 'This account is deactivated. Contact the club admin.');
  // Google proved who they are: no temporary password to replace.
  sql.run('UPDATE users SET must_change_password = 0 WHERE id = ?', row.id);
  createSession(res, row.id);
  res.json({ user: toUser(sql.get('SELECT * FROM users WHERE id = ?', row.id)) });
});

authRouter.post('/auth/logout', (req, res) => {
  destroySession(req, res);
  res.json({ ok: true });
});

authRouter.get('/auth/me', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Not signed in.' });
  res.json({ user: toUser(sql.get('SELECT * FROM users WHERE id = ?', req.user.id)), domain: ALLOWED_DOMAIN });
});

authRouter.post('/auth/password', requireAuth, (req, res) => {
  const body = parse(z.object({ currentPassword: z.string(), newPassword: zPassword }), req.body);
  const row = sql.get('SELECT * FROM users WHERE id = ?', req.user!.id);
  if (!verifyPassword(body.currentPassword, row.password_hash)) throw new HttpError(400, 'Your current password is wrong.');
  if (body.currentPassword === body.newPassword) throw new HttpError(400, 'Choose a password different from the current one.');
  sql.run('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?', hashPassword(body.newPassword), row.id);
  destroyUserSessions(row.id, readCookie(req.headers.cookie, COOKIE) ?? undefined);
  clearInitialPasswords();
  res.json({ user: toUser(sql.get('SELECT * FROM users WHERE id = ?', row.id)) });
});

// ---------------------------------------------------------------- members (admin creates accounts)
authRouter.get('/users', requireAuth, (_req, res) => {
  res.json(sql.all('SELECT * FROM users ORDER BY active DESC, name').map(toUser));
});

const zRole = z.enum(['admin', 'manager', 'member']);
const zDept = z.enum(DEPT_IDS as [string, ...string[]]).nullable();

authRouter.post('/users', requireAuth, requireAdmin, (req, res) => {
  const body = parse(
    z.object({
      email: zEmail,
      name: z.string().trim().min(2).max(80),
      role: zRole,
      department: zDept,
      title: z.string().trim().max(80).default(''),
      password: zPassword,
    }),
    req.body,
  );
  if (body.role !== 'admin' && !body.department) throw new HttpError(400, 'Pick a department for managers and members.');
  if (sql.get('SELECT id FROM users WHERE email = ?', body.email)) throw new HttpError(409, 'An account with this email already exists.');
  const id = sql.insert('users', {
    email: body.email,
    name: body.name,
    password_hash: hashPassword(body.password),
    role: body.role,
    department: body.department,
    title: body.title,
    color: pickColor(body.email),
    must_change_password: 1,
  });
  logActivity(null, req.user!.id, `added ${body.name} to the workspace`, '/members');
  changed('users');
  res.json(toUser(sql.get('SELECT * FROM users WHERE id = ?', id)));
});

authRouter.patch('/users/:id', requireAuth, (req, res) => {
  const id = intParam(req.params.id);
  const target = sql.get('SELECT * FROM users WHERE id = ?', id);
  if (!target) throw notFound('Member');
  const isAdmin = req.user!.role === 'admin';
  if (!isAdmin && req.user!.id !== id) throw new HttpError(403, 'You can only edit your own profile.');
  const body = parse(
    z.object({
      name: z.string().trim().min(2).max(80).optional(),
      title: z.string().trim().max(80).optional(),
      role: zRole.optional(),
      department: zDept.optional(),
      active: z.boolean().optional(),
    }),
    req.body,
  );
  if (!isAdmin && (body.role !== undefined || body.department !== undefined || body.active !== undefined))
    throw new HttpError(403, 'Only a super admin can change roles, departments or access.');
  const losingAdmin = target.role === 'admin' && ((body.role && body.role !== 'admin') || body.active === false);
  if (losingAdmin && sql.get<{ n: number }>(`SELECT COUNT(*) AS n FROM users WHERE role='admin' AND active=1`)!.n <= 1)
    throw new HttpError(400, 'The workspace needs at least one active super admin.');
  if (body.active === false && id === req.user!.id) throw new HttpError(400, 'You cannot deactivate your own account.');
  const role = body.role ?? target.role;
  const department = body.department === undefined ? target.department : body.department;
  if (role !== 'admin' && !department) throw new HttpError(400, 'Pick a department for managers and members.');
  sql.update('users', id, {
    name: body.name,
    title: body.title,
    role: body.role,
    department: body.department,
    active: body.active === undefined ? undefined : body.active ? 1 : 0,
  });
  if (body.active === false) destroyUserSessions(id);
  changed('users');
  res.json(toUser(sql.get('SELECT * FROM users WHERE id = ?', id)));
});

authRouter.post('/users/:id/password', requireAuth, requireAdmin, (req, res) => {
  const id = intParam(req.params.id);
  const body = parse(z.object({ password: zPassword }), req.body);
  if (!sql.get('SELECT id FROM users WHERE id = ?', id)) throw notFound('Member');
  sql.run('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?', hashPassword(body.password), id);
  destroyUserSessions(id);
  res.json({ ok: true });
});
