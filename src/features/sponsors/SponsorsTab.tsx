import { useState } from 'react';
import { SPONSOR_STAGES, SPONSOR_TIERS, type SponsorStage } from '../../../shared/constants';
import type { EventDetail, EventSponsor } from '../../../shared/types';
import { UserPicker } from '../../components/pickers';
import { Avatar, confirmDialog, cssVar, Dialog, Empty, Field, Icon } from '../../components/ui';
import { api } from '../../lib/api';
import { dueLabel, money, pct } from '../../lib/format';
import { useEventSponsors, useMut, useSponsorDirectory, useUserMap } from '../../lib/queries';
import { useCanEdit } from '../../lib/session';

export function SponsorsTab({ event }: { event: EventDetail }) {
  const canEdit = useCanEdit('sponsors');
  const { data: pipeline = [] } = useEventSponsors(event.id);
  const [open, setOpen] = useState<EventSponsor | null>(null);
  const [adding, setAdding] = useState<SponsorStage | null>(null);
  const [over, setOver] = useState<SponsorStage | null>(null);
  const move = useMut(({ id, stage }: { id: number; stage: SponsorStage }) => api.patch(`/event-sponsors/${id}`, { stage }), { invalidate: ['sponsors', 'events'] });

  const sum = (stages: SponsorStage[]) => pipeline.filter((p) => stages.includes(p.stage)).reduce((a, p) => a + p.amount, 0);
  const confirmed = sum(['confirmed']);
  const verbal = sum(['verbal']);
  const potential = sum(['sent', 'ongoing']);
  const goal = event.fundingGoal;
  const hasFile = !!event.sponsoringFileUrl;

  return (
    <div className="col" style={{ gap: 16 }}>
      {!hasFile && (
        <div className="banner">
          <Icon name="description" />
          <span className="grow">
            <strong>No sponsoring file yet.</strong> Add its link on the Overview so the team sends the same file to every sponsor — or attach a custom file per sponsor below.
          </span>
        </div>
      )}
      <div className="grid cols-4">
        <div className="card">
          <div className="stat">
            <span className="label">Confirmed</span>
            <span className="value sm ok">{money(confirmed)}</span>
          </div>
        </div>
        <div className="card">
          <div className="stat">
            <span className="label">Verbal yes</span>
            <span className="value sm" style={{ color: '#A142F4' }}>
              {money(verbal)}
            </span>
          </div>
        </div>
        <div className="card">
          <div className="stat">
            <span className="label">In discussion</span>
            <span className="value sm">{money(potential)}</span>
          </div>
        </div>
        <div className="card">
          <div className="stat" style={{ gap: 8 }}>
            <span className="label row between">
              <span>Goal</span>
              <span className="faint">{goal ? `${pct(confirmed + verbal, goal)}%` : '—'}</span>
            </span>
            <span className="value sm">{goal ? money(goal) : 'Not set'}</span>
            <div className="progress thick">
              <span style={{ width: `${Math.min(100, pct(confirmed, goal || 1))}%`, background: 'var(--g-green)' }} />
              <span style={{ width: `${Math.min(100, pct(verbal, goal || 1))}%`, background: '#A142F4', borderRadius: 0 }} />
            </div>
          </div>
        </div>
      </div>

      {hasFile && (
        <div className="card flat tight row wrap">
          <Icon name="description" style={{ color: 'var(--primary)' }} />
          <span className="grow">
            <strong>Generic sponsoring file</strong>{' '}
            <a href={event.sponsoringFileUrl} target="_blank" rel="noreferrer">
              {event.sponsoringFileUrl.replace(/^https?:\/\//, '').slice(0, 60)}
            </a>
          </span>
          <span className="small muted">Mark “Custom file” on a sponsor to send it a tailored version.</span>
        </div>
      )}

      <div className="kanban" style={{ gridAutoColumns: 'minmax(250px, 1fr)' }}>
        {SPONSOR_STAGES.map((s) => {
          const list = pipeline.filter((p) => p.stage === s.id);
          const total = list.reduce((a, p) => a + p.amount, 0);
          return (
            <div
              key={s.id}
              className={`kcol ${over === s.id ? 'drop' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(s.id);
              }}
              onDragLeave={() => setOver(null)}
              onDrop={(e) => {
                setOver(null);
                const id = Number(e.dataTransfer.getData('text/sponsor'));
                const cur = pipeline.find((p) => p.id === id);
                if (canEdit && cur && cur.stage !== s.id) move.mutate({ id, stage: s.id });
              }}
            >
              <div className="kcol-head" title={s.hint}>
                <span className="dot-c" style={cssVar('--c', s.color)} />
                <span className="grow">{s.label}</span>
                <span className="count">{list.length}</span>
              </div>
              {total > 0 && <span className="small faint" style={{ padding: '0 8px' }}>{money(total)}</span>}
              {list.map((p) => (
                <SponsorCard key={p.id} p={p} onOpen={() => canEdit && setOpen(p)} />
              ))}
              {canEdit && (
                <button className="btn text small" style={{ alignSelf: 'flex-start' }} onClick={() => setAdding(s.id)}>
                  <Icon name="add" />
                  Add sponsor
                </button>
              )}
            </div>
          );
        })}
      </div>
      {pipeline.length === 0 && (
        <Empty icon="handshake" title="No sponsors in the pipeline yet" body="Add potential sponsors from the directory or create new ones. Drag the cards as the conversation moves forward." />
      )}
      {open && <SponsorDialog p={pipeline.find((x) => x.id === open.id) ?? open} onClose={() => setOpen(null)} />}
      {adding && <AddSponsorDialog eventId={event.id} stage={adding} existing={pipeline.map((p) => p.sponsorId)} onClose={() => setAdding(null)} />}
    </div>
  );
}

function SponsorCard({ p, onOpen }: { p: EventSponsor; onOpen: () => void }) {
  const users = useUserMap();
  const follow = p.nextFollowup ? dueLabel(p.nextFollowup) : null;
  return (
    <div
      className="kcard"
      draggable
      onDragStart={(e) => e.dataTransfer.setData('text/sponsor', String(p.id))}
      onClick={onOpen}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && onOpen()}
    >
      <div className="row">
        <span className="avatar" style={{ ...cssVar('--size', '28px'), background: 'var(--surface-2)', color: 'var(--text-2)', borderRadius: 8 }}>
          {p.sponsor.name.slice(0, 2)}
        </span>
        <span className="title grow ellipsis">{p.sponsor.name}</span>
        {p.tier && <span className="tag">{p.tier}</span>}
      </div>
      {(p.amount > 0 || p.inKind) && (
        <span className="small">
          {p.amount > 0 && <strong>{money(p.amount)}</strong>}
          {p.amount > 0 && p.inKind && ' + '}
          {p.inKind && <span className="muted">{p.inKind}</span>}
        </span>
      )}
      <div className="meta">
        <span className="tag" style={cssVar('--c', p.fileMode === 'custom' ? '#A142F4' : '#5F6368')}>
          <Icon name={p.fileMode === 'custom' ? 'edit_document' : 'description'} />
          {p.fileMode === 'custom' ? 'Custom file' : 'Generic file'}
        </span>
        {follow && (
          <span className={`due ${follow.tone}`}>
            <Icon name="notifications" />
            {follow.text}
          </span>
        )}
        <span className="grow" />
        <Avatar user={p.ownerId ? users.get(p.ownerId) : null} size={22} />
      </div>
    </div>
  );
}

function SponsorDialog({ p, onClose }: { p: EventSponsor; onClose: () => void }) {
  const [f, setF] = useState({ ...p });
  const save = useMut(
    () =>
      api.patch(`/event-sponsors/${p.id}`, {
        stage: f.stage,
        tier: f.tier,
        amount: Number(f.amount) || 0,
        inKind: f.inKind,
        fileMode: f.fileMode,
        customFileUrl: f.customFileUrl,
        ownerId: f.ownerId,
        nextFollowup: f.nextFollowup || null,
        notes: f.notes,
      }),
    { invalidate: ['sponsors', 'events'], success: 'Sponsor updated', onSuccess: onClose },
  );
  const saveContact = useMut(
    () => api.patch(`/sponsors/${p.sponsorId}`, { contactName: f.sponsor.contactName, contactEmail: f.sponsor.contactEmail, contactPhone: f.sponsor.contactPhone, website: f.sponsor.website }),
    { invalidate: ['sponsors'] },
  );
  const remove = useMut(() => api.del(`/event-sponsors/${p.id}`), { invalidate: ['sponsors', 'events'], success: 'Removed from this event', onSuccess: onClose });
  const set = (k: keyof EventSponsor, v: unknown) => setF({ ...f, [k]: v });
  const setC = (k: keyof EventSponsor['sponsor'], v: string) => setF({ ...f, sponsor: { ...f.sponsor, [k]: v } });

  return (
    <Dialog
      title={p.sponsor.name}
      icon="handshake"
      size="wide"
      onClose={onClose}
      onSubmit={() => {
        saveContact.mutate(undefined);
        save.mutate(undefined);
      }}
      actions={
        <>
          <button
            type="button"
            className="btn text"
            style={{ color: 'var(--error)', marginRight: 'auto' }}
            onClick={async () => (await confirmDialog({ title: `Remove ${p.sponsor.name} from this event?`, body: 'The sponsor stays in the directory.', confirm: 'Remove', danger: true })) && remove.mutate(undefined)}
          >
            Remove
          </button>
          <button type="button" className="btn text" onClick={onClose}>
            Cancel
          </button>
          <button className="btn">Save</button>
        </>
      }
    >
      <div className="field">
        <span className="field-label">Stage</span>
        <div className="row wrap" style={{ gap: 6 }}>
          {SPONSOR_STAGES.map((s) => (
            <button type="button" key={s.id} className={`chip ${f.stage === s.id ? 'selected' : ''}`} onClick={() => set('stage', s.id)} title={s.hint}>
              <span className="dot-c" style={cssVar('--c', s.color)} />
              {s.label}
            </button>
          ))}
        </div>
      </div>
      <div className="form-grid">
        <Field label="Amount offered (DZD)" hint="Counts toward the budget at “Verbal yes” and “Confirmed”.">
          <input type="number" min={0} step={5000} className="input" value={f.amount} onChange={(e) => set('amount', Number(e.target.value))} />
        </Field>
        <Field label="In-kind contribution">
          <input className="input" value={f.inKind} onChange={(e) => set('inKind', e.target.value)} placeholder="e.g. 200 T-shirts, cloud credits, coffee" />
        </Field>
        <Field label="Tier">
          <select className="select" value={f.tier} onChange={(e) => set('tier', e.target.value)}>
            <option value="">—</option>
            {SPONSOR_TIERS.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </Field>
        <Field label="Contact owner in the club">
          <div>
            <UserPicker value={f.ownerId} dept="ext" onChange={(id) => set('ownerId', id)} />
          </div>
        </Field>
        <Field label="Sponsoring file">
          <div className="seg">
            <button type="button" className={f.fileMode === 'generic' ? 'on' : ''} onClick={() => set('fileMode', 'generic')}>
              <Icon name="description" />
              Generic
            </button>
            <button type="button" className={f.fileMode === 'custom' ? 'on' : ''} onClick={() => set('fileMode', 'custom')}>
              <Icon name="edit_document" />
              Customized
            </button>
          </div>
        </Field>
        {f.fileMode === 'custom' ? (
          <Field label="Custom file link">
            <input className="input" value={f.customFileUrl} onChange={(e) => set('customFileUrl', e.target.value)} placeholder="https://…" />
          </Field>
        ) : (
          <Field label="Next follow-up">
            <input type="date" className="input" value={f.nextFollowup ?? ''} onChange={(e) => set('nextFollowup', e.target.value)} />
          </Field>
        )}
        {f.fileMode === 'custom' && (
          <Field label="Next follow-up">
            <input type="date" className="input" value={f.nextFollowup ?? ''} onChange={(e) => set('nextFollowup', e.target.value)} />
          </Field>
        )}
      </div>
      <div className="divider" />
      <h4>Contact</h4>
      <div className="form-grid">
        <Field label="Contact person">
          <input className="input" value={f.sponsor.contactName} onChange={(e) => setC('contactName', e.target.value)} />
        </Field>
        <Field label="Email">
          <input className="input" type="email" value={f.sponsor.contactEmail} onChange={(e) => setC('contactEmail', e.target.value)} />
        </Field>
        <Field label="Phone">
          <input className="input" value={f.sponsor.contactPhone} onChange={(e) => setC('contactPhone', e.target.value)} />
        </Field>
        <Field label="Website">
          <input className="input" value={f.sponsor.website} onChange={(e) => setC('website', e.target.value)} placeholder="https://" />
        </Field>
      </div>
      <Field label="Notes">
        <textarea className="textarea" value={f.notes} onChange={(e) => set('notes', e.target.value)} placeholder="What was said, what they expect in return, next step…" />
      </Field>
    </Dialog>
  );
}

function AddSponsorDialog({ eventId, stage, existing, onClose }: { eventId: number; stage: SponsorStage; existing: number[]; onClose: () => void }) {
  const { data: dir = [] } = useSponsorDirectory();
  const options = dir.filter((s) => !existing.includes(s.id));
  const [mode, setMode] = useState<'existing' | 'new'>(options.length ? 'existing' : 'new');
  const [sponsorId, setSponsorId] = useState<number | null>(null);
  const [q, setQ] = useState('');
  const [f, setF] = useState({ name: '', industry: '', contactName: '', contactEmail: '', website: '', amount: 0 });
  const add = useMut(
    () =>
      api.post(`/events/${eventId}/sponsors`, {
        stage,
        amount: Number(f.amount) || 0,
        ...(mode === 'existing' ? { sponsorId } : { sponsor: { name: f.name, industry: f.industry, contactName: f.contactName, contactEmail: f.contactEmail, website: f.website } }),
      }),
    { invalidate: ['sponsors', 'events'], success: 'Sponsor added to the pipeline', onSuccess: onClose },
  );
  const filtered = options.filter((s) => !q || s.name.toLowerCase().includes(q.toLowerCase()));
  const valid = mode === 'existing' ? !!sponsorId : f.name.trim().length > 0;

  return (
    <Dialog
      title={`Add a sponsor · ${SPONSOR_STAGES.find((s) => s.id === stage)?.label}`}
      icon="add_business"
      onClose={onClose}
      onSubmit={() => valid && add.mutate(undefined)}
      actions={
        <>
          <button type="button" className="btn text" onClick={onClose}>
            Cancel
          </button>
          <button className="btn" disabled={!valid || add.isPending}>
            Add
          </button>
        </>
      }
    >
      <div className="seg" style={{ alignSelf: 'flex-start' }}>
        <button type="button" className={mode === 'existing' ? 'on' : ''} onClick={() => setMode('existing')} disabled={!options.length}>
          From the directory ({options.length})
        </button>
        <button type="button" className={mode === 'new' ? 'on' : ''} onClick={() => setMode('new')}>
          New sponsor
        </button>
      </div>
      {mode === 'existing' ? (
        <>
          <input className="input" placeholder="Search the directory" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
          <div className="col" style={{ gap: 2, maxHeight: 260, overflow: 'auto' }}>
            {filtered.map((s) => (
              <button type="button" key={s.id} className={`menu-item ${sponsorId === s.id ? 'on' : ''}`} style={{ borderRadius: 8 }} onClick={() => setSponsorId(s.id)}>
                <Icon name="apartment" />
                <span className="col grow" style={{ gap: 0 }}>
                  <span>{s.name}</span>
                  <span className="small faint">
                    {s.industry || 'No industry'} · {s.history.length ? `${s.history.length} past event(s)` : 'Never contacted'}
                  </span>
                </span>
                {sponsorId === s.id && <Icon name="check" />}
              </button>
            ))}
          </div>
        </>
      ) : (
        <div className="form-grid">
          <Field label="Company name" className="full">
            <input className="input" autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          </Field>
          <Field label="Industry">
            <input className="input" value={f.industry} onChange={(e) => setF({ ...f, industry: e.target.value })} />
          </Field>
          <Field label="Website">
            <input className="input" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} placeholder="https://" />
          </Field>
          <Field label="Contact person">
            <input className="input" value={f.contactName} onChange={(e) => setF({ ...f, contactName: e.target.value })} />
          </Field>
          <Field label="Contact email">
            <input className="input" type="email" value={f.contactEmail} onChange={(e) => setF({ ...f, contactEmail: e.target.value })} />
          </Field>
        </div>
      )}
      {(stage === 'verbal' || stage === 'confirmed' || stage === 'ongoing') && (
        <Field label="Amount offered (DZD)">
          <input type="number" min={0} step={5000} className="input" value={f.amount} onChange={(e) => setF({ ...f, amount: Number(e.target.value) })} />
        </Field>
      )}
    </Dialog>
  );
}
