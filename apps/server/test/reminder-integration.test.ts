import { afterEach, describe, expect, it, vi } from 'vitest';
import { Store } from '../src/db/store.js';
import { loadConfig } from '../src/config.js';
import { Orchestrator } from '../src/orchestrator.js';
import { GeminiProvider } from '../src/ai/gemini.js';
import { ToolRegistry } from '../src/tools/registry.js';
import type { AiProvider, NormalizedMessage, ZaloGateway } from '../src/types.js';

const now = Date.parse('2026-11-26T10:00:00+07:00');
const incoming = (text: string, id = 'm1', uid = 'owner-a'): NormalizedMessage => ({ accountKey: 'default', messageId: id, threadId: uid, senderUid: uid, threadType: 'private', isSelf: false, text, receivedAt: Date.now() });
describe('reminder pipeline', () => {
  const stores: Store[] = [];
  afterEach(() => { stores.forEach((store) => store.close()); stores.length = 0; vi.useRealTimers(); });
  function setup() {
    vi.useFakeTimers(); vi.setSystemTime(now);
    const store = new Store(':memory:'); stores.push(store);
    store.addOwner('a', 'A', 'owner-a', 'default'); store.addOwner('b', 'B', 'owner-b', 'default');
    const generate = vi.fn<AiProvider['generate']>().mockResolvedValue({ kind: 'text', text: 'Xin chào', usage: {} });
    const countTokens = vi.fn<AiProvider['countTokens']>().mockResolvedValue(100);
    const sendText = vi.fn<ZaloGateway['sendText']>().mockResolvedValue({ status: 'confirmed', remoteMessageId: 'r1' });
    const o = new Orchestrator({ store, provider: { generate, countTokens }, gateway: { start: vi.fn(), stop: vi.fn(), sendText }, config: loadConfig({ GEMINI_MODEL: 'test', GEMINI_API_KEY: 'test' }) });
    const proposal = (text = 'gọi bếp', run_at = '2026-11-27T07:00:00+07:00') => generate.mockResolvedValueOnce({ kind: 'tools', calls: [{ name: 'create_reminder', args: { text, run_at } }], usage: {} });
    return { store, generate, countTokens, sendText, o, proposal, auth: store.authorize(incoming(''))! };
  }
  it('creates once, confirms backend id/time and excludes results from future history', async () => {
    const s = setup(); s.proposal();
    await s.o.handle(incoming('Nhắc tôi gọi bếp ngày mai 7h sáng'));
    expect(s.store.jobs.listReminders(s.auth)).toHaveLength(1);
    const job = s.store.jobs.listReminders(s.auth)[0]!;
    expect(s.sendText.mock.calls[0]?.[1]).toContain(job.id);
    expect(s.sendText.mock.calls[0]?.[1]).toContain('27/11/2026');
    expect(s.generate).toHaveBeenCalledTimes(1);
    await s.o.handle(incoming('Chào', 'm2'));
    expect(JSON.stringify(s.generate.mock.calls[1]?.[0].messages)).not.toContain('gọi bếp');
    expect(s.generate.mock.calls[0]?.[0].backendTimeContext).toMatch(/thứ năm.*26\/11\/2026/iu);
    expect(s.generate.mock.calls[0]?.[0].backendTimeContext).toContain('receivedAt');
  });
  it('accepts a complete temporal prefix and preserves all following reminder content in one generation', async () => {
    const s = setup(); s.proposal('uống nước', '2026-11-26T10:02:00+07:00');
    await s.o.handle(incoming('nhắc tôi 2 phút nữa uống nước'));
    expect(s.store.jobs.listReminders(s.auth)[0]).toMatchObject({ content: 'uống nước', runAt: Date.parse('2026-11-26T10:02:00+07:00') });
    expect(s.generate).toHaveBeenCalledTimes(1);
  });
  it('keeps an ambiguous request for immediate clarification, without accepting a guessed timestamp', async () => {
    const s = setup(); s.proposal();
    await s.o.handle(incoming('Nhắc tôi gọi bếp 7h'));
    expect(s.store.jobs.listReminders(s.auth)).toHaveLength(0);
    s.proposal(); await s.o.handle(incoming('sáng mai', 'm2'));
    expect(s.store.jobs.listReminders(s.auth)).toHaveLength(1);
  });
  it('rejects invented contents, wrong timestamps, past commits and sensitive source before AI', async () => {
    const s = setup(); s.proposal('nội dung bịa');
    await s.o.handle(incoming('Nhắc tôi gọi bếp ngày mai 7h sáng'));
    s.proposal('gọi bếp', '2026-11-28T07:00:00+07:00');
    await s.o.handle(incoming('Nhắc tôi gọi bếp ngày mai 7h sáng', 'm2'));
    s.generate.mockImplementationOnce(async () => { vi.setSystemTime(now + 120_000); return { kind: 'tools', calls: [{ name: 'create_reminder', args: { text: 'gọi bếp', run_at: '2026-11-26T10:01:00+07:00' } }], usage: {} }; });
    await s.o.handle(incoming('Nhắc tôi gọi bếp sau 1 phút', 'm3'));
    await s.o.handle(incoming('Nhắc tôi mật khẩu abc ngày mai 7h sáng', 'm4'));
    expect(s.store.jobs.listReminders(s.auth)).toHaveLength(0);
    expect(s.generate).toHaveBeenCalledTimes(3);
    expect(s.sendText.mock.calls.at(-1)?.[1]).toContain('không gửi');
  });
  it('rejects model subsets and negation reversals while saving exact full content', async () => {
    const s = setup();
    s.proposal('chuyển tiền', '2026-11-26T10:05:00+07:00');
    await s.o.handle(incoming('Nhắc tôi không chuyển tiền sau 5 phút', 'negation'));
    s.proposal('gọi bếp', '2026-11-26T10:05:00+07:00');
    await s.o.handle(incoming('Nhắc tôi chỉ gọi bếp nếu khách xác nhận sau 5 phút', 'subset'));
    expect(s.store.jobs.listReminders(s.auth)).toHaveLength(0);
    s.proposal('không chuyển tiền', '2026-11-26T10:05:00+07:00');
    await s.o.handle(incoming('Nhắc tôi không chuyển tiền sau 5 phút', 'full'));
    expect(s.store.jobs.listReminders(s.auth)[0]?.content).toBe('không chuyển tiền');
  });
  it('lists/cancels locally with owner isolation and handles malformed syntax', async () => {
    const s = setup(); s.proposal(); await s.o.handle(incoming('Nhắc tôi gọi bếp ngày mai 7h sáng'));
    const id = s.store.jobs.listReminders(s.auth)[0]!.id;
    await s.o.handle(incoming('/lich', 'l1', 'owner-b'));
    expect(s.sendText.mock.calls.at(-1)?.[1]).not.toContain('gọi bếp');
    await s.o.handle(incoming(`/huy-lich ${id}`, 'c1', 'owner-b'));
    expect(s.store.jobs.listReminders(s.auth)).toHaveLength(1);
    await s.o.handle(incoming('/lich', 'l2'));
    expect(s.sendText.mock.calls.at(-1)?.[1]).toContain(id);
    await s.o.handle(incoming('/huy-lich nope', 'c2'));
    await s.o.handle(incoming('/huy-lich 00000000-0000-0000-0000-000000000000', 'c-zero'));
    expect(s.sendText.mock.calls.at(-1)?.[1]).toContain('Không tìm thấy');
    await s.o.handle(incoming(`/huy-lich ${id}`, 'c3'));
    expect(s.store.jobs.listReminders(s.auth)).toHaveLength(0);
    expect(s.generate).toHaveBeenCalledTimes(1); expect(s.countTokens).toHaveBeenCalledTimes(1);
  });
  it('validates strict payloads, ISO offsets, codepoint length and missing reminder contents', async () => {
    const s = setup();
    const message = incoming('Nhắc tôi gọi bếp ngày mai 7h sáng');
    const context = s.store.claim(s.auth, message)!;
    const registry = new ToolRegistry(s.store);
    for (const args of [{ text: 'gọi bếp', run_at: '2026-11-27T07:00:00' }, { text: 'gọi bếp', run_at: '2026-11-27T07:00:00+07:00', customer_id: 'b' }, { text: '🦀'.repeat(1001), run_at: '2026-11-27T07:00:00+07:00' }]) await expect(registry.execute(context, { name: 'create_reminder', args }, {})).rejects.toThrow();
    s.proposal('sau 5 phút', '2026-11-26T10:05:00+07:00');
    await s.o.handle(incoming('Nhắc tôi sau 5 phút', 'm2'));
    expect(s.store.jobs.listReminders(s.auth)).toHaveLength(0);
  });
  it('never injects local notes or auth identifiers into reminder requests', async () => {
    const s = setup(); await s.o.handle(incoming('Lưu ghi chú: PRIVATE_NOTE_RECIPE', 'n1'));
    s.proposal(); await s.o.handle(incoming('Nhắc tôi gọi bếp ngày mai 7h sáng', 'n2'));
    const serialized = JSON.stringify(s.generate.mock.calls);
    expect(serialized).not.toMatch(/PRIVATE_NOTE_RECIPE|owner-a|owner-b/);
    expect(s.generate).toHaveBeenCalledTimes(1);
  });
  it('does not allow text-only model claims that a reminder was saved', async () => {
    const s = setup(); s.generate.mockResolvedValueOnce({ kind: 'text', text: 'Đã tạo lịch nhắc thành công', usage: {} });
    await s.o.handle(incoming('Nhắc tôi gọi bếp ngày mai 7h sáng'));
    expect(s.sendText.mock.calls[0]?.[1]).not.toContain('thành công');
    expect(s.store.jobs.listReminders(s.auth)).toHaveLength(0);
    s.generate.mockResolvedValueOnce({ kind: 'text', text: 'Tôi sẽ nhắc sau 5 phút.', usage: {} });
    await s.o.handle(incoming('Nhắc tôi gọi bếp sau 5 phút', 'm2'));
    expect(s.sendText.mock.calls.at(-1)?.[1]).not.toContain('Tôi sẽ nhắc');
  });
  it('refreshes processing clock after counting while relative time remains anchored to receivedAt', async () => {
    const s = setup();
    s.countTokens.mockImplementationOnce(async () => { vi.setSystemTime(now + 60_000); return 100; });
    s.proposal('gọi bếp', '2026-11-26T10:05:00+07:00');
    await s.o.handle(incoming('Nhắc tôi gọi bếp sau 5 phút'));
    expect(s.generate.mock.calls[0]?.[0].backendTimeContext).toContain('03:01:00.000Z');
    expect(s.generate.mock.calls[0]?.[0].backendTimeContext).toContain('receivedAt: 2026-11-26T03:00:00.000Z');
    expect(s.store.jobs.listReminders(s.auth)[0]?.runAt).toBe(Date.parse('2026-11-26T10:05:00+07:00'));
  });
  it('serializes backend clock only in system instruction; no second generation', async () => {
    const generateContent = vi.fn().mockResolvedValue({ candidates: [{ content: { parts: [{ functionCall: { name: 'get_current_time', args: {} } }] } }] });
    const p = new GeminiProvider({ apiKey: 'test', model: 'test', timeoutMs: 1000, maxOutputTokens: 800 }, { models: { generateContent, countTokens: vi.fn() } });
    await p.generate({ messages: [{ role: 'user', text: 'Mấy giờ?' }], tools: [], backendTimeContext: 'CLOCK_ONLY_26/11/2026' }, new AbortController().signal);
    expect(generateContent).toHaveBeenCalledTimes(1);
    expect(generateContent.mock.calls[0]?.[0].config.systemInstruction).toContain('CLOCK_ONLY');
    expect(JSON.stringify(generateContent.mock.calls[0]?.[0].contents)).not.toContain('CLOCK_ONLY');
  });
});
