import type { ChatMessage } from '../types.js';
import { DAY_MS, vietnamDay } from './time.js';

export const REMINDER_CLARIFICATION = 'Anh/chị muốn nhắc nội dung gì, vào ngày nào và mấy giờ? Vui lòng ghi rõ buổi sáng/chiều/tối hoặc giờ 24 giờ (ví dụ: ngày mai 07:00).';
export type ReminderEvidence = { runAt: number; source: string; text: string };
const reminderRequest = /^(?:(?:hãy|vui lòng|làm ơn)\s+)?(?:nhắc(?:\s+nhở)?|đặt\s+lịch(?:\s+nhắc)?|tạo\s+(?:lịch\s+nhắc|lời\s+nhắc))(?:\s|[:：]|$)/iu;

function extractedEvidence(source: string, runAt: number, spans: RegExpMatchArray[]): ReminderEvidence | undefined {
  const start = Math.min(...spans.map((span) => span.index!));
  const end = Math.max(...spans.map((span) => span.index! + span[0].length));
  const body = source.replace(reminderRequest, '').replace(/^(?:giúp\s+)?(?:tôi|mình|anh|chị)(?:\s+|$)/iu, '');
  const bodyStart = source.length - body.length;
  const temporalOnly = (value: string) => /^(?:\s|vào|lúc|[.!?])*$/iu.test(value);
  const unconsumed = (from: number, until: number) => {
    const chars = source.slice(from, until).split('');
    for (const span of spans) for (let index = span.index!; index < span.index! + span[0].length; index++) if (index >= from && index < until) chars[index - from] = ' ';
    return chars.join('');
  };
  // Recognise one complete temporal block at either edge of the command body. Never
  // remove partial durations or content occurring between the recognised time spans.
  let content: string;
  if (start >= bodyStart && temporalOnly(unconsumed(bodyStart, end))) content = source.slice(end);
  else if (start >= bodyStart && temporalOnly(unconsumed(start, source.length))) content = source.slice(bodyStart, start);
  else return undefined;
  const text = content.normalize('NFC').trim();
  if (!text || !/[\p{L}\p{N}]/u.test(text) || /\d[.,]\s*$/u.test(text)) return undefined;
  // A connector at the boundary could instead belong to the requested text ("đầu vào").
  // Ask again rather than remove a potentially meaningful word or accept another time in content.
  if (/(?:\s|^)(?:vào|lúc)$/iu.test(text) || /(?:\d\s*(?:[:h]|giờ|phút|giây|ngày|tuần|tháng|năm)|rưỡi|\bnửa\b)/iu.test(text)) return undefined;
  return { runAt, source, text };
}

/** Deliberately narrow: unrecognised or conflicting time expressions need clarification. */
export function reminderEvidence(current: string, history: readonly ChatMessage[], receivedAt: number): ReminderEvidence | undefined {
  let source = current;
  if (!reminderRequest.test(current) && [...current].length <= 160) {
    const fragments = [current];
    // At most three immediately adjacent clarification pairs; never scan past a topic change.
    for (let index = history.length - 1, pairs = 0; index >= 1 && pairs < 3; index -= 2, pairs++) {
      const question = history[index], user = history[index - 1];
      if (question?.role !== 'model' || !/(?:ngày nào|buổi|mấy giờ|ghi rõ|giờ nào)/iu.test(question.text) || user?.role !== 'user') break;
      fragments.unshift(user.text);
      if (reminderRequest.test(user.text)) { source = fragments.join(' '); break; }
      if ([...user.text].length > 160) break;
    }
    // History text has no receivedAt. Never move an older relative/day expression to this turn.
    if (source !== current && !/(?:hôm nay|ngày mai|sáng mai|chiều mai|tối mai|trưa mai|\d{4}-\d{2}-\d{2}|sau\s+\d+\s*(?:phút|giờ)|\d+\s*(?:phút|giờ)\s+nữa)/iu.test(current)) return undefined;
  }
  if (!reminderRequest.test(source) || !Number.isFinite(receivedAt)) return undefined;
  const text = source.toLocaleLowerCase('vi-VN');
  if (/(?:\bhoặc\b|\bhay\b|không phải|đừng|không cần|hủy lịch|huỷ lịch)/iu.test(text)) return undefined;
  const relative = [...text.matchAll(/(?:sau\s+(\d+)\s*(phút|giờ)|(?<![\d.,])(\d+)\s*(phút|giờ)\s+nữa)/gu)];
  if (relative.length) {
    if (relative.length !== 1 || /(?:hôm nay|ngày mai|sáng mai|tối mai|chiều mai|\d{4}-\d{2}-\d{2})/u.test(text)) return undefined;
    const match = relative[0]!, amount = Number(match[1] ?? match[3]);
    if (amount <= 0) return undefined;
    return extractedEvidence(source, receivedAt + amount * ((match[2] ?? match[4]) === 'giờ' ? 3_600_000 : 60_000), relative);
  }
  const iso = [...text.matchAll(/\d{4}-\d{2}-\d{2}t\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:z|[+-]\d{2}:\d{2})/gu)];
  if (iso.length) {
    if (iso.length !== 1) return undefined;
    const value = iso[0]![0];
    const remainder = text.replace(value, '');
    if (/(?:\d{4}-\d{2}-\d{2}|\d{1,2}\s*(?:h|giờ|:)|hôm nay|ngày mai|sáng mai|tối mai|chiều mai|sau\s+\d|\d+\s*(?:phút|giờ)\s+nữa)/u.test(remainder)) return undefined;
    const date = value.slice(0, 10), runAt = Date.parse(value);
    if (!validDate(date) || !Number.isFinite(runAt) || Number(value.slice(11, 13)) > 23 || Number(value.slice(14, 16)) > 59) return undefined;
    return extractedEvidence(source, runAt, iso);
  }
  const dates = [...text.matchAll(/\d{4}-\d{2}-\d{2}/gu)];
  const tomorrow = /(?:ngày mai|sáng mai|chiều mai|tối mai|trưa mai)/u.test(text);
  const today = /hôm nay/u.test(text);
  if (Number(tomorrow) + Number(today) + dates.length !== 1) return undefined;
  let start = vietnamDay(receivedAt).start + (tomorrow ? DAY_MS : 0);
  if (dates.length) {
    if (!validDate(dates[0]![0])) return undefined;
    start = Date.parse(`${dates[0]![0]}T00:00:00+07:00`);
  }
  const times = [...text.matchAll(/(?<![\d:])(\d{1,2})(?::(\d{2})|\s*(?:h|giờ)(?:\s*(\d{1,2})(?:\s*phút)?)?)(?!\d)/gu)];
  if (times.length !== 1) return undefined;
  const time = times[0]!;
  let hour = Number(time[1]); const minute = Number(time[2] ?? time[3] ?? 0);
  if (hour > 23 || minute > 59) return undefined;
  const periods = ['sáng', 'chiều', 'tối', 'trưa'].filter((period) => text.includes(period));
  if (periods.length > 1) return undefined;
  if (periods.length) {
    if (hour > 12) return undefined;
    if (periods[0] === 'sáng' && hour === 12) hour = 0;
    else if (periods[0] !== 'sáng' && hour < 12) hour += 12;
  } else if (time[2] === undefined && hour <= 12) return undefined;
  const days = [...text.matchAll(/(?:hôm nay|ngày mai|sáng mai|chiều mai|tối mai|trưa mai|\d{4}-\d{2}-\d{2})/gu)];
  const periodSpans = [...text.matchAll(/(?:sáng|chiều|tối|trưa)/gu)];
  return extractedEvidence(source, start + hour * 3_600_000 + minute * 60_000, [...times, ...days, ...periodSpans]);
}
function validDate(date: string): boolean {
  const parsed = Date.parse(`${date}T00:00:00Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === date;
}
