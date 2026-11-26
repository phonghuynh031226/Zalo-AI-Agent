import { EventEmitter } from 'node:events';
import type { API, Zalo } from 'zca-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../src/config.js';
import { ZcaGateway, normalizeMessage } from '../src/zalo/gateway.js';
import type { SessionStorage } from '../src/zalo/session.js';

describe('gateway ZCA với API giả', () => {
  const gateways: ZcaGateway[] = [];
  afterEach(async () => { for (const gateway of gateways) await gateway.stop(); gateways.length = 0; vi.useRealTimers(); });
  function setup(send = vi.fn().mockResolvedValue({ message: { msgId: 1 }, attachment: [] })) {
    const listener = Object.assign(new EventEmitter(), { start: vi.fn(), stop: vi.fn() });
    listener.start.mockImplementation(() => { listener.emit('connected'); });
    const api = { listener, sendMessage: send, getContext: () => ({ cookie: { toJSON: () => ({ cookies: [] }) }, imei: 'test-imei', userAgent: 'test-agent', language: 'vi' }) } as unknown as API;
    const login = vi.fn().mockResolvedValue(api), loginQR = vi.fn().mockResolvedValue(api);
    const session: SessionStorage = { load: vi.fn().mockResolvedValue({ cookie: [], imei: 'test-imei', userAgent: 'test-agent' }), save: vi.fn(), showQr: vi.fn(), clearQr: vi.fn() };
    const config = loadConfig({ GEMINI_API_KEY: 'test', GEMINI_MODEL: 'test', SEND_DELAY_MIN_MS: '10', SEND_DELAY_MAX_MS: '10', SEND_TIMEOUT_MS: '20' });
    const gateway = new ZcaGateway(config, { factory: () => ({ login, loginQR }) as unknown as Zalo, session });
    gateways.push(gateway);
    return { gateway, listener, send, login, loginQR, session };
  }
  it('normalize chỉ private string, không group/self/media; giữ message ID chuỗi', () => {
    const raw = { type: 0, threadId: 'owner', isSelf: false, data: { msgId: '1234567890123456789', uidFrom: 'owner', content: 'Chào' } };
    expect(normalizeMessage(raw, 'default')?.messageId).toBe('1234567890123456789');
    expect(normalizeMessage({ ...raw, type: 1 }, 'default')).toBeNull();
    expect(normalizeMessage({ ...raw, isSelf: true }, 'default')).toBeNull();
    expect(normalizeMessage({ ...raw, data: { ...raw.data, content: {} } }, 'default')).toBeNull();
  });
  it('restore và persist session, callbacks được bắt lỗi; duplicate/kick không reconnect', async () => {
    const s = setup(), receive = vi.fn();
    await s.gateway.start(receive);
    expect(s.login).toHaveBeenCalledTimes(1);
    expect(s.session.save).toHaveBeenCalledTimes(1);
    expect(s.listener.start).toHaveBeenCalledWith({ retryOnClose: false });
    s.listener.emit('error', new Error('secret not logged'));
    s.listener.emit('disconnected', 3000, 'do not log reason');
    expect(s.gateway.status).toBe('conflict');
    expect(s.listener.start).toHaveBeenCalledTimes(1);
  });
  it('pacing giữa hai đợt queue rỗng và kiểm quyền lại sau chờ', async () => {
    const s = setup(); await s.gateway.start(vi.fn());
    const starts: number[] = [];
    s.send.mockImplementation(async () => { starts.push(Date.now()); return { message: { msgId: 1 }, attachment: [] }; });
    const target = { accountKey: 'default', threadId: 'owner', senderUid: 'owner' };
    await s.gateway.sendText(target, 'Một');
    await s.gateway.sendText(target, 'Hai');
    expect(starts[1]! - starts[0]!).toBeGreaterThanOrEqual(9);
    const outcome = await s.gateway.sendText({ ...target, canSend: () => false }, 'Không được gửi');
    expect(outcome.status).toBe('rejected');
    expect(s.send).toHaveBeenCalledTimes(2);
  });
  it('SDK timeout hoặc response thiếu receipt là unknown, không retry', async () => {
    const send = vi.fn().mockImplementation(() => new Promise(() => undefined));
    const s = setup(send); await s.gateway.start(vi.fn());
    const target = { accountKey: 'default', threadId: 'owner', senderUid: 'owner' };
    expect(await s.gateway.sendText(target, 'Chào')).toMatchObject({ status: 'unknown' });
    expect(send).toHaveBeenCalledTimes(1);
  });
  it.each(['1234567890123456789', 42])('server receipt accepts exact string/number ID %s', async (msgId) => {
    const s = setup(vi.fn().mockResolvedValue({message:{msgId},attachment:[]})); await s.gateway.start(vi.fn());
    expect(await s.gateway.sendText({accountKey:'default',threadId:'owner',senderUid:'owner'},'hello')).toEqual({status:'confirmed',remoteMessageId:String(msgId)});
  });
  it.each([null, {}, {msgId:''}, {msgId:0}, {msgId:Number.MAX_SAFE_INTEGER+1}])('missing or unreliable receipt stays unknown, without retry', async (message) => {
    const s = setup(vi.fn().mockResolvedValue({message,attachment:[]})); await s.gateway.start(vi.fn());
    expect(await s.gateway.sendText({accountKey:'default',threadId:'owner',senderUid:'owner'},'hello')).toEqual({status:'unknown',code:'missing_receipt'});
    expect(s.send).toHaveBeenCalledTimes(1);
  });
  it('start sau stop không dùng API cache khi cookie restore đã lỗi', async () => {
    const s = setup();
    await s.gateway.start(vi.fn()); await s.gateway.stop();
    s.login.mockRejectedValueOnce(new Error('expired'));
    await s.gateway.start(vi.fn());
    expect(s.loginQR).toHaveBeenCalledTimes(1);
  });
  it('từ chối QR phải abort để không treo Promise login của ZCA', async () => {
    const s = setup();
    vi.mocked(s.session.load).mockResolvedValue(null);
    let abort = vi.fn<() => void>();
    s.loginQR.mockImplementation((_options, callback) => new Promise((_resolve, reject) => {
      abort = vi.fn(() => reject(new Error('declined')));
      callback({ type: 3, data: { code: 'declined' }, actions: { abort, retry: vi.fn() } });
    }));
    const attempt = s.gateway.start(vi.fn()).catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const count = abort.mock.calls.length;
    abort(); await attempt;
    expect(count).toBe(1);
    expect(s.gateway.status).toBe('needs_login');
  });
  it('kick giữa thời gian pacing chặn gửi tiếp, không dùng session xung đột', async () => {
    const s = setup(); await s.gateway.start(vi.fn());
    const target = { accountKey: 'default', threadId: 'owner', senderUid: 'owner' };
    await s.gateway.sendText(target, 'first');
    const pending = s.gateway.sendText(target, 'second');
    s.listener.emit('disconnected', 3003, 'not logged');
    expect(await pending).toMatchObject({ status: 'rejected' });
    expect(s.send).toHaveBeenCalledTimes(1);
  });
});
