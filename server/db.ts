import type { SQLInputValue } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');

export const DATA_DIR = path.resolve(process.env.DATA_DIR ?? 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const DB_FILE = process.env.DB_FILE ?? path.join(DATA_DIR, 'hub.sqlite');
export const db = new DatabaseSync(DB_FILE);
// WAL needs a local disk. On Azure App Service /home is a network share, so use a rollback journal there.
const JOURNAL = process.env.WEBSITE_SITE_NAME ? 'DELETE' : 'WAL';
db.exec(`PRAGMA busy_timeout = 5000; PRAGMA journal_mode = ${JOURNAL}; PRAGMA foreign_keys = ON;`);

const NOW = `(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`;

// Each entry runs once, in order. Never edit a shipped migration: append a new one.
const MIGRATIONS: string[] = [
  `
  CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin','manager','member')),
    department TEXT,
    title TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    must_change_password INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT ${NOW},
    last_seen_at TEXT
  );
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE TABLE events (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    idea TEXT NOT NULL DEFAULT '',
    theme TEXT NOT NULL DEFAULT '',
    venue TEXT NOT NULL DEFAULT '',
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    expected_attendees INTEGER NOT NULL DEFAULT 0,
    funding_goal INTEGER NOT NULL DEFAULT 0,
    sponsoring_file_url TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL DEFAULT '#4285F4',
    concept_locked_at TEXT,
    brand_kit_published_at TEXT,
    needs_approved_at TEXT,
    run_of_show_final_at TEXT,
    archived INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE TABLE tasks (
    id INTEGER PRIMARY KEY,
    event_id INTEGER REFERENCES events(id) ON DELETE CASCADE,
    department TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'todo',
    priority TEXT NOT NULL DEFAULT 'medium',
    assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    due_date TEXT,
    checklist TEXT NOT NULL DEFAULT '[]',
    kind TEXT NOT NULL DEFAULT 'task',
    requested_by_dept TEXT,
    template_key TEXT,
    source_item_id INTEGER,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT ${NOW},
    updated_at TEXT NOT NULL DEFAULT ${NOW},
    completed_at TEXT
  );
  CREATE INDEX tasks_event ON tasks(event_id);
  CREATE INDEX tasks_assignee ON tasks(assignee_id);
  CREATE TABLE task_deps (
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    depends_on INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    PRIMARY KEY (task_id, depends_on),
    CHECK (task_id <> depends_on)
  );
  CREATE TABLE task_comments (
    id INTEGER PRIMARY KEY,
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE TABLE board_items (
    id INTEGER PRIMARY KEY,
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    x REAL NOT NULL DEFAULT 0,
    y REAL NOT NULL DEFAULT 0,
    w REAL NOT NULL DEFAULT 200,
    h REAL NOT NULL DEFAULT 200,
    color TEXT NOT NULL DEFAULT 'yellow',
    text TEXT NOT NULL DEFAULT '',
    shape TEXT NOT NULL DEFAULT '',
    from_id INTEGER,
    to_id INTEGER,
    z INTEGER NOT NULL DEFAULT 0,
    task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
    author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT ${NOW},
    updated_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE INDEX board_items_event ON board_items(event_id);
  CREATE TABLE board_votes (
    item_id INTEGER NOT NULL REFERENCES board_items(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (item_id, user_id)
  );
  CREATE TABLE board_comments (
    id INTEGER PRIMARY KEY,
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    parent_id INTEGER REFERENCES board_comments(id) ON DELETE CASCADE,
    x REAL NOT NULL DEFAULT 0,
    y REAL NOT NULL DEFAULT 0,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    resolved INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE TABLE sponsors (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    industry TEXT NOT NULL DEFAULT '',
    website TEXT NOT NULL DEFAULT '',
    contact_name TEXT NOT NULL DEFAULT '',
    contact_email TEXT NOT NULL DEFAULT '',
    contact_phone TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE TABLE event_sponsors (
    id INTEGER PRIMARY KEY,
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    sponsor_id INTEGER NOT NULL REFERENCES sponsors(id) ON DELETE CASCADE,
    stage TEXT NOT NULL DEFAULT 'prospect',
    tier TEXT NOT NULL DEFAULT '',
    amount INTEGER NOT NULL DEFAULT 0,
    in_kind TEXT NOT NULL DEFAULT '',
    file_mode TEXT NOT NULL DEFAULT 'generic',
    custom_file_url TEXT NOT NULL DEFAULT '',
    owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    last_contact TEXT,
    next_followup TEXT,
    notes TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT ${NOW},
    UNIQUE (event_id, sponsor_id)
  );
  CREATE TABLE needs (
    id INTEGER PRIMARY KEY,
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    category TEXT NOT NULL DEFAULT 'other',
    name TEXT NOT NULL,
    quantity REAL NOT NULL DEFAULT 1,
    unit_cost INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'planned',
    department TEXT NOT NULL DEFAULT 'logistics',
    vendor TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE TABLE assets (
    id INTEGER PRIMARY KEY,
    event_id INTEGER REFERENCES events(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    name TEXT NOT NULL,
    value TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE TABLE content_items (
    id INTEGER PRIMARY KEY,
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    type TEXT NOT NULL DEFAULT 'post',
    title TEXT NOT NULL,
    caption TEXT NOT NULL DEFAULT '',
    platforms TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'idea',
    scheduled_at TEXT,
    location TEXT NOT NULL DEFAULT '',
    crew TEXT NOT NULL DEFAULT '',
    owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    design_task_id INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
    asset_ids TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT ${NOW},
    updated_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE TABLE comms (
    id INTEGER PRIMARY KEY,
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    kind TEXT NOT NULL DEFAULT 'email',
    title TEXT NOT NULL,
    audience TEXT NOT NULL DEFAULT 'Participants',
    link TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft',
    send_date TEXT,
    body TEXT NOT NULL DEFAULT '',
    owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    asset_ids TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT ${NOW},
    updated_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE TABLE agenda_items (
    id INTEGER PRIMARY KEY,
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    day TEXT NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    title TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'session',
    location TEXT NOT NULL DEFAULT '',
    department TEXT,
    owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    notes TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE notifications (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    link TEXT NOT NULL DEFAULT '',
    event_id INTEGER REFERENCES events(id) ON DELETE CASCADE,
    read_at TEXT,
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE INDEX notifications_user ON notifications(user_id, read_at);
  CREATE TABLE activity (
    id INTEGER PRIMARY KEY,
    event_id INTEGER REFERENCES events(id) ON DELETE CASCADE,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    summary TEXT NOT NULL,
    link TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE INDEX activity_event ON activity(event_id, created_at);
  `,
  // 2 — announcements, reminders, retrospectives, club playbook, attendance & points, calendar feed
  `
  ALTER TABLE users ADD COLUMN calendar_token TEXT;
  CREATE TABLE announcements (
    id INTEGER PRIMARY KEY,
    author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    department TEXT,
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE TABLE announcement_dismissals (
    announcement_id INTEGER NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (announcement_id, user_id)
  );
  CREATE TABLE job_log (key TEXT PRIMARY KEY, created_at TEXT NOT NULL DEFAULT ${NOW});
  CREATE TABLE playbook_extra (
    id INTEGER PRIMARY KEY,
    dept TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    offset_days INTEGER NOT NULL DEFAULT -14,
    types TEXT NOT NULL DEFAULT '[]',
    priority TEXT NOT NULL DEFAULT 'medium',
    source TEXT NOT NULL DEFAULT '',
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE TABLE retro_items (
    id INTEGER PRIMARY KEY,
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    text TEXT NOT NULL,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    votes TEXT NOT NULL DEFAULT '[]',
    playbook_id INTEGER REFERENCES playbook_extra(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE TABLE attendance (
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status TEXT NOT NULL,
    marked_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    PRIMARY KEY (event_id, user_id)
  );
  CREATE TABLE point_adjustments (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
    points INTEGER NOT NULL,
    reason TEXT NOT NULL,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  `,
  // 3 — several editable playbooks (the tables from migration 2 are only read once, to import them)
  `
  CREATE TABLE playbooks (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    description TEXT NOT NULL DEFAULT '',
    default_types TEXT NOT NULL DEFAULT '[]',
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE TABLE playbook_tasks (
    id INTEGER PRIMARY KEY,
    playbook_id INTEGER NOT NULL REFERENCES playbooks(id) ON DELETE CASCADE,
    key TEXT NOT NULL DEFAULT '',
    dept TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    offset_days INTEGER NOT NULL DEFAULT -14,
    priority TEXT NOT NULL DEFAULT 'medium',
    checklist TEXT NOT NULL DEFAULT '[]',
    depends_on TEXT NOT NULL DEFAULT '[]'
  );
  CREATE INDEX playbook_tasks_book ON playbook_tasks(playbook_id);
  ALTER TABLE events ADD COLUMN playbook_id INTEGER REFERENCES playbooks(id) ON DELETE SET NULL;
  ALTER TABLE retro_items ADD COLUMN added_task_id INTEGER REFERENCES playbook_tasks(id) ON DELETE SET NULL;
  `,
];

function migrate() {
  db.exec('CREATE TABLE IF NOT EXISTS _migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
  const row = db.prepare('SELECT MAX(version) AS v FROM _migrations').get() as { v: number | null };
  const current = row?.v ?? 0;
  for (let i = current; i < MIGRATIONS.length; i++) {
    tx(() => {
      db.exec(MIGRATIONS[i]);
      db.prepare('INSERT INTO _migrations (version, applied_at) VALUES (?, ?)').run(i + 1, new Date().toISOString());
    });
  }
}

// ---------------------------------------------------------------- helpers
type Params = SQLInputValue[];
const clean = (p: unknown[]): Params =>
  p.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v)) as Params;

export const sql = {
  all<T = any>(query: string, ...params: unknown[]): T[] {
    return db.prepare(query).all(...clean(params)) as T[];
  },
  get<T = any>(query: string, ...params: unknown[]): T | undefined {
    return db.prepare(query).get(...clean(params)) as T | undefined;
  },
  run(query: string, ...params: unknown[]) {
    const r = db.prepare(query).run(...clean(params));
    return { changes: Number(r.changes), id: Number(r.lastInsertRowid) };
  },
  /** INSERT a row from a plain object of column -> value. Returns the new id. */
  insert(table: string, row: Record<string, unknown>): number {
    const cols = Object.keys(row).filter((k) => row[k] !== undefined);
    const q = `INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`;
    return sql.run(q, ...cols.map((c) => row[c])).id;
  },
  /** UPDATE columns present in `patch` (undefined values are skipped). */
  update(table: string, id: number, patch: Record<string, unknown>): number {
    const cols = Object.keys(patch).filter((k) => patch[k] !== undefined);
    if (!cols.length) return 0;
    const q = `UPDATE ${table} SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`;
    return sql.run(q, ...cols.map((c) => patch[c]), id).changes;
  },
};

let depth = 0;
export function tx<T>(fn: () => T): T {
  if (depth > 0) return fn();
  depth++;
  db.exec('BEGIN');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    depth--;
  }
}

export const nowIso = () => new Date().toISOString();
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const parseJson = <T>(s: string | null | undefined, fallback: T): T => {
  try {
    return s ? (JSON.parse(s) as T) : fallback;
  } catch {
    return fallback;
  }
};

migrate();
