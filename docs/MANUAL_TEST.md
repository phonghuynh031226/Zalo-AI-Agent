# Kiểm thử local Zalo/Gemini — chỉ giai đoạn C

Ứng dụng đã có code/test; **nghiệm thu tài khoản thật chưa thực hiện**. Người dùng chọn tự cấu hình local theo README. Không gửi API key/cookie/UID thật vào chat hoặc Git.

## 1. Chuẩn bị

1. Dùng Node 24 LTS; máy thực thi test dùng `24.11.1`. Trước vận hành thật nên cập nhật bản vá còn hỗ trợ trong nhánh 24 từ [Node.js](https://nodejs.org/en/download). `node:sqlite` trên bản test còn phát ExperimentalWarning; không phải test lỗi.
2. Tại root repo: `pnpm install --frozen-lockfile --ignore-scripts`, rồi `pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm test`. Không chạy ZIP tham khảo.
3. Sao chép `.env.example` thành `.env` local; điền `GEMINI_API_KEY`, `GEMINI_MODEL` trong trình soạn thảo local. Chọn model còn hỗ trợ text/function calling và kiểm quota tại AI Studio. Không dùng một model từ README mẫu theo phỏng đoán. Xem [SDK verified](GEMINI_SDK_VERIFIED.md).
4. `DATA_DIR=data` mặc định, đường dẫn tương đối tính từ root repo ngay cả khi pnpm chạy ở apps/server. Không để trống, không trỏ vào repo root/ổ đĩa/root thư mục dùng chung. Thư mục được tạo với quyền riêng: Windows chỉ account chạy app, SYSTEM và Administrators; POSIX 0700/0600. Nếu không đặt/kiểm ACL được, app dừng. Không chạy bằng tài khoản hệ điều hành dùng chung với người không được phép đọc phiên bot.
5. Giữ một tài khoản Zalo riêng cho bot, không dùng cookie/IMEI trong ZIP. Không mở Zalo Web khác cùng phiên trong lúc test. Delay nội bộ không bảo đảm tài khoản không bị giới hạn.

Trong môi trường Codex khảo sát, thư mục smoke trên ổ D bị Windows từ chối WRITE_DAC, còn thư mục tạm C do tiến trình sở hữu qua test ACL/CLI thật. Nếu gặp lỗi quyền tương tự, đặt `DATA_DIR` thành đường dẫn đầy đủ tới **một thư mục riêng do tài khoản chạy app sở hữu**, chẳng hạn dưới LocalAppData; không dùng trực tiếp cả thư mục LocalAppData. `.env` không tự nội suy `$env:LOCALAPPDATA`/`%LOCALAPPDATA%`: điền đường dẫn đã mở rộng trong editor local. Không tắt kiểm tra ACL để chạy tiếp.

## 2. Cấp quyền chủ qua CLI

CLI không cần Gemini key để thêm/khóa/purge. Mỗi customer chỉ một chủ active trên mọi bot account; nhiều binding được giữ cho lịch sử và mở rộng sau này. Không tự chuyển UID đã thuộc khách khác.

Trong PowerShell, nhập UID qua stdin để giá trị không nằm trong câu lệnh/history:

```powershell
Read-Host 'UID chủ nhà hàng' | pnpm admin add-owner --customer restaurant-a --name 'Nhà hàng A' --uid-stdin
```

UID phải là UID của chủ đã biết từ nguồn quản trị tin cậy, hoặc lấy bằng công cụ tạm thời dưới đây. MVP không có tra số điện thoại, onboarding, tự thêm bạn hay tự cấp quyền. Không điền UID nhân viên vào binding owner. Nếu đổi chủ: khóa UID cũ rồi thêm UID mới; không tự mở lại một customer đã bị block. `add-owner` có thể mở lại UID đã block của customer vẫn active khi quản trị viên gọi rõ ràng.

### Lấy UID bằng `discover-uid`

1. Nếu chưa có `DATA_DIR/sessions/session.json`, chạy `pnpm start`, quét QR bằng tài khoản **bot**, đợi online rồi dừng server bằng Ctrl+C. Discovery không tự đăng nhập QR.
2. Giữ cùng cấu hình `DATA_DIR` đã lưu phiên trong `.env`. Đảm bảo `pnpm start` đã dừng hoàn toàn, không mở Zalo Web/listener khác cùng tài khoản.
3. Chạy tại root repo:

```powershell
pnpm admin discover-uid
```

4. Dùng tài khoản **chủ nhà hàng** nhắn riêng cho bot một tin bất kỳ. Lệnh bỏ qua nhóm và tin do bot tự gửi; nhận tin riêng hợp lệ đầu tiên (kể cả non-text), in **một dòng UID người gửi** ra terminal rồi dừng listener và thoát. Chỉ cho người cần lấy UID nhắn trong thời gian này: lệnh không xác thực người gửi là chủ, người vận hành phải tự đối chiếu.
5. Chép UID vào bước `Read-Host ... add-owner --uid-stdin` ở trên. Discovery **không cấp quyền**. Sau khi discovery thoát mới chạy lại `pnpm start`.

Mặc định hết hạn sau **3 phút**, gồm thời gian khôi phục phiên. Hết hạn, Ctrl+C, lỗi login/listener hoặc ngắt kết nối đều dừng, không tự reconnect; lỗi login hướng dẫn chạy `pnpm start` để kiểm tra/đăng nhập lại. Nếu có `server.lock` thì từ chối, kể cả stale lock; không tự xóa khóa. Trong khi discovery chạy, nó giữ chính khóa này (chỉ chứa PID/nonce, không UID) để `pnpm start` hoặc một discovery khác cũng bị chặn. Khóa của discovery được gỡ khi kết thúc bình thường/lỗi/timeout/Ctrl+C; kill cứng cần kiểm PID và xử lý lock thủ công như mục 3.

UID chỉ được in theo yêu cầu ở terminal: lệnh không mở DB, không lưu UID hoặc cập nhật phiên, không dùng logger file, không gọi Gemini, không trả lời tin và không thay allowlist. Không redirect/pipeline đầu ra discovery vào file/log hoặc đăng UID lên chat/Git. CLI không cần `GEMINI_API_KEY`/`GEMINI_MODEL` cho discovery. API dùng đúng mục 1, 2, 3, 5 của [ZALO_API_VERIFIED.md](research/ZALO_API_VERIFIED.md); không tra số điện thoại hay dùng API chưa xác minh.

## 3. QR, health và khôi phục

```powershell
pnpm start
```

`pnpm start` chạy build đã tạo; `.env` thiếu thì Node báo lỗi và không kết nối. `pnpm dev` dùng TypeScript local khi cần sửa code. Bot in **đường dẫn ảnh QR local**, không in token/QR base64. Mở `data/sessions/qr.png`, quét bằng Zalo mobile của **tài khoản bot**, xác nhận trên điện thoại. Sau login thành công file QR bị xóa và `session.json` được ghi atomic trong thư mục riêng. Từ chối QR phải kết thúc login; không để treo.

```powershell
Invoke-RestMethod http://127.0.0.1:3000/health
```

Mong đợi `status=ok, zalo=online`; trạng thái chưa online trả HTTP 503. Không có dashboard/admin endpoint. Dừng Ctrl+C rồi chạy lại: cookie/IMEI/userAgent được khôi phục, history/note còn; không cần QR nếu phiên hợp lệ. Nếu bị duplicate/kick: trạng thái conflict, không tự tranh phiên hoặc gửi thêm; dừng và kiểm tra local.

`server.lock` ngăn hai tiến trình dùng chung data. Nếu tiến trình bị kill cứng, khóa được giữ **fail closed**. Kiểm tra PID trong file local, xác minh tiến trình đã dừng hoàn toàn rồi mới xóa **đúng file `data/server.lock`** thủ công. Không tự xóa lock đang có hoặc chạy hai server để “thử lại”. Nếu DATA_DIR khác, dùng đúng thư mục đã cấu hình.

## 4. Bảng nghiệm thu thật

Tự đánh dấu kết quả quan sát, không đánh dấu chỉ vì unit test pass:

| Tình huống | Mong đợi |
|---|---|
| Chủ A nhắn private “Tôi quản lý nhà hàng chay”, sau đó hỏi “Nhà hàng của tôi thuộc loại nào?” | Trả lời Việt, có ngữ cảnh trong cửa sổ N tin |
| UID không allowlist nhắn “chào” | Im lặng, không có `ai_usage` mới hoặc side effect |
| Chủ A nhắn cùng nội dung trong nhóm có bot | Im lặng, không đưa nhóm vào context |
| Khóa UID hoặc block customer rồi nhắn private | Im lặng, Gemini/tool không được gọi |
| `Lưu ghi chú: Ngày mai nhập 20 kg gạo` | Backend báo đã lưu và mã note; không có provider request cho lệnh này |
| `Xem ghi chú của tôi` | Backend hiện danh sách, không gọi Gemini; không đưa danh sách vào history AI |
| `/ghi-chu <mã>` | Backend hiện toàn nội dung note của chính customer |
| `/xoa-ghi-chu <mã>` | Xóa note của chủ; mã thuộc khách khác không tồn tại đối với chủ |
| `Lưu ghi chú: mật khẩu ...`, OTP, thẻ, giấy tờ | Cảnh báo local và từ chối, không gửi Google hoặc lưu note |
| Customer B được cấp UID khác, nhắn/xem note | Không thấy history/note của A |
| Chủ hỏi “Bây giờ là mấy giờ?” | Model có thể đề xuất get_current_time; backend trả giờ Asia/Ho_Chi_Minh |
| Gemini quota hoặc cấu hình model sai có kiểm soát | Thông báo dự phòng Việt, không crash, không retry vô hạn |
| Mất mạng tạm thời rồi phục hồi | Listener nối lại có backoff; lỗi gửi chưa rõ không tự resend |
| Khởi động lại | Session/history/note giữ nguyên theo chính sách; sending dở → unknown và có log mã |
| Vượt USER_RPM/USER_DAILY_LIMIT | Không gọi thêm provider, thông báo hạn mức |

Không cố tình làm hết quota hay gửi hàng loạt để test. Dùng mock cho 429/timeout/unknown nếu chưa có cách mô phỏng dịch vụ an toàn. Send timeout có thể nghĩa tin đã tới; chấp nhận thiếu reply, không tự gửi bù. Bot không cam kết exactly-once giữa SQLite và Zalo.

## 5. Thu hồi và xóa dữ liệu

```powershell
Read-Host 'UID cần khóa' | pnpm admin block-user --uid-stdin
pnpm admin block-customer --customer restaurant-a
pnpm admin delete-note --customer restaurant-a --note '<mã-ghi-chú>'
pnpm admin purge-customer --customer restaurant-a --confirm restaurant-a
```

Purge là lệnh xóa thật khi chính người vận hành gọi với mã xác nhận: transaction thu hồi và xóa notes, usage, messages, bindings, customer; khách B không đổi. Không chạy ví dụ purge với dữ liệu cần giữ. Không yêu cầu key/UID trong chat để làm việc này.

Nội dung context chỉ giữ N message hoàn tất gần nhất theo cặp user/reply và tối đa 30 ngày; dọn khi khởi động và khi có lượt được phép, không có scheduler. DB nhàn rỗi/tắt lâu không tự chạy: lúc khởi động lại nội dung hết hạn được dọn trước xử lý. Lượt lỗi/unknown/revoked giữ metadata chống trùng nhưng xóa body; note có thể tồn tại lâu hơn parent message. Usage metrics 90 ngày; metadata dedup giữ đến purge để tránh replay sau restart. File DB/WAL/SHM và backup chứa dữ liệu local: purge xóa logic trong DB, không phải cam kết xóa an toàn mọi bản sao/ổ đĩa; backup do người vận hành quản lý riêng.

## 6. Ghi nhận kết quả

Chỉ ghi lệnh, ngày giờ, mã trạng thái, số test hoặc tình huống pass/fail vào `docs/PROGRESS.md`; không đưa screenshot QR còn hiệu lực, token, cookie, phone, UID thật, nội dung note/hội thoại hoặc `.env` lên Git. Khi đã chạy thật, cập nhật riêng bằng chứng nghiệm thu; hiện các ô ở trên **chưa được xác nhận**.

## PoC nhóm/kết bạn/phiên — ngoài luồng sản phẩm C

Các lệnh độc lập trên nhánh `codex/poc-zalo` được mô tả trong [POC_RUNBOOK](research/POC_RUNBOOK.md), bằng chứng và cổng go/no-go trong [POC_RESULTS](research/POC_RESULTS.md). Chỉ chạy từng lệnh thủ công trên tài khoản bot thử sau khi dừng `pnpm start`; không dùng chung listener hoặc tự retry. Chưa có kết quả chạy thật cho các bước PoC này. Đợt4a vẫn ở bước thiết kế, chưa được triển khai từ yêu cầu PoC.

## Đợt 4a — nghiệm thu local ba chức năng riêng cho chủ

Bản4a dùng migrationV3 (jobs/job_notes/startup_cooldowns, notes.reported_at). Chưa chạy bot/DB thật trong phiên triển khai. Dừng bot trước nâng cấp, sao lưu **bot.db và trạng thái WAL tương ứng khi tiến trình đã đóng hoàn toàn** vào nơi riêng tư do bạn quản lý; không upload/commit backup. Không chạy bảnC/schemaV2 cũ trên DB đã lênV3, không hạ schema tự động. Giữ cùng DATA_DIR/BOT_ACCOUNT_KEY và chạy lại typecheck/lint/build/test trước `pnpm start`. .env thật không tự được ghi đè; thêm các biến trong .env.example nếu muốn đổi mặc định.

### Nhắc một lần

1. Chủ active nhắn riêng `Nhắc tôi uống nước sau 2 phút`. Chỉ chấp nhận thành công khi backend trả nội dung, thời điểm Việt Nam và UUID. Mốc độ lệch tính từ lúc nhận tin; nếu lượt chậm tới mức giờ hẹn đã qua, bot phải yêu cầu chọn lại. Không có tool→model tiếp lần2.
2. Nhắn `/lich`: thấy tối đa5 lịch gần nhất còn chờ và số còn lại, không có request Gemini mới. `/huy-lich <UUID>` đúng chủ hủy scheduled; `/huy-lich nope` hướng dẫn local. Dùng nick chủB để xem/hủy UUID củaA: không thấy dữ liệu, cùng thông báo không tìm thấy. Sending đã vào bước gửi không thể hủy.
3. Thử `Nhắc tôi gọi bếp 7h`: hỏi lại, không lưu. Trả lời `sáng mai` nếu câu trước đã có7h; trường hợp hỏi tiếp nhiều câu hãy ghi đủ `ngày mai 07:00`. Giờ24h có dấu hai chấm được coi rõ buổi; `7h` thiếu sáng/tối vẫn mơ hồ. Thử thiếu ngày, nhiều lựa chọn, thời điểm quá khứ, >365ngày hoặc nội dung nhạy cảm: không được có confirmation thành công.
4. Dùng câu rõ `Nhắc tôi không chuyển tiền sau 5 phút`: confirmation phải giữ nguyên phủ định, không được rút thành `chuyển tiền`. Nếu model đổi nội dung/giờ khác bằng chứng thì bot hỏi lại.
5. Chờ tới giờ, nhận đúng một tin nhắc qua private. Restart trước giờ: lịch scheduled còn. Kiểm missed bằng mock hoặc dừng bot >15phút sau giờ rồi chạy lại: một tin ngắn báo lỡ kèm mã, không gửi nội dung nhắc đã lỡ. Không chỉnh đồng hồ hệ thống đang chạy phiên Zalo để ép test.
6. Khóa user/customer trước giờ bằng CLI hiện có rồi kiểm không gửi, log job cancelled. Kill cứng sau sending chỉ thử trên môi trường riêng nếu cần: lần sau sending→unknown, không gửi lại. Không tự xóa server.lock khi chưa xác minh tiến trình cũ đã dừng. Ưu tiên mock cho timeout/không receipt để tránh tin thử trùng.

Bộ kiểm thời gian bảo thủ hỗ trợ độ lệch nguyên phút/giờ (`sau 2 phút`, `20 phút nữa`), ngày hôm nay/ngày mai + giờ rõ, ngày YYYY-MM-DD + giờ, hoặc ISO8601 có offset. Câu phức hợp/không rõ (`1 giờ rưỡi`, nhiều mốc, sửa ý giữa câu) cần nói lại bằng dạng đơn giản; không hứa hiểu mọi cách nói tiếng Việt. Không có pending table; lịch sử chỉ giữ số tin hiện có. Phần thời gian của câu cũ không được tự neo sang ngày mới khi clarification; nói lại ngày/buổi ở câu trả lời. Chat trước AI che phone/email theo policyC; confirmation hiện đúng nội dung đã lưu (có thể đã che), không hứa lưu số gốc từ prompt AI.

### Báo ghi chú buổi sáng

1. Lưu vài ghi chú bằng lệnh local hiện có trước giờ báo. Để thử nhanh, chọn NOTES_REPORT_TIME là một giờ sắp tới theo Việt Nam và NOTES_CATCHUP_UNTIL muộn hơn trong cùng ngày trong .env local; restart bot để nạp env. Không sửa reported_at hoặc DB thật bằng SQL để ép trạng thái.
2. Tới giờ, nhận một tin backend gồm note/mã, không có Gemini request cho digest. Không có note chưa báo thì không gửi. Note tạo sau mốc báo hôm nay phải chờ lượt ngày sau; note cũ được gộp khi chưa reported_at.
3. Nếu nhiều note vượt trần3000codepoint, tin báo số còn lại; chỉ note thực sự xuất hiện được marked reported_at sau receipt confirmed. Phần chưa xuất hiện để hôm sau. Xóa note trước khi gửi thì không được phát lại nội dung đã xóa.
4. Dừng bot trước giờ, chạy lại trong cửa sổ bù (mặc định07:00–12:00): nhận tối đa một digest/customer/ngày. Restart lần nữa không gửi trùng. Khởi động sau12:00: không gửi lượt đó, note chưa báo giữ cho hôm sau.
5. Lỗi/unknown dùng gateway giả trong test: known rejection mới retry theo job policy; confirmed mới đánh reported_at. Unknown không tự báo lại chính các note đó vào hôm sau dù reported_at vẫnNULL. Chủ vẫn xem/xóa note qua lệnh local; không có lệnh requeue tự động để chữa unknown.

### Thông báo khởi động

1. STARTUP_NOTICE_ENABLED=true, cooldown mặc định30phút. Chạy `pnpm start`, đợi listener connected thực: chủ active nhận “Trợ lý đã hoạt động lúc HH:mm (giờ Việt Nam)”. Chưa connected thì không báo; tin này không gọi Gemini.
2. Dừng hoàn toàn rồi restart trong30phút: không nhận thêm boot notice. Cooldown nằm SQLite, không chỉRAM, kể cả lần trước unknown. Qua30phút, tiến trình khởi động mới được phép thông báo lại. Mất mạng/reconnect trong cùng tiến trình không tạo notice mới.
3. STARTUP_NOTICE_ENABLED=false rồi restart: không boot notice. Biến chỉ tắt thông báo này, scheduler reminder/digest vẫn hoạt động.

### Cấu hình, trạng thái và giới hạn vận hành

- SCHEDULER_POLL_MS=15000; JOB_LEASE_MS=120000 (phải lớn hơn SEND_TIMEOUT_MS, heartbeat gia hạn khi chờ hàng gửi); REMINDER_GRACE_MINUTES=15; REMINDER_MAX_PENDING=100.
- JOB_MAX_ATTEMPTS=3, JOB_RETRY_DELAY_MS=60000 chỉ cho từ chối chắc chắn trước gọiSDK. Đủ3 lần trong cửa sổ →failed; quá cửa sổ →missed. Kết quả SDK lỗi/timeout/missing_receipt →unknown, không tự retry. Receipt server không chứng minh thiết bị nhận/đọc.
- NOTES_REPORT_TIME=07:00, NOTES_CATCHUP_UNTIL=12:00; cấu hình HH:mm, cửa sổ phải kết thúc sau giờ báo trong ngày, Asia/Ho_Chi_Minh.
- STARTUP_NOTICE_COOLDOWN_MINUTES=30; STARTUP_NOTICE_ENABLED chỉ nhậntrue/false.
- Mọi gửi nhắc/digest/boot/chat dùng cùng pacing/rate gateway; chỉ private owner binding còn active ngay trước send. Không đảm bảo gửi đúng từng giây hay exactly-once. Offline lâu/queue dài có thể làm missed; không tăng send rate để né hạn mức Zalo.
- Log chỉ jobId/status/code/runAt/attempts và ID nội bộ; không nội dung/UID/key. Metadata job giữ để idempotency; nội dung terminal được dọn sau30ngày khi app dọn dữ liệu. Notes giữ tới khi chủ xóa. Purge customer xóa cả jobs/link note/cooldown; không tự xóa backup của người vận hành.
- Thử riêng trên tài khoản bot và các chủ thử đã cấp quyền, không dùng nhóm hoặc người thứ ba. Bộ PoC cũ vẫn độc lập; không cần chạy `pnpm poc` để dùng4a.


## Vào nhóm bằng link qua chat riêng — 27/11/2026

Chỉ thử nhóm bạn sở hữu/được phép và tài khoản bot đã có phiên. Server phải chạy bản build mới trên codex/phase-4b; không chạy PoC cùng lúc, không cần terminal cho từng phép thử. Agent chỉ kiểm bằng API giả; nghiệm thu live dưới đây do người dùng thực hiện, không coi test pass là đã join thật.

1. Từ Zalo điện thoại của chủ active, nhắn riêng bot một link nhóm thử https://zalo.me/g/<mã> (có thể kèm “Vào nhóm này”). Bot phải hiện tên, số thành viên nếu có và hỏi xác nhận; kiểm danh sách nhóm xác nhận bot chưa tự tham gia trước khi bạn đồng ý.
2. Nhắn **đồng ý** (hoặc ok/gửi). Kiểm trên client Zalo rằng bot đã vào. Bot chỉ báo “Đã vào” khi một lượt đọc group info tìm thấy UID bot, nếu thiếu dữ liệu phải báo chưa xác minh; bạn quan sát thực tế là bằng chứng cuối. Không tự gửi lại để lấy kết quả.
3. Nhóm bật duyệt: xem bot có báo nhóm cần duyệt ở preview không. Sau xác nhận, quản trị kiểm yêu cầu trên Zalo và duyệt thủ công nếu có. SDK240 chỉ là tín hiệu cần duyệt, không đủ khẳng định đã tạo request; bot không polling/theo dõi sự kiện được duyệt trong bản này.
4. Với nhóm thử khác, gửi link rồi **hủy** hoặc **không**: không được gọi join. Gửi link khác khi đang pending: bot yêu cầu xử lý yêu cầu cũ, không đổi nội dung preview âm thầm.
5. Gửi link, đợi quá 5 phút rồi đồng ý: báo hết hạn, không join. Gửi lại ok nhiều lần/tin trùng: không join lại. Restart giữa một action sending được phục hồi thành unknown, không replay; trường hợp crash/timeouts kiểm bằng test giả, không cố tạo lỗi tài khoản thật.
6. Người chưa cấp quyền, tin nhóm, tin self, chủ khác xác nhận yêu cầu của bạn hoặc chủ đã bị khóa: không được dùng action đó. Nhóm/link có query/hash, nhiều link, tên miền giả phải từ chối local; số/link không lọt vào request AI/history hay log. Hostname URL mã hóa cũng phải qua parser local.
7. Khi gặp timeout/thiếu bằng chứng membership: kiểm Zalo thủ công. Kết quả sending/unknown của cùng bot account/nhóm chặn xác nhận lại từ cả chủ khác; nhóm khác vẫn dùng được sau unknown. Không retry tự động, không tạo loop thử.
8. Hạn mức và breaker dùng test giả. Muốn đổi hạn mức: GROUP_JOIN_CONFIRM_SECONDS=300, GROUP_JOINS_PER_DAY=3, GROUP_JOINS_SYSTEM_PER_DAY=10 mặc định. Nếu thật bị captcha/hạn chế thì dừng, Admin kiểm tra rồi mở breaker local bằng lệnh reset-group-join-breaker có xác nhận; không đổi tài khoản/API/version để né hạn chế.

Không triển khai friend events/auto accept theo yêu cầu mới; gửi nhóm/tag/lịch nhóm/kết bạn/xóa bạn qua chat cũng không nằm trong lượt join này. Các chức năng PoC riêng giữ nguyên. Không ghi UID/link/tên nhóm thật vào tài liệu kết quả; chỉ ghi thời điểm, bước, status đã che và quan sát giao diện.


## Luồng v2 tự thực hiện — thay luồng xác nhận join phía trên

Người dùng chốt: gửi link/số là làm ngay; nhắn/đặt lịch nhóm cũng làm luôn khi đủ dữ liệu, chỉ hỏi khi nhóm/người/giờ chưa rõ. Bot phải chạy bản v2 trên nhánh codex/phase-4b. Không dùng pnpm poc và không nhập ok để kích hoạt lại hành động cũ.

1. Gửi riêng link nhóm thử được phép: không hỏi xác nhận, chỉ một join nếu chưa là thành viên. Khi có bằng chứng membership phải báo Nhóm1/tên. Link lặp giữ số, không tạo nhóm2. Với nhóm cần duyệt: sau admin duyệt, gửi lại link chỉ đọc membership và cấp số, không gửi join lần nữa.
2. Gửi link nhóm khác: nhận Nhóm2/tên. /nhom xem danh sách; số không đổi sau restart. Chủ khác không được dùng nhóm của bạn.
3. Gửi riêng số nick phụ bạn sở hữu: có tra cứu và một lời mời, báo tên/số che. Nhận/chấp nhận thật kiểm từ client hai nick; requested không có nghĩa là đã thành bạn. Không thử người lạ/hàng loạt. Số không tìm được trả lời trung tính, unknown không gửi lại. Không có friend-events/autoaccept listener.
4. Nhắn “Nhắn ngay nhóm 1: chuẩn bị nguyên liệu sớm”: kiểm có tag @All thật. Nhắn “Nhắn ngay nhóm 1 tag Hùng: 9h lau sàn”: kiểm đúng UID và chỉ tag người, gửi ngay;9h giữ trong nội dung. Không cần ok.
5. Nhắn “8h ngày mai nhắn vô nhóm 1 chuẩn bị nguyên liệu sớm”: chỉ tạo lịch, không gửi ngay; kiểm bot báo ngày/giờ đúng Asia/Ho_Chi_Minh. /lich thấy mã; /huy-lich <mã> hủy trước giờ. Thử một lịch ngắn có giờ/ngày tương lai rõ ràng để nghiệm thu lúc gửi từ điện thoại.
6. Tên trùng hoặc gần giống: trước khi chọn chưa được gửi/tạo lịch. Chọn số thật trong roster, kiểm tag đúng người; lệnh sau dùng bí danh đã chọn. Hùng/Hưng không tự đánh đồng; alias UID đã rời nhóm phải hỏi lại. Roster thiếu hoặc >50 không được tự coi một tên là duy nhất. Nếu không xác định được thì hủy và sửa tên/nhóm, không đoán.
7. Khi chỉ có một nhóm, “tag Hùng nhắc lau sàn vào 9h” dùng nhóm đó và gửi ngay nội dung có9h. Nhiều nhóm thì hỏi nhóm bằng lựa chọn. Thiếu ngày cho giờ gửi thì hỏi lại; trả lời “ngày mai” có thể hoàn thiện yêu cầu. Gửi link/số/lệnh mới phải hủy lựa chọn cũ, không được biến link mới thành nội dung gửi nhóm.
8. Các ca gây lỗi kiểm bằng mock/tempDB: member rời trước giờ ->failed/báo chủ, revoke ->không gửi; restart sending->unknown không gửi lại; tin trùng ->một sideeffect; explicit nhóm0/nhóm không thuộc khách ->từ chối; quota/breaker/late restriction; AI hints không số/link/UID/nội dung. Không cố gây CAPTCHA hay timeout trên tài khoản thật.

Tự động @All là hành vi đã được chủ yêu cầu. Chỉ thử nhóm được phép; đầu ra thành công vẫn cần quan sát UI/notification thật. Agent chưa tự gửi tin nhóm, lời mời hoặc link thật để thay người dùng nghiệm thu.

## Kiểm thử vai trò chủ cửa hàng

1. Trên Dashboard, chọn `Chủ cửa hàng — không gửi lời mời kết bạn` khi cấp quyền và nhập UID qua ô bảo mật.
2. Từ tài khoản đó, thử nhắn nhóm, ghi chú, đặt lịch và hỏi giờ: các chức năng phải hoạt động như owner.
3. Gửi một số điện thoại để kết bạn: bot phải từ chối rõ ràng, không gọi lookup/request và không ghi số vào lịch sử.
4. Có thể cấp qua CLI: `pnpm admin add-store-manager --customer <mã-khách> --uid-stdin`; UID đọc từ stdin, không in ra log.
