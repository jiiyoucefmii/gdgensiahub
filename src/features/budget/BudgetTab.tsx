import { useEffect, useState } from 'react';
import { DEPARTMENTS, NEED_CATEGORIES, NEED_STATUSES, type NeedCategory } from '../../../shared/constants';
import type { EventDetail, Need } from '../../../shared/types';
import { confirmDialog, cssVar, Empty, Icon, IconButton } from '../../components/ui';
import { api } from '../../lib/api';
import { money, pct } from '../../lib/format';
import { useMut, useResource } from '../../lib/queries';
import { canLead, useCurrentUser, useCanEdit } from '../../lib/session';

export function BudgetTab({ event }: { event: EventDetail }) {
  const me = useCurrentUser();
  const canEdit = useCanEdit('needs');
  const { data: needs = [] } = useResource('needs', event.id);
  const funded = event.gates.find((g) => g.id === 'funding')!.done;
  const approved = event.gates.find((g) => g.id === 'needs')!.done;
  const available = event.stats.fundingSecured;
  const planned = needs.reduce((a, n) => a + n.quantity * n.unitCost, 0);
  const remaining = available - planned;

  const add = useMut((category: NeedCategory) => api.post('/needs', { eventId: event.id, category, name: 'New item', quantity: 1, unitCost: 0 }), { invalidate: ['needs', 'events'] });
  const approve = useMut((done: boolean) => api.post(`/events/${event.id}/gates/needs`, { done }), {
    invalidate: ['events'],
    success: (r: any) => (r?.gates?.find((g: any) => g.id === 'needs')?.done ? 'Needs list approved — orders can be placed' : 'Needs list reopened'),
  });

  return (
    <div className="col" style={{ gap: 16 }}>
      {!funded && (
        <div className="banner">
          <Icon name="hourglass_top" />
          <span className="grow">
            <strong>Waiting on External Relations.</strong> No sponsor has validated yet. You can draft the list now, but it can only be approved once a sponsor gives a verbal yes.
          </span>
        </div>
      )}
      <div className="grid cols-3">
        <div className="card">
          <div className="stat">
            <span className="label row">
              <Icon name="savings" size={18} />
              Secured funding
            </span>
            <span className="value sm">{money(available)}</span>
            <span className="small faint">Verbal yes + confirmed sponsors</span>
          </div>
        </div>
        <div className="card">
          <div className="stat">
            <span className="label row">
              <Icon name="shopping_cart" size={18} />
              Planned spend
            </span>
            <span className="value sm">{money(planned)}</span>
            <span className="small faint">{needs.length} items</span>
          </div>
        </div>
        <div className="card" style={remaining < 0 ? { borderColor: 'var(--error)' } : undefined}>
          <div className="stat">
            <span className="label row">
              <Icon name={remaining < 0 ? 'warning' : 'account_balance_wallet'} size={18} />
              {remaining < 0 ? 'Over budget' : 'Left to allocate'}
            </span>
            <span className={`value sm ${remaining < 0 ? 'danger' : 'ok'}`}>{money(Math.abs(remaining))}</span>
            <span className="small faint">{available ? `${pct(planned, available)}% of the budget planned` : 'No funding yet'}</span>
          </div>
        </div>
      </div>

      {planned > 0 && (
        <div className="card tight col" style={{ gap: 10 }}>
          <span className="label">Where the money goes</span>
          <div className="progress thick" style={{ height: 14, borderRadius: 7 }}>
            {NEED_CATEGORIES.map((c) => {
              const v = needs.filter((n) => n.category === c.id).reduce((a, n) => a + n.quantity * n.unitCost, 0);
              return v ? <span key={c.id} title={`${c.label}: ${money(v)}`} style={{ width: `${(v / Math.max(planned, available)) * 100}%`, background: c.color, borderRadius: 0 }} /> : null;
            })}
          </div>
          <div className="row wrap" style={{ gap: 14 }}>
            {NEED_CATEGORIES.map((c) => {
              const v = needs.filter((n) => n.category === c.id).reduce((a, n) => a + n.quantity * n.unitCost, 0);
              return v ? (
                <span key={c.id} className="row small">
                  <span className="dot-c" style={cssVar('--c', c.color)} />
                  {c.label} <span className="faint">{money(v)}</span>
                </span>
              ) : null;
            })}
          </div>
        </div>
      )}

      <div className="row wrap">
        <h3 className="grow">List of needs</h3>
        {canLead(me, 'logistics') &&
          (approved ? (
            <button
              className="btn tonal"
              onClick={async () => (await confirmDialog({ title: 'Reopen the needs list?', confirm: 'Reopen' })) && approve.mutate(false)}
              style={{ background: 'var(--success-container)', color: 'var(--success)' }}
            >
              <Icon name="verified" fill />
              Approved
            </button>
          ) : (
            <button
              className="btn"
              disabled={!funded || !needs.length}
              title={!funded ? 'Waiting for a sponsor validation' : undefined}
              onClick={async () => {
                if (remaining < 0 && !(await confirmDialog({ title: 'The list is over budget', body: `Planned spend exceeds the secured funding by ${money(-remaining)}. Approve anyway?`, confirm: 'Approve anyway' }))) return;
                approve.mutate(true);
              }}
            >
              <Icon name="task_alt" />
              Approve the list
            </button>
          ))}
      </div>

      {!canEdit && <p className="small muted">View only — Events & Logistics edits this list.</p>}
      <fieldset disabled={!canEdit} className="plain col" style={{ gap: 16 }}>
        {NEED_CATEGORIES.map((c) => (
          <CategoryTable key={c.id} category={c.id} needs={needs.filter((n) => n.category === c.id)} onAdd={() => add.mutate(c.id)} />
        ))}
      </fieldset>
      {needs.length === 0 && <Empty icon="checklist" title="Start the list of needs" body="Printables, T-shirts, food, prizes… add a line in any category above." />}
    </div>
  );
}

function CategoryTable({ category, needs, onAdd }: { category: NeedCategory; needs: Need[]; onAdd: () => void }) {
  const c = NEED_CATEGORIES.find((x) => x.id === category)!;
  const total = needs.reduce((a, n) => a + n.quantity * n.unitCost, 0);
  return (
    <div className="col" style={{ gap: 6 }}>
      <div className="row">
        <span className="dept-icon md" style={cssVar('--c', c.color)}>
          <Icon name={c.icon} />
        </span>
        <h4 className="grow">
          {c.label} {needs.length > 0 && <span className="faint small">· {money(total)}</span>}
        </h4>
        <button className="btn text small" onClick={onAdd}>
          <Icon name="add" />
          Add
        </button>
      </div>
      {needs.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Item</th>
                <th className="num" style={{ width: 96 }}>
                  Qty
                </th>
                <th className="num" style={{ width: 120 }}>
                  Unit cost
                </th>
                <th className="num" style={{ width: 130 }}>
                  Total
                </th>
                <th style={{ width: 130 }}>Status</th>
                <th className="hide-sm" style={{ width: 190 }}>
                  Owner
                </th>
                <th className="hide-sm" style={{ width: 150 }}>
                  Vendor
                </th>
                <th style={{ width: 40 }} />
              </tr>
            </thead>
            <tbody>
              {needs.map((n) => (
                <NeedRow key={n.id} n={n} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function NeedRow({ n }: { n: Need }) {
  const [f, setF] = useState(n);
  useEffect(() => setF(n), [n]);
  const patch = useMut((b: Partial<Need>) => api.patch(`/needs/${n.id}`, b), { invalidate: ['needs', 'events'] });
  const del = useMut(() => api.del(`/needs/${n.id}`), { invalidate: ['needs', 'events'] });
  const commit = <K extends keyof Need>(k: K, v: Need[K]) => v !== n[k] && patch.mutate({ [k]: v } as Partial<Need>);
  return (
    <tr>
      <td>
        <input className="cell-input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} onBlur={() => f.name.trim() && commit('name', f.name.trim())} onFocus={(e) => n.name === 'New item' && e.target.select()} />
      </td>
      <td>
        <input className="cell-input" style={{ textAlign: 'right' }} type="number" min={0} value={f.quantity} onChange={(e) => setF({ ...f, quantity: Number(e.target.value) })} onBlur={() => commit('quantity', f.quantity)} />
      </td>
      <td>
        <input className="cell-input" style={{ textAlign: 'right' }} type="number" min={0} step={100} value={f.unitCost} onChange={(e) => setF({ ...f, unitCost: Number(e.target.value) })} onBlur={() => commit('unitCost', Math.round(f.unitCost))} />
      </td>
      <td className="num strong">{money(f.quantity * f.unitCost)}</td>
      <td>
        <select className="cell-input" value={n.status} onChange={(e) => patch.mutate({ status: e.target.value as Need['status'] })}>
          {NEED_STATUSES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </td>
      <td className="hide-sm">
        <select className="cell-input" value={n.department} onChange={(e) => patch.mutate({ department: e.target.value as Need['department'] })}>
          {DEPARTMENTS.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </td>
      <td className="hide-sm">
        <input className="cell-input" value={f.vendor} placeholder="—" onChange={(e) => setF({ ...f, vendor: e.target.value })} onBlur={() => commit('vendor', f.vendor)} />
      </td>
      <td>
        <IconButton icon="delete" label="Delete" size="sm" onClick={() => del.mutate(undefined)} />
      </td>
    </tr>
  );
}
