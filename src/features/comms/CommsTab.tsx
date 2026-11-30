import { useState } from 'react';
import { AUDIENCES, COMM_KINDS, COMM_STATUSES, type CommKind, type CommStatus } from '../../../shared/constants';
import type { Comm, EventDetail } from '../../../shared/types';
import { UserPicker } from '../../components/pickers';
import { Avatar, confirmDialog, cssVar, Dialog, Empty, Field, Icon } from '../../components/ui';
import { api } from '../../lib/api';
import { dueLabel } from '../../lib/format';
import { useMut, useResource, useUserMap } from '../../lib/queries';
import { useCanEdit } from '../../lib/session';

export function CommsTab({ event }: { event: EventDetail }) {
  const canEdit = useCanEdit('comms');
  const { data: comms = [] } = useResource('comms', event.id);
  const { data: assets = [] } = useResource('assets', event.id);
  const [editing, setEditing] = useState<Comm | 'new' | null>(null);
  const users = useUserMap();
  const brandReady = event.gates.find((g) => g.id === 'brand_kit')!.done;
  const logos = assets.filter((a) => a.kind === 'logo' || a.kind === 'template');

  return (
    <div className="col" style={{ gap: 16 }}>
      {!brandReady ? (
        <div className="banner">
          <Icon name="hourglass_top" />
          <span className="grow">
            <strong>Waiting on Design: the brand kit is not published.</strong> Draft forms and emails now; switch to the official header, colors and logo before sending.
          </span>
        </div>
      ) : (
        <div className="banner ok">
          <Icon name="verified" />
          <span className="grow">
            The brand kit is published — use its {logos.length ? `${logos.length} logo/template file(s)` : 'assets'} for every form header, email and invitation.
          </span>
        </div>
      )}
      <div className="row">
        <h3 className="grow">Forms, emails & invitations</h3>
        {canEdit && (
          <button className="btn" onClick={() => setEditing('new')}>
            <Icon name="add" />
            New
          </button>
        )}
      </div>
      {comms.length === 0 && <Empty icon="mail" title="Nothing yet" body="Registration form, acceptance emails, invitations to mentors and judges, certificates… track them all here." />}
      <div className="grid auto">
        {comms.map((c) => {
          const k = COMM_KINDS.find((x) => x.id === c.kind)!;
          const s = COMM_STATUSES.find((x) => x.id === c.status)!;
          const due = c.sendDate ? dueLabel(c.sendDate, c.status === 'sent') : null;
          return (
            <div key={c.id} className="card click col" style={{ gap: 10 }} onClick={() => canEdit && setEditing(c)}>
              <div className="row">
                <span className="dept-icon md" style={cssVar('--c', '#A142F4')}>
                  <Icon name={k.icon} />
                </span>
                <span className="col grow" style={{ gap: 0, minWidth: 0 }}>
                  <span className="strong ellipsis">{c.title}</span>
                  <span className="small faint">
                    {k.label} · {c.audience}
                  </span>
                </span>
                <span className="tag" style={cssVar('--c', s.color)}>
                  {s.label}
                </span>
              </div>
              {c.body && <p className="small muted clamp2">{c.body}</p>}
              <div className="row small">
                {due && (
                  <span className={`due ${due.tone}`}>
                    <Icon name="send" />
                    {c.status === 'sent' ? `Sent ${due.text}` : due.text}
                  </span>
                )}
                {c.link && (
                  <a href={c.link} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="row" style={{ gap: 4 }}>
                    <Icon name="open_in_new" size={16} />
                    Open
                  </a>
                )}
                {c.assetIds.length > 0 && (
                  <span className="row faint" style={{ gap: 2 }}>
                    <Icon name="palette" size={16} />
                    {c.assetIds.length}
                  </span>
                )}
                <span className="grow" />
                <Avatar user={c.ownerId ? users.get(c.ownerId) : null} size={22} />
              </div>
            </div>
          );
        })}
      </div>
      {editing && <CommDialog eventId={event.id} item={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function CommDialog({ eventId, item, onClose }: { eventId: number; item: Comm | null; onClose: () => void }) {
  const { data: assets = [] } = useResource('assets', eventId);
  const [f, setF] = useState({
    kind: (item?.kind ?? 'form') as CommKind,
    title: item?.title ?? '',
    audience: item?.audience ?? 'Participants',
    link: item?.link ?? '',
    status: (item?.status ?? 'draft') as CommStatus,
    sendDate: item?.sendDate ?? '',
    body: item?.body ?? '',
    ownerId: item?.ownerId ?? null,
    assetIds: item?.assetIds ?? [],
  });
  const payload = { ...f, sendDate: f.sendDate || null };
  const save = useMut(() => (item ? api.patch(`/comms/${item.id}`, payload) : api.post('/comms', { eventId, ...payload })), { invalidate: ['comms'], success: 'Saved', onSuccess: onClose });
  const del = useMut(() => api.del(`/comms/${item!.id}`), { invalidate: ['comms'], success: 'Deleted', onSuccess: onClose });
  const toggle = (id: number) => setF({ ...f, assetIds: f.assetIds.includes(id) ? f.assetIds.filter((x) => x !== id) : [...f.assetIds, id] });

  return (
    <Dialog
      title={item ? 'Edit communication' : 'New communication'}
      icon="mail"
      size="wide"
      onClose={onClose}
      onSubmit={() => f.title.trim() && save.mutate(undefined)}
      actions={
        <>
          {item && (
            <button
              type="button"
              className="btn text"
              style={{ color: 'var(--error)', marginRight: 'auto' }}
              onClick={async () => (await confirmDialog({ title: 'Delete this item?', confirm: 'Delete', danger: true })) && del.mutate(undefined)}
            >
              Delete
            </button>
          )}
          <button type="button" className="btn text" onClick={onClose}>
            Cancel
          </button>
          <button className="btn" disabled={!f.title.trim()}>
            Save
          </button>
        </>
      }
    >
      <div className="row wrap" style={{ gap: 6 }}>
        {COMM_KINDS.map((k) => (
          <button type="button" key={k.id} className={`chip ${f.kind === k.id ? 'selected' : ''}`} onClick={() => setF({ ...f, kind: k.id })}>
            <Icon name={k.icon} />
            {k.label}
          </button>
        ))}
      </div>
      <Field label="Title">
        <input className="input" autoFocus={!item} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Registration form" />
      </Field>
      <div className="form-grid">
        <Field label="Audience">
          <select className="select" value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })}>
            {AUDIENCES.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </Field>
        <Field label="Status">
          <select className="select" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as CommStatus })}>
            {COMM_STATUSES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Send / open date">
          <input type="date" className="input" value={f.sendDate} onChange={(e) => setF({ ...f, sendDate: e.target.value })} />
        </Field>
        <Field label="Owner">
          <div>
            <UserPicker value={f.ownerId} dept="hr" onChange={(ownerId) => setF({ ...f, ownerId })} />
          </div>
        </Field>
        <Field label="Link (Google Form, Gmail draft, Doc…)" className="full">
          <input className="input" value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} placeholder="https://forms.gle/…" />
        </Field>
      </div>
      <Field label="Content / template">
        <textarea className="textarea" style={{ minHeight: 120 }} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} placeholder="Subject, body, questions of the form…" />
      </Field>
      <div className="field">
        <span className="field-label">Brand assets used</span>
        {assets.length === 0 ? (
          <span className="small faint">No assets in the brand kit yet.</span>
        ) : (
          <div className="row wrap" style={{ gap: 6 }}>
            {assets.map((a) => (
              <button type="button" key={a.id} className={`chip ${f.assetIds.includes(a.id) ? 'selected' : ''}`} onClick={() => toggle(a.id)}>
                {a.kind === 'color' ? <span className="dot-c" style={cssVar('--c', a.value)} /> : <Icon name="palette" />}
                {a.name}
              </button>
            ))}
          </div>
        )}
      </div>
    </Dialog>
  );
}
