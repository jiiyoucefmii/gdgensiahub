import { useState } from 'react';
import { DEPARTMENTS, deptById, type DeptId } from '../../../shared/constants';
import { Avatar, cssVar, Dialog, Field, Icon, IconButton } from '../../components/ui';
import { api } from '../../lib/api';
import { timeAgo } from '../../lib/format';
import { useAnnouncements, useMut, useUserMap } from '../../lib/queries';
import { useCurrentUser } from '../../lib/session';

/** Announcements from the president or a department manager. Dismiss once read. */
export function Announcements() {
  const me = useCurrentUser();
  const users = useUserMap();
  const { data = [] } = useAnnouncements();
  const dismiss = useMut((id: number) => api.post(`/announcements/${id}/dismiss`), { invalidate: ['announcements'] });
  const remove = useMut((id: number) => api.del(`/announcements/${id}`), { invalidate: ['announcements'], success: 'Announcement deleted' });
  if (!data.length) return null;
  return (
    <div className="col" style={{ gap: 8 }}>
      {data.map((a) => {
        const author = a.authorId ? users.get(a.authorId) : null;
        const dept = deptById(a.department);
        return (
          <div key={a.id} className="card announcement" style={cssVar('--c', dept?.color ?? '#4285F4')}>
            <div className="row" style={{ alignItems: 'flex-start', gap: 12 }}>
              <Icon name="campaign" fill size={24} style={{ color: dept?.color ?? 'var(--g-blue)', marginTop: 2 }} />
              <div className="col grow" style={{ gap: 4, minWidth: 0 }}>
                <strong style={{ fontFamily: 'var(--font-display)', fontSize: 16 }}>{a.title}</strong>
                {a.body && <p style={{ whiteSpace: 'pre-wrap' }}>{a.body}</p>}
                <span className="row small faint" style={{ gap: 6 }}>
                  <Avatar user={author} size={18} />
                  {author?.name ?? 'Club'} · {dept ? `to ${dept.name}` : 'to everyone'} · {timeAgo(a.createdAt)}
                </span>
              </div>
              {(a.authorId === me.id || me.role === 'admin') && <IconButton icon="delete" label="Delete for everyone" size="sm" onClick={() => remove.mutate(a.id)} />}
              <IconButton icon="close" label="Dismiss" size="sm" onClick={() => dismiss.mutate(a.id)} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function AnnounceDialog({ onClose }: { onClose: () => void }) {
  const me = useCurrentUser();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [department, setDepartment] = useState<DeptId | null>(me.role === 'admin' ? null : me.department);
  const post = useMut(() => api.post('/announcements', { title, body, department }), {
    invalidate: ['announcements'],
    success: 'Announcement sent',
    onSuccess: onClose,
  });
  return (
    <Dialog
      title="New announcement"
      icon="campaign"
      onClose={onClose}
      onSubmit={() => title.trim().length >= 2 && post.mutate(undefined)}
      actions={
        <>
          <button type="button" className="btn text" onClick={onClose}>
            Cancel
          </button>
          <button className="btn" disabled={title.trim().length < 2 || post.isPending}>
            <Icon name="send" />
            Send
          </button>
        </>
      }
    >
      <Field label="Headline">
        <input className="input" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="General meeting on Thursday at 14:00, amphi B" />
      </Field>
      <Field label="Message (optional)">
        <textarea className="textarea" value={body} onChange={(e) => setBody(e.target.value)} />
      </Field>
      {me.role === 'admin' ? (
        <Field label="Who should see it">
          <select className="select" value={department ?? ''} onChange={(e) => setDepartment((e.target.value || null) as DeptId | null)}>
            <option value="">Everyone in the club</option>
            {DEPARTMENTS.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} only
              </option>
            ))}
          </select>
        </Field>
      ) : (
        <p className="small muted">Sent to the {deptById(me.department)?.name} team. It appears on their home page and in their inbox.</p>
      )}
    </Dialog>
  );
}
