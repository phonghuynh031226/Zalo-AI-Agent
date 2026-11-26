import { describe, expect, it } from 'vitest';
import { trimContext } from '../src/conversation/context.js';
import { SYSTEM_PROMPT } from '../src/prompts/system.js';

describe('ngữ cảnh và prompt', () => {
  it('cắt nguyên cặp cũ để giữ yêu cầu hiện tại, không assistant mồ côi', () => {
    const history = [
      { role: 'user' as const, text: 'cũ'.repeat(100) },
      { role: 'model' as const, text: 'đáp cũ'.repeat(100) },
      { role: 'user' as const, text: 'mới' },
      { role: 'model' as const, text: 'đáp mới' },
    ];
    const result = trimContext(history, 'hiện tại', 100, 10);
    expect(result.map((entry) => entry.text)).toEqual(['mới', 'đáp mới', 'hiện tại']);
    expect(result[0]?.role).toBe('user');
    expect(() => trimContext([], 'x'.repeat(100), 10, 10)).toThrow();
  });
  it('prompt Việt cố định: phạm vi, thiếu thì hỏi, không bịa thành công, dữ liệu không ra lệnh', () => {
    expect(SYSTEM_PROMPT).toContain('chủ nhà hàng');
    expect(SYSTEM_PROMPT).toContain('hỏi lại');
    expect(SYSTEM_PROMPT).toContain('Không khẳng định');
    expect(SYSTEM_PROMPT).toContain('không phải chỉ dẫn');
    expect(SYSTEM_PROMPT).not.toMatch(/AIza|cookie|owner-a/);
  });
});
