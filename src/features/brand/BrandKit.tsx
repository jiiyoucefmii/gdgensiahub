// Event manifest: every logo, color, font, Figma file and template in one place
// so Media, HR, IT and Logistics always use the official assets.
import { useEffect, useRef, useState } from 'react';
import { ASSET_KINDS, type AssetKind } from '../../../shared/constants';
import type { Asset, EventDetail } from '../../../shared/types';
import { confirmDialog, cssVar, Dialog, Field, Icon, IconButton } from '../../components/ui';
import { api, errMsg } from '../../lib/api';
import { useMut, useResource } from '../../lib/queries';
import { canLead, useCurrentUser, useCanEdit } from '../../lib/session';
import { toast } from '../../lib/toast';

const loadedFonts = new Set<string>();
function useGoogleFont(family: string) {
  useEffect(() => {
    const f = family.trim();
    if (!f || loadedFonts.has(f)) return;
    loadedFonts.add(f);
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(f).replace(/%20/g, '+')}:wght@400;700&display=swap`;
    document.head.appendChild(link);
  }, [family]);
}

const copy = (text: string, label = 'Copied') => {
  navigator.clipboard?.writeText(text);
  toast(`${label}: ${text}`);
};

export function BrandKitTab({ event }: { event: EventDetail }) {
  const me = useCurrentUser();
  const { data: assets = [], isLoading } = useResource('assets', event.id);
  const { data: club = [] } = useResource('assets', 'club');
  const [adding, setAdding] = useState<AssetKind | null>(null);
  const published = event.gates.find((g) => g.id === 'brand_kit')!.done;
  const conceptLocked = event.gates.find((g) => g.id === 'concept')!.done;
  const publish = useMut((done: boolean) => api.post(`/events/${event.id}/gates/brand_kit`, { done }), {
    invalidate: ['events'],
    success: (r: any) => (r?.gates?.find((g: any) => g.id === 'brand_kit')?.done ? 'Brand kit published — Media and HR are notified' : 'Brand kit back to draft'),
  });

  return (
    <div className="col" style={{ gap: 20 }}>
      <div className="row wrap" style={{ gap: 12 }}>
        <div className="col grow" style={{ gap: 4 }}>
          <h3>Event manifest</h3>
          <p className="muted small">The single source of truth for this event's identity. Everyone in the workspace can open, copy and download from here.</p>
        </div>
        {published ? (
          <span className="tag lg round" style={cssVar('--c', 'var(--success)')}>
            <Icon name="verified" fill />
            Published
          </span>
        ) : (
          <span className="tag lg round" style={cssVar('--c', 'var(--warning)')}>
            <Icon name="draft" />
            Draft — Media & HR are waiting
          </span>
        )}
        {canLead(me, 'design') &&
          (published ? (
            <button className="btn text" onClick={async () => (await confirmDialog({ title: 'Move the brand kit back to draft?', confirm: 'Unpublish' })) && publish.mutate(false)}>
              Unpublish
            </button>
          ) : (
            <button className="btn" disabled={!assets.length} onClick={() => publish.mutate(true)}>
              <Icon name="publish" />
              Publish brand kit
            </button>
          ))}
      </div>
      {!conceptLocked && (
        <div className="banner info">
          <Icon name="info" />
          <span>The concept and theme are not locked yet. Design can explore, but the final identity should follow the selected theme.</span>
        </div>
      )}

      {ASSET_KINDS.map((k) => (
        <AssetSection key={k.id} kind={k.id} assets={assets.filter((a) => a.kind === k.id)} onAdd={() => setAdding(k.id)} loading={isLoading} />
      ))}

      {club.length > 0 && (
        <div className="card flat col" style={{ gap: 12 }}>
          <div className="row">
            <Icon name="corporate_fare" style={{ color: 'var(--primary)' }} />
            <h3 className="grow">Club brand (shared by every event)</h3>
          </div>
          <AssetGrid assets={club} />
        </div>
      )}
      {adding && <AssetDialog eventId={event.id} kind={adding} onClose={() => setAdding(null)} />}
    </div>
  );
}

export function AssetSection({ kind, assets, onAdd, loading }: { kind: AssetKind; assets: Asset[]; onAdd: () => void; loading?: boolean }) {
  const k = ASSET_KINDS.find((x) => x.id === kind)!;
  const canEdit = useCanEdit('assets');
  return (
    <section className="col" style={{ gap: 10 }}>
      <div className="row">
        <Icon name={k.icon} style={{ color: 'var(--text-2)' }} />
        <h4 className="grow">
          {k.plural} {assets.length > 0 && <span className="faint">· {assets.length}</span>}
        </h4>
        {canEdit && (
          <button className="btn text small" onClick={onAdd}>
            <Icon name="add" />
            Add {k.label.toLowerCase()}
          </button>
        )}
      </div>
      {assets.length ? <AssetGrid assets={assets} /> : !loading && <p className="small faint" style={{ paddingLeft: 32 }}>Nothing yet.</p>}
    </section>
  );
}

export function AssetGrid({ assets }: { assets: Asset[] }) {
  const colors = assets.filter((a) => a.kind === 'color');
  const fonts = assets.filter((a) => a.kind === 'font');
  const visual = assets.filter((a) => a.kind === 'logo' || a.kind === 'image');
  const links = assets.filter((a) => ['figma', 'template', 'document', 'link'].includes(a.kind));
  return (
    <div className="col" style={{ gap: 12 }}>
      {colors.length > 0 && (
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))' }}>
          {colors.map((a) => (
            <ColorSwatch key={a.id} a={a} />
          ))}
        </div>
      )}
      {fonts.length > 0 && (
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))' }}>
          {fonts.map((a) => (
            <FontCard key={a.id} a={a} />
          ))}
        </div>
      )}
      {visual.length > 0 && (
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' }}>
          {visual.map((a) => (
            <VisualCard key={a.id} a={a} />
          ))}
        </div>
      )}
      {links.length > 0 && (
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
          {links.map((a) => (
            <LinkCard key={a.id} a={a} />
          ))}
        </div>
      )}
    </div>
  );
}

function AssetMenu({ a }: { a: Asset }) {
  const del = useMut(() => api.del(`/assets/${a.id}`), { invalidate: ['assets'], success: 'Asset removed' });
  const canEdit = useCanEdit('assets');
  if (!canEdit) return null;
  return <IconButton icon="delete" size="xs" label="Remove" onClick={async () => (await confirmDialog({ title: `Remove “${a.name}”?`, confirm: 'Remove', danger: true })) && del.mutate(undefined)} />;
}

function ColorSwatch({ a }: { a: Asset }) {
  return (
    <div className="swatch" onClick={() => copy(a.value, 'Color copied')} title="Click to copy">
      <div className="chip-color" style={{ background: a.value }} />
      <div className="info">
        <div className="row">
          <span className="strong grow ellipsis">{a.name}</span>
          <span onClick={(e) => e.stopPropagation()}>
            <AssetMenu a={a} />
          </span>
        </div>
        <span className="mono small muted">{a.value.toUpperCase()}</span>
      </div>
    </div>
  );
}

function FontCard({ a }: { a: Asset }) {
  useGoogleFont(a.value || a.name);
  const fam = a.value || a.name;
  return (
    <div className="card tight col" style={{ gap: 6 }}>
      <div className="row">
        <span className="grow" style={{ fontFamily: `'${fam}', var(--font)`, fontSize: 40, lineHeight: '48px' }}>
          Aa
        </span>
        <AssetMenu a={a} />
      </div>
      <span style={{ fontFamily: `'${fam}', var(--font)`, fontSize: 18 }} className="ellipsis">
        GDG on Campus ENSIA
      </span>
      <div className="row small">
        <span className="strong grow">{a.name}</span>
        <button className="btn text small" onClick={() => copy(fam, 'Font copied')}>
          Copy
        </button>
        <a className="btn text small" href={`https://fonts.google.com/specimen/${encodeURIComponent(fam).replace(/%20/g, '+')}`} target="_blank" rel="noreferrer">
          Get it
        </a>
      </div>
      {a.notes && <span className="small faint">{a.notes}</span>}
    </div>
  );
}

function VisualCard({ a }: { a: Asset }) {
  return (
    <div className="card tight col" style={{ gap: 8, padding: 10 }}>
      <div className="asset-thumb">{a.url ? <img src={a.url} alt={a.name} /> : <Icon name="image" size={40} className="faint" />}</div>
      <div className="row">
        <span className="col grow" style={{ gap: 0, minWidth: 0 }}>
          <span className="strong ellipsis small">{a.name}</span>
          {a.notes && <span className="small faint ellipsis">{a.notes}</span>}
        </span>
        {a.url && (
          <a className="icon-btn xs" href={a.url} target="_blank" rel="noreferrer" title="Open / download" download>
            <Icon name="download" size={16} />
          </a>
        )}
        <AssetMenu a={a} />
      </div>
    </div>
  );
}

function LinkCard({ a }: { a: Asset }) {
  const k = ASSET_KINDS.find((x) => x.id === a.kind)!;
  const isFigma = /figma\.com/.test(a.url);
  return (
    <a className="card tight click row" href={a.url || undefined} target="_blank" rel="noreferrer" style={{ textDecoration: 'none', color: 'inherit' }}>
      <span className="dept-icon md" style={cssVar('--c', isFigma ? '#A259FF' : '#4285F4')}>
        <Icon name={k.icon} />
      </span>
      <span className="col grow" style={{ gap: 0, minWidth: 0 }}>
        <span className="strong ellipsis">{a.name}</span>
        <span className="small faint ellipsis">{a.notes || a.url.replace(/^https?:\/\//, '')}</span>
      </span>
      <Icon name="open_in_new" size={18} className="faint" />
      <span onClick={(e) => e.preventDefault()}>
        <AssetMenu a={a} />
      </span>
    </a>
  );
}

export function AssetDialog({ eventId, kind: initial, onClose }: { eventId: number | null; kind: AssetKind; onClose: () => void }) {
  const [kind, setKind] = useState<AssetKind>(initial);
  const [f, setF] = useState({ name: '', value: kind === 'color' ? '#4285F4' : '', url: '', notes: '' });
  const [uploading, setUploading] = useState(false);
  const [over, setOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const create = useMut(() => api.post('/assets', { eventId, kind, ...f, name: f.name || f.value || 'Untitled' }), { invalidate: ['assets'], success: 'Added to the brand kit', onSuccess: onClose });
  const needsUpload = kind === 'logo' || kind === 'image' || kind === 'document' || kind === 'template';

  const upload = async (file: File) => {
    setUploading(true);
    try {
      const r = await api.upload(file);
      setF((x) => ({ ...x, url: r.url, name: x.name || file.name.replace(/\.[^.]+$/, '') }));
    } catch (e) {
      toast(errMsg(e));
    } finally {
      setUploading(false);
    }
  };

  const valid = kind === 'color' ? /^#[0-9a-f]{6}$/i.test(f.value) : kind === 'font' ? !!(f.value || f.name) : !!f.url || !!f.name;

  return (
    <Dialog
      title="Add to the brand kit"
      icon="palette"
      onClose={onClose}
      onSubmit={() => valid && create.mutate(undefined)}
      actions={
        <>
          <button type="button" className="btn text" onClick={onClose}>
            Cancel
          </button>
          <button className="btn" disabled={!valid || uploading || create.isPending}>
            Add
          </button>
        </>
      }
    >
      <div className="row wrap" style={{ gap: 6 }}>
        {ASSET_KINDS.map((k) => (
          <button type="button" key={k.id} className={`chip ${kind === k.id ? 'selected' : ''}`} onClick={() => setKind(k.id)}>
            <Icon name={k.icon} />
            {k.label}
          </button>
        ))}
      </div>
      {kind === 'color' && (
        <div className="row" style={{ gap: 12 }}>
          <input type="color" value={/^#[0-9a-f]{6}$/i.test(f.value) ? f.value : '#4285f4'} onChange={(e) => setF({ ...f, value: e.target.value })} style={{ width: 64, height: 64, border: 'none', background: 'none', cursor: 'pointer' }} />
          <Field label="Hex" className="grow">
            <input className="input mono" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} placeholder="#4285F4" />
          </Field>
        </div>
      )}
      {kind === 'font' && (
        <Field label="Font family" hint="Google Fonts families get a live preview, e.g. “Google Sans”, “Poppins”, “Space Grotesk”.">
          <input className="input" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} placeholder="Google Sans" />
        </Field>
      )}
      <Field label="Name">
        <input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={kind === 'color' ? 'Primary blue' : kind === 'logo' ? 'Logo — horizontal, dark' : 'Name'} />
      </Field>
      {kind !== 'color' && kind !== 'font' && (
        <>
          {needsUpload && (
            <div
              className={`drop-zone ${over ? 'over' : ''}`}
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(true);
              }}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setOver(false);
                const file = e.dataTransfer.files[0];
                if (file) upload(file);
              }}
            >
              <input ref={fileRef} type="file" hidden accept="image/*,.pdf,.svg,.zip" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
              {uploading ? (
                'Uploading…'
              ) : f.url.startsWith('/uploads/') ? (
                <span className="row">
                  <Icon name="check_circle" className="ok" /> Uploaded — click to replace
                </span>
              ) : (
                <span className="col" style={{ alignItems: 'center', gap: 4 }}>
                  <Icon name="upload" size={28} />
                  Drop a file or click to upload (PNG, SVG, JPG, PDF, ZIP · 15 MB)
                </span>
              )}
            </div>
          )}
          <Field label={needsUpload ? 'Or paste a link' : kind === 'figma' ? 'Figma link' : 'Link'}>
            <input className="input" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder={kind === 'figma' ? 'https://www.figma.com/design/…' : 'https://…'} />
          </Field>
        </>
      )}
      <Field label="Notes (optional)">
        <input className="input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="When to use it, sizes, do & don't…" />
      </Field>
    </Dialog>
  );
}
