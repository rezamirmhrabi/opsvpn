import crypto from 'node:crypto';

// ---------------------------------------------------------------- passwords
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(password, salt, 32, SCRYPT);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, saltB64, keyB64] = stored.split('$');
  if (scheme !== 'scrypt' || !saltB64 || !keyB64) return false;
  const expected = Buffer.from(keyB64, 'base64');
  const key = crypto.scryptSync(password, Buffer.from(saltB64, 'base64'), expected.length, SCRYPT);
  return crypto.timingSafeEqual(key, expected);
}

/** Same work as a real check, so unknown usernames are not faster. */
const DUMMY_HASH = hashPassword(crypto.randomBytes(16).toString('hex'));
export function verifyPasswordOrDummy(password: string, stored: string | undefined): boolean {
  return verifyPassword(password, stored ?? DUMMY_HASH) && !!stored;
}

export function randomPassword(len = 16): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  return Array.from(crypto.randomBytes(len), (b) => alphabet[b % alphabet.length]).join('');
}

// --------------------------------------------------------------------- TOTP
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function newTotpSecret(): string {
  return Array.from(crypto.randomBytes(20), (b) => B32[b % 32]).join('');
}

function base32Decode(s: string): Buffer {
  let bits = '';
  for (const c of s.replace(/=+$/, '').toUpperCase()) {
    const v = B32.indexOf(c);
    if (v < 0) continue;
    bits += v.toString(2).padStart(5, '0');
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

function hotp(secret: string, counter: number): string {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', base32Decode(secret)).update(buf).digest();
  const off = h[h.length - 1] & 0xf;
  const code = (h.readUInt32BE(off) & 0x7fffffff) % 1_000_000;
  return code.toString().padStart(6, '0');
}

export function verifyTotp(secret: string, code: string): boolean {
  const clean = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(clean)) return false;
  const step = Math.floor(Date.now() / 30_000);
  for (const d of [-1, 0, 1]) {
    const expected = hotp(secret, step + d);
    if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(clean))) return true;
  }
  return false;
}

export function totpUri(secret: string, account: string, issuer = 'OpsVPN Panel'): string {
  return `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

// ----------------------------------------------------------------- sessions
export interface Session {
  id: string;
  username: string;
  csrf: string;
  expires: number;
  pendingTotp?: string;
}

const SESSION_TTL = 12 * 3600_000;

export class Sessions {
  private readonly map = new Map<string, Session>();
  constructor() {
    setInterval(() => {
      const now = Date.now();
      for (const [k, s] of this.map) if (s.expires < now) this.map.delete(k);
    }, 60_000).unref();
  }
  create(username: string): Session {
    const s: Session = {
      id: crypto.randomBytes(32).toString('base64url'),
      username,
      csrf: crypto.randomBytes(24).toString('base64url'),
      expires: Date.now() + SESSION_TTL,
    };
    this.map.set(s.id, s);
    return s;
  }
  get(id: string | undefined): Session | undefined {
    if (!id) return undefined;
    const s = this.map.get(id);
    if (!s || s.expires < Date.now()) return undefined;
    s.expires = Date.now() + SESSION_TTL; // sliding
    return s;
  }
  destroy(id: string) {
    this.map.delete(id);
  }
  destroyUser(username: string, except?: string) {
    for (const [k, s] of this.map) if (s.username === username && k !== except) this.map.delete(k);
  }
}

// ------------------------------------------------------------ rate limiting
export class FailureLimiter {
  private readonly entries = new Map<string, { count: number; resetAt: number }>();
  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}
  blocked(key: string) {
    const e = this.entries.get(key);
    return !!e && e.resetAt > Date.now() && e.count >= this.max;
  }
  fail(key: string) {
    const now = Date.now();
    const e = this.entries.get(key);
    if (!e || e.resetAt <= now) this.entries.set(key, { count: 1, resetAt: now + this.windowMs });
    else e.count++;
  }
  reset(key: string) {
    this.entries.delete(key);
  }
}
