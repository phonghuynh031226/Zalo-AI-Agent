import {describe,expect,it,vi} from 'vitest';
import type {API} from 'zca-js';
import {executeStep} from '../src/poc/steps.js';
import {OperationGate} from '../src/poc/safety.js';
const group='3333333333333',a='1111111111111',b='2222222222222';
const signal=()=>new AbortController().signal;
const gate=()=>new OperationGate(signal(),async()=>undefined,{reads:4,sends:1});
function fixture(...answers:string[]){
 const output:unknown[]=[];const io={ask:vi.fn(async()=>answers.shift()??''),emit:(event:string,fields={})=>{output.push({event,...fields});}};
 const getAllGroups=vi.fn().mockResolvedValue({gridVerMap:{[group]:'1'}}),getGroupInfo=vi.fn().mockResolvedValue({gridInfoMap:{[group]:{name:'Nhóm thử',memberIds:[a,b],totalMember:2,adminIds:[],setting:{}}}}),getGroupMembersInfo=vi.fn().mockResolvedValue({profiles:{[a]:{id:a,displayName:'An'},[b]:{id:b,displayName:'Bình'}}});
 const sendMessage=vi.fn().mockResolvedValue({message:{msgId:1},attachment:[]}),getOwnId=vi.fn(()=>a);
 const api={getAllGroups,getGroupInfo,getGroupMembersInfo,sendMessage,getOwnId} as unknown as API;
 return{api,io,output,getAllGroups,getGroupInfo,getGroupMembersInfo,sendMessage,getOwnId};
}
describe('shared PoC group send preparation',()=>{
 it.each(['mention-one','mention-many','mention-all'])('%s uses group picker + UID profiles, preview, confirmation and exactly one send',async step=>{
  const answers=step==='mention-many'?['1','1','2','GUI','co']:step==='mention-all'?['1','0','GUI','co']:['1','1','GUI','co'];
  const s=fixture(...answers);
  s.sendMessage.mockImplementation(async()=>{expect(s.output).toContainEqual(expect.objectContaining({event:'send_preview'}));return{message:{msgId:1},attachment:[]};});
  await executeStep(step,s.api,s.io,gate(),signal());
  expect(s.getAllGroups).toHaveBeenCalledTimes(1);expect(s.getGroupInfo).toHaveBeenCalledTimes(1);expect(s.getGroupMembersInfo).toHaveBeenCalledTimes(1);expect(s.sendMessage).toHaveBeenCalledTimes(1);
  expect(s.output).toContainEqual(expect.objectContaining({event:'member',name:'Bình'}));expect(JSON.stringify(s.output)).not.toMatch(/1111111111111|2222222222222|3333333333333/);
  const payload=s.sendMessage.mock.calls[0]?.[0] as {msg:string;mentions:{uid:string;pos:number;len:number}[]};
  expect(s.sendMessage.mock.calls[0]?.slice(1)).toEqual([group,1]);
  expect(payload.mentions.map(m=>m.uid)).toEqual(step==='mention-all'?['-1']:step==='mention-many'?[a,b]:[a]);
  expect(payload.mentions.map(m=>payload.msg.slice(m.pos,m.pos+m.len))).toEqual(step==='mention-all'?['@All']:step==='mention-many'?['@ThanhVien1','@ThanhVien2']:['@ThanhVien1']);
 });
 it('tag-all uses exact @All text, pos10 len4 and matching literal preview',async()=>{
  const s=fixture('1','0','GUI','co');await executeStep('mention-all',s.api,s.io,gate(),signal());
  const payload=s.sendMessage.mock.calls[0]?.[0] as {msg:string;mentions:{uid:string;pos:number;len:number}[]};
  expect(s.output).toContainEqual(expect.objectContaining({event:'mention_all_permissions',isOwner:false,isAdmin:false,permissionRequirementVerified:false}));
  expect(payload.mentions).toEqual([{uid:'-1',pos:10,len:4}]);expect(payload.msg.slice(10,14)).toBe('@All');expect(payload.msg).not.toContain('@TatCa');
  expect(s.output).toContainEqual(expect.objectContaining({event:'send_preview',text:payload.msg,annotatedText:payload.msg}));
 });
 it.each(['mention-one','mention-many'])('%s annotates real profile names only in preview, leaving sent text and offsets intact',async step=>{
  const s=fixture(...(step==='mention-many'?['1','1','2','GUI','co']:['1','1','GUI','co']));await executeStep(step,s.api,s.io,gate(),signal());
  const payload=s.sendMessage.mock.calls[0]?.[0] as {msg:string;mentions:{uid:string;pos:number;len:number}[]};
  expect(payload.msg).not.toContain('(An)');expect(payload.msg).not.toContain('(Bình)');
  expect(s.output).toContainEqual(expect.objectContaining({event:'send_preview',text:payload.msg,annotatedText:expect.stringContaining('@ThanhVien1 (An)')}));
  if(step==='mention-many')expect(s.output).toContainEqual(expect.objectContaining({event:'send_preview',annotatedText:expect.stringContaining('@ThanhVien2 (Bình)')}));
  expect(payload.mentions[0]).toEqual({uid:a,pos:10,len:11});
 });
 it('send-result group uses same picker/profiles, one preview and one send',async()=>{
  const s=fixture('group','1','GUI','co');await executeStep('send-result',s.api,s.io,gate(),signal());expect(s.getAllGroups).toHaveBeenCalledTimes(1);expect(s.getGroupMembersInfo).toHaveBeenCalledTimes(1);expect(s.sendMessage).toHaveBeenCalledTimes(1);
 });
 it('cancellation after preview sends nothing',async()=>{
  const s=fixture('1','1','KHONG');await expect(executeStep('mention-one',s.api,s.io,gate(),signal())).rejects.toMatchObject({code:'cancelled'});expect(s.sendMessage).not.toHaveBeenCalled();expect(s.output).toContainEqual(expect.objectContaining({event:'send_preview'}));
 });
 it('profile failure stops immediately without send or retry',async()=>{
  const s=fixture('1');s.getGroupMembersInfo.mockRejectedValue(new Error('PRIVATE'));await expect(executeStep('mention-one',s.api,s.io,gate(),signal())).rejects.toMatchObject({code:'sdk_error'});expect(s.getGroupMembersInfo).toHaveBeenCalledTimes(1);expect(s.sendMessage).not.toHaveBeenCalled();
 });
 it('manual group is requested only after choosing 0, four reads and one send fit',async()=>{
  const other='4444444444444',s=fixture('0',other,'1','GUI','co');s.getGroupInfo.mockResolvedValueOnce({gridInfoMap:{[group]:{name:'Listed',memberIds:[a]}}}).mockResolvedValueOnce({gridInfoMap:{[other]:{name:'Other',memberIds:[b],totalMember:1}}});
  await executeStep('mention-one',s.api,s.io,gate(),signal());expect(s.getGroupInfo).toHaveBeenCalledTimes(2);expect(s.getGroupMembersInfo).toHaveBeenCalledTimes(1);expect(s.sendMessage.mock.calls[0]?.slice(1)).toEqual([other,1]);
 });
 it('four-read budget cannot be spent on a second send',async()=>{
  const g=gate(),read=vi.fn(async()=>1),send=vi.fn(async()=>1);await g.call(read);await g.call(read);await g.call(read);await g.call(read);await g.send(send);await expect(g.send(send)).rejects.toMatchObject({code:'operation_limit'});expect(read).toHaveBeenCalledTimes(4);expect(send).toHaveBeenCalledTimes(1);
 });
 it('manual link is resolved only after explicit group choice 0',async()=>{
  const other='4444444444444',s=fixture('0','https://zalo.me/g/TEST','1','GUI','co');
  const getGroupLinkInfo=vi.fn().mockResolvedValue({groupId:other,memberIds:[a],name:'Link group'});Object.assign(s.api,{getGroupLinkInfo});
  await executeStep('mention-one',s.api,s.io,gate(),signal());expect(getGroupLinkInfo).toHaveBeenCalledExactlyOnceWith({link:'https://zalo.me/g/TEST'});expect(s.sendMessage.mock.calls[0]?.slice(1)).toEqual([other,1]);
 });
 it('duplicate member selection stops before send',async()=>{
  const s=fixture('1','1','1','GUI');await expect(executeStep('mention-many',s.api,s.io,gate(),signal())).rejects.toMatchObject({code:'invalid_input'});expect(s.sendMessage).not.toHaveBeenCalled();
 });
 it('fifth read fails without calling the API and without sending',async()=>{
  const g=gate(),read=vi.fn(async()=>1),send=vi.fn(async()=>1);await g.call(read);await g.call(read);await g.call(read);await g.call(read);
  await expect(g.call(read)).rejects.toMatchObject({code:'operation_limit'});await expect(g.send(send)).rejects.toMatchObject({code:'stopped'});expect(read).toHaveBeenCalledTimes(4);expect(send).not.toHaveBeenCalled();
 });
 it.each([['1','1'],['1','0','KHONG']])('mention-all requires selecting all and then explicit GUI',async(...answers)=>{
  const s=fixture(...answers);await expect(executeStep('mention-all',s.api,s.io,gate(),signal())).rejects.toMatchObject({code:'cancelled'});expect(s.sendMessage).not.toHaveBeenCalled();
 });
 it('out-of-range member index is rejected without sending',async()=>{
  const s=fixture('1','99','GUI');await expect(executeStep('mention-one',s.api,s.io,gate(),signal())).rejects.toMatchObject({code:'invalid_input'});expect(s.sendMessage).not.toHaveBeenCalled();
 });
 it('group send SDK failure is one attempt and never retried',async()=>{
  const s=fixture('group','1','GUI');s.sendMessage.mockRejectedValue(new Error('PRIVATE_UID'));
  await expect(executeStep('send-result',s.api,s.io,gate(),signal())).rejects.toMatchObject({code:'sdk_error'});expect(s.sendMessage).toHaveBeenCalledTimes(1);expect(JSON.stringify(s.output)).not.toContain('PRIVATE_UID');
 });
 it('group send without receipt is unknown and never retried',async()=>{
  const s=fixture('1','1','GUI');s.sendMessage.mockResolvedValue({message:null,attachment:[]});
  await expect(executeStep('mention-one',s.api,s.io,gate(),signal())).rejects.toMatchObject({code:'missing_receipt'});expect(s.sendMessage).toHaveBeenCalledTimes(1);
 });
 it('send-result both is rejected before reading/sending; run separately',async()=>{
  const s=fixture('both');await expect(executeStep('send-result',s.api,s.io,gate(),signal())).rejects.toMatchObject({code:'invalid_input'});expect(s.sendMessage).not.toHaveBeenCalled();expect(s.getAllGroups).not.toHaveBeenCalled();
 });
});
