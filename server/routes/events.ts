import { Router } from 'express';
import { z } from 'zod';
import { EVENT_TYPES, gateById, type DeptId } from '../../shared/constants';
import { canLead, requireAdmin } from '../auth';
import { nowIso, sql } from '../db';
import { forbidden, HttpError, intParam, notFound, parse, parsePatch, zDate, zId, zUrl } from '../http';
import { toActivity } from '../mappers';
import { allActive, allManagers, logActivity, membersOf, notify, userName } from '../notify';
import { defaultPlaybookId, generatePlaybook } from '../playbooks';
import { changed } from '../realtime';
import { eventDetail, eventSummaries, hasFunding } from '../services';

export const eventsRouter = Router();

const EVENT_COLORS = ['#4285F4', '#EA4335', '#34A853', '#F9AB00', '#A142F4', '#12B5CB'];

const zEventFields = z.object({
  name: z.string().trim().min(2).max(120),
  type: z.enum(EVENT_TYPES.map((t) => t.id) as [string, ...string[]]),
  description: z.string().max(4000).default(''),
  idea: z.string().max(8000).default(''),
  theme: z.string().max(200).default(''),
  venue: z.string().max(200).default(''),
  startDate: zDate.unwrap(),
  endDate: zDate.unwrap(),
  expectedAttendees: z.number().int().min(0).max(100000).default(0),
  fundingGoal: z.number().int().min(0).default(0),
  sponsoringFileUrl: zUrl.default(''),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});

eventsRouter.get('/events', (req, res) => {
  const archived = req.query.archived === '1';
  res.json(eventSummaries(archived ? '1=1' : 'archived = 0'));
});

eventsRouter.post('/events', (req, res) => {
  if (!canLead(req.user)) throw forbidden('Only the admin and department managers can create events.');
  const body = parse(zEventFields.extend({ generatePlaybook: z.boolean().default(true), playbookId: zId.nullable().optional() }), req.body);
  if (body.endDate < body.startDate) throw new HttpError(400, 'The end date must be after the start date.');
  // An explicit choice wins; otherwise the type's default playbook.
  const playbookId = !body.generatePlaybook ? null : body.playbookId !== undefined ? body.playbookId : defaultPlaybookId(body.type);
  if (playbookId && !sql.get('SELECT id FROM playbooks WHERE id = ?', playbookId)) throw new HttpError(400, 'That playbook no longer exists.');
  const count = sql.get<{ n: number }>('SELECT COUNT(*) AS n FROM events')!.n;
  const id = sql.insert('events', {
    name: body.name,
    type: body.type,
    description: body.description,
    idea: body.idea,
    theme: body.theme,
    venue: body.venue,
    start_date: body.startDate,
    end_date: body.endDate,
    expected_attendees: body.expectedAttendees,
    funding_goal: body.fundingGoal,
    sponsoring_file_url: body.sponsoringFileUrl,
    color: body.color ?? EVENT_COLORS[count % EVENT_COLORS.length],
    created_by: req.user!.id,
    playbook_id: playbookId,
  });
  const n = playbookId ? generatePlaybook(id, playbookId, body.startDate, body.endDate, req.user!.id) : 0;
  logActivity(id, req.user!.id, `created the event${n ? ` with ${n} playbook tasks` : ''}`, `/events/${id}`);
  notify(
    allActive(),
    {
      type: 'event_created',
      title: `New event: ${body.name}`,
      body: `${userName(req.user!.id)} started a new event. Brainstorming is open — add your ideas to the board.`,
      link: `/events/${id}/brainstorm`,
      eventId: id,
    },
    req.user!.id,
  );
  changed('events', 'tasks');
  res.json(eventDetail(id));
});

eventsRouter.get('/events/:id', (req, res) => {
  const ev = eventDetail(intParam(req.params.id));
  if (!ev) throw notFound('Event');
  res.json(ev);
});

eventsRouter.patch('/events/:id', (req, res) => {
  const id = intParam(req.params.id);
  const before = sql.get('SELECT * FROM events WHERE id = ?', id);
  if (!before) throw notFound('Event');
  const body = parsePatch(zEventFields.extend({ archived: z.boolean() }), req.body);
  // Managers and super admins edit events; External Relations may also set the sponsoring file.
  const onlyFile = Object.keys(body).every((k) => k === 'sponsoringFileUrl');
  if (!canLead(req.user) && !(onlyFile && req.user!.department === 'ext')) throw forbidden('Only managers and super admins can edit the event.');
  sql.update('events', id, {
    name: body.name,
    type: body.type,
    description: body.description,
    idea: body.idea,
    theme: body.theme,
    venue: body.venue,
    start_date: body.startDate,
    end_date: body.endDate,
    expected_attendees: body.expectedAttendees,
    funding_goal: body.fundingGoal,
    sponsoring_file_url: body.sponsoringFileUrl,
    color: body.color,
    archived: body.archived === undefined ? undefined : body.archived ? 1 : 0,
  });
  const after = sql.get('SELECT * FROM events WHERE id = ?', id);
  if (after.start_date > after.end_date) {
    sql.update('events', id, { start_date: before.start_date, end_date: before.end_date });
    throw new HttpError(400, 'The end date must be after the start date.');
  }
  if (!before.sponsoring_file_url && after.sponsoring_file_url) {
    logActivity(id, req.user!.id, 'added the sponsoring file', `/events/${id}`);
    notify(
      membersOf('ext'),
      {
        type: 'gate',
        title: `Sponsoring file ready for ${after.name}`,
        body: 'External Relations can start sending it to sponsors.',
        link: `/events/${id}/sponsors`,
        eventId: id,
      },
      req.user!.id,
    );
  }
  changed('events');
  res.json(eventDetail(id));
});

eventsRouter.delete('/events/:id', requireAdmin, (req, res) => {
  const id = intParam(req.params.id);
  sql.run('DELETE FROM events WHERE id = ?', id);
  changed('events', 'tasks', 'notifications');
  res.json({ ok: true });
});

// Gates: the milestones that unlock departments.
const GATE_COLUMNS = {
  concept: 'concept_locked_at',
  brand_kit: 'brand_kit_published_at',
  needs: 'needs_approved_at',
  run_of_show: 'run_of_show_final_at',
} as const;

const GATE_UNLOCKS: Record<keyof typeof GATE_COLUMNS, { depts: DeptId[]; message: string; tab: string }> = {
  concept: {
    depts: ['ext', 'design', 'it', 'media'],
    message: 'The concept and theme are locked. External Relations, Design, IT and Media can start.',
    tab: '',
  },
  brand_kit: {
    depts: ['media', 'hr', 'it', 'logistics'],
    message: 'The brand kit is published. Media and HR can now use the official assets.',
    tab: 'brand',
  },
  needs: { depts: ['logistics', 'design', 'ext'], message: 'The list of needs is approved. Orders can be placed.', tab: 'budget' },
  run_of_show: { depts: ['logistics', 'hr', 'media', 'it', 'design', 'ext'], message: 'The run of show is final. Check your slots in the Agenda.', tab: 'agenda' },
};

eventsRouter.post('/events/:id/gates/:gate', (req, res) => {
  const id = intParam(req.params.id);
  const gate = req.params.gate as keyof typeof GATE_COLUMNS;
  if (!(gate in GATE_COLUMNS)) throw new HttpError(400, 'This milestone is computed automatically.');
  const ev = sql.get('SELECT * FROM events WHERE id = ?', id);
  if (!ev) throw notFound('Event');
  const def = gateById(gate);
  if (!canLead(req.user, def.owner)) throw forbidden(`Only the admin or the ${def.owner === 'admin' ? 'club' : def.owner} manager can validate this milestone.`);
  const { done } = parse(z.object({ done: z.boolean() }), req.body);
  if (gate === 'concept' && done && !ev.theme.trim()) throw new HttpError(400, 'Choose a theme before locking the concept.');
  if (gate === 'needs' && done && !hasFunding(id)) throw new HttpError(400, 'No sponsor has validated yet — the needs list cannot be approved.');
  sql.run(`UPDATE events SET ${GATE_COLUMNS[gate]} = ? WHERE id = ?`, done ? nowIso() : null, id);
  logActivity(id, req.user!.id, `${done ? 'validated' : 'reopened'} “${def.label}”`, `/events/${id}`);
  if (done) {
    const u = GATE_UNLOCKS[gate];
    notify(
      [...u.depts.flatMap((d) => membersOf(d)), ...allManagers()],
      { type: 'gate', title: `${ev.name}: ${def.label}`, body: u.message, link: `/events/${id}${u.tab ? '/' + u.tab : ''}`, eventId: id },
      req.user!.id,
    );
  }
  changed('events');
  res.json(eventDetail(id));
});

eventsRouter.get('/events/:id/activity', (req, res) => {
  res.json(sql.all('SELECT * FROM activity WHERE event_id = ? ORDER BY id DESC LIMIT 60', intParam(req.params.id)).map(toActivity));
});

eventsRouter.get('/activity', (_req, res) => {
  res.json(sql.all('SELECT * FROM activity ORDER BY id DESC LIMIT 60').map(toActivity));
});
