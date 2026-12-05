import { integer, sqliteTable, text, uniqueIndex, index,primaryKey } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

export const customers = sqliteTable('customers', {
  id: text('id').primaryKey(), displayName: text('display_name').notNull(),
  status: text('status', { enum: ['active', 'blocked'] }).notNull(),
  createdAt: integer('created_at').notNull(),
});
export const allowedUsers = sqliteTable('allowed_zalo_users', {
  id: text('id').primaryKey(), customerId: text('customer_id').notNull().references(() => customers.id),
  accountKey: text('bot_account_key').notNull(), uid: text('zalo_uid').notNull(),
  role: text('role', { enum: ['owner', 'store_manager', 'employee'] }).notNull(),
  status: text('status', { enum: ['active', 'blocked'] }).notNull(),
  createdAt: integer('created_at').notNull(),
}, (t) => [uniqueIndex('allowed_account_uid').on(t.accountKey, t.uid), uniqueIndex('one_active_owner_customer').on(t.customerId).where(sql`${t.status}='active' AND ${t.role}='owner'`)]);
export const messages = sqliteTable('conversation_messages', {
  id: text('id').primaryKey(), customerId: text('customer_id').notNull().references(() => customers.id),
  allowedUserId: text('allowed_user_id').notNull(), accountKey: text('bot_account_key').notNull(),
  threadId: text('thread_id').notNull(), zaloMessageId: text('zalo_message_id'),
  role: text('role', { enum: ['user', 'assistant'] }).notNull(), content: text('content'),
  replyToId: text('reply_to_id'), state: text('state').notNull(), replyKind: text('reply_kind'),
  contextEligible: integer('context_eligible', { mode: 'boolean' }).notNull(),
  remoteMessageId: text('remote_message_id'), createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, (t) => [index('messages_customer_time').on(t.customerId, t.createdAt)]);
export const notes = sqliteTable('notes', {
  id: text('id').primaryKey(), customerId: text('customer_id').notNull().references(() => customers.id),
  sourceMessageId: text('source_message_id').notNull(), content: text('content').notNull(),
  contentHash: text('content_hash').notNull(), isRedacted: integer('is_redacted', { mode: 'boolean' }).notNull(),
  reportedAt: integer('reported_at'),
  createdAt: integer('created_at').notNull(),
}, (t) => [uniqueIndex('notes_source').on(t.customerId, t.sourceMessageId), index('notes_customer_time').on(t.customerId, t.createdAt)]);
export const usage = sqliteTable('ai_usage', {
  id: text('id').primaryKey(), customerId: text('customer_id').notNull().references(() => customers.id),
  messageId: text('message_id').notNull(), requestKind: text('request_kind', { enum: ['count', 'generate'] }).notNull(),
  attempt: integer('attempt').notNull(), model: text('model').notNull(), status: text('status').notNull(),
  inputTokens: integer('input_tokens'), outputTokens: integer('output_tokens'), totalTokens: integer('total_tokens'),
  durationMs: integer('duration_ms'), errorCode: text('error_code'), createdAt: integer('created_at').notNull(),
}, (t) => [uniqueIndex('usage_attempt').on(t.messageId, t.requestKind, t.attempt), index('usage_time').on(t.createdAt)]);

export const jobs = sqliteTable('jobs', {
  id: text('id').primaryKey(), customerId: text('customer_id').notNull().references(() => customers.id),
  allowedUserId: text('allowed_user_id').notNull(), accountKey: text('bot_account_key').notNull(),
  senderUid: text('sender_uid').notNull(), threadId: text('thread_id').notNull(),
  kind: text('kind', { enum: ['reminder','reminder_missed_notice','notes_digest','startup_notice'] }).notNull(),
  content: text('content'), runAt: integer('run_at').notNull(), deadlineAt: integer('deadline_at').notNull(),
  timezone: text('timezone').notNull().default('Asia/Ho_Chi_Minh'),
  status: text('status', { enum: ['scheduled','sending','sent','unknown','cancelled','missed','failed'] }).notNull(),
  attempts: integer('attempts').notNull().default(0), leaseToken: text('lease_token'), leaseUntil: integer('lease_until'),
  nextAttemptAt: integer('next_attempt_at').notNull(), idempotencyKey: text('idempotency_key').notNull().unique(),
  repeatRule: text('repeat_rule'),
  createdAt: integer('created_at').notNull(), updatedAt: integer('updated_at').notNull(), finishedAt: integer('finished_at'),
}, (t) => [index('jobs_due').on(t.status,t.nextAttemptAt)]);
export const jobNotes = sqliteTable('job_notes', {
  jobId: text('job_id').notNull().references(() => jobs.id,{onDelete:'cascade'}),
  noteId: text('note_id').notNull().references(() => notes.id,{onDelete:'cascade'}),
  snapshotAt: integer('snapshot_at').notNull(), contentHash: text('content_hash').notNull(),
}, (t) => [uniqueIndex('job_notes_pair').on(t.jobId,t.noteId)]);
export const startupCooldowns = sqliteTable('startup_cooldowns', {
  allowedUserId: text('allowed_user_id').primaryKey(), customerId: text('customer_id').notNull().references(() => customers.id),
  reservedAt: integer('reserved_at').notNull(),
});
export const groupJoinActions=sqliteTable('group_join_actions',{
 id:text('id').primaryKey(),customerId:text('customer_id').notNull().references(()=>customers.id,{onDelete:'cascade'}),
 allowedUserId:text('allowed_user_id').notNull(),accountKey:text('bot_account_key').notNull(),groupId:text('group_id').notNull(),
 link:text('link'),name:text('name').notNull(),approvalRequired:integer('approval_required',{mode:'boolean'}).notNull(),
 status:text('status',{enum:['pending','sending','joined','approval_required','unknown','rejected','restricted','cancelled','expired']}).notNull(),
 expiresAt:integer('expires_at').notNull(),createdAt:integer('created_at').notNull(),updatedAt:integer('updated_at').notNull(),
},t=>[uniqueIndex('group_join_one_pending').on(t.allowedUserId,t.accountKey).where(sql`${t.status}='pending'`)]);
export const groupJoinAudit=sqliteTable('group_join_audit',{
 id:text('id').primaryKey(),actionId:text('action_id').notNull(),customerId:text('customer_id').notNull().references(()=>customers.id,{onDelete:'cascade'}),
 accountKey:text('bot_account_key').notNull(),targetMasked:text('target_masked').notNull(),status:text('status').notNull(),createdAt:integer('created_at').notNull(),
},t=>[index('group_join_audit_day').on(t.status,t.createdAt)]);
export const groupJoinBreakers=sqliteTable('group_join_breakers',{
 accountKey:text('bot_account_key').primaryKey(),openedAt:integer('opened_at').notNull(),
});
export const groupBindings=sqliteTable('group_bindings',{
 id:text('id').primaryKey(),customerId:text('customer_id').notNull().references(()=>customers.id,{onDelete:'cascade'}),accountKey:text('bot_account_key').notNull(),
 groupId:text('group_id').notNull(),name:text('name').notNull(),number:integer('number').notNull(),
},t=>[uniqueIndex('one_customer_per_zalo_group').on(t.groupId),uniqueIndex('group_customer_number').on(t.customerId,t.number)]);
export const botContacts=sqliteTable('bot_contacts',{
 customerId:text('customer_id').notNull().references(()=>customers.id,{onDelete:'cascade'}),accountKey:text('bot_account_key').notNull(),uid:text('uid').notNull(),name:text('name').notNull(),status:text('status').notNull(),updatedAt:integer('updated_at').notNull(),
},t=>[primaryKey({columns:[t.customerId,t.accountKey,t.uid]})]);
export const zaloActions=sqliteTable('zalo_actions',{
 id:text('id').primaryKey(),customerId:text('customer_id').notNull().references(()=>customers.id,{onDelete:'cascade'}),allowedUserId:text('allowed_user_id').notNull(),accountKey:text('bot_account_key').notNull(),sourceMessageId:text('source_message_id').notNull(),
 kind:text('kind',{enum:['friend','group']}).notNull(),payload:text('payload'),status:text('status',{enum:['scheduled','sending','sent','unknown','failed','cancelled','missed']}).notNull(),runAt:integer('run_at').notNull(),attemptedAt:integer('attempted_at'),createdAt:integer('created_at').notNull(),updatedAt:integer('updated_at').notNull(),
},t=>[uniqueIndex('zalo_action_source').on(t.allowedUserId,t.sourceMessageId,t.kind),index('zalo_actions_due').on(t.status,t.runAt)]);
export const zaloActionAudit=sqliteTable('zalo_action_audit',{
 id:text('id').primaryKey(),actionId:text('action_id').notNull(),customerId:text('customer_id').notNull().references(()=>customers.id,{onDelete:'cascade'}),kind:text('kind').notNull(),status:text('status').notNull(),createdAt:integer('created_at').notNull(),
});
export const zaloActionBreakers=sqliteTable('zalo_action_breakers',{accountKey:text('bot_account_key').primaryKey(),openedAt:integer('opened_at').notNull()});
export const zaloClarifications=sqliteTable('zalo_clarifications',{
 allowedUserId:text('allowed_user_id').primaryKey(),customerId:text('customer_id').notNull().references(()=>customers.id,{onDelete:'cascade'}),accountKey:text('bot_account_key').notNull(),payload:text('payload').notNull(),expiresAt:integer('expires_at').notNull(),
});
export const memberAliases=sqliteTable('member_aliases',{
 customerId:text('customer_id').notNull().references(()=>customers.id,{onDelete:'cascade'}),accountKey:text('bot_account_key').notNull(),groupId:text('group_id').notNull(),alias:text('alias').notNull(),uid:text('uid').notNull(),
},t=>[primaryKey({columns:[t.customerId,t.accountKey,t.groupId,t.alias]})]);
