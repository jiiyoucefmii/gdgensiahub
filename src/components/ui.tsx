import { cloneElement, isValidElement, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { deptById, PRIORITIES, TASK_STATUSES, type DeptId, type Priority, type TaskStatus } from '../../shared/constants';
import type { User } from '../../shared/types';
import { dueLabel, initials } from '../lib/format';

export const cssVar = (name: string, value: string) => ({ [name]: value }) as CSSProperties;

export function Icon({ name, fill, size, className = '', style }: { name: string; fill?: boolean; size?: number; className?: string; style?: CSSProperties }) {
  return (
    <span className={`ms ${fill ? 'fill' : ''} ${className}`} style={{ ...(size ? { fontSize: size } : {}), ...style }} aria-hidden>
      {name}
    </span>
  );
}

export function IconButton({
  icon,
  label,
  onClick,
  size = '',
  active,
  fill,
  disabled,
  badge,
  className = '',
}: {
  icon: string;
  label: string;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  size?: '' | 'sm' | 'xs';
  active?: boolean;
  fill?: boolean;
  disabled?: boolean;
  badge?: number;
  className?: string;
}) {
  return (
    <button type="button" className={`icon-btn ${size} ${active ? 'active' : ''} ${className}`} onClick={onClick} title={label} aria-label={label} disabled={disabled}>
      <Icon name={icon} fill={fill || active} />
      {badge ? <span className="dot">{badge > 99 ? '99+' : badge}</span> : null}
    </button>
  );
}

// ---------------------------------------------------------------- people
export function Avatar({ user, size = 32, title }: { user?: Pick<User, 'name' | 'color'> | null; size?: number; title?: string }) {
  if (!user)
    return (
      <span className="avatar unassigned" style={cssVar('--size', `${size}px`)} title={title ?? 'Unassigned'}>
        <Icon name="person" size={size * 0.55} />
      </span>
    );
  return (
    <span className="avatar" style={{ ...cssVar('--size', `${size}px`), background: user.color }} title={title ?? user.name}>
      {initials(user.name)}
    </span>
  );
}

export function AvatarStack({ users, max = 4, size = 28 }: { users: User[]; max?: number; size?: number }) {
  return (
    <span className="avatar-stack">
      {users.slice(0, max).map((u) => (
        <Avatar key={u.id} user={u} size={size} />
      ))}
      {users.length > max && (
        <span className="avatar" style={{ ...cssVar('--size', `${size}px`), background: 'var(--surface-3)', color: 'var(--text-2)' }}>
          +{users.length - max}
        </span>
      )}
    </span>
  );
}

// ---------------------------------------------------------------- departments & status
export function DeptIcon({ dept, size = '' }: { dept: DeptId | string | null | undefined; size?: '' | 'md' | 'lg' }) {
  const d = deptById(dept);
  if (!d) return null;
  return (
    <span className={`dept-icon ${size}`} style={cssVar('--c', d.color)} title={d.name}>
      <Icon name={d.icon} />
    </span>
  );
}

export function DeptTag({ dept, short }: { dept: DeptId | string | null | undefined; short?: boolean }) {
  const d = deptById(dept);
  if (!d) return null;
  return (
    <span className="tag" style={cssVar('--c', d.color)} title={d.name}>
      <Icon name={d.icon} />
      {short ? d.short : d.name}
    </span>
  );
}

export function StatusTag({ status }: { status: TaskStatus }) {
  const s = TASK_STATUSES.find((x) => x.id === status)!;
  return (
    <span className="tag" style={cssVar('--c', s.color)}>
      <Icon name={s.icon} />
      {s.label}
    </span>
  );
}

export function PriorityTag({ priority, hideMedium }: { priority: Priority; hideMedium?: boolean }) {
  if (hideMedium && (priority === 'medium' || priority === 'low')) return null;
  const p = PRIORITIES.find((x) => x.id === priority)!;
  return (
    <span className="tag" style={cssVar('--c', p.color)}>
      <Icon name={priority === 'urgent' ? 'priority_high' : 'flag'} fill />
      {p.label}
    </span>
  );
}

export function Due({ date, done }: { date: string | null; done?: boolean }) {
  const d = dueLabel(date, done);
  if (!date) return null;
  return (
    <span className={`due ${d.tone}`} title={date}>
      <Icon name={d.tone === 'late' ? 'event_busy' : 'event'} />
      {d.text}
    </span>
  );
}

export function Progress({ value, color, thick }: { value: number; color?: string; thick?: boolean }) {
  return (
    <div className={`progress ${thick ? 'thick' : ''}`} style={color ? cssVar('--c', color) : undefined}>
      <span style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

export function Ring({ value, color, label }: { value: number; color?: string; label?: string }) {
  return (
    <div className="ring" style={{ ...cssVar('--p', String(value)), ...(color ? cssVar('--c', color) : {}) }}>
      <span>{label ?? `${value}%`}</span>
    </div>
  );
}

export function Empty({ icon, title, body, action }: { icon: string; title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <Icon name={icon} />
      <h3>{title}</h3>
      {body && <p className="muted" style={{ maxWidth: 440 }}>{body}</p>}
      {action && <div style={{ marginTop: 8 }}>{action}</div>}
    </div>
  );
}

export function Spinner({ center }: { center?: boolean }) {
  const s = <div className="spinner" role="status" aria-label="Loading" />;
  return center ? <div style={{ display: 'grid', placeItems: 'center', padding: 48 }}>{s}</div> : s;
}

// ---------------------------------------------------------------- forms
export function Field({ label, hint, error, children, className = '' }: { label: ReactNode; hint?: ReactNode; error?: string | null; children: ReactNode; className?: string }) {
  // Link the label to a direct input/select/textarea child for screen readers and click-to-focus.
  const id = useId();
  const isControl = isValidElement(children) && typeof children.type === 'string' && ['input', 'select', 'textarea'].includes(children.type);
  const control = isControl ? cloneElement(children as React.ReactElement<{ id?: string }>, { id: (children.props as { id?: string }).id ?? id }) : children;
  return (
    <div className={`field ${className}`}>
      {isControl ? <label htmlFor={(children.props as { id?: string }).id ?? id}>{label}</label> : <span className="field-label">{label}</span>}
      {control}
      {error ? <span className="error-text">{error}</span> : hint ? <span className="hint">{hint}</span> : null}
    </div>
  );
}

// ---------------------------------------------------------------- overlays
function useEscape(onClose: () => void) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
}

export function Dialog({
  title,
  icon,
  onClose,
  children,
  actions,
  size = '',
  onSubmit,
}: {
  title: ReactNode;
  icon?: string;
  onClose: () => void;
  children: ReactNode;
  actions?: ReactNode;
  size?: '' | 'wide' | 'narrow';
  onSubmit?: () => void;
}) {
  useEscape(onClose);
  const body = (
    <>
      <div className="dialog-head">
        {icon && <Icon name={icon} size={24} style={{ color: 'var(--primary)', marginTop: 2 }} />}
        <h2>{title}</h2>
        <IconButton icon="close" label="Close" size="sm" onClick={onClose} />
      </div>
      <div className="dialog-body">{children}</div>
      {actions && <div className="dialog-actions">{actions}</div>}
    </>
  );
  return createPortal(
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      {onSubmit ? (
        <form
          className={`dialog ${size}`}
          role="dialog"
          aria-modal
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
        >
          {body}
        </form>
      ) : (
        <div className={`dialog ${size}`} role="dialog" aria-modal>
          {body}
        </div>
      )}
    </div>,
    document.body,
  );
}

export function Sheet({ onClose, children, actions }: { onClose: () => void; children: ReactNode; actions?: ReactNode }) {
  useEscape(onClose);
  return createPortal(
    <>
      <div className="sheet-scrim" onMouseDown={onClose} />
      <aside className="sheet" role="dialog" aria-modal>
        <div className="sheet-head">
          <div className="grow row">{actions}</div>
          <IconButton icon="close" label="Close" onClick={onClose} />
        </div>
        <div className="sheet-body">{children}</div>
      </aside>
    </>,
    document.body,
  );
}

/** Floating menu anchored to an element. */
export function Popover({ anchor, onClose, children, width, align = 'start' }: { anchor: HTMLElement | null; onClose: () => void; children: ReactNode; width?: number; align?: 'start' | 'end' }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  useEscape(onClose);
  useLayoutEffect(() => {
    if (!anchor || !ref.current) return;
    const r = anchor.getBoundingClientRect();
    const m = ref.current.getBoundingClientRect();
    let left = align === 'end' ? r.right - m.width : r.left;
    left = Math.max(8, Math.min(left, window.innerWidth - m.width - 8));
    let top = r.bottom + 4;
    if (top + m.height > window.innerHeight - 8) top = Math.max(8, r.top - m.height - 4);
    setPos({ top, left });
  }, [anchor, align]);
  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (ref.current?.contains(e.target as Node) || anchor?.contains(e.target as Node)) return;
      onClose();
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [anchor, onClose]);
  if (!anchor) return null;
  return createPortal(
    <div ref={ref} className="popover" style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, width }} role="menu">
      {children}
    </div>,
    document.body,
  );
}

export function MenuItem({ icon, children, onClick, on, danger }: { icon?: ReactNode; children: ReactNode; onClick: () => void; on?: boolean; danger?: boolean }) {
  return (
    <button type="button" className={`menu-item ${on ? 'on' : ''}`} onClick={onClick} role="menuitem" style={danger ? { color: 'var(--error)' } : undefined}>
      {typeof icon === 'string' ? <Icon name={icon} style={danger ? { color: 'var(--error)' } : undefined} /> : icon}
      <span className="grow">{children}</span>
      {on && <Icon name="check" />}
    </button>
  );
}

/** Hook for a button that opens a popover menu. */
export function useAnchor() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return {
    anchor,
    open: (e: React.MouseEvent<HTMLElement>) => setAnchor(anchor ? null : e.currentTarget),
    close: () => setAnchor(null),
  };
}

// ---------------------------------------------------------------- confirm()
interface ConfirmReq {
  title: string;
  body?: string;
  confirm?: string;
  danger?: boolean;
  resolve: (ok: boolean) => void;
}
let pending: ConfirmReq | null = null;
const confirmSubs = new Set<() => void>();
export function confirmDialog(opts: Omit<ConfirmReq, 'resolve'>): Promise<boolean> {
  return new Promise((resolve) => {
    pending = { ...opts, resolve };
    confirmSubs.forEach((s) => s());
  });
}
export function ConfirmHost() {
  const req = useSyncExternalStore(
    (cb) => {
      confirmSubs.add(cb);
      return () => confirmSubs.delete(cb);
    },
    () => pending,
  );
  if (!req) return null;
  const done = (ok: boolean) => {
    pending = null;
    confirmSubs.forEach((s) => s());
    req.resolve(ok);
  };
  return (
    <Dialog
      title={req.title}
      size="narrow"
      onClose={() => done(false)}
      actions={
        <>
          <button className="btn text" onClick={() => done(false)}>
            Cancel
          </button>
          <button className={`btn ${req.danger ? 'danger-btn' : ''}`} onClick={() => done(true)} autoFocus>
            {req.confirm ?? 'Confirm'}
          </button>
        </>
      }
    >
      {req.body && <p className="muted">{req.body}</p>}
    </Dialog>
  );
}

/** Infinite contribution points, with a glow. */
export function InfinityAura({ size = 20 }: { size?: number }) {
  return (
    <span className="aura" data-tip="inf+ aura" tabIndex={0} role="img" aria-label="Infinite points: inf+ aura" style={{ fontSize: size }}>
      ∞
    </span>
  );
}
