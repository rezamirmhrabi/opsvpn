/**
 * Website content managed from the panel: pricing plans and the site's links.
 *
 *   GET  /api/app/v1/site        public: active plans, links and server locations (the landing page reads this)
 *   GET  /api/site               admin: every plan + links
 *   PUT  /api/site/plans         admin: replace the plan list (order = display order)
 *   PUT  /api/site/settings      admin: links and download URLs
 */
import crypto from 'node:crypto';
import { publicFiles } from './downloads.js';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { STORE_HOSTS, type Plan, type SiteSettings, type Store, type StoreLinks } from './store.js';

interface Deps {
  store: Store;
  audit: (req: FastifyRequest, action: string, target: string | undefined, ok: boolean, detail?: string) => void;
  error: (status: number, message: string) => Error;
}

const MAX_PLANS = 12;

/** Plain text: no control characters, trimmed, length-limited. The site renders it as text, never HTML. */
const text = (v: unknown, max: number) =>
  String(v ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, max);

/** An http(s) or tg:// link, or a mailto:, or empty. Anything else (javascript: …) is refused. */
function link(v: unknown, field: string, error: Deps['error']): string {
  const s = text(v, 300);
  if (!s) return '';
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    throw error(400, `${field}: not a valid link (start with https://)`);
  }
  if (!['https:', 'http:', 'tg:', 'mailto:'].includes(u.protocol)) throw error(400, `${field}: only https://, tg:// or mailto: links`);
  return u.toString();
}

/** An https link to the store's own site, or empty. */
function storeLink(v: unknown, key: keyof StoreLinks, field: string, error: Deps['error']): string {
  const s = link(v, field, error);
  if (!s) return '';
  const u = new URL(s);
  if (u.protocol !== 'https:' || !STORE_HOSTS[key].includes(u.hostname)) throw error(400, `${field}: must be an https://${STORE_HOSTS[key][0]}/… link`);
  return s;
}

function money(v: unknown, field: string, error: Deps['error']): number {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/[,\s]/g, ''));
  if (!Number.isFinite(n) || n < 0 || n > 1e12) throw error(400, `${field}: enter a number`);
  return Math.round(n * 100) / 100;
}

function normalizePlan(raw: Record<string, unknown>, index: number, error: Deps['error']): Plan {
  const name = text(raw.name, 40);
  const label = name || `Plan ${index + 1}`;
  if (!name) throw error(400, `${label}: a name is required`);
  const days = Number(raw.days);
  if (!Number.isInteger(days) || days < 1 || days > 3650) throw error(400, `${label}: length must be 1–3650 days`);
  const devices = Number(raw.devices);
  if (!Number.isInteger(devices) || devices < 1 || devices > 100) throw error(400, `${label}: devices must be 1–100`);
  const price = money(raw.price, `${label} price`, error);
  const oldPrice = raw.oldPrice === null || raw.oldPrice === undefined || raw.oldPrice === '' ? null : money(raw.oldPrice, `${label} old price`, error);
  const features = (Array.isArray(raw.features) ? raw.features : String(raw.features ?? '').split('\n'))
    .map((f) => text(f, 80))
    .filter(Boolean)
    .slice(0, 8);
  const id = typeof raw.id === 'string' && /^[A-Za-z0-9_-]{1,24}$/.test(raw.id) ? raw.id : crypto.randomUUID().slice(0, 8);
  return {
    id,
    name,
    days,
    devices,
    price,
    oldPrice: oldPrice !== null && oldPrice > price ? oldPrice : null,
    currency: text(raw.currency, 12) || '$',
    currencyAfter: raw.currencyAfter === true,
    badge: text(raw.badge, 24),
    featured: raw.featured === true,
    features,
    buyUrl: link(raw.buyUrl, `${label} buy link`, error),
    active: raw.active !== false,
  };
}

export function registerSite(app: FastifyInstance, { store, audit, error }: Deps) {
  const publicSite = () => ({
    plans: store.plans
      .filter((p) => p.active)
      .map(({ active: _a, ...p }) => ({ ...p, buyUrl: p.buyUrl || store.site.buyUrl })),
    links: store.site,
    files: publicFiles(store),
    // Only the servers really added under Servers: the site never lists a location that does not exist.
    locations: store.nodes.map((n) => ({ countryCode: n.countryCode, city: n.city })),
  });

  app.get('/api/app/v1/site', async (_req, reply) => {
    reply.header('Cache-Control', 'public, max-age=60');
    reply.header('Access-Control-Allow-Origin', '*');
    return publicSite();
  });

  app.get('/api/site', async () => ({ plans: store.plans, settings: store.site }));

  app.put<{ Body: { plans?: unknown } }>('/api/site/plans', async (req) => {
    const list = req.body?.plans;
    if (!Array.isArray(list)) throw error(400, 'plans must be a list');
    if (list.length > MAX_PLANS) throw error(400, `At most ${MAX_PLANS} plans`);
    const plans = list.map((p, i) => normalizePlan((p || {}) as Record<string, unknown>, i, error));
    const ids = new Set<string>();
    for (const p of plans) {
      while (ids.has(p.id)) p.id = crypto.randomUUID().slice(0, 8);
      ids.add(p.id);
    }
    store.setPlans(plans);
    audit(req, 'site.plans', `${plans.length} plans`, true, plans.map((p) => `${p.name}=${p.price}${p.currency}`).join(', ').slice(0, 300));
    return { plans: store.plans, settings: store.site };
  });

  app.put<{ Body: Record<string, unknown> }>('/api/site/settings', async (req) => {
    const b = req.body || {};
    const d = (b.downloads || {}) as Record<string, unknown>;
    const st = (b.stores || {}) as Record<string, unknown>;
    const email = text(b.email, 120);
    if (email && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) throw error(400, 'Support e-mail is not valid');
    const site: SiteSettings = {
      buyUrl: link(b.buyUrl, 'Buy link', error),
      telegram: link(b.telegram, 'Telegram link', error),
      email,
      downloads: {
        android: link(d.android, 'Android link', error),
        ios: link(d.ios, 'iOS link', error),
        windows: link(d.windows, 'Windows link', error),
        macos: link(d.macos, 'macOS link', error),
        chrome: link(d.chrome, 'Chrome link', error),
        firefox: link(d.firefox, 'Firefox link', error),
      },
      stores: {
        googlePlay: storeLink(st.googlePlay, 'googlePlay', 'Google Play link', error),
        appStore: storeLink(st.appStore, 'appStore', 'App Store link', error),
        chromeStore: storeLink(st.chromeStore, 'chromeStore', 'Chrome Web Store link', error),
        firefoxStore: storeLink(st.firefoxStore, 'firefoxStore', 'Firefox Add-ons link', error),
        edgeStore: storeLink(st.edgeStore, 'edgeStore', 'Edge Add-ons link', error),
      },
    };
    store.setSite(site);
    audit(req, 'site.settings', undefined, true);
    return { plans: store.plans, settings: store.site };
  });
}
