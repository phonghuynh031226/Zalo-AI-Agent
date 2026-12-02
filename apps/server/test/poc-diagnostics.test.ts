import { describe, expect, it, vi } from 'vitest';
import { OperationGate, safeError } from '../src/poc/safety.js';
import { createPocFetch } from '../src/poc/runtime.js';

describe('PoC private diagnostics',()=>{
  it('keeps only a trusted SDK frame, never raw message or absolute path',()=>{
    const error=new TypeError('PRIVATE_PHONE_COOKIE');
    error.stack='TypeError: PRIVATE_PHONE_COOKIE\n    at Zalo.loginCookie (C:\\Users\\PRIVATE_USER\\repo\\node_modules\\zca-js\\dist\\zalo.js:88:12)';
    const fields=safeError(error);
    expect(fields).toMatchObject({stage:'cli',sdkClass:'TypeError',stackFunction:'Zalo.loginCookie',stackFile:'zca-js/dist/zalo.js',stackLine:88});
    expect(JSON.stringify(fields)).not.toMatch(/PRIVATE|Users|:12/);
  });
  it.each([
    '    at UID_1234567890123 (C:/Users/PRIVATE/node_modules/zca-js/dist/zalo.js:88:2)',
    '    at login (https://private.invalid/1234567890123?key=SECRET:9:2)',
    '    at login (C:/Users/PRIVATE/node_modules/zca-js/dist/1234567890123.js:9:2)',
    '    at login (C:/Users/PRIVATE/node_modules/zca-js/dist/../SECRET.js:9:2)',
  ])('does not reflect arbitrary stack fields %s',(frame)=>{
    const e=new TypeError('SECRET');e.stack='TypeError: SECRET\n'+frame;
    expect(JSON.stringify(safeError(e))).not.toMatch(/PRIVATE|SECRET|1234567890123|private.invalid/);
  });
  it('latches sanitized fetch TypeError and preserves its frame through the gate',async()=>{
    const raw=new TypeError('SECRET');raw.stack='TypeError: SECRET\n    at fetch (node:internal/deps/undici/undici:15000:13)';
    const fetcher=vi.fn<typeof fetch>().mockRejectedValue(raw);
    const guarded=createPocFetch(new AbortController().signal,fetcher);
    const gate=new OperationGate(new AbortController().signal,async()=>undefined);
    const error=await gate.call(()=>guarded('https://private.invalid')).catch((e:unknown)=>e);
    expect(safeError(error)).toMatchObject({sdkClass:'TypeError',stackFunction:'fetch',stackFile:'node:internal/deps/undici/undici',stackLine:15000});
    await expect(guarded('https://private.invalid')).rejects.toBe(error);
    expect(fetcher).toHaveBeenCalledTimes(1);expect(JSON.stringify(error)).not.toMatch(/SECRET|private.invalid/);
  });
});
