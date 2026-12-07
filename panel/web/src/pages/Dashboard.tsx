import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  Activity,
  ArrowDownToLine,
  ArrowUpFromLine,
  Cpu,
  HardDrive,
  MemoryStick,
  RefreshCw,
  Server,
  Smartphone,
  TrendingUp,
  UserCheck,
  Users,
  Wifi,
} from 'lucide-react';
import { get } from '../lib/api';
import type { DayTraffic, FanOut, Overview } from '../lib/types';
import { bitrate, bytes, bytesShort, dateShort, duration, num, flag, PROTOCOLS } from '../lib/format';
import { Badge, Button, Card, CardHeader, Empty, ErrorBox, Meter, PageLoader, StatusDot, useAsync, Avatar } from '../components/ui';
import { PageHeader } from '../components/Layout';

const SERVICE_LABELS: Record<string, string> = {
  'wg-quick@wg0': 'WireGuard',
  'strongswan-starter': 'IKEv2',
  strongswan: 'IKEv2',
  'openvpn-server@server-udp': 'OpenVPN UDP',
  'openvpn-server@server-tcp': 'OpenVPN TCP',
  ocserv: 'OpenConnect',
  freeradius: 'RADIUS',
  postgresql: 'PostgreSQL',
  unbound: 'DNS',
};

function Kpi({ icon, label, value, hint, tone = 'plum' }: { icon: React.ReactNode; label: string; value: string; hint?: React.ReactNode; tone?: 'plum' | 'pink' | 'green' | 'amber' }) {
  const t = {
    plum: 'bg-plum-50 text-plum-600',
    pink: 'bg-blush-100 text-blush-600',
    green: 'bg-emerald-50 text-emerald-600',
    amber: 'bg-amber-50 text-amber-600',
  }[tone];
  return (
    <Card className="p-5 transition hover:-translate-y-0.5 hover:shadow-pop">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-[13px] text-muted">{label}</p>
          <p className="mt-2 text-[22px] sm:text-[28px] font-extrabold leading-tight num">{value}</p>
        </div>
        <div className={`grid h-11 w-11 place-items-center rounded-2xl ${t}`}>{icon}</div>
      </div>
      {hint && <div className="mt-3 text-xs text-muted">{hint}</div>}
    </Card>
  );
}

function ChartTip({ active, payload, label }: { active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-line bg-white px-3 py-2 shadow-pop text-xs">
      {label && <p className="mb-1 font-bold">{dateShort(label)}</p>}
      {payload.map((p) => (
        <p key={p.name} className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full" style={{ background: p.color }} />
          {p.name === 'down' ? 'Download' : p.name === 'up' ? 'Upload' : p.name}: <b className="num">{bytes(p.value)}</b>
        </p>
      ))}
    </div>
  );
}

export default function Dashboard() {
  const { data, error, loading, reload } = useAsync(() => get<FanOut<Overview>[]>('/overview'), [], 20000);

  const agg = useMemo(() => {
    const ok = (data || []).filter((r) => r.ok && r.data).map((r) => r.data!);
    const sum = (f: (o: Overview) => number) => ok.reduce((a, o) => a + f(o), 0);
    const series = new Map<string, DayTraffic>();
    for (const o of ok)
      for (const d of o.traffic.series) {
        const e = series.get(d.day) || { day: d.day, up: 0, down: 0 };
        e.up += d.up;
        e.down += d.down;
        series.set(d.day, e);
      }
    const protocols: Record<string, number> = {};
    for (const o of ok) for (const [k, v] of Object.entries(o.protocols)) protocols[k] = (protocols[k] || 0) + v;
    const top = new Map<string, { username: string; up: number; down: number }>();
    for (const o of ok)
      for (const u of o.topUsers) {
        const e = top.get(u.username) || { username: u.username, up: 0, down: 0 };
        e.up += u.up;
        e.down += u.down;
        top.set(u.username, e);
      }
    return {
      // users can exist on several nodes; the largest node count is a safe lower bound
      users: Math.max(0, ...ok.map((o) => o.counts.users)),
      active: Math.max(0, ...ok.map((o) => o.counts.active)),
      expiringSoon: Math.max(0, ...ok.map((o) => o.counts.expiringSoon)),
      disabled: Math.max(0, ...ok.map((o) => o.counts.disabled + o.counts.expired)),
      online: sum((o) => o.counts.onlineUsers),
      sessions: sum((o) => o.counts.sessions),
      devices: sum((o) => o.counts.devices),
      activeDevices: sum((o) => o.counts.activeDevices),
      today: { up: sum((o) => o.traffic.today.up), down: sum((o) => o.traffic.today.down) },
      last30: { up: sum((o) => o.traffic.last30.up), down: sum((o) => o.traffic.last30.down) },
      series: [...series.values()].sort((a, b) => a.day.localeCompare(b.day)),
      protocols: Object.entries(protocols).map(([k, v]) => ({ key: k, value: v })),
      top: [...top.values()].sort((a, b) => b.up + b.down - (a.up + a.down)).slice(0, 6),
      bandwidth: ok.reduce((a, o) => a + (o.system.network ? o.system.network.rxBps + o.system.network.txBps : 0), 0),
    };
  }, [data]);

  if (loading && !data) return <PageLoader />;

  const nodesOk = (data || []).filter((r) => r.ok).length;
  const nodesTotal = data?.length || 0;
  const topMax = agg.top[0] ? agg.top[0].up + agg.top[0].down : 1;

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title="Dashboard"
        subtitle={
          nodesTotal ? (
            <span className="flex items-center gap-2">
              <StatusDot online={nodesOk === nodesTotal} />
              {num(nodesOk)} of {num(nodesTotal)} server{nodesTotal === 1 ? '' : 's'} reachable · Auto-refresh every 20 s
            </span>
          ) : undefined
        }
        actions={
          <Button variant="secondary" icon={<RefreshCw className="h-4 w-4" />} onClick={() => reload()}>
            Refresh
          </Button>
        }
      />
      {error && <ErrorBox message={error} onRetry={reload} />}

      {nodesTotal === 0 ? (
        <Card>
          <Empty
            icon={<Server className="h-6 w-6" />}
            title="No servers yet"
            text="To get started, add your VPN server with the URL and panel token printed by opsvpn-enable-api.sh."
            action={
              <Link to="/servers">
                <Button>Add server</Button>
              </Link>
            }
          />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            <Kpi icon={<Users className="h-5 w-5" />} label="Total users" value={num(agg.users)} hint={<>{num(agg.active)} active · {num(agg.disabled)} disabled/expired</>} />
            <Kpi icon={<UserCheck className="h-5 w-5" />} tone="green" label="Online users" value={num(agg.online)} hint={<>{num(agg.sessions)} active sessions</>} />
            <Kpi icon={<TrendingUp className="h-5 w-5" />} tone="pink" label="Traffic today" value={bytes(agg.today.up + agg.today.down)} hint={<>Live bandwidth {bitrate(agg.bandwidth)}</>} />
            <Kpi icon={<Smartphone className="h-5 w-5" />} tone="amber" label="Devices" value={num(agg.devices)} hint={<>{num(agg.activeDevices)} active · {num(agg.expiringSoon)} expiring soon</>} />
          </div>

          <div className="grid gap-4 xl:grid-cols-3">
            <Card className="xl:col-span-2">
              <CardHeader
                icon={<Activity className="h-5 w-5" />}
                title="Traffic, last 30 days"
                subtitle={<>Total {bytes(agg.last30.up + agg.last30.down)}</>}
                action={
                  <div className="flex gap-4 text-xs">
                    <span className="flex items-center gap-1.5"><ArrowDownToLine className="h-3.5 w-3.5 text-plum-600" />Download {bytes(agg.last30.down)}</span>
                    <span className="flex items-center gap-1.5"><ArrowUpFromLine className="h-3.5 w-3.5 text-blush-500" />Upload {bytes(agg.last30.up)}</span>
                  </div>
                }
              />
              <div className="h-72 px-2 pb-4" dir="ltr">
                {agg.series.length ? (
                  <ResponsiveContainer>
                    <AreaChart data={agg.series} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="gDown" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#7B4A6A" stopOpacity={0.35} />
                          <stop offset="100%" stopColor="#7B4A6A" stopOpacity={0} />
                        </linearGradient>
                        <linearGradient id="gUp" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#E27A9F" stopOpacity={0.35} />
                          <stop offset="100%" stopColor="#E27A9F" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke="#EEE6EA" vertical={false} />
                      <XAxis dataKey="day" tickFormatter={dateShort} tick={{ fontSize: 11, fill: '#8B7A86' }} axisLine={false} tickLine={false} minTickGap={24} />
                      <YAxis tickFormatter={bytesShort} tick={{ fontSize: 11, fill: '#8B7A86' }} axisLine={false} tickLine={false} width={52} />
                      <Tooltip content={<ChartTip />} />
                      <Area type="monotone" animationDuration={600} dataKey="down" stroke="#7B4A6A" strokeWidth={2.5} fill="url(#gDown)" />
                      <Area type="monotone" animationDuration={600} dataKey="up" stroke="#E27A9F" strokeWidth={2.5} fill="url(#gUp)" />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="grid h-full place-items-center text-sm text-muted">No traffic recorded yet</div>
                )}
              </div>
            </Card>

            <Card>
              <CardHeader icon={<Wifi className="h-5 w-5" />} title="Protocols" subtitle="Active sessions by protocol" />
              {agg.protocols.length ? (
                <div className="px-5 pb-5">
                  <div className="relative h-48" dir="ltr">
                    <ResponsiveContainer>
                      <PieChart>
                        <Pie data={agg.protocols} dataKey="value" nameKey="key" innerRadius={58} outerRadius={84} paddingAngle={3} stroke="none">
                          {agg.protocols.map((p) => (
                            <Cell key={p.key} fill={(PROTOCOLS[p.key] || PROTOCOLS.other).color} />
                          ))}
                        </Pie>
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
                      <div>
                        <p className="text-2xl font-extrabold num">{num(agg.sessions)}</p>
                        <p className="text-[11px] text-muted">sessions</p>
                      </div>
                    </div>
                  </div>
                  <div className="mt-3 space-y-2">
                    {agg.protocols.map((p) => {
                      const meta = PROTOCOLS[p.key] || PROTOCOLS.other;
                      return (
                        <div key={p.key} className="flex items-center justify-between text-sm">
                          <span className="flex items-center gap-2">
                            <span className="h-2.5 w-2.5 rounded-full" style={{ background: meta.color }} />
                            {meta.label}
                          </span>
                          <span className="font-bold num">{num(p.value)}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <Empty icon={<Wifi className="h-6 w-6" />} title="No active sessions" />
              )}
            </Card>
          </div>

          <div className="grid gap-4 xl:grid-cols-3">
            <div className="xl:col-span-2 grid gap-4 md:grid-cols-2">
              {(data || []).map((r) => (
                <NodeCard key={r.node.id} r={r} />
              ))}
            </div>
            <Card>
              <CardHeader icon={<TrendingUp className="h-5 w-5" />} title="Top users" subtitle="Last 30 days" />
              <div className="px-5 pb-5 space-y-4">
                {agg.top.length === 0 && <p className="py-8 text-center text-sm text-muted">No data</p>}
                {agg.top.map((u, i) => (
                  <div key={u.username} className="flex items-center gap-3">
                    <Avatar name={u.username} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-semibold ltr">{u.username}</span>
                        <span className="text-xs text-muted num">{bytes(u.up + u.down)}</span>
                      </div>
                      <div className="mt-1.5">
                        <Meter value={((u.up + u.down) / topMax) * 100} tone="plum" />
                      </div>
                    </div>
                    <span className="w-5 text-center text-xs font-bold text-plum-300 num">{num(i + 1)}</span>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

function NodeCard({ r }: { r: FanOut<Overview> }) {
  const o = r.data;
  if (!r.ok || !o) {
    return (
      <Card className="p-5 border-red-100">
        <div className="flex items-center gap-3">
          <span className="text-2xl">{flag(r.node.countryCode)}</span>
          <div className="min-w-0 flex-1">
            <p className="font-bold truncate">{r.node.name}</p>
            <p className="text-xs text-muted ltr text-start truncate">{r.node.url}</p>
          </div>
          <Badge tone="red" dot>Offline</Badge>
        </div>
        <p className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700 break-words">{r.error}</p>
      </Card>
    );
  }
  const s = o.system;
  const mem = s.memory.total ? ((s.memory.total - s.memory.available) / s.memory.total) * 100 : 0;
  const disk = s.disk && s.disk.total ? ((s.disk.total - s.disk.free) / s.disk.total) * 100 : null;
  const services = Object.entries(o.services);
  const down = services.filter(([, v]) => v !== 'active');
  return (
    <Card className="p-5">
      <div className="flex items-center gap-3">
        <span className="text-2xl">{flag(r.node.countryCode)}</span>
        <div className="min-w-0 flex-1">
          <p className="font-bold truncate">{r.node.name}</p>
          <p className="text-xs text-muted ltr text-start truncate">{s.domain || s.hostname}</p>
        </div>
        <Badge tone={down.length ? 'amber' : 'green'} dot>
          {down.length ? `${num(down.length)} services down` : 'Healthy'}
        </Badge>
      </div>
      <div className="mt-5 space-y-3.5 text-[13px]">
        <Row icon={<Cpu className="h-4 w-4" />} label="CPU" value={s.cpuPercent == null ? '—' : `${num(Math.round(s.cpuPercent))}%`} meter={s.cpuPercent ?? 0} />
        <Row icon={<MemoryStick className="h-4 w-4" />} label="Memory" value={`${bytes(s.memory.total - s.memory.available)} of ${bytes(s.memory.total)}`} meter={mem} />
        {disk != null && <Row icon={<HardDrive className="h-4 w-4" />} label="Disk" value={`${num(Math.round(disk))}%`} meter={disk} />}
      </div>
      <div className="mt-5 grid grid-cols-3 gap-2 text-center">
        <Mini label="Online" value={num(o.counts.onlineUsers)} />
        <Mini label="Network" value={s.network ? bitrate(s.network.rxBps + s.network.txBps) : '—'} />
        <Mini label="Uptime" value={duration(s.uptimeSec)} />
      </div>
      <div className="mt-4 flex flex-wrap gap-1.5">
        {services.map(([k, v]) => (
          <Badge key={k} tone={v === 'active' ? 'plum' : v === 'missing' ? 'gray' : 'red'}>
            {SERVICE_LABELS[k] || k}
          </Badge>
        ))}
      </div>
      <p className="mt-3 text-[11px] text-muted">Agent version {s.agentVersion}</p>
    </Card>
  );
}

function Row({ icon, label, value, meter }: { icon: React.ReactNode; label: string; value: string; meter: number }) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <span className="flex items-center gap-2 text-muted">{icon}{label}</span>
        <span className="font-semibold num">{value}</span>
      </div>
      <Meter value={meter} />
    </div>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-canvas px-2 py-2.5">
      <p className="text-[11px] text-muted">{label}</p>
      <p className="mt-0.5 text-[13px] font-bold num truncate">{value}</p>
    </div>
  );
}
