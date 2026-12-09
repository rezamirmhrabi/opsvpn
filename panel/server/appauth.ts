/**
 * Public sign-up / social sign-in API for the OpsVPN apps.
 *
 *   GET  /api/app/v1/config                 which sign-in methods are on
 *   POST /api/app/v1/signup                 {username, password}
 *   POST /api/app/v1/auth/google            {idToken}            (Android Credential Manager)
 *   POST /api/app/v1/auth/apple             {idToken}            (iOS, Sign in with Apple)
 *   GET  /api/app/v1/auth/apple/start       web flow (opens appleid.apple.com); ?return= picks where
 *                                           the code goes: the app scheme (default), a browser
 *                                           extension's identity redirect URL or a desktop loopback URL
 *   POST /api/app/v1/auth/apple/callback    Apple form_post → redirect to <return>?code=…
 *   GET  /api/app/v1/auth/google/start      web flow for desktop apps (opens accounts.google.com); ?return=
 *   POST /api/app/v1/auth/google/callback   Google form_post → redirect to <return>?code=…
 *   POST /api/app/v1/auth/exchange          {code} → credentials (one-time, 2 minutes)
 *   POST /api/app/v1/account/delete         {username, password}
 *
 * Every successful call returns VPN credentials ({username, password}); the app
 * then signs in to the node API with them as before. Accounts are created on
 * every node with the same password, a trial expiry and a device limit.
 */
import crypto from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AppAccount, NodeConfig, Store } from './store.js';
import { FailureLimiter, randomPassword } from './security.js';
import { emailReady } from './email.js';

interface AgentResult<T = unknown> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
}

export interface AppAuthDeps {
  store: Store;
  agent: <T = unknown>(node: NodeConfig, method: string, path: string, body?: unknown) => Promise<AgentResult<T>>;
  audit: (req: FastifyRequest, action: string, target: string | undefined, ok: boolean, detail?: string) => void;
  error: (status: number, message: string) => Error;
}

const USER_RE = /^[A-Za-z0-9._-]{3,32}$/;
const APP_SCHEME = 'opsvpn://auth';
/** Other places a finished web sign-in may send its one-time code. Exact shapes only. */
const RETURN_URLS = [
  /^https:\/\/[a-p]{32}\.chromiumapp\.org\/$/, // Chrome / Edge / Brave extension (identity.getRedirectURL)
  /^https:\/\/[0-9a-f]{40}\.extensions\.allizom\.org\/$/, // Firefox extension
  /^http:\/\/127\.0\.0\.1:\d{4,5}\/oauth\/[A-Za-z0-9_-]{22,64}$/, // desktop apps: loopback redirect (RFC 8252), random path per attempt
];
/** The website's account page (publicUrl + /account) is allowed too, so customers can sign in there. */
const allowedReturn = (url: unknown, publicUrl: string) => {
  if (typeof url !== 'string') return APP_SCHEME;
  if (publicUrl && url === `${publicUrl.replace(/\/+$/, '')}/account`) return url;
  return RETURN_URLS.some((re) => re.test(url)) ? url : APP_SCHEME;
};

// ------------------------------------------------------------------ JWKS / JWT
interface Jwk {
  kid: string;
  kty: string;
  n: string;
  e: string;
  alg?: string;
}
const jwksCache = new Map<string, { at: number; keys: Jwk[] }>();

async function jwks(url: string, force = false): Promise<Jwk[]> {
  const hit = jwksCache.get(url);
  if (hit && !force && Date.now() - hit.at < 3600_000) return hit.keys;
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`JWKS ${res.status}`);
  const { keys } = (await res.json()) as { keys: Jwk[] };
  jwksCache.set(url, { at: Date.now(), keys });
  return keys;
}

export interface IdClaims {
  iss: string;
  aud: string;
  sub: string;
  exp: number;
  email?: string;
  email_verified?: boolean | string;
  nonce?: string;
}

/** Verify an RS256 ID token against a provider's JWKS; returns its claims or throws. */
export async function verifyIdToken(token: string, jwksUrl: string, issuers: string[], audiences: string[]): Promise<IdClaims> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('malformed token');
  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString()) as { alg: string; kid: string };
  if (header.alg !== 'RS256') throw new Error('unexpected alg');
  let key = (await jwks(jwksUrl)).find((k) => k.kid === header.kid);
  if (!key) key = (await jwks(jwksUrl, true)).find((k) => k.kid === header.kid); // key rotation
  if (!key) throw new Error('unknown key');
  const publicKey = crypto.createPublicKey({ key: { kty: key.kty, n: key.n, e: key.e }, format: 'jwk' });
  const ok = crypto.verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), publicKey, Buffer.from(parts[2], 'base64url'));
  if (!ok) throw new Error('bad signature');
  const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString()) as IdClaims & { aud: string | string[] };
  const auds = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!issuers.includes(claims.iss)) throw new Error('bad issuer');
  if (!auds.some((a) => audiences.includes(a))) throw new Error('bad audience');
  if (typeof claims.exp !== 'number' || claims.exp * 1000 < Date.now() - 60_000) throw new Error('expired');
  if (!claims.sub) throw new Error('no subject');
  return { ...claims, aud: auds[0] };
}

const GOOGLE = { jwks: 'https://www.googleapis.com/oauth2/v3/certs', iss: ['accounts.google.com', 'https://accounts.google.com'] };
const APPLE = { jwks: 'https://appleid.apple.com/auth/keys', iss: ['https://appleid.apple.com'] };

// ---------------------------------------------------------------------- routes
export type AppAuth = ReturnType<typeof registerAppAuth>;

export function registerAppAuth(app: FastifyInstance, deps: AppAuthDeps) {
  const { store, agent, audit, error } = deps;
  const signupIpLimiter = new FailureLimiter(5, 60 * 60_000); // 5 new accounts / IP / hour
  const socialIpLimiter = new FailureLimiter(30, 15 * 60_000);
  const deleteIpLimiter = new FailureLimiter(10, 15 * 60_000);
  const appleStates = new Map<string, { nonce: string; returnTo: string; expires: number }>();
  const googleStates = new Map<string, { nonce: string; returnTo: string; expires: number }>();
  const oneTimeCodes = new Map<string, { username: string; password: string; created: boolean; expires: number }>();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of appleStates) if (v.expires < now) appleStates.delete(k);
    for (const [k, v] of googleStates) if (v.expires < now) googleStates.delete(k);
    for (const [k, v] of oneTimeCodes) if (v.expires < now) oneTimeCodes.delete(k);
  }, 60_000).unref();

  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, body, done) => {
    done(null, Object.fromEntries(new URLSearchParams(body as string)));
  });

  const cfg = () => store.signup;
  const requireSignup = () => {
    if (!cfg().enabled) throw error(403, 'Sign-up is currently closed');
    if (!store.nodes.length) throw error(503, 'No servers are configured yet');
  };

  /** true = free on every reachable node; throws if no node answered. */
  async function usernameFree(username: string) {
    const results = await Promise.all(store.nodes.map((n) => agent(n, 'GET', `/users/${encodeURIComponent(username)}`)));
    if (results.some((r) => r.ok)) return false;
    if (results.every((r) => r.status !== 404)) throw error(503, 'Servers are unreachable, try again later');
    return !store.findAccount(username);
  }

  async function createOnNodes(username: string, password: string, note: string) {
    const s = cfg();
    const expiresAt = s.trialDays > 0 ? new Date(Date.now() + s.trialDays * 86400_000).toISOString() : null;
    const payload = { username, password, maxDevices: s.maxDevices, expiresAt, note };
    const results = await Promise.all(store.nodes.map((n) => agent(n, 'POST', '/users', payload)));
    const ok = results.filter((r) => r.ok).length;
    if (!ok) throw error(502, results[0]?.error || 'Could not create the account');
    return { ok, total: results.length, expiresAt };
  }

  /** The VPN password lives on the nodes (RADIUS); read it from the first that has the user. */
  async function vpnPassword(username: string) {
    for (const n of store.nodes) {
      const r = await agent<{ password?: string }>(n, 'GET', `/users/${encodeURIComponent(username)}`);
      if (r.ok && r.data?.password) return r.data.password;
    }
    return null;
  }

  /** Find or create the account linked to a Google / Apple identity. */
  async function socialAccount(req: FastifyRequest, provider: 'google' | 'apple', claims: IdClaims) {
    const existing = store.findAccountBySubject(provider, claims.sub);
    if (existing) {
      const password = await vpnPassword(existing.username);
      if (password) {
        audit(req, `app.${provider}.login`, existing.username, true);
        return { username: existing.username, password, created: false };
      }
      // Deleted on the nodes by an admin: recreate below under the same name.
      store.deleteAccount(existing.username);
    }
    requireSignup();
    if (signupIpLimiter.blocked(req.ip)) throw error(429, 'Too many new accounts from this network. Try again later.');
    const email = typeof claims.email === 'string' ? claims.email.toLowerCase() : null;
    const base = (email?.split('@')[0] || provider).replace(/[^A-Za-z0-9._-]/g, '').slice(0, 20) || provider;
    let username = existing?.username ?? (base.length >= 3 ? base : `${base}${provider}`);
    for (let i = 0; i < 8 && !(await usernameFree(username)); i++) {
      username = `${base}${crypto.randomInt(1000, 9999)}`.slice(0, 32);
    }
    if (!(await usernameFree(username))) throw error(409, 'Could not pick a username, try again');
    const password = randomPassword(16);
    const r = await createOnNodes(username, password, `app sign-up (${provider}${email ? `, ${email}` : ''})`);
    store.addAccount({ username, provider, subject: claims.sub, email, emailVerified: !!email, createdAt: new Date().toISOString() });
    signupIpLimiter.fail(req.ip);
    audit(req, `app.${provider}.signup`, username, true, `${r.ok}/${r.total} servers`);
    return { username, password, created: true };
  }

  const googleRedirectUri = () => `${cfg().publicUrl.replace(/\/+$/, '')}/api/app/v1/auth/google/callback`;
  const appleRedirectUri = () => `${cfg().publicUrl.replace(/\/+$/, '')}/api/app/v1/auth/apple/callback`;

  // ---------------------------------------------------------------- config
  app.get('/api/app/v1/config', async () => {
    const s = cfg();
    return {
      signupEnabled: s.enabled && store.nodes.length > 0,
      /** Why sign-up is unavailable, so the website can say it: 'disabled' | 'no-servers' | null. */
      signupClosedReason: !s.enabled ? 'disabled' : store.nodes.length === 0 ? 'no-servers' : null,
      /** Website sign-up asks for an emailed code; "forgot password" works. */
      emailVerification: emailReady(store.email) && store.email.requireVerification,
      passwordReset: emailReady(store.email),
      trialDays: s.trialDays,
      google: { enabled: s.googleClientIds.length > 0, serverClientId: s.googleClientIds[0] ?? null },
      apple: { enabled: s.appleClientIds.length > 0 && !!s.publicUrl },
    };
  });

  // ------------------------------------------------------ username/password
  app.post<{ Body: { username?: string; password?: string } }>('/api/app/v1/signup', async (req) => {
    requireSignup();
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    if (!USER_RE.test(username)) throw error(400, 'Username: 3–32 characters, letters, digits and . _ -');
    if (password.length < 8 || password.length > 128 || /[\r\n]/.test(password)) {
      throw error(400, 'Password must be at least 8 characters');
    }
    if (signupIpLimiter.blocked(req.ip)) throw error(429, 'Too many new accounts from this network. Try again later.');
    if (!(await usernameFree(username))) throw error(409, 'This username is taken');
    const r = await createOnNodes(username, password, 'app sign-up (password)');
    store.addAccount({ username, provider: 'password', subject: null, email: null, createdAt: new Date().toISOString() });
    signupIpLimiter.fail(req.ip);
    audit(req, 'app.signup', username, true, `${r.ok}/${r.total} servers`);
    return { username, password, created: true, expiresAt: r.expiresAt };
  });

  // ---------------------------------------------------------------- Google
  app.post<{ Body: { idToken?: string } }>('/api/app/v1/auth/google', async (req) => {
    const s = cfg();
    if (!s.googleClientIds.length) throw error(403, 'Google sign-in is not enabled');
    if (socialIpLimiter.blocked(req.ip)) throw error(429, 'Too many attempts, try again later');
    let claims: IdClaims;
    try {
      claims = await verifyIdToken(String(req.body?.idToken || ''), GOOGLE.jwks, GOOGLE.iss, s.googleClientIds);
      if (claims.email && claims.email_verified !== true && claims.email_verified !== 'true') claims.email = undefined;
    } catch (e) {
      socialIpLimiter.fail(req.ip);
      audit(req, 'app.google.login', undefined, false, e instanceof Error ? e.message : 'invalid');
      throw error(401, 'Google sign-in failed');
    }
    return socialAccount(req, 'google', claims);
  });

  // Desktop apps have no Google SDK: they open this URL in the browser (OpenID Connect, form_post).
  app.get<{ Querystring: { return?: string } }>('/api/app/v1/auth/google/start', async (req, reply) => {
    const s = cfg();
    if (!s.googleClientIds.length || !s.publicUrl) throw error(403, 'Google sign-in is not enabled');
    if (googleStates.size > 5000) throw error(429, 'Too many sign-ins in progress, try again later');
    const state = crypto.randomBytes(18).toString('base64url');
    const nonce = crypto.randomBytes(18).toString('base64url');
    googleStates.set(state, { nonce, returnTo: allowedReturn(req.query?.return, s.publicUrl), expires: Date.now() + 10 * 60_000 });
    const q = new URLSearchParams({
      client_id: s.googleClientIds[0],
      redirect_uri: googleRedirectUri(),
      response_type: 'id_token',
      response_mode: 'form_post',
      scope: 'openid email',
      prompt: 'select_account',
      state,
      nonce,
    });
    return reply.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${q}`);
  });

  app.post<{ Body: Record<string, string> }>('/api/app/v1/auth/google/callback', async (req, reply) => {
    const body = req.body || {};
    const pending = body.state ? googleStates.get(body.state) : undefined;
    if (body.state) googleStates.delete(body.state);
    const back = (params: Record<string, string>) => reply.redirect(`${pending?.returnTo ?? APP_SCHEME}?${new URLSearchParams(params)}`);
    if (body.error) return back({ error: body.error === 'access_denied' ? 'cancelled' : 'google_error' });
    if (!pending || pending.expires < Date.now() || !body.id_token) return back({ error: 'expired' });
    if (socialIpLimiter.blocked(req.ip)) return back({ error: 'too_many' });
    try {
      const claims = await verifyIdToken(body.id_token, GOOGLE.jwks, GOOGLE.iss, cfg().googleClientIds);
      if (claims.nonce !== pending.nonce) throw new Error('nonce mismatch');
      if (claims.email && claims.email_verified !== true && claims.email_verified !== 'true') claims.email = undefined;
      const creds = await socialAccount(req, 'google', claims);
      const code = crypto.randomBytes(24).toString('base64url');
      oneTimeCodes.set(code, { ...creds, expires: Date.now() + 2 * 60_000 });
      return back({ code });
    } catch (e) {
      socialIpLimiter.fail(req.ip);
      audit(req, 'app.google.login', undefined, false, e instanceof Error ? e.message : 'invalid');
      return back({ error: 'google_failed' });
    }
  });

  // ----------------------------------------------------------------- Apple
  app.post<{ Body: { idToken?: string } }>('/api/app/v1/auth/apple', async (req) => {
    const s = cfg();
    if (!s.appleClientIds.length) throw error(403, 'Apple sign-in is not enabled');
    if (socialIpLimiter.blocked(req.ip)) throw error(429, 'Too many attempts, try again later');
    let claims: IdClaims;
    try {
      claims = await verifyIdToken(String(req.body?.idToken || ''), APPLE.jwks, APPLE.iss, s.appleClientIds);
    } catch (e) {
      socialIpLimiter.fail(req.ip);
      audit(req, 'app.apple.login', undefined, false, e instanceof Error ? e.message : 'invalid');
      throw error(401, 'Apple sign-in failed');
    }
    return socialAccount(req, 'apple', claims);
  });

  // Android, desktop apps and browser extensions have no native Apple sign-in: they open this URL.
  app.get<{ Querystring: { return?: string } }>('/api/app/v1/auth/apple/start', async (req, reply) => {
    const s = cfg();
    if (!s.appleClientIds.length || !s.publicUrl) throw error(403, 'Apple sign-in is not enabled');
    const state = crypto.randomBytes(18).toString('base64url');
    const nonce = crypto.randomBytes(18).toString('base64url');
    appleStates.set(state, { nonce, returnTo: allowedReturn(req.query?.return, s.publicUrl), expires: Date.now() + 10 * 60_000 });
    const q = new URLSearchParams({
      client_id: s.appleClientIds[0],
      redirect_uri: appleRedirectUri(),
      response_type: 'code id_token',
      response_mode: 'form_post',
      scope: 'email',
      state,
      nonce,
    });
    return reply.redirect(`https://appleid.apple.com/auth/authorize?${q}`);
  });

  app.post<{ Body: Record<string, string> }>('/api/app/v1/auth/apple/callback', async (req, reply) => {
    const body = req.body || {};
    const pending = body.state ? appleStates.get(body.state) : undefined;
    if (body.state) appleStates.delete(body.state);
    const back = (params: Record<string, string>) => reply.redirect(`${pending?.returnTo ?? APP_SCHEME}?${new URLSearchParams(params)}`);
    if (body.error) return back({ error: body.error === 'user_cancelled_authorize' ? 'cancelled' : 'apple_error' });
    if (!pending || pending.expires < Date.now() || !body.id_token) return back({ error: 'expired' });
    try {
      const claims = await verifyIdToken(body.id_token, APPLE.jwks, APPLE.iss, cfg().appleClientIds);
      if (claims.nonce !== pending.nonce) throw new Error('nonce mismatch');
      const creds = await socialAccount(req, 'apple', claims);
      const code = crypto.randomBytes(24).toString('base64url');
      oneTimeCodes.set(code, { ...creds, expires: Date.now() + 2 * 60_000 });
      return back({ code });
    } catch (e) {
      audit(req, 'app.apple.login', undefined, false, e instanceof Error ? e.message : 'invalid');
      return back({ error: e instanceof Error && 'status' in e ? e.message : 'apple_failed' });
    }
  });

  app.post<{ Body: { code?: string } }>('/api/app/v1/auth/exchange', async (req) => {
    const code = String(req.body?.code || '');
    const entry = oneTimeCodes.get(code);
    oneTimeCodes.delete(code);
    if (!entry || entry.expires < Date.now()) throw error(401, 'Sign-in expired, try again');
    return { username: entry.username, password: entry.password, created: entry.created };
  });

  // -------------------------------------------------------- delete account
  app.post<{ Body: { username?: string; password?: string } }>('/api/app/v1/account/delete', async (req) => {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    if (deleteIpLimiter.blocked(req.ip)) throw error(429, 'Too many attempts, try again later');
    if (!username || !password || (await vpnPassword(username)) !== password) {
      deleteIpLimiter.fail(req.ip);
      throw error(401, 'Wrong username or password');
    }
    const results = await Promise.all(store.nodes.map((n) => agent(n, 'DELETE', `/users/${encodeURIComponent(username)}`)));
    store.deleteAccount(username);
    audit(req, 'app.account.delete', username, results.every((r) => r.ok || r.status === 404));
    return { deleted: true };
  });

  // ------------------------------------------------- admin: settings, list
  app.get('/api/signup-settings', async () => ({
    ...cfg(),
    appleRedirectUri: cfg().publicUrl ? appleRedirectUri() : null,
    accounts: summarize(store.accounts),
  }));

  app.put<{ Body: Record<string, unknown> }>('/api/signup-settings', async (req) => {
    const b = req.body || {};
    const ids = (v: unknown) =>
      (Array.isArray(v) ? v : String(v ?? '').split(/[\s,]+/))
        .map((x) => String(x).trim())
        .filter((x) => /^[A-Za-z0-9._-]{3,200}$/.test(x))
        .slice(0, 10);
    const patch: Record<string, unknown> = {};
    if (b.enabled !== undefined) patch.enabled = b.enabled === true;
    if (b.trialDays !== undefined) {
      const n = Number(b.trialDays);
      if (!Number.isInteger(n) || n < 0 || n > 3650) throw error(400, 'Trial days: 0–3650');
      patch.trialDays = n;
    }
    if (b.maxDevices !== undefined) {
      const n = Number(b.maxDevices);
      if (!Number.isInteger(n) || n < 1 || n > 100) throw error(400, 'Max devices: 1–100');
      patch.maxDevices = n;
    }
    if (b.googleClientIds !== undefined) patch.googleClientIds = ids(b.googleClientIds);
    if (b.appleClientIds !== undefined) patch.appleClientIds = ids(b.appleClientIds);
    if (b.publicUrl !== undefined) {
      const u = String(b.publicUrl || '').trim().replace(/\/+$/, '');
      if (u && !/^https:\/\/[A-Za-z0-9.-]+(:\d+)?$/.test(u)) throw error(400, 'Public URL must look like https://opsvpn.live');
      patch.publicUrl = u;
    }
    store.setSignup(patch);
    audit(req, 'signup.settings', undefined, true, Object.keys(patch).join(','));
    return { ...cfg(), appleRedirectUri: cfg().publicUrl ? appleRedirectUri() : null, accounts: summarize(store.accounts) };
  });

  app.get('/api/app-accounts', async () => store.accounts);

  /** Used by the customer portal (portal.ts). */
  return {
    requireSignup,
    usernameFree,
    createOnNodes,
    vpnPassword,
    signupLimited: (ip: string) => signupIpLimiter.blocked(ip),
    signupCounted: (ip: string) => signupIpLimiter.fail(ip),
    /** Redeems a one-time code from a finished Google / Apple web sign-in. */
    consumeCode(code: string) {
      const entry = oneTimeCodes.get(code);
      oneTimeCodes.delete(code);
      return entry && entry.expires >= Date.now() ? entry : null;
    },
  };
}

function summarize(accounts: readonly AppAccount[]) {
  const c = { total: accounts.length, password: 0, google: 0, apple: 0 };
  for (const a of accounts) c[a.provider]++;
  return c;
}
