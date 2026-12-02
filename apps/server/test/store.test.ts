import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Store } from '../src/db/store.js';
import type { NormalizedMessage, TurnContext } from '../src/types.js';
import { MIGRATION_V1 } from '../src/db/migration.js';

export const message = (senderUid = 'owner-a', messageId = 'm1'): NormalizedMessage => ({
  accountKey: 'default', messageId, threadId: senderUid, senderUid,
  threadType: 'private', isSelf: false, text: 'Chào bạn', receivedAt: Date.now(),
});

describe('SQLite tenant, idempotency và retention', () => {
  const stores: Store[] = [];
  const directories: string[] = [];
  afterEach(() => {
    stores.forEach((store) => store.close());
    stores.length = 0;
    directories.forEach((dir) => rmSync(dir, { recursive: true, force: true }));
    directories.length = 0;
  });
  function setup(file = ':memory:') {
    const store = new Store(file);
    stores.push(store);
    store.addOwner('a', 'Nhà hàng A', 'owner-a', 'default');
    store.addOwner('b', 'Nhà hàng B', 'owner-b', 'default');
    return store;
  }
  function turn(store: Store, uid = 'owner-a', id = 'm1', at = Date.now()): TurnContext {
    const incoming = { ...message(uid, id), receivedAt: at };
    const auth = store.authorize(incoming);
    if (!auth) throw new Error('test binding missing');
    const result = store.claim(auth, incoming);
    if (!result) throw new Error('test duplicate');
    return result;
  }
  it('deny lạ/nhóm/self/khóa và một owner active, không chuyển UID qua tenant', () => {
    const store = setup();
    expect(store.authorize(message('stranger'))).toBeNull();
    expect(store.authorize({ ...message(), threadType: 'group' })).toBeNull();
    expect(store.authorize({ ...message(), isSelf: true })).toBeNull();
    expect(() => store.addOwner('a', 'A', 'another-owner', 'default')).toThrow();
    expect(() => store.addOwner('b', 'B', 'owner-a', 'default')).toThrow();
    store.blockUser('default', 'owner-a');
    expect(store.authorize(message())).toBeNull();
    store.blockCustomer('b');
    expect(store.authorize(message('owner-b'))).toBeNull();
  });
  it('một chủ mỗi customer trên mọi account, schema binding vẫn giữ account riêng', () => {
    const store = setup();
    expect(() => store.addOwner('a', 'A', 'owner-other', 'other-account')).toThrow();
  });
  it('note receipt không lặp, không đọc/xóa note của khách khác, quyền đọc lại tại write', async () => {
    const store = setup();
    const a = turn(store);
    const b = turn(store, 'owner-b');
    const first = store.saveNote(a, 'Mua gạo', false);
    expect(store.saveNote(a, 'Mua gạo', false).id).toBe(first.id);
    expect(() => store.saveNote(a, 'Mua thịt', false)).toThrow();
    expect(await store.listNotes(b, 10)).toEqual([]);
    expect(store.deleteNote('b', first.id)).toBe(false);
    expect(await store.listNotes(a, 10)).toHaveLength(1);
    store.blockUser('default', 'owner-a');
    expect(() => store.saveNote(a, 'Mua gạo', false)).toThrow();
  });
  it('dedup survives restart và sending trở thành unknown, không hồi sinh', () => {
    const directory = mkdtempSync(join(tmpdir(), 'zalo-store-'));
    directories.push(directory);
    const file = join(directory, 'test.db');
    const store = setup(file);
    const context = turn(store);
    const replyId = store.prepareReply(context, 'Xin chào', 'ai');
    expect(store.markSending(replyId, context)).toBe(true);
    store.close();
    stores.splice(stores.indexOf(store), 1);
    const reopened = new Store(file);
    stores.push(reopened);
    reopened.recover();
    const auth = reopened.authorize(message());
    expect(auth).not.toBeNull();
    expect(reopened.claim(auth!, message())).toBeNull();
    expect(reopened.deliveryState(replyId)).toBe('unknown');
    expect(reopened.pendingReplies()).toEqual([]);
  });
  it('xóa nội dung quá 30 ngày và ngoài N tin, giữ note và dấu trùng', async () => {
    const store = setup();
    const old = turn(store, 'owner-a', 'old', Date.now() - 31 * 86_400_000);
    const note = store.saveNote(old, 'Ghi chú lâu dài', false);
    const recent = turn(store, 'owner-a', 'new');
    const reply = store.prepareReply(recent, 'Chào chủ', 'ai');
    store.markSending(reply, recent);
    store.finishDelivery(reply, 'sent', 'r1');
    store.prune(2, Date.now());
    expect((await store.history(recent, 20)).map((entry) => entry.text)).toEqual(['Chào bạn', 'Chào chủ']);
    expect((await store.listNotes(recent, 10))[0]?.id).toBe(note.id);
    expect(store.claim(store.authorize(message())!, { ...message(), messageId: 'old' })).toBeNull();
  });
  it('purge xóa dữ liệu khách và vô hiệu auth cũ, không ảnh hưởng tenant khác', async () => {
    const store = setup();
    const a = turn(store);
    const b = turn(store, 'owner-b');
    store.saveNote(a, 'A', false);
    store.saveNote(b, 'B', false);
    store.purgeCustomer('a');
    expect(store.authorize(message())).toBeNull();
    expect(store.isActive(a)).toBe(false);
    expect(() => store.saveNote(a, 'A', false)).toThrow();
    expect(await store.listNotes(b, 10)).toHaveLength(1);
  });
  it('recovery không hồi sinh reply pending quá cũ', () => {
    const store = setup();
    const context = turn(store);
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now - 180_000);
    const id = store.prepareReply(context, 'Reply cũ', 'ai');
    clock.mockRestore();
    store.recover();
    expect(store.pendingReplies()).toEqual([]);
    expect(store.deliveryState(id)).toBe('suppressed');
  });
  it('employee active không được authorize và unknown không giữ nội dung', () => {
    const dir = mkdtempSync(join(tmpdir(), 'zalo-state-')); directories.push(dir);
    const file = join(dir, 'test.db'), store = setup(file);
    const context = turn(store);
    const reply = store.prepareReply(context, 'body must be cleared', 'ai');
    store.markSending(reply, context); store.finishDelivery(reply, 'unknown');
    const inspect = new DatabaseSync(file);
    try {
      expect((inspect.prepare('SELECT count(*) AS n FROM conversation_messages WHERE content IS NOT NULL').get() as { n: number }).n).toBe(0);
      inspect.prepare("UPDATE allowed_zalo_users SET role='employee' WHERE zalo_uid='owner-a'").run();
      expect(store.authorize(message())).toBeNull();
    } finally { inspect.close(); }
  });
  it('store_manager được authorize nhưng không thay thế owner', () => {
    const store = setup();
    store.addStoreManager('a', 'manager-a', 'default');
    const auth = store.authorize(message('manager-a'));
    expect(auth).toMatchObject({ customerId: 'a', role: 'store_manager' });
    expect(store.authorize(message('owner-a'))).toMatchObject({ role: 'owner' });
    store.removeStoreManager('default', 'manager-a');
    expect(store.authorize(message('manager-a'))).toBeNull();
  });
  it('migration v1→v2 rollback nguyên trạng nếu DB cũ có hai owner', () => {
    const dir = mkdtempSync(join(tmpdir(), 'zalo-migrate-')); directories.push(dir);
    const file = join(dir, 'test.db');
    const initial = new DatabaseSync(file);
    initial.exec(MIGRATION_V1);
    initial.prepare("INSERT INTO customers VALUES ('a','A','active',0)").run();
    initial.prepare("INSERT INTO allowed_zalo_users VALUES ('u1','a','bot1','uid1','owner','active',0)").run();
    initial.prepare("INSERT INTO allowed_zalo_users VALUES ('u2','a','bot2','uid2','owner','active',0)").run();
    initial.close();
    expect(() => new Store(file)).toThrow();
    const check = new DatabaseSync(file);
    try {
      expect((check.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBe(1);
      expect((check.prepare('SELECT count(*) AS n FROM allowed_zalo_users').get() as { n: number }).n).toBe(2);
    } finally { check.close(); }
  });
});
