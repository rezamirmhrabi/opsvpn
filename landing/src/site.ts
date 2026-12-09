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

export interface Links {
  buyUrl: string;
  telegram: string;
  email: string;
  downloads: Record<'android' | 'ios' | 'windows' | 'macos' | 'chrome' | 'firefox', string>;
}

export interface Location {
  countryCode: string;
  city: string;
}

export interface SiteData {
  plans: Plan[];
  links: Links;
  locations: Location[];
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
  return { plans, links, locations: locations.length ? locations : fallback.locations };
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
