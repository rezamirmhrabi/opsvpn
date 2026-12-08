/*
 * OpsVPN browser extension — background.
 * Routes the browser's traffic through the node's authenticated HTTPS proxy
 * (TLS to the node, Basic auth with the VPN username/password).
 *   Firefox: proxy.onRequest (per request)
 *   Chrome / Edge / Brave: proxy.settings with a PAC script
 */
/* global OPSVPN */
if (typeof importScripts === 'function') importScripts('config.js'); // Chrome service worker

const api = globalThis.browser ?? globalThis.chrome;
const IS_FIREFOX = typeof globalThis.browser !== 'undefined' && !!api.proxy?.onRequest;

const DEFAULTS = {
  connected: false,
  username: '',
  password: '', // VPN password returned by the node (used for proxy auth)
  servers: OPSVPN.FALLBACK_SERVERS,
  selectedId: 'auto',
  current: null, // server in use
  bypassLan: true,
  blockWebRtc: true,
  lastSync: 0,
};

async function getState() {
  const s = await api.storage.local.get(Object.keys(DEFAULTS));
  return { ...DEFAULTS, ...s, servers: Array.isArray(s.servers) && s.servers.length ? s.servers : OPSVPN.FALLBACK_SERVERS };
}
const setState = (patch) => api.storage.local.set(patch);

// ------------------------------------------------------------------ API
async function http(url, opts = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 10000);
  try {
    const res = await fetch(url, { ...opts, signal: ctrl.signal });
    let data = null;
    try { data = await res.json(); } catch { /* empty */ }
    if (!res.ok) {
      const err = new Error(data?.message || (res.status === 401 ? 'Wrong username or password' : `Server error (${res.status})`));
      err.status = res.status;
      throw err;
    }
    return data;
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('No response from the server. Check your internet.');
    if (e instanceof TypeError) throw new Error('Cannot reach OpsVPN. Check your internet.');
    throw e;
  } finally {
    clearTimeout(t);
  }
}

async function login(username, password) {
  const json = { 'Content-Type': 'application/json' };
  const auth = await http(`${OPSVPN.API_BASE_URL}/auth/login`, { method: 'POST', headers: json, body: JSON.stringify({ username, password }) });
  let servers = null;
  try {
    servers = await http(`${OPSVPN.API_BASE_URL}/servers`, { headers: { Authorization: `Bearer ${auth.accessToken}` } });
  } catch { /* keep cached list */ }
  return { username: auth.user?.username || username, password: auth.user?.vpnPassword || password, servers };
}

async function refreshServers() {
  const s = await getState();
  if (!s.username || !s.password) return;
  try {
    const r = await login(s.username, s.password);
    if (Array.isArray(r.servers) && r.servers.length) await setState({ servers: r.servers, lastSync: Date.now() });
  } catch (e) {
    if (e.status === 401) await signOut(); // password changed or account removed
  }
}

// --------------------------------------------------------------- proxy
const PRIVATE_RE = /^(localhost|.*\.local|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|\[?::1\]?)$/i;

function pickServer(s) {
  if (s.selectedId !== 'auto') {
    const exact = s.servers.find((x) => x.id === s.selectedId);
    if (exact) return exact;
  }
  return [...s.servers].sort((a, b) => (a.load ?? 50) - (b.load ?? 50))[0];
}

const proxyPort = (srv) => Number(srv.proxyPort) || OPSVPN.DEFAULT_PROXY_PORT;

function pacScript(srv, bypassLan) {
  const host = JSON.stringify(srv.domain);
  return `function FindProxyForURL(url, host) {
  if (host === ${host}) return "DIRECT";
  ${bypassLan ? `if (isPlainHostName(host) || ${PRIVATE_RE}.test(host)) return "DIRECT";` : ''}
  return "HTTPS ${srv.domain}:${proxyPort(srv)}";
}`;
}

function chromeSet(setting, value) {
  return new Promise((resolve) => setting.set({ value, scope: 'regular' }, () => resolve()));
}
function chromeClear(setting) {
  return new Promise((resolve) => setting.clear({ scope: 'regular' }, () => resolve()));
}

async function applyProxy() {
  const s = await getState();
  if (!IS_FIREFOX) {
    if (s.connected && s.current) {
      await chromeSet(api.proxy.settings, { mode: 'pac_script', pacScript: { data: pacScript(s.current, s.bypassLan) } });
    } else {
      await chromeClear(api.proxy.settings);
    }
  }
  // WebRTC can reveal the real IP around a proxy.
  try {
    const setting = api.privacy?.network?.webRTCIPHandlingPolicy;
    if (setting) {
      if (s.connected && s.blockWebRtc) {
        if (IS_FIREFOX) await setting.set({ value: 'disable_non_proxied_udp' });
        else await chromeSet(setting, 'disable_non_proxied_udp');
      } else if (IS_FIREFOX) await setting.clear({});
      else await chromeClear(setting);
    }
  } catch { /* privacy API unavailable */ }
  updateBadge(s);
}

if (IS_FIREFOX) {
  let cache = null;
  api.storage.onChanged.addListener(() => { cache = null; });
  api.proxy.onRequest.addListener(async (info) => {
    cache = cache || (await getState());
    const s = cache;
    if (!s.connected || !s.current) return { type: 'direct' };
    try {
      const host = new URL(info.url).hostname;
      if (host === s.current.domain) return { type: 'direct' };
      if (s.bypassLan && (PRIVATE_RE.test(host) || !host.includes('.'))) return { type: 'direct' };
    } catch {
      return { type: 'direct' };
    }
    // No fallback to direct: if the proxy is down, traffic stops instead of leaking.
    // Note: no proxyDNS here. Firefox only accepts it for SOCKS and otherwise
    // rejects the whole answer and sends the request DIRECT (a silent leak).
    // With an HTTP(S) proxy the hostname is resolved by the proxy anyway.
    return { type: 'https', host: s.current.domain, port: proxyPort(s.current) };
  }, { urls: ['<all_urls>'] });
}

// Answer the node's 407 with the VPN credentials.
const authListener = (details, callback) => {
  const done = (r) => (callback ? callback(r) : r);
  if (!details.isProxy) return done({});
  const p = getState().then((s) => {
    if (s.connected && s.current && details.challenger?.host === s.current.domain && s.username && s.password) {
      return { authCredentials: { username: s.username, password: s.password } };
    }
    return {};
  });
  if (callback) { p.then(callback); return undefined; }
  return p;
};
try {
  api.webRequest.onAuthRequired.addListener(authListener, { urls: ['<all_urls>'] }, [IS_FIREFOX ? 'blocking' : 'asyncBlocking']);
} catch (e) {
  console.warn('OpsVPN: proxy auth listener unavailable', e);
}

api.proxy.onProxyError?.addListener?.((e) => console.warn('OpsVPN proxy error', e?.message || e));

function updateBadge(s) {
  api.action.setBadgeText({ text: s.connected ? 'ON' : '' });
  if (s.connected) api.action.setBadgeBackgroundColor({ color: '#16A34A' });
}

// ------------------------------------------------------------ actions
async function signOut() {
  await setState({ connected: false, current: null, username: '', password: '' });
  await applyProxy();
}

const actions = {
  async state() {
    const s = await getState();
    if (s.username && Date.now() - s.lastSync > 10 * 60_000) refreshServers();
    const { password, ...safe } = s;
    return { ...safe, signedIn: !!(s.username && password) };
  },
  async signIn({ username, password }) {
    const r = await login(username.trim(), password);
    await setState({ username: r.username, password: r.password, ...(r.servers?.length ? { servers: r.servers, lastSync: Date.now() } : {}) });
    return actions.state();
  },
  async signUp({ username, password }) {
    const created = await http(`${OPSVPN.PANEL_API_URL}/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: username.trim(), password }),
    });
    return actions.signIn({ username: created.username, password: created.password });
  },
  async signOut() {
    await signOut();
    return actions.state();
  },
  async connect({ selectedId }) {
    const s = await getState();
    if (!s.username || !s.password) throw new Error('Please sign in first');
    const next = { ...s, selectedId: selectedId || s.selectedId };
    const current = pickServer(next);
    await setState({ selectedId: next.selectedId, current, connected: true });
    await applyProxy();
    return actions.state();
  },
  async disconnect() {
    await setState({ connected: false });
    await applyProxy();
    return actions.state();
  },
  async select({ selectedId }) {
    const s = await getState();
    await setState({ selectedId });
    if (s.connected) return actions.connect({ selectedId });
    return actions.state();
  },
  async options(patch) {
    const allowed = {};
    if ('bypassLan' in patch) allowed.bypassLan = !!patch.bypassLan;
    if ('blockWebRtc' in patch) allowed.blockWebRtc = !!patch.blockWebRtc;
    await setState(allowed);
    await applyProxy();
    return actions.state();
  },
  async refresh() {
    await refreshServers();
    return actions.state();
  },
};

api.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const fn = actions[msg?.type];
  if (!fn) return false;
  fn(msg.payload || {}).then(
    (data) => sendResponse({ ok: true, data }),
    (e) => sendResponse({ ok: false, error: e.message || String(e) }),
  );
  return true; // async response
});

api.alarms.create('opsvpn-refresh', { periodInMinutes: OPSVPN.REFRESH_MINUTES });
api.alarms.onAlarm.addListener((a) => { if (a.name === 'opsvpn-refresh') refreshServers(); });
api.runtime.onStartup.addListener(() => applyProxy());
api.runtime.onInstalled.addListener(() => applyProxy());
applyProxy();
