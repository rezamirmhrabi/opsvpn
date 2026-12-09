/**
 * Admin API for the OpsVPN panel: https://<node>:9444/admin/v1/*
 *
 * Authenticated with `Authorization: Bearer <PANEL_TOKEN>` (optionally limited
 * to PANEL_ALLOWED_IPS). Manages RADIUS users (with expiry / disable via the
 * opsvpn_user_meta table), live sessions, WireGuard devices, traffic stats,
 * node health and the server list shown to the apps.
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Pool } from 'pg';

const execFileAsync = promisify(execFile);

export const AGENT_VERSION = '2.0.0';

type Logger = {
  info: (obj: unknown, msg?: string) => void;
  warn: (obj: unknown, msg?: string) => void;
  error: (obj: unknown, msg?: string) => void;
};

export interface AdminDeps {
  pool: Pool;
  log: Logger;
  domain: string;
  wgIf: string;
  wgConf: string;
  serversJsonPath: string;
  panelToken: string;
  panelAllowedIps: string[];
  wgMutex: { run<T>(fn: () => Promise<T>): Promise<T> };
  listPeerLabels(conf: string): string[];
  parseV2Label(label: string): { username: string; deviceId: string } | null;
  removePeerBlock(conf: string, label: string): string;
  writeWgConf(conf: string): Promise<void>;
  reloadWireGuard(): Promise<void>;
  removeAllWgPeersOfUser(username: string, remaining: Set<string>): Promise<string[]>;
  listRadiusUsernames(): Promise<Set<string>>;
  reconcileWgPeers(): Promise<void>;
  readJsonBody<T>(req: http.IncomingMessage): Promise<T>;
  sendJson(res: http.ServerResponse, status: number, payload: unknown): void;
  clientIp(req: http.IncomingMessage): string;
  ipLimiter: { isBlocked(key: string): boolean; fail(key: string): void };
  HttpError: new (status: number, message: string) => Error;
  /** A user's app devices with their names (the same list the apps see). */
  listUserDevices(username: string): Promise<unknown[]>;
  /** Signs a device out for good (it must sign in again as a new device). */
  revokeUserDevice(username: string, deviceId: string): Promise<void>;
}

const USERNAME_RE = /^[A-Za-z0-9._@-]{2,64}$/;

/** Sessions with no accounting update for 20 min are stale (OpenVPN sends no interim updates). */
const ONLINE_SQL = `a.acctstoptime IS NULL AND (
  COALESCE(a.acctupdatetime, a.acctstarttime) > now() - interval '20 minutes'
  OR a.framedipaddress <<= '10.20.0.0/15'::inet)`;

const PROTOCOL_SQL = `CASE
  WHEN a.framedipaddress <<= '10.10.0.0/16'::inet THEN 'ikev2'
  WHEN a.framedipaddress <<= '10.20.0.0/15'::inet THEN 'openvpn'
  WHEN a.framedipaddress <<= '10.30.0.0/16'::inet THEN 'openconnect'
  ELSE 'other' END`;

const SERVICES = [
  'opsvpn-agent',
  'freeradius',
  'postgresql',
  'unbound',
  'nftables',
  'strongswan',
  'wg-quick@wg0',
  'openvpn-server@udp',
  'openvpn-server@tcp',
  'ocserv',
  'fail2ban',
];

const WG_ACTIVE_SEC = 180;

interface PeerInfo {
  label: string;
  publicKey: string;
  ip: string;
  username: string | null;
  deviceId: string | null;
  kind: 'app' | 'cli' | 'legacy';
}

interface PeerStats {
  endpoint: string | null;
  latestHandshake: number;
  rx: number;
  tx: number;
}

export function createAdmin(deps: AdminDeps) {
  const { pool, log, HttpError } = deps;
  const bad = (msg: string) => new HttpError(400, msg);

  // --------------------------------------------------------------------------
  // Schema & enforcement
  // --------------------------------------------------------------------------

  async function ensureSchema(): Promise<void> {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS opsvpn_user_meta (
        username   TEXT PRIMARY KEY,
        disabled   BOOLEAN NOT NULL DEFAULT FALSE,
        expires_at TIMESTAMPTZ,
        note       TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS opsvpn_devices (
        username   TEXT NOT NULL,
        device_id  TEXT NOT NULL,
        name       TEXT NOT NULL DEFAULT '',
        platform   TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        last_seen  TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (username, device_id)
      );
      -- A removed device keeps a row with revoked = true, so the same app install cannot
      -- quietly sign itself back in with a saved password; it must pick a new device id.
      ALTER TABLE opsvpn_devices ADD COLUMN IF NOT EXISTS revoked BOOLEAN NOT NULL DEFAULT false;
      CREATE TABLE IF NOT EXISTS opsvpn_traffic (
        day      DATE NOT NULL,
        username TEXT NOT NULL,
        protocol TEXT NOT NULL,
        rx       BIGINT NOT NULL DEFAULT 0,
        tx       BIGINT NOT NULL DEFAULT 0,
        PRIMARY KEY (day, username, protocol)
      );
    `);
  }

  /** True when the user is disabled or past its expiry date. */
  async function isInactive(username: string): Promise<boolean> {
    try {
      const res = await pool.query<{ inactive: boolean }>(
        `SELECT (disabled OR (expires_at IS NOT NULL AND expires_at <= now())) AS inactive
         FROM opsvpn_user_meta WHERE username = $1`,
        [username],
      );
      return res.rows[0]?.inactive === true;
    } catch {
      return false; // table missing on an old DB: treat as active
    }
  }

  async function listInactiveUsernames(): Promise<Set<string>> {
    try {
      const res = await pool.query<{ username: string }>(
        `SELECT username FROM opsvpn_user_meta
         WHERE disabled OR (expires_at IS NOT NULL AND expires_at <= now())`,
      );
      return new Set(res.rows.map((r) => r.username));
    } catch {
      return new Set();
    }
  }

  async function listActiveUsernames(): Promise<Set<string>> {
    const all = await deps.listRadiusUsernames();
    const inactive = await listInactiveUsernames();
    for (const u of inactive) all.delete(u);
    return all;
  }

  /**
   * Keeps RADIUS in step with opsvpn_user_meta: disabled / expired users get
   * `Auth-Type := Reject` (IKEv2, OpenVPN and Cisco refuse them), re-enabled
   * users lose it. Newly blocked users are disconnected.
   */
  async function enforceUserStates(): Promise<void> {
    const blocked = await pool.query<{ username: string }>(`
      INSERT INTO radcheck (username, attribute, op, value)
      SELECT m.username, 'Auth-Type', ':=', 'Reject'
      FROM opsvpn_user_meta m
      WHERE (m.disabled OR (m.expires_at IS NOT NULL AND m.expires_at <= now()))
        AND EXISTS (SELECT 1 FROM radcheck r WHERE r.username = m.username AND r.attribute = 'Cleartext-Password')
        AND NOT EXISTS (SELECT 1 FROM radcheck r WHERE r.username = m.username AND r.attribute = 'Auth-Type')
      RETURNING username`);
    await pool.query(`
      DELETE FROM radcheck r USING opsvpn_user_meta m
      WHERE r.username = m.username AND r.attribute = 'Auth-Type' AND r.value = 'Reject'
        AND NOT m.disabled AND (m.expires_at IS NULL OR m.expires_at > now())`);
    // Meta rows of users removed with the CLI
    await pool.query(`
      DELETE FROM opsvpn_user_meta m
      WHERE NOT EXISTS (SELECT 1 FROM radcheck r WHERE r.username = m.username)
        AND m.updated_at < now() - interval '5 minutes'`);
    for (const row of blocked.rows) {
      log.info({ username: row.username }, 'User disabled or expired: access revoked');
      await kickRadiusSessions(row.username);
    }
  }

  // --------------------------------------------------------------------------
  // Disconnecting users
  // --------------------------------------------------------------------------

  async function kickRadiusSessions(username: string): Promise<void> {
    await execFileAsync('occtl', ['disconnect', 'user', username], { timeout: 5000 }).catch(() => undefined);
    try {
      const { stdout } = await execFileAsync('swanctl', ['--list-sas'], { timeout: 5000 });
      let currentId = '';
      const ids = new Set<string>();
      for (const line of stdout.split('\n')) {
        const head = /^\S.*: #(\d+),/.exec(line);
        if (head) currentId = head[1];
        if (currentId && line.includes(`EAP: '${username}'`)) ids.add(currentId);
      }
      for (const id of ids) {
        await execFileAsync('swanctl', ['--terminate', '--ike-id', id], { timeout: 5000 }).catch(() => undefined);
      }
    } catch {
      // strongSwan not installed or not running
    }
  }

  async function removeUserPeers(username: string): Promise<number> {
    const all = await deps.listRadiusUsernames();
    all.delete(username);
    const removed = await deps.removeAllWgPeersOfUser(username, all);
    return removed.length;
  }

  // --------------------------------------------------------------------------
  // WireGuard state
  // --------------------------------------------------------------------------

  function parsePeers(conf: string): PeerInfo[] {
    const peers: PeerInfo[] = [];
    let current: Partial<PeerInfo> | null = null;
    for (const raw of conf.split('\n')) {
      const line = raw.trim();
      const start = /^# client: (.+)$/.exec(line);
      if (start) {
        const label = start[1];
        const v2 = deps.parseV2Label(label);
        current = {
          label,
          username: v2?.username ?? null,
          deviceId: v2?.deviceId ?? null,
          kind: v2 ? 'app' : label.startsWith('cli.') ? 'cli' : 'legacy',
        };
        continue;
      }
      if (!current) continue;
      const pk = /^PublicKey\s*=\s*(\S+)/.exec(line);
      if (pk) current.publicKey = pk[1];
      const ip = /^AllowedIPs\s*=\s*([\d.]+)\/32/.exec(line);
      if (ip) current.ip = ip[1];
      if (line === `# end: ${current.label}`) {
        if (current.publicKey) {
          if (!current.username && current.kind !== 'app') {
            // cli.user-device / user-device: best-effort owner for display
            const base = (current.label as string).replace(/^cli\./, '');
            current.username = base.includes('-') ? base.slice(0, base.indexOf('-')) : base;
            current.deviceId = base.includes('-') ? base.slice(base.indexOf('-') + 1) : '';
          }
          peers.push({ ip: '', ...current } as PeerInfo);
        }
        current = null;
      }
    }
    return peers;
  }

  async function readPeers(): Promise<PeerInfo[]> {
    if (!fsSync.existsSync(deps.wgConf)) return [];
    return parsePeers(await fs.readFile(deps.wgConf, 'utf8'));
  }

  async function wgDump(): Promise<Map<string, PeerStats>> {
    const stats = new Map<string, PeerStats>();
    try {
      const { stdout } = await execFileAsync('wg', ['show', deps.wgIf, 'dump'], { timeout: 5000 });
      const lines = stdout.trim().split('\n').slice(1);
      for (const line of lines) {
        const f = line.split('\t');
        if (f.length < 8) continue;
        stats.set(f[0], {
          endpoint: f[2] === '(none)' ? null : f[2],
          latestHandshake: Number(f[4]) || 0,
          rx: Number(f[5]) || 0,
          tx: Number(f[6]) || 0,
        });
      }
    } catch {
      // WireGuard not running
    }
    return stats;
  }

  // Counters seen at the previous sample, per public key.
  const lastCounters = new Map<string, { rx: number; tx: number }>();

  /** Stores WireGuard traffic deltas per user and day (RADIUS protocols use radacct). */
  async function sampleWireGuardTraffic(): Promise<void> {
    const [peers, stats] = await Promise.all([readPeers(), wgDump()]);
    const byUser = new Map<string, { rx: number; tx: number }>();
    for (const peer of peers) {
      const s = stats.get(peer.publicKey);
      if (!s) continue;
      const prev = lastCounters.get(peer.publicKey);
      lastCounters.set(peer.publicKey, { rx: s.rx, tx: s.tx });
      if (!prev) continue;
      const rx = s.rx >= prev.rx ? s.rx - prev.rx : s.rx;
      const tx = s.tx >= prev.tx ? s.tx - prev.tx : s.tx;
      if (!rx && !tx) continue;
      const user = peer.kind === 'app' ? peer.username! : `#${peer.label}`;
      const agg = byUser.get(user) || { rx: 0, tx: 0 };
      agg.rx += rx;
      agg.tx += tx;
      byUser.set(user, agg);
    }
    for (const [username, t] of byUser) {
      await pool.query(
        `INSERT INTO opsvpn_traffic (day, username, protocol, rx, tx)
         VALUES ((now() AT TIME ZONE 'UTC')::date, $1, 'wireguard', $2, $3)
         ON CONFLICT (day, username, protocol)
         DO UPDATE SET rx = opsvpn_traffic.rx + EXCLUDED.rx, tx = opsvpn_traffic.tx + EXCLUDED.tx`,
        [username, t.rx, t.tx],
      );
    }
  }

  // --------------------------------------------------------------------------
  // System health
  // --------------------------------------------------------------------------

  function readCpu(): { idle: number; total: number } {
    const line = fsSync.readFileSync('/proc/stat', 'utf8').split('\n')[0];
    const nums = line.trim().split(/\s+/).slice(1).map(Number);
    const idle = (nums[3] || 0) + (nums[4] || 0);
    return { idle, total: nums.reduce((a, b) => a + b, 0) };
  }

  function readNet(): { iface: string; rx: number; tx: number } | null {
    try {
      let best: { iface: string; rx: number; tx: number } | null = null;
      for (const line of fsSync.readFileSync('/proc/net/dev', 'utf8').split('\n').slice(2)) {
        const m = /^\s*([^:]+):\s*(.*)$/.exec(line);
        if (!m) continue;
        const iface = m[1].trim();
        if (iface === 'lo' || /^(wg|tun|vpns|opsdns|docker|veth)/.test(iface)) continue;
        const f = m[2].trim().split(/\s+/).map(Number);
        const entry = { iface, rx: f[0], tx: f[8] };
        if (!best || entry.rx + entry.tx > best.rx + best.tx) best = entry;
      }
      return best;
    } catch {
      return null;
    }
  }

  function memInfo(): { total: number; available: number } {
    try {
      const txt = fsSync.readFileSync('/proc/meminfo', 'utf8');
      const get = (k: string) => Number(new RegExp(`^${k}:\\s+(\\d+)`, 'm').exec(txt)?.[1] || 0) * 1024;
      return { total: get('MemTotal'), available: get('MemAvailable') };
    } catch {
      return { total: os.totalmem(), available: os.freemem() };
    }
  }

  async function serviceStates(): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    try {
      const { stdout } = await execFileAsync('systemctl', ['is-active', ...SERVICES], { timeout: 5000 }).catch(
        (e: { stdout?: string }) => ({ stdout: e.stdout || '' }),
      );
      const states = stdout.trim().split('\n');
      SERVICES.forEach((s, i) => (out[s] = states[i] || 'unknown'));
    } catch {
      SERVICES.forEach((s) => (out[s] = 'unknown'));
    }
    return out;
  }

  async function systemHealth() {
    let cpuPercent: number | null = null;
    let netRate: { iface: string; rxBps: number; txBps: number } | null = null;
    try {
      const c1 = readCpu();
      const n1 = readNet();
      await new Promise((r) => setTimeout(r, 500));
      const c2 = readCpu();
      const n2 = readNet();
      const dt = c2.total - c1.total;
      cpuPercent = dt > 0 ? Math.round((1 - (c2.idle - c1.idle) / dt) * 1000) / 10 : 0;
      if (n1 && n2 && n1.iface === n2.iface) {
        netRate = { iface: n2.iface, rxBps: (n2.rx - n1.rx) * 2, txBps: (n2.tx - n1.tx) * 2 };
      }
    } catch {
      // not Linux
    }
    const mem = memInfo();
    let disk: { total: number; free: number } | null = null;
    try {
      const st = await fs.statfs('/');
      disk = { total: st.blocks * st.bsize, free: st.bavail * st.bsize };
    } catch {
      disk = null;
    }
    return {
      hostname: os.hostname(),
      domain: deps.domain,
      agentVersion: AGENT_VERSION,
      uptimeSec: Math.round(os.uptime()),
      cpus: os.cpus().length,
      cpuPercent,
      loadavg: os.loadavg().map((l) => Math.round(l * 100) / 100),
      memory: mem,
      disk,
      network: netRate,
    };
  }

  // --------------------------------------------------------------------------
  // Queries
  // --------------------------------------------------------------------------

  const num = (v: unknown) => Number(v || 0);

  async function trafficByUser(days: number): Promise<Map<string, { up: number; down: number }>> {
    const res = await pool.query<{ username: string; up: string; down: string }>(
      `SELECT username, SUM(up) AS up, SUM(down) AS down FROM (
         SELECT username, COALESCE(acctinputoctets, 0) AS up, COALESCE(acctoutputoctets, 0) AS down
         FROM radacct WHERE acctstarttime >= current_date - ($1::int - 1)
         UNION ALL
         SELECT username, rx, tx FROM opsvpn_traffic WHERE day >= current_date - ($1::int - 1)
       ) t GROUP BY username`,
      [days],
    );
    return new Map(res.rows.map((r) => [r.username, { up: num(r.up), down: num(r.down) }]));
  }

  async function listUsers() {
    const [usersRes, onlineRes, lastSeenRes, traffic, peers, stats] = await Promise.all([
      pool.query<{
        username: string;
        max_devices: string | null;
        disabled: boolean | null;
        expires_at: Date | null;
        note: string | null;
        created_at: Date | null;
      }>(`
        SELECT u.username, u.max_devices, m.disabled, m.expires_at, m.note, m.created_at
        FROM (
          SELECT username,
                 MAX(CASE WHEN attribute = 'Simultaneous-Use' THEN value END) AS max_devices
          FROM radcheck GROUP BY username
          HAVING BOOL_OR(attribute = 'Cleartext-Password')
        ) u
        LEFT JOIN opsvpn_user_meta m ON m.username = u.username
        ORDER BY COALESCE(m.created_at, 'epoch') DESC, u.username`),
      pool.query<{ username: string; cnt: number }>(
        `SELECT a.username, COUNT(*)::int AS cnt FROM radacct a WHERE ${ONLINE_SQL} GROUP BY a.username`,
      ),
      pool.query<{ username: string; last_seen: Date }>(
        `SELECT username, MAX(COALESCE(acctstoptime, acctupdatetime, acctstarttime)) AS last_seen
         FROM radacct GROUP BY username`,
      ),
      trafficByUser(30),
      readPeers(),
      wgDump(),
    ]);
    const online = new Map(onlineRes.rows.map((r) => [r.username, r.cnt]));
    const lastSeen = new Map(lastSeenRes.rows.map((r) => [r.username, r.last_seen?.getTime() || 0]));
    const now = Date.now() / 1000;
    const devices = new Map<string, number>();
    for (const p of peers) {
      if (!p.username) continue;
      devices.set(p.username, (devices.get(p.username) || 0) + 1);
      const s = stats.get(p.publicKey);
      if (s?.latestHandshake) {
        lastSeen.set(p.username, Math.max(lastSeen.get(p.username) || 0, s.latestHandshake * 1000));
        if (now - s.latestHandshake < WG_ACTIVE_SEC) online.set(p.username, (online.get(p.username) || 0) + 1);
      }
    }
    return usersRes.rows.map((u) => {
      const expired = !!u.expires_at && u.expires_at.getTime() <= Date.now();
      return {
        username: u.username,
        maxDevices: Math.max(1, Number(u.max_devices) || 5),
        disabled: !!u.disabled,
        expiresAt: u.expires_at ? u.expires_at.toISOString() : null,
        note: u.note || '',
        createdAt: u.created_at ? u.created_at.toISOString() : null,
        status: u.disabled ? 'disabled' : expired ? 'expired' : 'active',
        online: online.get(u.username) || 0,
        devices: devices.get(u.username) || 0,
        traffic30d: traffic.get(u.username) || { up: 0, down: 0 },
        lastSeen: lastSeen.get(u.username) ? new Date(lastSeen.get(u.username)!).toISOString() : null,
      };
    });
  }

  async function listSessions() {
    const [radius, peers, stats] = await Promise.all([
      pool.query<{
        username: string;
        protocol: string;
        framedipaddress: string | null;
        callingstationid: string | null;
        acctstarttime: Date | null;
        acctinputoctets: string | null;
        acctoutputoctets: string | null;
        acctsessionid: string;
      }>(`
        SELECT a.username, ${PROTOCOL_SQL} AS protocol, host(a.framedipaddress) AS framedipaddress,
               a.callingstationid, a.acctstarttime, a.acctinputoctets, a.acctoutputoctets, a.acctsessionid
        FROM radacct a WHERE ${ONLINE_SQL}
        ORDER BY a.acctstarttime DESC LIMIT 2000`),
      readPeers(),
      wgDump(),
    ]);
    const sessions = radius.rows.map((r) => ({
      id: `radius:${r.acctsessionid}:${r.username}`,
      username: r.username,
      protocol: r.protocol,
      vpnIp: r.framedipaddress,
      clientIp: r.callingstationid,
      since: r.acctstarttime ? r.acctstarttime.toISOString() : null,
      up: num(r.acctinputoctets),
      down: num(r.acctoutputoctets),
      device: null as string | null,
    }));
    const now = Date.now() / 1000;
    for (const p of peers) {
      const s = stats.get(p.publicKey);
      if (!s?.latestHandshake || now - s.latestHandshake >= WG_ACTIVE_SEC) continue;
      sessions.push({
        id: `wg:${p.label}`,
        username: p.username || p.label,
        protocol: 'wireguard',
        vpnIp: p.ip,
        clientIp: s.endpoint ? s.endpoint.replace(/:\d+$/, '') : null,
        since: new Date(s.latestHandshake * 1000).toISOString(),
        up: s.rx,
        down: s.tx,
        device: p.deviceId,
      });
    }
    return sessions;
  }

  async function listDevices() {
    const [peers, stats] = await Promise.all([readPeers(), wgDump()]);
    return peers.map((p) => {
      const s = stats.get(p.publicKey);
      return {
        label: p.label,
        kind: p.kind,
        username: p.username,
        deviceId: p.deviceId,
        ip: p.ip,
        publicKey: p.publicKey,
        endpoint: s?.endpoint ?? null,
        latestHandshake: s?.latestHandshake ? new Date(s.latestHandshake * 1000).toISOString() : null,
        active: !!s?.latestHandshake && Date.now() / 1000 - s.latestHandshake < WG_ACTIVE_SEC,
        up: s?.rx ?? 0,
        down: s?.tx ?? 0,
      };
    });
  }

  async function trafficSeries(days: number) {
    const res = await pool.query<{
      day: string;
      radius_up: string;
      radius_down: string;
      wg_up: string;
      wg_down: string;
    }>(
      `SELECT to_char(d, 'YYYY-MM-DD') AS day,
              COALESCE(r.up, 0) AS radius_up, COALESCE(r.down, 0) AS radius_down,
              COALESCE(w.up, 0) AS wg_up, COALESCE(w.down, 0) AS wg_down
       FROM generate_series(current_date - ($1::int - 1), current_date, interval '1 day') d
       LEFT JOIN (
         SELECT acctstarttime::date AS day, SUM(COALESCE(acctinputoctets, 0)) AS up,
                SUM(COALESCE(acctoutputoctets, 0)) AS down
         FROM radacct WHERE acctstarttime >= current_date - ($1::int - 1) GROUP BY 1
       ) r ON r.day = d::date
       LEFT JOIN (
         SELECT day, SUM(rx) AS up, SUM(tx) AS down FROM opsvpn_traffic
         WHERE day >= current_date - ($1::int - 1) GROUP BY 1
       ) w ON w.day = d::date
       ORDER BY d`,
      [days],
    );
    return res.rows.map((r) => ({
      day: r.day,
      up: num(r.radius_up) + num(r.wg_up),
      down: num(r.radius_down) + num(r.wg_down),
      wireguard: num(r.wg_up) + num(r.wg_down),
      radius: num(r.radius_up) + num(r.radius_down),
    }));
  }

  async function overview() {
    const [system, services, users, sessions, devices, series] = await Promise.all([
      systemHealth(),
      serviceStates(),
      listUsers(),
      listSessions(),
      listDevices(),
      trafficSeries(30),
    ]);
    const protocols: Record<string, number> = { wireguard: 0, ikev2: 0, openvpn: 0, openconnect: 0, other: 0 };
    for (const s of sessions) protocols[s.protocol] = (protocols[s.protocol] || 0) + 1;
    const today = series[series.length - 1] || { up: 0, down: 0 };
    const top = [...users]
      .sort((a, b) => b.traffic30d.up + b.traffic30d.down - (a.traffic30d.up + a.traffic30d.down))
      .slice(0, 8)
      .filter((u) => u.traffic30d.up + u.traffic30d.down > 0)
      .map((u) => ({ username: u.username, ...u.traffic30d }));
    return {
      system,
      services,
      counts: {
        users: users.length,
        active: users.filter((u) => u.status === 'active').length,
        disabled: users.filter((u) => u.status === 'disabled').length,
        expired: users.filter((u) => u.status === 'expired').length,
        expiringSoon: users.filter(
          (u) =>
            u.status === 'active' &&
            u.expiresAt &&
            new Date(u.expiresAt).getTime() - Date.now() < 3 * 24 * 3600_000,
        ).length,
        onlineUsers: new Set(sessions.map((s) => s.username)).size,
        sessions: sessions.length,
        devices: devices.length,
        activeDevices: devices.filter((d) => d.active).length,
      },
      protocols,
      traffic: {
        today: { up: today.up, down: today.down },
        last30: series.reduce((acc, d) => ({ up: acc.up + d.up, down: acc.down + d.down }), { up: 0, down: 0 }),
        series,
      },
      topUsers: top,
    };
  }

  async function userDetail(username: string) {
    const users = await listUsers();
    const user = users.find((u) => u.username === username);
    if (!user) throw new HttpError(404, 'User not found');
    const [pw, sessions, devices, series] = await Promise.all([
      pool.query<{ value: string }>(
        `SELECT value FROM radcheck WHERE username = $1 AND attribute = 'Cleartext-Password' LIMIT 1`,
        [username],
      ),
      listSessions(),
      listDevices(),
      pool.query<{ day: string; up: string; down: string }>(
        `SELECT to_char(d, 'YYYY-MM-DD') AS day, COALESCE(SUM(t.up), 0) AS up, COALESCE(SUM(t.down), 0) AS down
         FROM generate_series(current_date - 29, current_date, interval '1 day') d
         LEFT JOIN (
           SELECT acctstarttime::date AS day, COALESCE(acctinputoctets, 0) AS up, COALESCE(acctoutputoctets, 0) AS down
           FROM radacct WHERE username = $1 AND acctstarttime >= current_date - 29
           UNION ALL
           SELECT day, rx, tx FROM opsvpn_traffic WHERE username = $1 AND day >= current_date - 29
         ) t ON t.day = d::date
         GROUP BY d ORDER BY d`,
        [username],
      ),
    ]);
    const history = await pool.query<{
      protocol: string;
      acctstarttime: Date | null;
      acctstoptime: Date | null;
      callingstationid: string | null;
      up: string;
      down: string;
    }>(
      `SELECT ${PROTOCOL_SQL} AS protocol, a.acctstarttime, a.acctstoptime, a.callingstationid,
              COALESCE(a.acctinputoctets, 0) AS up, COALESCE(a.acctoutputoctets, 0) AS down
       FROM radacct a WHERE a.username = $1 ORDER BY a.acctstarttime DESC NULLS LAST LIMIT 50`,
      [username],
    );
    return {
      ...user,
      password: pw.rows[0]?.value ?? '',
      sessions: sessions.filter((s) => s.username === username),
      devices: devices.filter((d) => d.username === username && d.kind === 'app'),
      series: series.rows.map((r) => ({ day: r.day, up: num(r.up), down: num(r.down) })),
      history: history.rows.map((h) => ({
        protocol: h.protocol,
        start: h.acctstarttime?.toISOString() ?? null,
        stop: h.acctstoptime?.toISOString() ?? null,
        clientIp: h.callingstationid,
        up: num(h.up),
        down: num(h.down),
      })),
    };
  }

  // --------------------------------------------------------------------------
  // Mutations
  // --------------------------------------------------------------------------

  function generatePassword(): string {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
    const bytes = crypto.randomBytes(12);
    return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
  }

  function parseExpiry(v: unknown): Date | null | undefined {
    if (v === undefined) return undefined;
    if (v === null || v === '') return null;
    if (typeof v !== 'string') throw bad('expiresAt must be an ISO date or null');
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) throw bad('Invalid expiresAt');
    return d;
  }

  interface UserInput {
    username?: unknown;
    password?: unknown;
    maxDevices?: unknown;
    expiresAt?: unknown;
    disabled?: unknown;
    note?: unknown;
  }

  function validateCommon(body: UserInput) {
    if (body.password !== undefined && (typeof body.password !== 'string' || body.password.length < 6 || body.password.length > 128 || /[\r\n]/.test(body.password))) {
      throw bad('Password must be 6-128 characters');
    }
    if (body.maxDevices !== undefined && (!Number.isInteger(body.maxDevices) || (body.maxDevices as number) < 1 || (body.maxDevices as number) > 100)) {
      throw bad('maxDevices must be 1-100');
    }
    if (body.note !== undefined && (typeof body.note !== 'string' || body.note.length > 500)) {
      throw bad('note must be text up to 500 characters');
    }
    if (body.disabled !== undefined && typeof body.disabled !== 'boolean') throw bad('disabled must be boolean');
  }

  async function createUser(body: UserInput) {
    if (typeof body.username !== 'string' || !USERNAME_RE.test(body.username)) {
      throw bad('Username: 2-64 characters, letters, digits and . _ @ -');
    }
    validateCommon(body);
    const username = body.username;
    const password = (body.password as string | undefined) || generatePassword();
    const maxDevices = (body.maxDevices as number | undefined) ?? 2;
    const expiresAt = parseExpiry(body.expiresAt) ?? null;
    const exists = await pool.query(`SELECT 1 FROM radcheck WHERE username = $1 LIMIT 1`, [username]);
    if (exists.rowCount) throw new HttpError(409, 'User already exists');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO radcheck (username, attribute, op, value) VALUES ($1, 'Cleartext-Password', ':=', $2), ($1, 'Simultaneous-Use', ':=', $3)`,
        [username, password, String(maxDevices)],
      );
      await client.query(
        `INSERT INTO opsvpn_user_meta (username, disabled, expires_at, note)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (username) DO UPDATE SET disabled = EXCLUDED.disabled, expires_at = EXCLUDED.expires_at,
           note = EXCLUDED.note, created_at = now(), updated_at = now()`,
        [username, body.disabled === true, expiresAt, (body.note as string | undefined) ?? ''],
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
    await enforceUserStates();
    return { username, password, maxDevices, expiresAt: expiresAt?.toISOString() ?? null };
  }

  async function updateUser(username: string, body: UserInput) {
    validateCommon(body);
    const exists = await pool.query(
      `SELECT 1 FROM radcheck WHERE username = $1 AND attribute = 'Cleartext-Password'`,
      [username],
    );
    if (!exists.rowCount) throw new HttpError(404, 'User not found');
    const expiresAt = parseExpiry(body.expiresAt);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      if (typeof body.password === 'string') {
        await client.query(
          `UPDATE radcheck SET value = $2 WHERE username = $1 AND attribute = 'Cleartext-Password'`,
          [username, body.password],
        );
      }
      if (typeof body.maxDevices === 'number') {
        await client.query(`DELETE FROM radcheck WHERE username = $1 AND attribute = 'Simultaneous-Use'`, [username]);
        await client.query(
          `INSERT INTO radcheck (username, attribute, op, value) VALUES ($1, 'Simultaneous-Use', ':=', $2)`,
          [username, String(body.maxDevices)],
        );
      }
      await client.query(`INSERT INTO opsvpn_user_meta (username) VALUES ($1) ON CONFLICT DO NOTHING`, [username]);
      await client.query(
        `UPDATE opsvpn_user_meta SET
           disabled   = COALESCE($2, disabled),
           expires_at = CASE WHEN $3::boolean THEN $4::timestamptz ELSE expires_at END,
           note       = COALESCE($5, note),
           updated_at = now()
         WHERE username = $1`,
        [
          username,
          typeof body.disabled === 'boolean' ? body.disabled : null,
          expiresAt !== undefined,
          expiresAt ?? null,
          typeof body.note === 'string' ? body.note : null,
        ],
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
    await enforceUserStates();
    if (typeof body.password === 'string') {
      // Old password no longer valid: drop live sessions so they re-authenticate.
      await kickRadiusSessions(username);
    }
    if (await isInactive(username)) {
      await kickRadiusSessions(username);
      await deps.reconcileWgPeers();
    }
    return { updated: true, username };
  }

  async function deleteUser(username: string) {
    await pool.query(`DELETE FROM radcheck WHERE username = $1`, [username]);
    await pool.query(`DELETE FROM radreply WHERE username = $1`, [username]);
    await pool.query(`DELETE FROM opsvpn_user_meta WHERE username = $1`, [username]);
    await pool.query(`DELETE FROM opsvpn_devices WHERE username = $1`, [username]);
    const removedPeers = await removeUserPeers(username);
    await kickRadiusSessions(username);
    return { deleted: true, username, removedWireGuardPeers: removedPeers };
  }

  async function kickUser(username: string) {
    await kickRadiusSessions(username);
    const removedPeers = await removeUserPeers(username);
    return { kicked: true, username, removedWireGuardPeers: removedPeers };
  }

  async function removeDevice(label: string) {
    return deps.wgMutex.run(async () => {
      const conf = await fs.readFile(deps.wgConf, 'utf8');
      if (!deps.listPeerLabels(conf).includes(label)) throw new HttpError(404, 'Device not found');
      await deps.writeWgConf(deps.removePeerBlock(conf, label));
      await deps.reloadWireGuard();
      return { removed: true, label };
    });
  }

  async function readServersJson() {
    try {
      return { exists: true, servers: JSON.parse(await fs.readFile(deps.serversJsonPath, 'utf8')) };
    } catch {
      return { exists: false, servers: null };
    }
  }

  async function writeServersJson(body: { servers?: unknown }) {
    const servers = body.servers;
    if (!Array.isArray(servers) || servers.length === 0 || servers.length > 200) {
      throw bad('servers must be a non-empty array');
    }
    for (const s of servers) {
      if (!s || typeof s !== 'object') throw bad('Each server must be an object');
      const o = s as Record<string, unknown>;
      for (const k of ['id', 'name', 'countryCode', 'domain']) {
        if (typeof o[k] !== 'string' || !(o[k] as string).trim()) throw bad(`Each server needs "${k}"`);
      }
    }
    const json = JSON.stringify(servers, null, 2) + '\n';
    const tmp = `${deps.serversJsonPath}.tmp`;
    await fs.mkdir(deps.serversJsonPath.replace(/\/[^/]+$/, ''), { recursive: true });
    await fs.writeFile(tmp, json, { mode: 0o644 });
    await fs.rename(tmp, deps.serversJsonPath);
    return { saved: true, count: servers.length };
  }

  // --------------------------------------------------------------------------
  // HTTP routing
  // --------------------------------------------------------------------------

  function authorized(req: http.IncomingMessage): boolean {
    const ip = deps.clientIp(req).replace(/^::ffff:/, '');
    if (deps.panelAllowedIps.length && !deps.panelAllowedIps.includes(ip)) return false;
    const auth = req.headers.authorization || '';
    if (!auth.startsWith('Bearer ')) return false;
    const a = crypto.createHash('sha256').update(auth.slice(7)).digest();
    const b = crypto.createHash('sha256').update(deps.panelToken).digest();
    return crypto.timingSafeEqual(a, b);
  }

  /** Returns false when the path is not an admin path. */
  async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<boolean> {
    const url = new URL(req.url || '/', 'https://agent.local');
    const path = url.pathname;
    if (!path.startsWith('/admin/v1/')) return false;
    if (!deps.panelToken) {
      deps.sendJson(res, 404, { message: 'Admin API disabled (PANEL_TOKEN not set)' });
      return true;
    }
    const ip = deps.clientIp(req);
    if (deps.ipLimiter.isBlocked(ip)) {
      deps.sendJson(res, 429, { message: 'Too many failed attempts' });
      return true;
    }
    if (!authorized(req)) {
      deps.ipLimiter.fail(ip);
      deps.sendJson(res, 401, { message: 'Unauthorized' });
      return true;
    }

    const m = req.method || 'GET';
    const seg = path.slice('/admin/v1/'.length).split('/').map((s) => decodeURIComponent(s));
    const send = (payload: unknown, status = 200) => deps.sendJson(res, status, payload);

    if (m === 'GET' && path === '/admin/v1/overview') return send(await overview()), true;
    if (m === 'GET' && path === '/admin/v1/health') return send({ status: 'ok', ...(await systemHealth()) }), true;
    if (m === 'GET' && path === '/admin/v1/users') return send(await listUsers()), true;
    if (m === 'POST' && path === '/admin/v1/users') {
      return send(await createUser(await deps.readJsonBody<UserInput>(req)), 201), true;
    }
    if (seg[0] === 'users' && seg[1] && seg.length === 2) {
      if (m === 'GET') return send(await userDetail(seg[1])), true;
      if (m === 'PATCH') return send(await updateUser(seg[1], await deps.readJsonBody<UserInput>(req))), true;
      if (m === 'DELETE') return send(await deleteUser(seg[1])), true;
    }
    if (m === 'GET' && seg[0] === 'users' && seg[1] && seg[2] === 'devices' && seg.length === 3) {
      if (!USERNAME_RE.test(seg[1])) throw bad('Invalid username');
      return send(await deps.listUserDevices(seg[1])), true;
    }
    if (m === 'DELETE' && seg[0] === 'users' && seg[1] && seg[2] === 'devices' && seg[3] && seg.length === 4) {
      if (!USERNAME_RE.test(seg[1]) || seg[3].length > 128 || /[\x00-\x1f]/.test(seg[3])) throw bad('Invalid device');
      await deps.revokeUserDevice(seg[1], seg[3]);
      return send({ removed: true }), true;
    }
    if (m === 'POST' && seg[0] === 'users' && seg[1] && seg[2] === 'kick' && seg.length === 3) {
      return send(await kickUser(seg[1])), true;
    }
    if (m === 'GET' && path === '/admin/v1/sessions') return send(await listSessions()), true;
    if (m === 'GET' && path === '/admin/v1/devices') return send(await listDevices()), true;
    if (m === 'DELETE' && seg[0] === 'devices' && seg[1] && seg.length === 2) {
      return send(await removeDevice(seg[1])), true;
    }
    if (m === 'GET' && path === '/admin/v1/traffic') {
      const days = Math.min(365, Math.max(1, Number(url.searchParams.get('days')) || 30));
      return send(await trafficSeries(days)), true;
    }
    if (path === '/admin/v1/servers-json') {
      if (m === 'GET') return send(await readServersJson()), true;
      if (m === 'PUT') return send(await writeServersJson(await deps.readJsonBody(req))), true;
    }
    send({ message: 'Not found' }, 404);
    return true;
  }

  return {
    ensureSchema,
    enforceUserStates,
    sampleWireGuardTraffic,
    isInactive,
    listActiveUsernames,
    handle,
  };
}
