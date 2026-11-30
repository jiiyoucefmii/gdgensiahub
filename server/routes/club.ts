// Club-life features: announcements, retrospectives, the editable club
// playbook, duplicating events, attendance & contribution points, calendar feed.
import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { DEPT_IDS, EVENT_TYPES, POINTS, deptById, type DeptId } from '../../shared/constants';
import type { Announcement, PlaybookExtra, PointAdjustment, PointsRow, RetroItem } from '../../shared/types';
import { canLead } from '../auth';
import { nowIso, parseJson, sql, tx } from '../db';
import { forbidden, HttpError, intParam, notFound, parse, zId } from '../http';
import { layout, sendMail } from '../mailer';
import { allActive, logActivity, membersOf, notify, userName } from '../notify';
import { generatePlaybook } from '../playbooks';
import { changed } from '../realtime';
import { eventDetail } from '../services';

export const clubRouter = Router();
const zDept = z.enum(DEPT_IDS as [string, ...string[]]);

// ---------------------------------------------------------------- announcements
const toAnnouncement = (r: any): Announcement => ({
  id: r.id,
  authorId: r.author_id ?? null,
  department: r.department ?? null,
  title: r.title,
  body: r.body,
  createdAt: r.created_at,
});

clubRouter.get('/announcements', (req, res) => {
  const me = req.user!;
  const rows = sql.all(
    `SELECT a.* FROM announcements a
      WHERE (a.department IS NULL OR a.department = ? OR ? = 'admin' OR a.author_id = ?)
        AND a.created_at >= ?
        AND NOT EXISTS (SELECT 1 FROM announcement_dismissals d WHERE d.announcement_id = a.id AND d.user_id = ?)
      ORDER BY a.id DESC LIMIT 10`,
    me.department,
    me.role,
    me.id,
    new Date(Date.now() - 30 * 864e5).toISOString(),
    me.id,
  );
  res.json(rows.map(toAnnouncement));
});

clubRouter.post('/announcements', async (req, res) => {
  const me = req.user!;
  if (!canLead(me)) throw forbidden('Only managers and the admin can post announcements.');
  const body = parse(z.object({ title: z.string().trim().min(2).max(140), body: z.string().max(4000).default(''), department: zDept.nullable().default(null) }), req.body);
  // Managers speak to their own department; the admin can speak to everyone.
  const department = me.role === 'admin' ? body.department : me.department;
  const id = sql.insert('announcements', { author_id: me.id, department, title: body.title, body: body.body });
  const audience = department ? membersOf(department as DeptId) : allActive();
  notify(audience, { type: 'announcement', title: `📣 ${body.title}`, body: body.body.slice(0, 160), link: '/' }, me.id);
  const emails = sql.all<{ email: string }>(`SELECT email FROM users WHERE active = 1 AND id IN (${audience.map(() => '?').join(',') || 'NULL'})`, ...audience).map((u) => u.email);
  void sendMail(emails, `📣 ${body.title}`, layout(body.title, [...body.body.split('\n').filter(Boolean), `— ${userName(me.id)}${department ? `, ${deptById(department)?.name}` : ''}`], { label: 'Open the workspace', link: '/' }));
  changed('announcements');
  res.json(toAnnouncement(sql.get('SELECT * FROM announcements WHERE id = ?', id)));
});

clubRouter.post('/announcements/:id/dismiss', (req, res) => {
  sql.run('INSERT OR IGNORE INTO announcement_dismissals (announcement_id, user_id) VALUES (?, ?)', intParam(req.params.id), req.user!.id);
  res.json({ ok: true });
});

clubRouter.delete('/announcements/:id', (req, res) => {
  const a = sql.get('SELECT * FROM announcements WHERE id = ?', intParam(req.params.id));
  if (!a) throw notFound('Announcement');
  if (a.author_id !== req.user!.id && req.user!.role !== 'admin') throw forbidden();
  sql.run('DELETE FROM announcements WHERE id = ?', a.id);
  changed('announcements');
  res.json({ ok: true });
});

// ---------------------------------------------------------------- retrospective
const toRetro = (r: any): RetroItem => ({
  id: r.id,
  eventId: r.event_id,
  kind: r.kind,
  text: r.text,
  userId: r.user_id ?? null,
  votes: parseJson<number[]>(r.votes, []),
  playbookId: r.playbook_id ?? null,
  createdAt: r.created_at,
});

clubRouter.get('/events/:id/retro', (req, res) => {
  res.json(sql.all('SELECT * FROM retro_items WHERE event_id = ? ORDER BY id', intParam(req.params.id)).map(toRetro));
});

clubRouter.post('/events/:id/retro', (req, res) => {
  const eventId = intParam(req.params.id);
  if (!sql.get('SELECT id FROM events WHERE id = ?', eventId)) throw notFound('Event');
  const body = parse(z.object({ kind: z.enum(['good', 'improve', 'action']), text: z.string().trim().min(2).max(500) }), req.body);
  const id = sql.insert('retro_items', { event_id: eventId, kind: body.kind, text: body.text, user_id: req.user!.id });
  changed('retro');
  res.json(toRetro(sql.get('SELECT * FROM retro_items WHERE id = ?', id)));
});

clubRouter.post('/retro/:id/vote', (req, res) => {
  const r = sql.get('SELECT * FROM retro_items WHERE id = ?', intParam(req.params.id));
  if (!r) throw notFound();
  const votes = parseJson<number[]>(r.votes, []);
  const me = req.user!.id;
  const next = votes.includes(me) ? votes.filter((v) => v !== me) : [...votes, me];
  sql.run('UPDATE retro_items SET votes = ? WHERE id = ?', JSON.stringify(next), r.id);
  changed('retro');
  res.json({ ok: true });
});

clubRouter.delete('/retro/:id', (req, res) => {
  const r = sql.get('SELECT * FROM retro_items WHERE id = ?', intParam(req.params.id));
  if (!r) throw notFound();
  if (r.user_id !== req.user!.id && !canLead(req.user)) throw forbidden('You can only remove your own notes.');
  sql.run('DELETE FROM retro_items WHERE id = ?', r.id);
  changed('retro');
  res.json({ ok: true });
});

// ---------------------------------------------------------------- club playbook (additions to the built-in one)
const toExtra = (r: any): PlaybookExtra => ({
  id: r.id,
  dept: r.dept,
  title: r.title,
  description: r.description,
  offsetDays: r.offset_days,
  types: parseJson(r.types, []),
  priority: r.priority,
  source: r.source,
  createdAt: r.created_at,
});
const zExtra = z.object({
  dept: zDept,
  title: z.string().trim().min(2).max(200),
  description: z.string().max(4000).default(''),
  offsetDays: z.number().int().min(-180).max(60).default(-14),
  types: z.array(z.enum(EVENT_TYPES.map((t) => t.id) as [string, ...string[]])).default([]),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
});
const requireAdmin = (u: { role: string } | undefined) => {
  if (u?.role !== 'admin') throw forbidden('Only the admin edits the club playbook.');
};

clubRouter.get('/playbook/extras', (_req, res) => res.json(sql.all('SELECT * FROM playbook_extra ORDER BY dept, offset_days').map(toExtra)));

clubRouter.post('/playbook/extras', (req, res) => {
  requireAdmin(req.user);
  const b = parse(zExtra, req.body);
  const id = sql.insert('playbook_extra', { dept: b.dept, title: b.title, description: b.description, offset_days: b.offsetDays, types: JSON.stringify(b.types), priority: b.priority, created_by: req.user!.id });
  changed('playbook');
  res.json(toExtra(sql.get('SELECT * FROM playbook_extra WHERE id = ?', id)));
});

clubRouter.delete('/playbook/extras/:id', (req, res) => {
  requireAdmin(req.user);
  sql.run('DELETE FROM playbook_extra WHERE id = ?', intParam(req.params.id));
  changed('playbook', 'retro');
  res.json({ ok: true });
});

// Turn a retro action into a task every future event will get.
clubRouter.post('/retro/:id/playbook', (req, res) => {
  requireAdmin(req.user);
  const r = sql.get('SELECT r.*, e.name AS event_name FROM retro_items r JOIN events e ON e.id = r.event_id WHERE r.id = ?', intParam(req.params.id));
  if (!r) throw notFound();
  const b = parse(zExtra, req.body);
  const id = tx(() => {
    const pid = sql.insert('playbook_extra', {
      dept: b.dept,
      title: b.title,
      description: b.description || `Learned at ${r.event_name}: ${r.text}`,
      offset_days: b.offsetDays,
      types: JSON.stringify(b.types),
      priority: b.priority,
      source: r.event_name,
      created_by: req.user!.id,
    });
    sql.run('UPDATE retro_items SET playbook_id = ? WHERE id = ?', pid, r.id);
    return pid;
  });
  changed('playbook', 'retro');
  res.json(toExtra(sql.get('SELECT * FROM playbook_extra WHERE id = ?', id)));
});

// ---------------------------------------------------------------- duplicate an event
clubRouter.post('/events/:id/duplicate', (req, res) => {
  if (!canLead(req.user)) throw forbidden('Only the admin and managers can create events.');
  const src = sql.get('SELECT * FROM events WHERE id = ?', intParam(req.params.id));
  if (!src) throw notFound('Event');
  const b = parse(
    z.object({
      name: z.string().trim().min(2).max(120),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      sponsors: z.boolean().default(true),
      needs: z.boolean().default(true),
      agenda: z.boolean().default(true),
      assets: z.boolean().default(false),
    }),
    req.body,
  );
  if (b.endDate < b.startDate) throw new HttpError(400, 'The end date must be after the start date.');
  const shift = Math.round((Date.parse(b.startDate) - Date.parse(src.start_date)) / 864e5);
  const shiftDay = (d: string) => new Date(Date.parse(d + 'T12:00:00Z') + shift * 864e5).toISOString().slice(0, 10);
  const id = tx(() => {
    const id = sql.insert('events', {
      name: b.name,
      type: src.type,
      description: src.description,
      venue: src.venue,
      start_date: b.startDate,
      end_date: b.endDate,
      expected_attendees: src.expected_attendees,
      funding_goal: src.funding_goal,
      color: src.color,
      created_by: req.user!.id,
    });
    generatePlaybook(id, src.type, b.startDate, b.endDate, req.user!.id);
    if (b.sponsors)
      for (const s of sql.all('SELECT * FROM event_sponsors WHERE event_id = ? AND stage <> ?', src.id, 'declined'))
        sql.insert('event_sponsors', {
          event_id: id,
          sponsor_id: s.sponsor_id,
          stage: 'prospect',
          tier: s.tier,
          owner_id: s.owner_id,
          notes: `Last time (${src.name}): ${s.stage}${s.amount ? `, ${s.amount} DZD` : ''}${s.in_kind ? `, ${s.in_kind}` : ''}`,
        });
    if (b.needs)
      for (const n of sql.all('SELECT * FROM needs WHERE event_id = ?', src.id))
        sql.insert('needs', { event_id: id, category: n.category, name: n.name, quantity: n.quantity, unit_cost: n.unit_cost, department: n.department, vendor: n.vendor, notes: n.notes });
    if (b.agenda)
      for (const a of sql.all('SELECT * FROM agenda_items WHERE event_id = ?', src.id)) {
        const day = shiftDay(a.day);
        if (day > b.endDate) continue;
        sql.insert('agenda_items', { event_id: id, day, start_time: a.start_time, end_time: a.end_time, title: a.title, kind: a.kind, location: a.location, department: a.department, notes: a.notes });
      }
    if (b.assets)
      for (const a of sql.all('SELECT * FROM assets WHERE event_id = ?', src.id))
        sql.insert('assets', { event_id: id, kind: a.kind, name: a.name, value: a.value, url: a.url, notes: a.notes, created_by: req.user!.id });
    return id;
  });
  logActivity(id, req.user!.id, `created the event from ${src.name}`, `/events/${id}`);
  notify(allActive(), { type: 'event_created', title: `New event: ${b.name}`, body: `Based on ${src.name}. Brainstorming is open.`, link: `/events/${id}/brainstorm`, eventId: id }, req.user!.id);
  changed('events', 'tasks', 'sponsors', 'needs', 'agenda', 'assets');
  res.json(eventDetail(id));
});

// ---------------------------------------------------------------- attendance & contribution points
const canScore = (u: any) => canLead(u, 'hr');

clubRouter.get('/events/:id/attendance', (req, res) => {
  const rows = sql.all<{ userId: number }>('SELECT user_id AS userId, status FROM attendance WHERE event_id = ?', intParam(req.params.id));
  res.json(canLead(req.user) ? rows : rows.filter((r) => r.userId === req.user!.id));
});

clubRouter.put('/events/:id/attendance', (req, res) => {
  if (!canScore(req.user)) throw forbidden('Only HR managers and the admin take attendance.');
  const eventId = intParam(req.params.id);
  const b = parse(z.object({ userId: zId, status: z.enum(['present', 'excused', 'absent']).nullable() }), req.body);
  if (b.status) sql.run('INSERT INTO attendance (event_id, user_id, status, marked_by) VALUES (?, ?, ?, ?) ON CONFLICT(event_id, user_id) DO UPDATE SET status = excluded.status, marked_by = excluded.marked_by', eventId, b.userId, b.status, req.user!.id);
  else sql.run('DELETE FROM attendance WHERE event_id = ? AND user_id = ?', eventId, b.userId);
  changed('points');
  res.json({ ok: true });
});

function pointsTable(): PointsRow[] {
  const users = sql.all<{ id: number }>('SELECT id FROM users WHERE active = 1');
  const tasks = new Map(
    sql
      .all(
        `SELECT assignee_id AS id, COUNT(*) AS n,
                SUM(CASE priority WHEN 'low' THEN ? WHEN 'medium' THEN ? WHEN 'high' THEN ? ELSE ? END) AS pts
           FROM tasks WHERE status = 'done' AND assignee_id IS NOT NULL GROUP BY assignee_id`,
        POINTS.task.low,
        POINTS.task.medium,
        POINTS.task.high,
        POINTS.task.urgent,
      )
      .map((r) => [r.id, r]),
  );
  const present = new Map(sql.all(`SELECT user_id AS id, COUNT(*) AS n FROM attendance WHERE status = 'present' GROUP BY user_id`).map((r) => [r.id, r.n]));
  const bonus = new Map(sql.all('SELECT user_id AS id, SUM(points) AS n FROM point_adjustments GROUP BY user_id').map((r) => [r.id, r.n]));
  return users
    .map((u) => {
      const t = tasks.get(u.id);
      const attended = present.get(u.id) ?? 0;
      const b = bonus.get(u.id) ?? 0;
      const taskPoints = t?.pts ?? 0;
      return { userId: u.id, tasksDone: t?.n ?? 0, taskPoints, attended, bonus: b, total: taskPoints + attended * POINTS.present + b };
    })
    .sort((a, b) => b.total - a.total);
}

clubRouter.get('/points', (req, res) => {
  const all = pointsTable();
  // Members only see their own score; leaders see the whole club.
  res.json(canLead(req.user) ? all : all.filter((r) => r.userId === req.user!.id));
});

clubRouter.get('/points/adjustments', (req, res) => {
  if (!canLead(req.user)) throw forbidden();
  res.json(
    sql.all('SELECT * FROM point_adjustments ORDER BY id DESC LIMIT 50').map(
      (r): PointAdjustment => ({ id: r.id, userId: r.user_id, eventId: r.event_id ?? null, points: r.points, reason: r.reason, createdBy: r.created_by ?? null, createdAt: r.created_at }),
    ),
  );
});

clubRouter.post('/points', (req, res) => {
  if (!canScore(req.user)) throw forbidden('Only HR managers and the admin give points.');
  const b = parse(z.object({ userId: zId, points: z.number().int().min(-50).max(50).refine((n) => n !== 0, 'Not zero'), reason: z.string().trim().min(2).max(200), eventId: zId.nullable().default(null) }), req.body);
  sql.insert('point_adjustments', { user_id: b.userId, event_id: b.eventId, points: b.points, reason: b.reason, created_by: req.user!.id });
  notify([b.userId], { type: 'points', title: `${b.points > 0 ? '+' : ''}${b.points} points: ${b.reason}`, body: `From ${userName(req.user!.id)}`, link: '/settings' }, req.user!.id);
  changed('points');
  res.json({ ok: true });
});

// ---------------------------------------------------------------- personal calendar feed (Google Calendar, Outlook…)
const feedUrl = (req: any, token: string) => `${process.env.APP_URL?.replace(/\/$/, '') ?? `${req.protocol}://${req.get('host')}`}/api/calendar/${token}.ics`;

clubRouter.get('/me/calendar', (req, res) => {
  const t = sql.get<{ calendar_token: string | null }>('SELECT calendar_token FROM users WHERE id = ?', req.user!.id)?.calendar_token;
  res.json({ url: t ? feedUrl(req, t) : null });
});

clubRouter.post('/me/calendar', (req, res) => {
  const token = crypto.randomBytes(24).toString('base64url');
  sql.run('UPDATE users SET calendar_token = ? WHERE id = ?', token, req.user!.id);
  res.json({ url: feedUrl(req, token) });
});

// Public (token-protected) router, mounted before authentication.
export const calendarFeedRouter = Router();
calendarFeedRouter.get('/calendar/:file', (req, res) => {
  const token = String(req.params.file).replace(/\.ics$/, '');
  const user = sql.get('SELECT * FROM users WHERE calendar_token = ? AND active = 1', token);
  if (!user || token.length < 20) return res.status(404).send('Not found');
  const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  const day = (d: string) => d.replace(/-/g, '');
  const next = (d: string) => new Date(Date.parse(d + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10).replace(/-/g, '');
  const stamp = nowIso().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const app = process.env.APP_URL?.replace(/\/$/, '') ?? `${req.protocol}://${req.get('host')}`;
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//GDG ENSIA Hub//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${esc(`GDG ENSIA — ${user.name}`)}`, 'X-WR-TIMEZONE:Africa/Algiers'];
  const add = (uid: string, summary: string, start: string, end: string, timed: boolean, desc = '', url = '') => {
    lines.push('BEGIN:VEVENT', `UID:${uid}@gdg-ensia-hub`, `DTSTAMP:${stamp}`);
    lines.push(timed ? `DTSTART;TZID=Africa/Algiers:${start}` : `DTSTART;VALUE=DATE:${start}`, timed ? `DTEND;TZID=Africa/Algiers:${end}` : `DTEND;VALUE=DATE:${end}`);
    lines.push(`SUMMARY:${esc(summary)}`);
    if (desc) lines.push(`DESCRIPTION:${esc(desc)}`);
    if (url) lines.push(`URL:${app}${url}`);
    lines.push('END:VEVENT');
  };
  for (const e of sql.all('SELECT * FROM events WHERE archived = 0'))
    add(`event-${e.id}`, `🎉 ${e.name}`, day(e.start_date), next(e.end_date), false, e.description, `/events/${e.id}`);
  for (const t of sql.all(`SELECT t.*, e.name AS ev FROM tasks t LEFT JOIN events e ON e.id = t.event_id WHERE t.assignee_id = ? AND t.status <> 'done' AND t.due_date IS NOT NULL`, user.id))
    add(`task-${t.id}`, `✅ ${t.title}`, day(t.due_date), next(t.due_date), false, `${t.ev ?? ''}\n${t.description}`, t.event_id ? `/events/${t.event_id}/tasks?task=${t.id}` : `/?task=${t.id}`);
  for (const a of sql.all('SELECT a.*, e.name AS ev FROM agenda_items a JOIN events e ON e.id = a.event_id WHERE a.owner_id = ? AND e.archived = 0', user.id))
    add(`slot-${a.id}`, `📍 ${a.title} (${a.ev})`, `${day(a.day)}T${a.start_time.replace(':', '')}00`, `${day(a.day)}T${a.end_time.replace(':', '')}00`, true, `You are responsible. ${a.location}`, `/events/${a.event_id}/live`);
  for (const c of sql.all(`SELECT * FROM content_items WHERE owner_id = ? AND scheduled_at IS NOT NULL AND status <> 'published'`, user.id)) {
    const [d, t] = c.scheduled_at.split('T');
    const end = `${String(Math.min(23, Number(t.slice(0, 2)) + 1)).padStart(2, '0')}${t.slice(3, 5)}00`;
    add(`content-${c.id}`, `${c.type === 'shoot' ? '🎬' : '📱'} ${c.title}`, `${day(d)}T${t.replace(':', '')}00`, `${day(d)}T${end}`, true, c.location, `/events/${c.event_id}/media?item=${c.id}`);
  }
  lines.push('END:VCALENDAR');
  // RFC 5545 line folding at 75 octets.
  const folded = lines.flatMap((l) => {
    const out: string[] = [];
    let s = l;
    while (Buffer.byteLength(s) > 74) {
      let cut = 74;
      while (Buffer.byteLength(s.slice(0, cut)) > 74) cut--;
      out.push(s.slice(0, cut));
      s = ' ' + s.slice(cut);
    }
    out.push(s);
    return out;
  });
  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.send(folded.join('\r\n') + '\r\n');
});
