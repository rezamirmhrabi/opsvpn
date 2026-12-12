/**
 * Fallback content for the landing page.
 *
 * Plans, prices, links and the server list are managed in the admin panel
 * (Website & plans, Servers) and read at runtime from /api/app/v1/site.
 * The values below are only used when the panel cannot be reached (for example
 * when the landing page runs on a server without the panel).
 */
import type { SiteData } from './site';

export const fallback: SiteData = {
  plans: [
    { id: 'm1', name: 'Monthly', days: 30, devices: 2, price: 3.99, oldPrice: null, currency: '$', currencyAfter: false, badge: '', featured: false, features: [], buyUrl: '' },
    { id: 'm3', name: 'Quarterly', days: 90, devices: 3, price: 9.99, oldPrice: 11.97, currency: '$', currencyAfter: false, badge: 'Most popular', featured: true, features: [], buyUrl: '' },
    { id: 'm12', name: 'Yearly', days: 365, devices: 5, price: 29.99, oldPrice: 47.88, currency: '$', currencyAfter: false, badge: 'Best value', featured: false, features: [], buyUrl: '' },
  ],
  links: {
    buyUrl: '',
    telegram: '',
    email: 'support@opsvpn.live',
    downloads: { android: '', ios: '', windows: '', macos: '', chrome: '', firefox: '' },
    stores: { googlePlay: '', appStore: '', chromeStore: '', firefoxStore: '', edgeStore: '' },
  },
  locations: [{ countryCode: 'DE', city: 'Frankfurt' }],
  files: {},
};
