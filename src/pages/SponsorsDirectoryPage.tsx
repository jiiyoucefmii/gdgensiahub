import { useState } from 'react';
import { Link } from 'react-router-dom';
import { SPONSOR_STAGES } from '../../shared/constants';
import type { Sponsor } from '../../shared/types';
import { confirmDialog, cssVar, Dialog, Empty, Field, Icon } from '../components/ui';
import { api } from '../lib/api';
import { money } from '../lib/format';
import { useMut, useSponsorDirectory } from '../lib/queries';
import { canLead, useCurrentUser, useCanEdit } from '../lib/session';

export function SponsorsDirectoryPage() {
  const canEdit = useCanEdit('sponsors');
  const { data: sponsors = [] } = useSponsorDirectory();
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Sponsor | 'new' | null>(null);
  const list = sponsors.filter((s) => !q || `${s.name} ${s.industry} ${s.contactName}`.toLowerCase().includes(q.toLowerCase()));
  const total = (s: Sponsor) => s.history.filter((h) => h.stage === 'confirmed').reduce((a, h) => a + h.amount, 0);

  return (
    <div className="page">
      <div className="page-head">
        <div className="titles">
          <h1>Sponsor directory</h1>
          <p className="muted">Every company the club has contacted, with the contact person and the history across events. Reuse it for the next event.</p>
        </div>
        <input className="input" style={{ width: 240 }} placeholder="Search sponsors" value={q} onChange={(e) => setQ(e.target.value)} />
        {canEdit && (
          <button className="btn" onClick={() => setEditing('new')}>
            <Icon name="add_business" />
            Add sponsor
          </button>
        )}
      </div>
      {list.length === 0 ? (
        <Empty icon="handshake" title="No sponsors yet" body="Sponsors added in any event pipeline appear here automatically." />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Company</th>
                <th className="hide-sm">Contact</th>
                <th>History</th>
                <th className="num hide-sm">Confirmed total</th>
              </tr>
            </thead>
            <tbody>
              {list.map((s) => (
                <tr key={s.id} className="click" onClick={() => canEdit && setEditing(s)}>
                  <td>
                    <div className="col" style={{ gap: 0, padding: '6px 0' }}>
                      <span className="strong">{s.name}</span>
                      <span className="small faint">{s.industry || '—'}</span>
                    </div>
                  </td>
                  <td className="hide-sm">
                    <div className="col small" style={{ gap: 0 }}>
                      <span>{s.contactName || '—'}</span>
                      <span className="faint">{s.contactEmail}</span>
                    </div>
                  </td>
                  <td>
                    <div className="row wrap" style={{ gap: 4 }}>
                      {s.history.length === 0 && <span className="small faint">Not in any event</span>}
                      {s.history.map((h) => {
                        const st = SPONSOR_STAGES.find((x) => x.id === h.stage)!;
                        return (
                          <Link key={h.eventId} to={`/events/${h.eventId}/sponsors`} className="tag" style={cssVar('--c', st.color)} onClick={(e) => e.stopPropagation()} title={st.label}>
                            {h.eventName} · {st.label}
                          </Link>
                        );
                      })}
                    </div>
                  </td>
                  <td className="num hide-sm">{total(s) ? money(total(s)) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && <SponsorEditDialog sponsor={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function SponsorEditDialog({ sponsor, onClose }: { sponsor: Sponsor | null; onClose: () => void }) {
  const me = useCurrentUser();
  const [f, setF] = useState({
    name: sponsor?.name ?? '',
    industry: sponsor?.industry ?? '',
    website: sponsor?.website ?? '',
    contactName: sponsor?.contactName ?? '',
    contactEmail: sponsor?.contactEmail ?? '',
    contactPhone: sponsor?.contactPhone ?? '',
    notes: sponsor?.notes ?? '',
  });
  const save = useMut(() => (sponsor ? api.patch(`/sponsors/${sponsor.id}`, f) : api.post('/sponsors', f)), { invalidate: ['sponsors'], success: 'Saved', onSuccess: onClose });
  const del = useMut(() => api.del(`/sponsors/${sponsor!.id}`), { invalidate: ['sponsors', 'events'], success: 'Sponsor removed', onSuccess: onClose });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Dialog
      title={sponsor ? sponsor.name : 'New sponsor'}
      icon="apartment"
      onClose={onClose}
      onSubmit={() => f.name.trim() && save.mutate(undefined)}
      actions={
        <>
          {sponsor && canLead(me, 'ext') && (
            <button
              type="button"
              className="btn text"
              style={{ color: 'var(--error)', marginRight: 'auto' }}
              onClick={async () =>
                (await confirmDialog({ title: `Delete ${sponsor.name}?`, body: 'It is also removed from every event pipeline.', confirm: 'Delete', danger: true })) && del.mutate(undefined)
              }
            >
              Delete
            </button>
          )}
          <button type="button" className="btn text" onClick={onClose}>
            Cancel
          </button>
          <button className="btn" disabled={!f.name.trim()}>
            Save
          </button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Company">
          <input className="input" value={f.name} onChange={set('name')} autoFocus={!sponsor} />
        </Field>
        <Field label="Industry">
          <input className="input" value={f.industry} onChange={set('industry')} />
        </Field>
        <Field label="Contact person">
          <input className="input" value={f.contactName} onChange={set('contactName')} />
        </Field>
        <Field label="Email">
          <input className="input" type="email" value={f.contactEmail} onChange={set('contactEmail')} />
        </Field>
        <Field label="Phone">
          <input className="input" value={f.contactPhone} onChange={set('contactPhone')} />
        </Field>
        <Field label="Website">
          <input className="input" value={f.website} onChange={set('website')} placeholder="https://" />
        </Field>
      </div>
      <Field label="Notes">
        <textarea className="textarea" value={f.notes} onChange={set('notes')} placeholder="Relationship history, what they liked, who introduced us…" />
      </Field>
    </Dialog>
  );
}
