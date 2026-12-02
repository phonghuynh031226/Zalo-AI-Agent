import {afterEach,describe,expect,it,vi} from 'vitest';
import {loadConfig} from '../src/config.js';
import {Store} from '../src/db/store.js';
import {Orchestrator} from '../src/orchestrator.js';
import type {AiProvider,NormalizedMessage,ZaloGateway} from '../src/types.js';

const link='https://zalo.me/g/AbCdEf';
const message=(text:string,id:string,uid='owner-a'):NormalizedMessage=>({accountKey:'default',messageId:id,threadId:uid,senderUid:uid,threadType:'private',isSelf:false,receivedAt:Date.now(),text});
describe('join group through private owner chat',()=>{
 const stores:Store[]=[];
 afterEach(()=>{stores.forEach(s=>s.close());vi.useRealTimers();});
 function setup(overrides:Record<string,string>={}){
  const store=new Store(':memory:');stores.push(store);store.addOwner('a','A','owner-a','default');store.addOwner('b','B','owner-b','default');
  const config=loadConfig({GEMINI_API_KEY:'test',GEMINI_MODEL:'test',...overrides});
  const generate=vi.fn<AiProvider['generate']>().mockResolvedValue({kind:'text',text:'chat',usage:{}}),countTokens=vi.fn<AiProvider['countTokens']>().mockResolvedValue(1);
  const sendText=vi.fn<ZaloGateway['sendText']>().mockResolvedValue({status:'confirmed',remoteMessageId:'1'});
  const getGroupJoinPreview=vi.fn().mockResolvedValue({status:'ready',groupId:'3333333333333',name:'Nhóm Bếp',memberCount:3,approvalRequired:false});
  const joinGroup=vi.fn().mockResolvedValue({status:'joined'});
  const gateway={start:vi.fn(),stop:vi.fn(),sendText,getGroupJoinPreview,joinGroup} as unknown as ZaloGateway;
  const log=vi.fn();const orchestrator=new Orchestrator({store,config,provider:{generate,countTokens},gateway,log});
  return{store,config,generate,countTokens,sendText,getGroupJoinPreview,joinGroup,gateway,log,orchestrator};
 }
 it('auto joins and never sends raw link or group data to AI/history',async()=>{
  const s=setup();await s.orchestrator.handle(message(`Vào nhóm này ${link}`,'1'));
  expect(s.getGroupJoinPreview).toHaveBeenCalledTimes(1);expect(s.joinGroup).toHaveBeenCalledTimes(1);
  expect(s.sendText.mock.calls.at(-1)?.[1]).toContain('Nhóm 1');
  await s.orchestrator.handle(message('đồng ý','2'));expect(s.joinGroup).toHaveBeenCalledTimes(1);
  expect(s.sendText.mock.calls[0]?.[1]).toContain('Đã vào');
  expect(s.generate).not.toHaveBeenCalled();expect(s.countTokens).not.toHaveBeenCalled();
  await s.orchestrator.handle(message('Xin chào','3'));
  expect(JSON.stringify(s.generate.mock.calls)+JSON.stringify(s.log.mock.calls)).not.toMatch(/AbCdEf|Nhóm Bếp|3333333333333/);
  expect(await s.store.history(s.store.authorize(message('','x'))!,20)).not.toEqual(expect.arrayContaining([expect.objectContaining({text:expect.stringContaining(link)})]));
 });
 it('reports approval status with a stable group code',async()=>{
  const s=setup();s.joinGroup.mockResolvedValue({status:'approval_required'});await s.orchestrator.handle(message(link,'approval'));
  expect(s.sendText.mock.calls.at(-1)?.[1]).toContain('mã 1');expect(s.sendText.mock.calls.at(-1)?.[1]).toContain('chờ duyệt');
 });
 it('reports approval completed when a pending request is later observed as joined',async()=>{
  const s=setup();s.joinGroup.mockResolvedValue({status:'approval_required'});await s.orchestrator.handle(message(link,'approval'));
  s.gateway.checkGroupMembership=vi.fn().mockResolvedValue({status:'joined'});
  await s.orchestrator.handle(message(link,'approved'));
  expect(s.sendText.mock.calls.at(-1)?.[1]).toContain('đã được tham gia');
  expect(s.sendText.mock.calls.at(-1)?.[1]).toContain('đã duyệt');
 });
 it('accepts a Zalo rich-preview URL surrounded by group title text',async()=>{
  const s=setup();
  await s.orchestrator.handle(message(`TEST BOT ZALO AI AGENT — ${link}.`,'rich-preview'));
  expect(s.getGroupJoinPreview).toHaveBeenCalledTimes(1);expect(s.joinGroup).toHaveBeenCalledTimes(1);
  expect(s.generate).not.toHaveBeenCalled();
 });
 it.each(['hủy','không'])('standalone %s never initiates joining',async(answer)=>{
  const s=setup();await s.orchestrator.handle(message(answer,'2'));await s.orchestrator.handle(message('ok','3'));
  expect(s.joinGroup).not.toHaveBeenCalled();expect(s.generate).not.toHaveBeenCalled();
 });
 it('revocation while reading group info prevents auto join',async()=>{
  const s=setup();s.getGroupJoinPreview.mockImplementation(async()=>{s.store.blockCustomer('a');return{status:'ready',groupId:'3333333333333',name:'Bếp',memberCount:3,approvalRequired:false};});
  await s.orchestrator.handle(message(link,'1'));expect(s.joinGroup).not.toHaveBeenCalled();
 });
 it('stranger/group/self have no access; another customer cannot claim an already bound group',async()=>{
  const s=setup();await s.orchestrator.handle(message(link,'1'));
  await s.orchestrator.handle(message('ok','2','owner-b'));await s.orchestrator.handle(message(link,'3','stranger'));
  await s.orchestrator.handle({...message(link,'4'),threadType:'group'});await s.orchestrator.handle({...message(link,'5'),isSelf:true});
  expect(s.joinGroup).toHaveBeenCalledTimes(1);expect(s.getGroupJoinPreview).toHaveBeenCalledTimes(1);
  await s.orchestrator.handle(message('ok','6'));expect(s.joinGroup).toHaveBeenCalledTimes(1);
 });
 it('duplicates and repeated confirmation never join twice',async()=>{
  const s=setup();await s.orchestrator.handle(message(link,'1'));
  await Promise.all([s.orchestrator.handle(message('gửi','2')),s.orchestrator.handle(message('gửi','2')),s.orchestrator.handle(message('ok','3'))]);
  expect(s.joinGroup).toHaveBeenCalledTimes(1);
 });
 it('different groups get stable consecutive numbers',async()=>{
  const s=setup();await s.orchestrator.handle(message(link,'1'));s.getGroupJoinPreview.mockResolvedValue({status:'ready',groupId:'4444444444444',name:'Kho',memberCount:3,approvalRequired:false});
  await s.orchestrator.handle(message('https://zalo.me/g/Other','2'));expect(s.joinGroup).toHaveBeenCalledTimes(2);expect(s.sendText.mock.calls.at(-1)?.[1]).toContain('Nhóm 2');
 });
 it.each(['http://zalo.me/g/abc','https://zalo.me/g/abc?key=SECRET','https://zalo.me/g/abc https://zalo.me/g/def','https://zalo.me.evil/g/abc'])('invalid link stays local: %s',async(text)=>{
  const s=setup();await s.orchestrator.handle(message(text,'1'));expect(s.getGroupJoinPreview).not.toHaveBeenCalled();expect(s.generate).not.toHaveBeenCalled();expect(s.countTokens).not.toHaveBeenCalled();
 });
 it('unknown is reported and never automatically retried',async()=>{
  const s=setup();s.joinGroup.mockResolvedValue({status:'unknown'});await s.orchestrator.handle(message(link,'1'));await s.orchestrator.handle(message('ok','2'));await s.orchestrator.handle(message('ok','3'));
  expect(s.joinGroup).toHaveBeenCalledTimes(1);expect(s.sendText.mock.calls[0]?.[1]).toContain('chưa');
 });
 it('revocation after preview prevents execution',async()=>{
  const s=setup();s.store.blockCustomer('a');await s.orchestrator.handle(message(link,'1'));await s.orchestrator.handle(message('ok','2'));expect(s.joinGroup).not.toHaveBeenCalled();
 });
 it('restricted response blocks further active group joins',async()=>{
  const s=setup();s.joinGroup.mockResolvedValue({status:'restricted'});await s.orchestrator.handle(message(link,'1'));await s.orchestrator.handle(message('ok','2'));await s.orchestrator.handle(message(link,'3'));
  expect(s.joinGroup).toHaveBeenCalledTimes(1);expect(s.getGroupJoinPreview).toHaveBeenCalledTimes(1);expect(s.sendText.mock.calls.at(-1)?.[1]).toContain('tạm dừng');
 });
 it('customer daily cap is enforced before next operation',async()=>{
  const s=setup({GROUP_JOINS_PER_DAY:'1'});await s.orchestrator.handle(message(link,'1'));await s.orchestrator.handle(message('ok','2'));await s.orchestrator.handle(message(link,'3'));
  expect(s.getGroupJoinPreview).toHaveBeenCalledTimes(1);expect(s.sendText.mock.calls.at(-1)?.[1]).toContain('hạn mức');
 });
 it('a second owner cannot resubmit the same account/group after unknown',async()=>{
  const s=setup();s.joinGroup.mockResolvedValue({status:'unknown'});
  await s.orchestrator.handle(message(link,'1'));await s.orchestrator.handle(message(link,'2','owner-b'));
  await s.orchestrator.handle(message('ok','3'));await s.orchestrator.handle(message('ok','4','owner-b'));
  expect(s.joinGroup).toHaveBeenCalledTimes(1);
 });
 it.each(['https://zalo%2eme/g/AbCdEf','https://%7aalo.me/g/AbCdEf'])('normalized hostname stays local and never enters AI: %s',async(encoded)=>{
  const s=setup();await s.orchestrator.handle(message(encoded,'1'));
  expect(s.getGroupJoinPreview).toHaveBeenCalledTimes(1);expect(s.generate).not.toHaveBeenCalled();expect(s.countTokens).not.toHaveBeenCalled();
  await s.orchestrator.handle(message('hủy','2'));await s.orchestrator.handle(message('Chào','3'));
  expect(JSON.stringify(s.generate.mock.calls)).not.toContain(encoded);
 });
});
