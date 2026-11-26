import { pino, type DestinationStream } from 'pino';
import type { SafeLog } from './types.js';

const allowed = new Set(['messageId', 'replyId', 'requestId', 'code', 'status', 'inputTokens', 'outputTokens', 'durationMs', 'queueDepth', 'unknownCount', 'httpStatus', 'googleStatus', 'sdkErrorClass', 'requestKind', 'thinkingTokens', 'finishReason', 'jobId', 'runAt', 'attempts']);
export function createSafeLogger(destination?: DestinationStream): SafeLog {
  const options = { level: 'info', base: null, redact: ['apiKey', 'cookie', 'imei', 'uid', 'text', 'content', 'args', 'result', 'err'] };
  const logger = destination ? pino(options, destination) : pino(options);
  return (event, fields) => {
    const safe = Object.fromEntries(Object.entries(fields ?? {}).filter(([key]) => allowed.has(key)));
    logger.info({ event, ...safe });
  };
}
