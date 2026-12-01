import { useState } from 'react';
import { DEPARTMENTS, deptById, ROLES, type DeptId, type Role } from '../../shared/constants';
import type { User } from '../../shared/types';
import { Avatar, confirmDialog, cssVar, Dialog, Field, Icon, IconButton, InfinityAura, MenuItem, Popover, useAnchor } from '../components/ui';
import { api } from '../lib/api';
import { generatePassword, timeAgo } from '../lib/format';
import { useMe, useMut, usePoints, useUsers } from '../lib/queries';
import { useCurrentUser } from '../lib/session';
import { toast } from '../lib/toast';

export function MembersPage() {
  const me = useCurrentUser();
  const { data: users = [] } = useUsers();
  const { data: points = [] } = usePoints();
  const pts = new Map(points.map((p) => [p.userId, p.total]));
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);
  const [q, setQ] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const isAdmin = me.role === 'admin';
  const visible = users.filter((u) => (showInactive || u.active) && (!q || `${u.name} ${u.email}`.toLowerCase().includes(q.toLowerCase())));
  const groups: { id: DeptId | 'board'; name: string; color: string; icon: string; list: User[] }[] = [
    { id: 'board', name: 'Super admins', color: '#4285F4', icon: 'shield_person', list: visible.filter((u) => u.role === 'admin') },
    ...DEPARTMENTS.map((d) => ({ id: d.id, name: d.name, color: d.color, icon: d.icon, list: visible.filter((u) => u.role !== 'admin' && u.department === d.id) })),
  ];

  return (
    <div className="page">
      <div className="page-head">
        <div className="titles">
          <h1>Members</h1>
          <p className="muted">
            {users.filter((u) => u.active).length} active members.
            {isAdmin ? ' You create every account with the school email and a first password — members choose their own password at first sign-in.' : ' Only super admins can add accounts.'}
          </p>
        </div>
        <input className="input" style={{ width: 240 }} placeholder="Search members" value={q} onChange={(e) => setQ(e.target.value)} />
        {isAdmin && (
          <button className="btn" onClick={() => setAdding(true)}>
            <Icon name="person_add" />
            Add member
          </button>
        )}
      </div>
      {isAdmin && (
        <label className="row small muted" style={{ cursor: 'pointer', marginTop: -12 }}>
          <input type="checkbox" className="check" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
          Show deactivated accounts
        </label>
      )}
      <div className="grid cols-2">
        {groups
          .filter((g) => g.list.length || g.id !== 'board')
          .map((g) => (
            <div key={g.id} className="card">
              <div className="card-title">
                <span className="dept-icon md" style={cssVar('--c', g.color)}>
                  <Icon name={g.icon} />
                </span>
                <h3>{g.name}</h3>
                <span className="small faint">{g.list.length}</span>
              </div>
              {g.list.length === 0 && <p className="small muted">No members yet.</p>}
              {g.list
                .sort((a, b) => (a.role === 'manager' ? 0 : 1) - (b.role === 'manager' ? 0 : 1) || a.name.localeCompare(b.name))
                .map((u) => (
                  <MemberRow key={u.id} u={u} isAdmin={isAdmin} points={pts.get(u.id)} onEdit={() => setEditing(u)} />
                ))}
            </div>
          ))}
      </div>
      {adding && <MemberDialog onClose={() => setAdding(false)} />}
      {editing && <MemberDialog user={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function MemberRow({ u, isAdmin, points, onEdit }: { u: User; isAdmin: boolean; points?: number; onEdit: () => void }) {
  const menu = useAnchor();
  const [resetFor, setResetFor] = useState(false);
  const toggle = useMut(() => api.patch(`/users/${u.id}`, { active: !u.active }), { invalidate: ['users'], success: u.active ? 'Account deactivated' : 'Account reactivated' });
  return (
    <div className="row" style={{ padding: '8px 0', opacity: u.active ? 1 : 0.5 }}>
      <Avatar user={u} size={36} />
      <div className="col grow" style={{ gap: 0, minWidth: 0 }}>
        <span className="row" style={{ gap: 6 }}>
          <span className="ellipsis">{u.name}</span>
          {u.role === 'manager' && (
            <span className="tag" style={cssVar('--c', deptById(u.department)?.color ?? '#5F6368')}>
              Manager
            </span>
          )}
          {u.mustChangePassword && u.active && (
            <span className="tag" title="Has not signed in and changed the temporary password yet">
              Invited
            </span>
          )}
        </span>
        <span className="small faint ellipsis">
          {u.title ? `${u.title} · ` : ''}
          {u.email}
        </span>
      </div>
      {u.infiniteAura && u.active && <InfinityAura size={24} />}
      {points !== undefined && !u.infiniteAura && u.active && (
        <span className="tag" title="Contribution points">
          <Icon name="stars" />
          {points}
        </span>
      )}
      <span className="small faint hide-sm">{u.lastSeenAt ? `Seen ${timeAgo(u.lastSeenAt)}` : 'Never signed in'}</span>
      {isAdmin && <IconButton icon="more_vert" label="Manage" size="sm" onClick={menu.open} />}
      {menu.anchor && (
        <Popover anchor={menu.anchor} onClose={menu.close} align="end" width={230}>
          <MenuItem icon="edit" onClick={() => (menu.close(), onEdit())}>
            Edit role & department
          </MenuItem>
          <MenuItem icon="lock_reset" onClick={() => (menu.close(), setResetFor(true))}>
            Reset password
          </MenuItem>
          <MenuItem
            icon={u.active ? 'person_off' : 'person'}
            danger={u.active}
            onClick={async () => {
              menu.close();
              if (!u.active || (await confirmDialog({ title: `Deactivate ${u.name}?`, body: 'They are signed out and can no longer sign in. Their tasks and history stay.', confirm: 'Deactivate', danger: true })))
                toggle.mutate(undefined);
            }}
          >
            {u.active ? 'Deactivate' : 'Reactivate'}
          </MenuItem>
        </Popover>
      )}
      {resetFor && <ResetPasswordDialog u={u} onClose={() => setResetFor(false)} />}
    </div>
  );
}

function PasswordField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <Field label="First password" hint="Share it privately with the member. They must change it at first sign-in.">
      <div className="row">
        <input className="input mono grow" value={value} onChange={(e) => onChange(e.target.value)} />
        <IconButton icon="autorenew" label="Generate" onClick={() => onChange(generatePassword())} />
        <IconButton
          icon="content_copy"
          label="Copy"
          onClick={() => {
            navigator.clipboard?.writeText(value);
            toast('Password copied');
          }}
        />
      </div>
    </Field>
  );
}

function MemberDialog({ user, onClose }: { user?: User; onClose: () => void }) {
  const domain = useMe().data?.domain ?? 'ensia.edu.dz';
  const [f, setF] = useState({
    name: user?.name ?? '',
    email: user?.email.split('@')[0] ?? '',
    role: (user?.role ?? 'member') as Role,
    department: (user?.department ?? 'design') as DeptId | null,
    title: user?.title ?? '',
    password: generatePassword(),
  });
  const save = useMut(
    () =>
      user
        ? api.patch(`/users/${user.id}`, { name: f.name, role: f.role, department: f.role === 'admin' ? f.department : f.department, title: f.title })
        : api.post('/users', { ...f, email: f.email.includes('@') ? f.email : `${f.email}@${domain}` }),
    { invalidate: ['users'], success: user ? 'Member updated' : `Account created for ${f.name}`, onSuccess: onClose },
  );
  return (
    <Dialog
      title={user ? `Edit ${user.name}` : 'Add a member'}
      icon={user ? 'manage_accounts' : 'person_add'}
      onClose={onClose}
      onSubmit={() => save.mutate(undefined)}
      actions={
        <>
          <button type="button" className="btn text" onClick={onClose}>
            Cancel
          </button>
          <button className="btn" disabled={!f.name.trim() || (!user && !f.email.trim()) || save.isPending}>
            {user ? 'Save' : 'Create account'}
          </button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Full name">
          <input className="input" autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label="Title (optional)">
          <input className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Head of Design" />
        </Field>
      </div>
      {!user && (
        <Field label="School email">
          <div className="row" style={{ gap: 0 }}>
            <input className="input" style={{ borderTopRightRadius: 0, borderBottomRightRadius: 0 }} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value.replace(/@.*/, '') })} placeholder="firstname.lastname" />
            <span className="input" style={{ width: 'auto', display: 'flex', alignItems: 'center', background: 'var(--surface-1)', borderLeft: 'none', borderTopLeftRadius: 0, borderBottomLeftRadius: 0, whiteSpace: 'nowrap', color: 'var(--text-2)' }}>
              @{domain}
            </span>
          </div>
        </Field>
      )}
      <div className="field">
        <span className="field-label">Role</span>
        <div className="col" style={{ gap: 6 }}>
          {ROLES.map((r) => (
            <label key={r.id} className={`card tight row ${f.role === r.id ? '' : 'flat'}`} style={{ cursor: 'pointer', borderColor: f.role === r.id ? 'var(--primary)' : undefined }}>
              <input type="radio" name="role" checked={f.role === r.id} onChange={() => setF({ ...f, role: r.id })} className="check" />
              <span className="col" style={{ gap: 0 }}>
                <span className="strong">{r.label}</span>
                <span className="small muted">{r.description}</span>
              </span>
            </label>
          ))}
        </div>
      </div>
      <Field label={f.role === 'admin' ? 'Department (optional)' : 'Department'}>
        <select className="select" value={f.department ?? ''} onChange={(e) => setF({ ...f, department: (e.target.value || null) as DeptId | null })}>
          {f.role === 'admin' && <option value="">None</option>}
          {DEPARTMENTS.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </Field>
      {!user && <PasswordField value={f.password} onChange={(password) => setF({ ...f, password })} />}
    </Dialog>
  );
}

function ResetPasswordDialog({ u, onClose }: { u: User; onClose: () => void }) {
  const [password, setPassword] = useState(generatePassword());
  const reset = useMut(() => api.post(`/users/${u.id}/password`, { password }), { success: `New password set for ${u.name}`, invalidate: ['users'], onSuccess: onClose });
  return (
    <Dialog
      title={`Reset ${u.name}'s password`}
      icon="lock_reset"
      onClose={onClose}
      onSubmit={() => reset.mutate(undefined)}
      actions={
        <>
          <button type="button" className="btn text" onClick={onClose}>
            Cancel
          </button>
          <button className="btn">Reset password</button>
        </>
      }
    >
      <p className="muted small">They will be signed out everywhere and asked to choose a new password at their next sign-in.</p>
      <PasswordField value={password} onChange={setPassword} />
    </Dialog>
  );
}
