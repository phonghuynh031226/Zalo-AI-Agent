import { GoogleGenAI, ThinkingLevel, type CountTokensParameters, type GenerateContentParameters } from '@google/genai';
import { z } from 'zod';
import { setTimeout as delay } from 'node:timers/promises';
import { SYSTEM_PROMPT } from '../prompts/system.js';
import type { AiInput, AiProvider, AiResponse, Usage } from '../types.js';

export type GeminiTransport = {
  models: {
    generateContent(params: GenerateContentParameters): Promise<unknown>;
    countTokens(params: CountTokensParameters): Promise<unknown>;
  };
};
export type ProviderCode = 'quota' | 'timeout' | 'network' | 'configuration' | 'invalid_response' | 'context_too_large' | 'invalid_argument' | 'authentication' | 'permission_denied' | 'not_found' | 'server_error' | 'http_error' | 'sdk_error';
export class ProviderError extends Error {
  constructor(readonly code: ProviderCode, readonly diagnostics: Record<string, string | number> = {}) {
    super(code); this.name = 'ProviderError';
  }
}
const usageSchema = z.object({ promptTokenCount: z.number().nonnegative().optional(), candidatesTokenCount: z.number().nonnegative().optional(), totalTokenCount: z.number().nonnegative().optional(), thoughtsTokenCount: z.number().nonnegative().optional() });
const responseSchema = z.object({
  promptFeedback: z.object({ blockReason: z.string().optional() }).optional(),
  usageMetadata: usageSchema.optional(),
  candidates: z.array(z.object({
    finishReason: z.string().optional(),
    content: z.object({ parts: z.array(z.object({ text: z.string().optional(), thought: z.boolean().optional(), functionCall: z.object({ name: z.string(), args: z.unknown().optional() }).optional() })).optional() }).optional(),
  })).optional(),
});

/** Bounds even an uncooperative transport; aborting a client does not undo server usage. */
export async function withDeadline<T>(work: (signal: AbortSignal) => Promise<T>, parent: AbortSignal, timeoutMs: number): Promise<T> {
  if (parent.aborted) throw new ProviderError('timeout');
  const controller = new AbortController();
  const abort = () => controller.abort();
  parent.addEventListener('abort', abort, { once: true });
  if (parent.aborted) controller.abort();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abortHandler: (() => void) | undefined;
  try {
    const stop = new Promise<never>((_resolve, reject) => {
      abortHandler = () => reject(new ProviderError('timeout'));
      controller.signal.addEventListener('abort', abortHandler, { once: true });
      if (controller.signal.aborted) abortHandler();
      timer = setTimeout(() => controller.abort(), timeoutMs);
    });
    if (controller.signal.aborted) throw new ProviderError('timeout');
    return await Promise.race([work(controller.signal), stop]);
  } finally {
    clearTimeout(timer);
    parent.removeEventListener('abort', abort);
    if (abortHandler) controller.signal.removeEventListener('abort', abortHandler);
  }
}

const googleStatuses = new Set(['INVALID_ARGUMENT', 'UNAUTHENTICATED', 'PERMISSION_DENIED', 'NOT_FOUND', 'RESOURCE_EXHAUSTED', 'INTERNAL', 'UNAVAILABLE', 'DEADLINE_EXCEEDED', 'CANCELLED', 'UNKNOWN', 'FAILED_PRECONDITION', 'OUT_OF_RANGE', 'UNIMPLEMENTED', 'ALREADY_EXISTS', 'ABORTED', 'DATA_LOSS']);
export function classifyProviderError(error: unknown): ProviderError {
  if (error instanceof ProviderError) return error;
  const value = error && typeof error === 'object' ? error as Record<string, unknown> : {};
  const status = typeof value.status === 'number' && Number.isInteger(value.status) && value.status >= 400 && value.status <= 599 ? value.status : undefined;
  const diagnostics: Record<string, string | number> = { sdkErrorClass: typeof value.name === 'string' && ['ApiError', 'Error', 'TypeError', 'AbortError', 'TimeoutError'].includes(value.name) ? value.name : 'Other' };
  if (status !== undefined) diagnostics.httpStatus = status;
  // ApiError.message contains Google's JSON body. Only extract an allowlisted status.
  if (typeof value.message === 'string' && value.message.length <= 65536) {
    try {
      const parsed = JSON.parse(value.message) as { error?: { status?: unknown } };
      if (typeof parsed?.error?.status === 'string' && googleStatuses.has(parsed.error.status)) diagnostics.googleStatus = parsed.error.status;
    } catch { /* Local errors need not contain JSON. Never retain the raw message. */ }
  }
  const cause = value.cause && typeof value.cause === 'object' ? value.cause as Record<string, unknown> : {};
  const network = [value.code, cause.code].some((code) => typeof code === 'string' && ['ENOTFOUND', 'EAI_AGAIN', 'ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET'].includes(code)) || (error instanceof TypeError && value.message === 'fetch failed');
  const codes: Record<number, ProviderCode> = { 400: 'invalid_argument', 401: 'authentication', 403: 'permission_denied', 404: 'not_found', 408: 'timeout', 429: 'quota' };
  const code: ProviderCode = status !== undefined ? codes[status] ?? (status >= 500 ? 'server_error' : 'http_error') : value.name === 'AbortError' || value.name === 'TimeoutError' ? 'timeout' : network ? 'network' : 'sdk_error';
  return new ProviderError(code, diagnostics);
}
export class GeminiProvider implements AiProvider {
  private readonly client: GeminiTransport;
  private cooldownUntil = 0;
  constructor(private readonly options: { apiKey: string; model: string; timeoutMs: number; maxOutputTokens: number; thinkingLevel?: 'low' | 'medium' | 'high' | 'default' }, transport?: GeminiTransport) {
    this.client = transport ?? new GoogleGenAI({ apiKey: options.apiKey, httpOptions: { retryOptions: { attempts: 1 } } });
  }
  private tools(input: AiInput) {
    return [{ functionDeclarations: input.tools.map((tool) => ({ name: tool.name, description: tool.description, parametersJsonSchema: tool.parametersJsonSchema })) }];
  }
  private contents(input: AiInput) { return input.messages.map((m) => ({ role: m.role, parts: [{ text: m.text }] })); }
  private async request<T>(kind: 'count' | 'generate', input: AiInput, signal: AbortSignal, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    if (Date.now() < this.cooldownUntil) throw new ProviderError('quota');
    for (let attempt = 0; attempt < 2; attempt++) {
      if (signal.aborted) throw new ProviderError('timeout');
      const id = input.beforeRequest?.(kind);
      try {
        const result = await withDeadline(work, signal, kind === 'count' ? Math.min(3000, this.options.timeoutMs) : this.options.timeoutMs);
        const metrics = typeof result === 'number' ? { input: result, total: result } : (result as { usage?: Usage }).usage ?? {};
        if (id) input.recordResult?.(id, 'success', metrics, { requestKind: kind });
        return result;
      } catch (error) {
        const failure = classifyProviderError(error);
        const status = failure.diagnostics.httpStatus;
        if (id) input.recordResult?.(id, failure.code, {}, { ...failure.diagnostics, requestKind: kind });
        if (status === 429) { this.cooldownUntil = Date.now() + 60_000; throw failure; }
        // Retry explicit temporary 5xx or confirmed network failure only.
        if (attempt === 0 && !signal.aborted && (status === 500 || status === 502 || status === 503 || failure.code === 'network')) {
          try { await delay(500 + Math.floor(Math.random() * 1000), undefined, { signal }); }
          catch { throw new ProviderError('timeout'); }
          continue;
        }
        throw failure;
      }
    }
    throw new ProviderError('sdk_error');
  }
  async generate(input: AiInput, signal: AbortSignal): Promise<AiResponse> {
    return this.request('generate', input, signal, async (requestSignal) => {
      const raw = await this.client.models.generateContent({
        model: this.options.model, contents: this.contents(input),
        config: {
          systemInstruction: [SYSTEM_PROMPT, input.backendTimeContext].filter(Boolean).join('\n'), tools: this.tools(input),
          automaticFunctionCalling: { disable: true }, maxOutputTokens: this.options.maxOutputTokens,
          ...((this.options.thinkingLevel ?? 'low') === 'default' ? {} : { thinkingConfig: {
            thinkingLevel: ThinkingLevel[(this.options.thinkingLevel ?? 'low').toUpperCase() as 'LOW' | 'MEDIUM' | 'HIGH'], includeThoughts: false,
          } }),
          abortSignal: requestSignal, httpOptions: { timeout: this.options.timeoutMs, retryOptions: { attempts: 1 } },
        },
      });
      const result = responseSchema.safeParse(raw);
      if (!result.success) throw new ProviderError('invalid_response');
      const data = result.data, metrics = data.usageMetadata;
      const usage: Usage = {};
      if (metrics?.promptTokenCount !== undefined) usage.input = metrics.promptTokenCount;
      if (metrics?.candidatesTokenCount !== undefined) usage.output = metrics.candidatesTokenCount;
      if (metrics?.totalTokenCount !== undefined) usage.total = metrics.totalTokenCount;
      const candidate = data.candidates?.[0];
      if (metrics?.thoughtsTokenCount !== undefined) usage.thinking = metrics.thoughtsTokenCount;
      if (candidate?.finishReason) usage.finishReason = ['STOP', 'MAX_TOKENS', 'SAFETY', 'RECITATION', 'OTHER', 'MALFORMED_FUNCTION_CALL', 'UNEXPECTED_TOOL_CALL'].includes(candidate.finishReason) ? candidate.finishReason : 'OTHER';
      if (candidate?.finishReason === 'MAX_TOKENS') return { kind: 'output_limit', usage };
      if (data.promptFeedback?.blockReason || (candidate?.finishReason && !['STOP', 'MAX_TOKENS'].includes(candidate.finishReason))) return { kind: 'blocked', usage };
      const parts = candidate?.content?.parts ?? [];
      const calls = parts.filter((part) => part.functionCall).map((part) => ({ name: part.functionCall!.name, args: part.functionCall!.args ?? {} }));
      if (calls.length) return { kind: 'tools', calls, usage };
      const text = parts.filter((part) => !part.thought).map((part) => part.text ?? '').join('').trim();
      return text ? { kind: 'text', text, usage } : { kind: 'empty', usage };
    });
  }
  async countTokens(input: AiInput, signal: AbortSignal): Promise<number> {
    return this.request('count', input, signal, async (requestSignal) => {
      const raw = await this.client.models.countTokens({ model: this.options.model, contents: this.contents(input), config: {
        abortSignal: requestSignal,
        httpOptions: { timeout: Math.min(3000, this.options.timeoutMs), retryOptions: { attempts: 1 } },
      } });
      const parsed = z.object({ totalTokens: z.number().int().nonnegative() }).safeParse(raw);
      if (!parsed.success) throw new ProviderError('invalid_response');
      return parsed.data.totalTokens;
    });
  }
}
