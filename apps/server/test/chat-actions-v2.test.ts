import {afterEach,describe,expect,it,vi} from 'vitest';
import {Store} from '../src/db/store.js';
import {Orchestrator} from '../src/orchestrator.js';
import {loadConfig} from '../src/config.js';
import type {AiProvider,NormalizedMessage,ZaloGateway} from '../src/types.js';
const msg=(text:string,id:string):NormalizedMessage=>({text,messageId:id,senderUid:'owner',threadId:'owner',threadType:'private',isSelf:false,accountKey:'default',receivedAt:Date.now()});
describe('approved automatic Zalo chat actions',()=>{
 const stores:Store[]=[];afterEach(()=>{stores.forEach(s=>s.close());vi.useRealTimers();});
 function setup(env:Record<string,string>={}){
  const store=new Store(':memory:');stores.push(store);store.addOwner('a','A','owner','default');
  const generate=vi.fn<AiProvider['generate']>().mockResolvedValue({kind:'text',text:'chat',usage:{}}),countTokens=vi.fn<AiProvider['countTokens']>().mockResolvedValue(1);
  const sendText=vi.fn<ZaloGateway['sendText']>().mockResolvedValue({status:'confirmed',remoteMessageId:'1'});
  const getGroupJoinPreview=vi.fn().mockResolvedValue({status:'ready',groupId:'3333333333333',name:'Bếp',memberCount:3,approvalRequired:false}),joinGroup=vi.fn().mockResolvedValue({status:'joined'});
  const lookupContact=vi.fn().mockResolvedValue({status:'found',uid:'1111111111111',name:'Hùng'}),requestContact=vi.fn().mockResolvedValue({status:'requested'});
  const getGroupMembers=vi.fn().mockResolvedValue({status:'ready',botMember:true,complete:true,members:[{uid:'1111111111111',name:'Trần Văn Hùng'},{uid:'2222222222222',name:'An'}]});
  const sendGroupText=vi.fn().mockResolvedValue({status:'confirmed',remoteMessageId:'2'});
  const gateway={start:vi.fn(),stop:vi.fn(),sendText,getGroupJoinPreview,joinGroup,lookupContact,requestContact,getGroupMembers,sendGroupText};
  const config=loadConfig({GEMINI_API_KEY:'test',GEMINI_MODEL:'test',...env});
  const orchestrator=new Orchestrator({store,gateway,provider:{generate,countTokens},config});
  return{store,generate,countTokens,sendText,getGroupJoinPreview,joinGroup,lookupContact,requestContact,getGroupMembers,sendGroupText,config,gateway,orchestrator};
 }
 it('bare invite immediately joins and reports a stable local group number',async()=>{
  const s=setup();await s.orchestrator.handle(msg('https://zalo.me/g/abc','1'));
  expect(s.joinGroup).toHaveBeenCalledTimes(1);expect(s.sendText.mock.calls.at(-1)?.[1]).toContain('Nhóm 1');
  await s.orchestrator.handle(msg('https://zalo.me/g/abc','2'));expect(s.joinGroup).toHaveBeenCalledTimes(1);
  expect(s.generate).not.toHaveBeenCalled();
 });
 it('bare Vietnamese phone looks up and requests once without AI or storing raw phone in history',async()=>{
  const s=setup();await s.orchestrator.handle(msg('0912345678','1'));await s.orchestrator.handle(msg('0912345678','1'));
  expect(s.lookupContact).toHaveBeenCalledTimes(1);expect(s.requestContact).toHaveBeenCalledTimes(1);expect(s.generate).not.toHaveBeenCalled();
  expect(s.sendText.mock.calls.at(-1)?.[1]).toContain('lời mời');await s.orchestrator.handle(msg('Xin chào','2'));
  expect(JSON.stringify(s.generate.mock.calls)).not.toMatch(/0912345678|1111111111111/);
 });
 it('store manager can chat but cannot send a friend request',async()=>{
  const s=setup();s.store.addStoreManager('a','manager','default');
  await s.orchestrator.handle({...msg('0912345678','manager-phone'),senderUid:'manager',threadId:'manager'});
  expect(s.lookupContact).not.toHaveBeenCalled();expect(s.requestContact).not.toHaveBeenCalled();
  expect(s.sendText.mock.calls.at(-1)?.[1]).toContain('không được gửi lời mời kết bạn');
  await s.orchestrator.handle({...msg('Nhắn nhóm 1: kiểm hàng','manager-group'),senderUid:'manager',threadId:'manager'});
  expect(s.generate).not.toHaveBeenCalled();
 });
 it('understands natural group list and name queries without Gemini',async()=>{
  const s=setup();await s.orchestrator.handle(msg('https://zalo.me/g/abc','join'));await s.orchestrator.handle(msg('Danh sách nhóm đang có','list'));await s.orchestrator.handle(msg('Nhóm 1 tên gì','name'));
  expect(s.generate).not.toHaveBeenCalled();expect(s.sendText.mock.calls.map(call=>String(call[1])).join('\n')).toContain('Nhóm 1');
 });
 it('accepts a phone number surrounded by a Zalo contact preview title',async()=>{
  const s=setup();
  await s.orchestrator.handle(msg('Nguyễn Văn Hùng — 0912 345 678','phone-preview'));
  expect(s.lookupContact).toHaveBeenCalledTimes(1);expect(s.requestContact).toHaveBeenCalledTimes(1);expect(s.generate).not.toHaveBeenCalled();
 });
 it('immediate group command defaults to structured all mention without confirmation',async()=>{
  const s=setup();await s.orchestrator.handle(msg('https://zalo.me/g/abc','1'));await s.orchestrator.handle(msg('Nhắn ngay nhóm 1: chuẩn bị nguyên liệu sớm','2'));
  expect(s.sendGroupText).toHaveBeenCalledTimes(1);expect(s.sendGroupText.mock.calls[0]?.[1]).toMatchObject({text:'chuẩn bị nguyên liệu sớm',tagAll:true,memberUids:[]});
 });
 it('explicit unique member name resolves actual UID and never also tags all',async()=>{
  const s=setup();await s.orchestrator.handle(msg('https://zalo.me/g/abc','1'));await s.orchestrator.handle(msg('Nhắn ngay nhóm 1, tag Hùng: 9h lau sàn','2'));
  expect(s.sendGroupText).toHaveBeenCalledTimes(1);expect(s.sendGroupText.mock.calls[0]?.[1]).toMatchObject({text:'9h lau sàn',tagAll:false,memberUids:['1111111111111']});
 });
 it('accepts a one-word tag name without a colon separator',async()=>{
  const s=setup();await s.orchestrator.handle(msg('https://zalo.me/g/abc','1'));await s.orchestrator.handle(msg('nhắn nhóm 1 tag Hùng lau sàn','2'));
  expect(s.sendGroupText).toHaveBeenCalledTimes(1);expect(s.sendGroupText.mock.calls[0]?.[1]).toMatchObject({text:'lau sàn',tagAll:false,memberUids:['1111111111111']});
 });
 it('tomorrow delivery time is separate from content; creates group schedule without sending now',async()=>{
  const s=setup();await s.orchestrator.handle(msg('https://zalo.me/g/abc','1'));await s.orchestrator.handle(msg('8h ngày mai nhắn vô nhóm 1 chuẩn bị nguyên liệu sớm','2'));
  expect(s.sendGroupText).not.toHaveBeenCalled();expect(s.sendText.mock.calls.at(-1)?.[1]).toContain('Đã đặt lịch');
  await s.orchestrator.handle(msg('/lich','3'));expect(s.sendText.mock.calls.at(-1)?.[1]).toContain('Nhóm 1');
 });
 it('ambiguous names ask once, selection uses actual UID and remembers alias',async()=>{
  const s=setup();s.getGroupMembers.mockResolvedValue({status:'ready',botMember:true,complete:true,members:[{uid:'1111111111111',name:'Trần Văn Hùng'},{uid:'2222222222222',name:'Nguyễn Hùng'}]});
  await s.orchestrator.handle(msg('https://zalo.me/g/abc','1'));await s.orchestrator.handle(msg('Nhắn ngay nhóm 1 tag Hùng: lau sàn','2'));
  expect(s.sendGroupText).not.toHaveBeenCalled();expect(s.sendText.mock.calls.at(-1)?.[1]).toContain('Chọn đúng người');
  await s.orchestrator.handle(msg('2','3'));expect(s.sendGroupText.mock.calls[0]?.[1]).toMatchObject({tagAll:false,memberUids:['2222222222222']});
  await s.orchestrator.handle(msg('Nhắn nhóm 1 tag Hùng: kiểm hàng','4'));expect(s.sendGroupText).toHaveBeenCalledTimes(2);
 });
 it('AI suggests only real candidate keys, asks when nickname identity is uncertain, no UID/body to AI',async()=>{
  const s=setup();s.generate.mockResolvedValue({kind:'tools',calls:[{name:'member_candidates',args:{ids:['999','2']}}],usage:{}});
  await s.orchestrator.handle(msg('https://zalo.me/g/abc','1'));await s.orchestrator.handle(msg('Nhắn nhóm 1 tag Bống: PRIVATE_BODY','2'));
  expect(s.generate).toHaveBeenCalledTimes(1);expect(JSON.stringify(s.generate.mock.calls)).not.toMatch(/1111111111111|2222222222222|PRIVATE_BODY|3333333333333/);
  expect(s.sendGroupText).not.toHaveBeenCalled();await s.orchestrator.handle(msg('1','3'));
  expect(s.sendGroupText.mock.calls[0]?.[1]).toMatchObject({memberUids:['2222222222222'],text:'PRIVATE_BODY'});
 });
 it('a new invite during name clarification never gets sent as group content',async()=>{
  const s=setup();await s.orchestrator.handle(msg('https://zalo.me/g/abc','1'));await s.orchestrator.handle(msg('Nhắn nhóm 1 tag Bống: lau sàn','2'));
  s.getGroupJoinPreview.mockResolvedValue({status:'ready',groupId:'4444444444444',name:'Kho',memberCount:3,approvalRequired:false});
  await s.orchestrator.handle(msg('https://zalo.me/g/xyz','3'));expect(s.sendGroupText).not.toHaveBeenCalled();
  await s.orchestrator.handle(msg('1','4'));expect(s.sendGroupText).not.toHaveBeenCalled();
 });
 it('day/hour missing asks; short time clarification schedules without changing content',async()=>{
  const s=setup();await s.orchestrator.handle(msg('https://zalo.me/g/abc','1'));await s.orchestrator.handle(msg('8h nhắn nhóm 1: kiểm hàng','2'));
  expect(s.sendGroupText).not.toHaveBeenCalled();expect(s.sendText.mock.calls.at(-1)?.[1]).toContain('ngày và giờ');
  await s.orchestrator.handle(msg('ngày mai','3'));expect(s.sendText.mock.calls.at(-1)?.[1]).toContain('Đã đặt lịch');
 });
 it('scheduled group job executes once at Vietnam time and appears in /lich',async()=>{
  vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-27T10:00:00+07:00'));const s=setup();
  await s.orchestrator.handle(msg('https://zalo.me/g/abc','1'));await s.orchestrator.handle(msg('8h ngày mai nhắn vô nhóm 1 chuẩn bị nguyên liệu sớm','2'));
  const c=s.store.authorize(msg('','x'))!,jobs=s.store.zaloActions.list(c);
  expect(jobs[0]?.runAt).toBe(Date.parse('2026-11-28T08:00:00+07:00'));
  await s.orchestrator.tickGroups(new AbortController().signal);expect(s.sendGroupText).not.toHaveBeenCalled();
  vi.setSystemTime(new Date('2026-11-28T08:00:00+07:00'));
  await Promise.all([s.orchestrator.tickGroups(new AbortController().signal),s.orchestrator.tickGroups(new AbortController().signal)]);
  expect(s.sendGroupText).toHaveBeenCalledTimes(1);expect(s.store.zaloActions.list(c)).toEqual([]);
 });
 it('leaving member cancels scheduled send instead of replacing with all',async()=>{
  vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-27T10:00:00+07:00'));const s=setup();
  await s.orchestrator.handle(msg('https://zalo.me/g/abc','1'));await s.orchestrator.handle(msg('8h ngày mai nhắn nhóm 1 tag Hùng: kiểm hàng','2'));
  s.getGroupMembers.mockResolvedValue({status:'ready',botMember:true,complete:true,members:[{uid:'2222222222222',name:'An'}]});vi.setSystemTime(new Date('2026-11-28T08:00:00+07:00'));
  await s.orchestrator.tickGroups(new AbortController().signal);expect(s.sendGroupText).not.toHaveBeenCalled();expect(s.sendText.mock.calls.at(-1)?.[1]).toContain('không xác minh');
 });
 it('cancel group schedule through existing /huy-lich command',async()=>{
  const s=setup();await s.orchestrator.handle(msg('https://zalo.me/g/abc','1'));await s.orchestrator.handle(msg('8h ngày mai nhắn nhóm 1: kiểm hàng','2'));
  const c=s.store.authorize(msg('','x'))!,id=s.store.zaloActions.list(c)[0]!.id;
  await s.orchestrator.handle(msg('/huy-lich '+id,'3'));expect(s.store.zaloActions.list(c)).toEqual([]);expect(s.sendGroupText).not.toHaveBeenCalled();
 });
 it('unknown phone request is not sent again on a repeated phone',async()=>{
  const s=setup();s.requestContact.mockResolvedValue({status:'unknown'});await s.orchestrator.handle(msg('0912345678','1'));await s.orchestrator.handle(msg('+84912345678','2'));
  expect(s.requestContact).toHaveBeenCalledTimes(1);expect(s.generate).not.toHaveBeenCalled();
 });
 it('group cap prevents additional sends and a revoked owner cannot send',async()=>{
  const s=setup({GROUP_MESSAGES_PER_DAY:'1'});await s.orchestrator.handle(msg('https://zalo.me/g/abc','1'));
  await s.orchestrator.handle(msg('Nhắn nhóm 1: một','2'));await s.orchestrator.handle(msg('Nhắn nhóm 1: hai','3'));expect(s.sendGroupText).toHaveBeenCalledTimes(1);expect(s.sendText.mock.calls.at(-1)?.[1]).toContain('hạn mức');
  s.store.blockCustomer('a');await s.orchestrator.handle(msg('Nhắn nhóm 1: ba','4'));expect(s.sendGroupText).toHaveBeenCalledTimes(1);
 });
 it('incomplete roster never treats one matching name as globally unique',async()=>{
  const s=setup();s.getGroupMembers.mockResolvedValue({status:'ready',botMember:true,complete:false,members:[{uid:'1111111111111',name:'Hùng'}]});
  await s.orchestrator.handle(msg('https://zalo.me/g/abc','1'));await s.orchestrator.handle(msg('Nhắn nhóm 1 tag Hùng: kiểm hàng','2'));
  expect(s.sendGroupText).not.toHaveBeenCalled();expect(s.sendText.mock.calls.at(-1)?.[1]).toContain('Chọn đúng người');
 });
 it('phone in tag request and formatted phone in profile name never reaches hint AI',async()=>{
  const s=setup();s.getGroupMembers.mockResolvedValue({status:'ready',botMember:true,complete:true,members:[{uid:'1111111111111',name:'Hùng0912 345 678'}]});
  await s.orchestrator.handle(msg('https://zalo.me/g/abc','1'));await s.orchestrator.handle(msg('Nhắn nhóm 1 tag 0912345678: kiểm hàng','2'));
  expect(JSON.stringify(s.generate.mock.calls)).not.toMatch(/0912345678|0912 345 678/);expect(s.sendGroupText).not.toHaveBeenCalled();
  await s.orchestrator.handle(msg('Nhắn nhóm 1 tag Bống: kiểm hàng','3'));expect(JSON.stringify(s.generate.mock.calls)).not.toMatch(/0912345678|0912 345 678/);
 });
 it('invite awaiting approval is never automatically resubmitted',async()=>{
  const s=setup();s.joinGroup.mockResolvedValue({status:'approval_required'});await s.orchestrator.handle(msg('https://zalo.me/g/abc','1'));await s.orchestrator.handle(msg('https://zalo.me/g/abc','2'));
  expect(s.joinGroup).toHaveBeenCalledTimes(1);
 });
 it('link placed after tag never reaches name-matching AI',async()=>{
  const s=setup();await s.orchestrator.handle(msg('https://zalo.me/g/abc','1'));await s.orchestrator.handle(msg('Nhắn nhóm 1: kiểm hàng tag https://zalo.me/g/PRIVATE','2'));
  expect(JSON.stringify(s.generate.mock.calls)).not.toContain('https://zalo.me/g/PRIVATE');expect(s.sendGroupText).not.toHaveBeenCalled();
 });
 it('explicit group zero is rejected instead of selecting the only bound group',async()=>{
  const s=setup();await s.orchestrator.handle(msg('https://zalo.me/g/abc','1'));await s.orchestrator.handle(msg('Nhắn nhóm 0: kiểm hàng','2'));
  expect(s.sendGroupText).not.toHaveBeenCalled();
 });
 it('Vietnamese names differing in marks and stale aliases never silently switch identity',async()=>{
  const s=setup();await s.orchestrator.handle(msg('https://zalo.me/g/abc','1'));
  s.getGroupMembers.mockResolvedValue({status:'ready',botMember:true,complete:true,members:[{uid:'1111111111111',name:'Hưng'}]});
  await s.orchestrator.handle(msg('Nhắn nhóm 1 tag Hùng: lau sàn','2'));expect(s.sendGroupText).not.toHaveBeenCalled();
  await s.orchestrator.handle(msg('1','3'));expect(s.sendGroupText).toHaveBeenCalledTimes(1);
  s.getGroupMembers.mockResolvedValue({status:'ready',botMember:true,complete:true,members:[{uid:'2222222222222',name:'Hùng'}]});
  await s.orchestrator.handle(msg('Nhắn nhóm 1 tag Hùng: kiểm hàng','4'));expect(s.sendGroupText).toHaveBeenCalledTimes(1);
 });
 it.each(['Nhắn nhóm 7654321: kiểm hàng','Nhắn nhóm 1 tag'])('incomplete tag or oversized explicit target never defaults to all/only group: %s',async(text)=>{
  const s=setup();await s.orchestrator.handle(msg('https://zalo.me/g/abc','1'));await s.orchestrator.handle(msg(text,'2'));expect(s.sendGroupText).not.toHaveBeenCalled();
 });
});
