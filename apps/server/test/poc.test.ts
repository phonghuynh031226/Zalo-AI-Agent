import { describe, expect, it, vi } from 'vitest';
import type { API } from 'zca-js';
import { OperationGate, PocError, safeError, summarizeSend, maskId, namePreview } from '../src/poc/safety.js';
import { executeStep } from '../src/poc/steps.js';
const signal = () => new AbortController().signal;
function ioWith(...answers: string[]) {
  const output: unknown[] = [];
  return { output, ask: vi.fn(async () => answers.shift() ?? ''), emit: (event: string, fields = {}) => { output.push({event,...fields}); } };
}
function gate() { return new OperationGate(signal(), async () => undefined); }
describe('PoC explicit operations and privacy', () => {
  it('budget blocks a third call and spaces two operations', async () => {
    const pause=vi.fn(async()=>undefined), call=vi.fn(async()=>1), g=new OperationGate(signal(),pause);
    await g.call(call); await g.call(call);
    await expect(g.call(call)).rejects.toMatchObject({code:'operation_limit'});
    expect(call).toHaveBeenCalledTimes(2); expect(pause).toHaveBeenCalledTimes(1);
  });
  it('failure latches stop; no second API action or retry', async () => {
    const g=gate(), second=vi.fn();
    await expect(g.call(async()=>{throw new Error('SECRET_KEY_UID');})).rejects.toBeInstanceOf(PocError);
    await expect(g.call(second)).rejects.toMatchObject({code:'stopped'});
    expect(second).not.toHaveBeenCalled();
  });
  it('restriction/error output never includes raw message, URL, key, UID or phone', () => {
    const info=safeError(Object.assign(new Error('captcha PRIVATE_KEY https://zalo.me/g/SECRET 0999999999'),{code:429}));
    expect(info).toMatchObject({code:'platform_stop',sdkCode:429});
    expect(JSON.stringify(info)).not.toMatch(/PRIVATE|SECRET|0999999999|https/);
    expect(maskId('123456789012345')).not.toContain('123456789012345');
    expect(namePreview('\u001b[31m1234567890 https://private.example')).not.toContain('1234567890');
  });
  it('receipt summary preserves shape/type and precision, never full IDs', () => {
    const out=summarizeSend({message:{msgId:'12345678901234567890'},attachment:[]});
    expect(out).toMatchObject({messageType:'object',idType:'string',idUsable:true,attachmentCount:0});
    expect(JSON.stringify(out)).not.toContain('12345678901234567890');
    expect(summarizeSend({message:{msgId:Number.MAX_SAFE_INTEGER+1}})).toMatchObject({idUsable:false});
  });
  it('default pacing delays the second operation, and abort prevents it',async()=>{
    vi.useFakeTimers();
    try {
      const controller=new AbortController(),g=new OperationGate(controller.signal),call=vi.fn(async()=>1);
      await g.call(call);
      const waiting=g.call(call).catch((e:unknown)=>e);
      await vi.advanceTimersByTimeAsync(1499);expect(call).toHaveBeenCalledTimes(1);
      controller.abort();await waiting;expect(call).toHaveBeenCalledTimes(1);
    }finally{vi.useRealTimers();}
  });
  it('list-members uses three bounded reads with empty-list manual fallback and outputs display names with masked IDs',async()=>{
    const getGroupInfo=vi.fn().mockResolvedValue({gridInfoMap:{'3333333333333':{memberIds:['1111111111111'],currentMems:[],totalMember:1,hasMoreMember:0}}});
    const getGroupMembersInfo=vi.fn().mockResolvedValue({profiles:{'1111111111111':{id:'1111111111111',displayName:'An',zaloName:'An'}}});
    const io=ioWith('0','3333333333333');
    await executeStep('list-members',{getAllGroups:vi.fn().mockResolvedValue({gridVerMap:{}}),getGroupInfo,getGroupMembersInfo} as unknown as API,io,new OperationGate(signal(),async()=>undefined,3),signal());
    expect(getGroupInfo).toHaveBeenCalledTimes(1);expect(getGroupMembersInfo).toHaveBeenCalledWith(['1111111111111']);
    expect(io.output).toContainEqual(expect.objectContaining({event:'member',hasDisplayName:true}));
    expect(JSON.stringify(io.output)).not.toContain('1111111111111');
  });
  it('missing API is explicitly unsupported and causes no fallback',async()=>{
    await expect(executeStep('friend-accept',{} as API,ioWith(),gate(),signal())).rejects.toMatchObject({code:'api_not_found'});
  });
  it('friend-request needs explicit consent and performs one lookup then one invite',async()=>{
    const findUser=vi.fn().mockResolvedValue({uid:'1234567890123',display_name:'Nick test'}), sendFriendRequest=vi.fn().mockResolvedValue('');
    await executeStep('friend-request',{findUser,sendFriendRequest} as unknown as API,ioWith('0999999999','GUI'),gate(),signal());
    expect(findUser).toHaveBeenCalledWith('0999999999');expect(sendFriendRequest).toHaveBeenCalledTimes(1);
    expect(sendFriendRequest).toHaveBeenCalledWith(expect.any(String),'1234567890123');
  });
  it('declined consent stops before invite, never retries',async()=>{
    const findUser=vi.fn().mockResolvedValue({uid:'1234567890123'}), sendFriendRequest=vi.fn();
    await expect(executeStep('friend-request',{findUser,sendFriendRequest} as unknown as API,ioWith('0999999999','KHONG'),gate(),signal())).rejects.toMatchObject({code:'cancelled'});
    expect(sendFriendRequest).not.toHaveBeenCalled();
  });
  it('lookup error prevents invitation and does not leak response',async()=>{
    const findUser=vi.fn().mockRejectedValue(new Error('PRIVATE')),sendFriendRequest=vi.fn();const io=ioWith('0999999999');
    await expect(executeStep('friend-request',{findUser,sendFriendRequest} as unknown as API,io,gate(),signal())).rejects.toBeInstanceOf(PocError);
    expect(sendFriendRequest).not.toHaveBeenCalled();expect(JSON.stringify(io.output)).not.toContain('PRIVATE');
  });
  it('send-result sends only the single stdin target with correct thread type',async()=>{
    const sendMessage=vi.fn().mockResolvedValue({message:{msgId:'1234567890123'},attachment:[]});const io=ioWith('private','1111111111111','GUI','co');
    await executeStep('send-result',{sendMessage} as unknown as API,io,gate(),signal());
    expect(sendMessage.mock.calls.map(c=>c.slice(1))).toEqual([['1111111111111',0]]);
    expect(JSON.stringify(io.output)).not.toMatch(/1111111111111|2222222222222|1234567890123/);
  });
  it('unknown first send stops second send, no replay',async()=>{
    const sendMessage=vi.fn().mockResolvedValue({message:null,attachment:[]});
    await expect(executeStep('send-result',{sendMessage} as unknown as API,ioWith('private','1111111111111','GUI'),gate(),signal())).rejects.toMatchObject({code:'missing_receipt'});
    expect(sendMessage).toHaveBeenCalledTimes(1);
  });
  it('mention-many sends real mention offsets for exactly two selected members',async()=>{
    const getGroupInfo=vi.fn().mockResolvedValue({gridInfoMap:{'3333333333333':{currentMems:[{id:'1111111111111',dName:'An'},{id:'2222222222222',dName:'Bình'}],totalMember:2,hasMoreMember:0,adminIds:[],setting:{}}}});
    const sendMessage=vi.fn().mockResolvedValue({message:{msgId:1},attachment:[]});
    await executeStep('mention-many',{getAllGroups:vi.fn().mockResolvedValue({gridVerMap:{'3333333333333':'1'}}),getGroupInfo,sendMessage} as unknown as API,ioWith('1','1','2','GUI','co'),new OperationGate(signal(),async()=>undefined,{reads:4,sends:1}),signal());
    const payload=sendMessage.mock.calls[0]?.[0] as {msg:string;mentions:{pos:number;len:number;uid:string}[]};
    expect(payload.mentions.map(m=>payload.msg.slice(m.pos,m.pos+m.len))).toEqual(['@ThanhVien1','@ThanhVien2']);
    expect(payload.mentions.map(m=>m.uid)).toEqual(['1111111111111','2222222222222']);
  });
  it('join validates Zalo host before any request',async()=>{
    const getGroupLinkInfo=vi.fn(),joinGroupLink=vi.fn();
    await expect(executeStep('join-group-link',{getGroupLinkInfo,joinGroupLink} as unknown as API,ioWith('https://evil.example/g/test'),gate(),signal())).rejects.toMatchObject({code:'invalid_input'});
    expect(getGroupLinkInfo).not.toHaveBeenCalled();expect(joinGroupLink).not.toHaveBeenCalled();
  });
  it('unsupported step fails before calling any API',async()=>{
    await expect(executeStep('fake',{} as API,ioWith(),gate(),signal())).rejects.toMatchObject({code:'unknown_step'});
  });
});
