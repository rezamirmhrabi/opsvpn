const DEFAULT_STATE = {
  connected: false,
  selectedServerId: 'auto',
  host: '',
  port: OPSVPN_CONFIG.DEFAULT_PROXY_PORT || 9444,
  countryCode: 'DE',
  serverName: 'Germany - Frankfurt',
  username: '',
  password: '',
  bypassLan: true,
  lastServersSyncAt: 0,
  servers: OPSVPN_CONFIG.BUILTIN_SERVERS
};

let runtimeState = { ...DEFAULT_STATE };

function isPrivateHost(hostname) {
  if (!hostname) return true;
  const h = hostname.toLowerCase();
  if (h === 'localhost' || h === '::1' || h.endsWith('.local')) return true;
  if (/^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h)) return true;
  if (/^169\.254\./.test(h) || /^0\./.test(h)) return true;
  const m172 = /^172\.(\d+)\./.exec(h);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
  return false;
}

function encodeBasicAuth(user, pass) {
  const bytes = new TextEncoder().encode(`${user}:${pass}`);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

async function loadState() {
  const saved = await browser.storage.local.get(Object.keys(DEFAULT_STATE));
  runtimeState = {
    ...DEFAULT_STATE,
    ...saved,
    servers:
      Array.isArray(saved.servers) && saved.servers.length > 0
        ? saved.servers
        : OPSVPN_CONFIG.BUILTIN_SERVERS
  };
  updateBadge();
}

function updateBadge() {
  if (runtimeState.connected) {
    browser.action.setBadgeText({ text: 'ON' });
    browser.action.setBadgeBackgroundColor({ color: '#10B981' });
  } else {
    browser.action.setBadgeText({ text: '' });
  }
}

function pickServer(servers, selectedServerId) {
  if (!Array.isArray(servers) || servers.length === 0) {
    return OPSVPN_CONFIG.BUILTIN_SERVERS[0];
  }
  if (selectedServerId && selectedServerId !== 'auto') {
    const exact = servers.find((s) => s.id === selectedServerId);
    if (exact) return exact;
  }
  return [...servers].sort((a, b) => (a.load ?? 50) - (b.load ?? 50))[0];
}

async function fetchServersFromCentralApi(username, password) {
  const apiBase = (OPSVPN_CONFIG.API_BASE_URL || '').replace(/\/+$/, '');
  if (!apiBase) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const loginRes = await fetch(`${apiBase}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
      signal: controller.signal
    });
    if (loginRes.status === 401 || loginRes.status === 403) {
      throw new Error('INVALID_CREDENTIALS');
    }
    if (!loginRes.ok) return null;

    const loginData = await loginRes.json();
    const serversRes = await fetch(`${apiBase}/servers`, {
      headers: { Authorization: `Bearer ${loginData.accessToken}` },
      signal: controller.signal
    });
    if (!serversRes.ok) return null;

    const servers = await serversRes.json();
    return {
      servers: Array.isArray(servers) && servers.length > 0 ? servers : null,
      vpnPassword: loginData.user?.vpnPassword || password
    };
  } catch (err) {
    if (err && err.message === 'INVALID_CREDENTIALS') throw err;
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchServersFromNodeFallback(username, password) {
  const url = OPSVPN_CONFIG.FALLBACK_SERVERS_URL;
  if (!url) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, {
      headers: { Authorization: `Basic ${encodeBasicAuth(username, password)}` },
      signal: controller.signal
    });
    if (res.status === 401 || res.status === 403) {
      throw new Error('INVALID_CREDENTIALS');
    }
    if (!res.ok) return null;
    const servers = await res.json();
    return Array.isArray(servers) && servers.length > 0 ? servers : null;
  } catch (err) {
    if (err && err.message === 'INVALID_CREDENTIALS') throw err;
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function refreshServerList(username, password, throwOnAuthError = false) {
  if (!username || !password) return false;
  try {
    const apiResult = await fetchServersFromCentralApi(username, password);
    if (apiResult) {
      if (apiResult.servers) runtimeState.servers = apiResult.servers;
      runtimeState.password = apiResult.vpnPassword;
      runtimeState.lastServersSyncAt = Date.now();
      await browser.storage.local.set({
        servers: runtimeState.servers,
        password: runtimeState.password,
        lastServersSyncAt: runtimeState.lastServersSyncAt
      });
      return true;
    }

    const nodeServers = await fetchServersFromNodeFallback(username, password);
    if (nodeServers) {
      runtimeState.servers = nodeServers;
      runtimeState.lastServersSyncAt = Date.now();
      await browser.storage.local.set({
        servers: runtimeState.servers,
        lastServersSyncAt: runtimeState.lastServersSyncAt
      });
      return true;
    }
  } catch (err) {
    if (throwOnAuthError && err && err.message === 'INVALID_CREDENTIALS') {
      throw err;
    }
  }
  return false;
}

// Schedule automatic background server-list updates
browser.alarms.create('opsvpn-refresh-servers', {
  periodInMinutes: OPSVPN_CONFIG.AUTO_REFRESH_MINUTES || 15
});

browser.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'opsvpn-refresh-servers') {
    await loadState();
    await refreshServerList(runtimeState.username, runtimeState.password, false);
  }
});

browser.runtime.onStartup.addListener(async () => {
  await loadState();
  await refreshServerList(runtimeState.username, runtimeState.password, false);
});

// Route browser requests over TLS HTTPS Proxy on the resolved OpsVPN VPS
browser.proxy.onRequest.addListener(
  (requestInfo) => {
    if (!runtimeState.connected || !runtimeState.host) {
      return { type: 'direct' };
    }
    try {
      const url = new URL(requestInfo.url);
      if (runtimeState.bypassLan && isPrivateHost(url.hostname)) {
        return { type: 'direct' };
      }
      if (OPSVPN_CONFIG.API_BASE_URL) {
        const apiHost = new URL(OPSVPN_CONFIG.API_BASE_URL).hostname;
        if (url.hostname === apiHost) return { type: 'direct' };
      }
      if (OPSVPN_CONFIG.FALLBACK_SERVERS_URL) {
        const fb = new URL(OPSVPN_CONFIG.FALLBACK_SERVERS_URL);
        if (url.hostname === fb.hostname && url.pathname === fb.pathname) {
          return { type: 'direct' };
        }
      }
    } catch {
      return { type: 'direct' };
    }

    return {
      type: 'https',
      host: runtimeState.host,
      port: Number(runtimeState.port) || OPSVPN_CONFIG.DEFAULT_PROXY_PORT || 9444
    };
  },
  { urls: ['<all_urls>'] }
);

// Automatically supply opsvpn-user credentials when the VPS proxy requests 407 auth
browser.webRequest.onAuthRequired.addListener(
  (details) => {
    if (!details.isProxy || !runtimeState.connected) {
      return {};
    }
    if (
      details.challenger &&
      details.challenger.host === runtimeState.host &&
      runtimeState.username &&
      runtimeState.password
    ) {
      return {
        authCredentials: {
          username: runtimeState.username,
          password: runtimeState.password
        }
      };
    }
    return {};
  },
  { urls: ['<all_urls>'] },
  ['blocking']
);

browser.runtime.onMessage.addListener(async (msg) => {
  if (msg.type === 'GET_STATE') {
    await loadState();
    const staleMs = Date.now() - (runtimeState.lastServersSyncAt || 0);
    if (staleMs > 60_000 && runtimeState.username && runtimeState.password) {
      await refreshServerList(runtimeState.username, runtimeState.password, false);
    }
    return runtimeState;
  }

  if (msg.type === 'CONNECT') {
    const username = (msg.payload.username || '').trim();
    const rawPassword = msg.payload.password || '';
    const selectedServerId = msg.payload.selectedServerId || 'auto';

    runtimeState.username = username;
    runtimeState.password = rawPassword;

    try {
      await refreshServerList(username, rawPassword, true);
    } catch (err) {
      if (err && err.message === 'INVALID_CREDENTIALS') {
        throw new Error('Invalid username or password.');
      }
    }

    const chosen = pickServer(runtimeState.servers, selectedServerId);
    runtimeState = {
      ...runtimeState,
      selectedServerId,
      host: chosen.domain,
      port: Number(chosen.proxyPort) || OPSVPN_CONFIG.DEFAULT_PROXY_PORT || 9444,
      serverName: chosen.name,
      countryCode: chosen.countryCode || 'DE',
      bypassLan: msg.payload.bypassLan !== false,
      connected: true
    };
    await browser.storage.local.set(runtimeState);
    updateBadge();
    return runtimeState;
  }

  if (msg.type === 'DISCONNECT') {
    runtimeState.connected = false;
    await browser.storage.local.set({ connected: false });
    updateBadge();
    return runtimeState;
  }

  return runtimeState;
});

loadState();
