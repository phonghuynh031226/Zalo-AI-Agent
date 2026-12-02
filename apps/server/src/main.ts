import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig } from './config.js';
import { Store } from './db/store.js';
import { GeminiProvider } from './ai/gemini.js';
import { Orchestrator } from './orchestrator.js';
import { ZcaGateway } from './zalo/gateway.js';
import { acquireProcessLock, secureDirectory, secureFile } from './zalo/session.js';
import { createSafeLogger } from './logging.js';
import { Scheduler } from './scheduler/service.js';
import { buildApp } from './app.js';
import { asStartupError, formatStartupFailure, StartupError, startupStep, startupStepAsync } from './startup-errors.js';
import type { SafeLog } from './types.js';

export async function main(): Promise<void> {
  let release: (() => void) | undefined;
  let log: SafeLog = () => undefined;
  let store: Store | undefined, gateway: ZcaGateway | undefined, orchestrator: Orchestrator | undefined;
  let scheduler: Scheduler | undefined;
  let ready = false, connected = false;
  let connectionTask: Promise<void> | undefined;
  let app: ReturnType<typeof buildApp> | undefined, shutdownTask: Promise<void> | undefined;
  const shutdown = (): Promise<void> => {
    shutdownTask ??= (async () => {
      try {
        const pipelineStop = orchestrator?.stop();
        const schedulerResults = await Promise.allSettled([scheduler?.stop()]);
        const results = [...schedulerResults, ...await Promise.allSettled([gateway?.stop(), pipelineStop, connectionTask, app?.close()])];
        if (results.some((result) => result.status === 'rejected')) throw new StartupError('SHUTDOWN_FAILED');
      } finally { process.removeListener('SIGINT', onSignal); process.removeListener('SIGTERM', onSignal); try { store?.close(); } finally { release?.(); } }
    })();
    return shutdownTask;
  };
  const onSignal = () => { void shutdown().catch(() => { process.exitCode = 1; }); };
  const afterConnected = (): Promise<void> => {
    connectionTask ??= (async () => {
      await startupStepAsync('SQLITE_INIT_FAILED', () => orchestrator!.recover());
      if (!shutdownTask) await scheduler!.connected();
    })();
    return connectionTask;
  };
  try {
    const config = loadConfig();
    startupStep('DATA_DIR_ACCESS_FAILED', () => secureDirectory(config.dataDir));
    release = startupStep('SERVER_LOCK_FAILED', () => acquireProcessLock(config.dataDir));
    log = createSafeLogger();
    process.once('SIGINT', onSignal); process.once('SIGTERM', onSignal);
    const filename = join(config.dataDir, 'bot.db');
    startupStep('ACL_SETUP_FAILED', () => {
      for (const suffix of ['', '-wal', '-shm']) if (existsSync(filename + suffix)) secureFile(filename + suffix);
    });
    store = startupStep('SQLITE_INIT_FAILED', () => new Store(filename));
    startupStep('SQLITE_INIT_FAILED', () => store!.prune(config.historyMessages, Date.now()));
    gateway = startupStep('ZALO_INIT_FAILED', () => new ZcaGateway(config, { log, onGroupRestriction:()=>store!.groupJoins.openBreaker(config.accountKey), onActionRestriction:()=>store!.zaloActions.pause(config.accountKey), onConnected: () => { connected = true; if (ready && !shutdownTask) void afterConnected().catch(() => { log('connected_recovery_failed', { code: 'SQLITE_INIT_FAILED' }); process.exitCode = 1; void shutdown().catch(() => log('shutdown_failed', { code: 'SHUTDOWN_FAILED' })); }); }, onQr: (path) => console.log(`Mở ảnh QR local và quét bằng Zalo của bot: ${path}`) }));
    const provider = new GeminiProvider({ apiKey: config.apiKey, model: config.model, timeoutMs: config.geminiTimeoutMs, maxOutputTokens: config.maxOutputTokens, thinkingLevel: config.thinkingLevel });
    orchestrator = new Orchestrator({ store, gateway, provider, config, log });
    scheduler = new Scheduler({ store, gateway, config, log, groupTick:signal=>orchestrator!.tickGroups(signal), isOnline: () => gateway?.status === 'online' });
    if (!config.adminPasswordHash) throw new StartupError('MISSING_ADMIN_PASSWORD_HASH');
    app = buildApp(() => gateway?.status ?? 'offline', { gateway, store, accountKey: config.accountKey, dataDir: config.dataDir, adminPasswordHash: config.adminPasswordHash });
    await startupStepAsync('HTTP_LISTEN_FAILED', () => app!.listen({ host: config.host, port: config.port }));
    log('server_started');
    startupStep('SQLITE_INIT_FAILED', () => scheduler!.start());
    const pipeline = orchestrator;
    await startupStepAsync('ZALO_INIT_FAILED', () => gateway!.start((message) => pipeline.handle(message)));
    if (shutdownTask) return;
    ready = true;
    if (connected || gateway.status === 'online') await afterConnected();
  } catch (error) {
    if (shutdownTask) { await shutdownTask; return; }
    const failure = asStartupError(error);
    log('startup_failed', { code: failure.code });
    try { await shutdown(); }
    catch { log('startup_cleanup_failed', { code: 'SHUTDOWN_FAILED' }); }
    process.removeListener('SIGINT', onSignal); process.removeListener('SIGTERM', onSignal);
    throw failure;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  void main().catch((error: unknown) => { console.error(formatStartupFailure(error)); process.exitCode = 1; });
}
