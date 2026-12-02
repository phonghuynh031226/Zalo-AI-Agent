import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadConfig, resolveDataDirectory } from '../src/config.js';
import { formatStartupFailure, StartupError } from '../src/startup-errors.js';
import { main } from '../src/main.js';

const mocks = vi.hoisted(() => ({
  load: vi.fn(), directory: vi.fn(), file: vi.fn(), lock: vi.fn(), release: vi.fn(), log: vi.fn(),
  storeConstructor: vi.fn(), gatewayConstructor: vi.fn(),
  store: { prune: vi.fn(), close: vi.fn() },
  gateway: { status: 'online', start: vi.fn(), stop: vi.fn() },
  pipeline: { handle: vi.fn(), recover: vi.fn(), stop: vi.fn() },
  connectedHook: undefined as (() => void) | undefined,
  scheduler: { start: vi.fn(), connected: vi.fn(), stop: vi.fn() },
  app: { listen: vi.fn(), close: vi.fn() },
}));
vi.mock('../src/config.js', async (original) => ({ ...await original<typeof import('../src/config.js')>(), loadConfig: vi.fn((...args: Parameters<typeof loadConfig>) => mocks.load(...args)) }));
vi.mock('../src/zalo/session.js', () => ({ secureDirectory: mocks.directory, secureFile: mocks.file, acquireProcessLock: mocks.lock }));
vi.mock('../src/db/store.js', () => ({ Store: vi.fn(function () { mocks.storeConstructor(); return mocks.store; }) }));
vi.mock('../src/zalo/gateway.js', () => ({ ZcaGateway: vi.fn(function (_config, options) { mocks.gatewayConstructor(); mocks.connectedHook = options.onConnected; return mocks.gateway; }) }));
vi.mock('../src/ai/gemini.js', () => ({ GeminiProvider: vi.fn(function () { return {}; }) }));
vi.mock('../src/orchestrator.js', () => ({ Orchestrator: vi.fn(function () { return mocks.pipeline; }) }));
vi.mock('../src/scheduler/service.js', () => ({ Scheduler: vi.fn(function () { return mocks.scheduler; }) }));
vi.mock('../src/app.js', () => ({ buildApp: () => mocks.app }));
vi.mock('../src/logging.js', () => ({ createSafeLogger: () => mocks.log }));

const rawSecret = 'private-key-100001-C:/Users/PrivatePerson/secret-dir';
beforeEach(async () => {
  vi.resetAllMocks();
  const actual = await vi.importActual<typeof import('../src/config.js')>('../src/config.js');
  mocks.load.mockReturnValue(actual.loadConfig({ GEMINI_API_KEY: 'test-key', GEMINI_MODEL: 'test-model', ADMIN_PASSWORD_HASH: 'scrypt$0123456789abcdef0123456789abcdef$58733405cec7f5077f2873ce57b11b3db55b6494298e25268333ccdc9b4fa17eacbb2230c2a9a90022266a3c2168343e190ee17d75de9d4a7c574f455e50d7aa', DATA_DIR: '.superpowers/startup-unit' }));
  mocks.lock.mockReturnValue(mocks.release);
  mocks.gateway.status = 'online';
  mocks.connectedHook = undefined;
  mocks.gateway.stop.mockResolvedValue(undefined);
  mocks.pipeline.stop.mockResolvedValue(undefined);
  mocks.scheduler.stop.mockResolvedValue(undefined);
  mocks.scheduler.connected.mockResolvedValue(undefined);
  mocks.app.close.mockResolvedValue(undefined);
});

describe('cấu hình có mã lý do an toàn', () => {
  it.each([
    [{}, 'MISSING_GEMINI_API_KEY'],
    [{ GEMINI_API_KEY: 'test-key' }, 'MISSING_GEMINI_MODEL'],
    [{ GEMINI_API_KEY: ' ', GEMINI_MODEL: 'm' }, 'MISSING_GEMINI_API_KEY'],
    [{ GEMINI_API_KEY: 'test-key', GEMINI_MODEL: 'm', DATA_DIR: '' }, 'INVALID_DATA_DIR'],
    [{ GEMINI_API_KEY: 'test-key', GEMINI_MODEL: 'm', USER_RPM: '-1' }, 'INVALID_CONFIG'],
  ])('%j → %s', async (env, code) => {
    const actual = await vi.importActual<typeof import('../src/config.js')>('../src/config.js');
    expect(() => actual.loadConfig(env)).toThrow(expect.objectContaining({ code }));
  });
  it('root repo và path chứa NUL là INVALID_DATA_DIR, không echo input', () => {
    for (const path of ['.', `${rawSecret}\0`]) {
      try { resolveDataDirectory(path); throw new Error('expected rejection'); }
      catch (error) {
        expect(error).toMatchObject({ code: 'INVALID_DATA_DIR' });
        expect(formatStartupFailure(error)).not.toContain(rawSecret);
      }
    }
  });
});

describe('main giữ nguyên lý do và dọn tài nguyên', () => {
  it.each([
    ['DATA_DIR_ACCESS_FAILED', () => mocks.directory.mockImplementation(() => { throw new Error(rawSecret); })],
    ['ACL_SETUP_FAILED', () => mocks.directory.mockImplementation(() => { throw new StartupError('ACL_SETUP_FAILED'); })],
    ['SERVER_LOCK_EXISTS', () => mocks.lock.mockImplementation(() => { throw new StartupError('SERVER_LOCK_EXISTS'); })],
    ['SERVER_LOCK_FAILED', () => mocks.lock.mockImplementation(() => { throw new Error(rawSecret); })],
    ['SQLITE_INIT_FAILED', () => mocks.storeConstructor.mockImplementation(() => { throw new Error(rawSecret); })],
    ['HTTP_LISTEN_FAILED', () => mocks.app.listen.mockRejectedValue(new Error(rawSecret))],
    ['ZALO_INIT_FAILED', () => mocks.gateway.start.mockRejectedValue(new Error(rawSecret))],
  ] as const)('%s, không mang raw error ra terminal', async (code, fail) => {
    fail();
    const error = await main().catch((e: unknown) => e);
    expect(error).toMatchObject({ code });
    const output = formatStartupFailure(error);
    expect(output).toContain(`[${code}]`);
    expect(output).not.toMatch(/private-key|100001|PrivatePerson|secret-dir/);
    if (['SQLITE_INIT_FAILED', 'HTTP_LISTEN_FAILED', 'ZALO_INIT_FAILED'].includes(code)) expect(mocks.release).toHaveBeenCalledTimes(1);
  });
  it('shutdown waits connection recovery before closing DB', async () => {
    mocks.gateway.status='connecting';
    let finish!:(value:void)=>void;
    mocks.pipeline.recover.mockReturnValue(new Promise<void>(resolve=>{finish=resolve;}));
    await main();mocks.gateway.status='online';mocks.connectedHook?.();
    process.emit('SIGTERM');
    await Promise.resolve();await Promise.resolve();await Promise.resolve();await Promise.resolve();
    expect(mocks.store.close).not.toHaveBeenCalled();
    finish();
    await new Promise(resolve=>setTimeout(resolve,0));
    expect(mocks.store.close).toHaveBeenCalledTimes(1);
  });
  it('boot waits actual connection; reconnect does not repeat boot/recovery', async () => {
    mocks.gateway.status='connecting';
    await main();
    expect(mocks.scheduler.start).toHaveBeenCalledTimes(1);
    expect(mocks.scheduler.connected).not.toHaveBeenCalled();
    mocks.gateway.status='online';mocks.connectedHook?.();
    await Promise.resolve();await Promise.resolve();await Promise.resolve();
    expect(mocks.scheduler.connected).toHaveBeenCalledTimes(1);
    mocks.connectedHook?.();await Promise.resolve();
    expect(mocks.scheduler.connected).toHaveBeenCalledTimes(1);
    expect(mocks.pipeline.recover).toHaveBeenCalledTimes(1);
    process.emit('SIGTERM');await Promise.resolve();await Promise.resolve();
  });
  it('lỗi cleanup không che nguyên nhân HTTP và vẫn nhả lock', async () => {
    mocks.app.listen.mockRejectedValue(new Error(rawSecret));
    mocks.store.close.mockImplementation(() => { throw new Error('cleanup-secret'); });
    await expect(main()).rejects.toMatchObject({ code: 'HTTP_LISTEN_FAILED' });
    expect(mocks.release).toHaveBeenCalledTimes(1);
    expect(mocks.log).toHaveBeenCalledWith('startup_cleanup_failed', { code: 'SHUTDOWN_FAILED' });
  });
  it('async cleanup rejection có mã riêng, vẫn giữ nguyên lỗi startup ban đầu', async () => {
    mocks.app.listen.mockRejectedValue(new Error(rawSecret));
    mocks.gateway.stop.mockRejectedValue(new Error('cleanup-cookie-secret'));
    await expect(main()).rejects.toMatchObject({ code: 'HTTP_LISTEN_FAILED' });
    expect(mocks.log).toHaveBeenCalledWith('startup_cleanup_failed', { code: 'SHUTDOWN_FAILED' });
    expect(mocks.release).toHaveBeenCalledTimes(1);
  });
});

describe('formatter không dùng message/stack/cause tùy ý', () => {
  it('lỗi không biết chỉ in STARTUP_UNKNOWN', () => {
    expect(formatStartupFailure(new Error(rawSecret))).toContain('[STARTUP_UNKNOWN]');
    expect(formatStartupFailure(new Error(rawSecret))).not.toContain(rawSecret);
  });
  it('message bị thay đổi hoặc code giả cũng không đưa bí mật ra ngoài', () => {
    const error = new StartupError('ACL_SETUP_FAILED');
    error.message = rawSecret;
    expect(formatStartupFailure(error)).not.toContain(rawSecret);
    Object.assign(error, { code: rawSecret });
    expect(formatStartupFailure(error)).toContain('[STARTUP_UNKNOWN]');
    expect(formatStartupFailure(error)).not.toContain(rawSecret);
  });
});
