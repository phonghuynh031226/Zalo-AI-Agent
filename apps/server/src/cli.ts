import { readFileSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { resolveDataDirectory } from './config.js';
import type { Store } from './db/store.js';
import { secureDirectory, secureFile } from './zalo/session.js';
import { discoverUid, UidDiscoveryError } from './zalo/discover-uid.js';
import { hashPassword } from './auth.js';

const identifier = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
export const ADMIN_HELP = `Quản trị local (không cần API key Gemini):
  pnpm admin hash-password
  pnpm admin discover-uid
  pnpm admin reset-group-join-breaker --confirm MO_LAI_VAO_NHOM
  pnpm admin reset-zalo-action-breaker --confirm MO_LAI_THAO_TAC
  pnpm admin add-owner --customer <mã-khách> --name "Tên nhà hàng" --uid-stdin
  pnpm admin add-store-manager --customer <mã-khách> --uid-stdin
  pnpm admin block-user --uid-stdin
  pnpm admin block-customer --customer <mã-khách>
  pnpm admin delete-note --customer <mã-khách> --note <mã-ghi-chú>
  pnpm admin purge-customer --customer <mã-khách> --confirm <mã-khách>
Nhập UID qua stdin để không lưu UID thật trong lịch sử lệnh. Không nhập API key vào CLI.
Purge thu hồi và xóa toàn bộ dữ liệu khách; cần --confirm trùng mã khách. Không tự xóa backup ngoài DB.`;

export function runAdmin(args: string[], store: Store, accountKey: string): string {
  const { positionals, values } = parseArgs({ args, allowPositionals: true, strict: true, options: {
    customer: { type: 'string' }, name: { type: 'string' }, uid: { type: 'string' },
    'uid-stdin': { type: 'boolean' }, note: { type: 'string' }, confirm: { type: 'string' }, help: { type: 'boolean' },
  } });
  const command = positionals[0];
  if (!command || values.help) return ADMIN_HELP;
  if (positionals.length !== 1) throw new Error('Chỉ nhận một lệnh quản trị mỗi lần');
  const customer = () => identifier.parse(values.customer);
  const uid = () => identifier.parse(values['uid-stdin'] ? readFileSync(0, 'utf8').trim() : values.uid);
  switch (command) {
    case 'reset-zalo-action-breaker':
      if(values.confirm!=='MO_LAI_THAO_TAC')throw new Error('Cần --confirm MO_LAI_THAO_TAC sau khi kiểm tra hạn chế Zalo thủ công');
      store.zaloActions.reset(accountKey);store.groupJoins.resetBreaker(accountKey);return 'Đã mở lại thao tác Zalo chủ động, không tự chạy lại yêu cầu cũ.';
    case 'reset-group-join-breaker':
      if(values.confirm!=='MO_LAI_VAO_NHOM')throw new Error('Cần --confirm MO_LAI_VAO_NHOM sau khi kiểm tra hạn chế Zalo thủ công');
      store.groupJoins.resetBreaker(accountKey);return 'Đã mở lại thao tác vào nhóm. Không tự chạy lại yêu cầu cũ.';
    case 'add-owner': store.addOwner(customer(), z.string().trim().min(1).max(200).parse(values.name), uid(), identifier.parse(accountKey)); return 'Đã cấp quyền chủ nhà hàng. UID không được in ra.';
    case 'add-store-manager': store.addStoreManager(customer(), uid(), identifier.parse(accountKey)); return 'Đã cấp quyền chủ cửa hàng. UID không được in ra.';
    case 'block-user': store.blockUser(accountKey, uid()); return 'Đã khóa UID được chỉ định.';
    case 'block-customer': store.blockCustomer(customer()); return 'Đã thu hồi quyền của khách hàng.';
    case 'delete-note': return store.deleteNote(customer(), z.uuid().parse(values.note)) ? 'Đã xóa ghi chú.' : 'Không tìm thấy ghi chú thuộc khách hàng này.';
    case 'purge-customer': {
      const id = customer();
      if (values.confirm !== id) throw new Error('Cần --confirm trùng mã khách để xóa dữ liệu');
      store.purgeCustomer(id);
      return 'Đã xóa dữ liệu và thu hồi quyền của khách hàng. Backup do người vận hành quản lý riêng.';
    }
    default: throw new Error('Lệnh không được hỗ trợ; dùng pnpm admin --help');
  }
}
export async function adminMain(args = process.argv.slice(2)): Promise<void> {
  if (!args.length || args.includes('--help')) { console.log(ADMIN_HELP); return; }
  if (args[0] === 'hash-password') {
    const pw = readFileSync(0, 'utf8').trim();
    if (!pw) throw new Error('Nhập mật khẩu qua stdin (ví dụ: echo <mat-khau> | pnpm admin hash-password)');
    console.log(`ADMIN_PASSWORD_HASH=${hashPassword(pw)}`);
    return;
  }
  const directory = resolveDataDirectory(process.env.DATA_DIR);
  if (args[0] === 'discover-uid') {
    if (args.length !== 1) throw new UidDiscoveryError('invalid_args');
    const controller = new AbortController();
    const interrupt = () => controller.abort();
    process.once('SIGINT', interrupt); process.once('SIGTERM', interrupt);
    try {
      const uid = await discoverUid({ directory, signal: controller.signal });
      // Flush the only UID output before the one-shot CLI exits. Never send it to a logger.
      await new Promise<void>((resolve, reject) => process.stdout.write(`${uid}\n`, (error) => error ? reject(error) : resolve()));
    } finally {
      process.removeListener('SIGINT', interrupt); process.removeListener('SIGTERM', interrupt);
    }
    return;
  }
  secureDirectory(directory);
  const file = join(directory, 'bot.db');
  for (const suffix of ['', '-wal', '-shm']) if (existsSync(file + suffix)) secureFile(file + suffix);
  const { Store } = await import('./db/store.js');
  const store = new Store(file);
  try { console.log(runAdmin(args, store, process.env.BOT_ACCOUNT_KEY ?? 'default')); }
  finally { store.close(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const oneShot = process.argv[2] === 'discover-uid';
  void adminMain().then(() => {
    // Also terminates any unabortable SDK login left in flight after a one-shot timeout.
    if (oneShot) process.exit(0);
  }).catch(async (error: unknown) => {
    const message = error instanceof UidDiscoveryError ? error.message : 'Lệnh không hoàn tất. Kiểm tra tham số, quyền DATA_DIR hoặc phiên Zalo local. Dùng --help để xem cú pháp.';
    if (oneShot) {
      await new Promise<void>((resolve) => process.stderr.write(`${message}\n`, () => resolve()));
      process.exit(1);
    }
    console.error(message); process.exitCode = 1;
  });
}
