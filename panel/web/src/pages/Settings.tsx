import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { KeyRound, ShieldCheck, ShieldOff, Trash2, UserCog, UserPlus } from 'lucide-react';
import { del, get, post } from '../lib/api';
import { date } from '../lib/format';
import { Avatar, Badge, Button, Card, CardHeader, CopyButton, Field, Input, Modal, useAsync, useUi } from '../components/ui';
import { PageHeader } from '../components/Layout';
import type { Me } from '../App';

export default function SettingsPage({ me, onChange }: { me: Me; onChange: () => void }) {
  return (
    <div className="space-y-5 animate-fade-in">
      <PageHeader title="تنظیمات" subtitle="امنیت حساب و مدیران پنل" />
      <div className="grid gap-5 xl:grid-cols-2">
        <PasswordCard />
        <TotpCard me={me} onChange={onChange} />
      </div>
      <AdminsCard me={me} />
    </div>
  );
}

function PasswordCard() {
  const { toast } = useUi();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [loading, setLoading] = useState(false);
  const submit = async () => {
    if (next !== repeat) return toast('error', 'تکرار رمز یکسان نیست');
    setLoading(true);
    try {
      await post('/auth/password', { current, next });
      toast('success', 'رمز عبور تغییر کرد');
      setCurrent('');
      setNext('');
      setRepeat('');
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'خطا');
    } finally {
      setLoading(false);
    }
  };
  return (
    <Card>
      <CardHeader icon={<KeyRound className="h-5 w-5" />} title="تغییر رمز عبور" subtitle="حداقل ۱۰ کاراکتر" />
      <div className="space-y-3 px-5 pb-5">
        <Field label="رمز فعلی"><Input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="رمز جدید"><Input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></Field>
          <Field label="تکرار رمز جدید"><Input type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} /></Field>
        </div>
        <div className="flex justify-end">
          <Button loading={loading} disabled={!current || next.length < 10} onClick={submit}>ذخیره رمز</Button>
        </div>
      </div>
    </Card>
  );
}

function TotpCard({ me, onChange }: { me: Me; onChange: () => void }) {
  const { toast } = useUi();
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [qr, setQr] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [disableOpen, setDisableOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (setup) void QRCode.toDataURL(setup.uri, { margin: 1, width: 220, color: { dark: '#2B1F2B', light: '#FFFFFF' } }).then(setQr);
  }, [setup]);

  const start = async () => {
    try {
      setSetup(await post('/auth/totp/setup'));
      setCode('');
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'خطا');
    }
  };
  const enable = async () => {
    setLoading(true);
    try {
      await post('/auth/totp/enable', { code });
      toast('success', 'ورود دومرحله‌ای فعال شد');
      setSetup(null);
      onChange();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'خطا');
    } finally {
      setLoading(false);
    }
  };
  const disable = async () => {
    setLoading(true);
    try {
      await post('/auth/totp/disable', { password });
      toast('success', 'ورود دومرحله‌ای غیرفعال شد');
      setDisableOpen(false);
      setPassword('');
      onChange();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'خطا');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card>
      <CardHeader
        icon={<ShieldCheck className="h-5 w-5" />}
        title="ورود دومرحله‌ای (2FA)"
        subtitle="با Google Authenticator، Authy یا 1Password"
        action={me.totpEnabled ? <Badge tone="green" dot>فعال</Badge> : <Badge tone="amber" dot>غیرفعال</Badge>}
      />
      <div className="px-5 pb-5">
        {me.totpEnabled ? (
          <div className="space-y-3">
            <p className="text-sm text-ink/80 leading-7">حساب شما با کد یک‌بارمصرف محافظت می‌شود. برای غیرفعال‌سازی رمز عبور لازم است.</p>
            <Button variant="secondary" icon={<ShieldOff className="h-4 w-4" />} onClick={() => setDisableOpen(true)}>غیرفعال‌سازی</Button>
          </div>
        ) : setup ? (
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
            <div className="shrink-0 self-center rounded-2xl border border-line p-2 bg-white">
              {qr ? <img src={qr} alt="QR" className="h-44 w-44" /> : <div className="h-44 w-44" />}
            </div>
            <div className="flex-1 space-y-3">
              <p className="text-sm leading-7">۱. کد QR را با برنامه Authenticator اسکن کنید.<br />۲. کد ۶ رقمی را وارد کنید.</p>
              <div className="flex items-center gap-1 rounded-xl bg-canvas px-3 py-2">
                <code className="ltr flex-1 truncate text-xs">{setup.secret}</code>
                <CopyButton text={setup.secret} />
              </div>
              <div className="flex gap-2">
                <Input inputMode="numeric" maxLength={6} placeholder="۰۰۰۰۰۰" className="ltr text-center tracking-[0.4em] font-brand" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
                <Button loading={loading} disabled={code.length !== 6} onClick={enable}>فعال‌سازی</Button>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setSetup(null)}>انصراف</Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-ink/80 leading-7">برای امنیت بیشتر حتماً ورود دومرحله‌ای را فعال کنید؛ حتی اگر رمز لو برود، بدون گوشی شما کسی نمی‌تواند وارد شود.</p>
            <Button icon={<ShieldCheck className="h-4 w-4" />} onClick={start}>راه‌اندازی 2FA</Button>
          </div>
        )}
      </div>
      <Modal
        open={disableOpen}
        onClose={() => setDisableOpen(false)}
        title="غیرفعال‌سازی 2FA"
        width="max-w-md"
        footer={<><Button variant="secondary" onClick={() => setDisableOpen(false)}>انصراف</Button><Button variant="danger" loading={loading} onClick={disable}>غیرفعال‌سازی</Button></>}
      >
        <Field label="رمز عبور فعلی"><Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus /></Field>
      </Modal>
    </Card>
  );
}

function AdminsCard({ me }: { me: Me }) {
  const { data, reload } = useAsync(() => get<{ username: string; totpEnabled: boolean; createdAt: string }[]>('/admins'), []);
  const { toast, confirm } = useUi();
  const [open, setOpen] = useState(false);
  const [username, setUsername] = useState('');
  const [created, setCreated] = useState<{ username: string; password: string } | null>(null);
  const [loading, setLoading] = useState(false);

  const create = async () => {
    setLoading(true);
    try {
      setCreated(await post('/admins', { username }));
      void reload(true);
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'خطا');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card>
      <CardHeader
        icon={<UserCog className="h-5 w-5" />}
        title="مدیران پنل"
        subtitle="هر مدیر دسترسی کامل دارد"
        action={<Button size="sm" icon={<UserPlus className="h-4 w-4" />} onClick={() => { setOpen(true); setCreated(null); setUsername(''); }}>مدیر جدید</Button>}
      />
      <ul className="divide-y divide-line border-t border-line">
        {(data || []).map((a) => (
          <li key={a.username} className="flex items-center gap-3 px-5 py-3">
            <Avatar name={a.username} />
            <div className="flex-1 min-w-0">
              <p className="font-semibold ltr text-start">{a.username} {a.username === me.username && <span className="text-xs text-muted font-normal">(شما)</span>}</p>
              <p className="text-xs text-muted">از {date(a.createdAt)}</p>
            </div>
            {a.totpEnabled ? <Badge tone="green">2FA</Badge> : <Badge tone="amber">بدون 2FA</Badge>}
            {a.username !== me.username && (
              <Button
                variant="ghost"
                size="icon"
                onClick={async () => {
                  if (!(await confirm({ title: `حذف ${a.username}`, text: 'دسترسی این مدیر فوراً قطع می‌شود.', confirm: 'حذف', danger: true }))) return;
                  try {
                    await del(`/admins/${encodeURIComponent(a.username)}`);
                    toast('success', 'حذف شد');
                    void reload(true);
                  } catch (e) {
                    toast('error', e instanceof Error ? e.message : 'خطا');
                  }
                }}
              >
                <Trash2 className="h-4 w-4 text-red-500" />
              </Button>
            )}
          </li>
        ))}
      </ul>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="مدیر جدید"
        width="max-w-md"
        footer={created ? <Button onClick={() => setOpen(false)}>بستن</Button> : <><Button variant="secondary" onClick={() => setOpen(false)}>انصراف</Button><Button loading={loading} onClick={create} disabled={username.length < 3}>ساخت</Button></>}
      >
        {created ? (
          <div className="space-y-3">
            <p className="text-sm">این رمز فقط یک بار نمایش داده می‌شود:</p>
            <div className="flex items-center justify-between rounded-xl bg-canvas px-4 py-3">
              <div>
                <p className="text-xs text-muted ltr">{created.username}</p>
                <p className="font-mono ltr">{created.password}</p>
              </div>
              <CopyButton text={created.password} />
            </div>
          </div>
        ) : (
          <Field label="نام کاربری" hint="۳ تا ۳۲ کاراکتر انگلیسی؛ رمز قوی خودکار ساخته می‌شود">
            <Input className="ltr" value={username} onChange={(e) => setUsername(e.target.value)} autoFocus />
          </Field>
        )}
      </Modal>
    </Card>
  );
}
