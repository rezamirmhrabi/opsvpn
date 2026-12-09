/** OpsVPN browser extension settings (shared by the background and the popup). */
// eslint-disable-next-line no-unused-vars
const OPSVPN = Object.freeze({
  // VPN node API (sign-in, server list, account)
  API_BASE_URL: 'https://opsvpn.tech:9444/api/v1',
  // Panel app API (create account, social sign-in, delete account)
  PANEL_API_URL: 'https://opsvpn.live/api/app/v1',
  WEBSITE_URL: 'https://opsvpn.live',
  HELP_URL: 'https://opsvpn.live/#faq',
  PRIVACY_URL: 'https://opsvpn.live/#privacy',
  SUPPORT_EMAIL: 'support@opsvpn.live',
  // Each node runs an authenticated HTTPS proxy on this port
  DEFAULT_PROXY_PORT: 9444,
  REFRESH_MINUTES: 15,
  // Reachability checks made through the proxy (204, no body)
  PROBE_URLS: ['https://www.gstatic.com/generate_204', 'https://cp.cloudflare.com/generate_204'],
  FALLBACK_SERVERS: [
    { id: 'de1', name: 'Germany - Frankfurt', countryCode: 'DE', city: 'Frankfurt', domain: 'opsvpn.tech', publicIp: '', proxyPort: 9444, load: 15 },
  ],
  LANGUAGES: [
    ['en', 'English'], ['fa', 'فارسی'], ['fr', 'Français'], ['de', 'Deutsch'], ['es', 'Español'],
    ['pt', 'Português'], ['ru', 'Русский'], ['tr', 'Türkçe'], ['it', 'Italiano'], ['id', 'Bahasa Indonesia'],
    ['hi', 'हिन्दी'], ['zh', '简体中文'], ['ko', '한국어'], ['ar', 'العربية'], ['ary', 'الدارجة'], ['ja', '日本語'], ['uk', 'Українська'],
  ],
  RTL: ['fa', 'ar', 'ary'],
});
