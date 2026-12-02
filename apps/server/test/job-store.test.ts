import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { MIGRATION_V1, MIGRATION_V2 } from '../src/db/migration.js';
import { afterEach, expect, it } from 'vitest';
import { Store } from '../src/db/store.js';
import type { TurnContext } from '../src/types.js';
const stores: Store[] = [];
afterEach(() => { for (const store of stores) store.close(); });
function setup() { const store = new Store(':memory:'); stores.push(store); store.addOwner('a','A','owner-a','test'); store.addOwner('b','B','owner-b','test'); return store; }
function turn(store: Store, id = 'm1', uid = 'owner-a'): TurnContext { const message = { accountKey:'test', messageId:id, senderUid:uid, threadId:uid, threadType:'private' as const, isSelf:false, text:'fake', receivedAt:1000 }; return store.claim(store.authorize(message)!,message)!; }
const policy = {maxPending:100, graceMs:900000};
it('creates idempotently, isolates, claims once and recovers without resend', () => { const s=setup(), c=turn(s); const j=s.jobs.createReminder(c,'Mua gạo',2000,policy,1000); expect(s.jobs.createReminder(c,'Mua gạo',2000,policy,1000).id).toBe(j.id); expect(s.jobs.listReminders(turn(s,'m2','owner-b'))).toEqual([]); expect(s.jobs.claim(2000,1000)?.id).toBe(j.id); expect(s.jobs.claim(2000,1000)).toBeUndefined(); expect(s.jobs.recover(2001)).toBe(1); expect(s.jobs.get(j.id)?.status).toBe('unknown'); expect(s.jobs.claim(2002,1000)).toBeUndefined(); });
it('validates privacy, deadlines, cap and binding',()=>{ const s=setup(), c=turn(s); expect(()=>s.jobs.createReminder(c,'OTP 123456',2000,policy,1000)).toThrow(); expect(()=>s.jobs.createReminder(c,'fake',1000,policy,1000)).toThrow(); s.jobs.createReminder(c,'fake',2000,{...policy,maxPending:1},1000); expect(()=>s.jobs.createReminder(turn(s,'m2'),'next',2000,{...policy,maxPending:1},1000)).toThrow(); s.blockCustomer('a'); expect(()=>s.jobs.listReminders(c)).toThrow(); });
it('enforces leases, retry cap and one missed notice',()=>{const s=setup(),c=turn(s); const j=s.jobs.createReminder(c,'fake',2000,policy,1000); for(let n=0;n<3;n++){const a=s.jobs.claim(2000+n*10,1000)!; expect(s.jobs.finish(a.id,'wrong',{status:'confirmed',remoteMessageId:'fake'},2000,{maxAttempts:3,retryDelayMs:10})).toBeUndefined(); expect(s.jobs.finish(a.id,a.leaseToken!,{status:'rejected',code:'fake'},2000+n*10,{maxAttempts:3,retryDelayMs:10})).toBe(n===2?'failed':'scheduled');} expect(s.jobs.get(j.id)?.status).toBe('failed'); const late=s.jobs.createReminder(turn(s,'late'),'fake',3000,{...policy,graceMs:10},1000); s.jobs.sweep(3011); s.jobs.sweep(3012); expect(s.jobs.get(late.id)?.status).toBe('missed'); expect(s.jobs.claim(3012,1000)?.kind).toBe('reminder_missed_notice'); expect(s.jobs.claim(3012,1000)).toBeUndefined();});

it('digest snapshot confirms only included notes; deletes are live; unknown never repeats', async()=>{ const s=setup(); const c=turn(s); const note=s.saveNote(c,'Ghi chú thử nghiệm',false); // fake system clock anchors the local note snapshot
 const options={accountKey:'test',now:Date.now()+86400000,reportTime:'00:00',catchupUntil:'23:59'};
 // Select a future local day whose report cutoff is after note creation.
 options.now=Math.floor((Date.now()+25200000)/86400000)*86400000-25200000+86400000+3600000;
 expect(s.jobs.enqueueMorning(options)).toBe(1);expect(s.jobs.enqueueMorning(options)).toBe(0);const digest=s.jobs.claim(options.now,120000)!;expect(digest.kind).toBe('notes_digest');expect(s.jobs.deliveryText(digest)).toContain(note.content);s.jobs.finish(digest.id,digest.leaseToken!,{status:'unknown',code:'fake'},options.now,{maxAttempts:3,retryDelayMs:1000});expect(s.jobs.enqueueMorning({...options,now:options.now+86400000})).toBe(0);
 const other=s.saveNote(turn(s,'new'),'Ghi chú mới',false);expect(s.jobs.enqueueMorning({...options,now:options.now+2*86400000})).toBe(1);const second=s.jobs.claim(options.now+2*86400000,120000)!;s.deleteNoteAsOwner(c,other.id);expect(s.jobs.deliveryText(second)).toBeNull(); });
it('confirmed digest keeps reminding unfinished notes next day until marked done',()=>{const s=setup();s.saveNote(turn(s),'fake note',false);const now=Math.floor((Date.now()+25200000)/86400000)*86400000-25200000+86400000+3600000;const opts={accountKey:'test',now,reportTime:'00:00',catchupUntil:'23:59'};expect(s.jobs.enqueueMorning(opts)).toBe(1);const d=s.jobs.claim(now,120000)!;s.jobs.finish(d.id,d.leaseToken!,{status:'confirmed',remoteMessageId:'fake'},now,{maxAttempts:3,retryDelayMs:1000});expect(s.jobs.enqueueMorning({...opts,now:now+86400000})).toBe(1);expect(s.completeNoteByNumber(turn(s,'done'),1)?.content).toBe('fake note');expect(s.jobs.enqueueMorning({...opts,now:now+2*86400000})).toBe(0);expect(s.jobs.enqueueStartup({accountKey:'test',now,bootId:'fake1',cooldownMs:1800000})).toBe(2);const boot=s.jobs.claim(now,120000)!;s.jobs.finish(boot.id,boot.leaseToken!,{status:'unknown',code:'fake'},now,{maxAttempts:3,retryDelayMs:1000});expect(s.jobs.enqueueStartup({accountKey:'test',now:now+1,bootId:'fake2',cooldownMs:1800000})).toBe(0);s.purgeCustomer('a');expect(s.jobs.get(d.id)).toBeUndefined();s.prune(20,now+40*86400000);});
it('migrates V2 notes without loss and persists cooldown across reopening',()=>{const dir=mkdtempSync(join(tmpdir(),'zalo-jobs-'));const path=join(dir,'fake.sqlite');try{const db=new DatabaseSync(path);db.exec(MIGRATION_V1+MIGRATION_V2);db.prepare("INSERT INTO customers VALUES ('fake','Fake','active',1)").run();db.prepare("INSERT INTO allowed_zalo_users VALUES ('binding','fake','test','fake-owner','owner','active',1)").run();db.prepare("INSERT INTO conversation_messages (id,customer_id,allowed_user_id,bot_account_key,thread_id,zalo_message_id,role,content,state,context_eligible,created_at,updated_at) VALUES ('source','fake','binding','test','fake-owner','m','user','fake','completed',1,1,1)").run();db.prepare("INSERT INTO notes VALUES ('note','fake','source','fake note','hash',0,1)").run();db.close();const a=new Store(path);const auth=a.authorize({accountKey:'test',senderUid:'fake-owner',threadId:'fake-owner',messageId:'m',text:'fake',receivedAt:1,isSelf:false,threadType:'private'})!;expect(a.getNote(auth,'note')?.content).toBe('fake note');expect(a.jobs.enqueueStartup({accountKey:'test',now:1000,bootId:'one',cooldownMs:10000})).toBe(1);a.close();const b=new Store(path);expect(b.jobs.enqueueStartup({accountKey:'test',now:1001,bootId:'two',cooldownMs:10000})).toBe(0);const job=b.jobs.claim(1001,1000)!;expect(job.kind).toBe('startup_notice');b.close();const c=new Store(path);expect(c.jobs.recover(1002)).toBe(1);expect(c.jobs.get(job.id)?.status).toBe('unknown');c.close();}finally{rmSync(dir,{recursive:true,force:true});}});
it('expired lease becomes unknown and stale worker cannot finish; revocation cancels scheduled',()=>{const s=setup(),c=turn(s);const j=s.jobs.createReminder(c,'fake',2000,policy,1000);const claim=s.jobs.claim(2000,100)!;expect(s.jobs.heartbeat(j.id,claim.leaseToken!,2050,100)).toBe(true);expect(s.jobs.canSend(j.id,claim.leaseToken!,2149)).toBe(true);expect(s.jobs.canSend(j.id,claim.leaseToken!,2150)).toBe(false);s.jobs.sweep(2150);expect(s.jobs.get(j.id)?.status).toBe('unknown');expect(s.jobs.finish(j.id,claim.leaseToken!,{status:'confirmed',remoteMessageId:'fake'},2151,{maxAttempts:3,retryDelayMs:100})).toBeUndefined();const next=s.jobs.createReminder(turn(s,'next'),'fake',4000,policy,1000);s.blockUser('test','owner-a');s.jobs.sweep(3000);expect(s.jobs.get(next.id)?.status).toBe('cancelled');});
it('bounded digest reports only displayed notes, leaving omitted notes for tomorrow',()=>{const s=setup();s.saveNote(turn(s,'note1'),'a'.repeat(1900),false);s.saveNote(turn(s,'note2'),'b'.repeat(1900),false);const now=Math.floor((Date.now()+25200000)/86400000)*86400000-25200000+86400000+3600000;const opts={accountKey:'test',now,reportTime:'00:00',catchupUntil:'23:59'};s.jobs.enqueueMorning(opts);const j=s.jobs.claim(now,120000)!;const text=s.jobs.deliveryText(j)!;expect([...text].length).toBeLessThanOrEqual(3000);expect(text).toContain('Còn 1 ghi chú');s.jobs.finish(j.id,j.leaseToken!,{status:'confirmed',remoteMessageId:'fake'},now,{maxAttempts:3,retryDelayMs:100});expect(s.jobs.enqueueMorning({...opts,now:now+86400000})).toBe(1);const next=s.jobs.claim(now+86400000,120000)!;expect([...s.jobs.deliveryText(next)!].length).toBeLessThanOrEqual(3000);expect(s.jobs.deliveryText(next)).toContain('Còn 1 ghi chú');});
it('waits until deadline actually passes and late rejection takes precedence over attempt cap',()=>{
 const s=setup(), c=turn(s); const j=s.jobs.createReminder(c,'fake',2000,{...policy,graceMs:100},1000);
 const first=s.jobs.claim(2000,1000)!;
 expect(s.jobs.finish(j.id,first.leaseToken!,{status:'rejected',code:'fake'},2050,{maxAttempts:3,retryDelayMs:100})).toBe('scheduled');
 expect(s.jobs.sweep(2100)).toEqual([]);expect(s.jobs.get(j.id)?.status).toBe('scheduled');expect(s.jobs.claim(2100,1000)).toBeUndefined();
 expect(s.jobs.sweep(2101)).toEqual([{id:j.id,status:'missed',runAt:2000}]);const notice=s.jobs.claim(2101,1000)!;expect(notice.kind).toBe('reminder_missed_notice');
 s.jobs.finish(notice.id,notice.leaseToken!,{status:'confirmed',remoteMessageId:'fake'},2101,{maxAttempts:3,retryDelayMs:100});
 const late=s.jobs.createReminder(turn(s,'late-rejection'),'fake',3000,{...policy,graceMs:100},1000);
 const claimed=s.jobs.claim(3000,1000)!;
 expect(s.jobs.finish(late.id,claimed.leaseToken!,{status:'rejected',code:'fake'},3101,{maxAttempts:1,retryDelayMs:100})).toBe('missed');
 expect(s.jobs.claim(3101,1000)?.kind).toBe('reminder_missed_notice');
});
it('account-scoped claim, sweep and recover leave other account jobs alone',()=>{
 const s=setup();s.addOwner('other','Other','other-owner','other-account');
 const incoming={accountKey:'other-account',senderUid:'other-owner',threadId:'other-owner',messageId:'other',receivedAt:1000,text:'fake',isSelf:false,threadType:'private' as const};
 const c=s.claim(s.authorize(incoming)!,incoming)!;const other=s.jobs.createReminder(c,'fake',2000,policy,1000);
 expect(s.jobs.claim(2000,1000,'test')).toBeUndefined();expect(s.jobs.get(other.id)?.status).toBe('scheduled');
 s.blockCustomer('other');expect(s.jobs.sweep(2000,'test')).toEqual([]);expect(s.jobs.get(other.id)?.status).toBe('scheduled');
 expect(s.jobs.sweep(2000,'other-account')[0]?.status).toBe('cancelled');
 const own=s.jobs.createReminder(turn(s),'fake',2000,policy,1000);const sending=s.jobs.claim(2000,1000,'test')!;
 expect(s.jobs.recover(2001,'other-account')).toBe(0);expect(s.jobs.get(own.id)?.status).toBe('sending');expect(s.jobs.recover(2001,'test')).toBe(1);expect(s.jobs.get(sending.id)?.status).toBe('unknown');
});
it('cancellation is customer isolated and cannot cancel a sending reminder',()=>{const s=setup(),c=turn(s),other=turn(s,'other','owner-b');const j=s.jobs.createReminder(c,'fake',2000,policy,1000);expect(s.jobs.cancelReminder(other,j.id)).toBe(false);expect(s.jobs.get(j.id)?.status).toBe('scheduled');const sending=s.jobs.claim(2000,1000)!;expect(s.jobs.cancelReminder(c,sending.id)).toBe(false);const waiting=s.jobs.createReminder(turn(s,'waiting'),'fake',3000,policy,1000);expect(s.jobs.cancelReminder(c,waiting.id)).toBe(true);expect(s.jobs.cancelReminder(c,waiting.id)).toBe(false);});
it('separate SQLite connections cannot claim the same job twice',()=>{
 const dir=mkdtempSync(join(tmpdir(),'zalo-job-claim-'));const file=join(dir,'fake.sqlite');
 let a:Store|undefined,b:Store|undefined;
 try {
  a=new Store(file);a.addOwner('test','Test','fake-owner','test');
  const message={accountKey:'test',messageId:'test-inbound',senderUid:'fake-owner',threadId:'fake-owner',threadType:'private' as const,isSelf:false,text:'fake',receivedAt:1000};
  const context=a.claim(a.authorize(message)!,message)!;
  const job=a.jobs.createReminder(context,'Uống nước',2000,policy,1000);
  b=new Store(file);
  expect(a.jobs.claim(2000,1000,'test')?.id).toBe(job.id);
  expect(b.jobs.claim(2000,1000,'test')).toBeUndefined();
  expect(b.jobs.get(job.id)?.status).toBe('sending');
 }finally{b?.close();a?.close();rmSync(dir,{recursive:true,force:true});}
});
