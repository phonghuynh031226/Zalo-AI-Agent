import {ChatZaloActions} from './conversation/zalo-actions.js';
import {isGroupCommand,phoneIntent} from './conversation/group-command.js';
import {parseGroupJoin, type JoinIntent} from './zalo/group-link.js';
import {ChatGroupJoin} from './conversation/group-join.js';
import type { Config } from './config.js';
import { Store, LimitError } from './db/store.js';
import { ProviderError, withDeadline } from './ai/gemini.js';
import { estimatedTokens, trimContext } from './conversation/context.js';
import { inspectSensitive, redactForAi, SENSITIVE_REPLY } from './privacy.js';
import { SYSTEM_PROMPT } from './prompts/system.js';
import { ToolRegistry } from './tools/registry.js';
import { currentTimeContext, formatVietnam } from './scheduler/time.js';
import { reminderEvidence, REMINDER_CLARIFICATION } from './scheduler/reminder.js';
import type { AiInput, AiProvider, NormalizedMessage, SafeLog, TurnContext, ZaloGateway } from './types.js';
import {buildOperationalNotification} from './zalo/notification.js';

type LocalIntent = {kind:'zalo-action';text:string} | {kind:'group-join';intent:JoinIntent} | { kind: 'save'; content: string } | { kind: 'list' | 'help' | 'reminder-list' | 'reminder-help' } | { kind: 'delete' | 'read' | 'reminder-cancel'; id: string } | { kind: 'done-number' | 'delete-number'; number: number };
type Answer = { text: string; kind: 'ai' | 'local' | 'fallback' };
const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
function parseLocalIntent(text: string): LocalIntent | null {
  if (/^\/lich\s*$/iu.test(text)) return { kind: 'reminder-list' };
  const cancel = new RegExp(`^/huy-lich\\s+(${uuid})$`, 'iu').exec(text);
  if (cancel) return { kind: 'reminder-cancel', id: cancel[1]!.toLowerCase() };
  if (/^\/(?:lich|huy-lich)(?:\s|$)/iu.test(text)) return { kind: 'reminder-help' };
  const doneNum = /^(?:(?:ghi\s*chú|ghi\s*chu)\s*(?:số\s*)?(\d+)\s*(?:làm\s*xong|lam\s*xong|đã\s*xong|da\s*xong|xong|hoàn\s*thành|hoan\s*thanh)|(?:làm\s*xong|lam\s*xong|đã\s*xong|da\s*xong|xong|hoàn\s*thành|hoan\s*thanh)\s*(?:ghi\s*chú|ghi\s*chu)\s*(?:số\s*)?(\d+)|\/xong\s+(\d+))\s*[.!?]?$/iu.exec(text);
  if (doneNum) return { kind: 'done-number', number: Number(doneNum[1] ?? doneNum[2] ?? doneNum[3]) };
  const delNum = /^(?:xóa|xoa)\s*(?:ghi\s*chú|ghi\s*chu)\s*(?:số\s*)?(\d+)\s*[.!?]?$/iu.exec(text);
  if (delNum) return { kind: 'delete-number', number: Number(delNum[1]) };
  const save = /^(?:(?:hãy\s+)?lưu(?:\s+giúp tôi)?\s+ghi chú(?:\s+giúp tôi)?|ghi chú|\/luu-ghi-chu)\s*[:：]\s*([\s\S]*)$/iu.exec(text);
  if (save) return { kind: 'save', content: save[1]!.trim() };
  if (/^(?:xem ghi chú(?: của tôi)?|ghi chú của tôi|danh sách ghi chú|\/ghi-chu)\s*[.!?]?$/iu.test(text)) return { kind: 'list' };
  const remove = new RegExp(`^(?:/xoa-ghi-chu|xóa ghi chú)\\s+(${uuid})$`, 'iu').exec(text);
  if (remove) return { kind: 'delete', id: remove[1]!.toLowerCase() };
  const read = new RegExp(`^/ghi-chu\\s+(${uuid})$`, 'iu').exec(text);
  if (read) return { kind: 'read', id: read[1]!.toLowerCase() };
  return /^(?:\/?(?:ghi[\s-]*chú|luu-ghi-chu|xoa-ghi-chu)|(?:hướng dẫn|cách dùng|trợ giúp)\s+(?:ghi\s*chú|\/ghi-chu))\s*\??$/iu.test(text) ? { kind: 'help' } : null;
}
function safeCode(error: unknown): string {
  if (error instanceof ProviderError) return error.code;
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' && ['quota', 'timeout', 'network', 'configuration', 'unauthorized', 'context_too_large'].includes(error.code)) return error.code;
  return 'internal';
}
function fallback(code: string): string {
  switch (code) {
    case 'quota': return 'AI đang bận hoặc đã chạm hạn mức. Anh/chị vui lòng thử lại sau.';
    case 'timeout': return 'AI phản hồi quá lâu. Anh/chị vui lòng thử lại sau.';
    case 'context_too_large': return 'Nội dung quá dài. Anh/chị vui lòng rút gọn yêu cầu rồi gửi lại.';
    case 'configuration': return 'AI hiện chưa sẵn sàng. Vui lòng liên hệ người quản trị.';
    default: return 'Tôi chưa xử lý được yêu cầu này. Anh/chị vui lòng thử lại hoặc diễn đạt rõ hơn.';
  }
}

export class Orchestrator {
  private readonly store: Store;
  private readonly groupJoin:ChatGroupJoin;
  private readonly zaloActions:ChatZaloActions;
  private readonly tools: ToolRegistry;
  private readonly queues = new Map<string, Promise<void>>();
  private readonly depths = new Map<string, number>();
  private readonly waiters: Array<() => void> = [];
  private active = 0;
  private total = 0;
  private accepting = true;
  private lastDropLog = 0;
  constructor(private readonly dependencies: { store: Store; provider: AiProvider; gateway: ZaloGateway; config: Config; log?: SafeLog }) {
    this.store = dependencies.store;
    this.zaloActions=new ChatZaloActions(this.store,dependencies.gateway,dependencies.config,dependencies.provider,dependencies.log);
    this.groupJoin=new ChatGroupJoin(this.store,dependencies.gateway,dependencies.config,dependencies.log);
    this.tools = new ToolRegistry(this.store, { maxPending: dependencies.config.reminderMaxPending, graceMs: dependencies.config.reminderGraceMs });
  }
  private log(event: string, fields?: Record<string, string | number | boolean>): void { this.dependencies.log?.(event, fields); }
  async handle(message: NormalizedMessage): Promise<void> {
    if (!this.accepting || message.accountKey !== this.dependencies.config.accountKey || message.threadType !== 'private' || message.isSelf ||
        typeof message.text !== 'string' || !message.text.trim() || !message.messageId || message.messageId.length > 256 || !message.senderUid || message.senderUid.length > 256 || message.threadId !== message.senderUid) return;
    const auth = this.store.authorize(message);
    if (!auth) {
      if (Date.now() - this.lastDropLog >= 60_000) { this.lastDropLog = Date.now(); this.log('unauthorized_dropped'); }
      return;
    }
    const depth = this.depths.get(auth.customerId) ?? 0;
    if (depth >= 10 || this.total >= 100) { this.log('queue_full'); return; }
    const text = message.text.normalize('NFC').trim();
    const join=parseGroupJoin(text);
    const localAction=phoneIntent(text)!==null||isGroupCommand(text)||/^(?:\/nhom|nhóm của tôi|xem nhóm|danh sách nhóm(?: đang có)?|nhóm\s+\d+\s+(?:tên gì|là gì|yên gì))$/iu.test(text)||((!join||join.kind==='cancel')&&Boolean(this.store.zaloActions.draft(auth)));
    const local:LocalIntent|null=localAction?{kind:'zalo-action',text}:join?{kind:'group-join',intent:join}:parseLocalIntent(text);
    // Reminder commands contain only a parsed UUID or local help text; digit-heavy UUIDs are not secrets.
    const sensitive = !local?.kind.startsWith('reminder-') && inspectSensitive(local?.kind==='zalo-action'&&phoneIntent(text)!==null?'':local?.kind==='group-join'?text.replace(/https?:\/\/\S+/giu,''):text) !== null;
    const normalized = { ...message, text: redactForAi(text, [message.senderUid, message.threadId]) };
    const context = this.store.claim(auth, normalized, !local && !sensitive && [...text].length <= 4000);
    if (!context) return;
    this.total++; this.depths.set(auth.customerId, depth + 1);
    const previous = this.queues.get(auth.customerId) ?? Promise.resolve();
    const task = previous.catch(() => undefined).then(async () => {
      if (this.active >= 2) await new Promise<void>((resolve) => this.waiters.push(resolve));
      this.active++;
      try {
        if (this.accepting && this.store.isActive(context) && Date.now() - message.receivedAt <= 120_000) await this.run(context, normalized, local, sensitive, [...text].length > 4000);
        else this.store.setInboundState(context, 'failed');
      } catch {
        try { this.store.setInboundState(context, 'failed'); } catch { /* DB unavailable: recover on next start */ }
        this.log('turn_failed', { messageId: context.inboundId });
      }
      finally {
        this.active--; this.waiters.shift()?.();
        this.total--; this.depths.set(auth.customerId, (this.depths.get(auth.customerId) ?? 1) - 1);
      }
    });
    this.queues.set(auth.customerId, task);
    try { await task; }
    finally { if (this.queues.get(auth.customerId) === task) { this.queues.delete(auth.customerId); this.depths.delete(auth.customerId); } }
  }
  private async run(context: TurnContext, message: NormalizedMessage, local: LocalIntent | null, sensitive: boolean, tooLong: boolean): Promise<void> {
    let answer: Answer;
    try {
      this.store.checkTurnLimit(context, this.dependencies.config.userRpm, this.dependencies.config.userDailyLimit, message.receivedAt);
      answer = sensitive ? { text: SENSITIVE_REPLY, kind: 'local' } : tooLong ? { text: fallback('context_too_large'), kind: 'fallback' }
        : await withDeadline((signal) => this.answer(context, message, local, signal), new AbortController().signal, this.dependencies.config.turnTimeoutMs);
    } catch (error) {
      if (!this.store.isActive(context)) { this.store.setInboundState(context, 'failed'); return; }
      const code = safeCode(error);
      this.log('ai_failed', { messageId: context.inboundId, code, ...(error instanceof ProviderError ? error.diagnostics : {}) });
      this.store.setInboundState(context, error instanceof LimitError ? 'rate_limited' : 'failed');
      answer = { text: local?.kind==='group-join'||local?.kind==='zalo-action'?'Kết quả thao tác Zalo chưa rõ. Anh/chị kiểm tra Zalo; bot không tự gửi lại.':fallback(code), kind: 'fallback' };
    }
    if (!this.store.isActive(context)) { this.store.setInboundState(context, 'failed'); return; }
    if (answer.kind !== 'ai') this.store.excludeFromContext(context);
    const text = [...answer.text].slice(0, 3000).join('');
    const id = this.store.prepareReply(context, text, answer.kind);
    await this.deliver(id, context, text, answer.kind==='local');
    this.store.prune(this.dependencies.config.historyMessages, Date.now());
  }
  private check(context: TurnContext, signal: AbortSignal): void {
    if (signal.aborted) throw new ProviderError('timeout');
    if (!this.accepting) throw new ProviderError('timeout');
    this.store.assertActive(context);
  }
  private async answer(context: TurnContext, message: NormalizedMessage, local: LocalIntent | null, signal: AbortSignal): Promise<Answer> {
    this.check(context, signal);
    if (local) {
      if (context.role === 'store_manager' && local.kind === 'zalo-action' && phoneIntent(local.text) !== null) {
        return { text: 'Tài khoản chủ cửa hàng được dùng các chức năng nhóm và vận hành, nhưng không được gửi lời mời kết bạn.', kind: 'local' };
      }
      if(local.kind==='zalo-action')return{text:await this.zaloActions.handle(context,local.text,signal,message.receivedAt),kind:'local'};
      if(local.kind==='group-join'){if(local.intent.kind==='link')this.store.zaloActions.clear(context);return{text:await this.groupJoin.handle(context,local.intent,signal),kind:'local'};}
      if (local.kind === 'reminder-help') return { text: 'Dùng /lich để xem lịch đang chờ; /huy-lich <UUID> để hủy lịch chưa gửi.', kind: 'local' };
      if (local.kind === 'reminder-cancel') return { text: (this.store.jobs.cancelReminder(context, local.id)||this.store.zaloActions.cancel(context,local.id)) ? 'Đã hủy lịch nhắc.' : 'Không tìm thấy lịch đang chờ có thể hủy với mã này.', kind: 'local' };
      if (local.kind === 'reminder-list') {
        const rows = this.store.jobs.listReminders(context, this.dependencies.config.reminderMaxPending);
        const groupSchedules=this.zaloActions.list(context);
        if(groupSchedules)return{text:groupSchedules+(rows.length?'\nLịch nhắc riêng: '+rows.map(r=>formatVietnam(r.runAt)+' — '+r.id).join('\n'):''),kind:'local'};
        const shown = rows.slice(0, 5);
        return { text: shown.length ? `Lịch nhắc đang chờ:\n${shown.map((row, index) => `${index + 1}. ${[...(row.content ?? '')].slice(0, 180).join('')}\n${formatVietnam(row.runAt)}\nMã: ${row.id}`).join('\n')}${rows.length > shown.length ? `\nCòn ${rows.length - shown.length} lịch khác.` : ''}\nHủy: /huy-lich <UUID>` : 'Anh/chị chưa có lịch nhắc đang chờ.', kind: 'local' };
      }
      if (local.kind === 'help') return { text: 'Em có thể giúp anh/chị quản lý ghi chú và nhắc lại vào 6:00 sáng mỗi ngày khi chưa làm xong:\n• Lưu mới: "ghi chú: ăn sáng"\n• Xem danh sách: "xem ghi chú"\n• Đánh dấu xong: "ghi chú 1 làm xong"\n• Xóa: "xóa ghi chú 1"', kind: 'local' };
      if (local.kind === 'done-number') {
        const done = this.store.completeNoteByNumber(context, local.number);
        return { text: done ? `Đã đánh dấu hoàn thành ghi chú #${local.number}: "${done.content}".` : `Không tìm thấy ghi chú số ${local.number}. Anh/chị nhắn "xem ghi chú" để kiểm tra lại thứ tự nhé!`, kind: 'local' };
      }
      if (local.kind === 'delete-number') {
        const deleted = this.store.deleteNoteByNumber(context, local.number);
        return { text: deleted ? `Đã xóa ghi chú #${local.number}: "${deleted.content}".` : `Không tìm thấy ghi chú số ${local.number}. Anh/chị nhắn "xem ghi chú" để kiểm tra lại nhé!`, kind: 'local' };
      }
      if (local.kind === 'delete') return { text: this.store.deleteNoteAsOwner(context, local.id) ? 'Đã xóa ghi chú.' : 'Không tìm thấy ghi chú của anh/chị với mã này.', kind: 'local' };
      if (local.kind === 'read') return { text: this.store.getNote(context, local.id)?.content ?? 'Không tìm thấy ghi chú của anh/chị với mã này.', kind: 'local' };
      const result = await this.tools.execute(context, local.kind === 'save' ? { name: 'save_note', args: { content: local.content } } : { name: 'list_notes', args: {} }, local.kind === 'save' ? { saveContent: local.content } : {});
      this.check(context, signal);
      return { text: result.text, kind: 'local' };
    }
    const { config, provider } = this.dependencies;
    this.store.prune(config.historyMessages, Date.now());
    const history = (await this.store.history(context, config.historyMessages)).filter((m) => !inspectSensitive(m.text))
      .map((m) => ({ ...m, text: redactForAi(m.text, [context.senderUid, context.threadId]) }));
    this.check(context, signal);
    const tools = this.tools.declarations();
    const clockContext = () => `${currentTimeContext(Date.now())}\nMốc nhận yêu cầu receivedAt: ${new Date(message.receivedAt).toISOString()}; giờ Việt Nam ${formatVietnam(message.receivedAt)}. Mọi yêu cầu tương đối (sau N phút/giờ) phải neo vào receivedAt này, không phải thời điểm xử lý.`;
    const backendTimeContext = clockContext();
    const overhead = Buffer.byteLength(SYSTEM_PROMPT) + Buffer.byteLength(backendTimeContext) + Buffer.byteLength(JSON.stringify(tools)) + 256;
    let messages;
    try { messages = trimContext(history, message.text, config.inputTokenBudget - overhead, config.historyMessages); }
    catch { throw new ProviderError('context_too_large'); }
    const input: AiInput = {
      messages, tools, backendTimeContext,
      beforeRequest: (kind) => {
        this.check(context, signal);
        return this.store.reserveRequest(context, kind, config.model, config.providerRpm, config.providerDailyLimit);
      },
      recordResult: (id, status, usage, diagnostics) => {
        this.store.finishRequest(id, status, usage);
        this.log('ai_usage', { requestId: id, status, inputTokens: usage.input ?? -1, outputTokens: usage.output ?? -1, thinkingTokens: usage.thinking ?? -1, ...(usage.finishReason ? { finishReason: usage.finishReason } : {}), ...diagnostics });
      },
    };
    try {
      let count = (await provider.countTokens(input, signal)) + overhead;
      this.check(context, signal);
      if (count > config.inputTokenBudget) {
        input.messages = [{ role: 'user', text: message.text }];
        count = (await provider.countTokens(input, signal)) + overhead;
        if (count > config.inputTokenBudget) throw new ProviderError('context_too_large');
      }
    } catch (error) {
      if (safeCode(error) !== 'network' || estimatedTokens(input.messages) + overhead > config.inputTokenBudget) throw error;
      this.log('token_count_local_bound');
    }
    this.check(context, signal);
    input.backendTimeContext = clockContext();
    const response = await provider.generate(input, signal);
    this.check(context, signal);
    if (response.kind === 'tools') {
      if (response.calls.length !== 1) return { text: 'Anh/chị vui lòng gửi từng yêu cầu công cụ riêng.', kind: 'fallback' };
      const call = response.calls[0]!;
      // Terminal tool results are rendered locally, never fed back to the model.
      const evidence = reminderEvidence(message.text, input.messages.slice(0, -1), message.receivedAt);
      const result = await this.tools.execute(context, call, evidence ? { reminder: evidence } : {});
      const clarification = call.name === 'create_reminder' && result.contextEligible;
      if (!clarification) this.store.excludeFromContext(context);
      this.check(context, signal);
      return { text: result.text, kind: clarification ? 'ai' : 'local' };
    }
    if (response.kind === 'output_limit') return { text: 'AI đã chạm giới hạn tạo câu trả lời. Anh/chị vui lòng rút gọn yêu cầu hoặc báo quản trị điều chỉnh hạn mức token.', kind: 'fallback' };
    if (response.kind === 'empty') return { text: 'Tôi chưa tạo được câu trả lời phù hợp. Anh/chị vui lòng diễn đạt lại.', kind: 'fallback' };
    if (response.kind === 'blocked') return { text: 'Tôi chưa thể xử lý nội dung này. Anh/chị vui lòng diễn đạt lại yêu cầu trong phạm vi trợ lý.', kind: 'fallback' };
    if (/^(?:em|tôi|mình|bot)?\s*(?:đã|vừa)\s+(?:gửi|nhắn|kết bạn|vào nhóm|tag)\s+(?:thành công|vào nhóm|tới|cho)\b/iu.test(response.text.trim())) return { text: 'Chưa có thao tác Zalo được thực hiện. Dùng lệnh rõ ràng như “nhắn ngay nhóm 1: kiểm hàng” hoặc gửi riêng link/số điện thoại.', kind: 'local' };
    if (inspectSensitive(response.text)) return { text: 'Tôi không thể hiển thị nội dung có thông tin nhạy cảm. Anh/chị vui lòng diễn đạt lại.', kind: 'fallback' };
    if (/^(?:em|tôi|mình|bot)?\s*(?:đã|vừa)\s+(?:tạo|đặt|lưu)\s+(?:lịch|lời nhắc)\b/iu.test(response.text.trim())) return { text: REMINDER_CLARIFICATION, kind: 'ai' };
    return { text: redactForAi(response.text, [context.senderUid, context.threadId]), kind: 'ai' };
  }
  private async deliver(id: string, context: TurnContext, text: string, operational=false): Promise<void> {
    if (!this.store.markSending(id, context)) return;
    try {
      const target={ ...context, canSend: () => this.accepting && this.store.isActive(context) };
      const result = operational&&this.dependencies.gateway.sendNotification
        ? await this.dependencies.gateway.sendNotification(target,buildOperationalNotification(text))
        : await this.dependencies.gateway.sendText(target,text);
      this.store.finishDelivery(id, result.status === 'confirmed' ? 'sent' : result.status === 'unknown' ? 'unknown' : 'failed', result.status === 'confirmed' ? result.remoteMessageId : undefined);
      if (result.status === 'unknown') this.log('delivery_unknown', { replyId: id, code: result.code });
    } catch {
      // This includes persistence failure after a successful SDK send. Never resend.
      try { this.store.finishDelivery(id, 'unknown'); } catch { /* recovery keeps sending -> unknown */ }
      this.log('delivery_unknown', { replyId: id, code: 'send_or_persist_failed' });
    }
  }
  async recover(): Promise<void> {
    const unknown = this.store.recover();
    if (unknown) this.log('recovery_unknown', { unknownCount: unknown });
    for (const reply of this.store.pendingReplies()) await this.deliver(reply.id, reply.context, reply.content);
  }
  async tickGroups(signal:AbortSignal):Promise<void>{if(this.accepting)await this.zaloActions.tick(signal);}
  async stop(): Promise<void> {
    this.accepting = false;
    await Promise.allSettled(this.queues.values());
  }
}
