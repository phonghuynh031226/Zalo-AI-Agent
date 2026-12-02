import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {afterEach,describe,expect,it} from 'vitest';
import {Store} from '../src/db/store.js';
import type {NormalizedMessage,TurnContext} from '../src/types.js';
const message=(uid:string):NormalizedMessage=>({text:'',accountKey:'default',senderUid:uid,threadId:uid,messageId:'x',threadType:'private',isSelf:false,receivedAt:Date.now()});
describe('durable automatic action ledger and group numbers',()=>{
 const stores:Store[]=[],dirs:string[]=[];
 afterEach(()=>{stores.forEach(s=>s.close());dirs.forEach(d=>rmSync(d,{recursive:true,force:true}));});
 function setup(){const dir=mkdtempSync(join(tmpdir(),'zalo-actions-v2-'));dirs.push(dir);const file=join(dir,'test.db'),store=new Store(file);stores.push(store);store.addOwner('a','A','owner-a','default');store.addOwner('b','B','owner-b','default');const c={...store.authorize(message('owner-a'))!,inboundId:'i1'} satisfies TurnContext,b={...store.authorize(message('owner-b'))!,inboundId:'i2'} satisfies TurnContext;return{store,file,c,b};}
 it('stable group numbers survive restart; same group cannot belong to another customer',()=>{
  const s=setup();expect(s.store.zaloActions.bind(s.c,'111','Bếp').number).toBe(1);expect(s.store.zaloActions.bind(s.c,'222','Kho').number).toBe(2);
  expect(s.store.zaloActions.bind(s.c,'111','Bếp mới').number).toBe(1);expect(()=>s.store.zaloActions.bind(s.b,'111','Khác')).toThrow();
  s.store.close();const reopened=new Store(s.file);stores.push(reopened);expect(reopened.zaloActions.groups(s.c).map(g=>g.number)).toEqual([1,2]);expect(reopened.zaloActions.groups(s.b)).toEqual([]);
 });
 it('concurrent customer friend requests cannot reserve the same account/UID twice',()=>{
  const s=setup(),payload={uid:'1111111111111',name:'PRIVATE_NAME'},a=s.store.zaloActions.create(s.c,'friend',payload,Date.now()),b=s.store.zaloActions.create(s.b,'friend',payload,Date.now());
  expect(s.store.zaloActions.claim(s.c,a,'friend',{customer:5,system:20})).toBe(true);expect(s.store.zaloActions.claim(s.b,b,'friend',{customer:5,system:20})).toBe(false);
  s.store.recover();expect(s.store.zaloActions.contactStatus(s.c,payload.uid)).toBe('unknown');
 });
 it('sending recovers unknown without replay; future scheduled payload survives restart',()=>{
  const s=setup(),payload={groupId:'111',number:1,text:'PRIVATE_BODY',tagAll:true,memberUids:[]};
  const sending=s.store.zaloActions.create(s.c,'group',payload,Date.now());s.store.zaloActions.claim(s.c,sending,'group',{customer:50,system:200});
  const future=s.store.zaloActions.create({...s.c,inboundId:'future'},'group',payload,Date.now()+60000);s.store.close();const reopened=new Store(s.file);stores.push(reopened);reopened.recover();
  expect(reopened.zaloActions.list(s.c).map(r=>r.id)).toEqual([future]);expect(reopened.zaloActions.due('default')).toBeUndefined();
  const db=new DatabaseSync(s.file,{readOnly:true});try{expect(db.prepare('SELECT status,payload FROM zalo_actions WHERE id=?').get(sending)).toMatchObject({status:'unknown',payload:null});expect(JSON.stringify(db.prepare('SELECT * FROM zalo_action_audit').all())).not.toMatch(/PRIVATE_BODY|1111111111111|owner-a/);}finally{db.close();}
 });
 it('expected-state finish cannot overwrite another worker that already claimed',()=>{
  const s=setup(),id=s.store.zaloActions.create(s.c,'group',{text:'x'},Date.now());expect(s.store.zaloActions.claim(s.c,id,'group',{customer:1,system:1})).toBe(true);
  expect(s.store.zaloActions.finish(s.c,id,'group','failed','scheduled')).toBe(false);expect(s.store.zaloActions.claim(s.c,id,'group',{customer:1,system:1})).toBe(false);
 });
 it('purge clears bindings, contacts, drafts, aliases and actions only for that customer',()=>{
  const s=setup();s.store.zaloActions.bind(s.c,'111','Bếp');s.store.zaloActions.bind(s.b,'222','Kho');s.store.zaloActions.remember(s.c,{source:'PRIVATE'});s.store.zaloActions.alias(s.c,'111','hung','1111111111111');s.store.zaloActions.contact(s.c,'1111111111111','An','requested');s.store.zaloActions.create(s.c,'group',{text:'PRIVATE'},Date.now()+60000);
  s.store.purgeCustomer('a');expect(s.store.zaloActions.groups(s.c)).toEqual([]);expect(s.store.zaloActions.groups(s.b)).toHaveLength(1);expect(s.store.zaloActions.draft(s.c)).toBeUndefined();
  const db=new DatabaseSync(s.file,{readOnly:true});try{for(const table of ['bot_contacts','zalo_actions','zalo_action_audit','member_aliases'])expect(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()).toMatchObject({n:0});}finally{db.close();}
 });
});
