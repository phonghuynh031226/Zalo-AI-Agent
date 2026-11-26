import type { ChatMessage } from '../types.js';

export function estimatedTokens(messages: readonly ChatMessage[]): number {
  // UTF-8 bytes is a conservative upper bound; avoid optimistic chars/4 for Vietnamese.
  return messages.reduce((total, message) => total + Buffer.byteLength(message.text, 'utf8') + 16, 0);
}

export function trimContext(history: readonly ChatMessage[], current: string, budget: number, maxMessages: number): ChatMessage[] {
  const messages = history.slice(-maxMessages).map((message) => ({ ...message }));
  while (messages.at(0)?.role === 'model') messages.shift();
  messages.push({ role: 'user', text: current });
  while (messages.length > 1 && estimatedTokens(messages) > budget) {
    messages.shift();
    while (messages.at(0)?.role === 'model') messages.shift();
  }
  if (estimatedTokens(messages) > budget) throw new Error('context_too_large');
  return messages;
}
