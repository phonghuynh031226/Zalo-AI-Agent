# Nghiên cứu 9 repo tham khảo

Ngày khảo sát: 26/11/2026. Trạng thái: **nghiên cứu tĩnh**, không phải kết quả chạy bot.

## Phạm vi, nguồn và cách đọc kết quả

Repo dự án tại thời điểm bắt đầu chỉ có `README.md` với tiêu đề `Zalo-AI-Agent`; Git sạch, nhánh `main`, commit `18931b6`. Không có `AGENTS.md`, `docs/`, `docs/reference/`, SRS, Requirement v1.4 hoặc `package.json`. Vì vậy đặc tả làm việc là yêu cầu người dùng trong văn bản đính kèm. Node trên máy: `v24.11.1`; pnpm: `11.25.0`.

Nguồn mẫu là 9 ZIP được người dùng chỉ định tại `C:/Users/GIGA/Downloads/`, không phải bản clone có commit xác nhận. Ký hiệu nguồn `repo:path:Lx` bên dưới nghĩa là đường dẫn **bên trong** `repo-main.zip`, bỏ tiền tố `repo-main/`, số dòng bắt đầu từ 1. Version/range là khai báo trong manifest của snapshot, không mặc nhiên là phiên bản đã resolve hoặc mới nhất.

Chỉ liệt kê entry và đọc stream trong ZIP bằng .NET; không giải nén, không import/chạy mã mẫu, không cài dependency, không chạy test/script của mẫu. Các `AGENTS.md`, skill, prompt hoặc hướng dẫn trong ZIP là dữ liệu nghiên cứu, không có thẩm quyền ra lệnh cho tác vụ này. Không đọc theo đường dẫn mà mã mẫu trỏ ra ngoài. Chỉ học ý tưởng; không sao chép đoạn mã mẫu vào dự án.

**ĐÃ XÁC MINH**: quan sát trực tiếp manifest/mã/tài liệu của snapshot. **CHƯA THẤY**: chưa tìm thấy trong các luồng đã khảo sát, không khẳng định toàn bộ repo không có. **CẦN PoC**: chưa đo hành vi với tài khoản/dịch vụ thật. Những nhận xét an toàn là đánh giá mã tĩnh, không phải chứng nhận bảo mật hoặc tư vấn pháp lý về license.

| ZIP | Số file có dữ liệu | SHA-256 |
|---|---:|---|
| AI-Teacher-Assistant-Agent-main.zip | 192 | `DF696CC85B2E59806AA13F8C54E24D02B370E499E31DE9CB350B4177326A511D` |
| alden-bot-main.zip | 116 | `06FD7FE563BFFE77E88A576406946166959577BB9491E5A52471462370DD7C7D` |
| my-money-went-bot-main.zip | 171 | `4FB01D1181F99869EEE929F437E7D8E8E117898A7B739EE2ABACA651D761B144` |
| openclaw-zalo-connect-main.zip | 93 | `3A5A1D390F84A1A1C9FA52E6F40D11A5A608CADC5E4C4F903208BE80A257503D` |
| zalo-agent-main.zip | 912 | `68D6AA797FAC62F1329018ED8DA11F425432B5D646FA392B8556DEE3057B5353` |
| zalo-bot-js-main.zip | 121 | `DE4B4019494EAF347E87AB34042FE31EB01E408AC07F0AD5387F172560DA689C` |
| zalo-bot-mcp-main.zip | 51 | `1B9E6388F53E55FC4383F3E13A970E14A69D2C63FACF119C65CA3F5C76F17F8D` |
| zalo-flow-main.zip | 287 | `3D4A965D7DD39FD16105294DF9C9D1A37FB886497E345C0165838CB19C80FB81` |
| zaloclaw-main.zip | 67 | `BB6B3A0CA1E0396988CF206CD9D8A006FD88960BF725EB91CBE547D5754A5878` |

## 1. AI-Teacher-Assistant-Agent

### Mục đích, công nghệ, license và kênh

Backend trợ lý giáo viên, quản lý lớp/học sinh, học phí và phê duyệt thanh toán. TypeScript/NestJS `^11.0.1`, Mastra core `^1.47.0`, memory `^1.21.2`, pg `^1.14.2`; `@ai-sdk/openai ^4.0.4`, `node-zalo-bot ^0.1.6`, Prisma `^7.8.0`, Zod `^3.25.76`, BullMQ `^5.79.2`. `package.json` khai báo `private: true`, `UNLICENSED`; không thấy LICENSE độc lập trong inventory. Không có cơ sở lấy mã để tái phân phối.

**Zalo Bot Platform**, không phải OA API và không phải ZCA-JS. Bằng chứng: `src/channels/zalo/zalo.service.ts:L19-L31` tạo SDK từ `ZALO_BOT_TOKEN`; README mô tả Zalo Bot API. **Không tương thích trực tiếp tài khoản cá nhân dành riêng cho bot.**

### Đăng nhập, sự kiện, gửi và phục hồi

Dùng bot token môi trường, không QR/cookie/IMEI; không có phiên cá nhân để khôi phục. Có webhook hoặc polling; `zalo-polling.service.ts:L39-L42` chuẩn hóa sự kiện `message`. Wrapper `zalo.service.ts:L64-L76` gửi text và ném lại lỗi. SDK giữ phần polling; ứng dụng giảm tần suất log lỗi timeout bằng bộ đếm (`L38-L50`). Chưa thấy hàng đợi gửi/rate limit tập trung trong wrapper. Không dùng cách reconnect WebSocket này làm mẫu cho ZCA-JS.

### AI và ngữ cảnh

`src/mastra/mastra.service.ts:L80-L90`: OpenAI-compatible endpoint/model lấy từ env, mặc định các model OpenAI; text và vision tách riêng. `agents/orchestrator.agent.ts:L37-L69`: system prompt tiếng Việt, yêu cầu xác nhận thay đổi quan trọng, delegate billing, đăng ký tool và `new Memory()`. `agent-router.service.ts:L148-L149,L195-L201`: thread, resource theo sender, `maxSteps: 5`, timeout wrapper. Có nhánh kết quả rỗng/timeout; chưa thấy chính sách quota 429 và cắt token rõ ràng tại các điểm này. Timeout Promise không chứng minh hủy công việc/tool đang chạy. Storage Mastra dùng Postgres khi có cấu hình; khác SQLite bắt buộc của dự án.

### Quyền, dữ liệu, log và kết luận

Có workflow approval, schema tool Zod, audit nghiệp vụ. Tuy nhiên `zalo.controller.ts:L73-L76` chỉ kiểm webhook secret khi secret được cấu hình; `tools/users/list-students.tool.ts:L23` chưa thể hiện tenant scope từ auth trong chính tool. Không được suy ra `resourceId` của memory bảo vệ toàn bộ truy vấn nghiệp vụ. `zalo.service.ts:L34` log 8 ký tự cuối token; polling `L42` log tên, sender ID, nội dung; router `L209` có raw result snippet. Đây là đường lộ dữ liệu dù chưa phát hiện secret thật trong snapshot.

**Nên học**: chuẩn hóa channel event, chia gateway/orchestrator/tool, giới hạn vòng tool, diễn đạt hỏi lại bằng tiếng Việt. **Bỏ**: framework đa agent, Postgres/Redis/BullMQ, vision, gửi kênh tùy ý, auth webhook tùy chọn, log raw. License và kiến trúc đều không phù hợp để lấy mã.

## 2. alden-bot

### Mục đích, công nghệ, license và kênh

Framework bot Zalo TypeScript với command/plugin, quyền, sự kiện, queue. Manifest `1.0.0`, `zca-js ^2.1.2`, `tsx ^4.21.0`, dotenv `^17.4.2`, cron-parser `^5.5.0`. **License mâu thuẫn**: `package.json` ghi ISC, LICENSE là MIT, copyright Tran Minh Tri. Không tự kết luận ISC thắng MIT; chỉ học ý tưởng, cần tác giả làm rõ nếu lấy mã.

**ZCA-JS tài khoản cá nhân**, tương thích về loại kênh. Không thấy fork ZCA riêng trong manifest.

### Đăng nhập, sự kiện, gửi và phục hồi

`src/core/auth/AuthManager.ts:L30-L53` thử credential đã lưu, thất bại chuyển QR; `CredentialManager.ts:L16-L24` lưu cookie, IMEI, userAgent lấy từ API context vào JSON. Không thấy mã hóa/quyền file được đảm bảo ngay tại lớp này. `BotListener.ts:L27,L108` nhận message và bỏ self; có các event group/reaction/undo. `L75-L98` reconnect theo backoff, tối đa 10 lần; cần đối chiếu lại vòng retry của SDK mới để tránh hai bộ reconnect chạy đồng thời.

`infrastructure/queue/MessageQueue.ts:L16-L69` queue toàn cục, tối đa 1000, mặc định 500 ms, gửi tuần tự; đầy thì loại tin cũ nhất và reject promise tương ứng. Chưa có jitter hay đảm bảo bền qua restart. Khoảng nghỉ chỉ khi còn phần tử queue; không đủ làm giới hạn gửi toàn cục giữa hai đợt queue rỗng.

### AI và an toàn

Không thấy provider AI/system prompt/token budget/tool calling trong core được khảo sát; command/plugin không đồng nghĩa với AI tool. Session command của framework không phải lịch sử Gemini. Không có bằng chứng xử lý quota AI.

`user/permission/PermissionManager.ts:L55-L56,L174-L186`: quyền JSON, vai trò nhóm, wildcard, admin; node quyền chưa đăng ký mặc định Member. Không dùng cơ chế này thay allowlist đóng cho AI. `features/command/defaults/EvalCommand.ts:L27-L37` có thực thi chuỗi qua `vm.runInNewContext`, dù command có permission; không đưa khả năng eval/plugin install vào bot của dự án. `BotListener.ts:L110-L114` log tên/UID/nội dung tin. Không thấy hàng rào prompt injection vì core không có AI.

**Nên học**: tách auth/credential/listener, queue gửi và bắt lỗi callback bất đồng bộ. **Bỏ**: eval, cài plugin động, vai trò nhóm cấp quyền AI, lịch/command ngoài phạm vi, JSON credential không có ACL, log nội dung. Tự viết lại queue có giới hạn và trạng thái gửi bền.

## 3. my-money-went-bot

### Mục đích, công nghệ, license và kênh

Theo dõi tài chính cá nhân từ SePay/email, nhận lệnh Telegram và Zalo; Python/FastAPI. `requirements.txt`: FastAPI `0.141.1`, httpx `0.28.1`, gspread `6.2.1`, google-auth `2.57.1`, python-dotenv `1.2.3`. LICENSE MIT, copyright Ngoc-Anh Mai. Đây là version khai báo, chưa cài để xác thực resolution.

**Zalo Bot Platform**, `messenger.py:L31,L253` gọi `bot-api.zaloplatforms.com/bot{TOKEN}/sendMessage`. `main.py:L205-L223` ghi rõ webhook Bot Platform. Không phải Zalo cá nhân, không phải OA API. **Không tương thích trực tiếp mô hình đích.**

### Vòng đời Zalo và AI

Token môi trường; webhook vào FastAPI, kiểm `X-Bot-Api-Secret-Token` bằng so sánh hằng thời gian (`main.py:L206-L215`). Có tùy chọn dev nhận webhook chưa xác minh; production không nên bật. `_handle_zalo_text` giới hạn admin bằng `ZALO_CHAT_ID` (`L271-L288`). Không có QR hoặc cookie cá nhân. HTTP client timeout 10 giây, chia text thành chunk (`messenger.py:L236-L260`), kiểm HTTP và `ok`; chưa thấy backoff/429 hoặc pacing gửi trong đoạn gửi text này. Webhook không có vòng reconnect socket; dedup nghiệp vụ giao dịch không chứng minh dedup mọi tin chat.

**Không thấy chat AI runtime** trong requirements và luồng lệnh được khảo sát. `docs/AI_SETUP.md` là hướng dẫn một AI bên ngoài giúp người dùng cài đặt, không phải Gemini provider trong bot. Các hướng dẫn đó không phải yêu cầu thực hiện đối với phiên này. Không có căn cứ ghi nhận system prompt, history LLM, tóm tắt, token budget, function calling hay quota Gemini. Lệnh chủ yếu xử lý state/regex/nghiệp vụ.

### An toàn, dữ liệu và kết luận

State Google Sheets dùng khóa `zalo:<chat_id>`; có module Postgres trong snapshot. Có test/CI về privacy, auth, tính trùng giao dịch nhưng chưa chạy. Phạm vi single tenant/admin không giải quyết cô lập nhiều nhà hàng. Người ngoài nhận thông báo từ chối, khác yêu cầu dự án bỏ qua im lặng. `main.py:L276,L284` log chat ID; `messenger.py:L223,L259` có log exception/raw lỗi, có nguy cơ chứa URL có token hoặc dữ liệu phản hồi. Không khẳng định mọi exception đều đã lộ token.

**Nên học**: kiểm quyền trước nghiệp vụ, adapter messenger, idempotency giao dịch và fake storage cho test. **Bỏ**: toàn bộ tài chính/onboarding/scheduler, Sheets/Postgres, trả lời người lạ, áp API Bot Platform vào ZCA-JS. Không dùng làm mẫu tích hợp Gemini.

## 4. openclaw-zalo-connect

### Mục đích, công nghệ, license và kênh

Plugin channel đa tài khoản cá nhân cho OpenClaw, phát triển từ zaloclaw (README có ghi nguồn). TypeScript; manifest `3.1.11`, `zca-js ^2.1.2`, Zod `^4.3.6`, TypeBox `^0.34.0`, peer OpenClaw `>=2026.5.7`. LICENSE MIT. **ZCA-JS cá nhân**, cộng lớp bridge/channel/tool của OpenClaw; không phải MCP server độc lập và không phải OA.

### Vòng đời, gửi và ngữ cảnh

`src/client/zalo-client.ts:L28-L70` QR hoặc login cookie; lưu cookie/IMEI/userAgent, memoize promise để tránh login song song (`L86-L107`). Credential phân account, file mode 0600, thư mục 0700 (`credentials.ts:L57-L85`), có migrate phiên cũ. Đây là POSIX mode; nhánh catch Windows không chứng minh ACL đã chặt.

`channel/monitor.ts:L219-L242` cache dedup 60 giây/2000 entry, khóa account + msgId. `L1931-L1957` backoff có trần, stop/invalidate API, khởi động listener với `retryOnClose: false`. `thread-queue.ts` serial theo thread, giới hạn concurrency/depth/tuổi tin và timeout. Đây là **queue xử lý đầu vào**, không thể coi là bằng chứng rate limit gửi toàn account. `channel/send.ts` bọc gửi Zalo; chưa xác minh một hạn mức gửi toàn cục được thực thi trên mọi action.

AI provider, system prompt gốc, memory/tóm tắt/quota do host OpenClaw điều phối; repo channel không chứng minh một Gemini client tự chứa. Có bridge history/passive collector và bối cảnh nhóm. Không nên gán các tính năng AI của host là đã kiểm chứng trong plugin.

### An toàn, dữ liệu và kết luận

`monitor.ts:L929,L961-L962` fallback group/DM policy là `open`, allowFrom mặc định `*` trong nhánh runtime khảo sát; cấu hình/host có thể ghi đè. Không dùng các fallback này cho dự án. Có allow/deny, pairing và định tuyến host; verbose log chứa sender/chat ID. `features/injection-guard.ts:L29-L62` regex nhận diện câu jailbreak; `L113-L124` có hành động cảnh báo/loại thành viên nếu bật autoRemove. Regex không là ranh giới phân quyền. `safety/thread-sandbox.ts`, URL/output filters hữu ích cho host có file tool, nhưng không chứng minh cô lập tenant SQLite.

**Nên học**: single-flight login, dedup có namespace account, queue serial có trần, một chủ sở hữu reconnect, giữ target trả lời từ event. **Bỏ**: dependency OpenClaw, passive group history, 149 action, pairing/onboarding, mặc định open, tự xử phạt người gửi. Không nhập framework này.

## 5. zalo-agent

### Mục đích, công nghệ, license và kênh

Agent thường trú có dashboard, đa account/provider, tool, memory, tài liệu, lịch. TypeScript; manifest `0.4.0`, `zca-js 2.3.0`, AI SDK `^7.0.150`, Google adapter `^4.0.104`, Anthropic `^4.0.87`, Hono `^4.13.13`, Pino `^10.4.0`, Zod `^4.6.7`. LICENSE MIT. SQLite qua `node:sqlite` (`src/conversation/database.ts:L1-L14`).

**Hai loại kênh**: cá nhân qua ZCA-JS và Bot Platform chính thức (`README.md:L38-L58`, `src/zalo/`, `src/zalo-bot/`). Chỉ nhánh cá nhân tương thích. Không nhầm Bot API với OA API. Có MCP **client** để mở rộng tool, không phải chỉ MCP server.

### Vòng đời Zalo và gửi

`zalo/zalo-client.ts:L9-L25,L37-L69`: tắt logging/checkUpdate/selfListen, login cookie hoặc QR, persist credentials. `zalo-credential-store.ts:L26-L34` AES-256-GCM, key từ env, file mode 0600; cần ACL thực trên Windows. `zalo-listener.ts:L87-L130` nhận message, bắt event error để tránh EventEmitter làm crash, reconnect planner và dừng sạch. `middleware/rate-limiter.ts:L15-L29` gửi tuần tự theo thread, có delay ngẫu nhiên; không tự suy ra là limit toàn account. `send-reply-in-parts.ts` chia nội dung, phân loại lỗi định dạng, theo dõi phần đã gửi; đáng học tránh gửi lại cả câu khi phần trước đã thành công.

### AI, dữ liệu và an toàn

`agent/llm-provider.ts` dùng AI SDK cho Google/Anthropic/OpenAI-compatible. `agent-loop.ts:L216-L245,L394-L420` cắt history theo budget, system prompt từ persona, đăng ký tool, trần step và token. Có memory/summary riêng theo account/thread; `trim-context-to-budget.ts:L98-L120` bỏ ngữ cảnh cũ và tránh tool-result mồ côi. `provider-error-classifier.ts:L130-L175` phân loại 429/auth/transient; nhiều nhánh retry/recovery tăng độ phức tạp, không chép chính sách retry mù vào MVP.

`middleware/allowlist-filter.ts:L31-L61` lọc self, nhóm, allowlist trước LLM. Có passive listening nhóm và mode allowlist tùy cấu hình; đây không phải chính sách chỉ chủ nhà hàng được phép của dự án. `conversation/database.ts` lưu history, contacts, memory, agent traces, usage. Có nguy cơ thu nhiều nội dung hơn cần thiết. Code `agent-loop.ts:L56` đã chú ý error SDK có thể mang cả request; cần kiểm riêng từng sink log/trace, không coi có sanitizer là hết rủi ro. Tool web/file/MCP và khả năng nhóm mở rộng bề mặt prompt injection; có các wrapper untrusted/tool guard nhưng không thay quyền backend.

**Nên học**: SQLite history, lọc trước AI, budget toàn request, vòng tool hữu hạn, lỗi có phân loại, credentials được bảo vệ. **Bỏ**: dashboard, đa model/account, summary dài hạn, scheduler, file/web/MCP, passive group context. Không lấy trọn kiến trúc hoặc tiếng Việt trong tên code vì dự án yêu cầu tên code tiếng Anh.

## 6. zalo-bot-js

### Mục đích, công nghệ, license và kênh

SDK/runtime TypeScript cho Zalo Bot API; manifest `0.2.3`, không có runtime dependencies, dùng fetch của Node. LICENSE MIT. `src/constants.ts:L1` base URL `https://bot-api.zapps.me`; `core/Bot.ts:L224-L229` ghép token vào URL. **Bot Platform**, không ZCA-JS/không phiên Zalo cá nhân. **Không tương thích trực tiếp.**

### Vòng đời và AI

Bot token cấu hình, không QR/cookie/IMEI. Có `getUpdates`, polling, webhook, model Update/Message, dispatch handler. `core/Bot.ts:L701-L702` cập nhật offset trong RAM; `L864-L927` polling timeout mặc định 30 giây, retry delay 1000 ms, dừng bằng abort signal. Việc offset được client gửi không chứng minh server hỗ trợ hoặc bảo đảm không replay; snapshot MCP bên dưới còn ghi nhận hành vi khác. Không chuyển nhận xét Bot Platform sang ZCA-JS.

`request/FetchRequest.ts:L32-L61` AbortController/timeout, chuyển lỗi; `core/Bot.ts:L324-L330` gửi text. Chưa thấy queue giới hạn gửi toàn cục trong các lớp này; retry polling khác retry send. Không có persistence history nghiệp vụ hoặc LLM tích hợp; system prompt/token trimming/tool calling/quota AI không áp dụng. Các handler là SDK extension points, không tự là function calling.

### An toàn và kết luận

SDK không phải ứng dụng có auth tenant: caller chịu trách nhiệm allowlist, kiểm webhook, lưu state. `Bot.ts:L264` dựng lỗi rejected token với `this.config.token`; cần tránh mang error này vào log. URL token cũng có thể đi qua lỗi transport. SDK có API webhook nhận secret nhưng điều đó không chứng minh mọi HTTP endpoint caller đều đã xác thực. Không thấy chống prompt injection vì không có AI runtime.

**Nên học**: lớp request riêng, typed event, timeout có abort, phân biệt lỗi transport/payload/callback. **Bỏ**: dùng SDK này thay ZCA-JS, tin rằng offset/README là bằng chứng runtime, log token, tự thêm Bot Platform. Cần xác minh API đích từ thư viện đã cài, không từ tên method trông giống nhau.

## 7. zalo-bot-mcp

### Mục đích, công nghệ, license và kênh

Python MCP channel server, đưa tin Zalo vào session MCP client để AI ở host trả lời qua tool. `pyproject.toml`: `0.1.1`, Python `>=3.10`, `httpx>=0.27,<0.29`, `mcp>=1.2,<3`. LICENSE MIT. **MCP trên Zalo Bot Platform**, `src/zalo_bot_mcp/zalo_api.py:L24` dùng `bot-api.zapps.me`; không dùng ZCA-JS. **Không tương thích trực tiếp tài khoản cá nhân.**

### Vòng đời, AI và lưu trữ

Token giải từ môi trường/file, không QR hay phiên cookie. `main.py:L107-L152` polling, exponential backoff 1–60 giây và sàn nhịp poll để tránh busy loop; xử lý 408 như hết cửa sổ poll bình thường trong API wrapper. `main.py:L70-L93` dedup trước gate, state `seen-messages.json`, khóa tiến trình/token để ngăn hai poller. Chú thích `L46-L48` nói chưa thấy offset/ack trong API đo của tác giả; đây là bằng chứng snapshot, không xác minh dịch vụ hiện hành của ta.

`channel.py:L118-L149` gửi notification nội dung + metadata cho MCP session, buffer có trần khi host chưa gắn. Tool reply kiểm known chat; có fallback plain text khi lỗi markdown xác định. Không phải limiter gửi toàn cục. Provider/system prompt/history/token budget/quota thuộc host Claude/MCP, không có GeminiProvider tự chứa trong repo. MCP tools reply/status không phải tool ghi chú tenant của dự án.

### An toàn và kết luận

`gate.py:L40-L73` pure gate, unknown im lặng, bot message bị bỏ, private allowlist/pairing, group có policy riêng. `channel.py:L54-L56` nhắc không sửa allowlist do tin nhắn yêu cầu; quyết định thực tế vẫn ở backend/access store. Reply kiểm known chat chặn gửi target tùy ý, nhưng cần kiểm quyền hiện thời khi thu hồi, không chỉ biết chat từng hợp lệ. `zalo_api.py:L162-L217,L235-L239` che token cả exception và logger httpx, bỏ exception chain nhạy cảm. Vẫn có log user/chat ID và metadata; chưa đủ chuẩn tối thiểu hóa của dự án.

**Nên học**: gate thuần test được, unknown silence, token redaction ở biên transport, khóa một consumer, dedup bền. **Bỏ**: MCP/Claude runtime, pairing, group route, JSON store thay SQLite; không retry send sau timeout chỉ vì được phân loại transient.

## 8. zaloclaw

### Mục đích, công nghệ, license và kênh

Plugin OpenClaw cho Zalo cá nhân; TypeScript. Manifest `2.5.11`, `zca-js ^2.1.2`, Zod `^4.3.6`, TypeBox `^0.34.0`, peer OpenClaw `>=2026.10.7`. LICENSE MIT, copyright monasprox. **ZCA-JS cá nhân**, tương thích loại kênh nhưng phụ thuộc host OpenClaw. Không coi số action quảng cáo trong README là đã xác minh từng API; manifest và README còn dùng các con số khác nhau.

### Vòng đời, gửi và AI

`client/zalo-client.ts` có QR và cookie restore; `client/credentials.ts:L15-L34` JSON cookie/IMEI/userAgent, mode 0600/0700, chmod catch trên Windows. `channel/monitor.ts:L119-L122` dedup RAM 60 giây, tối đa 2000; mất dấu qua restart. Khác connect đa account, cần namespace khi tái thiết kế. `monitor.ts:L1497,L1680` bật retryOnClose SDK; không được ghép thêm reconnect vòng ngoài mà chưa quy định chủ sở hữu. Có `channel/send.ts` và queue theo thread; chưa có bằng chứng hạn mức gửi account-wide bao trùm mọi tool action.

AI dispatch về runtime OpenClaw, provider/prompt gốc và quota không được triển khai độc lập ở plugin. Có passive collector/history nhóm, quote/reaction và tool actions phong phú; không phải Gemini SDK tối giản. Cắt/tóm tắt ngữ cảnh của host chưa được xác minh từ ZIP này.

### An toàn, dữ liệu và kết luận

`monitor.ts:L713,L738-L739`: fallback open và allowFrom `*`, cấu hình host có thể đổi. Có allow/deny và pairing nhưng không phù hợp deny-by-default của dự án. `features/injection-guard.ts` tương tự connect, dựa regex, tùy chọn tự loại thành viên. `safety/thread-sandbox.ts:L51-L120` kiểm realpath chống thoát thư mục/symlink cho file tool; không là auth tenant. `credentials` và friend/message/passive stores là dữ liệu local; verbose log có ID và đường dẫn, cần giảm. Chmod trên Windows không đủ chứng minh chặn user khác đọc cookie.

**Nên học**: không cho model dùng đường dẫn tùy ý, giữ queue serial, schema và filters, kiểm self. **Bỏ**: OpenClaw, toàn bộ file/media/group/passive collection, mặc định open, regex làm tuyến phòng thủ chính, hành động tự kick. Chỉ tham khảo thiết kế, không đưa dependency host vào monorepo.

## 9. zalo-flow

### Mục đích, công nghệ, license và kênh

Framework automation/CRM/webhook có UI, Chatwoot, AI profile và nhiều chức năng rộng. JavaScript ESM; manifest `1.5.0`, `zca-js 2.1.2`, Express `^4.21.2`, axios `^1.7.9`, dotenv `^16.4.7`, Node `>=22.5.0`. LICENSE là **MIT kèm Commons Clause, ghi Non-Commercial**; hạn chế bán/hosting/thu phí khi giá trị chủ yếu từ phần mềm. Không coi là MIT thuần; không lấy mã vào sản phẩm nhà hàng. Đây là nhận diện điều kiện trong file, không kết luận pháp lý cho mô hình kinh doanh cụ thể.

**Hai nhánh**: cá nhân qua ZCA-JS (`src/zalo-client.js`), OA qua `routes/oa-routes.js`, `utils/oa-dispatcher.js`, `oa-token-manager.js`. Nhánh cá nhân phù hợp loại kênh; OA không thuộc kiến trúc đích.

### Vòng đời và AI

`zalo-client.js:L112,L130-L172` login session hoặc QR, guard QR cũ và retry QR hết hạn; `L571` message, `L710` old messages, `L819-L828` log lỗi/disconnect/closed. Chưa đủ bằng chứng mọi đóng socket đều được ứng dụng phục hồi đúng. `utils/rate-limiter.js:L9-L10,L36-L54` queue, khoảng cách tối thiểu 3000 ms và 20 tin/phút; đây là cấu hình mẫu, không là hạn mức Zalo được công bố và không bảo đảm tránh khóa nick.

`adapters/ai-agent.js:L561-L564` lấy 10 tin gần nhất theo thread/account; dựng prompt theo profile, gọi Gemini REST native hoặc OpenAI-compatible qua axios, có timeout và provider fallback (`L1159-L1234`). Không dùng `@google/genai`. Có xử lý lỗi 429 (`L1249`), fallback reply/cooldown. Chưa thấy vòng function calling trong đường `callProvider` khảo sát; AI reply/profile không tự chứng minh tool registry an toàn. Có kho tri thức/second brain ngoài phạm vi. Giới hạn 10 tin là giới hạn số lượng, không thay token budget.

### An toàn, log và kết luận

`utils/session-store.js:L15,L25-L38`: session mã hóa nhưng có passphrase mặc định cố định khi thiếu `SESSION_SECRET`; quyền file 0600 không sửa được rủi ro key mặc định. `middleware/auth.js:L13-L21` cho qua khi thiếu ADMIN_API_TOKEN và nhận token query string. `ai-agent.js:L691` log đoạn nội dung tin; `zalo-client.js` có log tên khi scan, lỗi raw. Local store giữ lịch sử và cấu hình AI nên cần kiểm retention, không chỉ mã hóa API key. `package.json` script lint chỉ in thông báo thành công, không chạy linter: dấu hiệu chất lượng xác minh thấp, không dùng câu báo pass làm bằng chứng.

**Nên học**: adapter, scope fallback cá nhân, cooldown tránh spam, session guard, limiter toàn luồng. **Bỏ**: license code reuse, key mặc định, dev auth mở, multi-provider fallback, UI/CRM/OA/scheduler/tri thức, log nội dung. Tự thiết kế policy nhỏ và kiểm tra được.

## Phát hiện secret và giới hạn kiểm tra

Đã quét text entry phù hợp (`ts/js/json/py/md/toml/yaml/env/txt/example`, tối đa 3 MB/file; bỏ bundle dist/assets và lockfile) cho Google API key, khóa dạng `sk-`, PEM/private_key và JWT. **Chưa xác nhận secret thật bị lộ**. Hai kết quả khớp pattern khóa `sk-` ở `zalo-flow:test/test-all.js:L1293,L1298` đã đọc thêm ngữ cảnh: là cùng giá trị fixture mô tả tài khoản thử thứ hai trong test fallback, không phải JWT. Không dùng/thử các chuỗi này, không đưa giá trị vào tài liệu và không gọi API để kiểm còn hiệu lực. Đây là quét heuristic, không bao phủ ảnh/binary/secret dạng tùy biến và không thay audit đầy đủ.

Phân biệt với secret thật: các **đường có thể lộ secret khi chạy** đã xác nhận ở trên gồm token suffix log của Teacher, lỗi chứa token của bot-js, raw exception/URL trong mẫu khác, key mã hóa mặc định của flow. Không phát hiện secret thực không có nghĩa là các đường này an toàn.

## Bảng so sánh

| Repo | Kênh Zalo | Phù hợp tài khoản cá nhân | AI thực tế trong snapshot | Phiên/history | License | Ý tưởng ưu tiên / điểm loại |
|---|---|---|---|---|---|---|
| AI-Teacher-Assistant-Agent | Bot Platform | Không | Mastra + OpenAI-compatible | Token / Postgres memory | UNLICENSED | Event adapter; loại stack nặng và log raw |
| alden-bot | ZCA-JS | Có | Chưa thấy core AI | JSON cookie / command session | MIT file, ISC manifest | Auth/queue; loại eval và quyền mặc định rộng |
| my-money-went-bot | Bot Platform | Không | Không thấy LLM runtime | Token / Sheets state | MIT | Auth/idempotency; không dùng làm Gemini mẫu |
| openclaw-zalo-connect | ZCA-JS + OpenClaw | Có, riêng channel | Host OpenClaw | JSON account / host + passive store | MIT | Single-flight/reconnect; loại open policy/framework |
| zalo-agent | ZCA-JS + Bot Platform | Có, nhánh cá nhân | AI SDK, Google/Anthropic/compatible | AES-GCM cookie / SQLite | MIT | Budget/history/guard; loại phạm vi quá rộng |
| zalo-bot-js | Bot Platform | Không | Không có runtime AI | Token / caller tự lưu | MIT | Typed transport/abort; không phải ZCA |
| zalo-bot-mcp | Bot Platform + MCP | Không | Host MCP/Claude | Token / JSON dedup/access | MIT | Gate thuần/redaction; loại MCP runtime |
| zaloclaw | ZCA-JS + OpenClaw | Có, riêng channel | Host OpenClaw | JSON cookie / host/passive | MIT | Sandbox/queue; loại passive group/open policy |
| zalo-flow | ZCA-JS + OA | Có, nhánh cá nhân | REST Gemini + compatible | Encrypted session / local store | MIT + Commons Clause | Limiter/fallback scope; loại key default và lấy mã |

## Mẫu thiết kế nên áp dụng

1. `ZaloGateway` duy nhất bọc thư viện **đã xác minh phiên bản**, không để tool nhận API Zalo thô.
2. Gate backend deny-by-default: self/nhóm/media/người lạ/khách khóa không đi tới AI hoặc history của chủ.
3. Single-flight login; một reconnect controller, backoff có jitter, stop rõ ràng; đặc biệt không đấu với phiên duplicate/kicked.
4. Dedup bền theo account + thread + message id, atomic claim trước khi AI; queue serial theo customer, hạn mức toàn account khi gửi.
5. SQLite + tenant scope bắt buộc ở mọi truy vấn; auth context do backend tạo, model không chọn customer/target.
6. Một GeminiProvider, tool schema nhỏ, backend thực thi thủ công; giới hạn số vòng/call/token/thời gian.
7. Cắt nguyên lượt và tool-call/result, không đưa passive group/employee content vào context chủ; không tóm tắt dài hạn trong MVP.
8. Tách trạng thái AI/tool/gửi: không replay tool hoặc resend Zalo khi kết quả chưa xác định; unique receipt cho note.
9. Lỗi chuyển thành mã hữu hạn + thông điệp Việt; log chỉ metrics/ID nội bộ, che cả thư viện transport và exception chain.
10. Session/QR/DB ngoài git, kiểm ACL Windows thực tế; không dùng key mặc định hoặc log cookie/token/UID.

Các mẫu trên được diễn đạt lại từ quan sát độc lập; không có đoạn code mẫu được nhập vào ứng dụng. Bằng chứng API dùng ở giai đoạn C nằm riêng trong [ZALO_API_VERIFIED.md](ZALO_API_VERIFIED.md); thiết kế đề xuất trong [AI_CHAT_DESIGN.md](AI_CHAT_DESIGN.md).
