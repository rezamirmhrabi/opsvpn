/** Building blocks shared by the home page and the account pages. */
import { fmtNum, lang, t, type Key } from './i18n';
import { downloadFor, PLATFORMS, STORES, type Plan, type SiteData, type StoreKey } from './site';

/** Everything that comes from the panel is text: escape it before it goes into markup. */
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
/** The buy buttons go to the account page (sign-up) until a buy link is set in the panel. */
export const buyHref = (url: string) => url || '/account';
export const ext = (href: string) => (/^https?:/i.test(href) ? ' target="_blank" rel="noopener noreferrer"' : '');

// ------------------------------------------------------------------ icons
const P: Record<string, string> = {
  zap: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>',
  shuffle: '<path d="m18 14 4 4-4 4"/><path d="m18 2 4 4-4 4"/><path d="M2 18h1.97a4 4 0 0 0 3.3-1.7l5.45-8.6a4 4 0 0 1 3.3-1.7H22"/><path d="M2 6h1.97a4 4 0 0 1 3.3 1.7l.4.6"/><path d="M22 18h-6.04a4 4 0 0 1-3.3-1.8l-.36-.45"/>',
  eyeOff: '<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/>',
  power: '<path d="M12 2v10"/><path d="M18.4 6.6a9 9 0 1 1-12.77.04"/>',
  shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
  shieldCheck: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
  devices: '<rect width="10" height="14" x="12" y="8" rx="2"/><path d="M4 16V6a2 2 0 0 1 2-2h12"/><path d="M2 20h8"/>',
  phone: '<rect width="14" height="20" x="5" y="2" rx="3"/><path d="M12 18h.01"/>',
  laptop: '<path d="M20 16V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9m16 0H4m16 0 1.28 2.55a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45L4 16"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  arrow: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
  send: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
  mail: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
  menu: '<line x1="4" x2="20" y1="7" y2="7"/><line x1="4" x2="20" y1="17" y2="17"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  dns: '<rect width="20" height="8" x="2" y="2" rx="2"/><rect width="20" height="8" x="2" y="14" rx="2"/><path d="M6 6h.01"/><path d="M6 18h.01"/>',
  languages: '<path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  user: '<circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  eye: '<path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0"/><circle cx="12" cy="12" r="3"/>',
  key: '<path d="m15.5 7.5 2.3 2.3a1 1 0 0 0 1.4 0l2.1-2.1a1 1 0 0 0 0-1.4L19 4"/><path d="m21 2-9.6 9.6"/><circle cx="7.5" cy="15.5" r="5.5"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  chart: '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
  server: '<rect width="20" height="8" x="2" y="2" rx="2"/><rect width="20" height="8" x="2" y="14" rx="2"/><line x1="6" x2="6.01" y1="6" y2="6"/><line x1="6" x2="6.01" y1="18" y2="18"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  card: '<rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" x2="22" y1="10" y2="10"/>',
  home: '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  wifi: '<path d="M12 20h.01"/><path d="M2 8.82a15 15 0 0 1 20 0"/><path d="M5 12.86a10 10 0 0 1 14 0"/><path d="M8.5 16.43a5 5 0 0 1 7 0"/>',
};
export const icon = (n: string, cls = 'h-5 w-5', sw = 2) =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n]}</svg>`;

export const logoMark = (cls = 'h-8 w-8') => `<svg viewBox="0 0 120 130" class="${cls}" aria-hidden="true">
  <path d="M34 62V40a26 26 0 0 1 52 0v22" fill="none" stroke="#F5F0ED" stroke-width="13"/>
  <rect x="14" y="56" width="92" height="70" rx="20" fill="#7B4A6A"/>
  <circle cx="60" cy="84" r="10" fill="#F5F0ED"/><rect x="56" y="86" width="8" height="24" rx="4" fill="#F5F0ED"/>
  <circle cx="98" cy="54" r="15" fill="#0C0A0C"/><circle cx="98" cy="54" r="10" fill="#E27A9F"/></svg>`;
export const logo = (size = 'text-[22px]', href = '#top') =>
  `<a href="${href}" class="flex items-center gap-2.5" dir="ltr" aria-label="OpsVPN">${logoMark()}<span class="font-bold tracking-[-0.04em] ${size}"><span class="text-text">ops</span><span class="text-blush-500">vpn</span></span></a>`;

export const flagImg = (cc: string, cls = 'h-8 w-8') =>
  `<img src="/flags/${cc.toLowerCase()}.png" alt="" class="${cls} rounded-full object-cover ring-1 ring-white/10" loading="lazy" />`;
export function countryName(cc: string) {
  try {
    return new Intl.DisplayNames([lang === 'fa' ? 'fa' : 'en'], { type: 'region' }).of(cc) || cc;
  } catch {
    return cc;
  }
}

// ------------------------------------------------------------------ plans
export function lengthLabel(days: number) {
  if (days % 365 === 0) return days === 365 ? t('price.year') : t('price.years', days / 365);
  if (days % 30 === 0) return days === 30 ? t('price.month') : t('price.months', days / 30);
  if (days % 7 === 0) return days === 7 ? t('price.week') : t('price.weeks', days / 7);
  return t('price.days', days);
}
export function money(n: number, p: Pick<Plan, 'currency' | 'currencyAfter'>) {
  const num = Number.isInteger(n) ? fmtNum(n) : fmtNum(n, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const c = esc(p.currency);
  if (!c) return num;
  return p.currencyAfter ? `${num}<span class="ms-1 text-[0.5em] font-semibold text-muted">${c}</span>` : c.length === 1 ? `${c}${num}` : `<span class="me-1 text-[0.5em] font-semibold text-muted">${c}</span>${num}`;
}

export function planCard(p: Plan, compact = false) {
  const months = p.days / 30;
  const monthly = p.days > 31 && p.price > 0 ? Math.round((p.price / months) * 100) / 100 : null;
  const save = p.oldPrice ? Math.round((1 - p.price / p.oldPrice) * 100) : 0;
  const feats = [
    `${fmtNum(p.devices)} ${t(p.devices === 1 ? 'price.device' : 'price.devices')}`,
    t('price.all'),
    t('price.unlimited'),
    ...p.features.map(esc),
    t('price.support'),
  ];
  const f = p.featured;
  return `
  <div class="reveal relative flex flex-col rounded-[28px] p-7 sm:p-8 ${f
    ? 'bg-gradient-to-b from-plum-700/70 via-plum-800/60 to-ink-2 ring-1 ring-blush-400/40 shadow-[0_30px_80px_-30px_rgb(226_122_159/.45)] lg:-my-4 lg:py-12'
    : 'card-border surface'}">
    <div class="flex items-center justify-between gap-3">
      <h3 class="text-[18px] font-semibold">${esc(p.name)}</h3>
      ${p.badge ? `<span class="rounded-full ${f ? 'bg-white text-plum-800' : 'bg-blush-500/15 text-blush-300'} px-3 py-1 text-[12px] font-bold">${esc(p.badge)}</span>` : ''}
    </div>
    <p class="mt-1 text-[14px] ${f ? 'text-white/70' : 'text-muted'}">${lengthLabel(p.days)}</p>
    <div class="mt-7 flex flex-wrap items-end gap-x-3 gap-y-1" dir="ltr">
      <span class="${compact ? 'text-[38px]' : 'text-[48px]'} font-bold leading-none tracking-[-0.04em]">${money(p.price, p)}</span>
      ${p.oldPrice ? `<span class="mb-1.5 text-[16px] ${f ? 'text-white/45' : 'text-muted/70'} line-through">${money(p.oldPrice, p)}</span>` : ''}
    </div>
    <div class="mt-2 flex min-h-[24px] flex-wrap items-center gap-2 text-[13px]">
      ${monthly ? `<span class="${f ? 'text-white/75' : 'text-muted'}"><span dir="ltr">≈ ${money(monthly, p)}</span> ${t('price.perMonth')}</span>` : ''}
      ${save >= 5 ? `<span class="rounded-full bg-teal-500/15 px-2 py-0.5 font-semibold text-teal-300">${t('price.save')} ${fmtNum(save)}%</span>` : ''}
    </div>
    <ul class="mt-7 space-y-3 text-[14.5px]">
      ${feats.map((x) => `<li class="flex items-start gap-3"><span class="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full ${f ? 'bg-white/15 text-white' : 'bg-teal-500/15 text-teal-300'}">${icon('check', 'h-3 w-3', 3)}</span><span class="${f ? 'text-white/90' : 'text-text/85'}">${x}</span></li>`).join('')}
    </ul>
    <a href="${esc(buyHref(p.buyUrl))}"${ext(p.buyUrl)} class="${f ? 'btn-light' : 'btn-ghost'} mt-9 w-full">${t('price.buy')} ${icon('arrow', 'h-4 w-4 flip-rtl')}</a>
  </div>`;
}

// ------------------------------------------------------------------ apps
const APP_ICON: Record<(typeof PLATFORMS)[number], string> = { android: 'phone', ios: 'phone', windows: 'laptop', macos: 'laptop', chrome: 'globe', firefox: 'globe' };
export function sizeLabel(n: number) {
  return n >= 1048576 ? `${fmtNum(Math.round((n / 1048576) * 10) / 10)} MB` : `${fmtNum(Math.max(1, Math.round(n / 1024)))} KB`;
}

/** The six download cards; uploaded files download directly, links open the store. */
export function appCards(site: SiteData, reveal = true) {
  const rv = reveal ? 'reveal ' : '';
  return PLATFORMS.map((k) => {
    const d = downloadFor(site, k);
    const meta = d?.direct ? [d.version ? `v${esc(d.version)}` : '', d.size ? sizeLabel(d.size) : ''].filter(Boolean).join(' · ') : '';
    const inner = `
        <span class="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-white/[0.05] text-plum-300 ring-1 ring-white/10 transition group-hover:text-blush-300">${icon(APP_ICON[k], 'h-6 w-6', 1.8)}</span>
        <div class="min-w-0 flex-1"><p class="text-[16px] font-semibold">${t(`apps.${k}` as Key)}</p><p class="truncate text-[13px] text-muted">${t(`apps.${k}.d` as Key)}${meta ? ` · <span dir="ltr">${meta}</span>` : ''}</p></div>
        ${d
          ? `<span class="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-text px-4 text-[13px] font-semibold text-ink transition group-hover:bg-white">${icon('download', 'h-3.5 w-3.5')}${t('apps.get')}</span>`
          : `<span class="shrink-0 rounded-full border border-line px-3 py-1.5 text-[12px] text-muted">${t('apps.soon')}</span>`}`;
    return d
      ? `<a href="${esc(d.href)}"${d.direct ? ' download' : ext(d.href)} class="group ${rv}spot flex items-center gap-4 rounded-3xl border border-line bg-ink-2 p-5 transition hover:border-white/20 hover:-translate-y-0.5">${inner}</a>`
      : `<div class="${rv}flex items-center gap-4 rounded-3xl border border-line bg-ink-2/60 p-5 opacity-80">${inner}</div>`;
  }).join('');
}

// ------------------------------------------------------------------ store badges
const LOGO: Record<StoreKey, string> = {
  googlePlay:
    '<svg viewBox="0 0 24 24" class="h-7 w-7"><path fill="#00D7FE" d="M3.6 2.2 13.4 12l-9.8 9.8c-.4-.2-.6-.6-.6-1.1V3.3c0-.5.2-.9.6-1.1z"/><path fill="#FFCE00" d="m16.7 15.3-3.3-3.3 3.3-3.3 3.8 2.2c1 .6 1 1.6 0 2.2z"/><path fill="#FF3A44" d="M16.7 15.3 13.4 12l-9.8 9.8c.4.2.9.2 1.4-.1z"/><path fill="#00F076" d="M16.7 8.7 5 2.3c-.5-.3-1-.3-1.4-.1l9.8 9.8z"/></svg>',
  appStore:
    '<svg viewBox="0 0 24 24" class="h-7 w-7" fill="#fff"><path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"/></svg>',
  chromeStore:
    '<svg viewBox="0 0 24 24" class="h-7 w-7"><path fill="#EA4335" d="M12 12 2.47 6.5A11 11 0 0 1 21.53 6.5Z"/><path fill="#FBBC04" d="M12 12 21.53 6.5A11 11 0 0 1 12 23Z"/><path fill="#34A853" d="M12 12 12 23A11 11 0 0 1 2.47 6.5Z"/><circle cx="12" cy="12" r="5.2" fill="#fff"/><circle cx="12" cy="12" r="4.1" fill="#4285F4"/></svg>',
  firefoxStore:
    '<svg viewBox="0 0 24 24" class="h-7 w-7"><defs><linearGradient id="ffx-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFBD4F"/><stop offset=".45" stop-color="#FF4F5E"/><stop offset="1" stop-color="#9059FF"/></linearGradient></defs><circle cx="12" cy="12" r="11" fill="url(#ffx-g)"/><path fill="#fff" fill-opacity=".9" d="M17.8 8.6c.9 1.3 1.3 2.8 1.1 4.4a7 7 0 0 1-12.5 3.4 6.5 6.5 0 0 0 9.4-2.4c.6-1.6.2-3.4-1-4.6.2 1.4-.3 2.6-1.3 3.3.3-1.9-.6-3.8-2.2-4.8a3.6 3.6 0 0 1 .3-3.1c-2.6.9-4.2 3.3-4.2 6a4 4 0 0 1-1.5-2.4c.6-3.4 3.6-5.9 7.1-5.9 2 0 3.7.8 4.8 2.1z"/></svg>',
  edgeStore:
    '<svg viewBox="0 0 24 24" class="h-7 w-7"><defs><linearGradient id="edg-g" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#0C59A4"/><stop offset=".55" stop-color="#1B9DE2"/><stop offset="1" stop-color="#35C1F1"/></linearGradient><linearGradient id="edg-h" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#33C481"/><stop offset="1" stop-color="#1B9DE2"/></linearGradient></defs><circle cx="12" cy="12" r="11" fill="url(#edg-g)"/><path fill="url(#edg-h)" d="M6 13.5c0-3.6 2.9-6 6.4-6 3.3 0 5.6 2.1 5.6 4.7 0 1.6-1.1 2.8-2.9 2.8-1.3 0-2.1-.6-2.1-1.4 0-.4.3-.6.3-1.3 0-1.4-1.3-2.4-3-2.4-2.4 0-4.3 2.3-4.3 5.4 0 3.4 3 6.2 7.3 6.4a11 11 0 0 1-7.3-8.2z"/></svg>',
};
const STORE_TEXT: Record<StoreKey, [Key, string]> = {
  googlePlay: ['store.gp', 'Google Play'],
  appStore: ['store.as', 'App Store'],
  chromeStore: ['store.cws', 'Chrome Web Store'],
  firefoxStore: ['store.amo', 'Firefox'],
  edgeStore: ['store.edge', 'Microsoft Edge'],
};

/** Official store badges: a link opens the store page; without one the badge is greyed out. */
export function storeBadges(site: SiteData, reveal = true) {
  const rv = reveal ? 'reveal ' : '';
  const badges = STORES.map((k) => {
    const href = site.links.stores?.[k] || '';
    const [top, name] = STORE_TEXT[k];
    const inner = `${LOGO[k]}<span class="flex flex-col text-start leading-tight"><span class="text-[10.5px] ${href ? 'text-white/70' : 'text-white/55'}">${href ? t(top) : t('apps.soon')}</span><span class="text-[15.5px] font-semibold tracking-tight text-white" dir="ltr">${name}</span></span>`;
    const cls = 'inline-flex h-[52px] items-center gap-2.5 rounded-2xl bg-black px-4 ring-1';
    return href
      ? `<a href="${esc(href)}"${ext(href)} class="${cls} ring-white/20 transition hover:-translate-y-0.5 hover:ring-white/45" aria-label="${esc(name)}">${inner}</a>`
      : `<span class="${cls} cursor-default opacity-45 grayscale ring-white/10" aria-disabled="true">${inner}</span>`;
  }).join('');
  return `<div class="${rv}mt-10"><p class="mb-4 text-center text-[13px] font-medium text-muted">${t('apps.stores')}</p><div class="flex flex-wrap justify-center gap-3">${badges}</div></div>`;
}
