import { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CalendarPlus, Dices, Eye, EyeOff, Power, Save, Smartphone, Trash2, Unplug, X } from 'lucide-react';
import { del, get, patch, post } from '../lib/api';
import type { DayTraffic, FanOut, NodeInfo, UserDetail } from '../lib/types';
import { addDays, ago, bytes, bytesShort, date, dateShort, dateTime, daysLeft, num, flag, fromDateInput, PROTOCOLS, randomPassword, toDateInput } from '../lib/format';
import { Avatar, Badge, Button, Card, CopyButton, Drawer, Empty, Field, Input, PageLoader, Tabs, Textarea, Toggle, useUi, ErrorBox } from '../components/ui';
import { ExpiryText, StatusBadge } from './Users';

type Tab = 'overview' | 'sessions' | 'devices' | 'history' | 'settings';

export default function UserDrawer({ username, nodes, onClose, onChanged }: { username: string | null; nodes: NodeInfo[]; onClose: () => void; onChanged: () => void }) {
  const [data, setData] = useState<FanOut<UserDetail>[] | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('overview');

  const load = async (u: string) => {
    try {
      setError('');
      setData(await get<FanOut<UserDetail>[]>(`/users/${encodeURIComponent(u)}`));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error');
    }
  };

  useEffect(() => {
    setData(null);
    setTab('overview');
    if (username) void load(username);
  }, [username]);

  const found = (data || []).filter((r) => r.ok && r.data);
  const u = found[0]?.data;

  const merged = useMemo(() => {
    const series = new Map<string, DayTraffic>();
    for (const r of found)
      for (const d of r.data!.series) {
        const e = series.get(d.day) || { day: d.day, up: 0, down: 0 };
        e.up += d.up;
        e.down += d.down;
        series.set(d.day, e);
      }
    const s = [...series.values()].sort((a, b) => a.day.localeCompare(b.day));
    return {
      series: s,
      total: s.reduce((a, d) => a + d.up + d.down, 0),
      sessions: found.flatMap((r) => r.data!.sessions.map((x) => ({ ...x, node: r.node }))),
      devices: found.flatMap((r) => r.data!.devices.map((x) => ({ ...x, node: r.node }))),
      history: found
        .flatMap((r) => r.data!.history.map((x) => ({ ...x, node: r.node })))
        .sort((a, b) => (b.start || '').localeCompare(a.start || '')),
    };
  }, [data]);

  const refresh = () => {
    if (username) void load(username);
    onChanged();
  };

  return (
    <Drawer open={!!username} onClose={onClose}>
      <div className="sticky top-0 z-10 border-b border-line bg-white/95 backdrop-blur px-6 pt-5 pb-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Avatar name={username || '?'} className="h-12 w-12 text-base" />
            <div className="min-w-0">
              <h2 className="text-xl font-extrabold ltr text-start truncate">{username}</h2>
              {u && (
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <StatusBadge status={u.status} />
                  {merged.sessions.length > 0 && <Badge tone="green">{num(merged.sessions.length)} live sessions</Badge>}
                  <span className="text-lg">{found.map((r) => flag(r.node.countryCode)).join(' ')}</span>
                </div>
              )}
            </div>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose}>
            <X className="h-5 w-5" />
          </Button>
        </div>
        {u && (
          <div className="mt-4 overflow-x-auto">
            <Tabs<Tab>
              value={tab}
              onChange={setTab}
              items={[
                { value: 'overview', label: 'Overview' },
                { value: 'sessions', label: 'Sessions', count: merged.sessions.length },
                { value: 'devices', label: 'Devices', count: merged.devices.length },
                { value: 'history', label: 'History' },
                { value: 'settings', label: 'Settings' },
              ]}
            />
          </div>
        )}
      </div>

      <div className="p-6 space-y-4">
        {error && <ErrorBox message={error} onRetry={() => username && load(username)} />}
        {!data && !error && <PageLoader />}
        {u && tab === 'overview' && <OverviewTab u={u} merged={merged} found={found} />}
        {u && tab === 'sessions' && <SessionsTab username={username!} sessions={merged.sessions} onDone={refresh} />}
        {u && tab === 'devices' && <DevicesTab devices={merged.devices} maxDevices={u.maxDevices} onDone={refresh} />}
        {u && tab === 'history' && <HistoryTab history={merged.history} />}
        {u && tab === 'settings' && <SettingsTab u={u} nodes={nodes} onDone={refresh} onDeleted={() => { onChanged(); onClose(); }} />}
      </div>
    </Drawer>
  );
}

type Merged = { series: DayTraffic[]; total: number };

function OverviewTab({ u, merged, found }: { u: UserDetail; merged: Merged; found: FanOut<UserDetail>[] }) {
  const [show, setShow] = useState(false);
  const left = daysLeft(u.expiresAt);
  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Expires" value={<ExpiryText iso={u.expiresAt} />} />
        <Stat label="30-day usage" value={bytes(merged.total)} />
        <Stat label="Devices" value={`${num(u.devices.length)} / ${num(u.maxDevices)}`} />
        <Stat label="Last seen" value={ago(u.lastSeen)} />
      </div>
      {left !== null && left >= 0 && left <= 3 && (
        <div className="rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800">This account expires in less than {num(left + 1)} days.</div>
      )}

      <Card className="p-5">
        <p className="text-[13px] text-muted mb-3">Credentials</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex items-center justify-between rounded-xl bg-canvas px-4 py-2.5">
            <div>
              <p className="text-[11px] text-muted">Username</p>
              <p className="font-brand font-semibold ltr">{u.username}</p>
            </div>
            <CopyButton text={u.username} />
          </div>
          <div className="flex items-center justify-between rounded-xl bg-canvas px-4 py-2.5">
            <div>
              <p className="text-[11px] text-muted">Password</p>
              <p className="font-brand font-semibold ltr">{show ? u.password : '••••••••••'}</p>
            </div>
            <div className="flex">
              <Button variant="ghost" size="icon" onClick={() => setShow(!show)}>
                {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </Button>
              <CopyButton text={u.password} />
            </div>
          </div>
        </div>
        {u.note && <p className="mt-3 rounded-xl bg-blush-100/50 px-4 py-2.5 text-sm">{u.note}</p>}
        <p className="mt-3 text-xs text-muted">Created {date(u.createdAt)}</p>
      </Card>

      <Card className="p-5">
        <p className="text-[13px] text-muted mb-3">Daily usage</p>
        <div className="h-56" dir="ltr">
          <ResponsiveContainer>
            <BarChart data={merged.series} margin={{ top: 5, right: 5, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="#EEE6EA" vertical={false} />
              <XAxis dataKey="day" tickFormatter={dateShort} tick={{ fontSize: 10, fill: '#8B7A86' }} axisLine={false} tickLine={false} minTickGap={20} />
              <YAxis tickFormatter={bytesShort} tick={{ fontSize: 10, fill: '#8B7A86' }} axisLine={false} tickLine={false} width={48} />
              <Tooltip
                cursor={{ fill: '#F5EBF1' }}
                formatter={(v: number, n: string) => [bytes(v), n === 'down' ? 'Download' : 'Upload']}
                labelFormatter={(l: string) => dateShort(l)}
                contentStyle={{ borderRadius: 12, border: '1px solid #EEE6EA', fontFamily: 'inherit' }}
              />
              <Bar dataKey="down" stackId="a" fill="#7B4A6A" radius={[0, 0, 0, 0]} />
              <Bar dataKey="up" stackId="a" fill="#E27A9F" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>

      {found.length > 1 && (
        <Card className="p-5">
          <p className="text-[13px] text-muted mb-3">Status per server</p>
          <div className="space-y-2">
            {found.map((r) => (
              <div key={r.node.id} className="flex items-center justify-between text-sm">
                <span>{flag(r.node.countryCode)} {r.node.name}</span>
                <StatusBadge status={r.data!.status} />
              </div>
            ))}
          </div>
        </Card>
      )}
    </>
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <Card className="p-4">
      <p className="text-[11px] text-muted">{label}</p>
      <div className="mt-1.5 text-[15px] font-bold num">{value}</div>
    </Card>
  );
}

function SessionsTab({ username, sessions, onDone }: { username: string; sessions: (UserDetail['sessions'][number] & { node: NodeInfo })[]; onDone: () => void }) {
  const { toast, confirm } = useUi();
  const [busy, setBusy] = useState(false);
  const kick = async () => {
    if (!(await confirm({ title: 'Disconnect all', text: 'All active sessions of this user on every server will be closed. The user can reconnect.', confirm: 'Disconnect', danger: true }))) return;
    setBusy(true);
    try {
      await post(`/users/${encodeURIComponent(username)}/kick`);
      toast('success', 'Sessions closed');
      onDone();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Error');
    } finally {
      setBusy(false);
    }
  };
  if (!sessions.length) return <Card><Empty icon={<Unplug className="h-6 w-6" />} title="No active sessions" /></Card>;
  return (
    <>
      <div className="flex justify-end">
        <Button variant="danger" size="sm" loading={busy} icon={<Unplug className="h-4 w-4" />} onClick={kick}>Disconnect all</Button>
      </div>
      {sessions.map((s) => (
        <Card key={`${s.node.id}-${s.id}`} className="p-4">
          <div className="flex items-center justify-between">
            <Badge tone="plum">{(PROTOCOLS[s.protocol] || PROTOCOLS.other).label}</Badge>
            <span className="text-xs text-muted">{flag(s.node.countryCode)} {s.node.name}</span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            <KV k="Client IP" v={<span className="ltr">{s.clientIp || '—'}</span>} />
            <KV k="Tunnel IP" v={<span className="ltr">{s.vpnIp || '—'}</span>} />
            <KV k="Since" v={ago(s.since)} />
            <KV k="Traffic" v={bytes(s.up + s.down)} />
          </div>
        </Card>
      ))}
    </>
  );
}

function KV({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div>
      <p className="text-[11px] text-muted">{k}</p>
      <p className="mt-0.5 font-medium num">{v}</p>
    </div>
  );
}

function DevicesTab({ devices, maxDevices, onDone }: { devices: (UserDetail['devices'][number] & { node: NodeInfo })[]; maxDevices: number; onDone: () => void }) {
  const { toast, confirm } = useUi();
  const revoke = async (d: (typeof devices)[number]) => {
    if (!(await confirm({ title: 'Remove device', text: "This device's WireGuard key will be revoked. The app re-registers on its next connection (if the user is active).", confirm: 'Delete', danger: true }))) return;
    try {
      await del(`/nodes/${d.node.id}/agent/devices/${encodeURIComponent(d.label)}`);
      toast('success', 'Device removed');
      onDone();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Error');
    }
  };
  if (!devices.length) return <Card><Empty icon={<Smartphone className="h-6 w-6" />} title="No devices registered" text={`Device limit for this user: ${num(maxDevices)}.`} /></Card>;
  return (
    <>
      {devices.map((d) => (
        <Card key={`${d.node.id}-${d.label}`} className="p-4">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-plum-50 text-plum-600">
              <Smartphone className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-semibold ltr text-start truncate">{d.deviceId || d.label}</p>
              <p className="text-xs text-muted">
                {flag(d.node.countryCode)} {d.node.name} · <span className="ltr">{d.ip}</span>
              </p>
            </div>
            {d.active ? <Badge tone="green" dot>Active</Badge> : <Badge>Idle</Badge>}
            <Button variant="ghost" size="icon" onClick={() => revoke(d)} title="Delete">
              <Trash2 className="h-4 w-4 text-red-500" />
            </Button>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-sm">
            <KV k="Last handshake" v={ago(d.latestHandshake)} />
            <KV k="Received" v={bytes(d.down)} />
            <KV k="Sent" v={bytes(d.up)} />
          </div>
        </Card>
      ))}
    </>
  );
}

function HistoryTab({ history }: { history: (UserDetail['history'][number] & { node: NodeInfo })[] }) {
  if (!history.length) return <Card><Empty icon={<CalendarPlus className="h-6 w-6" />} title="No history yet" text="IKEv2, OpenVPN and Cisco sessions are listed here." /></Card>;
  return (
    <Card className="overflow-hidden">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-xs text-muted bg-canvas/60">
            <th className="px-4 py-2.5 text-start font-medium">Protocol</th>
            <th className="px-4 py-2.5 text-start font-medium">Start</th>
            <th className="px-4 py-2.5 text-start font-medium hidden sm:table-cell">End</th>
            <th className="px-4 py-2.5 text-start font-medium">Traffic</th>
          </tr>
        </thead>
        <tbody>
          {history.map((h, i) => (
            <tr key={i} className="border-t border-line">
              <td className="px-4 py-2.5">
                <span className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full" style={{ background: (PROTOCOLS[h.protocol] || PROTOCOLS.other).color }} />
                  {(PROTOCOLS[h.protocol] || PROTOCOLS.other).label}
                </span>
                <span className="block text-[11px] text-muted ltr text-start">{h.clientIp}</span>
              </td>
              <td className="px-4 py-2.5 num">{dateTime(h.start)}</td>
              <td className="px-4 py-2.5 num hidden sm:table-cell">{h.stop ? dateTime(h.stop) : <Badge tone="green">Active</Badge>}</td>
              <td className="px-4 py-2.5 num">{bytes(h.up + h.down)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function SettingsTab({ u, onDone, onDeleted }: { u: UserDetail; nodes: NodeInfo[]; onDone: () => void; onDeleted: () => void }) {
  const { toast, confirm } = useUi();
  const [expiry, setExpiry] = useState(toDateInput(u.expiresAt));
  const [maxDevices, setMaxDevices] = useState(String(u.maxDevices));
  const [note, setNote] = useState(u.note);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState('');
  const path = `/users/${encodeURIComponent(u.username)}`;

  const run = async (key: string, fn: () => Promise<unknown>, msg: string) => {
    setBusy(key);
    try {
      const r = (await fn()) as { results?: { name: string; ok: boolean; error?: string }[] } | undefined;
      const failed = r?.results?.filter((x) => !x.ok) || [];
      if (failed.length) toast('error', `Failed on ${failed.map((f) => f.name).join(', ')}: ${failed[0].error}`);
      else toast('success', msg);
      onDone();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Error');
    } finally {
      setBusy('');
    }
  };

  const extend = (days: number) => run(`ext${days}`, () => patch(path, { expiresAt: addDays(u.expiresAt, days), disabled: false }), `${num(days)} days added`);

  return (
    <>
      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="font-bold">Account status</p>
            <p className="text-xs text-muted mt-0.5">Disabled users cannot connect and their sessions are closed.</p>
          </div>
          <Toggle
            checked={!u.disabled}
            disabled={!!busy}
            onChange={(v) => run('toggle', () => patch(path, { disabled: !v }), v ? 'User enabled' : 'User disabled')}
          />
        </div>
      </Card>

      <Card className="p-5 space-y-4">
        <p className="font-bold">Quick extend</p>
        <div className="flex flex-wrap gap-2">
          {[7, 30, 90, 365].map((d) => (
            <Button key={d} variant="soft" size="sm" loading={busy === `ext${d}`} icon={<CalendarPlus className="h-3.5 w-3.5" />} onClick={() => extend(d)}>
              {d === 365 ? '1 year' : `${num(d)} days`}
            </Button>
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Expiry date" hint={expiry ? date(fromDateInput(expiry)) : 'Leave empty for no expiry'}>
            <Input type="date" className="ltr" value={expiry} onChange={(e) => setExpiry(e.target.value)} />
          </Field>
          <Field label="Max devices">
            <Input type="number" min={1} max={100} className="ltr" value={maxDevices} onChange={(e) => setMaxDevices(e.target.value)} />
          </Field>
        </div>
        <Field label="Note">
          <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div className="flex justify-end">
          <Button
            loading={busy === 'save'}
            icon={<Save className="h-4 w-4" />}
            onClick={() => run('save', () => patch(path, { expiresAt: fromDateInput(expiry), maxDevices: Number(maxDevices), note }), 'Saved')}
          >
            Save changes
          </Button>
        </div>
      </Card>

      <Card className="p-5 space-y-3">
        <p className="font-bold">Change password</p>
        <p className="text-xs text-muted">Changing the password signs the user out of every session and app.</p>
        <div className="flex gap-2">
          <Input className="ltr font-brand" placeholder="New password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <Button variant="soft" size="icon" className="h-10 w-10 shrink-0" onClick={() => setPassword(randomPassword(12))}>
            <Dices className="h-4 w-4" />
          </Button>
          <Button
            disabled={password.length < 6}
            loading={busy === 'pw'}
            onClick={() => run('pw', () => patch(path, { password }), 'Password changed').then(() => setPassword(''))}
          >
            Change
          </Button>
        </div>
      </Card>

      <Card className="p-5 border-red-100">
        <p className="font-bold text-red-700">Danger zone</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="secondary" loading={busy === 'kick'} icon={<Power className="h-4 w-4" />} onClick={() => run('kick', () => post(`${path}/kick`), 'Sessions closed')}>
            Disconnect all
          </Button>
          <Button
            variant="danger"
            loading={busy === 'del'}
            icon={<Trash2 className="h-4 w-4" />}
            onClick={async () => {
              if (!(await confirm({ title: `Delete ${u.username}`, text: 'The user, their devices and sessions are removed from every server. This cannot be undone.', confirm: 'Delete user', danger: true }))) return;
              setBusy('del');
              try {
                await del(path);
                toast('success', 'User deleted');
                onDeleted();
              } catch (e) {
                toast('error', e instanceof Error ? e.message : 'Error');
                setBusy('');
              }
            }}
          >
            Delete user
          </Button>
        </div>
      </Card>
    </>
  );
}
