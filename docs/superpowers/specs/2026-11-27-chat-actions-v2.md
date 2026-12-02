# Luồng chat Zalo v2 — đề xuất theo yêu cầu mới

Ngày 27/11/2026. Đây là thiết kế cập nhật, chưa thay code đang chạy. Thay thế đề xuất hỏi xác nhận cho link/số điện thoại; kế thừa chức năng đã xác minh bằng PoC, không triển khai friend events/auto accept hoặc unfriend trong phạm vi này.

## Hành vi người dùng đã yêu cầu

- Chủ active nhắn riêng đúng một link nhóm hợp lệ: backend đọc thông tin và tham gia ngay, không cần tiền tố/hậu tố, không chờ “đồng ý”. Sau thao tác báo kết quả xác minh được; cần duyệt/unknown không được báo thành công chắc chắn. Không tự retry.
- Chủ active gửi riêng một số điện thoại Việt Nam hợp lệ: backend chuẩn hóa, tra UID/tên và gửi một lời mời kết bạn ngay. Không gửi số/link lên Gemini, không lưu số thô, chỉ báo tên/số che/trạng thái. Không tìm được báo trung tính, không tìm hàng loạt. SDK có thể chuyển thao tác thành acceptance nếu có lời mời đến trước đó; vẫn không triển khai listener tự nhận/auto accept.
- Sau khi bot đã được xác minh là thành viên, lưu nhóm với số thứ tự ổn định theo từng khách: “Nhóm 1 (Bếp)”, “Nhóm 2 (Kho)”. Số là nhãn local, không phải Zalo group ID; restart/đổi tên không đổi số, không trùng hoặc tái sử dụng số đã cấp. Link lặp không tạo nhóm mới. Một Zalo group chỉ thuộc một khách; không gán sang khách khác âm thầm.
- Chưa được duyệt vào nhóm: không cấp nhãn có thể dùng để gửi. Chủ có thể yêu cầu kiểm tra lại bằng chat (một read membership, không gọi join lại, không polling). Chỉ cấp số sau xác minh membership.
- Chủ gọi “nhóm 1” để gửi ngay hoặc đặt lịch một lần. Không có chỉ định tag thì mặc định mention thật @All (uid=-1), không chỉ thêm chữ @All. Có chỉ định tag người thì chỉ tag người đã phân giải, không kèm @All. Gửi ngay/lịch nhóm dùng cùng một bộ phân giải và dựng mention.

## Ví dụ thể hiện đúng ý định

- Chủ gửi link nhóm; kết quả dương: “Đã vào Nhóm 1 (Bếp). Sau này anh/chị có thể gọi nhóm 1.”
- Chủ gửi số; kết quả API chấp nhận: “Đã gửi lời mời tới <tên> (***123).” Không đồng nhất gửi lời mời với hai bên đã là bạn; timeout nói kết quả chưa rõ.
- “Nhắn ngay nhóm 1: chuẩn bị nguyên liệu sớm” → nhóm1 nhận “@All chuẩn bị nguyên liệu sớm”.
- “8h ngày mai nhắn vô nhóm 1 chuẩn bị nguyên liệu sớm” → lịch một lần, 08:00 ngày mai tại Asia/Ho_Chi_Minh; nội dung nhóm “@All chuẩn bị nguyên liệu sớm”. Bot báo lại ngày/giờ cụ thể và mã lịch.
- “Nhắn ngay nhóm 1, tag Hùng: 9h lau sàn” → gửi ngay nội dung “@<đúng thành viên> 9h lau sàn”. 9h nằm trong nội dung, không tự đổi thành giờ gửi.
- “9h ngày mai nhắn nhóm 1, tag Hùng: lau sàn” → gửi vào9h ngày mai. Giờ gửi và giờ nhắc trong nội dung là hai trường khác nhau, chưa rõ phải hỏi, không tự đoán.

## Tìm tên gần đúng

Backend lấy danh sách thành viên thực của đúng nhóm đã gán. Khớp tên chuẩn hóa trước; Gemini có thể gợi ý ứng viên theo tên hiển thị trong nhóm đó (ví dụ Hùng ↔ Trần Văn Hùng), dùng mã ứng viên tạm thay cho UID thật. Backend chỉ chấp nhận mã nằm trong snapshot dữ liệu thật, không cho AI bịa UID/chọn người ngoài nhóm.

Nếu có nhiều Hùng/tên gần giống, hoặc nickname Zalo không thể suy ra từ tên gọi, hỏi chủ chọn danh sách đánh số trước khi gửi/tạo lịch. Có thể lưu bí danh theo khách+nhóm+UID sau khi chủ chọn để lần sau “Hùng” dùng đúng người. AI không thể tự biết nickname khác hoàn toàn là ai; không biến gợi ý tương tự tên thành bằng chứng nhận diện chắc chắn. Khi chạy lịch kiểm tra lại membership; thành viên đã rời nhóm thì failed và báo chủ, không thay người/@All.

## Quyết định đã chốt

Người dùng đã trả lời: **“Nhắn và đặt lịch luôn; chỉ hỏi khi chưa rõ nhóm, người hoặc giờ.”** Áp dụng thực hiện ngay khi đủ thông tin cho cả link, số, gửi nhóm và lịch nhóm; không yêu cầu thêm ok/đồng ý. Thiết kế v2 này là cơ sở triển khai theo yêu cầu đã chốt. Bản đang chạy v1 được thay bằng v2 sau kiểm tra, không chờ duyệt lại.

## Ràng buộc kế thừa

Auth chat riêng owner active; cô lập khách/nhóm/liên hệ/lịch; quota/circuit breaker/audit không nội dung hoặc link/số/UID đầy đủ. Transaction reserve trước side effect, tin trùng/restart không gửi lại, unknown không retry. Cùng một listener/session. Gemini không tự cấp group binding, tự chọn customer hoặc trực tiếp điều khiển API. Lịch bền qua restart, /lich và /huy-lich áp dụng lịch nhóm. Kiểm typecheck/lint/build/test và kiểm thử live riêng, không merge. Bản bot hiện đang online vẫn là phiên bản join có xác nhận đã triển khai ở lượt trước, chưa có hành vi v2.
