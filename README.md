# GDG ENSIA Hub

The event workspace of **Google Developer Groups on Campus — ENSIA**. One place where the six departments
brainstorm, plan and run every event (hackathons, datathons, ideathons, workshops, one-day events) and always
know **what to do, when, and who they are waiting on**.

## What it does

| Area | What the club gets |
| --- | --- |
| **Accounts** | The admin (president) creates every account with an `@ensia.edu.dz` email and a first password. Members must choose their own password at first sign-in. Roles: admin, department manager, member. |
| **Brainstorm board** | A FigJam-style whiteboard per event: stickies, text, shapes, sections, connectors, comment threads, votes, live cursors and presence. Select stickies and **Make task** to send them to a department. |
| **Playbooks** | The task lists an event starts with, one per event type to begin with. Super admins create, duplicate, edit and delete them (departments, deadlines, checklists, **dependencies between departments**) and pick one when creating an event. Editing a playbook never changes existing events. |
| **Milestones (gates)** | Concept & theme locked → Sponsoring file → Funding validated → Brand kit published → Needs approved → Run of show final. Each department page and the event overview show who **can work now** and who is **waiting**, and on what. |
| **Tasks** | Department columns, status board, list and week timeline. Every blocked task says what it waits on ("Waiting on Design: Publish the brand kit"). Cross-department requests, checklists, comments with @mentions, dependency loops refused. |
| **External Relations** | Sponsor pipeline (To contact → File sent → Ongoing → Verbal yes → Confirmed / Declined) with generic or customized sponsoring file, amounts, follow-up dates; a reusable sponsor directory with history across events. |
| **Events & Logistics** | List of needs by category (printables, T-shirts, food, prizes…) against the secured funding; multi-day agenda / run of show with one responsible person per slot. |
| **Design** | The event manifest: logos, colors (click to copy), fonts (live Google Fonts preview), Figma files, templates, uploads — plus a club-wide brand library. Publishing it unlocks Media and HR. |
| **Media** | Content calendar and pipeline for posts, stories, reels and production shoots. **Request design** turns a content item into a Design task; it becomes *Ready* automatically when Design is done. |
| **HR** | Forms, emails, invitations and certificates per audience, with the brand assets they use. |
| **Coordination** | "My work" home page, department queues ("Take it"), Inbox with notifications (assigned, unblocked, requested, funding, milestones), realtime updates everywhere, Ctrl K search. |
| **Role-based interface** | Members get a calm view: one "To do now" list, plain-language "waiting on…" reasons, a simple task screen with three big buttons, only the tabs they need. Managers add workload, queues and milestones; the admin adds accounts and the playbook. |
| **Reminders & digest** | In-app (and email when SMTP is set): 2 days before a deadline, on the day, when late (the manager is told too), and a Monday morning digest. |
| **Announcements** | The admin posts to everyone or one department; a manager posts to their department. Shown on home pages, dismissible. |
| **Retro & club playbook** | After an event: went well / to improve / actions, with votes. Super admins add an action to a playbook so future events get it. |
| **Duplicate event** | Start next year's edition with sponsors to re-contact, the needs list and the agenda. |
| **Day-of view** | Phone-friendly: what is happening now, what's next, who is in charge, your own slots. |
| **Workload, attendance & points** | Managers see open/late tasks per member. HR takes attendance per event and gives bonuses; points = finished tasks + events attended + bonuses. Members only see their own score. |
| **Calendar sync** | Personal private calendar link (deadlines, events, your agenda slots, shoots) for Google Calendar or any calendar app. |
| **Board extras** | Undo / redo (Ctrl Z / Ctrl Shift Z) and "download as image". |
| **Google sign-in** | Optional "Sign in with Google" for school accounts the admin already created. |

The look follows Google's Material 3 / Workspace style with the GDG colors and Google Sans, in light and dark mode.

## Run it

Requires **Node.js 22.13 or newer** (it uses Node's built-in SQLite — no database server to install).

```powershell
npm install
npm run seed:demo   # optional: demo club, two events, all departments
npm run dev         # web app on http://localhost:5173 (API on 4000)
```

Without the demo seed, the first visit asks you to create the admin account.

Demo accounts (after `seed:demo`): `president@ensia.edu.dz`, and the managers
`amine.khelifi`, `yasmine.benali`, `sara.boudiaf`, `rania.mansouri`, `walid.haddad`, `karim.saidi` (all `@ensia.edu.dz`).
The demo password is printed by the seed script. **Do not use demo data in production**: delete the `data/` folder and start empty.

### Production

```powershell
npm run build
npm start           # serves the app, API and WebSocket on PORT (default 4000)
```

Put it behind HTTPS (cookies are `Secure` in production). Data lives in `data/` (SQLite database + uploads): back up that folder.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `4000` | Port in production |
| `API_PORT` | `4000` | API port behind Vite in development |
| `ALLOWED_EMAIL_DOMAIN` | `ensia.edu.dz` | Only this email domain can have accounts |
| `DATA_DIR` | `./data` | Database and uploaded files |
| `DEMO_PASSWORD` | — | Password used by `seed:demo` |
| `APP_URL` | `http://localhost:5173` | Public address, used in email links and calendar links |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | — | Turn on emails (reminders, digest, announcements). Without them everything stays in-app. |
| `INFINITE_AURA` | — | Comma-separated emails shown with infinite (∞) contribution points |
| `GOOGLE_CLIENT_ID` | — | Turns on "Sign in with Google" (OAuth client of type *Web application*, with your site as an authorized JavaScript origin) |

### Checks

```powershell
npm run typecheck
npm run test:flow   # with the dev server running on demo data
```

`test:flow` drives the real API and WebSocket: playbook generation, gates, dependency unblocking with live
notifications, Media → Design requests, sponsor funding, sticky → task, account rules.

### Netlify demo deployment

Netlify is suitable for a temporary public demo, not as the permanent club host:

1. Push this repository to GitHub.
2. In Netlify, choose **Add new project** → **Import an existing project** and select the repository.
3. Netlify reads `netlify.toml` and runs `npm run build`, publishes `dist`, and deploys `netlify/functions/api.ts`.
4. Set these environment variables in **Site configuration → Environment variables**:
   - `DEMO_AUTH_SECRET`: a long random string. This keeps signed demo login cookies valid across function instances.
   - `DEMO_PASSWORD`: optional; defaults to `Demo-ensia-2026`.
5. Deploy the site once. Sign in with `president@ensia.edu.dz` and the configured demo password.

The demo database and uploaded files live in the function's temporary `/tmp` filesystem and reset when the
function restarts or redeploys. Netlify function instances cannot share data, so use it only for demonstrations.
Live WebSocket updates are replaced by 10-second polling in Netlify builds.

## Azure (live deployment)

The hub runs at **https://gdg-ensia-hub.azurewebsites.net** (App Service `gdg-ensia-hub`, resource group `GDG`,
plan `asp-technocraft-live`).

- Redeploy after changes: `powershell -File scripts/deploy-azure.ps1` (needs `az login`).
- Data (database, uploads, 7 daily backups) is in `/home/data` on the app and survives redeploys and restarts.
- Keep it on **one instance**: the database is SQLite. Do not scale out.
- Settings: `NODE_ENV`, `DATA_DIR`, `APP_URL`, `TZ`, `SUPER_ADMINS`; startup command `node server.mjs`;
  Always On and WebSockets enabled.
- `SUPER_ADMINS` (`email|Name|Title|department`, separated by `;`) creates missing super admins with random
  temporary passwords in `/home/data/initial-passwords.txt`, deleted once all have chosen their own.

### Who can change what

Everyone can read the workspace. Super admins can change everything. Each department workspace (sponsors, needs and
agenda, brand kit, content, communications) is edited by its own department; External Relations can also add brand
assets. Tasks are fully managed by their department manager or creator; the assignee updates progress. Rules live
in `shared/permissions.ts` and are checked by `npm run test:rbac` (with the dev server running on demo data).

## How it is built

```
shared/      constants (departments, gates, statuses) and API types used by both sides
server/      Express 5 + node:sqlite + ws
  db.ts          schema & migrations (append-only)
  auth.ts        scrypt passwords, hashed session tokens, login throttling, roles
  playbooks.ts   starting playbooks (new database) and event task generation
  services.ts    tasks with dependencies, unblock notifications, gates, readiness
  realtime.ts    WebSocket hub: "changed" signals, notifications, board cursors/presence
  routes/        auth & members, events, tasks, board, sponsors, resources, inbox/search/uploads
src/         React 19 + TanStack Query + React Router
  features/board/   the whiteboard
  features/…        one folder per department workspace
  pages/            home, inbox, events, departments, members, settings
```

Every query key starts with a scope (`tasks`, `events`, `sponsors`…). When something changes, the server
broadcasts that scope and every open screen refreshes — no manual reload, no polling.

Security notes: passwords are hashed with scrypt, session tokens are stored hashed, the API only accepts JSON
(blocks cross-site form posts), uploads are served with a sandboxing CSP, and only the admin manages accounts.

## Customizing

- **Departments, colors, statuses, gates, which department waits on what:** `shared/constants.ts`
- **The recurring tasks and their deadlines:** the Playbooks page in the app
- **School email domain:** `ALLOWED_EMAIL_DOMAIN`
- **Logo:** `GdgLogo` in `src/components/pickers.tsx` and `public/favicon.svg`
