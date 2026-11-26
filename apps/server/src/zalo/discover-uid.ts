import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Zalo, ThreadType, type API } from 'zca-js';
import { z } from 'zod';
import { acquireProcessLock, FileSessionStore, type SessionStorage } from './session.js';

const messages = {
  server_locked: 'Đã có server.lock. Dừng pnpm start trước; không chạy discover-uid cùng server hoặc tự xóa khóa đang dùng.',
  lock_failed: 'Không tạo được server.lock riêng cho discovery. Kiểm tra quyền của DATA_DIR.',
  missing_session: 'Chưa có phiên Zalo đã lưu. Chạy pnpm start để đăng nhập QR, sau đó dừng server trước khi chạy pnpm admin discover-uid.',
  login_failed: 'Không khôi phục được phiên Zalo. Chạy pnpm start để kiểm tra/đăng nhập QR, dừng server rồi thử discovery lại.',
  listener_failed: 'Listener discovery đã lỗi hoặc ngắt kết nối. Đã dừng, không tự nối lại; kiểm tra phiên Zalo local rồi thử lại.',
  timeout: 'Đã hết 3 phút chờ discovery mà chưa nhận được tin nhắn riêng hợp lệ. Listener đã dừng.',
  interrupted: 'Đã hủy discovery và dừng listener.',
  invalid_args: 'Dùng đúng lệnh pnpm admin discover-uid, không thêm tham số.',
} as const;
export class UidDiscoveryError extends Error {
  constructor(readonly code: keyof typeof messages) { super(messages[code]); this.name = 'UidDiscoveryError'; }
}
const privateMessage = z.object({
  type: z.literal(ThreadType.User), isSelf: z.literal(false),
  data: z.object({ uidFrom: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/) }),
});

/** One-shot, read-only discovery. No DB, session save, send API or AI dependency. */
export async function discoverUid(
  options: { directory: string; signal?: AbortSignal; timeoutMs?: number },
  dependencies: { factory?: () => Zalo; session?: SessionStorage } = {},
): Promise<string> {
  const lock = join(options.directory, 'server.lock');
  if (existsSync(lock)) throw new UidDiscoveryError('server_locked');
  if (!dependencies.session && !existsSync(join(options.directory, 'sessions', 'session.json'))) throw new UidDiscoveryError('missing_session');
  let release: () => void;
  try { release = acquireProcessLock(options.directory); }
  catch { throw new UidDiscoveryError(existsSync(lock) ? 'server_locked' : 'lock_failed'); }
  try {
    const session = dependencies.session ?? new FileSessionStore(join(options.directory, 'sessions'));
    return await new Promise<string>((resolve, reject) => {
      let api: API | undefined, settled = false;
      const interrupt = () => finish(new UidDiscoveryError('interrupted'));
      const timer = setTimeout(() => finish(new UidDiscoveryError('timeout')), options.timeoutMs ?? 180_000);
      function finish(error?: UidDiscoveryError, uid?: string): void {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        options.signal?.removeEventListener('abort', interrupt);
        try { api?.listener.stop(); }
        catch { error = new UidDiscoveryError('listener_failed'); }
        if (error) reject(error); else resolve(uid!);
      }
      options.signal?.addEventListener('abort', interrupt, { once: true });
      if (options.signal?.aborted) { interrupt(); return; }
      void (async () => {
        let credentials;
        try { credentials = await session.load(); }
        catch { throw new UidDiscoveryError('login_failed'); }
        if (settled) return;
        if (!credentials) throw new UidDiscoveryError('missing_session');
        const client = dependencies.factory?.() ?? new Zalo({ logging: false, checkUpdate: false, selfListen: false });
        try { api = await client.login(credentials); }
        catch { throw new UidDiscoveryError('login_failed'); }
        if (settled) { api.listener.stop(); return; }
        api.listener.on('error', () => finish(new UidDiscoveryError('listener_failed')));
        api.listener.on('disconnected', () => finish(new UidDiscoveryError('listener_failed')));
        api.listener.on('closed', () => finish(new UidDiscoveryError('listener_failed')));
        api.listener.on('message', (raw) => {
          if (settled) return;
          const parsed = privateMessage.safeParse(raw);
          if (parsed.success) finish(undefined, parsed.data.data.uidFrom);
        });
        api.listener.start({ retryOnClose: false });
      })().catch((error: unknown) => finish(error instanceof UidDiscoveryError ? error : new UidDiscoveryError('listener_failed')));
    });
  } finally { release(); }
}
