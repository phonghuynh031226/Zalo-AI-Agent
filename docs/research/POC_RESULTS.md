# PoC Zalo — kết quả và cổng go/no-go

Ngày chuẩn bị: 26/11/2026 (Asia/Bangkok). Nhánh `codex/poc-zalo` tách từ `codex/phase-4a`. Đây là code thăm dò, chưa tích hợp vào sản phẩm và không merge.

**ĐÃ CÓ MỘT PHẦN QUAN SÁT LIVE DO NGƯỜI DÙNG XÁC NHẬN**, cập nhật27/11/2026: listing và hiển thị tagngười đúng; tag-all có notification thật nhưng chữ giữ chỗ cũ chưa đúng, bản @All chờ thử lại. Các khả năng khác không tự chuyển sang đã xác minh. Trong phiên chuẩn bị, chỉ đọc SDK đã cài, chạy mock/offline checks và help CLI. Không đọc phiên/UID của người dùng hoặc gọi Zalo/Gemini thật. Không suy từ API tồn tại hay unit test pass thành HOẠT ĐỘNG. Kết quả C người dùng đã nghiệm thu không thay thế phép thử nhóm/kết bạn này.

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

Các hàng chưa có quan sát vẫn chưa kết luận; ba hàng mention dưới đây đã ghi riêng bằng chứng người dùng. Sau phép thử, chỉ chọn một trong HOẠT ĐỘNG / HOẠT ĐỘNG MỘT PHẦN / KHÔNG HOẠT ĐỘNG / KHÔNG TÌM THẤY API. Kèm giờ từ JSON và mã lỗi/quan sát của người vận hành; không dán UID/link/số/cookie thật.

| Bước / lệnh | Thao tác nghiệp vụ tối đa | Quan sát thật / kết luận hiện tại | Rủi ro cần dừng / dự phòng nếu không đạt |
|---|---|---|---|
| 1. `pnpm poc list-groups` | Tối đa3 read: danh sách ID, batch info<=50 nhóm, một batch profile<=50 UID của nhóm chọn | Bản sửa chưa chạy thật; chưa biết data thực có đủ tên/UID | Không crawl/phân trang; nhóm ngoài danh sách có thể hết budget trước profile, dùng manual list-members riêng |
| 1b. `pnpm poc list-members` | Enter chọn danh sách như trên tối đa3; ID/link ngoài danh sách tối đa2 read | Người dùng báo bản cũ incomplete_members dù nhóm có3 người; bản sửa chưa quan sát lại | Chỉ field counts/type và mask được ghi; format token chưa xác minh thì không đoán |
| 2. `pnpm poc join-group-link` | 1 read link + 1 join | Chưa chạy thật; chờ xác nhận membership/approval | Join bị chặn/duyệt/đã là member; chủ tự thêm bot vào nhóm thử |
| 3. `pnpm poc mention-one` | Tốiđa4read +1send, metadata cá nhân | HOẠT ĐỘNG MỘT PHẦN: người dùng xác nhận Zalo hiện đúng tên thật thay @ThanhVien1; không cần sửa payload cá nhân. Notification riêng của bước này chưa được báo tách biệt | Giữ nguyên cách tag; chỉ phần hiển thị trên nhóm thử đã được xác nhận |
| 4. `pnpm poc mention-many` | Tốiđa4read +1send,2mentions | HOẠT ĐỘNG MỘT PHẦN: người dùng xác nhận cả kiểu nhiều người hiện đúng tên thật; không sửa payload. Notification từng người chưa được báo tách biệt | Không suy từ tên hiển thị thành mọi nick đều nhận notification |
| 5. `pnpm poc mention-all` | Tốiđa4read +1send, uid=-1 | HOẠT ĐỘNG MỘT PHẦN: @TatCa được tô xanh và notification thật đã đến; hiển thị sai chữ ban đầu. Đã sửa @All, chờ thử lại | Bot không owner/admin của nhóm thử vẫn gửi được; permissionRequirementVerified=false, cần kiểm lại trong nhóm thực tế được phép |
| 6. `pnpm poc friend-lookup` | 1 lookup, số stdin | Chưa chạy thật; cần phép thử privacy bật/tắt riêng biệt do chủ chủ động chạy | Không tìm được không chứng minh không tồn tại; chủ tự kết bạn rồi Admin nhận UID theo CLI đã có |
| 7. `pnpm poc friend-request` | 1 lookup + tối đa1 request | Chưa chạy thật | Có thể thành acceptance nếu incoming đã tồn tại; nếu không phù hợp dùng kết bạn thủ công |
| 8. `pnpm poc friend-events` | 1 listener start; dừng sau request đến đầu tiên hoặc lỗi/5 phút | Chưa chạy thật | Không nhận event không đủ kết luận API hỏng; kiểm bạn đã gửi đúng nick, privacy và kết nối, không tự retry |
| 9. `pnpm poc friend-accept` | 1 accept | Chưa chạy thật | UID/lời mời không hợp lệ; chấp nhận bằng Zalo UI thủ công |
| 10. `pnpm poc send-result` | private/group riêng từng lần; tốiđa4read+1send, không còn modeboth | Chưa có bằng chứng live của đường gửi đã sửa | Receipt thiếu/timeout→unknown, không retry; muốn thử2đích phải chủ động chạy2lần |
| 11. `pnpm poc session-watch` | 1 login setup,1 listener; không polling/reconnect | Chưa chạy thật; chưa đo tuổi phiên | Timestamp đo thời gian quan sát socket, không chứng minh tuổi cookie; cần QR local nếu login_failed |
| 12. `pnpm poc network-watch` | 1 listener, người dùng ngắt mạng thủ công | Chưa chạy thật; không tạo retry trong PoC | Dừng lần mất mạng/lỗi đầu. Hành vi reconnect gateway hiện có chỉ có bằng chứng source, chưa có quan sát trong PoC |

**Cách tính trần:** mặc định hai thao tác nghiệp vụ qua OperationGate, ngoại lệ mới được duyệt: hai lệnh liệt kê tối đa3 và unfriend1, không phải hai gói HTTP toàn tiến trình. Zalo.login tự tải metadata phiên bản/resources + login/server info; đó là setup SDK bắt buộc, đã đọc source. Không QR/relogin fallback và không retry HTTP. Bất kỳ HTTP thất bại, redirect hoặc lời cảnh báo được phát hiện đều chốt dừng; SDK không được tiếp tục gọi mạng sau lỗi đã chốt. Delay1500–2500ms giữa hai thao tác, không delay để vượt hạn mức. Phân trang/batch lặp/driver chạy hàng loạt không được triển khai.

## Go/no-go hiện tại

**Chưa đủ bằng chứng để GO cho toàn bộ4b.** Các phần mention có quan sát cụ thể ở bảng; join/kết bạn/xóa bạn và các phần chưa thử vẫn giữ cổng bằng chứng. Không lấy unit test hoặc một nhóm thử làm bảo đảm chung.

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

## Cập nhật công cụ 27/11/2026

Người dùng báo quan sát thật: bản list-members cũ dừng incomplete_members dù nhóm thử có3 thành viên. Chưa có summary response thực, nên đây là bằng chứng thất bại của bước cũ, không chứng minh field cụ thể nào bị thiếu. Bản sửa bỏ phụ thuộc currentMems, nhận UID từ các field đã kiểm, lấy profile một batch, log field-presence/type/count đã che; gộp chọn nhóm + xem thành viên trong3 thao tác. **Bản sửa chưa chạy live lại**, chưa đổi kết luận các hàng thành HOẠT ĐỘNG.

Bổ sung `pnpm poc unfriend` dùng API removeFriend đã xác minh, stdinhidden/XOA/one action, readonly DB bảo vệ UIDowner/activebinding. Chưa quan sát thật; không mở cổng4b cho tính năng xóa bạn. Xem hướng dẫn và giới hạn mới trong POC_RUNBOOK. Các khả năng khác vẫn giữ trạng thái bằng chứng trước đây.

## Bổ sung quan sát và sửa đường gửi dùng chung — 27/11/2026

Người dùng xác nhận list-groups đã chạy đúng với nhóm thử3thànhviên, có tên quaAPIprofile; nhưng mention-one vẫn đihelpercũ và dừng incomplete_members. Đây là bằng chứng quan sát cho listing với nhóm đó, **không** chứng minh mention/notification đã hoạt động. Bản sửa mới dùng chungselectGroupAndMembers cho listing/mention/send-resultgroup, max4read+1send cho bướcgửi, preview+GUI và khôngmodeboth. Chưa chạy live lại các bướcgửi, chưa nâng trạng thái go/no-go4b dựa vào unit test. Xem POC_RUNBOOK cho UXmới (ID/link chỉ sau0).

## Quan sát thật người dùng và nhãn tag-all — 27/11/2026

Nguồn: người dùng xác nhận trực tiếp trong chat, không kèm thời điểm API/log raw. Không lưu UID/tên nhóm hoặc nick thật. Tagmột/người và nhiều người hiển thị đúng tên thật do Zalo thay chữ giữ chỗ; người dùng yêu cầu giữ nguyên. Tagcảnhóm bản cũ hiển thị @TatCa, tô xanh như mention và thông báo đã đến. Bot không phải owner/admin của nhóm thử vẫn gửi được. Đây là quan sát trong nhóm đó, không phải bằng chứng quyền/cài đặt của mọi nhóm. Giữ permissionRequirementVerified=false và cần thử lại ở nhóm thật được phép trước vận hành.

Đã sửa riêng label tag-all @TatCa→@All, len6→4, pos10 ở chuỗi PoC hiện tại. Preview.text đúng chuỗi gửi; annotatedText của tagngười thêm tên hồ sơ trong ngoặc cạnh @ThanhVien1/2, không chèn phần ngoặc vào payload. Bản@All **chưa gửi thật lại trong phiên sửa**; không ghi đã đạt hiển thị@All. SourceSDK không quy định@All là chuẩn bắt buộc, đây là giả thiết hiển thị cần kiểm lại theo yêu cầu. Các nhận định “chưa có live” ở các mục lịch sử trước cập nhật này không phủ nhận quan sát mới; chỉ bảng/đoạn cập nhật mới nhất có hiệu lực.


## Cập nhật phạm vi chat — 27/11/2026

Người dùng báo đã thử các thao tác bình thường và muốn điều khiển từ Zalo thay terminal. Sau đó chốt rõ: **không cần làm bot nhận sự kiện lời mời đến và tự chấp nhận; chỉ làm vào nhóm bằng link qua chat để thử thật**. Các mục friend-events/auto accept không còn là điều kiện phải thử hay tính năng phải triển khai trong lượt này.

Bản chat join được triển khai độc lập với CLI, dùng phiên server và xác nhận trong chat, không thêm listener. Hiện chỉ có test giả/source verification; **join qua chat chưa được người dùng xác nhận live**. Bảng PoC cũ ở trên giữ như lịch sử bằng chứng đã ghi, không dùng để tuyên bố bản chat join đã nghiệm thu. Cần người dùng gửi link nhóm thử từ Zalo, xem preview, đồng ý, rồi quan sát membership/approval như MANUAL_TEST. Không tự chuyển sang phần còn lại của4b.


## Yêu cầu thay hành vi chat v2 — 27/11/2026

Chủ yêu cầu link/số riêng thực hiện luôn và báo kết quả, nhóm có số cốđịnh, gửi/lịch theo số nhóm, mặc định@All, có tagtên thì chỉtagngười đãphângiải. Đã trảlời rõ “Nhắn và đặt lịch luôn; chỉ hỏi khi chưa rõ nhóm, người hoặc giờ”. Đây là thayđổi đượcchấp thuận so với preview/confirmv1, không xem consentCLI là ràngbuộc sảnphẩm. BằngchứngPoC cũ chỉ chứngminhAPI/nhãn trong trườnghợp đãthử; v2 mới kiểm tựđộng, cần chủ nghiệmthu từZalo. Friend-events/autoaccept/unfriend không nằmtrong triểnkhai này.
