import { afterEach, describe, expect, it } from 'vitest';
import { Store } from '../src/db/store.js';
import { ToolRegistry } from '../src/tools/registry.js';
import type { TurnContext } from '../src/types.js';

describe('tool registry và scope backend', () => {
  const stores: Store[] = [];
  afterEach(() => { stores.forEach((s) => s.close()); stores.length = 0; });
  function setup() {
    const store = new Store(':memory:'); stores.push(store);
    store.addOwner('a', 'A', 'a', 'default');
    const incoming = { accountKey: 'default', messageId: 'm1', threadId: 'a', senderUid: 'a', threadType: 'private' as const, isSelf: false, text: 'Lưu ghi chú: Mua gạo', receivedAt: Date.now() };
    const auth = store.authorize(incoming)!;
    return { store, turn: store.claim(auth, incoming) as TurnContext, tools: new ToolRegistry(store) };
  }
  it('4 tool có schema strict, model không đặt tenant/UID hoặc timezone', async () => {
    const { tools, turn } = setup();
    expect(tools.declarations().map((t) => t.name)).toEqual(['get_current_time', 'save_note', 'list_notes', 'create_reminder']);
    await expect(tools.execute(turn, { name: 'save_note', args: { content: 'Mua gạo', customer_id: 'b' } }, { saveContent: 'Mua gạo' })).rejects.toThrow();
    await expect(tools.execute(turn, { name: 'get_current_time', args: { timezone: 'UTC' } }, {})).rejects.toThrow();
    await expect(tools.execute(turn, { name: 'list_notes', args: { limit: 1.5 } }, {})).rejects.toThrow();
    await expect(tools.execute(turn, { name: 'shell', args: {} }, {})).rejects.toThrow();
  });
  it('save phải có intent rõ và nội dung khớp, chặn sensitive; revoke vẫn chặn time', async () => {
    const { store, tools, turn } = setup();
    await expect(tools.execute(turn, { name: 'save_note', args: { content: 'Mua gạo' } }, {})).rejects.toThrow();
    await expect(tools.execute(turn, { name: 'save_note', args: { content: 'Nội dung khác' } }, { saveContent: 'Mua gạo' })).rejects.toThrow();
    await expect(tools.execute(turn, { name: 'save_note', args: { content: 'OTP 123456' } }, { saveContent: 'OTP 123456' })).rejects.toThrow();
    store.blockUser('default', 'a');
    await expect(tools.execute(turn, { name: 'get_current_time', args: {} }, {})).rejects.toThrow();
  });
  it('list note backend render, giờ Việt Nam và note receipt', async () => {
    const { tools, turn } = setup();
    const saved = await tools.execute(turn, { name: 'save_note', args: { content: 'Mua gạo' } }, { saveContent: 'Mua gạo' });
    expect(saved.text).toContain('Đã lưu');
    expect(saved.contextEligible).toBe(false);
    const listed = await tools.execute(turn, { name: 'list_notes', args: {} }, {});
    expect(listed.text).toContain('Mua gạo');
    expect(listed.contextEligible).toBe(false);
    expect((await tools.execute(turn, { name: 'get_current_time', args: {} }, {})).text).toContain('Asia/Ho_Chi_Minh');
  });
});
