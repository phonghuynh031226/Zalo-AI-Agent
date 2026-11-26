# Đợt 4a — thiết kế đã duyệt và triển khai

Ngày: 26/11/2026. Quyết định cuối của người dùng: triển khai ba chức năng nhắn riêng chủ; backend chèn giờ vào ngữ cảnh mỗi lượt, **không thêm generation sau get_current_time**. Không merge.

## Phạm vi và lựa chọn

Giữ Fastify/TypeScript, GeminiProvider, ZaloGateway, Store/SQLite/Drizzle và quyền một owner active/customer. Chỉ nhắc một lần, báo ghi chú buổi sáng và thông báo khởi động. Không nhóm/tag/người thứ ba/nhắc định kỳ/sửa lịch/tóm tắt/memory dài hạn. Module PoC cũ độc lập, không nối vào4a.

Scheduler SQLite trong cùng tiến trình, không Redis/BullMQ. Timer RAM đơn thuần không đáp ứng restart. Phương án tool→model lần2 ban đầu bị thay bằng clock context theo phê duyệt để giảm quota/503; giữ terminal tool results backend render nhưC. Không cần thought signature mới vì không có functionResponse continuation.

## Đồng hồ và nhắc một lần

Backend system context gồm thứ/ngày/tháng/năm, giờ Asia/Ho_Chi_Minh, UTC ISO và receivedAt của tin; refresh clock sau countTokens, trước generation. Không persist clock vào history, không gửi quyền/UID/note lên Gemini. CountTokens vẫn chỉ contents và cộng overhead system/schema/clock local theo SDK đã xác minh.

Gemini gọi create_reminder hoặc hỏi lại ngay trong một generation; get_current_time vẫn phục vụ hỏi giờ. Tool strict Zod chỉ text/run_at ISO có offset, không tenant/recipient/timezone. Backend tự tách toàn bộ nội dung và bằng chứng thời gian từ lời yêu cầu/ngữ cảnh làm rõ liền kề; không nhận substring model tùy ý hoặc bỏ phủ định. Câu có thời gian thiếu/mơ hồ, nhiều lựa chọn, compound chưa xác minh hoặc nội dung không khớp phải hỏi lại. Độ lệch neo receivedAt; kiểm lại actual now tại commit, phải tương lai<=365ngày. Không tạo pending table.

History text không có timestamp cho câu cũ, nên câu trả lời làm rõ cần cung cấp lại ngày/buổi/độ lệch nếu phụ thuộc mốc tương đối cũ; không tự dời “ngày mai” hay “20 phút nữa” sang mốc mới. Cửa sổ N tin vẫn áp dụng, không tìm lại ý định xa hơn. Confirmation cố định do backend tạo sau transaction, gồm đúng nội dung lưu, ngày giờ Việt Nam vàUUID; tool/confirmation không gửi lại Gemini/history. Nội dung bí mật bị từ chối, chatphone/email vẫn được che theoC.

/lich và /huy-lich <UUID> backend-only. Danh sách hiển thị5 lịch gần nhất còn scheduled/sending và số còn lại trong tập giới hạn; hủy chỉ scheduled đúng customer/binding, mã khách khác coi không tồn tại. Cú pháp hỏng được hướng dẫn local.

## SQLite V3

Migration transaction V1→V2→V3 hoặc V2→V3 giữ note cũ. notes.reported_at nullable; note insert dùng danh sách cột. jobs cóUUID, customer/binding/account/target private snapshot, kind, plaintext content local, run_at UTC epoch, timezone cố định Việt Nam, deadline_at, status scheduled/sending/sent/failed/unknown/cancelled/missed, attempts, lease token/deadline, next_attempt_at, idempotency key và timestamps. job_notes giữ note ID/snapshot/hash; startup_cooldowns giữ owner binding/customer/reserved_at.

JobStore dùng chung connection/BEGIN IMMEDIATE/auth củaStore. createReminder kiểm nguồn inbound, quyền, thời điểm/privacy, trần pending trong cùng transaction; idempotent theo customer+inbound. Claim/sweep/recover được scope theo bot account hiện tại. Purge xóa jobs/link/cooldown trước note/binding/customer; terminal job content được dọn sau30ngày khi Store.prune chạy, metadata giữ cho idempotency. Note giữ tới chủ xóa.

## Scheduler và kết quả gửi

Quét15s mặc định, tick single-flight. Mỗi tick drain tuần tự số job giới hạn theo SEND_RPM, tối đa một job in-flight của worker; gateway vẫn sở hữu pacing/rate chung với chat. Claim scheduled đến hạn trong transaction, chuyển sending trước send; không giữ transaction qua await. Lease heartbeat khi chờ gateway, chỉ worker giữ token được finish. Hai worker/connection không claim trùng.

Trước send và sau pacing: kiểm customer/binding active, target snapshot, lease/deadline, scheduler chưa stop và payload digest còn khớp note live. Thu hồi quyền→cancelled, không gửi. Deadline trễ<=15phút của reminder vẫn gửi; quá ngưỡng→missed và tạo một missed notice riêng có mã, không chứa nội dung cũ, không notice đệ quy. Notice/boot có cửa sổ15phút; digest deadline theo giờ hết bù.

Confirmed→sent. Unknown/SDK exception/timeout/missing_receipt→unknown, không requeue. Chỉ gateway rejection chắc chắn trướcSDK mới retry tối đa3 lần,60s/lần cấu hình được. Đủ3 lần còn trong cửa sổ→failed; sau deadline→missed. Retry kế tiếp vượt deadline không được đánh missed trước giờ, sweep quyết định khi thực sự quá hạn. Không tự retry bước gửi Zalo.

Startup độc quyền server.lock chuyển sending dở→unknown, không replay. Lease hết hạn cũng unknown chứ không thu hồi gửi lại. Scheduler stop ngăn claim/canSend mới, dừng heartbeat, đợi bounded rồi detach completion muộn để không chạm DB đã đóng. Main còn chờ tác vụ recovery hội thoại trước đóng DB; không có cửa sổ recovery dùng connection đã close. Log chỉ ID nội bộ/job,status,code,time/attempts, không UID/content/raw exception.

## Báo ghi chú sáng

Mỗi owner active, mặc định07:00, gửi bù tới12:00 cùng ngày theo Việt Nam. Tạo idempotent job customer+ngày; chỉ note reported_atNULL, created_at trước giờ báo hôm nay, không thuộc digest unknown/scheduled/sending khác. Không note thì không job/tin.

Backend tạo một tin<=3000codepoint gồm note/mã; phần dư báo cònN và lệnh xem local. Chỉ link và mark reported_at những note thực sự được hiển thị khi confirmed; omitted giữNULL hôm sau. Notes live được đọc lại trước send/canSend; xóa trước send không phát lại snapshot cũ. Mark sent và reported_at trong cùng transaction. Unknown giữ reported_atNULL nhưng những linked note đó **không tự báo lại ngày sau**, theo phê duyệt; chủ vẫn xem/xóa local. Không có automatic requeue unknown. Không gửi sau cửa sổ bù; note chưa báo để hôm sau. Không gọi Gemini ở lúc lập/gửi digest.

## Thông báo khởi động

Đợi event connected thực đầu tiên của tiến trình, sau recovery, không chỉ Promise login. Main lưu connectionTask một lần; reconnect không tạo boot notice mới. Backend gửi tin cố định “Trợ lý đã hoạt động lúc HH:mm (giờ Việt Nam)” cho owner active. STARTUP_NOTICE_ENABLED=false tắt riêng tính năng này. Cooldown SQLite mặc định30phút/binding được reserve trước enqueue/send và **giữ cả unknown** để restart không spam.

## Cấu hình và nghiệm thu

SCHEDULER_POLL_MS15000, JOB_LEASE_MS120000 (>SEND_TIMEOUT_MS), REMINDER_GRACE_MINUTES15, REMINDER_MAX_PENDING100, JOB_MAX_ATTEMPTS3, JOB_RETRY_DELAY_MS60000, NOTES_REPORT_TIME07:00, NOTES_CATCHUP_UNTIL12:00, STARTUP_NOTICE_ENABLEDtrue, STARTUP_NOTICE_COOLDOWN_MINUTES30. Bounds/HH:mm/cửa sổ/boolean được validate; .env thật không bị sửa.

Tests Vitest dùng fake clock/gateway và SQLite thật memory/temp: migrationV2/note preservation, reminder validity/privacy/ambiguity/context/Vietnam time/one generation, cap/isolation/local listcancel, overlapping worker/connection leases/heartbeat/restartunknown, lateness/retry boundary/revoked rights afterpacing, digest cutoff/catchup/partial/confirmed/unknown/delete/noAI, boot firstconnect/reconnect/cooldown/disabled, stop/recovery beforeDBclose. Kết quả lệnh thực và giới hạn live ở PROGRESS; hướng dẫn nghiệm thu ở MANUAL_TEST. Không chạy bot/DB khách thật hoặc gửi tin thật trong phiên triển khai.
