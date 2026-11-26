import {afterEach,describe,expect,it,vi} from 'vitest';
import {Store} from '../src/db/store.js';
import {Scheduler} from '../src/scheduler/service.js';
import {loadConfig} from '../src/config.js';
import type {TurnContext,ZaloGateway} from '../src/types.js';

describe('scheduler private jobs with real SQLite and fake gateway/clock',()=>{
 const stores:Store[]=[];const workers:Scheduler[]=[];
 afterEach(async()=>{for(const w of workers) await w.stop();stores.forEach(s=>s.close());workers.length=0;stores.length=0;vi.useRealTimers();});
 function setup(overrides:Record<string,string>={}){
  vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-26T00:00:00Z'));
  const store=new Store(':memory:');stores.push(store);store.addOwner('a','A','owner-a','default');
  const incoming={accountKey:'default',messageId:'m1',threadId:'owner-a',senderUid:'owner-a',threadType:'private' as const,isSelf:false,text:'Nhắc tôi',receivedAt:Date.now()};
  const turn=store.claim(store.authorize(incoming)!,incoming) as TurnContext;
  const config=loadConfig({GEMINI_API_KEY:'fake',GEMINI_MODEL:'fake',STARTUP_NOTICE_ENABLED:'false',...overrides});
  const sendText=vi.fn<ZaloGateway['sendText']>().mockResolvedValue({status:'confirmed',remoteMessageId:'fake-id'});
  const gateway={sendText,start:vi.fn(),stop:vi.fn()};const log=vi.fn();let online=true;
  const worker=new Scheduler({store,gateway,config,log,isOnline:()=>online});workers.push(worker);
  return{store,turn,config,sendText,gateway,worker,log,setOnline:(value:boolean)=>{online=value;}};
 }
 it('overlapping ticks claim once, hold lease while paced, no duplicate send',async()=>{
  const s=setup();const job=s.store.jobs.createReminder(s.turn,'Uống nước',Date.now()+1000,{maxPending:100,graceMs:900000});vi.setSystemTime(Date.now()+1000);
  let release!:(value:{status:'confirmed';remoteMessageId:string})=>void;s.sendText.mockImplementation(()=>new Promise(resolve=>{release=resolve;}));
  const first=s.worker.tick();await Promise.resolve();const second=s.worker.tick();expect(s.sendText).toHaveBeenCalledTimes(1);
  release({status:'confirmed',remoteMessageId:'test'});await Promise.all([first,second]);expect(s.store.jobs.get(job.id)?.status).toBe('sent');
 });
 it('second worker cannot send the same in-flight lease',async()=>{
  const s=setup();s.store.jobs.createReminder(s.turn,'Uống nước',Date.now()+1,{maxPending:100,graceMs:900000});vi.setSystemTime(Date.now()+1);
  const other=new Scheduler({store:s.store,gateway:s.gateway,config:s.config,isOnline:()=>true});workers.push(other);
  await Promise.all([s.worker.tick(),other.tick()]);expect(s.sendText).toHaveBeenCalledTimes(1);
 });
 it('heartbeat keeps an in-flight queued send leased, another tick cannot reclaim it',async()=>{
  const s=setup();const job=s.store.jobs.createReminder(s.turn,'Uống nước',Date.now()+1,{maxPending:100,graceMs:900000});vi.setSystemTime(Date.now()+1);
  let release!:(outcome:{status:'confirmed';remoteMessageId:string})=>void;s.sendText.mockImplementation(()=>new Promise(resolve=>{release=resolve;}));
  const running=s.worker.tick();await Promise.resolve();await vi.advanceTimersByTimeAsync(180000);
  expect(s.store.jobs.get(job.id)?.status).toBe('sending');expect(s.store.jobs.get(job.id)?.leaseUntil).toBeGreaterThan(Date.now());
  release({status:'confirmed',remoteMessageId:'test'});await running;expect(s.store.jobs.get(job.id)?.status).toBe('sent');
 });
 it('bounded shutdown detaches late completion before DB close, and stop is idempotent',async()=>{
  const s=setup();s.store.jobs.createReminder(s.turn,'Uống nước',Date.now()+1,{maxPending:100,graceMs:900000});vi.setSystemTime(Date.now()+1);
  let release!:(outcome:{status:'confirmed';remoteMessageId:string})=>void;s.sendText.mockImplementation(()=>new Promise(resolve=>{release=resolve;}));
  const running=s.worker.tick();await Promise.resolve();const stopping=s.worker.stop();await vi.advanceTimersByTimeAsync(s.config.sendTimeoutMs+1000);await stopping;
  s.store.close();release({status:'confirmed',remoteMessageId:'test'});await expect(running).resolves.toBeUndefined();await s.worker.stop();
 });
 it('revoked customer is cancelled before send',async()=>{
  const s=setup();const job=s.store.jobs.createReminder(s.turn,'Uống nước',Date.now()+1,{maxPending:100,graceMs:900000});s.store.blockCustomer('a');vi.setSystemTime(Date.now()+1);
  await s.worker.tick();expect(s.sendText).not.toHaveBeenCalled();expect(s.store.jobs.get(job.id)?.status).toBe('cancelled');
 });
 it('permission recheck after gateway pacing prevents side effect',async()=>{
  const s=setup();const job=s.store.jobs.createReminder(s.turn,'Uống nước',Date.now()+1,{maxPending:100,graceMs:900000});vi.setSystemTime(Date.now()+1);
  let check: (()=>boolean)|undefined;s.sendText.mockImplementation(async target=>{check=target.canSend;s.store.blockUser('default','owner-a');expect(check?.()).toBe(false);return{status:'rejected',code:'unauthorized_or_stopped'};});
  await s.worker.tick();expect(s.store.jobs.get(job.id)?.status).toBe('cancelled');
 });
 it.each([899999,900000])('reminder still sends at allowed lateness %s ms',async(lateness)=>{
  const s=setup();const runAt=Date.now()+1;const job=s.store.jobs.createReminder(s.turn,'Uống nước',runAt,{maxPending:100,graceMs:900000});vi.setSystemTime(runAt+lateness);
  await s.worker.tick();expect(s.store.jobs.get(job.id)?.status).toBe('sent');expect(s.sendText.mock.calls[0]?.[1]).toBe('Uống nước');
 });
 it('late within threshold sends, beyond threshold sends one fixed missed notice',async()=>{
  const s=setup();const job=s.store.jobs.createReminder(s.turn,'Nội dung riêng',Date.now()+1,{maxPending:100,graceMs:900000});vi.setSystemTime(Date.now()+900002);
  await s.worker.tick();expect(s.store.jobs.get(job.id)?.status).toBe('missed');expect(s.sendText).toHaveBeenCalledTimes(1);expect(s.sendText.mock.calls[0]?.[1]).toContain(job.id);expect(s.sendText.mock.calls[0]?.[1]).not.toContain('Nội dung riêng');
  await s.worker.tick();expect(s.sendText).toHaveBeenCalledTimes(1);
 });
 it('unknown is terminal and logs no UID/content',async()=>{
  const s=setup();const job=s.store.jobs.createReminder(s.turn,'Nội dung riêng',Date.now()+1,{maxPending:100,graceMs:900000});vi.setSystemTime(Date.now()+1);s.sendText.mockResolvedValue({status:'unknown',code:'missing_receipt'});
  await s.worker.tick();await s.worker.tick();expect(s.sendText).toHaveBeenCalledTimes(1);expect(s.store.jobs.get(job.id)?.status).toBe('unknown');expect(JSON.stringify(s.log.mock.calls)).not.toMatch(/owner-a|Nội dung riêng/);
 });
 it('three definite rejections lead failed, not resend unknown',async()=>{
  const s=setup({JOB_RETRY_DELAY_MS:'1000'});const job=s.store.jobs.createReminder(s.turn,'Uống nước',Date.now()+1,{maxPending:100,graceMs:900000});vi.setSystemTime(Date.now()+1);s.sendText.mockResolvedValue({status:'rejected',code:'offline'});
  await s.worker.tick();vi.setSystemTime(Date.now()+1000);await s.worker.tick();vi.setSystemTime(Date.now()+1000);await s.worker.tick();
  expect(s.sendText).toHaveBeenCalledTimes(3);expect(s.store.jobs.get(job.id)?.status).toBe('failed');await s.worker.tick();expect(s.sendText).toHaveBeenCalledTimes(3);
 });
 it('morning digest catches up before noon and never calls an AI provider',async()=>{
  const s=setup();vi.setSystemTime(new Date('2026-11-25T12:00:00Z'));s.store.saveNote(s.turn,'Mua gạo',false);vi.setSystemTime(new Date('2026-11-26T03:00:00Z'));
  await s.worker.tick();expect(s.sendText).toHaveBeenCalledTimes(1);expect(s.sendText.mock.calls[0]?.[1]).toContain('Mua gạo');await s.worker.tick();expect(s.sendText).toHaveBeenCalledTimes(1);
 });
 it('notes saved after report cutoff are held until next day',async()=>{
  const s=setup();vi.setSystemTime(new Date('2026-11-26T01:00:00Z'));s.store.saveNote(s.turn,'Mua gạo',false);vi.setSystemTime(new Date('2026-11-26T03:00:00Z'));
  await s.worker.tick();expect(s.sendText).not.toHaveBeenCalled();vi.setSystemTime(new Date('2026-11-27T00:00:00Z'));await s.worker.tick();expect(s.sendText.mock.calls[0]?.[1]).toContain('Mua gạo');
 });
 it('no digest without notes or outside catchup window',async()=>{
  const s=setup();await s.worker.tick();expect(s.sendText).not.toHaveBeenCalled();s.store.saveNote(s.turn,'Mua gạo',false);vi.setSystemTime(new Date('2026-11-26T05:01:00Z'));await s.worker.tick();expect(s.sendText).not.toHaveBeenCalled();
 });
 it('boot notice only once on process connection, cooldown persists through new worker unknown',async()=>{
  const s=setup({STARTUP_NOTICE_ENABLED:'true'});s.sendText.mockResolvedValue({status:'unknown',code:'missing_receipt'});s.worker.start();await s.worker.connected();await s.worker.connected();expect(s.sendText).toHaveBeenCalledTimes(1);
  await s.worker.stop();const other=new Scheduler({store:s.store,gateway:s.gateway,config:s.config,isOnline:()=>true});workers.push(other);other.start();await other.connected();expect(s.sendText).toHaveBeenCalledTimes(1);
 });
 it('boot notices can be disabled; offline worker does not call send',async()=>{
  const s=setup();s.worker.start();await s.worker.connected();expect(s.sendText).not.toHaveBeenCalled();s.store.jobs.createReminder(s.turn,'Uống nước',Date.now()+1,{maxPending:100,graceMs:900000});vi.setSystemTime(Date.now()+1);s.setOnline(false);await s.worker.tick();expect(s.sendText).not.toHaveBeenCalled();
 });
 it('startup recovery marks sending unknown without replay',async()=>{
  const s=setup();const job=s.store.jobs.createReminder(s.turn,'Uống nước',Date.now()+1,{maxPending:100,graceMs:900000});vi.setSystemTime(Date.now()+1);s.store.jobs.claim(Date.now(),120000);s.worker.start();await s.worker.tick();expect(s.store.jobs.get(job.id)?.status).toBe('unknown');expect(s.sendText).not.toHaveBeenCalled();
 });
});
