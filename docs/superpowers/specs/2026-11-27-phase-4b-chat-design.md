# Đợt 4b — điều khiển thao tác Zalo bằng chat riêng

Ngày: 27/11/2026. Phạm vi được người dùng chốt tiếp: **chỉ vào nhóm bằng link qua chat riêng để thử thật trên Zalo**. Không làm friend events/auto accept; các phần gửi nhóm, lịch nhóm, liên hệ/xóa bạn bên dưới là đề xuất để sau, chưa được triển khai ở lượt này. Phần join đã triển khai, qua kiểm tra tự động và bật server online; nghiệm thu membership thật qua chat còn chờ người dùng. Luồng link → preview → xác nhận trong chat, TTL5phút, một lần join, không retry. Không cần chốt chính sách xóa chủ cho phạm vi join. Không nhập CLI PoC vào server và không chạy listener thứ hai.

## Mục tiêu và hiện trạng

Chủ dùng điện thoại nhắn riêng cho bot để chọn nhóm/thành viên, gửi nhóm có tag, hẹn giờ gửi nhóm, vào nhóm bằng link, tra số và mời bạn, xóa bạn. Không cần ngồi trước terminal để xác nhận từng thao tác. Máy chủ bot vẫn cần chạy liên tục và có mạng; đưa lên máy chủ khác là việc triển khai riêng, chưa tự thực hiện.

Hiện Orchestrator xác thực chat riêng, phân loại ghi chú/lịch, xử lý trước Gemini và tuần tự hóa theo khách. ToolRegistry chỉ có thời gian/ghi chú/nhắc riêng. Gateway sản phẩm chỉ gửi tin riêng; các thao tác nhóm/kết bạn nằm trong src/poc và dùng consent stdin. Không thể chỉ đổi câu system prompt để Gemini gọi các thao tác này. Cần gateway, state machine xác nhận, lưu SQLite và kiểm quyền ở backend.

## Cổng bằng chứng

Người dùng mới báo “đã thử tất cả hoạt động bình thường”. Ảnh kèm có bảng xác nhận listing/tên thành viên, gửi nhóm, mention cá nhân/nhiều/all, lookup số của chủ, mời bạn và unfriend; ba mục vào nhóm/nhận lời mời/chấp nhận còn ghi chưa thử trong ảnh trước. Đã hỏi xác nhận ba mục này, không tự suy đã kiểm mọi biến thể quyền/duyệt/privacy.

| Khả năng | Bằng chứng đang có | Hướng tích hợp |
|---|---|---|
| Listing nhóm/thành viên có tên | Người dùng xác nhận hoạt động | Chọn nhóm/thành viên bằng số ngay trong chat |
| Gửi nhóm, mention một/nhiều người | Người dùng xác nhận hoạt động | Backend tạo metadata mention, preview và xác nhận |
| Mention tất cả @All | Người dùng báo hoạt động trong nhóm thử, bot không owner/admin | Cho đúng phần đã thử; không tuyên bố quyền mọi nhóm đã xác minh |
| Lookup số, mời bạn | Người dùng xác nhận với số tài khoản của mình | Không tìm được trả lời trung tính; không vượt cài đặt privacy |
| Unfriend | Người dùng xác nhận hoạt động | Xác nhận và giới hạn theo khách; chính sách UID chủ/binding chờ chốt riêng |
| Vào nhóm theo link | Báo tổng quát mới, ảnh cũ chưa thử | Chờ xác nhận trước bật; không hứa mọi nhóm cần duyệt đều thành công |
| Nhận/chấp nhận lời mời | Báo tổng quát mới, ảnh cũ chưa thử | Chờ xác nhận trước bật; không tự nhận mọi người lạ |
| Biên nhận gửi | Có mã tin trả về; không có chứng cứ delivery/read | Ghi server accepted; timeout/thiếu mã là unknown, không tự gửi lại |

## Trải nghiệm trên điện thoại

- “Xem nhóm của tôi” → chỉ liệt kê nhóm đã gán cho khách; đánh số khi cần chọn. Không lộ nhóm khách khác.
- “Nhắn nhóm Bếp: 17 giờ họp, tag tất cả” → preview đúng nhóm, nội dung và @All → “đồng ý” mới gửi.
- “Mai 8 giờ nhắn nhóm Bếp: kiểm hàng, tag An” → preview gồm giờ Việt Nam → xác nhận mới tạo lịch.
- Gửi link nhóm → backend xem thông tin, hỏi “Tham gia nhóm …?” → xác nhận mới join; theo dữ liệu thật trả đã vào/chờ duyệt/unknown. Chỉ gán nhóm đúng khách khi xác minh membership, không polling nền.
- “Kết bạn với <số điện thoại>” hoặc gửi số hợp lệ → backend tra cứu, hiện tên/số che → xác nhận mới gửi lời mời. Không lưu số thô, không gửi số/link lên Gemini.
- “Xóa bạn An” → chỉ phân giải trong liên hệ thuộc khách; trùng tên thì chọn số → cảnh báo và xác nhận. Chính sách UID chủ/binding còn chờ trả lời, không mặc định mang ngoại lệ PoC sang sản phẩm.
- “hủy” dừng; hết hạn sau 5 phút thì yêu cầu tạo lại. Chỉ chủ tạo hành động được xác nhận. Không chọn đích từ lời Gemini ở lượt xác nhận.

## Thiết kế backend

1. Thêm service hành động riêng, được Orchestrator gọi sau xác thực và trước sensitive/Gemini/history với dữ liệu nhận diện số/link. Tách input local khỏi lịch sử AI; số/link không bị lưu ngược qua history hay confirmation.
2. Gateway cung cấp các phương thức đã được xác minh trong ZALO_API_VERIFIED, dùng phiên/listener của server hiện tại. Không import runtime/IO/consent của PoC vào sản phẩm, không thêm API suy đoán.
3. Migration cho group_bindings (nhóm thuộc duy nhất một khách), bot_contacts, pending_actions, audit, quota/circuit breaker. Payload pending do backend tạo và bất biến; chỉ một pending/chủ, TTL cấu hình mặc định 5 phút. Lựa chọn mơ hồ cũng lưu riêng theo đúng chủ/khách và có TTL.
4. Xác nhận kiểm active, ownership/binding, quota và breaker lần nữa; atomically chuyển pending sang executing trước gọi Zalo. Duplicate/restart không thực hiện lại side effect; executing bị gián đoạn thành unknown. Không tự retry gửi/join/mời/xóa.
5. Quota cấu hình theo khách và toàn hệ thống; kế thừa đề xuất 5 lời mời/ngày, 3 join/ngày, 5 unfriend/ngày, 50 tin nhóm/ngày, cộng giới hạn gửi hiện có. Chặn CAPTCHA/hạn chế bằng breaker SQLite, chỉ Admin mở lại, không tìm cách vượt.
6. Gemini chỉ đề xuất nội dung/thời gian/nhãn nhóm cho gửi nhóm; backend kiểm dữ liệu đầu vào thật và phân giải đích trong phạm vi khách. Giữ một lượt generate với thời gian Việt Nam backend chèn; không thêm lượt Gemini chỉ để xác nhận thao tác.
7. Lịch nhóm dùng jobs hiện có: kiểm active, group binding và membership tại lúc gửi; thành viên đã rời thì failed và báo chủ, không tự đổi người/tag. /lich và /huy-lich bao gồm lịch nhóm. Kiểm lease/idempotency, lịch lỡ và recovery unknown tương ứng nhắc riêng.
8. Incoming friend event, nếu bằng chứng được xác nhận, đi qua listener chung và chỉ chấp nhận UID đã được chủ cho phép/đã lưu yêu cầu hợp lệ. Không tự chấp nhận người lạ, không coi event là lệnh chủ.
9. Audit chỉ metadata, đối tượng che và trạng thái; không ghi nội dung/số/link/UID đầy đủ. Không sửa quyền owner/binding khi unfriend. Không đổi hành vi C/4a ngoài chỗ tích hợp đã xác định.

## Quyết định còn mở

- UID chủ/binding trong sản phẩm: giữ bảo vệ tuyệt đối hay cho ngoại lệ cảnh báo + đúng XOA CHU qua chat? Ngoại lệ PoC đã được duyệt không tự động là quyết định sản phẩm. Nếu cho phép, phải nêu mất kênh nhắn riêng/nhận lệnh, không đổi quyền DB và không hứa bot báo kết quả riêng sau khi đã xóa bạn chính chủ.
- Xác nhận báo “tất cả” có bao gồm join link, friend events và accept thành công không; các trường hợp duyệt nhóm/privacy chưa quan sát tiếp tục ghi giới hạn.

## Xác minh và bàn giao sau khi duyệt

Kế hoạch triển khai chi tiết được viết sau khi chốt thiết kế. Làm trên nhánh codex/phase-4b; giữ nguyên thay đổi PoC hiện có, không tự merge/commit hoặc xử lý thay đổi gây xung đột. Test bằng API/đồng hồ/SQLite tạm: privacy trước AI, pending expiry/duplicate/cross-owner/cross-customer, resolver mơ hồ, payload/mention offsets, giới hạn và breaker, unknown không retry, lịch nhóm/membership/restart, quy tắc unfriend đã chốt. Chạy typecheck/lint/build/test, cập nhật README/.env.example/MANUAL_TEST/PROGRESS. PoC đơn lẻ chạy được không thay thế kiểm thử luồng chat sản phẩm; người dùng tự nghiệm thu live từ điện thoại.
