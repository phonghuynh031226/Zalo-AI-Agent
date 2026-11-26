export const VIETNAM_TIMEZONE = 'Asia/Ho_Chi_Minh';
export const DAY_MS = 86_400_000;
const OFFSET = 7 * 3_600_000;
export function vietnamDay(now: number): { key: string; start: number } {
  const start=Math.floor((now+OFFSET)/DAY_MS)*DAY_MS-OFFSET;
  return {key:new Date(start+OFFSET).toISOString().slice(0,10),start};
}
export function atVietnamTime(now: number, time: string): number {
  const [hour,minute]=time.split(':').map(Number);
  return vietnamDay(now).start+hour!*3_600_000+minute!*60_000;
}
export function formatVietnam(now: number): string {
  return new Intl.DateTimeFormat('vi-VN',{timeZone:VIETNAM_TIMEZONE,weekday:'long',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(new Date(now));
}
export function currentTimeContext(now: number): string {
  return `Thời điểm hiện tại do backend xác định: ${formatVietnam(now)}; múi giờ ${VIETNAM_TIMEZONE} (UTC+07:00); UTC ISO ${new Date(now).toISOString()}. Dùng mốc này cho yêu cầu thời gian tương đối của lượt hiện tại. Nếu thiếu ngày/buổi hoặc thời gian mơ hồ, hỏi lại; không tự đoán. Không cần gọi get_current_time để tạo lịch. get_current_time vẫn dành cho câu hỏi xem giờ.`;
}
