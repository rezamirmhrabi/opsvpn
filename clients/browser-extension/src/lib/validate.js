/*
 * Strict checks for everything that comes from the network or the user before it
 * reaches the proxy configuration. A server list is data from a remote API: a
 * hostile or broken answer must never be able to inject code into the PAC
 * script, point the proxy at a local address or smuggle in odd characters.
 */
// eslint-disable-next-line no-unused-vars
const Validate = (() => {
  const HOST_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
  const IPV4_RE = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
  const IPV6_RE = /^[0-9a-f:]{2,39}$/i;
  const ID_RE = /^[A-Za-z0-9._-]{1,64}$/;
  const USER_RE = /^[A-Za-z0-9._-]{3,32}$/;

  const text = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) : '');
  const host = (v) => {
    const h = typeof v === 'string' ? v.trim().toLowerCase() : '';
    return HOST_RE.test(h) ? h : null;
  };
  const isPrivateIp = (ip) => /^(0|10|127)\.|^169\.254\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip);

  function server(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const id = typeof raw.id === 'string' && ID_RE.test(raw.id) ? raw.id : null;
    const domain = host(raw.domain);
    if (!id || !domain) return null;
    const cc = typeof raw.countryCode === 'string' && /^[A-Za-z]{2}$/.test(raw.countryCode.trim()) ? raw.countryCode.trim().toUpperCase() : '';
    const port = Number(raw.proxyPort);
    const load = Number(raw.load);
    const ip = typeof raw.publicIp === 'string' ? raw.publicIp.trim() : '';
    return {
      id,
      name: text(raw.name, 80) || domain,
      countryCode: cc,
      city: text(raw.city, 80),
      domain,
      publicIp: (IPV4_RE.test(ip) && !isPrivateIp(ip)) || (ip.includes(':') && IPV6_RE.test(ip)) ? ip : '',
      proxyPort: Number.isInteger(port) && port > 0 && port < 65536 ? port : OPSVPN.DEFAULT_PROXY_PORT,
      load: Number.isFinite(load) ? Math.max(0, Math.min(100, Math.round(load))) : null,
    };
  }

  function servers(list) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const out = [];
    for (const raw of list.slice(0, 500)) {
      const s = server(raw);
      if (s && !seen.has(s.id)) {
        seen.add(s.id);
        out.push(s);
      }
    }
    return out;
  }

  /** "bank.com, *.example.org 10.0.0.1" -> ["bank.com", "*.example.org", "10.0.0.1"] (invalid entries dropped). */
  function bypassList(input) {
    const parts = Array.isArray(input) ? input : String(input || '').split(/[\s,;]+/);
    const out = [];
    for (let p of parts) {
      p = String(p).trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/:\d+$/, '');
      if (!p) continue;
      const wild = p.startsWith('*.');
      const base = wild ? p.slice(2) : p;
      if ((host(base) || IPV4_RE.test(base)) && !out.includes(p)) out.push(p);
      if (out.length >= 200) break;
    }
    return out;
  }

  return { host, server, servers, bypassList, text, isUsername: (u) => USER_RE.test(u), isId: (v) => typeof v === 'string' && ID_RE.test(v) };
})();
