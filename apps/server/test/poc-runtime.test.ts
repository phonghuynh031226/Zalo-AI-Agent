import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { API } from 'zca-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPocFetch, runPoc } from '../src/poc/runtime.js';
import { observeSession } from '../src/poc/observe.js';
import { PocError, safeError } from '../src/poc/safety.js';

describe('PoC session, stop and exclusive lock',()=>{
  const dirs:string[]=[];
  afterEach(()=>{dirs.forEach(dir=>rmSync(dir,{recursive:true,force:true}));dirs.length=0;vi.useRealTimers();vi.restoreAllMocks();});
  function setup(){
    const directory=mkdtempSync(join(tmpdir(),'zalo-poc-test-'));dirs.push(directory);
    const listener=Object.assign(new EventEmitter(),{start:vi.fn(),stop:vi.fn()});
    const acceptFriendRequest=vi.fn().mockResolvedValue('');
    const api={listener,acceptFriendRequest} as unknown as API;
    const login=vi.fn().mockResolvedValue(api),loginQR=vi.fn();
    const factory=vi.fn(()=>({login,loginQR}));
    const session={load:vi.fn().mockResolvedValue({cookie:[],imei:'fake-test',userAgent:'fake-test'}),save:vi.fn(),showQr:vi.fn(),clearQr:vi.fn()};
    const output:unknown[]=[];
    const inputs=['1234567890123','GUI'];
    const io={ask:vi.fn(async()=>inputs.shift() ?? ''),emit:(event:string,fields={})=>output.push({event,...fields})};
    return{directory,listener,api,login,loginQR,factory,session,io,output,acceptFriendRequest};
  }
  it.each(['friend-request','friend-lookup'])('login TypeError in %s precedes phone prompt and retains login stage',async(step)=>{
    const s=setup(),raw=new TypeError('PRIVATE_COOKIE_PHONE');
    raw.stack='TypeError: PRIVATE_COOKIE_PHONE\n    at Zalo.loginCookie (C:/Users/PRIVATE/node_modules/zca-js/dist/zalo.js:88:12)';
    s.login.mockRejectedValue(raw);
    const error=await runPoc({directory:s.directory,step,io:s.io},s).catch((e:unknown)=>e);
    expect(safeError(error)).toMatchObject({stage:'login',sdkClass:'TypeError',stackFunction:'Zalo.loginCookie',stackFile:'zca-js/dist/zalo.js',stackLine:88});
    expect(s.io.ask).not.toHaveBeenCalled();expect(s.output).toEqual([{event:'login_started'}]);
    expect(s.login).toHaveBeenCalledTimes(1);expect(JSON.stringify(safeError(error))).not.toMatch(/PRIVATE|Users/);
  });
  it('friend-request distinguishes lookup from send failure after restored login',async()=>{
    const s=setup(),findUser=vi.fn().mockResolvedValue({uid:'1234567890123',display_name:'An'}),sendFriendRequest=vi.fn().mockRejectedValue(new TypeError('PRIVATE'));
    Object.assign(s.api,{findUser,sendFriendRequest});s.io.ask.mockResolvedValueOnce('0900000000').mockResolvedValueOnce('GUI');
    const error=await runPoc({directory:s.directory,step:'friend-request',io:s.io},{...s,pause:async()=>undefined}).catch((e:unknown)=>e);
    expect(safeError(error)).toMatchObject({stage:'send_friend_request',sdkClass:'TypeError'});
    expect(s.output).toContainEqual(expect.objectContaining({event:'login_restored'}));
    expect(sendFriendRequest).toHaveBeenCalledExactlyOnceWith('PoC Zalo: loi moi tu tai khoan bot thu nghiem.','1234567890123');
  });
  it('reproduces reported sdk_error TypeError before restored login through fetch guard; another run has a fresh guard',async()=>{
    const s=setup(),raw=new TypeError('fetch failed PRIVATE_URL',{cause:{code:'ENOTFOUND',hostname:'PRIVATE_HOST'}});
    raw.stack='TypeError: PRIVATE\n    at fetch (node:internal/deps/undici/undici:15000:13)';
    const fetcher=vi.spyOn(globalThis,'fetch').mockRejectedValueOnce(raw).mockResolvedValueOnce(new Response('mock'));
    const factory=vi.fn((options:{polyfill?:typeof fetch})=>({login:vi.fn(async()=>{await options.polyfill!('https://test.invalid');return s.api;})}));
    const sendFriendRequest=vi.fn(),findUser=vi.fn().mockResolvedValue({uid:'1234567890123'});Object.assign(s.api,{findUser,sendFriendRequest});
    const error=await runPoc({directory:s.directory,step:'friend-request',io:s.io},{...s,factory}).catch((e:unknown)=>e);
    expect(safeError(error)).toMatchObject({code:'sdk_error',stage:'login_http',sdkClass:'TypeError',transportCode:'ENOTFOUND',stackFunction:'fetch'});
    expect(s.io.ask).not.toHaveBeenCalled();expect(findUser).not.toHaveBeenCalled();expect(sendFriendRequest).not.toHaveBeenCalled();
    expect(JSON.stringify(safeError(error))).not.toMatch(/PRIVATE|test.invalid/);
    s.io.ask.mockResolvedValueOnce('0900000000').mockResolvedValueOnce('co');
    await runPoc({directory:s.directory,step:'friend-lookup',io:s.io},{...s,factory});
    expect(fetcher).toHaveBeenCalledTimes(2);expect(findUser).toHaveBeenCalledTimes(1);
  });
  it.each(['friend-request','friend-lookup'])('lookup failure in %s has lookup stage and no invitation',async(step)=>{
    const s=setup(),findUser=vi.fn().mockRejectedValue(new TypeError('PRIVATE')),sendFriendRequest=vi.fn();
    Object.assign(s.api,{findUser,sendFriendRequest});s.io.ask.mockResolvedValue('0900000000');
    const error=await runPoc({directory:s.directory,step,io:s.io},s).catch((e:unknown)=>e);
    expect(safeError(error)).toMatchObject({stage:'lookup',sdkClass:'TypeError'});expect(sendFriendRequest).not.toHaveBeenCalled();
  });
  it('missing invitation method is api_not_found after restored login, not an SDK TypeError',async()=>{
    const s=setup();Object.assign(s.api,{findUser:vi.fn()});
    const error=await runPoc({directory:s.directory,step:'friend-request',io:s.io},s).catch((e:unknown)=>e);
    expect(safeError(error)).toMatchObject({stage:'lookup',code:'api_not_found',sdkClass:'PocError'});
    expect(s.output).toContainEqual(expect.objectContaining({event:'login_restored'}));expect(s.io.ask).not.toHaveBeenCalled();
  });
  it('SDK construction errors have create_client stage',async()=>{
    const s=setup();s.factory.mockImplementation(()=>{throw new TypeError('PRIVATE');});
    const error=await runPoc({directory:s.directory,step:'friend-request',io:s.io},s).catch((e:unknown)=>e);
    expect(safeError(error)).toMatchObject({stage:'create_client',sdkClass:'TypeError'});expect(s.login).not.toHaveBeenCalled();
  });
  it('group read TypeError has load_group stage',async()=>{
    const s=setup();Object.assign(s.api,{getAllGroups:vi.fn().mockRejectedValue(new TypeError('PRIVATE')),getGroupInfo:vi.fn()});
    const error=await runPoc({directory:s.directory,step:'list-groups',io:s.io},s).catch((e:unknown)=>e);
    expect(safeError(error)).toMatchObject({stage:'load_group',sdkClass:'TypeError'});
  });
  it('cleanup error does not replace a failed send diagnostic',async()=>{
    const s=setup();s.listener.stop.mockImplementation(()=>{throw new TypeError('PRIVATE_CLEANUP');});
    s.acceptFriendRequest.mockRejectedValue(new Error('PRIVATE_SEND'));
    const error=await runPoc({directory:s.directory,step:'friend-accept',io:s.io},s).catch((e:unknown)=>e);
    expect(safeError(error)).toMatchObject({stage:'accept_friend_request',sdkClass:'Error'});
    expect(s.output).toContainEqual(expect.objectContaining({event:'cleanup_failed',stage:'cleanup',sdkClass:'TypeError'}));
    expect(readdirSync(s.directory)).toEqual([]);expect(JSON.stringify(s.output)).not.toContain('PRIVATE');
  });
  it('observation reports even a single cleanup failure instead of silently succeeding',async()=>{
    const s=setup();s.listener.start.mockImplementation(()=>s.listener.emit('disconnected',1006));
    s.listener.stop.mockImplementationOnce(()=>{throw new TypeError('PRIVATE');});
    const error=await observeSession(s.api,s.io,new AbortController().signal).catch((e:unknown)=>e);
    expect(safeError(error)).toMatchObject({stage:'cleanup',code:'local_error',sdkClass:'TypeError'});
    expect(s.output).toContainEqual(expect.objectContaining({event:'cleanup_failed',stage:'cleanup'}));expect(JSON.stringify(s.output)).not.toContain('PRIVATE');
  });
  it('observation cleanup diagnostics preserve the original listener failure',async()=>{
    const s=setup();s.listener.start.mockImplementation(()=>s.listener.emit('error',new Error('captcha PRIVATE')));
    s.listener.stop.mockImplementationOnce(()=>{throw new TypeError('PRIVATE');});
    const error=await observeSession(s.api,s.io,new AbortController().signal).catch((e:unknown)=>e);
    expect(safeError(error)).toMatchObject({stage:'observe',code:'platform_stop',sdkClass:'Error'});
    expect(s.output).toContainEqual(expect.objectContaining({event:'cleanup_failed',stage:'cleanup'}));
  });
  it('runtime grants exactly the third listing read for profile resolution',async()=>{
    const s=setup(),group='3333333333333',uid='1111111111111';
    const getAllGroups=vi.fn().mockResolvedValue({gridVerMap:{[group]:'1'}}),getGroupInfo=vi.fn().mockResolvedValue({gridInfoMap:{[group]:{memberIds:[uid],totalMember:1}}}),getGroupMembersInfo=vi.fn().mockResolvedValue({profiles:{[uid]:{id:uid,displayName:'An'}}});
    Object.assign(s.api,{getAllGroups,getGroupInfo,getGroupMembersInfo});s.io.ask.mockResolvedValue('1');
    await runPoc({directory:s.directory,step:'list-groups',io:s.io},{...s,pause:async()=>undefined});
    expect(getAllGroups).toHaveBeenCalledTimes(1);expect(getGroupInfo).toHaveBeenCalledTimes(1);expect(getGroupMembersInfo).toHaveBeenCalledTimes(1);
    expect(s.output).toContainEqual(expect.objectContaining({event:'member',name:'An'}));expect(readdirSync(s.directory)).toEqual([]);
  });
  it('unfriend runtime wires owner protection, performs one removal and creates no DB',async()=>{
    const s=setup(),removeFriend=vi.fn().mockResolvedValue('');Object.assign(s.api,{removeFriend});
    s.io.ask.mockResolvedValueOnce('1234567890123').mockResolvedValueOnce('XOA').mockResolvedValueOnce('co');
    await runPoc({directory:s.directory,step:'unfriend',io:s.io},s);
    expect(removeFriend).toHaveBeenCalledExactlyOnceWith('1234567890123');expect(s.session.save).not.toHaveBeenCalled();
    expect(existsSync(join(s.directory,'bot.db'))).toBe(false);expect(readdirSync(s.directory)).toEqual([]);
  });
  it('runtime grants group send read budget separately from its one-send budget',async()=>{
    const s=setup(),group='3333333333333',uid='1111111111111';
    const getAllGroups=vi.fn().mockResolvedValue({gridVerMap:{[group]:'1'}}),getGroupInfo=vi.fn().mockResolvedValue({gridInfoMap:{[group]:{memberIds:[uid],totalMember:1}}}),getGroupMembersInfo=vi.fn().mockResolvedValue({profiles:{[uid]:{id:uid,displayName:'An'}}}),sendMessage=vi.fn().mockResolvedValue({message:{msgId:1},attachment:[]});
    Object.assign(s.api,{getAllGroups,getGroupInfo,getGroupMembersInfo,sendMessage});s.io.ask.mockResolvedValueOnce('1').mockResolvedValueOnce('1').mockResolvedValueOnce('GUI').mockResolvedValueOnce('co');
    const pause=vi.fn(async()=>undefined);
    await runPoc({directory:s.directory,step:'mention-one',io:s.io},{...s,pause});
    expect(getAllGroups).toHaveBeenCalledTimes(1);expect(getGroupInfo).toHaveBeenCalledTimes(1);expect(getGroupMembersInfo).toHaveBeenCalledTimes(1);expect(sendMessage).toHaveBeenCalledTimes(1);expect(pause).toHaveBeenCalledTimes(3);
  });
  it('existing lock refuses before session or SDK, preserves lock',async()=>{
    const s=setup();writeFileSync(join(s.directory,'server.lock'),'existing');
    await expect(runPoc({directory:s.directory,step:'friend-accept',io:s.io},s)).rejects.toMatchObject({code:'server_locked'});
    expect(s.session.load).not.toHaveBeenCalled();expect(s.factory).not.toHaveBeenCalled();
    expect(readdirSync(s.directory)).toEqual(['server.lock']);
  });
  it('missing session instructs QR and never calls loginQR',async()=>{
    const s=setup();s.session.load.mockResolvedValue(null);
    await expect(runPoc({directory:s.directory,step:'friend-accept',io:s.io},s)).rejects.toMatchObject({code:'missing_session'});
    expect(s.loginQR).not.toHaveBeenCalled();expect(s.login).not.toHaveBeenCalled();expect(readdirSync(s.directory)).toEqual([]);
  });
  it('success holds same server lock, never saves session or starts listener for HTTP commands',async()=>{
    const s=setup();s.acceptFriendRequest.mockImplementation(async()=>{expect(existsSync(join(s.directory,'server.lock'))).toBe(true);return '';});
    await runPoc({directory:s.directory,step:'friend-accept',io:s.io},s);
    expect(s.acceptFriendRequest).toHaveBeenCalledTimes(1);expect(s.listener.start).not.toHaveBeenCalled();
    expect(s.session.save).not.toHaveBeenCalled();expect(s.session.showQr).not.toHaveBeenCalled();expect(s.session.clearQr).not.toHaveBeenCalled();
    expect(readdirSync(s.directory)).toEqual([]);expect(JSON.stringify(s.output)).not.toContain('1234567890123');
  });
  it('SDK login errors stop without revealing secrets or doing action',async()=>{
    const s=setup();s.login.mockRejectedValue(new Error('COOKIE_IMEI_PRIVATE_UID'));
    const error=await runPoc({directory:s.directory,step:'friend-accept',io:s.io},s).catch((e:unknown)=>e);
    expect(error).toMatchObject({code:'login_failed'});expect(JSON.stringify(error)).not.toContain('COOKIE_IMEI');
    expect(s.acceptFriendRequest).not.toHaveBeenCalled();expect(readdirSync(s.directory)).toEqual([]);
  });
  it('timeout ends wait and late login does not start listener or do operation',async()=>{
    const s=setup();let complete!:(api:API)=>void;s.login.mockReturnValue(new Promise<API>(resolve=>{complete=resolve;}));
    await expect(runPoc({directory:s.directory,step:'friend-events',io:s.io,timeoutMs:15},s)).rejects.toMatchObject({code:'timeout'});
    complete(s.api);await new Promise(resolve=>setTimeout(resolve,0));
    expect(s.listener.start).not.toHaveBeenCalled();expect(s.acceptFriendRequest).not.toHaveBeenCalled();expect(s.listener.stop).toHaveBeenCalled();expect(readdirSync(s.directory)).toEqual([]);
  });
  it('late login stop failure is still reported after timeout without starting an action',async()=>{
    const s=setup();let complete!:(api:API)=>void;s.login.mockReturnValue(new Promise<API>(resolve=>{complete=resolve;}));
    s.listener.stop.mockImplementation(()=>{throw new TypeError('PRIVATE');});
    await expect(runPoc({directory:s.directory,step:'friend-request',io:s.io,timeoutMs:15},s)).rejects.toMatchObject({code:'timeout'});
    complete(s.api);await new Promise(resolve=>setTimeout(resolve,0));
    expect(s.output).toContainEqual(expect.objectContaining({event:'cleanup_failed',stage:'cleanup',sdkClass:'TypeError'}));
    expect(s.io.ask).not.toHaveBeenCalled();expect(s.listener.start).not.toHaveBeenCalled();
  });
  it('incoming request only, self and other event types ignored; no accept',async()=>{
    const s=setup();s.listener.start.mockImplementation(()=>{
      s.listener.emit('friend_event',{type:2,isSelf:true,data:{fromUid:'1111111111111'}});
      s.listener.emit('friend_event',{type:0,isSelf:false,data:'1111111111111'});
      s.listener.emit('friend_event',{type:2,isSelf:false,data:{fromUid:'1111111111111',toUid:'2222222222222',message:'SECRET_REQUEST',src:30}});
    });
    await observeSession(s.api,s.io,new AbortController().signal,true);
    expect(s.listener.start).toHaveBeenCalledWith({retryOnClose:false});expect(s.acceptFriendRequest).not.toHaveBeenCalled();
    expect(s.output).toHaveLength(1);expect(JSON.stringify(s.output)).not.toMatch(/1111111111111|2222222222222|SECRET_REQUEST/);
  });
  it('disconnect records safe code and elapsed time, never retries or prints reason',async()=>{
    const s=setup();s.listener.start.mockImplementation(()=>{s.listener.emit('connected');s.listener.emit('disconnected',1006,'COOKIE_PRIVATE');});
    await observeSession(s.api,s.io,new AbortController().signal);
    expect(s.listener.start).toHaveBeenCalledTimes(1);expect(JSON.stringify(s.output)).not.toContain('COOKIE');
    expect(s.output).toContainEqual(expect.objectContaining({event:'listener_disconnected',closeCode:1006,reconnect:false}));
  });
  it('kick/captcha errors stop immediately with platform_stop',async()=>{
    const s=setup();s.listener.start.mockImplementation(()=>s.listener.emit('error',new Error('captcha SECRET')));
    await expect(observeSession(s.api,s.io,new AbortController().signal)).rejects.toMatchObject({code:'platform_stop'});
    expect(s.listener.start).toHaveBeenCalledTimes(1);expect(JSON.stringify(s.output)).not.toContain('SECRET');
  });
  it.each([3000,3003])('conflicting socket close %s stops without reconnect',async(code)=>{
    const s=setup();s.listener.start.mockImplementation(()=>s.listener.emit('disconnected',code,'PRIVATE'));
    await expect(observeSession(s.api,s.io,new AbortController().signal)).rejects.toMatchObject({code:'platform_stop'});
    expect(s.listener.start).toHaveBeenCalledTimes(1);expect(JSON.stringify(s.output)).not.toContain('PRIVATE');
  });
  it('HTTP 403 is a platform stop with no raw body',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValue(new Response('PRIVATE',{status:403}));
    const guarded=createPocFetch(new AbortController().signal,fetcher);
    await expect(guarded('https://test.invalid')).rejects.toMatchObject({code:'platform_stop',metadata:{httpStatus:403}});
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('transport rejection remains sanitized and prevents later HTTP calls',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockRejectedValue(new TypeError('PRIVATE_COOKIE_URL'));
    const guarded=createPocFetch(new AbortController().signal,fetcher);
    const error=await guarded('https://test.invalid').catch((e:unknown)=>e);
    expect(error).toMatchObject({code:'sdk_error'});expect(JSON.stringify(error)).not.toContain('PRIVATE');
    await expect(guarded('https://test.invalid')).rejects.toMatchObject({code:'sdk_error'});expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('HTTP 200 carrying Location must stop before SDK can follow it',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValue(new Response('{}',{status:200,headers:{location:'https://private.invalid'}}));
    const guarded=createPocFetch(new AbortController().signal,fetcher);
    await expect(guarded('https://test.invalid')).rejects.toMatchObject({code:'platform_stop'});
  });
  it('preserves first 429 reason when SDK version detection catches it',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValue(new Response(null,{status:429}));
    const guarded=createPocFetch(new AbortController().signal,fetcher);
    await guarded('https://test.invalid').catch(()=>undefined);
    await expect(guarded('https://test.invalid')).rejects.toMatchObject({code:'platform_stop',metadata:{httpStatus:429}});
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('guarded HTTP refuses redirects and latches stop even if caller catches failure',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValue(new Response(null,{status:302,headers:{location:'https://private.invalid'}}));
    const guarded=createPocFetch(new AbortController().signal,fetcher);
    await expect(guarded('https://test.invalid')).rejects.toMatchObject({code:'platform_stop'});
    await expect(guarded('https://test.invalid')).rejects.toMatchObject({code:'platform_stop'});
    expect(fetcher).toHaveBeenCalledTimes(1);expect(fetcher.mock.calls[0]?.[1]?.redirect).toBe('manual');
  });
  it('HTTP 429 stops, never retries and never consumes raw body into logs',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValue(new Response('PRIVATE',{status:429}));
    const guarded=createPocFetch(new AbortController().signal,fetcher);
    await expect(guarded('https://test.invalid')).rejects.toBeInstanceOf(PocError);
    await expect(guarded('https://test.invalid')).rejects.toMatchObject({code:'platform_stop'});expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
