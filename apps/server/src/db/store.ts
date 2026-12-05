import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { and, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/sqlite-proxy';
import { alias } from 'drizzle-orm/sqlite-core';
import type { AuthContext, ChatMessage, NormalizedMessage, TurnContext, Usage } from '../types.js';
import { messages } from './schema.js';
import { MIGRATION_V1, MIGRATION_V2, MIGRATION_V3, MIGRATION_V4, MIGRATION_V5, MIGRATION_V6, MIGRATION_V7 } from './migration.js';

import { ZaloActionStore } from './zalo-action-store.js';
import { GroupJoinStore } from './group-join-store.js';
import { JobStore } from './job-store.js';

export type Note = { id: string; content: string; createdAt: number };
export type DeliveryState = 'pending' | 'sending' | 'sent' | 'failed' | 'unknown' | 'suppressed';
export type PendingReply = { id: string; content: string; context: TurnContext };
export class AccessError extends Error { readonly code = 'unauthorized'; constructor() { super('Không còn quyền truy cập'); } }
export class LimitError extends Error { readonly code = 'quota'; constructor() { super('Đã chạm hạn mức nội bộ'); } }

export class Store {
  private readonly connection: DatabaseSync;
  private readonly orm;
  readonly jobs: JobStore;
  readonly groupJoins: GroupJoinStore;
  readonly zaloActions:ZaloActionStore;
  private closed = false;

  constructor(filename: string) {
    this.connection = new DatabaseSync(filename);
    this.connection.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000;');
    const version = this.connection.prepare('PRAGMA user_version').get() as { user_version: number };
    if (version.user_version > 7) { this.connection.close(); throw new Error('Phiên bản DB mới hơn ứng dụng'); }
    if (version.user_version === 0) {
      try { this.connection.exec(`BEGIN IMMEDIATE; ${MIGRATION_V1} COMMIT;`); }
      catch (error) { this.connection.exec('ROLLBACK;'); this.connection.close(); throw error; }
    }
    if (version.user_version <= 1) {
      try { this.connection.exec(`BEGIN IMMEDIATE; ${MIGRATION_V2} COMMIT;`); }
      catch (error) { this.connection.exec('ROLLBACK;'); this.connection.close(); throw error; }
    }
    if (version.user_version <= 2) {
      try { this.connection.exec(`BEGIN IMMEDIATE; ${MIGRATION_V3} COMMIT;`); }
      catch (error) { this.connection.exec('ROLLBACK;'); this.connection.close(); throw error; }
    }
    if(version.user_version<=3){
      try{this.connection.exec(`BEGIN IMMEDIATE; ${MIGRATION_V4} COMMIT;`);}
      catch(error){this.connection.exec('ROLLBACK;');this.connection.close();throw error;}
    }
    if(version.user_version<=4){
      try{this.connection.exec(`BEGIN IMMEDIATE; ${MIGRATION_V5} COMMIT;`);}
      catch(error){this.connection.exec('ROLLBACK;');this.connection.close();throw error;}
    }
    if(version.user_version<=5){
      try{this.connection.exec('PRAGMA foreign_keys=OFF; BEGIN IMMEDIATE;');this.connection.exec(MIGRATION_V6);this.connection.exec('COMMIT; PRAGMA foreign_keys=ON;');}
      catch(error){try{this.connection.exec('ROLLBACK; PRAGMA foreign_keys=ON;');}catch{/* preserve migration error */}this.connection.close();throw error;}
    }
    if(version.user_version<=6){
      try{this.connection.exec(`BEGIN IMMEDIATE; ${MIGRATION_V7} COMMIT;`);}
      catch(error){this.connection.exec('ROLLBACK;');this.connection.close();throw error;}
    }
    this.zaloActions=new ZaloActionStore(this.connection,(work)=>this.transaction(work),(context)=>this.isActive(context));
    this.groupJoins=new GroupJoinStore(this.connection,(work)=>this.transaction(work),(context)=>this.isActive(context));
    this.jobs = new JobStore(this.connection, (work) => this.transaction(work), (context) => this.isActive(context));
    // Stable Drizzle sqlite-proxy + Node's built-in sqlite. Reads are typed Drizzle;
    // critical auth/write transitions use short synchronous transactions below.
    this.orm = drizzle(async (query, params: unknown[], method) => {
      const statement = this.connection.prepare(query);
      const values = params as SQLInputValue[];
      if (method === 'run') { statement.run(...values); return { rows: [] }; }
      statement.setReturnArrays(true);
      if (method === 'get') return { rows: (statement.get(...values) ?? []) as unknown[] };
      return { rows: statement.all(...values) as unknown[] };
    });
  }
  close(): void { if (!this.closed) { this.connection.close(); this.closed = true; } }
  private transaction<T>(work: () => T): T {
    this.connection.exec('BEGIN IMMEDIATE');
    try { const result = work(); this.connection.exec('COMMIT'); return result; }
    catch (error) { this.connection.exec('ROLLBACK'); throw error; }
  }
  addOwner(customerId: string, displayName: string, uid: string, accountKey: string): void {
    this.transaction(() => {
      const existing = this.connection.prepare('SELECT customer_id,status FROM allowed_zalo_users WHERE bot_account_key=? AND zalo_uid=?').get(accountKey, uid) as { customer_id: string; status: string } | undefined;
      if (existing && existing.status === 'active' && existing.customer_id !== customerId) throw new Error('UID đã thuộc khách hàng khác');
      this.connection.prepare("INSERT INTO customers VALUES (?,?,'active',?) ON CONFLICT(id) DO NOTHING").run(customerId, displayName, Date.now());
      const customer = this.connection.prepare('SELECT status FROM customers WHERE id=?').get(customerId) as { status: string };
      if (customer.status !== 'active') throw new AccessError();
      this.connection.prepare(`INSERT INTO allowed_zalo_users VALUES (?,?,?,?,'owner','active',?)
        ON CONFLICT(bot_account_key,zalo_uid) DO UPDATE SET customer_id=excluded.customer_id,status='active',role='owner'`).run(randomUUID(), customerId, accountKey, uid, Date.now());
    });
  }
  addCustomer(customerId: string, displayName: string): void {
    this.transaction(() => {
      this.connection.prepare("INSERT INTO customers VALUES (?,?,'active',?) ON CONFLICT(id) DO NOTHING").run(customerId, displayName, Date.now());
      const customer = this.connection.prepare('SELECT status FROM customers WHERE id=?').get(customerId) as { status: string };
      if (customer.status !== 'active') throw new AccessError();
    });
  }
  addStoreManager(customerId: string, uid: string, accountKey: string): void {
    this.transaction(() => {
      const existing = this.connection.prepare('SELECT customer_id,role,status FROM allowed_zalo_users WHERE bot_account_key=? AND zalo_uid=?').get(accountKey, uid) as { customer_id: string; role: string; status: string } | undefined;
      if (existing && existing.status === 'active' && existing.customer_id !== customerId) throw new Error('UID đã thuộc khách hàng khác');
      if (existing?.status === 'active' && existing?.role === 'owner') throw new Error('UID đã là chủ nhà hàng');
      const customer = this.connection.prepare("SELECT status FROM customers WHERE id=?").get(customerId) as { status: string } | undefined;
      if (!customer || customer.status !== 'active') throw new AccessError();
      this.connection.prepare(`INSERT INTO allowed_zalo_users VALUES (?,?,?,?,'store_manager','active',?)
        ON CONFLICT(bot_account_key,zalo_uid) DO UPDATE SET customer_id=excluded.customer_id,status='active',role='store_manager'`).run(randomUUID(), customerId, accountKey, uid, Date.now());
    });
  }
  removeStoreManager(accountKey: string, uid: string): void {
    this.connection.prepare("UPDATE allowed_zalo_users SET status='blocked' WHERE bot_account_key=? AND zalo_uid=? AND role='store_manager'").run(accountKey, uid);
  }
  blockUser(accountKey: string, uid: string): void {
    this.connection.prepare("UPDATE allowed_zalo_users SET status='blocked' WHERE bot_account_key=? AND zalo_uid=?").run(accountKey, uid);
  }
  blockCustomer(customerId: string): void {
    this.connection.prepare("UPDATE customers SET status='blocked' WHERE id=?").run(customerId);
  }
  authorize(message: NormalizedMessage): AuthContext | null {
    if (message.isSelf || message.threadType !== 'private' || message.threadId !== message.senderUid) return null;
    const row = this.connection.prepare(`SELECT u.id AS allowedUserId,u.customer_id AS customerId,u.role AS role
      FROM allowed_zalo_users u JOIN customers c ON c.id=u.customer_id
      WHERE u.bot_account_key=? AND u.zalo_uid=? AND u.status='active' AND u.role IN ('owner','store_manager') AND c.status='active'`)
      .get(message.accountKey, message.senderUid) as { allowedUserId: string; customerId: string; role: 'owner'|'store_manager' } | undefined;
    return row ? { ...row, accountKey: message.accountKey, senderUid: message.senderUid, threadId: message.threadId } : null;
  }
  isActive(context: AuthContext): boolean {
    const current = this.authorize({ ...context, messageId: '', isSelf: false, threadType: 'private', text: '', receivedAt: 0 });
    return current?.allowedUserId === context.allowedUserId && current.customerId === context.customerId;
  }
  assertActive(context: AuthContext): void { if (!this.isActive(context)) throw new AccessError(); }
  claim(context: AuthContext, message: NormalizedMessage, contextEligible = true): TurnContext | null {
    return this.transaction(() => {
      this.assertActive(context);
      const id = randomUUID();
      const result = this.connection.prepare(`INSERT INTO conversation_messages
        (id,customer_id,allowed_user_id,bot_account_key,thread_id,zalo_message_id,role,content,state,context_eligible,created_at,updated_at)
        VALUES (?,?,?,?,?,?,'user',?,'processing',?,?,?) ON CONFLICT(bot_account_key,thread_id,zalo_message_id) DO NOTHING`)
        .run(id, context.customerId, context.allowedUserId, message.accountKey, message.threadId, message.messageId,
          contextEligible ? message.text : null, contextEligible ? 1 : 0, message.receivedAt, message.receivedAt);
      return result.changes ? { ...context, inboundId: id } : null;
    });
  }
  excludeFromContext(context: TurnContext): void {
    this.connection.prepare('UPDATE conversation_messages SET context_eligible=0,content=NULL WHERE customer_id=? AND (id=? OR reply_to_id=?)')
      .run(context.customerId, context.inboundId, context.inboundId);
  }
  setInboundState(context: TurnContext, state: 'failed' | 'rate_limited'): void {
    this.connection.prepare('UPDATE conversation_messages SET state=?,content=NULL,context_eligible=0 WHERE id=? AND customer_id=?')
      .run(state, context.inboundId, context.customerId);
  }
  checkTurnLimit(context: TurnContext, rpm: number, daily: number, now: number): void {
    this.assertActive(context);
    const dayStart = Math.floor((now + 7 * 3_600_000) / 86_400_000) * 86_400_000 - 7 * 3_600_000;
    const count = this.connection.prepare(`SELECT
      sum(CASE WHEN created_at>=? THEN 1 ELSE 0 END) AS minute,
      sum(CASE WHEN created_at>=? THEN 1 ELSE 0 END) AS day
      FROM conversation_messages WHERE allowed_user_id=? AND role='user' AND state<>'rate_limited'
      AND rowid<=(SELECT rowid FROM conversation_messages WHERE id=?)`)
      .get(now - 60_000, dayStart, context.allowedUserId, context.inboundId) as { minute: number; day: number };
    if (count.minute > rpm || count.day > daily) throw new LimitError();
  }
  reserveRequest(context: TurnContext, kind: 'count' | 'generate', model: string, rpm: number, daily: number): string {
    return this.transaction(() => {
      this.assertActive(context);
      const now = Date.now();
      const dayStart = Math.floor((now + 7 * 3_600_000) / 86_400_000) * 86_400_000 - 7 * 3_600_000;
      const count = this.connection.prepare('SELECT sum(CASE WHEN created_at>=? THEN 1 ELSE 0 END) AS minute, sum(CASE WHEN created_at>=? THEN 1 ELSE 0 END) AS day FROM ai_usage')
        .get(now - 60_000, dayStart) as { minute: number; day: number };
      if (count.minute >= rpm || count.day >= daily) throw new LimitError();
      const next = this.connection.prepare('SELECT coalesce(max(attempt),0)+1 AS n FROM ai_usage WHERE message_id=? AND request_kind=?')
        .get(context.inboundId, kind) as { n: number };
      const id = randomUUID();
      this.connection.prepare(`INSERT INTO ai_usage (id,customer_id,message_id,request_kind,attempt,model,status,created_at) VALUES (?,?,?,?,?,?,'pending',?)`)
        .run(id, context.customerId, context.inboundId, kind, next.n, model, now);
      return id;
    });
  }
  finishRequest(id: string, status: string, metrics: Usage): void {
    this.connection.prepare(`UPDATE ai_usage SET status=?, input_tokens=?,output_tokens=?,total_tokens=?,duration_ms=max(0,?-created_at),error_code=? WHERE id=?`)
      .run(status, metrics.input ?? null, metrics.output ?? null, metrics.total ?? null, Date.now(), status === 'success' ? null : status, id);
  }
  async history(context: AuthContext, limit: number): Promise<ChatMessage[]> {
    this.assertActive(context);
    const parent = alias(messages, 'parent');
    const rows = await this.orm.select({ role: messages.role, text: messages.content }).from(messages)
      .leftJoin(parent, eq(messages.replyToId, parent.id))
      .where(and(eq(messages.customerId, context.customerId), eq(messages.contextEligible, true), isNotNull(messages.content), inArray(messages.state, ['completed', 'sent'])))
      .orderBy(desc(sql`coalesce(${parent.createdAt},${messages.createdAt})`), desc(sql`coalesce("parent".rowid,"conversation_messages".rowid)`), desc(sql`CASE WHEN ${messages.role}='assistant' THEN 1 ELSE 0 END`)).limit(limit);
    this.assertActive(context);
    return rows.reverse().map((row) => ({ role: row.role === 'user' ? 'user' : 'model', text: row.text! }));
  }
  saveNote(context: TurnContext, content: string, isRedacted: boolean): Note {
    return this.transaction(() => {
      this.assertActive(context);
      const hash = createHash('sha256').update(content).digest('hex');
      const existing = this.connection.prepare('SELECT id,content,created_at AS createdAt,content_hash AS hash FROM notes WHERE customer_id=? AND source_message_id=?')
        .get(context.customerId, context.inboundId) as (Note & { hash: string }) | undefined;
      if (existing) { if (existing.hash !== hash) throw new Error('note_conflict'); return { id: existing.id, content: existing.content, createdAt: existing.createdAt }; }
      const note = { id: randomUUID(), content, createdAt: Date.now() };
      this.connection.prepare('INSERT INTO notes (id,customer_id,source_message_id,content,content_hash,is_redacted,created_at) VALUES (?,?,?,?,?,?,?)')
        .run(note.id, context.customerId, context.inboundId, content, hash, isRedacted ? 1 : 0, note.createdAt);
      return note;
    });
  }
  async listNotes(context: AuthContext, limit: number): Promise<Note[]> {
    this.assertActive(context);
    const result = this.connection
      .prepare('SELECT id, content, created_at AS createdAt FROM notes WHERE customer_id=? AND reported_at IS NULL ORDER BY created_at ASC, id ASC LIMIT ?')
      .all(context.customerId, limit) as Note[];
    this.assertActive(context);
    return result;
  }
  completeNoteByNumber(context: AuthContext, number: number): Note | null {
    return this.transaction(() => {
      this.assertActive(context);
      if (!Number.isInteger(number) || number < 1) return null;
      const rows = this.connection
        .prepare('SELECT id, content, created_at AS createdAt FROM notes WHERE customer_id=? AND reported_at IS NULL ORDER BY created_at ASC, id ASC')
        .all(context.customerId) as Note[];
      const target = rows[number - 1];
      if (!target) return null;
      this.connection.prepare('UPDATE notes SET reported_at=? WHERE id=? AND customer_id=?').run(Date.now(), target.id, context.customerId);
      return target;
    });
  }
  deleteNoteByNumber(context: AuthContext, number: number): Note | null {
    return this.transaction(() => {
      this.assertActive(context);
      if (!Number.isInteger(number) || number < 1) return null;
      const rows = this.connection
        .prepare('SELECT id, content, created_at AS createdAt FROM notes WHERE customer_id=? AND reported_at IS NULL ORDER BY created_at ASC, id ASC')
        .all(context.customerId) as Note[];
      const target = rows[number - 1];
      if (!target) return null;
      this.connection.prepare('DELETE FROM notes WHERE id=? AND customer_id=?').run(target.id, context.customerId);
      return target;
    });
  }
  deleteNote(customerId: string, id: string): boolean {
    return Boolean(this.connection.prepare('DELETE FROM notes WHERE id=? AND customer_id=?').run(id, customerId).changes);
  }
  deleteNoteAsOwner(context: AuthContext, id: string): boolean {
    return this.transaction(() => { this.assertActive(context); return this.deleteNote(context.customerId, id); });
  }
  getNote(context: AuthContext, id: string): Note | undefined {
    this.assertActive(context);
    return this.connection.prepare('SELECT id,content,created_at AS createdAt FROM notes WHERE id=? AND customer_id=?')
      .get(id, context.customerId) as Note | undefined;
  }
  prepareReply(context: TurnContext, text: string, kind: 'ai' | 'fallback' | 'local'): string {
    return this.transaction(() => {
      this.assertActive(context);
      const id = randomUUID(), now = Date.now();
      this.connection.prepare(`INSERT INTO conversation_messages
        (id,customer_id,allowed_user_id,bot_account_key,thread_id,role,content,reply_to_id,state,reply_kind,context_eligible,created_at,updated_at)
        VALUES (?,?,?,?,?,'assistant',?,?,'pending',?,?,?,?)`)
        .run(id, context.customerId, context.allowedUserId, context.accountKey, context.threadId, text, context.inboundId, kind, kind === 'ai' ? 1 : 0, now, now);
      return id;
    });
  }
  markSending(id: string, context: AuthContext): boolean {
    return this.transaction(() => {
      if (!this.isActive(context)) {
        this.connection.prepare("UPDATE conversation_messages SET state='suppressed',content=NULL WHERE id=? AND state='pending'").run(id);
        return false;
      }
      return Boolean(this.connection.prepare("UPDATE conversation_messages SET state='sending',updated_at=? WHERE id=? AND customer_id=? AND state='pending'")
        .run(Date.now(), id, context.customerId).changes);
    });
  }
  finishDelivery(id: string, state: 'sent' | 'failed' | 'unknown', remoteId?: string): void {
    this.transaction(() => {
      this.connection.prepare('UPDATE conversation_messages SET state=?,remote_message_id=?,updated_at=?,content=CASE WHEN context_eligible=0 THEN NULL ELSE content END WHERE id=? AND state=\'sending\'')
        .run(state, remoteId ?? null, Date.now(), id);
      this.connection.prepare(`UPDATE conversation_messages SET state=CASE WHEN state='rate_limited' THEN state ELSE ? END,
        context_eligible=CASE WHEN ?='sent' THEN context_eligible ELSE 0 END WHERE id=(SELECT reply_to_id FROM conversation_messages WHERE id=?)`)
        .run(state === 'sent' ? 'completed' : 'failed', state, id);
      if (state !== 'sent') this.connection.prepare('UPDATE conversation_messages SET content=NULL,context_eligible=0 WHERE id=? OR id=(SELECT reply_to_id FROM conversation_messages WHERE id=?)').run(id, id);
    });
  }
  deliveryState(id: string): string | undefined {
    return (this.connection.prepare('SELECT state FROM conversation_messages WHERE id=?').get(id) as { state: string } | undefined)?.state;
  }
  recover(): number {
    return this.transaction(() => {
      this.groupJoins.recoverInTransaction();
      this.zaloActions.recoverInTransaction();
      const unknown = this.connection.prepare("UPDATE conversation_messages SET state='unknown',content=NULL,context_eligible=0 WHERE state='sending'").run().changes;
      this.connection.prepare("UPDATE conversation_messages SET state='suppressed',content=NULL,context_eligible=0 WHERE state='pending' AND created_at<?").run(Date.now() - 120_000);
      this.connection.exec("UPDATE conversation_messages SET state='interrupted',content=NULL,context_eligible=0 WHERE state='processing'; UPDATE ai_usage SET status='unknown' WHERE status='pending';");
      return Number(unknown);
    });
  }
  pendingReplies(): PendingReply[] {
    const rows = this.connection.prepare(`SELECT m.id,m.content,m.customer_id AS customerId,m.allowed_user_id AS allowedUserId,
      m.bot_account_key AS accountKey,m.thread_id AS threadId,u.zalo_uid AS senderUid,m.reply_to_id AS inboundId
      FROM conversation_messages m JOIN allowed_zalo_users u ON u.id=m.allowed_user_id
      WHERE m.state='pending' ORDER BY m.created_at`).all() as Array<AuthContext & { id: string; content: string; inboundId: string }>;
    return rows.map(({ id, content, ...context }) => ({ id, content, context }));
  }
  prune(maxMessages: number, now: number): void {
    this.transaction(() => {
      this.connection.prepare(`UPDATE conversation_messages SET content=NULL WHERE created_at<? AND state NOT IN ('pending','sending')`)
        .run(now - 30 * 86_400_000);
      this.connection.prepare(`UPDATE conversation_messages SET content=NULL WHERE id IN
        (SELECT id FROM (SELECT m.id,row_number() OVER (PARTITION BY m.customer_id
          ORDER BY coalesce(p.created_at,m.created_at) DESC,coalesce(p.rowid,m.rowid) DESC,
          CASE WHEN m.role='assistant' THEN 1 ELSE 0 END DESC) AS n
         FROM conversation_messages m LEFT JOIN conversation_messages p ON p.id=m.reply_to_id
         WHERE m.state IN ('completed','sent') AND m.content IS NOT NULL) WHERE n>?)`)
        .run(maxMessages);
      this.jobs.pruneInTransaction(now);
      this.groupJoins.pruneInTransaction(now);
      this.zaloActions.pruneInTransaction(now);
      this.connection.prepare('DELETE FROM ai_usage WHERE created_at<?').run(now - 90 * 86_400_000);
    });
  }
  purgeCustomer(customerId: string): void {
    this.transaction(() => {
      this.blockCustomer(customerId);
      this.jobs.purgeCustomerInTransaction(customerId);
      this.connection.prepare('DELETE FROM notes WHERE customer_id=?').run(customerId);
      this.connection.prepare('DELETE FROM ai_usage WHERE customer_id=?').run(customerId);
      this.connection.prepare("DELETE FROM conversation_messages WHERE customer_id=? AND role='assistant'").run(customerId);
      this.connection.prepare('DELETE FROM conversation_messages WHERE customer_id=?').run(customerId);
      this.connection.prepare('DELETE FROM allowed_zalo_users WHERE customer_id=?').run(customerId);
      this.connection.prepare('DELETE FROM customers WHERE id=?').run(customerId);
    });
  }

  getDashboardSummary(accountKey: string): {
    customers: number;
    notes: number;
    scheduledJobs: number;
    sentJobs: number;
    groupBindings: number;
    botContacts: number;
    groupJoinBreakerOpen: boolean;
    zaloActionBreakerOpen: boolean;
  } {
    const count = (sqlText: string, ...args: SQLInputValue[]) =>
      Number((this.connection.prepare(sqlText).get(...args) as { c: number } | undefined)?.c ?? 0);
    const groupBreaker = Boolean(this.connection.prepare('SELECT 1 FROM group_join_breakers WHERE bot_account_key=?').get(accountKey));
    const actionBreaker = Boolean(this.connection.prepare('SELECT 1 FROM zalo_action_breakers WHERE bot_account_key=?').get(accountKey));
    return {
      customers: count("SELECT COUNT(*) AS c FROM customers WHERE status='active'"),
      notes: count('SELECT COUNT(*) AS c FROM notes'),
      scheduledJobs: count("SELECT COUNT(*) AS c FROM jobs WHERE status='scheduled'"),
      sentJobs: count("SELECT COUNT(*) AS c FROM jobs WHERE status='sent'"),
      groupBindings: count('SELECT COUNT(*) AS c FROM group_bindings WHERE bot_account_key=?', accountKey),
      botContacts: count('SELECT COUNT(*) AS c FROM bot_contacts WHERE bot_account_key=?', accountKey),
      groupJoinBreakerOpen: groupBreaker,
      zaloActionBreakerOpen: actionBreaker,
    };
  }

  listAllNotes(limit = 100): Array<{ id: string; customerId: string; customerName: string; content: string; createdAt: number; reportedAt: number | null }> {
    return this.connection.prepare(`
      SELECT n.id, n.customer_id AS customerId, coalesce(c.display_name, n.customer_id) AS customerName, n.content, n.created_at AS createdAt, n.reported_at AS reportedAt
      FROM notes n LEFT JOIN customers c ON c.id = n.customer_id
      ORDER BY (n.reported_at IS NOT NULL) ASC, n.created_at ASC, n.id ASC LIMIT ?
    `).all(limit) as Array<{ id: string; customerId: string; customerName: string; content: string; createdAt: number; reportedAt: number | null }>;
  }

  toggleNoteDoneById(id: string, done: boolean): boolean {
    return Boolean(this.connection.prepare('UPDATE notes SET reported_at=? WHERE id=?').run(done ? Date.now() : null, id).changes);
  }

  listAllGroupSchedules(accountKey: string, limit = 100): Array<{ id: string; customerId: string; customerName: string; payload: unknown; status: string; runAt: number; createdAt: number }> {
    const rows = this.connection.prepare(`
      SELECT a.id, a.customer_id AS customerId, coalesce(c.display_name, a.customer_id) AS customerName,
        a.payload, a.status, a.run_at AS runAt, a.created_at AS createdAt
      FROM zalo_actions a LEFT JOIN customers c ON c.id = a.customer_id
      WHERE a.bot_account_key=? AND a.kind='group' AND a.payload IS NOT NULL
      ORDER BY (a.status='scheduled') DESC, a.run_at ASC LIMIT ?
    `).all(accountKey, limit) as Array<{ id: string; customerId: string; customerName: string; payload: string; status: string; runAt: number; createdAt: number }>;
    return rows.map((r) => ({ ...r, payload: JSON.parse(r.payload) as unknown }));
  }

  cancelGroupScheduleById(accountKey: string, id: string): boolean {
    return Boolean(this.connection.prepare("UPDATE zalo_actions SET status='cancelled', payload=NULL, updated_at=? WHERE id=? AND bot_account_key=? AND kind='group' AND status='scheduled'").run(Date.now(), id, accountKey).changes);
  }

  deleteNoteById(id: string): boolean {
    return Boolean(this.connection.prepare('DELETE FROM notes WHERE id=?').run(id).changes);
  }

  listAllJobs(limit = 100): Array<{ id: string; customerId: string; customerName: string; kind: string; content: string | null; runAt: number; status: string; createdAt: number }> {
    return this.connection.prepare(`
      SELECT j.id, j.customer_id AS customerId, c.display_name AS customerName, j.kind, j.content, j.run_at AS runAt, j.status, j.created_at AS createdAt
      FROM jobs j LEFT JOIN customers c ON c.id = j.customer_id
      ORDER BY j.run_at DESC LIMIT ?
    `).all(limit) as Array<{ id: string; customerId: string; customerName: string; kind: string; content: string | null; runAt: number; status: string; createdAt: number }>;
  }

  cancelJobById(id: string): boolean {
    return Boolean(this.connection.prepare("UPDATE jobs SET status='cancelled', updated_at=?, finished_at=? WHERE id=? AND status='scheduled'").run(Date.now(), Date.now(), id).changes);
  }

  listAuthorizedUids(accountKey: string): Array<{ uid: string; customerId: string; customerName: string; role: string; status: string; customerStatus: string }> {
    return this.connection.prepare(`
      SELECT u.zalo_uid AS uid, u.customer_id AS customerId, coalesce(c.display_name, u.customer_id) AS customerName,
        u.role, u.status, coalesce(c.status, 'active') AS customerStatus
      FROM allowed_zalo_users u
      LEFT JOIN customers c ON c.id = u.customer_id
      WHERE u.bot_account_key=?
    `).all(accountKey) as Array<{ uid: string; customerId: string; customerName: string; role: string; status: string; customerStatus: string }>;
  }

  listCustomers(): Array<{ id: string; displayName: string; status: string; createdAt: number; ownersCount: number; owners: Array<{ uid: string; role: string; status: string }> }> {
    const rows = this.connection.prepare(`
      SELECT c.id, c.display_name AS displayName, c.status, c.created_at AS createdAt,
        (SELECT COUNT(*) FROM allowed_zalo_users u WHERE u.customer_id = c.id AND u.status='active') AS ownersCount
      FROM customers c ORDER BY c.created_at DESC
    `).all() as Array<{ id: string; displayName: string; status: string; createdAt: number; ownersCount: number }>;
    return rows.map((r) => ({
      ...r,
      owners: this.connection
        .prepare('SELECT zalo_uid AS uid, role, status FROM allowed_zalo_users WHERE customer_id=?')
        .all(r.id) as Array<{ uid: string; role: string; status: string }>,
    }));
  }

  listGroupBindings(accountKey: string): Array<{ id: string; customerId: string; customerName: string; groupId: string; name: string; number: number }> {
    return this.connection.prepare(`
      SELECT gb.id, gb.customer_id AS customerId, coalesce(c.display_name, gb.customer_id) AS customerName,
        gb.group_id AS groupId, gb.name, gb.number
      FROM group_bindings gb
      LEFT JOIN customers c ON c.id = gb.customer_id
      WHERE gb.bot_account_key=?
      ORDER BY gb.customer_id ASC, gb.number ASC
    `).all(accountKey) as Array<{ id: string; customerId: string; customerName: string; groupId: string; name: string; number: number }>;
  }

  assignGroupToCustomer(accountKey: string, customerId: string, groupId: string, name: string): { number: number; customerName: string } {
    return this.transaction(() => {
      const customer = this.connection.prepare("SELECT display_name AS displayName, status FROM customers WHERE id=?").get(customerId) as { displayName: string; status: string } | undefined;
      if (!customer || customer.status !== 'active') throw new Error('Khách hàng không tồn tại hoặc đã bị khóa');
      const existing = this.connection.prepare('SELECT id, customer_id AS customerId, number FROM group_bindings WHERE group_id=? AND bot_account_key=?')
        .get(groupId, accountKey) as { id: string; customerId: string; number: number } | undefined;
      if (existing && existing.customerId === customerId) {
        this.connection.prepare('UPDATE group_bindings SET name=? WHERE id=?').run(name, existing.id);
        return { number: existing.number, customerName: customer.displayName };
      }
      if (existing) {
        this.connection.prepare('DELETE FROM group_bindings WHERE id=?').run(existing.id);
      }
      const next = this.connection.prepare('SELECT coalesce(max(number),0)+1 AS n FROM group_bindings WHERE customer_id=? AND bot_account_key=?')
        .get(customerId, accountKey) as { n: number };
      this.connection.prepare('INSERT INTO group_bindings VALUES (?,?,?,?,?,?)')
        .run(randomUUID(), customerId, accountKey, groupId, name, next.n);
      return { number: next.n, customerName: customer.displayName };
    });
  }

  unassignGroup(accountKey: string, groupId: string): boolean {
    return Boolean(this.connection.prepare('DELETE FROM group_bindings WHERE bot_account_key=? AND group_id=?').run(accountKey, groupId).changes);
  }

  resetBreakers(accountKey: string): void {
    this.zaloActions.reset(accountKey);
    this.groupJoins.resetBreaker(accountKey);
  }
}
