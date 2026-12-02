import { FriendEventType, type API, type FriendEvent } from 'zca-js';
import { maskId, PocError, type PocIO, safeError } from './safety.js';

/** Foreground observation only. retryOnClose:false; never subscribe to chat/history. */
export async function observeSession(api: API, io: PocIO, signal: AbortSignal, friendOnly = false): Promise<void> {
  const began = Date.now();
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (error?: unknown) => {
      if (settled) return; settled = true;
      signal.removeEventListener('abort', interrupt);
      api.listener.removeListener('connected', connected);
      api.listener.removeListener('disconnected', disconnected);
      api.listener.removeListener('closed', closed);
      api.listener.removeListener('friend_event', friend);
      // Keep the error handler until process cleanup, including socket's asynchronous close.
      try { api.listener.stop(); } catch (raw) {
        const fields=safeError(raw,'cleanup');io.emit('cleanup_failed',fields);
        error??=new PocError('local_error',fields);
      }
      if (error) reject(error); else resolve();
    };
    const interrupt = () => finish(new PocError('interrupted'));
    const connected = () => { if (!settled) io.emit('listener_connected',{elapsedMs:Date.now()-began,state:'online'}); };
    const disconnected = (code: number) => {
      if (settled) return;
      io.emit('listener_disconnected',{stage:'observe',closeCode:Number.isInteger(code) && code >= 0 && code <= 65535 ? code : -1,elapsedMs:Date.now()-began,state:code === 3000 || code === 3003 ? 'conflict' : 'offline',reconnect:false});
      finish(code === 3000 || code === 3003 ? new PocError('platform_stop') : undefined);
    };
    const closed = (code: number) => { if (!settled) disconnected(code); };
    const error = (raw: unknown) => {
      if (settled) return;
      const safe=safeError(raw,'observe'); io.emit('listener_error',safe);
      finish(new PocError(safe.code === 'platform_stop' ? 'platform_stop' : 'sdk_error',safe));
    };
    const friend = (event: FriendEvent) => {
      // Runtime narrowing avoids reflecting untrusted event fields/keys.
      const e=event as unknown as {type?: unknown;isSelf?:unknown;data?:{fromUid?:unknown;toUid?:unknown;src?:unknown;message?:unknown}};
      if (settled || !friendOnly || e.type !== FriendEventType.REQUEST || e.isSelf !== false || !e.data || typeof e.data !== 'object') return;
      io.emit('incoming_friend_request',{type:'REQUEST',fromMasked:maskId(e.data.fromUid),toMasked:maskId(e.data.toUid),hasSource:typeof e.data.src === 'number',hasMessage:typeof e.data.message === 'string'});
      finish();
    };
    api.listener.on('error',error);
    api.listener.on('connected',connected);
    api.listener.on('disconnected',disconnected);
    api.listener.on('closed',closed);
    if (friendOnly) api.listener.on('friend_event',friend);
    signal.addEventListener('abort',interrupt,{once:true});
    if (signal.aborted) { interrupt(); return; }
    try { api.listener.start({retryOnClose:false}); }
    catch (raw) { error(raw); }
  });
}
