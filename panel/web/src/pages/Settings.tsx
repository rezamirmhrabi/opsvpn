import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { KeyRound, Mail, Send, ShieldCheck, ShieldOff, Smartphone, Trash2, UserCog, UserPlus } from 'lucide-react';
import { del, get, post, put } from '../lib/api';
import { date } from '../lib/format';
import { Avatar, Badge, Button, Card, CardHeader, CopyButton, Field, Input, Modal, Select, Textarea, Toggle, useAsync, useUi } from '../components/ui';
import { PageHeader } from '../components/Layout';
import type { Me } from '../App';

export default function SettingsPage({ me, onChange }: { me: Me; onChange: () => void }) {
  return (
    <div className="space-y-5 animate-fade-in">
      <PageHeader title="Settings" subtitle="Sign-up, email, account security and panel admins" />
      <div className="grid gap-5 xl:grid-cols-2">
        <PasswordCard />
        <TotpCard me={me} onChange={onChange} />
      </div>
      <SignupCard />
      <EmailCard />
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
    if (next !== repeat) return toast('error', 'Passwords do not match');
    setLoading(true);
    try {
      await post('/auth/password', { current, next });
      toast('success', 'Password changed');
      setCurrent('');
      setNext('');
      setRepeat('');
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Error');
    } finally {
      setLoading(false);
    }
  };
  return (
    <Card>
      <CardHeader icon={<KeyRound className="h-5 w-5" />} title="Change password" subtitle="At least 10 characters" />
      <div className="space-y-3 px-5 pb-5">
        <Field label="Current password"><Input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="New password"><Input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></Field>
          <Field label="Repeat new password"><Input type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} /></Field>
        </div>
        <div className="flex justify-end">
          <Button loading={loading} disabled={!current || next.length < 10} onClick={submit}>Save password</Button>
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
      toast('error', e instanceof Error ? e.message : 'Error');
    }
  };
  const enable = async () => {
    setLoading(true);
    try {
      await post('/auth/totp/enable', { code });
      toast('success', 'Two-factor sign-in enabled');
      setSetup(null);
      onChange();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Error');
    } finally {
      setLoading(false);
    }
  };
  const disable = async () => {
    setLoading(true);
    try {
      await post('/auth/totp/disable', { password });
      toast('success', 'Two-factor sign-in disabled');
      setDisableOpen(false);
      setPassword('');
      onChange();
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card>
      <CardHeader
        icon={<ShieldCheck className="h-5 w-5" />}
        title="Two-factor sign-in (2FA)"
        subtitle="With Google Authenticator, Authy or 1Password"
        action={me.totpEnabled ? <Badge tone="green" dot>Active</Badge> : <Badge tone="amber" dot>Disabled</Badge>}
      />
      <div className="px-5 pb-5">
        {me.totpEnabled ? (
          <div className="space-y-3">
            <p className="text-sm text-ink/80 leading-7">Your account is protected with one-time codes. Your password is required to disable it.</p>
            <Button variant="secondary" icon={<ShieldOff className="h-4 w-4" />} onClick={() => setDisableOpen(true)}>Disable</Button>
          </div>
        ) : setup ? (
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
            <div className="shrink-0 self-center rounded-2xl border border-line p-2 bg-white">
              {qr ? <img src={qr} alt="QR" className="h-44 w-44" /> : <div className="h-44 w-44" />}
            </div>
            <div className="flex-1 space-y-3">
              <p className="text-sm leading-7">1. Scan the QR code with your authenticator app.<br />2. Enter the 6-digit code.</p>
              <div className="flex items-center gap-1 rounded-xl bg-canvas px-3 py-2">
                <code className="ltr flex-1 truncate text-xs">{setup.secret}</code>
                <CopyButton text={setup.secret} />
              </div>
              <div className="flex gap-2">
                <Input inputMode="numeric" maxLength={6} placeholder="000000" className="ltr text-center tracking-[0.4em] font-brand" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
                <Button loading={loading} disabled={code.length !== 6} onClick={enable}>Enable</Button>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setSetup(null)}>Cancel</Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-ink/80 leading-7">Turn on two-factor sign-in: even if your password leaks, nobody can sign in without your phone.</p>
            <Button icon={<ShieldCheck className="h-4 w-4" />} onClick={start}>Set up 2FA</Button>
          </div>
        )}
      </div>
      <Modal
        open={disableOpen}
        onClose={() => setDisableOpen(false)}
        title="Disable 2FA"
        width="max-w-md"
        footer={<><Button variant="secondary" onClick={() => setDisableOpen(false)}>Cancel</Button><Button variant="danger" loading={loading} onClick={disable}>Disable</Button></>}
      >
        <Field label="Current password"><Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus /></Field>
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
      toast('error', e instanceof Error ? e.message : 'Error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card>
      <CardHeader
        icon={<UserCog className="h-5 w-5" />}
        title="Panel admins"
        subtitle="Every admin has full access"
        action={<Button size="sm" icon={<UserPlus className="h-4 w-4" />} onClick={() => { setOpen(true); setCreated(null); setUsername(''); }}>New admin</Button>}
      />
      <ul className="divide-y divide-line border-t border-line">
        {(data || []).map((a) => (
          <li key={a.username} className="flex items-center gap-3 px-5 py-3">
            <Avatar name={a.username} />
            <div className="flex-1 min-w-0">
              <p className="font-semibold ltr text-start">{a.username} {a.username === me.username && <span className="text-xs text-muted font-normal">(you)</span>}</p>
              <p className="text-xs text-muted">Since {date(a.createdAt)}</p>
            </div>
            {a.totpEnabled ? <Badge tone="green">2FA</Badge> : <Badge tone="amber">No 2FA</Badge>}
            {a.username !== me.username && (
              <Button
                variant="ghost"
                size="icon"
                onClick={async () => {
                  if (!(await confirm({ title: `Delete ${a.username}`, text: 'This admin loses access immediately.', confirm: 'Delete', danger: true }))) return;
                  try {
                    await del(`/admins/${encodeURIComponent(a.username)}`);
                    toast('success', 'Deleted');
                    void reload(true);
                  } catch (e) {
                    toast('error', e instanceof Error ? e.message : 'Error');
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
        title="New admin"
        width="max-w-md"
        footer={created ? <Button onClick={() => setOpen(false)}>Close</Button> : <><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button loading={loading} onClick={create} disabled={username.length < 3}>Create</Button></>}
      >
        {created ? (
          <div className="space-y-3">
            <p className="text-sm">This password is shown only once:</p>
            <div className="flex items-center justify-between rounded-xl bg-canvas px-4 py-3">
              <div>
                <p className="text-xs text-muted ltr">{created.username}</p>
                <p className="font-mono ltr">{created.password}</p>
              </div>
              <CopyButton text={created.password} />
            </div>
          </div>
        ) : (
          <Field label="Username" hint="3–32 characters; a strong password is generated automatically">
            <Input className="ltr" value={username} onChange={(e) => setUsername(e.target.value)} autoFocus />
          </Field>
        )}
      </Modal>
    </Card>
  );
}

interface SignupSettings {
  enabled: boolean;
  trialDays: number;
  maxDevices: number;
  googleClientIds: string[];
  appleClientIds: string[];
  publicUrl: string;
  appleRedirectUri: string | null;
  accounts: { total: number; password: number; google: number; apple: number };
}

function SignupCard() {
  const { toast } = useUi();
  const { data, reload } = useAsync(() => get<SignupSettings>('/signup-settings'), []);
  const [form, setForm] = useState<{ enabled: boolean; trialDays: string; maxDevices: string; google: string; apple: string; publicUrl: string } | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (data && !form)
      setForm({
        enabled: data.enabled,
        trialDays: String(data.trialDays),
        maxDevices: String(data.maxDevices),
        google: data.googleClientIds.join('\n'),
        apple: data.appleClientIds.join('\n'),
        publicUrl: data.publicUrl || window.location.origin.replace('://panel.', '://'),
      });
  }, [data, form]);

  const save = async () => {
    if (!form) return;
    setSaving(true);
    try {
      await put('/signup-settings', {
        enabled: form.enabled,
        trialDays: Number(form.trialDays),
        maxDevices: Number(form.maxDevices),
        googleClientIds: form.google,
        appleClientIds: form.apple,
        publicUrl: form.publicUrl,
      });
      toast('success', 'Sign-up settings saved');
      setForm(null);
      void reload(true);
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader
        icon={<Smartphone className="h-5 w-5" />}
        title="App sign-up"
        subtitle="Let people create an account on the website (opsvpn.live/account) and in the apps, with a username, Google or Apple"
        action={data?.enabled ? <Badge tone="green" dot>Open</Badge> : <Badge tone="gray" dot>Closed</Badge>}
      />
      {form && data && (
        <div className="space-y-4 px-5 pb-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-canvas px-4 py-3">
            <Toggle checked={form.enabled} onChange={(v) => setForm({ ...form, enabled: v })} label="Allow new accounts (website and apps)" />
            <p className="text-xs text-muted">
              {data.accounts.total} app accounts · {data.accounts.password} username · {data.accounts.google} Google · {data.accounts.apple} Apple
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Free trial (days)" hint="0 = no expiry"><Input type="number" min={0} value={form.trialDays} onChange={(e) => setForm({ ...form, trialDays: e.target.value })} /></Field>
            <Field label="Devices per account"><Input type="number" min={1} max={100} value={form.maxDevices} onChange={(e) => setForm({ ...form, maxDevices: e.target.value })} /></Field>
            <Field label="Panel public URL" hint="Where the apps reach /api/app (e.g. https://opsvpn.live)"><Input className="ltr" value={form.publicUrl} onChange={(e) => setForm({ ...form, publicUrl: e.target.value })} /></Field>
          </div>
          <div className="grid gap-3 lg:grid-cols-2">
            <Field label="Google OAuth client IDs" hint="One per line. The first must be the Web client ID (the app uses it as serverClientId). Empty = Google sign-in off.">
              <Textarea className="ltr font-mono text-xs" placeholder="1234-abc.apps.googleusercontent.com" value={form.google} onChange={(e) => setForm({ ...form, google: e.target.value })} />
            </Field>
            <Field
              label="Apple client IDs"
              hint={<>One per line. The first must be the Services ID (Android web flow); add the iOS bundle ID too. Return URL in Apple Developer: <span className="ltr font-mono">{data.appleRedirectUri || '—'}</span></>}
            >
              <Textarea className="ltr font-mono text-xs" placeholder="live.opsvpn.signin" value={form.apple} onChange={(e) => setForm({ ...form, apple: e.target.value })} />
            </Field>
          </div>
          <div className="flex justify-end">
            <Button loading={saving} onClick={save}>Save sign-up settings</Button>
          </div>
        </div>
      )}
    </Card>
  );
}

// ------------------------------------------------------------------ email (Resend or SMTP)
interface EmailSettings {
  provider: 'resend' | 'smtp';
  hasResendKey: boolean;
  host: string;
  port: number;
  security: 'ssl' | 'starttls' | 'none';
  user: string;
  hasPassword: boolean;
  fromEmail: string;
  fromName: string;
  requireVerification: boolean;
  ready: boolean;
}

const SMTP_PRESETS: { name: string; host: string; port: number; security: EmailSettings['security']; hint: string }[] = [
  { name: 'Gmail', host: 'smtp.gmail.com', port: 465, security: 'ssl', hint: 'Use an App password (Google Account → Security → 2-Step Verification → App passwords).' },
  { name: 'Zoho', host: 'smtp.zoho.com', port: 465, security: 'ssl', hint: 'Use your Zoho address and password (or an app-specific password).' },
  { name: 'Brevo', host: 'smtp-relay.brevo.com', port: 587, security: 'starttls', hint: 'User and key are under Brevo → SMTP & API.' },
  { name: 'Outlook', host: 'smtp.office365.com', port: 587, security: 'starttls', hint: 'Your Microsoft address and password.' },
];

function EmailCard() {
  const { toast } = useUi();
  const { data, reload } = useAsync(() => get<EmailSettings>('/email-settings'), []);
  const [form, setForm] = useState<(Omit<EmailSettings, 'hasPassword' | 'hasResendKey' | 'ready' | 'port'> & { port: string; pass: string; resendKey: string }) | null>(null);
  const [saving, setSaving] = useState(false);
  const [testTo, setTestTo] = useState('');
  const [testing, setTesting] = useState(false);
  const [hint, setHint] = useState('');
  useEffect(() => {
    if (data && !form) {
      const { hasPassword: _h, hasResendKey: _k, ready: _r, ...rest } = data;
      setForm({ ...rest, port: String(data.port), pass: '', resendKey: '' });
    }
  }, [data, form]);

  const save = async () => {
    if (!form) return;
    setSaving(true);
    try {
      await put('/email-settings', { ...form, port: Number(form.port) });
      toast('success', 'Email settings saved');
      setForm(null);
      await reload(true);
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Error');
    } finally {
      setSaving(false);
    }
  };
  const test = async () => {
    setTesting(true);
    try {
      await post('/email-settings/test', { to: testTo });
      toast('success', `Test email sent to ${testTo}`);
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Error');
    } finally {
      setTesting(false);
    }
  };

  return (
    <Card>
      <CardHeader
        icon={<Mail className="h-5 w-5" />}
        title="Email"
        subtitle="Sends the verification code on website sign-up and the “forgot password” code"
        action={data?.ready ? <Badge tone="green" dot>On</Badge> : <Badge tone="gray" dot>Not set up</Badge>}
      />
      {form && data && (
        <div className="space-y-4 px-5 pb-5">
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-canvas p-1 sm:max-w-sm">
            {(['resend', 'smtp'] as const).map((p) => (
              <button
                key={p}
                className={`h-9 rounded-lg text-sm font-semibold transition ${form.provider === p ? 'bg-white text-plum-800 shadow-sm' : 'text-muted hover:text-ink'}`}
                onClick={() => setForm({ ...form, provider: p })}
              >
                {p === 'resend' ? 'Resend (recommended)' : 'SMTP'}
              </button>
            ))}
          </div>
          {form.provider === 'resend' ? (
            <>
              <p className="rounded-xl bg-plum-50 px-4 py-2.5 text-xs leading-5 text-plum-800">
                In resend.com: <b>Domains → Add domain</b> (e.g. opsvpn.live) and add the DNS records it shows, then <b>API Keys → Create API key</b> with “Sending access”. The From address must be on the verified domain.
              </p>
              <Field label="Resend API key" hint={data.hasResendKey ? 'Saved. Leave empty to keep it.' : 'Starts with re_'}>
                <Input className="ltr" type="password" autoComplete="new-password" placeholder={data.hasResendKey ? '••••••••' : 're_…'} value={form.resendKey} onChange={(e) => setForm({ ...form, resendKey: e.target.value })} />
              </Field>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-muted">Quick fill:</span>
                {SMTP_PRESETS.map((p) => (
                  <button key={p.name} className="rounded-lg border border-line px-2.5 py-1 text-xs font-medium hover:border-plum-300 hover:text-plum-700" onClick={() => { setForm({ ...form, host: p.host, port: String(p.port), security: p.security }); setHint(p.hint); }}>
                    {p.name}
                  </button>
                ))}
              </div>
              {hint && <p className="rounded-xl bg-plum-50 px-4 py-2.5 text-xs text-plum-800">{hint}</p>}
              <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
                <Field label="SMTP server"><Input className="ltr" placeholder="smtp.gmail.com" value={form.host} onChange={(e) => setForm({ ...form, host: e.target.value })} /></Field>
                <Field label="Port"><Input className="ltr" type="number" value={form.port} onChange={(e) => setForm({ ...form, port: e.target.value })} /></Field>
                <Field label="Security">
                  <Select value={form.security} onChange={(e) => setForm({ ...form, security: e.target.value as EmailSettings['security'] })}>
                    <option value="ssl">SSL / TLS (465)</option>
                    <option value="starttls">STARTTLS (587)</option>
                    <option value="none">None</option>
                  </Select>
                </Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Username"><Input className="ltr" autoComplete="off" placeholder="you@gmail.com" value={form.user} onChange={(e) => setForm({ ...form, user: e.target.value })} /></Field>
                <Field label="Password" hint={data.hasPassword ? 'Saved. Leave empty to keep it (changing the host or username clears it).' : undefined}>
                  <Input className="ltr" type="password" autoComplete="new-password" placeholder={data.hasPassword ? '••••••••' : ''} value={form.pass} onChange={(e) => setForm({ ...form, pass: e.target.value })} />
                </Field>
              </div>
            </>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="From address" hint={form.provider === 'resend' ? 'An address on your verified domain, e.g. no-reply@opsvpn.live' : 'Usually the same as the username'}>
              <Input className="ltr" placeholder="no-reply@opsvpn.live" value={form.fromEmail} onChange={(e) => setForm({ ...form, fromEmail: e.target.value })} />
            </Field>
            <Field label="From name"><Input value={form.fromName} onChange={(e) => setForm({ ...form, fromName: e.target.value })} /></Field>
          </div>
          <div className="rounded-xl bg-canvas px-4 py-3">
            <Toggle checked={form.requireVerification} onChange={(v) => setForm({ ...form, requireVerification: v })} label="Website sign-up must confirm the email with a code" />
            <p className="mt-1 text-xs text-muted">Without email set up, sign-up still asks for an email but cannot confirm it, and “forgot password” is off.</p>
          </div>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex items-end gap-2">
              <Field label="Send a test to"><Input className="ltr !w-60" placeholder="you@example.com" value={testTo} onChange={(e) => setTestTo(e.target.value)} /></Field>
              <Button variant="secondary" icon={<Send className="h-4 w-4" />} loading={testing} disabled={!data.ready || !testTo} onClick={test}>Test</Button>
            </div>
            <Button loading={saving} onClick={save}>Save email settings</Button>
          </div>
        </div>
      )}
    </Card>
  );
}
