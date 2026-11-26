import { ThreadType, type API } from 'zca-js';
import { observeSession } from './observe.js';
import { consent, identifier, maskId, namePreview, observation, OperationGate, PocError, summarizeSend, type PocIO, type SafeFields } from './safety.js';

export const STEPS = ['list-groups','list-members','join-group-link','mention-one','mention-many','mention-all','friend-lookup','friend-request','friend-events','friend-accept','send-result','session-watch','network-watch'] as const;
export type Step = typeof STEPS[number];
function requireApi(api: API, names: (keyof API)[]): void {
  if (names.some(name=>typeof api[name] !== 'function')) throw new PocError('api_not_found');
}
async function target(io: PocIO, kind: string): Promise<string> { return identifier((await io.ask(`Nhập ${kind} của đích THỬ qua stdin (ẩn): `)).trim()); }
function trialLink(value: string): string {
  let link: URL;
  try { link=new URL(value); } catch { throw new PocError('invalid_input'); }
  if(link.protocol !== 'https:' || link.hostname !== 'zalo.me' || !/^\/g\/[A-Za-z0-9]+\/?$/.test(link.pathname) || link.username || link.password || link.search || link.hash) throw new PocError('invalid_input');
  return link.href;
}
function receipt(io: PocIO, raw: unknown, scope: string): void {
  const summary=summarizeSend(raw); io.emit('send_response',{scope,...summary});
  if (!summary.idUsable) throw new PocError('missing_receipt');
}
function scalarResponse(raw: unknown): SafeFields { return {responseType:raw === null ? 'null' : typeof raw,emptyString:raw === ''}; }
async function getTrialGroup(api: API, io: PocIO, gate: OperationGate) {
  const value=(await io.ask('Nhập ID hoặc link https://zalo.me/g/... của nhóm THỬ qua stdin (ẩn): ')).trim();
  let id: string, info;
  if (/^\d+$/.test(value)) {
    requireApi(api,['getGroupInfo']);id=identifier(value);
    const response=await gate.call(()=>api.getGroupInfo(id));info=response?.gridInfoMap?.[id];
  } else {
    requireApi(api,['getGroupLinkInfo']);const link=trialLink(value);
    info=await gate.call(()=>api.getGroupLinkInfo({link}));id=identifier(info.groupId);
  }
  if (!info || !Array.isArray(info.currentMems)) throw new PocError('incomplete_members');
  io.emit('trial_group',{name:namePreview(info.name),memberCount:Number.isSafeInteger(info.totalMember)?info.totalMember:-1,hasMore:info.hasMoreMember !== 0});
  return {id,info};
}
function groupRows(io: PocIO, members: {id:string;dName:string;zaloName:string}[]): void {
  members.slice(0,20).forEach((m,i)=>io.emit('member',{index:i+1,uidMasked:maskId(m.id),name:namePreview(m.dName || m.zaloName),hasDisplayName:Boolean(m.dName || m.zaloName)}));
  io.emit('member_sample',{shown:Math.min(members.length,20),returned:members.length,complete:false});
}
export async function executeStep(step: string, api: API, io: PocIO, gate: OperationGate, signal: AbortSignal): Promise<void> {
  switch (step) {
    case 'list-groups': {
      requireApi(api,['getAllGroups','getGroupInfo']);
      const all=await gate.call(()=>api.getAllGroups());
      const ids=Object.keys(all.gridVerMap ?? {});
      if (!ids.length) {io.emit('groups_summary',{total:0,requested:0,truncated:false});return;}
      // One batch read, bounded; no pagination or third call for member profiles.
      const selected=ids.slice(0,50);
      const info=await gate.call(()=>api.getGroupInfo(selected));
      selected.forEach((id,i)=>{
        const g=info.gridInfoMap?.[id];
        if(g) io.emit('group',{index:i+1,name:namePreview(g.name),memberCount:Number.isSafeInteger(g.totalMember)?g.totalMember:-1});
      });
      io.emit('groups_summary',{total:ids.length,requested:selected.length,truncated:ids.length>selected.length});
      const choice=Number(await io.ask('Chọn chỉ số nhóm THỬ trong danh sách trên để xem thành viên: '));
      if(!Number.isInteger(choice) || choice < 1 || choice > selected.length) throw new PocError('invalid_input');
      const g=info.gridInfoMap?.[selected[choice-1]!];
      if(!g || !Array.isArray(g.currentMems)) throw new PocError('incomplete_members');
      groupRows(io,g.currentMems);
      io.emit('member_data',{hasMore:g.hasMoreMember !== 0,hasNames:g.currentMems.some(m=>Boolean(m.dName || m.zaloName)),memberIdsCount:Array.isArray(g.memberIds)?g.memberIds.length:-1});
      return;
    }
    case 'list-members': {
      requireApi(api,['getGroupMembersInfo']);
      const {info}=await getTrialGroup(api,io,gate);
      const memberIds='memberIds' in info && Array.isArray(info.memberIds) ? info.memberIds : info.currentMems.map(member=>member.id);
      if(!memberIds.length) throw new PocError('incomplete_members');
      const ids=memberIds.slice(0,50).map(identifier);
      const profiles=await gate.call(()=>api.getGroupMembersInfo(ids));
      const returned=Object.values(profiles.profiles ?? {});
      ids.forEach((id,index)=>{
        const member=returned.find(profile=>profile.id === id);
        if(member) io.emit('member',{index:index+1,uidMasked:maskId(member.id || id),name:namePreview(member.displayName || member.zaloName),hasDisplayName:Boolean(member.displayName || member.zaloName)});
      });
      io.emit('member_profiles',{requested:ids.length,returned:returned.length,total:info.totalMember,truncated:memberIds.length>ids.length,hasMore:info.hasMoreMember !== 0});
      return;
    }
    case 'join-group-link': {
      requireApi(api,['getGroupLinkInfo','joinGroupLink']);
      const link=trialLink((await io.ask('Nhập link nhóm THỬ qua stdin (ẩn): ')).trim());
      const info=await gate.call(()=>api.getGroupLinkInfo({link}));
      io.emit('join_preview',{name:namePreview(info.name),approvalEnabled:info.setting?.joinAppr === 1,memberCount:Number.isSafeInteger(info.totalMember)?info.totalMember:-1});
      await consent(io,'Thao tác gửi yêu cầu tham gia nhóm thử; có thể phải chờ quản trị duyệt.');
      const result=await gate.call(()=>api.joinGroupLink(link));
      io.emit('join_response',scalarResponse(result));
      await observation(io,'Bạn đã thấy bot là thành viên nhóm trên Zalo chưa?'); return;
    }
    case 'mention-one': case 'mention-many': case 'mention-all': {
      requireApi(api,['sendMessage']);
      const {id,info}=await getTrialGroup(api,io,gate);
      let msg='PoC Zalo: ', mentions: {uid:string;pos:number;len:number}[];
      if(step === 'mention-all') {
        requireApi(api,['getOwnId']);
        const own=api.getOwnId(); // Local context getter, no HTTP.
        io.emit('mention_all_permissions',{isOwner:info.creatorId === own,isAdmin:info.adminIds?.includes(own) ?? false,sendLocked:info.setting?.lockSendMsg === 1,permissionRequirementVerified:false});
        const label='@TatCa'; mentions=[{uid:'-1',pos:msg.length,len:label.length}];msg+=label;
      } else {
        groupRows(io,info.currentMems);
        const count=step === 'mention-many'?2:1;
        const first=Number(await io.ask('Chọn chỉ số thành viên thử thứ nhất: '));
        const second=count === 2?Number(await io.ask('Chọn chỉ số thành viên thử thứ hai (khác người thứ nhất): ')):undefined;
        const choices=second === undefined?[first]:[first,second];
        if(choices.some(i=>!Number.isInteger(i) || i<1 || i>Math.min(info.currentMems.length,20)) || new Set(choices).size !== count) throw new PocError('invalid_input');
        mentions=choices.map((choice,i)=>{
          const member=info.currentMems[choice-1]!;identifier(member.id);
          const label=`@ThanhVien${i+1}`, entry={uid:member.id,pos:msg.length,len:label.length};msg+=`${label} `;return entry;
        });
      }
      msg+=' - kiem thu mention, khong phai thong bao van hanh.';
      await consent(io,step === 'mention-all'?'Sẽ tag cả nhóm thử. Quyền tag-all chưa được PoC xác minh.':'Sẽ gửi một tin mention thật vào nhóm thử.');
      receipt(io,await gate.call(()=>api.sendMessage({msg,mentions},id,ThreadType.Group)),'group_mention');
      await observation(io,'Người được nhắc đã nhận thông báo mention THẬT trên Zalo?');return;
    }
    case 'friend-lookup': {
      requireApi(api,['findUser']);
      const phone=(await io.ask('Nhập số điện thoại nick phụ qua stdin (ẩn): ')).trim();
      if(!/^\+?[0-9]{9,15}$/.test(phone)) throw new PocError('invalid_input');
      await observation(io,'Nick phụ đã tắt tìm theo số điện thoại trước phép thử?');
      const result=await gate.call(()=>api.findUser(phone));
      io.emit('lookup_response',{uidMasked:maskId(result?.uid),hasUid:typeof result?.uid === 'string' && Boolean(result.uid),name:namePreview(result?.display_name || result?.zalo_name),hasAvatar:typeof result?.avatar === 'string',hasCover:typeof result?.cover === 'string'});
      if(!result?.uid) throw new PocError('sdk_error');return;
    }
    case 'friend-request': {
      requireApi(api,['findUser','sendFriendRequest']);
      const phone=(await io.ask('Nhập số điện thoại nick phụ qua stdin (ẩn): ')).trim();
      if(!/^\+?[0-9]{9,15}$/.test(phone)) throw new PocError('invalid_input');
      const found=await gate.call(()=>api.findUser(phone));const uid=identifier(found?.uid ?? '');
      io.emit('friend_target',{uidMasked:maskId(uid),name:namePreview(found.display_name || found.zalo_name)});
      await consent(io,'Tối đa MỘT lời mời. Theo SDK, nếu nick này đã mời bot thì thao tác có thể thành CHẤP NHẬN lời mời; chỉ tiếp tục nếu bạn đồng ý cả trường hợp đó.');
      io.emit('friend_request_response',scalarResponse(await gate.call(()=>api.sendFriendRequest('PoC Zalo: loi moi tu tai khoan bot thu nghiem.',uid))));return;
    }
    case 'friend-accept': {
      requireApi(api,['acceptFriendRequest']);const uid=await target(io,'UID nick phụ đã gửi lời mời');
      await consent(io,'Chấp nhận lời mời từ đúng nick phụ bạn chỉ định.');
      io.emit('friend_accept_response',scalarResponse(await gate.call(()=>api.acceptFriendRequest(uid))));return;
    }
    case 'send-result': {
      requireApi(api,['sendMessage']);
      const mode=(await io.ask('Chọn private / group / both (both cần biết ID nhóm, không dùng link): ')).trim();
      if(!['private','group','both'].includes(mode)) throw new PocError('invalid_input');
      if(mode !== 'both') {
        const id=mode === 'private'?await target(io,'UID chat riêng'):(await getTrialGroup(api,io,gate)).id;
        await consent(io,'Gửi đúng MỘT tin vào đích thử đã chỉ định.');
        receipt(io,await gate.call(()=>api.sendMessage('PoC Zalo: kiem tra bien nhan.',id,mode === 'private'?ThreadType.User:ThreadType.Group)),mode);
        await observation(io,'Bạn đã nhìn thấy tin trên Zalo?');return;
      }
      const uid=await target(io,'UID chat riêng'),group=await target(io,'ID nhóm');
      await consent(io,'Sẽ gửi đúng một tin riêng và một tin nhóm thử, dừng ngay nếu kết quả đầu không rõ.');
      receipt(io,await gate.call(()=>api.sendMessage('PoC Zalo: kiem tra bien nhan chat rieng.',uid,ThreadType.User)),'private');
      receipt(io,await gate.call(()=>api.sendMessage('PoC Zalo: kiem tra bien nhan nhom thu.',group,ThreadType.Group)),'group');
      await observation(io,'Bạn đã nhìn thấy cả hai tin trên Zalo?');return;
    }
    case 'friend-events': case 'session-watch': case 'network-watch':
      io.emit('observation_started',{mode:step,reconnect:false});
      if(step === 'network-watch') io.emit('manual_network_step',{instruction:'Đợi listener_connected rồi ngắt mạng thủ công. PoC dừng ở lần ngắt/lỗi đầu, không tự reconnect.'});
      await observeSession(api,io,signal,step === 'friend-events');return;
    default: throw new PocError('unknown_step');
  }
}
