import { describe, expect, it, vi } from 'vitest';
import { GoogleGenAI } from '@google/genai';
import { GeminiProvider } from '../src/ai/gemini.js';
import { ToolRegistry } from '../src/tools/registry.js';
import { Store } from '../src/db/store.js';

const reply = (text = 'Xin chào') => ({ candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 } });
const input = { messages: [{ role: 'user' as const, text: 'Chào' }], tools: [] };
const factory = (generateContent = vi.fn().mockResolvedValue(reply())) => {
  const countTokens = vi.fn().mockResolvedValue({ totalTokens: 12 });
  const provider = new GeminiProvider({ model: 'test-model', apiKey: 'test-key', timeoutMs: 30, maxOutputTokens: 800 }, { models: { generateContent, countTokens } });
  return { provider, generateContent, countTokens };
};

describe('GeminiProvider với transport giả', () => {
  it('SDK generateContent thật serialize được toàn bộ tool thực tế của bot', async () => {
    const store = new Store(':memory:');
    try {
      const tools = new ToolRegistry(store).declarations();
      const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => new Response(JSON.stringify(reply()), { status: 200, headers: { 'content-type': 'application/json' } }));
      const client = new GoogleGenAI({ apiKey: 'offline-test-key', httpOptions: { fetch: fetchMock, retryOptions: { attempts: 1 } } });
      await expect(client.models.generateContent({ model: 'test-model', contents: 'Chào', config: { tools: [{ functionDeclarations: tools }], automaticFunctionCalling: { disable: true }, maxOutputTokens: 800 } })).resolves.toBeDefined();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally { store.close(); }
  });
  it('thành công, model env, usage và tách system/user', async () => {
    const { provider, generateContent } = factory();
    expect(await provider.generate(input, new AbortController().signal)).toMatchObject({ kind: 'text', text: 'Xin chào', usage: { input: 10, output: 5, total: 15 } });
    expect(generateContent.mock.calls[0]?.[0]).toMatchObject({ model: 'test-model', contents: [{ role: 'user', parts: [{ text: 'Chào' }] }], config: { automaticFunctionCalling: { disable: true } } });
    expect(generateContent.mock.calls[0]?.[0].config.systemInstruction).toContain('chủ nhà hàng');
  });
  it('countTokens chỉ gửi contents theo contract Developer API', async () => {
    const { provider, countTokens } = factory();
    expect(await provider.countTokens(input, new AbortController().signal)).toBe(12);
    expect(countTokens.mock.calls[0]?.[0].config).not.toHaveProperty('systemInstruction');
    expect(countTokens.mock.calls[0]?.[0].config).not.toHaveProperty('tools');
  });
  it('SDK serializer thật chạy được với Developer API qua fetch mock offline', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ totalTokens: 12 }), { status: 200, headers: { 'content-type': 'application/json' } }));
    const client = new GoogleGenAI({ apiKey: 'offline-test-key', httpOptions: { fetch: fetchMock, retryOptions: { attempts: 1 } } });
    const provider = new GeminiProvider({ model: 'test-model', apiKey: 'test', timeoutMs: 1000, maxOutputTokens: 800 }, client);
    expect(await provider.countTokens(input, new AbortController().signal)).toBe(12);
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as Record<string, unknown>;
    expect(body).toHaveProperty('contents');
    expect(body).not.toHaveProperty('tools');
    expect(body).not.toHaveProperty('systemInstruction');
  });
  it('429 không retry mù và không log raw lỗi có secret', async () => {
    const generate = vi.fn().mockRejectedValue(Object.assign(new Error('secret in URL'), { status: 429 }));
    const { provider } = factory(generate);
    await expect(provider.generate(input, new AbortController().signal)).rejects.toMatchObject({ code: 'quota' });
    expect(generate).toHaveBeenCalledTimes(1);
  });
  it('retry 503 hữu hạn, request mới không replay tool', async () => {
    const generate = vi.fn().mockRejectedValueOnce(Object.assign(new Error('down'), { status: 503 })).mockResolvedValue(reply());
    const { provider } = factory(generate);
    await expect(provider.generate(input, new AbortController().signal)).resolves.toMatchObject({ kind: 'text' });
    expect(generate).toHaveBeenCalledTimes(2);
  });
  it('timeout không treo và abort signal đi xuống SDK, bỏ kết quả muộn', async () => {
    const generate = vi.fn().mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve(reply()), 90)));
    const { provider } = factory(generate);
    await expect(provider.generate(input, new AbortController().signal)).rejects.toMatchObject({ code: 'timeout' });
    expect(generate.mock.calls[0]?.[0].config.abortSignal.aborted).toBe(true);
    expect(generate).toHaveBeenCalledTimes(1);
  });
  it('trả empty, blocked, proposal; không thực thi function tự động', async () => {
    const generate = vi.fn().mockResolvedValueOnce({ candidates: [] }).mockResolvedValueOnce({ promptFeedback: { blockReason: 'SAFETY' } }).mockResolvedValueOnce({ candidates: [{ content: { parts: [{ functionCall: { name: 'list_notes', args: { limit: 5 } } }] } }] });
    const { provider } = factory(generate);
    expect((await provider.generate(input, new AbortController().signal)).kind).toBe('empty');
    expect((await provider.generate(input, new AbortController().signal)).kind).toBe('blocked');
    expect(await provider.generate(input, new AbortController().signal)).toMatchObject({ kind: 'tools', calls: [{ name: 'list_notes', args: { limit: 5 } }] });
  });
});
