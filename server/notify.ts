// Notifications ("Inbox") and the activity feed.
import type { DeptId } from '../shared/constants';
import { sql } from './db';
import { toNotification } from './mappers';
import { sendToUser } from './realtime';

export interface NotifyInput {
  type: string;
  title: string;
  body?: string;
  link?: string;
  eventId?: number | null;
}

/** Send a notification to each user (deduplicated), skipping the person who caused it. */
export function notify(userIds: (number | null | undefined)[], n: NotifyInput, actorId?: number) {
  const ids = [...new Set(userIds.filter((u): u is number => !!u && u !== actorId))];
  for (const userId of ids) {
    const id = sql.insert('notifications', {
      user_id: userId,
      type: n.type,
      title: n.title,
      body: n.body ?? '',
      link: n.link ?? '',
      event_id: n.eventId ?? null,
    });
    const row = sql.get('SELECT * FROM notifications WHERE id = ?', id);
    sendToUser(userId, { type: 'notify', notification: toNotification(row) });
    sendToUser(userId, { type: 'changed', scopes: ['notifications'] });
  }
}

export function logActivity(eventId: number | null, userId: number | null | undefined, summary: string, link = '') {
  sql.insert('activity', { event_id: eventId, user_id: userId ?? null, summary, link });
}

/** Department leads: its managers, plus a super admin who also heads it. */
export const managersOf = (dept: DeptId): number[] =>
  sql.all<{ id: number }>(`SELECT id FROM users WHERE active = 1 AND role IN ('manager','admin') AND department = ?`, dept).map((r) => r.id);

export const membersOf = (dept: DeptId): number[] =>
  sql.all<{ id: number }>(`SELECT id FROM users WHERE active = 1 AND department = ?`, dept).map((r) => r.id);

export const admins = (): number[] => sql.all<{ id: number }>(`SELECT id FROM users WHERE active = 1 AND role = 'admin'`).map((r) => r.id);

export const allManagers = (): number[] =>
  sql.all<{ id: number }>(`SELECT id FROM users WHERE active = 1 AND role IN ('admin','manager')`).map((r) => r.id);

export const allActive = (): number[] => sql.all<{ id: number }>(`SELECT id FROM users WHERE active = 1`).map((r) => r.id);

export const userName = (id: number | null | undefined) =>
  id ? (sql.get<{ name: string }>('SELECT name FROM users WHERE id = ?', id)?.name ?? 'Someone') : 'Someone';
