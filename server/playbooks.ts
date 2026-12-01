// Playbooks: the recurring tasks an event starts with. They are stored in the
// database and edited in the app. The list below only fills a new database.
import crypto from 'node:crypto';
import { EVENT_TYPES, eventTypeById, type DeptId, type EventType, type Priority } from '../shared/constants';
import type { Playbook, PlaybookTaskDef } from '../shared/types';
import { parseJson, sql, today, tx } from './db';

export interface PlaybookTask {
  key: string;
  dept: DeptId;
  title: string;
  desc?: string;
  /** Days relative to the event start date for a full-size event (negative = before). */
  offset: number;
  deps?: string[];
  only?: EventType[];
  skip?: EventType[];
  priority?: Priority;
  checklist?: string[];
}

const COMPETITIONS: EventType[] = ['hackathon', 'datathon', 'ideathon'];

export const PLAYBOOK: PlaybookTask[] = [
  // ---------------- External Relations: depends only on the idea and the sponsoring file
  {
    key: 'er_file',
    dept: 'ext',
    title: 'Prepare the sponsoring file',
    desc: 'Generic sponsoring file: concept, audience numbers, sponsorship tiers and benefits. Paste its link on the event Overview so the outreach can start.',
    offset: -60,
    priority: 'high',
    checklist: ['Event concept & key numbers', 'Sponsorship tiers & benefits', 'Highlights from past events', 'Contact page'],
  },
  {
    key: 'er_list',
    dept: 'ext',
    title: 'Build the list of potential sponsors',
    desc: 'Add every potential sponsor to the Sponsors tab with a contact person and an owner in the team.',
    offset: -58,
  },
  {
    key: 'er_send',
    dept: 'ext',
    title: 'Send the sponsoring file',
    desc: 'Send the generic file, or a customized version for priority sponsors. Move each sponsor to "File sent".',
    offset: -52,
    deps: ['er_file', 'er_list'],
  },
  {
    key: 'er_follow',
    dept: 'ext',
    title: 'Follow up and secure verbal validations',
    desc: 'Follow up every file sent. As soon as a sponsor validates verbally, record the amount — this unlocks the list of needs.',
    offset: -42,
    deps: ['er_send'],
    priority: 'high',
  },
  {
    key: 'er_logos',
    dept: 'ext',
    title: 'Collect sponsor logos and visibility requirements',
    desc: 'HD logos, visibility requirements, booth or talk requests. Upload the logos to the Brand kit so Design can use them.',
    offset: -26,
    deps: ['er_follow'],
    skip: ['workshop'],
  },
  {
    key: 'er_report',
    dept: 'ext',
    title: 'Send the post-event report to sponsors',
    desc: 'Numbers, photos and a thank-you to every sponsor.',
    offset: 7,
    deps: ['md_recap'],
    skip: ['workshop'],
  },

  // ---------------- Design: depends on the idea and the theme; receives briefs from Media
  {
    key: 'ds_identity',
    dept: 'design',
    title: 'Create the event identity',
    desc: 'Logo, color palette, typography and key visual based on the selected theme.',
    offset: -50,
    priority: 'high',
    checklist: ['Logo (light & dark versions)', 'Color palette', 'Typography', 'Key visual'],
  },
  {
    key: 'ds_kit',
    dept: 'design',
    title: 'Publish the brand kit in the workspace',
    desc: 'Add logos, colors, fonts and Figma links to the Brand kit tab, then mark it published. This unlocks Media and HR.',
    offset: -46,
    deps: ['ds_identity'],
    priority: 'high',
  },
  {
    key: 'ds_social',
    dept: 'design',
    title: 'Design the social media templates',
    desc: 'Post, story and cover templates requested by Media.',
    offset: -40,
    deps: ['ds_kit', 'md_brief'],
  },
  {
    key: 'ds_tshirt',
    dept: 'design',
    title: 'Design the T-shirts and goodies',
    offset: -30,
    deps: ['ds_kit'],
    skip: ['workshop'],
  },
  {
    key: 'ds_certs',
    dept: 'design',
    title: 'Design certificates and email templates for HR',
    offset: -22,
    deps: ['ds_kit'],
  },
  {
    key: 'ds_print',
    dept: 'design',
    title: 'Design the printables',
    desc: 'Badges, roll-ups, banners, signage and stickers. Include the confirmed sponsor logos.',
    offset: -18,
    deps: ['ds_kit', 'er_logos'],
    skip: ['workshop'],
  },
  {
    key: 'ds_screens',
    dept: 'design',
    title: 'Prepare the event-day screens and slides',
    desc: 'Opening and closing slides, countdowns, schedule screens.',
    offset: -4,
    deps: ['ds_kit', 'el_agenda'],
    skip: ['workshop'],
  },

  // ---------------- Media: plans, briefs Design, waits for assets to publish
  {
    key: 'md_plan',
    dept: 'media',
    title: 'Build the content plan and posting calendar',
    desc: 'Plan every post, story, reel and production shoot in the Media tab.',
    offset: -47,
  },
  {
    key: 'md_brief',
    dept: 'media',
    title: 'Brief Design on every visual needed',
    desc: 'From the Media tab, use "Request design" on each post, cover and story so Design gets a clear task.',
    offset: -44,
    deps: ['md_plan'],
  },
  {
    key: 'md_teaser',
    dept: 'media',
    title: 'Publish the teaser and the announcement',
    offset: -35,
    deps: ['ds_social'],
  },
  {
    key: 'md_campaign',
    dept: 'media',
    title: 'Run the registration campaign',
    offset: -24,
    deps: ['md_teaser', 'hr_form'],
  },
  {
    key: 'md_shoots',
    dept: 'media',
    title: 'Schedule the production shoots',
    desc: 'Interviews, behind-the-scenes and promo shoots, with crew and locations.',
    offset: -20,
    deps: ['md_plan'],
    skip: ['workshop'],
  },
  {
    key: 'md_coverage',
    dept: 'media',
    title: 'Plan the event-day coverage',
    desc: 'Photo and video crew, shot list, live stories.',
    offset: -5,
    deps: ['el_agenda'],
  },
  {
    key: 'md_recap',
    dept: 'media',
    title: 'Publish the recap post and video',
    offset: 4,
    deps: ['md_coverage'],
  },

  // ---------------- HR: uses the event assets for every form, email and invitation
  {
    key: 'hr_form',
    dept: 'hr',
    title: 'Create the registration form',
    desc: 'Use the brand kit for the header and colors. Add the link in the Communications tab.',
    offset: -38,
    deps: ['ds_kit'],
    priority: 'high',
  },
  {
    key: 'hr_guests',
    dept: 'hr',
    title: 'Invite mentors, judges and speakers',
    offset: -30,
    deps: ['ds_kit'],
    skip: ['workshop'],
  },
  {
    key: 'hr_staff',
    dept: 'hr',
    title: 'Recruit and assign organizers and volunteers',
    offset: -25,
  },
  {
    key: 'hr_accept',
    dept: 'hr',
    title: 'Send acceptance emails and invitations',
    offset: -12,
    deps: ['hr_form', 'ds_certs'],
  },
  {
    key: 'hr_brief',
    dept: 'hr',
    title: 'Brief the organizing team',
    desc: 'Roles, shifts and the contact sheet for the event day.',
    offset: -3,
    deps: ['el_runofshow', 'hr_staff'],
  },
  {
    key: 'hr_feedback',
    dept: 'hr',
    title: 'Send the feedback form and certificates',
    offset: 3,
    deps: ['ds_certs'],
  },

  // ---------------- Events & Logistics: needs, timeline, agenda, run of show
  {
    key: 'el_venue',
    dept: 'logistics',
    title: 'Book the venue and get the administration approvals',
    offset: -50,
    priority: 'high',
  },
  {
    key: 'el_needs',
    dept: 'logistics',
    title: 'Build the list of needs and allocate the budget',
    desc: 'Printables, T-shirts, food, prizes, equipment… in the Needs & budget tab. Mark it approved when it fits the secured funding.',
    offset: -38,
    deps: ['er_follow'],
    priority: 'high',
  },
  {
    key: 'el_agenda',
    dept: 'logistics',
    title: 'Build the event timeline and agenda',
    offset: -16,
    deps: ['el_venue'],
  },
  {
    key: 'el_orders',
    dept: 'logistics',
    title: 'Order the printables, merch and prizes',
    offset: -12,
    deps: ['el_needs', 'ds_print'],
    skip: ['workshop'],
  },
  {
    key: 'el_food',
    dept: 'logistics',
    title: 'Arrange food and catering',
    offset: -10,
    deps: ['el_needs'],
  },
  {
    key: 'el_runofshow',
    dept: 'logistics',
    title: 'Finalize the run of show and day-of tasks',
    desc: 'Give every agenda slot a responsible person, then mark the run of show final.',
    offset: -5,
    deps: ['el_agenda', 'el_orders'],
    priority: 'high',
  },
  {
    key: 'el_setup',
    dept: 'logistics',
    title: 'Venue setup, event day and teardown',
    offset: 0,
    deps: ['el_runofshow'],
  },

  // ---------------- IT
  {
    key: 'it_site',
    dept: 'it',
    title: 'Launch the event landing page',
    offset: -38,
    deps: ['ds_kit'],
    skip: ['workshop'],
  },
  {
    key: 'it_data',
    dept: 'it',
    title: 'Prepare the datasets and challenge environment',
    offset: -14,
    only: ['datathon'],
  },
  {
    key: 'it_platform',
    dept: 'it',
    title: 'Set up the submission and judging platform',
    offset: -10,
    only: COMPETITIONS,
  },
  {
    key: 'it_env',
    dept: 'it',
    title: 'Prepare the workshop environment and starter repo',
    offset: -7,
    only: ['workshop'],
  },
  {
    key: 'it_infra',
    dept: 'it',
    title: 'Network, devices and streaming check',
    offset: -1,
  },
];

const addDays = (iso: string, days: number) => {
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T12:00:00') - Date.parse(a + 'T12:00:00')) / 864e5);

function builtInFor(type: EventType): PlaybookTask[] {
  const list = PLAYBOOK.filter((t) => (!t.only || t.only.includes(type)) && !t.skip?.includes(type));
  const keys = new Set(list.map((t) => t.key));
  return list.map((t) => ({ ...t, deps: (t.deps ?? []).filter((k) => keys.has(k)) }));
}

/** First start with playbooks: one per event type, plus anything the club had already added. */
function ensurePlaybooks() {
  if (sql.get(`SELECT 1 FROM job_log WHERE key = 'playbooks:seeded'`)) return;
  tx(() => {
    const extras = sql.all('SELECT * FROM playbook_extra ORDER BY id');
    for (const type of EVENT_TYPES) {
      const playbookId = sql.insert('playbooks', {
        name: type.id === 'other' ? 'Other event' : type.label,
        description: `Standard tasks for a ${type.id === 'other' ? 'general event' : type.label.toLowerCase()}.`,
        default_types: JSON.stringify([type.id]),
      });
      const tasks = builtInFor(type.id);
      const ids = new Map<string, number>();
      for (const t of tasks) {
        // Smaller events need less notice: store the real number of days.
        const offset = t.offset < 0 ? Math.min(-1, Math.round(t.offset * eventTypeById(type.id).leadScale)) : t.offset;
        ids.set(
          t.key,
          sql.insert('playbook_tasks', {
            playbook_id: playbookId,
            key: t.key,
            dept: t.dept,
            title: t.title,
            description: t.desc ?? '',
            offset_days: offset,
            priority: t.priority ?? 'medium',
            checklist: JSON.stringify(t.checklist ?? []),
          }),
        );
      }
      for (const t of tasks)
        sql.run('UPDATE playbook_tasks SET depends_on = ? WHERE id = ?', JSON.stringify((t.deps ?? []).map((k) => ids.get(k))), ids.get(t.key));
      for (const x of extras) {
        const types = parseJson<string[]>(x.types, []);
        if (types.length && !types.includes(type.id)) continue;
        const id = sql.insert('playbook_tasks', {
          playbook_id: playbookId,
          key: `x${x.id}`,
          dept: x.dept,
          title: x.title,
          description: x.description,
          offset_days: x.offset_days,
          priority: x.priority,
        });
        sql.run('UPDATE retro_items SET added_task_id = ? WHERE playbook_id = ? AND added_task_id IS NULL', id, x.id);
      }
    }
    sql.run(`INSERT INTO job_log (key) VALUES ('playbooks:seeded')`);
  });
}
ensurePlaybooks();

export const toPlaybookTask = (r: any): PlaybookTaskDef => ({
  id: r.id,
  playbookId: r.playbook_id,
  dept: r.dept,
  title: r.title,
  description: r.description,
  offsetDays: r.offset_days,
  priority: r.priority,
  checklist: parseJson<string[]>(r.checklist, []),
  dependsOn: parseJson<number[]>(r.depends_on, []),
});

export function listPlaybooks(): Playbook[] {
  const tasks = sql.all('SELECT * FROM playbook_tasks ORDER BY offset_days, id').map(toPlaybookTask);
  return sql.all('SELECT * FROM playbooks ORDER BY id').map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    defaultTypes: parseJson<EventType[]>(p.default_types, []),
    tasks: tasks.filter((t) => t.playbookId === p.id),
  }));
}

/** The playbook preselected for an event of this type, if any. */
export const defaultPlaybookId = (type: string): number | null =>
  sql.all('SELECT id, default_types FROM playbooks ORDER BY id').find((p) => parseJson<string[]>(p.default_types, []).includes(type))?.id ?? null;

/**
 * Creates a playbook's tasks for an event, with deadlines compressed to fit
 * when the event is closer than the playbook's lead time.
 */
export function generatePlaybook(eventId: number, playbookId: number, startDate: string, endDate: string, createdBy: number) {
  const rows = sql.all('SELECT * FROM playbook_tasks WHERE playbook_id = ? ORDER BY offset_days, id', playbookId);
  const maxLead = Math.max(0, ...rows.map((t) => -t.offset_days));
  const available = Math.max(1, daysBetween(today(), startDate));
  const squeeze = available < maxLead ? available / maxLead : 1;

  tx(() => {
    const ids = new Map<number, number>();
    for (const t of rows) {
      const due =
        t.offset_days >= 0
          ? addDays(t.offset_days === 0 ? startDate : endDate, t.offset_days)
          : addDays(startDate, Math.min(-1, Math.round(t.offset_days * squeeze)));
      const id = sql.insert('tasks', {
        event_id: eventId,
        department: t.dept,
        title: t.title,
        description: t.description,
        priority: t.priority,
        due_date: due < today() ? today() : due,
        checklist: JSON.stringify(parseJson<string[]>(t.checklist, []).map((text) => ({ id: crypto.randomUUID().slice(0, 8), text, done: false }))),
        template_key: t.key || `p${t.id}`,
        created_by: createdBy,
      });
      ids.set(t.id, id);
    }
    for (const t of rows)
      for (const dep of parseJson<number[]>(t.depends_on, []))
        if (ids.has(dep)) sql.run('INSERT OR IGNORE INTO task_deps (task_id, depends_on) VALUES (?, ?)', ids.get(t.id), ids.get(dep));
  });
  return rows.length;
}
