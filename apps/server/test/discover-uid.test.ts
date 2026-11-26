import { EventEmitter } from 'node:events';
import { mkdtempSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { API, Zalo } from 'zca-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { discoverUid } from '../src/zalo/discover-uid.js';
import { acquireProcessLock, type SessionStorage } from '../src/zalo/session.js';

describe('discover-uid một lần, không side effect nghiệp vụ', () => {
  const directories: string[] = [];
  afterEach(() => { for (const dir of directories) rmSync(dir, { recursive: true, force: true }); directories.length = 0; });
  function setup() {
    const directory = mkdtempSync(join(tmpdir(), 'zalo-discover-')); directories.push(directory);
    const listener = Object.assign(new EventEmitter(), { start: vi.fn(), stop: vi.fn() });
    const sendMessage = vi.fn();
    const api = { listener, sendMessage } as unknown as API;
    const login = vi.fn().mockResolvedValue(api), loginQR = vi.fn();
    const factory = vi.fn(() => ({ login, loginQR }) as unknown as Zalo);
    const session: SessionStorage = { load: vi.fn().mockResolvedValue({ cookie: [], imei: 'test-imei', userAgent: 'test-agent' }), save: vi.fn(), showQr: vi.fn(), clearQr: vi.fn() };
    return { directory, listener, sendMessage, api, login, loginQR, factory, session };
  }
  const dm = (uid: string, extra = {}) => ({ type: 0, isSelf: false, data: { uidFrom: uid }, ...extra });
  it('bỏ nhóm/self/malformed, nhận DM đầu tiên kể cả non-text, dừng và gỡ lock', async () => {
    const s = setup();
    s.listener.start.mockImplementation(() => {
      expect(existsSync(join(s.directory, 'server.lock'))).toBe(true);
      expect(() => acquireProcessLock(s.directory)).toThrow();
      s.listener.emit('message', dm('group-uid', { type: 1 }));
      s.listener.emit('message', dm('self-uid', { isSelf: true }));
      s.listener.emit('message', dm('bad\nuid'));
      s.listener.emit('message', dm('100001'));
      s.listener.emit('message', dm('100002'));
    });
    expect(await discoverUid({ directory: s.directory }, s)).toBe('100001');
    expect(s.listener.start).toHaveBeenCalledWith({ retryOnClose: false });
    expect(s.listener.stop).toHaveBeenCalledTimes(1);
    expect(s.session.save).not.toHaveBeenCalled();
    expect(s.session.showQr).not.toHaveBeenCalled();
    expect(s.loginQR).not.toHaveBeenCalled();
    expect(s.sendMessage).not.toHaveBeenCalled();
    expect(readdirSync(s.directory)).toEqual([]);
  });
  it('server.lock tồn tại thì từ chối trước đọc phiên/login, giữ nguyên lock', async () => {
    const s = setup();
    writeFileSync(join(s.directory, 'server.lock'), 'existing-lock');
    await expect(discoverUid({ directory: s.directory }, s)).rejects.toThrow('server.lock');
    expect(s.session.load).not.toHaveBeenCalled();
    expect(s.factory).not.toHaveBeenCalled();
    expect(readdirSync(s.directory)).toEqual(['server.lock']);
  });
  it('chưa có phiên thì hướng dẫn pnpm start, không QR hoặc login', async () => {
    const s = setup(); vi.mocked(s.session.load).mockResolvedValue(null);
    await expect(discoverUid({ directory: s.directory }, s)).rejects.toThrow('pnpm start');
    expect(s.login).not.toHaveBeenCalled();
    expect(s.loginQR).not.toHaveBeenCalled();
    expect(readdirSync(s.directory)).toEqual([]);
  });
  it('hết hạn không có tin: stop listener, gỡ lock, không trả lời', async () => {
    const s = setup();
    await expect(discoverUid({ directory: s.directory, timeoutMs: 20 }, s)).rejects.toMatchObject({ code: 'timeout' });
    expect(s.listener.stop).toHaveBeenCalledTimes(1);
    expect(s.sendMessage).not.toHaveBeenCalled();
    expect(readdirSync(s.directory)).toEqual([]);
  });
  it('login lỗi được che, hướng dẫn QR; không in exception có credential', async () => {
    const s = setup(); s.login.mockRejectedValue(new Error('raw-cookie-secret'));
    const error = await discoverUid({ directory: s.directory }, s).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'login_failed' });
    expect(String(error)).toContain('pnpm start');
    expect(String(error)).not.toContain('raw-cookie-secret');
    expect(readdirSync(s.directory)).toEqual([]);
  });
  it('Ctrl+C hoặc lỗi/disconnect dừng sạch, không nối lại', async () => {
    for (const event of ['abort', 'error', 'disconnected']) {
      const s = setup(), controller = new AbortController();
      s.listener.start.mockImplementation(() => {
        if (event === 'abort') controller.abort(); else s.listener.emit(event, new Error('private error'));
      });
      await expect(discoverUid({ directory: s.directory, signal: controller.signal }, s)).rejects.toThrow();
      expect(s.listener.stop).toHaveBeenCalledTimes(1);
      expect(s.listener.start).toHaveBeenCalledTimes(1);
      expect(readdirSync(s.directory)).toEqual([]);
    }
  });
  it('login đến muộn sau timeout chỉ stop, không start listener', async () => {
    const s = setup();
    let resolveLogin: (api: API) => void = () => undefined;
    s.login.mockImplementation(() => new Promise<API>((resolve) => { resolveLogin = resolve; }));
    await expect(discoverUid({ directory: s.directory, timeoutMs: 20 }, s)).rejects.toMatchObject({ code: 'timeout' });
    resolveLogin(s.api);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(s.listener.start).not.toHaveBeenCalled();
    expect(s.listener.stop).toHaveBeenCalledTimes(1);
    expect(readdirSync(s.directory)).toEqual([]);
  });
});
