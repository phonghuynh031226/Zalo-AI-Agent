import {randomUUID} from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
import type {AuthContext,TurnContext} from '../types.js';
import {vietnamDay} from '../scheduler/time.js';
export type BoundGroup={id:string;groupId:string;number:number;name:string};
export type ActionKind='friend'|'group';
export type Action={id:string;context:TurnContext;kind:ActionKind;payload:unknown;runAt:number;status:string};
export type ActionLimits={customer:number;system:number};
export class ActionLimitError extends Error{constructor(readonly code:'paused'|'quota'|'binding'){super(code);}}
export class ZaloActionStore{
 constructor(private readonly db:DatabaseSync,private readonly tx:<T>(f:()=>T)=>T,private readonly active:(c:AuthContext)=>boolean){}
 groups(c:AuthContext):BoundGroup[]{return this.db.prepare('SELECT id,group_id AS groupId,number,name FROM group_bindings WHERE customer_id=? AND bot_account_key=? ORDER BY number').all(c.customerId,c.accountKey) as BoundGroup[];}
 bind(c:AuthContext,groupId:string,name:string):BoundGroup{
  return this.tx(()=>{
   if(!this.active(c))throw new Error('unauthorized');
   const existing=this.db.prepare('SELECT customer_id AS customerId,bot_account_key AS accountKey FROM group_bindings WHERE group_id=?').get(groupId) as {customerId:string;accountKey:string}|undefined;
   if(existing&&(existing.customerId!==c.customerId||existing.accountKey!==c.accountKey))throw new ActionLimitError('binding');
   if(!existing){
    const next=this.db.prepare('SELECT coalesce(max(number),0)+1 AS n FROM group_bindings WHERE customer_id=?').get(c.customerId) as {n:number};
    this.db.prepare('INSERT INTO group_bindings VALUES (?,?,?,?,?,?)').run(randomUUID(),c.customerId,c.accountKey,groupId,name,next.n);
   }else this.db.prepare('UPDATE group_bindings SET name=? WHERE customer_id=? AND bot_account_key=? AND group_id=?').run(name,c.customerId,c.accountKey,groupId);
   return this.groups(c).find(g=>g.groupId===groupId)!;
  });
 }
 owns(c:AuthContext,groupId:string):boolean{return this.groups(c).some(g=>g.groupId===groupId);}
 canBind(c:AuthContext,groupId:string):boolean{
  const row=this.db.prepare('SELECT customer_id AS customerId,bot_account_key AS accountKey FROM group_bindings WHERE group_id=?').get(groupId) as {customerId:string;accountKey:string}|undefined;
  return !row||row.customerId===c.customerId&&row.accountKey===c.accountKey;
 }
 paused(account:string):boolean{return Boolean(this.db.prepare('SELECT 1 FROM zalo_action_breakers WHERE bot_account_key=?').get(account));}
 pause(account:string):void{this.db.prepare('INSERT OR IGNORE INTO zalo_action_breakers VALUES (?,?)').run(account,Date.now());}
 reset(account:string):void{this.db.prepare('DELETE FROM zalo_action_breakers WHERE bot_account_key=?').run(account);}
 guard(c:AuthContext,kind:ActionKind,limits:ActionLimits):void{
  if(!this.active(c))throw new Error('unauthorized');
  if(this.paused(c.accountKey))throw new ActionLimitError('paused');
  const count=this.db.prepare(`SELECT count(*) AS total,sum(CASE WHEN customer_id=? THEN 1 ELSE 0 END) AS customer FROM zalo_actions WHERE kind=? AND attempted_at>=?`)
   .get(c.customerId,kind,vietnamDay(Date.now()).start) as {total:number;customer:number|null};
  if(count.total>=limits.system||(count.customer??0)>=limits.customer)throw new ActionLimitError('quota');
 }
 create(c:TurnContext,kind:ActionKind,payload:unknown,runAt:number):string{
  return this.tx(()=>{
   if(!this.active(c))throw new Error('unauthorized');
   const id=randomUUID(),now=Date.now();
   this.db.prepare(`INSERT INTO zalo_actions VALUES (?,?,?,?,?,?,?,'scheduled',?,NULL,?,?)`).run(id,c.customerId,c.allowedUserId,c.accountKey,c.inboundId,kind,JSON.stringify(payload),runAt,now,now);
   this.audit(c.customerId,id,kind,'scheduled');return id;
  });
 }
 private audit(customer:string,id:string,kind:ActionKind,status:string):void{this.db.prepare('INSERT INTO zalo_action_audit VALUES (?,?,?,?,?,?)').run(randomUUID(),id,customer,kind,status,Date.now());}
 claim(c:TurnContext,id:string,kind:ActionKind,limits:ActionLimits):boolean{
  return this.tx(()=>{
   const row=this.db.prepare("SELECT payload FROM zalo_actions WHERE id=? AND customer_id=? AND allowed_user_id=? AND bot_account_key=? AND kind=? AND status='scheduled'").get(id,c.customerId,c.allowedUserId,c.accountKey,kind) as {payload:string}|undefined;
   if(!row)return false;
   const friend=kind==='friend'?JSON.parse(row.payload) as {uid:string;name:string}:undefined;
   if(friend&&this.db.prepare("SELECT 1 FROM bot_contacts WHERE bot_account_key=? AND uid=? AND status IN ('sending','requested','friend','unknown') LIMIT 1").get(c.accountKey,friend.uid)){
    this.db.prepare("UPDATE zalo_actions SET status='failed',payload=NULL,updated_at=? WHERE id=? AND status='scheduled'").run(Date.now(),id);this.audit(c.customerId,id,kind,'failed');return false;
   }
   this.guard(c,kind,limits);
   const changed=this.db.prepare(`UPDATE zalo_actions SET status='sending',attempted_at=?,updated_at=? WHERE id=? AND customer_id=? AND allowed_user_id=? AND bot_account_key=? AND status='scheduled' AND run_at<=?`)
    .run(Date.now(),Date.now(),id,c.customerId,c.allowedUserId,c.accountKey,Date.now()).changes;
   if(changed){this.audit(c.customerId,id,kind,'sending');if(friend)this.contact(c,friend.uid,friend.name,'sending');}return Boolean(changed);
  });
 }
 finish(c:AuthContext,id:string,kind:ActionKind,status:'sent'|'unknown'|'failed'|'missed',expected?:'scheduled'|'sending'):boolean{
  return this.tx(()=>{
   const changed=this.db.prepare(`UPDATE zalo_actions SET status=?,payload=NULL,updated_at=? WHERE id=? AND customer_id=? AND allowed_user_id=? AND bot_account_key=? AND status IN ('scheduled','sending') AND (? IS NULL OR status=?)`)
    .run(status,Date.now(),id,c.customerId,c.allowedUserId,c.accountKey,expected??null,expected??null).changes;
   if(changed)this.audit(c.customerId,id,kind,status);return Boolean(changed);
  });
 }
 contact(c:AuthContext,uid:string,name:string,status:string):void{
  this.db.prepare('INSERT INTO bot_contacts VALUES (?,?,?,?,?,?) ON CONFLICT(customer_id,bot_account_key,uid) DO UPDATE SET name=excluded.name,status=excluded.status,updated_at=excluded.updated_at')
   .run(c.customerId,c.accountKey,uid,name,status,Date.now());
 }
 contactStatus(c:AuthContext,uid:string):string|undefined{return (this.db.prepare('SELECT status FROM bot_contacts WHERE customer_id=? AND bot_account_key=? AND uid=?').get(c.customerId,c.accountKey,uid) as {status:string}|undefined)?.status;}
 remember(c:AuthContext,payload:unknown):void{this.db.prepare('INSERT OR REPLACE INTO zalo_clarifications VALUES (?,?,?,?,?)').run(c.allowedUserId,c.customerId,c.accountKey,JSON.stringify(payload),Date.now()+300000);}
 draft(c:AuthContext):unknown{
  const row=this.db.prepare('SELECT payload,expires_at AS expiresAt FROM zalo_clarifications WHERE allowed_user_id=? AND customer_id=? AND bot_account_key=?').get(c.allowedUserId,c.customerId,c.accountKey) as {payload:string;expiresAt:number}|undefined;
  if(!row)return; if(row.expiresAt<=Date.now()){this.clear(c);return;}return JSON.parse(row.payload) as unknown;
 }
 clear(c:AuthContext):void{this.db.prepare('DELETE FROM zalo_clarifications WHERE allowed_user_id=? AND customer_id=? AND bot_account_key=?').run(c.allowedUserId,c.customerId,c.accountKey);}
 alias(c:AuthContext,group:string,name:string,uid?:string):string|undefined{
  if(uid)this.db.prepare('INSERT OR REPLACE INTO member_aliases VALUES (?,?,?,?,?)').run(c.customerId,c.accountKey,group,name,uid);
  return (this.db.prepare('SELECT uid FROM member_aliases WHERE customer_id=? AND bot_account_key=? AND group_id=? AND alias=?').get(c.customerId,c.accountKey,group,name) as {uid:string}|undefined)?.uid;
 }
 list(c:AuthContext):{id:string;payload:unknown;runAt:number}[]{return (this.db.prepare("SELECT id,payload,run_at AS runAt FROM zalo_actions WHERE customer_id=? AND allowed_user_id=? AND bot_account_key=? AND kind='group' AND status='scheduled' ORDER BY run_at LIMIT 100").all(c.customerId,c.allowedUserId,c.accountKey) as {id:string;payload:string;runAt:number}[]).map(r=>({...r,payload:JSON.parse(r.payload) as unknown}));}
 cancel(c:AuthContext,id:string):boolean{return Boolean(this.db.prepare("UPDATE zalo_actions SET status='cancelled',payload=NULL,updated_at=? WHERE id=? AND customer_id=? AND allowed_user_id=? AND bot_account_key=? AND status='scheduled' AND kind='group'").run(Date.now(),id,c.customerId,c.allowedUserId,c.accountKey).changes);}
 due(account:string):Action|undefined{
  const r=this.db.prepare(`SELECT a.id,a.customer_id AS customerId,a.allowed_user_id AS allowedUserId,a.bot_account_key AS accountKey,u.zalo_uid AS senderUid,u.role AS role,a.source_message_id AS inboundId,a.kind,a.payload,a.run_at AS runAt,a.status FROM zalo_actions a JOIN allowed_zalo_users u ON u.id=a.allowed_user_id WHERE a.bot_account_key=? AND a.status='scheduled' AND a.kind='group' AND a.run_at<=? ORDER BY a.run_at LIMIT 1`).get(account,Date.now()) as {id:string;customerId:string;allowedUserId:string;accountKey:string;senderUid:string;role:'owner'|'store_manager';inboundId:string;kind:ActionKind;payload:string;runAt:number;status:string}|undefined;
  if(!r)return;return{id:r.id,kind:r.kind,payload:JSON.parse(r.payload) as unknown,runAt:r.runAt,status:r.status,context:{customerId:r.customerId,allowedUserId:r.allowedUserId,accountKey:r.accountKey,senderUid:r.senderUid,threadId:r.senderUid,role:r.role,inboundId:r.inboundId}};
 }
 recoverInTransaction():void{
  this.db.prepare(`INSERT INTO zalo_action_audit SELECT lower(hex(randomblob(16))),id,customer_id,kind,'unknown',? FROM zalo_actions WHERE status='sending'`).run(Date.now());
  this.db.prepare("UPDATE zalo_actions SET status='unknown',payload=NULL,updated_at=? WHERE status='sending'").run(Date.now());
  this.db.prepare("UPDATE bot_contacts SET status='unknown',updated_at=? WHERE status='sending'").run(Date.now());
 }
 pruneInTransaction(now:number):void{
  this.db.prepare('DELETE FROM zalo_clarifications WHERE expires_at<=?').run(now);
  this.db.prepare("DELETE FROM zalo_actions WHERE status NOT IN ('scheduled','sending') AND updated_at<?").run(now-30*86400000);
  this.db.prepare('DELETE FROM zalo_action_audit WHERE created_at<?').run(now-90*86400000);
 }
}
