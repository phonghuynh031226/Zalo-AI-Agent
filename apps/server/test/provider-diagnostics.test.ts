import { ApiError, GoogleGenAI } from '@google/genai';
import { loadConfig } from '../src/config.js';
import { describe, expect, it, vi } from 'vitest';
import { GeminiProvider, classifyProviderError } from '../src/ai/gemini.js';
const input = { messages: [{role: 'user' as const, text: 'hello'}], tools: [] };
describe('safe provider diagnostics', () => {
  it('thinking config defaults, overrides and unsupported minimal are validated', () => {
    const env={GEMINI_API_KEY:'fake',GEMINI_MODEL:'gemini-3.8-flash'};
    expect(loadConfig(env)).toMatchObject({thinkingLevel:'low',maxOutputTokens:4096});
    expect(loadConfig({...env,GEMINI_THINKING_LEVEL:'high',MAX_OUTPUT_TOKENS:'5000'})).toMatchObject({thinkingLevel:'high',maxOutputTokens:5000});
    expect(()=>loadConfig({...env,GEMINI_THINKING_LEVEL:'minimal'})).toThrow(expect.objectContaining({code:'INVALID_CONFIG'}));
  });
  it('default omits thinkingConfig for other models',async()=>{
    const generateContent=vi.fn().mockResolvedValue({candidates:[]});
    const p=new GeminiProvider({apiKey:'test',model:'test',timeoutMs:1000,maxOutputTokens:800,thinkingLevel:'default'},{models:{generateContent,countTokens:vi.fn()}});
    await p.generate(input,new AbortController().signal);
    expect(generateContent.mock.calls[0]?.[0].config).not.toHaveProperty('thinkingConfig');
  });
  it('real SDK 503 preserves UNAVAILABLE on both bounded attempts',async()=>{
    const fetchMock=vi.fn<typeof fetch>().mockImplementation(async()=>new Response(JSON.stringify({error:{code:503,status:'UNAVAILABLE',message:'PRIVATE'}}),{status:503,headers:{'content-type':'application/json'}}));
    const client=new GoogleGenAI({apiKey:'offline',httpOptions:{fetch:fetchMock,retryOptions:{attempts:1}}});
    const p=new GeminiProvider({apiKey:'offline',model:'test',timeoutMs:1000,maxOutputTokens:800},client);
    const recordResult=vi.fn();
    await expect(p.generate({...input,beforeRequest:()=> 'local',recordResult},new AbortController().signal)).rejects.toMatchObject({code:'server_error',diagnostics:{httpStatus:503,googleStatus:'UNAVAILABLE',sdkErrorClass:'ApiError'}});
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(recordResult).toHaveBeenCalledTimes(2);
    for(const call of recordResult.mock.calls) expect(call).toEqual(['local','server_error',{},expect.objectContaining({httpStatus:503,googleStatus:'UNAVAILABLE',sdkErrorClass:'ApiError',requestKind:'generate'})]);
  });
  it('real SDK HTTP 400 serializer stays invalid_argument with safe metadata', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({error:{code:400,status:'INVALID_ARGUMENT',message:'SECRET_KEY_UID_CONTENT'}}),{status:400,headers:{'content-type':'application/json'}}));
    const client = new GoogleGenAI({apiKey:'offline',httpOptions:{fetch:fetchMock,retryOptions:{attempts:1}}});
    const p = new GeminiProvider({apiKey:'offline',model:'test',timeoutMs:1000,maxOutputTokens:800},client);
    const e = await p.generate(input,new AbortController().signal).catch((error: unknown) => error);
    expect(e).toMatchObject({code:'invalid_argument',diagnostics:{httpStatus:400,googleStatus:'INVALID_ARGUMENT',sdkErrorClass:'ApiError'}});
    expect(JSON.stringify(e)).not.toContain('SECRET');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('only transport failures are network; abort and unknown errors stay distinct', () => {
    expect(classifyProviderError(new TypeError('fetch failed')).code).toBe('network');
    expect(classifyProviderError(new Error('private-url',{cause:{code:'ENOTFOUND'}})).code).toBe('network');
    expect(classifyProviderError(new DOMException('private','AbortError'))).toMatchObject({code:'timeout',diagnostics:{sdkErrorClass:'AbortError'}});
    expect(classifyProviderError(new Error('private'))).toMatchObject({code:'sdk_error',diagnostics:{sdkErrorClass:'Error'}});
    expect(classifyProviderError(new ApiError({status:400,message:JSON.stringify({error:{status:'SECRET_UID'}})})).diagnostics).not.toHaveProperty('googleStatus');
  });
  it.each([[400,'INVALID_ARGUMENT','invalid_argument'],[401,'UNAUTHENTICATED','authentication'],[403,'PERMISSION_DENIED','permission_denied'],[404,'NOT_FOUND','not_found'],[429,'RESOURCE_EXHAUSTED','quota'],[501,'UNIMPLEMENTED','server_error']])('HTTP %s is not network', async (status, googleStatus, code) => {
    const generateContent = vi.fn().mockRejectedValue(new ApiError({status: Number(status), message: JSON.stringify({error:{status:googleStatus,message:'SECRET_UID_KEY_CONTENT'}})}));
    const provider = new GeminiProvider({apiKey:'test', model:'test',timeoutMs:1000,maxOutputTokens:800},{models:{generateContent,countTokens:vi.fn()}});
    const recordResult = vi.fn();
    const error = await provider.generate({...input,beforeRequest:()=> 'local',recordResult},new AbortController().signal).catch((e: unknown)=> e);
    expect(error).toMatchObject({code, diagnostics:{httpStatus:status,googleStatus,sdkErrorClass:'ApiError'}});
    expect(JSON.stringify(error)).not.toContain('SECRET');
    expect(recordResult).toHaveBeenCalledWith('local',code,{},expect.objectContaining({httpStatus:status,googleStatus,sdkErrorClass:'ApiError',requestKind:'generate'}));
  });
  it('local TypeError is SDK error without retry',async()=>{
    const generateContent=vi.fn().mockRejectedValue(new TypeError('bad schema SECRET'));
    const p=new GeminiProvider({apiKey:'test',model:'test',timeoutMs:1000,maxOutputTokens:800},{models:{generateContent,countTokens:vi.fn()}});
    await expect(p.generate(input,new AbortController().signal)).rejects.toMatchObject({code:'sdk_error'});
    expect(generateContent).toHaveBeenCalledTimes(1);
  });
  it('MAX_TOKENS never executes a partial tool; exposes thinking usage',async()=>{
    const generateContent=vi.fn().mockResolvedValue({candidates:[{finishReason:'MAX_TOKENS',content:{parts:[{functionCall:{name:'save_note',args:{}}}]}}],usageMetadata:{thoughtsTokenCount:800}});
    const p=new GeminiProvider({apiKey:'test',model:'test',timeoutMs:1000,maxOutputTokens:800,thinkingLevel:'low'},{models:{generateContent,countTokens:vi.fn()}});
    expect(await p.generate(input,new AbortController().signal)).toMatchObject({kind:'output_limit',usage:{thinking:800,finishReason:'MAX_TOKENS'}});
    expect(generateContent.mock.calls[0]?.[0].config.thinkingConfig).toEqual({thinkingLevel:'LOW',includeThoughts:false});
  });
});
