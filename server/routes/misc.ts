import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { Router } from 'express';
import { z } from 'zod';
import type { SearchResult } from '../../shared/types';
import { sql, nowIso, UPLOAD_DIR } from '../db';
import { HttpError, parse, zId } from '../http';
import { toNotification } from '../mappers';
import { onlineUserIds } from '../realtime';

export const miscRouter = Router();

// ---------------------------------------------------------------- inbox
miscRouter.get('/notifications', (req, res) => {
  const rows = sql.all('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 150', req.user!.id);
  const unread = sql.get<{ n: number }>('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL', req.user!.id)!.n;
  res.json({ items: rows.map(toNotification), unread });
});

miscRouter.post('/notifications/read', (req, res) => {
  const { ids } = parse(z.object({ ids: z.array(zId).max(500).optional() }), req.body ?? {});
  if (ids?.length)
    sql.run(`UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL AND id IN (${ids.map(() => '?').join(',')})`, nowIso(), req.user!.id, ...ids);
  else sql.run('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL', nowIso(), req.user!.id);
  res.json({ ok: true });
});

miscRouter.get('/online', (_req, res) => res.json(onlineUserIds()));

// ---------------------------------------------------------------- uploads (logos, images, PDFs)
const ALLOWED: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
  'application/pdf': '.pdf',
  'font/ttf': '.ttf',
  'font/otf': '.otf',
  'font/woff2': '.woff2',
  'application/zip': '.zip',
};

miscRouter.post('/uploads', express.raw({ type: () => true, limit: '15mb' }), (req, res) => {
  const type = String(req.headers['content-type'] ?? '').split(';')[0];
  const ext = ALLOWED[type];
  if (!ext) throw new HttpError(415, 'Upload PNG, JPG, WEBP, GIF, SVG, PDF, font or ZIP files.');
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(400, 'The file is empty.');
  const original = String(req.headers['x-filename'] ?? 'file').replace(/[^\w.-]+/g, '-').slice(0, 60);
  const name = `${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}-${path.parse(original).name}${ext}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, name), req.body);
  res.json({ url: `/uploads/${name}`, name: original, size: req.body.length });
});

// ---------------------------------------------------------------- global search (Ctrl+K)
miscRouter.get('/search', (req, res) => {
  const q = String(req.query.q ?? '').trim();
  if (q.length < 2) return res.json([]);
  const like = `%${q.replace(/[%_]/g, (m) => '\\' + m)}%`;
  const out: SearchResult[] = [];
  for (const r of sql.all(`SELECT id, name, type, start_date FROM events WHERE name LIKE ? ESCAPE '\\' OR theme LIKE ? ESCAPE '\\' LIMIT 5`, like, like))
    out.push({ kind: 'event', id: r.id, title: r.name, subtitle: `Event · ${r.start_date}`, link: `/events/${r.id}` });
  for (const r of sql.all(
    `SELECT t.id, t.title, t.department, t.event_id, e.name AS ev FROM tasks t LEFT JOIN events e ON e.id = t.event_id
      WHERE t.title LIKE ? ESCAPE '\\' ORDER BY t.status = 'done', t.due_date LIMIT 8`,
    like,
  ))
    out.push({ kind: 'task', id: r.id, title: r.title, subtitle: `Task · ${r.ev ?? 'No event'}`, link: r.event_id ? `/events/${r.event_id}/tasks?task=${r.id}` : `/?task=${r.id}` });
  for (const r of sql.all(`SELECT id, name, industry FROM sponsors WHERE name LIKE ? ESCAPE '\\' LIMIT 5`, like))
    out.push({ kind: 'sponsor', id: r.id, title: r.name, subtitle: `Sponsor${r.industry ? ' · ' + r.industry : ''}`, link: `/sponsors?id=${r.id}` });
  for (const r of sql.all(`SELECT id, name, kind, event_id FROM assets WHERE name LIKE ? ESCAPE '\\' LIMIT 5`, like))
    out.push({ kind: 'asset', id: r.id, title: r.name, subtitle: `Brand kit · ${r.kind}`, link: r.event_id ? `/events/${r.event_id}/brand` : `/departments/design` });
  for (const r of sql.all(`SELECT id, title, event_id FROM content_items WHERE title LIKE ? ESCAPE '\\' LIMIT 5`, like))
    out.push({ kind: 'content', id: r.id, title: r.title, subtitle: 'Media content', link: `/events/${r.event_id}/media?item=${r.id}` });
  for (const r of sql.all(`SELECT id, name, email FROM users WHERE active = 1 AND (name LIKE ? ESCAPE '\\' OR email LIKE ? ESCAPE '\\') LIMIT 5`, like, like))
    out.push({ kind: 'member', id: r.id, title: r.name, subtitle: r.email, link: `/members?id=${r.id}` });
  res.json(out);
});
