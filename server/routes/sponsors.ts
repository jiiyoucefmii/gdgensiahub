import { Router } from 'express';
import { z } from 'zod';
import { FUNDED_STAGES, SPONSOR_STAGES, type SponsorStage } from '../../shared/constants';
import type { Sponsor } from '../../shared/types';
import { canEditArea } from '../../shared/permissions';
import { canLead } from '../auth';
import { nowIso, sql } from '../db';
import { forbidden, HttpError, intParam, notFound, parse, parsePatch, zDate, zId, zUrl } from '../http';
import { toEventSponsor } from '../mappers';
import { admins, logActivity, managersOf, membersOf, notify, userName } from '../notify';
import { changed } from '../realtime';
import { hasFunding } from '../services';

export const sponsorsRouter = Router();

// Everyone can read the pipeline; only External Relations (and super admins) change it.
sponsorsRouter.use(['/sponsors', '/event-sponsors', '/events/:id/sponsors'], (req, _res, next) => {
  if (req.method !== 'GET' && !canEditArea(req.user!, 'sponsors')) throw forbidden('Only External Relations can change sponsors. You can view them.');
  next();
});

const fmt = (n: number) => new Intl.NumberFormat('en-US').format(n) + ' DZD';

const zSponsor = z.object({
  name: z.string().trim().min(1).max(120),
  industry: z.string().trim().max(120).default(''),
  website: zUrl.default(''),
  contactName: z.string().trim().max(120).default(''),
  contactEmail: z.union([z.literal(''), z.email()]).default(''),
  contactPhone: z.string().trim().max(40).default(''),
  notes: z.string().max(4000).default(''),
});

const sponsorRow = (b: Partial<z.infer<typeof zSponsor>>) => ({
  name: b.name,
  industry: b.industry,
  website: b.website,
  contact_name: b.contactName,
  contact_email: b.contactEmail,
  contact_phone: b.contactPhone,
  notes: b.notes,
});

// ---------------------------------------------------------------- directory (shared across events)
sponsorsRouter.get('/sponsors', (_req, res) => {
  const history = sql.all(
    `SELECT es.sponsor_id, es.event_id, es.stage, es.amount, e.name AS event_name
       FROM event_sponsors es JOIN events e ON e.id = es.event_id ORDER BY e.start_date DESC`,
  );
  const out: Sponsor[] = sql.all('SELECT * FROM sponsors ORDER BY name').map((r) => ({
    id: r.id,
    name: r.name,
    industry: r.industry,
    website: r.website,
    contactName: r.contact_name,
    contactEmail: r.contact_email,
    contactPhone: r.contact_phone,
    notes: r.notes,
    createdAt: r.created_at,
    history: history
      .filter((h) => h.sponsor_id === r.id)
      .map((h) => ({ eventId: h.event_id, eventName: h.event_name, stage: h.stage, amount: h.amount })),
  }));
  res.json(out);
});

sponsorsRouter.post('/sponsors', (req, res) => {
  const body = parse(zSponsor, req.body);
  if (sql.get('SELECT id FROM sponsors WHERE name = ?', body.name)) throw new HttpError(409, 'This sponsor is already in the directory.');
  const id = sql.insert('sponsors', sponsorRow(body));
  changed('sponsors');
  res.json({ id });
});

sponsorsRouter.patch('/sponsors/:id', (req, res) => {
  const id = intParam(req.params.id);
  if (!sql.get('SELECT id FROM sponsors WHERE id = ?', id)) throw notFound('Sponsor');
  sql.update('sponsors', id, sponsorRow(parsePatch(zSponsor, req.body)));
  changed('sponsors');
  res.json({ ok: true });
});

sponsorsRouter.delete('/sponsors/:id', (req, res) => {
  if (!canLead(req.user, 'ext')) throw forbidden('Only External Relations managers can remove sponsors from the directory.');
  sql.run('DELETE FROM sponsors WHERE id = ?', intParam(req.params.id));
  changed('sponsors', 'events');
  res.json({ ok: true });
});

// ---------------------------------------------------------------- pipeline per event
const PIPE_SELECT = `SELECT es.*, s.name AS s_name, s.industry AS s_industry, s.website AS s_website,
  s.contact_name AS s_contact_name, s.contact_email AS s_contact_email, s.contact_phone AS s_contact_phone
  FROM event_sponsors es JOIN sponsors s ON s.id = es.sponsor_id`;

sponsorsRouter.get('/events/:id/sponsors', (req, res) => {
  res.json(sql.all(`${PIPE_SELECT} WHERE es.event_id = ? ORDER BY es.amount DESC, s.name`, intParam(req.params.id)).map(toEventSponsor));
});

const zStage = z.enum(SPONSOR_STAGES.map((s) => s.id) as [string, ...string[]]);
const zPipeline = z.object({
  stage: zStage.default('prospect'),
  tier: z.string().max(40).default(''),
  amount: z.number().int().min(0).default(0),
  inKind: z.string().max(500).default(''),
  fileMode: z.enum(['generic', 'custom']).default('generic'),
  customFileUrl: zUrl.default(''),
  ownerId: zId.nullable().default(null),
  lastContact: zDate.default(null),
  nextFollowup: zDate.default(null),
  notes: z.string().max(4000).default(''),
});

const pipelineRow = (b: Partial<z.infer<typeof zPipeline>>) => ({
  stage: b.stage,
  tier: b.tier,
  amount: b.amount,
  in_kind: b.inKind,
  file_mode: b.fileMode,
  custom_file_url: b.customFileUrl,
  owner_id: b.ownerId,
  last_contact: b.lastContact,
  next_followup: b.nextFollowup,
  notes: b.notes,
});

function onStageChange(eventId: number, sponsorName: string, from: SponsorStage | null, to: SponsorStage, amount: number, actorId: number) {
  if (from === to) return;
  const stageLabel = SPONSOR_STAGES.find((s) => s.id === to)!.label;
  logActivity(eventId, actorId, `moved ${sponsorName} to “${stageLabel}”`, `/events/${eventId}/sponsors`);
  if (FUNDED_STAGES.includes(to) && !FUNDED_STAGES.includes(from as SponsorStage)) {
    const ev = sql.get('SELECT name FROM events WHERE id = ?', eventId);
    notify(
      [...managersOf('logistics'), ...admins(), ...membersOf('ext')],
      {
        type: 'funding',
        title: `${sponsorName} ${to === 'verbal' ? 'validated verbally' : 'confirmed'}${amount ? ` — ${fmt(amount)}` : ''}`,
        body: `${ev?.name}: the list of needs can be planned with this budget.`,
        link: `/events/${eventId}/budget`,
        eventId,
      },
      actorId,
    );
  }
}

sponsorsRouter.post('/events/:id/sponsors', (req, res) => {
  const eventId = intParam(req.params.id);
  if (!sql.get('SELECT id FROM events WHERE id = ?', eventId)) throw notFound('Event');
  const body = parse(zPipeline.extend({ sponsorId: zId.optional(), sponsor: zSponsor.optional() }), req.body);
  let sponsorId = body.sponsorId;
  if (!sponsorId) {
    if (!body.sponsor) throw new HttpError(400, 'Pick a sponsor or add a new one.');
    const existing = sql.get<{ id: number }>('SELECT id FROM sponsors WHERE name = ?', body.sponsor.name);
    sponsorId = existing?.id ?? sql.insert('sponsors', sponsorRow(body.sponsor));
  }
  if (sql.get('SELECT id FROM event_sponsors WHERE event_id = ? AND sponsor_id = ?', eventId, sponsorId))
    throw new HttpError(409, 'This sponsor is already in the pipeline of this event.');
  const id = sql.insert('event_sponsors', { event_id: eventId, sponsor_id: sponsorId, ...pipelineRow(body), owner_id: body.ownerId ?? req.user!.id });
  const name = sql.get<{ name: string }>('SELECT name FROM sponsors WHERE id = ?', sponsorId)!.name;
  onStageChange(eventId, name, null, body.stage as SponsorStage, body.amount, req.user!.id);
  changed('sponsors', 'events');
  res.json(toEventSponsor(sql.get(`${PIPE_SELECT} WHERE es.id = ?`, id)));
});

sponsorsRouter.patch('/event-sponsors/:id', (req, res) => {
  const id = intParam(req.params.id);
  const before = sql.get(`${PIPE_SELECT} WHERE es.id = ?`, id);
  if (!before) throw notFound('Sponsor');
  const body = parsePatch(zPipeline, req.body);
  sql.update('event_sponsors', id, { ...pipelineRow(body), updated_at: nowIso(), last_contact: body.lastContact ?? (body.stage && body.stage !== before.stage ? new Date().toISOString().slice(0, 10) : undefined) });
  const after = sql.get(`${PIPE_SELECT} WHERE es.id = ?`, id);
  onStageChange(after.event_id, after.s_name, before.stage, after.stage, after.amount, req.user!.id);
  if (body.ownerId && body.ownerId !== before.owner_id)
    notify([body.ownerId], { type: 'assigned', title: `${userName(req.user!.id)} made you the contact for ${after.s_name}`, link: `/events/${after.event_id}/sponsors`, eventId: after.event_id }, req.user!.id);
  // If the last funded sponsor is removed from funding, re-open the needs approval.
  if (!hasFunding(after.event_id)) sql.run('UPDATE events SET needs_approved_at = NULL WHERE id = ?', after.event_id);
  changed('sponsors', 'events');
  res.json(toEventSponsor(after));
});

sponsorsRouter.delete('/event-sponsors/:id', (req, res) => {
  const id = intParam(req.params.id);
  const row = sql.get(`${PIPE_SELECT} WHERE es.id = ?`, id);
  if (!row) throw notFound('Sponsor');
  sql.run('DELETE FROM event_sponsors WHERE id = ?', id);
  logActivity(row.event_id, req.user!.id, `removed ${row.s_name} from the sponsor pipeline`);
  changed('sponsors', 'events');
  res.json({ ok: true });
});
