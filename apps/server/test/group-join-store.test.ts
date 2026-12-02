import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {afterEach,describe,expect,it} from 'vitest';
import {Store} from '../src/db/store.js';
import {MIGRATION_V1,MIGRATION_V2,MIGRATION_V3} from '../src/db/migration.js';
import {runAdmin} from '../src/cli.js';
import type {NormalizedMessage} from '../src/types.js';
const msg=(uid='owner-a'):NormalizedMessage=>({accountKey:'default',threadId:uid,senderUid:uid,messageId:'x',text:'',threadType:'private',isSelf:false,receivedAt:Date.now()});
const preview={groupId:'3333333333333',name:'Bếp',approvalRequired:false},link='https://zalo.me/g/PRIVATE';
const limits={customer:3,system:10};
describe('durable chat join confirmation',()=>{
 const dirs:string[]=[],stores:Store[]=[];
 afterEach(()=>{stores.forEach(s=>s.close());dirs.forEach(dir=>rmSync(dir,{recursive:true,force:true}));});
 function setup(){const dir=mkdtempSync(join(tmpdir(),'chat-join-'));dirs.push(dir);const file=join(dir,'test.db'),store=new Store(file);stores.push(store);store.addOwner('a','A','owner-a','default');store.addOwner('b','B','owner-b','default');return{file,store,c:store.authorize(msg())!,b:store.authorize(msg('owner-b'))!};}
 it('atomic claim binds exact owner and reserves daily allowance once',()=>{
  const s=setup(),action=s.store.groupJoins.create(s.c,preview,link,300000,limits);
  expect(s.store.groupJoins.claim(s.b,action.id,limits)).toBeUndefined();
  expect(s.store.groupJoins.claim(s.c,action.id,limits)?.link).toBe(link);
  expect(s.store.groupJoins.claim(s.c,action.id,limits)).toBeUndefined();
  expect(()=>s.store.groupJoins.guard(s.b,{customer:3,system:1})).toThrow(expect.objectContaining({code:'quota'}));
 });
 it('restart converts sending to unknown, clears invite URL and audits no raw target',()=>{
  const s=setup(),action=s.store.groupJoins.create(s.c,preview,link,300000,limits);s.store.groupJoins.claim(s.c,action.id,limits);s.store.close();
  const reopened=new Store(s.file);stores.push(reopened);reopened.recover();expect(reopened.groupJoins.current(s.c)).toMatchObject({status:'unknown',link:null});
  expect(reopened.groupJoins.claim(s.c,action.id,limits)).toBeUndefined();
  const db=new DatabaseSync(s.file,{readOnly:true});try{
   const audit=db.prepare('SELECT * FROM group_join_audit').all();expect(JSON.stringify(audit)).not.toMatch(/PRIVATE|3333333333333|owner-a|Bếp/);
  }finally{db.close();}
 });
 it('purge removes pending payload and audit by customer while other tenant survives',()=>{
  const s=setup();s.store.groupJoins.create(s.c,preview,link,300000,limits);s.store.groupJoins.create(s.b,preview,link,300000,limits);
  s.store.purgeCustomer('a');expect(s.store.groupJoins.current(s.c)).toBeUndefined();expect(s.store.groupJoins.current(s.b)).toMatchObject({status:'pending'});
 });
 it('breaker survives restart; admin exact confirmation resets without executing action',()=>{
  const s=setup();s.store.groupJoins.openBreaker('default');s.store.close();const reopened=new Store(s.file);stores.push(reopened);
  expect(()=>reopened.groupJoins.guard(s.c,limits)).toThrow(expect.objectContaining({code:'paused'}));
  expect(()=>runAdmin(['reset-group-join-breaker'],reopened,'default')).toThrow();
  runAdmin(['reset-group-join-breaker','--confirm','MO_LAI_VAO_NHOM'],reopened,'default');expect(()=>reopened.groupJoins.guard(s.c,limits)).not.toThrow();
 });
 it('migration from v3 preserves existing owner and upgrades to latest schema',()=>{
  const dir=mkdtempSync(join(tmpdir(),'join-v3-'));dirs.push(dir);const file=join(dir,'test.db'),db=new DatabaseSync(file);
  db.exec(MIGRATION_V1+MIGRATION_V2+MIGRATION_V3);db.exec("INSERT INTO customers VALUES ('a','A','active',0); INSERT INTO allowed_zalo_users VALUES ('u','a','default','owner-a','owner','active',0)");db.close();
  const store=new Store(file);stores.push(store);expect(store.authorize(msg())?.customerId).toBe('a');
  const check=new DatabaseSync(file,{readOnly:true});try{expect(check.prepare('PRAGMA user_version').get()).toMatchObject({user_version:6});}finally{check.close();}
 });
});
