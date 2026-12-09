/*
 * OpsVPN browser extension — background.
 *
 * Routes the browser's traffic through the node's authenticated HTTPS proxy
 * (TLS to the node, Basic auth with the VPN username/password):
 *   Firefox:              proxy.onRequest (per request)
 *   Chrome / Edge / Brave: proxy.settings with a generated PAC script
 *
 * Security model
 *  - Only this extension's own pages may send it commands (sender check).
 *  - Everything from the network is validated (Validate) before it reaches the
 *    proxy configuration; the PAC script only ever contains JSON-encoded data.
 *  - Proxy credentials are given only to the exact host:port of the server in
 *    use, only for proxy challenges, and only once per request (no auth loops).
 *  - Secrets (VPN password, tokens) are kept encrypted (Vault), never logged and
 *    never sent to the popup.
 *  - Kill switch: no direct fallback when the proxy is unreachable.
 *  - WebRTC and DNS-prefetch leak protection while connected.
 */
/* global OPSVPN, Validate, Vault */
if (typeof importScripts === 'function') importScripts('config.js', 'lib/validate.js', 'lib/vault.js'); // Chrome service worker

const api = globalThis.browser ?? globalThis.chrome;
const IS_FIREFOX = typeof globalThis.browser !== 'undefined' && !!api.proxy?.onRequest;
const VERSION = api.runtime.getManifest().version;

const DEFAULT_SETTINGS = Object.freeze({
  killSwitch: true,
  webrtc: true,
  dnsProtect: true,
  bypassLan: true,
  bypassSites: [],
  connectOnStart: false,
  disconnectAlert: true,
  theme: 'system',
  lang: 'system',
});
const DEFAULT_STATE = Object.freeze({
  username: '',
  provider: 'password',
  servers: OPSVPN.FALLBACK_SERVERS,
  selectedId: 'auto',
  favorites: [],
  pings: {},
  pingedAt: 0,
  connected: false,
  current: null,
  connectedAt: 0,
  healthy: true,
  lastError: null,
  me: null,
  lastSync: 0,
  config: null,
  configAt: 0,
});

// ------------------------------------------------------------------ errors
/** An error the popup shows in the user's language: {key, args}; `message` is a server-supplied text. */
class OpsError extends Error {
  constructor(key, args = [], message = '') {
    super(message || key);
    this.key = key;
    this.args = args;
    this.serverMessage = message;
  }
}
const toWire = (e) => (e instanceof OpsError
  ? { key: e.key, args: e.args, message: e.serverMessage || '' }
  : { key: 'err_generic', args: [], message: '' });

// ------------------------------------------------------------------- state
let stateCache = null;
async function getState() {
  if (stateCache) return stateCache;
  const s = await api.storage.local.get(['state', 'settings']);
  const state = { ...DEFAULT_STATE, ...(s.state || {}) };
  state.servers = Validate.servers(state.servers);
  if (!state.servers.length) state.servers = Validate.servers(OPSVPN.FALLBACK_SERVERS);
  state.settings = { ...DEFAULT_SETTINGS, ...(s.settings || {}) };
  stateCache = state;
  return state;
}
async function patchState(patch) {
  const s = await getState();
  const { settings, ...rest } = patch;
  Object.assign(s, rest);
  if (settings) s.settings = { ...s.settings, ...settings };
  const { settings: st, ...persist } = s;
  await api.storage.local.set({ state: persist, settings: st });
  return s;
}

// --------------------------------------------------------------------- HTTP
async function http(url, { method = 'GET', body, token, timeout = 15000 } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  let res;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl.signal,
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    });
  } catch (e) {
    throw new OpsError('err_no_connection');
  } finally {
    clearTimeout(t);
  }
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) {
    const msg = typeof data?.message === 'string' ? Validate.text(data.message, 200) : '';
    const err = res.status === 401 ? new OpsError('err_wrong_credentials')
      : res.status === 429 ? new OpsError('err_too_many')
        : res.status >= 500 ? new OpsError('err_server', [res.status])
          : new OpsError('err_server', [res.status], msg);
    err.status = res.status;
    if (data?.code === 'device_removed') err.deviceRemoved = true;
    throw err;
  }
  return data;
}

const nodeApi = (path) => `${OPSVPN.API_BASE_URL}${path}`;
const panelApi = (path) => `${OPSVPN.PANEL_API_URL}${path}`;

async function saveSession(auth, provider) {
  const user = auth?.user || {};
  if (typeof auth?.accessToken !== 'string' || typeof user.vpnPassword !== 'string' || !Validate.isUsername(user.username || '')) {
    throw new OpsError('err_generic');
  }
  await Vault.set({ accessToken: auth.accessToken, refreshToken: auth.refreshToken || '', vpnPassword: user.vpnPassword });
  if (user.vpnPassword !== rejectedPassword) rejectedPassword = null;
  return patchState({ username: user.username, ...(provider ? { provider } : {}), me: { ...(await getState()).me, maxDevices: user.maxDevices } });
}

// ------------------------------------------------------------- this device
/** A random id for this browser profile, so the account's device list can tell it apart. */
async function deviceId() {
  const { opsvpnDeviceId: id } = await api.storage.local.get('opsvpnDeviceId');
  if (typeof id === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(id)) return id;
  const fresh = randomToken();
  await api.storage.local.set({ opsvpnDeviceId: fresh });
  return fresh;
}
const resetDeviceId = () => api.storage.local.remove('opsvpnDeviceId');

function devicePlatform() {
  if (IS_FIREFOX) return 'firefox';
  return /\bEdg\//.test(navigator.userAgent) ? 'edge' : 'chrome';
}
function deviceName() {
  const ua = navigator.userAgent;
  const os = /Windows/.test(ua) ? 'Windows' : /CrOS/.test(ua) ? 'ChromeOS' : /Mac OS X|Macintosh/.test(ua) ? 'macOS'
    : /Android/.test(ua) ? 'Android' : /Linux/.test(ua) ? 'Linux' : '';
  const browser = { firefox: 'Firefox', edge: 'Edge', chrome: 'Chrome' }[devicePlatform()];
  return os ? `${browser} · ${os}` : browser;
}
const loginBody = async (username, password) => ({ username, password, deviceId: await deviceId(), deviceName: deviceName(), platform: devicePlatform() });

/** Signed out because this browser was removed from the account on another device. */
async function deviceWasRemoved() {
  await resetDeviceId();
  await signOut('err_device_removed');
  return new OpsError('err_device_removed');
}

/** Calls the node API with the access token, refreshing it (or signing in again) once on 401. */
async function authed(path, { method = 'GET' } = {}) {
  const secrets = await Vault.get();
  if (!secrets.vpnPassword) throw new OpsError('err_not_signed_in');
  try {
    return await http(nodeApi(path), { method, token: secrets.accessToken });
  } catch (e) {
    if (e.status !== 401) throw e;
    if (e.deviceRemoved) throw await deviceWasRemoved();
  }
  const s = await getState();
  let auth = null;
  if (secrets.refreshToken) {
    try {
      auth = await http(nodeApi('/auth/refresh'), { method: 'POST', body: { refreshToken: secrets.refreshToken } });
    } catch (e) {
      if (e.deviceRemoved) throw await deviceWasRemoved();
    }
  }
  if (!auth) {
    try {
      auth = await http(nodeApi('/auth/login'), { method: 'POST', body: await loginBody(s.username, secrets.vpnPassword) });
    } catch (e) {
      if (e.deviceRemoved) throw await deviceWasRemoved();
      if (e.status === 401) {
        await signOut('err_proxy_auth');
        throw new OpsError('err_proxy_auth');
      }
      throw e;
    }
  }
  await saveSession(auth);
  return http(nodeApi(path), { method, token: auth.accessToken });
}

async function refreshServers() {
  const list = Validate.servers(await authed('/servers'));
  if (list.length) await patchState({ servers: list, lastSync: Date.now() });
}

async function refreshAccount() {
  const me = await authed('/auth/me');
  return patchState({
    me: {
      maxDevices: Number.isInteger(me?.maxDevices) ? me.maxDevices : null,
      expiresAt: typeof me?.accountExpiresAt === 'string' ? me.accountExpiresAt : null,
      createdAt: typeof me?.createdAt === 'string' ? me.createdAt : null,
      loadedAt: Date.now(),
    },
  });
}

async function panelConfig(force = false) {
  const s = await getState();
  if (!force && s.config && Date.now() - s.configAt < 10 * 60_000) return s.config;
  try {
    const c = await http(panelApi('/config'), { timeout: 8000 });
    const config = {
      signupEnabled: c?.signupEnabled !== false,
      trialDays: Number.isInteger(c?.trialDays) ? c.trialDays : 0,
      google: { enabled: !!c?.google?.enabled, clientId: typeof c?.google?.serverClientId === 'string' ? c.google.serverClientId : null },
      apple: { enabled: !!c?.apple?.enabled },
    };
    await patchState({ config, configAt: Date.now() });
    return config;
  } catch {
    return s.config || { signupEnabled: true, trialDays: 0, google: { enabled: false }, apple: { enabled: false } };
  }
}

// --------------------------------------------------------------------- proxy
const LAN_RE = /^(localhost|.*\.local|.*\.lan|.*\.home\.arpa|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|\[?::1\]?|\[?f[cd][0-9a-f]{2}:.*|\[?fe80:.*)$/i;

/** Hosts that always connect directly: every OpsVPN node (API + pings) and the user's bypass list. */
function directHosts(s) {
  const nodes = new Set(s.servers.map((x) => x.domain));
  try { nodes.add(new URL(OPSVPN.API_BASE_URL).hostname); } catch { /* constant */ }
  if (s.current) nodes.add(s.current.domain);
  return [...nodes];
}

function bypassed(host, s) {
  if (directHosts(s).includes(host)) return true;
  if (s.settings.bypassLan && (LAN_RE.test(host) || !host.includes('.'))) return true;
  return s.settings.bypassSites.some((p) => (p.startsWith('*.') ? host === p.slice(2) || host.endsWith(p.slice(1)) : host === p || host.endsWith(`.${p}`)));
}

function pacScript(s) {
  const srv = s.current;
  // Every value is validated and JSON-encoded: no string from the network is spliced in raw.
  const direct = JSON.stringify(directHosts(s));
  const sites = JSON.stringify(Validate.bypassList(s.settings.bypassSites));
  const target = JSON.stringify(`HTTPS ${srv.domain}:${srv.proxyPort}${s.settings.killSwitch ? '' : '; DIRECT'}`);
  return `var DIRECT_HOSTS = ${direct};
var SITES = ${sites};
var LAN = ${s.settings.bypassLan ? LAN_RE.toString() : 'null'};
function FindProxyForURL(url, host) {
  host = host.toLowerCase();
  if (DIRECT_HOSTS.indexOf(host) >= 0) return "DIRECT";
  if (LAN && (isPlainHostName(host) || LAN.test(host))) return "DIRECT";
  for (var i = 0; i < SITES.length; i++) {
    var p = SITES[i];
    if (p.indexOf("*.") === 0) { if (host === p.substring(2) || dnsDomainIs(host, p.substring(1))) return "DIRECT"; }
    else if (host === p || dnsDomainIs(host, "." + p)) return "DIRECT";
  }
  return ${target};
}`;
}

const chromeSet = (setting, value) => new Promise((resolve) => setting.set({ value, scope: 'regular' }, () => resolve(api.runtime.lastError)));
const chromeClear = (setting) => new Promise((resolve) => setting.clear({ scope: 'regular' }, () => resolve(api.runtime.lastError)));
async function setPrivacy(setting, on, value) {
  if (!setting) return;
  try {
    if (IS_FIREFOX) await (on ? setting.set({ value }) : setting.clear({}));
    else await (on ? chromeSet(setting, value) : chromeClear(setting));
  } catch { /* not supported here */ }
}

async function applyProxy() {
  const s = await getState();
  const on = s.connected && !!s.current;
  if (!IS_FIREFOX) {
    if (on) await chromeSet(api.proxy.settings, { mode: 'pac_script', pacScript: { data: pacScript(s), mandatory: true } });
    else await chromeClear(api.proxy.settings);
  }
  // WebRTC can reveal the real IP around a proxy; DNS prefetching resolves names locally.
  await setPrivacy(api.privacy?.network?.webRTCIPHandlingPolicy, on && s.settings.webrtc, 'disable_non_proxied_udp');
  await setPrivacy(api.privacy?.network?.networkPredictionEnabled, on && s.settings.dnsProtect, false);
  updateBadge(s);
}

if (IS_FIREFOX) {
  api.proxy.onRequest.addListener(async (info) => {
    const s = await getState();
    if (!s.connected || !s.current) return { type: 'direct' };
    let host;
    try { host = new URL(info.url).hostname.toLowerCase().replace(/^\[|\]$/g, ''); } catch { return { type: 'direct' }; }
    if (bypassed(host, s)) return { type: 'direct' };
    // No proxyDNS: Firefox only accepts it for SOCKS and would otherwise drop the
    // whole answer and go DIRECT. With an HTTPS proxy the proxy resolves names.
    const proxy = { type: 'https', host: s.current.domain, port: s.current.proxyPort };
    return s.settings.killSwitch ? proxy : [proxy, { type: 'direct' }];
  }, { urls: ['<all_urls>'] });
  api.proxy.onError?.addListener?.(() => noteProxyError());
} else {
  api.proxy.onProxyError?.addListener?.(() => noteProxyError());
}

// ------------------------------------------------------------- proxy auth
const authTries = new Map(); // requestId -> attempts
let rejectedPassword = null;
async function answerAuth(details) {
  if (!details.isProxy) return {};
  const s = await getState();
  const ch = details.challenger || {};
  if (!s.connected || !s.current || ch.host !== s.current.domain || Number(ch.port) !== s.current.proxyPort) return {};
  const n = (authTries.get(details.requestId) || 0) + 1;
  authTries.set(details.requestId, n);
  if (authTries.size > 500) authTries.delete(authTries.keys().next().value);
  const secrets = await Vault.get();
  if (n > 1) {
    // The node rejected the credentials: never loop (that would trip its rate limiter),
    // and stop offering this password to new requests until a fresh one is fetched.
    rejectedPassword = secrets.vpnPassword || null;
    credentialsRejected();
    return { cancel: true };
  }
  if (!secrets.vpnPassword || secrets.vpnPassword === rejectedPassword) return { cancel: true };
  return { authCredentials: { username: s.username, password: secrets.vpnPassword } };
}
try {
  if (IS_FIREFOX) {
    api.webRequest.onAuthRequired.addListener((d) => answerAuth(d), { urls: ['<all_urls>'] }, ['blocking']);
  } else {
    api.webRequest.onAuthRequired.addListener((d, cb) => { answerAuth(d).then(cb, () => cb({ cancel: true })); }, { urls: ['<all_urls>'] }, ['asyncBlocking']);
  }
  const forget = (d) => authTries.delete(d.requestId);
  api.webRequest.onCompleted.addListener(forget, { urls: ['<all_urls>'] });
  api.webRequest.onErrorOccurred.addListener(forget, { urls: ['<all_urls>'] });
} catch (e) {
  console.warn('OpsVPN: proxy auth listener unavailable', e?.message);
}

let rejectionHandling = null;
function credentialsRejected() {
  rejectionHandling = rejectionHandling || (async () => {
    try {
      await authed('/auth/me'); // refreshes the VPN password if it changed
    } catch { /* authed() signs out on a definite 401 */ }
    setTimeout(() => { rejectionHandling = null; }, 30_000);
  })();
}

// ------------------------------------------------------------- health
let proxyErrors = [];
function noteProxyError() {
  const now = Date.now();
  proxyErrors = proxyErrors.filter((t) => now - t < 30_000).concat(now);
  if (proxyErrors.length >= 3) checkHealth();
}

/** Fetches a 204 page through the proxy: proves the tunnel works end to end. */
async function probe(timeout = 10000) {
  for (const url of OPSVPN.PROBE_URLS) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeout);
    try {
      const r = await fetch(`${url}?t=${Date.now()}`, { cache: 'no-store', credentials: 'omit', signal: ctrl.signal });
      if (r.status === 204 || r.ok) return true;
    } catch { /* try the next one */ } finally {
      clearTimeout(t);
    }
  }
  return false;
}

let healthRunning = false;
async function checkHealth() {
  if (healthRunning) return;
  healthRunning = true;
  try {
    const s = await getState();
    if (!s.connected) return;
    const ok = await probe();
    const now = await getState();
    if (!now.connected) return;
    if (ok !== now.healthy) {
      await patchState({ healthy: ok, lastError: ok ? null : { key: 'err_proxy_unreachable', args: [] } });
      if (!ok) notify('alert_disconnected', 'alert_disconnected_body');
      updateBadge(await getState());
    }
  } finally {
    healthRunning = false;
    proxyErrors = [];
  }
}

// ------------------------------------------------------------- notifications
async function strings() {
  const s = await getState();
  const lang = resolveLang(s.settings.lang);
  const load = async (l) => (await fetch(api.runtime.getURL(`i18n/${l}.json`))).json();
  try { return { ...(await load('en')), ...(await load(lang)) }; } catch { return {}; }
}
function resolveLang(pref) {
  const codes = OPSVPN.LANGUAGES.map(([c]) => c);
  if (pref && pref !== 'system' && codes.includes(pref)) return pref;
  const ui = (api.i18n?.getUILanguage?.() || navigator.language || 'en').toLowerCase();
  const base = ui.split(/[-_]/)[0];
  return codes.includes(base) ? base : base === 'in' ? 'id' : 'en';
}
async function notify(titleKey, bodyKey) {
  const s = await getState();
  if (!s.settings.disconnectAlert || !api.notifications) return;
  const t = await strings();
  try {
    await api.notifications.create('opsvpn-alert', {
      type: 'basic',
      iconUrl: api.runtime.getURL('icons/icon-128.png'),
      title: t[titleKey] || 'OpsVPN',
      message: t[bodyKey] || '',
    });
  } catch { /* notifications blocked */ }
}

function updateBadge(s) {
  const on = s.connected;
  api.action.setBadgeText({ text: on ? (s.healthy ? 'ON' : '!') : '' });
  if (on) api.action.setBadgeBackgroundColor({ color: s.healthy ? '#0D9488' : '#F59E0B' });
}

// --------------------------------------------------------------- latency
async function pingOne(srv) {
  const url = `https://${srv.domain}:${srv.proxyPort}/servers.json`;
  const once = async () => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 4000);
    const t0 = performance.now();
    try {
      await fetch(url, { method: 'GET', cache: 'no-store', credentials: 'omit', signal: ctrl.signal, redirect: 'error' });
      return performance.now() - t0;
    } finally {
      clearTimeout(t);
    }
  };
  try {
    await once(); // TCP + TLS handshake
    return Math.max(1, Math.round(await once())); // request on the warm connection ≈ round trip
  } catch {
    return null;
  }
}

async function pingAll(force = false) {
  const s = await getState();
  if (!force && Date.now() - s.pingedAt < 5 * 60_000 && Object.keys(s.pings).length) return s.pings;
  const results = await Promise.all(s.servers.map(async (srv) => [srv.id, await pingOne(srv)]));
  const pings = Object.fromEntries(results.filter(([, ms]) => ms != null));
  await patchState({ pings, pingedAt: Date.now() });
  return pings;
}

function pickServer(s) {
  if (s.selectedId !== 'auto') {
    const exact = s.servers.find((x) => x.id === s.selectedId);
    if (exact) return exact;
  }
  const score = (x) => (s.pings[x.id] ?? 5000) + (x.load ?? 50) * 3;
  return [...s.servers].sort((a, b) => score(a) - score(b))[0];
}

// ------------------------------------------------------------- actions
async function signInWith(username, password, provider) {
  let auth;
  try {
    auth = await http(nodeApi('/auth/login'), { method: 'POST', body: await loginBody(username, password) });
  } catch (e) {
    if (!e.deviceRemoved) throw e;
    // This browser was removed from the account earlier; signing in by hand starts it afresh.
    await resetDeviceId();
    auth = await http(nodeApi('/auth/login'), { method: 'POST', body: await loginBody(username, password) });
  }
  await saveSession(auth, provider);
  try { await refreshServers(); } catch { /* keep the cached list */ }
  try { await refreshAccount(); } catch { /* shown later */ }
  return publicState();
}

async function signOut(reasonKey) {
  const s = await getState();
  const wasConnected = s.connected;
  await Vault.clear();
  await patchState({ ...DEFAULT_STATE, servers: s.servers, favorites: s.favorites, config: s.config, configAt: s.configAt, lastError: reasonKey ? { key: reasonKey, args: [] } : null });
  await applyProxy();
  if (wasConnected && reasonKey) notify('alert_disconnected', reasonKey);
}

async function publicState() {
  const s = await getState();
  const secrets = await Vault.get();
  const { config, configAt, lastSync, ...rest } = s;
  return {
    ...rest,
    signedIn: !!(s.username && secrets.vpnPassword),
    config: config || null,
    version: VERSION,
    firefox: IS_FIREFOX,
  };
}

async function webAuth(url) {
  if (!api.identity?.launchWebAuthFlow) throw new OpsError('err_google_unavailable');
  try {
    return await api.identity.launchWebAuthFlow({ url, interactive: true });
  } catch {
    throw new OpsError('err_signin_cancelled');
  }
}
const randomToken = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)))).replace(/[+/=]/g, (c) => ({ '+': '-', '/': '_', '=': '' })[c]);

const actions = {
  async state() {
    const s = await getState();
    if (s.connected && !s.healthy) checkHealth(); // re-test as soon as the user looks
    return publicState();
  },

  async config() {
    await panelConfig(true);
    return publicState();
  },

  async signIn({ username, password }) {
    username = String(username || '').trim();
    password = String(password || '');
    if (!username || !password || username.length > 64 || password.length > 128) throw new OpsError('err_wrong_credentials');
    return signInWith(username, password, 'password');
  },

  async devices() {
    const r = await authed('/devices');
    const list = Array.isArray(r?.devices) ? r.devices : [];
    const iso = (v) => (typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v)) ? v : '');
    return list.slice(0, 100).filter((d) => d && typeof d.deviceId === 'string' && /^[A-Za-z0-9._-]{1,64}$/.test(d.deviceId)).map((d) => ({
      deviceId: d.deviceId,
      name: Validate.text(typeof d.name === 'string' ? d.name : '', 60),
      platform: typeof d.platform === 'string' && /^[a-z]{1,12}$/.test(d.platform) ? d.platform : '',
      lastSeen: iso(d.lastSeen),
      current: d.current === true,
    }));
  },

  async removeDevice({ deviceId: id }) {
    if (typeof id !== 'string' || !/^[A-Za-z0-9._-]{8,64}$/.test(id)) throw new OpsError('err_generic');
    await authed(`/devices/${encodeURIComponent(id)}`, { method: 'DELETE' });
    return actions.devices();
  },

  async signUp({ username, password }) {
    username = String(username || '').trim();
    password = String(password || '');
    if (!Validate.isUsername(username)) throw new OpsError('username_hint');
    if (password.length < 8 || password.length > 128) throw new OpsError('password_min');
    const created = await http(panelApi('/signup'), { method: 'POST', body: { username, password } });
    return signInWith(created.username, created.password, 'password');
  },

  async google() {
    const cfg = await panelConfig(true);
    if (!cfg.google?.enabled || !cfg.google.clientId) throw new OpsError('err_google_unavailable');
    const nonce = randomToken();
    const q = new URLSearchParams({
      client_id: cfg.google.clientId,
      redirect_uri: api.identity.getRedirectURL(),
      response_type: 'id_token',
      scope: 'openid email',
      nonce,
      prompt: 'select_account',
    });
    const back = new URL(await webAuth(`https://accounts.google.com/o/oauth2/v2/auth?${q}`));
    const idToken = new URLSearchParams(back.hash.slice(1)).get('id_token');
    if (!idToken) throw new OpsError('err_signin_cancelled');
    try {
      const payload = JSON.parse(atob(idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      if (payload.nonce !== nonce) throw new Error('nonce');
    } catch {
      throw new OpsError('err_generic');
    }
    const creds = await http(panelApi('/auth/google'), { method: 'POST', body: { idToken } });
    return signInWith(creds.username, creds.password, 'google');
  },

  async apple() {
    const cfg = await panelConfig(true);
    if (!cfg.apple?.enabled) throw new OpsError('err_apple_unavailable');
    const ret = api.identity.getRedirectURL();
    const back = new URL(await webAuth(`${panelApi('/auth/apple/start')}?return=${encodeURIComponent(ret)}`));
    const code = back.searchParams.get('code');
    if (!code) throw new OpsError(back.searchParams.get('error') === 'cancelled' ? 'err_signin_cancelled' : 'err_apple_failed');
    const creds = await http(panelApi('/auth/exchange'), { method: 'POST', body: { code } });
    return signInWith(creds.username, creds.password, 'apple');
  },

  async signOut() {
    await signOut(null);
    return publicState();
  },

  async deleteAccount() {
    const s = await getState();
    const secrets = await Vault.get();
    if (!secrets.vpnPassword) throw new OpsError('err_not_signed_in');
    await http(panelApi('/account/delete'), { method: 'POST', body: { username: s.username, password: secrets.vpnPassword } });
    await signOut(null);
    return publicState();
  },

  async connect({ selectedId } = {}) {
    const secrets = await Vault.get();
    let s = await getState();
    if (!s.username || !secrets.vpnPassword) throw new OpsError('err_not_signed_in');
    if (selectedId && (selectedId === 'auto' || s.servers.some((x) => x.id === selectedId))) s = await patchState({ selectedId });
    if (s.selectedId === 'auto') await pingAll();
    const current = pickServer(await getState());
    await patchState({ current, connected: true, connectedAt: Date.now(), healthy: true, lastError: null });
    await applyProxy();
    if (!(await probe(12000))) {
      const rejected = rejectionHandling != null;
      await patchState({ connected: false, current: null, connectedAt: 0 });
      await applyProxy();
      throw new OpsError(rejected ? 'err_proxy_auth' : 'err_proxy_unreachable');
    }
    return publicState();
  },

  async disconnect() {
    await patchState({ connected: false, current: null, connectedAt: 0, healthy: true, lastError: null });
    await applyProxy();
    return publicState();
  },

  async select({ selectedId }) {
    const s = await getState();
    if (selectedId !== 'auto' && !s.servers.some((x) => x.id === selectedId)) throw new OpsError('err_generic');
    await patchState({ selectedId });
    if (s.connected) return actions.connect({ selectedId });
    return publicState();
  },

  async favorite({ id }) {
    const s = await getState();
    if (!Validate.isId(id)) throw new OpsError('err_generic');
    const favorites = s.favorites.includes(id) ? s.favorites.filter((f) => f !== id) : [...s.favorites, id].slice(-200);
    await patchState({ favorites });
    return publicState();
  },

  async settings(patch = {}) {
    const next = {};
    for (const k of ['killSwitch', 'webrtc', 'dnsProtect', 'bypassLan', 'connectOnStart', 'disconnectAlert']) {
      if (k in patch) next[k] = !!patch[k];
    }
    if ('bypassSites' in patch) next.bypassSites = Validate.bypassList(patch.bypassSites);
    if ('theme' in patch && ['light', 'dark', 'system'].includes(patch.theme)) next.theme = patch.theme;
    if ('lang' in patch && (patch.lang === 'system' || OPSVPN.LANGUAGES.some(([c]) => c === patch.lang))) next.lang = patch.lang;
    await patchState({ settings: next });
    await applyProxy();
    return publicState();
  },

  async resetVpn() {
    const { theme, lang } = (await getState()).settings;
    await patchState({ settings: { ...DEFAULT_SETTINGS, theme, lang } });
    await applyProxy();
    return publicState();
  },

  async refresh() {
    await Promise.allSettled([refreshServers(), refreshAccount()]);
    await pingAll(true);
    return publicState();
  },

  async ping({ force } = {}) {
    await pingAll(!!force);
    return publicState();
  },

  async account() {
    try { await refreshAccount(); } catch (e) { if (!(e instanceof OpsError) || e.key === 'err_proxy_auth') throw e; }
    return publicState();
  },
};

api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Only this extension's own pages (the popup) may drive it.
  const own = sender?.id === api.runtime.id && typeof sender.url === 'string' && sender.url.startsWith(api.runtime.getURL(''));
  const fn = own && msg && typeof msg.type === 'string' && Object.hasOwn(actions, msg.type) ? actions[msg.type] : null;
  if (!fn) return false;
  fn(msg.payload && typeof msg.payload === 'object' ? msg.payload : {}).then(
    (data) => sendResponse({ ok: true, data }),
    (e) => {
      if (!(e instanceof OpsError)) console.warn('OpsVPN:', e?.message || e);
      sendResponse({ ok: false, error: toWire(e) });
    },
  );
  return true; // async response
});

// ------------------------------------------------------------ lifecycle
api.alarms.create('opsvpn-refresh', { periodInMinutes: OPSVPN.REFRESH_MINUTES });
api.alarms.create('opsvpn-health', { periodInMinutes: 1 });
api.alarms.onAlarm.addListener(async (a) => {
  const s = await getState();
  if (!s.username) return;
  if (a.name === 'opsvpn-refresh') refreshServers().catch(() => {});
  if (a.name === 'opsvpn-health' && s.connected) checkHealth();
});

api.runtime.onStartup.addListener(async () => {
  const s = await getState();
  const secrets = await Vault.get();
  if (s.settings.connectOnStart && s.username && secrets.vpnPassword && !s.connected) {
    try { await actions.connect({}); } catch { await applyProxy(); }
  } else {
    await applyProxy();
  }
});
api.runtime.onInstalled.addListener(() => applyProxy());
applyProxy();
