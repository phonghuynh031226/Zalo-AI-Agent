import { EventEmitter } from 'node:events';
import type { API, Zalo } from 'zca-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../src/config.js';
import { ZcaGateway, normalizeMessage } from '../src/zalo/gateway.js';
import type { SessionStorage } from '../src/zalo/session.js';
import { extractPhone, extractUrls } from '../src/zalo/link-extractor.js';

describe('gateway ZCA với API giả', () => {
  const gateways: ZcaGateway[] = [];
  afterEach(async () => { for (const gateway of gateways) await gateway.stop(); gateways.length = 0; vi.useRealTimers(); });
  it.each([
    [{ data: { content: 'Xem https://zalo.me/g/plain.' } }, ['https://zalo.me/g/plain']],
    [{ data: { content: 'TEST', attachments: [{ href: 'https://zalo.me/g/rich' }] } }, ['https://zalo.me/g/rich']],
    [{ data: { content: { type: 'link', href: 'https://zalo.me/g/card-content', title: 'TEST 2' } } }, ['https://zalo.me/g/card-content']],
    [{ data: { content: 'card', params: { nested: [{ groupLink: 'https://zalo.me/g/card' }] } } }, ['https://zalo.me/g/card']],
    [{ data: { content: 'không có link' } }, []],
  ])('extracts URL case %# without throwing', (input, expected) => {
    expect(extractUrls(input)).toEqual(expected);
  });
  it('extracts one phone from a Zalo contact card content object',()=>{
    expect(extractPhone({data:{content:{type:'chat.recommended',params:JSON.stringify({phone:'0988025228'})}}})).toBe('0988025228');
    expect(normalizeMessage({type:0,threadId:'owner',isSelf:false,data:{msgId:'card-1',uidFrom:'owner',content:{type:'chat.recommended',params:JSON.stringify({phone:'0988025228'})}}},'default')?.text).toBe('0988025228');
  });
  it('extracts phone from JSON-encoded contact card content',()=>{
    expect(extractPhone({data:{content:JSON.stringify({type:'chat.recommended',params:'phone=0988025228'})}})).toBe('0988025228');
  });
  function setup(send = vi.fn().mockResolvedValue({ message: { msgId: 1 }, attachment: [] })) {
    const listener = Object.assign(new EventEmitter(), { start: vi.fn(), stop: vi.fn() });
    listener.start.mockImplementation(() => { listener.emit('connected'); });
    const api = { listener, sendMessage: send, getContext: () => ({ cookie: { toJSON: () => ({ cookies: [] }) }, imei: 'test-imei', userAgent: 'test-agent', language: 'vi' }) } as unknown as API;
    const login = vi.fn().mockResolvedValue(api), loginQR = vi.fn().mockResolvedValue(api);
    const session: SessionStorage = { load: vi.fn().mockResolvedValue({ cookie: [], imei: 'test-imei', userAgent: 'test-agent' }), save: vi.fn(), showQr: vi.fn(), clearQr: vi.fn() };
    const config = loadConfig({ GEMINI_API_KEY: 'test', GEMINI_MODEL: 'test', SEND_DELAY_MIN_MS: '10', SEND_DELAY_MAX_MS: '10', SEND_TIMEOUT_MS: '20' });
    const restrictions=vi.fn();
    const gateway = new ZcaGateway(config, { factory: () => ({ login, loginQR }) as unknown as Zalo, session,onGroupRestriction:restrictions });
    gateways.push(gateway);
    return { gateway, listener, send, login, loginQR, session, api,restrictions };
  }
  it('restriction arriving after SDK deadline still opens persistent breaker callback',async()=>{
    const s=setup();let reject!:(e:unknown)=>void;
    const joinGroupLink=vi.fn(()=>new Promise<string>((_resolve,fail)=>{reject=fail;}));Object.assign(s.api,{joinGroupLink});await s.gateway.start(vi.fn());
    expect(await s.gateway.joinGroup({accountKey:'default',threadId:'owner',senderUid:'owner'},'https://zalo.me/g/abc','333')).toEqual({status:'unknown'});
    reject({code:429});await new Promise(resolve=>setTimeout(resolve,0));
    expect(s.restrictions).toHaveBeenCalledTimes(1);expect(joinGroupLink).toHaveBeenCalledTimes(1);
  });
  it('chat join preview uses verified API on the existing login and never joins before confirmation',async()=>{
    const s=setup(),getGroupLinkInfo=vi.fn().mockResolvedValue({groupId:'3333333333333',name:'Bếp',totalMember:3,setting:{joinAppr:1}}),joinGroupLink=vi.fn();
    Object.assign(s.api,{getGroupLinkInfo,joinGroupLink});await s.gateway.start(vi.fn());
    const target={accountKey:'default',threadId:'owner',senderUid:'owner'};
    expect(await s.gateway.getGroupJoinPreview(target,'https://zalo.me/g/abc')).toMatchObject({status:'ready',name:'Bếp',approvalRequired:true});
    expect(getGroupLinkInfo).toHaveBeenCalledExactlyOnceWith({link:'https://zalo.me/g/abc'});expect(joinGroupLink).not.toHaveBeenCalled();expect(s.login).toHaveBeenCalledTimes(1);
  });
  it('contact lookup/request uses verified argument order exactly once',async()=>{
    const s=setup(),findUser=vi.fn().mockResolvedValue({uid:'1111111111111',display_name:'Hùng'}),sendFriendRequest=vi.fn().mockResolvedValue('');Object.assign(s.api,{findUser,sendFriendRequest});await s.gateway.start(vi.fn());
    const target={accountKey:'default',threadId:'owner',senderUid:'owner'};
    expect(await s.gateway.lookupContact(target,'0912345678')).toMatchObject({status:'found',name:'Hùng'});expect(await s.gateway.requestContact(target,'1111111111111')).toEqual({status:'requested'});
    expect(findUser).toHaveBeenCalledExactlyOnceWith('0912345678');expect(sendFriendRequest).toHaveBeenCalledExactlyOnceWith('Loi moi ket ban tu tro ly Zalo.','1111111111111');
  });
  it.each([true,false])('group message uses real structured mentions and exact offsets, all=%s',async(tagAll)=>{
    const s=setup(),getGroupInfo=vi.fn().mockResolvedValue({gridInfoMap:{'333':{memberIds:['111','222','999']}}});Object.assign(s.api,{getGroupInfo,getOwnId:()=> '999'});await s.gateway.start(vi.fn());
    const outcome=await s.gateway.sendGroupText({accountKey:'default',threadId:'owner',senderUid:'owner'},{groupId:'333',text:'9h lau sàn 😀',tagAll,memberUids:tagAll?[]:['111','222']});
    expect(outcome.status).toBe('confirmed');const payload=s.send.mock.calls[0]?.[0] as {msg:string;mentions:{uid:string;pos:number;len:number}[]};
    expect(payload.mentions.map(m=>m.uid)).toEqual(tagAll?['-1']:['111','222']);
    for(const [i,m] of payload.mentions.entries())expect(payload.msg.slice(m.pos,m.pos+m.len)).toBe(tagAll?'@All':`@ThanhVien${i+1}`);
    expect(s.send.mock.calls[0]?.[1]).toBe('333');expect(s.send.mock.calls[0]?.[2]).toBe(1);
  });
  it('member left before queued send => no SDK send, never substitutes tag all',async()=>{
    const s=setup();Object.assign(s.api,{getGroupInfo:vi.fn().mockResolvedValue({gridInfoMap:{'333':{memberIds:['999']}}}),getOwnId:()=> '999'});await s.gateway.start(vi.fn());
    expect(await s.gateway.sendGroupText({accountKey:'default',threadId:'owner',senderUid:'owner'},{groupId:'333',text:'lau sàn',tagAll:false,memberUids:['111']})).toMatchObject({status:'rejected'});expect(s.send).not.toHaveBeenCalled();
  });
  it.each([true,false])('empty join response needs one membership verification, found=%s',async(found)=>{
    const s=setup(),joinGroupLink=vi.fn().mockResolvedValue(''),getGroupInfo=vi.fn().mockResolvedValue({gridInfoMap:{'333':{memberIds:found?['111']:[]}}});
    Object.assign(s.api,{joinGroupLink,getGroupInfo,getOwnId:()=> '111'});await s.gateway.start(vi.fn());
    expect(await s.gateway.joinGroup({accountKey:'default',threadId:'owner',senderUid:'owner'},'https://zalo.me/g/abc','333')).toEqual({status:found?'joined':'not_member'});
    expect(joinGroupLink).toHaveBeenCalledExactlyOnceWith('https://zalo.me/g/abc');expect(getGroupInfo).toHaveBeenCalledExactlyOnceWith('333');
  });
  it.each([[240,'approval_required'],[429,'restricted'],[215,'restricted']])('join SDK code %s has safe status %s, no retry',async(code,status)=>{
    const s=setup(),joinGroupLink=vi.fn().mockRejectedValue(Object.assign(new Error('PRIVATE_COOKIE'),{code}));Object.assign(s.api,{joinGroupLink});await s.gateway.start(vi.fn());
    expect(await s.gateway.joinGroup({accountKey:'default',threadId:'owner',senderUid:'owner'},'https://zalo.me/g/abc','333')).toEqual({status});expect(joinGroupLink).toHaveBeenCalledTimes(1);
  });
  it('already-member code still requires actual membership evidence',async()=>{
    const s=setup(),joinGroupLink=vi.fn().mockRejectedValue({code:178}),getGroupInfo=vi.fn().mockResolvedValue({gridInfoMap:{'333':{currentMems:[{id:'111'}]}}});
    Object.assign(s.api,{joinGroupLink,getGroupInfo,getOwnId:()=> '111'});await s.gateway.start(vi.fn());
    expect(await s.gateway.joinGroup({accountKey:'default',threadId:'owner',senderUid:'owner'},'https://zalo.me/g/abc','333')).toEqual({status:'joined'});
    expect(joinGroupLink).toHaveBeenCalledTimes(1);
  });
  it('invalid link and lost authority after pacing cannot call join',async()=>{
    const s=setup(),joinGroupLink=vi.fn();Object.assign(s.api,{joinGroupLink});await s.gateway.start(vi.fn());
    const target={accountKey:'default',threadId:'owner',senderUid:'owner'};
    await s.gateway.sendText(target,'first');
    expect(await s.gateway.joinGroup({...target,canSend:()=>false},'https://zalo.me/g/abc','333')).toEqual({status:'rejected'});
    expect(await s.gateway.joinGroup(target,'https://zalo.me/g/abc?key=PRIVATE','333')).toEqual({status:'rejected'});expect(joinGroupLink).not.toHaveBeenCalled();
  });
  it('normalize chỉ private string, không group/self/media; giữ message ID chuỗi', () => {
    const raw = { type: 0, threadId: 'owner', isSelf: false, data: { msgId: '1234567890123456789', uidFrom: 'owner', content: 'Chào' } };
    expect(normalizeMessage(raw, 'default')?.messageId).toBe('1234567890123456789');
    expect(normalizeMessage({ ...raw, type: 1 }, 'default')).toBeNull();
    expect(normalizeMessage({ ...raw, isSelf: true }, 'default')).toBeNull();
    expect(normalizeMessage({ ...raw, data: { ...raw.data, content: {} } }, 'default')).toBeNull();
    expect(normalizeMessage({ ...raw, data: { ...raw.data, content: 'TEST 2', attachments: [{ href: 'https://zalo.me/g/card' }] } }, 'default')?.text).toBe('https://zalo.me/g/card');
  });
  it('restore và persist session, callbacks được bắt lỗi; duplicate/kick không reconnect', async () => {
    const s = setup(), receive = vi.fn();
    await s.gateway.start(receive);
    expect(s.login).toHaveBeenCalledTimes(1);
    expect(s.session.save).toHaveBeenCalledTimes(1);
    expect(s.listener.start).toHaveBeenCalledWith({ retryOnClose: false });
    s.listener.emit('error', new Error('secret not logged'));
    s.listener.emit('disconnected', 3000, 'do not log reason');
    expect(s.gateway.status).toBe('conflict');
    expect(s.listener.start).toHaveBeenCalledTimes(1);
  });
  it('pacing giữa hai đợt queue rỗng và kiểm quyền lại sau chờ', async () => {
    const s = setup(); await s.gateway.start(vi.fn());
    const starts: number[] = [];
    s.send.mockImplementation(async () => { starts.push(Date.now()); return { message: { msgId: 1 }, attachment: [] }; });
    const target = { accountKey: 'default', threadId: 'owner', senderUid: 'owner' };
    await s.gateway.sendText(target, 'Một');
    await s.gateway.sendText(target, 'Hai');
    expect(starts[1]! - starts[0]!).toBeGreaterThanOrEqual(9);
    const outcome = await s.gateway.sendText({ ...target, canSend: () => false }, 'Không được gửi');
    expect(outcome.status).toBe('rejected');
    expect(s.send).toHaveBeenCalledTimes(2);
  });
  it('SDK timeout hoặc response thiếu receipt là unknown, không retry', async () => {
    const send = vi.fn().mockImplementation(() => new Promise(() => undefined));
    const s = setup(send); await s.gateway.start(vi.fn());
    const target = { accountKey: 'default', threadId: 'owner', senderUid: 'owner' };
    expect(await s.gateway.sendText(target, 'Chào')).toMatchObject({ status: 'unknown' });
    expect(send).toHaveBeenCalledTimes(1);
  });
  it.each(['1234567890123456789', 42])('server receipt accepts exact string/number ID %s', async (msgId) => {
    const s = setup(vi.fn().mockResolvedValue({message:{msgId},attachment:[]})); await s.gateway.start(vi.fn());
    expect(await s.gateway.sendText({accountKey:'default',threadId:'owner',senderUid:'owner'},'hello')).toEqual({status:'confirmed',remoteMessageId:String(msgId)});
  });
  it.each([null, {}, {msgId:''}, {msgId:0}, {msgId:Number.MAX_SAFE_INTEGER+1}])('missing or unreliable receipt stays unknown, without retry', async (message) => {
    const s = setup(vi.fn().mockResolvedValue({message,attachment:[]})); await s.gateway.start(vi.fn());
    expect(await s.gateway.sendText({accountKey:'default',threadId:'owner',senderUid:'owner'},'hello')).toEqual({status:'unknown',code:'missing_receipt'});
    expect(s.send).toHaveBeenCalledTimes(1);
  });
  it('start sau stop không dùng API cache khi cookie restore đã lỗi', async () => {
    const s = setup();
    await s.gateway.start(vi.fn()); await s.gateway.stop();
    s.login.mockRejectedValueOnce(new Error('expired'));
    await s.gateway.start(vi.fn());
    expect(s.loginQR).toHaveBeenCalledTimes(1);
  });
  it('từ chối QR phải abort để không treo Promise login của ZCA', async () => {
    const s = setup();
    vi.mocked(s.session.load).mockResolvedValue(null);
    let abort = vi.fn<() => void>();
    s.loginQR.mockImplementation((_options, callback) => new Promise((_resolve, reject) => {
      abort = vi.fn(() => reject(new Error('declined')));
      callback({ type: 3, data: { code: 'declined' }, actions: { abort, retry: vi.fn() } });
    }));
    const attempt = s.gateway.start(vi.fn()).catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const count = abort.mock.calls.length;
    abort(); await attempt;
    expect(count).toBe(1);
    expect(s.gateway.status).toBe('needs_login');
  });
  it('kick giữa thời gian pacing chặn gửi tiếp, không dùng session xung đột', async () => {
    const s = setup(); await s.gateway.start(vi.fn());
    const target = { accountKey: 'default', threadId: 'owner', senderUid: 'owner' };
    await s.gateway.sendText(target, 'first');
    const pending = s.gateway.sendText(target, 'second');
    s.listener.emit('disconnected', 3003, 'not logged');
    expect(await pending).toMatchObject({ status: 'rejected' });
    expect(s.send).toHaveBeenCalledTimes(1);
  });
});
