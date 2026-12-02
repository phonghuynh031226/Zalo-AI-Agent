const reasons = {
  MISSING_GEMINI_API_KEY: 'Thiếu GEMINI_API_KEY trong .env hoặc môi trường chạy.',
  MISSING_GEMINI_MODEL: 'Thiếu GEMINI_MODEL trong .env hoặc môi trường chạy.',
  MISSING_ADMIN_PASSWORD_HASH: 'Thiếu ADMIN_PASSWORD_HASH trong .env. Tạo hash bằng lệnh pnpm admin hash-password trước khi khởi động dashboard.',
  INVALID_DATA_DIR: 'DATA_DIR không hợp lệ. Dùng thư mục dữ liệu riêng, không để trống hoặc trỏ vào root repo/ổ đĩa.',
  INVALID_CONFIG: 'Cấu hình không hợp lệ. Kiểm tra kiểu dữ liệu, hạn mức và khoảng SEND_DELAY_MIN_MS/SEND_DELAY_MAX_MS trong .env.',
  DATA_DIR_ACCESS_FAILED: 'Không truy cập hoặc tạo được DATA_DIR. Kiểm tra quyền của tài khoản chạy bot.',
  ACL_SETUP_FAILED: 'Không đặt/kiểm tra được quyền riêng tư cho dữ liệu bot. Dùng thư mục riêng do tài khoản chạy bot sở hữu và có quyền thay ACL (WRITE_DAC trên Windows).',
  SERVER_LOCK_EXISTS: 'server.lock đã tồn tại. Dừng server/discovery khác; chỉ xử lý khóa cũ sau khi xác minh tiến trình đã dừng.',
  SERVER_LOCK_FAILED: 'Không tạo được server.lock. Kiểm tra quyền ghi của DATA_DIR.',
  SQLITE_INIT_FAILED: 'Không mở, khởi tạo hoặc phục hồi được SQLite. Kiểm tra quyền DATA_DIR, file DB và phiên bản schema.',
  HTTP_LISTEN_FAILED: 'Không mở được HTTP health endpoint. Kiểm tra HOST/PORT và tiến trình đang chiếm cổng.',
  ZALO_INIT_FAILED: 'Không khởi tạo/đăng nhập được Zalo. Kiểm tra phiên, QR local và kết nối mạng.',
  SHUTDOWN_FAILED: 'Không dọn hết tài nguyên khi dừng. Kiểm tra tiến trình local trước khi xử lý server.lock.',
  STARTUP_UNKNOWN: 'Lỗi khởi động chưa được phân loại. Không đưa lỗi thô hoặc bí mật vào log; kiểm tra các bước cấu hình và tài nguyên local.',
} as const;
export type StartupReason = keyof typeof reasons;
export class StartupError extends Error {
  constructor(readonly code: StartupReason) { super(reasons[code]); this.name = 'StartupError'; }
}
export function asStartupError(error: unknown, fallback: StartupReason = 'STARTUP_UNKNOWN'): StartupError {
  return error instanceof StartupError && Object.hasOwn(reasons, error.code) ? new StartupError(error.code) : new StartupError(fallback);
}
export function formatStartupFailure(error: unknown): string {
  const safe = asStartupError(error);
  // Do not interpolate the original message, stack, cause, env values, SQL or paths.
  return `Bot chưa khởi động [${safe.code}]: ${reasons[safe.code]}`;
}
export function startupStep<T>(reason: StartupReason, work: () => T): T {
  try { return work(); } catch (error) { throw asStartupError(error, reason); }
}
export async function startupStepAsync<T>(reason: StartupReason, work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch (error) { throw asStartupError(error, reason); }
}
