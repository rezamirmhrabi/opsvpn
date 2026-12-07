/** OpsVPN browser extension settings. */
const OPSVPN = {
  // VPN node API (sign-in, server list)
  API_BASE_URL: 'https://opsvpn.tech:9444/api/v1',
  // Panel app API (create account)
  PANEL_API_URL: 'https://opsvpn.live/api/app/v1',
  WEBSITE_URL: 'https://opsvpn.live',
  // Each node runs an authenticated HTTPS proxy on this port
  DEFAULT_PROXY_PORT: 9444,
  REFRESH_MINUTES: 15,
  FALLBACK_SERVERS: [
    { id: 'de1', name: 'Germany - Frankfurt', countryCode: 'DE', city: 'Frankfurt', domain: 'opsvpn.tech', load: 15 },
  ],
};
