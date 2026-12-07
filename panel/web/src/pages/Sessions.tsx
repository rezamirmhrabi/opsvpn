import { useMemo, useState } from 'react';
import { Activity, RefreshCw, Search, Unplug } from 'lucide-react';
import { get, post } from '../lib/api';
import type { FanOut, Session } from '../lib/types';
import { ago, bytes, num, flag, PROTOCOLS } from '../lib/format';
import { Avatar, Badge, Button, Card, Empty, ErrorBox, Input, PageLoader, Tabs, useAsync, useUi } from '../components/ui';
import { PageHeader } from '../components/Layout';

export default function SessionsPage() {
  const { data, error, loading, reload } = useAsync(() => get<FanOut<Session[]>[]>('/sessions'), [], 10000);
  const { toast, confirm } = useUi();
  const [q, setQ] = useState('');
  const [proto, setProto] = useState('all');

  const all = useMemo(() => (data || []).flatMap((r) => (r.ok && r.data ? r.data.map((s) => ({ ...s, node: r.node })) : [])), [data]);
  const protos = useMemo(() => {
    const c: Record<string, number> = {};
    all.forEach((s) => (c[s.protocol] = (c[s.protocol] || 0) + 1));
    return c;
  }, [all]);
  const list = all.filter(
    (s) =>
      (proto === 'all' || s.protocol === proto) &&
      (!q || s.username.toLowerCase().includes(q.toLowerCase()) || (s.clientIp || '').includes(q) || (s.vpnIp || '').includes(q)),
  );

  const kick = async (username: string) => {
    if (!(await confirm({ title: `Disconnect ${username}`, text: 'All sessions of this user on every server will be closed.', confirm: 'Disconnect', danger: true }))) return;
    try {
      await post(`/users/${encodeURIComponent(username)}/kick`);
      toast('success', 'Disconnected');
      void reload(true);
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Error');
    }
  };

  if (loading && !data) return <PageLoader />;
  return (
    <div className="space-y-5 animate-fade-in">
      <PageHeader
        title="Live sessions"
        subtitle={`${num(all.length)} active sessions · ${num(new Set(all.map((s) => s.username)).size)} users · Refreshes every 10 s`}
        actions={<Button variant="secondary" icon={<RefreshCw className="h-4 w-4" />} onClick={() => reload()}>Refresh</Button>}
      />
      {error && <ErrorBox message={error} />}
      {(data || []).filter((r) => !r.ok).map((r) => <ErrorBox key={r.node.id} message={`${r.node.name}: ${r.error}`} />)}
      <Card>
        <div className="flex flex-col gap-3 border-b border-line p-4 md:flex-row md:items-center md:justify-between">
          <Tabs
            value={proto}
            onChange={setProto}
            items={[{ value: 'all', label: 'All', count: all.length }, ...Object.entries(protos).map(([k, v]) => ({ value: k, label: (PROTOCOLS[k] || PROTOCOLS.other).label, count: v }))]}
          />
          <div className="relative md:w-72">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <Input className="ps-9" placeholder="User or IP…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
        {list.length === 0 ? (
          <Empty icon={<Activity className="h-6 w-6" />} title="No active sessions" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-muted">
                  <th className="px-4 py-3 text-start font-medium">User</th>
                  <th className="px-3 py-3 text-start font-medium">Protocol</th>
                  <th className="px-3 py-3 text-start font-medium">servers</th>
                  <th className="px-3 py-3 text-start font-medium hidden md:table-cell">Client IP</th>
                  <th className="px-3 py-3 text-start font-medium hidden lg:table-cell">Tunnel IP</th>
                  <th className="px-3 py-3 text-start font-medium">Duration</th>
                  <th className="px-3 py-3 text-start font-medium hidden md:table-cell">Traffic</th>
                  <th className="w-12" />
                </tr>
              </thead>
              <tbody>
                {list.map((s) => {
                  const p = PROTOCOLS[s.protocol] || PROTOCOLS.other;
                  return (
                    <tr key={`${s.node.id}-${s.id}`} className="border-t border-line hover:bg-plum-50/40">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <Avatar name={s.username} className="h-8 w-8 text-xs" />
                          <span className="font-semibold ltr">{s.username}</span>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <span className="inline-flex items-center gap-2 rounded-full px-2.5 py-0.5 text-xs font-medium" style={{ background: `${p.color}18`, color: p.color }}>
                          <span className="h-1.5 w-1.5 rounded-full" style={{ background: p.color }} />
                          {p.label}
                        </span>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">{flag(s.node.countryCode)} {s.node.name}</td>
                      <td className="px-3 py-3 hidden md:table-cell ltr text-start text-muted">{s.clientIp || '—'}</td>
                      <td className="px-3 py-3 hidden lg:table-cell ltr text-start text-muted">{s.vpnIp || '—'}</td>
                      <td className="px-3 py-3 whitespace-nowrap">{ago(s.since)}</td>
                      <td className="px-3 py-3 hidden md:table-cell num">{bytes(s.up + s.down)}</td>
                      <td className="px-3 py-3">
                        <Button variant="ghost" size="icon" title="Disconnect" onClick={() => kick(s.username)}>
                          <Unplug className="h-4 w-4 text-red-500" />
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <p className="text-xs text-muted">
        <Badge tone="gray">Note</Badge> WireGuard connections are listed under “Devices” with their last handshake time.
      </p>
    </div>
  );
}
