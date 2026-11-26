# PoC Zalo — kết quả và cổng go/no-go

Ngày chuẩn bị: 26/11/2026 (Asia/Bangkok). Nhánh `codex/poc-zalo` tách từ `codex/phase-4a`. Đây là code thăm dò, chưa tích hợp vào sản phẩm và không merge.

**CHƯA CÓ KẾT QUẢ CHẠY THẬT CỦA CÁC BƯỚC DƯỚI ĐÂY.** Trong phiên chuẩn bị, chỉ đọc SDK đã cài, chạy mock/offline checks và help CLI. Không đọc phiên/UID của người dùng hoặc gọi Zalo/Gemini thật. Không suy từ API tồn tại hay unit test pass thành HOẠT ĐỘNG. Kết quả C người dùng đã nghiệm thu không thay thế phép thử nhóm/kết bạn này.

## Contract đã đối chiếu tại package cài

Nguồn gốc: `apps/server/node_modules/zca-js/`, version pin **2.4.0**; xem [ZALO_API_VERIFIED](ZALO_API_VERIFIED.md). Đã đọc cả `.d.ts` và `.js`, không đọc/chạy thư mục reference-repos. Các dòng bên dưới tính trong artifact phát hành, không phải API mới tự đặt.

| Khả năng | API thực và nguồn | Điều source chứng minh / chưa chứng minh |
|---|---|---|
| Liệt kê nhóm | `getAllGroups()` — `dist/apis/getAllGroups.{d.ts,js}`; `getGroupInfo(string|string[])` — `getGroupInfo.{d.ts,js}` | API đầu chỉ có `gridVerMap`, không có tên. API sau có `gridInfoMap`, `currentMems`, `totalMember`, `memberIds`, `hasMoreMember`. Không hứa currentMems là đủ toàn nhóm. |
| Profile thành viên | `getGroupMembersInfo(memberId: string|string[])` — `getGroupMembersInfo.{d.ts,js}` | Trả `profiles`, profile có `id/displayName/zaloName`; input có hậu tố `_0` được implementation xử lý. PoC dùng ID đã trả về, không đoán tách/chuyển memVerList. Chưa có bằng chứng tên đầy đủ ngoài runtime. |
| Xem link / tham gia | `getGroupLinkInfo({link,memberPage?})`, `joinGroupLink(link)` — hai cặp file tương ứng | Có API join bằng link. `joinGroupLink.js:8` ghi chú code240 có thể do duyệt thành viên,178 đã là thành viên. Đây là gợi ý source, chưa là quan sát dịch vụ. Response type join là chuỗi rỗng. Không đồng nhất chuỗi rỗng với đã được duyệt. |
| Mention thành viên | `sendMessage({msg,mentions:[{pos,uid,len}]},groupId,ThreadType.Group)` — `sendMessage.d.ts:58–67,sendMessage.js:121–140,169–202` | Nhánh group serialize `mentionInfo`, không chỉ thêm ký tự @. Offset dùng JS string length; PoC dùng nhãn ASCII cố định. Unicode/emoji chưa PoC. |
| Mention tất cả | Cùng API, `uid:'-1'` — `sendMessage.js:132` | SDK chuyển sang `type:1`. Không có chứng cứ quyền trưởng/phó bắt buộc hay mọi thành viên nhận notification. PoC chỉ hiển thị bot có phải creator/admin theo dữ liệu trả về; không suy quyền. |
| Tra số | `findUser(phoneNumber,avatarSize?)` — `findUser.{d.ts,js}:14–41`; `models/User.d.ts` (`UserBasic`) | Dữ liệu có uid/display_name/zalo_name/avatar/cover…; PoC chỉ in mask/preview/presence. `utils.resolveResponse` xử lý error trước callback, không dựa vào nhánh216 trong findUser để hứa bỏ qua lỗi hoặc vượt privacy. |
| Mời bạn | `sendFriendRequest(msg,userId)` — `sendFriendRequest.{d.ts,js}:11–17` | Cần findUser trước khi dùng số. Source ghi225 đã là bạn,215 có thể bị block,222 có thể chuyển thành acceptance nếu đối phương đã mời. PoC cảnh báo và đòi xác nhận cả khả năng acceptance. Không hứa đảo ngược/undo tự động. |
| Friend events | `listener.on('friend_event',cb)` — `listen.d.ts:57`; `listen.js:242–264`; `models/FriendEvent.{d.ts,js}` | REQUEST=2, có isSelf/data.fromUid/toUid/src/message. SDK bỏ act=req, xử lý req_v2. PoC chỉ nhận REQUEST đến không-self, không đăng ký message/history, không tự accept. |
| Chấp nhận | `acceptFriendRequest(friendId)` — `acceptFriendRequest.{d.ts,js}` | Response type chuỗi rỗng, chỉ gọi một lần với UID stdin. Chưa có PoC thật. |
| Send result | `sendMessage.js:410–450`, `sendMessage.d.ts`; `utils.js:586–633` | Trả `{message,attachment}`, text lấy response đầu của send. Decode data trả nguyên trạng, msgId runtime không được type bảo đảm. ID server khác device delivery/read; receipt thiếu/number không safe → unknown, không resend. |
| Theo dõi phiên | `Zalo.login(credentials)`, `listener.start({retryOnClose:false})/stop`, connected/disconnected/closed/error — `zalo.{d.ts,js}`, `listen.{d.ts,js}:99–149` | Promise login là authenticated, event connected là socket open. PoC chỉ timestamp, close code, elapsed, trạng thái; không xuất reason thô. Không chứng minh cookie hết hạn từ một lần socket mất mạng. |
| Chặn HTTP phụ | `Options.polyfill:typeof fetch` — `context.d.ts:162–165`; `utils.js:258–310`; `apiVersion.js:71+` | request tự theo bất kỳ header Location, kể cả200. PoC chặn cả3xx/Location,403/429, timeout và giữ lỗi đầu nếu bước dò version nuốt lỗi. Không thay SDK/vendor hay hardcode API version. |

Nếu method không tồn tại lúc chạy: `api_not_found`, kết luận **KHÔNG TÌM THẤY API**, dừng bước; không thử tên API khác hoặc thay package. Các method trên hiện đều được tìm thấy tĩnh.

## Bảng bằng chứng live cần điền

Mọi hàng hiện **chưa kết luận**, không phải KHÔNG HOẠT ĐỘNG. Sau phép thử, chỉ chọn một trong HOẠT ĐỘNG / HOẠT ĐỘNG MỘT PHẦN / KHÔNG HOẠT ĐỘNG / KHÔNG TÌM THẤY API. Kèm giờ từ JSON và mã lỗi/quan sát của người vận hành; không dán UID/link/số/cookie thật.

| Bước / lệnh | Thao tác nghiệp vụ tối đa | Quan sát thật / kết luận hiện tại | Rủi ro cần dừng / dự phòng nếu không đạt |
|---|---|---|---|
| 1. `pnpm poc list-groups` | 2 read: danh sách ID + batch info <=50 nhóm; chọn chỉ số nhóm bằng stdin để xem sample thành viên | Chưa chạy thật; chưa biết tên/count/sample có đủ | Quyền đọc/thay đổi schema; dùng nhóm nhỏ chủ tự cung cấp, không crawl hoặc phân trang tự động |
| 1b. `pnpm poc list-members` | 2 read: info nhóm hoặc link + profile <=50 ID | Chưa chạy thật; fields tên có trong types | Nếu sample không đủ: giữ kết luận một phần, chọn thủ công, không tự suy UID từ tên trùng |
| 2. `pnpm poc join-group-link` | 1 read link + 1 join | Chưa chạy thật; chờ xác nhận membership/approval | Join bị chặn/duyệt/đã là member; chủ tự thêm bot vào nhóm thử |
| 3. `pnpm poc mention-one` | 1 read info + 1 send | Chưa chạy thật; chờ người nhận kiểm notification | API thành công chưa đủ chứng minh mention; báo không tag hoặc nhắn riêng chủ theo thỏa thuận |
| 4. `pnpm poc mention-many` | 1 read + 1 send, đúng2 người được chọn | Chưa chạy thật; chờ xác nhận cả2 | Không mở rộng thành bulk; thử2 người trong nhóm nhỏ, không auto tag danh sách lớn |
| 5. `pnpm poc mention-all` | 1 read + 1 send với sentinel | Chưa chạy thật; chưa biết quyền yêu cầu | Nếu không đạt, chỉ tag người được chọn trong giới hạn hoặc nhờ admin thông báo; không tự spam tag từng người |
| 6. `pnpm poc friend-lookup` | 1 lookup, số stdin | Chưa chạy thật; cần phép thử privacy bật/tắt riêng biệt do chủ chủ động chạy | Không tìm được không chứng minh không tồn tại; chủ tự kết bạn rồi Admin nhận UID theo CLI đã có |
| 7. `pnpm poc friend-request` | 1 lookup + tối đa1 request | Chưa chạy thật | Có thể thành acceptance nếu incoming đã tồn tại; nếu không phù hợp dùng kết bạn thủ công |
| 8. `pnpm poc friend-events` | 1 listener start; dừng sau request đến đầu tiên hoặc lỗi/5 phút | Chưa chạy thật | Không nhận event không đủ kết luận API hỏng; kiểm bạn đã gửi đúng nick, privacy và kết nối, không tự retry |
| 9. `pnpm poc friend-accept` | 1 accept | Chưa chạy thật | UID/lời mời không hợp lệ; chấp nhận bằng Zalo UI thủ công |
| 10. `pnpm poc send-result` | both: 2 send; private:1 send; group:1 read+1 send | Chưa chạy thật; chưa có shape thực của service để đối chiếu | Missing receipt/timeout: unknown, không gửi lại để “lấy receipt”; người vận hành xem client |
| 11. `pnpm poc session-watch` | 1 login setup,1 listener; không polling/reconnect | Chưa chạy thật; chưa đo tuổi phiên | Timestamp đo thời gian quan sát socket, không chứng minh tuổi cookie; cần QR local nếu login_failed |
| 12. `pnpm poc network-watch` | 1 listener, người dùng ngắt mạng thủ công | Chưa chạy thật; không tạo retry trong PoC | Dừng lần mất mạng/lỗi đầu. Hành vi reconnect gateway hiện có chỉ có bằng chứng source, chưa có quan sát trong PoC |

**Cách tính trần:** hai thao tác nghiệp vụ qua OperationGate, không phải hai gói HTTP toàn tiến trình. Zalo.login tự tải metadata phiên bản/resources + login/server info; đó là setup SDK bắt buộc, đã đọc source. Không QR/relogin fallback và không retry HTTP. Bất kỳ HTTP thất bại, redirect hoặc lời cảnh báo được phát hiện đều chốt dừng; SDK không được tiếp tục gọi mạng sau lỗi đã chốt. Delay1500–2500ms giữa hai thao tác, không delay để vượt hạn mức. Phân trang/batch lặp/driver chạy hàng loạt không được triển khai.

## Go/no-go hiện tại

**NO-GO cho việc tích hợp các khả năng mới vào sản phẩm khi chưa có bằng chứng live.** Đây là cổng bằng chứng, không kết luận SDK không hỗ trợ.

- Join link: có API; chỉ GO sau khi thử nhóm không duyệt/duyệt và xác nhận bot thực sự vào nhóm hoặc request được duyệt. Dự phòng: chủ thêm bot thủ công.
- Kết bạn theo số: có lookup + request, nhưng phụ thuộc privacy và trạng thái lời mời; chỉ GO với đúng số được phép và xử lý rõ acceptance ngầm. Dự phòng: kết bạn thủ công + admin cấp UID.
- Gửi nhóm không tag: có API; cần receipt và quan sát client thực. Chưa xây scheduler gửi nhóm trong PoC.
- Gửi nhóm có tag: có metadata cho1/2/all; cần xác nhận UI và notification từng người, kiểm quyền bot cùng cài đặt notification. Không suy từ một receipt rằng mọi người đã được báo.
- Hẹn giờ gửi nhóm: **chưa triển khai/chưa PoC**, không thể GO chỉ vì sendMessage tồn tại. Cần quyết định sản phẩm và thiết kế quyền/scheduler riêng sau này.
- Session/reconnect: source SDK hỗ trợ retryOnClose:true, nhưng PoC đặtfalse theo yêu cầu không retry. Gateway C hiện tự backoff1/2/4/8/16/30s+jitter, tối đa8; ngừng khi3000/3003. Đây là kiểm tra source, chưa quan sát mạng thật lần này.

## Mẫu nhập bằng chứng sau mỗi lần chạy

- Thời điểm ISO do CLI xuất; tên lệnh; SDK2.4.0.
- Nhóm/nick dùng bí danh thử hoặc mã che, không ID/số/link đầy đủ.
- API response: chỉ summary shape/type/presence và ID che; scalar `responseType/emptyString` cho join/request/accept. Không dán raw object.
- HTTP/SDK/close code nếu có; lỗi là thông điệp cố định đã che, không raw stack/message/reason.
- human_observation yes/no/unknown; với mention-many ghi riêng cả hai người trong ghi chú quan sát, không tên/UID thật.
- Kết luận một trong4 mức; ràng buộc quyền/privacy/notification; nếu có warning/captcha/limit thì dừng toàn bộ PoC và báo lại.
