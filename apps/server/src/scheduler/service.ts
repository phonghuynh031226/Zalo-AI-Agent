import {randomUUID} from 'node:crypto';
import type {Config} from '../config.js';
import type {Store} from '../db/store.js';
import type {Job} from '../db/job-store.js';
import type {SafeLog,SendOutcome,ZaloGateway} from '../types.js';
import {buildOperationalNotification} from '../zalo/notification.js';

/** One serial worker; SQLite leases also protect separate overlapping worker instances. */
export class Scheduler {
 private timer:ReturnType<typeof setInterval>|undefined;
 private inFlight:Promise<void>|undefined;
 private stopped=false;
 private detached=false;
 private started=false;
 private bootHandled=false;
 private stopTask:Promise<void>|undefined;
 private readonly actionAbort=new AbortController();
 private readonly bootId=randomUUID();
 private readonly heartbeats=new Set<ReturnType<typeof setInterval>>();
 constructor(private readonly deps:{store:Store;gateway:ZaloGateway;config:Config;log?:SafeLog;isOnline?:()=>boolean;groupTick?:(signal:AbortSignal)=>Promise<void>}){}
 private log(event:string,fields:Record<string,string|number|boolean>={}):void {this.deps.log?.(event,fields);}
 start():void {
  if(this.started || this.stopped) return;
  this.started=true;
  const count=this.deps.store.jobs.recover(Date.now(),this.deps.config.accountKey);
  if(count) this.log('jobs_recovery_unknown',{unknownCount:count});
  this.timer=setInterval(()=>{void this.tick().catch(()=>this.log('jobs_tick_failed',{code:'scheduler_failed'}));},this.deps.config.schedulerPollMs);
  this.timer.unref();
 }
 /** Main invokes after DB/pipeline recovery, only on socket connected (including early event). */
 async connected():Promise<void> {
  if(this.stopped) return;
  if(!this.bootHandled) {
   this.bootHandled=true;
   if(this.deps.config.startupNoticeEnabled) this.deps.store.jobs.enqueueStartup({accountKey:this.deps.config.accountKey,now:Date.now(),bootId:this.bootId,cooldownMs:this.deps.config.startupNoticeCooldownMs});
  }
  await this.tick();
 }
 tick():Promise<void> {
  if(this.stopped) return Promise.resolve();
  if(this.inFlight) return this.inFlight;
  const work=this.run();this.inFlight=work;
  void work.finally(()=>{if(this.inFlight===work)this.inFlight=undefined;}).catch(()=>undefined);
  return work;
 }
 private async run():Promise<void> {
  const {store,config}=this.deps;
  const now=Date.now();
  for(const transition of store.jobs.sweep(now,config.accountKey)) this.log('job_transition',{jobId:transition.id,status:transition.status,runAt:transition.runAt});
  if(this.deps.groupTick)await this.deps.groupTick(this.actionAbort.signal);
  store.jobs.enqueueMorning({accountKey:config.accountKey,now,reportTime:config.notesReportTime,catchupUntil:config.notesCatchupUntil});
  for(let processed=0;processed<config.sendRpm && !this.stopped;processed++) {
   if(this.deps.isOnline && !this.deps.isOnline()) return;
   const job=store.jobs.claim(Date.now(),config.jobLeaseMs,config.accountKey);
   if(!job || !job.leaseToken) return;
   await this.deliver(job,job.leaseToken);
  }
 }
 private async deliver(job:Job,token:string):Promise<void> {
  const {store,config,gateway}=this.deps;
  this.log('job_sending',{jobId:job.id,status:'sending',runAt:job.runAt,attempts:job.attempts});
  const heartbeat=setInterval(()=>{
   if(this.stopped || this.detached) return;
   try {store.jobs.heartbeat(job.id,token,Date.now(),config.jobLeaseMs);}
   catch {this.log('job_lease_failed',{jobId:job.id,code:'lease_failed'});}
  },Math.max(100,Math.floor(config.jobLeaseMs/3)));
  heartbeat.unref();this.heartbeats.add(heartbeat);
  let outcome:SendOutcome;
  try {
   const text=store.jobs.deliveryText(job);
   if(!text || !store.jobs.canSend(job.id,token,Date.now())) outcome={status:'rejected',code:'invalid_job_or_target'};
   else {const target={...job.context,canSend:()=>!this.stopped && !this.detached && (!this.deps.isOnline || this.deps.isOnline()) && store.jobs.canSend(job.id,token,Date.now()) && store.jobs.deliveryText(job)===text};outcome=gateway.sendNotification?await gateway.sendNotification(target,buildOperationalNotification(text)):await gateway.sendText(target,text);}
  } catch {outcome={status:'unknown',code:'send_or_prepare_failed'};}
  finally {clearInterval(heartbeat);this.heartbeats.delete(heartbeat);}
  if(this.detached) return;
  try {
   const status=store.jobs.finish(job.id,token,outcome,Date.now(),{maxAttempts:config.jobMaxAttempts,retryDelayMs:config.jobRetryDelayMs});
   if(status) this.log('job_finished',{jobId:job.id,status,runAt:job.runAt,attempts:job.attempts});
  } catch {
   // The send may have succeeded before SQLite failed. Never enqueue a replacement.
   this.log('job_unknown',{jobId:job.id,status:'unknown',code:'persist_failed'});
  }
 }
 stop():Promise<void> {return this.stopTask ??= this.shutdown();}
 private async shutdown():Promise<void> {
  this.stopped=true;this.actionAbort.abort();
  clearInterval(this.timer);
  for(const heartbeat of this.heartbeats) clearInterval(heartbeat);
  this.heartbeats.clear();
  if(!this.inFlight) {this.detached=true;return;}
  let timeout:ReturnType<typeof setTimeout>|undefined;
  try {
   await Promise.race([this.inFlight,new Promise<void>(resolve=>{timeout=setTimeout(resolve,this.deps.config.sendTimeoutMs+1000);})]);
  } finally {clearTimeout(timeout);this.detached=true;}
 }
}
