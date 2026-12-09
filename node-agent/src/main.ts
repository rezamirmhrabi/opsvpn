import Fastify from 'fastify';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import { Pool } from 'pg';
import { AGENT_VERSION, createAdmin } from './admin';

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.AGENT_PORT || 9443);
const HOST = process.env.AGENT_HOST || '127.0.0.1';
const AGENT_SECRET = process.env.AGENT_SECRET || '';
const DOMAIN = process.env.DOMAIN || 'opsvpn.tech';
const ENABLE_HTTPS_PROXY = process.env.ENABLE_HTTPS_PROXY !== '0';
const PROXY_PORT = Number(process.env.PROXY_PORT || 9444);
const PROXY_ALLOWED_PORTS = new Set(
  (process.env.PROXY_ALLOWED_PORTS || '80,443,8080,8443')
    .split(',')
    .map((p) => Number(p.trim()))
    .filter((p) => Number.isInteger(p) && p > 0 && p < 65536),
);
const SERVERS_JSON_PATH = process.env.SERVERS_JSON_PATH || '/etc/opsvpn/servers.json';
const TLS_CERT_PATH = process.env.TLS_CERT_PATH || `/etc/letsencrypt/live/${DOMAIN}/fullchain.pem`;
const TLS_KEY_PATH = process.env.TLS_KEY_PATH || `/etc/letsencrypt/live/${DOMAIN}/privkey.pem`;
const WG_IF = process.env.WG_INTERFACE || 'wg0';
const WG_CONF = process.env.WG_CONF_PATH || '/etc/wireguard/wg0.conf';
const WG_PUB_PATH = process.env.WG_PUB_PATH || '/etc/wireguard/server.pub';
const WG_PORT = Number(process.env.WG_PORT || 51820);
const WG_PREFIX = process.env.WG_PREFIX || '10.40';
const WG_RECONCILE_SEC = Math.max(15, Number(process.env.WG_RECONCILE_SEC || 60));
const WG_PRUNE_LEGACY_ORPHANS = process.env.WG_PRUNE_LEGACY_ORPHANS === '1';
const DNS_IP = process.env.DNS_IP || '10.99.0.1';
const OVPN_CLIENTS_DIR = process.env.OVPN_CLIENTS_DIR || '/root/opsvpn/clients';
const NODE_ID = process.env.NODE_ID || 'de1';
const NODE_NAME = process.env.NODE_NAME || 'Germany - Frankfurt';
const NODE_COUNTRY = process.env.NODE_COUNTRY || 'DE';
const NODE_CITY = process.env.NODE_CITY || 'Frankfurt';
// Admin API for the OpsVPN panel (https://<node>:PROXY_PORT/admin/v1). Empty = disabled.
const PANEL_TOKEN = process.env.PANEL_TOKEN || '';
const PANEL_ALLOWED_IPS = (process.env.PANEL_ALLOWED_IPS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const TRAFFIC_SAMPLE_SEC = Math.max(60, Number(process.env.TRAFFIC_SAMPLE_SEC || 300));
const RADIUS_PG_URL =
  process.env.RADIUS_DATABASE_URL ||
  'postgresql://radius:changeme@127.0.0.1:5432/radius';

const MAX_BODY_BYTES = 16 * 1024;
const MAX_USERNAME_LEN = 64;
const MAX_DEVICE_ID_LEN = 128;
const ACCESS_TTL_SEC = 30 * 24 * 3600;
const REFRESH_TTL_SEC = 30 * 24 * 3600;

if (!AGENT_SECRET || AGENT_SECRET.length < 16) {
  console.error('FATAL: AGENT_SECRET must be set (>= 16 chars)');
  process.exit(1);
}

/** Separate keys derived from AGENT_SECRET so the admin secret is never used directly to sign client tokens. */
function deriveKey(purpose: string): Buffer {
  return crypto.createHmac('sha256', AGENT_SECRET).update(`opsvpn:${purpose}:v1`).digest();
}
const CLIENT_JWT_KEY = deriveKey('client-jwt');
const PASSWORD_FP_KEY = deriveKey('password-fingerprint');

const pool = new Pool({ connectionString: RADIUS_PG_URL });

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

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

/** Counts failed authentication attempts per key inside a sliding window. */
class FailureLimiter {
  private readonly entries = new Map<string, { count: number; resetAt: number }>();
  constructor(
    private readonly maxFailures: number,
    private readonly windowMs: number,
  ) {
    setInterval(() => {
      const now = Date.now();
      for (const [k, v] of this.entries) if (v.resetAt <= now) this.entries.delete(k);
    }, 60_000).unref();
  }
  isBlocked(key: string): boolean {
    const e = this.entries.get(key);
    return !!e && e.resetAt > Date.now() && e.count >= this.maxFailures;
  }
  fail(key: string): void {
    const now = Date.now();
    const e = this.entries.get(key);
    if (!e || e.resetAt <= now) {
      this.entries.set(key, { count: 1, resetAt: now + this.windowMs });
    } else {
      e.count++;
    }
  }
}

// 20 wrong passwords per IP / 15 min, 50 per username / 15 min (distributed guessing guard)
const ipLimiter = new FailureLimiter(20, 15 * 60_000);
const userLimiter = new FailureLimiter(50, 15 * 60_000);

function timingSafeMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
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

// ----------------------------------------------------------------------------
// WireGuard peer labels
//
// v2 labels: "v2.<b64url(username)>.<b64url(deviceId)>". base64url never
// contains '.', so a label maps to exactly one (username, deviceId) pair and
// one user can never overwrite or delete another user's peer.
//
// Legacy labels ("<user>-<device>", created before v2 and by the old
// opsvpn-wg CLI) are ambiguous; they are only touched when exactly one
// existing RADIUS user could own them. New CLI peers use "cli.<name>".
// ----------------------------------------------------------------------------

function v2UserPrefix(username: string): string {
  return `v2.${b64UrlEncode(username)}.`;
}

function v2Label(username: string, deviceId: string): string {
  return `${v2UserPrefix(username)}${b64UrlEncode(deviceId)}`;
}

function parseV2Label(label: string): { username: string; deviceId: string } | null {
  const m = /^v2\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(label);
  if (!m) return null;
  return {
    username: b64UrlDecode(m[1]).toString('utf8'),
    deviceId: b64UrlDecode(m[2]).toString('utf8'),
  };
}

function legacySanitize(value: string): string {
  return value.replace(/[^A-Za-z0-9_-]/g, '');
}

function legacyLabel(username: string, deviceId: string): string {
  return `${legacySanitize(username)}-${legacySanitize(deviceId).slice(0, 24)}`;
}

function isLegacyLabel(label: string): boolean {
  return !label.startsWith('v2.') && !label.startsWith('cli.');
}

/** Existing RADIUS users that could have produced this legacy label. */
function legacyOwnerCandidates(label: string, usernames: Iterable<string>): string[] {
  const out: string[] = [];
  for (const u of usernames) {
    const clean = legacySanitize(u);
    if (clean && label.startsWith(`${clean}-`)) out.push(u);
  }
  return out;
}

function listPeerLabels(conf: string): string[] {
  const labels: string[] = [];
  for (const line of conf.split('\n')) {
    const m = /^# client: (.+)$/.exec(line.trim());
    if (m) labels.push(m[1]);
  }
  return labels;
}

function isValidWgKey(key: string): boolean {
  return /^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/.test(key.trim());
}

function validateIdentity(username: unknown, deviceId: unknown): string | null {
  if (typeof username !== 'string' || !username || username.length > MAX_USERNAME_LEN) {
    return 'Invalid username';
  }
  if (typeof deviceId !== 'string' || !deviceId || deviceId.length > MAX_DEVICE_ID_LEN) {
    return `Invalid deviceId (1-${MAX_DEVICE_ID_LEN} chars)`;
  }
  if (/[\r\n]/.test(username) || /[\r\n]/.test(deviceId)) return 'Invalid characters';
  return null;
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

/**
 * Applies wg0.conf to the live interface, the same way `opsvpn-wg` and the
 * wg-quick docs do: `wg syncconf wg0 <(wg-quick strip wg0)`. The process
 * substitution is a real pipe that `wg` can read. A temp file in /run did not
 * work: `wg` got "fopen: Permission denied" there, and Node's own stdin
 * pipes are sockets that /dev/stdin cannot open.
 */
async function reloadWireGuard(): Promise<void> {
  if (!/^[A-Za-z0-9_.-]+$/.test(WG_IF)) throw new Error(`Invalid WG_INTERFACE: ${WG_IF}`);
  try {
    await execFileAsync('bash', ['-c', 'wg syncconf "$1" <(wg-quick strip "$1")', 'opsvpn-reload', WG_IF]);
  } catch (err) {
    const stderr = (err as { stderr?: string }).stderr?.trim();
    throw new Error(`WireGuard reload failed: ${stderr || (err as Error).message}`);
  }
}

function removePeerBlock(conf: string, label: string): string {
  const lines = conf.split('\n');
  const out: string[] = [];
  let skip = false;
  for (const line of lines) {
    if (line.trim() === `# client: ${label}`) {
      skip = true;
      continue;
    }
    if (skip && line.trim() === `# end: ${label}`) {
      skip = false;
      continue;
    }
    if (!skip) out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n');
}

async function writeWgConf(conf: string): Promise<void> {
  const tmp = `${WG_CONF}.tmp-${process.pid}`;
  await fs.writeFile(tmp, conf, { mode: 0o600 });
  await fs.rename(tmp, WG_CONF);
}

// ----------------------------------------------------------------------------
// RADIUS user lookups
// ----------------------------------------------------------------------------

interface RadiusUser {
  password: string;
  maxDevices: number;
}

async function loadRadiusUser(username: string): Promise<RadiusUser | null> {
  const res = await pool.query<{ attribute: string; value: string }>(
    `SELECT attribute, value FROM radcheck
     WHERE username = $1 AND attribute IN ('Cleartext-Password', 'Simultaneous-Use')`,
    [username],
  );
  const passRow = res.rows.find((r) => r.attribute === 'Cleartext-Password');
  if (!passRow) return null;
  // Disabled or expired accounts (set from the panel) cannot log in or use tokens.
  if (await admin.isInactive(username)) return null;
  const maxRow = res.rows.find((r) => r.attribute === 'Simultaneous-Use');
  const maxDevices = maxRow ? Math.max(1, Number(maxRow.value) || 5) : 5;
  return { password: passRow.value, maxDevices };
}

async function listRadiusUsernames(): Promise<Set<string>> {
  const res = await pool.query<{ username: string }>(
    `SELECT DISTINCT username FROM radcheck WHERE attribute = 'Cleartext-Password'`,
  );
  return new Set(res.rows.map((r) => r.username));
}

async function verifyRadiusUser(
  username: string,
  password: string,
): Promise<{ valid: boolean; maxDevices: number }> {
  const user = username ? await loadRadiusUser(username) : null;
  if (!user || !timingSafeMatch(password, user.password)) {
    return { valid: false, maxDevices: 5 };
  }
  return { valid: true, maxDevices: user.maxDevices };
}

/** Short-lived cache of successful proxy logins so every CONNECT does not hit PostgreSQL. */
const proxyAuthCache = new Map<string, number>();
setInterval(() => {
  const now = Date.now();
  for (const [k, exp] of proxyAuthCache) if (exp <= now) proxyAuthCache.delete(k);
}, 60_000).unref();

type AuthOutcome = { ok: true; maxDevices: number } | { ok: false; reason: 'invalid' | 'rate_limited' };

/** Password check with per-IP / per-user brute-force limiting. */
async function checkPassword(
  ip: string,
  username: string,
  password: string,
  useCache = false,
): Promise<AuthOutcome> {
  const cacheKey = useCache
    ? crypto.createHash('sha256').update(`${username}\0${password}`).digest('hex')
    : '';
  if (useCache && (proxyAuthCache.get(cacheKey) ?? 0) > Date.now()) {
    return { ok: true, maxDevices: 0 };
  }
  if (ipLimiter.isBlocked(ip) || (username && userLimiter.isBlocked(username))) {
    return { ok: false, reason: 'rate_limited' };
  }
  const verified = await verifyRadiusUser(username, password).catch(() => ({
    valid: false,
    maxDevices: 5,
  }));
  if (!verified.valid) {
    ipLimiter.fail(ip);
    if (username) userLimiter.fail(username);
    return { ok: false, reason: 'invalid' };
  }
  if (useCache) proxyAuthCache.set(cacheKey, Date.now() + 60_000);
  return { ok: true, maxDevices: verified.maxDevices };
}

function passwordFingerprint(password: string): string {
  return crypto.createHmac('sha256', PASSWORD_FP_KEY).update(password).digest('hex').slice(0, 24);
}

// ----------------------------------------------------------------------------
// WireGuard peer management
// ----------------------------------------------------------------------------

async function registerWgPeerInternal(
  username: string,
  deviceId: string,
  publicKey: string,
  maxDevices?: number,
) {
  const label = v2Label(username, deviceId);
  const legacy = legacyLabel(username, deviceId);
  const usernames = await listRadiusUsernames().catch(() => null);

  return wgMutex.run(async () => {
    const serverPublicKey = (await fs.readFile(WG_PUB_PATH, 'utf8')).trim();
    let conf = await fs.readFile(WG_CONF, 'utf8');
    const labels = listPeerLabels(conf);

    if (typeof maxDevices === 'number' && maxDevices > 0) {
      const prefix = v2UserPrefix(username);
      const others = labels.filter((l) => l.startsWith(prefix) && l !== label);
      if (others.length >= maxDevices) {
        throw new HttpError(403, `DEVICE_LIMIT:${maxDevices}`);
      }
    }

    conf = removePeerBlock(conf, label);
    // Migrate this device's pre-v2 peer, but only when the legacy label
    // cannot belong to a different user.
    if (usernames && labels.includes(legacy)) {
      const owners = legacyOwnerCandidates(legacy, usernames);
      if (owners.length === 1 && owners[0] === username) {
        conf = removePeerBlock(conf, legacy);
      }
    }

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

    const original = await fs.readFile(WG_CONF, 'utf8');
    await writeWgConf(conf.trimEnd() + '\n' + block);
    try {
      await reloadWireGuard();
    } catch (err) {
      // Keep wg0.conf in step with the live interface.
      await writeWgConf(original);
      throw err;
    }

    return {
      label,
      assignedIp: `${assignedIp}/32`,
      serverPublicKey,
      presharedKey,
      endpoint: `${DOMAIN}:${WG_PORT}`,
      dns: DNS_IP,
      // ::/0 keeps client IPv6 inside the tunnel (the node has IPv6 off, so it
      // is dropped there instead of leaking around the VPN).
      allowedIps: ['0.0.0.0/0', '::/0'],
      mtu: 1420,
      persistentKeepalive: 25,
    };
  });
}

async function removeWgPeerInternal(username: string, deviceId: string) {
  const label = v2Label(username, deviceId);
  const legacy = legacyLabel(username, deviceId);
  const usernames = await listRadiusUsernames().catch(() => null);
  return wgMutex.run(async () => {
    const conf = await fs.readFile(WG_CONF, 'utf8');
    let updated = removePeerBlock(conf, label);
    if (usernames) {
      const owners = legacyOwnerCandidates(legacy, usernames);
      if (owners.length === 1 && owners[0] === username) {
        updated = removePeerBlock(updated, legacy);
      }
    }
    if (updated !== conf) {
      await writeWgConf(updated);
      await reloadWireGuard();
    }
    return { removed: updated !== conf, label };
  });
}

/** Removes every WireGuard peer of a user (used when the user is deleted). */
async function removeAllWgPeersOfUser(username: string, remainingUsers: Set<string>) {
  if (!fsSync.existsSync(WG_CONF)) return [];
  return wgMutex.run(async () => {
    const conf = await fs.readFile(WG_CONF, 'utf8');
    const prefix = v2UserPrefix(username);
    const candidates = new Set([...remainingUsers, username]);
    let updated = conf;
    const removed: string[] = [];
    for (const label of listPeerLabels(conf)) {
      let drop = label.startsWith(prefix);
      if (!drop && isLegacyLabel(label)) {
        const owners = legacyOwnerCandidates(label, candidates);
        drop = owners.length === 1 && owners[0] === username;
      }
      if (drop) {
        updated = removePeerBlock(updated, label);
        removed.push(label);
      }
    }
    if (removed.length) {
      await writeWgConf(updated);
      await reloadWireGuard();
    }
    return removed;
  });
}

/**
 * Periodically drops WireGuard peers whose RADIUS user no longer exists, so
 * `opsvpn-user del` (any version) also revokes WireGuard access.
 */
async function reconcileWgPeers(): Promise<void> {
  if (!fsSync.existsSync(WG_CONF)) return;
  let users: Set<string>;
  let activeUsers: Set<string>;
  try {
    users = await listRadiusUsernames();
    activeUsers = await admin.listActiveUsernames();
  } catch (err) {
    app.log.warn({ err }, 'WireGuard reconcile skipped: RADIUS DB unavailable');
    return;
  }
  await wgMutex.run(async () => {
    const conf = await fs.readFile(WG_CONF, 'utf8');
    let updated = conf;
    const removed: string[] = [];
    const orphanLegacy: string[] = [];
    for (const label of listPeerLabels(conf)) {
      const parsed = parseV2Label(label);
      if (parsed) {
        if (!activeUsers.has(parsed.username)) {
          updated = removePeerBlock(updated, label);
          removed.push(label);
        }
      } else if (isLegacyLabel(label) && legacyOwnerCandidates(label, users).length === 0) {
        if (WG_PRUNE_LEGACY_ORPHANS) {
          updated = removePeerBlock(updated, label);
          removed.push(label);
        } else {
          orphanLegacy.push(label);
        }
      }
    }
    if (removed.length) {
      await writeWgConf(updated);
      await reloadWireGuard();
      app.log.info({ removed }, 'Revoked WireGuard peers of deleted, disabled or expired users');
    }
    if (orphanLegacy.length) {
      const key = orphanLegacy.join(',');
      if (key !== lastOrphanReport) {
        lastOrphanReport = key;
        app.log.warn(
          { orphanLegacy },
          'Legacy WireGuard peers without a matching RADIUS user (remove with opsvpn-wg del, or set WG_PRUNE_LEGACY_ORPHANS=1)',
        );
      }
    }
  });
}
let lastOrphanReport = '';

// ----------------------------------------------------------------------------
// Internal agent API (127.0.0.1:9443, X-OpsVPN-Agent-Secret)
// ----------------------------------------------------------------------------

const app = Fastify({ logger: true, bodyLimit: MAX_BODY_BYTES });

const admin = createAdmin({
  pool,
  log: app.log,
  domain: DOMAIN,
  wgIf: WG_IF,
  wgConf: WG_CONF,
  serversJsonPath: SERVERS_JSON_PATH,
  panelToken: PANEL_TOKEN,
  panelAllowedIps: PANEL_ALLOWED_IPS,
  wgMutex,
  listPeerLabels,
  parseV2Label,
  removePeerBlock,
  writeWgConf,
  reloadWireGuard,
  removeAllWgPeersOfUser,
  listRadiusUsernames,
  reconcileWgPeers,
  readJsonBody,
  sendJson,
  clientIp,
  ipLimiter,
  HttpError,
  listUserDevices: (username) => listDevicesOf(username, null),
  revokeUserDevice: async (username, deviceId) => {
    const invalid = validateIdentity(username, deviceId);
    if (invalid) throw new HttpError(400, invalid);
    await removeDevice(username, deviceId);
  },
});

app.addHook('onRequest', async (req, reply) => {
  const secret = req.headers['x-opsvpn-agent-secret'];
  if (typeof secret !== 'string' || !timingSafeMatch(secret, AGENT_SECRET)) {
    return reply.code(401).send({ error: 'Unauthorized agent request' });
  }
});

app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
  if (err instanceof HttpError) {
    return reply.code(err.status).send({ error: err.message });
  }
  if (err.statusCode && err.statusCode < 500) {
    return reply.code(err.statusCode).send({ error: err.message });
  }
  app.log.error(err);
  return reply.code(500).send({ error: 'Internal agent error' });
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
    version: AGENT_VERSION,
    wgPeers,
    radiusOnline,
    load1m: Number(loadAvg.toFixed(2)),
  };
});

app.post<{
  Body: { username: string; deviceId: string; publicKey: string };
}>('/agent/v1/wireguard/peers', async (req, reply) => {
  const { username, deviceId, publicKey } = req.body || ({} as never);
  const invalid = validateIdentity(username, deviceId);
  if (invalid || typeof publicKey !== 'string' || !isValidWgKey(publicKey)) {
    return reply.code(400).send({ error: invalid || 'Invalid WireGuard publicKey' });
  }
  return registerWgPeerInternal(username, deviceId, publicKey);
});

app.delete<{
  Params: { username: string; deviceId: string };
}>('/agent/v1/wireguard/peers/:username/:deviceId', async (req, reply) => {
  const invalid = validateIdentity(req.params.username, req.params.deviceId);
  if (invalid) return reply.code(400).send({ error: invalid });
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
    return reply.code(404).send({ error: `OpenVPN ${transport} profile not found` });
  }
});

app.post<{
  Body: { username: string; password: string; maxDevices?: number };
}>('/agent/v1/radius/users', async (req, reply) => {
  const { username, password, maxDevices = 5 } = req.body || ({} as never);
  if (
    typeof username !== 'string' ||
    !username ||
    username.length > MAX_USERNAME_LEN ||
    typeof password !== 'string' ||
    !password ||
    !Number.isInteger(maxDevices) ||
    maxDevices < 1
  ) {
    return reply.code(400).send({ error: 'username, password and a positive maxDevices are required' });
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
  const { username } = req.params;
  await pool.query('DELETE FROM radcheck WHERE username = $1', [username]);
  await pool.query('DELETE FROM radreply WHERE username = $1', [username]);
  await pool.query('DELETE FROM opsvpn_devices WHERE username = $1', [username]).catch(() => undefined);
  const remaining = await listRadiusUsernames();
  const removedPeers = await removeAllWgPeersOfUser(username, remaining);
  return { deleted: true, username, removedWireGuardPeers: removedPeers.length };
});

app.post<{
  Body: { username: string; password: string };
}>('/agent/v1/radius/verify', async (req, reply) => {
  const { username, password } = req.body || ({} as never);
  if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
    return reply.code(400).send({ error: 'username and password are required' });
  }
  return verifyRadiusUser(username, password);
});

app.post('/agent/v1/wireguard/reconcile', async () => {
  await reconcileWgPeers();
  return { reconciled: true };
});

// ----------------------------------------------------------------------------
// Client tokens
// ----------------------------------------------------------------------------

interface ClientClaims {
  sub: string;
  username: string;
  maxDevices: number;
  typ: 'access' | 'refresh';
  pfp: string;
  exp: number;
  /** The device this session belongs to (absent for older clients). */
  did?: string;
}

function signClientJwt(
  payload: { username: string; maxDevices: number; pfp: string; did?: string },
  typ: ClientClaims['typ'],
  ttlSec: number,
): string {
  const header = b64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const claims: ClientClaims = {
    sub: payload.username,
    username: payload.username,
    maxDevices: payload.maxDevices,
    typ,
    pfp: payload.pfp,
    exp: Math.floor(Date.now() / 1000) + ttlSec,
    ...(payload.did ? { did: payload.did } : {}),
  };
  const body = b64UrlEncode(JSON.stringify(claims));
  const sig = b64UrlEncode(crypto.createHmac('sha256', CLIENT_JWT_KEY).update(`${header}.${body}`).digest());
  return `${header}.${body}.${sig}`;
}

function verifyClientJwt(token: string, typ: ClientClaims['typ']): ClientClaims | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const expected = b64UrlEncode(
    crypto.createHmac('sha256', CLIENT_JWT_KEY).update(`${parts[0]}.${parts[1]}`).digest(),
  );
  if (!timingSafeMatch(parts[2], expected)) return null;
  try {
    const data = JSON.parse(b64UrlDecode(parts[1]).toString('utf8')) as ClientClaims;
    if (!data.exp || data.exp < Math.floor(Date.now() / 1000)) return null;
    if (data.typ !== typ || typeof data.username !== 'string' || typeof data.pfp !== 'string') {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

/**
 * Validates a token against the live RADIUS DB: deleted users and users whose
 * password changed are rejected immediately, not after the token expires.
 */
async function authenticateToken(
  token: string,
  typ: ClientClaims['typ'],
): Promise<{ username: string; user: RadiusUser; deviceId: string | null } | 'device_removed' | null> {
  const claims = verifyClientJwt(token, typ);
  if (!claims) return null;
  const user = await loadRadiusUser(claims.username);
  if (!user) return null;
  if (!timingSafeMatch(claims.pfp, passwordFingerprint(user.password))) return null;
  // A device removed from the account loses its sessions at once.
  if (claims.did && !(await touchDevice(claims.username, claims.did))) return 'device_removed';
  return { username: claims.username, user, deviceId: claims.did ?? null };
}

function issueSession(username: string, user: RadiusUser, deviceId?: string | null) {
  const payload = { username, maxDevices: user.maxDevices, pfp: passwordFingerprint(user.password), did: deviceId || undefined };
  return {
    accessToken: signClientJwt(payload, 'access', ACCESS_TTL_SEC),
    refreshToken: signClientJwt(payload, 'refresh', REFRESH_TTL_SEC),
    expiresAt: new Date(Date.now() + ACCESS_TTL_SEC * 1000).toISOString(),
    user: {
      id: username,
      username,
      maxDevices: user.maxDevices,
      // Native IKEv2/OpenVPN/OpenConnect engines authenticate against RADIUS directly.
      vpnPassword: user.password,
    },
  };
}

// ----------------------------------------------------------------------------
// Devices signed in to an account (apps send deviceId/deviceName/platform)
// ----------------------------------------------------------------------------

const DEVICE_PLATFORMS = new Set(['android', 'ios', 'windows', 'macos', 'linux', 'chrome', 'firefox', 'edge']);

/** Device fields from a request body, or null when the client sent none / invalid ones. */
function deviceFromBody(body: { deviceId?: unknown; deviceName?: unknown; platform?: unknown }) {
  const id = body.deviceId;
  if (typeof id !== 'string' || !/^[A-Za-z0-9._-]{8,64}$/.test(id)) return null;
  const rawName = typeof body.deviceName === 'string' ? body.deviceName : '';
  const name = rawName.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 60);
  const platform = typeof body.platform === 'string' && DEVICE_PLATFORMS.has(body.platform) ? body.platform : '';
  return { id, name, platform };
}

async function upsertDevice(username: string, d: { id: string; name: string; platform: string }) {
  await pool.query(
    `INSERT INTO opsvpn_devices (username, device_id, name, platform) VALUES ($1, $2, $3, $4)
     ON CONFLICT (username, device_id) DO UPDATE
       SET name = CASE WHEN EXCLUDED.name <> '' THEN EXCLUDED.name ELSE opsvpn_devices.name END,
           platform = CASE WHEN EXCLUDED.platform <> '' THEN EXCLUDED.platform ELSE opsvpn_devices.platform END,
           last_seen = now()
       WHERE NOT opsvpn_devices.revoked`,
    [username, d.id, d.name, d.platform],
  );
}

async function isDeviceRevoked(username: string, deviceId: string): Promise<boolean> {
  const r = await pool
    .query(`SELECT 1 FROM opsvpn_devices WHERE username = $1 AND device_id = $2 AND revoked`, [username, deviceId])
    .catch(() => null);
  return !!r && (r.rowCount ?? 0) > 0;
}

const lastTouch = new Map<string, number>();
/** True if the device is still on the account; refreshes last_seen at most once a minute. */
async function touchDevice(username: string, deviceId: string): Promise<boolean> {
  const key = `${username}\n${deviceId}`;
  const now = Date.now();
  if ((lastTouch.get(key) ?? 0) > now - 60_000) return true;
  const res = await pool
    .query(`UPDATE opsvpn_devices SET last_seen = now() WHERE username = $1 AND device_id = $2 AND NOT revoked`, [username, deviceId])
    .catch(() => null);
  if (!res) return true; // database hiccup: do not sign everyone out
  if (res.rowCount === 0) {
    lastTouch.delete(key);
    return false;
  }
  if (lastTouch.size > 50_000) lastTouch.clear();
  lastTouch.set(key, now);
  return true;
}

async function listDevicesOf(username: string, currentId: string | null) {
  const rows = await pool.query<{ device_id: string; name: string; platform: string; created_at: Date; last_seen: Date }>(
    `SELECT device_id, name, platform, created_at, last_seen FROM opsvpn_devices
      WHERE username = $1 AND NOT revoked ORDER BY last_seen DESC LIMIT 100`,
    [username],
  );
  let wgIds = new Set<string>();
  try {
    const conf = await fs.readFile(WG_CONF, 'utf8');
    wgIds = new Set(
      listPeerLabels(conf)
        .map((l) => parseV2Label(l))
        .filter((p): p is { username: string; deviceId: string } => !!p && p.username === username)
        .map((p) => p.deviceId),
    );
  } catch {
    // no WireGuard on this node
  }
  const devices = rows.rows.map((r) => ({
    deviceId: r.device_id,
    name: r.name,
    platform: r.platform,
    createdAt: r.created_at.toISOString(),
    lastSeen: r.last_seen.toISOString(),
    current: r.device_id === currentId,
    wireguard: wgIds.has(r.device_id),
  }));
  // WireGuard peers of devices that signed in before device tracking existed
  for (const id of wgIds) {
    if (!devices.some((d) => d.deviceId === id)) {
      devices.push({ deviceId: id, name: '', platform: '', createdAt: '', lastSeen: '', current: id === currentId, wireguard: true });
    }
  }
  return devices;
}

async function removeDevice(username: string, deviceId: string) {
  await pool.query(
    `INSERT INTO opsvpn_devices (username, device_id, revoked) VALUES ($1, $2, true)
     ON CONFLICT (username, device_id) DO UPDATE SET revoked = true`,
    [username, deviceId],
  );
  lastTouch.delete(`${username}\n${deviceId}`);
  if (fsSync.existsSync(WG_CONF)) await removeWgPeerInternal(username, deviceId);
}

// ----------------------------------------------------------------------------
// Public HTTPS API (:9444)
// ----------------------------------------------------------------------------

async function getPublicServersList() {
  const loadAvg = Math.min(100, Math.round(os.loadavg()[0] * 10 + 10));
  let serversPayload: unknown = [
    {
      id: NODE_ID,
      name: NODE_NAME,
      countryCode: NODE_COUNTRY,
      city: NODE_CITY,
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
    // Keep the default server payload if the custom JSON fails to parse
  }
  return serversPayload;
}

async function readJsonBody<T>(req: http.IncomingMessage): Promise<T> {
  const declared = Number(req.headers['content-length'] || 0);
  if (declared > MAX_BODY_BYTES) throw new HttpError(413, 'Request body too large');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.from(chunk);
    size += buf.length;
    if (size > MAX_BODY_BYTES) {
      req.destroy();
      throw new HttpError(413, 'Request body too large');
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {} as T;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') throw new Error('not an object');
    return parsed as T;
  } catch {
    throw new HttpError(400, 'Invalid JSON body');
  }
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  });
  res.end(JSON.stringify(payload));
}

function clientIp(req: http.IncomingMessage): string {
  return req.socket.remoteAddress || 'unknown';
}

function parseBasicAuth(header: string | undefined): { username: string; password: string } | null {
  if (!header || !header.startsWith('Basic ')) return null;
  const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
  const sep = decoded.indexOf(':');
  if (sep < 0) return null;
  return { username: decoded.slice(0, sep), password: decoded.slice(sep + 1) };
}

async function handlePublicClientApi(
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<boolean> {
  const parsed = new URL(req.url || '/', `https://${DOMAIN}:${PROXY_PORT}`);
  const path = parsed.pathname;
  const ip = clientIp(req);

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
    const creds = parseBasicAuth(req.headers.authorization);
    const outcome = creds
      ? await checkPassword(ip, creds.username, creds.password)
      : ({ ok: false, reason: 'invalid' } as const);
    if (!outcome.ok) {
      if (outcome.reason === 'rate_limited') {
        sendJson(res, 429, { message: 'Too many failed attempts, try again later' });
      } else {
        res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="OpsVPN"' });
        res.end('Unauthorized');
      }
      return true;
    }
    sendJson(res, 200, await getPublicServersList());
    return true;
  }

  if (!path.startsWith('/api/v1/')) return false;

  if (req.method === 'POST' && path === '/api/v1/auth/login') {
    const body = await readJsonBody<{ username?: unknown; password?: unknown; deviceId?: unknown; deviceName?: unknown; platform?: unknown }>(req);
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!username || !password || username.length > MAX_USERNAME_LEN) {
      sendJson(res, 400, { message: 'username and password are required' });
      return true;
    }
    const outcome = await checkPassword(ip, username, password);
    if (!outcome.ok) {
      sendJson(
        res,
        outcome.reason === 'rate_limited' ? 429 : 401,
        {
          message:
            outcome.reason === 'rate_limited'
              ? 'Too many failed attempts, try again later'
              : 'Invalid credentials',
        },
      );
      return true;
    }
    const user = await loadRadiusUser(username);
    if (!user) {
      sendJson(res, 401, { message: 'Invalid credentials' });
      return true;
    }
    const device = deviceFromBody(body);
    if (device && (await isDeviceRevoked(username, device.id))) {
      sendJson(res, 401, { message: 'This device was removed from the account', code: 'device_removed' });
      return true;
    }
    if (device) await upsertDevice(username, device).catch((err) => app.log.warn({ err }, 'Device upsert failed'));
    sendJson(res, 200, issueSession(username, user, device?.id));
    return true;
  }

  if (req.method === 'POST' && path === '/api/v1/auth/refresh') {
    const body = await readJsonBody<{ refreshToken?: unknown }>(req);
    const session =
      typeof body.refreshToken === 'string'
        ? await authenticateToken(body.refreshToken, 'refresh')
        : null;
    if (session === 'device_removed') {
      sendJson(res, 401, { message: 'This device was removed from the account', code: 'device_removed' });
      return true;
    }
    if (!session) {
      sendJson(res, 401, { message: 'Invalid or expired refresh token' });
      return true;
    }
    sendJson(res, 200, issueSession(session.username, session.user, session.deviceId));
    return true;
  }

  // All remaining /api/v1/* endpoints require a valid, non-revoked Bearer token
  const bearer = req.headers.authorization;
  const session =
    bearer && bearer.startsWith('Bearer ') ? await authenticateToken(bearer.slice(7), 'access') : null;
  if (session === 'device_removed') {
    sendJson(res, 401, { message: 'This device was removed from the account', code: 'device_removed' });
    return true;
  }
  if (!session) {
    sendJson(res, 401, { message: 'Unauthorized' });
    return true;
  }
  const { username, user } = session;

  if (req.method === 'GET' && path === '/api/v1/auth/me') {
    const meta = await pool
      .query<{ expires_at: Date | null; created_at: Date | null }>(
        `SELECT expires_at, created_at FROM opsvpn_user_meta WHERE username = $1`,
        [username],
      )
      .catch(() => null);
    const row = meta?.rows[0];
    sendJson(res, 200, {
      id: username,
      username,
      maxDevices: user.maxDevices,
      accountExpiresAt: row?.expires_at ? row.expires_at.toISOString() : null,
      createdAt: row?.created_at ? row.created_at.toISOString() : null,
    });
    return true;
  }

  if (req.method === 'GET' && path === '/api/v1/servers') {
    sendJson(res, 200, await getPublicServersList());
    return true;
  }

  if (req.method === 'POST' && path === '/api/v1/devices/wireguard/register') {
    const body = await readJsonBody<{ deviceId?: unknown; publicKey?: unknown; deviceName?: unknown; platform?: unknown }>(req);
    const invalid = validateIdentity(username, body.deviceId);
    if (invalid || typeof body.publicKey !== 'string' || !isValidWgKey(body.publicKey)) {
      sendJson(res, 400, { message: invalid || 'Invalid WireGuard publicKey' });
      return true;
    }
    const peer = await registerWgPeerInternal(
      username,
      body.deviceId as string,
      body.publicKey,
      user.maxDevices,
    );
    const device = deviceFromBody(body);
    if (device) await upsertDevice(username, device).catch(() => undefined);
    sendJson(res, 200, peer);
    return true;
  }

  if (req.method === 'GET' && path === '/api/v1/devices') {
    sendJson(res, 200, { devices: await listDevicesOf(username, session.deviceId), maxDevices: user.maxDevices });
    return true;
  }

  const devMatch = /^\/api\/v1\/devices\/([A-Za-z0-9._%-]{1,200})$/.exec(path);
  if (req.method === 'DELETE' && devMatch) {
    let deviceId: string;
    try {
      deviceId = decodeURIComponent(devMatch[1]);
    } catch {
      sendJson(res, 400, { message: 'Invalid deviceId' });
      return true;
    }
    const invalid = validateIdentity(username, deviceId);
    if (invalid) {
      sendJson(res, 400, { message: invalid });
      return true;
    }
    if (deviceId === session.deviceId) {
      sendJson(res, 400, { message: 'Use log out to remove this device' });
      return true;
    }
    await removeDevice(username, deviceId);
    sendJson(res, 200, { removed: true });
    return true;
  }

  const delMatch = /^\/api\/v1\/devices\/wireguard\/[^/]+\/([^/]+)$/.exec(path);
  if (req.method === 'DELETE' && delMatch) {
    let deviceId: string;
    try {
      deviceId = decodeURIComponent(delMatch[1]);
    } catch {
      sendJson(res, 400, { message: 'Invalid deviceId' });
      return true;
    }
    const invalid = validateIdentity(username, deviceId);
    if (invalid) {
      sendJson(res, 400, { message: invalid });
      return true;
    }
    sendJson(res, 200, await removeWgPeerInternal(username, deviceId));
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

// ----------------------------------------------------------------------------
// Browser proxy: destination checks
// ----------------------------------------------------------------------------

const blockedRanges = new net.BlockList();
for (const [addr, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  blockedRanges.addSubnet(addr, prefix, 'ipv4');
}
// IPv4-mapped IPv6 (::ffff:a.b.c.d) is matched by the IPv4 rules above automatically.
for (const [addr, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b::', 96],
  ['100::', 64],
  ['2001:db8::', 32],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  blockedRanges.addSubnet(addr, prefix, 'ipv6');
}

function isOwnAddress(address: string): boolean {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const iface of list || []) {
      if (iface.address === address) return true;
    }
  }
  return false;
}

function isBlockedAddress(address: string, family: number): boolean {
  return (
    blockedRanges.check(address, family === 6 ? 'ipv6' : 'ipv4') || isOwnAddress(address)
  );
}

/**
 * Resolves the destination and returns an address that is safe to connect to.
 * The proxy then connects to that exact IP, so DNS tricks (names resolving to
 * 127.0.0.1, decimal IPs, rebinding) cannot reach services on this server.
 */
async function resolveSafeTarget(host: string): Promise<{ address: string; family: number } | null> {
  const bare = host.replace(/^\[|\]$/g, '');
  if (!bare) return null;
  let addrs: { address: string; family: number }[];
  const ipFamily = net.isIP(bare);
  if (ipFamily) {
    addrs = [{ address: bare, family: ipFamily }];
  } else {
    if (bare.toLowerCase() === 'localhost' || bare.toLowerCase().endsWith('.local')) return null;
    try {
      addrs = await dns.lookup(bare, { all: true, verbatim: true });
    } catch {
      return null;
    }
  }
  if (addrs.length === 0) return null;
  if (addrs.some((a) => isBlockedAddress(a.address, a.family))) return null;
  // The node runs with IPv6 disabled, so prefer IPv4.
  return addrs.find((a) => a.family === 4) || addrs[0];
}

function proxyAuthRequired(socketOrRes: net.Socket | http.ServerResponse) {
  const body = 'HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="OpsVPN"\r\nContent-Length: 0\r\n\r\n';
  if (socketOrRes instanceof http.ServerResponse) {
    socketOrRes.writeHead(407, { 'Proxy-Authenticate': 'Basic realm="OpsVPN"', 'Content-Length': '0' });
    socketOrRes.end();
  } else {
    socketOrRes.end(body);
  }
}

async function authenticateProxy(
  req: http.IncomingMessage,
): Promise<'ok' | 'invalid' | 'rate_limited'> {
  const creds = parseBasicAuth(req.headers['proxy-authorization']);
  if (!creds) return 'invalid';
  const outcome = await checkPassword(clientIp(req), creds.username, creds.password, true);
  return outcome.ok ? 'ok' : outcome.reason;
}

const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authorization',
  'proxy-authenticate',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

function filterHeaders(headers: http.IncomingHttpHeaders): http.OutgoingHttpHeaders {
  const connectionTokens = String(headers.connection || '')
    .toLowerCase()
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  const out: http.OutgoingHttpHeaders = {};
  for (const [k, v] of Object.entries(headers)) {
    const key = k.toLowerCase();
    if (v === undefined || HOP_BY_HOP.has(key) || connectionTokens.includes(key)) continue;
    out[k] = v;
  }
  return out;
}

/** Plain http:// requests sent by the browser to the proxy (absolute-URI form). */
async function handleHttpForward(req: http.IncomingMessage, res: http.ServerResponse) {
  const auth = await authenticateProxy(req);
  if (auth === 'rate_limited') {
    res.writeHead(429, { 'Content-Type': 'text/plain' });
    res.end('Too many failed attempts');
    return;
  }
  if (auth !== 'ok') {
    proxyAuthRequired(res);
    return;
  }

  let target: URL;
  try {
    target = new URL(req.url || '');
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain' });
    res.end('Bad request');
    return;
  }
  const port = Number(target.port || 80);
  if (target.protocol !== 'http:' || !PROXY_ALLOWED_PORTS.has(port)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('Destination not allowed');
    return;
  }
  const resolved = await resolveSafeTarget(target.hostname);
  if (!resolved) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('Destination not allowed');
    return;
  }

  const upstream = http.request(
    {
      host: resolved.address,
      family: resolved.family,
      port,
      method: req.method,
      path: `${target.pathname}${target.search}`,
      headers: { ...filterHeaders(req.headers), host: target.host },
      timeout: 30_000,
    },
    (upRes) => {
      res.writeHead(upRes.statusCode || 502, filterHeaders(upRes.headers));
      upRes.pipe(res);
    },
  );
  upstream.on('timeout', () => upstream.destroy(new Error('Upstream timeout')));
  upstream.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'text/plain' });
      res.end('Bad gateway');
    } else {
      res.destroy();
    }
  });
  req.pipe(upstream);
}

function loadTlsContext() {
  return {
    cert: fsSync.readFileSync(TLS_CERT_PATH),
    key: fsSync.readFileSync(TLS_KEY_PATH),
  };
}

function startHttpsConnectProxy() {
  if (!ENABLE_HTTPS_PROXY) return;
  if (!fsSync.existsSync(TLS_CERT_PATH) || !fsSync.existsSync(TLS_KEY_PATH)) {
    app.log.warn(`HTTPS Proxy skipped: TLS files not found at ${TLS_CERT_PATH}`);
    return;
  }

  const proxyServer = https.createServer(loadTlsContext(), async (req, res) => {
    try {
      if (/^https?:\/\//i.test(req.url || '')) {
        await handleHttpForward(req, res);
        return;
      }
      if (await admin.handle(req, res)) return;
      const handled = await handlePublicClientApi(req, res);
      if (handled) return;
    } catch (err) {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (err instanceof HttpError) {
        sendJson(res, err.status, { message: err.message });
      } else {
        app.log.error(err);
        sendJson(res, 500, { message: 'Internal server error' });
      }
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('OpsVPN HTTPS API & Browser Proxy');
  });

  proxyServer.headersTimeout = 20_000;
  proxyServer.requestTimeout = 60_000;

  // Let's Encrypt renews the certificate in place; pick it up without a restart.
  let certMtime = fsSync.statSync(TLS_CERT_PATH).mtimeMs;
  setInterval(() => {
    try {
      const mtime = fsSync.statSync(TLS_CERT_PATH).mtimeMs;
      if (mtime !== certMtime) {
        proxyServer.setSecureContext(loadTlsContext());
        certMtime = mtime;
        app.log.info('Reloaded renewed TLS certificate');
      }
    } catch (err) {
      app.log.warn({ err }, 'TLS certificate reload failed');
    }
  }, 6 * 3600_000).unref();

  proxyServer.on('connect', async (req: http.IncomingMessage, clientSocket: net.Socket, head: Buffer) => {
    clientSocket.on('error', () => clientSocket.destroy());
    try {
      const auth = await authenticateProxy(req);
      if (auth === 'rate_limited') {
        clientSocket.end('HTTP/1.1 429 Too Many Requests\r\nContent-Length: 0\r\n\r\n');
        return;
      }
      if (auth !== 'ok') {
        proxyAuthRequired(clientSocket);
        return;
      }

      const target = req.url || '';
      const lastColon = target.lastIndexOf(':');
      const targetHost = lastColon > 0 ? target.slice(0, lastColon) : target;
      const targetPort = Number(lastColon > 0 ? target.slice(lastColon + 1) : 443);

      if (!Number.isInteger(targetPort) || !PROXY_ALLOWED_PORTS.has(targetPort)) {
        clientSocket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n');
        return;
      }
      const resolved = await resolveSafeTarget(targetHost);
      if (!resolved) {
        clientSocket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n');
        return;
      }

      const upstream = net.connect({ port: targetPort, host: resolved.address, family: resolved.family }, () => {
        clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head && head.length > 0) upstream.write(head);
        upstream.pipe(clientSocket);
        clientSocket.pipe(upstream);
      });
      // Connect timeout only; established tunnels may stay idle.
      upstream.setTimeout(30_000, () => upstream.destroy());
      upstream.once('connect', () => upstream.setTimeout(0));
      upstream.on('error', () => clientSocket.destroy());
      clientSocket.on('close', () => upstream.destroy());
    } catch (err) {
      app.log.error(err);
      clientSocket.destroy();
    }
  });

  proxyServer.listen(PROXY_PORT, '0.0.0.0', () => {
    app.log.info(`OpsVPN Browser HTTPS Proxy listening on :${PROXY_PORT}`);
  });
}

startHttpsConnectProxy();

const runReconcile = async () => {
  await admin.enforceUserStates().catch((err) => app.log.error({ err }, 'User state enforcement failed'));
  await reconcileWgPeers().catch((err) => app.log.error({ err }, 'WireGuard reconcile failed'));
};
const runTrafficSample = () => {
  admin.sampleWireGuardTraffic().catch((err) => app.log.error({ err }, 'WireGuard traffic sampling failed'));
};

async function initSchema(attempt = 1): Promise<void> {
  try {
    await admin.ensureSchema();
  } catch (err) {
    app.log.error({ err }, `Creating OpsVPN tables failed (attempt ${attempt}), retrying in 30 s`);
    setTimeout(() => void initSchema(attempt + 1), 30_000).unref();
  }
}

void initSchema();
setTimeout(() => void runReconcile(), 5_000).unref();
setInterval(() => void runReconcile(), WG_RECONCILE_SEC * 1000).unref();
setTimeout(runTrafficSample, 10_000).unref();
setInterval(runTrafficSample, TRAFFIC_SAMPLE_SEC * 1000).unref();

app.listen({ port: PORT, host: HOST }).catch((err) => {
  app.log.error(err);
  process.exit(1);
});
