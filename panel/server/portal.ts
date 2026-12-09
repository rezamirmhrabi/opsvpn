/**
 * Customer portal API: the account pages on the website (https://<site>/account).
 * The landing site proxies /api/app/* to the panel, so these are same-origin there.
 *
 *   POST /api/app/v1/portal/login      {username, password}  → sets the account cookie
 *   POST /api/app/v1/portal/signup     {username, password}  → creates the account, signs in
 *   POST /api/app/v1/portal/exchange   {code}                → finishes a Google / Apple web sign-in
 *   POST /api/app/v1/portal/logout
 *   GET  /api/app/v1/portal/me                               → status, usage, devices, servers…
 *   POST /api/app/v1/portal/password   {current, next}
 *   POST /api/app/v1/portal/devices/remove  {deviceId}
 *   POST /api/app/v1/portal/disconnect                       → ends every live VPN session
 *   POST /api/app/v1/portal/delete     {password}
 *
 * The cookie is stateless: username + expiry, signed with a key kept in data.json and
 * bound to a hash of the current VPN password, so a password change (by the customer
 * or an admin) signs every browser out. Writes need the X-OpsVPN header (CSRF).
 */
import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { NodeConfig, Store } from './store.js';
import type { AppAuth } from './appauth.js';
import { FailureLimiter } from './security.js';
import { EMAIL_RE, emailReady, sendCode, type CodeKind, type Lang } from './email.js';

interface AgentResult<T = unknown> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
}

export interface PortalDeps {
  store: Store;
  auth: AppAuth;
  agent: <T = unknown>(node: NodeConfig, method: string, path: string, body?: unknown) => Promise<AgentResult<T>>;
  audit: (req: FastifyRequest, action: string, target: string | undefined, ok: boolean, detail?: string) => void;
  error: (status: number, message: string) => Error;
  secureCookie: boolean;
}

interface AgentUserDetail {
  username: string;
  maxDevices: number;
  disabled: boolean;
  expiresAt: string | null;
  createdAt: string | null;
  status: 'active' | 'expired' | 'disabled';
  online: number;
  password: string;
  sessions: { protocol: string; clientIp: string | null; since: string | null; up: number; down: number; device: string | null }[];
  devices: { label: string; deviceId: string | null; active: boolean; latestHandshake: string | null }[];
  series: { day: string; up: number; down: number }[];
  history: { protocol: string; start: string | null; stop: string | null; up: number; down: number }[];
}

interface NamedDevice {
  deviceId: string;
  name: string;
  platform: string;
  createdAt: string;
  lastSeen: string;
}

const COOKIE = 'opsvpn_account';
const COOKIE_PATH = '/api/app/v1/portal';
const TTL_SEC = 30 * 86400;
const USER_RE = /^[A-Za-z0-9._@-]{2,64}$/;

export function registerPortal(app: FastifyInstance, deps: PortalDeps) {
  const { store, auth, agent, audit, error } = deps;
  const loginIpLimiter = new FailureLimiter(10, 15 * 60_000);
  const loginUserLimiter = new FailureLimiter(8, 15 * 60_000);
  const actionLimiter = new FailureLimiter(10, 15 * 60_000);

  // -------------------------------------------------------------- cookie
  const pwTag = (password: string) => crypto.createHash('sha256').update(`opsvpn-portal\n${password}`).digest('base64url').slice(0, 16);
  const sign = (body: string) => crypto.createHmac('sha256', store.portalKey).update(body).digest('base64url');

  function issue(reply: FastifyReply, username: string, password: string) {
    const exp = Math.floor(Date.now() / 1000) + TTL_SEC;
    const body = `${Buffer.from(username).toString('base64url')}.${exp}`;
    const value = `${body}.${sign(`${body}.${pwTag(password)}`)}`;
    setCookie(reply, value, TTL_SEC);
  }
  function setCookie(reply: FastifyReply, value: string, maxAge: number) {
    reply.header(
      'Set-Cookie',
      `${COOKIE}=${value}; Path=${COOKIE_PATH}; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${deps.secureCookie ? '; Secure' : ''}`,
    );
  }
  function readCookie(req: FastifyRequest) {
    for (const part of (req.headers.cookie || '').split(';')) {
      const [k, ...v] = part.trim().split('=');
      if (k === COOKIE) return v.join('=');
    }
    return '';
  }
  /** The signed-in username (signature and expiry only; the password check comes with the node data). */
  function claimed(req: FastifyRequest) {
    const [u, exp, sig] = readCookie(req).split('.');
    if (!u || !exp || !sig || Number(exp) * 1000 < Date.now()) return null;
    const username = Buffer.from(u, 'base64url').toString();
    return USER_RE.test(username) ? { username, body: `${u}.${exp}`, sig } : null;
  }
  const sigOk = (c: { body: string; sig: string }, password: string) => {
    const a = Buffer.from(sign(`${c.body}.${pwTag(password)}`));
    const b = Buffer.from(c.sig);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };

  /** Loads the account from every node and checks the cookie against its current password. */
  async function current(req: FastifyRequest) {
    const c = claimed(req);
    if (!c) throw error(401, 'Please sign in');
    const enc = encodeURIComponent(c.username);
    const results = await Promise.all(store.nodes.map(async (n) => ({ node: n, ...(await agent<AgentUserDetail>(n, 'GET', `/users/${enc}`)) })));
    const found = results.filter((r) => r.ok && r.data);
    if (!found.length) {
      if (results.length && results.every((r) => r.status !== 404)) throw error(503, 'Servers are unreachable, try again later');
      throw error(401, 'Please sign in');
    }
    const password = found[0].data!.password;
    if (!password || !sigOk(c, password)) throw error(401, 'Please sign in');
    return { username: c.username, password, found: found as { node: NodeConfig; data: AgentUserDetail }[] };
  }

  function requireCsrf(req: FastifyRequest) {
    if (req.headers['x-opsvpn'] !== '1') throw error(403, 'Invalid request');
  }

  const same = (a: string, b: string) =>
    crypto.timingSafeEqual(crypto.createHash('sha256').update(a).digest(), crypto.createHash('sha256').update(b).digest());
  async function checkPassword(username: string, password: string) {
    const real = await auth.vpnPassword(username);
    return !!real && same(real, password);
  }

  app.addHook('onSend', async (req, reply, payload) => {
    if (req.url.startsWith(COOKIE_PATH)) reply.header('Cache-Control', 'no-store');
    return payload;
  });

  // ------------------------------------------------------------- sign-in
  app.post<{ Body: { username?: string; password?: string } }>(`${COOKIE_PATH}/login`, async (req, reply) => {
    requireCsrf(req);
    let username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    // Signing in with the account's email works too.
    if (username.includes('@')) username = store.findAccountByEmail(username)?.username || username;
    if (loginIpLimiter.blocked(req.ip) || loginUserLimiter.blocked(username.toLowerCase())) {
      throw error(429, 'Too many attempts. Try again in a few minutes.');
    }
    if (!store.nodes.length) throw error(503, 'No servers are configured yet');
    if (!USER_RE.test(username) || !password || !(await checkPassword(username, password))) {
      loginIpLimiter.fail(req.ip);
      loginUserLimiter.fail(username.toLowerCase());
      audit(req, 'portal.login', username || undefined, false);
      throw error(401, 'Wrong username or password');
    }
    issue(reply, username, password);
    audit(req, 'portal.login', username, true);
    return { ok: true };
  });

  // ------------------------------------------------- email codes (sign-up, reset)
  interface Pending {
    kind: CodeKind;
    username: string;
    email: string;
    password: string; // sign-up only, until the code is confirmed
    codeHash: string;
    expires: number;
    attempts: number;
    sends: number;
    sentAt: number;
    lang: Lang;
  }
  const pending = new Map<string, Pending>();
  const emailIpLimiter = new FailureLimiter(20, 60 * 60_000); // emails sent per IP per hour (shared mobile IPs)
  const emailToLimiter = new FailureLimiter(5, 60 * 60_000); // emails per address per hour
  const codeIpLimiter = new FailureLimiter(30, 15 * 60_000); // wrong codes per IP
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of pending) if (v.expires < now) pending.delete(k);
  }, 60_000).unref();
  const hashCode = (id: string, code: string) => crypto.createHash('sha256').update(`${id}\n${code}`).digest('hex');
  const langOf = (v: unknown): Lang => (v === 'fa' ? 'fa' : 'en');
  const verifyOn = () => emailReady(store.email) && store.email.requireVerification;

  /** Creates a pending entry and emails its code. A fake entry sends nothing (unknown address on reset). */
  async function startCode(req: FastifyRequest, p: Omit<Pending, 'codeHash' | 'expires' | 'attempts' | 'sends' | 'sentAt'>, fake = false) {
    if (emailIpLimiter.blocked(req.ip) || emailToLimiter.blocked(p.email)) throw error(429, 'Too many emails. Try again in an hour.');
    if (pending.size > 20_000) throw error(429, 'Too many requests, try again later');
    const id = crypto.randomBytes(18).toString('base64url');
    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    const entry: Pending = { ...p, codeHash: hashCode(id, code), expires: Date.now() + 15 * 60_000, attempts: 0, sends: 1, sentAt: Date.now() };
    emailIpLimiter.fail(req.ip);
    emailToLimiter.fail(p.email);
    if (!fake) {
      try {
        await sendCode(store, p.email, code, p.kind, p.lang);
      } catch (e) {
        audit(req, `portal.email.${p.kind}`, p.username, false, e instanceof Error ? e.message : 'send failed');
        throw error(502, 'Could not send the email. Check the address or try again later.');
      }
    }
    pending.set(id, entry);
    return id;
  }

  function takeCode(req: FastifyRequest, id: string, code: string, kind: CodeKind) {
    if (codeIpLimiter.blocked(req.ip)) throw error(429, 'Too many wrong codes. Try again later.');
    const p = pending.get(id);
    if (!p || p.kind !== kind || p.expires < Date.now()) throw error(400, 'This code has expired. Ask for a new one.');
    const a = Buffer.from(p.codeHash);
    const b = Buffer.from(hashCode(id, code.replace(/\D/g, '')));
    if (!crypto.timingSafeEqual(a, b)) {
      codeIpLimiter.fail(req.ip);
      if (++p.attempts >= 5) pending.delete(id);
      throw error(400, p.attempts >= 5 ? 'Too many wrong codes. Ask for a new one.' : 'The code is not correct');
    }
    pending.delete(id);
    return p;
  }

  app.post<{ Body: { username?: string; email?: string; password?: string; lang?: string } }>(`${COOKIE_PATH}/signup`, async (req, reply) => {
    requireCsrf(req);
    auth.requireSignup();
    const username = String(req.body?.username || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!/^[A-Za-z0-9._-]{3,32}$/.test(username)) throw error(400, 'Username: 3–32 characters, letters, digits and . _ -');
    if (!EMAIL_RE.test(email)) throw error(400, 'Enter a valid email address');
    if (password.length < 8 || password.length > 128 || /[\r\n]/.test(password)) throw error(400, 'Password must be at least 8 characters');
    if (auth.signupLimited(req.ip)) throw error(429, 'Too many new accounts from this network. Try again later.');
    if (store.findAccountByEmail(email)) throw error(409, 'An account with this email already exists. Sign in or reset your password.');
    if (!(await auth.usernameFree(username))) throw error(409, 'This username is taken');
    if (verifyOn()) {
      const id = await startCode(req, { kind: 'signup', username, email, password, lang: langOf(req.body?.lang) });
      audit(req, 'portal.signup.code', username, true, email);
      return { verify: true, id, email };
    }
    const r = await auth.createOnNodes(username, password, `website sign-up (${email})`);
    store.addAccount({ username, provider: 'password', subject: null, email, emailVerified: false, createdAt: new Date().toISOString() });
    auth.signupCounted(req.ip);
    audit(req, 'portal.signup', username, true, `${r.ok}/${r.total} servers`);
    issue(reply, username, password);
    return { ok: true };
  });

  app.post<{ Body: { id?: string; code?: string } }>(`${COOKIE_PATH}/signup/verify`, async (req, reply) => {
    requireCsrf(req);
    const p = takeCode(req, String(req.body?.id || ''), String(req.body?.code || ''), 'signup');
    auth.requireSignup();
    // Someone may have taken the name or the address while the code was on its way.
    if (store.findAccountByEmail(p.email)) throw error(409, 'An account with this email already exists. Sign in or reset your password.');
    if (!(await auth.usernameFree(p.username))) throw error(409, 'This username was just taken. Start again with another one.');
    const r = await auth.createOnNodes(p.username, p.password, `website sign-up (${p.email})`);
    store.addAccount({ username: p.username, provider: 'password', subject: null, email: p.email, emailVerified: true, createdAt: new Date().toISOString() });
    auth.signupCounted(req.ip);
    audit(req, 'portal.signup', p.username, true, `${r.ok}/${r.total} servers, email verified`);
    issue(reply, p.username, p.password);
    return { ok: true };
  });

  app.post<{ Body: { id?: string } }>(`${COOKIE_PATH}/code/resend`, async (req) => {
    requireCsrf(req);
    const p = pending.get(String(req.body?.id || ''));
    if (!p || p.expires < Date.now()) throw error(400, 'This code has expired. Start again.');
    if (Date.now() - p.sentAt < 60_000) throw error(429, 'Wait a minute before asking for another code.');
    if (p.sends >= 5) throw error(429, 'Too many emails. Start again later.');
    if (emailIpLimiter.blocked(req.ip) || emailToLimiter.blocked(p.email)) throw error(429, 'Too many emails. Try again in an hour.');
    const id = String(req.body?.id);
    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    if (p.username) {
      try {
        await sendCode(store, p.email, code, p.kind, p.lang);
      } catch {
        throw error(502, 'Could not send the email. Try again later.');
      }
    }
    Object.assign(p, { codeHash: hashCode(id, code), expires: Date.now() + 15 * 60_000, attempts: 0, sends: p.sends + 1, sentAt: Date.now() });
    emailIpLimiter.fail(req.ip);
    emailToLimiter.fail(p.email);
    return { ok: true };
  });

  // Forgot password: always answers the same way, so it does not reveal which addresses have accounts.
  app.post<{ Body: { login?: string; lang?: string } }>(`${COOKIE_PATH}/reset/start`, async (req) => {
    requireCsrf(req);
    if (!emailReady(store.email)) throw error(400, 'Password reset by email is not available. Please contact support.');
    const login = String(req.body?.login || '').trim();
    if (!login || login.length > 254) throw error(400, 'Enter your email or username');
    const acc = login.includes('@') ? store.findAccountByEmail(login) : store.findAccount(login);
    const ok = !!acc?.email && USER_RE.test(acc.username);
    const email = ok ? acc!.email! : login.toLowerCase();
    const id = await startCode(req, { kind: 'reset', username: ok ? acc!.username : '', email, password: '', lang: langOf(req.body?.lang) }, !ok);
    audit(req, 'portal.reset.code', ok ? acc!.username : undefined, ok, ok ? undefined : 'no account with an email');
    return { id };
  });

  app.post<{ Body: { id?: string; code?: string; password?: string } }>(`${COOKIE_PATH}/reset/finish`, async (req, reply) => {
    requireCsrf(req);
    const next = String(req.body?.password || '');
    if (next.length < 8 || next.length > 128 || /[\r\n]/.test(next)) throw error(400, 'The new password must be at least 8 characters');
    const p = takeCode(req, String(req.body?.id || ''), String(req.body?.code || ''), 'reset');
    if (!p.username) throw error(400, 'The code is not correct');
    const u = encodeURIComponent(p.username);
    const results = await Promise.all(store.nodes.map((n) => agent(n, 'PATCH', `/users/${u}`, { password: next })));
    const ok = results.filter((r) => r.ok).length;
    audit(req, 'portal.reset', p.username, ok > 0, `${ok}/${results.length} servers`);
    if (!ok) throw error(502, 'Could not change the password. Try again later.');
    store.updateAccount(p.username, { emailVerified: true });
    issue(reply, p.username, next);
    return { ok: true };
  });

  app.post<{ Body: { code?: string } }>(`${COOKIE_PATH}/exchange`, async (req, reply) => {
    requireCsrf(req);
    const entry = auth.consumeCode(String(req.body?.code || ''));
    if (!entry) throw error(401, 'Sign-in expired, try again');
    issue(reply, entry.username, entry.password);
    return { ok: true, created: entry.created };
  });

  app.post(`${COOKIE_PATH}/logout`, async (req, reply) => {
    requireCsrf(req);
    setCookie(reply, '', 0);
    return { ok: true };
  });

  // ------------------------------------------------------------- account
  app.get(`${COOKIE_PATH}/me`, async (req) => {
    const { username, password, found } = await current(req);
    const first = found[0].data;
    const account = store.findAccount(username);

    // Usage: the same day on several servers adds up.
    const days = new Map<string, { up: number; down: number }>();
    for (const { data } of found) {
      for (const s of data.series || []) {
        const d = days.get(s.day) || { up: 0, down: 0 };
        d.up += s.up || 0;
        d.down += s.down || 0;
        days.set(s.day, d);
      }
    }
    const series = [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, v]) => ({ day, ...v }));

    // Devices with names where the node knows them (agent 2.1+); else the WireGuard peers.
    const named = await Promise.all(
      found.map(async ({ node }) => ({ node, r: await agent<NamedDevice[]>(node, 'GET', `/users/${encodeURIComponent(username)}/devices`) })),
    );
    const devices = new Map<string, { deviceId: string; name: string; platform: string; lastSeen: string; createdAt: string; online: boolean; servers: string[] }>();
    for (const { node, r } of named) {
      const detail = found.find((f) => f.node.id === node.id)!.data;
      const live = new Set((detail.devices || []).filter((d) => d.active && d.deviceId).map((d) => d.deviceId!));
      const list: NamedDevice[] = r.ok && Array.isArray(r.data)
        ? r.data
        : (detail.devices || []).filter((d) => d.deviceId).map((d) => ({ deviceId: d.deviceId!, name: '', platform: '', createdAt: '', lastSeen: d.latestHandshake || '' }));
      for (const d of list) {
        const e = devices.get(d.deviceId) || { deviceId: d.deviceId, name: '', platform: '', lastSeen: '', createdAt: '', online: false, servers: [] };
        e.name ||= d.name;
        e.platform ||= d.platform;
        if (d.lastSeen > e.lastSeen) e.lastSeen = d.lastSeen;
        if (d.createdAt && (!e.createdAt || d.createdAt < e.createdAt)) e.createdAt = d.createdAt;
        e.online ||= live.has(d.deviceId);
        if (!e.servers.includes(node.name)) e.servers.push(node.name);
        devices.set(d.deviceId, e);
      }
    }

    const sessions = found.flatMap(({ node, data }) =>
      (data.sessions || []).map((s) => ({ server: node.name, countryCode: node.countryCode, protocol: s.protocol, since: s.since, up: s.up, down: s.down, clientIp: s.clientIp })),
    );
    const history = found
      .flatMap(({ node, data }) => (data.history || []).map((h) => ({ server: node.name, countryCode: node.countryCode, ...h })))
      .sort((a, b) => String(b.start).localeCompare(String(a.start)))
      .slice(0, 20);

    const expiresAt = found.map((f) => f.data.expiresAt).reduce<string | null>((a, b) => (a === null || b === null ? null : a > b ? a : b), first.expiresAt);
    const disabled = found.every((f) => f.data.disabled);
    const expired = !!expiresAt && Date.parse(expiresAt) < Date.now();
    const host = (n: NodeConfig) => {
      try {
        return new URL(n.url).hostname;
      } catch {
        return '';
      }
    };

    return {
      username,
      password,
      provider: account?.provider ?? 'password',
      email: account?.email ?? null,
      createdAt: first.createdAt,
      status: disabled ? 'disabled' : expired ? 'expired' : 'active',
      expiresAt,
      maxDevices: Math.max(...found.map((f) => f.data.maxDevices || 1)),
      onlineNow: sessions.length,
      series,
      devices: [...devices.values()].sort((a, b) => b.lastSeen.localeCompare(a.lastSeen)),
      sessions,
      history,
      servers: found.map(({ node }) => ({ name: node.name, countryCode: node.countryCode, city: node.city, host: host(node) })),
    };
  });

  app.post<{ Body: { current?: string; next?: string } }>(`${COOKIE_PATH}/password`, async (req, reply) => {
    requireCsrf(req);
    if (actionLimiter.blocked(req.ip)) throw error(429, 'Too many attempts, try again later');
    const { username, password, found } = await current(req);
    const next = String(req.body?.next || '');
    if (!same(String(req.body?.current || ''), password)) {
      actionLimiter.fail(req.ip);
      throw error(400, 'Your current password is not correct');
    }
    if (next.length < 8 || next.length > 128 || /[\r\n]/.test(next)) throw error(400, 'The new password must be at least 8 characters');
    if (next === password) throw error(400, 'Pick a password you have not used here');
    const results = await Promise.all(found.map(({ node }) => agent(node, 'PATCH', `/users/${encodeURIComponent(username)}`, { password: next })));
    const ok = results.filter((r) => r.ok).length;
    audit(req, 'portal.password', username, ok === results.length, `${ok}/${results.length} servers`);
    if (!ok) throw error(502, results[0]?.error || 'Could not change the password');
    issue(reply, username, next);
    return { ok: true, partial: ok < results.length };
  });

  app.post<{ Body: { deviceId?: string } }>(`${COOKIE_PATH}/devices/remove`, async (req) => {
    requireCsrf(req);
    const { username, found } = await current(req);
    const deviceId = String(req.body?.deviceId || '');
    if (!deviceId || deviceId.length > 128 || /[\x00-\x1f]/.test(deviceId)) throw error(400, 'Invalid device');
    const u = encodeURIComponent(username);
    const results = await Promise.all(
      found.map(async ({ node, data }) => {
        const r = await agent(node, 'DELETE', `/users/${u}/devices/${encodeURIComponent(deviceId)}`);
        if (r.ok || r.status !== 404) return r;
        // Older agents: remove the WireGuard peer of that device directly.
        const peer = (data.devices || []).find((d) => d.deviceId === deviceId);
        return peer ? agent(node, 'DELETE', `/devices/${encodeURIComponent(peer.label)}`) : { ok: true, status: 200 };
      }),
    );
    audit(req, 'portal.device.remove', username, results.every((r) => r.ok), deviceId);
    if (!results.some((r) => r.ok)) throw error(502, 'Could not remove the device');
    return { ok: true };
  });

  app.post(`${COOKIE_PATH}/disconnect`, async (req) => {
    requireCsrf(req);
    const { username, found } = await current(req);
    const results = await Promise.all(found.map(({ node }) => agent(node, 'POST', `/users/${encodeURIComponent(username)}/kick`, {})));
    audit(req, 'portal.disconnect', username, results.every((r) => r.ok));
    return { ok: results.some((r) => r.ok) };
  });

  app.post<{ Body: { password?: string } }>(`${COOKIE_PATH}/delete`, async (req, reply) => {
    requireCsrf(req);
    if (actionLimiter.blocked(req.ip)) throw error(429, 'Too many attempts, try again later');
    const { username, password, found } = await current(req);
    if (!same(String(req.body?.password || ''), password)) {
      actionLimiter.fail(req.ip);
      throw error(400, 'Your password is not correct');
    }
    const results = await Promise.all(found.map(({ node }) => agent(node, 'DELETE', `/users/${encodeURIComponent(username)}`)));
    store.deleteAccount(username);
    audit(req, 'portal.delete', username, results.every((r) => r.ok || r.status === 404));
    setCookie(reply, '', 0);
    return { deleted: true };
  });
}
