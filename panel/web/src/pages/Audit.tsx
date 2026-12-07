import { useState } from 'react';
import { CheckCircle2, RefreshCw, ScrollText, Search, XCircle } from 'lucide-react';
import { get } from '../lib/api';
import type { AuditEntry } from '../lib/types';
import { ago, dateTime, num } from '../lib/format';
import { Avatar, Button, Card, Empty, ErrorBox, Input, PageLoader, useAsync } from '../components/ui';
import { PageHeader } from '../components/Layout';

const ACTIONS: Record<string, string> = {
  login: 'Signed in',
  logout: 'Signed out',
  'password.change': 'Password change',
  'totp.enable': '2FA enabled',
  'totp.disable': '2FA disabled',
  'admin.create': 'Admin created',
  'admin.delete': 'Admin deleted',
  'node.create': 'Server added',
  'node.update': 'Server updated',
  'node.delete': 'Server removed',
  'servers.publish': 'Server list published',
  'user.create': 'User created',
  'user.update': 'User updated',
  'user.delete': 'User deleted',
  'user.kick': 'User disconnected',
};

function label(a: string) {
  if (ACTIONS[a]) return ACTIONS[a];
  if (a.startsWith('node.delete /devices')) return 'Device revoked';
  return a;
}

export default function AuditPage() {
  const { data, error, loading, reload } = useAsync(() => get<AuditEntry[]>('/audit?limit=1000'), []);
  const [q, setQ] = useState('');
  const [failedOnly, setFailedOnly] = useState(false);
  const list = (data || []).filter(
    (e) => (!failedOnly || !e.ok) && (!q || [e.admin, e.action, e.target, e.ip, label(e.action)].some((x) => (x || '').toLowerCase().includes(q.toLowerCase()))),
  );

  if (loading && !data) return <PageLoader />;
  return (
    <div className="space-y-5 animate-fade-in">
      <PageHeader
        title="Activity log"
        subtitle="Every admin action and sign-in attempt"
        actions={<Button variant="secondary" icon={<RefreshCw className="h-4 w-4" />} onClick={() => reload()}>Refresh</Button>}
      />
      {error && <ErrorBox message={error} />}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4">
          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <Input className="ps-9" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="accent-plum-600 h-4 w-4" checked={failedOnly} onChange={(e) => setFailedOnly(e.target.checked)} />
            Failed only
          </label>
        </div>
        {list.length === 0 ? (
          <Empty icon={<ScrollText className="h-6 w-6" />} title="No events yet" />
        ) : (
          <ul className="divide-y divide-line">
            {list.map((e, i) => (
              <li key={i} className="flex items-center gap-4 px-4 py-3 hover:bg-plum-50/30">
                {e.ok ? <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-500" /> : <XCircle className="h-5 w-5 shrink-0 text-red-500" />}
                <Avatar name={e.admin} className="h-8 w-8 text-xs hidden sm:grid" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm">
                    <b className="ltr">{e.admin}</b> · {label(e.action)}
                    {e.target && <span className="text-plum-700"> · <span className="ltr">{e.target}</span></span>}
                  </p>
                  <p className="text-xs text-muted">
                    <span className="ltr">{e.ip}</span>
                    {e.detail && <> · <span className="ltr">{e.detail}</span></>}
                  </p>
                </div>
                <div className="text-end text-xs text-muted shrink-0">
                  <p>{ago(e.time)}</p>
                  <p className="hidden sm:block num">{dateTime(e.time)}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {data && <p className="text-xs text-muted">{num(list.length)} events</p>}
    </div>
  );
}
