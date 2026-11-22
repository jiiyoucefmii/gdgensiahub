import { useNavigate } from 'react-router-dom';
import { Empty, Icon, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { timeAgo } from '../lib/format';
import { useMut, useNotifications } from '../lib/queries';

const ICONS: Record<string, { icon: string; color: string }> = {
  assigned: { icon: 'assignment_ind', color: '#1A73E8' },
  unblocked: { icon: 'lock_open', color: '#188038' },
  progress: { icon: 'trending_up', color: '#5F6368' },
  comment: { icon: 'chat', color: '#A142F4' },
  request: { icon: 'call_received', color: '#E37400' },
  gate: { icon: 'flag', color: '#188038' },
  funding: { icon: 'payments', color: '#34A853' },
  event_created: { icon: 'celebration', color: '#EA4335' },
  design_delivered: { icon: 'palette', color: '#EA4335' },
};

export function InboxPage() {
  const navigate = useNavigate();
  const { data, isLoading } = useNotifications();
  const read = useMut((ids?: number[]) => api.post('/notifications/read', ids ? { ids } : {}), { invalidate: ['notifications'] });
  const items = data?.items ?? [];

  return (
    <div className="page" style={{ maxWidth: 880 }}>
      <div className="page-head">
        <div className="titles">
          <h1>Inbox</h1>
          <p className="muted">Assignments, unblocked tasks, requests from other departments and milestones.</p>
        </div>
        <button className="btn outlined" disabled={!data?.unread} onClick={() => read.mutate(undefined)}>
          <Icon name="done_all" />
          Mark all as read
        </button>
      </div>
      {isLoading && <Spinner center />}
      {!isLoading && items.length === 0 && <Empty icon="inbox" title="You're all caught up" body="Notifications about your tasks and your department show up here." />}
      <div className="col" style={{ gap: 2 }}>
        {items.map((n) => {
          const meta = ICONS[n.type] ?? { icon: 'notifications', color: '#5F6368' };
          const unread = !n.readAt;
          return (
            <div
              key={n.id}
              className="list-row"
              style={{ alignItems: 'flex-start', background: unread ? 'color-mix(in srgb, var(--primary-container) 45%, transparent)' : undefined }}
              onClick={() => {
                if (unread) read.mutate([n.id]);
                if (n.link) navigate(n.link);
              }}
            >
              <span className="dept-icon md" style={{ ['--c' as string]: meta.color }}>
                <Icon name={meta.icon} />
              </span>
              <div className="col grow" style={{ gap: 2, minWidth: 0 }}>
                <span className={unread ? 'strong' : ''}>{n.title}</span>
                {n.body && <span className="small muted">{n.body}</span>}
              </div>
              <span className="small faint" style={{ whiteSpace: 'nowrap' }}>
                {timeAgo(n.createdAt)}
              </span>
              {unread && <span className="dot-c" style={{ ['--c' as string]: 'var(--primary)', marginTop: 6 }} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}
