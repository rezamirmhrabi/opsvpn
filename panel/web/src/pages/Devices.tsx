import { useMemo, useState } from 'react';
import { RefreshCw, Search, Smartphone, Terminal, Trash2 } from 'lucide-react';
import { del, get } from '../lib/api';
import type { Device, FanOut, NodeInfo } from '../lib/types';
import { ago, bytes, num, flag } from '../lib/format';
import { Badge, Button, Card, Empty, ErrorBox, Input, PageLoader, StatusDot, Tabs, useAsync, useUi } from '../components/ui';
import { PageHeader } from '../components/Layout';

type F = 'all' | 'active' | 'idle' | 'cli';

export default function DevicesPage() {
  const { data, error, loading, reload } = useAsync(() => get<FanOut<Device[]>[]>('/devices'), [], 15000);
  const { toast, confirm } = useUi();
  const [q, setQ] = useState('');
  const [f, setF] = useState<F>('all');

  const all = useMemo(() => (data || []).flatMap((r) => (r.ok && r.data ? r.data.map((d) => ({ ...d, node: r.node })) : [])), [data]);
  const list = all.filter((d) => {
    if (f === 'active' && !d.active) return false;
    if (f === 'idle' && d.active) return false;
    if (f === 'cli' && d.kind === 'app') return false;
    const s = q.toLowerCase();
    return !s || (d.username || '').toLowerCase().includes(s) || d.label.toLowerCase().includes(s) || d.ip.includes(s) || (d.deviceId || '').toLowerCase().includes(s);
  });

  const revoke = async (d: Device & { node: NodeInfo }) => {
    if (!(await confirm({ title: 'Remove device', text: <>The WireGuard key “<span className="ltr">{d.deviceId || d.label}</span>” on {d.node.name} will be removed.</>, confirm: 'Delete', danger: true }))) return;
    try {
      await del(`/nodes/${d.node.id}/agent/devices/${encodeURIComponent(d.label)}`);
      toast('success', 'Device removed');
      void reload(true);
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Error');
    }
  };

  if (loading && !data) return <PageLoader />;
  return (
    <div className="space-y-5 animate-fade-in">
      <PageHeader
        title="WireGuard devices — WireGuard"
        subtitle={`${num(all.length)} devices · ${num(all.filter((d) => d.active).length)} active in the last 3 minutes`}
        actions={<Button variant="secondary" icon={<RefreshCw className="h-4 w-4" />} onClick={() => reload()}>Refresh</Button>}
      />
      {error && <ErrorBox message={error} />}
      <Card>
        <div className="flex flex-col gap-3 border-b border-line p-4 md:flex-row md:items-center md:justify-between">
          <Tabs<F>
            value={f}
            onChange={setF}
            items={[
              { value: 'all', label: 'All', count: all.length },
              { value: 'active', label: 'Active', count: all.filter((d) => d.active).length },
              { value: 'idle', label: 'Idle', count: all.filter((d) => !d.active).length },
              { value: 'cli', label: 'Manual / legacy', count: all.filter((d) => d.kind !== 'app').length },
            ]}
          />
          <div className="relative md:w-72">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <Input className="ps-9" placeholder="User, device or IP…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
        {list.length === 0 ? (
          <Empty icon={<Smartphone className="h-6 w-6" />} title="No devices found" />
        ) : (
          <div className="grid gap-3 p-4 md:grid-cols-2 2xl:grid-cols-3">
            {list.map((d) => (
              <div key={`${d.node.id}-${d.label}`} className="rounded-2xl border border-line p-4 transition hover:border-plum-200 hover:shadow-card">
                <div className="flex items-start gap-3">
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-plum-50 text-plum-600">
                    {d.kind === 'app' ? <Smartphone className="h-5 w-5" /> : <Terminal className="h-5 w-5" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold ltr text-start truncate">{d.username || d.label}</p>
                    <p className="text-xs text-muted ltr text-start truncate">{d.deviceId || d.label}</p>
                  </div>
                  <Button variant="ghost" size="icon" onClick={() => revoke(d)} title="Delete">
                    <Trash2 className="h-4 w-4 text-red-500" />
                  </Button>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className="flex items-center gap-1.5 text-xs">
                    <StatusDot online={d.active} />
                    {d.active ? 'Connected' : ago(d.latestHandshake)}
                  </span>
                  <Badge tone={d.kind === 'app' ? 'plum' : d.kind === 'cli' ? 'blue' : 'gray'}>{d.kind === 'app' ? 'App' : d.kind === 'cli' ? 'CLI' : 'Legacy'}</Badge>
                  <span className="text-xs text-muted">{flag(d.node.countryCode)} {d.node.name}</span>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-canvas p-2.5 text-center text-xs">
                  <div><p className="text-muted">IP</p><p className="mt-0.5 font-semibold ltr">{d.ip}</p></div>
                  <div><p className="text-muted">Received</p><p className="mt-0.5 font-semibold num">{bytes(d.down)}</p></div>
                  <div><p className="text-muted">Sent</p><p className="mt-0.5 font-semibold num">{bytes(d.up)}</p></div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
