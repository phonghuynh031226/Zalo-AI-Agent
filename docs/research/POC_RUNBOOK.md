# Runbook PoC Zalo — chỉ chạy thủ công, foreground

Nhánh `codex/poc-zalo`. Code thăm dò ở `apps/server/src/poc/`, không nối AI/tools; riêng unfriend đọc DB sản phẩm để nhận diện UID chủ/binding và yêu cầu xác nhận ngoại lệ PoC, không ghi/migrate. [Bảng kết quả](POC_RESULTS.md) hiện chưa có quan sát thật. Không chạy toàn bộ các lệnh bằng script, vòng lặp, tác vụ nền hay chế độ retry.

## Chuẩn bị một lần

1. Dùng tài khoản bot thử/clone của bạn, một nhóm thử nhỏ có2 nick phụ của bạn/những người đã đồng ý thử, không dùng nhóm vận hành. Để thử join thì bot chưa ở nhóm; để thử request thì hai nick chưa là bạn và không có incoming pending (trừ khi bạn chủ động muốn thử acceptance ngầm).
2. Đã có `.env` local và `DATA_DIR/sessions/session.json` của tài khoản bot. PoC chỉ dùng DATA_DIR, không cần GEMINI_API_KEY hay gọi Gemini. Không gửi env/cookie/UID/số/link vào chat/Git.
3. Nếu chưa có phiên, `pnpm start`, quét QR local bằng bot, đợi online, Ctrl+C và đợi dừng hoàn toàn. Không mở Zalo Web khác dùng cùng listener. Nếu server.lock còn thì PoC từ chối, kể cả stale lock. Chỉ xử lý stale lock thủ công sau khi kiểm chứng tiến trình đã dừng theo MANUAL_TEST; không tự xóa để chạy thử.
4. Chạy lần lượt các checks offline sau khi code sẵn sàng: `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm test`. `pnpm poc --help` chỉ hiện hướng dẫn, không login.
5. Chạy mỗi lệnh riêng tại root repo. CLI yêu cầu nhập `POC` để xác nhận tài khoản thử. Stdin được ẩn khi terminal hỗ trợ; prompt không echo giá trị. Chỉ nhập đích trong prompt, không truyền argv/env để tránh lịch sử lệnh. Không dùng transcript/tee/chụp terminal còn dữ liệu nhập ở công cụ khác. CLI không ghi file log hoặc file đích.
6. Lệnh gửi/join/accept yêu cầu nhập chính xác `GUI` trước side effect. KhácGUI thì hủy, không hỏi lại theo vòng lặp. Với private UID, dùng UID nick phụ đã biết hoặc công cụ admin discover-uid trước đó; không cấp quyền bằng PoC.

Mỗi bước mặc định nhiều nhất2 thao tác nghiệp vụ; riêng list-groups/list-members tối đa3 lượt đọc; mention-one/many/all và send-result tối đa4 lượt đọc cộng tối đa1 lần gửi tin; unfriend chỉ1 thao tác. Quyền đọc không đổi thành quyền gửi thêm. Có delay ngẫu nhiên1,5–2,5s giữa hai lần, không retry. Setup login SDK có nhiều HTTP metadata/login nội bộ; trần nghiệp vụ không bao gồm setup bắt buộc này. PoC chặn redirect kể cảHTTP200 cóLocation, HTTP403/429 và chốt lỗi đầu để không bị bước dò version nuốt mất. Điều này có thể khiến PoC fail closed ở setup, không đồng nghĩa tính năng không hỗ trợ. Không hardcode API version hoặc tìm cách đi qua challenge.

Bất kỳ lỗi/cảnh báo/limit/captcha/khóa/bất thường trên CLI **hoặc Zalo mobile**: dừng và báo lại, không chạy bước kế tiếp hoặc đổi nick/network để né. Timeout/receipt thiếu không chạy lại để “kiểm tra” vì tin có thể đã tới. API thành công không chứng minh notification; tự đối chiếu trên client nick phụ.

## 1. Chọn nhóm và tải thành viên — một hàm dùng chung

Cả `pnpm poc list-groups` và `pnpm poc list-members` hiện thẳng danh sách nhóm và hỏi số thứ tự. Không còn câu hỏi Enter/ID/link ở đầu list-members. `mention-one`, `mention-many`, `mention-all` và `send-result` modegroup dùng chính hàm selectGroupAndMembers này, không có đường riêng bắt buộc currentMems.

Hai lần đọc đầu: getAllGroups rồi batchgetGroupInfo cho tốiđa50nhóm. Chọn số thứ tự trong danh sách. Chỉ khi chọn **0** (nhóm không có trong danh sách), CLI mới hỏi ID/link qua stdinẩn, kể cả danh sách trống. ID1–32chữ số; link https://zalo.me/g/<mã> không query/hash/hostkhác. Định dạng nhóm hoặc số thứ tự sai được nhập lại tốiđa3lần cho prompt đó, không gọi lại API; lỗi HTTP/SDK vẫn dừng ngay.

Hàm chung gộp UID từ memberIds/currentMems/token đã xác minh và lấy tên qua đúng một getGroupMembersInfo nếu cần, tốiđa50UID, không phân trang. Mỗi dòng có số thứ tự/name/uidMasked; tên đã làm sạch tốiđa80codepoint, thiếu profile vẫn hiện UID với “không có tên”. Dữ liệu thiếu currentMems nhưng có UID vẫn dùng được. Nếu hoàn toàn không có UID nhận diện được thì giữ incomplete_members sau khi log field-summary; không đoán UID hoặc encoding memVerList chưa xác minh.

Lệnh liệt kê thuần giữ trần3read. Chọn0 sau khi đã dùng2read thì manualinfo làread3, có thể chỉ hiện UID/tên sẵn có kèm member_limit, không gọi profile4. **Lệnh gửi có4read riêng**, nên nhánh ngoài danh sách có thể làm getAllGroups + batchinfo + manualinfo + profile, rồi đúng một send sauGUI. Không chạy vòng lặp hoặc dùng một lần gửi thất bại để tự thử người/nhóm khác.

JSON group_member_fields chỉ hiện fieldpresent/type/count, member_uid_sources chỉ count, không dump object/dynamicUIDkeys. Tên có thể trùng và danh sách bị cắt; không coi sample là toànnhóm, không suy quyền từ tên. Không gửi raw response/link/UID thật vào chat hoặc Git.

## 2. Vào nhóm bằng link

```powershell
pnpm poc join-group-link
```

Nhập link nhóm thử, không dùng URL rút gọn hoặc host khác. CLI đọc thông tin nhóm/approval, chờGUI rồi gọi join một lần. Ghi responseType/emptyString và việc bot thực sự đã ở nhóm chưa. Nếu SDK code240: source gợi ý cần duyệt, kiểm UI nhóm bằng nick admin, chờ admin duyệt thủ công; **không gọi join lại**. Code178 có thể đã là thành viên, không coi đó là thử join mới thành công. Không tự accept group invitation hay thay quyền nhóm.

## 3–5. Mention thật — cùng picker/profile với list-groups

Chạy riêng `pnpm poc mention-one`, `pnpm poc mention-many` hoặc `pnpm poc mention-all`. Sau POC, chọn nhóm bằng số thứ tự; chỉ chọn0 mới nhập ID/link. CLI tải và hiện danh sách thành viên đã đánh số, có tên nếu API trả về và UIDche.

- mention-one: chọn chỉ số1người trong danh sách hiện tại.
- mention-many: chọn2chỉ số khác nhau. Một tin chứa2mentions, không hai tin riêng.
- mention-all: CLI vẫn hiện danh sách, metadata bot có phải creator/admin và permissionRequirementVerified=false; sau đó có lựa chọn **0 = Tất cả**. Nhập0 để chọn toànnhóm rồi vẫn phải xác nhậnGUI. Nhập sốkhác thì hủy, không tự chuyển sang tag người đó.

CLI hiện send_preview gồm group/name mục tiêu đã làm sạch, nội dung cố định thực tế sẽ gửi, tagAll và tên người được chọn. Các nhãn trong tin là @ThanhVien1/@ThanhVien2 hoặc @All, danh tính thực nằm trong metadata structuredmentions. Kiểm preview trước, gõ chính xác **GUI** để gửi một lần; ký tự khác hủy. Không có send trước preview/consent. Thông tin quyền chỉ là dữ liệu quan sát, source chưa chứng minh mọi vai trò đều tag-all được.

API đã đối chiếu lại ở **zca-js2.4.0**: sendMessage({msg,mentions:[{pos,uid,len}]},groupId,ThreadType.Group); sendMessage.d.ts khai Mention, sendMessage.js:121–140 chỉ xử lý mentions choGroup và chuyển uid=-1 thành type1. Vì vậy tag-all là nhánh có thật của API sendMessage, không phải đoán hàm mentionAll hay chỉ viết chữ@. Không có API riêng tên mentionAll được dùng. Nếu method đã xác minh thiếu ởruntime thì api_not_found/KHÔNG TÌM THẤY API, không fallback thành văn bản rồi báo đãtag.

Mỗi bước tốiđa4read **và**1send, không tổng ngân sách tựdo5lần; read thứ5 hoặc send thứ2 bị chặn độc lập. Các lần gọi cách nhau1,5–2,5s. APIerror/timeout/missingreceipt dừng, không retry, không tự gửi lại. Offset PoC dùng nhãnASCII để không giả định offsetemoji/Unicode đã nghiệmthu.

Sau receipt hợp lệ, tự kiểm UI và notification trên nick nhận rồi nhập co/khong/chua-ro. Với mention-many, chỉ nhậpco khi cảhai nhận; ghi rõA/B bằng bí danh trong bằng chứng. Ký tự@/receipt/preview không tự chứng minh notification. Có dấu hiệu hạn chế thì dừng toàn bộPoC, không tăng quyền hoặc đổi nick/network để né.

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

## 10. Kết quả gửi riêng và nhóm — một tin mỗi lần chạy

Chạy `pnpm poc send-result`, chọn `private` hoặc `group` qua stdin. **Đã bỏ modeboth** theo trần mới một send; nhậpboth bị từchối trước đọc/gửi, không tự chạy hai lệnh.

private: nhậpUID nickphụ qua stdinẩn, xem send_preview (targetUIDche + nội dung cố định), GUI để gửi đúngmột tin. group: dùng cùng picker/profile với list-groups/mention, chọn sốthứtự và chỉ chọn0 mới nhậpID/link. CLI hiện danh sách thànhviên nhưng tin thường không tựtag; preview rõ group/text/mentionCount0, GUI để gửi đúngmột tin.

Muốn kiểm cả riêng và nhóm: bạn chủ động chạy hai lần riêng khi an toàn, không script hoặc loop. Mỗi lần tốiđa4read+1send; private không cần đọc nhóm. Ghi summary responseType/idType/idMasked/idUsable/receiptStatuspresence và đối chiếu client. Không ghi rawobject/UID/link. Receipt server chỉ chứng minh phản hồi có ID hợp lệ, không device delivery/read. Thiếu receipt hoặc SDKerror/timeout giữunknown, không tự gửi lại.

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


## 9b. Xóa bạn tài khoản thử — unfriend

Chạy riêng `pnpm poc unfriend`, dùng saved session và cùng server.lock. Dừng pnpm start trước. Nhập POC để vào công cụ; UID đích vẫn nhập qua stdin ẩn, không đưa UID vào argv. Chỉ thử tài khoản của bạn hoặc được phép thử. Đúng một removeFriend(UID), không tra số/danh sách bạn để đoán đích, không retry/undo tự động. Không tự chạy thao tác thật khi kiểm thử code.

Trước xác nhận và ngay trước thao tác, PoC kiểm bot.db local ở chế độ readOnly. Không dùng Store, không migration/tạoDB, không thu hồi quyền chủ, không sửa binding hay bất kỳ dữ liệu DB nào. UID role owner (kể cả historical/blocked) hoặc có binding active trên bất kỳ bot account được nhận diện là được bảo vệ.

- UID không được bảo vệ: vẫn yêu cầu **XOA** như trước.
- UID được bảo vệ: hiện cảnh báo rõ **sau khi xóa bạn, bot sẽ không còn nhắn riêng được cho tài khoản này; bạn phải kết bạn lại**. Phải gõ đúng nguyên văn **XOA CHU** để tiếp tục. XOA, GUI, chữ thường, thừa khoảng trắng hoặc chữ khác đều hủy; không hỏi lại hay retry.
- Nếu UID mới được bảo vệ sau lần kiểm đầu và sau XOA, PoC hiện cảnh báo và yêu cầu thêm đúng XOA CHU trước API xóa. Xác nhận chỉ có hiệu lực cho UID này trong lần chạy hiện tại, không được lưu thành cờ/env/DB hay quyền dùng lại.

Nếu DB chưa tồn tại, CLI vẫn báo owner_db_unavailable và không tạoDB; khi chưa xác định được chủ, chỉ dùng nick phụ biết chắc. Nếu DB tồn tại nhưng hỏng/không đọc được/schema không dùng được hoặc là symlink, fail closed owner_check_failed, không được vượt qua bằng XOA CHU. Không sửa/xóa cờ owner/binding trong DB để ép PoC chạy.

**Ngoại lệ chỉ nằm trong đường code PoC. Quy tắc “sản phẩm không xóa bạn chủ nhà hàng” là đề xuất chưa chốt và sẽ bàn lại.** Thay đổi này không quyết định quy tắc sản phẩm, không mở công cụ xóa bạn cho AI/sản phẩm và không triển khai Phase khác.

Kết quả SDK có thể là chuỗi rỗng; kiểm client hai nick rồi trả lời co/khong/chua-ro, không suy API returned thành đã xóa chắc chắn. Khi có hạn chế/captcha/khóa, dừng toàn bộ. Timeout có thể đã xóa ở server: kiểm UI, không gửi lại. PoC không ghi UID đầy đủ/exception thô và không tự kết bạn lại. Sau khi thử UID chủ, bạn tự kết bạn lại rồi kiểm khả năng nhắn riêng; quyền chủ/binding trong DB vẫn giữ nguyên. Chưa có quan sát live mới cho ngoại lệ này.

## Trạng thái bản sửa đường gửi dùng chung — 27/11/2026

Người dùng đã xác nhận list-groups bản trước hiển thị đúng3thànhviên vàtên; mention-one vẫn lỗi incomplete_members dohelpercũ. Bản sửa này xóa getTrialGroup/groupRows cũ, dùng chung chọnnhóm/tảiprofile cho mọi bước cầnthànhviên; chưa chạy live lại các bước gửi. Test/mock pass không thay quan sát mention/notification thật. Không triển khai4b hoặc merge từ yêu cầu sửaPoC này.

## Đối chiếu chữ hiển thị mention và preview — 27/11/2026

Người dùng đã quan sát tag một/nhiều người hiện đúng tên thật trên Zalo; không đổi hai payload này. send_preview.text là nguyên chuỗi gửi (@ThanhVien1/2). send_preview.annotatedText thêm chú giải như @ThanhVien1 (Tên hồ sơ) ngay cạnh để dễ đối chiếu; ngoặc/tên chú giải KHÔNG gửi lên Zalo, không làm thay pos/len. Tên lấy từ profile đã làm sạch và có thể khác tên cuối cùng/biệt danh trên client.

Tag-all hiện dùng đúng label@All, uid=-1, pos/len tính theo chuỗi này (prefixPoC hiện tại pos10,len4). Previewtext vàannotatedText đều chứa@All nguyên vẹn, không còn@TatCa trong payload mới. SourceSDK không xác nhận@All là nhãn chuẩn bắtbuộc; cần thử lại một lần thủ công sau khi đọcpreview vàGUI. Không tự gửi lại nếuSDKerror/unknown.

Bằng chứng cũ của người dùng: @TatCa tô xanh và notification đã đến dù bot không owner/admin của nhóm thử. Giữ permissionRequirementVerified=false: quyền/cài đặt có thể khác giữa nhóm. Kiểm lại UI@All vànotification ở nhóm thực tế được phép trước khi dùng, không suy thành mọi nhóm đều cho tag-all. NếuUI vẫn khác, ghi quan sát mới đã che; không thử tự động nhiều nhãn hoặc sửa quyền để né hạn chế.


## Chẩn đoán lỗi PoC theo stage — 27/11/2026

Mọi lỗi qua poc_stopped có stage và sdkClass. Các stage cố định: cli (argv/cấu hình/xác nhận ban đầu), preflight (khóa/kiểm phiên), load_session, create_client, login, login_http, load_group, load_members, lookup, send_friend_request, accept_friend_request, unfriend, join_group, send_message, observe và cleanup. Stage của lỗi đầu được giữ qua lớp bọc; lỗi dọn dẹp được xuất riêng cleanup_failed, không thay thế lỗi nghiệp vụ đầu tiên. listener_error cũng có stage=observe.

Nếu có khung stack an toàn: stackAvailable=true, stackFunction, stackFile và stackLine; file là tương đối, tên hàm ngoài allowlist/source nhận (unavailable). Không có khung phù hợp: stackAvailable=false. Không in raw message/stack, URL, số điện thoại, UID, cookie, key, hostname hoặc đường dẫn đầy đủ của tài khoản Windows. httpStatus/sdkCode chỉ là số hợp lệ; transportCode nếu có thuộc enum lỗi mạng cho phép. sdkClass=TypeError một mình chưa chứng minh lỗi mạng.

Với friend-request lỗi ngay sau login_started:

- create_client: chưa gọi SDK login; kiểm khung trong phần khởi tạo client.
- login_http: lỗi ở guard HTTP khi SDK login; xem transportCode/httpStatus và frame đã lọc. Guard vẫn chốt lỗi đầu, không retry.
- login: SDK login lỗi ngoài guard HTTP, ví dụ dữ liệu/cookie/context/factory; xem frame tương đối. Không tự suy cookie hết hạn chỉ vì TypeError.
- lookup/send_friend_request chỉ xảy ra sau login_restored. Nếu API gửi thiếu, code api_not_found, chưa hỏi số; đó là lỗi sau login, khác hiện tượng được báo.

Đã xác minh chữ ký sendFriendRequest(message, UID) và PoC đang dùng đúng. Chưa đủ bằng chứng kết luận nguyên nhân lỗi live cũ vì log đó mất frame. Để lấy bằng chứng mới, dừng server rồi **chủ động chạy riêng một lần** pnpm poc friend-request trên tài khoản thử, nhập POC. Nếu lỗi trước phone prompt, gửi dòng JSON poc_stopped mới đã lọc để đối chiếu stage/frame; không gửi exception thô hoặc dữ liệu phiên. Nếu chạy tới hỏi số, có thể Ctrl+C để dừng mà không tra số/gửi lời mời. Nếu đã gửi hoặc kết quả unknown, kiểm Zalo thủ công và không chạy lại để gửi lần nữa. Không xóa session/lock hoặc đăng nhập QR lại chỉ dựa vào TypeError.
