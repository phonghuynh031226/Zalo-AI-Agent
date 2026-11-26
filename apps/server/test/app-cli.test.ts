import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { runAdmin } from '../src/cli.js';
import { createSafeLogger } from '../src/logging.js';
import { Store } from '../src/db/store.js';

describe('health, CLI và log', () => {
  it('health chỉ trạng thái, không credential; offline báo 503', async () => {
    let status = 'online';
    const app = buildApp(() => status);
    expect((await app.inject('/health')).json()).toEqual({ status: 'ok', zalo: 'online' });
    status = 'needs_login';
    expect((await app.inject('/health')).statusCode).toBe(503);
    expect((await app.inject('/admin')).statusCode).toBe(404);
    await app.close();
  });
  it('CLI thêm/khóa và purge khách đã thu hồi, không in UID', () => {
    const store = new Store(':memory:');
    try {
      const result = runAdmin(['add-owner', '--customer', 'a', '--name', 'A', '--uid', '100001'], store, 'default');
      expect(result).not.toContain('100001');
      runAdmin(['block-user', '--uid', '100001'], store, 'default');
      expect(() => runAdmin(['purge-customer', '--customer', 'a'], store, 'default')).toThrow();
      expect(runAdmin(['purge-customer', '--customer', 'a', '--confirm', 'a'], store, 'default')).toContain('Đã xóa');
    } finally { store.close(); }
  });
  it('logger chỉ whitelist metrics/mã lỗi, không raw message/UID/key', () => {
    let output = '';
    const sink = new Writable({ write(chunk, _encoding, done) { output += String(chunk); done(); } });
    const log = createSafeLogger(sink);
    log('ai_failed', { code: 'quota', text: 'secret content', uid: '100001', apiKey: 'private-key' });
    expect(output).toContain('quota');
    expect(output).not.toMatch(/secret content|100001|private-key/);
  });
});
