import type {Store} from '../db/store.js';
import {JoinGuardError} from '../db/group-join-store.js';
import type {Config} from '../config.js';
import type {SafeLog,TurnContext,ZaloGateway} from '../types.js';
import type {JoinIntent} from '../zalo/group-link.js';
const HELP='Gửi riêng một link nhóm dạng https://zalo.me/g/<mã>. Tôi sẽ tham gia ngay và báo kết quả, không cần xác nhận. Không kèm query/hash hoặc link thứ hai.';
const UNKNOWN='Kết quả tham gia chưa xác minh được, có thể đang chờ duyệt. Anh/chị kiểm tra trực tiếp trên Zalo; tôi không tự gửi lại yêu cầu.';
export class ChatGroupJoin{
 constructor(private readonly store:Store,private readonly gateway:ZaloGateway,private readonly config:Config,private readonly log?:SafeLog){}
 async handle(c:TurnContext,intent:JoinIntent,signal:AbortSignal):Promise<string>{
  if(intent.kind!=='link')return intent.kind==='cancel'?'Không có thao tác vào nhóm chờ xác nhận. Link mới sẽ được thực hiện ngay.':HELP;
  if(!this.gateway.getGroupJoinPreview||!this.gateway.joinGroup)return'Tính năng vào nhóm chưa sẵn sàng.';
  const limits={customer:this.config.groupJoinsPerDay,system:this.config.groupJoinsSystemPerDay};
  let groupId:string|undefined;
  const canSend=()=>!signal.aborted&&this.store.isActive(c)&&!this.store.groupJoins.isPaused(c.accountKey)&&!this.store.zaloActions.paused(c.accountKey)&&(!groupId||this.store.zaloActions.canBind(c,groupId));
  const target={...c,canSend};
  try{
   this.store.groupJoins.guard(c,limits);
   const preview=await this.gateway.getGroupJoinPreview(target,intent.link);
   if(preview.status==='restricted'){this.store.groupJoins.openBreaker(c.accountKey);this.store.zaloActions.pause(c.accountKey);return'Zalo có dấu hiệu hạn chế. Tôi đã tạm dừng thao tác chủ động; cần Admin kiểm tra.';}
   if(preview.status!=='ready')return'Không đọc được thông tin nhóm. Chưa gửi yêu cầu tham gia; anh/chị kiểm tra link trên Zalo.';
   groupId=preview.groupId;
   if(!this.store.zaloActions.canBind(c,groupId))return'Nhóm này đã thuộc khách hàng khác, không thể gán hoặc thao tác.';
   const bound=this.store.zaloActions.groups(c).find(g=>g.groupId===groupId);
   if(bound&&!this.gateway.checkGroupMembership)return `Nhóm này đã có mã Nhóm ${bound.number} (${bound.name}); không gửi lại yêu cầu tham gia.`;
   if(this.gateway.checkGroupMembership){
    const membership=await this.gateway.checkGroupMembership(target,groupId);
    if(membership.status==='joined'&&canSend()){
     const approvalCompleted=this.store.groupJoins.approvalPending(c.accountKey,groupId);
     this.store.groupJoins.verifiedMember(c.accountKey,groupId);
     const group=this.store.zaloActions.bind(c,groupId,preview.name);
     return approvalCompleted
      ?`Bạn đã được tham gia Nhóm ${group.number} (${group.name}); nhóm có mã ${group.number}. Trạng thái: đã duyệt.`
      :`Đã ở trong Nhóm ${group.number} (${group.name}); nhóm có mã ${group.number}. Không gửi lại yêu cầu tham gia.`;
    }
    if(membership.status==='not_member'&&bound)return`⚠️ Bot không còn ở nhóm có mã ${bound.number} (${bound.name}). Có thể bot đã bị xóa khỏi nhóm; chưa gửi lại yêu cầu.`;
    if(membership.status==='restricted'){this.store.zaloActions.pause(c.accountKey);return'Thao tác chủ động đã tạm dừng do hạn chế Zalo.';}
   }
   if(this.store.groupJoins.uncertain(c,groupId))return UNKNOWN;
   if(!canSend())return'Thao tác đã dừng do thay đổi quyền hoặc hạn chế.';
   const current=this.store.groupJoins.current(c);
   if(current?.status==='pending')this.store.groupJoins.finish(c,current,'cancelled');
   const action=this.store.groupJoins.create(c,preview,intent.link,this.config.groupJoinConfirmMs,limits);
   if(!this.store.groupJoins.claim(c,action.id,limits))return UNKNOWN;
   let result;try{result=await this.gateway.joinGroup(target,intent.link,groupId);}catch{result={status:'unknown'} as const;}
   this.store.groupJoins.finish(c,action,result.status);
   this.log?.('group_join_finished',{actionId:action.id,status:result.status});
   if(result.status==='joined'&&canSend()){
    const group=this.store.zaloActions.bind(c,groupId,preview.name);
    return `Đã vào Nhóm ${group.number} (${group.name}); nhóm có mã ${group.number}. Từ giờ anh/chị có thể gọi nhóm ${group.number} khi nhắn hoặc đặt lịch.`;
   }
   if(result.status==='restricted'){this.store.zaloActions.pause(c.accountKey);return'Zalo có dấu hiệu hạn chế. Tôi đã tạm dừng thao tác chủ động; cần Admin kiểm tra.';}
   if(result.status==='approval_required'){const group=this.store.zaloActions.bind(c,groupId,preview.name);return`Đã gửi yêu cầu tham gia Nhóm ${group.number} (${group.name}); nhóm có mã ${group.number}. Trạng thái: chờ duyệt.`;}
   if(result.status==='rejected')return'Chưa tham gia do mất quyền hoặc bot offline, không tự thực hiện lại.';
   return UNKNOWN;
  }catch(error){
   if(error instanceof JoinGuardError)return error.code==='quota'?'Đã chạm hạn mức vào nhóm hôm nay.':error.code==='paused'?'Thao tác vào nhóm đang tạm dừng do hạn chế Zalo.':'Đang xử lý một yêu cầu khác.';
   this.log?.('group_join_failed',{code:'local_or_sdk_failure'});return UNKNOWN;
  }
 }
}
