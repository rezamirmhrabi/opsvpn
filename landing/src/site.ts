/** Plans, links and server locations, as published by the admin panel. */
import { fallback } from './config';

export interface Plan {
  id: string;
  name: string;
  days: number;
  devices: number;
  price: number;
  oldPrice: number | null;
  currency: string;
  currencyAfter: boolean;
  badge: string;
  featured: boolean;
  features: string[];
  buyUrl: string;
}

export const PLATFORMS = ['android', 'ios', 'windows', 'macos', 'chrome', 'firefox'] as const;
export type Platform = (typeof PLATFORMS)[number];

/** An app file uploaded in the panel, served from this site under /api/app/v1/download/. */
export interface AppFile {
  url: string;
  size: number;
  version: string;
}

export interface Links {
  buyUrl: string;
  telegram: string;
  email: string;
  downloads: Record<'android' | 'ios' | 'windows' | 'macos' | 'chrome' | 'firefox', string>;
  stores: Record<StoreKey, string>;
}

export const STORES = ['googlePlay', 'appStore', 'chromeStore', 'firefoxStore', 'edgeStore'] as const;
export type StoreKey = (typeof STORES)[number];
const STORE_HOSTS: Record<StoreKey, string[]> = {
  googlePlay: ['play.google.com'],
  appStore: ['apps.apple.com'],
  chromeStore: ['chromewebstore.google.com', 'chrome.google.com'],
  firefoxStore: ['addons.mozilla.org'],
  edgeStore: ['microsoftedge.microsoft.com'],
};
/** A store link only if it really points to that store over https. */
function storeUrl(v: unknown, k: StoreKey) {
  const s = str(v);
  try {
    const u = new URL(s);
    return u.protocol === 'https:' && STORE_HOSTS[k].includes(u.hostname) ? s : '';
  } catch {
    return '';
  }
}

export interface Location {
  countryCode: string;
  city: string;
}

export interface SiteData {
  plans: Plan[];
  links: Links;
  locations: Location[];
  files: Partial<Record<Platform, AppFile>>;
}

/** Where a platform's download button goes: the uploaded file first, else the store link. */
export function downloadFor(site: SiteData, p: Platform): { href: string; direct: boolean; size: number; version: string } | null {
  const f = site.files[p];
  if (f) return { href: f.url, direct: true, size: f.size, version: f.version };
  const href = site.links.downloads[p];
  return href ? { href, direct: false, size: 0, version: '' } : null;
}

const str = (v: unknown, max = 300) => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
/** Only web, Telegram and mail links reach the page's href attributes. */
const url = (v: unknown) => {
  const s = str(v);
  return /^(https?:\/\/|tg:\/\/|mailto:)/i.test(s) ? s : '';
};

function clean(raw: unknown): SiteData | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const l = (r.links || {}) as Record<string, unknown>;
  const d = (l.downloads || {}) as Record<string, unknown>;
  const st = (l.stores || {}) as Record<string, unknown>;
  const links: Links = {
    buyUrl: url(l.buyUrl) || fallback.links.buyUrl,
    telegram: url(l.telegram),
    email: /^[^\s@<>"]+@[^\s@<>"]+$/.test(str(l.email)) ? str(l.email) : '',
    downloads: {
      android: url(d.android),
      ios: url(d.ios),
      windows: url(d.windows),
      macos: url(d.macos),
      chrome: url(d.chrome),
      firefox: url(d.firefox),
    },
    stores: Object.fromEntries(STORES.map((k) => [k, storeUrl(st[k], k)])) as Record<StoreKey, string>,
  };
  const plans: Plan[] = (Array.isArray(r.plans) ? r.plans : []).slice(0, 12).map((p: Record<string, unknown>, i: number) => ({
    id: str(p.id, 24) || `p${i}`,
    name: str(p.name, 40),
    days: Math.max(1, Math.round(num(p.days))),
    devices: Math.max(1, Math.round(num(p.devices))),
    price: num(p.price),
    oldPrice: typeof p.oldPrice === 'number' && p.oldPrice > num(p.price) ? p.oldPrice : null,
    currency: str(p.currency, 12),
    currencyAfter: p.currencyAfter === true,
    badge: str(p.badge, 24),
    featured: p.featured === true,
    features: (Array.isArray(p.features) ? p.features : []).map((f) => str(f, 80)).filter(Boolean).slice(0, 8),
    buyUrl: url(p.buyUrl) || links.buyUrl,
  }));
  const seen = new Set<string>();
  const locations: Location[] = [];
  for (const x of Array.isArray(r.locations) ? r.locations : []) {
    const cc = str((x as Location).countryCode, 2).toUpperCase();
    const city = str((x as Location).city, 60);
    if (!/^[A-Z]{2}$/.test(cc) || seen.has(cc + city)) continue;
    seen.add(cc + city);
    locations.push({ countryCode: cc, city });
  }
  const files: SiteData['files'] = {};
  const rf = (r.files || {}) as Record<string, Record<string, unknown>>;
  for (const p of PLATFORMS) {
    const f = rf[p];
    const u = str(f?.url, 80);
    if (f && u === `/api/app/v1/download/${p}`) files[p] = { url: u, size: num(f.size), version: str(f.version, 32) };
  }
  return { plans, links, locations: locations.length ? locations : fallback.locations, files };
}

export async function loadSite(): Promise<{ data: SiteData; live: boolean }> {
  try {
    const res = await fetch('/api/app/v1/site', { signal: AbortSignal.timeout(4000), credentials: 'omit' });
    if (res.ok) {
      const data = clean(await res.json());
      if (data) return { data, live: true };
    }
  } catch {
    // panel not reachable: use the built-in defaults
  }
  return { data: fallback, live: false };
}
