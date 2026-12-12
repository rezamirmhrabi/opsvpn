/**
 * The customer area at /account: sign in / sign up, then subscription, usage, devices,
 * live connections, connection details, downloads, renewal and security.
 * Talks to the panel's /api/app/v1/portal API (same origin; cookie session).
 */
import { fallback } from './config';
import { fmtNum, isRtl, lang, setLang, t, type Key } from './i18n';
import { loadSite, type SiteData } from './site';
import { appCards, countryName, esc, ext, flagImg, icon, logo, planCard, storeBadges } from './ui';

interface Device {
  deviceId: string;
  name: string;
  platform: string;
  lastSeen: string;
  createdAt: string;
  online: boolean;
  servers: string[];
}
interface Me {
  username: string;
  password: string;
  provider: 'password' | 'google' | 'apple';
  email: string | null;
  createdAt: string | null;
  status: 'active' | 'expired' | 'disabled';
  expiresAt: string | null;
  maxDevices: number;
  onlineNow: number;
  series: { day: string; up: number; down: number }[];
  devices: Device[];
  sessions: { server: string; countryCode: string; protocol: string; since: string | null; up: number; down: number }[];
  history: { server: string; countryCode: string; protocol: string; start: string | null; stop: string | null; up: number; down: number }[];
  servers: { name: string; countryCode: string; city: string; host: string }[];
}
interface Cfg {
  signupEnabled: boolean;
  signupClosedReason?: 'disabled' | 'no-servers' | null;
  trialDays: number;
  google: { enabled: boolean };
  apple: { enabled: boolean };
  emailVerification?: boolean;
  passwordReset?: boolean;
}
/** A code was emailed: the sign-up waits for it, or a password reset does. */
interface Step {
  kind: 'signup' | 'reset';
  id: string;
  to: string;
  sentAt: number;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

let site: SiteData = fallback;
let cfg: Cfg | null = null;
let me: Me | null = null;
let view: 'loading' | 'auth' | 'dash' | 'error' = 'loading';
let tab: 'in' | 'up' | 'reset' = 'in';
let step: Step | null = null;
let signupDraft: { username: string; email: string } | null = null;
let authError = '';
let busy = '';
let showPw = false;

// ------------------------------------------------------------------ helpers
async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/app/v1/portal${path}`, {
      method,
      credentials: 'same-origin',
      headers: { 'X-OpsVPN': '1', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new HttpError(0, t('acc.err.network'));
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (data as { message?: string }).message || '';
    throw new HttpError(res.status, (lang === 'fa' && FA_ERR[msg]) || msg || t('acc.err.generic'));
  }
  return data as T;
}

/** Persian for the panel's most common sign-up / sign-in messages (the API answers in English). */
const FA_ERR: Record<string, string> = {
  'Wrong username or password': 'نام کاربری یا رمز عبور اشتباه است.',
  'Too many attempts. Try again in a few minutes.': 'تلاش‌های زیادی انجام شد. چند دقیقه دیگر امتحان کنید.',
  'The code is not correct': 'کد وارد شده درست نیست.',
  'This code has expired. Ask for a new one.': 'این کد منقضی شده است. کد جدید بگیرید.',
  'This code has expired. Start again.': 'این کد منقضی شده است. دوباره شروع کنید.',
  'Too many wrong codes. Ask for a new one.': 'کد اشتباه زیاد وارد شد. کد جدید بگیرید.',
  'Too many wrong codes. Try again later.': 'کد اشتباه زیاد وارد شد. کمی بعد دوباره امتحان کنید.',
  'Wait a minute before asking for another code.': 'یک دقیقه صبر کنید و بعد کد جدید بخواهید.',
  'Too many emails. Try again in an hour.': 'ایمیل‌های زیادی فرستاده شد. یک ساعت دیگر دوباره امتحان کنید.',
  'Too many emails. Start again later.': 'ایمیل‌های زیادی فرستاده شد. بعداً دوباره شروع کنید.',
  'Could not send the email. Check the address or try again later.': 'ارسال ایمیل ممکن نشد. آدرس را بررسی کنید یا بعداً امتحان کنید.',
  'Enter a valid email address': 'یک آدرس ایمیل معتبر وارد کنید.',
  'An account with this email already exists. Sign in or reset your password.': 'با این ایمیل قبلاً حساب ساخته شده است. وارد شوید یا رمز را بازیابی کنید.',
  'This username is taken': 'این نام کاربری قبلاً گرفته شده است.',
  'This username was just taken. Start again with another one.': 'این نام کاربری همین الان گرفته شد. با نام دیگری دوباره شروع کنید.',
  'Username: 3–32 characters, letters, digits and . _ -': 'نام کاربری: ۳ تا ۳۲ نویسه، حروف انگلیسی، عدد و . _ -',
  'Password must be at least 8 characters': 'رمز عبور باید حداقل ۸ نویسه باشد.',
  'The new password must be at least 8 characters': 'رمز جدید باید حداقل ۸ نویسه باشد.',
  'Servers are unreachable, try again later': 'سرورها در دسترس نیستند، کمی بعد امتحان کنید.',
  'Too many new accounts from this network. Try again later.': 'از این شبکه حساب‌های زیادی ساخته شده است. بعداً امتحان کنید.',
};

const tt = (k: Key, s: string, n?: number) => t(k, n).replace('%s', s);
const locale = () => (lang === 'fa' ? 'fa-IR' : 'en-US');
const date = (iso: string | null) => (iso ? new Intl.DateTimeFormat(locale(), { dateStyle: 'medium' }).format(new Date(iso)) : '—');
function ago(iso: string | null) {
  if (!iso) return '—';
  const sec = (Date.parse(iso) - Date.now()) / 1000;
  const rtf = new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' });
  const a = Math.abs(sec);
  if (a < 60) return rtf.format(Math.round(sec), 'second');
  if (a < 3600) return rtf.format(Math.round(sec / 60), 'minute');
  if (a < 86400) return rtf.format(Math.round(sec / 3600), 'hour');
  if (a < 86400 * 30) return rtf.format(Math.round(sec / 86400), 'day');
  return date(iso);
}
function bytes(n: number) {
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) {
    n /= 1024;
    i++;
  }
  return `${fmtNum(i >= 2 ? Math.round(n * 10) / 10 : Math.round(n))} ${u[i]}`;
}
const PROTO: Record<string, string> = { wireguard: 'WireGuard', ikev2: 'IKEv2', openvpn: 'OpenVPN', openconnect: 'Cisco', other: 'VPN' };
const platformIcon = (p: string) => (/android|ios|iphone|ipad/i.test(p) ? 'phone' : /chrome|firefox|edge|extension/i.test(p) ? 'globe' : 'laptop');
const PLATFORM_NAME: Record<string, string> = { android: 'Android', ios: 'iOS', windows: 'Windows', macos: 'macOS', chrome: 'Chrome', firefox: 'Firefox', linux: 'Linux' };

function toast(msg: string, tone: 'ok' | 'err' = 'ok') {
  const el = document.createElement('div');
  el.className = `fixed bottom-6 left-1/2 z-[80] -translate-x-1/2 rounded-2xl px-5 py-3 text-[14px] font-medium shadow-2xl transition-all ${
    tone === 'ok' ? 'bg-teal-500 text-ink' : 'bg-red-500 text-white'
  }`;
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => (el.style.opacity = '0'), 2800);
  setTimeout(() => el.remove(), 3200);
}

function ask(text: string, danger = false): Promise<boolean> {
  return new Promise((resolve) => {
    const el = document.createElement('div');
    el.className = 'fixed inset-0 z-[90] grid place-items-center bg-black/60 p-4 backdrop-blur-sm';
    el.innerHTML = `<div class="w-full max-w-[400px] rounded-3xl border border-line bg-ink-2 p-6 shadow-2xl" role="dialog" aria-modal="true">
      <p class="text-[16px] font-semibold leading-7">${esc(text)}</p>
      <div class="mt-6 flex justify-end gap-2">
        <button data-r="0" class="btn-ghost !h-10 !px-5 !text-[14px]">${t('acc.cancel')}</button>
        <button data-r="1" class="btn !h-10 !px-5 !text-[14px] ${danger ? 'bg-red-500 text-white hover:bg-red-400' : 'bg-text text-ink'}">${t('acc.ok')}</button>
      </div></div>`;
    const done = (v: boolean) => {
      el.remove();
      resolve(v);
    };
    el.addEventListener('click', (e) => {
      const r = (e.target as HTMLElement).closest('[data-r]')?.getAttribute('data-r');
      if (r !== null && r !== undefined) done(r === '1');
      else if (e.target === el) done(false);
    });
    document.body.appendChild(el);
    (el.querySelector('[data-r="1"]') as HTMLElement).focus();
  });
}

// ------------------------------------------------------------------ views
function header() {
  return `
  <header class="sticky top-0 z-50 border-b border-line bg-ink/80 backdrop-blur-xl">
    <div class="container-x flex h-[68px] items-center justify-between gap-3">
      ${logo('text-[21px]', '/')}
      <div class="flex items-center gap-1.5">
        <a href="/" class="hidden sm:inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-muted transition hover:text-text">${icon('home', 'h-4 w-4')}${t('acc.home')}</a>
        <button data-act="lang" class="inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-muted transition hover:text-text">${icon('languages', 'h-4 w-4')}${t('nav.lang')}</button>
        ${view === 'dash' ? `<button data-act="logout" class="inline-flex h-10 items-center gap-1.5 rounded-full border border-line bg-white/[0.04] px-4 text-[13px] font-medium transition hover:bg-white/[0.08]">${icon('logout', 'h-4 w-4 flip-rtl')}<span class="hidden sm:inline">${t('acc.logout')}</span></button>` : ''}
      </div>
    </div>
  </header>`;
}

function field(name: string, label: string, type = 'text', auto = '', attrs = '') {
  return `<label class="block">
    <span class="mb-1.5 block text-[13px] font-medium text-text/80">${label}</span>
    <input name="${name}" type="${type}" ${auto ? `autocomplete="${auto}"` : ''} required dir="ltr" ${attrs}
      class="h-12 w-full rounded-2xl border border-line bg-white/[0.03] px-4 text-[15px] outline-none transition placeholder:text-muted/60 focus:border-plum-400 focus:bg-white/[0.05] focus:ring-4 focus:ring-plum-500/20" />
  </label>`;
}

const codeField = () =>
  field('code', t('acc.code'), 'text', 'one-time-code', 'inputmode="numeric" pattern="[0-9]*" maxlength="6" placeholder="••••••" style="letter-spacing:.5em;text-align:center;font-size:20px"');

function resendLeft() {
  return step ? Math.max(0, 60 - Math.floor((Date.now() - step.sentAt) / 1000)) : 0;
}
function resendLabel() {
  const left = resendLeft();
  return left ? tt('acc.code.wait', fmtNum(left)) : t('acc.code.resend');
}

/** The form part of the auth card, by state. */
function authForm(up: boolean) {
  const btn = (label: string) => `<button class="btn-primary mt-2 w-full" ${busy ? 'disabled' : ''}>${busy === 'auth' ? spinner() : ''}${label}</button>`;
  const link = (act: string, label: string) => `<button type="button" data-act="${act}" class="text-[13px] font-semibold text-blush-300 hover:text-blush-400">${label}</button>`;
  const resend = `<button type="button" id="resendBtn" data-act="resend" class="text-[13px] font-semibold text-blush-300 hover:text-blush-400 disabled:cursor-default disabled:text-muted" ${resendLeft() ? 'disabled' : ''}>${resendLabel()}</button>`;
  if (step?.kind === 'signup')
    return `<p class="mb-5 text-[14px] leading-6 text-muted">${tt('acc.code.d', `<b class="text-text" dir="ltr">${esc(step.to)}</b>`)}</p>
      <form id="codeForm" class="auth-form space-y-4" novalidate>
        ${codeField()}
        ${btn(t('acc.code.verify'))}
      </form>
      <p class="mt-4 text-[12.5px] text-muted">${t('acc.code.spam')}</p>
      <div class="mt-4 flex items-center justify-between gap-3">${link('code-back', t('acc.code.change'))}${resend}</div>`;
  if (tab === 'reset')
    return step
      ? `<p class="mb-5 text-[14px] leading-6 text-muted">${tt('acc.reset.d2', `<b class="text-text" dir="ltr">${esc(step.to)}</b>`)}</p>
        <form id="resetFinish" class="auth-form space-y-4" novalidate>
          ${codeField()}
          ${field('password', t('acc.pw.new'), 'password', 'new-password')}
          ${field('password2', t('acc.pass2'), 'password', 'new-password')}
          ${btn(t('acc.reset.do'))}
        </form>
        <p class="mt-4 text-[12.5px] text-muted">${t('acc.code.spam')}</p>
        <div class="mt-4 flex items-center justify-between gap-3">${link('tab-in', t('acc.back'))}${resend}</div>`
      : `<p class="mb-5 text-[14px] leading-6 text-muted">${t('acc.reset.d')}</p>
        <form id="resetStart" class="auth-form space-y-4" novalidate>
          ${field('login', t('acc.login'), 'text', 'username')}
          ${btn(t('acc.reset.send'))}
        </form>
        <div class="mt-4">${link('tab-in', t('acc.back'))}</div>`;
  return `<form id="authForm" class="auth-form space-y-4" novalidate>
      ${field('username', t(up ? 'acc.user' : 'acc.login'), 'text', 'username')}
      ${up ? field('email', t('acc.email'), 'email', 'email', 'inputmode="email"') : ''}
      ${field('password', t('acc.pass'), 'password', up ? 'new-password' : 'current-password')}
      ${up ? field('password2', t('acc.pass2'), 'password', 'new-password') : ''}
      ${!up && cfg?.passwordReset ? `<div class="-mt-1 text-end">${link('tab-reset', t('acc.forgot'))}</div>` : ''}
      ${btn(t(up ? 'acc.signup' : 'acc.signin'))}
    </form>`;
}

function authView() {
  const up = tab === 'up';
  const reset = tab === 'reset';
  const coding = step?.kind === 'signup';
  const closed = up && !coding && cfg && !cfg.signupEnabled;
  const back = encodeURIComponent(`${location.origin}/account`);
  const social = [
    cfg?.google.enabled ? `<a href="/api/app/v1/auth/google/start?return=${back}" class="btn-ghost w-full !text-[15px]"><svg class="h-[18px] w-[18px]" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>${t('acc.google')}</a>` : '',
    cfg?.apple.enabled ? `<a href="/api/app/v1/auth/apple/start?return=${back}" class="btn-ghost w-full !text-[15px]"><svg class="h-[18px] w-[18px]" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16.37 12.62c-.03-2.6 2.12-3.85 2.22-3.91-1.21-1.77-3.09-2.01-3.76-2.04-1.6-.16-3.12.94-3.93.94-.81 0-2.06-.92-3.39-.89-1.74.03-3.35 1.01-4.25 2.57-1.81 3.14-.46 7.79 1.3 10.34.86 1.25 1.89 2.65 3.24 2.6 1.3-.05 1.79-.84 3.36-.84s2.01.84 3.38.81c1.4-.02 2.28-1.27 3.13-2.53.99-1.45 1.4-2.85 1.42-2.92-.03-.01-2.72-1.04-2.75-4.13zM13.79 4.98c.71-.87 1.2-2.07 1.06-3.27-1.03.04-2.28.69-3.02 1.55-.66.76-1.24 1.99-1.09 3.16 1.15.09 2.33-.58 3.05-1.44z"/></svg>${t('acc.apple')}</a>` : '',
  ].filter(Boolean);
  const title = coding ? 'acc.code.t' : reset ? 'acc.reset.t' : up ? 'acc.signup.t' : 'acc.signin.t';
  const sub = coding || reset ? '' : `${t(up ? 'acc.signup.d' : 'acc.signin.d')}${up && cfg?.trialDays ? ` ${t('acc.signup.trial', cfg.trialDays)}` : ''}`;
  const plain = coding || reset; // no tabs, no social buttons
  return `
  <main class="relative min-h-[calc(100svh-68px)] overflow-hidden">
    <div class="aurora"></div><div class="gridlines"></div>
    <div class="container-x relative grid place-items-center py-14 sm:py-20">
      <div class="w-full max-w-[440px]">
        <div class="mb-7 text-center">
          <h1 class="text-[32px] font-bold tracking-[-0.03em]">${t(title)}</h1>
          ${sub ? `<p class="mt-2 text-[15px] text-muted">${sub}</p>` : ''}
        </div>
        <div class="glass rounded-[28px] p-6 shadow-2xl shadow-black/40 sm:p-8">
          ${plain ? '' : `<div class="mb-6 grid grid-cols-2 gap-1 rounded-full bg-white/[0.04] p-1 ring-1 ring-white/5">
            <button data-act="tab-in" class="h-10 rounded-full text-[14px] font-semibold transition ${!up ? 'bg-text text-ink' : 'text-muted hover:text-text'}">${t('acc.signin')}</button>
            <button data-act="tab-up" class="h-10 rounded-full text-[14px] font-semibold transition ${up ? 'bg-text text-ink' : 'text-muted hover:text-text'}">${t('acc.signup')}</button>
          </div>`}
          ${authError ? `<div id="authErr" class="mb-5 flex items-start gap-2.5 rounded-2xl bg-red-500/10 px-4 py-3 text-[14px] text-red-300 ring-1 ring-red-400/20">${icon('alert', 'h-4 w-4 mt-0.5 shrink-0')}<span>${esc(authError)}</span></div>` : ''}
          ${closed
            ? `<p class="rounded-2xl bg-white/[0.04] px-4 py-4 text-[14px] text-muted">${t(cfg?.signupClosedReason === 'no-servers' ? 'acc.signup.noservers' : 'acc.signup.closed')}</p>
               ${site.links.telegram ? `<a href="${esc(site.links.telegram)}"${ext(site.links.telegram)} class="btn-primary mt-4 w-full">${icon('send', 'h-4 w-4')} ${t('cta.support')}</a>` : ''}`
            : authForm(up)}
          ${social.length && !closed && !plain ? `<div class="my-6 flex items-center gap-3 text-[12px] text-muted"><span class="h-px flex-1 bg-line"></span>${t('acc.or')}<span class="h-px flex-1 bg-line"></span></div><div class="space-y-2.5">${social.join('')}</div>` : ''}
        </div>
        ${plain ? '' : `<p class="mt-6 text-center text-[14px] text-muted">${t(up ? 'acc.haveacc' : 'acc.noacc')} <button data-act="${up ? 'tab-in' : 'tab-up'}" class="font-semibold text-blush-300 hover:text-blush-400">${t(up ? 'acc.signin' : 'acc.signup')}</button></p>`}
      </div>
    </div>
  </main>`;
}

const spinner = () => '<span class="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"></span>';

function card(title: string, ic: string, body: string, action = '', cls = '') {
  return `<section class="surface card-border p-5 sm:p-6 ${cls}">
    <div class="mb-5 flex items-center justify-between gap-3">
      <h2 class="flex items-center gap-2.5 text-[16px] font-semibold"><span class="grid h-9 w-9 place-items-center rounded-xl bg-white/[0.05] text-blush-300 ring-1 ring-white/10">${icon(ic, 'h-[18px] w-[18px]')}</span>${title}</h2>
      ${action}
    </div>${body}</section>`;
}

function statusBadge(s: Me['status']) {
  const tone = s === 'active' ? 'bg-teal-500/15 text-teal-300 ring-teal-400/20' : s === 'expired' ? 'bg-amber-400/15 text-amber-300 ring-amber-300/20' : 'bg-red-500/15 text-red-300 ring-red-400/20';
  return `<span class="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-semibold ring-1 ${tone}"><span class="h-1.5 w-1.5 rounded-full bg-current"></span>${t(`acc.st.${s}` as Key)}</span>`;
}

function chart(series: Me['series']) {
  const max = Math.max(1, ...series.map((d) => d.up + d.down));
  if (!series.length || series.every((d) => d.up + d.down === 0)) {
    return `<div class="grid h-40 place-items-center rounded-2xl bg-white/[0.02] text-[14px] text-muted">${t('acc.chart.empty')}</div>`;
  }
  const w = 100 / series.length;
  const bars = series
    .map((d, i) => {
      const hd = (d.down / max) * 100;
      const hu = (d.up / max) * 100;
      const tip = `${date(d.day)} — ↓ ${bytes(d.down)} · ↑ ${bytes(d.up)}`;
      return `<g><title>${esc(tip)}</title>
        <rect x="${i * w + w * 0.18}" y="${100 - hd - hu}" width="${w * 0.64}" height="${hu}" fill="#2dd4bf" opacity=".85" rx=".6"/>
        <rect x="${i * w + w * 0.18}" y="${100 - hd}" width="${w * 0.64}" height="${hd}" fill="url(#gd)" rx=".6"/>
        <rect x="${i * w}" y="0" width="${w}" height="100" fill="transparent"/></g>`;
    })
    .join('');
  return `<svg viewBox="0 0 100 100" preserveAspectRatio="none" class="h-44 w-full" dir="ltr" aria-hidden="true">
      <defs><linearGradient id="gd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f0a5c0"/><stop offset="1" stop-color="#9a6283"/></linearGradient></defs>
      ${[25, 50, 75].map((y) => `<line x1="0" x2="100" y1="${y}" y2="${y}" stroke="rgba(255,255,255,.06)" stroke-width=".3" vector-effect="non-scaling-stroke"/>`).join('')}
      ${bars}</svg>
    <div class="mt-2 flex justify-between text-[11px] text-muted" dir="ltr"><span>${date(series[0].day)}</span><span>${date(series[series.length - 1].day)}</span></div>`;
}

function copyBtn(value: string) {
  return `<button data-copy="${esc(value)}" class="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-muted transition hover:bg-white/[0.06] hover:text-text" title="${t('acc.copy')}">${icon('copy', 'h-4 w-4')}</button>`;
}

function dashView(m: Me) {
  const total = m.series.reduce((a, d) => ({ up: a.up + d.up, down: a.down + d.down }), { up: 0, down: 0 });
  const left = m.expiresAt ? Math.ceil((Date.parse(m.expiresAt) - Date.now()) / 86400000) : null;
  const plansOn = site.plans.length > 0;

  let banner = '';
  if (m.status === 'disabled') banner = t('acc.sub.disabled');
  else if (m.status === 'expired') banner = t('acc.sub.expiredMsg');
  else if (left !== null && left <= 3) banner = t('acc.sub.warn');
  const bannerHtml = banner
    ? `<div class="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl ${m.status === 'disabled' ? 'bg-red-500/10 ring-red-400/20 text-red-200' : 'bg-amber-400/10 ring-amber-300/20 text-amber-100'} px-5 py-4 ring-1">
        <span class="flex items-center gap-2.5 text-[14px]">${icon('alert', 'h-5 w-5 shrink-0')}${banner}</span>
        ${m.status !== 'disabled' && plansOn ? `<a href="#renew" class="btn-light !h-9 !px-4 !text-[13px]">${t('acc.sub.renew')}</a>` : ''}
      </div>`
    : '';

  // ---- stats
  const subLine = m.expiresAt
    ? m.status === 'expired'
      ? tt('acc.sub.ended', date(m.expiresAt))
      : tt('acc.sub.until', date(m.expiresAt))
    : t('acc.sub.unlimited');
  const subBig = m.status !== 'active' ? t(`acc.st.${m.status}` as Key) : left === null ? '∞' : left <= 0 ? t('acc.sub.today') : t('acc.sub.left', left);
  const pct = left === null ? 100 : Math.max(0, Math.min(100, (left / 30) * 100));
  const stat = (label: string, ic: string, big: string, sub: string, extra = '') =>
    `<div class="surface card-border p-4 sm:p-5"><p class="flex items-center gap-2 text-[12.5px] text-muted sm:text-[13px]">${icon(ic, 'h-4 w-4 shrink-0')}<span class="truncate">${label}</span></p>
      <p class="mt-3 text-[19px] font-bold tracking-tight sm:text-[24px]">${big}</p><p class="mt-1 text-[13px] text-muted">${sub}</p>${extra}</div>`;
  const usedDevices = m.devices.length;
  const stats = `<div class="mt-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
    ${stat(t('acc.sub'), 'card', subBig, subLine, `<div class="mt-4 h-1.5 overflow-hidden rounded-full bg-white/[0.06]"><div class="h-full rounded-full ${m.status === 'active' ? 'bg-gradient-to-r from-plum-500 to-blush-400' : 'bg-amber-400'}" style="width:${m.status === 'active' ? pct : 100}%"></div></div>`)}
    ${stat(t('acc.devices'), 'devices', `<span dir="ltr">${fmtNum(usedDevices)}<span class="text-[16px] text-muted"> / ${fmtNum(m.maxDevices)}</span></span>`, tt('acc.devices.of', fmtNum(usedDevices), m.maxDevices))}
    ${stat(t('acc.usage'), 'chart', `<span dir="ltr">${bytes(total.down + total.up)}</span>`, `↓ <span dir="ltr">${bytes(total.down)}</span> · ↑ <span dir="ltr">${bytes(total.up)}</span>`)}
    ${stat(t('acc.online'), 'wifi', m.onlineNow ? `<span class="text-teal-300">${t('acc.online.n', m.onlineNow)}</span>` : `<span class="text-muted">${t('acc.online.none')}</span>`, m.sessions.map((s) => PROTO[s.protocol] || s.protocol).filter((v, i, a) => a.indexOf(v) === i).join(' · ') || '—')}
  </div>`;

  // ---- usage + credentials
  const usage = card(
    t('acc.usage'),
    'chart',
    `${chart(m.series)}<div class="mt-4 flex gap-5 text-[13px] text-muted"><span class="flex items-center gap-2"><span class="h-2.5 w-2.5 rounded-sm bg-blush-300"></span>${t('acc.down')}</span><span class="flex items-center gap-2"><span class="h-2.5 w-2.5 rounded-sm bg-teal-400"></span>${t('acc.up')}</span></div>`,
  );
  const row = (label: string, value: string, mask = false) => `
    <div class="flex items-center gap-2 rounded-2xl bg-white/[0.03] px-4 py-2.5 ring-1 ring-white/5">
      <div class="min-w-0 flex-1"><p class="text-[11.5px] text-muted">${label}</p><p class="truncate font-mono text-[14.5px]" dir="ltr">${mask && !showPw ? '•'.repeat(12) : esc(value)}</p></div>
      ${mask ? `<button data-act="pw" class="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-muted transition hover:bg-white/[0.06] hover:text-text" title="${t(showPw ? 'acc.hide' : 'acc.show')}">${icon(showPw ? 'eyeOff' : 'eye', 'h-4 w-4')}</button>` : ''}
      ${copyBtn(value)}
    </div>`;
  const servers = m.servers
    .map(
      (s) => `<div class="flex items-center gap-3 rounded-2xl bg-white/[0.03] px-4 py-2.5 ring-1 ring-white/5">
        ${flagImg(s.countryCode, 'h-7 w-7')}
        <div class="min-w-0 flex-1"><p class="truncate text-[14px] font-medium">${esc(s.city || countryName(s.countryCode))} <span class="text-muted">· ${esc(countryName(s.countryCode))}</span></p><p class="truncate font-mono text-[12.5px] text-muted" dir="ltr">${esc(s.host)}</p></div>
        ${s.host ? copyBtn(s.host) : ''}
      </div>`,
    )
    .join('');
  const creds = card(
    t('acc.creds'),
    'key',
    `<p class="-mt-2 mb-4 text-[13px] leading-6 text-muted">${t('acc.creds.d')}</p>
     <div class="space-y-2">${row(t('acc.user'), m.username)}${row(t('acc.pass'), m.password, true)}</div>
     <p class="mb-2 mt-5 text-[12px] font-semibold uppercase tracking-wider text-muted">${t('acc.servers')}</p>
     <div class="space-y-2">${servers}</div>
     <details class="mt-4 rounded-2xl bg-white/[0.02] ring-1 ring-white/5"><summary class="cursor-pointer px-4 py-3 text-[13px] font-medium text-text/85">${t('acc.manual')}</summary>
       <ul class="space-y-1.5 px-4 pb-4 text-[12.5px] leading-6 text-muted"><li>${t('acc.manual.ikev2')}</li><li>${t('acc.manual.cisco')}</li><li>${t('acc.manual.ovpn')}</li></ul></details>`,
  );

  // ---- devices
  const devs = m.devices.length
    ? `<div class="space-y-2.5">${m.devices
        .map(
          (d) => `<div class="flex items-center gap-3 rounded-2xl bg-white/[0.03] px-4 py-3 ring-1 ring-white/5">
          <span class="relative grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-white/[0.05] text-plum-300 ring-1 ring-white/10">${icon(platformIcon(d.platform), 'h-5 w-5', 1.8)}${d.online ? '<span class="absolute -end-0.5 -top-0.5 h-3 w-3 rounded-full bg-teal-400 ring-2 ring-ink-2"></span>' : ''}</span>
          <div class="min-w-0 flex-1">
            <p class="truncate text-[14.5px] font-semibold">${esc(d.name || PLATFORM_NAME[d.platform.toLowerCase()] || t('acc.dev.unnamed'))}${d.online ? ` <span class="ms-1 text-[11.5px] font-medium text-teal-300">${t('acc.dev.on')}</span>` : ''}</p>
            <p class="truncate text-[12.5px] text-muted">${d.lastSeen ? tt('acc.dev.seen', ago(d.lastSeen)) : d.createdAt ? tt('acc.dev.added', ago(d.createdAt)) : `<span dir="ltr" class="font-mono">${esc(d.deviceId.slice(0, 12))}</span>`}${d.platform && d.name ? ` · ${esc(PLATFORM_NAME[d.platform.toLowerCase()] || d.platform)}` : ''}</p>
          </div>
          <button data-remove="${esc(d.deviceId)}" class="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-3 text-[13px] text-muted transition hover:bg-red-500/10 hover:text-red-300">${icon('trash', 'h-4 w-4')}<span class="hidden sm:inline">${t('acc.dev.remove')}</span></button>
        </div>`,
        )
        .join('')}</div>`
    : `<p class="rounded-2xl bg-white/[0.02] px-4 py-6 text-center text-[14px] text-muted">${t('acc.dev.none')}</p>`;
  const devices = card(t('acc.devlist'), 'devices', `<p class="-mt-2 mb-4 text-[13px] leading-6 text-muted">${t('acc.devlist.d')}</p>${devs}`, `<span class="text-[13px] text-muted" dir="ltr">${fmtNum(m.devices.length)} / ${fmtNum(m.maxDevices)}</span>`);

  // ---- sessions + history
  const live = m.sessions.length
    ? m.sessions
        .map(
          (s) => `<div class="flex items-center gap-3 rounded-2xl bg-teal-500/[0.06] px-4 py-3 ring-1 ring-teal-400/15">
          ${flagImg(s.countryCode, 'h-7 w-7')}
          <div class="min-w-0 flex-1"><p class="truncate text-[14px] font-semibold">${esc(s.server)} · <span class="text-teal-300">${PROTO[s.protocol] || esc(s.protocol)}</span></p>
          <p class="text-[12.5px] text-muted">${ago(s.since)} · ↓ <span dir="ltr">${bytes(s.down)}</span> ↑ <span dir="ltr">${bytes(s.up)}</span></p></div></div>`,
        )
        .join('')
    : `<p class="rounded-2xl bg-white/[0.02] px-4 py-5 text-center text-[14px] text-muted">${t('acc.sess.none')}</p>`;
  const hist = m.history.length
    ? `<div class="mt-5 divide-y divide-line">${m.history
        .slice(0, 8)
        .map(
          (h) => `<div class="flex items-center gap-3 py-2.5 text-[13px]">
          <span class="w-20 shrink-0 font-medium">${PROTO[h.protocol] || esc(h.protocol)}</span>
          <span class="min-w-0 flex-1 truncate text-muted">${esc(h.server)} · ${ago(h.start)}</span>
          ${h.stop ? `<span class="shrink-0 text-muted" dir="ltr">${bytes(h.up + h.down)}</span>` : `<span class="shrink-0 text-teal-300">${t('acc.hist.live')}</span>`}
        </div>`,
        )
        .join('')}</div>`
    : '';
  const sessions = card(
    t('acc.sess'),
    'wifi',
    `<div class="space-y-2">${live}</div>${m.history.length ? `<p class="mt-6 text-[12px] font-semibold uppercase tracking-wider text-muted">${t('acc.hist')}</p>${hist}` : ''}`,
    m.sessions.length ? `<button data-act="kick" class="inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-[13px] text-muted transition hover:bg-white/[0.06] hover:text-text">${icon('power', 'h-4 w-4')}${t('acc.sess.kill')}</button>` : '',
  );

  // ---- downloads, plans, security
  const downloads = `<section class="mt-10"><h2 class="mb-4 flex items-center gap-2.5 text-[20px] font-bold tracking-tight">${icon('download', 'h-5 w-5 text-blush-300')}${t('acc.dl')}</h2>
    <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">${appCards(site, false)}</div>${storeBadges(site, false)}</section>`;
  const n = site.plans.length;
  const plans = plansOn
    ? `<section id="renew" class="mt-12 scroll-mt-24"><h2 class="flex items-center gap-2.5 text-[20px] font-bold tracking-tight">${icon('card', 'h-5 w-5 text-blush-300')}${t('acc.plans')}</h2>
      <div class="mt-3 flex flex-wrap items-center gap-2 text-[14px] text-muted">${t('acc.plans.d')}
        <span class="inline-flex items-center gap-1 rounded-xl bg-white/[0.05] py-1 pe-1 ps-3 font-mono text-text ring-1 ring-white/10" dir="ltr">${esc(m.username)}${copyBtn(m.username)}</span></div>
      <div class="mt-8 grid items-center gap-5 ${n === 1 ? 'max-w-[420px]' : n === 2 ? 'md:grid-cols-2 max-w-[860px]' : n >= 4 ? 'md:grid-cols-2 xl:grid-cols-4' : 'md:grid-cols-2 lg:grid-cols-3'}">${site.plans.map((p) => planCard(p, n >= 4).replace('reveal ', '')).join('')}</div></section>`
    : '';
  const pwInput = (name: string, label: string, auto: string) => field(name, label, 'password', auto);
  const security = `<section class="mt-12 grid gap-4 lg:grid-cols-2">
    ${card(
      t('acc.pw.t'),
      'lock',
      `<p class="-mt-2 mb-4 text-[13px] leading-6 text-muted">${t('acc.pw.d')}</p>
       ${m.provider !== 'password' ? `<p class="mb-4 rounded-2xl bg-white/[0.03] px-4 py-3 text-[13px] text-muted">${tt('acc.pw.social', m.provider === 'google' ? 'Google' : 'Apple')}</p>` : ''}
       <form id="pwForm" class="space-y-3" novalidate>${pwInput('current', t('acc.pw.cur'), 'current-password')}${pwInput('next', t('acc.pw.new'), 'new-password')}${pwInput('next2', t('acc.pass2'), 'new-password')}
       <button class="btn-light w-full !text-[15px]" ${busy ? 'disabled' : ''}>${busy === 'pw' ? spinner() : ''}${t('acc.pw.save')}</button></form>`,
    )}
    ${card(
      t('acc.del.t'),
      'trash',
      `<p class="-mt-2 mb-4 text-[13px] leading-6 text-muted">${t('acc.del.d')}</p>
       <form id="delForm" class="space-y-3" novalidate>${pwInput('password', t('acc.pass'), 'current-password')}
       <button class="btn w-full border border-red-400/30 bg-red-500/10 !text-[15px] text-red-200 hover:bg-red-500/20" ${busy ? 'disabled' : ''}>${busy === 'del' ? spinner() : ''}${t('acc.del.btn')}</button></form>`,
      '',
      'border-red-500/10',
    )}
  </section>`;

  const support = site.links.telegram || (site.links.email ? `mailto:${site.links.email}` : '');
  return `
  <main class="relative overflow-hidden pb-20">
    <div class="aurora opacity-70"></div>
    <div class="container-x relative pt-10 sm:pt-14">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div class="flex flex-wrap items-center gap-3"><h1 class="text-[30px] font-bold tracking-[-0.03em] sm:text-[38px]">${tt('acc.hi', `<span dir="ltr">${esc(m.username)}</span>`)}</h1>${statusBadge(m.status)}</div>
          <p class="mt-2 text-[14px] text-muted">${m.email ? `<span dir="ltr">${esc(m.email)}</span> · ` : ''}${m.createdAt ? tt('acc.since', date(m.createdAt)) : ''}</p>
        </div>
        <div class="flex gap-2">
          <button data-act="refresh" class="btn-ghost !h-10 !px-4 !text-[14px]">${busy === 'refresh' ? spinner() : icon('refresh', 'h-4 w-4')}${t('acc.refresh')}</button>
          ${plansOn ? `<a href="#renew" class="btn-primary !h-10 !px-5 !text-[14px]">${t('acc.sub.renew')}</a>` : ''}
        </div>
      </div>
      ${bannerHtml}
      ${stats}
      <div class="mt-4 grid items-start gap-4 lg:grid-cols-[1.35fr_1fr]"><div class="space-y-4">${usage}${devices}</div><div class="space-y-4">${creds}${sessions}</div></div>
      ${downloads}
      ${plans}
      ${security}
      ${support ? `<p class="mt-12 text-center text-[14px] text-muted">${t('acc.support')} <a href="${esc(support)}"${ext(support)} class="font-semibold text-blush-300 hover:text-blush-400">${t('cta.support')}</a></p>` : ''}
    </div>
  </main>`;
}

function errorView(msg: string) {
  return `<main class="container-x grid min-h-[60svh] place-items-center py-20 text-center">
    <div><div class="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-red-500/10 text-red-300">${icon('alert', 'h-6 w-6')}</div>
    <p class="mt-5 text-[18px] font-semibold">${t('acc.load.err')}</p><p class="mt-1 text-[14px] text-muted">${esc(msg)}</p>
    <button data-act="refresh" class="btn-light mt-6">${icon('refresh', 'h-4 w-4')}${t('acc.retry')}</button></div></main>`;
}

let lastError = '';
function render() {
  document.documentElement.lang = lang;
  document.documentElement.dir = isRtl() ? 'rtl' : 'ltr';
  document.title = `${t('acc.title')} — OpsVPN`;
  const body =
    view === 'loading'
      ? `<main class="grid min-h-[70svh] place-items-center"><span class="h-8 w-8 animate-spin rounded-full border-2 border-plum-400 border-t-transparent"></span></main>`
      : view === 'auth'
        ? authView()
        : view === 'error'
          ? errorView(lastError)
          : dashView(me!);
  document.getElementById('app')!.innerHTML = header() + body;
  (document.querySelector('.auth-form input') as HTMLInputElement | null)?.focus();
  tickResend();
}

/** Counts the resend button down without re-rendering (that would clear what was typed). */
let resendTimer = 0;
function tickResend() {
  clearInterval(resendTimer);
  if (!step || !resendLeft()) return;
  resendTimer = window.setInterval(() => {
    const b = document.getElementById('resendBtn') as HTMLButtonElement | null;
    if (!b) return clearInterval(resendTimer);
    b.textContent = resendLabel();
    b.disabled = resendLeft() > 0;
    if (!b.disabled) clearInterval(resendTimer);
  }, 1000);
}

/** Puts typed values (never passwords) back after a re-render, e.g. to show an error. */
function refill(formId: string, v: Record<string, string>) {
  const f = document.getElementById(formId);
  if (!f) return;
  for (const [k, val] of Object.entries(v)) {
    const i = f.querySelector<HTMLInputElement>(`input[name="${k}"]`);
    if (i && i.type !== 'password') i.value = val;
  }
}

// ------------------------------------------------------------------ actions
async function loadMe(quiet = false) {
  try {
    me = await call<Me>('GET', '/me');
    view = 'dash';
  } catch (e) {
    const err = e as HttpError;
    if (err.status === 401) {
      me = null;
      view = 'auth';
    } else if (!quiet || !me) {
      lastError = err.message;
      view = 'error';
    } else toast(err.message, 'err');
  }
  render();
}

const formValues = (f: HTMLFormElement) => Object.fromEntries(new FormData(f)) as Record<string, string>;

async function onSubmit(e: SubmitEvent) {
  const f = e.target as HTMLFormElement;
  if (!f.id) return;
  e.preventDefault();
  if (busy) return;
  const v = formValues(f);
  const authFlow = async (fn: () => Promise<void>) => {
    busy = 'auth';
    authError = '';
    render();
    try {
      await fn();
      busy = '';
      render();
    } catch (err) {
      busy = '';
      authError = (err as Error).message;
      render();
      refill(f.id, v);
    }
  };
  if (f.id === 'authForm') {
    const up = tab === 'up';
    if (!v.username?.trim() || !v.password || (up && !v.email?.trim())) {
      authError = t('acc.fill');
      render();
      return refill(f.id, v);
    }
    if (up && v.password !== v.password2) {
      authError = t('acc.mismatch');
      render();
      return refill(f.id, v);
    }
    await authFlow(async () => {
      if (!up) {
        await call('POST', '/login', { username: v.username.trim(), password: v.password });
        return loadMe();
      }
      const r = await call<{ verify?: boolean; id?: string; email?: string }>('POST', '/signup', {
        username: v.username.trim(),
        email: v.email.trim(),
        password: v.password,
        lang,
      });
      if (r.verify && r.id) {
        step = { kind: 'signup', id: r.id, to: r.email || v.email.trim(), sentAt: Date.now() };
        signupDraft = { username: v.username.trim(), email: v.email.trim() };
        return;
      }
      await loadMe();
    });
  } else if (f.id === 'codeForm' && step) {
    const code = (v.code || '').replace(/\D/g, '');
    if (code.length !== 6) {
      authError = t('acc.code.bad');
      return render();
    }
    const id = step.id;
    await authFlow(async () => {
      await call('POST', '/signup/verify', { id, code });
      step = null;
      signupDraft = null;
      await loadMe();
    });
  } else if (f.id === 'resetStart') {
    const login = (v.login || '').trim();
    if (!login) return;
    await authFlow(async () => {
      const r = await call<{ id: string }>('POST', '/reset/start', { login, lang });
      step = { kind: 'reset', id: r.id, to: login, sentAt: Date.now() };
    });
  } else if (f.id === 'resetFinish' && step) {
    const code = (v.code || '').replace(/\D/g, '');
    if (code.length !== 6) {
      authError = t('acc.code.bad');
      render();
      return refill(f.id, v);
    }
    if (!v.password) return;
    if (v.password !== v.password2) {
      authError = t('acc.mismatch');
      render();
      return refill(f.id, v);
    }
    const id = step.id;
    await authFlow(async () => {
      await call('POST', '/reset/finish', { id, code, password: v.password });
      step = null;
      tab = 'in';
      toast(t('acc.reset.done'));
      await loadMe();
    });
  } else if (f.id === 'pwForm') {
    if (!v.current || !v.next) return;
    if (v.next !== v.next2) return toast(t('acc.mismatch'), 'err');
    busy = 'pw';
    render();
    try {
      const r = await call<{ partial: boolean }>('POST', '/password', { current: v.current, next: v.next });
      busy = '';
      toast(t(r.partial ? 'acc.pw.partial' : 'acc.pw.ok'));
      await loadMe(true);
    } catch (err) {
      busy = '';
      render();
      toast((err as Error).message, 'err');
    }
  } else if (f.id === 'delForm') {
    if (!v.password) return;
    if (!(await ask(t('acc.del.confirm'), true))) return;
    busy = 'del';
    render();
    try {
      await call('POST', '/delete', { password: v.password });
      busy = '';
      me = null;
      view = 'auth';
      render();
      toast(t('acc.del.done'));
    } catch (err) {
      busy = '';
      render();
      toast((err as Error).message, 'err');
    }
  }
}

async function onClick(e: MouseEvent) {
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-act],[data-copy],[data-remove]');
  if (!el) return;
  const copy = el.getAttribute('data-copy');
  if (copy !== null) {
    try {
      await navigator.clipboard.writeText(copy);
      toast(t('acc.copied'));
    } catch {
      /* clipboard blocked */
    }
    return;
  }
  const remove = el.getAttribute('data-remove');
  if (remove) {
    if (!(await ask(t('acc.dev.confirm'), true))) return;
    try {
      await call('POST', '/devices/remove', { deviceId: remove });
      toast(t('acc.dev.removed'));
      await loadMe(true);
    } catch (err) {
      toast((err as Error).message, 'err');
    }
    return;
  }
  switch (el.getAttribute('data-act')) {
    case 'lang':
      setLang(lang === 'fa' ? 'en' : 'fa');
      return render();
    case 'tab-in':
    case 'tab-up':
    case 'tab-reset': {
      const a = el.getAttribute('data-act');
      tab = a === 'tab-up' ? 'up' : a === 'tab-reset' ? 'reset' : 'in';
      authError = '';
      step = null;
      if (tab === 'up') void loadCfg().then(render);
      return render();
    }
    case 'code-back': {
      // Back to the sign-up form, with what was typed (the password has to be entered again).
      const draft = signupDraft;
      step = null;
      authError = '';
      tab = 'up';
      render();
      if (draft) refill('authForm', draft);
      (document.querySelector('#authForm input[name=email]') as HTMLInputElement | null)?.focus();
      return;
    }
    case 'resend': {
      if (!step || resendLeft()) return;
      const b = el as HTMLButtonElement;
      b.disabled = true;
      try {
        await call('POST', '/code/resend', { id: step.id });
        step.sentAt = Date.now();
        authError = '';
        toast(t('acc.code.sent'));
        tickResend();
        document.getElementById('authErr')?.remove();
      } catch (err) {
        b.disabled = false;
        toast((err as Error).message, 'err');
      }
      if (step) {
        b.textContent = resendLabel();
        b.disabled = resendLeft() > 0;
      }
      return;
    }
    case 'pw':
      showPw = !showPw;
      return render();
    case 'refresh':
      busy = 'refresh';
      if (view === 'error') view = 'loading';
      render();
      busy = '';
      return loadMe(true);
    case 'kick':
      if (!(await ask(t('acc.sess.confirm')))) return;
      try {
        await call('POST', '/disconnect');
        toast(t('acc.sess.killed'));
        setTimeout(() => void loadMe(true), 1500);
      } catch (err) {
        toast((err as Error).message, 'err');
      }
      return;
    case 'logout':
      await call('POST', '/logout').catch(() => undefined);
      me = null;
      view = 'auth';
      tab = 'in';
      step = null;
      return render();
  }
}

async function loadCfg() {
  try {
    const r = await fetch('/api/app/v1/config', { credentials: 'omit', cache: 'no-store' });
    if (r.ok) cfg = (await r.json()) as Cfg;
  } catch {
    /* keep the last answer */
  }
}

export async function mount() {
  document.addEventListener('click', (e) => void onClick(e));
  document.addEventListener('submit', (e) => void onSubmit(e as SubmitEvent));
  render();

  // Back from a Google / Apple sign-in: ?code=… (or ?error=…)
  const q = new URLSearchParams(location.search);
  const code = q.get('code');
  const err = q.get('error');
  if (code || err) history.replaceState(null, '', '/account');
  const [s] = await Promise.all([loadSite(), loadCfg()]);
  site = s.data;
  if (code) {
    try {
      await call('POST', '/exchange', { code });
    } catch (e) {
      authError = (e as Error).message;
    }
  } else if (err) {
    authError = t(err === 'cancelled' ? 'acc.err.cancelled' : err === 'expired' ? 'acc.err.expired' : 'acc.err.generic');
  }
  await loadMe();
}
