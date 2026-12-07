/**
 * Everything you are likely to change lives here: links, prices, locations.
 * Edit, then rebuild (`npm run build`) or simply re-run landing/install.sh.
 */
export const config = {
  /** Where the "Login / buy" buttons go (your sales bot, shop or panel). */
  ctaUrl: 'https://t.me/opsvpn',
  supportTelegram: 'https://t.me/opsvpn',
  supportEmail: 'support@opsvpn.live',

  /** Download links — leave '' to show "coming soon". */
  downloads: {
    android: '',
    ios: '',
    windows: '',
    macos: '',
    firefox: '',
  },

  /** Server locations shown on the page and drawn on the 3D globe. */
  locations: [
    { cc: 'DE', fa: 'آلمان · فرانکفورت', en: 'Germany · Frankfurt', lat: 50.11, lon: 8.68 },
    { cc: 'NL', fa: 'هلند · آمستردام', en: 'Netherlands · Amsterdam', lat: 52.37, lon: 4.9 },
    { cc: 'FI', fa: 'فنلاند · هلسینکی', en: 'Finland · Helsinki', lat: 60.17, lon: 24.94 },
    { cc: 'TR', fa: 'ترکیه · استانبول', en: 'Türkiye · Istanbul', lat: 41.01, lon: 28.98 },
    { cc: 'AE', fa: 'امارات · دبی', en: 'UAE · Dubai', lat: 25.2, lon: 55.27 },
    { cc: 'US', fa: 'آمریکا · نیویورک', en: 'USA · New York', lat: 40.71, lon: -74.0 },
  ],

  /**
   * Plans. Prices are placeholders — set your own (or set `plans: []` to hide
   * the pricing section).
   */
  plans: [
    { id: 'm1', months: 1, devices: 2, price: { fa: '۱۲۰٬۰۰۰ تومان', en: '$3.99' }, featured: false },
    { id: 'm3', months: 3, devices: 3, price: { fa: '۳۰۰٬۰۰۰ تومان', en: '$9.99' }, featured: true },
    { id: 'm12', months: 12, devices: 5, price: { fa: '۹۹۰٬۰۰۰ تومان', en: '$29.99' }, featured: false },
  ],
};
