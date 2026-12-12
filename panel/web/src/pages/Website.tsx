import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Copy, Download, ExternalLink, FileUp, Globe, Link2, Package, Plus, Save, Star, Tag, Trash2, Undo2 } from 'lucide-react';
import { bytes, ago } from '../lib/format';
import { del, get, put, upload } from '../lib/api';
import { Badge, Button, Card, CardHeader, ErrorBox, Field, Input, PageLoader, Select, Textarea, Toggle, cx, useAsync, useUi } from '../components/ui';

export interface Plan {
  id: string;
  name: string;
  days: number;
  devices: number;
  price: number;
  oldPrice: number | null;
  currency: string;
  currencyAfter: boolean;
  badge: string;
  featured: boolean;
  features: string[];
  buyUrl: string;
  active: boolean;
}

interface SiteSettings {
  buyUrl: string;
  telegram: string;
  email: string;
  downloads: Record<'android' | 'ios' | 'windows' | 'macos' | 'chrome' | 'firefox', string>;
  stores: Record<StoreKey, string>;
}

type StoreKey = 'googlePlay' | 'appStore' | 'chromeStore' | 'firefoxStore' | 'edgeStore';

interface SiteData {
  plans: Plan[];
  settings: SiteSettings;
}

/** Form copy of a plan: numbers stay strings while being typed. */
interface PlanForm {
  key: string;
  id?: string;
  name: string;
  days: string;
  devices: string;
  price: string;
  oldPrice: string;
  currency: string;
  currencyAfter: boolean;
  badge: string;
  featured: boolean;
  features: string;
  buyUrl: string;
  active: boolean;
}

const LENGTHS = [
  { days: 7, label: '1 week' },
  { days: 30, label: '1 month' },
  { days: 90, label: '3 months' },
  { days: 180, label: '6 months' },
  { days: 365, label: '1 year' },
];

const CURRENCIES = ['$', '€', '£', 'USDT', 'Toman', 'IRR', '₺', 'AED'];

let keySeq = 0;
const toForm = (p: Plan): PlanForm => ({
  key: `k${++keySeq}`,
  id: p.id,
  name: p.name,
  days: String(p.days),
  devices: String(p.devices),
  price: String(p.price),
  oldPrice: p.oldPrice == null ? '' : String(p.oldPrice),
  currency: p.currency,
  currencyAfter: p.currencyAfter,
  badge: p.badge,
  featured: p.featured,
  features: p.features.join('\n'),
  buyUrl: p.buyUrl,
  active: p.active,
});

const blankPlan = (currency: string, currencyAfter: boolean): PlanForm => ({
  key: `k${++keySeq}`,
  name: 'New plan',
  days: '30',
  devices: '2',
  price: '0',
  oldPrice: '',
  currency,
  currencyAfter,
  badge: '',
  featured: false,
  features: '',
  buyUrl: '',
  active: true,
});

const fromForm = (f: PlanForm) => ({
  id: f.id,
  name: f.name,
  days: Number(f.days),
  devices: Number(f.devices),
  price: f.price,
  oldPrice: f.oldPrice.trim() === '' ? null : f.oldPrice,
  currency: f.currency,
  currencyAfter: f.currencyAfter,
  badge: f.badge,
  featured: f.featured,
  features: f.features.split('\n'),
  buyUrl: f.buyUrl,
  active: f.active,
});

export function lengthLabel(days: number) {
  if (days % 365 === 0) return days === 365 ? '1 year' : `${days / 365} years`;
  if (days % 30 === 0) return days === 30 ? '1 month' : `${days / 30} months`;
  if (days % 7 === 0) return days === 7 ? '1 week' : `${days / 7} weeks`;
  return `${days} days`;
}

export function formatPrice(n: number, currency: string, after: boolean) {
  const num = Number.isInteger(n) ? n.toLocaleString('en-US') : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (!currency) return num;
  return after ? `${num} ${currency}` : currency.length === 1 ? `${currency}${num}` : `${currency} ${num}`;
}

function perMonth(f: PlanForm) {
  const days = Number(f.days);
  const price = Number(f.price);
  if (!(days > 31) || !(price > 0)) return null;
  return formatPrice(Math.round((price / (days / 30)) * 100) / 100, f.currency, f.currencyAfter);
}

export default function WebsitePage() {
  const { data, error, loading, reload } = useAsync(() => get<SiteData>('/site'), []);
  if (loading && !data) return <PageLoader />;
  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Website</h1>
          <p className="mt-1 text-sm text-muted">Plans, prices and links shown on the landing page. Changes are live within a minute.</p>
        </div>
      </div>
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && (
        <>
          <PlansCard initial={data.plans} buyUrl={data.settings.buyUrl} onSaved={() => void reload(true)} />
          <FilesCard />
          <LinksCard initial={data.settings} onSaved={() => void reload(true)} />
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ plans
function PlansCard({ initial, buyUrl, onSaved }: { initial: Plan[]; buyUrl: string; onSaved: () => void }) {
  const { toast, confirm } = useUi();
  const [plans, setPlans] = useState<PlanForm[]>(() => initial.map(toForm));
  const [saved, setSaved] = useState(() => JSON.stringify(initial.map(toForm).map(fromForm)));
  const [saving, setSaving] = useState(false);
  const dirty = useMemo(() => JSON.stringify(plans.map(fromForm)) !== saved, [plans, saved]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const update = (key: string, patch: Partial<PlanForm>) => setPlans((ps) => ps.map((p) => (p.key === key ? { ...p, ...patch } : p)));
  const move = (i: number, d: -1 | 1) =>
    setPlans((ps) => {
      const next = [...ps];
      const j = i + d;
      if (j < 0 || j >= next.length) return ps;
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  const add = () => {
    const last = plans[plans.length - 1];
    setPlans([...plans, blankPlan(last?.currency || '$', last?.currencyAfter || false)]);
  };
  const duplicate = (p: PlanForm) => setPlans((ps) => {
    const i = ps.findIndex((x) => x.key === p.key);
    const copy = { ...p, key: `k${++keySeq}`, id: undefined, name: `${p.name} (copy)`, featured: false };
    return [...ps.slice(0, i + 1), copy, ...ps.slice(i + 1)];
  });
  const remove = async (p: PlanForm) => {
    if (await confirm({ title: `Delete “${p.name}”?`, text: 'It disappears from the website after you save.', confirm: 'Delete', danger: true })) {
      setPlans((ps) => ps.filter((x) => x.key !== p.key));
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      const r = await put<SiteData>('/site/plans', { plans: plans.map(fromForm) });
      setPlans(r.plans.map(toForm));
      setSaved(JSON.stringify(r.plans.map(toForm).map(fromForm)));
      toast('success', 'Plans saved — the website shows them within a minute');
      onSaved();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Error');
    } finally {
      setSaving(false);
    }
  };

  const discard = () => setPlans((JSON.parse(saved) as Plan[]).map((p) => toForm({ ...p, id: p.id ?? '', oldPrice: p.oldPrice == null ? null : Number(p.oldPrice), price: Number(p.price) })));

  return (
    <Card>
      <CardHeader
        icon={<Tag className="h-5 w-5" />}
        title="Plans & prices"
        subtitle={`${plans.filter((p) => p.active).length} shown on the website · reorder with the arrows`}
        action={
          <div className="flex flex-wrap gap-2">
            {dirty && <Button variant="ghost" icon={<Undo2 className="h-4 w-4" />} onClick={discard}>Discard</Button>}
            <Button variant="secondary" icon={<Plus className="h-4 w-4" />} onClick={add} disabled={plans.length >= 12}>Add plan</Button>
            <Button loading={saving} icon={<Save className="h-4 w-4" />} onClick={save} disabled={!dirty}>Save plans</Button>
          </div>
        }
      />
      <div className="space-y-4 px-5 pb-5">
        {dirty && <div className="rounded-xl bg-amber-50 px-4 py-2.5 text-[13px] text-amber-800 ring-1 ring-amber-600/15">You have unsaved changes.</div>}
        {!plans.length && (
          <div className="rounded-2xl border border-dashed border-line px-6 py-10 text-center text-sm text-muted">
            No plans — the pricing section is hidden on the website. <button className="font-semibold text-plum-700 hover:underline" onClick={add}>Add a plan</button>
          </div>
        )}
        {plans.map((p, i) => (
          <PlanEditor
            key={p.key}
            plan={p}
            index={i}
            count={plans.length}
            defaultBuyUrl={buyUrl}
            onChange={(patch) => update(p.key, patch)}
            onMove={(d) => move(i, d)}
            onDuplicate={() => duplicate(p)}
            onRemove={() => void remove(p)}
          />
        ))}
      </div>
    </Card>
  );
}

function PlanEditor({
  plan: p,
  index,
  count,
  defaultBuyUrl,
  onChange,
  onMove,
  onDuplicate,
  onRemove,
}: {
  plan: PlanForm;
  index: number;
  count: number;
  defaultBuyUrl: string;
  onChange: (patch: Partial<PlanForm>) => void;
  onMove: (d: -1 | 1) => void;
  onDuplicate: () => void;
  onRemove: () => void;
}) {
  const preset = LENGTHS.some((l) => String(l.days) === p.days) ? p.days : 'custom';
  const monthly = perMonth(p);
  return (
    <div className={cx('rounded-2xl border transition', p.active ? 'border-line bg-white' : 'border-dashed border-line bg-canvas/60', p.featured && p.active && 'border-plum-300 ring-4 ring-plum-50')}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="grid h-6 w-6 place-items-center rounded-lg bg-plum-50 text-xs font-bold text-plum-700">{index + 1}</span>
          <span className="truncate font-semibold">{p.name || 'Untitled'}</span>
          {!p.active && <Badge tone="gray">Hidden</Badge>}
          {p.featured && p.active && <Badge tone="plum">Highlighted</Badge>}
        </div>
        <div className="flex items-center gap-1">
          <Toggle checked={p.active} onChange={(v) => onChange({ active: v })} label={<span className="text-[13px] text-muted">Show on website</span>} />
          <span className="mx-1 h-5 w-px bg-line" />
          <Button variant="ghost" size="icon" title="Move up" disabled={index === 0} onClick={() => onMove(-1)}><ArrowUp className="h-4 w-4" /></Button>
          <Button variant="ghost" size="icon" title="Move down" disabled={index === count - 1} onClick={() => onMove(1)}><ArrowDown className="h-4 w-4" /></Button>
          <Button variant="ghost" size="icon" title="Duplicate" onClick={onDuplicate}><Copy className="h-4 w-4" /></Button>
          <Button variant="ghost" size="icon" title="Delete" className="hover:!text-red-600" onClick={onRemove}><Trash2 className="h-4 w-4" /></Button>
        </div>
      </div>

      <div className="grid gap-5 p-4 lg:grid-cols-[1fr_260px]">
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Name"><Input value={p.name} maxLength={40} onChange={(e) => onChange({ name: e.target.value })} /></Field>
            <Field label="Length" hint={preset === 'custom' ? 'Number of days' : undefined}>
              <div className="flex gap-2">
                <Select value={preset} onChange={(e) => onChange({ days: e.target.value === 'custom' ? p.days : e.target.value })}>
                  {LENGTHS.map((l) => <option key={l.days} value={String(l.days)}>{l.label}</option>)}
                  <option value="custom">Custom…</option>
                </Select>
                {preset === 'custom' && <Input className="w-24" type="number" min={1} max={3650} value={p.days} onChange={(e) => onChange({ days: e.target.value })} />}
              </div>
            </Field>
            <Field label="Devices at once"><Input type="number" min={1} max={100} value={p.devices} onChange={(e) => onChange({ devices: e.target.value })} /></Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Price"><Input inputMode="decimal" value={p.price} onChange={(e) => onChange({ price: e.target.value })} /></Field>
            <Field label="Old price" hint="Optional, shown crossed out"><Input inputMode="decimal" placeholder="—" value={p.oldPrice} onChange={(e) => onChange({ oldPrice: e.target.value })} /></Field>
            <Field label="Currency">
              <Input list="currencies" value={p.currency} maxLength={12} onChange={(e) => onChange({ currency: e.target.value })} />
            </Field>
            <Field label="Currency position">
              <Select value={p.currencyAfter ? 'after' : 'before'} onChange={(e) => onChange({ currencyAfter: e.target.value === 'after' })}>
                <option value="before">Before ($10)</option>
                <option value="after">After (10 USDT)</option>
              </Select>
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Badge" hint="e.g. Most popular, Best value — empty for none"><Input value={p.badge} maxLength={24} onChange={(e) => onChange({ badge: e.target.value })} /></Field>
            <Field label="Buy link" hint={`Empty = the site's buy link${defaultBuyUrl ? ` (${defaultBuyUrl})` : ''}`}>
              <Input className="ltr" placeholder="https://t.me/…" value={p.buyUrl} onChange={(e) => onChange({ buyUrl: e.target.value })} />
            </Field>
          </div>
          <Field label="Extra features" hint="One per line, up to 8. Devices, all servers and unlimited traffic are listed automatically.">
            <Textarea rows={2} placeholder={'Dedicated IP\nPriority support'} value={p.features} onChange={(e) => onChange({ features: e.target.value })} />
          </Field>
          <Toggle checked={p.featured} onChange={(v) => onChange({ featured: v })} label={<span className="inline-flex items-center gap-1.5 text-sm"><Star className="h-3.5 w-3.5 text-plum-600" /> Highlight this plan</span>} />
        </div>

        {/* live preview */}
        <div className={cx('relative self-start overflow-hidden rounded-2xl p-5', p.featured ? 'bg-gradient-to-br from-plum-700 to-plum-900 text-white' : 'bg-canvas ring-1 ring-line')}>
          <p className={cx('text-[11px] font-semibold uppercase tracking-wider', p.featured ? 'text-white/60' : 'text-muted')}>Preview</p>
          <div className="mt-2 flex items-center justify-between gap-2">
            <p className="font-bold">{p.name || 'Untitled'}</p>
            {p.badge && <span className={cx('rounded-full px-2 py-0.5 text-[11px] font-bold', p.featured ? 'bg-white/15' : 'bg-plum-100 text-plum-700')}>{p.badge}</span>}
          </div>
          <p className={cx('mt-1 text-xs', p.featured ? 'text-white/70' : 'text-muted')}>{Number(p.days) > 0 ? lengthLabel(Number(p.days)) : '—'}</p>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-extrabold tracking-tight">{formatPrice(Number(p.price) || 0, p.currency, p.currencyAfter)}</span>
            {p.oldPrice && Number(p.oldPrice) > Number(p.price) && (
              <span className={cx('text-sm line-through', p.featured ? 'text-white/50' : 'text-muted')}>{formatPrice(Number(p.oldPrice), p.currency, p.currencyAfter)}</span>
            )}
          </div>
          {monthly && <p className={cx('mt-1 text-xs', p.featured ? 'text-white/70' : 'text-muted')}>≈ {monthly} / month</p>}
          <ul className={cx('mt-3 space-y-1 text-xs', p.featured ? 'text-white/85' : 'text-ink/80')}>
            <li>✓ {p.devices || '?'} devices at once</li>
            <li>✓ All servers & protocols</li>
            {p.features.split('\n').filter((x) => x.trim()).slice(0, 8).map((f, i) => <li key={i}>✓ {f.trim()}</li>)}
          </ul>
        </div>
      </div>
      <datalist id="currencies">{CURRENCIES.map((c) => <option key={c} value={c} />)}</datalist>
    </div>
  );
}

// ------------------------------------------------------------------ links
function LinksCard({ initial, onSaved }: { initial: SiteSettings; onSaved: () => void }) {
  const { toast } = useUi();
  const [form, setForm] = useState<SiteSettings>(initial);
  const [saving, setSaving] = useState(false);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const dl = (k: keyof SiteSettings['downloads'], v: string) => setForm({ ...form, downloads: { ...form.downloads, [k]: v } });
  const sl = (k: StoreKey, v: string) => setForm({ ...form, stores: { ...form.stores, [k]: v } });
  const STORES: [StoreKey, string, string][] = [
    ['googlePlay', 'Google Play', 'https://play.google.com/store/apps/details?id=com.opsvpn.android'],
    ['appStore', 'App Store', 'https://apps.apple.com/app/…'],
    ['chromeStore', 'Chrome Web Store', 'https://chromewebstore.google.com/detail/…'],
    ['firefoxStore', 'Firefox Add-ons', 'https://addons.mozilla.org/firefox/addon/…'],
    ['edgeStore', 'Edge Add-ons', 'https://microsoftedge.microsoft.com/addons/detail/…'],
  ];

  const save = async () => {
    setSaving(true);
    try {
      const r = await put<SiteData>('/site/settings', form);
      setForm(r.settings);
      toast('success', 'Links saved');
      onSaved();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Error');
    } finally {
      setSaving(false);
    }
  };

  const DL: [keyof SiteSettings['downloads'], string, string][] = [
    ['android', 'Android', 'Google Play or an APK link'],
    ['ios', 'iPhone / iPad', 'App Store link'],
    ['windows', 'Windows', 'Installer download link'],
    ['macos', 'macOS', 'App Store or .pkg link'],
    ['chrome', 'Chrome / Edge', 'Chrome Web Store link'],
    ['firefox', 'Firefox', 'addons.mozilla.org link'],
  ];

  return (
    <Card>
      <CardHeader
        icon={<Globe className="h-5 w-5" />}
        title="Links"
        subtitle="Where the website's buttons go. An uploaded app file wins over its link; with neither, the site shows “Coming soon”."
        action={<Button loading={saving} icon={<Save className="h-4 w-4" />} onClick={save} disabled={!dirty}>Save links</Button>}
      />
      <div className="space-y-5 px-5 pb-5">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Buy link" hint="“Get OpsVPN” buttons and plans without their own link">
            <Input className="ltr" placeholder="https://t.me/your_bot" value={form.buyUrl} onChange={(e) => setForm({ ...form, buyUrl: e.target.value })} />
          </Field>
          <Field label="Telegram support"><Input className="ltr" placeholder="https://t.me/…" value={form.telegram} onChange={(e) => setForm({ ...form, telegram: e.target.value })} /></Field>
          <Field label="Support e-mail"><Input className="ltr" placeholder="support@…" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
        </div>
        <div>
          <p className="mb-2 flex items-center gap-2 text-[13px] font-medium text-ink/80"><Download className="h-4 w-4 text-plum-600" /> App downloads</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {DL.map(([k, label, hint]) => (
              <Field key={k} label={label} hint={hint}>
                <div className="flex gap-2">
                  <Input className="ltr" placeholder="https://…" value={form.downloads[k]} onChange={(e) => dl(k, e.target.value)} />
                  {form.downloads[k] && (
                    <a className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-line text-muted hover:text-plum-700" href={form.downloads[k]} target="_blank" rel="noopener noreferrer" title="Open">
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  )}
                </div>
              </Field>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-2 flex items-center gap-2 text-[13px] font-medium text-ink/80"><ExternalLink className="h-4 w-4 text-plum-600" /> Store badges</p>
          <p className="mb-3 text-xs text-muted">The site always shows these badges. Until a link is set the badge is greyed out with “Coming soon”; with a link it opens the store page.</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {STORES.map(([k, label, ph]) => (
              <Field key={k} label={label}>
                <div className="flex gap-2">
                  <Input className="ltr" placeholder={ph} value={form.stores?.[k] ?? ''} onChange={(e) => sl(k, e.target.value)} />
                  {form.stores?.[k] && (
                    <a className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-line text-muted hover:text-plum-700" href={form.stores[k]} target="_blank" rel="noopener noreferrer" title="Open">
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  )}
                </div>
              </Field>
            ))}
          </div>
        </div>
        <p className="flex items-center gap-2 text-xs text-muted"><Link2 className="h-3.5 w-3.5" /> The landing page reads these from <span className="ltr font-mono">/api/app/v1/site</span>.</p>
      </div>
    </Card>
  );
}

// ------------------------------------------------------------------ app files
type PlatformKey = keyof SiteSettings['downloads'];
interface AppFile {
  name: string;
  size: number;
  sha256: string;
  version: string;
  uploadedAt: string;
}
const FILE_ROWS: [PlatformKey, string, string][] = [
  ['android', 'Android', '.apk'],
  ['windows', 'Windows', '.exe,.msi,.msix,.zip'],
  ['macos', 'macOS', '.dmg,.pkg,.zip'],
  ['firefox', 'Firefox', '.xpi,.zip'],
  ['chrome', 'Chrome / Edge', '.zip,.crx'],
  ['ios', 'iPhone / iPad', '.ipa'],
];

function FilesCard() {
  const { toast, confirm } = useUi();
  const { data, reload } = useAsync(() => get<{ files: Partial<Record<PlatformKey, AppFile>> }>('/site/files'), []);
  const files = data?.files || {};
  const [busy, setBusy] = useState<PlatformKey | null>(null);
  const [progress, setProgress] = useState(0);
  const [versions, setVersions] = useState<Partial<Record<PlatformKey, string>>>({});
  const inputs = useRef<Partial<Record<PlatformKey, HTMLInputElement | null>>>({});

  const send = async (k: PlatformKey, file: File) => {
    setBusy(k);
    setProgress(0);
    try {
      const q = new URLSearchParams({ name: file.name, version: versions[k] || '' });
      await upload(`/site/files/${k}?${q}`, file, setProgress);
      toast('success', `${file.name} is live on the website`);
      setVersions((v) => ({ ...v, [k]: '' }));
      await reload(true);
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Upload failed');
    } finally {
      setBusy(null);
    }
  };
  const remove = async (k: PlatformKey, f: AppFile) => {
    if (!(await confirm({ title: 'Remove file', text: <>“{f.name}” will no longer be downloadable from the website.</>, confirm: 'Remove', danger: true }))) return;
    try {
      await del(`/site/files/${k}`);
      await reload(true);
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Error');
    }
  };

  return (
    <Card>
      <CardHeader icon={<Package className="h-5 w-5" />} title="App files" subtitle="Upload the apps here; the website's download buttons serve them directly from your server." />
      <div className="divide-y divide-line border-t border-line">
        {FILE_ROWS.map(([k, label, accept]) => {
          const f = files[k];
          const up = busy === k;
          return (
            <div key={k} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
              <div className="w-36 shrink-0">
                <p className="text-sm font-semibold">{label}</p>
                <p className="text-xs text-muted ltr">{accept.split(',').join(' ')}</p>
              </div>
              <div className="min-w-0 flex-1">
                {up ? (
                  <div>
                    <div className="h-2 overflow-hidden rounded-full bg-plum-50"><div className="h-full rounded-full bg-plum-600 transition-all" style={{ width: `${Math.round(progress * 100)}%` }} /></div>
                    <p className="mt-1 text-xs text-muted">Uploading… {Math.round(progress * 100)}%</p>
                  </div>
                ) : f ? (
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium ltr">{f.name} {f.version && <Badge tone="plum" className="ms-1">v{f.version}</Badge>}</p>
                    <p className="text-xs text-muted">{bytes(f.size)} · uploaded {ago(f.uploadedAt)} · <span className="font-mono ltr">{f.sha256.slice(0, 12)}</span></p>
                  </div>
                ) : (
                  <p className="text-sm text-muted">No file — the link below is used, or “Coming soon”.</p>
                )}
              </div>
              <Input className="!h-9 !w-28 ltr" placeholder="Version" value={versions[k] || ''} onChange={(e) => setVersions((v) => ({ ...v, [k]: e.target.value }))} disabled={!!busy} />
              <input
                ref={(el) => {
                  inputs.current[k] = el;
                }}
                type="file"
                accept={accept}
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void send(k, file);
                }}
              />
              <Button size="sm" variant="secondary" icon={<FileUp className="h-4 w-4" />} loading={up} disabled={!!busy && !up} onClick={() => inputs.current[k]?.click()}>
                {f ? 'Replace' : 'Upload'}
              </Button>
              {f && !up && (
                <>
                  <a className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-plum-50 hover:text-plum-700" href={`/api/app/v1/download/${k}`} title="Download"><Download className="h-4 w-4" /></a>
                  <button className="grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-red-50 hover:text-red-600" onClick={() => void remove(k, f)} title="Remove"><Trash2 className="h-4 w-4" /></button>
                </>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}
