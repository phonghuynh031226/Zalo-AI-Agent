import {randomUUID} from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
import type {AuthContext,GroupJoinOutcome} from '../types.js';

export type JoinAction={id:string;groupId:string;link:string|null;name:string;expiresAt:number;status:string};
export type JoinLimits={customer:number;system:number};
export class JoinGuardError extends Error {
 constructor(readonly code:'quota'|'paused'|'pending'){super(code);}
}
export class GroupJoinStore {
 constructor(private readonly db:DatabaseSync,private readonly transaction:<T>(fn:()=>T)=>T,private readonly active:(c:AuthContext)=>boolean){}
 current(c:AuthContext):JoinAction|undefined{
  return this.db.prepare(`SELECT id,group_id AS groupId,link,name,expires_at AS expiresAt,status FROM group_join_actions
   WHERE customer_id=? AND allowed_user_id=? AND bot_account_key=? ORDER BY rowid DESC LIMIT 1`).get(c.customerId,c.allowedUserId,c.accountKey) as JoinAction|undefined;
 }
 uncertain(c:AuthContext,groupId:string):boolean{
  return Boolean(this.db.prepare("SELECT 1 FROM group_join_actions WHERE bot_account_key=? AND group_id=? AND status IN ('sending','unknown','approval_required') LIMIT 1")
   .get(c.accountKey,groupId));
 }
 approvalPending(account:string,groupId:string):boolean{
  return Boolean(this.db.prepare("SELECT 1 FROM group_join_actions WHERE bot_account_key=? AND group_id=? AND status='approval_required' LIMIT 1")
   .get(account,groupId));
 }
 verifiedMember(account:string,groupId:string):void{
  this.transaction(()=>{
   this.db.prepare(`INSERT INTO group_join_audit SELECT lower(hex(randomblob(16))),id,customer_id,bot_account_key,'***'||substr(group_id,-3),'joined',?
    FROM group_join_actions WHERE bot_account_key=? AND group_id=? AND status IN ('unknown','approval_required')`).run(Date.now(),account,groupId);
   this.db.prepare("UPDATE group_join_actions SET status='joined',link=NULL,updated_at=? WHERE bot_account_key=? AND group_id=? AND status IN ('unknown','approval_required')").run(Date.now(),account,groupId);
  });
 }
 guard(c:AuthContext,limits:JoinLimits,now=Date.now()):void{
  if(!this.active(c))throw new Error('unauthorized');
  if(this.isPaused(c.accountKey))throw new JoinGuardError('paused');
  const day=Math.floor((now+7*3600000)/86400000)*86400000-7*3600000;
  const count=this.db.prepare(`SELECT count(*) AS system,sum(CASE WHEN customer_id=? THEN 1 ELSE 0 END) AS customer
   FROM group_join_audit WHERE status='sending' AND created_at>=?`).get(c.customerId,day) as {system:number;customer:number|null};
  if(count.system>=limits.system || (count.customer??0)>=limits.customer)throw new JoinGuardError('quota');
 }
 private audit(c:AuthContext,action:JoinAction,status:string,now:number):void{
  this.db.prepare('INSERT INTO group_join_audit VALUES (?,?,?,?,?,?,?)').run(randomUUID(),action.id,c.customerId,c.accountKey,'***'+action.groupId.slice(-3),status,now);
 }
 create(c:AuthContext,preview:{groupId:string;name:string;approvalRequired:boolean},link:string,ttl:number,limits:JoinLimits):JoinAction{
  return this.transaction(()=>{
   const now=Date.now();this.guard(c,limits,now);const current=this.current(c);
   if(current?.status==='pending'){
    if(current.expiresAt>now)throw new JoinGuardError('pending');
    this.finishInTransaction(c,current,'expired',now);
   }
   const action={id:randomUUID(),groupId:preview.groupId,link,name:preview.name,status:'pending',expiresAt:now+ttl};
   this.db.prepare(`INSERT INTO group_join_actions VALUES (?,?,?,?,?,?,?,?, 'pending',?,?,?)`)
    .run(action.id,c.customerId,c.allowedUserId,c.accountKey,action.groupId,link,action.name,preview.approvalRequired?1:0,action.expiresAt,now,now);
   this.audit(c,action,'pending',now);return action;
  });
 }
 claim(c:AuthContext,id:string,limits:JoinLimits):JoinAction|undefined{
  return this.transaction(()=>{
   const action=this.current(c),now=Date.now();
   if(!action||action.id!==id||action.status!=='pending')return;
   if(action.expiresAt<=now){this.finishInTransaction(c,action,'expired',now);return;}
   this.guard(c,limits,now);
   if(this.uncertain(c,action.groupId)){this.finishInTransaction(c,action,'rejected',now);return;}
   this.db.prepare("UPDATE group_join_actions SET status='sending',updated_at=? WHERE id=? AND status='pending'").run(now,id);
   this.audit(c,action,'sending',now);return action;
  });
 }
 private finishInTransaction(c:AuthContext,action:JoinAction,status:string,now:number):void{
  this.db.prepare('UPDATE group_join_actions SET status=?,link=NULL,updated_at=? WHERE id=? AND customer_id=? AND allowed_user_id=? AND bot_account_key=?')
   .run(status,now,action.id,c.customerId,c.allowedUserId,c.accountKey);
  this.audit(c,action,status,now);
 }
 finish(c:AuthContext,action:JoinAction,status:GroupJoinOutcome['status']|'cancelled'|'expired'):void{
  this.transaction(()=>{
   this.finishInTransaction(c,action,status,Date.now());
   if(status==='restricted')this.openBreaker(c.accountKey);
  });
 }
 openBreaker(accountKey:string):void{this.db.prepare('INSERT OR IGNORE INTO group_join_breakers VALUES (?,?)').run(accountKey,Date.now());}
 isPaused(accountKey:string):boolean{return Boolean(this.db.prepare('SELECT 1 FROM group_join_breakers WHERE bot_account_key=?').get(accountKey));}
 resetBreaker(accountKey:string):void{this.db.prepare('DELETE FROM group_join_breakers WHERE bot_account_key=?').run(accountKey);}
 recoverInTransaction():void{
  // No external retry after crash. Audit remains metadata only.
  this.db.prepare(`INSERT INTO group_join_audit SELECT lower(hex(randomblob(16))),id,customer_id,bot_account_key,'***'||substr(group_id,-3),'unknown',?
   FROM group_join_actions WHERE status='sending'`).run(Date.now());
  this.db.prepare("UPDATE group_join_actions SET status='unknown',link=NULL,updated_at=? WHERE status='sending'").run(Date.now());
 }
 pruneInTransaction(now:number):void{
  this.db.prepare("UPDATE group_join_actions SET status='expired',link=NULL,updated_at=? WHERE status='pending' AND expires_at<=?").run(now,now);
  this.db.prepare("DELETE FROM group_join_actions WHERE status<>'pending' AND status<>'sending' AND updated_at<?").run(now-30*86400000);
  this.db.prepare('DELETE FROM group_join_audit WHERE created_at<?').run(now-90*86400000);
 }
}
