import '@fontsource-variable/vazirmatn';
import '@fontsource/poppins/600.css';
import '@fontsource/poppins/700.css';
import '@fontsource/poppins/800.css';
import './style.css';
import { config } from './config';
import { detectLang, dict, type Key, type Lang } from './i18n';

let lang: Lang = detectLang();
const t = (k: Key) => dict[lang][k];
const faDigits = (s: string | number) => (lang === 'fa' ? String(s).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[+d]) : String(s));
const flag = (cc: string) => String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));

// --------------------------------------------------------------- icons
const P: Record<string, string> = {
  zap: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>',
  eyeOff: '<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/>',
  shuffle: '<path d="m18 14 4 4-4 4"/><path d="m18 2 4 4-4 4"/><path d="M2 18h1.97a4 4 0 0 0 3.3-1.7l5.45-8.6a4 4 0 0 1 3.3-1.7H22"/><path d="M2 6h1.97a4 4 0 0 1 3.3 1.7l.4.6"/><path d="M22 18h-6.04a4 4 0 0 1-3.3-1.8l-.36-.45"/>',
  shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
  devices: '<rect width="14" height="20" x="5" y="2" rx="2"/><path d="M12 18h.01"/>',
  chat: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
  phone: '<rect width="14" height="20" x="5" y="2" rx="2" ry="2"/><path d="M12 18h.01"/>',
  laptop: '<path d="M20 16V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9m16 0H4m16 0 1.28 2.55a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45L4 16"/>',
  monitor: '<rect width="20" height="14" x="2" y="3" rx="2"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  arrow: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
  send: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
  mail: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
  menu: '<line x1="4" x2="20" y1="6" y2="6"/><line x1="4" x2="20" y1="12" y2="12"/><line x1="4" x2="20" y1="18" y2="18"/>',
  lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  unlock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>',
};
const icon = (n: string, cls = 'h-5 w-5') =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n]}</svg>`;

const logoMark = (cls = 'h-9 w-9') => `<svg viewBox="0 0 120 130" class="${cls}" aria-hidden="true">
  <path d="M34 62V40a26 26 0 0 1 52 0v22" fill="none" stroke="#2B1F2B" stroke-width="13"/>
  <rect x="14" y="56" width="92" height="70" rx="20" fill="#7B4A6A"/>
  <circle cx="60" cy="84" r="10" fill="#F5F0ED"/><rect x="56" y="86" width="8" height="24" rx="4" fill="#F5F0ED"/>
  <circle cx="98" cy="54" r="15" fill="#fff"/><circle cx="98" cy="54" r="10" fill="#E27A9F"/></svg>`;
const logo = (size = 'text-2xl', mark = 'h-9 w-9') =>
  `<a href="#top" class="flex items-center gap-2.5" dir="ltr" aria-label="OpsVPN">${logoMark(mark)}<span class="font-brand font-extrabold tracking-tight ${size}"><span class="text-plum-600">ops</span><span class="text-plum-900">vpn</span></span></a>`;

// --------------------------------------------------------------- sections
function nav() {
  const links = (['features', 'protocols', 'locations', 'download', 'pricing', 'faq'] as const)
    .filter((k) => k !== 'pricing' || config.plans.length)
    .map((k) => `<a href="#${k}" class="rounded-xl px-3 py-2 text-[14px] font-medium text-ink/70 hover:text-plum-700 hover:bg-plum-50 transition">${t(`nav.${k}` as Key)}</a>`)
    .join('');
  return `
  <header id="nav" class="fixed inset-x-0 top-0 z-50 transition-all duration-300">
    <div class="container-x flex h-[72px] items-center justify-between gap-4">
      ${logo()}
      <nav class="hidden lg:flex items-center gap-1">${links}</nav>
      <div class="flex items-center gap-2">
        <button id="lang" class="h-10 rounded-xl px-3 text-sm font-bold text-plum-700 ring-1 ring-line bg-white/70 hover:ring-plum-300 transition font-brand">${lang === 'fa' ? 'EN' : 'فا'}</button>
        <a href="${config.ctaUrl}" target="_blank" rel="noopener" class="btn-primary !h-10 !px-4 !text-sm hidden sm:inline-flex">${t('nav.cta')}</a>
        <button id="menuBtn" class="lg:hidden grid h-10 w-10 place-items-center rounded-xl ring-1 ring-line bg-white/70" aria-label="menu">${icon('menu')}</button>
      </div>
    </div>
    <div id="mobileMenu" class="lg:hidden hidden border-t border-line bg-white/95 backdrop-blur">
      <div class="container-x flex flex-col py-3">${links}
        <a href="${config.ctaUrl}" target="_blank" rel="noopener" class="btn-primary mt-2">${t('nav.cta')}</a>
      </div>
    </div>
  </header>`;
}

function hero() {
  return `
  <section id="top" class="relative overflow-hidden pt-[72px]">
    <div class="blob h-[520px] w-[520px] bg-blush-300 -top-40 -end-40"></div>
    <div class="blob h-[460px] w-[460px] bg-plum-200 top-1/2 -start-40"></div>
    <div class="absolute inset-0 grid-bg"></div>
    <div class="container-x relative grid items-center gap-6 lg:grid-cols-[1.05fr_1fr] lg:min-h-[calc(100svh-72px)] py-6 lg:py-10">
      <div class="relative z-10 reveal">
        <span class="kicker"><span class="h-2 w-2 rounded-full bg-blush-500 animate-pulse"></span><span dir="ltr">${t('hero.badge')}</span></span>
        <h1 class="mt-6 text-[40px] sm:text-6xl font-black leading-[1.15] tracking-tight">
          ${t('hero.title1')}<br/>
          <span class="bg-gradient-to-l from-plum-600 via-plum-500 to-blush-500 bg-clip-text text-transparent">${t('hero.title2')}</span>
        </h1>
        <p class="mt-6 max-w-xl text-lg leading-8 text-muted">${t('hero.text')}</p>
        <div class="mt-9 flex flex-wrap gap-3">
          <a href="${config.ctaUrl}" target="_blank" rel="noopener" class="btn-primary">${t('hero.cta')} ${icon('arrow', 'h-4 w-4 rtl:rotate-180')}</a>
          <a href="#download" class="btn-ghost">${icon('download', 'h-4 w-4')} ${t('hero.cta2')}</a>
        </div>
        <div class="mt-12 grid max-w-md grid-cols-3 gap-4">
          ${[
            [faDigits(4), t('hero.stat1')],
            [faDigits(0), t('hero.stat2')],
            [faDigits(5), t('hero.stat3')],
          ]
            .map(([n, l]) => `<div><p class="text-3xl font-black text-plum-700">${n}</p><p class="mt-1 text-sm text-muted">${l}</p></div>`)
            .join('')}
        </div>
      </div>
      <div class="relative order-first lg:order-none h-[330px] sm:h-[480px] lg:h-[640px] -mx-5 sm:mx-0">
        <div id="scene" class="absolute inset-0"></div>
        <div id="sceneFallback" class="absolute inset-0 hidden place-items-center">${logoMark('h-64 w-64 float drop-shadow-2xl')}</div>
        <div class="pointer-events-none absolute bottom-2 lg:bottom-6 inset-x-0 flex justify-center">
          <span id="lockHint" class="inline-flex items-center gap-2 rounded-full bg-white/80 px-4 py-2 text-xs font-medium text-plum-700 shadow-sm ring-1 ring-line backdrop-blur">${icon('lock', 'h-3.5 w-3.5')} ${t('hero.hint')}</span>
        </div>
      </div>
    </div>
  </section>`;
}

function marquee() {
  const items = ['WireGuard', 'IKEv2 / IPsec', 'OpenVPN', 'Cisco AnyConnect', 'Private DNS', 'Android', 'iOS', 'Windows', 'macOS', 'Firefox'];
  const row = items.map((i) => `<span class="mx-8 inline-flex items-center gap-3 text-lg font-bold text-plum-300 font-brand">${i}<span class="h-1.5 w-1.5 rounded-full bg-blush-300"></span></span>`).join('');
  return `<div class="relative overflow-hidden border-y border-line bg-white/60 py-5" dir="ltr"><div class="marquee flex w-max whitespace-nowrap">${row}${row}</div></div>`;
}

function features() {
  const list = [
    ['zap', 'f1'],
    ['eyeOff', 'f2'],
    ['shuffle', 'f3'],
    ['shield', 'f4'],
    ['devices', 'f5'],
    ['chat', 'f6'],
  ];
  return `
  <section id="features" class="py-24 sm:py-32">
    <div class="container-x">
      <div class="max-w-2xl reveal"><span class="kicker">${t('features.kicker')}</span><h2 class="h2">${t('features.title')}</h2></div>
      <div class="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        ${list
          .map(
            ([ic, k], i) => `
          <div class="card tilt reveal p-7" style="transition-delay:${i * 60}ms">
            <div class="grid h-12 w-12 place-items-center rounded-2xl ${i % 2 ? 'bg-blush-100 text-blush-600' : 'bg-plum-100 text-plum-600'}">${icon(ic, 'h-6 w-6')}</div>
            <h3 class="mt-5 text-lg font-extrabold">${t(`${k}.t` as Key)}</h3>
            <p class="mt-2 leading-7 text-muted">${t(`${k}.d` as Key)}</p>
          </div>`,
          )
          .join('')}
      </div>
    </div>
  </section>`;
}

function protocols() {
  const list = [
    ['WireGuard', 'p.wg', '#7B4A6A', 98],
    ['IKEv2', 'p.ikev2', '#E27A9F', 86],
    ['OpenVPN', 'p.ovpn', '#F59E0B', 74],
    ['Cisco', 'p.cisco', '#10B981', 80],
  ] as const;
  return `
  <section id="protocols" class="relative py-24 sm:py-32 bg-gradient-to-b from-white to-canvas">
    <div class="container-x grid gap-14 lg:grid-cols-[1fr_1.3fr] items-center">
      <div class="reveal">
        <span class="kicker">${t('protocols.kicker')}</span>
        <h2 class="h2">${t('protocols.title')}</h2>
        <p class="mt-5 text-lg leading-8 text-muted">${t('protocols.text')}</p>
      </div>
      <div class="grid gap-4 sm:grid-cols-2">
        ${list
          .map(
            ([name, k, color, speed], i) => `
          <div class="card tilt reveal p-6" style="transition-delay:${i * 70}ms">
            <div class="flex items-center justify-between">
              <span class="font-brand text-lg font-extrabold" style="color:${color}">${name}</span>
              <span class="h-3 w-3 rounded-full" style="background:${color};box-shadow:0 0 0 6px ${color}22"></span>
            </div>
            <p class="mt-3 min-h-14 text-sm leading-7 text-muted">${t(k)}</p>
            <div class="mt-4 h-2 overflow-hidden rounded-full bg-plum-50"><div class="bar h-full rounded-full" data-w="${speed}" style="width:0;background:${color};transition:width 1.2s cubic-bezier(.2,.8,.2,1)"></div></div>
          </div>`,
          )
          .join('')}
      </div>
    </div>
  </section>`;
}

function how() {
  return `
  <section class="py-24 sm:py-28">
    <div class="container-x">
      <div class="text-center reveal"><span class="kicker">${t('how.kicker')}</span><h2 class="h2">${t('how.title')}</h2></div>
      <div class="relative mt-16 grid gap-6 md:grid-cols-3">
        <div class="absolute top-10 inset-x-[16%] hidden md:block h-px bg-gradient-to-l from-plum-200 via-blush-300 to-plum-200"></div>
        ${[1, 2, 3]
          .map(
            (n) => `
          <div class="relative text-center reveal" style="transition-delay:${n * 100}ms">
            <div class="relative mx-auto grid h-20 w-20 place-items-center rounded-3xl bg-white text-3xl font-black text-plum-600 shadow-lg shadow-plum-600/10 ring-1 ring-line">${faDigits(n)}</div>
            <h3 class="mt-6 text-lg font-extrabold">${t(`how${n}.t` as Key)}</h3>
            <p class="mt-2 text-muted">${t(`how${n}.d` as Key)}</p>
          </div>`,
          )
          .join('')}
      </div>
    </div>
  </section>`;
}

function locations() {
  return `
  <section id="locations" class="py-24 sm:py-32 bg-white">
    <div class="container-x">
      <div class="flex flex-wrap items-end justify-between gap-6 reveal">
        <div class="max-w-xl"><span class="kicker">${t('loc.kicker')}</span><h2 class="h2">${t('loc.title')}</h2><p class="mt-4 text-lg text-muted leading-8">${t('loc.text')}</p></div>
      </div>
      <div class="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        ${config.locations
          .map(
            (l, i) => `
          <div class="card reveal flex items-center gap-4 p-5" style="transition-delay:${i * 50}ms">
            <span class="grid h-14 w-14 place-items-center rounded-2xl bg-canvas text-3xl">${flag(l.cc)}</span>
            <div class="flex-1"><p class="font-bold">${l[lang]}</p><p class="mt-1 flex items-center gap-2 text-sm text-emerald-600"><span class="h-2 w-2 rounded-full bg-emerald-500"></span>${t('loc.online')}</p></div>
            <div class="flex items-end gap-0.5 h-6">${[0.4, 0.6, 0.8, 1].map((h) => `<span class="w-1.5 rounded-full ${h === 1 ? 'bg-plum-300' : 'bg-plum-500'}" style="height:${h * 100}%"></span>`).join('')}</div>
          </div>`,
          )
          .join('')}
      </div>
    </div>
  </section>`;
}

function download() {
  const items = [
    ['android', 'Android', 'phone', 'Android 7+'],
    ['ios', 'iOS', 'phone', 'iPhone & iPad'],
    ['windows', 'Windows', 'monitor', 'Windows 10 / 11'],
    ['macos', 'macOS', 'laptop', 'macOS 13+'],
    ['firefox', 'Firefox', 'globe', 'Extension'],
  ] as const;
  return `
  <section id="download" class="relative overflow-hidden py-24 sm:py-32">
    <div class="blob h-[400px] w-[400px] bg-blush-100 top-10 end-0"></div>
    <div class="container-x relative">
      <div class="text-center reveal"><span class="kicker">${t('dl.kicker')}</span><h2 class="h2">${t('dl.title')}</h2></div>
      <div class="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        ${items
          .map(([k, name, ic, sub], i) => {
            const url = config.downloads[k];
            return `
          <${url ? `a href="${url}" target="_blank" rel="noopener"` : 'div'} class="card tilt reveal group flex flex-col items-center p-7 text-center ${url ? 'hover:ring-plum-300' : 'opacity-90'}" style="transition-delay:${i * 60}ms">
            <div class="grid h-16 w-16 place-items-center rounded-2xl bg-gradient-to-br from-plum-500 to-plum-700 text-white shadow-lg shadow-plum-600/25 transition group-hover:scale-105">${icon(ic, 'h-7 w-7')}</div>
            <p class="mt-5 font-brand text-lg font-extrabold">${name}</p>
            <p class="mt-1 text-xs text-muted" dir="ltr">${sub}</p>
            <span class="mt-5 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${url ? 'bg-plum-600 text-white' : 'bg-plum-50 text-plum-500'}">${url ? icon('download', 'h-3.5 w-3.5') + t('dl.get') : t('dl.soon')}</span>
          </${url ? 'a' : 'div'}>`;
          })
          .join('')}
      </div>
    </div>
  </section>`;
}

function pricing() {
  if (!config.plans.length) return '';
  return `
  <section id="pricing" class="py-24 sm:py-32 bg-white">
    <div class="container-x">
      <div class="text-center reveal"><span class="kicker">${t('price.kicker')}</span><h2 class="h2">${t('price.title')}</h2></div>
      <div class="mx-auto mt-14 grid max-w-5xl gap-5 md:grid-cols-3 items-center">
        ${config.plans
          .map(
            (p, i) => `
          <div class="reveal relative rounded-3xl p-8 ${p.featured ? 'bg-gradient-to-br from-plum-600 to-plum-800 text-white shadow-2xl shadow-plum-600/30 md:scale-105' : 'card'}" style="transition-delay:${i * 80}ms">
            ${p.featured ? `<span class="absolute -top-3 start-8 rounded-full bg-blush-500 px-3 py-1 text-xs font-bold text-white shadow">${t('price.popular')}</span>` : ''}
            <p class="text-lg font-bold ${p.featured ? 'text-white/80' : 'text-muted'}">${faDigits(p.months)} ${p.months === 1 ? t('price.month') : t('price.months')}</p>
            <p class="mt-4 text-4xl font-black tracking-tight">${p.price[lang]}</p>
            <ul class="mt-7 space-y-3 text-[15px]">
              ${[`${faDigits(p.devices)} ${t('price.devices')}`, t('price.all'), t('price.unlimited'), t('price.support')]
                .map((f) => `<li class="flex items-center gap-3"><span class="grid h-6 w-6 place-items-center rounded-full ${p.featured ? 'bg-white/15' : 'bg-plum-50 text-plum-600'}">${icon('check', 'h-3.5 w-3.5')}</span>${f}</li>`)
                .join('')}
            </ul>
            <a href="${config.ctaUrl}" target="_blank" rel="noopener" class="btn mt-8 w-full ${p.featured ? 'bg-white text-plum-700 hover:bg-cream' : 'bg-plum-50 text-plum-700 hover:bg-plum-100'}">${t('price.buy')}</a>
          </div>`,
          )
          .join('')}
      </div>
    </div>
  </section>`;
}

function faq() {
  return `
  <section id="faq" class="py-24 sm:py-32">
    <div class="container-x grid gap-12 lg:grid-cols-[1fr_1.6fr]">
      <div class="reveal"><span class="kicker">${t('faq.kicker')}</span><h2 class="h2">${t('faq.title')}</h2></div>
      <div class="space-y-3">
        ${[1, 2, 3, 4, 5]
          .map(
            (n) => `
          <details class="card reveal group px-6 py-5" ${n === 1 ? 'open' : ''}>
            <summary class="flex cursor-pointer list-none items-center justify-between gap-4 text-[17px] font-bold">${t(`q${n}` as Key)}
              <span class="faq-icon grid h-8 w-8 shrink-0 place-items-center rounded-full bg-plum-50 text-plum-600 transition-transform">${icon('plus', 'h-4 w-4')}</span>
            </summary>
            <p class="mt-3 leading-8 text-muted">${t(`a${n}` as Key)}</p>
          </details>`,
          )
          .join('')}
      </div>
    </div>
  </section>`;
}

function cta() {
  return `
  <section class="pb-24">
    <div class="container-x">
      <div class="reveal relative overflow-hidden rounded-[2.5rem] bg-gradient-to-br from-plum-600 via-plum-700 to-plum-900 px-8 py-16 text-center text-white sm:px-16">
        <div class="blob h-80 w-80 bg-blush-500/50 -top-20 -start-20"></div>
        <div class="blob h-80 w-80 bg-plum-400/50 -bottom-24 -end-10"></div>
        <div class="relative">
          <div class="mx-auto mb-6 grid h-20 w-20 place-items-center rounded-3xl bg-white/10 ring-1 ring-white/20 float">${logoMark('h-12 w-12')}</div>
          <h2 class="text-4xl sm:text-5xl font-black">${t('cta.title')}</h2>
          <p class="mx-auto mt-4 max-w-lg text-lg text-white/75">${t('cta.text')}</p>
          <div class="mt-9 flex flex-wrap justify-center gap-3">
            <a href="${config.ctaUrl}" target="_blank" rel="noopener" class="btn bg-white text-plum-700 hover:-translate-y-0.5 hover:shadow-xl">${t('cta.btn')}</a>
            <a href="${config.supportTelegram}" target="_blank" rel="noopener" class="btn bg-white/10 text-white ring-1 ring-white/25 hover:bg-white/15">${icon('send', 'h-4 w-4')} ${t('cta.support')}</a>
          </div>
        </div>
      </div>
    </div>
  </section>`;
}

function footer() {
  return `
  <footer class="border-t border-line bg-white">
    <div class="container-x flex flex-col items-center justify-between gap-6 py-10 sm:flex-row">
      <div>${logo('text-xl', 'h-7 w-7')}<p class="mt-2 text-sm text-muted">${t('footer.made')}</p></div>
      <div class="flex items-center gap-2">
        <a href="${config.supportTelegram}" target="_blank" rel="noopener" class="grid h-10 w-10 place-items-center rounded-xl ring-1 ring-line hover:ring-plum-300 text-plum-600" aria-label="Telegram">${icon('send', 'h-4 w-4')}</a>
        <a href="mailto:${config.supportEmail}" class="grid h-10 w-10 place-items-center rounded-xl ring-1 ring-line hover:ring-plum-300 text-plum-600" aria-label="Email">${icon('mail', 'h-4 w-4')}</a>
      </div>
      <p class="text-sm text-muted">© ${faDigits(new Date().getFullYear())} OpsVPN · ${t('footer.rights')}</p>
    </div>
  </footer>`;
}

// --------------------------------------------------------------- 3D scene
// The canvas is created once and moved into each re-render, so switching
// language does not recreate the WebGL context.
let sceneCanvas: HTMLCanvasElement | null = null;
let sceneFailed = false;

async function mountScene() {
  const slot = document.getElementById('scene');
  if (!slot) return;
  if (sceneCanvas) {
    slot.appendChild(sceneCanvas);
    return;
  }
  if (sceneFailed) return showFallback();
  try {
    const { createScene } = await import('./scene');
    const s = createScene(config.locations);
    if (!s) throw new Error('no webgl');
    sceneCanvas = s.canvas;
    sceneCanvas.addEventListener('lock-toggle', (e) => {
      const hint = document.getElementById('lockHint');
      if (hint) hint.innerHTML = `${icon((e as CustomEvent<boolean>).detail ? 'unlock' : 'lock', 'h-3.5 w-3.5')} ${t('hero.hint')}`;
    });
    document.getElementById('scene')?.appendChild(sceneCanvas);
  } catch {
    sceneFailed = true;
    showFallback();
  }
}
function showFallback() {
  const f = document.getElementById('sceneFallback');
  f?.classList.remove('hidden');
  f?.classList.add('grid');
  document.getElementById('lockHint')?.remove();
}

// --------------------------------------------------------------- render
function render() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'fa' ? 'rtl' : 'ltr';
  document.title = t('meta.title');
  document.getElementById('app')!.innerHTML =
    nav() + '<main>' + hero() + marquee() + features() + protocols() + how() + locations() + download() + pricing() + faq() + cta() + '</main>' + footer();
  bind();
  void mountScene();
}

let io: IntersectionObserver | null = null;
function bind() {
  document.getElementById('lang')!.onclick = () => {
    lang = lang === 'fa' ? 'en' : 'fa';
    localStorage.setItem('opsvpn-lang', lang);
    render();
  };
  const menu = document.getElementById('mobileMenu')!;
  document.getElementById('menuBtn')!.onclick = () => menu.classList.toggle('hidden');
  menu.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => menu.classList.add('hidden')));

  io?.disconnect();
  io = new IntersectionObserver(
    (entries) =>
      entries.forEach((e) => {
        if (!e.isIntersecting) return;
        e.target.classList.add('in');
        e.target.querySelectorAll<HTMLElement>('.bar').forEach((b) => (b.style.width = `${b.dataset.w}%`));
        io!.unobserve(e.target);
      }),
    { threshold: 0.12 },
  );
  document.querySelectorAll('.reveal').forEach((el) => io!.observe(el));

  // 3D tilt on cards
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches && matchMedia('(hover: hover)').matches) {
    document.querySelectorAll<HTMLElement>('.tilt').forEach((el) => {
      el.addEventListener('pointermove', (e) => {
        const r = el.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5;
        const y = (e.clientY - r.top) / r.height - 0.5;
        el.style.transform = `perspective(800px) rotateX(${-y * 8}deg) rotateY(${x * 10}deg) translateY(-4px)`;
      });
      el.addEventListener('pointerleave', () => (el.style.transform = ''));
    });
  }
}

const onScroll = () => {
  const nav = document.getElementById('nav');
  if (!nav) return;
  const s = scrollY > 10;
  nav.classList.toggle('bg-white/80', s);
  nav.classList.toggle('backdrop-blur-xl', s);
  nav.classList.toggle('shadow-[0_1px_0_#EEE6EA]', s);
};
addEventListener('scroll', onScroll, { passive: true });

render();
onScroll();
