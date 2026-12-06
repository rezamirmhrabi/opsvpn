import Fastify from 'fastify';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import https from 'node:https';
import net from 'node:net';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import { Pool } from 'pg';

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.AGENT_PORT || 9443);
const HOST = process.env.AGENT_HOST || '0.0.0.0';
const AGENT_SECRET = process.env.AGENT_SECRET || '';
const DOMAIN = process.env.DOMAIN || 'opsvpn.tech';
const ENABLE_HTTPS_PROXY = process.env.ENABLE_HTTPS_PROXY !== '0';
const PROXY_PORT = Number(process.env.PROXY_PORT || 9444);
const SERVERS_JSON_PATH = process.env.SERVERS_JSON_PATH || '/etc/opsvpn/servers.json';
const TLS_CERT_PATH = process.env.TLS_CERT_PATH || `/etc/letsencrypt/live/${DOMAIN}/fullchain.pem`;
const TLS_KEY_PATH = process.env.TLS_KEY_PATH || `/etc/letsencrypt/live/${DOMAIN}/privkey.pem`;
const WG_IF = process.env.WG_INTERFACE || 'wg0';
const WG_CONF = process.env.WG_CONF_PATH || '/etc/wireguard/wg0.conf';
const WG_PUB_PATH = process.env.WG_PUB_PATH || '/etc/wireguard/server.pub';
const WG_PORT = Number(process.env.WG_PORT || 51820);
const WG_PREFIX = process.env.WG_PREFIX || '10.40';
const DNS_IP = process.env.DNS_IP || '10.99.0.1';
const OVPN_CLIENTS_DIR = process.env.OVPN_CLIENTS_DIR || '/root/opsvpn/clients';
const RADIUS_PG_URL =
  process.env.RADIUS_DATABASE_URL ||
  'postgresql://radius:changeme@127.0.0.1:5432/radius';

if (!AGENT_SECRET || AGENT_SECRET.length < 16) {
  console.error('FATAL: AGENT_SECRET must be set (>= 16 chars)');
  process.exit(1);
}

const pool = new Pool({ connectionString: RADIUS_PG_URL });

/** Simple in-process mutex so concurrent peer allocations cannot pick the same IP. */
class Mutex {
  private chain: Promise<void> = Promise.resolve();
  run<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.chain.then(fn, fn);
    this.chain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }
}

const wgMutex = new Mutex();

function timingSafeMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function sanitizePeerLabel(username: string, deviceId: string): string {
  const cleanUser = username.replace(/[^A-Za-z0-9_-]/g, '');
  const cleanDev = deviceId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24);
  return `${cleanUser}-${cleanDev}`;
}

function isValidWgKey(key: string): boolean {
  return /^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/.test(key.trim());
}

async function allocateNextIp(confContent: string): Promise<string> {
  const used = new Set<string>();
  const matches = confContent.matchAll(/AllowedIPs\s*=\s*(\d+\.\d+\.\d+\.\d+)\/32/g);
  for (const m of matches) {
    used.add(m[1]);
  }
  for (let i = 2; i <= 65533; i++) {
    if (i % 256 === 0 || i % 256 === 255) continue;
    const candidate = `${WG_PREFIX}.${Math.floor(i / 256)}.${i % 256}`;
    if (!used.has(candidate)) {
      return candidate;
    }
  }
  throw new Error('WireGuard IP pool exhausted');
}

async function reloadWireGuard(): Promise<void> {
  const { stdout: stripped } = await execFileAsync('wg-quick', ['strip', WG_IF]);
  const tmpFile = `/run/opsvpn-wg-strip-${Date.now()}.conf`;
  await fs.writeFile(tmpFile, stripped, { mode: 0o600 });
  try {
    await execFileAsync('wg', ['syncconf', WG_IF, tmpFile]);
  } finally {
    await fs.rm(tmpFile, { force: true });
  }
}

function removePeerBlock(conf: string, labelOrPubKey: string): string {
  const lines = conf.split('\n');
  const out: string[] = [];
  let skip = false;
  for (const line of lines) {
    if (line.trim() === `# client: ${labelOrPubKey}`) {
      skip = true;
      continue;
    }
    if (skip && line.trim() === `# end: ${labelOrPubKey}`) {
      skip = false;
      continue;
    }
    if (!skip) out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n');
}

const app = Fastify({ logger: true });

app.addHook('onRequest', async (req, reply) => {
  const secret = req.headers['x-opsvpn-agent-secret'];
  if (typeof secret !== 'string' || !timingSafeMatch(secret, AGENT_SECRET)) {
    return reply.code(401).send({ error: 'Unauthorized agent request' });
  }
});

app.get('/agent/v1/health', async () => {
  let wgPeers = 0;
  try {
    const { stdout } = await execFileAsync('wg', ['show', WG_IF, 'peers']);
    wgPeers = stdout.trim() ? stdout.trim().split('\n').length : 0;
  } catch {
    wgPeers = 0;
  }

  let radiusOnline = 0;
  try {
    const res = await pool.query(
      'SELECT COUNT(*)::int AS cnt FROM radacct WHERE acctstoptime IS NULL',
    );
    radiusOnline = res.rows[0]?.cnt ?? 0;
  } catch {
    radiusOnline = 0;
  }

  const loadAvg = os.loadavg()[0];
  return {
    status: 'ok',
    domain: DOMAIN,
    wgPeers,
    radiusOnline,
    load1m: Number(loadAvg.toFixed(2)),
  };
});

async function registerWgPeerInternal(
  username: string,
  deviceId: string,
  publicKey: string,
  maxDevices?: number,
) {
  const cleanUser = username.replace(/[^A-Za-z0-9_-]/g, '');
  const label = sanitizePeerLabel(username, deviceId);

  return wgMutex.run(async () => {
    const serverPublicKey = (await fs.readFile(WG_PUB_PATH, 'utf8')).trim();
    let conf = await fs.readFile(WG_CONF, 'utf8');

    // Enforce maxDevices if requested (count existing peers belonging to this user excluding current label)
    if (typeof maxDevices === 'number' && maxDevices > 0) {
      const prefix = `# client: ${cleanUser}-`;
      const existingLabels = new Set<string>();
      for (const line of conf.split('\n')) {
        const trimmed = line.trim();
        if (trimmed.startsWith(prefix)) {
          const peerLabel = trimmed.slice('# client: '.length);
          if (peerLabel !== label) existingLabels.add(peerLabel);
        }
      }
      if (existingLabels.size >= maxDevices) {
        throw new Error(`DEVICE_LIMIT:${maxDevices}`);
      }
    }

    conf = removePeerBlock(conf, label);

    const assignedIp = await allocateNextIp(conf);
    const { stdout: pskOut } = await execFileAsync('wg', ['genpsk']);
    const presharedKey = pskOut.trim();

    const block = [
      '',
      `# client: ${label}`,
      '[Peer]',
      `PublicKey = ${publicKey.trim()}`,
      `PresharedKey = ${presharedKey}`,
      `AllowedIPs = ${assignedIp}/32`,
      `# end: ${label}`,
      '',
    ].join('\n');

    await fs.writeFile(WG_CONF, conf.trimEnd() + '\n' + block, { mode: 0o600 });
    await reloadWireGuard();

    return {
      label,
      assignedIp: `${assignedIp}/32`,
      serverPublicKey,
      presharedKey,
      endpoint: `${DOMAIN}:${WG_PORT}`,
      dns: DNS_IP,
      allowedIps: ['0.0.0.0/0'],
      mtu: 1420,
      persistentKeepalive: 25,
    };
  });
}

async function removeWgPeerInternal(username: string, deviceId: string) {
  const label = sanitizePeerLabel(username, deviceId);
  return wgMutex.run(async () => {
    const conf = await fs.readFile(WG_CONF, 'utf8');
    const updated = removePeerBlock(conf, label);
    await fs.writeFile(WG_CONF, updated, { mode: 0o600 });
    await reloadWireGuard();
    return { removed: true, label };
  });
}

app.post<{
  Body: { username: string; deviceId: string; publicKey: string };
}>('/agent/v1/wireguard/peers', async (req, reply) => {
  const { username, deviceId, publicKey } = req.body || {};
  if (!username || !deviceId || !publicKey || !isValidWgKey(publicKey)) {
    return reply.code(400).send({ error: 'Invalid username, deviceId, or WireGuard publicKey' });
  }
  return registerWgPeerInternal(username, deviceId, publicKey);
});

app.delete<{
  Params: { username: string; deviceId: string };
}>('/agent/v1/wireguard/peers/:username/:deviceId', async (req) => {
  return removeWgPeerInternal(req.params.username, req.params.deviceId);
});

app.get<{
  Params: { transport: string };
}>('/agent/v1/openvpn/profile/:transport', async (req, reply) => {
  const transport = req.params.transport === 'tcp' ? 'tcp' : 'udp';
  const filePath = `${OVPN_CLIENTS_DIR}/opsvpn-${DOMAIN}-${transport}.ovpn`;
  try {
    const ovpnProfile = await fs.readFile(filePath, 'utf8');
    return {
      transport,
      port: transport === 'tcp' ? 8443 : 1194,
      dns: DNS_IP,
      ovpnProfile,
    };
  } catch {
    return reply.code(404).send({ error: `OpenVPN ${transport} profile not found at ${filePath}` });
  }
});

app.post<{
  Body: { username: string; password: string; maxDevices?: number };
}>('/agent/v1/radius/users', async (req, reply) => {
  const { username, password, maxDevices = 5 } = req.body || {};
  if (!username || !password) {
    return reply.code(400).send({ error: 'username and password are required' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM radcheck WHERE username = $1', [username]);
    await client.query(
      'INSERT INTO radcheck(username, attribute, op, value) VALUES ($1, $2, $3, $4), ($1, $5, $3, $6)',
      [username, 'Cleartext-Password', ':=', password, 'Simultaneous-Use', String(maxDevices)],
    );
    await client.query('COMMIT');
    return { synced: true, username, maxDevices };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
});

app.delete<{
  Params: { username: string };
}>('/agent/v1/radius/users/:username', async (req) => {
  await pool.query('DELETE FROM radcheck WHERE username = $1', [req.params.username]);
  await pool.query('DELETE FROM radreply WHERE username = $1', [req.params.username]);
  return { deleted: true, username: req.params.username };
});

async function verifyRadiusUser(
  username: string,
  password: string,
): Promise<{ valid: boolean; maxDevices: number }> {
  const res = await pool.query<{ attribute: string; value: string }>(
    `SELECT attribute, value FROM radcheck
     WHERE username = $1 AND attribute IN ('Cleartext-Password', 'Simultaneous-Use')`,
    [username],
  );
  const passRow = res.rows.find((r) => r.attribute === 'Cleartext-Password');
  if (!passRow || !timingSafeMatch(password, passRow.value)) {
    return { valid: false, maxDevices: 5 };
  }
  const maxRow = res.rows.find((r) => r.attribute === 'Simultaneous-Use');
  const maxDevices = maxRow ? Math.max(1, Number(maxRow.value) || 5) : 5;
  return { valid: true, maxDevices };
}

app.post<{
  Body: { username: string; password: string };
}>('/agent/v1/radius/verify', async (req, reply) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return reply.code(400).send({ error: 'username and password are required' });
  }
  const result = await verifyRadiusUser(username, password);
  return result;
});

function isPrivateOrLoopbackHost(host: string): boolean {
  const lower = host.toLowerCase();
  if (lower === 'localhost' || lower === '::1' || lower.endsWith('.local')) return true;
  if (/^127\./.test(lower) || /^10\./.test(lower) || /^192\.168\./.test(lower)) return true;
  if (/^169\.254\./.test(lower) || /^0\./.test(lower)) return true;
  const m172 = /^172\.(\d+)\./.exec(lower);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
  return false;
}

function b64UrlEncode(buf: Buffer | string): string {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function b64UrlDecode(str: string): Buffer {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  return Buffer.from(str.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
}

function signClientJwt(payload: { sub: string; username: string; maxDevices: number }, ttlSec = 43200): string {
  const header = b64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64UrlEncode(
    JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSec }),
  );
  const sig = b64UrlEncode(
    crypto.createHmac('sha256', AGENT_SECRET).update(`${header}.${body}`).digest(),
  );
  return `${header}.${body}.${sig}`;
}

function verifyClientJwt(token: string): { sub: string; username: string; maxDevices: number } | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const expected = b64UrlEncode(
    crypto.createHmac('sha256', AGENT_SECRET).update(`${parts[0]}.${parts[1]}`).digest(),
  );
  if (!timingSafeMatch(parts[2], expected)) return null;
  try {
    const data = JSON.parse(b64UrlDecode(parts[1]).toString('utf8'));
    if (!data.exp || data.exp < Math.floor(Date.now() / 1000)) return null;
    return data;
  } catch {
    return null;
  }
}

async function getPublicServersList() {
  const loadAvg = Math.min(100, Math.round(os.loadavg()[0] * 10 + 10));
  let serversPayload: unknown = [
    {
      id: 'de1',
      name: 'Germany - Frankfurt',
      countryCode: 'DE',
      city: 'Frankfurt',
      domain: DOMAIN,
      publicIp: DOMAIN,
      proxyPort: PROXY_PORT,
      protocols: ['wireguard', 'ikev2', 'openvpn', 'openconnect'],
      dns: DNS_IP,
      load: loadAvg,
      endpoints: {
        wireguard: { port: WG_PORT },
        ikev2: { remoteId: DOMAIN, ports: [500, 4500] },
        openvpn: { udpPort: 1194, tcpPort: 8443 },
        openconnect: { port: 443 },
      },
    },
  ];
  try {
    if (fsSync.existsSync(SERVERS_JSON_PATH)) {
      serversPayload = JSON.parse(await fs.readFile(SERVERS_JSON_PATH, 'utf8'));
    }
  } catch {
    // Keep default Germany server payload if custom JSON fails to parse
  }
  return serversPayload;
}

async function readJsonBody<T>(req: import('node:http').IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? (JSON.parse(raw) as T) : ({} as T);
}

function sendJson(res: import('node:http').ServerResponse, status: number, payload: unknown) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  });
  res.end(JSON.stringify(payload));
}

async function handlePublicClientApi(
  req: import('node:http').IncomingMessage,
  res: import('node:http').ServerResponse,
): Promise<boolean> {
  const parsed = new URL(req.url || '/', `https://${DOMAIN}:${PROXY_PORT}`);
  const path = parsed.pathname;

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    });
    res.end();
    return true;
  }

  if (req.method === 'GET' && path === '/servers.json') {
    const auth = req.headers.authorization;
    if (!auth || !auth.startsWith('Basic ')) {
      res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="OpsVPN"' });
      res.end('Unauthorized');
      return true;
    }
    const decoded = Buffer.from(auth.slice(6), 'base64').toString('utf8');
    const sep = decoded.indexOf(':');
    const username = sep >= 0 ? decoded.slice(0, sep) : '';
    const password = sep >= 0 ? decoded.slice(sep + 1) : '';
    const verified = await verifyRadiusUser(username, password).catch(() => ({ valid: false }));
    if (!verified.valid) {
      res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="OpsVPN"' });
      res.end('Unauthorized');
      return true;
    }
    sendJson(res, 200, await getPublicServersList());
    return true;
  }

  if (!path.startsWith('/api/v1/')) return false;

  if (req.method === 'POST' && path === '/api/v1/auth/login') {
    const body = await readJsonBody<{ username?: string; password?: string }>(req);
    const username = (body.username || '').trim();
    const password = body.password || '';
    const verified = await verifyRadiusUser(username, password).catch(() => ({
      valid: false,
      maxDevices: 5,
    }));
    if (!verified.valid) {
      sendJson(res, 401, { message: 'Invalid credentials' });
      return true;
    }
    const ttl30Days = 30 * 24 * 3600;
    const expiresAt = new Date(Date.now() + ttl30Days * 1000).toISOString();
    const userPayload = { sub: username, username, maxDevices: verified.maxDevices };
    sendJson(res, 200, {
      accessToken: signClientJwt(userPayload, ttl30Days),
      refreshToken: signClientJwt(userPayload, ttl30Days),
      expiresAt,
      user: {
        id: username,
        username,
        maxDevices: verified.maxDevices,
        vpnPassword: password,
      },
    });
    return true;
  }

  if (req.method === 'POST' && path === '/api/v1/auth/refresh') {
    const body = await readJsonBody<{ refreshToken?: string }>(req);
    const decoded = body.refreshToken ? verifyClientJwt(body.refreshToken) : null;
    if (!decoded) {
      sendJson(res, 401, { message: 'Invalid or expired refresh token' });
      return true;
    }
    // Re-check radcheck so deleted/suspended users cannot extend their 30-day session
    const radRes = await pool.query<{ attribute: string; value: string }>(
      `SELECT attribute, value FROM radcheck
       WHERE username = $1 AND attribute IN ('Cleartext-Password', 'Simultaneous-Use')`,
      [decoded.username],
    );
    const passRow = radRes.rows.find((r) => r.attribute === 'Cleartext-Password');
    if (!passRow) {
      sendJson(res, 401, { message: 'User revoked or no longer active' });
      return true;
    }
    const maxRow = radRes.rows.find((r) => r.attribute === 'Simultaneous-Use');
    const maxDevices = maxRow ? Math.max(1, Number(maxRow.value) || 5) : 5;
    const ttl30Days = 30 * 24 * 3600;
    const expiresAt = new Date(Date.now() + ttl30Days * 1000).toISOString();
    const userPayload = { sub: decoded.username, username: decoded.username, maxDevices };
    sendJson(res, 200, {
      accessToken: signClientJwt(userPayload, ttl30Days),
      refreshToken: signClientJwt(userPayload, ttl30Days),
      expiresAt,
      user: {
        id: decoded.username,
        username: decoded.username,
        maxDevices,
        vpnPassword: passRow.value,
      },
    });
    return true;
  }

  // All remaining /api/v1/* endpoints require Bearer JWT
  const bearer = req.headers.authorization;
  const user =
    bearer && bearer.startsWith('Bearer ') ? verifyClientJwt(bearer.slice(7)) : null;
  if (!user) {
    sendJson(res, 401, { message: 'Unauthorized' });
    return true;
  }

  if (req.method === 'GET' && path === '/api/v1/auth/me') {
    sendJson(res, 200, {
      id: user.username,
      username: user.username,
      maxDevices: user.maxDevices,
    });
    return true;
  }

  if (req.method === 'GET' && path === '/api/v1/servers') {
    sendJson(res, 200, await getPublicServersList());
    return true;
  }

  if (req.method === 'POST' && path === '/api/v1/devices/wireguard/register') {
    const body = await readJsonBody<{ deviceId?: string; publicKey?: string }>(req);
    if (!body.deviceId || !body.publicKey || !isValidWgKey(body.publicKey)) {
      sendJson(res, 400, { message: 'Invalid deviceId or WireGuard publicKey' });
      return true;
    }
    try {
      const peer = await registerWgPeerInternal(
        user.username,
        body.deviceId,
        body.publicKey,
        user.maxDevices,
      );
      sendJson(res, 200, peer);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'WireGuard registration failed';
      sendJson(res, msg.startsWith('DEVICE_LIMIT:') ? 403 : 500, { message: msg });
    }
    return true;
  }

  const delMatch = /^\/api\/v1\/devices\/wireguard\/[^/]+\/([^/]+)$/.exec(path);
  if (req.method === 'DELETE' && delMatch) {
    sendJson(
      res,
      200,
      await removeWgPeerInternal(user.username, decodeURIComponent(delMatch[1])),
    );
    return true;
  }

  const ikev2Match = /^\/api\/v1\/servers\/([^/]+)\/profiles\/ikev2$/.exec(path);
  if (req.method === 'GET' && ikev2Match) {
    sendJson(res, 200, {
      serverId: ikev2Match[1],
      serverAddress: DOMAIN,
      remoteId: DOMAIN,
      authMethod: 'EAP-MSCHAPv2',
      dns: DNS_IP,
    });
    return true;
  }

  const ovpnMatch = /^\/api\/v1\/servers\/([^/]+)\/profiles\/openvpn$/.exec(path);
  if (req.method === 'GET' && ovpnMatch) {
    const transport = parsed.searchParams.get('transport') === 'tcp' ? 'tcp' : 'udp';
    const filePath = `${OVPN_CLIENTS_DIR}/opsvpn-${DOMAIN}-${transport}.ovpn`;
    try {
      const ovpnProfile = await fs.readFile(filePath, 'utf8');
      sendJson(res, 200, {
        transport,
        port: transport === 'tcp' ? 8443 : 1194,
        dns: DNS_IP,
        ovpnProfile,
      });
    } catch {
      sendJson(res, 404, { message: `OpenVPN ${transport} profile not found` });
    }
    return true;
  }

  const ocMatch = /^\/api\/v1\/servers\/([^/]+)\/profiles\/openconnect$/.exec(path);
  if (req.method === 'GET' && ocMatch) {
    sendJson(res, 200, {
      serverId: ocMatch[1],
      serverUrl: `https://${DOMAIN}:443`,
      port: 443,
      protocol: 'anyconnect',
      dns: DNS_IP,
    });
    return true;
  }

  sendJson(res, 404, { message: 'Not found' });
  return true;
}

function startHttpsConnectProxy() {
  if (!ENABLE_HTTPS_PROXY) return;
  if (!fsSync.existsSync(TLS_CERT_PATH) || !fsSync.existsSync(TLS_KEY_PATH)) {
    app.log.warn(`HTTPS Proxy skipped: TLS files not found at ${TLS_CERT_PATH}`);
    return;
  }

  const proxyServer = https.createServer(
    {
      cert: fsSync.readFileSync(TLS_CERT_PATH),
      key: fsSync.readFileSync(TLS_KEY_PATH),
    },
    async (req, res) => {
      try {
        const handled = await handlePublicClientApi(req, res);
        if (handled) return;
      } catch (err) {
        sendJson(res, 500, {
          message: err instanceof Error ? err.message : 'Internal server error',
        });
        return;
      }

      res.writeHead(405, { 'Content-Type': 'text/plain' });
      res.end('OpsVPN HTTPS API & Browser Proxy');
    },
  );

  proxyServer.on('connect', async (req, clientSocket, head) => {
    const auth = req.headers['proxy-authorization'];
    if (!auth || !auth.startsWith('Basic ')) {
      clientSocket.write(
        'HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="OpsVPN"\r\n\r\n',
      );
      clientSocket.destroy();
      return;
    }

    const decoded = Buffer.from(auth.slice(6), 'base64').toString('utf8');
    const sep = decoded.indexOf(':');
    const username = sep >= 0 ? decoded.slice(0, sep) : '';
    const password = sep >= 0 ? decoded.slice(sep + 1) : '';

    const verified = await verifyRadiusUser(username, password).catch(() => ({ valid: false }));
    if (!verified.valid) {
      clientSocket.write(
        'HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="OpsVPN"\r\n\r\n',
      );
      clientSocket.destroy();
      return;
    }

    const target = req.url || '';
    const lastColon = target.lastIndexOf(':');
    const targetHost = (lastColon > 0 ? target.slice(0, lastColon) : target).replace(/^\[|\]$/g, '');
    const targetPort = Number(lastColon > 0 ? target.slice(lastColon + 1) : 443) || 443;

    if (!targetHost || isPrivateOrLoopbackHost(targetHost)) {
      clientSocket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      clientSocket.destroy();
      return;
    }

    const upstream = net.connect(targetPort, targetHost, () => {
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head && head.length > 0) upstream.write(head);
      upstream.pipe(clientSocket);
      clientSocket.pipe(upstream);
    });

    upstream.on('error', () => clientSocket.destroy());
    clientSocket.on('error', () => upstream.destroy());
  });

  proxyServer.listen(PROXY_PORT, '0.0.0.0', () => {
    app.log.info(`OpsVPN Browser HTTPS Proxy listening on :${PROXY_PORT}`);
  });
}

startHttpsConnectProxy();

app.listen({ port: PORT, host: HOST }).catch((err) => {
  app.log.error(err);
  process.exit(1);
});
