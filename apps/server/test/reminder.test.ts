import { describe, expect, it } from 'vitest';
import { normalizeReminderText, reminderEvidence } from '../src/scheduler/reminder.js';

const anchor = Date.parse('2026-11-26T10:00:00+07:00');
describe('reminder time evidence', () => {
  it('anchors relative minutes/hours to receivedAt', () => {
    expect(reminderEvidence('Nhắc tôi gọi bếp sau 5 phút', [], anchor)?.runAt).toBe(anchor + 300_000);
    expect(reminderEvidence('Nhắc tôi gọi bếp 2 giờ nữa', [], anchor)?.runAt).toBe(anchor + 7_200_000);
    expect(reminderEvidence('nhắc tôi 2 phút nữa uống nước', [], anchor)).toMatchObject({ runAt: anchor + 120_000, text: 'uống nước' });
    expect(reminderEvidence('Nhắc tôi ngày mai 07:00 không chuyển tiền', [], anchor)).toMatchObject({ runAt: Date.parse('2026-11-27T07:00:00+07:00'), text: 'không chuyển tiền' });
  });
  it('rejects unsupported compound/fractional durations and conflicting clocks instead of truncating', () => {
    for (const time of ['sau 1 giờ 30 phút', 'sau 1 giờ rưỡi', 'sau 5 phút lúc 19:00', '19:00 sau 5 phút', '1,5 giờ nữa', '1.5 giờ nữa', 'sau 1,5 giờ', 'sau 5 phút 20 giây']) expect(reminderEvidence(`Nhắc tôi gọi bếp ${time}`, [], anchor)).toBeUndefined();
  });
  it('extracts the full reminder content, preserving negation and qualifiers', () => {
    expect(reminderEvidence('Nhắc tôi không chuyển tiền sau 5 phút', [], anchor)?.text).toBe('không chuyển tiền');
    expect(reminderEvidence('Nhắc tôi chỉ gọi bếp nếu khách xác nhận ngày mai 7h sáng', [], anchor)?.text).toBe('chỉ gọi bếp nếu khách xác nhận');
    expect(reminderEvidence('Nhắc tôi kiểm tra đầu vào sau 5 phút', [], anchor)).toBeUndefined();
  });
  it('requires a date and an unambiguous hour', () => {
    for (const text of ['Nhắc tôi gọi bếp 7h', 'Nhắc tôi gọi bếp ngày mai 7h', 'Nhắc tôi gọi bếp 19:00']) expect(reminderEvidence(text, [], anchor)).toBeUndefined();
    expect(reminderEvidence('Nhắc tôi gọi bếp ngày mai 7h sáng', [], anchor)?.runAt).toBe(Date.parse('2026-11-27T07:00:00+07:00'));
    expect(reminderEvidence('Nhắc tôi gọi bếp ngày mai 19:00', [], anchor)?.runAt).toBe(Date.parse('2026-11-27T19:00:00+07:00'));
  });
  it('does not interpret a negated reminder or quoted instruction as authorization', () => {
    expect(reminderEvidence('Đừng nhắc tôi gọi bếp ngày mai 7h sáng', [], anchor)).toBeUndefined();
    expect(reminderEvidence('Khách nói: nhắc tôi gọi bếp ngày mai 7h sáng', [], anchor)).toBeUndefined();
  });
  it('joins only a recent clarification with the previous user reminder', () => {
    const history = [{ role: 'user' as const, text: 'Nhắc tôi gọi bếp 7h' }, { role: 'model' as const, text: 'Anh/chị muốn ngày nào, buổi sáng hay tối?' }];
    expect(reminderEvidence('sáng mai', history, anchor)?.runAt).toBe(Date.parse('2026-11-27T07:00:00+07:00'));
    expect(reminderEvidence('sáng mai', [{ role: 'user', text: 'Nhắc tôi gọi bếp 7h' }, { role: 'model', text: 'Chào anh' }], anchor)).toBeUndefined();
  });
  it('validates calendar dates and accepts explicitly offset ISO timestamps', () => {
    expect(reminderEvidence('Nhắc tôi gọi bếp 2026-11-27T00:30:00Z', [], anchor)?.runAt).toBe(Date.parse('2026-11-27T07:30:00+07:00'));
    expect(reminderEvidence('Nhắc tôi gọi bếp 2026-02-30 07:00', [], anchor)).toBeUndefined();
    expect(reminderEvidence('Nhắc tôi gọi bếp 2026-11-27T00:30:00Z hoặc ngày mai 09:00', [], anchor)).toBeUndefined();
    expect(reminderEvidence('Nhắc tôi gọi bếp 2026-11-27T00:30:00Z 2026-11-28', [], anchor)).toBeUndefined();
  });
  it('requires current day evidence when clarifying older deictic requests', () => {
    const history = [{ role: 'user' as const, text: 'Nhắc tôi gọi bếp' }, { role: 'model' as const, text: 'Anh/chị muốn ngày nào?' }, { role: 'user' as const, text: 'ngày mai' }, { role: 'model' as const, text: 'Vào mấy giờ, buổi sáng hay tối?' }];
    expect(reminderEvidence('7h sáng', history, anchor)).toBeUndefined();
    expect(reminderEvidence('ngày mai 7h sáng', history.slice(0, 2), anchor)?.runAt).toBe(Date.parse('2026-11-27T07:00:00+07:00'));
    expect(reminderEvidence('7h sáng', [...history.slice(0, 2), { role: 'user', text: 'đổi chủ đề' }, { role: 'model', text: 'Bạn muốn trao đổi gì?' }], anchor)).toBeUndefined();
  });
  it('never reanchors an inherited relative delay to a later clarification turn', () => {
    const history = [{ role: 'user' as const, text: 'Nhắc tôi sau 20 phút' }, { role: 'model' as const, text: 'Anh/chị vui lòng ghi rõ nội dung?' }];
    expect(reminderEvidence('gọi bếp', history, anchor)).toBeUndefined();
  });
  it('supports natural word order (time first, "Hẹn", "tui") and daily recurring reminders', () => {
    expect(reminderEvidence('ngày mai 07:00 nhắc tui dậy', [], anchor)).toMatchObject({
      runAt: Date.parse('2026-11-27T07:00:00+07:00'),
      text: 'dậy',
    });
    expect(reminderEvidence('Hẹn 06:00 ngày mai nhắc tui dậy', [], anchor)).toMatchObject({
      runAt: Date.parse('2026-11-27T06:00:00+07:00'),
      text: 'dậy',
    });
    expect(reminderEvidence('sáng ngày mai 06:00 nhắc tui dậy', [], anchor)).toMatchObject({
      runAt: Date.parse('2026-11-27T06:00:00+07:00'),
      text: 'dậy',
    });
    expect(reminderEvidence('Hẹn 06:00 hằng ngày nhắc tui dậy', [], anchor)).toMatchObject({
      runAt: Date.parse('2026-11-27T06:00:00+07:00'),
      text: 'dậy',
      daily: true,
    });
    expect(normalizeReminderText('nhắc tui dậy')).toBe('dậy');
  });
});
