# Runbook PoC Zalo — chỉ chạy thủ công, foreground

Nhánh `codex/poc-zalo`. Code thăm dò ở `apps/server/src/poc/`, không nối AI/tools/DB sản phẩm. [Bảng kết quả](POC_RESULTS.md) hiện chưa có quan sát thật. Không chạy toàn bộ các lệnh bằng script, vòng lặp, tác vụ nền hay chế độ retry.

## Chuẩn bị một lần

1. Dùng tài khoản bot thử/clone của bạn, một nhóm thử nhỏ có2 nick phụ của bạn/những người đã đồng ý thử, không dùng nhóm vận hành. Để thử join thì bot chưa ở nhóm; để thử request thì hai nick chưa là bạn và không có incoming pending (trừ khi bạn chủ động muốn thử acceptance ngầm).
2. Đã có `.env` local và `DATA_DIR/sessions/session.json` của tài khoản bot. PoC chỉ dùng DATA_DIR, không cần GEMINI_API_KEY hay gọi Gemini. Không gửi env/cookie/UID/số/link vào chat/Git.
3. Nếu chưa có phiên, `pnpm start`, quét QR local bằng bot, đợi online, Ctrl+C và đợi dừng hoàn toàn. Không mở Zalo Web khác dùng cùng listener. Nếu server.lock còn thì PoC từ chối, kể cả stale lock. Chỉ xử lý stale lock thủ công sau khi kiểm chứng tiến trình đã dừng theo MANUAL_TEST; không tự xóa để chạy thử.
4. Chạy lần lượt các checks offline sau khi code sẵn sàng: `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm test`. `pnpm poc --help` chỉ hiện hướng dẫn, không login.
5. Chạy mỗi lệnh riêng tại root repo. CLI yêu cầu nhập `POC` để xác nhận tài khoản thử. Stdin được ẩn khi terminal hỗ trợ; prompt không echo giá trị. Chỉ nhập đích trong prompt, không truyền argv/env để tránh lịch sử lệnh. Không dùng transcript/tee/chụp terminal còn dữ liệu nhập ở công cụ khác. CLI không ghi file log hoặc file đích.
6. Lệnh gửi/join/accept yêu cầu nhập chính xác `GUI` trước side effect. KhácGUI thì hủy, không hỏi lại theo vòng lặp. Với private UID, dùng UID nick phụ đã biết hoặc công cụ admin discover-uid trước đó; không cấp quyền bằng PoC.

Mỗi bước nhiều nhất2 thao tác nghiệp vụ, có delay ngẫu nhiên1,5–2,5s giữa hai lần, không retry. Setup login SDK có nhiều HTTP metadata/login nội bộ; trần2 không bao gồm setup bắt buộc này. PoC chặn redirect kể cảHTTP200 cóLocation, HTTP403/429 và chốt lỗi đầu để không bị bước dò version nuốt mất. Điều này có thể khiến PoC fail closed ở setup, không đồng nghĩa tính năng không hỗ trợ. Không hardcode API version hoặc tìm cách đi qua challenge.

Bất kỳ lỗi/cảnh báo/limit/captcha/khóa/bất thường trên CLI **hoặc Zalo mobile**: dừng và báo lại, không chạy bước kế tiếp hoặc đổi nick/network để né. Timeout/receipt thiếu không chạy lại để “kiểm tra” vì tin có thể đã tới. API thành công không chứng minh notification; tự đối chiếu trên client nick phụ.

## 1. Liệt kê nhóm và thành viên

```powershell
pnpm poc list-groups
```

Hai read: getAllGroups rồi getGroupInfo theo batch tối đa50 nhóm. CLI hiện chỉ số, tên rút gọn, số thành viên. Chọn chỉ số nhóm thử qua stdin; CLI hiện sample tối đa20 currentMems, UID che và có/không tên. Không xuất ID nhóm đầy đủ, không lưu mapping. Nếu hasMore hoặc dữ liệu sample thiếu, không ghi “đã lấy toàn bộ thành viên”. Tên có thể trùng; không dùng tên làm quyền hay ID.

Bước1b riêng, không chạy tự động từ bước1:

```powershell
pnpm poc list-members
```

Nhập **ID nhóm thử** nếu đã biết, hoặc link `https://zalo.me/g/...` của nhóm thử qua stdin. API info/link info lấy ID trong RAM; lần read thứ hai lấy profile tối đa50 ID đã có. Chỉ có sample khi source info không trả toàn bộ memberIds; không tự phân trang. Ghi hasNames/hasDisplayName, số returned/total và hasMore để kết luận khả năng tìm theo tên. Nếu dạng ID không đúng format numeric thì dừng, không đoán tách UID từ memVerList.

## 2. Vào nhóm bằng link

```powershell
pnpm poc join-group-link
```

Nhập link nhóm thử, không dùng URL rút gọn hoặc host khác. CLI đọc thông tin nhóm/approval, chờGUI rồi gọi join một lần. Ghi responseType/emptyString và việc bot thực sự đã ở nhóm chưa. Nếu SDK code240: source gợi ý cần duyệt, kiểm UI nhóm bằng nick admin, chờ admin duyệt thủ công; **không gọi join lại**. Code178 có thể đã là thành viên, không coi đó là thử join mới thành công. Không tự accept group invitation hay thay quyền nhóm.

## 3–5. Mention thật

Chạy riêng từng lệnh khi đã kiểm xong bước trước và không có cảnh báo:

```powershell
pnpm poc mention-one
```

Nhập ID/link nhóm thử qua stdin; chọn chỉ số một nick phụ từ sample. GUI gửi đúng một tin với mention metadata. Trên điện thoại nick nhận, kiểm cả hiển thị mention và notification; trả lời `co`, `khong` hoặc `chua-ro` vào CLI. Có ký tự @ trong chữ không đủ chứng minh mention.

```powershell
pnpm poc mention-many
```

Chọn đúng hai chỉ số khác nhau. Gửi một tin, không hai tin. Kiểm cả hai nick; chỉ nhập `co` nếu cả hai nhận notification; trong bảng bằng chứng ghi riêng kết quảA/B bằng bí danh thử. Nếu một người nhận thì kết luận một phần. Không chọn người thứ ba ngoài phép thử được cho phép.

```powershell
pnpm poc mention-all
```

Một tin có sentinel mention-all. CLI hiện isOwner/isAdmin/sendLocked, nhưng `permissionRequirementVerified=false`: source chưa xác nhận quyền bắt buộc. Kiểm thành viên thử có nhận thông báo không. Không tự nâng quyền bot hoặc chạy lặp để tìm giới hạn. Muốn thử vai trò khác, chỉ chạy phép thử riêng sau khi bạn chủ động thay quyền trong nhóm thử và xác định không có cảnh báo. Các nhãn mention PoC là ASCII; offset emoji/Unicode chưa nghiệm thu.

## 6. Tra số và privacy

```powershell
pnpm poc friend-lookup
```

Nhập một số nick phụ qua stdin, format số9–15 chữ số (có thể có+; SDK chỉ có nhánh chuẩn hóa0→84 khi language vi, chưa hứa mọi format). Nên dùng số Việt bắt đầu0 hoặc84. CLI hỏi nick đã tắt tìm theo số chưa, rồi gọi lookup một lần. Chỉ hiện UID che/tên rút gọn/cóAvatar,cóCover, không ngày sinh/ảnh/link/avatar thô.

Để đối chiếu privacy bật/tắt, bạn chủ động đổi cài đặt trên nick phụ rồi quyết định chạy một phép thử riêng khi an toàn. Không có retry hoặc bước tự thay cài đặt. Không tìm được không chứng minh số không có tài khoản; không tìm theo nguồn khác để né privacy.

## 7–9. Lời mời kết bạn

```powershell
pnpm poc friend-request
```

Một lookup rồi tối đa một request, số chỉ từ stdin. Kiểm nick phụ qua preview/mask, đọc cảnh báo trướcGUI: **SDK ghi rằng request có thể thành chấp nhận nếu nick phụ đã mời bot**. Không đồng ý hành vi này thì không nhậpGUI; dùng bướcaccept hoặc UI thủ công. API trả chuỗi rỗng không chứng minh đối phương nhận notification, xem UI và ghi lại. Có lỗi thì dừng, không chuyển request thành accept tự động.

```powershell
pnpm poc friend-events
```

Sau listener_connected, dùng nick phụ gửi lời mời cho bot thủ công. CLI chỉ nghe REQUEST đến không-self, in type/fromMasked/toMasked/hasSource/hasMessage rồi dừng; không ghi nội dung lời mời, không accept. Chờ tối đa5 phút, hoặc Ctrl+C. Nhóm/tin chat không được đăng ký vào handler PoC. Lời mời ngoài nick thử có thể đến trước; không suy event đó là của nick thử nếu chưa tự đối chiếu mask/thời điểm.

```powershell
pnpm poc friend-accept
```

Nhập UID đúng nick phụ đã gửi lời mời qua stdin, GUI để accept đúng một lần. Không lookup hàng loạt hay tự suy UID từ lời mời không rõ. Xem UI hai nick để xác nhận thành bạn, ghi responseType/emptyString và giờ quan sát.

## 10. Kết quả gửi riêng và nhóm

```powershell
pnpm poc send-result
```

CLI có ba mode qua stdin:

- `both`: nếu đã biết ID nhóm thử, nhập UID riêng và ID nhóm. GUI gửi một tin riêng, delay rồi một tin nhóm. Không chấp nhận link ở modeboth vì thêm resolve link sẽ vượt hai thao tác. Tin đầu lỗi/receipt không rõ → dừng, không gửi tin thứ hai.
- `private`: một tin tới UID nick phụ nhập stdin.
- `group`: nhận ID **hoặc link** nhóm thử, một API resolve info rồi một send. Dùng mode này nếu chưa biết ID đầy đủ. Để hoàn tất bước10, bạn chủ động chạy hai lần riêng: modeprivate rồi modegroup; không có script tự chạy hai lần.

Chỉ ghi summary thật mà CLI xuất: root/message type, số trường, kiểu và mask ID, safe precision, số attachment, có/không receipt/status. Không xuất raw object, unknown field values hoặc ID đầy đủ. Nếu `idUsable=true`, chỉ kết luận server trả ID hợp lệ; hỏi và ghi liệu tin có hiện trên client không. `missing_receipt`/timeout → unknown, không resend. Không hứa exactly-once hay người nhận đã đọc.

## 11. Tuổi quan sát phiên

```powershell
pnpm poc session-watch
```

Nhập số phút1–1440, mặc định60; giữ terminal foreground, không chạy nền. Có login_started/login_restored, listener_connected, listener_disconnected + closeCode/elapsedMs; mọi JSON có timestamp ISO UTC. Lệnh dừng ở disconnect/error đầu, Ctrl+C hoặc hết hạn. Không reconnect/polling/giữ phiên bằng HTTP phụ.

Đây là thời gian sống của kết nối **trong cửa sổ quan sát**, không phải tuổi cookie kể từ lúc QR. Login_failed/missing_session ghi rõ cần kiểm tra/đăng nhập lại qua pnpm start sau khi PoC thoát. Close1006 chỉ là socket bất thường/mạng, không đủ kết luận cookie hết hạn. Close3000/3003 là xung đột/kick: dừng, không tranh phiên. Không lưu thêm cookie/IMEI/context; session file hiện có không được PoC sửa.

## 12. Mất mạng thủ công và reconnect

```powershell
pnpm poc network-watch
```

Đợi listener_connected, dùng Windows tắt mạng vài phút theo cách bạn chủ động chọn. CLI ghi disconnect/error đầu và dừng; bật mạng lại thủ công, ghi giờ bật/tắt cùng mã đã thấy. CLI không tự nối lại vì quy tắc PoC cấm retry. Nếu SDK chưa phát event, Ctrl+C hoặc đợi timeout; không kết luận chưa mất mạng chỉ vì socket chưa biết.

Đối chiếu source đã kiểm: SDK chỉ retry khi retryOnClose:true; PoC=false. Gateway C cũng đặtfalse ở SDK nhưng tự backoff tối đa8 lần, ngừng3000/3003. Muốn quan sát **hành vi gateway C thật**, thoát PoC hoàn toàn rồi chạy `pnpm start` riêng và chỉ thử ngắt mạng trên tài khoản thử đã được phép; không chạy hai listener. Đây là quan sát ứng dụng C hiện có, không phải chế độ retry mới của PoC. Không tạo lịch/feature4a hoặc tự gửi tin để thử mạng. Ghi event zalo_connected/zalo_listener_error/zalo_session_conflict/zalo_reconnect_exhausted và trạng thái health thực đã thấy, không dán log cũ có nội dung/credential; không khẳng định đã thử gateway nếu chưa chạy riêng.

## Ghi kết quả và kết thúc

CLI chỉ xuất JSON an toàn lên terminal, không tự cập nhật docs bằng dữ liệu thật. Mỗi bước chép bằng chứng đã che vào mẫu trong POC_RESULTS, chọn một trong4 kết luận sau quan sát thật. Có bất thường thì dừng toàn bộ, báo mã lỗi và thời điểm đã che. Nếu gửi kết quả về chat chỉ gửi JSON metadata/quan sát đã che, không gửi raw response, số, UID, link, session hoặc env.

Ctrl+C dừng input/listener; không tự retry. Timeout mặc định5 phút cho lệnh thường, riêng watch chọn qua stdin; mỗi HTTP được chặn30 giây. Timeout khi side effect có thể đã tới server: kết quả unknown, không chạy lại. Kill cứng có thể giữ server.lock fail closed; không tự xóa lock. PoC thoát trước khi pnpm start lại. Không merge và không nối các API PoC vào AI/tool sản phẩm khi chưa có quyết định tiếp theo.
