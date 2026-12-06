/**
 * OpsVPN Extension Configuration
 * Registered domain: opsvpn.tech
 * Primary node: Germany - Frankfurt (de1)
 */
const OPSVPN_CONFIG = {
  API_BASE_URL: 'https://opsvpn.tech:9444/api/v1',
  FALLBACK_SERVERS_URL: 'https://opsvpn.tech:9444/servers.json',
  DEFAULT_PROXY_PORT: 9444,
  AUTO_REFRESH_MINUTES: 15,
  BUILTIN_SERVERS: [
    {
      id: 'de1',
      name: 'Germany - Frankfurt',
      countryCode: 'DE',
      city: 'Frankfurt',
      domain: 'opsvpn.tech',
      proxyPort: 9444,
      load: 15
    }
  ]
};
