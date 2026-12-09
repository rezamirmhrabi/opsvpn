import '@fontsource-variable/inter';
import '@fontsource-variable/vazirmatn';
import './style.css';
import { fallback } from './config';
import { fmtNum, isRtl, lang, setLang, t, type Key } from './i18n';
import { loadSite, type Plan, type SiteData } from './site';

let site: SiteData = fallback;

/** Everything that comes from the panel is text: escape it before it goes into markup. */
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const ext = (href: string) => (/^https?:/i.test(href) ? ' target="_blank" rel="noopener noreferrer"' : '');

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
  wifi: '<path d="M12 20h.01"/><path d="M2 8.82a15 15 0 0 1 20 0"/><path d="M5 12.86a10 10 0 0 1 14 0"/><path d="M8.5 16.43a5 5 0 0 1 7 0"/>',
};
const icon = (n: string, cls = 'h-5 w-5', sw = 2) =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n]}</svg>`;

const logoMark = (cls = 'h-8 w-8') => `<svg viewBox="0 0 120 130" class="${cls}" aria-hidden="true">
  <path d="M34 62V40a26 26 0 0 1 52 0v22" fill="none" stroke="#F5F0ED" stroke-width="13"/>
  <rect x="14" y="56" width="92" height="70" rx="20" fill="#7B4A6A"/>
  <circle cx="60" cy="84" r="10" fill="#F5F0ED"/><rect x="56" y="86" width="8" height="24" rx="4" fill="#F5F0ED"/>
  <circle cx="98" cy="54" r="15" fill="#0C0A0C"/><circle cx="98" cy="54" r="10" fill="#E27A9F"/></svg>`;
const logo = (size = 'text-[22px]') =>
  `<a href="#top" class="flex items-center gap-2.5" dir="ltr" aria-label="OpsVPN">${logoMark()}<span class="font-bold tracking-[-0.04em] ${size}"><span class="text-text">ops</span><span class="text-blush-500">vpn</span></span></a>`;

const flagImg = (cc: string, cls = 'h-8 w-8') =>
  `<img src="/flags/${cc.toLowerCase()}.png" alt="" class="${cls} rounded-full object-cover ring-1 ring-white/10" loading="lazy" onerror="this.style.visibility='hidden'" />`;
function countryName(cc: string) {
  try {
    return new Intl.DisplayNames([lang === 'fa' ? 'fa' : 'en'], { type: 'region' }).of(cc) || cc;
  } catch {
    return cc;
  }
}

// ------------------------------------------------------------------ plans
function lengthLabel(days: number) {
  if (days % 365 === 0) return days === 365 ? t('price.year') : t('price.years', days / 365);
  if (days % 30 === 0) return days === 30 ? t('price.month') : t('price.months', days / 30);
  if (days % 7 === 0) return days === 7 ? t('price.week') : t('price.weeks', days / 7);
  return t('price.days', days);
}
function money(n: number, p: Pick<Plan, 'currency' | 'currencyAfter'>) {
  const num = Number.isInteger(n) ? fmtNum(n) : fmtNum(n, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const c = esc(p.currency);
  if (!c) return num;
  return p.currencyAfter ? `${num}<span class="ms-1 text-[0.5em] font-semibold text-muted">${c}</span>` : c.length === 1 ? `${c}${num}` : `<span class="me-1 text-[0.5em] font-semibold text-muted">${c}</span>${num}`;
}

// ------------------------------------------------------------------ sections
const NAV: [string, Key][] = [
  ['features', 'nav.features'],
  ['apps', 'nav.apps'],
  ['pricing', 'nav.pricing'],
  ['faq', 'nav.faq'],
];

function nav() {
  const links = NAV.filter(([id]) => id !== 'pricing' || site.plans.length)
    .map(([id, k]) => `<a href="#${id}" class="rounded-full px-3.5 py-2 text-[14px] font-medium text-muted transition hover:text-text">${t(k)}</a>`)
    .join('');
  return `
  <header id="nav" class="fixed inset-x-0 top-0 z-50 border-b border-transparent transition-all duration-300">
    <div class="container-x flex h-[72px] items-center justify-between gap-4">
      ${logo()}
      <nav class="hidden md:flex items-center gap-1 rounded-full border border-line bg-white/[0.03] px-1.5 py-1 backdrop-blur">${links}</nav>
      <div class="flex items-center gap-2">
        <button data-lang class="hidden sm:inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-muted transition hover:text-text" aria-label="Language">${icon('languages', 'h-4 w-4')}${t('nav.lang')}</button>
        <a href="${esc(site.links.buyUrl)}"${ext(site.links.buyUrl)} class="btn-light !h-10 !px-5 !text-[14px] hidden sm:inline-flex">${t('nav.cta')}</a>
        <button id="menuBtn" class="md:hidden grid h-10 w-10 place-items-center rounded-full border border-line bg-white/[0.04]" aria-label="Menu" aria-expanded="false">${icon('menu')}</button>
      </div>
    </div>
    <div id="mobileMenu" class="md:hidden hidden border-t border-line bg-ink/95 backdrop-blur-xl">
      <div class="container-x flex flex-col gap-1 py-4">${links.replace(/rounded-full px-3.5 py-2 text-\[14px\]/g, 'rounded-2xl px-4 py-3 text-[16px]')}
        <button data-lang class="rounded-2xl px-4 py-3 text-start text-[16px] font-medium text-muted">${t('nav.lang')}</button>
        <a href="${esc(site.links.buyUrl)}"${ext(site.links.buyUrl)} class="btn-primary mt-2">${t('nav.cta')}</a>
      </div>
    </div>
  </header>`;
}

function phone() {
  const loc = site.locations[0] || fallback.locations[0];
  const stat = (label: string, value: string, id = '') =>
    `<div class="rounded-2xl bg-ink-3 px-3.5 py-3 ring-1 ring-white/5"><p class="text-[10.5px] text-muted">${label}</p><p ${id ? `id="${id}"` : ''} class="mt-0.5 text-[14px] font-semibold tabular-nums" dir="ltr">${value}</p></div>`;
  return `
  <div class="phone" id="phone" aria-hidden="true">
    <div class="phone-screen">
      <div class="phone-island"></div>
      <div class="flex h-full flex-col px-5 pt-14 pb-6">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-2" dir="ltr">${logoMark('h-6 w-6')}<span class="text-[15px] font-bold tracking-tight">OpsVPN</span></div>
          <span id="ph-pill" class="rounded-full px-2.5 py-1 text-[10.5px] font-semibold transition-colors duration-500"></span>
        </div>
        <p id="ph-head" class="mt-7 text-center text-[19px] font-bold tracking-tight"></p>
        <p class="mt-1 text-center text-[12px] text-muted">${esc(loc.city ? `${loc.city}, ${countryName(loc.countryCode)}` : countryName(loc.countryCode))}</p>
        <div class="mt-7 flex justify-center">
          <button id="ph-power" class="power text-teal-400" tabindex="-1">
            <span class="power-ring"></span><span class="power-ring r2"></span>
            <span class="relative text-white">${icon('power', 'h-11 w-11', 2.2)}</span>
          </button>
        </div>
        <p id="ph-tap" class="mt-5 text-center text-[11.5px] text-muted"></p>
        <div class="mt-auto space-y-2.5">
          <div class="flex items-center gap-3 rounded-2xl bg-ink-3 px-3.5 py-3 ring-1 ring-white/5">
            ${flagImg(loc.countryCode, 'h-8 w-8')}
            <div class="min-w-0 flex-1"><p class="truncate text-[13.5px] font-semibold">${esc(countryName(loc.countryCode))}</p><p class="truncate text-[11px] text-muted">${esc(loc.city)}</p></div>
            ${icon('chevron', 'h-4 w-4 text-muted -rotate-90 flip-rtl')}
          </div>
          <div class="grid grid-cols-2 gap-2.5">
            ${stat(t('app.protocol'), 'WireGuard')}
            ${stat(t('app.time'), '00:00:00', 'ph-time')}
          </div>
        </div>
      </div>
    </div>
  </div>`;
}

function floatCard(ic: string, title: string, sub: string, pos: string, cls: string, tone: string) {
  return `<div class="float-card ${cls} absolute ${pos} hidden lg:flex items-center gap-3 rounded-2xl glass px-4 py-3 shadow-2xl shadow-black/40">
    <span class="grid h-9 w-9 place-items-center rounded-xl ${tone}">${icon(ic, 'h-[18px] w-[18px]')}</span>
    <span><span class="block text-[13px] font-semibold">${title}</span><span class="block text-[11.5px] text-muted" dir="ltr">${sub}</span></span>
  </div>`;
}

function hero() {
  const trust = [t('hero.t1'), t('hero.t2'), t('hero.t3')]
    .map((x) => `<li class="flex items-center gap-2">${icon('check', 'h-4 w-4 text-teal-400', 2.5)}${x}</li>`)
    .join('');
  return `
  <section id="top" class="relative overflow-hidden pt-[72px]">
    <div class="aurora"></div>
    <div class="gridlines"></div>
    <div class="container-x relative grid items-center gap-14 py-14 lg:min-h-[calc(100svh-72px)] lg:grid-cols-[1.1fr_1fr] lg:py-10">
      <div class="reveal relative z-10 text-center lg:text-start">
        <span class="kicker"><span class="relative flex h-2 w-2"><span class="absolute inline-flex h-full w-full animate-ping rounded-full bg-teal-400 opacity-60"></span><span class="relative inline-flex h-2 w-2 rounded-full bg-teal-400"></span></span><span dir="ltr">${t('hero.badge')}</span></span>
        <h1 class="mt-7 text-[44px] leading-[1.04] sm:text-[64px] lg:text-[76px] font-bold tracking-[-0.045em] text-balance">
          ${t('hero.title1')}<br /><span class="text-gradient">${t('hero.title2')}</span>
        </h1>
        <p class="lead mx-auto max-w-[560px] lg:mx-0 !text-[18px]">${t('hero.text')}</p>
        <div class="mt-9 flex flex-wrap justify-center gap-3 lg:justify-start">
          <a href="${esc(site.links.buyUrl)}"${ext(site.links.buyUrl)} class="btn-primary">${t('hero.cta')} ${icon('arrow', 'h-4 w-4 flip-rtl')}</a>
          ${site.plans.length ? `<a href="#pricing" class="btn-ghost">${t('hero.cta2')}</a>` : `<a href="#apps" class="btn-ghost">${icon('download', 'h-4 w-4')} ${t('apps.get')}</a>`}
        </div>
        <ul class="mt-9 flex flex-wrap justify-center gap-x-6 gap-y-2 text-[14px] text-muted lg:justify-start">${trust}</ul>
      </div>
      <div class="reveal relative mx-auto flex h-[600px] w-full max-w-[520px] items-center justify-center sm:h-[660px]">
        <div class="absolute inset-x-10 top-16 bottom-16 rounded-full bg-plum-600/30 blur-[90px]"></div>
        ${phone()}
        ${floatCard('shieldCheck', t('float.ip'), '•••.•••.•••.•••', 'top-[6%] -start-2', '', 'bg-teal-500/15 text-teal-300')}
        ${floatCard('lock', 'WireGuard', t('float.enc'), 'top-[46%] -end-4', 'd2', 'bg-blush-500/15 text-blush-300')}
        ${floatCard('power', t('float.ks'), 'IPv4 · IPv6 · DNS', 'top-[62%] -start-6', 'd3', 'bg-plum-500/20 text-plum-300')}
      </div>
    </div>
  </section>`;
}

function strip() {
  const items: [string, string][] = [
    ['lock', 'WireGuard'], ['lock', 'IKEv2 / IPsec'], ['lock', 'OpenVPN'], ['lock', 'Cisco AnyConnect'],
    ['phone', 'Android'], ['phone', 'iOS'], ['laptop', 'Windows'], ['laptop', 'macOS'], ['globe', 'Chrome'], ['globe', 'Firefox'],
  ];
  const row = items
    .map(([ic, n]) => `<span class="mx-3 inline-flex items-center gap-2.5 rounded-full border border-line bg-white/[0.03] px-5 py-2.5 text-[15px] font-medium text-text/80">${icon(ic, 'h-4 w-4 text-plum-300')}${n}</span>`)
    .join('');
  return `
  <section class="relative py-14">
    <p class="reveal container-x text-center text-[13px] font-medium uppercase tracking-[0.14em] text-muted">${t('strip.title')}</p>
    <div class="marquee-wrap mask-x mt-7 overflow-hidden" dir="ltr"><div class="marquee flex w-max">${row}${row}</div></div>
  </section>`;
}

function sectionHead(kicker: Key, title: Key, text?: Key, center = true) {
  return `<div class="reveal ${center ? 'mx-auto max-w-[720px] text-center' : 'max-w-[560px]'}">
    <span class="kicker">${t(kicker)}</span><h2 class="h2">${t(title)}</h2>${text ? `<p class="lead">${t(text)}</p>` : ''}
  </div>`;
}

function features() {
  const tile = (ic: string, k: string, extra = '', cls = '') => `
    <div class="reveal spot card-border surface flex flex-col p-7 sm:p-8 ${cls}">
      <span class="grid h-11 w-11 place-items-center rounded-2xl bg-white/[0.05] text-blush-300 ring-1 ring-white/10">${icon(ic, 'h-5 w-5')}</span>
      <h3 class="mt-6 text-[20px] font-semibold tracking-tight">${t(`${k}.t` as Key)}</h3>
      <p class="mt-2 max-w-[460px] text-[15px] leading-7 text-muted">${t(`${k}.d` as Key)}</p>
      ${extra}
    </div>`;
  const bars = [62, 80, 54, 92, 70, 98, 76, 88, 66, 94, 72, 100]
    .map((h, i) => `<div class="flex h-full flex-1 items-end"><span style="height:${h}%;animation-delay:${-i * 0.23}s"></span></div>`)
    .join('');
  const speed = `<div class="mt-8 rounded-2xl bg-ink-3/80 p-5 ring-1 ring-white/5">
      <div class="flex items-center justify-between text-[12px] text-muted"><span>${t('f.speed')}</span><span class="inline-flex items-center gap-1.5 text-teal-300">${icon('wifi', 'h-3.5 w-3.5')} WireGuard</span></div>
      <div class="bars mt-4 flex h-28 items-end gap-2" dir="ltr">${bars}</div>
    </div>`;
  const protos = `<div class="mt-8 grid grid-cols-2 gap-2" dir="ltr">${['WireGuard', 'IKEv2', 'OpenVPN', 'Cisco']
    .map((p, i) => `<span class="rounded-xl px-3 py-2.5 text-center text-[13px] font-semibold ring-1 ${i === 0 ? 'bg-teal-500/10 text-teal-300 ring-teal-400/20' : 'bg-white/[0.03] text-text/80 ring-white/10'}">${p}</span>`)
    .join('')}</div>`;
  const devs = `<div class="mt-8 flex flex-wrap gap-2">${(
    [['phone', 'Android'], ['phone', 'iPhone'], ['laptop', 'Windows'], ['laptop', 'Mac'], ['globe', 'Chrome'], ['globe', 'Firefox']] as const
  )
    .map(([ic, n]) => `<span class="inline-flex items-center gap-2 rounded-full bg-white/[0.04] px-3.5 py-2 text-[13px] text-text/85 ring-1 ring-white/10" dir="ltr">${icon(ic, 'h-4 w-4 text-plum-300')}${n}</span>`)
    .join('')}</div>`;
  return `
  <section id="features" class="relative py-24 sm:py-32">
    <div class="container-x">
      ${sectionHead('f.kicker', 'f.title', 'f.text')}
      <div class="mt-16 grid gap-4 lg:grid-cols-3">
        ${tile('zap', 'f1', speed, 'lg:col-span-2')}
        ${tile('shuffle', 'f2', protos)}
        ${tile('eyeOff', 'f3')}
        ${tile('power', 'f4')}
        ${tile('dns', 'f5')}
        ${tile('devices', 'f6', devs, 'lg:col-span-3 lg:flex-row lg:items-center lg:justify-between lg:gap-10 [&>h3]:lg:mt-0')}
      </div>
    </div>
  </section>`;
}

function how() {
  const steps = [1, 2, 3]
    .map(
      (n) => `
      <div class="reveal relative">
        <div class="flex items-center gap-4">
          <span class="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-b from-plum-500 to-plum-700 text-[18px] font-bold shadow-lg shadow-plum-900/50">${fmtNum(n)}</span>
          ${n < 3 ? '<span class="hidden h-px flex-1 bg-gradient-to-r from-plum-500/60 to-transparent md:block rtl:bg-gradient-to-l"></span>' : ''}
        </div>
        <h3 class="mt-6 text-[19px] font-semibold">${t(`how${n}.t` as Key)}</h3>
        <p class="mt-2 text-[15px] leading-7 text-muted">${t(`how${n}.d` as Key)}</p>
      </div>`,
    )
    .join('');
  return `
  <section class="relative py-24">
    <div class="container-x">
      <div class="surface card-border overflow-hidden p-8 sm:p-14">
        ${sectionHead('how.kicker', 'how.title', undefined, false)}
        <div class="mt-12 grid gap-10 md:grid-cols-3">${steps}</div>
      </div>
    </div>
  </section>`;
}

function locations() {
  const cards = site.locations
    .map(
      (l) => `
      <div class="reveal flex items-center gap-4 rounded-2xl border border-line bg-white/[0.03] px-5 py-4">
        ${flagImg(l.countryCode, 'h-11 w-11')}
        <div class="min-w-0 flex-1"><p class="truncate text-[16px] font-semibold">${esc(countryName(l.countryCode))}</p><p class="truncate text-[13px] text-muted">${esc(l.city)}</p></div>
        <span class="inline-flex items-center gap-2 rounded-full bg-teal-500/10 px-3 py-1 text-[12px] font-medium text-teal-300"><span class="h-1.5 w-1.5 rounded-full bg-teal-400"></span>${t('loc.online')}</span>
      </div>`,
    )
    .join('');
  return `
  <section id="locations" class="relative py-24">
    <div class="container-x grid items-center gap-12 lg:grid-cols-[1fr_1.1fr]">
      ${sectionHead('loc.kicker', 'loc.title', 'loc.text', false)}
      <div class="grid gap-3 ${site.locations.length > 3 ? 'sm:grid-cols-2' : ''}">${cards}</div>
    </div>
  </section>`;
}

function apps() {
  const list: [keyof SiteData['links']['downloads'], string][] = [
    ['android', 'phone'],
    ['ios', 'phone'],
    ['windows', 'laptop'],
    ['macos', 'laptop'],
    ['chrome', 'globe'],
    ['firefox', 'globe'],
  ];
  const cards = list
    .map(([k, ic]) => {
      const href = site.links.downloads[k];
      const inner = `
        <span class="grid h-12 w-12 place-items-center rounded-2xl bg-white/[0.05] text-plum-300 ring-1 ring-white/10 transition group-hover:text-blush-300">${icon(ic, 'h-6 w-6', 1.8)}</span>
        <div class="min-w-0 flex-1"><p class="text-[16px] font-semibold">${t(`apps.${k}` as Key)}</p><p class="text-[13px] text-muted">${t(`apps.${k}.d` as Key)}</p></div>
        ${href
          ? `<span class="inline-flex h-9 items-center gap-1.5 rounded-full bg-text px-4 text-[13px] font-semibold text-ink transition group-hover:bg-white">${icon('download', 'h-3.5 w-3.5')}${t('apps.get')}</span>`
          : `<span class="rounded-full border border-line px-3 py-1.5 text-[12px] text-muted">${t('apps.soon')}</span>`}`;
      return href
        ? `<a href="${esc(href)}"${ext(href)} class="group reveal spot flex items-center gap-4 rounded-3xl border border-line bg-ink-2 p-5 transition hover:border-white/20 hover:-translate-y-0.5">${inner}</a>`
        : `<div class="reveal flex items-center gap-4 rounded-3xl border border-line bg-ink-2/60 p-5 opacity-80">${inner}</div>`;
    })
    .join('');
  return `
  <section id="apps" class="relative py-24 sm:py-32">
    <div class="container-x">
      ${sectionHead('apps.kicker', 'apps.title', 'apps.text')}
      <div class="mt-14 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">${cards}</div>
    </div>
  </section>`;
}

function planCard(p: Plan, compact = false) {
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
    <a href="${esc(p.buyUrl)}"${ext(p.buyUrl)} class="${f ? 'btn-light' : 'btn-ghost'} mt-9 w-full">${t('price.buy')} ${icon('arrow', 'h-4 w-4 flip-rtl')}</a>
  </div>`;
}

function pricing() {
  if (!site.plans.length) return '';
  const n = site.plans.length;
  const cols = n === 1 ? 'max-w-[420px] mx-auto' : n === 2 ? 'md:grid-cols-2 max-w-[860px] mx-auto' : n === 4 ? 'md:grid-cols-2 xl:grid-cols-4' : 'md:grid-cols-2 lg:grid-cols-3';
  return `
  <section id="pricing" class="relative overflow-hidden py-24 sm:py-32">
    <div class="aurora !top-[20%] opacity-60"></div>
    <div class="container-x relative">
      ${sectionHead('price.kicker', 'price.title', 'price.text')}
      <div class="mt-16 grid items-center gap-5 ${cols}">${site.plans.map((p) => planCard(p, n >= 4)).join('')}</div>
    </div>
  </section>`;
}

function faq() {
  const items = [1, 2, 3, 4, 5]
    .map(
      (i) => `
      <details class="reveal group rounded-2xl border border-line bg-white/[0.02] transition open:bg-white/[0.04]">
        <summary class="flex cursor-pointer items-center justify-between gap-4 px-6 py-5 text-[16px] font-semibold">
          ${t(`q${i}` as Key)}
          <span class="faq-icon grid h-8 w-8 shrink-0 place-items-center rounded-full border border-line text-muted transition-transform">${icon('plus', 'h-4 w-4')}</span>
        </summary>
        <div class="faq-body"><div class="overflow-hidden"><p class="px-6 pb-6 text-[15px] leading-7 text-muted">${t(`a${i}` as Key)}</p></div></div>
      </details>`,
    )
    .join('');
  return `
  <section id="faq" class="relative py-24 sm:py-32">
    <div class="container-x grid gap-12 lg:grid-cols-[0.8fr_1.2fr]">
      ${sectionHead('faq.kicker', 'faq.title', undefined, false)}
      <div class="space-y-3">${items}</div>
    </div>
  </section>`;
}

function cta() {
  const sup = site.links.telegram || (site.links.email ? `mailto:${site.links.email}` : '');
  return `
  <section class="relative pb-24">
    <div class="container-x">
      <div class="reveal relative overflow-hidden rounded-[36px] bg-gradient-to-br from-plum-600 via-plum-700 to-plum-900 px-8 py-16 text-center sm:px-16 sm:py-20">
        <div class="pointer-events-none absolute -top-24 end-0 h-72 w-72 rounded-full bg-blush-500/40 blur-[90px]"></div>
        <div class="pointer-events-none absolute -bottom-24 start-10 h-72 w-72 rounded-full bg-teal-500/20 blur-[90px]"></div>
        <div class="relative">
          <div class="mx-auto grid h-16 w-16 place-items-center rounded-3xl bg-white/10 ring-1 ring-white/20">${logoMark('h-10 w-10')}</div>
          <h2 class="mt-7 text-[34px] font-bold tracking-[-0.03em] sm:text-[52px]">${t('cta.title')}</h2>
          <p class="mx-auto mt-4 max-w-[520px] text-[17px] text-white/75">${t('cta.text')}</p>
          <div class="mt-9 flex flex-wrap justify-center gap-3">
            <a href="${esc(site.links.buyUrl)}"${ext(site.links.buyUrl)} class="btn-light">${t('cta.btn')} ${icon('arrow', 'h-4 w-4 flip-rtl')}</a>
            ${sup ? `<a href="${esc(sup)}"${ext(sup)} class="btn border border-white/25 bg-white/5 text-white hover:bg-white/10">${icon('send', 'h-4 w-4')} ${t('cta.support')}</a>` : ''}
          </div>
        </div>
      </div>
    </div>
  </section>`;
}

function footer() {
  const l = site.links;
  const col = (title: string, links: [string, string][]) =>
    `<div><p class="text-[13px] font-semibold text-text">${title}</p><ul class="mt-4 space-y-2.5 text-[14px] text-muted">${links
      .filter(([, h]) => h)
      .map(([n, h]) => `<li><a href="${esc(h)}"${ext(h)} class="transition hover:text-text">${n}</a></li>`)
      .join('')}</ul></div>`;
  return `
  <footer class="border-t border-line">
    <div class="container-x grid gap-10 py-14 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
      <div>${logo('text-[20px]')}<p class="mt-4 max-w-[260px] text-[14px] text-muted">${t('footer.tag')}</p></div>
      ${col(t('footer.product'), [[t('nav.features'), '#features'], [t('nav.apps'), '#apps'], ...(site.plans.length ? [[t('nav.pricing'), '#pricing'] as [string, string]] : [])])}
      ${col(t('footer.help'), [[t('nav.faq'), '#faq'], [t('cta.support'), l.telegram]])}
      ${col(t('footer.contact'), [['Telegram', l.telegram], [l.email, l.email ? `mailto:${l.email}` : '']])}
    </div>
    <div class="container-x flex flex-wrap items-center justify-between gap-3 border-t border-line py-6 text-[13px] text-muted">
      <p dir="ltr">© ${new Date().getFullYear()} OpsVPN. ${t('footer.rights')}</p>
      <button data-lang class="inline-flex items-center gap-1.5 transition hover:text-text">${icon('languages', 'h-4 w-4')}${t('nav.lang')}</button>
    </div>
  </footer>`;
}

// ------------------------------------------------------------------ phone demo
type PhoneState = 'off' | 'connecting' | 'on';
let phoneState: PhoneState = 'off';
let phoneTimer = 0;
let connectedAt = 0;
let auto = true;

function paintPhone() {
  const power = document.getElementById('ph-power');
  const pill = document.getElementById('ph-pill');
  const head = document.getElementById('ph-head');
  const tap = document.getElementById('ph-tap');
  const phoneEl = document.getElementById('phone');
  if (!power || !pill || !head || !tap || !phoneEl) return;
  const s = phoneState;
  phoneEl.classList.toggle('state-on', s === 'on');
  power.style.background =
    s === 'on' ? 'linear-gradient(145deg,#2dd4bf,#0f766e)' : s === 'connecting' ? 'linear-gradient(145deg,#fbbf24,#d97706)' : 'linear-gradient(145deg,#9a6283,#5a334d)';
  power.style.boxShadow = s === 'on' ? '0 20px 50px -12px rgb(20 184 166 / .6)' : s === 'connecting' ? '0 20px 50px -12px rgb(245 158 11 / .5)' : '0 20px 50px -12px rgb(123 74 106 / .7)';
  pill.textContent = t(s === 'on' ? 'app.protected' : s === 'connecting' ? 'app.connecting' : 'app.unprotected');
  pill.className = `rounded-full px-2.5 py-1 text-[10.5px] font-semibold transition-colors duration-500 ${
    s === 'on' ? 'bg-teal-500/15 text-teal-300' : s === 'connecting' ? 'bg-amber-400/15 text-amber-400' : 'bg-white/[0.06] text-muted'
  }`;
  head.textContent = t(s === 'on' ? 'app.h.protected' : s === 'connecting' ? 'app.h.connecting' : 'app.h.unprotected');
  tap.textContent = t(s === 'on' ? 'app.tapOff' : 'app.tap');
}

function setPhone(s: PhoneState) {
  phoneState = s;
  if (s === 'on') connectedAt = Date.now();
  paintPhone();
}

function runPhone() {
  clearTimeout(phoneTimer);
  const step = () => {
    if (!auto) return;
    if (phoneState === 'off') {
      setPhone('connecting');
      phoneTimer = window.setTimeout(step, 1500);
    } else if (phoneState === 'connecting') {
      setPhone('on');
      phoneTimer = window.setTimeout(step, 9000);
    } else {
      setPhone('off');
      phoneTimer = window.setTimeout(step, 2200);
    }
  };
  phoneTimer = window.setTimeout(step, 1400);
}

setInterval(() => {
  const el = document.getElementById('ph-time');
  if (!el) return;
  const s = phoneState === 'on' ? Math.floor((Date.now() - connectedAt) / 1000) : 0;
  const p = (n: number) => String(n).padStart(2, '0');
  el.textContent = `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`;
}, 1000);

// ------------------------------------------------------------------ render
function render() {
  document.documentElement.lang = lang;
  document.documentElement.dir = isRtl() ? 'rtl' : 'ltr';
  document.title = t('meta.title');
  document.querySelector('meta[name="description"]')?.setAttribute('content', t('meta.desc'));
  document.getElementById('app')!.innerHTML = `${nav()}<main>${hero()}${strip()}${features()}${how()}${locations()}${apps()}${pricing()}${faq()}${cta()}</main>${footer()}`;
  bind();
  paintPhone();
}

let io: IntersectionObserver | null = null;
function bind() {
  const menu = document.getElementById('mobileMenu')!;
  const btn = document.getElementById('menuBtn')!;
  btn.addEventListener('click', () => {
    const open = menu.classList.toggle('hidden') === false;
    btn.setAttribute('aria-expanded', String(open));
    btn.innerHTML = icon(open ? 'x' : 'menu');
  });
  menu.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => menu.classList.add('hidden')));
  document.querySelectorAll('[data-lang]').forEach((b) =>
    b.addEventListener('click', () => {
      setLang(lang === 'fa' ? 'en' : 'fa');
      render();
    }),
  );
  document.getElementById('ph-power')?.addEventListener('click', () => {
    auto = false;
    clearTimeout(phoneTimer);
    if (phoneState === 'on') setPhone('off');
    else {
      setPhone('connecting');
      phoneTimer = window.setTimeout(() => setPhone('on'), 1200);
    }
  });
  io?.disconnect();
  io = new IntersectionObserver(
    (entries) =>
      entries.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add('in');
          io?.unobserve(e.target);
        }
      }),
    { threshold: 0.12, rootMargin: '0px 0px -40px 0px' },
  );
  document.querySelectorAll('.reveal').forEach((el, i) => {
    (el as HTMLElement).style.transitionDelay = `${(i % 3) * 70}ms`;
    io!.observe(el);
  });
  document.querySelectorAll<HTMLElement>('.spot').forEach((el) =>
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      el.style.setProperty('--mx', `${e.clientX - r.left}px`);
      el.style.setProperty('--my', `${e.clientY - r.top}px`);
    }),
  );
  onScroll();
}

function onScroll() {
  document.getElementById('nav')?.classList.toggle('scrolled', scrollY > 12);
}
addEventListener('scroll', onScroll, { passive: true });

render();
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) runPhone();
else setPhone('on');

loadSite().then(({ data, live }) => {
  if (!live) return;
  site = data;
  render();
});
