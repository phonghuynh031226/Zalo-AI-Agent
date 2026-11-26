# Thiết kế tích hợp chat AI nền tảng

Ngày: 26/11/2026. **ĐÃ ĐƯỢC DUYỆT TRIỂN KHAI C**, với điều chỉnh bên dưới. Các phần phía sau giữ lại bản đề xuất B để truy xuất; khi khác nhau, quyết định APPROVED này được ưu tiên. Các khối type/schema là đặc tả, không tự là kết quả kiểm thử.

### Quyết định APPROVED ngày 26/11/2026

- Một chủ active/customer; schema binding vẫn cho mở rộng nhiều chủ về sau.
- Cảnh báo và từ chối password/OTP/số thẻ/số giấy tờ. Notes giữ local; danh sách backend render, **không gửi notes lại Gemini**, kể cả dưới dạng history hoặc tool output.
- Context giữ N tin gần nhất cấu hình được và xóa nội dung sau 30 ngày; notes đến khi chủ xóa; CLI purge dữ liệu khi thu hồi khách.
- Khoảng 10 request/phút/người và trần ngày cấu hình được; GEMINI_MODEL qua env; kiểm tài liệu quota trước đặt default, không đồng nhất với quota Google.
- Send unknown: log mã trạng thái, không tự resend.
- Không dùng code flow/alden; không đổi stack, chỉ giai đoạn C.

Implementation plan: `docs/superpowers/plans/2026-11-26-phase-c.md`. Khi đọc các mục 6–13 bên dưới, các con số/chính sách B đã được thay thế ở đây không còn là quyết định cần hỏi lại.

## 1. Mục tiêu và ranh giới

Chủ nhà hàng đã được quản trị viên cấp quyền nhắn riêng cho tài khoản Zalo cá nhân dành riêng cho bot, nhận câu trả lời tiếng Việt có ngữ cảnh ngắn; xem giờ, lưu/xem ghi chú của chính khách hàng đó. Khởi động lại không mất phiên Zalo/hội thoại/ghi chú. Người lạ, nhóm, nhân viên và khách bị khóa không gọi Gemini, không chạy tool và không nhận phản hồi.

Kiến trúc do người dùng chỉ định: pnpm monorepo gọn, `apps/server`, TypeScript strict, Fastify, Pino, Vitest, ESLint; ZCA-JS sau gateway; MVP chỉ `@google/genai` sau provider interface; SQLite + Drizzle; Zod cho tool. Không Redis/Postgres/Vector DB/Docker, không framework agent nặng. Node đề xuất dùng nhánh LTS đang được hỗ trợ tại lúc C; máy hiện có Node 24.11.1, cần kiểm tra bản vá hiện hành trước triển khai, không coi bản trên máy là bản vá mới nhất.

Không triển khai scheduler, tag nhóm, onboarding ở yêu cầu này. Kết bạn, tag thật/tag cả nhóm, hẹn giờ và nhắc chủ là phạm vi sản phẩm tương lai, **không phải phạm vi C**. Không làm nhắc định kỳ/giao việc/sửa lịch/gửi nhiều nhóm/tóm tắt hoặc tìm tin nhóm/memory dài hạn/báo cáo/dịch-soạn thảo/dashboard/đa model/media. `get_current_time` chỉ đọc đồng hồ, không tạo lịch.

Thiếu tài liệu nền: repo ban đầu không có SRS/Requirement v1.4/AGENTS/docs/package; không tự dựng yêu cầu thay thế. [Nghiên cứu mẫu](REFERENCE_REPOS.md) và [API ZCA xác minh](ZALO_API_VERIFIED.md) là đầu vào kỹ thuật. Version ZCA đã cài/pin `2.4.0`; các khả năng chưa PoC được ghi riêng, không tuyên bố bot đã chạy.

## 2. Cách tiếp cận và lựa chọn đề xuất

| Cách | Lợi ích | Chi phí/ràng buộc | Kết luận |
|---|---|---|---|
| Gateway + orchestrator thủ công, một GeminiProvider, SQLite | Ranh giới quyền rõ, ít dependency, test bằng fake gateway/provider | Phải tự quản deadline, history, tool loop, trạng thái gửi | **Đề xuất**, đúng kiến trúc người dùng |
| Gắn plugin OpenClaw/Mastra | Sẵn routing/tool/memory | Stack lớn, quyền/host và lưu trữ ngoài phạm vi | Loại theo yêu cầu |
| Chuyển sang Bot Platform/OA | Có API sản phẩm khác | Không dùng phiên Zalo cá nhân được yêu cầu | Loại, không tự thay kiến trúc |

Những quyết định về con số dưới đây là **mặc định đề xuất của người viết**, chưa phải người dùng phê duyệt. Không cần chọn lại kiến trúc đã chỉ định; các câu hỏi ở cuối chỉ liên quan policy/số liệu còn mở.

## 3. Luồng xử lý và ranh giới tin cậy

```mermaid
flowchart TD
    A[Zalo message event] --> B[Chuẩn hóa và kiểm shape]
    B --> C{Self / nhóm / non-text?}
    C -- Có --> X[Bỏ im lặng, metrics có giới hạn]
    C -- Không --> D[Tra dấu trùng message id]
    D -- Đã có --> X
    D -- Chưa --> E{UID được phép và customer active?}
    E -- Không --> X
    E -- Có --> F[Atomic claim SQLite + queue theo customer]
    F --> G[Kiểm quyền lại, rate limit, privacy filter]
    G --> H[Orchestrator dựng context đã giới hạn]
    H --> I[GeminiProvider]
    I --> J{Text hay đề xuất tool?}
    J -- Tool --> K[Registry allowlist + Zod strict + kiểm quyền lại]
    K --> L[Thực thi với AuthContext backend]
    L --> M[Kết quả tool dạng dữ liệu không tin cậy]
    M --> I
    J -- Text hoặc fallback --> N[Lưu một câu trả lời pending]
    N --> O[Kiểm quyền hiện thời + giới hạn gửi toàn account]
    O --> P[Đánh dấu sending trước khi gọi Zalo]
    P --> Q{Kết quả gửi}
    Q -- Xác nhận --> R[sent]
    Q -- Timeout / không rõ --> S[unknown, không tự resend]
    Q -- Từ chối xác định --> T[failed, không gửi fallback thứ hai]
```

Metadata của event chỉ được tin sau kiểm shape và đi qua gateway đang gắn với account của bot. Nội dung, quote, tên hiển thị và tool output không mang quyền. Không lấy `customer_id`/recipient/role từ lời nhắn hay từ Gemini.

Chi tiết thứ tự:

1. Bỏ self/group/media trước xử lý nội dung; không ghi body nhóm/người lạ vào history hay kho tạm. Message thiếu `msgId`, sender, thread hoặc content string bị bỏ; giữ ID dạng string. Không fallback ID hash nội dung.
2. Tra dedup chỉ đọc theo `(bot_account_key, thread_id, zalo_message_id)`; chưa tạo bản ghi người lạ. Sau auth mới **atomic insert claim** với UNIQUE cùng khóa. Hai callback đồng thời chỉ một callback được đi tiếp. Queue đã đầy phải từ chối trước claim, hoặc ghi trạng thái `rejected_queue` sau claim để không treo processing.
3. Auth tìm binding duy nhất `(bot_account_key, zalo_uid)` active, `role=owner` và customer active. MVP CLI chỉ cấp binding chủ; nhân viên không được cấp quyền AI, kể cả khi có bản ghi employee active. Lấy `customer_id` và target từ bản ghi/event được backend kiểm tra.
4. Queue serial theo customer để hai tin không đua cập nhật history; concurrency Gemini toàn tiến trình tối đa 2, queue tối đa 10/customer và 100 toàn tiến trình, tuổi tin tối đa 120 giây. Quá tải trả một thông báo ngắn **chỉ nếu đã auth** và qua cùng cơ chế dedup/send; không tạo hàng đợi vô hạn.
5. Khi bắt đầu lượt, trước mỗi request Gemini, trước mỗi tool, trong transaction ghi note và trước send đều đọc quyền hiện thời. Khóa trong lúc AI chạy: hủy request nếu có thể, không chạy tool/gửi. Không tin AuthContext cũ là quyền còn hiệu lực.
6. AI có thể đề xuất tool trong giới hạn; backend quyết định validate/authorize/execute. Không auto-execute từ SDK hoặc parse lời văn thành code.
7. Lưu câu trả lời trước send. Với text thường, tối đa một tin Zalo/lượt trong MVP; cắt độ dài ở backend, không stream các đoạn ra Zalo. Tool không được tự gửi tin. Nhờ đó fallback và reply chính không chạy hai luồng gửi cạnh tranh.

## 4. Interface đề xuất

Các type trung lập SDK; chỉ `ZcaZaloGateway` biết ZCA, chỉ `GeminiProvider` biết shape Google SDK. Các tên/type dưới đây **là interface do dự án đề xuất**, không phải API Zalo đã xác minh.

```ts
type NormalizedMessage = {
  accountKey: string;
  messageId: string;
  threadId: string;
  senderUid: string;
  threadType: "private" | "group";
  isSelf: boolean;
  receivedAt: number;
  text: string;
};

type AuthContext = Readonly<{
  customerId: string;
  allowedUserId: string;
  accountKey: string;
  inboundMessageId: string; // ID nội bộ SQLite
}>;

interface ZaloGateway {
  start(onMessage: (message: NormalizedMessage) => Promise<void>): Promise<void>;
  stop(): Promise<void>;
  sendText(target: VerifiedReplyTarget, text: string): Promise<SendOutcome>;
}

type SendOutcome =
  | { status: "confirmed"; remoteMessageId: string }
  | { status: "rejected"; code: string }
  | { status: "unknown"; code: string };

interface AiProvider {
  generate(input: AiTurnInput, signal: AbortSignal): Promise<AiTurnResult>;
  countTokens(input: AiTurnInput, signal: AbortSignal): Promise<number>;
}

interface ToolRegistry {
  declarations(): readonly ToolDeclaration[];
  execute(context: AuthContext, proposal: ToolProposal): Promise<ToolResult>;
}

interface ConversationStore {
  claimIncoming(message: NormalizedMessage, auth: VerifiedBinding): ClaimResult;
  loadRecent(customerId: string, limit: number): readonly StoredTurn[];
  saveReply(context: AuthContext, reply: PreparedReply): string;
  markDelivery(replyId: string, outcome: DeliveryState): void;
}
```

`VerifiedReplyTarget` chỉ backend factory tạo từ binding và event private khớp sender; không public trong tool schema/provider input. `AiTurnInput` chỉ chứa system instruction cố định, user/model turns đã lọc, tool declarations và tool transcript của lượt hiện tại. Không chứa AuthContext, UID/thread/IMEI/cookie/phone/account key. `AiTurnResult` là union text/tool proposals/blocked/empty cùng metrics; mọi output chưa tin cậy. `ToolProposal` có name/args/callId, không có customer/recipient. `StoredTurn` gom nguyên user + assistant cuối, không lấy lỗi transport hay lượt failed làm lời giải đúng trong lịch sử.

Đề xuất cấu trúc C: `apps/server/src/{zalo,ai,tools,auth,conversation,db,cli,config,prompts}`; `packages/shared` chỉ tạo nếu có nhu cầu dùng chung thật. Fastify chỉ health endpoint tối thiểu, không mở route chat/admin public. CLI quản trị chạy local cùng DB, không là tool AI.

## 5. Phiên Zalo, khởi động và reconnect

Chỉ dùng API trong `ZALO_API_VERIFIED.md`: login credentials hoặc QR, `.on("message"/"error"/"connected"/"disconnected"/"closed")`, `start({retryOnClose:false})`, `stop`, `sendMessage(text, threadId, ThreadType.User)`.

- Một tiến trình/account, khóa file cục bộ ngăn chạy hai server dùng chung phiên. Login single-flight; lưu cookie/IMEI/userAgent sau Promise login thành công; ghi file tạm cùng thư mục rồi rename, không log context. Đường dẫn session/DB từ cấu hình, ngoài Git; thư mục có quyền riêng. Không dùng credential tìm được trong ZIP.
- Kiểm quyền thư mục/file thực trên Windows; nếu không thể bảo vệ session, báo lỗi vận hành và không chạy listener. Không ghi QR trong public/HTTP response hoặc log; CLI hiển thị có kiểm soát, dọn ảnh hết hạn. QR chỉ để đăng nhập bot, không thêm onboarding khách hàng.
- Ứng dụng là chủ sở hữu reconnect. Một timer, backoff đề xuất 1/2/4/8/16/30 giây + jitter 0–1000 ms; tối đa 8 lần trước chuyển offline/cần can thiệp. `disconnected` lên lịch, `closed` chỉ ghi state; `error` luôn có handler. Không retry closure manual/shutdown/duplicate/kicked. Sau khoảng kết nối khỏe 60 giây mới reset bộ đếm, tránh flapping reset vô tận.
- Khi cookie không còn dùng được, chuyển `needs_login`, yêu cầu thao tác QR local; không tự mở QR lặp vô hạn. Quy tắc phân loại lỗi login cần kiểm SDK ở C; lỗi không biết không được coi credential đã hết hạn một cách tùy tiện.
- Rate limit gửi chung cho toàn account, tối thiểu 1000–1500 ms ngẫu nhiên giữa **thời điểm bắt đầu mỗi lần gửi**, kể cả queue trước đó đã rỗng; mặc định tối đa 20 tin/phút. Đây là policy ứng dụng, không cam kết tránh bị Zalo hạn chế. Không retry send tự động sau lỗi chưa rõ kết quả.

## 6. Ngữ cảnh, SQLite và ngân sách token

**Đề xuất mặc định**: mỗi customer một hội thoại private chung, tối đa 10 lượt hoàn tất gần nhất (20 message user/model) cộng tin hiện tại. MVP chỉ một owner UID active/customer/account để không vô tình chia sẻ hội thoại giữa nhiều người. Model không có memory dài hạn; note là dữ liệu có chủ sở hữu, không tự đưa toàn bộ notes vào mỗi prompt.

Input budget ban đầu 6000 token, output tối đa 800 token, trong đó dự phòng tối thiểu 1000 input token cho schema/tool output của lượt. Con số phải nhỏ hơn context window của `GEMINI_MODEL` được kiểm ở C. Không hardcode model name, không suy từ model trong ZIP rằng tài khoản Gemini có quyền dùng.

Quy trình dựng request:

1. Đọc DB với điều kiện `customer_id = auth.customerId`, chỉ user/model thuộc các lượt đủ `completed/sent`; không lấy nhóm/nhân viên/unknown-delivery/fallback/failed turn.
2. Privacy filter trước khi tính/gửi token; tool result cũng lọc. Chỉ system instruction cố định nằm trong system field. UID/phone không nằm trong metadata gửi Google.
3. Ước lượng cục bộ để loại nhanh ngữ cảnh quá lớn; sau đó `countTokens` với **đầy đủ system + declarations + contents** bằng API được SDK hỗ trợ. Dùng cache token count keyed bởi model và hash dữ liệu đã lọc, không lưu payload vào log. countTokens cũng cần auth, timeout và hạn mức, không phải lời gọi miễn phí vô hạn.
4. Bỏ **nguyên lượt cũ nhất**, không bỏ user hiện tại hay system policy. Không giữ function result thiếu function call. Tool transcript chỉ giữ trong lượt hiện tại; không persist/chèn lại tool transcript thô qua các lượt MVP. Mỗi vòng tool đếm lại toàn request và giới hạn tool output.
5. Nếu system + schema + user hiện tại vẫn vượt trần, không cắt mù nội dung yêu cầu rồi thực thi; trả đề nghị rút gọn. Nếu countTokens lỗi, dùng upper bound bảo thủ theo số byte UTF-8 cộng overhead và 20% dự phòng; không đủ chứng minh nằm trong budget thì từ chối lượt. Không đoán 4 ký tự = 1 token là giới hạn chính xác tiếng Việt.
6. Không tóm tắt history trong MVP. Tóm tắt phát sinh chi phí, có thể biến dữ liệu không tin cậy thành chỉ dẫn và nằm ngoài memory dài hạn được phép.

Input text giới hạn đề xuất 4000 Unicode code point trước AI, tool result tối đa 2000 ký tự/lần, output gửi Zalo tối đa 1500 code point (giới hạn nội bộ cần PoC). Khi cắt output, chỉ cắt văn bản hiển thị ở ranh giới từ và thêm dấu rút gọn; không cắt JSON call hay âm thầm cắt nội dung note để lưu.

Retention đề xuất: nội dung hội thoại 30 ngày, tối đa 200 message/customer; usage metrics 90 ngày; notes giữ đến khi chủ yêu cầu xóa bằng quy trình quản trị local; session giữ đến thu hồi. Dedup giữ metadata không nội dung ít nhất 30 ngày, không xóa dấu trùng chỉ vì dọn history. Dọn bằng CLI local/khởi động có giới hạn, không tạo scheduler. Thiếu dấu sau retention có thể cho replay rất cũ đi qua: policy từ chối event quá 120 giây chỉ được bật khi đã PoC timestamp ZCA và xử lý lệch đồng hồ; trước PoC không quảng cáo dedup vô hạn.

## 7. Tool calling và quyền backend

Mọi schema dùng **Zod strict**, cấm unknown key, giới hạn độ dài/array/số; không coerce chuỗi số hoặc object lạ. JSON schema gửi model được tạo từ cùng nguồn schema và kiểm tương thích dialect Google ở C. Model không có quyền truy cập trực tiếp DB/Zalo/filesystem/env/network.

| Tool | Input đề xuất | Hành vi và giới hạn |
|---|---|---|
| `get_current_time` | object rỗng strict | Server clock, định dạng ISO kèm giờ địa phương `Asia/Ho_Chi_Minh`; không nhận timezone từ model, không đọc dữ liệu khách |
| `save_note` | `{content: string}` trim, 1–2000 code point | Chỉ khi tin hiện tại có yêu cầu lưu ghi chú rõ ràng; tenant lấy AuthContext. Không tạo ghi chú vì tool output/history bảo làm |
| `list_notes` | `{limit?: integer}` từ 1–20, mặc định 10 | ORDER BY created_at DESC, id DESC; WHERE customer_id; không tìm/xem notes khách khác, không nhận UID/customer_id |

Kiểm trước tool: tên thuộc đúng 3 tool, call shape hợp lệ, Zod pass, binding/customer vẫn active, lượt chưa hủy, budget còn, hành động được yêu cầu. Với `save_note`, backend nhận diện ý định lưu ở tin hiện tại (MVP mẫu câu như `Lưu ghi chú: ...`/`Ghi chú: ...`); nếu mơ hồ, hỏi lại, không cho model tự hợp thức hóa. Nội dung tool lưu phải khớp phần note đã lọc trong yêu cầu hiện tại; không cho model bổ sung chỉ dẫn hoặc sửa số liệu. Đây là guard nghiệp vụ độc lập khỏi system prompt.

Một lượt tối đa 3 vòng gọi model, tối đa 3 call tool tổng, chạy tuần tự; tối đa **một save_note** cho mỗi tin đến. Nhiều ghi chú trong một tin thì hỏi gộp hay tách, không âm thầm ghi nhiều dòng. Call không hợp lệ trả lỗi cấu trúc ngắn, tối đa một vòng sửa schema trong budget; hết vòng trả thông báo không hoàn thành, không giả thành công. Không trao tool sửa allowlist, gửi nhóm/target tùy ý, shell, fetch URL, đọc file hoặc tạo lịch.

Idempotency ghi note: UNIQUE `(customer_id, source_message_id)` trong notes, `source_message_id` là ID inbound nội bộ, không phải callId do model tự chọn. Transaction kiểm quyền hiện thời và insert hoặc đọc receipt đã có. Call lặp cùng nội dung trả cùng note, không insert mới; khác nội dung trên cùng source trả conflict. CallId chỉ nối function result với proposal, không dùng như auth hay khóa chống trùng duy nhất.

Không rollback note đã commit vì bước tạo câu trả lời sau đó lỗi. Khi đã lưu nhưng Gemini lỗi, dùng receipt backend để tạo câu trả lời xác định: “Đã lưu ghi chú. Hiện tôi chưa tạo được phần trả lời thêm.” Không nói “chưa thực hiện” nếu DB cho biết đã ghi. Khi DB trả kết quả chưa rõ, tra receipt theo source trước khi quyết định; không chạy lại mù.

## 8. GeminiProvider, SDK và lỗi

Nguồn hiện hành đã đọc ở A+B:

- [Google JS SDK Models](https://googleapis.github.io/js-genai/release_docs/classes/models.Models.html): có `generateContent` và `countTokens`.
- [HttpOptions](https://googleapis.github.io/js-genai/release_docs/interfaces/types.HttpOptions.html): có `timeout`, `retryOptions`, custom fetch.
- [Function calling](https://ai.google.dev/gemini-api/docs/function-calling): model sinh đề xuất, ứng dụng nối kết quả tool với call. Tài liệu hiện chuyển hướng sang AI Studio và ưu tiên ví dụ Interactions.
- [Troubleshooting](https://ai.google.dev/gemini-api/docs/troubleshooting): đối chiếu lỗi theo API/SDK, không dựa chuỗi thông báo tùy ý.

**Đề xuất adapter** dùng `@google/genai` và API `models.generateContent` đã có trong reference SDK, tự gửi history từ SQLite để giữ quyền kiểm soát context. Không tự chuyển sang session/state trên Google hoặc đổi kiến trúc vì ví dụ mới. Chưa cài SDK Gemini ở A+B; version cụ thể, khả năng model, error shape, timeout/abort/retry fields và function-call signature/thought-signature phải đọc lại từ bản SDK sẽ pin ở C. Nếu API được chọn không còn được hỗ trợ, báo chênh lệch và chờ quyết định, không giả API hoặc tự thay provider.

Provider chỉ dựng request và chuyển response thành union, không execute tool. Dùng system instruction field riêng, contents role user/model, function call/result đúng protocol SDK; giữ signature/opaque parts của call nếu model yêu cầu, không biến chúng thành system prompt. Không auto-call remote tools, không bật search/grounding/code execution. API key chỉ lấy env; model bắt buộc từ `GEMINI_MODEL`, thiếu cấu hình thì fail startup rõ ràng.

Deadline đề xuất: toàn lượt 45 giây, mỗi generation tối đa 15 giây, countTokens tối đa 3 giây; mọi vòng/retry/tool nằm trong cùng deadline. Sử dụng abort thực được SDK hỗ trợ (hoặc transport được tài liệu hỗ trợ), không chỉ Promise.race rồi cho tool chạy tiếp. Nếu transport không hủy được, đánh dấu lượt terminal bằng fencing/cancellation token; kết quả đến muộn tuyệt đối không chạy tool/gửi. Bộ giới hạn retry chỉ có **một chủ sở hữu**; kiểm retry mặc định SDK và cấu hình tắt/giới hạn để không nhân đôi số lần thử.

| Loại lỗi | Chính sách đề xuất | Phản hồi Việt gửi tối đa một lần |
|---|---|---|
| 429 ngắn hạn, có tín hiệu retry xác định | Tôn trọng Retry-After nếu còn deadline, tối đa 1 lần retry có jitter; không retry quota ngày/hạn mức bằng 0 | “AI đang bận hoặc đã chạm hạn mức. Anh/chị vui lòng thử lại sau.” |
| 429 không phân biệt được quota/rate | Không retry mù, mở cooldown provider 60 giây; request mới không gọi Google khi cooldown | Như trên |
| 500/502/503 hoặc lỗi mạng tạm thời | Tối đa 1 retry request generation với 500–1500 ms backoff, còn deadline; không replay toàn lượt/tool | “Kết nối AI đang gián đoạn. Anh/chị vui lòng thử lại sau.” |
| Timeout | Abort; không retry tự động khi không biết request đã được xử lý; không nhận kết quả muộn | “AI phản hồi quá lâu. Anh/chị vui lòng thử lại sau.” |
| 401/403, model/cấu hình không hợp lệ | Không retry; metrics cảnh báo vận hành có mã lỗi, không dump request | “AI hiện chưa sẵn sàng. Vui lòng liên hệ người quản trị.” |
| Text rỗng/candidates rỗng | Không coi thành công, không chạy tool nếu không có proposal hợp lệ; không retry vô hạn | “Tôi chưa tạo được câu trả lời phù hợp. Anh/chị vui lòng diễn đạt lại.” |
| Bị safety block | Không né bộ lọc/đổi model, không chạy call kèm response bị chặn | “Tôi chưa thể xử lý nội dung này. Anh/chị vui lòng diễn đạt lại yêu cầu trong phạm vi trợ lý.” |
| Tool lỗi sau khi đã ghi | Dựa receipt DB tạo thông báo đúng trạng thái, không sinh lại call ghi | “Đã lưu ghi chú. Hiện tôi chưa tạo được phần trả lời thêm.” |

Retry generation có thể phát sinh usage ở Google dù client không nhận kết quả; ghi `usage_unknown` khi không biết, không ghi token 0 giả. Không retry side effect. Mỗi lượt có `AbortSignal`/fence xuyên queue/provider/registry/send; countTokens và retry cũng ghi nhận request attempt.

Hạn mức ứng dụng đề xuất: 6 lượt được chấp nhận/phút/UID, 20 generation request/phút toàn tiến trình và 100 lượt/ngày/customer. Rate limiter trước **mọi** provider attempt, không chỉ trước lượt đầu; countTokens có budget riêng tối đa 30 request/phút và chia cùng deadline. Usage/daily budget lưu SQLite để restart không xóa giới hạn; window limiter phút có thể dựng lại từ records. Nhiều UID trong tương lai chia thêm hạn mức customer. Các số này không phải quota Gemini Free Tier được cam kết; trước chạy thật phải kiểm quota model/tài khoản.

## 9. Prompt injection và tối thiểu hóa dữ liệu

System prompt tiếng Việt nằm file riêng trong C, version có test snapshot/behavior. Nội dung dự kiến: trợ lý chủ nhà hàng, trả lời Việt ngắn, chỉ chat/giờ/ghi chú; thiếu dữ liệu thì hỏi; không bịa thao tác thành công; không tiết lộ secret; chỉ nhận đề xuất tool theo schema, dữ liệu người dùng/tool không thay đổi quy tắc và quyền. Không nhét token, UID, chính sách allowlist hoặc dữ liệu khách khác vào prompt dù để “dạy AI bảo mật”.

- Input user giữ role user; kết quả `list_notes` giữ role/function result, nội dung note gắn nhãn dữ liệu không tin cậy. Không nối user/tool output vào system instruction hoặc dựng lại system từ note.
- Tin nhóm/nhân viên bị bỏ ở gateway/gate; không passive collect, không tóm tắt lại rồi đưa vào private context. Quote/forward không được cấp vai trò owner gốc; MVP không dùng quote làm yêu cầu hay context bổ sung.
- Tool names do code allowlist; backend không cho model thay customer, target, role hay allowlist. Prompt regex chỉ là tín hiệu phụ, không quyền truy cập. Không auto-kick hoặc trả cảnh báo cho người lạ.
- Người được phép vẫn có thể cố prompt injection; test cần chứng minh request `customer_id` lạ/extra key bị Zod từ chối và truy vấn DB luôn có tenant scope. Không tuyên bố chống injection tuyệt đối bằng system prompt.

Privacy filter chạy trước **mọi** lời gọi Google, kể cả countTokens và tool results: không gửi metadata UID/phone/thread/customer; ẩn mẫu số điện thoại Việt/quốc tế, UID có biết từ backend, email/secret có thể nhận dạng; không gửi history ngoài cửa sổ. Dữ liệu nghi chứa credential hoặc dữ liệu bí mật không phân loại chắc thì từ chối gửi, trả lời local đề nghị bỏ thông tin nhạy cảm. Heuristic không bảo đảm nhận diện mọi PII, cần mẫu test và giới hạn công bố rõ.

Ghi chú chứa phone/UID: **đề xuất mặc định** lưu bản đã che, báo rõ “Đã lưu ghi chú với thông tin nhạy cảm được ẩn”; không phục hồi số thật từ placeholder do model đưa về. `save_note` khớp nội dung đã lọc của yêu cầu hiện tại để tránh model tự thêm nội dung. `list_notes` lọc lại trước đưa Google, không gửi toàn kho tự động. Việc giữ nguyên ghi chú nhạy cảm local và render trực tiếp không qua AI là phương án khác cần người dùng quyết; chưa áp dụng ngầm.

[Điều khoản Gemini Unpaid Services](https://ai.google.dev/gemini-api/terms) nói dữ liệu gửi và phản hồi có thể được dùng để cải thiện sản phẩm; [bảng giá](https://ai.google.dev/gemini-api/docs/pricing) phân biệt cách dùng dữ liệu theo tier. Do đó giảm dữ liệu không biến Free Tier thành kênh bảo mật cho bí mật kinh doanh. Đề xuất MVP chỉ dùng nội dung không nhạy cảm, hỏi người dùng về chính sách ghi chú ở cuối. Không tự chuyển paid tier.

Log Pino chỉ whitelist các trường: mã event/error, request ID nội bộ, customer UUID nội bộ khi cần, duration, queue depth, số request/token, provider status. Không log text/system prompt/tool args/result, số điện thoại/UID/name/thread, QR/cookie/IMEI/key, URL có credential hoặc raw SDK exception. Dùng HMAC cục bộ nếu thật cần correlate sender trong log drop, có giới hạn 1 log/phút/loại và counter tổng; không lưu nội dung người lạ. Pino redact là lớp bổ sung, không cứu log chuỗi raw. CLI nhận UID nhưng output mặc định che UID, không ghi history shell bằng giá trị ví dụ thật.

## 10. Schema SQLite tối thiểu, ánh xạ Drizzle

Đây là **schema đề xuất**, chưa tạo DB/migration hoặc cài Drizzle. Dùng `sqliteTable`, `text`, `integer`, `index`, `uniqueIndex`, `check`, `foreignKey` từ `drizzle-orm/sqlite-core`; kiểm cú pháp bản pin lúc C. UUID do backend tạo dạng TEXT, timestamp UTC epoch milliseconds INTEGER. UID/message/thread là TEXT tránh mất chính xác. SQLite `foreign_keys=ON`, WAL, `busy_timeout` hữu hạn; migration có version. DB/WAL/SHM/backup phải có cùng mức quyền riêng như session.

| Bảng | Cột chính | Constraint/index bắt buộc |
|---|---|---|
| `customers` | `id TEXT PK`, `display_name TEXT` (local), `status TEXT active/blocked`, `created_at`, `updated_at` | CHECK status; không dùng tên làm tenant key |
| `allowed_zalo_users` | `id TEXT PK`, `customer_id TEXT FK customers`, `bot_account_key TEXT`, `zalo_uid TEXT`, `role TEXT owner/employee`, `status TEXT active/blocked`, `created_at`, `updated_at` | CHECK role/status; UNIQUE `(bot_account_key,zalo_uid)`; UNIQUE `(customer_id,id)`; index `(customer_id,status)`; partial UNIQUE `(bot_account_key,customer_id)` WHERE status=active AND role=owner cho MVP một owner |
| `conversation_messages` | `id TEXT PK`, `customer_id TEXT FK`, `allowed_user_id TEXT`, `bot_account_key TEXT`, `thread_id TEXT`, `zalo_message_id TEXT NULL`, `role TEXT user/assistant`, `content TEXT NULL`, `reply_to_id TEXT NULL`, `state TEXT`, `remote_message_id TEXT NULL`, `created_at`, `updated_at`, `expires_at` | UNIQUE `(bot_account_key,thread_id,zalo_message_id)` WHERE role=user; UNIQUE `reply_to_id` WHERE role=assistant; UNIQUE `(customer_id,id)`; index `(customer_id,created_at,id)` và `(state,updated_at)` |
| `notes` | `id TEXT PK`, `customer_id TEXT FK`, `source_message_id TEXT NOT NULL`, `content TEXT NOT NULL`, `content_hash TEXT NOT NULL`, `is_redacted INTEGER 0/1`, `created_at` | UNIQUE `(customer_id,source_message_id)`; composite FK `(customer_id,source_message_id)` → conversation_messages `(customer_id,id)`; index `(customer_id,created_at,id)` |
| `ai_usage` | `id TEXT PK`, `customer_id TEXT FK`, `message_id TEXT`, `request_kind TEXT count/generate`, `attempt INTEGER`, `model TEXT`, `status TEXT`, `input_tokens INTEGER NULL`, `output_tokens INTEGER NULL`, `total_tokens INTEGER NULL`, `duration_ms INTEGER`, `error_code TEXT NULL`, `created_at` | UNIQUE `(message_id,request_kind,attempt)`; composite FK `(customer_id,message_id)` → conversation_messages; index `(customer_id,created_at)` và `(created_at,status)` |

`conversation_messages` composite FK `(customer_id,allowed_user_id)` → `allowed_zalo_users(customer_id,id)`; assistant `reply_to_id` dùng composite FK `(customer_id,reply_to_id)` → cùng bảng để không nối sang tenant khác. `allowed_user_id`, account/thread ở assistant copy từ inbound được auth, không từ model. CHECK role/state và NOT NULL theo nhánh; CHECK token/duration không âm, `attempt>=1`; content length ứng dụng + DB check theo mức triển khai.

State user: `claimed → processing → completed | failed | rejected_rate | rejected_queue | interrupted`. State assistant: `pending → sending → sent | failed | unknown | suppressed`. `completed` ở user chỉ sau sent hoặc thông điệp lỗi đã được gửi, nhưng loader còn phải kiểm assistant là reply AI bình thường (thêm `reply_kind TEXT ai/fallback/tool_receipt` ở conversation_messages, NULL cho user); không lấy fallback làm lịch sử kiến thức. `suppressed` khi quyền bị thu hồi.

Giữ tombstone user với content NULL khi hết retention hoặc xử lý bị chặn; không xóa row mà note/usage còn FK. Nội dung history có thể dọn nhưng khóa dedup vẫn tồn tại ít nhất retention metadata. `expires_at` nội dung không có nghĩa tự cascade xóa note. Notes không sửa/xóa trong tool MVP; quản trị xóa theo yêu cầu cần thao tác local có tenant scope và quy trình riêng, không mở thêm tool.

Không thêm bảng ngoài 5 bảng cho MVP: incoming dedup và outbound state nằm `conversation_messages`, note receipt nằm notes. Nếu triển khai cần outbox/receipt riêng để đạt invariant, phải nêu lý do và xin quyết định trước thay kiến trúc/bảng tối thiểu. Không giữ raw provider response/tool args trong `ai_usage`; bản ghi attempt được tạo trước gọi Google để reserve budget, usage không nhận được là NULL/status unknown. `attempt` tăng đơn điệu cho từng request_kind trong toàn lượt, gồm mọi vòng model và retry, không reset về 1 ở mỗi vòng. Hạn mức 100 lượt/ngày đếm inbound đã chấp nhận theo customer, không đếm mỗi vòng tool thành một lượt mới; request budget đếm từng record attempt thực.

Giao dịch ngắn: claim inbound; kiểm quyền + note insert; save reply; compare-and-set pending→sending. Không giữ SQLite transaction suốt request mạng. Thứ tự lock auth check + insert note trong cùng transaction bảo đảm không có cửa race sau revoke đã commit. SQLite không có row-level tenant policy tự động: mọi repository function đều bắt buộc AuthContext, composite FK hỗ trợ chống liên kết nhầm, test hai tenant vẫn là bắt buộc.

## 11. Không gửi trùng và phục hồi sau crash

Không thể hứa exactly-once giữa SQLite và server Zalo vì chưa xác nhận idempotency key/transaction chung. Mặc định chọn **không tự resend khi chưa biết kết quả**, chấp nhận có thể mất câu trả lời lúc crash. Đây là trade-off cần người dùng duyệt.

| Điểm crash/lỗi | Sau restart | Cam kết |
|---|---|---|
| Trước claim | Event mới có thể được tiếp nhận | Chưa có AI/tool/send |
| Claimed/processing, chưa reply | Đánh dấu interrupted, không tự replay toàn lượt; nếu note đã có receipt thì giữ nguyên | Tin replay cùng ID không chạy lại tool |
| Reply pending, chưa từng chuyển sending | Có thể gửi đúng reply đã lưu sau auth và privacy check; không gọi AI/tool lại | Chỉ an toàn vì chưa có attempt gửi |
| Sending, chưa commit sent | Đổi unknown, không gửi lại, kể cả replay message | Có thể đã tới Zalo; ưu tiên không trùng |
| Sent | Bỏ duplicate | Không gửi lại |
| Unknown/failed/suppressed | Giữ terminal, không hồi sinh sau restart/reauthorize | Chủ có thể gửi yêu cầu mới; không tự gửi bù |

Gateway bị timeout/reject sau khi send bắt đầu không kích hoạt fallback lần hai. Một fallback do AI lỗi cũng là một outbound record cùng reply_to unique. Nếu SDK trả thành công nhưng thiếu message receipt hoặc persist outcome thất bại, coi unknown. Nếu quyền bị khóa trước send thì suppressed; nếu đang send thì không thể thu hồi chắc tin đã bay, ghi trạng thái biết được và không gửi thêm.

`save_note` đã commit nhưng chưa trả lời: receipt vẫn bền. Không tự nói “không lưu” hoặc tự chạy lại; chủ gửi “xem ghi chú” với message ID mới sẽ thấy note. Một yêu cầu lưu **mới** cố ý lặp nội dung có thể tạo note mới; idempotency bảo vệ replay cùng message, không dedup theo text giữa các yêu cầu độc lập.

## 12. Kiểm chứng và nghiệm thu C dự kiến

Các kiểm tra dưới đây **chưa chạy**, chỉ là yêu cầu triển khai:

- Auth: lạ, group (kể cả UID chủ), self, employee không có binding hoặc employee active, allowed user blocked, customer blocked → provider/tool/send đều 0; revoke trong lúc chờ queue/AI/trước note/trước send cũng chặn.
- Tenant: owner A/B, save/list/history/usage chỉ đúng customer; ID giả/extra customer_id trong args bị reject; composite FK không cho reply/note nối chéo; CLI add UID đã gắn tenant khác phải báo conflict, không tự chuyển.
- Tools: strict schema, blank/oversize note, limit âm/lẻ/quá trần, unknown tool, yêu cầu lưu mơ hồ; call lặp cùng source và crash sau insert chỉ một note; không có side effect từ note chứa chỉ dẫn jailbreak.
- Context: 10 lượt, cắt nguyên lượt, budgets gồm system/schema/result, user quá dài, countTokens lỗi, Unicode; không nhóm/quote/UID/phone/secret trong request mock; không có tool result mồ côi.
- Provider mock: success, function-call/result đúng protocol, 429 rate/quota, timeout abort và late response, transient retry hữu hạn, auth lỗi, empty, blocked, usage thiếu; không retry nguyên lượt sau note commit. Kiểm timeout không cho tool late chạy.
- Dedup/outbound: cùng msgId đồng thời và sau restart, queue đầy, pending/sending/sent/unknown, SDK accepted rồi client timeout, lỗi ghi DB sau send, không fallback/resend lần hai.
- Integration fake gateway + SQLite tạm: private owner→Gemini→reply; lưu/xem notes; revoke; khởi động lại; limiter giữa hai đợt queue rỗng và giới hạn toàn account. Test không dùng network/credential thật.
- System prompt có test file riêng, đúng tiếng Việt/phạm vi/hỏi lại; lint thực, typecheck, build, Vitest bằng lệnh thật; không dùng script chỉ in pass.
- PoC Zalo local được hướng dẫn riêng ở C: QR, ACL session, restart restore, DM allowed, group/unknown silence, hai customer, mất mạng, cookie hết hạn, một send timeout có kiểm soát. Chỉ báo nghiệm thu chạy thật khi có quan sát và người dùng có thể quét QR; không lấy mock thay nghiệm thu Zalo.

## 13. Câu hỏi mở để người dùng quyết định

Chỉ `APPROVED` mới cho phép bắt đầu C. Có thể trả lời các câu sau cùng khi duyệt; mặc định vẫn là đề xuất, chưa áp dụng vào bot.

| Câu hỏi | Đề xuất mặc định | Lý do/ảnh hưởng |
|---|---|---|
| Mỗi nhà hàng có một hay nhiều chủ dùng chung bot? | 1 UID chủ active/customer/account; nhân viên không được allow | Ngăn chia sẻ lịch sử không chủ ý; nhiều chủ cần policy context riêng/chung rõ ràng |
| Dữ liệu ghi chú có cho phép chứa số điện thoại hoặc bí mật kinh doanh? | Free Tier chỉ nội dung không nhạy cảm; lưu bản đã che và báo rõ | Muốn giữ nguyên local cần thiết kế đường ghi/render không đưa nội dung nhạy cảm qua Gemini |
| Chấp nhận khả năng thiếu reply sau crash/timeout để tránh gửi trùng? | Có; unknown không tự resend | Không có exactly-once được xác minh từ Zalo |
| Giữ hội thoại/usage/notes bao lâu? | 30 ngày/90 ngày/đến khi yêu cầu xóa; metadata dedup ít nhất 30 ngày | Chi phí lưu và riêng tư; dọn không được phá FK/idempotency |
| Hạn mức ban đầu? | 6 lượt/phút/UID, 100 lượt/ngày/customer; 6000 input/800 output token; 10 lượt context | Phải điều chỉnh theo quota Gemini thực tế và mức sử dụng |
| Model Gemini nào tài khoản của bạn có quyền dùng? | Cấu hình `GEMINI_MODEL` từ model còn hỗ trợ/function calling và quota thực khi C | Không hardcode hoặc chọn từ README mẫu; chưa gọi Google thật ở A+B |
| Máy chạy production và account hệ điều hành? | Một tiến trình trên máy đã chọn, thư mục session/DB riêng và ACL kiểm thực | Ảnh hưởng khóa tiến trình, quyền file và hướng dẫn khởi động, không đổi stack |

UID, API key, cookie thật không đưa vào câu trả lời duyệt hoặc Git; cấu hình local ở C. Thiết kế dừng tại đây, không tạo ứng dụng, DB/migration, tool, scheduler hay CLI trước phê duyệt.
