import { useMemo, useState } from 'react';
import { DEPARTMENTS, deptById, type DeptId } from '../../shared/constants';
import type { User } from '../../shared/types';
import { useUsers } from '../lib/queries';
import { Avatar, cssVar, DeptIcon, Icon, MenuItem, Popover, useAnchor } from './ui';

export function GdgLogo({ size = 36 }: { size?: number }) {
  return (
    <img src="/favicon.svg" width={size} height={(size * 236) / 378} alt="GDG" style={{ display: 'block' }} />
  );
}

/** Pill showing the assignee; opens a searchable list of members (department first). */
export function UserPicker({
  value,
  onChange,
  dept,
  placeholder = 'Unassigned',
  allowNone = true,
  compact,
}: {
  value: number | null;
  onChange: (id: number | null) => void;
  dept?: DeptId | null;
  placeholder?: string;
  allowNone?: boolean;
  compact?: boolean;
}) {
  const { data: users = [] } = useUsers();
  const { anchor, open, close } = useAnchor();
  const [q, setQ] = useState('');
  const current = users.find((u) => u.id === value);
  const list = useMemo(() => {
    const active = users.filter((u) => u.active && (!q || u.name.toLowerCase().includes(q.toLowerCase())));
    const inDept = dept ? active.filter((u) => u.department === dept) : [];
    const others = active.filter((u) => !inDept.includes(u));
    return { inDept, others };
  }, [users, q, dept]);

  const pick = (u: User | null) => {
    onChange(u?.id ?? null);
    close();
    setQ('');
  };

  return (
    <>
      <button type="button" className="pill-btn" onClick={open} title={current?.name ?? placeholder}>
        <Avatar user={current} size={compact ? 24 : 28} />
        {!compact && <span className={`ellipsis ${current ? '' : 'faint'}`}>{current?.name ?? placeholder}</span>}
      </button>
      {anchor && (
        <Popover anchor={anchor} onClose={close} width={280}>
          <div style={{ padding: '4px 12px 8px' }}>
            <input className="input" autoFocus placeholder="Search people" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {allowNone && (
            <MenuItem icon="person_off" onClick={() => pick(null)} on={value === null}>
              Unassigned
            </MenuItem>
          )}
          {list.inDept.length > 0 && <div className="menu-label overline">{deptById(dept)?.name}</div>}
          {list.inDept.map((u) => (
            <MenuItem key={u.id} icon={<Avatar user={u} size={24} />} onClick={() => pick(u)} on={u.id === value}>
              {u.name}
            </MenuItem>
          ))}
          {list.inDept.length > 0 && list.others.length > 0 && <div className="menu-label overline">Everyone else</div>}
          {list.others.map((u) => (
            <MenuItem key={u.id} icon={<Avatar user={u} size={24} />} onClick={() => pick(u)} on={u.id === value}>
              <span className="row">
                {u.name}
                {u.department && <DeptIcon dept={u.department} />}
              </span>
            </MenuItem>
          ))}
        </Popover>
      )}
    </>
  );
}

export function DeptSelect({ value, onChange, allowNone, className = 'select' }: { value: DeptId | null; onChange: (d: DeptId | null) => void; allowNone?: boolean; className?: string }) {
  return (
    <select className={className} value={value ?? ''} onChange={(e) => onChange((e.target.value || null) as DeptId | null)}>
      {allowNone && <option value="">No department</option>}
      {DEPARTMENTS.map((d) => (
        <option key={d.id} value={d.id}>
          {d.name}
        </option>
      ))}
    </select>
  );
}

/** Department filter chips. */
export function DeptFilter({ value, onChange }: { value: DeptId | null; onChange: (d: DeptId | null) => void }) {
  return (
    <div className="row wrap" style={{ gap: 6 }}>
      <button className={`chip ${value === null ? 'selected' : ''}`} onClick={() => onChange(null)}>
        {value === null && <Icon name="check" />}All departments
      </button>
      {DEPARTMENTS.map((d) => (
        <button key={d.id} className={`chip ${value === d.id ? 'selected' : ''}`} onClick={() => onChange(value === d.id ? null : d.id)}>
          <span className="dot-c" style={cssVar('--c', d.color)} />
          {d.name}
        </button>
      ))}
    </div>
  );
}

/** Simple option menu rendered as a pill. */
export function OptionPill<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { id: T; label: string; color?: string; icon?: string }[];
  onChange: (v: T) => void;
}) {
  const { anchor, open, close } = useAnchor();
  const cur = options.find((o) => o.id === value) ?? options[0];
  return (
    <>
      <button type="button" className="pill-btn" onClick={open}>
        <span className="tag" style={cssVar('--c', cur.color ?? 'var(--text-3)')}>
          {cur.icon && <Icon name={cur.icon} />}
          {cur.label}
        </span>
        <Icon name="arrow_drop_down" className="faint" />
      </button>
      {anchor && (
        <Popover anchor={anchor} onClose={close} width={220}>
          {options.map((o) => (
            <MenuItem
              key={o.id}
              icon={o.icon ? <Icon name={o.icon} style={{ color: o.color }} /> : <span className="dot-c" style={cssVar('--c', o.color ?? 'var(--text-3)')} />}
              on={o.id === value}
              onClick={() => {
                onChange(o.id);
                close();
              }}
            >
              {o.label}
            </MenuItem>
          ))}
        </Popover>
      )}
    </>
  );
}
