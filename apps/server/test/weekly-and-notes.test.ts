import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { isGroupCommand, parseGroupCommand, nextWeeklyRunAt } from '../src/conversation/group-command.js';
import { Store } from '../src/db/store.js';

describe('Weekly group schedule, numbered notes & per-customer group isolation', () => {
  const dirs: string[] = [];
  afterEach(() => {
    while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
  });

  it('parses weekly recurring group schedules in Vietnam time', () => {
    // 2026-11-29 is Sunday in Vietnam (UTC+7)
    const now = Date.parse('2026-11-29T17:08:00+07:00');
    const parsed = parseGroupCommand('Hẹn nhắn vào mỗi thứ 6 lúc 8:00 vô nhóm 1: gửi lịch', now);
    expect(typeof parsed).toBe('object');
    if (typeof parsed !== 'string') {
      expect(parsed.number).toBe(1);
      expect(parsed.text).toBe('gửi lịch');
      expect(parsed.weekly).toEqual({ weekday: 5, hour: 8, minute: 0 });
      expect(parsed.runAt).toBe(Date.parse('2026-12-04T08:00:00+07:00'));

      const following = nextWeeklyRunAt(parsed.weekly!, parsed.runAt!);
      expect(following).toBe(Date.parse('2026-12-11T08:00:00+07:00'));
    }

    expect(isGroupCommand('Hẹn nhóm 1 mỗi thứ 6 lúc 8:00: gửi lịch')).toBe(true);
    const afterTime = parseGroupCommand('Nhắn nhóm 1 lúc 8h ngày mai: kiểm hàng', now);
    expect(typeof afterTime).toBe('object');
    if (typeof afterTime !== 'string') {
      expect(afterTime.number).toBe(1);
      expect(afterTime.text).toBe('kiểm hàng');
      expect(afterTime.runAt).toBe(Date.parse('2026-11-30T08:00:00+07:00'));
    }
  });

  it('numbers notes sequentially and marks done by number', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'zalo-notes-num-'));
    dirs.push(dir);
    const store = new Store(join(dir, 'bot.db'));
    store.addOwner('phong', 'Huỳnh Phong', '111', 'default');
    const auth = store.authorize({
      accountKey: 'default',
      senderUid: '111',
      threadId: '111',
      messageId: 'm1',
      text: 'hi',
      receivedAt: 1000,
      isSelf: false,
      threadType: 'private',
    })!;

    const msg = (id: string) => {
      const ctx = store.claim(auth, {
        accountKey: 'default',
        senderUid: '111',
        threadId: '111',
        messageId: id,
        text: 'ghi chu',
        receivedAt: Date.now(),
        isSelf: false,
        threadType: 'private',
      })!;
      return ctx;
    };

    store.saveNote(msg('n1'), 'ăn sáng', false);
    store.saveNote(msg('n2'), 'phơi đồ', false);

    const list1 = await store.listNotes(auth, 10);
    expect(list1.map((n) => n.content)).toEqual(['ăn sáng', 'phơi đồ']);

    const completed = store.completeNoteByNumber(auth, 2);
    expect(completed?.content).toBe('phơi đồ');

    const list2 = await store.listNotes(auth, 10);
    expect(list2.map((n) => n.content)).toEqual(['ăn sáng']);
    store.close();
  });

  it('isolates group numbering per customer (#1 for Phong and #1 for Nhựt)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'zalo-group-iso-'));
    dirs.push(dir);
    const store = new Store(join(dir, 'bot.db'));
    store.addOwner('phong', 'Huỳnh Phong', '111', 'default');
    store.addOwner('nhut', 'Nguyễn Minh Nhựt', '222', 'default');

    const r1 = store.assignGroupToCustomer('default', 'phong', '100001', 'Nhóm của Phong');
    const r2 = store.assignGroupToCustomer('default', 'nhut', '100002', 'Nhóm của Nhựt');

    expect(r1).toEqual({ number: 1, customerName: 'Huỳnh Phong' });
    expect(r2).toEqual({ number: 1, customerName: 'Nguyễn Minh Nhựt' });
    store.close();
  });
});
