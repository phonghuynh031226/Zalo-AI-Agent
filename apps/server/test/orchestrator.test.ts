import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProviderError } from '../src/ai/gemini.js';
import { loadConfig } from '../src/config.js';
import { Store } from '../src/db/store.js';
import { Orchestrator } from '../src/orchestrator.js';
import type { AiProvider, NormalizedMessage, ZaloGateway } from '../src/types.js';

const incoming = (text = 'Chào', id = 'm1', uid = 'owner-a'): NormalizedMessage => ({
  accountKey: 'default', messageId: id, threadId: uid, senderUid: uid,
  threadType: 'private', isSelf: false, text, receivedAt: Date.now(),
});

describe('pipeline với gateway và Gemini giả, SQLite thật', () => {
  const stores: Store[] = [];
  afterEach(() => { stores.forEach((s) => s.close()); stores.length = 0; });
  function setup(overrides: Record<string, string> = {}) {
    const config = loadConfig({ GEMINI_MODEL: 'test-model', GEMINI_API_KEY: 'test-key', ...overrides });
    const store = new Store(':memory:'); stores.push(store);
    store.addOwner('a', 'A', 'owner-a', 'default');
    store.addOwner('b', 'B', 'owner-b', 'default');
    const generate = vi.fn<AiProvider['generate']>().mockResolvedValue({ kind: 'text', text: 'Xin chào', usage: { input: 10, output: 5, total: 15 } });
    const countTokens = vi.fn<AiProvider['countTokens']>().mockResolvedValue(100);
    const sendText = vi.fn<ZaloGateway['sendText']>().mockResolvedValue({ status: 'confirmed', remoteMessageId: 'r1' });
    const gateway: ZaloGateway = { start: vi.fn(), stop: vi.fn(), sendText };
    const orchestrator = new Orchestrator({ store, provider: { generate, countTokens }, gateway, config });
    return { config, store, generate, countTokens, sendText, orchestrator };
  }
  it('HTTP diagnostics survive to safe terminal log without user content', async () => {
    const s=setup(); const log=vi.fn();
    const provider={generate:vi.fn().mockRejectedValue(new ProviderError('invalid_argument',{httpStatus:400,googleStatus:'INVALID_ARGUMENT',sdkErrorClass:'ApiError'})),countTokens:s.countTokens};
    const o=new Orchestrator({store:s.store,provider,gateway:{start:vi.fn(),stop:vi.fn(),sendText:s.sendText},config:s.config,log});
    await o.handle(incoming('PRIVATE_CONTENT'));
    expect(log).toHaveBeenCalledWith('ai_failed',expect.objectContaining({code:'invalid_argument',httpStatus:400,googleStatus:'INVALID_ARGUMENT',sdkErrorClass:'ApiError'}));
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/PRIVATE_CONTENT|owner-a|test-key/);
  });
  it('token limit fallback sends no partial tool result', async () => {
    const s=setup();s.generate.mockResolvedValue({kind:'output_limit',usage:{thinking:800,finishReason:'MAX_TOKENS'}});
    await s.orchestrator.handle(incoming());
    expect(s.sendText.mock.calls[0]?.[1]).toContain('giới hạn');
    expect(await s.store.listNotes(s.store.authorize(incoming())!,10)).toEqual([]);
  });
  it('stranger, group owner, self, blocked user/customer không gọi AI/tool/send', async () => {
    const s = setup();
    await s.orchestrator.handle(incoming('Chào', 's', 'stranger'));
    await s.orchestrator.handle({ ...incoming(), threadType: 'group' });
    await s.orchestrator.handle({ ...incoming(), isSelf: true });
    s.store.blockUser('default', 'owner-a');
    await s.orchestrator.handle(incoming());
    s.store.blockCustomer('b');
    await s.orchestrator.handle(incoming('Lưu ghi chú: B', 'b', 'owner-b'));
    expect(s.generate).not.toHaveBeenCalled();
    expect(s.countTokens).not.toHaveBeenCalled();
    expect(s.sendText).not.toHaveBeenCalled();
  });
  it('chống trùng đồng thời và sau xử lý, chat giữ ngữ cảnh theo tenant', async () => {
    const s = setup();
    await Promise.all([s.orchestrator.handle(incoming()), s.orchestrator.handle(incoming())]);
    expect(s.generate).toHaveBeenCalledTimes(1);
    expect(s.sendText).toHaveBeenCalledTimes(1);
    await s.orchestrator.handle(incoming('Tiếp nhé', 'm2'));
    expect(s.generate.mock.calls[1]?.[0].messages.map((m) => m.text)).toEqual(['Chào', 'Xin chào', 'Tiếp nhé']);
    await s.orchestrator.handle(incoming('B đây', 'b1', 'owner-b'));
    expect(s.generate.mock.calls[2]?.[0].messages).toEqual([{ role: 'user', text: 'B đây' }]);
  });
  it('note backend-only: lưu/xem/xóa, không lên Gemini hoặc vào history gửi Google', async () => {
    const s = setup();
    await s.orchestrator.handle(incoming('Lưu ghi chú: Gọi nhà cung cấp 0912345678', 'n1'));
    await s.orchestrator.handle(incoming('Xem ghi chú của tôi', 'n2'));
    expect(s.generate).not.toHaveBeenCalled();
    expect(s.sendText.mock.calls[1]?.[1]).toContain('Gọi nhà cung cấp 0912345678');
    const auth = s.store.authorize(incoming())!;
    const note = (await s.store.listNotes(auth, 10))[0]!;
    await s.orchestrator.handle(incoming('Chào', 'm2'));
    expect(JSON.stringify(s.generate.mock.calls)).not.toContain('nhà cung cấp');
    await s.orchestrator.handle(incoming(`/xoa-ghi-chu ${note.id}`, 'n3'));
    expect(await s.store.listNotes(auth, 10)).toEqual([]);
  });
  it('refuse secret trước Gemini, không lưu note hoặc log nội dung', async () => {
    const s = setup();
    await s.orchestrator.handle(incoming('Lưu ghi chú: mật khẩu abc123'));
    expect(s.generate).not.toHaveBeenCalled();
    expect(s.sendText.mock.calls[0]?.[1]).toContain('không gửi');
    expect(await s.store.listNotes(s.store.authorize(incoming())!, 10)).toEqual([]);
  });
  it('model list_notes kết thúc ở renderer, không có lượt Google tiếp theo hay history note', async () => {
    const s = setup();
    await s.orchestrator.handle(incoming('Lưu ghi chú: bí quyết món canh', 'n1'));
    s.generate.mockResolvedValueOnce({ kind: 'tools', calls: [{ name: 'list_notes', args: {} }], usage: {} });
    await s.orchestrator.handle(incoming('Cho tôi xem những gì đã lưu', 'n2'));
    expect(s.sendText.mock.calls[1]?.[1]).toContain('bí quyết món canh');
    await s.orchestrator.handle(incoming('Chào', 'n3'));
    expect(s.generate).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(s.generate.mock.calls)).not.toContain('bí quyết món canh');
  });
  it('revoke đang chờ AI: không chạy tool hoặc trả lời', async () => {
    const s = setup();
    s.generate.mockImplementationOnce(async () => {
      s.store.blockUser('default', 'owner-a');
      return { kind: 'tools', calls: [{ name: 'get_current_time', args: {} }], usage: {} };
    });
    await s.orchestrator.handle(incoming());
    expect(s.sendText).not.toHaveBeenCalled();
  });
  it('quota/empty/blocked fallback một lần; unknown send không fallback/resend', async () => {
    const s = setup();
    s.generate.mockRejectedValueOnce(Object.assign(new Error('not logged'), { code: 'quota' }));
    await s.orchestrator.handle(incoming());
    expect(s.sendText.mock.calls[0]?.[1]).toContain('hạn mức');
    s.generate.mockResolvedValueOnce({ kind: 'empty', usage: {} });
    s.sendText.mockResolvedValueOnce({ status: 'unknown', code: 'timeout' });
    await s.orchestrator.handle(incoming('Tiếp', 'm2'));
    await s.orchestrator.recover();
    await s.orchestrator.handle(incoming('Tiếp', 'm2'));
    expect(s.sendText).toHaveBeenCalledTimes(2);
  });
  it('hạn mức phút/ngày được kiểm trước countTokens, restart không xóa quota', async () => {
    const s = setup({ USER_RPM: '2', USER_DAILY_LIMIT: '2' });
    await s.orchestrator.handle(incoming('Một', '1'));
    await s.orchestrator.handle(incoming('Hai', '2'));
    await s.orchestrator.handle(incoming('Ba', '3'));
    expect(s.generate).toHaveBeenCalledTimes(2);
    expect(s.countTokens).toHaveBeenCalledTimes(2);
    expect(s.sendText.mock.calls[2]?.[1]).toContain('hạn mức');
  });
  it('tool extra tenant không thực thi và late provider không thể gửi', async () => {
    const s = setup({ TURN_TIMEOUT_MS: '30' });
    s.generate.mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve({ kind: 'tools', calls: [{ name: 'save_note', args: { content: 'X', customer_id: 'b' } }], usage: {} }), 80)));
    await s.orchestrator.handle(incoming());
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(s.sendText).toHaveBeenCalledTimes(1);
    expect(await s.store.listNotes(s.store.authorize(incoming())!, 10)).toEqual([]);
  });
  it('tin đến dồn vẫn giữ đúng cặp hội thoại và cắt N theo lượt', async () => {
    const s = setup();
    s.generate.mockResolvedValueOnce({ kind: 'text', text: 'R1', usage: {} }).mockResolvedValueOnce({ kind: 'text', text: 'R2', usage: {} });
    await Promise.all([s.orchestrator.handle(incoming('first', '1')), s.orchestrator.handle(incoming('second', '2'))]);
    await s.orchestrator.handle(incoming('third', '3'));
    expect(s.generate.mock.calls[2]?.[0].messages.map((m) => m.text)).toEqual(['first', 'R1', 'second', 'R2', 'third']);
    s.store.prune(2, Date.now());
    expect((await s.store.history(s.store.authorize(incoming())!, 2)).map((m) => m.text)).toEqual(['third', 'Xin chào']);
  });
  it('quota FIFO không để claim tương lai đẩy yêu cầu đầu ra ngoài hạn mức', async () => {
    const s = setup({ USER_RPM: '2' });
    await Promise.all(['first', 'second', 'third'].map((text, index) => s.orchestrator.handle(incoming(text, String(index)))));
    expect(s.generate.mock.calls.map((call) => call[0].messages.at(-1)?.text)).toEqual(['first', 'second']);
  });
  it('họ lệnh ghi chú chưa đúng cú pháp cũng không ra count/generate', async () => {
    const s = setup();
    await s.orchestrator.handle(incoming('Lưu ghi chú giúp tôi: Nội dung local', 'n1'));
    await s.orchestrator.handle(incoming('Hãy ghi chú giúp tôi về nhà cung cấp', 'n2'));
    expect(s.generate).not.toHaveBeenCalled();
    expect(s.countTokens).not.toHaveBeenCalled();
    expect((await s.store.listNotes(s.store.authorize(incoming())!, 10))[0]?.content).toBe('Nội dung local');
  });
  it('N=2 vẫn giữ cặp hoàn tất trước đó khi có tin sau đang chờ', async () => {
    const s = setup({ HISTORY_MESSAGES: '2' });
    s.generate.mockResolvedValueOnce({ kind: 'text', text: 'R1', usage: {} });
    await Promise.all([s.orchestrator.handle(incoming('first', '1')), s.orchestrator.handle(incoming('second', '2'))]);
    expect(s.generate.mock.calls[1]?.[0].messages.map((m) => m.text)).toEqual(['first', 'R1', 'second']);
  });
});
