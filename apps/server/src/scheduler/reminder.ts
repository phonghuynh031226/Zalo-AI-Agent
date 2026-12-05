import type { ChatMessage } from '../types.js';
import { atVietnamTime, DAY_MS, vietnamDay } from './time.js';

export const REMINDER_CLARIFICATION =
  'Anh/chị muốn nhắc nội dung gì, vào ngày nào và mấy giờ? Vui lòng ghi rõ buổi sáng/chiều/tối hoặc giờ 24 giờ (ví dụ: ngày mai 07:00).';
export type ReminderEvidence = { runAt: number; source: string; text: string; daily?: boolean };

const reminderKeyword = /(?:^|\s)(?:(?:hãy|vui lòng|làm ơn)\s+)?(?:nhắc(?:\s+nhở)?|hẹn(?:\s+nhắc)?|đặt\s+lịch(?:\s+nhắc)?|tạo\s+(?:lịch\s+nhắc|lời\s+nhắc))(?=\s|[:：]|$)/iu;
const leadingVerb = /^(?:(?:hãy|vui lòng|làm ơn)\s+)?(?:nhắc(?:\s+nhở)?|hẹn(?:\s+nhắc)?|đặt\s+lịch(?:\s+nhắc)?|tạo\s+(?:lịch\s+nhắc|lời\s+nhắc))(?:\s|[:：]|$)/iu;
const fillerPronoun = /^(?:giúp\s+|cho\s+)?(?:tui|tôi|mình|em|anh|chị|bạn)(?:\s+|$)/iu;
const trailingFiller = /\s+(?:nhé|nha|ạ|giúp|với|luôn|đi)$/iu;

export function normalizeReminderText(value: string): string {
  let out = value.normalize('NFC').trim();
  for (let i = 0; i < 3; i++) {
    const next = out
      .replace(leadingVerb, '')
      .replace(/^[:：,\s]+/u, '')
      .replace(fillerPronoun, '')
      .replace(trailingFiller, '')
      .trim();
    if (next === out) break;
    out = next;
  }
  return out.toLocaleLowerCase('vi-VN');
}

function cleanExtractedText(raw: string): string {
  let out = raw.normalize('NFC').trim();
  for (let i = 0; i < 3; i++) {
    const next = out
      .replace(leadingVerb, '')
      .replace(/^[:：,\s]+/u, '')
      .replace(fillerPronoun, '')
      .replace(trailingFiller, '')
      .trim();
    if (next === out) break;
    out = next;
  }
  return out;
}

function extractedEvidence(source: string, runAt: number, spans: RegExpMatchArray[], daily = false): ReminderEvidence | undefined {
  const start = Math.min(...spans.map((span) => span.index!));
  const end = Math.max(...spans.map((span) => span.index! + span[0].length));

  const unconsumed = (from: number, until: number) => {
    const chars = source.slice(from, until).split('');
    for (const span of spans) {
      for (let index = span.index!; index < span.index! + span[0].length; index++) {
        if (index >= from && index < until) chars[index - from] = ' ';
      }
    }
    return chars.join('');
  };

  const prefixOnlyMeta = (value: string) =>
    /^(?:\s|hãy|vui lòng|làm ơn|nhắc(?:\s+nhở)?|hẹn(?:\s+nhắc)?|đặt\s+lịch(?:\s+nhắc)?|tạo\s+(?:lịch\s+nhắc|lời\s+nhắc)|giúp|cho|tui|tôi|mình|em|anh|chị|vào|lúc|[,.:：-])*$/iu.test(
      value,
    );
  const suffixOnlyMeta = (value: string) => /^(?:\s|vào|lúc|nhé|nha|ạ|[.!?])*$/iu.test(value);

  let content: string | undefined;
  const before = unconsumed(0, end);
  const after = unconsumed(start, source.length);
  if (prefixOnlyMeta(before)) {
    content = source.slice(end);
  } else if (suffixOnlyMeta(after)) {
    content = source.slice(0, start);
  } else {
    return undefined;
  }

  const text = cleanExtractedText(content);
  if (!text || !/[\p{L}\p{N}]/u.test(text) || /\d[.,]\s*$/u.test(text)) return undefined;
  if (/(?:\s|^)(?:vào|lúc)$/iu.test(text) || /(?:\d\s*(?:[:h]|giờ|phút|giây|ngày|tuần|tháng|năm)|rưỡi|\bnửa\b)/iu.test(text)) {
    return undefined;
  }
  return { runAt, source, text, ...(daily ? { daily: true } : {}) };
}

/** Supports natural Vietnamese word orders (time before or after verb) and daily recurrence. */
export function reminderEvidence(current: string, history: readonly ChatMessage[], receivedAt: number): ReminderEvidence | undefined {
  let source = current;
  if (!reminderKeyword.test(current) && [...current].length <= 160) {
    const fragments = [current];
    for (let index = history.length - 1, pairs = 0; index >= 1 && pairs < 3; index -= 2, pairs++) {
      const question = history[index];
      const user = history[index - 1];
      if (
        question?.role !== 'model' ||
        !/(?:ngày nào|buổi|mấy giờ|ghi rõ|giờ nào|luôn không|tạo nhắc việc)/iu.test(question.text) ||
        user?.role !== 'user'
      ) {
        break;
      }
      fragments.unshift(user.text);
      if (reminderKeyword.test(user.text)) {
        source = fragments.join(' ');
        break;
      }
      if ([...user.text].length > 160) break;
    }
    if (
      source !== current &&
      !/(?:hôm nay|ngày mai|sáng mai|chiều mai|tối mai|trưa mai|\d{4}-\d{2}-\d{2}|sau\s+\d+\s*(?:phút|giờ)|\d+\s*(?:phút|giờ)\s+nữa|ok|ừ|được|nhắc)/iu.test(
        current,
      )
    ) {
      return undefined;
    }
  }
  if (!reminderKeyword.test(source) || !Number.isFinite(receivedAt)) return undefined;
  const text = source.toLocaleLowerCase('vi-VN');
  if (/(?:\bhoặc\b|\bhay\b|không phải|đừng|không cần|hủy lịch|huỷ lịch)/iu.test(text)) return undefined;

  const relative = [...text.matchAll(/(?:sau\s+(\d+)\s*(phút|giờ)|(?<![\d.,])(\d+)\s*(phút|giờ)\s+nữa)/gu)];
  if (relative.length) {
    if (relative.length !== 1 || /(?:hôm nay|ngày mai|sáng mai|tối mai|chiều mai|\d{4}-\d{2}-\d{2})/u.test(text)) return undefined;
    const match = relative[0]!;
    const amount = Number(match[1] ?? match[3]);
    if (amount <= 0) return undefined;
    return extractedEvidence(source, receivedAt + amount * ((match[2] ?? match[4]) === 'giờ' ? 3_600_000 : 60_000), relative);
  }

  const iso = [...text.matchAll(/\d{4}-\d{2}-\d{2}t\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:z|[+-]\d{2}:\d{2})/gu)];
  if (iso.length) {
    if (iso.length !== 1) return undefined;
    const value = iso[0]![0];
    const remainder = text.replace(value, '');
    if (/(?:\d{4}-\d{2}-\d{2}|\d{1,2}\s*(?:h|giờ|:)|hôm nay|ngày mai|sáng mai|tối mai|chiều mai|sau\s+\d|\d+\s*(?:phút|giờ)\s+nữa)/u.test(remainder)) {
      return undefined;
    }
    const date = value.slice(0, 10);
    const runAt = Date.parse(value);
    if (!validDate(date) || !Number.isFinite(runAt) || Number(value.slice(11, 13)) > 23 || Number(value.slice(14, 16)) > 59) return undefined;
    return extractedEvidence(source, runAt, iso);
  }

  const dailySpans = [...text.matchAll(/(?:hằng ngày|hàng ngày|mỗi ngày)/gu)];
  const isDaily = dailySpans.length > 0;
  const dates = [...text.matchAll(/\d{4}-\d{2}-\d{2}/gu)];
  const tomorrow = /(?:ngày mai|sáng mai|chiều mai|tối mai|trưa mai)/u.test(text);
  const today = /hôm nay/u.test(text);

  if (!isDaily && Number(tomorrow) + Number(today) + dates.length !== 1) return undefined;
  if (isDaily && (tomorrow || today || dates.length > 0)) return undefined;

  const times = [...text.matchAll(/(?<![\d:])(\d{1,2})(?::(\d{2})|\s*(?:h|giờ)(?:\s*(\d{1,2})(?:\s*phút)?)?)(?!\d)/gu)];
  if (times.length !== 1) return undefined;
  const time = times[0]!;
  let hour = Number(time[1]);
  const minute = Number(time[2] ?? time[3] ?? 0);
  if (hour > 23 || minute > 59) return undefined;

  const periods = ['sáng', 'chiều', 'tối', 'trưa'].filter((period) => text.includes(period));
  if (periods.length > 1) return undefined;
  if (periods.length) {
    if (hour > 12) return undefined;
    if (periods[0] === 'sáng' && hour === 12) hour = 0;
    else if (periods[0] !== 'sáng' && hour < 12) hour += 12;
  } else if (time[2] === undefined && hour <= 12) {
    return undefined;
  }

  let runAt: number;
  if (isDaily) {
    const todayStart = vietnamDay(receivedAt).start;
    const candidate = atVietnamTime(todayStart, `${hour}:${minute}`);
    runAt = candidate > receivedAt ? candidate : atVietnamTime(todayStart + DAY_MS, `${hour}:${minute}`);
  } else {
    let start = vietnamDay(receivedAt).start + (tomorrow ? DAY_MS : 0);
    if (dates.length) {
      if (!validDate(dates[0]![0])) return undefined;
      start = Date.parse(`${dates[0]![0]}T00:00:00+07:00`);
    }
    runAt = start + hour * 3_600_000 + minute * 60_000;
  }

  const days = [...text.matchAll(/(?:hôm nay|ngày mai|sáng mai|chiều mai|tối mai|trưa mai|\d{4}-\d{2}-\d{2})/gu)];
  const periodSpans = [...text.matchAll(/(?:sáng|chiều|tối|trưa)/gu)];
  return extractedEvidence(source, runAt, [...times, ...days, ...periodSpans, ...dailySpans], isDaily);
}

function validDate(date: string): boolean {
  const parsed = Date.parse(`${date}T00:00:00Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === date;
}
