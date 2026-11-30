import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { ALLOWED_DOMAIN_DEFAULT, type DeptId, type Role } from '../shared/constants';
import { nowIso, sql } from './db';

export const ALLOWED_DOMAIN = (process.env.ALLOWED_EMAIL_DOMAIN ?? ALLOWED_DOMAIN_DEFAULT).toLowerCase();
export const COOKIE = 'hub_session';
const SESSION_DAYS = 30;
const IS_PROD = process.env.NODE_ENV === 'production';
const IS_DEMO = Boolean(process.env.NETLIFY || process.env.DEMO_MODE);
const DEMO_COOKIE_SECRET = process.env.DEMO_AUTH_SECRET ?? 'gdg-hub-demo-only-change-this-secret';

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  role: Role;
  department: DeptId | null;
  must_change_password: number;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthUser;
  }
}

// ---------------------------------------------------------------- passwords (scrypt, no native deps)
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, saltB64, hashB64] = stored.split('$');
  if (scheme !== 'scrypt' || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = crypto.scryptSync(password, Buffer.from(saltB64, 'base64'), expected.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(actual, expected);
}

export function validatePasswordStrength(pw: string): string | null {
  if (pw.length < 8) return 'Use at least 8 characters.';
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return 'Mix letters and numbers.';
  return null;
}

export function isAllowedEmail(email: string): boolean {
  const e = email.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+$/.test(e) && e.endsWith('@' + ALLOWED_DOMAIN);
}

// ---------------------------------------------------------------- sessions
const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

export function createSession(res: Response, userId: number) {
  if (IS_DEMO) {
    const expires = new Date(Date.now() + SESSION_DAYS * 864e5);
    const payload = Buffer.from(JSON.stringify({ uid: userId, exp: expires.getTime() })).toString('base64url');
    const signature = crypto.createHmac('sha256', DEMO_COOKIE_SECRET).update(payload).digest('base64url');
    res.cookie(COOKIE, `${payload}.${signature}`, { httpOnly: true, sameSite: 'lax', secure: IS_PROD, expires, path: '/' });
    return;
  }
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5);
  sql.run('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', sha256(token), userId, expires.toISOString());
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: IS_PROD, expires, path: '/' });
}

export function destroySession(req: Request, res: Response) {
  if (IS_DEMO) {
    res.clearCookie(COOKIE, { path: '/' });
    return;
  }
  const token = readCookie(req.headers.cookie, COOKIE);
  if (token) sql.run('DELETE FROM sessions WHERE token_hash = ?', sha256(token));
  res.clearCookie(COOKIE, { path: '/' });
}

export function destroyUserSessions(userId: number, exceptToken?: string) {
  if (exceptToken) sql.run('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?', userId, sha256(exceptToken));
  else sql.run('DELETE FROM sessions WHERE user_id = ?', userId);
}

export function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

export function userFromCookieHeader(header: string | undefined): AuthUser | null {
  const token = readCookie(header, COOKIE);
  if (!token) return null;
  if (IS_DEMO) {
    const [payload, signature, extra] = token.split('.');
    if (!payload || !signature || extra) return null;
    const expected = crypto.createHmac('sha256', DEMO_COOKIE_SECRET).update(payload).digest('base64url');
    const signatureBuffer = Buffer.from(signature);
    const expectedBuffer = Buffer.from(expected);
    if (signatureBuffer.length !== expectedBuffer.length || !crypto.timingSafeEqual(signatureBuffer, expectedBuffer)) return null;
    try {
      const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { uid?: unknown; exp?: unknown };
      if (!Number.isInteger(claims.uid) || typeof claims.exp !== 'number' || claims.exp < Date.now()) return null;
      const row = sql.get<AuthUser>('SELECT id, email, name, role, department, must_change_password FROM users WHERE id = ? AND active = 1', claims.uid);
      return row ?? null;
    } catch {
      return null;
    }
  }
  const row = sql.get<AuthUser & { expires_at: string }>(
    `SELECT u.id, u.email, u.name, u.role, u.department, u.must_change_password, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND u.active = 1`,
    sha256(token),
  );
  if (!row) return null;
  if (row.expires_at < nowIso()) {
    sql.run('DELETE FROM sessions WHERE token_hash = ?', sha256(token));
    return null;
  }
  return row;
}

const lastSeen = new Map<number, number>();
export function authenticate(req: Request, _res: Response, next: NextFunction) {
  const user = userFromCookieHeader(req.headers.cookie);
  if (user) {
    req.user = user;
    const t = Date.now();
    if ((lastSeen.get(user.id) ?? 0) < t - 60_000) {
      lastSeen.set(user.id, t);
      sql.run('UPDATE users SET last_seen_at = ? WHERE id = ?', nowIso(), user.id);
    }
  }
  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: 'Please sign in.' });
  // A temporary password only allows replacing it.
  if (req.user.must_change_password && !req.originalUrl.startsWith('/api/auth/'))
    return res.status(403).json({ error: 'Choose your own password first.' });
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Only a super admin can do this.' });
  next();
}

/** Admin, or a manager of the given department (or any manager when dept is omitted). */
export function canLead(user: AuthUser | undefined, dept?: DeptId | 'admin' | null): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (user.role !== 'manager') return false;
  return !dept || dept === 'admin' ? true : user.department === dept;
}

// ---------------------------------------------------------------- brute-force protection
const attempts = new Map<string, { count: number; until: number }>();
export function loginThrottle(key: string): { blocked: boolean; fail: () => void; reset: () => void } {
  const now = Date.now();
  const entry = attempts.get(key);
  if (entry && entry.until < now) attempts.delete(key);
  const cur = attempts.get(key);
  return {
    blocked: !!cur && cur.count >= 8,
    fail: () => {
      const e = attempts.get(key) ?? { count: 0, until: now + 15 * 60_000 };
      e.count++;
      attempts.set(key, e);
    },
    reset: () => attempts.delete(key),
  };
}

export const AVATAR_COLORS = ['#1A73E8', '#D93025', '#188038', '#E37400', '#A142F4', '#007B83', '#C5221F', '#1967D2', '#B06000', '#9334E6'];
export const pickColor = (seed: string) => {
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
};
