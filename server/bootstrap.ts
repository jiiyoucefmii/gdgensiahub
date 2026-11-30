// First start on a real server: create the super admins listed in SUPER_ADMINS
//   "email|Full name|Title|department;email|Full name|Title|"
// Each gets a random temporary password, written to DATA_DIR/initial-passwords.txt
// (never logged, never in the code). They must replace it at first sign-in.
// Existing accounts are never touched.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DEPT_IDS, type DeptId } from '../shared/constants';
import { hashPassword, isAllowedEmail, pickColor } from './auth';
import { DATA_DIR, sql } from './db';

const FILE = path.join(DATA_DIR, 'initial-passwords.txt');

export function bootstrapSuperAdmins() {
  const spec = process.env.SUPER_ADMINS;
  if (!spec) return;
  for (const entry of spec.split(';').map((s) => s.trim()).filter(Boolean)) {
    const [rawEmail, name, title = '', dept = ''] = entry.split('|').map((s) => s.trim());
    const email = (rawEmail ?? '').toLowerCase();
    if (!isAllowedEmail(email) || !name) {
      console.error('SUPER_ADMINS: skipped an entry with a missing name or a non-school email.');
      continue;
    }
    if (sql.get('SELECT id FROM users WHERE email = ?', email)) continue;
    const password = `Gdg-${crypto.randomBytes(9).toString('base64url')}-${crypto.randomInt(10, 99)}`;
    fs.appendFileSync(FILE, `${email}  ${password}\n`, { mode: 0o600 });
    sql.insert('users', {
      email,
      name,
      password_hash: hashPassword(password),
      role: 'admin',
      department: DEPT_IDS.includes(dept as DeptId) ? dept : null,
      title,
      color: pickColor(email),
      must_change_password: 1,
    });
    console.log('Created a super admin account.');
  }
}

/** Once every super admin has chosen their own password, the temporary ones are deleted. */
export function clearInitialPasswords() {
  if (!sql.get(`SELECT id FROM users WHERE role = 'admin' AND must_change_password = 1`)) fs.rmSync(FILE, { force: true });
}
