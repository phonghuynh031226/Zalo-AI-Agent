import { setTimeout as delay } from 'node:timers/promises';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const messages = {
  operation_limit: 'Đã đạt trần thao tác cho lệnh này. Dừng, không gọi thêm API.',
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
  protected_owner: 'Từ chối xóa UID chủ đã cấp quyền hoặc UID có binding active trong DB local.',
  owner_check_failed: 'Không kiểm tra được quyền chủ từ DB local; từ chối xóa bạn để tránh xóa nhầm. Kiểm tra DB local, không gửi dữ liệu thật lên chat.',
  incomplete_members: 'Dữ liệu nhóm chưa có đủ thành viên để chọn. Không tự gọi thêm API hoặc phân trang.',
} as const;
export type PocCode = keyof typeof messages;
export type SafeFields = Record<string, string | number | boolean>;
export interface PocIO { ask(prompt: string): Promise<string>; emit(event: string, fields?: SafeFields): void }
export class PocError extends Error {
  constructor(readonly code: PocCode, readonly metadata: SafeFields = {}) { super(messages[code]); this.name = 'PocError'; }
}
export type PocStage='cli'|'preflight'|'load_session'|'create_client'|'login'|'login_http'|'load_group'|'load_members'|'lookup'|'send_friend_request'|'accept_friend_request'|'unfriend'|'join_group'|'send_message'|'observe'|'step'|'cleanup';
/** Mutable only within one run; no user-provided strings are used as stages. */
export class PocTrace { stage:PocStage='preflight'; }
const sdkDirectory=dirname(fileURLToPath(import.meta.resolve('zca-js')));
const projectDirectory=dirname(fileURLToPath(import.meta.url));
function safeFrame(stack:unknown):SafeFields {
  if(typeof stack!=='string')return {stackAvailable:false};
  for(const raw of stack.split('\n').slice(1,20)){
    const frame=raw.replace(/\\/g,'/').match(/^\s+at (?:async )?(?:(.*?) \()?(.+):(\d+):(\d+)\)?$/);
    if(!frame)continue;
    const location=frame[2]!,line=Number(frame[3]);
    let file:string|undefined,source:string|undefined;
    if(location==='node:internal/deps/undici/undici')file=location;
    else {
      const sdk=location.match(/(?:^|\/)node_modules\/zca-js\/dist\/([A-Za-z/]+\.js)$/);
      const project=location.match(/(?:^|\/)apps\/server\/(src|dist)\/([A-Za-z/-]+\.(?:ts|js))$/);
      const relative=sdk?.[1];
      const local=relative?join(sdkDirectory,relative):project?join(dirname(projectDirectory),project[2]!):undefined;
      if(!local || !existsSync(local))continue;
      try {source=readFileSync(local,'utf8');}catch{continue;}
      file=relative?`zca-js/dist/${relative}`:`apps/server/${project![1]}/${project![2]}`;
    }
    if(!Number.isSafeInteger(line)||line<1||line>1_000_000)continue;
    const fn=frame[1]??'';
    // Only source identifiers, never arbitrary function text, eval arguments or numeric IDs.
    const valid=/^[A-Za-z_$]+(?:\.[A-Za-z_$]+)*$/.test(fn) && fn.length<=80 &&
      (source?fn.split('.').every(part=>new RegExp(`\\b${part.replace(/\$/g,'\\$')}\\b`).test(source)):fn==='fetch');
    return {stackAvailable:true,stackFunction:valid?fn:'(unavailable)',stackFile:file,stackLine:line};
  }
  return {stackAvailable:false};
}
export function safeError(error: unknown, stage:PocStage='cli'): SafeFields {
  if (error instanceof PocError) return { stage, sdkClass:'PocError',...safeFrame(error.stack),...error.metadata, code: error.code, message: messages[error.code] };
  const e = error && typeof error === 'object' ? error as Record<string, unknown> : {};
  // Inspect raw text only in memory; never retain or print it.
  const restriction = typeof e.message === 'string' && /captcha|limit|restrict|banned|blocked|suspend|warning|unusual|verify|verification|giới hạn|bất thường|cảnh báo|tạm khóa|xác minh|khóa tài khoản/i.test(e.message);
  const code: PocCode = restriction || e.code === 429 || e.code === 215 || e.status === 429 || e.status === 403 ? 'platform_stop' : 'sdk_error';
  const fields: SafeFields = { stage,code, message: messages[code], sdkClass: typeof e.name === 'string' && ['ZcaApiError','Error','TypeError','AbortError','TimeoutError','RangeError','SyntaxError','StartupError'].includes(e.name) ? e.name : 'Other',...safeFrame(e.stack) };
  const cause=e.cause && typeof e.cause==='object'?e.cause as Record<string,unknown>:{};
  if(typeof cause.code==='string' && ['ENOTFOUND','EAI_AGAIN','ECONNRESET','ECONNREFUSED','ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_SOCKET','CERT_HAS_EXPIRED','UNABLE_TO_VERIFY_LEAF_SIGNATURE'].includes(cause.code))fields.transportCode=cause.code;
  if (typeof e.code === 'number' && Number.isInteger(e.code) && Math.abs(e.code) <= 100_000) fields.sdkCode = e.code;
  if (typeof e.status === 'number' && Number.isInteger(e.status) && e.status >= 100 && e.status <= 599) fields.httpStatus = e.status;
  return fields;
}
export function maskId(value: unknown): string {
  const s = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  return /^\d{10,}$/.test(s) ? `${s.slice(0,2)}***${s.slice(-3)}` : '***';
}
export function namePreview(value: unknown, limit=12): string {
  if (typeof value !== 'string') return '(không có tên)';
  const safe = value.replace(/\x1b\[[0-9;]*[A-Za-z]/g,'').replace(/https?:\/\/\S+|\S+@\S+|\d+/giu,' ').replace(/[^\p{L}\p{M} ]/gu,' ').replace(/\s+/g,' ').trim();
  return safe ? `${[...safe].slice(0,limit).join('')}${[...safe].length>limit?'…':''}` : '(đã che)';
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
export type OperationBudget = number | {reads:number;sends:number};
export class OperationGate {
  private calls=0;
  private reads=0;
  private sends=0;
  private stopped=false;
  private readonly maxTotal:number;
  private readonly maxReads:number;
  private readonly maxSends:number;
  constructor(private readonly signal:AbortSignal,private readonly pause:()=>Promise<void>=()=>delay(1500+Math.floor(Math.random()*1001),undefined,{signal}),budget:OperationBudget=2,private readonly trace=new PocTrace()){
    if(typeof budget==='number'){
      if(!Number.isInteger(budget)||budget<1||budget>3)throw new PocError('invalid_input');
      this.maxTotal=budget;this.maxReads=budget;this.maxSends=1;
    }else{
      if(!Number.isInteger(budget.reads)||budget.reads<0||budget.reads>4||!Number.isInteger(budget.sends)||budget.sends<0||budget.sends>1||budget.reads+budget.sends===0)throw new PocError('invalid_input');
      this.maxReads=budget.reads;this.maxSends=budget.sends;this.maxTotal=budget.reads+budget.sends;
    }
  }
  get remaining():number{return Math.max(0,Math.min(this.maxTotal-this.calls,this.maxReads-this.reads));}
  setStage(stage:PocStage):void{this.trace.stage=stage;}
  call<T>(work:()=>Promise<T>,stage?:PocStage):Promise<T>{if(stage)this.setStage(stage);return this.perform('read',work);}
  send<T>(work:()=>Promise<T>,stage?:PocStage):Promise<T>{if(stage)this.setStage(stage);return this.perform('send',work);}
  private async perform<T>(kind:'read'|'send',work:()=>Promise<T>):Promise<T>{
    const check=()=>{
      if(this.signal.aborted)throw new PocError('interrupted');
      if(this.stopped)throw new PocError('stopped');
      if(this.calls>=this.maxTotal || (kind==='read'?this.reads>=this.maxReads:this.sends>=this.maxSends)){this.stopped=true;throw new PocError('operation_limit');}
    };
    check();
    if(this.calls)await this.pause();
    check();
    this.calls++;if(kind==='read')this.reads++;else this.sends++;
    try{return await work();}
    catch(error){this.stopped=true;const fields=safeError(error,this.trace.stage);throw error instanceof PocError && error.metadata.stage?error:new PocError(error instanceof PocError?error.code:fields.code==='platform_stop'?'platform_stop':'sdk_error',fields);}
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
