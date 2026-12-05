import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { AuthContext, TurnContext, SendOutcome } from '../types.js';
import { inspectSensitive } from '../privacy.js';
import { AccessError, LimitError } from './store.js';
export type JobKind = 'reminder' | 'reminder_missed_notice' | 'notes_digest' | 'startup_notice';
export type JobStatus = 'scheduled' | 'sending' | 'sent' | 'unknown' | 'cancelled' | 'missed' | 'failed';
export type Job = { id: string; kind: JobKind; context: AuthContext; content: string | null; runAt: number; deadlineAt: number; status: JobStatus; attempts: number; leaseToken: string | null; leaseUntil: number | null; repeatRule: string | null };
type Row = {id:string;kind:JobKind;customer_id:string;allowed_user_id:string;bot_account_key:string;sender_uid:string;thread_id:string;content:string|null;run_at:number;deadline_at:number;status:JobStatus;attempts:number;lease_token:string|null;lease_until:number|null;repeat_rule?:string|null;role?:'owner'|'store_manager'|'employee'};
type LinkedNote = {id:string;content:string;created_at:number;content_hash:string};
const DAY=86400000, OFFSET=25200000;
export class JobStore {
  constructor(private readonly db: DatabaseSync, private readonly transaction: <T>(work:()=>T)=>T, private readonly active:(context:AuthContext)=>boolean) {}
  private auth(context:AuthContext):void { if(!this.active(context)) throw new AccessError(); }
  private map(row:Row):Job { return {id:row.id,kind:row.kind,context:{customerId:row.customer_id,allowedUserId:row.allowed_user_id,accountKey:row.bot_account_key,senderUid:row.sender_uid,threadId:row.thread_id,role:row.role==='store_manager'?'store_manager':'owner'},content:row.content,runAt:row.run_at,deadlineAt:row.deadline_at,status:row.status,attempts:row.attempts,leaseToken:row.lease_token,leaseUntil:row.lease_until,repeatRule:row.repeat_rule??null}; }
  get(id:string):Job|undefined { const r=this.db.prepare('SELECT * FROM jobs WHERE id=?').get(id) as Row|undefined; return r?this.map(r):undefined; }
  private insert(context:AuthContext,kind:JobKind,content:string|null,runAt:number,deadlineAt:number,key:string,now:number,repeatRule:string|null=null):Job {
    this.db.prepare(`INSERT INTO jobs (id,customer_id,allowed_user_id,bot_account_key,sender_uid,thread_id,kind,content,run_at,deadline_at,status,next_attempt_at,idempotency_key,repeat_rule,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,'scheduled',?,?,?,?,?) ON CONFLICT(idempotency_key) DO NOTHING`).run(randomUUID(),context.customerId,context.allowedUserId,context.accountKey,context.senderUid,context.threadId,kind,content,runAt,deadlineAt,runAt,key,repeatRule,now,now);
    return this.map(this.db.prepare('SELECT * FROM jobs WHERE idempotency_key=?').get(key) as Row);
  }
  createReminder(context:TurnContext,text:string,runAt:number,options:{maxPending:number;graceMs:number;repeatDaily?:boolean},now=Date.now()):Job { return this.transaction(()=>{
    this.auth(context);
    if(!text.trim() || [...text].length>1000 || inspectSensitive(text)) throw new Error('invalid_reminder_text');
    if(!Number.isSafeInteger(runAt)||runAt<=now||runAt>now+365*DAY||!Number.isSafeInteger(options.graceMs)||options.graceMs<0||!Number.isInteger(options.maxPending)||options.maxPending<1) throw new Error('invalid_reminder_time');
    const source=this.db.prepare("SELECT id FROM conversation_messages WHERE id=? AND customer_id=? AND allowed_user_id=? AND bot_account_key=? AND thread_id=? AND role='user'").get(context.inboundId,context.customerId,context.allowedUserId,context.accountKey,context.threadId);
    if(!source) throw new AccessError();
    const key=`reminder:${context.customerId}:${context.inboundId}`;
    const old=this.db.prepare('SELECT * FROM jobs WHERE idempotency_key=?').get(key) as Row|undefined;
    if(old) {if(old.content!==text||old.run_at!==runAt) throw new Error('reminder_conflict'); return this.map(old);}
    const count=this.db.prepare("SELECT count(*) AS n FROM jobs WHERE customer_id=? AND kind='reminder' AND status IN ('scheduled','sending')").get(context.customerId) as {n:number};
    if(count.n>=options.maxPending) throw new LimitError();
    return this.insert(context,'reminder',text,runAt,runAt+options.graceMs,key,now,options.repeatDaily?'daily':null);
  }); }
  listReminders(context:AuthContext,limit=100):Job[] {this.auth(context);return (this.db.prepare("SELECT * FROM jobs WHERE customer_id=? AND allowed_user_id=? AND bot_account_key=? AND sender_uid=? AND thread_id=? AND kind='reminder' AND status IN ('scheduled','sending') ORDER BY run_at,id LIMIT ?").all(context.customerId,context.allowedUserId,context.accountKey,context.senderUid,context.threadId,Math.max(1,Math.min(100,limit))) as Row[]).map(r=>this.map(r));}
  cancelReminder(context:AuthContext,id:string):boolean {return this.transaction(()=>{this.auth(context);return Boolean(this.db.prepare("UPDATE jobs SET status='cancelled',finished_at=?,updated_at=? WHERE id=? AND customer_id=? AND allowed_user_id=? AND bot_account_key=? AND sender_uid=? AND thread_id=? AND kind='reminder' AND status='scheduled'").run(Date.now(),Date.now(),id,context.customerId,context.allowedUserId,context.accountKey,context.senderUid,context.threadId).changes);});}
  recover(now:number,accountKey?:string):number { return this.transaction(()=>Number(this.db.prepare("UPDATE jobs SET status='unknown',lease_token=NULL,lease_until=NULL,updated_at=?,finished_at=? WHERE status='sending' AND (? IS NULL OR bot_account_key=?)").run(now,now,accountKey??null,accountKey??null).changes)); }
  private terminal(job:Job,status:JobStatus,now:number):void {
    this.db.prepare('UPDATE jobs SET status=?,lease_token=NULL,lease_until=NULL,updated_at=?,finished_at=? WHERE id=?').run(status,now,now,job.id);
    if(status==='missed'&&job.kind==='reminder'&&this.active(job.context)) this.insert(job.context,'reminder_missed_notice',`Lịch ${job.id} đã quá hạn nên chưa được gửi.`,now,now+15*60000,`missed:${job.id}`,now);
    if((status==='sent'||status==='missed')&&job.kind==='reminder'&&job.repeatRule==='daily'&&job.content&&this.active(job.context)){
      const grace=Math.max(60000,job.deadlineAt-job.runAt);
      let nextRunAt=job.runAt+DAY;
      while(nextRunAt<=now)nextRunAt+=DAY;
      this.insert(job.context,'reminder',job.content,nextRunAt,nextRunAt+grace,`daily:${job.id}:${nextRunAt}`,now,'daily');
    }
  }
  private sweepInternal(now:number,accountKey?:string):Array<{id:string;status:JobStatus;runAt:number}> { const changed:Array<{id:string;status:JobStatus;runAt:number}>=[];
    const rows=this.db.prepare("SELECT * FROM jobs WHERE status IN ('scheduled','sending') AND (? IS NULL OR bot_account_key=?)").all(accountKey??null,accountKey??null) as Row[];
    for(const r of rows) {const j=this.map(r);const status:JobStatus|undefined=j.status==='sending'&&(j.leaseUntil===null||j.leaseUntil<=now)?'unknown':!this.active(j.context)?'cancelled':j.status==='scheduled'&&now>j.deadlineAt?'missed':undefined;if(status){this.terminal(j,status,now);changed.push({id:j.id,status,runAt:j.runAt});}}
    return changed;
  }
  sweep(now:number,accountKey?:string):Array<{id:string;status:JobStatus;runAt:number}>{return this.transaction(()=>this.sweepInternal(now,accountKey));}
  claim(now:number,leaseMs:number,accountKey?:string):Job|undefined {return this.transaction(()=>{this.sweepInternal(now,accountKey);const r=this.db.prepare("SELECT * FROM jobs WHERE status='scheduled' AND next_attempt_at<=? AND deadline_at>=? AND (? IS NULL OR bot_account_key=?) ORDER BY next_attempt_at,created_at,id LIMIT 1").get(now,now,accountKey??null,accountKey??null) as Row|undefined;if(!r)return;const token=randomUUID();this.db.prepare("UPDATE jobs SET status='sending',attempts=attempts+1,lease_token=?,lease_until=?,updated_at=? WHERE id=? AND status='scheduled'").run(token,now+leaseMs,now,r.id);return this.get(r.id);});}
  canSend(id:string,token:string,now:number):boolean {const j=this.get(id);return Boolean(j&&j.status==='sending'&&j.leaseToken===token&&j.leaseUntil!==null&&j.leaseUntil>now&&j.deadlineAt>=now&&this.active(j.context));}
  heartbeat(id:string,token:string,now:number,leaseMs:number):boolean {return this.transaction(()=>{if(!this.canSend(id,token,now))return false;return Boolean(this.db.prepare("UPDATE jobs SET lease_until=?,updated_at=? WHERE id=? AND lease_token=? AND status='sending'").run(now+leaseMs,now,id,token).changes);});}
  private linked(id:string):LinkedNote[] {return this.db.prepare('SELECT n.id,n.content,n.created_at,n.content_hash FROM notes n JOIN job_notes j ON j.note_id=n.id AND j.snapshot_at=n.created_at AND j.content_hash=n.content_hash WHERE j.job_id=? AND n.reported_at IS NULL ORDER BY n.created_at,n.id').all(id) as LinkedNote[];}
  private render(notes:LinkedNote[]):{text:string|null;shown:LinkedNote[]} {if(!notes.length)return {text:null,shown:[]};const shown:LinkedNote[]=[];let text='Ghi chú chưa xong hôm nay:\n';for(let i=0;i<notes.length;i++){const n=notes[i]!;const line=`${i+1}. ${n.content}\n`;if([...text+line].length>2700)break;text+=line;shown.push(n);}if(notes.length>shown.length)text+=`Còn ${notes.length-shown.length} ghi chú nữa, nhắn "xem ghi chú" để xem hết.\n`;text+='Khi xong việc, anh/chị nhắn: "ghi chú <số> làm xong" nhé!';return {text,shown};}
  deliveryText(job:Job):string|null {const current=this.get(job.id);if(!current)return null;if(current.kind!=='notes_digest')return current.content;const rendered=this.render(this.linked(job.id));if(!rendered.text)return null;const omitted=Number(current.content??'0');return omitted>0?rendered.text+`\n(Còn ${omitted} ghi chú khác)`:rendered.text;}
  finish(id:string,token:string,outcome:SendOutcome,now:number,policy:{maxAttempts:number;retryDelayMs:number}):JobStatus|undefined {return this.transaction(()=>{const j=this.get(id);if(!j||j.status!=='sending'||j.leaseToken!==token)return;let status:JobStatus;
    if(j.leaseUntil===null||j.leaseUntil<=now)status='unknown';else if(outcome.status==='confirmed')status='sent';else if(outcome.status==='unknown')status='unknown';else if(!this.active(j.context))status='cancelled';else if(now>j.deadlineAt)status='missed';else if(j.attempts>=policy.maxAttempts)status='failed';else status='scheduled';
    if(status==='scheduled')this.db.prepare("UPDATE jobs SET status='scheduled',next_attempt_at=?,lease_token=NULL,lease_until=NULL,updated_at=? WHERE id=?").run(now+policy.retryDelayMs,now,id);else this.terminal(j,status,now);
    return status;
  });}
  private owners(accountKey:string):AuthContext[] {return this.db.prepare("SELECT u.customer_id AS customerId,u.id AS allowedUserId,u.bot_account_key AS accountKey,u.zalo_uid AS senderUid,u.zalo_uid AS threadId FROM allowed_zalo_users u JOIN customers c ON c.id=u.customer_id WHERE u.bot_account_key=? AND u.role='owner' AND u.status='active' AND c.status='active'").all(accountKey) as AuthContext[];}
  enqueueMorning(options:{accountKey:string;now:number;reportTime:string;catchupUntil:string}):number {return this.transaction(()=>{const parse=(v:string)=>{if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(v))throw new Error('invalid_report_window');const [h,m]=v.split(':').map(Number);return h!*3600000+m!*60000;};const start=parse(options.reportTime),end=parse(options.catchupUntil);if(end<=start)throw new Error('invalid_report_window');const day=Math.floor((options.now+OFFSET)/DAY)*DAY-OFFSET;if(options.now<day+start||options.now>day+end)return 0;let count=0;
    for(const c of this.owners(options.accountKey)){const key=`digest:${c.customerId}:${day}`;if(this.db.prepare('SELECT id FROM jobs WHERE idempotency_key=?').get(key))continue;
      const candidates=this.db.prepare("SELECT n.id,n.content,n.created_at,n.content_hash FROM notes n WHERE n.customer_id=? AND n.reported_at IS NULL AND n.created_at<? AND NOT EXISTS (SELECT 1 FROM job_notes jn JOIN jobs j ON j.id=jn.job_id WHERE jn.note_id=n.id AND j.status IN ('unknown','scheduled','sending')) ORDER BY (EXISTS (SELECT 1 FROM job_notes prior_jn JOIN jobs prior_j ON prior_j.id=prior_jn.job_id WHERE prior_jn.note_id=n.id AND prior_j.status='sent')) ASC, n.created_at,n.id").all(c.customerId,day+start) as LinkedNote[];
      const rendered=this.render(candidates);if(!rendered.shown.length)continue;const job=this.insert(c,'notes_digest',String(candidates.length-rendered.shown.length),options.now,day+end,key,options.now);for(const n of rendered.shown)this.db.prepare('INSERT INTO job_notes (job_id,note_id,snapshot_at,content_hash) VALUES (?,?,?,?)').run(job.id,n.id,n.created_at,n.content_hash);count++;
    }return count;
  });}
  enqueueStartup(options:{accountKey:string;now:number;bootId:string;cooldownMs:number}):number {return this.transaction(()=>{let count=0;for(const c of this.owners(options.accountKey)){const key=`startup:${options.bootId}:${c.allowedUserId}`;if(this.db.prepare('SELECT id FROM jobs WHERE idempotency_key=?').get(key))continue;const old=this.db.prepare('SELECT reserved_at FROM startup_cooldowns WHERE allowed_user_id=?').get(c.allowedUserId) as {reserved_at:number}|undefined;if(old&&options.now-old.reserved_at<options.cooldownMs)continue;this.db.prepare('INSERT INTO startup_cooldowns (allowed_user_id,customer_id,reserved_at) VALUES (?,?,?) ON CONFLICT(allowed_user_id) DO UPDATE SET reserved_at=excluded.reserved_at').run(c.allowedUserId,c.customerId,options.now);const clock=new Date(options.now+OFFSET).toISOString().slice(11,16);this.insert(c,'startup_notice',`Trợ lý đã hoạt động lúc ${clock} (giờ Việt Nam)`,options.now,options.now+15*60000,key,options.now);count++;}return count;});}
  purgeCustomer(id:string):void {this.transaction(()=>this.purgeCustomerInTransaction(id));}
  purgeCustomerInTransaction(id:string):void {this.db.prepare('DELETE FROM jobs WHERE customer_id=?').run(id);this.db.prepare('DELETE FROM startup_cooldowns WHERE customer_id=?').run(id);}
  prune(now:number):void {this.transaction(()=>this.pruneInTransaction(now));}
  pruneInTransaction(now:number):void {this.db.prepare("UPDATE jobs SET content=NULL WHERE status NOT IN ('scheduled','sending') AND finished_at<?").run(now-30*DAY);}
}
