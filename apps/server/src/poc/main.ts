import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolveDataDirectory } from '../config.js';
import { runPoc } from './runtime.js';
import { STEPS } from './steps.js';
import { PocError, safeError, type PocIO } from './safety.js';

export const POC_HELP = `PoC Zalo độc lập — mỗi lần chỉ một bước, không retry, không Gemini; unfriend chỉ đọc DB, UID chủ/binding yêu cầu xác nhận XOA CHU riêng cho PoC.
  pnpm poc <tên-bước>
${STEPS.map(step=>`  pnpm poc ${step}`).join('\n')}
Dữ liệu đích chỉ nhập qua stdin ẩn, không thêm UID/số/link vào argv.
Dừng pnpm start trước. Dùng tài khoản bot thử và DATA_DIR/sessions/session.json đã có.
Chưa có phiên: chạy pnpm start, QR local, rồi Ctrl+C trước khi chạy PoC.
Kết quả live chỉ được kết luận sau khi bạn quan sát thật. Không chạy lệnh theo vòng lặp.
Runbook: docs/research/POC_RUNBOOK.md; bằng chứng: docs/research/POC_RESULTS.md.`;
export async function pocMain(args=process.argv.slice(2)): Promise<void> {
  if(!args.length || (args.length === 1 && args[0] === '--help')) {console.log(POC_HELP);return;}
  if(args.length !== 1 || !STEPS.some(step=>step === args[0])) throw new PocError('unknown_step');
  const step=args[0]!;
  const controller=new AbortController();
  let closeInput=()=>undefined as void;
  const interrupt=()=>{controller.abort();closeInput();};
  process.once('SIGINT',interrupt);process.once('SIGTERM',interrupt);
  // Readline handles editing/raw TTY input, but all echo goes to a muted sink.
  // Async iterator also buffers piped input; no lost pre-supplied lines between prompts.
  const muted=new Writable({write(_chunk,_encoding,done){done();}});
  const rl=createInterface({input:process.stdin,output:muted,terminal:Boolean(process.stdin.isTTY),historySize:0});
  closeInput=()=>rl.close();
  rl.on('SIGINT',interrupt);
  const lines=rl[Symbol.asyncIterator]();
  const io: PocIO={
    ask:async(prompt)=>{
      if(controller.signal.aborted) throw new PocError('interrupted');
      process.stderr.write(prompt);
      const result=await lines.next();
      if(controller.signal.aborted) throw new PocError('interrupted');
      if(result.done) throw new PocError('cancelled');
      process.stderr.write('\n');
      return result.value;
    },
    emit:(event,fields={})=>{process.stdout.write(`${JSON.stringify({at:new Date().toISOString(),event,...fields})}\n`);},
  };
  try {
    const directory=resolveDataDirectory(process.env.DATA_DIR);
    // Check lock/session inside runPoc before login; this consent performs no network.
    if((await io.ask('Xác nhận dùng tài khoản bot THỬ, đã dừng pnpm start; nhập POC để tiếp tục: ')).trim() !== 'POC') throw new PocError('cancelled');
    const long=step === 'session-watch' || step === 'network-watch';
    let timeoutMs=300_000;
    if(long) {
      const minutes=Number((await io.ask('Thời gian theo dõi foreground (phút, 1–1440; để trống = 60): ')).trim() || '60');
      if(!Number.isInteger(minutes) || minutes<1 || minutes>1440) throw new PocError('invalid_input');
      timeoutMs=minutes*60_000;
    }
    await runPoc({directory,step,io,signal:controller.signal,timeoutMs});
  } finally {
    rl.close();muted.end();process.removeListener('SIGINT',interrupt);process.removeListener('SIGTERM',interrupt);
  }
}
if(process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  void pocMain().then(()=>{process.exit(0);}).catch(async(error: unknown)=>{
    const fields=safeError(error);
    await new Promise<void>(done=>process.stderr.write(`${JSON.stringify({at:new Date().toISOString(),event:'poc_stopped',...fields})}\n`,()=>done()));
    process.exit(1); // Also ends SDK work that could not be aborted; never leave a background CLI.
  });
}
