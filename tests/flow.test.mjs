// End-to-end test of the coordination logic.
// Needs the dev server running on the demo data:  npm run seed:demo  then  npm run dev  then  npm run test:flow
const RUN = Date.now().toString(36);
import { createRequire } from 'node:module';
const require = createRequire(process.cwd() + '/package.json');
const WebSocket = require('ws');
const ORIGIN = process.env.BASE ?? 'http://localhost:5173';
const B = ORIGIN + '/api';
const PW = 'Demo-ensia-2026';
let failures = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!cond) failures++;
};

async function login(email) {
  const r = await fetch(B + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: PW }) });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const call = async (method, url, body) => {
    const res = await fetch(B + url, { method, headers: { cookie, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, data: await res.json().catch(() => null) };
  };
  return { cookie, call, user: (await r.json()).user };
}

const admin = await login('president@ensia.edu.dz');
const design = await login('nour.bensalem@ensia.edu.dz');
const media = await login('adam.belkacem@ensia.edu.dz');
const member = await login('lina.cherif@ensia.edu.dz');

// Realtime: media member listens for notifications
const ws = new WebSocket(ORIGIN.replace('http', 'ws') + '/ws', { headers: { cookie: media.cookie } });
const msgs = [];
ws.on('message', (m) => msgs.push(JSON.parse(m)));
await new Promise((r) => ws.on('open', r));
ok(true, 'websocket connects with session cookie');
const anon = new WebSocket(ORIGIN.replace('http', 'ws') + '/ws');
const anonResult = await new Promise((r) => {
  anon.on('error', () => r('rejected'));
  anon.on('open', () => r('open'));
});
ok(anonResult === 'rejected', 'websocket rejects anonymous connection');

// Fresh event with playbook
const ev = await admin.call('POST', '/events', { name: `Test Datathon ${RUN}`, type: 'datathon', startDate: '2027-03-10', endDate: '2027-03-11' });
ok(ev.status === 200 && ev.data.stats.tasksTotal > 30, `event created with ${ev.data.stats.tasksTotal} playbook tasks`);
const E = ev.data.id;
const tasks = (await admin.call('GET', `/tasks?eventId=${E}`)).data;
const byKey = Object.fromEntries(tasks.map((t) => [t.templateKey, t]));
ok(!!byKey.it_data, 'datathon-only task (datasets) included');
ok(!byKey.it_env, 'workshop-only task excluded');
ok(byKey.ds_kit.dependsOn.includes(byKey.ds_identity.id), 'brand kit task depends on identity task');
ok(byKey.md_teaser.blockedBy.length > 0, 'media teaser is blocked at start');
const dueOk = tasks.filter((t) => t.dueDate && t.templateKey !== 'er_report' && t.templateKey !== 'md_recap' && t.templateKey !== 'hr_feedback').every((t) => t.dueDate <= '2027-03-10');
ok(dueOk, 'all pre-event deadlines fall before the event');

// Readiness gates
let det = (await admin.call('GET', `/events/${E}`)).data;
ok(det.readiness.find((r) => r.department === 'media').ready === false, 'Media waits before concept + brand kit');
const noTheme = await admin.call('POST', `/events/${E}/gates/concept`, { done: true });
ok(noTheme.status === 400, 'cannot lock concept without a theme');
await admin.call('PATCH', `/events/${E}`, { theme: 'Open data for health' });
const lock = await admin.call('POST', `/events/${E}/gates/concept`, { done: true });
ok(lock.status === 200 && lock.data.readiness.find((r) => r.department === 'design').ready, 'locking concept unlocks Design');
const memberGate = await member.call('POST', `/events/${E}/gates/brand_kit`, { done: true });
ok(memberGate.status === 403, 'a member cannot publish the brand kit');
const needsEarly = await admin.call('POST', `/events/${E}/gates/needs`, { done: true });
ok(needsEarly.status === 400, 'needs list cannot be approved before funding');

// Dependency unblocking + notifications
await admin.call('PATCH', `/tasks/${byKey.md_teaser.id}`, { assigneeId: media.user.id });
await admin.call('PATCH', `/tasks/${byKey.ds_social.id}`, { assigneeId: design.user.id });
msgs.length = 0;
// ds_social depends on ds_kit and md_brief; finish its blockers first
for (const k of ['ds_identity', 'ds_kit', 'md_plan', 'md_brief']) await admin.call('PATCH', `/tasks/${byKey[k].id}`, { status: 'done' });
await design.call('PATCH', `/tasks/${byKey.ds_social.id}`, { status: 'done' });
await new Promise((r) => setTimeout(r, 300));
const teaser = (await admin.call('GET', `/tasks/${byKey.md_teaser.id}`)).data;
ok(teaser.blockedBy.length === 0, 'teaser no longer blocked after Design delivers');
const unblock = msgs.find((m) => m.type === 'notify' && m.notification.type === 'unblocked' && m.notification.title.includes('teaser'));
ok(!!unblock, 'Media assignee gets a realtime "You can start" notification');
ok(msgs.some((m) => m.type === 'changed' && m.scopes.includes('tasks')), 'clients receive a tasks "changed" signal');

// Cycle detection
const cyc = await admin.call('PUT', `/tasks/${byKey.ds_identity.id}/deps`, { dependsOn: [byKey.md_teaser.id] });
ok(cyc.status === 400, 'dependency loops are refused');

// Media -> Design request and auto-ready
const content = (await media.call('POST', '/content', { eventId: E, title: 'Speaker announcement', type: 'post' })).data;
const req = await media.call('POST', `/content/${content.id}/request-design`, { brief: '1080x1350', dueDate: '2027-02-20' });
ok(req.status === 200 && req.data.task.department === 'design' && req.data.task.kind === 'request', 'Request design creates a Design request task');
ok(req.data.content.status === 'waiting_design', 'content moves to "Waiting on Design"');
msgs.length = 0;
await design.call('PATCH', `/tasks/${req.data.task.id}`, { assigneeId: design.user.id });
await design.call('PATCH', `/tasks/${req.data.task.id}`, { status: 'done' });
await new Promise((r) => setTimeout(r, 300));
const after = (await media.call('GET', `/content?eventId=${E}`)).data.find((c) => c.id === content.id);
ok(after.status === 'ready', 'content becomes Ready when Design completes the request');
ok(msgs.some((m) => m.type === 'notify' && m.notification.type === 'design_delivered'), 'Media is notified that Design delivered');

// Sponsors -> funding gate
const sp = await admin.call('POST', `/events/${E}/sponsors`, { sponsor: { name: `Test Sponsor ${RUN}` }, stage: 'sent' });
ok(sp.status === 200, 'sponsor added to pipeline');
await admin.call('PATCH', `/event-sponsors/${sp.data.id}`, { stage: 'verbal', amount: 300000 });
det = (await admin.call('GET', `/events/${E}`)).data;
ok(det.gates.find((g) => g.id === 'funding').done && det.stats.fundingSecured === 300000, 'verbal yes validates funding (300,000 DZD)');
ok(det.readiness.find((r) => r.department === 'logistics').ready, 'Logistics unlocked by funding');

// Board -> task
const items = (await member.call('POST', `/events/${E}/board/items`, [{ type: 'sticky', x: 0, y: 0, text: 'Kaggle-style leaderboard' }])).data;
const conv = await member.call('POST', `/board/items/${items[0].id}/convert`, { department: 'it', title: 'Kaggle-style leaderboard' });
ok(conv.status === 200 && conv.data.item.taskId === conv.data.task.id, 'sticky converted into an IT task and linked');

// Accounts
const bad = await admin.call('POST', '/users', { email: 'x@gmail.com', name: 'Outsider', role: 'member', department: 'it', password: 'abc12345' });
ok(bad.status === 400, 'non-school email refused');
const notAdmin = await member.call('POST', '/users', { email: `test.${RUN}@ensia.edu.dz`, name: 'New One', role: 'member', department: 'it', password: 'abc12345' });
ok(notAdmin.status === 403, 'only the admin creates accounts');
const created = await admin.call('POST', '/users', { email: `test.${RUN}@ensia.edu.dz`, name: 'New One', role: 'member', department: 'it', password: 'Temp1234x' });
ok(created.status === 200 && created.data.mustChangePassword, 'admin creates account; first-login password change required');

// ---------------------------------------------------------------- club features
const ann = await member.call('POST', '/announcements', { title: 'Hello' });
ok(ann.status === 403, 'members cannot post announcements');
const mgr = await login('rania.mansouri@ensia.edu.dz'); // HR manager
const hrAnn = await mgr.call('POST', '/announcements', { title: `HR meeting ${RUN}`, department: null });
ok(hrAnn.status === 200 && hrAnn.data.department === 'hr', 'a manager announcement goes to their own department only');
const seenByMedia = (await media.call('GET', '/announcements')).data.some((a) => a.id === hrAnn.data.id);
ok(!seenByMedia, 'other departments do not see it');
await mgr.call('DELETE', `/announcements/${hrAnn.data.id}`);

const att = await mgr.call('PUT', `/events/${E}/attendance`, { userId: media.user.id, status: 'present' });
const attBad = await media.call('PUT', `/events/${E}/attendance`, { userId: media.user.id, status: 'present' });
ok(att.status === 200 && attBad.status === 403, 'only HR managers take attendance');
const pts = (await media.call('GET', '/points')).data;
ok(pts.length === 1 && pts[0].userId === media.user.id && pts[0].attended >= 1, 'members only see their own points (attendance counted)');
ok((await admin.call('GET', '/points')).data.length > 5, 'leaders see the whole leaderboard');

const retro = await member.call('POST', `/events/${E}/retro`, { kind: 'action', text: 'Book the night authorization earlier' });
const toPb = await member.call('POST', `/retro/${retro.data.id}/playbook`, { dept: 'logistics', title: 'Night authorization', offsetDays: -40 });
ok(toPb.status === 403, 'only the admin adds to the playbook');
const pbTitle = `Night authorization ${RUN}`;
const datathonBook = (await admin.call('GET', '/playbooks')).data.find((p) => p.defaultTypes.includes('datathon'));
const pb = await admin.call('POST', `/retro/${retro.data.id}/playbook`, { dept: 'logistics', title: pbTitle, offsetDays: -40, playbookId: datathonBook.id });
ok(pb.status === 200, 'retro action added to the club playbook');
const dup = await admin.call('POST', `/events/${E}/duplicate`, { name: `Dup ${RUN}`, startDate: '2028-03-10', endDate: '2028-03-11' });
const dupTasks = (await admin.call('GET', `/tasks?eventId=${dup.data.id}`)).data;
ok(dupTasks.some((t) => t.title === pbTitle), 'the next event gets the new playbook task');
const dupSponsors = (await admin.call('GET', `/events/${dup.data.id}/sponsors`)).data;
ok(dupSponsors.length === 1 && dupSponsors[0].stage === 'prospect', 'duplicated event re-uses sponsors as “To contact”');
await admin.call('DELETE', `/playbook-tasks/${pb.data.id}`);
await admin.call('DELETE', `/events/${dup.data.id}`);

const cal = (await media.call('POST', '/me/calendar')).data.url;
const ics = await fetch(cal.replace(/^https?:\/\/[^/]+/, ORIGIN));
const icsText = await ics.text();
ok(ics.status === 200 && icsText.startsWith('BEGIN:VCALENDAR') && icsText.includes('BEGIN:VEVENT'), 'personal calendar feed works');
ok((await fetch(B + '/calendar/not-a-real-token-1234567890.ics')).status === 404, 'calendar feed refuses unknown tokens');
const work = (await media.call('GET', '/me/work')).data;
ok(Array.isArray(work.waitingOn), 'my work explains what blocked tasks wait on');

// Cleanup test data
await admin.call('DELETE', `/events/${E}`);
await admin.call('DELETE', `/sponsors/${sp.data.sponsorId}`);
await admin.call('PATCH', `/users/${created.data.id}`, { active: false });
ws.close();
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
