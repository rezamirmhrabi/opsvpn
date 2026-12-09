/**
 * OpsVPN admin panel server.
 *
 * Serves the React UI and a JSON API under /api. Talks to each VPN node's
 * agent admin API (https://<node>:9444/admin/v1, Bearer PANEL_TOKEN).
 *
 *   node dist/server/main.js                 start the panel
 *   node dist/server/main.js create-admin    create/reset an admin (prints password)
 */
import Fastify, { FastifyReply, FastifyRequest } from 'fastify';
import fastifyStatic from '@fastify/static';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { AuditLog, NodeConfig, Store } from './store.js';
import { registerAppAuth } from './appauth.js';
import { registerSite } from './site.js';
import { registerPortal } from './portal.js';
import { registerDownloads } from './downloads.js';
import { registerEmail } from './email.js';
import {
  FailureLimiter,
  Session,
  Sessions,
  hashPassword,
  newTotpSecret,
  randomPassword,
  totpUri,
  verifyPassword,
  verifyPasswordOrDummy,
  verifyTotp,
} from './security.js';

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '127.0.0.1';
const DATA_DIR = process.env.DATA_DIR || '/var/lib/opsvpn-panel';
const COOKIE_SECURE = process.env.COOKIE_SECURE !== '0';
const TRUST_PROXY = process.env.TRUST_PROXY !== '0'; // behind Caddy
const COOKIE = 'opsvpn_session';
const ADMIN_RE = /^[A-Za-z0-9._-]{3,32}$/;
const USER_RE = /^[A-Za-z0-9._@-]{2,64}$/;

const here = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(here, '../web');

const store = new Store(DATA_DIR);
const audit = new AuditLog(DATA_DIR);

// ------------------------------------------------------------------- CLI
if (process.argv[2] === 'create-admin') {
  const username = process.argv[3] || 'admin';
  if (!ADMIN_RE.test(username)) {
    console.error('Username: 3-32 characters (letters, digits, . _ -)');
    process.exit(1);
  }
  const password = process.argv[4] || randomPassword(16);
  const existing = store.findAdmin(username);
  store.upsertAdmin({
    username,
    passwordHash: hashPassword(password),
    totpSecret: null,
    createdAt: existing?.createdAt ?? new Date().toISOString(),
  });
  console.log(`${existing ? 'Password reset (2FA disabled)' : 'Admin created'}: ${username}`);
  console.log(`Password: ${password}`);
  process.exit(0);
}

const sessions = new Sessions();
const loginIpLimiter = new FailureLimiter(10, 15 * 60_000);
const loginUserLimiter = new FailureLimiter(20, 15 * 60_000);

const app = Fastify({
  logger: { level: 'info' },
  trustProxy: TRUST_PROXY ? '127.0.0.1' : false,
  bodyLimit: 256 * 1024,
});

class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

app.setErrorHandler((err: Error & { statusCode?: number }, req, reply) => {
  if (err instanceof ApiError) return reply.code(err.status).send({ message: err.message, ...err.extra });
  if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ message: err.message });
  req.log.error(err);
  return reply.code(500).send({ message: 'Internal server error' });
});

// ------------------------------------------------------- security headers
app.addHook('onSend', async (_req, reply, payload) => {
  reply.header('X-Content-Type-Options', 'nosniff');
  reply.header('X-Frame-Options', 'DENY');
  reply.header('Referrer-Policy', 'no-referrer');
  reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  reply.header(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  );
  return payload;
});

// ----------------------------------------------------------------- auth
function readCookie(req: FastifyRequest, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return undefined;
}

function setSessionCookie(reply: FastifyReply, value: string, maxAge: number) {
  reply.header(
    'Set-Cookie',
    `${COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${COOKIE_SECURE ? '; Secure' : ''}`,
  );
}

declare module 'fastify' {
  interface FastifyRequest {
    session?: Session;
  }
}

const PUBLIC_API = new Set(['/api/auth/login', '/api/health']);

app.addHook('preHandler', async (req) => {
  const url = req.url.split('?')[0];
  if (!url.startsWith('/api/') || PUBLIC_API.has(url) || url.startsWith('/api/app/')) return;
  const session = sessions.get(readCookie(req, COOKIE));
  if (!session || !store.findAdmin(session.username)) throw new ApiError(401, 'Please sign in again');
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    // CSRF: SameSite=Strict cookie + per-session token in a custom header
    if (req.headers['x-csrf-token'] !== session.csrf) throw new ApiError(403, 'Invalid security token');
  }
  req.session = session;
});

function auditLog(req: FastifyRequest, action: string, target: string | undefined, ok: boolean, detail?: string) {
  audit.write({ admin: req.session?.username ?? '-', action, target, ip: req.ip, ok, detail });
}

app.get('/api/health', async () => ({ status: 'ok' }));

app.post<{ Body: { username?: string; password?: string; totp?: string } }>('/api/auth/login', async (req, reply) => {
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');
  if (loginIpLimiter.blocked(req.ip) || loginUserLimiter.blocked(username)) {
    throw new ApiError(429, 'Too many failed attempts. Try again in 15 minutes.');
  }
  const admin = store.findAdmin(username);
  if (!verifyPasswordOrDummy(password, admin?.passwordHash)) {
    loginIpLimiter.fail(req.ip);
    loginUserLimiter.fail(username);
    audit.write({ admin: username || '-', action: 'login', ip: req.ip, ok: false });
    throw new ApiError(401, 'Wrong username or password');
  }
  if (admin!.totpSecret) {
    if (!req.body?.totp) throw new ApiError(401, 'Enter your two-factor code', { needTotp: true });
    if (!verifyTotp(admin!.totpSecret, req.body.totp)) {
      loginIpLimiter.fail(req.ip);
      loginUserLimiter.fail(username);
      audit.write({ admin: username, action: 'login', ip: req.ip, ok: false, detail: 'bad 2FA code' });
      throw new ApiError(401, 'Wrong verification code', { needTotp: true });
    }
  }
  loginIpLimiter.reset(req.ip);
  loginUserLimiter.reset(username);
  const session = sessions.create(username);
  setSessionCookie(reply, session.id, 12 * 3600);
  audit.write({ admin: username, action: 'login', ip: req.ip, ok: true });
  return { username, csrf: session.csrf, totpEnabled: !!admin!.totpSecret };
});

app.post('/api/auth/logout', async (req, reply) => {
  sessions.destroy(req.session!.id);
  setSessionCookie(reply, '', 0);
  return { ok: true };
});

app.get('/api/auth/me', async (req) => {
  const admin = store.findAdmin(req.session!.username)!;
  return { username: admin.username, csrf: req.session!.csrf, totpEnabled: !!admin.totpSecret };
});

app.post<{ Body: { current?: string; next?: string } }>('/api/auth/password', async (req) => {
  const admin = store.findAdmin(req.session!.username)!;
  if (!verifyPassword(String(req.body?.current || ''), admin.passwordHash)) throw new ApiError(400, 'Current password is wrong');
  const next = String(req.body?.next || '');
  if (next.length < 10) throw new ApiError(400, 'The new password must be at least 10 characters');
  store.upsertAdmin({ ...admin, passwordHash: hashPassword(next) });
  sessions.destroyUser(admin.username, req.session!.id);
  auditLog(req, 'admin.password', admin.username, true);
  return { ok: true };
});

app.post('/api/auth/totp/setup', async (req) => {
  const secret = newTotpSecret();
  req.session!.pendingTotp = secret;
  return { secret, uri: totpUri(secret, req.session!.username) };
});

app.post<{ Body: { code?: string } }>('/api/auth/totp/enable', async (req) => {
  const secret = req.session!.pendingTotp;
  if (!secret) throw new ApiError(400, 'Start the setup first');
  if (!verifyTotp(secret, String(req.body?.code || ''))) throw new ApiError(400, 'The code is not correct');
  const admin = store.findAdmin(req.session!.username)!;
  store.upsertAdmin({ ...admin, totpSecret: secret });
  delete req.session!.pendingTotp;
  auditLog(req, 'admin.2fa.enable', admin.username, true);
  return { ok: true };
});

app.post<{ Body: { password?: string } }>('/api/auth/totp/disable', async (req) => {
  const admin = store.findAdmin(req.session!.username)!;
  if (!verifyPassword(String(req.body?.password || ''), admin.passwordHash)) throw new ApiError(400, 'Wrong password');
  store.upsertAdmin({ ...admin, totpSecret: null });
  auditLog(req, 'admin.2fa.disable', admin.username, true);
  return { ok: true };
});

// ---------------------------------------------------------------- admins
app.get('/api/admins', async () =>
  store.admins.map((a) => ({ username: a.username, totpEnabled: !!a.totpSecret, createdAt: a.createdAt })),
);

app.post<{ Body: { username?: string; password?: string } }>('/api/admins', async (req) => {
  const username = String(req.body?.username || '').trim();
  if (!ADMIN_RE.test(username)) throw new ApiError(400, 'Username must be 3–32 characters');
  if (store.findAdmin(username)) throw new ApiError(409, 'This admin already exists');
  const password = String(req.body?.password || '') || randomPassword(16);
  if (password.length < 10) throw new ApiError(400, 'Password must be at least 10 characters');
  store.upsertAdmin({ username, passwordHash: hashPassword(password), totpSecret: null, createdAt: new Date().toISOString() });
  auditLog(req, 'admin.create', username, true);
  return { username, password };
});

app.delete<{ Params: { username: string } }>('/api/admins/:username', async (req) => {
  const { username } = req.params;
  if (username === req.session!.username) throw new ApiError(400, 'You cannot delete your own account');
  if (!store.findAdmin(username)) throw new ApiError(404, 'Admin not found');
  store.deleteAdmin(username);
  sessions.destroyUser(username);
  auditLog(req, 'admin.delete', username, true);
  return { ok: true };
});

// ----------------------------------------------------------------- nodes
interface AgentResult<T = unknown> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
}

async function agent<T = unknown>(node: NodeConfig, method: string, apiPath: string, body?: unknown, timeoutMs = 15_000): Promise<AgentResult<T>> {
  const url = `${node.url.replace(/\/+$/, '')}/admin/v1${apiPath}`;
  try {
    const res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${node.token}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'error',
    });
    const text = await res.text();
    let data: unknown = undefined;
    try {
      data = text ? JSON.parse(text) : undefined;
    } catch {
      data = undefined;
    }
    if (!res.ok) {
      const msg = (data as { message?: string; error?: string } | undefined)?.message || (data as { error?: string })?.error;
      return { ok: false, status: res.status, error: msg || `HTTP ${res.status}` };
    }
    return { ok: true, status: res.status, data: data as T };
  } catch (err) {
    const msg = err instanceof Error ? (err.name === 'TimeoutError' ? 'No response from the server (timeout)' : err.message) : String(err);
    return { ok: false, status: 502, error: msg };
  }
}

function publicNode(n: NodeConfig) {
  const { token: _token, ...rest } = n;
  return { ...rest, tokenSet: !!_token };
}

function nodeOr404(id: string) {
  const node = store.findNode(id);
  if (!node) throw new ApiError(404, 'Server not found');
  return node;
}

function normalizeNodeInput(body: Record<string, unknown>, partial = false) {
  const out: Partial<Omit<NodeConfig, 'id' | 'createdAt'>> = {};
  if (body.name !== undefined || !partial) {
    const name = String(body.name || '').trim();
    if (!name || name.length > 60) throw new ApiError(400, 'Server name is required');
    out.name = name;
  }
  if (body.url !== undefined || !partial) {
    let url: URL;
    try {
      url = new URL(String(body.url || '').trim());
    } catch {
      throw new ApiError(400, 'Invalid server URL (example: https://opsvpn.tech:9444)');
    }
    if (url.protocol !== 'https:') throw new ApiError(400, 'Server URL must use https');
    out.url = `${url.protocol}//${url.host}`;
  }
  if (body.token !== undefined && body.token !== '') {
    const token = String(body.token).trim();
    if (token.length < 32) throw new ApiError(400, 'Invalid panel token');
    out.token = token;
  } else if (!partial) {
    throw new ApiError(400, 'Panel token is required');
  }
  if (body.countryCode !== undefined || !partial) {
    const cc = String(body.countryCode || '').trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(cc)) throw new ApiError(400, 'Country code must be two letters (e.g. DE)');
    out.countryCode = cc;
  }
  if (body.city !== undefined || !partial) out.city = String(body.city || '').trim().slice(0, 60);
  return out;
}

app.get('/api/nodes', async () => store.nodes.map(publicNode));

app.post<{ Body: Record<string, unknown> }>('/api/nodes', async (req) => {
  const input = normalizeNodeInput(req.body || {}) as Omit<NodeConfig, 'id' | 'createdAt'>;
  const test = await agent({ ...input, id: 'test', createdAt: '' }, 'GET', '/health');
  if (!test.ok) throw new ApiError(400, `Could not connect to the server: ${test.error}`);
  const node = store.addNode(input);
  auditLog(req, 'node.create', node.name, true);
  return publicNode(node);
});

app.put<{ Params: { id: string }; Body: Record<string, unknown> }>('/api/nodes/:id', async (req) => {
  const node = nodeOr404(req.params.id);
  const patch = normalizeNodeInput(req.body || {}, true);
  const test = await agent({ ...node, ...patch }, 'GET', '/health');
  if (!test.ok) throw new ApiError(400, `Could not connect to the server: ${test.error}`);
  const updated = store.updateNode(node.id, patch)!;
  auditLog(req, 'node.update', updated.name, true);
  return publicNode(updated);
});

app.delete<{ Params: { id: string } }>('/api/nodes/:id', async (req) => {
  const node = nodeOr404(req.params.id);
  store.deleteNode(node.id);
  auditLog(req, 'node.delete', node.name, true);
  return { ok: true };
});

app.post<{ Params: { id: string } }>('/api/nodes/:id/test', async (req) => {
  const node = nodeOr404(req.params.id);
  const res = await agent(node, 'GET', '/health');
  return res.ok ? { ok: true, health: res.data } : { ok: false, error: res.error };
});

/** Builds the app server list from the panel's nodes and publishes it to every node. */
app.post('/api/nodes/publish-server-list', async (req) => {
  const servers = store.nodes.map((n) => {
    const u = new URL(n.url);
    return {
      id: n.id,
      name: n.city ? `${countryName(n.countryCode)} - ${n.city}` : n.name,
      countryCode: n.countryCode,
      city: n.city,
      domain: u.hostname,
      publicIp: u.hostname,
      proxyPort: Number(u.port || 443),
      protocols: ['wireguard', 'ikev2', 'openvpn', 'openconnect'],
      dns: '10.99.0.1',
      load: 0,
      endpoints: {
        wireguard: { port: 51820 },
        ikev2: { remoteId: u.hostname, ports: [500, 4500] },
        openvpn: { udpPort: 1194, tcpPort: 8443 },
        openconnect: { port: 443 },
      },
    };
  });
  if (!servers.length) throw new ApiError(400, 'No servers have been added');
  const results = await Promise.all(
    store.nodes.map(async (n) => ({ nodeId: n.id, name: n.name, ...(await agent(n, 'PUT', '/servers-json', { servers })) })),
  );
  auditLog(req, 'servers.publish', `${servers.length} servers`, results.every((r) => r.ok));
  return { servers, results: results.map((r) => ({ nodeId: r.nodeId, name: r.name, ok: r.ok, error: r.error })) };
});

function countryName(cc: string) {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(cc) || cc;
  } catch {
    return cc;
  }
}

/** Generic, audited proxy for per-node actions: /api/nodes/:id/agent/<admin path>. */
app.route({
  method: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
  url: '/api/nodes/:id/agent/*',
  handler: async (req: FastifyRequest<{ Params: { id: string; '*': string } }>, reply) => {
    const node = nodeOr404(req.params.id);
    const sub = '/' + req.params['*'];
    if (!/^\/[A-Za-z0-9/_.%@-]*$/.test(sub) || sub.includes('..')) throw new ApiError(400, 'Invalid path');
    const qs = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
    const res = await agent(node, req.method, sub + qs, req.method === 'GET' || req.method === 'DELETE' ? undefined : req.body ?? {});
    if (req.method !== 'GET') auditLog(req, `node.${req.method.toLowerCase()} ${sub}`, node.name, res.ok, res.error);
    if (!res.ok) return reply.code(res.status >= 400 && res.status < 600 ? res.status : 502).send({ message: res.error });
    return res.data;
  },
});

// -------------------------------------------------- aggregated (all nodes)
async function fanOut<T>(fn: (n: NodeConfig) => Promise<AgentResult<T>>) {
  return Promise.all(
    store.nodes.map(async (n) => {
      const r = await fn(n);
      return { node: publicNode(n), ok: r.ok, data: r.data, error: r.error };
    }),
  );
}

app.get('/api/overview', async () => fanOut((n) => agent(n, 'GET', '/overview')));

interface AgentUser {
  username: string;
  status: string;
  [k: string]: unknown;
}

app.get('/api/users', async () => {
  const results = await fanOut<AgentUser[]>((n) => agent(n, 'GET', '/users'));
  const merged = new Map<string, { username: string; nodes: Record<string, AgentUser> }>();
  for (const r of results) {
    if (!r.ok || !Array.isArray(r.data)) continue;
    for (const u of r.data) {
      const entry = merged.get(u.username) || { username: u.username, nodes: {} };
      entry.nodes[r.node.id] = u;
      merged.set(u.username, entry);
    }
  }
  return {
    nodes: results.map((r) => ({ ...r.node, ok: r.ok, error: r.error })),
    users: [...merged.values()],
  };
});

app.get<{ Params: { username: string } }>('/api/users/:username', async (req) => {
  const results = await fanOut((n) => agent(n, 'GET', `/users/${encodeURIComponent(req.params.username)}`));
  const found = results.filter((r) => r.ok);
  if (!found.length) throw new ApiError(404, 'User not found');
  return results.map((r) => ({ node: r.node, ok: r.ok, data: r.data, error: r.error }));
});

app.post<{ Body: Record<string, unknown> }>('/api/users', async (req) => {
  const body = req.body || {};
  const username = String(body.username || '').trim();
  if (!USER_RE.test(username)) throw new ApiError(400, 'Username must be 2–64 characters: letters, digits and . _ @ -');
  const nodeIds = Array.isArray(body.nodeIds) && body.nodeIds.length ? (body.nodeIds as string[]) : store.nodes.map((n) => n.id);
  const targets = store.nodes.filter((n) => nodeIds.includes(n.id));
  if (!targets.length) throw new ApiError(400, 'Select at least one server');
  // Same password on every node, so one set of credentials works everywhere.
  const password = String(body.password || '') || randomPassword(12);
  const payload = {
    username,
    password,
    maxDevices: body.maxDevices,
    expiresAt: body.expiresAt ?? null,
    note: body.note ?? '',
  };
  const results = await Promise.all(
    targets.map(async (n) => ({ nodeId: n.id, name: n.name, ...(await agent(n, 'POST', '/users', payload)) })),
  );
  const ok = results.filter((r) => r.ok).length;
  auditLog(req, 'user.create', username, ok > 0, `${ok}/${results.length} servers`);
  if (!ok) throw new ApiError(400, results[0]?.error || 'Could not create the user');
  return {
    username,
    password,
    results: results.map((r) => ({ nodeId: r.nodeId, name: r.name, ok: r.ok, error: r.error })),
  };
});

async function onAllNodesWithUser(username: string, fn: (n: NodeConfig) => Promise<AgentResult>) {
  const results = await Promise.all(store.nodes.map(async (n) => ({ nodeId: n.id, name: n.name, ...(await fn(n)) })));
  // 404 = the user does not exist on that node; not an error for fan-out actions
  const relevant = results.filter((r) => r.status !== 404);
  if (!relevant.length) throw new ApiError(404, 'User not found on any server');
  return relevant.map((r) => ({ nodeId: r.nodeId, name: r.name, ok: r.ok, error: r.error }));
}

app.patch<{ Params: { username: string }; Body: Record<string, unknown> }>('/api/users/:username', async (req) => {
  const u = encodeURIComponent(req.params.username);
  const body = req.body || {};
  const results = await onAllNodesWithUser(req.params.username, (n) => agent(n, 'PATCH', `/users/${u}`, body));
  const fields = Object.keys(body).filter((k) => k !== 'password');
  auditLog(req, 'user.update', req.params.username, results.every((r) => r.ok), [...fields, ...(body.password ? ['password'] : [])].join(','));
  return { results };
});

app.delete<{ Params: { username: string } }>('/api/users/:username', async (req) => {
  const u = encodeURIComponent(req.params.username);
  const results = await onAllNodesWithUser(req.params.username, (n) => agent(n, 'DELETE', `/users/${u}`));
  if (results.every((r) => r.ok)) store.deleteAccount(req.params.username); // frees its email for a new sign-up
  auditLog(req, 'user.delete', req.params.username, results.every((r) => r.ok));
  return { results };
});

app.post<{ Params: { username: string } }>('/api/users/:username/kick', async (req) => {
  const u = encodeURIComponent(req.params.username);
  const results = await onAllNodesWithUser(req.params.username, (n) => agent(n, 'POST', `/users/${u}/kick`, {}));
  auditLog(req, 'user.kick', req.params.username, results.every((r) => r.ok));
  return { results };
});

app.get('/api/sessions', async () => fanOut((n) => agent(n, 'GET', '/sessions')));
app.get('/api/devices', async () => fanOut((n) => agent(n, 'GET', '/devices')));

app.get<{ Querystring: { limit?: string } }>('/api/audit', async (req) =>
  audit.read(Math.min(2000, Math.max(1, Number(req.query.limit) || 300))),
);

// --------------------------------------------- app sign-up (public API)
const appAuth = registerAppAuth(app, { store, agent, audit: auditLog, error: (status, message) => new ApiError(status, message) });
registerPortal(app, { store, auth: appAuth, agent, audit: auditLog, error: (status, message) => new ApiError(status, message), secureCookie: COOKIE_SECURE });

// ------------------------------------------ website plans and links
registerSite(app, { store, audit: auditLog, error: (status, message) => new ApiError(status, message) });
registerDownloads(app, { store, audit: auditLog, error: (status, message) => new ApiError(status, message) });
registerEmail(app, { store, audit: auditLog, error: (status, message) => new ApiError(status, message) });

// ------------------------------------------------------------- static UI
if (fs.existsSync(WEB_DIR)) {
  await app.register(fastifyStatic, { root: WEB_DIR, prefix: '/', wildcard: false, maxAge: '1h' });
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) return reply.code(404).send({ message: 'Not found' });
    // Hashed assets are immutable; index.html must always be fresh.
    return reply.header('Cache-Control', 'no-cache').type('text/html').sendFile('index.html');
  });
}

if (!store.admins.length) {
  app.log.warn('No admin account yet. Create one with: node dist/server/main.js create-admin <username>');
}

app.listen({ port: PORT, host: HOST }).catch((err) => {
  app.log.error(err);
  process.exit(1);
});
