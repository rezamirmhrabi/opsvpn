import { useState } from 'react';
import { CheckCircle2, Globe2, Pencil, Plus, PlugZap, Send, Server, Trash2 } from 'lucide-react';
import { del, get, post, put } from '../lib/api';
import type { NodeInfo } from '../lib/types';
import { date, num, flag } from '../lib/format';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Modal, PageLoader, useAsync, useUi } from '../components/ui';
import { PageHeader } from '../components/Layout';

interface Health {
  status: string;
  version?: string;
  node?: { name?: string; countryCode?: string; city?: string; domain?: string };
}

export default function ServersPage() {
  const { data, error, loading, reload } = useAsync(() => get<NodeInfo[]>('/nodes'), []);
  const { toast, confirm } = useUi();
  const [edit, setEdit] = useState<NodeInfo | 'new' | null>(null);
  const [tests, setTests] = useState<Record<string, { ok: boolean; text: string } | 'loading'>>({});
  const [publishing, setPublishing] = useState(false);

  const test = async (n: NodeInfo) => {
    setTests((t) => ({ ...t, [n.id]: 'loading' }));
    try {
      const r = await post<{ ok: boolean; health?: Health; error?: string }>(`/nodes/${n.id}/test`);
      setTests((t) => ({ ...t, [n.id]: { ok: r.ok, text: r.ok ? `Connected · version ${r.health?.version || '?'}` : r.error || 'failed' } }));
    } catch (e) {
      setTests((t) => ({ ...t, [n.id]: { ok: false, text: e instanceof Error ? e.message : 'Error' } }));
    }
  };

  const remove = async (n: NodeInfo) => {
    if (!(await confirm({ title: `Delete ${n.name}`, text: 'The server is only removed from the panel; its users and settings stay on the server.', confirm: 'Delete', danger: true }))) return;
    await del(`/nodes/${n.id}`);
    toast('success', 'Server removed from panel');
    void reload(true);
  };

  const publish = async () => {
    if (!(await confirm({ title: 'Publish server list', text: 'The server list of this panel is published to every node as servers.json, so the apps see every location.', confirm: 'Publish' }))) return;
    setPublishing(true);
    try {
      const r = await post<{ results: { name: string; ok: boolean; error?: string }[] }>('/nodes/publish-server-list');
      const failed = r.results.filter((x) => !x.ok);
      toast(failed.length ? 'error' : 'success', failed.length ? `Failed on: ${failed.map((f) => f.name).join(', ')}` : `Published to ${num(r.results.length)} servers`);
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Error');
    } finally {
      setPublishing(false);
    }
  };

  if (loading && !data) return <PageLoader />;
  return (
    <div className="space-y-5 animate-fade-in">
      <PageHeader
        title="Servers"
        subtitle="VPN nodes managed by this panel"
        actions={
          <>
            <Button variant="secondary" icon={<Send className="h-4 w-4" />} loading={publishing} onClick={publish} disabled={!data?.length}>
              Publish list to apps
            </Button>
            <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEdit('new')}>Add server</Button>
          </>
        }
      />
      {error && <ErrorBox message={error} onRetry={reload} />}

      {!data?.length ? (
        <Card>
          <Empty
            icon={<Server className="h-6 w-6" />}
            title="No servers yet"
            text="Run opsvpn-enable-api.sh on the VPN server; the end of its output shows the panel URL and token."
            action={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setEdit('new')}>Add server</Button>}
          />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.map((n) => {
            const t = tests[n.id];
            return (
              <Card key={n.id} className="p-5">
                <div className="flex items-start gap-3">
                  <div className="grid h-12 w-12 place-items-center rounded-2xl bg-plum-50 text-3xl">{flag(n.countryCode)}</div>
                  <div className="min-w-0 flex-1">
                    <p className="font-bold truncate">{n.name}</p>
                    <p className="text-xs text-muted">{n.city || n.countryCode}</p>
                  </div>
                  <div className="flex">
                    <Button variant="ghost" size="icon" onClick={() => setEdit(n)} title="Edit"><Pencil className="h-4 w-4" /></Button>
                    <Button variant="ghost" size="icon" onClick={() => remove(n)} title="Delete"><Trash2 className="h-4 w-4 text-red-500" /></Button>
                  </div>
                </div>
                <div className="mt-4 space-y-2 rounded-xl bg-canvas p-3 text-sm">
                  <div className="flex items-center gap-2"><Globe2 className="h-4 w-4 text-muted" /><span className="ltr truncate">{n.url}</span></div>
                  <p className="text-xs text-muted">Added {date(n.createdAt)}</p>
                </div>
                <div className="mt-4 flex items-center justify-between gap-2">
                  {t && t !== 'loading' ? (
                    <Badge tone={t.ok ? 'green' : 'red'} className="max-w-[70%] truncate">{t.text}</Badge>
                  ) : (
                    <span />
                  )}
                  <Button size="sm" variant="soft" loading={t === 'loading'} icon={<PlugZap className="h-3.5 w-3.5" />} onClick={() => test(n)}>
                    Test connection
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Card className="p-5">
        <p className="font-bold">Connecting a new server</p>
        <ol className="mt-3 space-y-2 text-sm text-ink/80 list-decimal ps-5 leading-7">
          <li>On the VPN server, run the base install: <code className="ltr rounded bg-canvas px-1.5">bash server/opsvpn-install.sh</code></li>
          <li>Enable the API: <code className="ltr rounded bg-canvas px-1.5">bash server/opsvpn-enable-api.sh</code></li>
          <li>Enter the URL <span className="ltr">https://domain:9444</span> and Token from the end of its output here.</li>
          <li>(Optional) allow only this panel's IP on each node with <code className="ltr rounded bg-canvas px-1.5">PANEL_ALLOWED_IPS</code> for extra security.</li>
          <li>After adding all servers, click “Publish list to apps”.</li>
        </ol>
      </Card>

      <NodeModal node={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void reload(true); }} />
    </div>
  );
}

function NodeModal({ node, onClose, onSaved }: { node: NodeInfo | 'new' | null; onClose: () => void; onSaved: () => void }) {
  const { toast } = useUi();
  const isNew = node === 'new';
  const n = node && node !== 'new' ? node : null;
  const [form, setForm] = useState({ name: '', url: '', token: '', countryCode: '', city: '' });
  const [loading, setLoading] = useState(false);
  const [lastKey, setLastKey] = useState<string | null>(null);
  const key = node === null ? null : isNew ? 'new' : n!.id;
  if (key !== lastKey) {
    setLastKey(key);
    setForm(n ? { name: n.name, url: n.url, token: '', countryCode: n.countryCode, city: n.city } : { name: '', url: 'https://', token: '', countryCode: '', city: '' });
  }
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  const save = async () => {
    setLoading(true);
    try {
      if (isNew) await post('/nodes', form);
      else await put(`/nodes/${n!.id}`, form);
      toast('success', isNew ? 'Server added' : 'Saved');
      onSaved();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      open={!!node}
      onClose={onClose}
      title={isNew ? 'Add server' : `Edit ${n?.name}`}
      subtitle="The connection is tested before saving"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={loading} icon={<CheckCircle2 className="h-4 w-4" />} onClick={save}>{isNew ? 'Test and add' : 'Test and save'}</Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Display name">
          <Input placeholder="Germany - Frankfurt" value={form.name} onChange={set('name')} />
        </Field>
        <Field label="Server API URL" hint="Printed by opsvpn-enable-api.sh, e.g. https://opsvpn.tech:9444">
          <Input className="ltr" value={form.url} onChange={set('url')} />
        </Field>
        <Field label="Panel token" hint={isNew ? undefined : 'Leave empty to keep the current token'}>
          <Input className="ltr font-mono text-xs" type="password" autoComplete="off" value={form.token} onChange={set('token')} placeholder={isNew ? '' : '••••••••'} />
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Country code">
            <Input className="ltr uppercase" maxLength={2} placeholder="DE" value={form.countryCode} onChange={set('countryCode')} />
          </Field>
          <Field label="City" className="col-span-2">
            <Input placeholder="Frankfurt" value={form.city} onChange={set('city')} />
          </Field>
        </div>
      </div>
    </Modal>
  );
}
