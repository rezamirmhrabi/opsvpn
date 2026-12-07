import * as crypto from 'node:crypto';

const PLACEHOLDER = /^(replace-with|changeme|change-me)/i;

/**
 * Reads a required secret from the environment. The API refuses to start
 * with a missing, placeholder or short value instead of silently falling
 * back to a guessable default.
 */
export function requireSecret(name: string, minLength = 32): string {
  const value = process.env[name] || '';
  if (value.length < minLength || PLACEHOLDER.test(value)) {
    throw new Error(
      `${name} must be set to a random value of at least ${minLength} characters (e.g. openssl rand -hex 32)`,
    );
  }
  return value;
}

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be set`);
  return value;
}

/** Validates every required setting once, at startup. */
export function assertConfig(): void {
  requireSecret('JWT_SECRET');
  requireSecret('JWT_REFRESH_SECRET');
  requireSecret('ADMIN_API_KEY');
  requireEnv('DATABASE_URL');
  if (process.env.JWT_SECRET === process.env.JWT_REFRESH_SECRET) {
    throw new Error('JWT_SECRET and JWT_REFRESH_SECRET must be different');
  }
}

export const jwtSecret = () => requireSecret('JWT_SECRET');
export const jwtRefreshSecret = () => requireSecret('JWT_REFRESH_SECRET');

/** Constant-time comparison for the admin API key. */
export function isValidAdminKey(provided: string | undefined): boolean {
  if (!provided) return false;
  const expected = crypto.createHash('sha256').update(requireSecret('ADMIN_API_KEY')).digest();
  const actual = crypto.createHash('sha256').update(provided).digest();
  return crypto.timingSafeEqual(expected, actual);
}
