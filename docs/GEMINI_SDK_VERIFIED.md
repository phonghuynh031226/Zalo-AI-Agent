# Gemini SDK được dùng ở giai đoạn C

Kiểm tra ngày 26/11/2026. Pin `@google/genai@3.6.1` trong `apps/server/package.json` và lockfile. Không hardcode model: `GEMINI_MODEL` bắt buộc, API key chỉ lấy từ `GEMINI_API_KEY` local. Đã có phép thử tổng hợp với key local ở mục chẩn đoán bên dưới; không dùng dữ liệu khách.

## Nguồn và contract

- [Models reference](https://googleapis.github.io/js-genai/release_docs/classes/models.Models.html): `models.generateContent`, `models.countTokens`.
- [GenerateContentConfig](https://googleapis.github.io/js-genai/release_docs/interfaces/types.GenerateContentConfig.html): `systemInstruction`, `tools`, `abortSignal`, `maxOutputTokens`, `httpOptions`.
- [HttpOptions](https://googleapis.github.io/js-genai/release_docs/interfaces/types.HttpOptions.html): timeout/retry; types bản cài có custom fetch để kiểm serializer offline.
- [Rate limits](https://ai.google.dev/gemini-api/docs/rate-limits): RPM/TPM/RPD phụ thuộc model/project/tier; xem hạn mức thực trong AI Studio. Không có một con số Free Tier dùng đúng cho mọi model.
- [Function calling](https://ai.google.dev/gemini-api/docs/function-calling): model đề xuất, backend validate/authorize/execute. App tắt automatic function calling; chỉ một proposal/lượt, kết quả 3 tool được backend render trực tiếp, không gọi model tiếp với nội dung note.

Đã đối chiếu file `apps/server/node_modules/@google/genai/dist/genai.d.ts`: `GenerateContentConfig`, `CountTokensConfig`, `HttpRetryOptions`, `GoogleGenAIOptions`. Retry mặc định SDK có thể lên 5 attempts theo types; app đặt rõ `attempts: 1`, chỉ lớp provider tự thử lại tối đa một lần cho 500/502/503 hoặc lỗi mạng đã nhận diện (không phải mọi TypeError). 429 không retry mù, cooldown 60 giây. Timeout abort client và bỏ response muộn; không thể hủy chắc phần xử lý đã tới dịch vụ.

## Khác biệt quan trọng giữa types và runtime

`CountTokensConfig` khai báo `systemInstruction/tools`, nhưng serializer `countTokensConfigToMldev` trong `dist/node/index.mjs` của **3.6.1** từ chối hai trường này với Developer API dùng API key. Chỉ types là chưa đủ xác minh khả năng dùng.

Ứng dụng vì vậy gọi `countTokens` với **chỉ contents** (không system/tools). Orchestrator cộng upper bound bảo thủ theo byte UTF-8 cho system prompt, JSON declarations và overhead trước so với `INPUT_TOKEN_BUDGET`. Khi đếm thất bại do mạng, chỉ dùng bound local nếu toàn request vẫn nằm dưới trần; quota/timeout/configuration không bị bỏ qua. Test `SDK serializer thật chạy được với Developer API qua fetch mock offline` chạy đúng serializer đã cài, không chỉ giả `models.countTokens`.

## Hạn mức nội bộ

Mặc định: `USER_RPM=10`, `USER_DAILY_LIMIT=100`; provider chung `PROVIDER_RPM=20`, `PROVIDER_DAILY_LIMIT=500`. Cả count/generate và retry đều reserve một record request trước gọi Google, giữ qua restart. Một lượt chat thường cần ít nhất hai request (count + generation). Các số là guard ứng dụng, **không phải cam kết quota Google**; chỉnh thấp hơn nếu model/project có quota nhỏ. Ngày nội bộ reset 00:00 Việt Nam; không trùng cách reset quota RPD của Google, xem docs Google cho quota dịch vụ.

Usage generation lưu số token nhận được; khi timeout/network không nhận usage thì NULL/status lỗi hoặc unknown, không ghi 0 giả. Count record là số token đo của contents, không được diễn giải là token đã tính tiền generation. Log chỉ metrics/mã lỗi/ID nội bộ, không request/response/exception thô.

## Phần cần kiểm thử thật

Model được chọn có hỗ trợ text + function calling, quota của project, blocked response thực, latency, số token theo model. Các bài test hiện tại dùng SDK + fetch giả hoặc provider giả; không thay phép thử với key thật trong [MANUAL_TEST.md](MANUAL_TEST.md).

## Chẩn đoán generation, function calling và thinking — 26/11/2026

### Bằng chứng lỗi thực và giới hạn kết luận

Đã gọi trực tiếp SDK với key/model trong `.env` local, chỉ dùng câu chào tổng hợp + system prompt/tool của bot và SQLite `:memory:` để lấy declarations. Không đọc session/UID/tin nhắn/ghi chú khách, không khởi động Zalo. Chỉ xuất metadata đã lọc, không lưu raw response/exception. Lần đầu dùng trần 800, không chỉnh thinking: AbortError sau timeout 15 giây. Lần đối chiếu tiếp dùng LOW/4096: countTokens thành công (~2519 ms), generateContent trả HTTP **503**, Google **UNAVAILABLE**, SDK **ApiError** (~1515 ms). Đây là lỗi dịch vụ, không phải lỗi mạng được xác nhận. Không có log gốc đầy đủ để khẳng định mọi lần lỗi trước của người dùng đều là 503.

Nguyên nhân gắn nhãn sai đã xác định trong code: mọi exception ngoài 400/401/403/404/429 và ProviderError đều rơi vào `network`, gồm 503 và lỗi serializer cục bộ. Bản sửa giữ `ApiError.status`, chỉ parse JSON `ApiError.message` trong bộ nhớ để lấy `error.status` thuộc allowlist; không ghi message/body/stack/cause. Lỗi SDK chưa biết thành `sdk_error`, không retry như mạng. Không thay model hay API key để né lỗi dịch vụ.

| Tín hiệu | code ứng dụng |
|---|---|
| HTTP 400 | invalid_argument |
| HTTP 401 / 403 / 404 | authentication / permission_denied / not_found |
| HTTP 429 | quota |
| HTTP 5xx | server_error |
| HTTP 408; AbortError/TimeoutError; deadline nội bộ | timeout |
| HTTP 4xx khác | http_error |
| fetch failed TypeError hoặc mã transport đã cho phép | network |
| lỗi cục bộ chưa xác định | sdk_error |

HTTP status được ưu tiên hơn dấu hiệu transport. Chỉ retry tối đa một lần cho 500/502/503 hoặc mạng đã nhận diện; không retry 400/401/403/404/429, timeout, TypeError lập trình hoặc kết quả gửi Zalo chưa rõ. Mỗi attempt vẫn reserve quota riêng. Log `ai_usage` gồm requestKind, httpStatus/googleStatus/sdkErrorClass khi có; `ai_failed` giữ metadata cuối. Không tự bịa status nếu không nhận HTTP. Token không biết vẫn là NULL trong DB, -1 trong log.

### Nguồn đã đọc và cách áp dụng

- [SDK FunctionDeclaration](https://googleapis.github.io/js-genai/release_docs/interfaces/types.FunctionDeclaration.html): dùng `tools[].functionDeclarations`, `name`, `description`, `parametersJsonSchema`; không trộn `parameters` với `parametersJsonSchema`. Tham số là object schema; hàm không tham số có thể bỏ khai báo parameters. SDK 3.6.1 serialize được toàn bộ schema Zod hiện tại qua fetch mock; chưa có bằng chứng server từ chối schema, nên không thay schema suy đoán.
- [SDK ThinkingConfig](https://googleapis.github.io/js-genai/release_docs/interfaces/types.ThinkingConfig.html): generateContent dùng `config.thinkingConfig.thinkingLevel` và `includeThoughts`. Đã đối chiếu thêm `dist/genai.d.ts` và serializer `dist/node/index.mjs` của package cài, không suy contract chỉ từ bản latest.
- [Gemini 3.8 Flash](https://aistudio.google.com/docs/whats-new-gemini-3.8): mặc định medium, hỗ trợ low/medium/high; minimal không được hỗ trợ. LOW phù hợp chat cần độ trễ thấp. Dùng thinking level cho model này, không đặt thinkingBudget cùng lúc. Các ví dụ Interactions trên trang không được chép sang payload generateContent.
- [Thinking](https://aistudio.google.com/docs/thinking): max output token bao gồm suy luận; trần nhỏ có thể cắt hết phần trả lời. `includeThoughts:false` chỉ ẩn bản tóm tắt suy luận, không vô hiệu hóa thinking.
- [GenerateContent API](https://aistudio.google.com/api-reference/generate-content): `Part.thoughtSignature` là metadata opaque, `maxOutputTokens` thuộc generation config. Ứng dụng vẫn dùng generateContent, không chuyển sang Interactions.
- [Google Cloud thought signatures](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/thinking/thought-signatures): khi nối tiếp vòng function calling trên Gemini 3, phải trả nguyên Part/signature cần thiết trong lịch sử; thiếu signature bắt buộc có thể gây 400. Đây là tài liệu Cloud, đối chiếu cấu trúc generateContent với API Developer ở trên, không suy quota hay state server dùng chung.
- [SDK errors source](https://github.com/googleapis/js-genai/blob/main/src/errors.ts): đối chiếu bản cài 3.6.1: ApiError có status số; `throwErrorIfNotOK` lưu body lỗi JSON trong message. Cần lọc thay vì log exception thô.

Pipeline hiện tại kết thúc lượt tool bằng kết quả backend render, không gửi lại functionCall/functionResponse lên Google; nội dung ghi chú không vào Gemini/history. Vì vậy thiếu signature ở bước trả kết quả tool **không giải thích lần generation đầu tiên** đang khảo sát. Chưa triển khai vòng tool nhiều bước. Nếu thêm sau này phải giữ nguyên content/Part/signature và ID call theo contract; không ghép/tự tạo signature, không chỉ lưu lại name/args rồi replay. History chat hiện tại chỉ text; không dùng làm lịch sử tiếp tục vòng tool đang mở.

### Cấu hình và quan sát token

`GEMINI_THINKING_LEVEL=low|medium|high|default`, mặc định low. `default` bỏ hẳn thinkingConfig cho model khác không nhận cấu hình này; quản trị phải kiểm model đã chọn. Mặc định mới `MAX_OUTPUT_TOKENS=4096` (tối đa cấu hình nội bộ 8000), vẫn giữ trần hiển thị câu trả lời hiện có. LOW không cam kết số token suy luận cứng hay latency. Không sửa `.env` thật: nếu đang đặt 800 thì cần tự đổi thành 4096 và thêm `GEMINI_THINKING_LEVEL=low`, build/start lại.

Log usage có thinkingTokens và finishReason đã lọc. `MAX_TOKENS` trả output_limit + fallback, không gửi văn bản/call bị cắt, không thực thi tool và không tự sinh lại. Chỉ có usage thực mới cho biết suy luận đã tiêu bao nhiêu token; không thể suy rằng mọi lỗi 503 hoặc empty đều do hết token. Probe chưa có response thành công nên chưa đo được token suy luận thực.

Tests gồm HTTP 400 và 503 đi qua SDK thật/fetch giả, HTTP phân loại chi tiết, transport/local TypeError/abort, không lộ sentinel bí mật, thinking config và tool bị cắt. Không thay thế kiểm thử Zalo thật.

## Đợt 4a đã duyệt: clock context, không tool continuation

Thay đổi theo phê duyệt người dùng: backend tạo system context gồm thời điểm xử lý Asia/Ho_Chi_Minh, thứ/ngày/tháng/năm, UTC ISO và receivedAt của tin hiện tại; cập nhật đồng hồ sau bước countTokens trước generation. Nội dung này không lưu vào history và không chứa UID/notes. Token budget cộng cả phần clock vào overhead bảo thủ. CountTokens vẫn contents-only theo serializer3.6.1 đã đối chiếu.

Một lượt nghiệp vụ chỉ gọi một generation (ngoài retry lỗi tạm thời hữu hạn có sẵn); `get_current_time` vẫn kết thúc bằng backend render khi hỏi giờ, `create_reminder` kết thúc bằng confirmation sau transaction DB. Không gửi functionResponse lên Google, không thêm vòng gọi model thứ2; vì vậy không phát sinh nhu cầu replay thoughtSignature trong4a. Nếu thiết kế sau này thật sự tiếp tục một vòng tool thì các quy tắc signature ở trên vẫn bắt buộc.

Clock context là snapshot, không bảo đảm suy luận model về mọi cách nói thời gian. Backend xác minh biểu thức ngày/giờ và nội dung nhắc đầy đủ, neo độ lệch vào receivedAt và kiểm tương lai<=365ngày tại commit. Khi đếm token/503 làm lượt chậm và lịch đã quá giờ, từ chối tạo thay vì báo thành công. History text không có timestamp cho từng câu trước, nên clarification cần lặp lại ngày/buổi hoặc độ lệch rõ ràng nếu dựa vào câu cũ; không tự dời “ngày mai”/“20 phút nữa” của câu cũ sang mốc mới. Unsupported/compound/conflicting time phải hỏi lại, không cắt một phần để tạo lịch. Unit tests xác minh clock system-only, weekday/timezone, one generation, fixed relative anchor, stale commit rejection và không nhận tool text bị lược phủ định.
