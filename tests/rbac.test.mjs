// Role-based access: every role tries what it may and may not do.
// Needs a server on demo data (BASE, default http://localhost:5173).
const B = (process.env.BASE ?? 'http://localhost:5173') + '/api';
const PW = 'Demo-ensia-2026';
const RUN = Date.now().toString(36);
let failures = 0;
let passed = 0;
const expect = (res, status, msg) => {
  const good = res.status === status;
  good ? passed++ : failures++;
  console.log(`${good ? 'PASS' : 'FAIL'}  ${msg}${good ? '' : ` (got ${res.status}: ${JSON.stringify(res.data)?.slice(0, 120)})`}`);
  return res;
};

function client(cookie = '') {
  return async (method, url, body) => {
    const r = await fetch(B + url, { method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, data: await r.json().catch(() => null), cookie: r.headers.get('set-cookie')?.split(';')[0] };
  };
}
async function login(handle, password = PW) {
  const res = await client()('POST', '/auth/login', { email: `${handle}@ensia.edu.dz`, password });
  if (res.status !== 200) throw new Error(`login ${handle}: ${res.status}`);
  const call = client(res.cookie);
  call.user = res.data.user;
  return call;
}

const anon = client();
for (const url of ['/events', '/tasks', '/users', '/sponsors', '/needs', '/notifications', '/points', '/search?q=ai', '/events/1/board'])
  expect(await anon('GET', url), 401, `signed out cannot read ${url}`);

const admin = await login('president');
const mgr = {
  ext: await login('amine.khelifi'),
  design: await login('yasmine.benali'),
  media: await login('sara.boudiaf'),
  hr: await login('rania.mansouri'),
  logistics: await login('walid.haddad'),
  it: await login('karim.saidi'),
};
const mem = {
  ext: await login('lina.cherif'),
  design: await login('nour.bensalem'),
  media: await login('adam.belkacem'),
  hr: await login('imene.rahmani'),
  logistics: await login('meriem.zerrouki'),
  it: await login('yacine.touati'),
};

const ev = expect(await admin('POST', '/events', { name: `RBAC ${RUN}`, type: 'hackathon', startDate: '2027-04-10', endDate: '2027-04-11' }), 200, 'super admin creates events').data;
const E = ev.id;

// accounts: super admins only
const account = { email: `rbac.${RUN}@ensia.edu.dz`, name: 'Rbac Person', role: 'member', department: 'it', password: 'Temp1234x' };
for (const who of [mgr.hr, mem.hr]) expect(await who('POST', '/users', account), 403, `${who.user.role} cannot create accounts`);
const created = expect(await admin('POST', '/users', account), 200, 'super admin creates an account with a password').data;
const temp = await login(`rbac.${RUN}`, 'Temp1234x');
expect(await temp('GET', '/events'), 403, 'temporary password cannot use the app');
expect(await temp('POST', '/users', account), 403, 'temporary password cannot create accounts');
expect(await temp('POST', '/auth/password', { currentPassword: 'Temp1234x', newPassword: 'Mine12345x' }), 200, 'new member chooses own password');
expect(await temp('GET', '/events'), 200, 'then the app opens');
for (const who of [mgr.hr, mem.hr]) {
  expect(await who('POST', `/users/${created.id}/password`, { password: 'Hack12345' }), 403, `${who.user.role} cannot reset passwords`);
  expect(await who('PATCH', `/users/${created.id}`, { role: 'admin' }), 403, `${who.user.role} cannot change roles`);
  expect(await who('PATCH', `/users/${who.user.id}`, { role: 'admin' }), 403, `${who.user.role} cannot promote themselves`);
}
expect(await admin('PATCH', `/users/${created.id}`, { role: 'admin' }), 200, 'super admin promotes to super admin');
const second = await login(`rbac.${RUN}`, 'Mine12345x');
expect(await second('POST', `/users/${mem.it.user.id}/password`, { password: PW }), 200, 'the second super admin resets passwords');
mem.it = await login('yacine.touati');
expect(await mem.it('POST', '/auth/password', { currentPassword: PW, newPassword: 'Changed123x' }), 200, 'reset password forces a change');
expect(await mem.it('POST', '/auth/password', { currentPassword: 'Changed123x', newPassword: PW }), 200, 'member restores password');
expect(await admin('PATCH', `/users/${created.id}`, { active: false }), 200, 'super admin deactivates');
expect(await second('GET', '/events'), 401, 'deactivated account is signed out');
expect(await admin('PATCH', `/users/${admin.user.id}`, { role: 'member', department: 'it' }), 400, 'last super admin cannot be demoted');
expect(await admin('PATCH', `/users/${mem.it.user.id}`, { department: null }), 400, 'a member must keep a department');

// events
expect(await mem.media('POST', '/events', { name: 'Nope', type: 'workshop', startDate: '2027-05-01', endDate: '2027-05-01' }), 403, 'member cannot create events');
expect(await mem.media('PATCH', `/events/${E}`, { name: 'Hijack' }), 403, 'member cannot edit the event');
expect(await mem.ext('PATCH', `/events/${E}`, { sponsoringFileUrl: 'https://example.com/f' }), 200, 'External Relations adds the sponsoring file');
expect(await mem.ext('PATCH', `/events/${E}`, { sponsoringFileUrl: 'https://example.com/f', name: 'Hijack' }), 403, 'but cannot slip in other changes');
expect(await mgr.media('PATCH', `/events/${E}`, { theme: 'Health' }), 200, 'a manager edits the event');
expect(await mgr.media('DELETE', `/events/${E}`), 403, 'manager cannot delete events');
expect(await mgr.media('POST', `/events/${E}/gates/brand_kit`, { done: true }), 403, 'manager cannot validate another department milestone');
expect(await mgr.design('POST', `/events/${E}/gates/brand_kit`, { done: true }), 200, 'Design manager publishes the brand kit');

// department workspaces
const samples = {
  needs: ['logistics', { eventId: E, name: 'Badges' }],
  agenda: ['logistics', { eventId: E, day: '2027-04-10', startTime: '09:00', endTime: '10:00', title: 'Opening' }],
  assets: ['design', { eventId: E, kind: 'color', name: 'Blue', value: '#4285F4' }],
  content: ['media', { eventId: E, title: 'Teaser' }],
  comms: ['hr', { eventId: E, title: 'Form' }],
};
for (const [path, [owner, body]] of Object.entries(samples)) {
  const outsider = owner === 'it' ? mem.hr : mem.it;
  const otherMgr = owner === 'it' ? mgr.hr : mgr.it;
  expect(await outsider('POST', `/${path}`, body), 403, `outsider cannot add ${path}`);
  expect(await otherMgr('POST', `/${path}`, body), 403, `another manager cannot add ${path}`);
  const item = expect(await mem[owner]('POST', `/${path}`, body), 200, `${owner} member adds ${path}`).data;
  expect(await outsider('PATCH', `/${path}/${item.id}`, {}), 403, `outsider cannot edit ${path}`);
  expect(await outsider('DELETE', `/${path}/${item.id}`), 403, `outsider cannot delete ${path}`);
  expect(await outsider('GET', `/${path}?eventId=${E}`), 200, `everyone can read ${path}`);
  expect(await admin('DELETE', `/${path}/${item.id}`), 200, `super admin deletes ${path}`);
}
expect(await mem.media('POST', `/events/${E}/sponsors`, { sponsor: { name: `S ${RUN}` } }), 403, 'outsider cannot add sponsors');
expect(await mem.media('POST', '/sponsors', { name: `S ${RUN}` }), 403, 'outsider cannot edit the directory');
const sp = expect(await mem.ext('POST', `/events/${E}/sponsors`, { sponsor: { name: `S ${RUN}` } }), 200, 'External Relations adds sponsors').data;
expect(await mem.media('PATCH', `/event-sponsors/${sp.id}`, { amount: 5 }), 403, 'outsider cannot change amounts');
expect(await mem.media('DELETE', `/event-sponsors/${sp.id}`), 403, 'outsider cannot remove sponsors');
expect(await mem.ext('DELETE', `/sponsors/${sp.sponsorId}`), 403, 'only the ER manager removes directory entries');
expect(await mgr.ext('DELETE', `/sponsors/${sp.sponsorId}`), 200, 'ER manager removes it');

// tasks
const tasks = (await admin('GET', `/tasks?eventId=${E}`)).data;
const design = tasks.find((t) => t.templateKey === 'ds_identity');
const other = tasks.find((t) => t.templateKey === 'md_plan');
expect(await mgr.media('PATCH', `/tasks/${design.id}`, { assigneeId: mem.media.user.id }), 403, 'manager cannot reassign another department task');
expect(await mgr.design('PATCH', `/tasks/${design.id}`, { assigneeId: mem.design.user.id, priority: 'urgent' }), 200, 'department manager assigns it');
expect(await mem.design('PATCH', `/tasks/${design.id}`, { status: 'in_progress' }), 200, 'assignee updates progress');
expect(await mem.design('PATCH', `/tasks/${design.id}`, { dueDate: '2027-04-01' }), 403, 'assignee cannot move the deadline');
expect(await mem.design('DELETE', `/tasks/${design.id}`), 403, 'assignee cannot delete it');
expect(await mem.design('PUT', `/tasks/${design.id}/deps`, { dependsOn: [] }), 403, 'assignee cannot change dependencies');
expect(await mem.media('PATCH', `/tasks/${design.id}`, { status: 'done' }), 403, 'outsider cannot complete it');
expect(await mem.media('POST', `/tasks/${design.id}/comments`, { body: 'hi' }), 200, 'anyone can comment');
expect(await mem.design('PATCH', `/tasks/${other.id}`, { assigneeId: mem.design.user.id }), 403, 'cannot take another department task');
expect(await mem.media('PATCH', `/tasks/${other.id}`, { assigneeId: mem.media.user.id }), 200, 'takes an own-department task');
expect(await mem.media('POST', '/tasks', { eventId: E, department: 'design', title: 'Need a poster', assigneeId: mem.design.user.id }), 403, 'member cannot assign others');
const own = expect(await mem.media('POST', '/tasks', { eventId: E, department: 'design', title: 'Need a poster' }), 200, 'member can send a request').data;
expect(await mem.media('DELETE', `/tasks/${own.id}`), 200, 'and delete what they created');

// club features
expect(await mem.hr('POST', '/announcements', { title: 'x y' }), 403, 'member cannot announce');
expect(await mem.hr('PUT', `/events/${E}/attendance`, { userId: mem.it.user.id, status: 'present' }), 403, 'HR member cannot take attendance');
expect(await mgr.it('POST', '/points', { userId: mem.it.user.id, points: 5, reason: 'nope' }), 403, 'only HR manager gives points');
expect(await mem.hr('GET', '/points/adjustments'), 403, 'member cannot see bonus history');
// playbooks: read by all, changed by super admins
const books = expect(await mem.it('GET', '/playbooks'), 200, 'members can read playbooks').data;
const base = books[0];
for (const who of [mgr.logistics, mem.it]) {
  expect(await who('POST', '/playbooks', { name: `X ${RUN}` }), 403, `${who.user.role} cannot create playbooks`);
  expect(await who('PATCH', `/playbooks/${base.id}`, { name: 'Hijack' }), 403, `${who.user.role} cannot rename playbooks`);
  expect(await who('DELETE', `/playbooks/${base.id}`), 403, `${who.user.role} cannot delete playbooks`);
  expect(await who('POST', `/playbooks/${base.id}/tasks`, { dept: 'it', title: 'x y' }), 403, `${who.user.role} cannot add playbook tasks`);
  expect(await who('PATCH', `/playbook-tasks/${base.tasks[0].id}`, { title: 'Hijack' }), 403, `${who.user.role} cannot edit playbook tasks`);
  expect(await who('DELETE', `/playbook-tasks/${base.tasks[0].id}`), 403, `${who.user.role} cannot delete playbook tasks`);
}
expect(await mem.hr('POST', `/events/${E}/duplicate`, { name: 'Copy', startDate: '2028-01-01', endDate: '2028-01-01' }), 403, 'member cannot duplicate events');

await admin('DELETE', `/events/${E}`);
console.log(`\n${passed} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
