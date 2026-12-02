import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE_NAME = 'zalo_admin_session';
const HASH_REGEX = /^scrypt\$([0-9a-f]{32})\$([0-9a-f]{128})$/;

export function isValidPasswordHash(hash: string): boolean {
  return HASH_REGEX.test(hash);
}

export function hashPassword(password: string): string {
  if (!password) throw new Error('Mật khẩu không được để trống');
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const match = HASH_REGEX.exec(storedHash);
  if (!match || !password) return false;
  const [, salt, expectedHex] = match;
  try {
    const actual = scryptSync(password, salt!, 64);
    const expected = Buffer.from(expectedHex!, 'hex');
    if (actual.length !== expected.length) return false;
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export class SessionManager {
  private readonly sessions = new Map<string, { expiresAt: number }>();

  constructor(private readonly ttlMs = 12 * 60 * 60 * 1000) {}

  create(now = Date.now()): string {
    this.prune(now);
    const token = randomBytes(32).toString('hex');
    this.sessions.set(token, { expiresAt: now + this.ttlMs });
    return token;
  }

  validate(token: string | undefined, now = Date.now()): boolean {
    if (!token || !/^[0-9a-f]{64}$/.test(token)) return false;
    const entry = this.sessions.get(token);
    if (!entry) return false;
    if (entry.expiresAt <= now) {
      this.sessions.delete(token);
      return false;
    }
    return true;
  }

  revoke(token: string | undefined): void {
    if (token) this.sessions.delete(token);
  }

  private prune(now: number): void {
    for (const [token, entry] of this.sessions.entries()) {
      if (entry.expiresAt <= now) this.sessions.delete(token);
    }
  }
}

type AttemptRecord = {
  count: number;
  windowStart: number;
  lockedUntil: number;
};

export class LoginRateLimiter {
  private readonly records = new Map<string, AttemptRecord>();

  constructor(
    private readonly maxFailures = 5,
    private readonly windowMs = 15 * 60 * 1000,
    private readonly lockoutMs = 15 * 60 * 1000,
  ) {}

  check(ip: string, now = Date.now()): { allowed: boolean; retryAfterSec?: number } {
    const rec = this.records.get(ip);
    if (!rec) return { allowed: true };
    if (rec.lockedUntil > now) {
      return { allowed: false, retryAfterSec: Math.ceil((rec.lockedUntil - now) / 1000) };
    }
    if (now - rec.windowStart > this.windowMs) {
      this.records.delete(ip);
      return { allowed: true };
    }
    return { allowed: true };
  }

  recordFailure(ip: string, now = Date.now()): void {
    const rec = this.records.get(ip);
    if (!rec || now - rec.windowStart > this.windowMs) {
      this.records.set(ip, { count: 1, windowStart: now, lockedUntil: 0 });
      return;
    }
    rec.count += 1;
    if (rec.count >= this.maxFailures) {
      rec.lockedUntil = now + this.lockoutMs;
    }
  }

  recordSuccess(ip: string): void {
    this.records.delete(ip);
  }
}

export function parseCookie(cookieHeader: string | undefined, name: string): string | undefined {
  if (!cookieHeader) return undefined;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return undefined;
}

export function buildSessionCookie(token: string, maxAgeSec: number, isHttps: boolean): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${maxAgeSec}`,
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}
