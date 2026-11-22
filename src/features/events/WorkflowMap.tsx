// Visual map of how the departments depend on each other for this event:
// which milestones are validated, who can work, who is waiting on whom.
import { useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { deptById, gateById, type DeptId, type GateId } from '../../../shared/constants';
import type { EventDetail } from '../../../shared/types';
import { confirmDialog, cssVar, Icon } from '../../components/ui';
import { api } from '../../lib/api';
import { useMut } from '../../lib/queries';
import { canLead, useCurrentUser } from '../../lib/session';
import { toast } from '../../lib/toast';

type NodeId = DeptId | GateId;
const NODES: { id: NodeId; kind: 'dept' | 'gate'; x: number; y: number }[] = [
  { id: 'concept', kind: 'gate', x: 0.07, y: 0.5 },
  { id: 'ext', kind: 'dept', x: 0.27, y: 0.17 },
  { id: 'design', kind: 'dept', x: 0.27, y: 0.5 },
  { id: 'it', kind: 'dept', x: 0.27, y: 0.83 },
  { id: 'funding', kind: 'gate', x: 0.48, y: 0.17 },
  { id: 'brand_kit', kind: 'gate', x: 0.48, y: 0.5 },
  { id: 'logistics', kind: 'dept', x: 0.69, y: 0.17 },
  { id: 'media', kind: 'dept', x: 0.69, y: 0.5 },
  { id: 'hr', kind: 'dept', x: 0.69, y: 0.83 },
  { id: 'needs', kind: 'gate', x: 0.9, y: 0.17 },
  { id: 'run_of_show', kind: 'gate', x: 0.9, y: 0.62 },
];
const EDGES: [NodeId, NodeId, string?][] = [
  ['concept', 'ext'],
  ['concept', 'design'],
  ['concept', 'it'],
  ['ext', 'funding'],
  ['design', 'brand_kit'],
  ['funding', 'logistics'],
  ['brand_kit', 'media'],
  ['brand_kit', 'hr'],
  ['logistics', 'needs'],
  ['needs', 'run_of_show'],
  ['media', 'run_of_show'],
  ['hr', 'run_of_show'],
  ['media', 'design', 'briefs'],
];
const W = { dept: 176, gate: 152 };
const H = 420;

export function WorkflowMap({ event }: { event: EventDetail }) {
  const me = useCurrentUser();
  const navigate = useNavigate();
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1000);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);

  const gate = (id: GateId) => event.gates.find((g) => g.id === id)!;
  const ready = (d: DeptId) => event.readiness.find((r) => r.department === d)!;
  const satisfied = (id: NodeId) => (NODES.find((n) => n.id === id)!.kind === 'gate' ? gate(id as GateId).done : ready(id as DeptId).ready);
  const pos = (id: NodeId) => {
    const n = NODES.find((x) => x.id === id)!;
    return { x: n.x * width, y: n.y * H, w: W[n.kind] };
  };

  const toggle = useMut(({ id, done }: { id: GateId; done: boolean }) => api.post(`/events/${event.id}/gates/${id}`, { done }), { invalidate: ['events'] });

  const clickGate = async (id: GateId) => {
    const g = gateById(id);
    const st = gate(id);
    if (id === 'funding') return navigate(`/events/${event.id}/sponsors`);
    if (id === 'sponsoring_file') return navigate(`/events/${event.id}`);
    if (!canLead(me, g.owner)) return toast(`Only the admin or the ${g.owner === 'admin' ? 'club' : deptById(g.owner)?.name} manager can validate “${g.label}”.`);
    const ok = await confirmDialog({
      title: st.done ? `Reopen “${g.label}”?` : `Validate “${g.label}”?`,
      body: st.done ? 'Departments that depend on it will show as waiting again.' : g.hint,
      confirm: st.done ? 'Reopen' : 'Validate',
    });
    if (ok) toggle.mutate({ id, done: !st.done });
  };

  const edgePath = (a: NodeId, b: NodeId) => {
    const p = pos(a);
    const q = pos(b);
    if (Math.abs(p.x - q.x) < 40) {
      const y1 = p.y + (q.y > p.y ? 34 : -34);
      const y2 = q.y + (q.y > p.y ? -34 : 34);
      return `M ${p.x} ${y1} L ${q.x} ${y2}`;
    }
    if (q.x < p.x) {
      // feedback edge (Media briefs Design): arc above
      const x1 = p.x - p.w / 2;
      const x2 = q.x + q.w / 2;
      return `M ${x1} ${p.y - 22} C ${x1 - 60} ${p.y - 80}, ${x2 + 60} ${q.y - 80}, ${x2} ${q.y - 22}`;
    }
    const x1 = p.x + p.w / 2;
    const x2 = q.x - q.w / 2;
    const dx = Math.max(30, (x2 - x1) / 2);
    return `M ${x1} ${p.y} C ${x1 + dx} ${p.y}, ${x2 - dx} ${q.y}, ${x2} ${q.y}`;
  };

  return (
    <div style={{ overflowX: 'auto', margin: '0 -8px' }}>
      <div ref={ref} className="flow" style={{ height: H, minWidth: 1000 }}>
        <svg>
          <defs>
            <marker id="arrow-on" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--success)" />
            </marker>
            <marker id="arrow-off" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--outline)" />
            </marker>
          </defs>
          {EDGES.map(([a, b, label]) => {
            const on = satisfied(a);
            const d = edgePath(a, b);
            return (
              <g key={a + b}>
                <path
                  d={d}
                  fill="none"
                  stroke={label ? 'var(--g-yellow)' : on ? 'var(--success)' : 'var(--outline-2)'}
                  strokeWidth={on || label ? 2 : 1.5}
                  strokeDasharray={on && !label ? undefined : '5 5'}
                  markerEnd={`url(#arrow-${on ? 'on' : 'off'})`}
                />
                {label && (
                  <text x={(pos(a).x + pos(b).x) / 2} y={pos(a).y - 76} textAnchor="middle" fontSize="11" fill="var(--text-3)" fontFamily="var(--font-display)">
                    Media briefs Design on every visual
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        {NODES.map((n) => {
          const p = pos(n.id);
          if (n.kind === 'gate') {
            const g = gateById(n.id);
            const st = gate(n.id as GateId);
            return (
              <div
                key={n.id}
                className={`flow-node gate ${st.done ? 'done' : ''}`}
                style={{ left: p.x, top: p.y }}
                onClick={() => clickGate(n.id as GateId)}
                title={g.hint}
              >
                <div className="row" style={{ gap: 6 }}>
                  <Icon name={st.done ? 'check_circle' : g.icon} fill={st.done} size={18} style={{ color: st.done ? 'var(--success)' : 'var(--text-3)' }} />
                  <span className="strong small" style={{ lineHeight: '16px' }}>
                    {g.label}
                  </span>
                </div>
                <span className="small faint">
                  {st.done ? 'Validated' : g.manual ? `Validated by ${g.owner === 'admin' ? 'admin' : deptById(g.owner)?.short + ' manager'}` : 'Automatic'}
                </span>
              </div>
            );
          }
          const d = deptById(n.id)!;
          const r = ready(n.id as DeptId);
          const pctDone = r.total ? Math.round((r.done / r.total) * 100) : 0;
          return (
            <div
              key={n.id}
              className={`flow-node ${r.ready ? '' : 'waiting'}`}
              style={{ left: p.x, top: p.y, ...cssVar('--c', d.color), borderTop: `3px solid ${d.color}` }}
              onClick={() => navigate(`/events/${event.id}/tasks?dept=${d.id}`)}
            >
              <div className="row" style={{ gap: 6 }}>
                <span className="dept-icon" style={cssVar('--c', d.color)}>
                  <Icon name={d.icon} />
                </span>
                <span className="strong small ellipsis grow">{d.name}</span>
              </div>
              {r.ready ? (
                <span className="small ok row" style={{ gap: 4 }}>
                  <Icon name="play_circle" size={15} fill />
                  Can work now
                </span>
              ) : (
                <span className="small row" style={{ gap: 4, color: 'var(--error)' }} title={r.waitingOn.map((g) => gateById(g).label).join(', ')}>
                  <Icon name="hourglass_top" size={15} />
                  <span className="ellipsis">Waiting: {r.waitingOn.map((g) => gateById(g).label.split(' ')[0]).join(', ')}</span>
                </span>
              )}
              <div className="progress" style={cssVar('--c', d.color)}>
                <span style={{ width: `${pctDone}%` }} />
              </div>
              <span className="small faint">
                {r.done}/{r.total} tasks
                {r.overdue ? <span className="danger"> · {r.overdue} late</span> : null}
                {r.blocked ? ` · ${r.blocked} blocked` : ''}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
