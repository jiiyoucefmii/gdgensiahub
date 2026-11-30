// Background jobs: deadline reminders and the Monday digest.
// Each reminder is recorded in job_log so it is sent exactly once,
// even if the server restarts.
import { deptById } from '../shared/constants';
import { backupDatabase } from './backup';
import { sql, today } from './db';
import { layout, sendMail } from './mailer';
import { managersOf, notify } from './notify';
import { taskLink } from './services';

const once = (key: string) => {
  try {
    sql.run('INSERT INTO job_log (key) VALUES (?)', key);
    return true;
  } catch {
    return false;
  }
};
const addDays = (iso: string, n: number) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const ACTIVE = '(t.event_id IS NULL OR t.event_id IN (SELECT id FROM events WHERE archived = 0))';

export function runReminders() {
  const t = today();
  const rows = sql.all(
    `SELECT t.*, u.email, u.name AS user_name, e.name AS event_name,
            (SELECT COUNT(*) FROM task_deps d JOIN tasks x ON x.id = d.depends_on WHERE d.task_id = t.id AND x.status <> 'done') AS blocked
       FROM tasks t JOIN users u ON u.id = t.assignee_id LEFT JOIN events e ON e.id = t.event_id
      WHERE t.status <> 'done' AND u.active = 1 AND t.due_date IS NOT NULL AND t.due_date <= ? AND ${ACTIVE}`,
    addDays(t, 2),
  );
  for (const task of rows) {
    const kind = task.due_date === t ? 'today' : task.due_date > t ? 'soon' : 'late';
    if (!once(`due:${kind}:${task.id}:${task.due_date}`)) continue;
    const title = kind === 'today' ? `Due today: ${task.title}` : kind === 'soon' ? `Due in 2 days: ${task.title}` : `Late: ${task.title}`;
    const why = task.blocked ? `It is still waiting on ${task.blocked} other task(s) — tell your manager if that puts the date at risk.` : '';
    notify([task.assignee_id], { type: 'reminder', title, body: why || task.event_name || '', link: taskLink(task), eventId: task.event_id });
    // A late task also goes to the department manager, once.
    if (kind === 'late')
      notify(managersOf(task.department), {
        type: 'reminder',
        title: `Late in ${deptById(task.department)?.name}: ${task.title}`,
        body: `Assigned to ${task.user_name}, was due ${task.due_date}.`,
        link: taskLink(task),
        eventId: task.event_id,
      }, task.assignee_id);
    void sendMail(task.email, title, layout(title, [task.event_name ? `Event: ${task.event_name}` : '', `Due: ${task.due_date}`, why].filter(Boolean), { label: 'Open the task', link: taskLink(task) }));
  }
}

export function runDigest(now = new Date()) {
  if (now.getDay() !== 1 || now.getHours() < 8) return; // Mondays from 08:00
  const t = today();
  const week = addDays(t, 7);
  for (const u of sql.all('SELECT id, name, email FROM users WHERE active = 1')) {
    if (!once(`digest:${u.id}:${t}`)) continue;
    const tasks = sql.all(`SELECT t.* FROM tasks t WHERE t.assignee_id = ? AND t.status <> 'done' AND t.due_date IS NOT NULL AND t.due_date <= ? AND ${ACTIVE} ORDER BY t.due_date`, u.id, week);
    if (!tasks.length) continue;
    const late = tasks.filter((x) => x.due_date < t).length;
    const title = `Your week: ${tasks.length} task${tasks.length > 1 ? 's' : ''}${late ? `, ${late} late` : ''}`;
    notify([u.id], { type: 'digest', title, body: tasks.slice(0, 3).map((x) => x.title).join(' · '), link: '/' });
    void sendMail(u.email, title, layout(`Good morning ${u.name.split(' ')[0]} — ${title.toLowerCase()}`, tasks.map((x) => `${x.due_date < t ? '⚠️ Late' : x.due_date}: ${x.title}`), { label: 'See my work', link: '/' }));
  }
}

export function startJobs() {
  const tick = () => {
    try {
      runReminders();
      runDigest();
      backupDatabase();
    } catch (e) {
      console.error('Background job failed:', e);
    }
  };
  setTimeout(tick, 5_000);
  setInterval(tick, 10 * 60_000);
}
