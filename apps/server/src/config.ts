import { parse, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { StartupError } from './startup-errors.js';

export const PROJECT_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export function resolveDataDirectory(value: string | undefined): string {
  const configured = z.string().trim().min(1).safeParse(value ?? 'data');
  if (!configured.success || configured.data.includes('\0')) throw new StartupError('INVALID_DATA_DIR');
  try {
    const directory = resolve(PROJECT_ROOT, configured.data);
    if (directory.toLowerCase() === resolve(PROJECT_ROOT).toLowerCase() || directory === parse(directory).root) throw new StartupError('INVALID_DATA_DIR');
    return directory;
  } catch { throw new StartupError('INVALID_DATA_DIR'); }
}
const integer = (fallback: number, max = 1_000_000) => z.coerce.number().int().min(1).max(max).default(fallback);
const clockTime = z.string().regex(/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/);
const schema = z.object({
  GEMINI_API_KEY: z.string().trim().min(1),
  GEMINI_MODEL: z.string().trim().min(1),
  BOT_ACCOUNT_KEY: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/).default('default'),
  DATA_DIR: z.string().trim().min(1).default('data'),
  HOST: z.enum(['127.0.0.1', '::1']).default('127.0.0.1'),
  PORT: integer(3000, 65535),
  USER_RPM: integer(10, 1000),
  USER_DAILY_LIMIT: integer(100),
  PROVIDER_RPM: integer(20, 10_000),
  PROVIDER_DAILY_LIMIT: integer(500),
  HISTORY_MESSAGES: integer(20, 200),
  INPUT_TOKEN_BUDGET: integer(6000, 100_000),
  MAX_OUTPUT_TOKENS: integer(4096, 8000),
  GEMINI_THINKING_LEVEL: z.enum(['low', 'medium', 'high', 'default']).default('low'),
  GEMINI_TIMEOUT_MS: integer(15_000, 120_000),
  TURN_TIMEOUT_MS: integer(45_000, 180_000),
  SEND_TIMEOUT_MS: integer(15_000, 60_000),
  SEND_DELAY_MIN_MS: integer(1000, 60_000),
  SEND_DELAY_MAX_MS: integer(1500, 60_000),
  SEND_RPM: integer(20, 100),
  SCHEDULER_POLL_MS: integer(15000, 60000),
  JOB_LEASE_MS: integer(120000, 600000),
  REMINDER_GRACE_MINUTES: integer(15, 1440),
  REMINDER_MAX_PENDING: integer(100, 1000),
  JOB_MAX_ATTEMPTS: integer(3, 10),
  JOB_RETRY_DELAY_MS: integer(60000, 3600000),
  NOTES_REPORT_TIME: clockTime.default('07:00'),
  NOTES_CATCHUP_UNTIL: clockTime.default('12:00'),
  STARTUP_NOTICE_ENABLED: z.enum(['true', 'false']).default('true'),
  STARTUP_NOTICE_COOLDOWN_MINUTES: integer(30, 1440),
});

export function loadConfig(env: Record<string, string | undefined> = process.env) {
  if (!env.GEMINI_API_KEY?.trim()) throw new StartupError('MISSING_GEMINI_API_KEY');
  if (!env.GEMINI_MODEL?.trim()) throw new StartupError('MISSING_GEMINI_MODEL');
  const result = schema.safeParse(env);
  if (!result.success) {
    throw new StartupError(result.error.issues.some((issue) => issue.path[0] === 'DATA_DIR') ? 'INVALID_DATA_DIR' : 'INVALID_CONFIG');
  }
  const e = result.data;
  if (e.SEND_DELAY_MAX_MS < e.SEND_DELAY_MIN_MS || e.NOTES_CATCHUP_UNTIL <= e.NOTES_REPORT_TIME || e.JOB_LEASE_MS <= e.SEND_TIMEOUT_MS || e.JOB_LEASE_MS < 1000 || e.SCHEDULER_POLL_MS < 100) throw new StartupError('INVALID_CONFIG');
  return {
    apiKey: e.GEMINI_API_KEY, model: e.GEMINI_MODEL, accountKey: e.BOT_ACCOUNT_KEY,
    dataDir: resolveDataDirectory(e.DATA_DIR), host: e.HOST, port: e.PORT,
    userRpm: e.USER_RPM, userDailyLimit: e.USER_DAILY_LIMIT,
    providerRpm: e.PROVIDER_RPM, providerDailyLimit: e.PROVIDER_DAILY_LIMIT,
    historyMessages: e.HISTORY_MESSAGES, inputTokenBudget: e.INPUT_TOKEN_BUDGET,
    maxOutputTokens: e.MAX_OUTPUT_TOKENS, thinkingLevel: e.GEMINI_THINKING_LEVEL, geminiTimeoutMs: e.GEMINI_TIMEOUT_MS,
    turnTimeoutMs: e.TURN_TIMEOUT_MS, sendTimeoutMs: e.SEND_TIMEOUT_MS,
    schedulerPollMs: e.SCHEDULER_POLL_MS, jobLeaseMs: e.JOB_LEASE_MS,
    reminderGraceMs: e.REMINDER_GRACE_MINUTES * 60000, reminderMaxPending: e.REMINDER_MAX_PENDING,
    jobMaxAttempts: e.JOB_MAX_ATTEMPTS, jobRetryDelayMs: e.JOB_RETRY_DELAY_MS,
    notesReportTime: e.NOTES_REPORT_TIME, notesCatchupUntil: e.NOTES_CATCHUP_UNTIL,
    startupNoticeEnabled: e.STARTUP_NOTICE_ENABLED === 'true', startupNoticeCooldownMs: e.STARTUP_NOTICE_COOLDOWN_MINUTES * 60000,
    sendDelayMinMs: e.SEND_DELAY_MIN_MS, sendDelayMaxMs: e.SEND_DELAY_MAX_MS, sendRpm: e.SEND_RPM,
  };
}
export type Config = ReturnType<typeof loadConfig>;
