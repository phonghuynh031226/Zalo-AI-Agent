import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Zalo, LoginQRCallbackEventType, ThreadType, type API, type LoginQRCallbackEvent } from 'zca-js';
import { z } from 'zod';
import type { Config } from '../config.js';
import type { NormalizedMessage, ReplyTarget, SafeLog, SendOutcome, ZaloGateway } from '../types.js';
import { withDeadline } from '../ai/gemini.js';
import { FileSessionStore, type SessionStorage } from './session.js';
import { asStartupError, type StartupError } from '../startup-errors.js';

const incomingSchema = z.object({
  type: z.literal(0), isSelf: z.literal(false), threadId: z.string().min(1).max(256),
  data: z.object({ msgId: z.string().min(1).max(256), uidFrom: z.string().min(1).max(256), content: z.string().min(1) }),
});
export function normalizeMessage(raw: unknown, accountKey: string): NormalizedMessage | null {
  const parsed = incomingSchema.safeParse(raw);
  if (!parsed.success || parsed.data.threadId !== parsed.data.data.uidFrom) return null;
  const m = parsed.data;
  return { accountKey, messageId: m.data.msgId, threadId: m.threadId, senderUid: m.data.uidFrom, threadType: 'private', isSelf: false, text: m.data.content, receivedAt: Date.now() };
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
  constructor(private readonly config: Config, private readonly dependencies: { factory?: () => Zalo; session?: SessionStorage; log?: SafeLog; onQr?: (path: string) => void; onConnected?: () => void } = {}) {
    this.session = dependencies.session ?? new FileSessionStore(join(config.dataDir, 'sessions'));
  }
  get status(): GatewayState { return this.state; }
  private log(event: string): void { this.dependencies.log?.(event); }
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
        const message = normalizeMessage(raw, this.config.accountKey);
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
  private async sendOne(target: ReplyTarget, text: string): Promise<SendOutcome> {
    if (!this.api || this.stopped || this.state !== 'online' || target.accountKey !== this.config.accountKey || target.threadId !== target.senderUid || !text.trim()) return { status: 'rejected', code: 'invalid_target_or_state' };
    const interval = this.config.sendDelayMinMs + Math.floor(Math.random() * (this.config.sendDelayMaxMs - this.config.sendDelayMinMs + 1));
    let now = Date.now();
    while (this.sentAt.length && this.sentAt[0]! <= now - 60_000) this.sentAt.shift();
    const rateWait = this.sentAt.length >= this.config.sendRpm ? this.sentAt[this.sentAt.length - this.config.sendRpm]! + 60_000 - now : 0;
    const wait = Math.max(0, this.lastStart === undefined ? 0 : this.lastStart + interval - now, rateWait);
    if (wait) await delay(wait);
    if (this.stopped || this.status !== 'online' || (target.canSend && !target.canSend())) return { status: 'rejected', code: 'unauthorized_or_stopped' };
    now = Date.now(); this.lastStart = now; this.sentAt.push(now);
    try {
      const result = await withDeadline(() => this.api!.sendMessage(text, target.threadId, ThreadType.User), new AbortController().signal, this.config.sendTimeoutMs);
      const id = result.message?.msgId;
      // ZCA passes decoded server data through; its number-only type is not runtime validation.
      const receipt = typeof id === 'string' && /^[1-9][0-9]{0,255}$/.test(id) ? id
        : typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? String(id) : undefined;
      return receipt ? { status: 'confirmed', remoteMessageId: receipt } : { status: 'unknown', code: 'missing_receipt' };
    } catch { return { status: 'unknown', code: 'sdk_send_failed_or_timeout' }; }
  }
  async stop(): Promise<void> {
    this.stopped = true; this.state = 'offline';
    this.abortQr?.(); this.abortQr = undefined;
    clearTimeout(this.reconnectTimer); clearTimeout(this.healthyTimer);
    this.reconnectTimer = undefined; this.healthyTimer = undefined;
    this.api?.listener.stop();
    await this.session.clearQr();
  }
}
