import {afterEach,describe,expect,it,vi} from 'vitest';
import {mkdtempSync,rmSync,existsSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import type {API} from 'zca-js';
import {ownerProtection} from '../src/poc/owner-protection.js';
import {executeStep} from '../src/poc/steps.js';
import {OperationGate,PocError} from '../src/poc/safety.js';
function ioWith(...answers:string[]){const output:unknown[]=[];return{output,ask:vi.fn(async(_prompt:string)=>answers.shift()??''),emit:(event:string,fields={})=>{output.push({event,...fields});}};}
const signal=()=>new AbortController().signal;
const gate=()=>new OperationGate(signal(),async()=>undefined,1);
const uid='1234567890123';
describe('PoC unfriend owner protection and single action',()=>{
 const dirs:string[]=[];
 afterEach(()=>{dirs.forEach(dir=>rmSync(dir,{recursive:true,force:true}));dirs.length=0;});
 function fixture(){const dir=mkdtempSync(join(tmpdir(),'poc-unfriend-'));dirs.push(dir);const path=join(dir,'bot.db');const db=new DatabaseSync(path);db.exec('CREATE TABLE allowed_zalo_users (zalo_uid TEXT,role TEXT,status TEXT,bot_account_key TEXT)');return{dir,path,db};}
 it('read-only guard blocks owners on any account, including historical owners',()=>{
  const s=fixture();s.db.prepare('INSERT INTO allowed_zalo_users VALUES (?,?,?,?)').run(uid,'owner','blocked','other-bot');s.db.prepare('INSERT INTO allowed_zalo_users VALUES (?,?,?,?)').run('8888888888888','employee','active','third-bot');s.db.close();
  const check=ownerProtection(s.dir);expect(check.check(uid)).toEqual({available:true,protected:true});expect(check.check('8888888888888')).toEqual({available:true,protected:true});expect(check.check('9999999999999')).toEqual({available:true,protected:false});
  const db=new DatabaseSync(s.path,{readOnly:true});expect(db.prepare('SELECT count(*) AS n FROM allowed_zalo_users').get()).toMatchObject({n:2});db.close();
 });
 it('missing DB is explicit and not created; existing unreadable/corrupt DB fails closed',()=>{
  const dir=mkdtempSync(join(tmpdir(),'poc-missing-db-'));dirs.push(dir);expect(ownerProtection(dir).check(uid)).toEqual({available:false,protected:false});expect(existsSync(join(dir,'bot.db'))).toBe(false);
  writeFileSync(join(dir,'bot.db'),'fake-invalid-database');expect(()=>ownerProtection(dir).check(uid)).toThrow(expect.objectContaining({code:'owner_check_failed'}));
 });
 it('requires the protected-owner phrase instead of ordinary XOA',async()=>{
  const removeFriend=vi.fn(),io=ioWith(uid,'XOA');
  await expect(executeStep('unfriend',{removeFriend} as unknown as API,io,gate(),signal(),{ownerProtection:{check:()=>({available:true,protected:true})}})).rejects.toMatchObject({code:'cancelled'});
  expect(removeFriend).not.toHaveBeenCalled();expect(io.ask).toHaveBeenCalledTimes(2);expect(JSON.stringify(io.output)).not.toContain(uid);
 });
 it.each(['GUI','xoa chu','XOA CHU ',' XOA CHU','XOA CHU\n',''])('rejects non-exact owner confirmation %j',async(answer)=>{
  const removeFriend=vi.fn(),io=ioWith(uid,answer);
  await expect(executeStep('unfriend',{removeFriend} as unknown as API,io,gate(),signal(),{ownerProtection:{check:()=>({available:true,protected:true})}})).rejects.toMatchObject({code:'cancelled'});
  expect(removeFriend).not.toHaveBeenCalled();
 });
 it.each([['owner','blocked'],['employee','active']])('PoC exception removes %s/%s once and leaves DB bytes unchanged',async(role,status)=>{
  const s=fixture();s.db.prepare('INSERT INTO allowed_zalo_users VALUES (?,?,?,?)').run(uid,role,status,'other-bot');s.db.close();
  const before=readFileSync(s.path),removeFriend=vi.fn().mockResolvedValue(''),io=ioWith(uid,'XOA CHU','co');
  await executeStep('unfriend',{removeFriend} as unknown as API,io,gate(),signal(),{ownerProtection:ownerProtection(s.dir)});
  expect(removeFriend).toHaveBeenCalledExactlyOnceWith(uid);expect(readFileSync(s.path)).toEqual(before);
  const warning=io.output.find(row=>(row as {event?:string}).event==='unfriend_owner_warning');
  expect(warning).toMatchObject({stage:'unfriend',message:expect.stringContaining('không còn nhắn riêng được')});
  expect(warning).toMatchObject({message:expect.stringContaining('kết bạn lại')});
  expect(io.ask.mock.calls[1]?.[0]).toContain('XOA CHU');expect(JSON.stringify(io.output)).not.toContain(uid);
 });
 it('requires XOA, rechecks DB then removes exactly the stdin UID once',async()=>{
  const removeFriend=vi.fn().mockResolvedValue(''),check=vi.fn(()=>({available:true,protected:false})),io=ioWith(uid,'XOA','co');
  await executeStep('unfriend',{removeFriend} as unknown as API,io,gate(),signal(),{ownerProtection:{check}});
  expect(check).toHaveBeenCalledTimes(2);expect(removeFriend).toHaveBeenCalledExactlyOnceWith(uid);expect(JSON.stringify(io.output)).not.toContain(uid);
 });
 it('cancellation and newly protected binding prevent side effect',async()=>{
  const removeFriend=vi.fn();
  await expect(executeStep('unfriend',{removeFriend} as unknown as API,ioWith(uid,'GUI'),gate(),signal(),{ownerProtection:{check:()=>({available:true,protected:false})}})).rejects.toMatchObject({code:'cancelled'});
  const check=vi.fn().mockReturnValueOnce({available:true,protected:false}).mockReturnValueOnce({available:true,protected:true});
  await expect(executeStep('unfriend',{removeFriend} as unknown as API,ioWith(uid,'XOA'),gate(),signal(),{ownerProtection:{check}})).rejects.toMatchObject({code:'cancelled'});expect(removeFriend).not.toHaveBeenCalled();
 });
 it('newly protected binding requires a fresh XOA CHU after ordinary confirmation',async()=>{
  const removeFriend=vi.fn().mockResolvedValue(''),io=ioWith(uid,'XOA','XOA CHU','co');
  const check=vi.fn().mockReturnValueOnce({available:true,protected:false}).mockReturnValueOnce({available:true,protected:true});
  await executeStep('unfriend',{removeFriend} as unknown as API,io,gate(),signal(),{ownerProtection:{check}});
  expect(removeFriend).toHaveBeenCalledExactlyOnceWith(uid);expect(check).toHaveBeenCalledTimes(2);
  expect(io.ask).toHaveBeenCalledTimes(4);
 });
 it('protected exception still fails closed on final DB error and never retries SDK failure',async()=>{
  const removeFriend=vi.fn().mockRejectedValue(new Error('PRIVATE_COOKIE_'+uid));
  const check=vi.fn().mockReturnValueOnce({available:true,protected:true}).mockImplementationOnce(()=>{throw new PocError('owner_check_failed');});
  await expect(executeStep('unfriend',{removeFriend} as unknown as API,ioWith(uid,'XOA CHU'),gate(),signal(),{ownerProtection:{check}})).rejects.toMatchObject({code:'owner_check_failed'});
  expect(removeFriend).not.toHaveBeenCalled();
  const io=ioWith(uid,'XOA CHU');
  const error=await executeStep('unfriend',{removeFriend} as unknown as API,io,gate(),signal(),{ownerProtection:{check:()=>({available:true,protected:true})}}).catch((e:unknown)=>e);
  expect(removeFriend).toHaveBeenCalledTimes(1);expect(JSON.stringify(error)+JSON.stringify(io.output)).not.toMatch(/PRIVATE|1234567890123/);
 });
 it('SDK error never retries, never logs UID/raw exception',async()=>{
  const removeFriend=vi.fn().mockRejectedValue(new Error('PRIVATE_COOKIE_'+uid)),io=ioWith(uid,'XOA');
  const error=await executeStep('unfriend',{removeFriend} as unknown as API,io,gate(),signal(),{ownerProtection:{check:()=>({available:true,protected:false})}}).catch((e:unknown)=>e);
  expect(error).toMatchObject({code:'sdk_error'});expect(removeFriend).toHaveBeenCalledTimes(1);expect(JSON.stringify(error)+JSON.stringify(io.output)).not.toMatch(/PRIVATE_COOKIE|1234567890123/);
 });
});
