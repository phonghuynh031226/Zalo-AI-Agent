import { setTimeout as delay } from 'node:timers/promises';

const messages = {
  operation_limit: 'Đã đạt trần hai thao tác của lệnh. Dừng, không gọi thêm API.',
  stopped: 'PoC đã dừng; không thực hiện thao tác tiếp theo.',
  platform_stop: 'DỪNG: có dấu hiệu giới hạn/captcha/cảnh báo/bất thường. Kiểm tra Zalo thủ công; không chạy bước tiếp theo.',
  sdk_error: 'API Zalo thất bại. Đã dừng, không retry; không xuất thông điệp thô chứa dữ liệu nhạy cảm.',
  invalid_input: 'Đầu vào không hợp lệ hoặc chưa đủ rõ. Dừng trước thao tác tiếp theo.',
  cancelled: 'Người vận hành không xác nhận. Đã hủy.',
  missing_receipt: 'Không có ID biên nhận đáng tin. Kết quả gửi chưa rõ; dừng, không gửi tiếp hoặc gửi lại.',
  server_locked: 'server.lock tồn tại. Dừng pnpm start/listener khác trước. Không tự xóa khóa.',
  missing_session: 'Chưa có phiên local. Chạy pnpm start để đăng nhập QR, rồi dừng server trước khi chạy PoC.',
  login_failed: 'Không khôi phục được phiên. CẦN KIỂM TRA/ĐĂNG NHẬP LẠI bằng pnpm start; dừng PoC.',
  local_error: 'Không mở được thư mục/phiên/khóa PoC. Kiểm tra cấu hình và quyền local; không xuất đường dẫn/exception thô.',
  timeout: 'Hết thời gian chờ. Đã dừng, không retry. Thao tác đã tới server có thể có kết quả unknown.',
  interrupted: 'Đã ngắt PoC; không thực hiện thao tác tiếp theo.',
  unknown_step: 'Tên bước không được hỗ trợ. Dùng pnpm poc --help.',
  api_not_found: 'KHÔNG TÌM THẤY API tương ứng trong bản SDK đang chạy. Dừng bước này.',
  incomplete_members: 'Dữ liệu nhóm chưa có đủ thành viên để chọn. Không tự gọi thêm API hoặc phân trang.',
} as const;
export type PocCode = keyof typeof messages;
export type SafeFields = Record<string, string | number | boolean>;
export interface PocIO { ask(prompt: string): Promise<string>; emit(event: string, fields?: SafeFields): void }
export class PocError extends Error {
  constructor(readonly code: PocCode, readonly metadata: SafeFields = {}) { super(messages[code]); this.name = 'PocError'; }
}
export function safeError(error: unknown): SafeFields {
  if (error instanceof PocError) return { ...error.metadata, code: error.code, message: error.message };
  const e = error && typeof error === 'object' ? error as Record<string, unknown> : {};
  // Inspect raw text only in memory; never retain or print it.
  const restriction = typeof e.message === 'string' && /captcha|limit|restrict|banned|blocked|suspend|warning|unusual|verify|verification|giới hạn|bất thường|cảnh báo|tạm khóa|xác minh|khóa tài khoản/i.test(e.message);
  const code: PocCode = restriction || e.code === 429 || e.code === 215 || e.status === 429 || e.status === 403 ? 'platform_stop' : 'sdk_error';
  const fields: SafeFields = { code, message: messages[code], sdkClass: typeof e.name === 'string' && ['ZcaApiError','Error','TypeError','AbortError'].includes(e.name) ? e.name : 'Other' };
  if (typeof e.code === 'number' && Number.isInteger(e.code) && Math.abs(e.code) <= 100_000) fields.sdkCode = e.code;
  if (typeof e.status === 'number' && Number.isInteger(e.status) && e.status >= 100 && e.status <= 599) fields.httpStatus = e.status;
  return fields;
}
export function maskId(value: unknown): string {
  const s = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  return /^\d{10,}$/.test(s) ? `${s.slice(0,2)}***${s.slice(-3)}` : '***';
}
export function namePreview(value: unknown): string {
  if (typeof value !== 'string') return '(không có tên)';
  const safe = value.replace(/\x1b\[[0-9;]*[A-Za-z]/g,'').replace(/https?:\/\/\S+|\S+@\S+|\d+/giu,' ').replace(/[^\p{L}\p{M} ]/gu,' ').replace(/\s+/g,' ').trim();
  return safe ? `${[...safe].slice(0,12).join('')}…` : '(đã che)';
}
export function summarizeSend(raw: unknown): SafeFields {
  const root = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const message = root.message && typeof root.message === 'object' ? root.message as Record<string, unknown> : {};
  const id = message.msgId;
  const usable = typeof id === 'string' ? /^[1-9][0-9]{0,255}$/.test(id) : typeof id === 'number' && Number.isSafeInteger(id) && id > 0;
  return { rootType: raw === null ? 'null' : typeof raw, rootFieldCount: Object.keys(root).length,
    messageType: root.message === null ? 'null' : typeof root.message,
    idType: typeof id, idUsable: usable, idMasked: maskId(id),
    attachmentCount: Array.isArray(root.attachment) ? root.attachment.length : -1,
    hasReceiptField: Object.hasOwn(root,'receipt') || Object.hasOwn(message,'receipt'),
    hasStatusField: Object.hasOwn(root,'status') || Object.hasOwn(message,'status'),
    messageFieldCount: Object.keys(message).length,
  };
}
export class OperationGate {
  private calls = 0;
  private stopped = false;
  constructor(private readonly signal: AbortSignal, private readonly pause: () => Promise<void> = () => delay(1500 + Math.floor(Math.random()*1001), undefined, {signal})) {}
  async call<T>(work: () => Promise<T>): Promise<T> {
    if (this.signal.aborted) throw new PocError('interrupted');
    if (this.stopped) throw new PocError('stopped');
    if (this.calls >= 2) { this.stopped = true; throw new PocError('operation_limit'); }
    if (this.calls) await this.pause();
    if (this.signal.aborted || this.stopped) throw new PocError('stopped');
    this.calls++;
    try { return await work(); }
    catch (error) {
      this.stopped = true;
      const fields=safeError(error);
      throw error instanceof PocError ? error : new PocError(fields.code === 'platform_stop' ? 'platform_stop' : 'sdk_error', fields);
    }
  }
}
export const identifier = (value: string): string => {
  if (!/^[0-9]{1,32}$/.test(value)) throw new PocError('invalid_input');
  return value;
};
export async function consent(io: PocIO, extra = ''): Promise<void> {
  if ((await io.ask(`${extra} Chỉ nhóm thử/nick phụ do bạn sở hữu hoặc được phép thử. Nhập GUI để thực hiện; khác GUI sẽ hủy: `)).trim() !== 'GUI') throw new PocError('cancelled');
}
export async function observation(io: PocIO, prompt: string): Promise<void> {
  const answer = (await io.ask(`${prompt} (co/khong/chua-ro): `)).trim().toLowerCase();
  io.emit('human_observation', { observation: ['co','có'].includes(answer) ? 'yes' : ['khong','không'].includes(answer) ? 'no' : 'unknown' });
}
