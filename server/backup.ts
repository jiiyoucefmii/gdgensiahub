// A daily copy of the database next to it (kept 7 days).
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, db, today } from './db';

export function backupDatabase() {
  const dir = path.join(DATA_DIR, 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `hub-${today()}.sqlite`);
  if (fs.existsSync(file)) return;
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  for (const old of fs.readdirSync(dir).filter((f) => f.endsWith('.sqlite')).sort().slice(0, -7)) fs.rmSync(path.join(dir, old));
}
