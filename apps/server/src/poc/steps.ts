import { ThreadType, type API } from 'zca-js';
import { listGroupsAndMembers, selectGroupAndMembers } from './groups.js';
import type { OwnerProtection } from './owner-protection.js';
import { observeSession } from './observe.js';
import { consent, identifier, maskId, namePreview, observation, OperationGate, PocError, summarizeSend, type PocIO, type SafeFields } from './safety.js';

export const STEPS = ['list-groups','list-members','join-group-link','mention-one','mention-many','mention-all','friend-lookup','friend-request','friend-events','friend-accept','unfriend','send-result','session-watch','network-watch'] as const;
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
export async function executeStep(step: string, api: API, io: PocIO, gate: OperationGate, signal: AbortSignal, context: { ownerProtection?: OwnerProtection } = {}): Promise<void> {
  gate.setStage(step==='friend-request'||step==='friend-lookup'?'lookup':step==='friend-accept'?'accept_friend_request':step==='unfriend'?'unfriend':step==='join-group-link'?'join_group':step==='send-result'?'send_message':step.endsWith('watch')||step==='friend-events'?'observe':'load_group');
  switch (step) {
    case 'list-groups': case 'list-members':
      return listGroupsAndMembers(step,api,io,gate);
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
      const selected=await selectGroupAndMembers(api,io,gate);
      gate.setStage('send_message');
      const {id}=selected;
      let msg='PoC Zalo: ', mentions: {uid:string;pos:number;len:number}[];
      if(step === 'mention-all') {
        requireApi(api,['getOwnId']);
        const own=api.getOwnId(); // Local context getter, no HTTP.
        io.emit('mention_all_permissions',{isOwner:selected.creatorUid === own,isAdmin:selected.adminUids.includes(own),sendLocked:selected.sendLocked,permissionRequirementVerified:false});
        io.emit('mention_option',{index:0,name:'Tất cả thành viên nhóm thử'});
        if((await io.ask('Chọn 0 để tag TẤT CẢ nhóm thử, sau đó vẫn phải xác nhận GUI: ')).trim()!=='0')throw new PocError('cancelled');
        const label='@All'; mentions=[{uid:'-1',pos:msg.length,len:label.length}];msg+=label;
      } else {

        const count=step === 'mention-many'?2:1;
        const first=Number(await io.ask('Chọn chỉ số thành viên thử thứ nhất: '));
        const second=count === 2?Number(await io.ask('Chọn chỉ số thành viên thử thứ hai (khác người thứ nhất): ')):undefined;
        const choices=second === undefined?[first]:[first,second];
        if(choices.some(i=>!Number.isInteger(i) || i<1 || i>selected.members.length) || new Set(choices).size !== count) throw new PocError('invalid_input');
        mentions=choices.map((choice,i)=>{
          const member=selected.members[choice-1]!;identifier(member.id);
          const label=`@ThanhVien${i+1}`, entry={uid:member.id,pos:msg.length,len:label.length};msg+=`${label} `;return entry;
        });
      }
      msg+=' - kiem thu mention, khong phai thong bao van hanh.';
      // Annotation is local only. Inserting right-to-left preserves the source offsets.
      let annotatedText=msg;
      if(step!=='mention-all')for(const mention of [...mentions].reverse()){
        const name=selected.members.find(member=>member.id===mention.uid)?.name ?? '(không có tên)';
        const end=mention.pos+mention.len;
        annotatedText=annotatedText.slice(0,end)+' ('+name+')'+annotatedText.slice(end);
      }
      io.emit('send_preview',{scope:'group',group:selected.name,text:msg,annotatedText,previewNote:'text là chuỗi gửi nguyên vẹn; annotatedText thêm tên hồ sơ trong ngoặc để đối chiếu, phần chú giải không gửi lên Zalo. Tên hiển thị trên Zalo có thể khác chú giải từ hồ sơ.',tagAll:step==='mention-all',mentionCount:mentions.length,mentionNames:step==='mention-all'?'Tất cả':mentions.map(m=>selected.members.find(member=>member.id===m.uid)?.name ?? '(không có tên)').join(', ')});
      await consent(io,step === 'mention-all'?'Sẽ tag cả nhóm thử. Quyền tag-all chưa được PoC xác minh.':'Sẽ gửi một tin mention thật vào nhóm thử.');
      gate.setStage('send_message');
      receipt(io,await gate.send(()=>api.sendMessage({msg,mentions},id,ThreadType.Group)),'group_mention');
      await observation(io,'Người được nhắc đã nhận thông báo mention THẬT trên Zalo?');return;
    }
    case 'friend-lookup': {
      requireApi(api,['findUser']);
      const phone=(await io.ask('Nhập số điện thoại nick phụ qua stdin (ẩn): ')).trim();
      if(!/^\+?[0-9]{9,15}$/.test(phone)) throw new PocError('invalid_input');
      await observation(io,'Nick phụ đã tắt tìm theo số điện thoại trước phép thử?');
      const result=await gate.call(()=>api.findUser(phone),'lookup');
      io.emit('lookup_response',{uidMasked:maskId(result?.uid),hasUid:typeof result?.uid === 'string' && Boolean(result.uid),name:namePreview(result?.display_name || result?.zalo_name),hasAvatar:typeof result?.avatar === 'string',hasCover:typeof result?.cover === 'string'});
      if(!result?.uid) throw new PocError('sdk_error');return;
    }
    case 'friend-request': {
      requireApi(api,['findUser','sendFriendRequest']);
      const phone=(await io.ask('Nhập số điện thoại nick phụ qua stdin (ẩn): ')).trim();
      if(!/^\+?[0-9]{9,15}$/.test(phone)) throw new PocError('invalid_input');
      const found=await gate.call(()=>api.findUser(phone),'lookup');const uid=identifier(found?.uid ?? '');
      io.emit('friend_target',{uidMasked:maskId(uid),name:namePreview(found.display_name || found.zalo_name)});
      gate.setStage('send_friend_request');
      await consent(io,'Tối đa MỘT lời mời. Theo SDK, nếu nick này đã mời bot thì thao tác có thể thành CHẤP NHẬN lời mời; chỉ tiếp tục nếu bạn đồng ý cả trường hợp đó.');
      io.emit('friend_request_response',scalarResponse(await gate.call(()=>api.sendFriendRequest('PoC Zalo: loi moi tu tai khoan bot thu nghiem.',uid),'send_friend_request')));return;
    }
    case 'unfriend': {
      requireApi(api,['removeFriend']);
      if(!context.ownerProtection)throw new PocError('owner_check_failed');
      const uid=await target(io,'UID tài khoản của bạn cần thử xóa bạn');
      const check=context.ownerProtection.check(uid);
      io.emit('unfriend_owner_check',{available:check.available,protected:check.protected,uidMasked:maskId(uid)});
      // Exception is local to this PoC invocation; never changes authorization or bindings.
      const confirmOwner=async()=>{
        io.emit('unfriend_owner_warning',{stage:'unfriend',message:'CẢNH BÁO: UID này là chủ nhà hàng hoặc có binding. Sau khi xóa bạn, bot sẽ không còn nhắn riêng được cho tài khoản này; bạn phải kết bạn lại. Ngoại lệ chỉ cho PoC, không thu hồi quyền chủ và không sửa binding trong DB.'});
        if(await io.ask('Chỉ tiếp tục nếu đây là tài khoản của bạn và bạn chấp nhận hậu quả trên. Gõ đúng XOA CHU để xóa bạn; chữ khác sẽ hủy: ')!=='XOA CHU')throw new PocError('cancelled');
      };
      if(!check.available)io.emit('owner_db_unavailable',{message:'Chưa có bot.db để bảo vệ UID chủ. Chỉ tiếp tục với nick phụ bạn biết chắc, không dùng UID chủ nhà hàng.'});
      if(check.protected)await confirmOwner();
      else if((await io.ask('Xóa bạn với đúng UID đã nhập, không tự hoàn tác. Nhập XOA để xác nhận: ')).trim()!=='XOA')throw new PocError('cancelled');
      const result=await gate.call(async()=>{
        // If the UID became protected after ordinary XOA, require the stronger phrase now.
        if(context.ownerProtection!.check(uid).protected && !check.protected)await confirmOwner();
        return api.removeFriend(uid);
      });
      io.emit('unfriend_response',scalarResponse(result));
      await observation(io,'Bạn đã kiểm tra trên Zalo rằng hai nick không còn là bạn?');return;
    }
    case 'friend-accept': {
      requireApi(api,['acceptFriendRequest']);const uid=await target(io,'UID nick phụ đã gửi lời mời');
      await consent(io,'Chấp nhận lời mời từ đúng nick phụ bạn chỉ định.');
      io.emit('friend_accept_response',scalarResponse(await gate.call(()=>api.acceptFriendRequest(uid))));return;
    }
    case 'send-result': {
      requireApi(api,['sendMessage']);
      const mode=(await io.ask('Chọn private hoặc group; mỗi lần chỉ gửi MỘT tin (không còn both): ')).trim();
      if(!['private','group'].includes(mode)){
        io.emit('send_mode_invalid',{stage:'send_message',message:'Chỉ chọn private hoặc group. Muốn thử cả hai, chủ động chạy hai lần riêng; một lần không được gửi hai tin.'});
        throw new PocError('invalid_input');
      }
      const selected=mode==='group'?await selectGroupAndMembers(api,io,gate):undefined;
      const id=selected?.id ?? await target(io,'UID chat riêng');
      const text='PoC Zalo: kiem tra bien nhan.';
      io.emit('send_preview',{scope:mode,target:selected?.name ?? maskId(id),text,mentionCount:0});
      await consent(io,'Gửi đúng MỘT tin vào đích thử đã chọn, theo nội dung xem trước.');
      gate.setStage('send_message');
      receipt(io,await gate.send(()=>api.sendMessage(text,id,mode==='private'?ThreadType.User:ThreadType.Group)),mode);
      await observation(io,'Bạn đã nhìn thấy tin trên Zalo?');return;
    }
    case 'friend-events': case 'session-watch': case 'network-watch':
      io.emit('observation_started',{mode:step,reconnect:false});
      if(step === 'network-watch') io.emit('manual_network_step',{instruction:'Đợi listener_connected rồi ngắt mạng thủ công. PoC dừng ở lần ngắt/lỗi đầu, không tự reconnect.'});
      await observeSession(api,io,signal,step === 'friend-events');return;
    default: throw new PocError('unknown_step');
  }
}
