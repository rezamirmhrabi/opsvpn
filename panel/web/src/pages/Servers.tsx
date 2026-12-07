import { useState } from 'react';
import { CheckCircle2, Globe2, Pencil, Plus, PlugZap, Send, Server, Trash2 } from 'lucide-react';
import { del, get, post, put } from '../lib/api';
import type { NodeInfo } from '../lib/types';
import { date, fa, flag } from '../lib/format';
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
      setTests((t) => ({ ...t, [n.id]: { ok: r.ok, text: r.ok ? `متصل · نسخه ${r.health?.version || '?'}` : r.error || 'ناموفق' } }));
    } catch (e) {
      setTests((t) => ({ ...t, [n.id]: { ok: false, text: e instanceof Error ? e.message : 'خطا' } }));
    }
  };

  const remove = async (n: NodeInfo) => {
    if (!(await confirm({ title: `حذف ${n.name}`, text: 'سرور فقط از پنل حذف می‌شود؛ کاربران و تنظیمات روی خود سرور باقی می‌مانند.', confirm: 'حذف', danger: true }))) return;
    await del(`/nodes/${n.id}`);
    toast('success', 'سرور از پنل حذف شد');
    void reload(true);
  };

  const publish = async () => {
    if (!(await confirm({ title: 'انتشار لیست سرورها', text: 'لیست سرورهای این پنل روی همه نودها به‌عنوان servers.json منتشر می‌شود تا اپ‌ها همه لوکیشن‌ها را ببینند.', confirm: 'انتشار' }))) return;
    setPublishing(true);
    try {
      const r = await post<{ results: { name: string; ok: boolean; error?: string }[] }>('/nodes/publish-server-list');
      const failed = r.results.filter((x) => !x.ok);
      toast(failed.length ? 'error' : 'success', failed.length ? `ناموفق روی: ${failed.map((f) => f.name).join('، ')}` : `روی ${fa(r.results.length)} سرور منتشر شد`);
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'خطا');
    } finally {
      setPublishing(false);
    }
  };

  if (loading && !data) return <PageLoader />;
  return (
    <div className="space-y-5 animate-fade-in">
      <PageHeader
        title="سرورها"
        subtitle="نودهای VPN که این پنل مدیریت می‌کند"
        actions={
          <>
            <Button variant="secondary" icon={<Send className="h-4 w-4" />} loading={publishing} onClick={publish} disabled={!data?.length}>
              انتشار لیست برای اپ‌ها
            </Button>
            <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEdit('new')}>افزودن سرور</Button>
          </>
        }
      />
      {error && <ErrorBox message={error} onRetry={reload} />}

      {!data?.length ? (
        <Card>
          <Empty
            icon={<Server className="h-6 w-6" />}
            title="سروری ثبت نشده"
            text="روی سرور VPN دستور opsvpn-enable-api.sh را اجرا کنید؛ آخر خروجی آدرس و توکن پنل را می‌دهد."
            action={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setEdit('new')}>افزودن سرور</Button>}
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
                    <Button variant="ghost" size="icon" onClick={() => setEdit(n)} title="ویرایش"><Pencil className="h-4 w-4" /></Button>
                    <Button variant="ghost" size="icon" onClick={() => remove(n)} title="حذف"><Trash2 className="h-4 w-4 text-red-500" /></Button>
                  </div>
                </div>
                <div className="mt-4 space-y-2 rounded-xl bg-canvas p-3 text-sm">
                  <div className="flex items-center gap-2"><Globe2 className="h-4 w-4 text-muted" /><span className="ltr truncate">{n.url}</span></div>
                  <p className="text-xs text-muted">اضافه شده در {date(n.createdAt)}</p>
                </div>
                <div className="mt-4 flex items-center justify-between gap-2">
                  {t && t !== 'loading' ? (
                    <Badge tone={t.ok ? 'green' : 'red'} className="max-w-[70%] truncate">{t.text}</Badge>
                  ) : (
                    <span />
                  )}
                  <Button size="sm" variant="soft" loading={t === 'loading'} icon={<PlugZap className="h-3.5 w-3.5" />} onClick={() => test(n)}>
                    تست اتصال
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Card className="p-5">
        <p className="font-bold">راهنمای اتصال سرور جدید</p>
        <ol className="mt-3 space-y-2 text-sm text-ink/80 list-decimal ps-5 leading-7">
          <li>روی سرور VPN، نصب پایه را انجام دهید: <code className="ltr rounded bg-canvas px-1.5">bash server/opsvpn-install.sh</code></li>
          <li>API را فعال کنید: <code className="ltr rounded bg-canvas px-1.5">bash server/opsvpn-enable-api.sh</code></li>
          <li>آدرس <span className="ltr">https://domain:9444</span> و Token آخر خروجی را اینجا وارد کنید.</li>
          <li>(اختیاری) برای امنیت بیشتر IP این پنل را با <code className="ltr rounded bg-canvas px-1.5">PANEL_ALLOWED_IPS</code> محدود کنید.</li>
          <li>بعد از افزودن همه سرورها، «انتشار لیست برای اپ‌ها» را بزنید.</li>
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
      toast('success', isNew ? 'سرور اضافه شد' : 'ذخیره شد');
      onSaved();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'خطا');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      open={!!node}
      onClose={onClose}
      title={isNew ? 'افزودن سرور' : `ویرایش ${n?.name}`}
      subtitle="قبل از ذخیره، اتصال به سرور تست می‌شود"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>انصراف</Button>
          <Button loading={loading} icon={<CheckCircle2 className="h-4 w-4" />} onClick={save}>{isNew ? 'تست و افزودن' : 'تست و ذخیره'}</Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="نام نمایشی">
          <Input placeholder="Germany - Frankfurt" value={form.name} onChange={set('name')} />
        </Field>
        <Field label="آدرس API سرور" hint="خروجی opsvpn-enable-api.sh، مثلاً https://opsvpn.tech:9444">
          <Input className="ltr" value={form.url} onChange={set('url')} />
        </Field>
        <Field label="توکن پنل" hint={isNew ? undefined : 'برای حفظ توکن فعلی خالی بگذارید'}>
          <Input className="ltr font-mono text-xs" type="password" autoComplete="off" value={form.token} onChange={set('token')} placeholder={isNew ? '' : '••••••••'} />
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="کد کشور">
            <Input className="ltr uppercase" maxLength={2} placeholder="DE" value={form.countryCode} onChange={set('countryCode')} />
          </Field>
          <Field label="شهر" className="col-span-2">
            <Input placeholder="Frankfurt" value={form.city} onChange={set('city')} />
          </Field>
        </div>
      </div>
    </Modal>
  );
}
