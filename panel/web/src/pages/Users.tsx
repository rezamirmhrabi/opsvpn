import { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  CalendarPlus,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Dices,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  UserPlus,
  Users as UsersIcon,
} from 'lucide-react';
import { del, get, patch, post } from '../lib/api';
import type { MergedUser, NodeInfo, NodeUser } from '../lib/types';
import { addDays, ago, bytes, date, daysLeft, fa, flag, fromDateInput, randomPassword, randomUsername } from '../lib/format';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CopyButton,
  cx,
  Empty,
  ErrorBox,
  Field,
  Input,
  Modal,
  PageLoader,
  Select,
  StatusDot,
  Tabs,
  Textarea,
  useAsync,
  useUi,
} from '../components/ui';
import { PageHeader } from '../components/Layout';
import UserDrawer from './UserDrawer';

export interface Row {
  username: string;
  primary: NodeUser;
  nodeIds: string[];
  status: NodeUser['status'];
  online: number;
  devices: number;
  traffic: number;
  lastSeen: string | null;
}

function toRow(u: MergedUser): Row {
  const list = Object.values(u.nodes);
  const primary = list[0];
  const lastSeen = list.map((n) => n.lastSeen).filter(Boolean).sort().pop() || null;
  return {
    username: u.username,
    primary,
    nodeIds: Object.keys(u.nodes),
    status: list.some((n) => n.status === 'active') ? 'active' : list.some((n) => n.status === 'expired') ? 'expired' : 'disabled',
    online: list.reduce((a, n) => a + n.online, 0),
    devices: list.reduce((a, n) => a + n.devices, 0),
    traffic: list.reduce((a, n) => a + n.traffic30d.up + n.traffic30d.down, 0),
    lastSeen,
  };
}

export function StatusBadge({ status }: { status: NodeUser['status'] }) {
  if (status === 'active') return <Badge tone="green" dot>فعال</Badge>;
  if (status === 'expired') return <Badge tone="amber" dot>منقضی</Badge>;
  return <Badge tone="red" dot>غیرفعال</Badge>;
}

export function ExpiryText({ iso }: { iso: string | null }) {
  const d = daysLeft(iso);
  if (d === null) return <span className="text-muted">نامحدود</span>;
  if (d < 0) return <span className="text-red-600">{date(iso)}</span>;
  return (
    <span className={cx(d <= 3 ? 'text-amber-600 font-semibold' : '')}>
      {fa(d)} روز
      <span className="block text-[11px] font-normal text-muted">{date(iso)}</span>
    </span>
  );
}

const PAGE = 20;
type Filter = 'all' | 'online' | 'active' | 'expiring' | 'expired' | 'disabled';

export default function UsersPage() {
  const { data, error, loading, reload } = useAsync(() => get<{ nodes: NodeInfo[]; users: MergedUser[] }>('/users'), [], 30000);
  const { toast, confirm } = useUi();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [nodeFilter, setNodeFilter] = useState('');
  const [sort, setSort] = useState<'name' | 'traffic' | 'expiry' | 'recent'>('recent');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [createOpen, setCreateOpen] = useState(false);
  const [openUser, setOpenUser] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const rows = useMemo(() => (data?.users || []).map(toRow), [data]);
  const counts = useMemo(() => {
    const c = { all: rows.length, online: 0, active: 0, expiring: 0, expired: 0, disabled: 0 };
    for (const r of rows) {
      if (r.online) c.online++;
      if (r.status === 'active') c.active++;
      if (r.status === 'expired') c.expired++;
      if (r.status === 'disabled') c.disabled++;
      const d = daysLeft(r.primary.expiresAt);
      if (r.status === 'active' && d !== null && d <= 3) c.expiring++;
    }
    return c;
  }, [rows]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    const list = rows.filter((r) => {
      if (s && !r.username.toLowerCase().includes(s) && !r.primary.note.toLowerCase().includes(s)) return false;
      if (nodeFilter && !r.nodeIds.includes(nodeFilter)) return false;
      if (filter === 'online') return r.online > 0;
      if (filter === 'expiring') {
        const d = daysLeft(r.primary.expiresAt);
        return r.status === 'active' && d !== null && d <= 3;
      }
      if (filter !== 'all') return r.status === filter;
      return true;
    });
    const exp = (r: Row) => (r.primary.expiresAt ? new Date(r.primary.expiresAt).getTime() : Infinity);
    list.sort((a, b) => {
      if (sort === 'name') return a.username.localeCompare(b.username);
      if (sort === 'traffic') return b.traffic - a.traffic;
      if (sort === 'expiry') return exp(a) - exp(b);
      return (b.primary.createdAt || '').localeCompare(a.primary.createdAt || '');
    });
    return list;
  }, [rows, q, filter, nodeFilter, sort]);

  useEffect(() => setPage(0), [q, filter, nodeFilter, sort]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const pageRows = filtered.slice(page * PAGE, page * PAGE + PAGE);
  const nodes = data?.nodes || [];
  const nodeById = Object.fromEntries(nodes.map((n) => [n.id, n]));
  const allOnPage = pageRows.length > 0 && pageRows.every((r) => selected.has(r.username));

  const bulk = async (action: 'disable' | 'enable' | 'extend' | 'delete') => {
    const names = [...selected];
    if (!names.length) return;
    const labels = { disable: 'غیرفعال‌سازی', enable: 'فعال‌سازی', extend: 'تمدید ۳۰ روزه', delete: 'حذف' };
    const ok = await confirm({
      title: `${labels[action]} ${fa(names.length)} کاربر`,
      text: action === 'delete' ? 'این کاربران از همه سرورها حذف می‌شوند و قابل بازگشت نیست.' : 'این عملیات روی همه سرورها اعمال می‌شود.',
      confirm: labels[action],
      danger: action === 'delete' || action === 'disable',
    });
    if (!ok) return;
    setBusy(true);
    let fail = 0;
    for (const u of names) {
      const row = rows.find((r) => r.username === u);
      try {
        const path = `/users/${encodeURIComponent(u)}`;
        if (action === 'delete') await del(path);
        else if (action === 'extend') await patch(path, { expiresAt: addDays(row?.primary.expiresAt ?? null, 30), disabled: false });
        else await patch(path, { disabled: action === 'disable' });
      } catch {
        fail++;
      }
    }
    setBusy(false);
    setSelected(new Set());
    toast(fail ? 'error' : 'success', fail ? `${fa(fail)} مورد ناموفق بود` : 'انجام شد');
    void reload(true);
  };

  if (loading && !data) return <PageLoader />;

  return (
    <div className="space-y-5 animate-fade-in">
      <PageHeader
        title="کاربران"
        subtitle={`${fa(rows.length)} کاربر روی ${fa(nodes.length)} سرور`}
        actions={
          <>
            <Button variant="secondary" size="icon" onClick={() => reload()} title="بروزرسانی">
              <RefreshCw className="h-4 w-4" />
            </Button>
            <Button icon={<UserPlus className="h-4 w-4" />} onClick={() => setCreateOpen(true)} disabled={!nodes.length}>
              کاربر جدید
            </Button>
          </>
        }
      />
      {error && <ErrorBox message={error} onRetry={reload} />}
      {nodes.filter((n) => n.ok === false).map((n) => (
        <ErrorBox key={n.id} message={`سرور «${n.name}» در دسترس نیست: ${n.error}`} />
      ))}

      <Card>
        <div className="flex flex-col gap-3 border-b border-line p-4 xl:flex-row xl:items-center xl:justify-between">
          <Tabs<Filter>
            value={filter}
            onChange={setFilter}
            items={[
              { value: 'all', label: 'همه', count: counts.all },
              { value: 'online', label: 'آنلاین', count: counts.online },
              { value: 'active', label: 'فعال', count: counts.active },
              { value: 'expiring', label: 'رو به انقضا', count: counts.expiring },
              { value: 'expired', label: 'منقضی', count: counts.expired },
              { value: 'disabled', label: 'غیرفعال', count: counts.disabled },
            ]}
          />
          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-48">
              <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <Input placeholder="جستجوی نام یا یادداشت…" className="ps-9" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            {nodes.length > 1 && (
              <Select className="w-auto" value={nodeFilter} onChange={(e) => setNodeFilter(e.target.value)}>
                <option value="">همه سرورها</option>
                {nodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {flag(n.countryCode)} {n.name}
                  </option>
                ))}
              </Select>
            )}
            <Select className="w-auto" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
              <option value="recent">جدیدترین</option>
              <option value="name">نام</option>
              <option value="traffic">بیشترین مصرف</option>
              <option value="expiry">نزدیک‌ترین انقضا</option>
            </Select>
          </div>
        </div>

        {selected.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-line bg-plum-50/60 px-4 py-2.5 animate-fade-in">
            <span className="text-sm font-semibold text-plum-700 me-2">{fa(selected.size)} انتخاب شده</span>
            <Button size="sm" variant="secondary" loading={busy} icon={<CalendarPlus className="h-3.5 w-3.5" />} onClick={() => bulk('extend')}>تمدید ۳۰ روز</Button>
            <Button size="sm" variant="secondary" loading={busy} icon={<CheckCircle2 className="h-3.5 w-3.5" />} onClick={() => bulk('enable')}>فعال</Button>
            <Button size="sm" variant="secondary" loading={busy} icon={<Ban className="h-3.5 w-3.5" />} onClick={() => bulk('disable')}>غیرفعال</Button>
            <Button size="sm" variant="danger" loading={busy} icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => bulk('delete')}>حذف</Button>
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>لغو</Button>
          </div>
        )}

        {filtered.length === 0 ? (
          <Empty
            icon={<UsersIcon className="h-6 w-6" />}
            title={rows.length ? 'کاربری با این فیلتر پیدا نشد' : 'هنوز کاربری ندارید'}
            text={rows.length ? undefined : 'اولین کاربر را بسازید؛ همان نام کاربری و رمز روی همه سرورهای انتخابی کار می‌کند.'}
            action={!rows.length && nodes.length ? <Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreateOpen(true)}>ساخت کاربر</Button> : undefined}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-start text-xs text-muted">
                  <th className="w-10 px-4 py-3">
                    <input
                      type="checkbox"
                      className="accent-plum-600 h-4 w-4"
                      checked={allOnPage}
                      onChange={() => {
                        const s = new Set(selected);
                        pageRows.forEach((r) => (allOnPage ? s.delete(r.username) : s.add(r.username)));
                        setSelected(s);
                      }}
                    />
                  </th>
                  <th className="px-3 py-3 text-start font-medium">کاربر</th>
                  <th className="px-3 py-3 text-start font-medium">وضعیت</th>
                  <th className="px-3 py-3 text-start font-medium">انقضا</th>
                  <th className="px-3 py-3 text-start font-medium hidden md:table-cell">دستگاه</th>
                  <th className="px-3 py-3 text-start font-medium hidden md:table-cell">مصرف ۳۰ روز</th>
                  <th className="px-3 py-3 text-start font-medium hidden lg:table-cell">آخرین اتصال</th>
                  {nodes.length > 1 && <th className="px-3 py-3 text-start font-medium hidden xl:table-cell">سرورها</th>}
                </tr>
              </thead>
              <tbody>
                {pageRows.map((r) => (
                  <tr
                    key={r.username}
                    onClick={() => setOpenUser(r.username)}
                    className={cx('cursor-pointer border-t border-line transition hover:bg-plum-50/40', selected.has(r.username) && 'bg-plum-50/60')}
                  >
                    <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        className="accent-plum-600 h-4 w-4"
                        checked={selected.has(r.username)}
                        onChange={() => {
                          const s = new Set(selected);
                          s.has(r.username) ? s.delete(r.username) : s.add(r.username);
                          setSelected(s);
                        }}
                      />
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-3">
                        <div className="relative">
                          <Avatar name={r.username} />
                          {r.online > 0 && <span className="absolute -bottom-0.5 -end-0.5 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-white" />}
                        </div>
                        <div className="min-w-0">
                          <p className="font-semibold ltr text-start truncate max-w-48">{r.username}</p>
                          {r.primary.note && <p className="text-xs text-muted truncate max-w-48">{r.primary.note}</p>}
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-col items-start gap-1">
                        <StatusBadge status={r.status} />
                        {r.online > 0 && <span className="text-[11px] text-emerald-600">{fa(r.online)} اتصال</span>}
                      </div>
                    </td>
                    <td className="px-3 py-3 num"><ExpiryText iso={r.primary.expiresAt} /></td>
                    <td className="px-3 py-3 hidden md:table-cell num">
                      {fa(r.devices)} <span className="text-muted">/ {fa(r.primary.maxDevices)}</span>
                    </td>
                    <td className="px-3 py-3 hidden md:table-cell num">{bytes(r.traffic)}</td>
                    <td className="px-3 py-3 hidden lg:table-cell text-muted">
                      {r.online > 0 ? <span className="flex items-center gap-2 text-emerald-600"><StatusDot online />هم‌اکنون</span> : ago(r.lastSeen)}
                    </td>
                    {nodes.length > 1 && (
                      <td className="px-3 py-3 hidden xl:table-cell">
                        <div className="flex gap-1 text-lg">
                          {r.nodeIds.map((id) => (
                            <span key={id} title={nodeById[id]?.name}>{flag(nodeById[id]?.countryCode)}</span>
                          ))}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {pages > 1 && (
          <div className="flex items-center justify-between border-t border-line px-4 py-3 text-sm">
            <span className="text-muted">
              {fa(page * PAGE + 1)}–{fa(Math.min(filtered.length, (page + 1) * PAGE))} از {fa(filtered.length)}
            </span>
            <div className="flex gap-1">
              <Button size="icon" variant="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>
                <ChevronRight className="h-4 w-4" />
              </Button>
              <span className="grid min-w-16 place-items-center num">{fa(page + 1)} / {fa(pages)}</span>
              <Button size="icon" variant="secondary" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </Card>

      <CreateUserModal open={createOpen} onClose={() => setCreateOpen(false)} nodes={nodes} onCreated={() => reload(true)} />
      <UserDrawer username={openUser} nodes={nodes} onClose={() => setOpenUser(null)} onChanged={() => reload(true)} />
    </div>
  );
}

// ------------------------------------------------------------------ create
const PRESETS = [
  { days: 30, label: '۱ ماه' },
  { days: 90, label: '۳ ماه' },
  { days: 180, label: '۶ ماه' },
  { days: 365, label: '۱ سال' },
  { days: 0, label: 'نامحدود' },
];

function CreateUserModal({ open, onClose, nodes, onCreated }: { open: boolean; onClose: () => void; nodes: NodeInfo[]; onCreated: () => void }) {
  const { toast } = useUi();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [days, setDays] = useState<number | 'custom'>(30);
  const [custom, setCustom] = useState('');
  const [maxDevices, setMaxDevices] = useState(2);
  const [note, setNote] = useState('');
  const [nodeIds, setNodeIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ username: string; password: string; results: { name: string; ok: boolean; error?: string }[]; expiresAt: string | null } | null>(null);

  useEffect(() => {
    if (open) {
      setUsername(randomUsername());
      setPassword(randomPassword(12));
      setDays(30);
      setCustom('');
      setMaxDevices(2);
      setNote('');
      setNodeIds(nodes.filter((n) => n.ok !== false).map((n) => n.id));
      setResult(null);
    }
  }, [open, nodes]);

  const submit = async () => {
    setLoading(true);
    try {
      const expiresAt = days === 'custom' ? fromDateInput(custom) : days ? addDays(null, days) : null;
      const r = await post<{ username: string; password: string; results: { name: string; ok: boolean; error?: string }[] }>('/users', {
        username: username.trim(),
        password,
        maxDevices,
        note: note.trim(),
        expiresAt,
        nodeIds,
      });
      setResult({ ...r, expiresAt });
      onCreated();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'خطا');
    } finally {
      setLoading(false);
    }
  };

  if (result) {
    const servers = nodes.filter((n) => result.results.some((r) => r.ok && r.name === n.name));
    const share = [
      'اطلاعات اتصال OpsVPN',
      `نام کاربری: ${result.username}`,
      `رمز عبور: ${result.password}`,
      `انقضا: ${result.expiresAt ? date(result.expiresAt) : 'نامحدود'}`,
      `تعداد دستگاه: ${maxDevices}`,
      servers.length ? `سرورها: ${servers.map((s) => new URL(s.url).hostname).join('، ')}` : '',
      'برنامه را از opsvpn.live دانلود کنید.',
    ]
      .filter(Boolean)
      .join('\n');
    return (
      <Modal open={open} onClose={onClose} title="کاربر ساخته شد" subtitle="این اطلاعات را برای کاربر بفرستید" footer={<Button onClick={onClose}>بستن</Button>}>
        <div className="rounded-3xl bg-gradient-to-br from-plum-600 to-plum-800 p-5 text-white shadow-lg">
          <div className="flex items-center justify-between">
            <span className="font-brand text-lg font-extrabold" dir="ltr">ops<span className="text-blush-300">vpn</span></span>
            <Badge tone="pink">{result.expiresAt ? `تا ${date(result.expiresAt)}` : 'نامحدود'}</Badge>
          </div>
          <div className="mt-6 space-y-3">
            {[
              ['نام کاربری', result.username],
              ['رمز عبور', result.password],
            ].map(([k, v]) => (
              <div key={k} className="flex items-center justify-between rounded-2xl bg-white/10 px-4 py-3">
                <div>
                  <p className="text-[11px] text-white/60">{k}</p>
                  <p className="font-brand text-lg font-semibold ltr">{v}</p>
                </div>
                <CopyButton text={v} className="text-white hover:bg-white/10 hover:text-white" />
              </div>
            ))}
          </div>
        </div>
        <div className="mt-4 space-y-1.5">
          {result.results.map((r) => (
            <div key={r.name} className="flex items-center justify-between text-sm">
              <span>{r.name}</span>
              {r.ok ? <Badge tone="green">ساخته شد</Badge> : <Badge tone="red">{r.error || 'ناموفق'}</Badge>}
            </div>
          ))}
        </div>
        <CopyButton text={share} label="کپی متن کامل برای ارسال" className="mt-4 w-full border border-line" />
      </Modal>
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="کاربر جدید"
      subtitle="همین اطلاعات روی همه سرورهای انتخابی ساخته می‌شود"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>انصراف</Button>
          <Button loading={loading} onClick={submit} disabled={!username || password.length < 6 || !nodeIds.length}>
            ساخت کاربر
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="نام کاربری">
            <div className="flex gap-2">
              <Input className="ltr" value={username} onChange={(e) => setUsername(e.target.value)} />
              <Button variant="soft" size="icon" className="h-10 w-10 shrink-0" onClick={() => setUsername(randomUsername())} title="تصادفی">
                <Dices className="h-4 w-4" />
              </Button>
            </div>
          </Field>
          <Field label="رمز عبور" hint="حداقل ۶ کاراکتر">
            <div className="flex gap-2">
              <Input className="ltr font-brand" value={password} onChange={(e) => setPassword(e.target.value)} />
              <Button variant="soft" size="icon" className="h-10 w-10 shrink-0" onClick={() => setPassword(randomPassword(12))} title="تصادفی">
                <Dices className="h-4 w-4" />
              </Button>
            </div>
          </Field>
        </div>

        <div>
          <p className="mb-1.5 text-[13px] font-medium text-ink/80">مدت اعتبار</p>
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <button
                key={p.days}
                onClick={() => setDays(p.days)}
                className={cx(
                  'rounded-xl border px-3.5 py-2 text-sm transition',
                  days === p.days ? 'border-plum-500 bg-plum-50 text-plum-700 font-semibold' : 'border-line hover:border-plum-200',
                )}
              >
                {p.label}
              </button>
            ))}
            <button
              onClick={() => setDays('custom')}
              className={cx('rounded-xl border px-3.5 py-2 text-sm transition', days === 'custom' ? 'border-plum-500 bg-plum-50 text-plum-700 font-semibold' : 'border-line hover:border-plum-200')}
            >
              تاریخ دلخواه
            </button>
          </div>
          {days === 'custom' && <Input type="date" className="mt-2 ltr" value={custom} onChange={(e) => setCustom(e.target.value)} />}
          {typeof days === 'number' && days > 0 && <p className="mt-1.5 text-xs text-muted">تا {date(addDays(null, days))}</p>}
        </div>

        <Field label="حداکثر دستگاه هم‌زمان (WireGuard)">
          <div className="flex items-center gap-2">
            {[1, 2, 3, 5, 10].map((n) => (
              <button
                key={n}
                onClick={() => setMaxDevices(n)}
                className={cx('h-10 w-12 rounded-xl border text-sm num transition', maxDevices === n ? 'border-plum-500 bg-plum-50 text-plum-700 font-bold' : 'border-line hover:border-plum-200')}
              >
                {fa(n)}
              </button>
            ))}
          </div>
        </Field>

        <Field label="یادداشت (اختیاری)">
          <Textarea rows={2} placeholder="مثلاً نام مشتری یا شماره تماس" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>

        {nodes.length > 1 && (
          <div>
            <p className="mb-1.5 text-[13px] font-medium text-ink/80">سرورها</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {nodes.map((n) => (
                <label key={n.id} className={cx('flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 transition', nodeIds.includes(n.id) ? 'border-plum-400 bg-plum-50/60' : 'border-line')}>
                  <input
                    type="checkbox"
                    className="accent-plum-600 h-4 w-4"
                    checked={nodeIds.includes(n.id)}
                    onChange={(e) => setNodeIds(e.target.checked ? [...nodeIds, n.id] : nodeIds.filter((x) => x !== n.id))}
                  />
                  <span className="text-lg">{flag(n.countryCode)}</span>
                  <span className="text-sm flex-1 truncate">{n.name}</span>
                  {n.ok === false && <Badge tone="red">قطع</Badge>}
                </label>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
