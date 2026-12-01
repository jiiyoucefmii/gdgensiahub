// Demo data so the platform can be explored before real use.
import { hashPassword, pickColor, ALLOWED_DOMAIN } from './auth';
import { nowIso, sql, today, tx } from './db';
import { defaultPlaybookId, generatePlaybook } from './playbooks';

/** Fills an empty database with a demo club. Returns false if there is already data. */
export function seedDemo(log = true): boolean {
  if (sql.get<{ n: number }>('SELECT COUNT(*) AS n FROM users')!.n > 0) return false;

  const PASSWORD = process.env.DEMO_PASSWORD ?? 'Demo-ensia-2026';
  const hash = hashPassword(PASSWORD);
  const addDays = (iso: string, n: number) => {
    const d = new Date(iso + 'T12:00:00');
    d.setDate(d.getDate() + n);
    return d.toISOString().slice(0, 10);
  };
  const T = today();

  const people: [string, string, 'admin' | 'manager' | 'member', string | null, string][] = [
    ['president', 'Club President', 'admin', null, 'President'],
    ['amine.khelifi', 'Amine Khelifi', 'manager', 'ext', 'Head of External Relations'],
    ['lina.cherif', 'Lina Cherif', 'member', 'ext', ''],
    ['yasmine.benali', 'Yasmine Benali', 'manager', 'design', 'Head of Design'],
    ['nour.bensalem', 'Nour Bensalem', 'member', 'design', 'UI designer'],
    ['ilyes.aitali', 'Ilyes Ait Ali', 'member', 'design', 'Motion designer'],
    ['sara.boudiaf', 'Sara Boudiaf', 'manager', 'media', 'Head of Media'],
    ['adam.belkacem', 'Adam Belkacem', 'member', 'media', 'Photographer'],
    ['rania.mansouri', 'Rania Mansouri', 'manager', 'hr', 'Head of HR'],
    ['imene.rahmani', 'Imene Rahmani', 'member', 'hr', ''],
    ['walid.haddad', 'Walid Haddad', 'manager', 'logistics', 'Head of Events & Logistics'],
    ['meriem.zerrouki', 'Meriem Zerrouki', 'member', 'logistics', ''],
    ['karim.saidi', 'Karim Saidi', 'manager', 'it', 'Head of IT'],
    ['yacine.touati', 'Yacine Touati', 'member', 'it', 'Full-stack developer'],
  ];

  tx(() => {
    const U: Record<string, number> = {};
    for (const [handle, name, role, dept, title] of people) {
      const email = `${handle}@${ALLOWED_DOMAIN}`;
      U[handle] = sql.insert('users', { email, name, password_hash: hash, role, department: dept, title, color: pickColor(email), must_change_password: 0 });
    }
    const admin = U.president;

    // ------------------------------------------------------------ Event 1: a hackathon in production
    const start = addDays(T, 48);
    const end = addDays(start, 2);
    const e1 = sql.insert('events', {
      name: 'ENSIA Hack 2027',
      type: 'hackathon',
      description: '48 hours to build AI solutions for Algerian cities, with mentors from the industry.',
      idea: 'A 3-day hackathon where teams of 4 build AI prototypes for real city problems (traffic, waste, water). Mentors on site, final pitch in front of a jury.',
      theme: 'AI for Smart Cities',
      venue: 'ENSIA — Main amphitheater',
      start_date: start,
      end_date: end,
      expected_attendees: 180,
      funding_goal: 1_200_000,
      sponsoring_file_url: 'https://drive.google.com/file/d/demo-sponsoring-file',
      color: '#4285F4',
      concept_locked_at: nowIso(),
      brand_kit_published_at: nowIso(),
      created_by: admin,
    });
    generatePlaybook(e1, defaultPlaybookId('hackathon')!, start, end, admin);
    const owner: Record<string, string> = {
      ext: 'amine.khelifi',
      design: 'nour.bensalem',
      media: 'adam.belkacem',
      hr: 'imene.rahmani',
      logistics: 'meriem.zerrouki',
      it: 'yacine.touati',
    };
    const doneKeys = ['er_file', 'er_list', 'er_send', 'ds_identity', 'ds_kit', 'md_plan', 'md_brief', 'el_venue'];
    const inProgress = ['er_follow', 'ds_social', 'hr_form', 'it_site', 'el_needs', 'ds_tshirt'];
    for (const t of sql.all('SELECT id, department, template_key FROM tasks WHERE event_id = ?', e1)) {
      const status = doneKeys.includes(t.template_key) ? 'done' : inProgress.includes(t.template_key) ? 'in_progress' : 'todo';
      sql.run('UPDATE tasks SET status = ?, assignee_id = ?, completed_at = ? WHERE id = ?', status, U[owner[t.department]], status === 'done' ? nowIso() : null, t.id);
    }
    sql.run(`UPDATE tasks SET assignee_id = ? WHERE event_id = ? AND template_key IN ('ds_identity','ds_kit')`, U['yasmine.benali'], e1);
    // one late task to show the warning
    sql.run(`UPDATE tasks SET due_date = ? WHERE event_id = ? AND template_key = 'er_follow'`, addDays(T, -2), e1);

    // Sponsors
    const sponsors: [string, string, string, string, number, string, string][] = [
      ['Atlas Cloud', 'Cloud & hosting', 'Nadia (Partnerships)', 'confirmed', 250_000, 'Gold', 'generic'],
      ['Numidia Telecom', 'Telecommunications', 'Rachid (Marketing)', 'verbal', 400_000, 'Title', 'custom'],
      ['Sahara Robotics', 'Robotics', 'Samir (CTO)', 'ongoing', 150_000, 'Silver', 'custom'],
      ['Tassili Data', 'Data & analytics', 'Hind (HR)', 'sent', 0, '', 'generic'],
      ['Casbah Ventures', 'Venture capital', '', 'prospect', 0, '', 'generic'],
      ['Djurdjura Bank', 'Banking', 'Mourad (Comms)', 'declined', 0, '', 'generic'],
    ];
    for (const [name, industry, contact, stage, amount, tier, mode] of sponsors) {
      const sid = sql.insert('sponsors', { name, industry, contact_name: contact, contact_email: contact ? `${contact.split(' ')[0].toLowerCase()}@example.com` : '' });
      sql.insert('event_sponsors', {
        event_id: e1,
        sponsor_id: sid,
        stage,
        amount,
        tier,
        file_mode: mode,
        custom_file_url: mode === 'custom' ? 'https://drive.google.com/file/d/demo-custom-file' : '',
        owner_id: stage === 'prospect' ? U['lina.cherif'] : U['amine.khelifi'],
        in_kind: name === 'Atlas Cloud' ? 'Cloud credits for every team' : '',
        next_followup: ['sent', 'ongoing', 'verbal'].includes(stage) ? addDays(T, stage === 'sent' ? -1 : 3) : null,
        last_contact: addDays(T, -5),
      });
    }

    // Needs
    const needs: [string, string, number, number, string][] = [
      ['printables', 'Badges with lanyards', 200, 120, 'approved'],
      ['printables', 'Roll-up banners', 3, 9000, 'planned'],
      ['printables', 'Stickers pack', 300, 40, 'planned'],
      ['merch', 'T-shirts (participants + staff)', 220, 1300, 'planned'],
      ['food', 'Lunch & dinner — 3 days', 540, 650, 'planned'],
      ['food', 'Coffee breaks', 9, 9000, 'planned'],
      ['prizes', '1st place prize', 1, 150_000, 'planned'],
      ['prizes', '2nd & 3rd place prizes', 1, 120_000, 'planned'],
      ['equipment', 'Extension cords & routers', 1, 30_000, 'planned'],
    ];
    for (const [category, name, quantity, unit_cost, status] of needs) sql.insert('needs', { event_id: e1, category, name, quantity, unit_cost, status, department: category === 'printables' || category === 'merch' ? 'design' : 'logistics' });

    // Brand kit
    const assets: [string, string, string, string, string][] = [
      ['color', 'Signal blue', '#1A73E8', '', 'Primary — titles and buttons'],
      ['color', 'City green', '#1E8E3E', '', 'Secondary'],
      ['color', 'Night', '#202124', '', 'Backgrounds'],
      ['color', 'Sun', '#FBBC04', '', 'Highlights only'],
      ['font', 'Google Sans', 'Google Sans', '', 'Titles'],
      ['font', 'Roboto Mono', 'Roboto Mono', '', 'Code and numbers'],
      ['figma', 'ENSIA Hack 2027 — identity', '', 'https://www.figma.com/design/demo-identity', 'Logo, key visual, social templates'],
      ['figma', 'Printables', '', 'https://www.figma.com/design/demo-printables', 'Badges, roll-ups, signage'],
      ['template', 'Instagram post template', '', 'https://www.figma.com/design/demo-post', '1080×1350'],
      ['document', 'Brand guidelines (PDF)', '', 'https://drive.google.com/file/d/demo-guidelines', ''],
    ];
    for (const [kind, name, value, url, notes] of assets) sql.insert('assets', { event_id: e1, kind, name, value, url, notes, created_by: U['yasmine.benali'] });
    for (const [kind, name, value] of [
      ['color', 'Google Blue', '#4285F4'],
      ['color', 'Google Red', '#EA4335'],
      ['color', 'Google Yellow', '#F9AB00'],
      ['color', 'Google Green', '#34A853'],
      ['font', 'Google Sans', 'Google Sans'],
    ])
      sql.insert('assets', { event_id: null, kind, name, value, created_by: U['yasmine.benali'] });

    // Media
    const designReq = sql.insert('tasks', {
      event_id: e1,
      department: 'design',
      title: 'Post: Registrations are open!',
      description: 'Carousel 1080×1350, 3 slides. Key visual + dates + QR code to the form.',
      priority: 'high',
      due_date: addDays(T, 4),
      kind: 'request',
      requested_by_dept: 'media',
      created_by: U['sara.boudiaf'],
    });
    const content: [string, string, string, string | null, string][] = [
      ['post', 'Save the date teaser', 'published', `${addDays(T, -3)}T18:00`, '["instagram","linkedin"]'],
      ['post', 'Registrations are open!', 'waiting_design', `${addDays(T, 7)}T18:00`, '["instagram","linkedin","facebook"]'],
      ['story', 'Countdown stories', 'idea', null, '["instagram"]'],
      ['reel', 'Meet the mentors', 'in_production', `${addDays(T, 14)}T19:00`, '["instagram","tiktok"]'],
      ['shoot', 'Promo video shoot on campus', 'scheduled', `${addDays(T, 9)}T10:00`, '[]'],
    ];
    for (const [type, title, status, at, platforms] of content)
      sql.insert('content_items', {
        event_id: e1,
        type,
        title,
        status,
        scheduled_at: at,
        platforms,
        owner_id: U['adam.belkacem'],
        design_task_id: title === 'Registrations are open!' ? designReq : null,
        location: type === 'shoot' ? 'ENSIA library & hall' : '',
        crew: type === 'shoot' ? 'Adam (camera), Sara (direction), 2 volunteers' : '',
      });

    // HR
    sql.insert('comms', { event_id: e1, kind: 'form', title: 'Participant registration form', audience: 'Participants', status: 'ready', send_date: addDays(T, 7), link: 'https://forms.gle/demo', owner_id: U['imene.rahmani'] });
    sql.insert('comms', { event_id: e1, kind: 'invitation', title: 'Invitation — mentors and jury', audience: 'Mentors', status: 'draft', send_date: addDays(T, 10), owner_id: U['rania.mansouri'] });
    sql.insert('comms', { event_id: e1, kind: 'form', title: 'Volunteer call', audience: 'Club members', status: 'sent', send_date: addDays(T, -4), owner_id: U['rania.mansouri'] });

    // Agenda
    const slots: [number, string, string, string, string, string, string | null][] = [
      [0, '08:30', '09:30', 'Check-in & badges', 'logistics', 'Entrance hall', 'meriem.zerrouki'],
      [0, '09:30', '10:30', 'Opening ceremony', 'ceremony', 'Main amphitheater', 'walid.haddad'],
      [0, '10:30', '11:15', 'Keynote: AI in the city', 'talk', 'Main amphitheater', 'rania.mansouri'],
      [0, '11:15', '13:00', 'Team formation & hacking starts', 'session', 'Labs A–D', 'karim.saidi'],
      [0, '13:00', '14:00', 'Lunch', 'meal', 'Cafeteria', 'meriem.zerrouki'],
      [1, '09:00', '12:00', 'Mentoring round 1', 'session', 'Labs A–D', null],
      [1, '21:00', '22:00', 'Gaming break', 'activity', 'Hall', null],
      [2, '10:00', '13:00', 'Final pitches', 'judging', 'Main amphitheater', 'walid.haddad'],
      [2, '15:00', '16:00', 'Awards & closing', 'ceremony', 'Main amphitheater', 'walid.haddad'],
    ];
    for (const [d, s, e, title, kind, location, who] of slots)
      sql.insert('agenda_items', { event_id: e1, day: addDays(start, d), start_time: s, end_time: e, title, kind, location, department: kind === 'talk' ? 'hr' : 'logistics', owner_id: who ? U[who] : null });

    // Brainstorm board
    const W = 760;
    const H = 560;
    const G = 80;
    const sections = ['Event ideas', 'Themes', 'Potential sponsors', 'Talks, workshops & challenges', 'Questions & risks', 'Next steps → tasks'];
    const secColors = ['yellow', 'red', 'green', 'blue', 'gray', 'green'];
    sql.insert('board_items', { event_id: e1, type: 'text', x: 0, y: -150, w: 1400, h: 60, text: 'ENSIA Hack 2027 — brainstorm', color: 'gray', z: 1, author_id: admin });
    sections.forEach((text, i) =>
      sql.insert('board_items', { event_id: e1, type: 'section', x: (i % 3) * (W + G), y: Math.floor(i / 3) * (H + G), w: W, h: H, text, color: secColors[i], z: -1000 + i, author_id: admin }),
    );
    const stickies: [number, number, number, string, string, string][] = [
      [0, 40, 80, 'yellow', '48h hackathon on real city problems', 'yasmine.benali'],
      [0, 270, 80, 'yellow', 'Datasets from the wilaya (traffic, waste)', 'karim.saidi'],
      [0, 500, 80, 'blue', 'Mentor office hours every 6 hours', 'rania.mansouri'],
      [1, 40, 80, 'red', 'AI for Smart Cities', 'president'],
      [1, 270, 80, 'red', 'Green AI & energy', 'nour.bensalem'],
      [1, 500, 80, 'red', 'Health & AI', 'imene.rahmani'],
      [2, 40, 80, 'green', 'Telecom operators — they love smart city topics', 'amine.khelifi'],
      [2, 270, 80, 'green', 'Cloud providers for credits', 'lina.cherif'],
      [3, 40, 80, 'blue', 'Workshop: Gemini API in 1 hour', 'yacine.touati'],
      [3, 270, 80, 'blue', 'Talk: open data in Algeria', 'sara.boudiaf'],
      [4, 40, 80, 'gray', 'Do we have rooms open at night?', 'walid.haddad'],
      [4, 270, 80, 'gray', 'Transport for students outside Algiers?', 'meriem.zerrouki'],
      [5, 40, 80, 'green', 'Ask the administration for the amphitheater', 'walid.haddad'],
    ];
    const ids: number[] = [];
    stickies.forEach(([sec, dx, dy, color, text, who], k) => {
      const sx = (sec % 3) * (W + G);
      const sy = Math.floor(sec / 3) * (H + G);
      ids.push(sql.insert('board_items', { event_id: e1, type: 'sticky', x: sx + dx, y: sy + dy + (k % 2) * 30, w: 200, h: 200, color, text, z: 10 + k, author_id: U[who] }));
    });
    for (const [i, voters] of [
      [3, ['president', 'yasmine.benali', 'amine.khelifi', 'sara.boudiaf', 'karim.saidi']],
      [0, ['walid.haddad', 'rania.mansouri', 'president']],
      [8, ['yacine.touati', 'karim.saidi']],
    ] as [number, string[]][])
      for (const v of voters) sql.run('INSERT INTO board_votes (item_id, user_id) VALUES (?, ?)', ids[i], U[v]);
    sql.insert('board_items', { event_id: e1, type: 'connector', from_id: ids[3], to_id: ids[0], color: 'gray', z: 0, author_id: admin });
    const venueTask = sql.get<{ id: number }>(`SELECT id FROM tasks WHERE event_id = ? AND template_key = 'el_venue'`, e1)!.id;
    sql.run('UPDATE board_items SET task_id = ? WHERE id = ?', venueTask, ids[12]);
    const c1 = sql.insert('board_comments', { event_id: e1, x: 1700, y: 700, user_id: U['walid.haddad'], body: 'Security only allows the building until 22:00 — we need a written authorization.' });
    sql.insert('board_comments', { event_id: e1, parent_id: c1, x: 1700, y: 700, user_id: admin, body: 'I will ask the director this week.' });

    // ------------------------------------------------------------ Event 2: a workshop still in ideation
    const ws = addDays(T, 21);
    const e2 = sql.insert('events', {
      name: 'Flutter Forward Workshop',
      type: 'workshop',
      description: 'A hands-on 1h30 session to build a first Flutter app.',
      venue: 'ENSIA — Lab 3',
      start_date: ws,
      end_date: ws,
      expected_attendees: 40,
      color: '#34A853',
      created_by: U['karim.saidi'],
    });
    generatePlaybook(e2, defaultPlaybookId('workshop')!, ws, ws, U['karim.saidi']);
    sql.insert('board_items', { event_id: e2, type: 'sticky', x: 0, y: 0, w: 200, h: 200, color: 'blue', text: 'Build a to-do app with Firebase', z: 1, author_id: U['yacine.touati'] });
    sql.insert('board_items', { event_id: e2, type: 'sticky', x: 240, y: 0, w: 200, h: 200, color: 'yellow', text: 'Give every attendee a starter repo', z: 2, author_id: U['karim.saidi'] });

    // Activity & inbox
    sql.insert('activity', { event_id: e1, user_id: admin, summary: 'locked the concept “AI for Smart Cities”' });
    sql.insert('activity', { event_id: e1, user_id: U['yasmine.benali'], summary: 'published the brand kit' });
    sql.insert('activity', { event_id: e1, user_id: U['amine.khelifi'], summary: 'moved Numidia Telecom to “Verbal yes”' });
    for (const [title, body, link, type] of [
      ['Numidia Telecom validated verbally — 400,000 DZD', 'ENSIA Hack 2027: the list of needs can be planned with this budget.', `/events/${e1}/budget`, 'funding'],
      ['ENSIA Hack 2027: Brand kit published', 'Media and HR can now use the official assets.', `/events/${e1}/brand`, 'gate'],
      ['New event: Flutter Forward Workshop', 'Brainstorming is open — add your ideas to the board.', `/events/${e2}/brainstorm`, 'event_created'],
    ])
      sql.insert('notifications', { user_id: admin, type, title, body, link, event_id: e1 });

    sql.insert('announcements', {
      author_id: admin,
      department: null,
      title: 'General meeting on Thursday at 14:00, amphi B',
      body: 'Each manager presents where their department stands on ENSIA Hack 2027.',
    });
    sql.insert('point_adjustments', { user_id: U['adam.belkacem'], points: 5, reason: 'Stayed late to cover the volunteer call', created_by: U['rania.mansouri'] });
    sql.insert('point_adjustments', { user_id: U['nour.bensalem'], points: 3, reason: 'Delivered the teaser a day early', created_by: U['rania.mansouri'] });

    if (log) console.log(`\nDemo workspace ready.`);
    if (log) console.log(`  Admin:     president@${ALLOWED_DOMAIN}`);
    if (log) console.log(`  Managers:  amine.khelifi, yasmine.benali, sara.boudiaf, rania.mansouri, walid.haddad, karim.saidi  (@${ALLOWED_DOMAIN})`);
    if (log) console.log(`  Password for every demo account: ${PASSWORD}\n`);
  });
  return true;
}
