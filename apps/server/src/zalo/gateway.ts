import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Zalo, LoginQRCallbackEventType, ThreadType, type API, type LoginQRCallbackEvent, type Style } from 'zca-js';
import { z } from 'zod';
import type { Config } from '../config.js';
import type { ContactLookup, ContactOutcome, GroupMembers, GroupText, GroupJoinOutcome, GroupJoinPreview, NormalizedMessage, ReplyTarget, SafeLog, SendOutcome, ZaloGateway, StyledNotification } from '../types.js';
import {groupFailure,validGroupLink} from './group-link.js';
import { withDeadline } from '../ai/gemini.js';
import { FileSessionStore, type SessionStorage } from './session.js';
import { asStartupError, type StartupError } from '../startup-errors.js';
import { extractPhone, extractUrls } from './link-extractor.js';

const incomingSchema = z.object({
  type: z.literal(0), isSelf: z.literal(false), threadId: z.string().min(1).max(256),
  data: z.object({ msgId: z.string().min(1).max(256), uidFrom: z.string().min(1).max(256), content: z.unknown().optional(), attachments: z.unknown().optional(), params: z.unknown().optional() }),
});
export function normalizeMessage(raw: unknown, accountKey: string, debugLink?: (urlCount: number) => void): NormalizedMessage | null {
  const parsed = incomingSchema.safeParse(raw);
  if (!parsed.success || parsed.data.threadId !== parsed.data.data.uidFrom) return null;
  const m = parsed.data;
  const urls = extractUrls(raw);
  const phone = extractPhone(raw);
  debugLink?.(urls.length);
  const content = typeof m.data.content === 'string' ? m.data.content : '';
  const text = urls.length && !/https?:\/\//iu.test(content) ? urls[0]! : phone ?? content;
  if (!text.trim()) return null;
  return { accountKey, messageId: m.data.msgId, threadId: m.threadId, senderUid: m.data.uidFrom, threadType: 'private', isSelf: false, text, receivedAt: Date.now() };
}
type GatewayState = 'offline' | 'connecting' | 'online' | 'needs_login' | 'conflict';
export class ZcaGateway implements ZaloGateway {
  private api: API | undefined;
  private readonly session: SessionStorage;
  private stopped = true;
  private state: GatewayState = 'offline';
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private healthyTimer: ReturnType<typeof setTimeout> | undefined;
  private attempts = 0;
  private tail: Promise<unknown> = Promise.resolve();
  private lastStart: number | undefined;
  private readonly sentAt: number[] = [];
  private lastErrorLog = 0;
  private abortQr: (() => unknown) | undefined;
  constructor(private readonly config: Config, private readonly dependencies: { factory?: () => Zalo; session?: SessionStorage; log?: SafeLog; onQr?: (path: string) => void; onConnected?: () => void;onGroupRestriction?:()=>void;onActionRestriction?:()=>void } = {}) {
    this.session = dependencies.session ?? new FileSessionStore(join(config.dataDir, 'sessions'));
  }
  get status(): GatewayState { return this.state; }
  private log(event: string, fields?: Record<string, string | number | boolean>): void { this.dependencies.log?.(event, fields); }
  async start(onMessage: (message: NormalizedMessage) => Promise<void>): Promise<void> {
    if (!this.stopped) throw new Error('Gateway đã khởi động');
    this.stopped = false; this.state = 'connecting';
    this.api = undefined;
    const client = this.dependencies.factory?.() ?? new Zalo({ logging: false, checkUpdate: false, selfListen: false });
    let qrFailureReason: StartupError | undefined;
    try {
      const saved = await this.session.load();
      if (saved) {
        try { this.api = await client.login(saved); }
        catch { this.log('session_login_failed'); }
      }
      if (!this.api) {
        let qrWrites = Promise.resolve(), qrFailure = false, qrRetries = 0;
        const callback = (event: LoginQRCallbackEvent): void => {
          if (this.stopped) { event.actions?.abort(); return; }
          if (event.type === LoginQRCallbackEventType.QRCodeGenerated) {
            this.abortQr = event.actions.abort;
            qrWrites = qrWrites.then(() => this.session.showQr(event.data.image)).then(() => {
              this.dependencies.onQr?.(join(this.config.dataDir, 'sessions', 'qr.png'));
            }).catch((error: unknown) => { qrFailure = true; qrFailureReason = asStartupError(error, 'ZALO_INIT_FAILED'); event.actions.abort(); });
          } else if (event.type === LoginQRCallbackEventType.QRCodeExpired) {
            if (++qrRetries > 3) event.actions.abort(); else event.actions.retry();
          } else if (event.type === LoginQRCallbackEventType.QRCodeDeclined) {
            event.actions.abort();
          }
        };
        this.api = await client.loginQR({}, callback);
        await qrWrites;
        if (qrFailure) throw new Error('Không lưu được QR vào thư mục riêng tư');
      }
      if (this.stopped) return;
      const context = this.api.getContext();
      await this.session.save({ cookie: context.cookie.toJSON()?.cookies ?? [], imei: context.imei, userAgent: context.userAgent, language: context.language });
      await this.session.clearQr();
      this.abortQr = undefined;
      this.api.listener.on('error', () => {
        if (Date.now() - this.lastErrorLog > 60_000) { this.lastErrorLog = Date.now(); this.log('zalo_listener_error'); }
      });
      this.api.listener.on('message', (raw) => {
        if (this.stopped) return;
        const message = normalizeMessage(raw, this.config.accountKey, this.config.debugLink ? (urlCount) => this.log('link_debug', { messageType: typeof raw === 'object' && raw !== null && 'type' in raw ? String((raw as {type?: unknown}).type) : 'unknown', urlCount }) : undefined);
        if (message) void onMessage(message).catch(() => this.log('zalo_message_handler_failed'));
      });
      this.api.listener.on('connected', () => {
        this.state = 'online';
        clearTimeout(this.healthyTimer);
        this.healthyTimer = setTimeout(() => { this.attempts = 0; }, 60_000);
        this.healthyTimer.unref();
        this.log('zalo_connected');
        this.dependencies.onConnected?.();
      });
      this.api.listener.on('disconnected', (code) => this.planReconnect(code));
      this.api.listener.on('closed', () => { if (this.state !== 'conflict' && this.state !== 'needs_login') this.state = 'offline'; });
      this.api.listener.start({ retryOnClose: false });
    } catch (error) {
      this.state = 'needs_login'; this.stopped = true;
      try { await this.session.clearQr(); } catch { /* Preserve the original sanitized failure. */ }
      throw qrFailureReason ?? asStartupError(error, 'ZALO_INIT_FAILED');
    }
  }
  private planReconnect(code: number): void {
    clearTimeout(this.healthyTimer);
    if (this.stopped || code === 1000) return;
    if (code === 3000 || code === 3003) { this.state = 'conflict'; clearTimeout(this.reconnectTimer); this.reconnectTimer = undefined; this.log('zalo_session_conflict'); return; }
    if (this.reconnectTimer) return;
    if (this.attempts >= 8) { this.state = 'needs_login'; this.log('zalo_reconnect_exhausted'); return; }
    const wait = Math.min(30_000, 1000 * 2 ** this.attempts++) + Math.floor(Math.random() * 1000);
    this.state = 'offline';
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      if (this.stopped) return;
      try { this.state = 'connecting'; this.api?.listener.start({ retryOnClose: false }); }
      catch { this.planReconnect(1006); }
    }, wait);
    this.reconnectTimer.unref();
  }
  sendText(target: ReplyTarget, text: string): Promise<SendOutcome> {
    const task = this.tail.catch(() => undefined).then(() => this.sendOne(target, text));
    this.tail = task;
    return task;
  }
  sendNotification(target: ReplyTarget, notification: StyledNotification): Promise<SendOutcome> {
    const task=this.tail.catch(() => undefined).then(()=>this.sendStyledOne(target,notification));this.tail=task;return task;
  }
  private async pace(target:ReplyTarget):Promise<boolean>{
    if(!this.api||this.stopped||this.state!=='online'||target.accountKey!==this.config.accountKey||target.threadId!==target.senderUid)return false;
    const interval=this.config.sendDelayMinMs+Math.floor(Math.random()*(this.config.sendDelayMaxMs-this.config.sendDelayMinMs+1));
    let now=Date.now();
    while(this.sentAt.length&&this.sentAt[0]!<=now-60000)this.sentAt.shift();
    const rateWait=this.sentAt.length>=this.config.sendRpm?this.sentAt[this.sentAt.length-this.config.sendRpm]!+60000-now:0;
    const wait=Math.max(0,this.lastStart===undefined?0:this.lastStart+interval-now,rateWait);
    if(wait)await delay(wait);
    if(this.stopped||this.status!=='online'||target.canSend&&!target.canSend())return false;
    now=Date.now();this.lastStart=now;this.sentAt.push(now);return true;
  }
  private groupRequest<T>(work:()=>Promise<T>):Promise<T>{
    // Observe late rejection too: a deadline must not discard a subsequent restriction.
    const request=Promise.resolve().then(work).catch((error:unknown)=>{
      if(groupFailure(error)==='restricted'){
        try{this.dependencies.onActionRestriction?.();}catch{this.state='conflict';}
        try{this.dependencies.onGroupRestriction?.();}
        catch{this.state='conflict';this.log('group_join_breaker_persist_failed');}
      }
      throw error;
    });
    return withDeadline(()=>request,new AbortController().signal,this.config.sendTimeoutMs);
  }
  getGroupJoinPreview(target:ReplyTarget,link:string):Promise<GroupJoinPreview>{
    const task=this.tail.catch(()=>undefined).then(async():Promise<GroupJoinPreview>=>{
      if(!validGroupLink(link)||!await this.pace(target)||typeof this.api?.getGroupLinkInfo!=='function')return{status:'unavailable'};
      try{
        const info=await this.groupRequest(()=>this.api!.getGroupLinkInfo({link}));
        if(!info||typeof info.groupId!=='string'||!/^\d{1,32}$/.test(info.groupId)||typeof info.name!=='string')return{status:'unavailable'};
        const name=info.name.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u206f]/gu,' ').replace(/https?:\/\/\S+|\d[\d .-]{6,}\d/giu,'[đã che]').trim();
        return{status:'ready',groupId:info.groupId,name:[...name].slice(0,80).join('')||'(không có tên)',memberCount:Number.isSafeInteger(info.totalMember)&&info.totalMember>=0&&info.totalMember<=1000000?info.totalMember:-1,approvalRequired:info.setting?.joinAppr===1};
      }catch(error){this.log('group_join_preview_failed');return{status:groupFailure(error)==='restricted'?'restricted':'unavailable'};}
    });
    this.tail=task;return task;
  }
  joinGroup(target:ReplyTarget,link:string,groupId:string):Promise<GroupJoinOutcome>{
    const task=this.tail.catch(()=>undefined).then(async():Promise<GroupJoinOutcome>=>{
      if(!validGroupLink(link)||!/^\d{1,32}$/.test(groupId)||!await this.pace(target)||typeof this.api?.joinGroupLink!=='function')return{status:'rejected'};
      try{await this.groupRequest(()=>this.api!.joinGroupLink(link));}
      catch(error){
        const reason=groupFailure(error);
        if(reason==='restricted'||reason==='approval_required')return{status:reason};
        if(reason!=='already_member')return{status:'unknown'};
      }
      return this.readMembership(target,groupId);
    });
    this.tail=task;return task;
  }
  private async readMembership(target:ReplyTarget,groupId:string):Promise<GroupJoinOutcome>{
      // Empty join response is not proof of membership. One verification read, never polling.
      if(!await this.pace(target)||typeof this.api?.getGroupInfo!=='function'||typeof this.api?.getOwnId!=='function')return{status:'unknown'};
      try{
        const own=this.api.getOwnId();
        const response=await this.groupRequest(()=>this.api!.getGroupInfo(groupId));
        const info=response?.gridInfoMap?.[groupId];
        const found=typeof own==='string'&&info&&(info.memberIds?.includes(own)||info.currentMems?.some(m=>m.id===own)||info.memVerList?.some(id=>id===own||id===`${own}_0`));
        return{status:found?'joined':'not_member'};
      }catch(error){return{status:groupFailure(error)==='restricted'?'restricted':'unknown'};}
  }
  checkGroupMembership(target:ReplyTarget,groupId:string):Promise<GroupJoinOutcome>{
    const task=this.tail.catch(()=>undefined).then(()=>/^\d{1,32}$/.test(groupId)?this.readMembership(target,groupId):{status:'unknown'} as GroupJoinOutcome);this.tail=task;return task;
  }
  lookupContact(target:ReplyTarget,phone:string):Promise<ContactLookup>{
    const task=this.tail.catch(()=>undefined).then(async():Promise<ContactLookup>=>{
      if(!/^(?:0|\+84)[35789]\d{8}$/.test(phone)||!await this.pace(target)||typeof this.api?.findUser!=='function')return{status:'not_found'};
      try{
        const user=await this.groupRequest(()=>this.api!.findUser(phone));
        if(typeof user?.uid!=='string'||!/^\d{1,32}$/.test(user.uid))return{status:'not_found'};
        return{status:'found',uid:user.uid,name:this.publicName(user.display_name||user.zalo_name)};
      }catch(error){return{status:groupFailure(error)==='restricted'?'restricted':'not_found'};}
    });this.tail=task;return task;
  }
  requestContact(target:ReplyTarget,uid:string):Promise<ContactOutcome>{
    const task=this.tail.catch(()=>undefined).then(async():Promise<ContactOutcome>=>{
      if(!/^\d{1,32}$/.test(uid)||!await this.pace(target)||typeof this.api?.sendFriendRequest!=='function')return{status:'rejected'};
      try{await this.groupRequest(()=>this.api!.sendFriendRequest('Loi moi ket ban tu tro ly Zalo.',uid));return{status:'requested'};}
      catch(error){
        const code=error&&typeof error==='object'&&'code' in error?error.code:undefined;
        return{status:groupFailure(error)==='restricted'?'restricted':code===225?'already_friend':'unknown'};
      }
    });this.tail=task;return task;
  }
  private publicName(value:unknown):string{
    return typeof value==='string'?[...value.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u206f]/gu,' ').replace(/https?:\/\/\S+|\d{8,}/giu,'[đã che]').trim()].slice(0,80).join('')||'(không có tên)':'(không có tên)';
  }
  getGroupMembers(target:ReplyTarget,groupId:string):Promise<GroupMembers>{
    const task=this.tail.catch(()=>undefined).then(async():Promise<GroupMembers>=>{
      if(!/^\d{1,32}$/.test(groupId)||!await this.pace(target)||typeof this.api?.getGroupInfo!=='function'||typeof this.api?.getOwnId!=='function')return{status:'unavailable'};
      try{
        const response=await this.groupRequest(()=>this.api!.getGroupInfo(groupId)),group=response?.gridInfoMap?.[groupId];
        if(!group)return{status:'unavailable'};
        const ids=new Set<string>(),names=new Map<string,string>();
        for(const id of group.memberIds??[])if(/^\d{1,32}$/.test(id))ids.add(id);
        for(const m of group.currentMems??[])if(typeof m.id==='string'&&/^\d{1,32}$/.test(m.id)){ids.add(m.id);if(m.dName||m.zaloName)names.set(m.id,this.publicName(m.dName||m.zaloName));}
        for(const token of group.memVerList??[]){if(/^\d{1,32}(?:_0)?$/.test(token))ids.add(token.replace(/_0$/u,''));}
        const botMember=ids.has(this.api.getOwnId());
        const selected=[...ids].slice(0,50);
        if(selected.some(id=>!names.has(id))){
          if(typeof this.api.getGroupMembersInfo!=='function'||!await this.pace(target))return{status:'unavailable'};
          const profiles=(await this.groupRequest(()=>this.api!.getGroupMembersInfo(selected))).profiles;
          for(const [key,p] of Object.entries(profiles??{})){
            const keyId=key.replace(/_0$/u,'');
            if(typeof p.id==='string'&&/^\d{1,32}$/.test(keyId)&&p.id!==keyId)continue;
            const id=typeof p.id==='string'?p.id:key.replace(/_0$/u,'');
            if(selected.includes(id)&&(p.displayName||p.zaloName))names.set(id,this.publicName(p.displayName||p.zaloName));
          }
        }
        return{status:'ready',botMember,complete:group.hasMoreMember!==1&&Number.isSafeInteger(group.totalMember)&&ids.size>=group.totalMember&&selected.length===ids.size,members:selected.map(uid=>({uid,name:names.get(uid)??'(không có tên)'}))};
      }catch(error){return{status:groupFailure(error)==='restricted'?'restricted':'unavailable'};}
    });this.tail=task;return task;
  }
  sendGroupText(target:ReplyTarget,payload:GroupText):Promise<SendOutcome>{
    const task=this.tail.catch(()=>undefined).then(async():Promise<SendOutcome>=>{
      if(!/^\d{1,32}$/.test(payload.groupId)||!payload.text.trim()||[...payload.text].length>1500||payload.memberUids.length>this.config.maxGroupMentions||payload.memberUids.some(id=>!/^\d{1,32}$/.test(id))||payload.tagAll&&payload.memberUids.length>0||!payload.tagAll&&!payload.memberUids.length||!await this.pace(target))return{status:'rejected',code:'invalid_or_stopped'};
      // Recheck recipients inside the serialized queue, immediately before the send.
      try{
        if(typeof this.api?.getGroupInfo!=='function'||typeof this.api?.getOwnId!=='function')return{status:'rejected',code:'membership_not_verified'};
        const info=(await this.groupRequest(()=>this.api!.getGroupInfo(payload.groupId))).gridInfoMap?.[payload.groupId];
        const ids=new Set<string>(info?.memberIds??[]);
        for(const m of info?.currentMems??[])ids.add(m.id);
        for(const token of info?.memVerList??[])if(/^\d{1,32}(?:_0)?$/.test(token))ids.add(token.replace(/_0$/u,''));
        if(!ids.has(this.api.getOwnId())||payload.memberUids.some(uid=>!ids.has(uid)))return{status:'rejected',code:'membership_not_verified'};
      }catch(error){return{status:'rejected',code:groupFailure(error)==='restricted'?'restricted':'membership_unavailable'};}
      if(!await this.pace(target))return{status:'rejected',code:'unauthorized_or_stopped'};
      let text='';const mentions:{uid:string;pos:number;len:number}[]=[];
      const uids=payload.tagAll?['-1']:[...new Set(payload.memberUids)];
      for(const [i,uid] of uids.entries()){const label=uid==='-1'?'@All':`@ThanhVien${i+1}`;mentions.push({uid,pos:text.length,len:label.length});text+=label+' ';}
      text+=payload.text;
      try{
        const result=await this.groupRequest(()=>this.api!.sendMessage({msg:text,mentions},payload.groupId,ThreadType.Group));
        const id=result?.message?.msgId;
        const receipt=typeof id==='string'&&/^[1-9][0-9]{0,255}$/.test(id)?id:typeof id==='number'&&Number.isSafeInteger(id)&&id>0?String(id):undefined;
        return receipt?{status:'confirmed',remoteMessageId:receipt}:{status:'unknown',code:'missing_receipt'};
      }catch(error){return{status:'unknown',code:groupFailure(error)==='restricted'?'restricted':'sdk_send_failed_or_timeout'};}
    });this.tail=task;return task;
  }
  private async sendOne(target: ReplyTarget, text: string): Promise<SendOutcome> {
    if (!this.api || this.stopped || this.state !== 'online' || target.accountKey !== this.config.accountKey || target.threadId !== target.senderUid || !text.trim()) return { status: 'rejected', code: 'invalid_target_or_state' };
    if(!await this.pace(target))return{status:'rejected',code:'unauthorized_or_stopped'};
    try {
      const result = await withDeadline(() => this.api!.sendMessage(text, target.threadId, ThreadType.User), new AbortController().signal, this.config.sendTimeoutMs);
      const id = result.message?.msgId;
      // ZCA passes decoded server data through; its number-only type is not runtime validation.
      const receipt = typeof id === 'string' && /^[1-9][0-9]{0,255}$/.test(id) ? id
        : typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? String(id) : undefined;
      return receipt ? { status: 'confirmed', remoteMessageId: receipt } : { status: 'unknown', code: 'missing_receipt' };
    } catch { return { status: 'unknown', code: 'sdk_send_failed_or_timeout' }; }
  }
  private async sendStyledOne(target: ReplyTarget, notification: StyledNotification): Promise<SendOutcome> {
    if (!this.api || this.stopped || this.state !== 'online' || target.accountKey !== this.config.accountKey || target.threadId !== target.senderUid || !notification.text.trim()) return { status: 'rejected', code: 'invalid_target_or_state' };
    if(!await this.pace(target))return{status:'rejected',code:'unauthorized_or_stopped'};
    try {
      const result = await withDeadline(() => this.api!.sendMessage({msg:notification.text,styles:notification.styles as Style[]}, target.threadId, ThreadType.User), new AbortController().signal, this.config.sendTimeoutMs);
      const id=result.message?.msgId;const receipt=typeof id==='string'&&/^[1-9][0-9]{0,255}$/.test(id)?id:typeof id==='number'&&Number.isSafeInteger(id)&&id>0?String(id):undefined;
      return receipt?{status:'confirmed',remoteMessageId:receipt}:{status:'unknown',code:'missing_receipt'};
    } catch { return {status:'unknown',code:'sdk_send_failed_or_timeout'}; }
  }
  async stop(): Promise<void> {
    this.stopped = true; this.state = 'offline';
    this.abortQr?.(); this.abortQr = undefined;
    clearTimeout(this.reconnectTimer); clearTimeout(this.healthyTimer);
    this.reconnectTimer = undefined; this.healthyTimer = undefined;
    this.api?.listener.stop();
    await this.session.clearQr();
  }

  private assertOnlineApi(): API {
    if (!this.api || this.stopped || this.state !== 'online') {
      throw new Error('Bot Zalo hiện chưa online');
    }
    return this.api;
  }

  async getAccountInfo(): Promise<{ ownId: string; displayName: string; zaloName: string; avatar: string; phoneNumber: string } | null> {
    if (!this.api || this.stopped || this.state !== 'online') return null;
    try {
      const ownId = typeof this.api.getOwnId === 'function' ? this.api.getOwnId() : '';
      const info = typeof this.api.fetchAccountInfo === 'function' ? await this.api.fetchAccountInfo() : undefined;
      const p = info?.profile;
      return {
        ownId: p?.userId || ownId || '',
        displayName: p?.displayName || p?.zaloName || 'Bot Zalo',
        zaloName: p?.zaloName || '',
        avatar: p?.avatar || '',
        phoneNumber: p?.phoneNumber || '',
      };
    } catch {
      return null;
    }
  }

  async listFriends(): Promise<Array<{ uid: string; displayName: string; zaloName: string; avatar: string; phoneNumber: string; gender: number; status: string }>> {
    const api = this.assertOnlineApi();
    if (typeof api.getAllFriends !== 'function') return [];
    const friends = await this.groupRequest(() => api.getAllFriends(200, 1));
    if (!Array.isArray(friends)) return [];
    return friends.map((u) => ({
      uid: String(u.userId ?? ''),
      displayName: String(u.displayName || u.zaloName || '(không có tên)'),
      zaloName: String(u.zaloName || ''),
      avatar: String(u.avatar || ''),
      phoneNumber: String(u.phoneNumber || ''),
      gender: Number(u.gender ?? 0),
      status: String(u.status || ''),
    })).filter((u) => u.uid.length > 0);
  }

  async findUserByPhone(phone: string): Promise<{ status: 'found'; uid: string; displayName: string; zaloName: string; avatar: string } | { status: 'not_found' }> {
    const api = this.assertOnlineApi();
    if (!/^(?:0|\+84)[35789]\d{8}$/.test(phone) || typeof api.findUser !== 'function') return { status: 'not_found' };
    try {
      const user = await this.groupRequest(() => api.findUser(phone));
      if (typeof user?.uid !== 'string' || !/^\d{1,32}$/.test(user.uid)) return { status: 'not_found' };
      return {
        status: 'found',
        uid: user.uid,
        displayName: String(user.display_name || user.zalo_name || '(không có tên)'),
        zaloName: String(user.zalo_name || ''),
        avatar: String(user.avatar || ''),
      };
    } catch {
      return { status: 'not_found' };
    }
  }

  async addFriend(uid: string, message?: string): Promise<{ ok: boolean; status: string }> {
    const api = this.assertOnlineApi();
    if (!/^\d{1,32}$/.test(uid) || typeof api.sendFriendRequest !== 'function') return { ok: false, status: 'invalid' };
    try {
      await this.groupRequest(() => api.sendFriendRequest(message?.trim() || 'Xin chào, kết bạn nhé!', uid));
      return { ok: true, status: 'requested' };
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
      if (code === 225) return { ok: true, status: 'already_friend' };
      return { ok: false, status: groupFailure(error) === 'restricted' ? 'restricted' : 'failed' };
    }
  }

  async removeFriend(uid: string): Promise<{ ok: boolean }> {
    const api = this.assertOnlineApi();
    if (!/^\d{1,32}$/.test(uid) || typeof api.removeFriend !== 'function') return { ok: false };
    await this.groupRequest(() => api.removeFriend(uid));
    return { ok: true };
  }

  async sendDirectMessage(uid: string, text: string): Promise<SendOutcome> {
    const api = this.assertOnlineApi();
    if (!/^\d{1,32}$/.test(uid) || !text.trim()) return { status: 'rejected', code: 'invalid_input' };
    try {
      const result = await withDeadline(() => api.sendMessage(text.trim(), uid, ThreadType.User), new AbortController().signal, this.config.sendTimeoutMs);
      const id = result.message?.msgId;
      const receipt = typeof id === 'string' && /^[1-9][0-9]{0,255}$/.test(id) ? id
        : typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? String(id) : undefined;
      return receipt ? { status: 'confirmed', remoteMessageId: receipt } : { status: 'unknown', code: 'missing_receipt' };
    } catch {
      return { status: 'unknown', code: 'sdk_send_failed_or_timeout' };
    }
  }

  async listGroups(): Promise<Array<{ groupId: string; name: string; avatar: string; totalMember: number; adminIds: string[]; creatorId: string; type: number }>> {
    const api = this.assertOnlineApi();
    if (typeof api.getAllGroups !== 'function') return [];
    const res = await this.groupRequest(() => api.getAllGroups());
    const groupIds = Object.keys(res?.gridVerMap ?? {}).filter((id) => /^\d{1,32}$/.test(id));
    if (!groupIds.length) return [];
    const results: Array<{ groupId: string; name: string; avatar: string; totalMember: number; adminIds: string[]; creatorId: string; type: number }> = [];
    for (let i = 0; i < groupIds.length; i += 20) {
      const chunk = groupIds.slice(i, i + 20);
      try {
        const infoRes = await this.groupRequest(() => api.getGroupInfo(chunk));
        const map = infoRes?.gridInfoMap ?? {};
        for (const id of chunk) {
          const g = map[id];
          if (!g) {
            results.push({ groupId: id, name: `Nhóm ${id}`, avatar: '', totalMember: 0, adminIds: [], creatorId: '', type: 0 });
            continue;
          }
          results.push({
            groupId: g.groupId || id,
            name: String(g.name || `Nhóm ${id}`),
            avatar: String(g.avt || g.fullAvt || ''),
            totalMember: Number.isSafeInteger(g.totalMember) ? g.totalMember : 0,
            adminIds: Array.isArray(g.adminIds) ? g.adminIds.map(String) : [],
            creatorId: String(g.creatorId || ''),
            type: Number(g.type ?? 0),
          });
        }
      } catch {
        for (const id of chunk) {
          results.push({ groupId: id, name: `Nhóm ${id}`, avatar: '', totalMember: 0, adminIds: [], creatorId: '', type: 0 });
        }
      }
    }
    return results;
  }

  async getGroupDetailMembers(groupId: string): Promise<{ status: 'ready'; totalMember: number; members: Array<{ uid: string; name: string; avatar: string }> } | { status: 'unavailable' }> {
    const api = this.assertOnlineApi();
    if (!/^\d{1,32}$/.test(groupId) || typeof api.getGroupInfo !== 'function') return { status: 'unavailable' };
    try {
      const response = await this.groupRequest(() => api.getGroupInfo(groupId));
      const group = response?.gridInfoMap?.[groupId];
      if (!group) return { status: 'unavailable' };
      const ids = new Set<string>();
      const names = new Map<string, string>();
      const avatars = new Map<string, string>();
      for (const id of group.memberIds ?? []) if (/^\d{1,32}$/.test(id)) ids.add(id);
      for (const m of group.currentMems ?? []) {
        if (typeof m.id === 'string' && /^\d{1,32}$/.test(m.id)) {
          ids.add(m.id);
          if (m.dName || m.zaloName) names.set(m.id, String(m.dName || m.zaloName));
          if (m.avatar) avatars.set(m.id, String(m.avatar));
        }
      }
      for (const token of group.memVerList ?? []) {
        if (/^\d{1,32}(?:_0)?$/.test(token)) ids.add(token.replace(/_0$/u, ''));
      }
      const selected = [...ids].slice(0, 50);
      if (selected.some((id) => !names.has(id)) && typeof api.getGroupMembersInfo === 'function') {
        const profiles = (await this.groupRequest(() => api.getGroupMembersInfo(selected))).profiles;
        for (const [key, p] of Object.entries(profiles ?? {})) {
          const keyId = key.replace(/_0$/u, '');
          const id = typeof p.id === 'string' ? p.id : keyId;
          if (selected.includes(id)) {
            if (p.displayName || p.zaloName) names.set(id, String(p.displayName || p.zaloName));
            if (p.avatar) avatars.set(id, String(p.avatar));
          }
        }
      }
      return {
        status: 'ready',
        totalMember: Number.isSafeInteger(group.totalMember) ? group.totalMember : ids.size,
        members: selected.map((uid) => ({ uid, name: names.get(uid) ?? '(không có tên)', avatar: avatars.get(uid) ?? '' })),
      };
    } catch {
      return { status: 'unavailable' };
    }
  }

  async sendGroupMessageDirect(
    groupId: string,
    text: string,
    tagAll = false,
    mentionsList: Array<{ uid: string; name: string }> = [],
  ): Promise<SendOutcome> {
    const api = this.assertOnlineApi();
    if (!/^\d{1,32}$/.test(groupId) || !text.trim()) return { status: 'rejected', code: 'invalid_input' };
    try {
      let payload: string | { msg: string; mentions: Array<{ uid: string; pos: number; len: number }> };
      if (tagAll) {
        payload = { msg: `@All ${text.trim()}`, mentions: [{ uid: '-1', pos: 0, len: 4 }] };
      } else if (mentionsList.length > 0) {
        let prefix = '';
        const mentions: Array<{ uid: string; pos: number; len: number }> = [];
        const seen = new Set<string>();
        for (const m of mentionsList) {
          if (!/^\d{1,32}$/.test(m.uid) || seen.has(m.uid)) continue;
          seen.add(m.uid);
          const label = `@${m.name.trim() || 'ThanhVien'}`;
          mentions.push({ uid: m.uid, pos: prefix.length, len: label.length });
          prefix += `${label} `;
        }
        payload = mentions.length > 0 ? { msg: `${prefix}${text.trim()}`, mentions } : text.trim();
      } else {
        payload = text.trim();
      }
      const result = await this.groupRequest(() => api.sendMessage(payload, groupId, ThreadType.Group));
      const id = result?.message?.msgId;
      const receipt = typeof id === 'string' && /^[1-9][0-9]{0,255}$/.test(id) ? id
        : typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? String(id) : undefined;
      return receipt ? { status: 'confirmed', remoteMessageId: receipt } : { status: 'unknown', code: 'missing_receipt' };
    } catch {
      return { status: 'unknown', code: 'sdk_send_failed_or_timeout' };
    }
  }

  async joinGroupByLink(link: string): Promise<{ ok: boolean; status: string }> {
    const api = this.assertOnlineApi();
    if (!validGroupLink(link) || typeof api.joinGroupLink !== 'function') return { ok: false, status: 'invalid_link' };
    try {
      await this.groupRequest(() => api.joinGroupLink(link));
      return { ok: true, status: 'joined' };
    } catch (error) {
      const reason = groupFailure(error);
      if (reason === 'already_member') return { ok: true, status: 'already_member' };
      return { ok: false, status: reason };
    }
  }

  async leaveGroupById(groupId: string): Promise<{ ok: boolean }> {
    const api = this.assertOnlineApi();
    if (!/^\d{1,32}$/.test(groupId) || typeof api.leaveGroup !== 'function') return { ok: false };
    await this.groupRequest(() => api.leaveGroup(groupId));
    return { ok: true };
  }
}
