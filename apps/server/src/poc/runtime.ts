import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Zalo, type API, type Options } from 'zca-js';
import { acquireProcessLock, FileSessionStore, type SessionStorage } from '../zalo/session.js';
import { ownerProtection } from './owner-protection.js';
import { executeStep, STEPS } from './steps.js';
import { OperationGate, PocError, PocTrace, safeError, type PocIO } from './safety.js';

/** No automatic HTTP redirects/retries; latch failures even if SDK login swallows them. */
export function createPocFetch(signal: AbortSignal, fetcher: typeof fetch = fetch, trace?:PocTrace): typeof fetch {
  let failure: PocError | undefined;
  return async (input, init) => {
    if (signal.aborted) throw new PocError('interrupted');
    if (failure) throw failure;
    try {
      const signals=[signal,AbortSignal.timeout(30_000)];
      if (init?.signal) signals.push(init.signal);
      const response=await fetcher(input,{...init,redirect:'manual',signal:AbortSignal.any(signals)});
      if ((response.status >= 300 && response.status < 400) || response.headers.has('location')) {
        await response.body?.cancel();throw new PocError('platform_stop');
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw new PocError(response.status === 403 || response.status === 429 ? 'platform_stop' : 'sdk_error',{httpStatus:response.status});
      }
      return response;
    } catch (error) {
      const fields=safeError(error,trace?.stage==='login'?'login_http':trace?.stage??'step');
      if (signal.aborted) failure=new PocError('interrupted',fields);
      else if(error && typeof error === 'object' && 'name' in error && ['TimeoutError','AbortError'].includes(String(error.name))) failure=new PocError('timeout',fields);
      else {
        failure=new PocError(error instanceof PocError?error.code:fields.code === 'platform_stop'?'platform_stop':'sdk_error',fields);
      }
      throw failure;
    }
  };
}
export type PocDependencies = {factory?: (options: Partial<Options>) => Pick<Zalo,'login'>;session?: SessionStorage;pause?: () => Promise<void>};
export async function runPoc(options: {directory:string;step:string;io:PocIO;signal?:AbortSignal;timeoutMs?:number}, dependencies: PocDependencies = {}): Promise<void> {
  const trace=new PocTrace();
  try {
    if (!STEPS.some(step=>step === options.step)) throw new PocError('unknown_step');
    const lock=join(options.directory,'server.lock');
    if(existsSync(lock)) throw new PocError('server_locked');
    if(!dependencies.session && !existsSync(join(options.directory,'sessions','session.json'))) throw new PocError('missing_session');
    let release: () => void;
    try { release=acquireProcessLock(options.directory); }
    catch(error) { throw new PocError(existsSync(lock)?'server_locked':'local_error',safeError(error,trace.stage)); }
    const controller=new AbortController();
    let api: API | undefined;
    let terminal=false;
    let primaryFailure=false;
    let expired=false;
    const interrupt=()=>controller.abort();
    const timer=setTimeout(()=>{expired=true;controller.abort();},options.timeoutMs ?? 300_000);
    options.signal?.addEventListener('abort',interrupt,{once:true});
    if(options.signal?.aborted) controller.abort();
    let onAbort: (()=>void) | undefined;
    try {
      const stop=new Promise<never>((_resolve,reject)=>{
        onAbort=()=>reject(new PocError(expired?'timeout':'interrupted'));
        controller.signal.addEventListener('abort',onAbort,{once:true});
        if(controller.signal.aborted) onAbort();
      });
      const work=(async()=>{
        trace.stage='load_session';
        let session: SessionStorage;
        try { session=dependencies.session ?? new FileSessionStore(join(options.directory,'sessions')); }
        catch(error) { throw new PocError('local_error',safeError(error,trace.stage)); }
        let credentials;
        try { credentials=await session.load(); }
        catch(error) { throw new PocError('login_failed',safeError(error,trace.stage)); }
        if(controller.signal.aborted || terminal) return;
        if(!credentials) throw new PocError('missing_session');
        options.io.emit('login_started');
        trace.stage='create_client';
        const sdkOptions={logging:false,checkUpdate:false,selfListen:false,polyfill:createPocFetch(controller.signal,fetch,trace)};
        const client=dependencies.factory?.(sdkOptions) ?? new Zalo(sdkOptions);
        trace.stage='login';
        try { api=await client.login(credentials); }
        catch(error) {
          if(error instanceof PocError) throw error;
          const fields=safeError(error,trace.stage);
          throw new PocError(fields.code === 'platform_stop'?'platform_stop':'login_failed',fields);
        }
        if(controller.signal.aborted || terminal) {
          try{api.listener.on('error',()=>undefined);api.listener.stop();}
          catch(error){options.io.emit('cleanup_failed',safeError(error,'cleanup'));}
          return;
        }
        options.io.emit('login_restored',{state:'authenticated',sessionPersisted:false});
        trace.stage='step';
        await executeStep(options.step,api,options.io,new OperationGate(controller.signal,dependencies.pause,options.step==='mention-one'||options.step==='mention-many'||options.step==='mention-all'||options.step==='send-result'?{reads:4,sends:1}:options.step==='unfriend'?1:options.step==='list-groups'||options.step==='list-members'?3:2,trace),controller.signal,options.step==='unfriend'?{ownerProtection:ownerProtection(options.directory)}:{});
        options.io.emit('step_finished',{step:options.step,observation:'API_RETURNED_OR_OBSERVATION_ENDED_NOT_PRODUCT_PROOF'});
      })();
      try {await Promise.race([work,stop]);}
      catch(error){primaryFailure=true;throw error;}
    } finally {
      terminal=true;controller.abort();clearTimeout(timer);
      options.signal?.removeEventListener('abort',interrupt);
      if(onAbort) controller.signal.removeEventListener('abort',onAbort);
      // Keep lock until listener stop. Do not save/clear/replace the existing session.
      let cleanupError:unknown;
      const reportCleanup=(error:unknown)=>{cleanupError??=error;options.io.emit('cleanup_failed',safeError(error,'cleanup'));};
      try { if(api) {api.listener.on('error',()=>undefined);api.listener.stop();} }
      catch(error){reportCleanup(error);}
      try {release();}catch(error){reportCleanup(error);}
      if(cleanupError){
        const fields=safeError(cleanupError,'cleanup');
        if(!primaryFailure)throw new PocError('local_error',fields);
      }
    }
  } catch(error) {
    const fields=safeError(error,trace.stage);
    throw new PocError(error instanceof PocError?error.code:fields.code==='platform_stop'?'platform_stop':'sdk_error',fields);
  }
}
