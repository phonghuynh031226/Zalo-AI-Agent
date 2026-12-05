/** Versioned SQLite DDL mirrors schema.ts; no external SQL or reference-repo code. */
export const MIGRATION_V1 = `
CREATE TABLE customers (
 id TEXT PRIMARY KEY, display_name TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('active','blocked')), created_at INTEGER NOT NULL
);
CREATE TABLE allowed_zalo_users (
 id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES customers(id),
 bot_account_key TEXT NOT NULL, zalo_uid TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('owner','store_manager','employee')),
 status TEXT NOT NULL CHECK(status IN ('active','blocked')), created_at INTEGER NOT NULL,
 UNIQUE(bot_account_key,zalo_uid), UNIQUE(customer_id,id)
);
CREATE TABLE conversation_messages (
 id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES customers(id),
 allowed_user_id TEXT NOT NULL, bot_account_key TEXT NOT NULL, thread_id TEXT NOT NULL,
 zalo_message_id TEXT, role TEXT NOT NULL CHECK(role IN ('user','assistant')), content TEXT,
 reply_to_id TEXT, state TEXT NOT NULL CHECK(state IN
 ('processing','completed','failed','rate_limited','interrupted','pending','sending','sent','unknown','suppressed')),
 reply_kind TEXT CHECK(reply_kind IN ('ai','local','fallback')), context_eligible INTEGER NOT NULL CHECK(context_eligible IN (0,1)),
 remote_message_id TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
 UNIQUE(customer_id,id), UNIQUE(bot_account_key,thread_id,zalo_message_id), UNIQUE(reply_to_id),
 FOREIGN KEY(customer_id,allowed_user_id) REFERENCES allowed_zalo_users(customer_id,id),
 FOREIGN KEY(customer_id,reply_to_id) REFERENCES conversation_messages(customer_id,id),
 CHECK((role='user' AND zalo_message_id IS NOT NULL AND reply_to_id IS NULL) OR
       (role='assistant' AND zalo_message_id IS NULL AND reply_to_id IS NOT NULL))
);
CREATE INDEX messages_customer_time ON conversation_messages(customer_id,created_at);
CREATE TABLE notes (
 id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES customers(id), source_message_id TEXT NOT NULL,
 content TEXT NOT NULL CHECK(length(content) BETWEEN 1 AND 2000), content_hash TEXT NOT NULL,
 is_redacted INTEGER NOT NULL CHECK(is_redacted IN (0,1)), created_at INTEGER NOT NULL,
 UNIQUE(customer_id,source_message_id),
 FOREIGN KEY(customer_id,source_message_id) REFERENCES conversation_messages(customer_id,id)
);
CREATE INDEX notes_customer_time ON notes(customer_id,created_at);
CREATE TABLE ai_usage (
 id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES customers(id), message_id TEXT NOT NULL,
 request_kind TEXT NOT NULL CHECK(request_kind IN ('count','generate')), attempt INTEGER NOT NULL CHECK(attempt>0),
 model TEXT NOT NULL, status TEXT NOT NULL,
 input_tokens INTEGER CHECK(input_tokens>=0), output_tokens INTEGER CHECK(output_tokens>=0), total_tokens INTEGER CHECK(total_tokens>=0),
 duration_ms INTEGER CHECK(duration_ms>=0), error_code TEXT, created_at INTEGER NOT NULL,
 UNIQUE(message_id,request_kind,attempt),
 FOREIGN KEY(customer_id,message_id) REFERENCES conversation_messages(customer_id,id)
);
CREATE INDEX usage_time ON ai_usage(created_at);
PRAGMA user_version=1;
`;

export const MIGRATION_V2 = `
DROP INDEX IF EXISTS one_active_owner;
DROP INDEX IF EXISTS one_active_owner_customer;
CREATE UNIQUE INDEX one_active_owner_customer ON allowed_zalo_users(customer_id)
 WHERE status='active' AND role='owner';
PRAGMA user_version=2;
`;
export const MIGRATION_V3 = `
ALTER TABLE notes ADD COLUMN reported_at INTEGER;
CREATE TABLE jobs (
 id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES customers(id), allowed_user_id TEXT NOT NULL,
 bot_account_key TEXT NOT NULL, sender_uid TEXT NOT NULL, thread_id TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('reminder','reminder_missed_notice','notes_digest','startup_notice')),
 content TEXT, run_at INTEGER NOT NULL, deadline_at INTEGER NOT NULL,
 timezone TEXT NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
 status TEXT NOT NULL CHECK(status IN ('scheduled','sending','sent','unknown','cancelled','missed','failed')),
 attempts INTEGER NOT NULL DEFAULT 0, lease_token TEXT, lease_until INTEGER,
 next_attempt_at INTEGER NOT NULL, idempotency_key TEXT NOT NULL UNIQUE,
 created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, finished_at INTEGER,
 FOREIGN KEY(customer_id,allowed_user_id) REFERENCES allowed_zalo_users(customer_id,id)
);
CREATE INDEX jobs_due ON jobs(status,next_attempt_at);
CREATE TABLE job_notes (
 job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
 note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
 snapshot_at INTEGER NOT NULL, content_hash TEXT NOT NULL,
 PRIMARY KEY(job_id,note_id)
);
CREATE TABLE startup_cooldowns (
 allowed_user_id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES customers(id),
 reserved_at INTEGER NOT NULL
);
PRAGMA user_version=3;
`;
export const MIGRATION_V4 = `
CREATE TABLE group_join_actions (
 id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
 allowed_user_id TEXT NOT NULL, bot_account_key TEXT NOT NULL, group_id TEXT NOT NULL,
 link TEXT, name TEXT NOT NULL, approval_required INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('pending','sending','joined','approval_required','unknown','rejected','restricted','cancelled','expired')),
 expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
 FOREIGN KEY(customer_id,allowed_user_id) REFERENCES allowed_zalo_users(customer_id,id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX group_join_one_pending ON group_join_actions(allowed_user_id,bot_account_key) WHERE status='pending';
CREATE TABLE group_join_audit (
 id TEXT PRIMARY KEY, action_id TEXT NOT NULL, customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
 bot_account_key TEXT NOT NULL, target_masked TEXT NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX group_join_audit_day ON group_join_audit(status,created_at);
CREATE TABLE group_join_breakers (bot_account_key TEXT PRIMARY KEY, opened_at INTEGER NOT NULL);
PRAGMA user_version=4;
`;
export const MIGRATION_V5=`
CREATE TABLE group_bindings (
 id TEXT PRIMARY KEY,customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
 bot_account_key TEXT NOT NULL,group_id TEXT NOT NULL,name TEXT NOT NULL,number INTEGER NOT NULL,
 UNIQUE(group_id),UNIQUE(customer_id,number)
);
CREATE TABLE bot_contacts (
 customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,bot_account_key TEXT NOT NULL,
 uid TEXT NOT NULL,name TEXT NOT NULL,status TEXT NOT NULL,updated_at INTEGER NOT NULL,
 PRIMARY KEY(customer_id,bot_account_key,uid)
);
CREATE TABLE zalo_actions (
 id TEXT PRIMARY KEY,customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
 allowed_user_id TEXT NOT NULL,bot_account_key TEXT NOT NULL,source_message_id TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('friend','group')),payload TEXT,
 status TEXT NOT NULL CHECK(status IN ('scheduled','sending','sent','unknown','failed','cancelled','missed')),
 run_at INTEGER NOT NULL,attempted_at INTEGER,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,
 UNIQUE(allowed_user_id,source_message_id,kind),
 FOREIGN KEY(customer_id,allowed_user_id) REFERENCES allowed_zalo_users(customer_id,id) ON DELETE CASCADE
);
CREATE INDEX zalo_actions_due ON zalo_actions(status,run_at);
CREATE TABLE zalo_action_audit (
 id TEXT PRIMARY KEY,action_id TEXT NOT NULL,customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
 kind TEXT NOT NULL,status TEXT NOT NULL,created_at INTEGER NOT NULL
);
CREATE TABLE zalo_action_breakers(bot_account_key TEXT PRIMARY KEY,opened_at INTEGER NOT NULL);
CREATE TABLE zalo_clarifications(
 allowed_user_id TEXT PRIMARY KEY,customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
 bot_account_key TEXT NOT NULL,payload TEXT NOT NULL,expires_at INTEGER NOT NULL
);
CREATE TABLE member_aliases(
 customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,bot_account_key TEXT NOT NULL,
 group_id TEXT NOT NULL,alias TEXT NOT NULL,uid TEXT NOT NULL,
 PRIMARY KEY(customer_id,bot_account_key,group_id,alias)
);
PRAGMA user_version=5;
`;
export const MIGRATION_V6=`
PRAGMA foreign_keys=OFF;
DROP INDEX IF EXISTS one_active_owner;
DROP INDEX IF EXISTS one_active_owner_customer;
CREATE TABLE allowed_zalo_users_v6 (
 id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES customers(id),
 bot_account_key TEXT NOT NULL, zalo_uid TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('owner','store_manager','employee')),
 status TEXT NOT NULL CHECK(status IN ('active','blocked')), created_at INTEGER NOT NULL,
 UNIQUE(bot_account_key,zalo_uid), UNIQUE(customer_id,id)
);
INSERT INTO allowed_zalo_users_v6 SELECT id,customer_id,bot_account_key,zalo_uid,role,status,created_at FROM allowed_zalo_users;
DROP TABLE allowed_zalo_users;
ALTER TABLE allowed_zalo_users_v6 RENAME TO allowed_zalo_users;
CREATE UNIQUE INDEX one_active_owner_customer ON allowed_zalo_users(customer_id)
 WHERE status='active' AND role='owner';
PRAGMA foreign_keys=ON;
PRAGMA user_version=6;
`;
export const MIGRATION_V7=`
ALTER TABLE jobs ADD COLUMN repeat_rule TEXT;
PRAGMA user_version=7;
`;
