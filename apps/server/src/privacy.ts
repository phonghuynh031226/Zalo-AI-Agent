/** Conservative local rejection, not a claim to detect all secrets/PII. */
export function inspectSensitive(text: string): string | null {
  const normalized = text.normalize('NFKC').replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/gu, '');
  if (/^\s*(?:\d[ -]?){4,9}\s*$/u.test(normalized)) return 'numeric_secret';
  if (/(?:mật\s*khẩu|mat\s*khau|password|passphrase|\bOTP\b|mã\s*(?:xác\s*thực|bảo\s*mật)|ma\s*xac\s*thuc|one[ -]?time\s*(?:password|code))/iu.test(normalized)) return 'credential';
  if (/(?:số\s*thẻ|so\s*the|card\s*(?:number|no)|\bCVV\b|\bCVC\b|\bPIN\b)/iu.test(normalized)) return 'payment_card';
  if (/(?:\bCCCD\b|\bCMND\b|căn\s*cước|can\s*cuoc|hộ\s*chiếu|ho\s*chieu|passport|giấy\s*tờ|giay\s*to|identity\s*(?:number|document)|\bSSN\b)/iu.test(normalized)) return 'identity_document';
  if (/(?:AIza[\w-]{20,}|sk-[\w-]{16,}|-----BEGIN [\w ]*PRIVATE KEY|eyJ[\w-]{20,}\.[\w-]{20,}\.)/u.test(normalized)) return 'credential';
  // Bare 12+ digits can be identity/card numbers. Reject rather than send to Google.
  if (/(?<!\d)(?:\d[ -]?){12,19}(?!\d)/u.test(normalized)) return 'numeric_secret';
  return null;
}

export function redactForAi(text: string, privateIds: readonly string[] = []): string {
  let result = text;
  for (const id of [...privateIds].filter(Boolean).sort((a, b) => b.length - a.length)) {
    result = result.split(id).join('[ĐỊNH DANH]');
  }
  return result
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/giu, '[EMAIL]')
    .replace(/(?<![\p{L}\d])(?:\+?84[ .-]?(?:\d[ .-]?){8,10}|0(?:\d[ .-]?){8,10})(?!\d)/gu, '[SỐ ĐIỆN THOẠI]');
}

export const SENSITIVE_REPLY = 'Vì an toàn, tôi không gửi lên AI hoặc lưu mật khẩu, OTP, số thẻ hay số giấy tờ. Anh/chị vui lòng bỏ thông tin nhạy cảm rồi gửi lại.';
