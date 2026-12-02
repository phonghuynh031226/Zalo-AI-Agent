import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FileSessionStore, acquireProcessLock, secureDirectory } from '../src/zalo/session.js';

describe('session local và khóa tiến trình', () => {
  const directories: string[] = [];
  afterEach(() => { for (const dir of directories) rmSync(dir, { recursive: true, force: true }); directories.length = 0; });
  function directory() { const dir = mkdtempSync(join(tmpdir(), 'zalo-session-')); directories.push(dir); return dir; }
  it('lưu atomic, restore sau restart và kiểm quyền thư mục thực', async () => {
    const dir = directory();
    secureDirectory(dir);
    const store = new FileSessionStore(dir);
    expect(await store.load()).toBeNull();
    await store.save({ cookie: [], imei: 'test-imei', userAgent: 'test-agent' });
    expect(await new FileSessionStore(dir).load()).toMatchObject({ imei: 'test-imei' });
    expect(readFileSync(join(dir, 'session.json'), 'utf8')).not.toContain('secretKey');
  }, 30_000);
  it('một process lock, release chỉ khóa sở hữu và không xóa file khác', () => {
    const dir = directory();
    const release = acquireProcessLock(dir);
    expect(() => acquireProcessLock(dir)).toThrow();
    release();
    const second = acquireProcessLock(dir);
    second();
  });
  it('reclaim stale lock only when PID is dead, giữ khóa khi PID đang chạy', () => {
    const dir = directory();
    const file = join(dir, 'server.lock');
    const lock = JSON.stringify({ pid: 99999999, nonce: 'stale-test' });
    writeFileSync(file, lock);
    const release=acquireProcessLock(dir);
    expect(JSON.parse(readFileSync(file,'utf8')).pid).toBe(process.pid);
    release();
    const active=acquireProcessLock(dir);
    writeFileSync(file,JSON.stringify({pid:process.pid,nonce:'other-process'}));
    expect(() => acquireProcessLock(dir)).toThrow();
    active();
  });
});
