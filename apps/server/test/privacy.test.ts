import { describe, expect, it } from 'vitest';
import { inspectSensitive, redactForAi } from '../src/privacy.js';
import { loadConfig, resolveDataDirectory } from '../src/config.js';

describe('bảo vệ dữ liệu trước AI và ghi chú', () => {
  it.each([
    'mật khẩu wifi: abc123', 'password=abc123', 'OTP 123456',
    'Mã xác thực: 123456', 'số thẻ 4111 1111 1111 1111',
    'CCCD 012345678901', 'hộ chiếu B1234567', '4111111111111111', '123456', '123456789', 'O\u200bTP 123456',
  ])('từ chối dữ liệu nhạy cảm: %s', (text) => {
    expect(inspectSensitive(text)).not.toBeNull();
  });
  it('giữ ghi chú thường, che số điện thoại/UID/email trước Google', () => {
    expect(inspectSensitive('Nhập 20 kg gạo sáng mai')).toBeNull();
    const result = redactForAi('Gọi 0912345678, uid 123456789012345, a@b.vn', ['123456789012345']);
    expect(result).not.toMatch(/0912345678|123456789012345|a@b.vn/);
    expect(result).toContain('[SỐ ĐIỆN THOẠI]');
  });
});

describe('cấu hình', () => {
  it('bắt buộc model/key, không có model hardcode', () => {
    expect(() => loadConfig({})).toThrow();
    expect(() => loadConfig({ GEMINI_API_KEY: 'test' })).toThrow();
  });
  it('hạn mức 10/phút và trần ngày cấu hình được', () => {
    const config = loadConfig({ GEMINI_API_KEY: 'test', GEMINI_MODEL: 'test-model', USER_DAILY_LIMIT: '75' });
    expect(config.userRpm).toBe(10);
    expect(config.userDailyLimit).toBe(75);
    expect(config.model).toBe('test-model');
    expect(() => loadConfig({ GEMINI_API_KEY: 'test', GEMINI_MODEL: 'm', USER_RPM: '-1' })).toThrow();
  });
  it('DATA_DIR rỗng hoặc root repo bị từ chối trước khi thay ACL, kể cả CLI', () => {
    expect(() => loadConfig({ GEMINI_API_KEY: 'test', GEMINI_MODEL: 'm', DATA_DIR: '' })).toThrow();
    expect(() => resolveDataDirectory('')).toThrow();
    expect(() => resolveDataDirectory('.')).toThrow();
  });
});
