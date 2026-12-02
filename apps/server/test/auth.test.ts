import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { hashPassword, LoginRateLimiter, SESSION_COOKIE_NAME } from '../src/auth.js';
import { StartupError } from '../src/startup-errors.js';

describe('Dashboard authentication & API protection', () => {
  const apps: Array<ReturnType<typeof buildApp>> = [];

  afterEach(async () => {
    while (apps.length) {
      await apps.pop()?.close();
    }
  });

  it('refuses to start dashboard when ADMIN_PASSWORD_HASH is missing or invalid', () => {
    expect(() => buildApp(() => 'online', { adminPasswordHash: '' })).toThrow(StartupError);
    expect(() => buildApp(() => 'online', { adminPasswordHash: 'plaintext-not-allowed' })).toThrow(StartupError);
  });

  it('blocks unauthenticated requests to all protected /api/* routes', async () => {
    const hash = hashPassword('test-secret-pass');
    const app = buildApp(() => 'online', { adminPasswordHash: hash });
    apps.push(app);

    const endpoints: Array<{ method: 'GET' | 'POST' | 'DELETE'; url: string }> = [
      { method: 'GET', url: '/api/status' },
      { method: 'GET', url: '/api/friends' },
      { method: 'GET', url: '/api/groups' },
      { method: 'GET', url: '/api/notes' },
      { method: 'GET', url: '/api/jobs' },
      { method: 'GET', url: '/api/customers' },
      { method: 'POST', url: '/api/breakers/reset' },
    ];

    for (const ep of endpoints) {
      const res = await app.inject({ method: ep.method, url: ep.url });
      expect(res.statusCode).toBe(401);
    }

    // /health remains accessible
    const health = await app.inject({ method: 'GET', url: '/health' });
    expect(health.statusCode).toBe(200);
  });

  it('logs in with valid password, sets HttpOnly/SameSite=Strict/Secure cookie, and allows /api/*', async () => {
    const hash = hashPassword('correct-pass-123');
    const app = buildApp(() => 'online', { adminPasswordHash: hash });
    apps.push(app);

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'x-forwarded-proto': 'https' },
      payload: { password: 'correct-pass-123' },
    });

    expect(loginRes.statusCode).toBe(200);
    const setCookie = String(loginRes.headers['set-cookie'] ?? '');
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Strict');
    expect(setCookie).toContain('Secure');

    const cookiePair = setCookie.split(';')[0]!;
    const statusRes = await app.inject({
      method: 'GET',
      url: '/api/status',
      headers: { cookie: cookiePair },
    });
    expect(statusRes.statusCode).toBe(200);
    expect(statusRes.json()).toMatchObject({ status: 'online' });

    const meRes = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: cookiePair },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json()).toEqual({ authenticated: true });
  });

  it('returns generic 401 on wrong password and locks out after repeated failures', async () => {
    const hash = hashPassword('correct-pass-123');
    let clock = 1_000_000;
    const rateLimiter = new LoginRateLimiter(3, 60_000, 120_000);
    const app = buildApp(() => 'online', {
      adminPasswordHash: hash,
      now: () => clock,
      rateLimiter,
    });
    apps.push(app);

    for (let i = 0; i < 3; i++) {
      const bad = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { password: 'wrong-password' },
      });
      expect(bad.statusCode).toBe(401);
      expect(bad.json()).toEqual({ error: 'Thông tin đăng nhập không hợp lệ' });
    }

    // 4th attempt should be locked out (even with correct password)
    const locked = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { password: 'correct-pass-123' },
    });
    expect(locked.statusCode).toBe(429);
    expect(locked.headers['retry-after']).toBeDefined();

    // After lockout expires, correct password works again
    clock += 121_000;
    const ok = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { password: 'correct-pass-123' },
    });
    expect(ok.statusCode).toBe(200);
  });

  it('rejects expired sessions and invalidates session on logout', async () => {
    const hash = hashPassword('correct-pass-123');
    let clock = 1_000_000;
    const app = buildApp(() => 'online', {
      adminPasswordHash: hash,
      sessionTtlMs: 60_000,
      now: () => clock,
    });
    apps.push(app);

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { password: 'correct-pass-123' },
    });
    const cookiePair = String(loginRes.headers['set-cookie']).split(';')[0]!;

    // Still valid before TTL
    clock += 30_000;
    const beforeExpire = await app.inject({
      method: 'GET',
      url: '/api/status',
      headers: { cookie: cookiePair },
    });
    expect(beforeExpire.statusCode).toBe(200);

    // Expired after TTL
    clock += 35_000;
    const afterExpire = await app.inject({
      method: 'GET',
      url: '/api/status',
      headers: { cookie: cookiePair },
    });
    expect(afterExpire.statusCode).toBe(401);

    // New login + logout invalidates session immediately
    const loginRes2 = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { password: 'correct-pass-123' },
    });
    const cookiePair2 = String(loginRes2.headers['set-cookie']).split(';')[0]!;

    const logoutRes = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { cookie: cookiePair2 },
    });
    expect(logoutRes.statusCode).toBe(200);

    const afterLogout = await app.inject({
      method: 'GET',
      url: '/api/status',
      headers: { cookie: cookiePair2 },
    });
    expect(afterLogout.statusCode).toBe(401);
  });
});
