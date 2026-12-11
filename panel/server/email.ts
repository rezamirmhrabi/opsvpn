/**
 * Outgoing email: verification codes for website sign-up and password resets.
 *
 *   GET  /api/email-settings          admin (the API key and password are never sent back)
 *   PUT  /api/email-settings          admin
 *   POST /api/email-settings/test     admin: {to} sends a test message
 *
 * Mail goes out through Resend (https://resend.com, an API key and a verified
 * domain) or through any SMTP server (Gmail, Zoho, your host's mail server…).
 */
import nodemailer from 'nodemailer';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { EmailSettings, Store } from './store.js';

interface Deps {
  store: Store;
  audit: (req: FastifyRequest, action: string, target: string | undefined, ok: boolean, detail?: string) => void;
  error: (status: number, message: string) => Error;
}

export const EMAIL_RE = /^[^\s@<>"',;()\\[\]]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/;
export type Lang = 'en' | 'fa';
export type CodeKind = 'signup' | 'reset';

export const emailReady = (s: EmailSettings) => !!s.fromEmail && (s.provider === 'resend' ? !!s.resendKey : !!s.host);

const RESEND_API = (process.env.RESEND_API_URL || 'https://api.resend.com').replace(/\/+$/, '');
const RESEND_KEY_RE = /^re_[A-Za-z0-9_-]{8,200}$/;

interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** Sends one message with the configured provider. Throws with a readable message on failure. */
async function deliver(s: EmailSettings, m: Mail) {
  const name = s.fromName || 'OpsVPN';
  if (s.provider === 'resend') {
    let res: Response;
    try {
      res = await fetch(`${RESEND_API}/emails`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${s.resendKey}`, 'Content-Type': 'application/json', 'User-Agent': 'opsvpn-panel' },
        body: JSON.stringify({ from: `${name} <${s.fromEmail}>`, to: [m.to], subject: m.subject, text: m.text, html: m.html }),
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new Error('Resend could not be reached');
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      const msg = String(body.message || `HTTP ${res.status}`).slice(0, 300);
      throw new Error(`Resend: ${msg}`);
    }
    return;
  }
  await transport(s).sendMail({ from: { name, address: s.fromEmail }, ...m });
}

function transport(s: EmailSettings) {
  return nodemailer.createTransport({
    host: s.host,
    port: s.port,
    secure: s.security === 'ssl',
    requireTLS: s.security === 'starttls',
    auth: s.user ? { user: s.user, pass: s.pass } : undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 20_000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
}

const TEXT = {
  en: {
    signup: { subject: 'Your OpsVPN verification code', title: 'Confirm your email', body: 'Enter this code on the website to finish creating your OpsVPN account.' },
    reset: { subject: 'Your OpsVPN password reset code', title: 'Reset your password', body: 'Enter this code on the website to choose a new password.' },
    expires: 'The code expires in 15 minutes.',
    ignore: 'If you did not ask for this, you can ignore this email.',
    test: { subject: 'OpsVPN test email', body: 'Your panel can send email. Verification codes will arrive like this one.' },
  },
  fa: {
    signup: { subject: 'کد تأیید OpsVPN', title: 'ایمیل خود را تأیید کنید', body: 'این کد را در سایت وارد کنید تا ساخت حساب OpsVPN شما کامل شود.' },
    reset: { subject: 'کد بازیابی رمز OpsVPN', title: 'بازیابی رمز عبور', body: 'این کد را در سایت وارد کنید تا رمز جدید انتخاب کنید.' },
    expires: 'این کد تا ۱۵ دقیقه معتبر است.',
    ignore: 'اگر شما این درخواست را نداده‌اید، این ایمیل را نادیده بگیرید.',
    test: { subject: 'ایمیل آزمایشی OpsVPN', body: 'پنل شما می‌تواند ایمیل بفرستد. کدهای تأیید به همین شکل می‌رسند.' },
  },
} as const;

function html(lang: Lang, title: string, body: string, code: string | null, footer: string[]) {
  const rtl = lang === 'fa';
  const font = rtl ? 'Tahoma,Arial,sans-serif' : '-apple-system,Segoe UI,Roboto,Arial,sans-serif';
  return `<!doctype html><html lang="${lang}" dir="${rtl ? 'rtl' : 'ltr'}"><body style="margin:0;background:#f5f0ed;padding:32px 12px;font-family:${font}">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center">
<table role="presentation" width="100%" style="max-width:460px;background:#ffffff;border-radius:20px;overflow:hidden" cellspacing="0" cellpadding="0">
<tr><td style="background:#2b1f2b;padding:22px 28px;color:#f5f0ed;font-size:20px;font-weight:700;letter-spacing:-.5px" dir="ltr">ops<span style="color:#e27a9f">vpn</span></td></tr>
<tr><td style="padding:28px;color:#1d171c;text-align:${rtl ? 'right' : 'left'}">
<h1 style="margin:0 0 10px;font-size:20px">${title}</h1>
<p style="margin:0 0 22px;font-size:15px;line-height:1.7;color:#4a3f47">${body}</p>
${code ? `<div dir="ltr" style="text-align:center;font-size:34px;font-weight:700;letter-spacing:10px;background:#f5f0ed;border-radius:14px;padding:16px 0;color:#2b1f2b;font-family:Menlo,Consolas,monospace">${code}</div>` : ''}
${footer.map((f) => `<p style="margin:16px 0 0;font-size:13px;color:#8a7d86">${f}</p>`).join('')}
</td></tr></table></td></tr></table></body></html>`;
}

/** Sends a 6-digit code. Throws with a readable message if the mail server refuses. */
export async function sendCode(store: Store, to: string, code: string, kind: CodeKind, lang: Lang) {
  const s = store.email;
  if (!emailReady(s)) throw new Error('Email is not set up');
  const T = TEXT[lang][kind];
  const f = [TEXT[lang].expires, TEXT[lang].ignore];
  await deliver(s, {
    to,
    subject: `${T.subject}: ${code}`,
    text: `${T.title}\n\n${T.body}\n\n${code}\n\n${f.join('\n')}`,
    html: html(lang, T.title, T.body, code, f),
  });
}

export function registerEmail(app: FastifyInstance, { store, audit, error }: Deps) {
  const view = () => {
    const { pass, resendKey, ...rest } = store.email;
    return { ...rest, hasPassword: !!pass, hasResendKey: !!resendKey, ready: emailReady(store.email) };
  };

  app.get('/api/email-settings', async () => view());

  app.put<{ Body: Record<string, unknown> }>('/api/email-settings', async (req) => {
    const b = req.body || {};
    const cur = store.email;
    const str = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
    const host = str(b.host, 200).toLowerCase();
    if (host && !/^[a-z0-9.-]+$/.test(host)) throw error(400, 'SMTP host: a host name like smtp.gmail.com');
    const port = Number(b.port ?? cur.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw error(400, 'SMTP port: 1–65535');
    const security = b.security === 'ssl' || b.security === 'none' ? b.security : 'starttls';
    const provider = b.provider === 'smtp' ? 'smtp' : 'resend';
    // An empty key field keeps the saved key; clearResendKey removes it.
    const newKey = typeof b.resendKey === 'string' ? b.resendKey.trim() : '';
    if (newKey && !RESEND_KEY_RE.test(newKey)) throw error(400, 'Resend API key: it starts with re_ (Resend → API Keys)');
    const resendKey = b.clearResendKey === true ? '' : newKey || cur.resendKey;
    const fromEmail = str(b.fromEmail, 254);
    if (fromEmail && !EMAIL_RE.test(fromEmail)) throw error(400, 'From address is not a valid email');
    if (!fromEmail && (provider === 'resend' ? resendKey : host)) throw error(400, 'Set the From address');
    const fromName = str(b.fromName, 60).replace(/[\r\n"<>]/g, '');
    const user = str(b.user, 254).replace(/[\r\n]/g, '');
    // An empty password field keeps the saved one, but only for the same server and login:
    // the saved password is never sent to a different host. clearPassword removes it.
    const keep = host === cur.host && user === cur.user ? cur.pass : '';
    const pass = b.clearPassword === true ? '' : typeof b.pass === 'string' && b.pass ? b.pass.replace(/[\r\n]/g, '').slice(0, 300) : keep;
    store.setEmail({ provider, resendKey, host, port, security, user, pass, fromEmail, fromName, requireVerification: b.requireVerification !== false });
    audit(req, 'email.settings', undefined, true, emailReady(store.email) ? (provider === 'resend' ? 'resend' : host) : 'off');
    return view();
  });

  app.post<{ Body: { to?: string } }>('/api/email-settings/test', async (req) => {
    const to = String(req.body?.to || '').trim();
    if (!EMAIL_RE.test(to)) throw error(400, 'Enter a valid email address');
    const s = store.email;
    if (!emailReady(s)) throw error(400, 'Save the email settings first');
    try {
      await deliver(s, {
        to,
        subject: TEXT.en.test.subject,
        text: TEXT.en.test.body,
        html: html('en', TEXT.en.test.subject, TEXT.en.test.body, null, []),
      });
    } catch (e) {
      audit(req, 'email.test', to, false, e instanceof Error ? e.message : 'failed');
      throw error(502, `Sending failed: ${e instanceof Error ? e.message : 'unknown error'}`);
    }
    audit(req, 'email.test', to, true);
    return { sent: true };
  });
}
