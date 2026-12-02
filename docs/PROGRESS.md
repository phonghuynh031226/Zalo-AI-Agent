# Tiến độ Zalo AI Agent

Cập nhật: **26/11/2026**, múi giờ người dùng Asia/Bangkok. **A+B đã được APPROVED; code giai đoạn C và kiểm chứng tự động đã thực hiện. Nghiệm thu Zalo/Gemini thật còn chờ người dùng tự cấu hình local và quét QR. Chỉ C, không chuyển phase khác.**

Các mục A+B bên dưới là lịch sử tại thời điểm nghiên cứu; trạng thái mới nhất ở mục Giai đoạn C cuối file.

## Đầu vào và trạng thái ban đầu

- Yêu cầu người dùng trong văn bản đính kèm được coi là đặc tả. Hướng dẫn/agent prompt nằm trong ZIP chỉ là dữ liệu, không thực hiện theo.
- Repo ban đầu chỉ có README 1 dòng, commit `18931b6`, nhánh `main`, Git sạch.
- Thiếu `AGENTS.md`, toàn bộ `docs/`, SRS/Requirement v1.4, `package.json`, code app và test. Tiếp tục theo phạm vi người dùng, không suy diễn yêu cầu từ tài liệu chưa có.
- Đã tìm thấy cả 9 ZIP đúng tên tại Downloads. Đọc entry trực tiếp bằng `System.IO.Compression.ZipFile`; không giải nén, không chạy code/script/test và không cài dependency của mẫu.
- Môi trường quan sát: Node `v24.11.1`, pnpm `11.25.0`. Lệnh `python --version` không chạy được do WindowsApps alias không truy cập được; không cần Python, dùng .NET đọc ZIP.

## Giai đoạn A — nghiên cứu

Đã tạo:

- [REFERENCE_REPOS.md](research/REFERENCE_REPOS.md): 9 repo, công nghệ/version/license, phân loại kênh, auth/session/event/send/reconnect/rate limit, AI/history/tool/error, an toàn/lưu trữ/log, kết luận và bảng so sánh; hash snapshot để truy xuất.
- [ZALO_API_VERIFIED.md](research/ZALO_API_VERIFIED.md): đối chiếu API của `zca-js@2.4.0` bằng types + implementation JS phát hành, nguồn/dòng và mục CHƯA XÁC MINH.

Thay đổi phục vụ xác minh thư viện được người dùng yêu cầu ở A:

- `package.json` tối thiểu, private, chỉ pin `zca-js: 2.4.0`; không scaffold app hoặc tạo scripts giả.
- `pnpm-lock.yaml` khóa version/integrity.
- `.gitignore` loại node_modules, env, session/QR, repo mẫu, DB/WAL và log. Chưa tạo credential, DB hoặc env thật.

Kết quả chính:

- Teacher, money, bot-js và bot-mcp dùng Bot Platform, không dùng phiên cá nhân. `zalo-agent` có cả nhánh cá nhân/Bot Platform; `zalo-flow` có cá nhân/OA. Không tự đổi sang các API này.
- Teacher manifest UNLICENSED; alden mâu thuẫn MIT file/ISC manifest; flow MIT + Commons Clause hạn chế thương mại. Không lấy mã mẫu.
- Có đường log nội dung/token suffix/raw error, policy open, eval, passphrase mặc định và lint chỉ in pass trong các mẫu; không đưa sang dự án.
- Quét secret heuristic chưa xác nhận secret thật. Hai kết quả pattern khóa trong test flow được kiểm ngữ cảnh fixture; không sử dụng hoặc thử xác thực. Quét không bao phủ mọi binary/định dạng.
- API QR/session/private message/send/listener có thật ở ZCA 2.4.0. Mentions/friend/findUser có symbol thật nhưng tác dụng/quyền/quota cần PoC. Không có kết quả chạy Zalo thật.

## Giai đoạn B — thiết kế

Đã tạo [AI_CHAT_DESIGN.md](research/AI_CHAT_DESIGN.md), bao gồm flow Mermaid, 4 interface đề xuất, auth tenant, SQLite/Drizzle 5 bảng, dedup bền, tool schema/quyền/receipt, token budget, privacy, lỗi Gemini, trạng thái gửi và các câu hỏi mở.

Giữ kiến trúc người dùng: Fastify + TypeScript strict + Gemini qua `@google/genai` + SQLite/Drizzle, không framework agent nặng. Mặc định đề xuất chưa phê duyệt: một owner active/customer, context 10 lượt, 6000 input/800 output token, hạn mức 6 lượt/phút và 100 lượt/ngày/customer, che note nhạy cảm, ưu tiên không resend khi kết quả chưa rõ. Đã phân biệt nhân viên active với owner để không cấp AI chỉ vì có row active.

Theo skill brainstorming, đã có reviewer độc lập chỉ đọc tài liệu để kiểm khả năng lập kế hoạch; kết quả: “không còn thiếu sót quan trọng”. Người viết vẫn tự kiểm các liên kết, bằng chứng và mâu thuẫn; review không thay kiểm thử runtime hoặc phê duyệt của người dùng.

Đã cập nhật README để dẫn tài liệu và nêu rõ chưa có bot/server hoạt động. Không tạo code server/provider/tool/CLI, migration, scheduler, tag nhóm hay onboarding.

## Lệnh và kiểm tra thực tế

| Lệnh/hoạt động | Kết quả quan sát |
|---|---|
| `git status --short --branch`, `git log -1 --format=...` ban đầu | main, sạch, `18931b6 Initial commit` |
| `Get-ChildItem`, đọc README, tìm AGENTS/docs | Chỉ README và .git, tài liệu nền chưa tồn tại |
| `node --version`, `pnpm --version` | v24.11.1 / 11.25.0 |
| `python --version` | Lỗi WindowsApps alias; không dùng Python |
| `.NET ZipFile.OpenRead/GetEntry`, đọc stream, SHA-256 | Đọc 9 ZIP, không extract/chạy mã; hash/file count ghi trong research |
| Quét pattern Google key/sk-/PEM/JWT, chỉ in path/dòng của candidate | 2 match trong test flow, kiểm thêm là fixture; chưa xác nhận secret thật |
| `pnpm view zca-js version dist.integrity dist.tarball engines --json` lần đầu trong sandbox | `ERR_PNPM_META_FETCH_FAIL`, không truy cập registry được |
| Cùng `pnpm view` qua quyền network nâng cao | Thành công, latest 2.4.0, Node >=18, integrity đã ghi |
| `pnpm install --ignore-scripts` trong repo dự án qua quyền network nâng cao | Thành công, 31 package; lifecycle scripts tắt; warning deprecated crypto-js@4.2.0 |
| `rg`, `Get-Content` types và JS trong node_modules/zca-js | Xác minh tĩnh login/session/message/send/listener và các symbol ngoài MVP |
| Đọc tài liệu upstream ZCA và Google SDK/function calling/terms | Có nguồn trực tiếp trong tài liệu; không gọi Gemini và không đưa dữ liệu ZIP lên provider |
| `pnpm list --depth 0` trong sandbox | Lỗi `ERR_SQLITE_ERROR unable to open database file` từ store index pnpm ngoài workspace; không phải DB ứng dụng, chưa có DB ứng dụng |
| Đọc package đã cài bằng Node `fs` + JSON.parse | Xác nhận zca-js 2.4.0, MIT, engines >=18; không import/chạy SDK |

Kiểm tra cuối theo skill `verification-before-completion` đã chạy và đọc kết quả:

- SHA-256: **9/9 ZIP khớp** bảng snapshot.
- Node `fs` kiểm 5 tài liệu: không ký tự lỗi U+FFFD, không fence Markdown bị hở, không link local bị thiếu, không trailing whitespace — **pass**.
- Package pin + version thực trong node_modules + integrity trong lockfile — **pass**; root không có app scripts.
- Kiểm tồn tại **20 file types/JS nguồn chính** được trích cho API — **pass**. Đây chỉ là kiểm nguồn có sẵn, không phải runtime/API test.
- `git diff --check` — exit 0; có cảnh báo Git sẽ đổi LF→CRLF cho README theo cấu hình máy, không phải lỗi whitespace.
- `git check-ignore --no-index` với node_modules, .env/.env.production, session, QR, reference repo, DB/WAL/SHM giả định — đều được ignore; chỉ kiểm đường dẫn, không tạo các file nhạy cảm này.
- Git cuối: README sửa; `.gitignore`, `package.json`, `pnpm-lock.yaml` và `docs/` mới. Không sửa ứng dụng vì chưa có ứng dụng, không commit/push.

Không dùng những kiểm tra tài liệu này thay kết quả typecheck/lint/build/test hoặc nghiệm thu Zalo của C.

## Chưa thực hiện và điều kiện tiếp tục

- **Chưa chạy** typecheck, ESLint, build hoặc Vitest: chưa có ứng dụng/test/scripts, đúng ranh giới A+B. Không tuyên bố các lệnh này pass.
- **Chưa PoC** QR/login/restore/reconnect/send Zalo, chưa gọi Gemini, chưa kiểm quota/model bằng tài khoản thật. Không có credential hoặc UID thật được thu thập.
- SDK Gemini chưa cài; trước C phải kiểm lại version/types/error/timeout/abort/function protocol và model hiện hành. Model lấy từ `GEMINI_MODEL`, không hardcode.
- Câu hỏi cần người dùng quyết ở §13 của thiết kế: số owner, dữ liệu ghi chú/Free Tier, trade-off không resend, retention, hạn mức/model và máy chạy.
- Chỉ chuyển C khi người dùng viết **`APPROVED`**. Không commit/push/publish hoặc triển khai trong A+B.

## Giai đoạn C — phê duyệt và phạm vi đã triển khai

Người dùng đã viết APPROVED ngày 26/11/2026, với một chủ/customer (schema giữ binding để mở rộng); từ chối password/OTP/thẻ/giấy tờ; notes backend-only; N chat message/30 ngày; notes tới khi xóa; CLI purge; model env và quota cấu hình; unknown send không retry; không dùng code flow/alden. Đã cập nhật phần đầu thiết kế B và tạo kế hoạch `docs/superpowers/plans/2026-11-26-phase-c.md`.

Nhánh làm việc: `codex/phase-c`, giữ workspace có tài liệu A+B chưa commit. Không merge/push/publish, không thực hiện phase khác. Người dùng đã chọn **“Tôi sẽ cấu hình local theo README”**; chưa có API key/model/UID/session thật được thu thập hoặc dùng.

### File tạo/sửa

- Workspace: root `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `.gitignore`, `.env.example`, `eslint.config.mjs`, `vitest.config.ts`.
- `apps/server/package.json`, `tsconfig.json`, `tsconfig.build.json`: monorepo nhỏ, strict TS, build và công cụ thật.
- `src/config.ts`, `types.ts`, `logging.ts`, `app.ts`, `main.ts`: env validation, hợp đồng, whitelist log, health Fastify local, khởi động/shutdown.
- `src/db/schema.ts`, `migration.ts`, `store.ts`: 5 bảng Drizzle, migration v1→v2, Node SQLite, transaction quyền/claim/note/receipt/send/usage, retention và purge.
- `src/privacy.ts`, `conversation/context.ts`, `prompts/system.ts`: lọc secret, che PII chat, cắt ngữ cảnh và system prompt Việt riêng.
- `src/ai/gemini.ts`, `tools/registry.ts`, `orchestrator.ts`: SDK Gemini pin 3.6.1, deadline/retry/quota/usage; 3 tool strict Zod; note backend-only; serial customer, bounded queue, quyền trước provider/tool/send, no-resend.
- `src/zalo/session.ts`, `gateway.ts`: QR/session atomic + ACL, process lock, normalizer private text, error handlers, reconnect có trần, pacing toàn account, terminal unknown.
- `src/cli.ts`: thêm/khóa chủ, block customer, xóa note, purge-customer có mã xác nhận; nhận UID từ stdin, không in UID.
- `test/`: 9 file, 62 test cho privacy/config, store/tenant/retention/migration, context/prompt, Gemini, registry, orchestrator fake integration, gateway, session ACL/lock, app/CLI/log.
- `patches/zca-js@2.4.0.patch`: sửa duy nhất type entrypoint NodeNext của package ZCA pin, không lấy mã mẫu và không đổi JS runtime.
- Tài liệu: README, PROGRESS, bổ sung ZALO_API_VERIFIED/AI_CHAT_DESIGN, thêm GEMINI_SDK_VERIFIED và MANUAL_TEST.

Các đường `src/` và `test/` trong danh sách này thuộc `apps/server/`.

### Quyết định kỹ thuật khi triển khai

1. Dùng Drizzle **ổn định 0.45.4** qua sqlite-proxy làm typed reads, bridge tới `node:sqlite`; auth/write transitions là transaction sync ngắn. Driver node-sqlite native trong docs hiện yêu cầu Drizzle RC; không thêm RC/native build/framework mới. Schema vẫn Drizzle/SQLite đúng yêu cầu.
2. Kết quả 3 tool là terminal, backend render trực tiếp, không tiếp tục vòng model với tool output. Điều này bảo đảm danh sách/nội dung note không đi lại lên Gemini; câu note chưa rõ được hướng dẫn local. Không tạo thêm AI tool ngoài 3 tool được duyệt; xem/xóa note bằng lệnh backend local.
3. Types SDK 3.6.1 và serializer Developer API khác nhau: countTokens chỉ contents, cộng bound byte bảo thủ cho prompt/schema. Đã kiểm bằng serializer SDK thật + fetch mock offline. Retry SDK tắt, provider chỉ retry lỗi tạm thời hữu hạn và kiểm gate trước mỗi attempt.
4. ZCA tarball `index.d.ts` export directory không tương thích NodeNext. Pin patch một dòng `./dist` → `./dist/index.js`; typecheck fail trước và pass sau vá. Không đổi các API đã xác minh.
5. Stale process lock không tự thu hồi để tránh race hai server; sau kill cứng, quản trị viên kiểm PID rồi xóa đúng lock offline. Kết nối duplicate/kick hoặc cần login chặn cả send đang đợi.
6. N=history message hoàn tất mới nhất, cắt theo quan hệ reply_to và nguyên cặp khi gửi model. Body failed/unknown/revoked bị xóa, metadata dedup giữ. Chỉ dọn khi startup/lượt được phép, không scheduler. Purge xóa logic DB, không cam kết secure erase filesystem/backup.

### Kết quả kiểm chứng thực tế

| Lệnh/hoạt động | Kết quả |
|---|---|
| `git switch -c codex/phase-c` | Lần sandbox bị chặn ref; chạy quyền nâng cao thành công, giữ file A+B |
| `pnpm view ... version engines --json` | Xác minh @google/genai 3.6.1, Fastify 5.12.8, Drizzle 0.45.4, Zod 4.6.7, Vitest 5.1.2... |
| `pnpm install --ignore-scripts` | Thành công; không lifecycle script hoặc code mẫu. TypeScript pin 5.9.3 tương thích tooling; @types/node resolve 24.19.3 |
| `pnpm install --offline --ignore-scripts --store-dir D:\.pnpm-store` khi thêm patch | Thiếu metadata policy cache, không thành công; không bỏ qua policy |
| `pnpm install --ignore-scripts --store-dir D:\.pnpm-store` | Thành công sau truy vấn metadata policy, áp patch ZCA; dependency/runtime pin trong lock |
| `pnpm typecheck` cuối | **exit 0**, strict TypeScript |
| `pnpm lint` cuối | **exit 0**, ESLint thật |
| `pnpm build` cuối | **exit 0**, tsc tạo dist, không script giả |
| `pnpm test` cuối, ngoài sandbox để test ACL thực | **9 file, 62 test PASS**, không credential/network thật |
| SDK thật `GoogleGenAI` + fetch mock | Serializer countTokens Developer API chạy đúng; không system/tools không được hỗ trợ |
| HTTP smoke từ `apps/server/dist/app.js`, listen localhost port tạm, fetch /health | Sandbox chặn loopback EACCES; chạy quyền nâng cao **HTTP 200**, status fake online; close server sau test |
| CLI `pnpm admin --help` | Thành công, không cần .env/key |
| CLI add-owner/block-user/purge-customer với UID giả qua stdin | **Thành công trên thư mục tạm C do tiến trình sở hữu**, không in UID; DB dữ liệu giả đã purge |
| CLI smoke với DATA_DIR ở `.superpowers/phase-c-smoke` trên workspace D | Windows từ chối WRITE_DAC, app fail closed trước dùng DB; không hạ yêu cầu ACL. Hướng dẫn dùng thư mục riêng có quyền phù hợp |

Ban đầu pnpm 11 không đọc store setting cũ trong .npmrc theo cách mong đợi và verifyDepsBeforeRun kích hoạt reinstall trong sandbox. Đã đưa config vào pnpm-workspace.yaml, tắt verifyDepsBeforeRun để chạy scripts không tự mutate dependencies; người vận hành cài rõ bằng lệnh install. Không tắt policy kiểm dependency hoặc bỏ qua lỗi test. Native PowerShell child kế thừa module path có thể không tải được Set-Acl: code dùng .NET ACL trực tiếp, test thật ngoài sandbox đạt.

### Review độc lập và regression

Đã dùng reviewer theo skill requesting-code-review, read-only, không thêm implementer. Reviewer chưa thấy Critical; 9 Important và lỗi FIFO đã được xác minh/sửa. Các regression đã quan sát RED→GREEN:

- SDK countTokens serializer thực; QR declined gọi abort; stale lock fail closed.
- Note command có cách diễn đạt khác không vào count/generate; không leak qua history.
- Một owner/customer trên mọi account; migration v2 rollback giữ nguyên DB v1 nếu dữ liệu cũ vi phạm.
- Tin dồn giữ user/reply đúng nguồn, cả N=2; quota FIFO không để claim tương lai loại tin đầu.
- Kick giữa pacing chặn SDK send; unknown/failed xóa body, metadata còn để dedup.
- DATA_DIR rỗng/root bị từ chối trước ACL; employee active vẫn không authorize.

Tự rà thêm bare OTP/document number, keyword zero-width, gateway stop/start với API cache cũ và pending reply quá120 giây: có test RED→GREEN. Không còn finding Important chưa xử lý; Minor FIFO được xử lý vì ảnh hưởng thứ tự tiếp nhận yêu cầu. Declined-to-judge của reviewer là PoC tài khoản thật/quota/ACL máy vận hành: **vẫn chưa xác minh, không được tính là pass**.

### Chưa nghiệm thu thật và bước tiếp theo trong C

- Chưa tạo `.env` thật, chưa có key/model/UID thật, chưa QR login hoặc gửi/nhận Zalo thật. Không có lời gọi Gemini thật, chưa xác nhận quota/model của tài khoản người dùng.
- Người dùng tự cấu hình theo [MANUAL_TEST.md](MANUAL_TEST.md), đặc biệt DATA_DIR có quyền NTFS, rồi cấp owner qua stdin, build/start, quét QR và đánh dấu các ca nghiệm thu.
- Phát hiện môi trường cụ thể: ổ D của workspace từ chối thay DACL trong phiên này; dùng thư mục dữ liệu riêng do account chạy bot sở hữu (ví dụ thư mục riêng dưới LocalAppData), không bỏ ACL. Bản test Node 24.11.1 còn cảnh báo SQLite experimental; nên dùng bản vá Node 24 LTS đang được hỗ trợ khi vận hành thật.
- Bộ lọc secret là bảo thủ, không phải bộ nhận diện mọi PII/bí mật; có thể từ chối nhầm chuỗi số. Send không có exactly-once được xác minh; unknown có thể đã tới người nhận nên không tự gửi lại.
- **Code C đã được kiểm thử tự động; toàn bộ tiêu chí nghiệm thu thật của C chưa được đánh dấu hoàn thành. Không tự chuyển phase khác.**

## Công cụ CLI tạm `discover-uid` — 26/11/2026

Theo yêu cầu bổ sung sau khi C build thành công, đã thêm đúng lệnh `pnpm admin discover-uid`. Không mở rộng tính năng hoặc merge nhánh.

### Thay đổi

- `apps/server/src/zalo/discover-uid.ts`: khôi phục duy nhất phiên đã lưu tại DATA_DIR, không QR fallback; giữ khóa PID/nonce `server.lock` trong lúc chạy; chỉ nhận event message private, không self, lấy UID chuỗi đầu tiên rồi stop. Timeout tổng 180 giây, Ctrl+C/lỗi/disconnect đều dừng; không reconnect. Login đến muộn sau timeout không được start listener.
- `apps/server/src/cli.ts`: route discovery trước mở Store, import DB lazy chỉ cho lệnh quản trị cần DB; in một dòng UID bằng stdout đã flush rồi thoát process. Lỗi discovery chỉ có thông điệp cố định, không raw credential/UID. Không cần key/model Gemini.
- `apps/server/test/discover-uid.test.ts`: 7 test mới với API/session giả cho DM/nhóm/self/non-text, nhận đầu tiên, lock, thiếu phiên, timeout, lỗi, abort, login muộn, không save/QR/send, không tạo file chứa UID/DB.
- `docs/MANUAL_TEST.md`: hướng dẫn đăng nhập trước bằng pnpm start, dừng server, discovery, đối chiếu chủ và cấp quyền bằng bước add-owner riêng. Lệnh không tự cấp quyền và không xác thực người nhắn là chủ; người vận hành đối chiếu trước khi add-owner.

### API đã đối chiếu

Chỉ các API đã có trong `docs/research/ZALO_API_VERIFIED.md`: `new Zalo` với logging/checkUpdate/selfListen tắt, `login(credentials)`, `listener.on('message'/'error'/'disconnected'/'closed')`, `ThreadType.User`, `message.isSelf`, `message.data.uidFrom`, `listener.start({retryOnClose:false})`, `listener.stop()`. Không dùng API mới/chưa xác minh, không dùng getOwnId thay sender UID.

Không gọi Gemini, không trả lời Zalo, không mở DB, không thay quyền, không ghi UID vào file/logger hoặc lưu lại session. Khóa tạm chỉ có PID/nonce, được gỡ khi hoàn tất/lỗi/timeout/Ctrl+C; lock tồn tại sẵn được giữ nguyên và bị từ chối trước đọc session. Entry CLI thoát sau cleanup kể cả SDK login không hỗ trợ abort vẫn còn request chờ; không để request muộn khởi động listener.

### Kiểm chứng

- Đã thấy test discovery RED vì thiếu module trước khi triển khai; sau triển khai **7/7 PASS** với fake API, không dùng phiên thật.
- `pnpm typecheck`: **exit 0**.
- `pnpm lint`: **exit 0**.
- `pnpm build`: **exit 0**.
- `pnpm test`: **10 file, 69/69 PASS**, gồm 62 test C hiện có và 7 test mới. Test ACL dùng thư mục tạm, chạy ngoài sandbox như giai đoạn C.
- Smoke đúng `pnpm admin discover-uid` với DATA_DIR tạm: thiếu phiên → exit 1 và hướng dẫn `pnpm start`; lock giả → exit 1 và nói rõ `server.lock`; lock giữ nguyên, không tạo DB/UID file, không login thật. Đã dọn đúng các file/thư mục giả do smoke tạo.
- Một lượt reviewer độc lập read-only, không có actionable finding còn lại; đã đối chiếu lifecycle/late login/lock và nhánh CLI không khởi tạo DB/Gemini.
- pnpm shim trong sandbox ban đầu chờ phân giải `pnpm@11.25.0` rồi báo DNS registry bị chặn. Các lệnh pnpm chạy ngoài sandbox đạt; tsc/Vitest trực tiếp trong sandbox cũng đạt. Không đổi dependency hoặc bypass kiểm tra vì lỗi môi trường này.

Không chạy discovery bằng phiên Zalo thật, không thu thập/in UID thật trong phiên phát triển. Chỉ kiểm giả; phần thao tác thật do người dùng chạy local theo MANUAL_TEST. Giữ nhánh `codex/phase-c`, không merge.

## Chẩn đoán lỗi khởi động bằng mã an toàn — 26/11/2026

Yêu cầu: thay thông báo chung của `pnpm start` bằng mã lý do cụ thể, không in secret/UID/đường dẫn người dùng khi không cần. Chỉ sửa chẩn đoán, test và tiến độ; không chạy bot/đọc `.env` hoặc phiên thật, không merge nhánh.

### Nguyên nhân và thay đổi

Hai tầng catch trước đây thay toàn bộ nguyên nhân bằng lỗi chung. Đã thêm `apps/server/src/startup-errors.ts` với `StartupError`, formatter fixed-map và wrapper sync/async. Không dùng message/stack/cause của lỗi đầu vào để hiển thị, kể cả khi lỗi chứa key/UID/path. Log `startup_failed` chỉ thêm code đã được phân loại.

| Mã | Ý nghĩa / hướng kiểm tra |
|---|---|
| `MISSING_GEMINI_API_KEY` | Thiếu/rỗng GEMINI_API_KEY; cấu hình local trong .env hoặc environment |
| `MISSING_GEMINI_MODEL` | Thiếu/rỗng GEMINI_MODEL; không có model hardcode |
| `INVALID_DATA_DIR` | DATA_DIR rỗng, root repo/ổ đĩa, chứa NUL hoặc đường dẫn phiên là symlink |
| `INVALID_CONFIG` | Kiểu/hạn mức env không hợp lệ hoặc SEND_DELAY_MAX_MS nhỏ hơn MIN |
| `DATA_DIR_ACCESS_FAILED` | Không truy cập/tạo được thư mục dữ liệu |
| `ACL_SETUP_FAILED` | Không đặt/kiểm chứng được quyền riêng tư thư mục/file, gồm ACL khi lưu QR/session |
| `SERVER_LOCK_EXISTS` | Có server.lock, kể cả nội dung lock hỏng; fail closed, không tự xóa |
| `SERVER_LOCK_FAILED` | Không tạo/ghi được khóa tiến trình |
| `SQLITE_INIT_FAILED` | Không mở/khởi tạo/dọn/phục hồi được SQLite |
| `HTTP_LISTEN_FAILED` | Không listen được health endpoint; kiểm HOST/PORT/cổng đang dùng |
| `ZALO_INIT_FAILED` | Không khởi tạo/đăng nhập được gateway; kiểm phiên/QR/mạng local |
| `SHUTDOWN_FAILED` | Có bước cleanup thất bại, báo bằng code bổ sung và vẫn giữ nguyên mã lỗi startup đầu tiên |
| `STARTUP_UNKNOWN` | Lỗi chưa phân loại; không đưa raw exception ra terminal |

Ví dụ đầu ra: `Bot chưa khởi động [ACL_SETUP_FAILED]: ...` với câu hướng dẫn cố định. Chỉ in tên biến, không in giá trị. Nếu nhiều cấu hình sai, báo nguyên nhân đầu tiên, sửa rồi chạy lại. Đường dẫn QR local vẫn cần thiết khi đăng nhập thành công; không được thêm vào thông báo lỗi.

File sửa: `src/main.ts` giữ mã xuyên các stage và bảo đảm cleanup không che lỗi gốc; `src/config.ts` trả mã validation không echo Zod input; `src/zalo/session.ts` trả mã quyền/lock; `src/zalo/gateway.ts` giữ mã ACL lồng trong QR/session thay vì thay bằng lỗi Zalo chung. Các đường này thuộc `apps/server/`. Không thay policy ACL/allowlist, không xóa lock hoặc dữ liệu để chữa lỗi.

### Kiểm chứng

- `test/startup-errors.test.ts`: **17 test mới**, thấy RED trước khi tạo module và GREEN sau triển khai; các mã validation, quyền, lock, SQLite, HTTP/Zalo, unknown và cleanup được kiểm. Sentinel key/UID/path giả không ra formatter; message/code bị thay đổi không làm lộ giá trị.
- Reviewer read-only tìm thấy một lỗi liên quan: `Promise.allSettled` nuốt rejection cleanup. Đã thêm regression RED→GREEN; cleanup async báo `SHUTDOWN_FAILED`, giữ mã startup đầu tiên và vẫn nhả lock. Không còn finding cần xử lý trong phạm vi.
- `pnpm typecheck`: **exit 0**.
- `pnpm lint`: **exit 0**.
- `pnpm build`: **exit 0**.
- `pnpm test`: **11 file, 86/86 PASS** (69 trước đó + 17 mới). Chạy ngoài sandbox cho pnpm resolver và test ACL local như các lượt trước; không network Zalo/Gemini thật.
- Smoke subprocess của entrypoint đã build với env giả: thiếu key → `MISSING_GEMINI_API_KEY`; thiếu model → `MISSING_GEMINI_MODEL`; DATA_DIR root repo → `INVALID_DATA_DIR`; cả ba exit 1, không echo sentinel key hoặc user path, dừng trước khởi tạo filesystem/network.

Ảnh lỗi người dùng chỉ cho thấy thông báo chung, chưa đủ kết luận nguyên nhân thực trên máy. Bản build mới cho phép người dùng chạy lại `pnpm start` và xem mã cụ thể mà không cần chia sẻ .env/credential/UID. Chỉ phạm vi chẩn đoán lỗi, giữ nhánh `codex/phase-c`, không merge.

## Sửa chẩn đoán Gemini và missing_receipt — 26/11/2026

Phạm vi đúng yêu cầu hiện tại: sửa phân loại generation, đối chiếu SDK/function calling/thinking, xử lý biên nhận text; không phase mới, không merge, không thay `.env` thật, không khởi động Zalo/listener hoặc đọc dữ liệu khách.

### Nguyên nhân và bằng chứng

- Code cũ gắn các HTTP 5xx và exception SDK chưa nhận diện thành `network`, đồng thời bỏ HTTP status/Google status/lớp lỗi khi bọc ProviderError. Không thể phân biệt service unavailable với mất mạng.
- Probe tổng hợp trực tiếp SDK, key/model từ `.env` chỉ ở trong bộ nhớ: lần đầu config output 800 không chỉnh thinking hết timeout 15s; lần sau LOW/4096 countTokens thành công ~2519ms, generateContent HTTP503/UNAVAILABLE/ApiError ~1515ms. Tái hiện được count thành công rồi generation lỗi nhanh từ dịch vụ. Không khẳng định toàn bộ lỗi lịch sử đều là503, cũng không khẳng định đã chữa được tình trạng dịch vụ Google.
- Schema tool hiện tại serialize thành công qua SDK thật với fetch mock; chưa có bằng chứng 400 do schema. Không thay schema đoán mò. Flow hiện tại không tiếp tục vòng functionResponse lên Google, nên thiếu signature khi tiếp tục tool không giải thích generation đầu. Giữ nguyên policy backend render note, không gửi note lên Gemini.
- ZCA source trả decoded data nguyên trạng dù type ghi msgId:number. Bộ nhận cũ bỏ qua mọi ID chuỗi. Nay nhận nguyên vẹn ID chuỗi chữ số dương hoặc số nguyên dương safe; chưa đọc raw response người dùng nên chưa khẳng định dạng receipt thực của lần báo lỗi. Receipt server không phải bằng chứng device delivery/read; thiếu/hỏng/timeout vẫn unknown, không tự gửi lại.

### Thay đổi

- Provider phân loại riêng 400/401/403/404/429/5xx/4xx khác, timeout, network thật và sdk_error. Chỉ lấy canonical Google status và SDK class thuộc allowlist; raw message/body/stack/cause không giữ trong ProviderError/log. HTTP status ưu tiên cao hơn dấu hiệu network. Retry vẫn tối đa một lần cho500/502/503/transport thật, SDK retry attempts1; quota vẫn cooldown60s.
- Log ai_usage/ai_failed nhận httpStatus, googleStatus, sdkErrorClass khi có; usage bổ sung requestKind, thinkingTokens, finishReason đã lọc. Không log key/UID/nội dung, không đổi DB schema.
- GEMINI_THINKING_LEVEL low|medium|high|default, mặc định low; default bỏ thinkingConfig để quản trị dùng model khác. Không dùng minimal với3.8. Default MAX_OUTPUT_TOKENS tăng800→4096, tính cả suy luận. Không sửa override800 trong `.env` hiện có; người dùng tự chỉnh. MAX_TOKENS chuyển output_limit/fallback, không chạy tool hoặc gửi đoạn trả lời bị cắt, không tự gọi lại.
- Cập nhật `.env.example`, `docs/GEMINI_SDK_VERIFIED.md` gồm nguồn hiện hành và khác biệt generateContent/Interactions, `docs/research/ZALO_API_VERIFIED.md` gồm contract receipt và giới hạn.

### Kiểm chứng

- RED→GREEN cho lỗi HTTP metadata/local TypeError/MAX_TOKENS và ID chuỗi/ID0 ở gateway. Thêm test HTTP400 và503 qua SDK serializer thật với fetch giả, kiểm503 chỉ hai attempts và giữ UNAVAILABLE/ApiError ở mỗi record; test cấu hình thinking/default/minimal; test fallback và terminal log không chứa sentinel bí mật.
- Reviewer độc lập chỉ đọc phạm vi, không thấy lỗi vật chất/rò bí mật; đã bổ sung các test đề nghị cho503, thinking default và output-limit fallback.
- `pnpm typecheck`: exit0.
- `pnpm lint`: exit0.
- `pnpm build`: exit0.
- `pnpm test`: **12 file, 109/109 PASS** (86 trước đó +23). SQLite ExperimentalWarning từ Node vẫn xuất hiện, không có test lỗi.
- Kiểm thử dùng fetch/transport giả, SQLite memory và test ACL local; các probe Gemini thật chỉ dùng câu chào tổng hợp như mô tả. Chưa kiểm receipt với phiên Zalo thật và chưa đo được thoughtsTokenCount thật vì generation probe chưa thành công. Nhánh giữ `codex/phase-c`, không merge/commit.

## Chuẩn bị Đợt 4a — 26/11/2026

Đã đọc yêu cầu người dùng trong attachment, đối chiếu code và các tài liệu nền. Theo người dùng, C đã chạy thật; chưa tự chạy lại bot/đọc dữ liệu local để xác minh độc lập. Đã tạo nhánh `codex/phase-4a` từ `codex/phase-c`, giữ nguyên working tree C chưa commit, không merge/commit.

Đã viết [thiết kế4a](superpowers/specs/2026-11-26-phase-4a-design.md) cho đúng3 tính năng. Reviewer thiết kế đã kiểm tra; bổ sung rõ failed terminal khi hết retry từ chối xác định. Hiện chờ chủ dự án duyệt mở rộng có giới hạn từ tool xem giờ sang generation tiếp theo để tạo lịch; flow C hiện kết thúc ở một tool, nên cần quyết định này trước khi sửa code theo chỉ dẫn của người dùng. Các policy digest unknown và cooldown cũng ghi cụ thể trong bản thiết kế.

**Chưa viết implementation4a, chưa migration DB thật, chưa chạy typecheck/lint/build/test cho4a, chưa gửi tin Zalo/Gemini thử.** `git diff --check` không báo lỗi whitespace trên diff tracked (có cảnh báo LF→CRLF của README từ working tree cũ). Kết quả109 test của mục trước chỉ thuộc bản C và sửa chẩn đoán, không phải nghiệm thu4a.

## Chuẩn bị PoC Zalo độc lập — 26/11/2026

Theo yêu cầu mới, tạm dừng công việc4a ở bản thiết kế (chưa approval/implementation) và chuyển sang PoC thăm dò. Đã tạo `codex/poc-zalo` từ nhánh hiện hành `codex/phase-4a`, bảo toàn working tree trước đó; không merge/commit. Không đọc/chạy reference-repos hoặc ZIP, không đọc `.env`/session thực bằng công cụ nghiên cứu, không gọi Zalo/Gemini thật trong phiên này. Lệnh help có nạp env local theo cơ chế node/tsx của CLI nhưng không đọc/in key hoặc đăng nhập.

### Code và phạm vi

- Tạo `apps/server/src/poc/safety.ts`: thông điệp lỗi cố định/mã HTTP-SDK an toàn, che UID/tên, summary receipt, cổng tối đa2 thao tác và delay1500–2500ms. Lỗi chốt dừng, không retry.
- Tạo `poc/steps.ts`:13 tên lệnh cho12 bước yêu cầu, gồm `list-members` tách bước1b để không vượt trần read. List groups tối đa50, sample20; profile50, không pagination/crawl. Nhóm có thể nhập ID/link qua stdin, mention chọn chỉ số; send-result modes private/group/both giữ đúng trần.
- Tạo `poc/observe.ts`: foreground friend REQUEST đến đầu tiên hoặc quan sát phiên/mất mạng, không subscribe chat/history, không accept/reconnect; timestamp/close code/elapsed, bỏ reason raw.
- Tạo `poc/runtime.ts`: cùng server.lock độc quyền và saved session hiện có, không QR fallback, không save/clear session hoặc mở bot.db; timeout/abort/late login cleanup, HTTP guard chặn mọi Location/3xx/403/429 và giữ lỗi đầu nếu SDK nuốt lỗi.
- Tạo `poc/main.ts`, script `poc` ở root và apps/server package.json: argv chỉ nhận một tên bước, dữ liệu đích nhập stdin ẩn, xác nhận POC/GUI rõ ràng. Không nối vào gateway/AI/tools sản phẩm và không thêm scheduler.
- Tạo2 test file `test/poc.test.ts`, `test/poc-runtime.test.ts`, tổng31 tests mới. Tạo `docs/research/POC_RESULTS.md`, `POC_RUNBOOK.md`; cập nhật API verified, README, MANUAL_TEST và PROGRESS.

### Review và kiểm chứng thực tế

- Reviewer độc lập chỉ đọc source tìm thấy2 lỗi guard: SDK theo Location kể cả200 và nuốt lỗi HTTP đầu khi dò version. Đã thấy2 regression RED và sửa GREEN; test bảo đảm không phát HTTP tiếp, giữ platform_stop/httpStatus đầu. Follow-up review không còn finding vật chất trong phạm vi.
- Test giả kiểm budget/delay/abort; error latching/privacy; lookup+request không quá1 invite, consent bị hủy, missing receipt dừng tin thứ2, mention offsets2 người, list profiles, missing API/invalid URL; lock/missing-session/login/timeout/late API; chỉ incoming friend event; disconnect/kick/captcha; redirect200/302/HTTP403/429/transport.
- `pnpm typecheck`: exit0.
- `pnpm lint`: exit0.
- `pnpm build`: exit0.
- `pnpm test`: **14 file, 140/140 PASS** (109 trước đó +31 mới). Node SQLite ExperimentalWarning vẫn có ở các test sản phẩm cũ, không phải failure.
- `pnpm poc --help`: exit0, hiện13 lệnh, không login/call Zalo. Đã chạy qua đúng script root→workspace→tsx.

### Chưa hoàn tất và bước người vận hành phải làm

**Chưa có bằng chứng chạy thật12 bước, chưa thể kết luận tính năng HOẠT ĐỘNG hay GO cho sản phẩm.** Người dùng phải chạy từng CLI foreground trên tài khoản bot thử, cung cấp đích qua stdin và quan sát Zalo theo runbook; không gửi dữ liệu đích/secret vào chat. Results hiện ghi rõ “chưa chạy thật”, kèm contract/nguồn, rủi ro và fallback; sẽ điền1 trong4 kết luận sau khi có quan sát thật. Không coi140 tests là PoC live.

Trần2 là thao tác nghiệp vụ; login SDK tự tải metadata/resources/login/server info nội bộ (đã đọc source), không hứa tổng cộng2HTTP cả setup. Không retry lỗi hoặc tự followredirect; guard có thể fail closed ngay ở login, cần ghi lại thay vì né challenge. Event watch đo tuổi socket trong cửa sổ quan sát, chưa chứng minh TTL cookie. Do yêu cầu không retry, network-watch dừng lần disconnect đầu; reconnect SDK/gateway chỉ đối chiếu source và hướng dẫn quan sát C riêng sau khi PoC dừng, chưa được ghi là đã thử thật. Mention-all quyền/notification, Unicode offsets, privacy lookup, receipt real đều còn cần live. Không tự chuyển sang tính năng khác, không merge.

## Đợt 4a triển khai theo phê duyệt chỉnh sửa — 26/11/2026

Đã quay về nhánh `codex/phase-4a` và triển khai đúng3 chức năng riêng cho chủ. Không merge/commit; giữ nguyên các file PoC đang có, không nối chúng vào sản phẩm hoặc chạy PoC mới. .env thật/session/DB khách không được đọc hoặc sửa trong quá trình phát triển; không gọi Zalo/Gemini thật, không chạy pnpm start. Mọi DB test là memory/temp với dữ liệu giả.

### Quyết định cuối và luồng một generation

Người dùng duyệt backend chèn giờ Asia/Ho_Chi_Minh kèm thứ/ngày/tháng/năm vào ngữ cảnh mỗi lượt, thay đề xuất tool→model vòng2. Đã làm system-only clock context với UTC ISO và receivedAt, refresh sau đếm token, cộng overhead vào budget, không persist clock/UID/note lên history. Độ lệch neo lúc nhận yêu cầu; kiểm lại thời điểm tương lai tại DB commit. get_current_time vẫn cho hỏi giờ; create_reminder/backend receipt kết thúc lượt, không functionResponse continuation nên không cần replay thought signature mới. Retry tạm thời hữu hạn có sẵn của provider không phải vòng tool mới.

Người dùng cũng duyệt digest unknown không tự báo lại,3 known rejections trong cửa sổ→failed, giữ startup cooldown cả unknown. Không tự đổi các quyết định này.

### Files tạo và sửa

| Nhóm | Tạo | Sửa |
|---|---|---|
| Lưu trữ | apps/server/src/db/job-store.ts | db/migration.ts, db/schema.ts, db/store.ts |
| Scheduler | src/scheduler/time.ts, reminder.ts, service.ts | src/config.ts, main.ts, logging.ts, zalo/gateway.ts |
| Luồng AI/tool/local commands | — | src/types.ts, ai/gemini.ts, prompts/system.ts, tools/registry.ts, orchestrator.ts |
| Tests | test/job-store.test.ts, scheduler.test.ts, reminder.test.ts, reminder-integration.test.ts, phase4a-config.test.ts | test/startup-errors.test.ts, gateway.test.ts, registry.test.ts |
| Tài liệu/cấu hình | docs/superpowers/plans/2026-11-26-phase-4a.md | .env.example, README.md, docs/MANUAL_TEST.md, GEMINI_SDK_VERIFIED.md, PROGRESS.md, superpowers/specs/2026-11-26-phase-4a-design.md |

Các đường `src/`, `db/` và `test/` ở bảng code tương đối với apps/server. Không thêm dependency hay dịch vụ ngoài stack.

### Hành vi đã triển khai

- MigrationV3 giữ noteV2, thêm reported_at, jobs, job_notes, startup_cooldowns. Store.jobs dùng chung node:sqlite connection/transaction/auth. Create/cap/idempotency/claim đều transaction; target lấy binding riêng, không do AI đặt. Purge xóa cả dữ liệu job/cooldown; prune dọn nội dung terminal30ngày, metadata idempotency giữ lại.
- Reminder strict text/run_at, backend xác minh đầy đủ nội dung và ngày/giờ, reject quá khứ/>365ngày/thiếu/mơhồ/sensitive/model tự đổi. Hỗ trợ mẫu gốc “Nhắc tôi 2 phút nữa uống nước” và dạng thời gian cuối câu. Confirmation backend sau lưu, gồm nội dung/giờ VN/UUID. /lich (5 lịch đầu + số còn lại) và /huy-lich chạy local, cách ly chủ/khách, không Gemini.
- Scheduler tick15s single-flight, drain tuần tự có giới hạn, lease heartbeat, recheck auth/lease/deadline/payload ngay sau pacing qua canSend. Scope bot account hiện tại; không lấy job account khác. Sending khi restart/hết lease→unknown, không thu hồi để gửi lại. Trễ<=15phút vẫn gửi; quá ngưỡng→missed + một notice cố định có mã, không chứa nội dung nhắc cũ.
- Digest07:00, catchup tới12:00 cùng ngày cấu hình được, cutoff note tạo trước mốc báo. Không note thì không tin. Payload live không phát lại note đã xóa; tối đa3000codepoint, phần dư giữ hôm sau. Confirmed mới mark những note thực sự hiển thị trong cùng transaction với sent. Unknown giữNULL nhưng chặn những linked note tự báo lại ngày sau, vẫn xem/xóa local được.
- Boot notice sau connected thực đầu tiên, không gửi lại mỗi reconnect. Persistent owner-binding cooldown30phút reserve trước send, giữ cả unknown; STARTUP_NOTICE_ENABLED=false tắt riêng feature. Main join recovery task trước đóngDB; scheduler stop idempotent, bounded và detach completion muộn, không chạm DB đã close.
- Mọi gửi vẫn qua cùng gateway/pacing/rate; gateway không gọi SDK khi chưa online hoặc đã mất quyền sau delay. Chỉ known rejection trướcSDK retry theo policy3/60s; SDK lỗi/timeout/missing_receipt không retry. Không thêm API Zalo mới; hook connected dùng event đã xác minh.

### Review, regression và kết quả lệnh thực

- Task DB review: tái hiện missed quá sớm khi retry dự kiến vượt deadline và attempt3 sau deadline bị failed thay vì missed. Đã regression RED→GREEN, chỉ quá giờ thật mới missed, cap failed chỉ khi còn trong cửa sổ. Bổ sung account-scope để không tiêu job của bot account khác.
- Lifecycle review: tái hiện shutdown đóngSQLite khi recovery pending reply chưa xong; đã RED→GREEN bằng việc join connectionTask, bảo đảm DB còn mở tới khi recovery kết thúc. Test riêng service stop ngăn completion muộn truy cậpDB.
- Final review: tái hiện compound “1 giờ30phút”/“1giờrưỡi” bị đọc thiếu và substring model làm mất phủ định. Đã RED→GREEN: chỉ nhận toàn bộ khối thời gian đã xác minh, unsupported/conflicting phải hỏi lại; full backend text phải khớp exact NFC, không bỏ phủ định/qualifier. Prefix và suffix time đơn giản đều được kiểm. Reviewer chạy lại2 file20 tests, xác nhận2 findings đã đóng, không còn finding vật chất trong follow-up.
- `pnpm typecheck`: **exit0**.
- `pnpm lint`: **exit0**.
- `pnpm build`: **exit0**.
- `pnpm test`: **19 file, 193/193 PASS**. Baseline140 (gồm PoC độc lập) +53 tests4a: JobStore12, reminder parser/integration20, scheduler17, config/time2, lifecycle thêm2. Có Node SQLite ExperimentalWarning như baseline, không failure.
- Bốn lệnh cuối chạy với quyền thực thi local ngoài sandbox để pnpm resolver và test ACL Windows như các lượt trước; không truy cập dịch vụ live. Lần fullsuite trong sandbox trước đó có1 ACL test cũ fail do secureDirectory; lần chạy đầy đủ cuối ở trên đã pass cả test đó, không còn failure bị bỏ qua.

### Giới hạn còn lại và nghiệm thu

Code/test4a hoàn tất; **chưa nghiệm thu Zalo/Gemini thật cho4a**, chưa áp migration vào DB thật. Người dùng đã báoC chạy thật trước đây; không lấy đó làm bằng chứng4a. Khi tự chạy build mới, Store sẽ migrateV3; làm cold backup local khi server đã dừng theo MANUAL_TEST. Không sửa hoặc chia sẻ .env/session/UID/DB thật.

Backend kiểm ngôn ngữ bảo thủ: hỗ trợ nguyên phút/giờ, ngày rõ + giờ rõ, ISOoffset và mẫu prefix/suffix đã kiểm. Compound/fraction/many clocks/connector boundary không rõ phải nói lại; không hứa hiểu mọi cách nói. History chỉtext khôngtimestamp, clarification phải nhắc lại ngày/độ lệch hiện tại nếu câu cũ có mốc tương đối, tránh dời giờ khi hội thoại lâu/qua ngày. Model phải giữ timestamp theo clock nhận được và nội dung đầy đủ, nếu không khớp thì hỏi lại; có thể cần người dùng dùng mẫu rõ trong runbook. Không thêm modelround để chữa.

Scheduled tồn tại qua restart; unknown không auto requeue, kể cả digest. CLIxemnote là dự phòng cho noteunknown; không bổ sung lệnh requeue/sửa lịch/nhắc định kỳ. Tick/pacing/queue có thể làm trễ hoặc missed; không cam kết từng giây/exactly-once/thiết bị đã đọc. Chỉ nhắn private đúng owneractive, không nhóm/người thứ ba. Không còn câu hỏi kiến trúc chặn công việc trong phạm vi đã duyệt; không tự chuyển phase khác hoặc merge.

## Sửa PoC thành viên nhóm và bổ sung unfriend — 27/11/2026

Yêu cầu người dùng: list-members bản cũ báo incomplete_members với nhóm thử3 người; sửa đường lấy member/profile, log field có/không không lộ UID, gộp chọn nhóm và cho nhập sai local tối đa3 lần; bổ sung unfriend1 thao tác có kiểm tra owner từDB. Chỉ sửa công cụ PoC, không triển khai4b, không merge/commit. Giữ nhánh hiện hành codex/phase-4a với baseline commit b803c42; code4a/PoC cùng có sẵn. Không đọc env/session/DB thật bằng công cụ nghiên cứu, không chạy pnpm start hoặc gọi Zalo/Gemini thật.

### Nguyên nhân và SDK đã xác minh

Code cũ getTrialGroup đòi currentMems phải là array, dù getGroupInfo có thể chỉ mang UID trong memberIds; list-members còn chọn memberIds rỗng thay vì fallback currentMems và bỏ dòng nếu profile thiếuid/name. Đã tái hiện8 dạng lỗi/thiếu bảo vệ trong test trước khi sửa. Chưa có summary payload live của nhóm3 người nên không khẳng định field cụ thể nào thực sự thiếu ở nhóm đó.

Đọc lại cả types+JS package zca-js2.4.0: getGroupInfo/string[] có gridInfoMap, GroupInfo khai memberIds/currentMems, response bổ sung memVerList. memberIds là UID; currentMems cóid/dName/zaloName theo type nhưng runtime không được serializer bổ sung tự động. **Có** getGroupMembersInfo(string|string[]) trả profiles map cóid/displayName/zaloName. **Có** removeFriend(friendId) dùng một request xóa; không dùng removeFriendAlias hay phương thức đoán tên. Đường nguồn/dòng và giới hạn được ghi trong docs/research/ZALO_API_VERIFIED.md. Chưa xác minh encoding memVerList tổng quát; chỉ nhận UID hoặc UID_0 theo format mà method profile xử lý rõ trong source, không đoán cắt suffix bất kỳ.

### Files và thay đổi

- Tạo apps/server/src/poc/groups.ts: chung list-groups/list-members, unionUID từ các field đã nhận diện, bỏ bắt buộc currentMems. Nếu thiếu tên thì lấy profile tối đa1 batch50UID, vẫn hiện dòng UID che nếu profile thiếu. Tên làm sạch tối đa80codepoint, không xuất raw payload. Log group_member_fields chỉ field present/type/count, total/hasMore hợp lệ; member_uid_sources chỉ count, không dynamic keys hoặc UIDvalues.
- Sửa poc/steps.ts: hai lệnh liệt kê dùng module chung, thêm unfriend đã xác minh; không sửa productgateway/AI/scheduler.
- Sửa poc/safety.ts, runtime.ts, main.ts: OperationGate default2 giữ nguyên; riêng2 lệnh liệt kê trần3, unfriend trần1, không cho configure lớn hơn3. Giữ delay1500–2500ms/error latch/no retry/server.lock/savedsession. Help hiện14 lệnh. UID/link vẫn stdinẩn, khôngargv/file/log đầy đủ.
- Tạo poc/owner-protection.ts: đọc bot.db bằng DatabaseSync readOnly, không Store/migrate/createDB; chặn mọi roleowner (kể cả historical/blocked) và bindingactive trên mọiaccount. Kiểm trướcconfirm và ngaytrướcremoveFriend. DBmissing báo rõ nguy cơ và chỉoperatornickphụ mới tiếp tục; DBexisting hỏng/khôngđọcđược/symlink failclosed. Không sửa/thu hồi allowlist.
- Unfriend đòi gõ chính xácXOA, một removeFriend, không retry/undo. Ghi responseType/emptyString đã lọc rồi hỏi quan sát UI; không tự kết luận “đã xóa” chỉ vì API returned.
- Tạo test/poc-members.test.ts(10tests), test/poc-unfriend.test.ts(6tests); thêm2 runtime tests vào poc-runtime.test.ts. Cập nhật POC_RUNBOOK, POC_RESULTS (ghi đúng lỗi do người dùng báo, bản sửa chưa live), ZALO_API_VERIFIED và PROGRESS.

### UX và giới hạn thao tác

pnpm poc list-groups: getAllGroups + batchgetGroupInfo<=50nhóm, chọn chỉ số, hiện thành viên + profile nếu cần ở thao tác3. Không nhập ID/link cho nhóm đang có trong danh sách. pnpm poc list-members: Enter cũng vào luồng chọn này; chỉ nhập ID/link từ câu hỏi đầu nếu nhóm đã biết không nằm trong danh sách, lúc đó2read là đủ.

Nếu chọn0 sau khi đã tiêu2read, lần lấyinfo của nhóm ngoài là thao tác3; chỉ hiệntên/UID sẵn có và member_limit, **không gọi profile lần4**. Có thể chủ động chạy list-members riêng với ID/link ngoài danh sách để lấy profile. Đây là giới hạn do trần3, không phải lỗi che giấu. Inputinvalid hiện định dạng/số lần còn lại tối đa3; không có request trước khi format hợp lệ, lỗi SDK/HTTP không được hỏi lại để retry. Khôngphântrang, không batchlặp hoặc tìmngười hàngloạt.

### Kiểm thử và review

- Regression kiểm dữ liệu chỉUID thiếucurrentMems; memberIdsrỗng + cachecurrentMems; profile thiếuid hoặc thiếu thành viên; Enter/chọn nhóm cùnglần; input sai tốiđa3; UID_0 và formatkhôngbiết; diagnostics không leak rawUID/secret/dynamickeys; manualfallback sau2read không gọi lần4; >50UID chỉ1batch50.
- Unfriend tests kiểm ownerblocked ởaccountkhác + activeemployee binding, đọc DB không thay rows/không tạoDB khi thiếu, DBhỏng failclosed, cancel sai chữ, recheck vừa được cấp quyền, một thao tác/no retry/no rawerrors/UID. Runtime tests xác minh trần3 thực tế khi listing và guard/xóa1lầnkhôngtạoDB.
- Review độc lập chỉ đọc không thấy lỗi vật chất; các đề nghị coverage cho manualfallback/trầnruntime/activebinding/profile50 đã được bổ sung và pass.
- pnpm typecheck: **exit0**.
- pnpm lint: **exit0**.
- pnpm build: **exit0**.
- pnpm test: **21 file, 211/211 PASS** (baseline193 +18mới). Node SQLite ExperimentalWarning là cảnh báo baseline, khôngfailure.
- pnpm poc --help: **exit0**, hiện unfriend và không login/thao tác Zalo. Help nạp env theo node/tsx script nhưng không in hoặc dùng keyGemini; không mởDB người dùng ở lệnhhelp.
- Bốn check và help cuối chạy ngoài sandbox theo cơ chế pnpm/ACLlocal của các lượt trước. Test chỉfakeAPI/tempSQLite. gitdiffcheck khôngbáo lỗi whitespace (có warningLF→CRLF theo cấu hìnhGit).

### Còn cần quan sát thật

Người dùng cần dừng pnpm start rồi chạy lại list-groups hoặc list-members (Enter để chọn) trên nhómthử, xem member rows và field summaries mới. Nếu còn incomplete_members, gửi chỉ group_member_fields/member_uid_sources đãche; không gửi rawobject/link/UID. Formatmembertoken chưa xácminh sẽ bị từchối thay vì guess. Profilethiếu/tênbịẩn/batchtruncated không được gọi lại hoặc tự coi đủ.

Unfriend mới chưa chạy thật; chỉ dùng UIDnickphụ đãkếtbạn và confirmXOA, xem UI để xácminh. Không gọi lại khi timeout. APIpresence và211testpass **không** phải kết luậnPoC liveHOẠTĐỘNG hoặc mởcổng4b. Khôngcó implementation4b, không thaypermissions, khôngmerge.

## Đồng bộ toàn bộ đường chọn nhóm/tải thành viên của PoC gửi tin — 27/11/2026

Người dùng báo list-groups đã chạy thật đủ3thànhviên/tên nhưng mention-one vẫn hỏi ID/link trực tiếp và incomplete_members. Đọc lại xác nhận steps.ts vẫn giữ getTrialGroup/groupRows cũ cho mention-one/many/all và send-resultgroup, trong khi listing đã chuyển sang helper mới. Lỗi đồng bộ luồng, không phải bằng chứng APIprofile hay mention không tồn tại.

### Thay đổi trong phạm vi

- Refactor apps/server/src/poc/groups.ts: export selectGroupAndMembers chung, trả groupID được chọn, tên làm sạch, danh sách UID/name đã normalize/hydrate và metadata quyền; list-groups/list-members, mention-one/many/all và send-resultgroup đều gọi hàm này. Xóa hoàn toàn getTrialGroup/groupRows trong steps.ts. Tìm kiếm toàn src/poc không còn hai symbol cũ; currentMems chỉ còn là một nguồn fallback được kiểm trong groups.ts, không còn điều kiện bắt buộc.
- Tất cả các bước trên đều mở danh sách/sốthứtự; chỉ chọn0 mới hỏi ID/link. Kể cả nhómkhôngcó hoặc danh sáchtrống cũng phải chọn0. Đã bỏ shortcut Enter/ID/link ở đầu list-members. Localformat retries tốiđa3 giữ nguyên; HTTP/SDK lỗi dừng, khôngretry. Profile tốiđa1batch50UID, khôngphântrang, thiếuprofile vẫn hiệnUIDđãbiết. Nếu thật sự không có UIDhợplệ nào, vẫn failclosed với diagnostics/incomplete_members, không bịa người đểtag.
- Sửa poc/safety.ts: OperationGate có ngân sách đọc/gửi riêng. Bước gửi được max4read **và** max1send, không lấy tổng5 để gửi thêm. Read thứ5/send thứ2 bị chặn trướcAPI. Legacybudget vẫn cho lệnh cũ2, listing3read và unfriend1. Delay/errorlatch/abort không đổi.
- Sửa poc/runtime.ts chọn budget4+1 cho mention-one/many/all/send-result. Mọi sendMessage còn lại trongPoC chỉ qua gate.send, không có branch gửi lần2. send-result chỉprivate/group; both bị từchối trướcAPI, muốn thử2đích phải người dùng chủ động chạy2lần.
- Mention hiệndanh sách từhelper; one chọn1chỉsố, many2chỉsốkhácnhau; all hiện lựa chọn0Tấtcả rồi yêu cầuGUI riêng. send_preview xuất nội dungASCII cốđịnh thực gửi, group/name người nhận đãlàmsạch/mask, khôngrawUID/link. Không có send trước preview vàchữGUI; hủy/chọnsai khônggửi.
- Đối chiếu types+source cài **zca-js2.4.0**: sendMessage.d.ts Mention{pos,uid,len}/MessageContent.mentions; sendMessage.js:121–140 chỉ serialize choGroup và uid=-1→type1. Có nhánh tag-all thật trong API sendMessage, không đoán hàm mentionAll hay fallback chữ@. getOwnId.js là getter context local khôngHTTP. Quyền admin/tag-all vànotification thật vẫn chưa được agent nghiệmthu; CLIghi permissionRequirementVerified=false. Thiếu method đã xácminh ởruntime→api_not_found, không đoán APIkhác.
- Không đổi join-group-link (chỉ đọc metadata đểjoin, không tiêu thụ danh sáchmember), friend/ownerguard/scheduler/AI/productgateway. Không4b hoặc merge/commit; giữ nguyên các thay đổi PoC trước đó trong working tree trên codex/phase-4a.

### Tests/review/checks

Tạo test/poc-group-send.test.ts **17tests**: 3kiểu mention vớiUID-onlygroupdata/profile/name/preview/consent/structuredoffsets; send-resultgroup cùnghelper; cancel, profileSDKerror, manualnumeric/link sau0, budget4read+1send, read5blocked/send2blocked, bothrejected, duplicate/outofrange member, tag-all bắtbuộc0+GUI, SDKsenderror/missingreceipt chỉ1attempt. CóRED ở đườnggetTrialGroup cũ trước khi thay, sau đóGREEN. Thêm1 runtimeintegrationtest cho budget thật +delay giữa3reads/1send. Điều chỉnh các testcũ theo UX mới vàsend-result một tin, giữ coverage profilefallback/privacy/inputbudget3/readonlyowner/unfriend.

Reviewer độc lập không thấy lỗi vật chất trong code; các gap có ích (manuallink, wrongindices, allconsent, SDKerror/missingreceipt, read5boundary) đã được bổ sung và pass. Đã sửa các chỉ dẫn cũ còn sót trong POC_RUNBOOK và cập nhật POC_RESULTS với đúng lời người dùng xác nhận listing, không nâng các bướcgửi thành liveHOẠTĐỘNG.

- pnpm typecheck: **exit0** (đợi session kết thúc, không suy chỉ từ việc tsc đã bắt đầu).
- pnpm lint: **exit0**.
- pnpm build: **exit0**.
- pnpm test: **22file,229/229PASS** (baseline211 +18testsmới). Node SQLite ExperimentalWarning vẫn là cảnh báo, khôngfailure.
- pnpm poc --help: **exit0**, không login/call Zalo. Các check chạy như các lượt trước với quyền thực thi pnpm/ACLlocal; test chỉfakeAPI/tempDB, không dữliệu/phiên thật.
- gitdiffcheck không có lỗiwhitespace; có cảnh báoLF→CRLF theo cấu hình Git.

### Nghiệm thu còn lại

Chưa chạy lại mention/send-result trên tài khoản thật trong phiên sửa. Người dùng dừng pnpm start, chạy riêng mention-one/many/all, chọnnhóm→chọnmember/0all→kiểmpreview→GUI, sau đó xácnhậnnotification trênnickphụ. Giữ một listener và khôngretry SDK/unknown. Bướcgửi có thể dùng4read trong nhánhngoài danh sách (listIDs+batchinfo+manualinfo+profile) rồi1send; listingthuần còn3read nên có thểthiếu tên trong nhánhngoài và hiệnbudgetwarning. Không tự tăng trần hoặc gọi trangtiếp.

Không còn đườngcũ phụthuộc currentMems cho các bước dùngmember. Tên/memberlist có thể không đủ theo privacy/schema; không hứa hết incomplete_members ở mọi payload thiếuUID hoặc encoding chưa xácminh. Userquan sát listing3member là bằng chứng của listing đó, không tự chứng minh tag-all/quyền/notification/groupdelivery. Không chạy bot, gửi tin thật, sửa .env/session/DBthật hoặc merge trong phiên này.

## Nhãn @All và preview có chú giải tên — 27/11/2026

Nguồn quan sát thật do người dùng xác nhận: tag1/người và nhiều người được Zalo hiện tên thật thay chữ giữchỗ, không cần sửa; tag-all chữ@TatCa được tôxanh vànotification thật đã đến, nhưng người dùng muốn hiển thị@All. Bot không owner/admin của nhómthử vẫn gửiđược. Không thu thập UID/tên nhóm thật/lograw; chưa có timestampAPI cụthể kèm quan sát. Ghi lại đúng phạmvi này trong POC_RESULTS, không tự kếtluận permission cho mọi nhóm hoặc notification riêng của mọi nick.

Đã đọc lại types+JS installedzca-js2.4.0: Mention{pos,uid,len}/MessageContent.msg/mentions tại dist/apis/sendMessage.d.ts:56–91; handleMentions tại sendMessage.js:121–142 giữ chuỗi msg nguyên vẹn, uid=-1→type1; handleMessage:164–202 gửi message:msg + mentionInfo. SDK không thay nhãn. Tìm types/JS/Markdown của package không có quy định@All là chữ chuẩn bắtbuộc. Đã ghi **chưa xácminh** và chọn@All làm giảthiết hiểnthị cần thửlại, không nói SDK hoặc mọi client bắtbuộc tựthay.

Sửa duy nhất code nhãn/preview tại apps/server/src/poc/steps.ts: tag-all@All, pos theo prefixhiệntại10/len4; giữ uid=-1. Payload/tagngười @ThanhVien1/2 cùng offsets giữ nguyên. send_preview.text là chuỗi gửi nguyên vẹn; annotatedText thêm tên profile đã làm sạch trong ngoặc cạnh từng token cá nhân, chèn từphải sangtrái để không dùng sai offset. Phầnngoặc không đưa vào msg, không làm đổi mentions. Với all, annotatedText=text. Giải thích tên client có thể khác profile, sourceSDK chỉ chứngminh payload giữnguyên, hànhvi Zalo đổi tên là quan sát do người dùng cungcấp.

Thêm3 regression vào test/poc-group-send.test.ts: thấyRED trước sửa (len6, thiếu annotatedText) vàGREEN sau sửa; all exact{uid:-1,pos10,len4}, slice@All, không@TatCa, previewtextkhớp và permissionRequirementVerified=false dùisOwner/isAdminfalse; two cá nhân preview cótên đúng nhưng payloadkhôngcóngoặc/offsets khôngđổi. Cập nhật kỳvọng nhãn cũ của testmention-all sẵn có. Không thay đọc/gửi budget4+1, consentGUI, ownerguard, dataresolver, APIcalls hoặc policyretry.

Kết quả cuối:
- pnpm typecheck: **exit0**.
- pnpm lint: **exit0**.
- pnpm build: **exit0**.
- pnpm test: **22file,232/232PASS** (229 trước +3mới). Có SQLite ExperimentalWarning nhưbaseline, khôngfailure.
- Test dùng fakeAPI/tempDB, không gọiZalo/Gemini thật, không đọc/sửa .env/session/DBthật. Check qua cùng cơ chế quyềnpnpm/ACLlocal như trước.

Files sửa trong lượt này: src/poc/steps.ts, test/poc-group-send.test.ts; docs/research/ZALO_API_VERIFIED.md, POC_RESULTS.md, POC_RUNBOOK.md và docs/PROGRESS.md (codepaths tươngđối apps/server). Các thay đổi PoC trước đangtrong workingtree được giữnguyên, không dọn/commit/merge. Nhánh giữcodex/phase-4a, không triểnkhai4b từyêucầu này.

**Còn cần thửlại** pnpm poc mention-all thủcông, nhómđượcphép, xempreview@All rồiGUI vàkiểm UI/notification. Chưa đánh dấu bản@All đãlivepass; giữpermissionRequirementVerified=false, cần thửlại ởnhómthực tế đượcphép. Không tự gửi thêm để thửnhiềunhãn, không suy quyềnchung từmộtnhóm thử khôngowner/admin.


## PoC: stage và stack an toàn cho lỗi friend-request — 27/11/2026

Yêu cầu: điều tra sdk_error/TypeError giữa login_started và login_restored, trước phone prompt; đối chiếu API, thêm stage/frame an toàn cho lỗi PoC, test và tài liệu. Giữ nhánh codex/phase-4a, không merge, không thêm retry.

Đã đối chiếu installed zca-js2.4.0: sendFriendRequest(msg,userId) có thật và code gọi đúng. Login/options/session loader giống nhau giữa friend-request và friend-lookup; executeStep chỉ chạy sau login_restored. Method gửi thiếu là api_not_found sau login, không giải thích log lỗi trước login_restored. SDK khởi tạo listener/API factories trong login; HTTP version detection có thể nuốt lỗi, guard đã bọc native fetch TypeError thành sdk_error. **Chưa đủ dữ liệu xác định nguyên nhân gốc live cụ thể**: không có frame cũ, chưa xác nhận DNS/transport hay field SDK nào thiếu. Không tuyên bố đã sửa được lỗi live bằng cách đổi tên API hoặc ép cấu hình SDK.

Đã sửa phần làm mất bằng chứng lỗi: stage cố định xuyên runPoc/gate/fetch, lỗi session/client/login/lookup/gửi/listener và cleanup. Giữ sdkClass, top frame an toàn (source-local function, file tương đối và dòng), numeric HTTP/SDK code, cause transportCode theo enum hữu hạn. Không đưa raw error/cause/message/stack, URL, hostname, UID/số/cookie/key hoặc đường dẫn user vào log. Frame không xác minh được bỏ qua/stackAvailable=false. Cleanup lỗi không đè nguyên nhân đầu; lock vẫn được giải phóng trong test.

Regression: RED 5 test trước triển khai vì mất stage/frame; GREEN sau sửa. Tái hiện cả hai command login TypeError trước phone prompt; fetch TypeError qua guard giữ sdk_error/login_http và frame/cause enum; một lần lookup khác dùng cùng fake session vẫn thành công; method thiếu sau login; lookup/send_friend_request/create_client/load_group và cleanup độc lập; stack giả chứa UID/URL/path/message không rò dữ liệu. Mọi test dùng API/fetch giả và thư mục tạm, không gọi Zalo/Gemini thật, không đọc/sửa .env, session hoặc DB thật. Các thay đổi PoC sẵn có được giữ nguyên.

Kiểm tra local: pnpm typecheck, pnpm lint, pnpm build đều exit0; pnpm test **23 file, 251/251 PASS** (232 trước +19 mới). SQLite ExperimentalWarning như baseline. Cập nhật docs/research/ZALO_API_VERIFIED.md và POC_RUNBOOK.md với nguồn/signature, giới hạn kết luận và cách lấy một dòng lỗi đã lọc ở lần chạy thủ công tiếp theo. Không đánh dấu friend-request live đã sửa xong khi chưa có bằng chứng mới.

Rà soát độc lập phát hiện thêm catch nuốt lỗi stop trong observeSession; đã bổ sung cleanup_failed và 3 regression cho stop lỗi lần đầu, giữ lỗi observer chính, cleanup của login trả về sau timeout. Chạy lại đủ bốn lệnh sau chỉnh sửa: tất cả exit0, 251/251 test. Không còn dùng kết quả 248 test trước rà soát làm kết quả cuối.


## Ngoại lệ chủ/binding chỉ cho PoC unfriend — 27/11/2026

Người dùng yêu cầu thử unfriend với tài khoản chính do chính mình sở hữu, đang là UID chủ. Thay đổi giới hạn trong apps/server/src/poc/steps.ts và banner help PoC: guard readOnly vẫn nhận diện owner/binding; thay vì từ chối tuyệt đối, hiện unfriend_owner_warning với hậu quả bot không còn nhắn riêng được cho tài khoản này và phải kết bạn lại. Chỉ chuỗi chính xác XOA CHU cho phép tiếp tục; không trim, không đổi hoa/thường, không chấp nhận XOA/GUI hoặc ký tự thừa. UID không được bảo vệ giữ xác nhận XOA. UID vẫn nhập qua stdin ẩn, không đưa vào argv/log đầy đủ.

Vẫn kiểm DB lần nữa ngay trước removeFriend. Nếu mới có binding sau xác nhận XOA, cảnh báo và yêu cầu XOA CHU trước khi gọi API. Ngoại lệ chỉ là xác nhận cho UID trong lần chạy này, không có cờ/env/quyền lưu lại, không thu hồi owner, không sửa binding hoặc dữ liệu DB. DB đọc lỗi vẫn owner_check_failed, không cho vượt qua. Vẫn tối đa một removeFriend, không retry/undo; không sửa owner-protection.ts, API ZCA hoặc đường code sản phẩm. Không chạy unfriend/live Zalo thật trong lúc sửa.

Tài liệu POC_RUNBOOK mục9b cập nhật cả luồng thường/ngoại lệ/cấp binding trong lúc chờ, cảnh báo, giới hạn và thao tác tự kết bạn lại. Ghi rõ: **quy tắc “sản phẩm không xóa bạn chủ nhà hàng” là đề xuất chưa chốt và sẽ bàn lại**; ngoại lệ PoC không quyết định chính sách sản phẩm và không được nối vào sản phẩm/AI.

Test tại poc-unfriend.test.ts: thấy RED trước sửa (11 trường hợp thất bại vì protected_owner), GREEN sau sửa. Bổ sung 10 test ngoài 6 cũ, tổng16 trong file: exact phrase và các biến thể bị hủy; owner kể cả blocked và binding active được xóa đúng UID một lần sau xác nhận; cảnh báo mất khả năng nhắn riêng/kết bạn lại; byte DB SQLite tạm trước/sau không đổi; binding mới cần xác nhận mạnh; DB check cuối lỗi ngăn side effect; SDK lỗi không retry và không lộ UID/exception. Sửa kỳ vọng test từ chối tuyệt đối cũ theo yêu cầu mới, giữ test bình thường XOA, dữ liệu DB thiếu/hỏng và readOnly guard.

Kiểm tra sau code/help/docs: pnpm typecheck **exit0**, pnpm lint **exit0**, pnpm build **exit0**, pnpm test **23 file,261/261 PASS** (251 trước +10). SQLite ExperimentalWarning như baseline. Chỉ dùng fetch/API giả và DB/thư mục tạm; không đọc/sửa .env, phiên hoặc DB thật. Các thay đổi sẵn có giữ nguyên. Không commit/merge; nhánh codex/phase-4a. Chưa xác nhận ngoại lệ đã chạy live; người dùng sẽ chủ động chạy pnpm poc unfriend và tự kết bạn lại sau thử.


## Vào nhóm bằng link trực tiếp trong chat — 27/11/2026

Người dùng đã thu hẹp yêu cầu: bỏ nhận sự kiện lời mời đến/tự chấp nhận; **chỉ tích hợp vào nhóm bằng link để thử thật trên Zalo, không dùng terminal PoC**. Đã tạo nhánh codex/phase-4b giữ toàn bộ thay đổi sẵn có, không stash/reset/commit/merge. Thiết kế và kế hoạch: docs/superpowers/specs/2026-11-27-phase-4b-chat-design.md và plans/2026-11-27-chat-join-group.md. Các chức năng khác của bản thiết kế4b là để sau, không tự triển khai.

Thay đổi sản phẩm:
- src/zalo/group-link.ts: URL parser local/canonical hóa hostname, nhận link trong câu, loại nhiều link/query/hash/tên miền giả, kể cả URL hostname mã hóa; không để link lên Gemini/history. Nhận confirm/cancel/help local.
- src/conversation/group-join.ts và orchestrator.ts: auth chủ active/chat riêng, preview tên/số thành viên, xác nhận ok/đồng ý/gửi hoặc hủy/không qua Zalo. Một pending/chủ, không thay âm thầm, TTL mặc định5phút, kiểm quyền lại trước API; local reply không vào ngữ cảnh AI. Link có prefix chứa secret vẫn bị lớp privacy từ chối, không bỏ kiểm secret ngoài URL hợp lệ.
- db/group-join-store.ts + migration/schema/store: SQLite v4, group_join_actions, audit chỉ metadata/đích che, breaker; transaction claim trạng thái sending trước gọi SDK; restart sending→unknown, xóa link khi kết thúc/hết hạn, prune và purge liên quan. Unknown/inflight theo toàn bot account+group, kiểm atomically cả khi xác nhận pending của chủ khác, không thực hiện lại. Nhóm khác vẫn có thể dùng sau unknown. Không sửa role/quyền/binding khách, chưa tạo group_bindings hoặc bật gửi nhóm.
- zalo/gateway.ts, types.ts, main.ts: reuse đúng API/session/listener server, chia sẻ queue/delay/rate cap với gửi riêng. getGroupLinkInfo một lần để preview; joinGroupLink đúng1lần sau confirm; tối đa1getGroupInfo+getOwnId local để kiểm membership, không phân trang/poll/retry. Rỗng không phải joined; absence không phải bằng chứng chưa là member. Code240 nói nhóm cần duyệt, không khẳng định request đã tạo;178 vẫn cần bằng chứng membership. Các promise SDK có observer cho restriction về muộn sau deadline, callback main lưu breaker.
- config.ts/.env.example: GROUP_JOIN_CONFIRM_SECONDS=300, GROUP_JOINS_PER_DAY=3 theo khách, GROUP_JOINS_SYSTEM_PER_DAY=10 toànDB, ngày Việt Nam; hạn mức reservation tại claim, không tự đổi .env thật. cli.ts thêm admin reset-group-join-breaker với đúng --confirm MO_LAI_VAO_NHOM sau khi Admin kiểm tra thủ công; không replay hành động cũ.

Test: test/chat-join.test.ts18, test/group-join-store.test.ts5, thêm9 gateway cases (32 test mới so với261). RED14 trước tích hợp; encoded hostname2RED trước sửa parser; GREEN cuối. Bao gồm preview/confirm/cancel/TTL/isolation/dedupe/revoke, newlink không đổi pending, unknown không retry/cross-owner pending cũ, caps/breaker, crash recovery, audit không link/UID/nội dung, purge và migrationv3→v4 giữ owner, callback restriction sau timeout, rỗng và membershipverification, quyền sau pacing. Reviewer độc lập đọc-only phát hiện hai lỗi scope uncertainty và hostname mã hóa; đã sửa/test lại, reviewer xác nhận không còn issue quan trọng trong phạm vi.

Kết quả cuối: pnpm typecheck **exit0**, pnpm lint **exit0**, pnpm build **exit0**, pnpm test **25file,293/293PASS**. SQLite ExperimentalWarning nhưbaseline. Không dùng test giả làm chứng minh join thật. Cập nhật README, .env.example, MANUAL_TEST, POC_RESULTS và ZALO_API_VERIFIED với cách dùng/nguồn/giới hạn. Giữ CLI PoC độc lập, không import consent/runtime vào sản phẩm.

Đã tiến hành bật bot để người dùng thử thật: preflight chỉ đọc cờ cấu hình/sự tồn tại phiên/lock, không in giá trị .env/cookie/UID; có phiên đã lưu và chưa có server.lock. Khởi động build mới bằng tiến trình node nền cửa sổ ẩn trên máy này (PID14760), dùng .env local qua runtime bình thường, không in secret. Health local **HTTP200, status=ok, zalo=online**; kiểm tiến trình còn chạy và server.lock đúng PID đã mở. Startup áp dụng migration4 theo luồng app, không sửa dữ liệu phân quyền. Không tự gọi join, không gửi link thử, không chạy PoC hoặc nhận/accept friend event; chỉ user gửi link và đồng ý qua chat mới kích hoạt join. Sau khi bật bot vẫn phải giữ máy/mạng hoạt động.

**Chờ nghiệm thu live:** người dùng gửi link nhóm được phép qua chat riêng, xem preview rồi đồng ý, kiểm membership hoặc yêu cầu duyệt trong Zalo. Chưa có quan sát xác nhận join-chat thành công trong phiên triển khai này; không ghi đãlivepass từ healthonline. Không merge nhánh.


## Luồng chat v2 tự thực hiện theo yêu cầu đã chốt — 27/11/2026

Người dùng đổi thiết kế: link/số riêng tự thực hiện rồi báo kết quả, cấp số Nhóm1/2 theo khách, gửi/lịch nhóm theo số, mặc định@All nếu không chỉ định người; có tagtên thì chỉtagngười thật. Người dùng xác nhận “Nhắn và đặt lịch luôn; chỉ hỏi khi chưa rõ nhóm, người hoặc giờ”. Không yêu cầu duyệt lại. Spec/plan: 2026-11-27-chat-actions-v2.md trong docs/superpowers/specs và plans. Giữ codex/phase-4b, không commit/merge, không thêm friend-events/autoaccept/unfriend vào sản phẩm.

Triển khai:
- ChatGroupJoin tự preview nội bộ rồi claim và join một lần, không chờ ok. Khi membership đã xác minh, gán group_bindings số ổn định theo khách và duy nhất group_id; nhóm không được gán qua khách/tài khoản khác. Link lặp tới membership đã biết/đang duyệt/unknown có thể đọc membership một lần để cập nhật, không tự join lại trạng thái approval_required/unknown. Không gán số khi chưa xác minh. Số không đổi qua restart/đổi tên; /nhom liệt kê.
- conversation/group-command.ts nhận số Việt Nam riêng (+84/0), parser nhóm/giờ/ngày/tên/body theo backend. Thời gian trước câu lệnh là giờ gửi; giờ trong body được giữ là nội dung. Hỗ trợ ngày mai/hôm nay/ngày rõ hoặc khoảng sau; ngày/giờ chưa rõ thì hỏi. Nhóm0/số quá lớn không fallback sang nhóm duy nhất, thiếu người sau tag không defaultAll.
- conversation/zalo-actions.ts thực hiện lookup/request từ số mà không AI, không lưu số thô; kết quả riêng về chủ. Lời mời requested không có nghĩa đãthànhbạn; SDK225/unknown/restriction báo đúng mức. Contact reservation atomic theo bot account/UID chặn hai khách gửi trùng; recovery trạng thái đanggửi thànhunknown.
- Gửi nhóm/lịch nhóm qua localservice, không cần xác nhận. Chỉ khi không đủ nhóm/người/giờ mới có clarification TTL5phút. Có lựa chọn đánh số, alias theo khách/nhóm/UID, đổi lệnh/link/số thì bỏ lựa chọn cũ. Backend đối chiếu tên có dấu trước, không tự coi Hùng/Hưng là cùng người. Alias UID khôngcòntrong roster phải chọn lại. Roster<=50, chưađủ thì không coi match đơn là unique. AI chỉ gợi ý candidates khi cần, một generate terminal, khôngcontinuation; tên đãlọc, mãứngviêntạm, không UID/phone/link/body gửi nhóm tới AI. Đầu ra chỉ ánhxạ vào roster thật và còn cần người chọn nếu chưa xácđịnhchắc.
- Gateway dùng đúng findUser/sendFriendRequest/getGroupInfo/getGroupMembersInfo/getOwnId/sendMessage có thật của SDK2.4.0. Cùng phiên/listener/queue/pacing. GroupText dựng metadata mentions -1/pos/len choAll hoặcUIDngười, không cùngAllkhi chọnngười; Unicodebody giữ offsetsJS. SDKsend kiểm lại membership vàauth bêntrongqueue ngaytrướcnetworksend, người đãrời/khôngverify thìtừchối, không tựthay bằngAll. ID server chỉ là accepted, không delivery/read.
- SQLite migration5/schema/ZaloActionStore lưu groupbindings, bot_contacts, ledger scheduled/sending/sent/unknown/failed/cancelled/missed, audit chỉmetadata, clarification vàaliases; transaction reserve trướcsideeffect, recover sending->unknown không replay, giữ scheduled qua restart, purge theo khách vàprune nội dung kếtthúc. Scheduler gọi groupTick mộtlần, claimatomic trướcread/sideeffect, kiểm active/binding/membership/grace tại lúcgửi, expected-state finish khôngđèworkerkhác, abortkhiSchedulerstop. /lich và /huy-lich dùngđược cảlịchriêng/nhóm. Kếtquảlịch/missed/failure báo riêngchủ nếu còn quyền.
- Hạn mứcenv mặc định: friend5/khách20/system/ngày, groupmessage50/khách200/system/ngày, maxmentions10, join3/khách10/systemnhưtrước; ngàyViệtNam. Breaker chủđộng persistent, nhậncảrestriction vềmuộn; Admin reset-zalo-action-breaker --confirm MO_LAI_THAO_TAC saukiểmtraZalo, khôngchạy lại actioncũ. Không sửa .env thật hoặc role/alloweduser/bindingquyềnchủ.

Test/verification: 5 ca đầu RED trướccodev2; thêmcase disambiguation/alias/time/job/dedupe/quotas,privacy/crosscustomer/purge/restart/claimconcurrency. Reviewerđộc lập phát hiện incomplete-rosterfalseunique, phonetrongtênlọtAI, pendingapprovalresubmit, URLtrongtaglọtAI vàgroup0; tấtcả cóRED→GREENregression. ThêmtestHùng/Hưng+stalealias, targetoversize/baretag, structuredmentions/SDKargorder/pre-sendmemberleft. Casev1 cóxácnhận được cậpnhật sang semanticsauto, khônggiữtest đòi hỏi hànhvị cũ. Reviewer xácnhận cácfix; ràsoátcode readonly, không đụng phiên/DBthật.

Kếtquả cuối saucode: pnpm typecheck **exit0**, pnpm lint **exit0**, pnpm build **exit0**, pnpm test **27file,324/324PASS**. SQLiteExperimentalWarning nhưbaseline. README/.env.example/MANUAL_TEST/API_VERIFIED/POC_RESULTS cậpnhật; codekhông lấykếtquảmock làmnghiệmthulive.

Nạp bản mới: dừng đúng node botv1 tôi đãbật PID14760, kiểm filename server.lock trong DATA_DIR cấu hình, realpath khôngsymlink/root, PID và nonce trước/sau khôngđổi, chỉ dọn khóa của tiếntrình đó saukhiđãchếtdừng; không tự reclaimkhóa khác. DATA_DIR nằm ngoài repo nên lầncheckworkspaceroot banđầu dừngtrước tácđộng, sauđó giới hạnđúng configuredDATA_DIR vàfilekhóa sởhữumới làmtiếp. Khôngđọcin secret/session/UID/.env values, không xóaDB/phiên. Khởiđộng nodev2nền cửa sổẩn PID20648, dùngruntime .env local bìnhthường, migration5 quaappstartup. Healthđầutiên503/connecting khiđangkhôiphụcphiên; kếtquảready đượcghi tiếp bên dưới.

Chưa tự gửi link/số/tin nhóm để testthật. Chủ tự nghiệmthu từZalo, không cầnterminalPoC. Máy này phải bật/cómạng; chưa triểnkhai serverngoài. Khôngmerge.

Xác minh runtime cuối: **HTTP200, status=ok, zalo=online**, server.lock khớp PID20648 của bảnv2 vừa bật. Bot sẵn sàng để chủ gửi link/số/lệnh nhóm từ điện thoại. Chưa tự thực hiện side effect nghiệmthu; kếtquả live cần chủ quan sát.

## Sửa nhận diện link nhóm từ rich preview — 27/11/2026

Zalo có thể gửi nội dung tin nhắn kèm tiêu đề nhóm và dấu câu quanh URL, thay vì chỉ chuỗi URL thuần. Parser tham gia nhóm nay trích đúng một URL HTTPS `zalo.me/g/<mã>`, bỏ dấu câu kết thúc an toàn, vẫn từ chối query/hash hoặc nhiều link. Thêm regression test cho rich-preview title; test luồng join **19/19 pass**. Không tự gửi lại link cũ; sau khi bot online, chủ gửi lại link cần tham gia.

Số điện thoại cũng được xử lý tương tự: parser nhận đúng một số Việt Nam hợp lệ nằm trong nội dung preview/tên liên hệ, chuẩn hóa về dạng `0...`, nhưng không tự hành động nếu có nhiều số hợp lệ hoặc chuỗi không đủ định dạng. Thêm regression test preview số điện thoại; test chat actions **23/23 pass**, typecheck pass.

Sửa thêm cú pháp nhóm: `nhắn nhóm 1 tag Hùng lau sàn` (không có dấu hai chấm) được tách thành tên Hùng và nội dung “lau sàn” khi tên là một từ; lỗi cú pháp được trả cục bộ, không rơi xuống Gemini. Test chat actions **24/24 pass**, build pass.

## Trích URL từ rich preview/card Zalo — 27/11/2026

Thêm `zalo/link-extractor.ts`: đọc `data.content`, các trường URL an toàn trong `attachments` và duyệt đệ quy `params`; giải mã `&amp;`, chuẩn hóa dấu câu, lọc HTTPS/HTTP và loại trùng, không throw. `normalizeMessage` dùng URL trích được khi card không có nội dung chữ, nên card mời nhóm có thể đi qua cùng luồng join hiện có. `DEBUG_LINK=1` chỉ ghi loại tin và số URL, không ghi URL/token/nội dung. Thêm 4 case extractor và case normalize rich preview. Kết quả: **pnpm typecheck/lint/build/test pass; 27 file, 331 test**.

Bổ sung theo type ZCA-JS `TAttachmentContent`: card thực tế có thể đặt `href/thumb/params` trực tiếp trong `data.content` object, không có `data.attachments`. Extractor nay đọc cả các field trực tiếp này; regression gateway **32/32 pass**.

## Styles cho thông báo thao tác — 27/11/2026

Thêm `zalo/notification.ts` với `buildNotification`, `buildOperationalNotification` và `addStyle`; text sạch không markup, emoji tiêu đề, nhãn **Chi tiết**, màu ZCA-JS map đúng (`b`, `c_f27806`, `c_15a85f`, `c_db342e`) và offset UTF-16 khớp API. Gateway gửi `MessageContent {msg, styles}` qua queue; fallback text thuần vẫn giữ cho mock/kênh không hỗ trợ. Chỉ áp dụng cho thông báo local/action và scheduler; câu trả lời Gemini giữ nguyên. Test mới 2 case; typecheck/lint/build pass, toàn bộ test trước đó **334/334 pass**.
## Triển khai VPS — 27/11/2026

Kiểm tra VPS bằng tài khoản `zalobot`: Node24.11.1, pnpm11.25.0, PM2 có `zalo-bot`; trước triển khai PM2 crash-loop do `server.lock` trỏ PID đã chết và health down. Đã tạo source backup và SQLite snapshot bằng `VACUUM INTO` sau khi dừng bot, không chạm `.env`, DB gốc hoặc session. Sửa `acquireProcessLock` reclaim có điều kiện stale PID chết và kiểm tra nội dung file không đổi; PID đang sống/malformed vẫn fail closed. Upload staging sạch, install/build trên VPS, giữ bản cũ rollback, khởi động lại PM2 bằng `npm start`; xác nhận **health HTTP ok, zalo online**, PM2 `enabled/active`, `pm2 save` thành công. Tạo `scripts/deploy-vps.ps1` dùng SSH key/agent, không chứa mật khẩu.
## Sửa truy vấn nhóm và card danh bạ trên VPS — 28/11/2026

Live test cho thấy bản VPS cũ rơi các câu “Danh sách nhóm đang có”, “Nhóm 1 tên gì” xuống Gemini, và card danh bạ có số không được nhận. Đã bổ sung pattern truy vấn nhóm tự nhiên, extractor `phone/phoneNumber` trong `data.content`/`params` của card ZCA-JS, và regression tests. Local: typecheck/lint/build pass, **28 file, 336 test pass**. Đã backup source + `bot.db`, `bot.db-wal`, `bot.db-shm` sau khi dừng PM2, upload staging sạch, chuyển phiên bản giữ rollback, rồi restart bằng PM2. Xác nhận `health={"status":"ok","zalo":"online"}`, PM2 startup enabled/active và `pm2 save`; không reboot, không ghi đè `.env`/data/session.
## Sửa card danh bạ không phản hồi — 28/11/2026

Mở rộng extractor cho card ZCA-JS có `content/params` là JSON hoặc chuỗi tham số (`phone=...`), chỉ đọc các khóa điện thoại tường minh và không đoán từ UID. Thêm regression test; local **28 file, 337 test pass**, typecheck/lint/build pass. Đã triển khai lại VPS với backup trước chuyển phiên bản; PM2 `zalo-bot` online, health `{"status":"ok","zalo":"online"}`, startup enabled/active, không reboot và không ghi đè `.env`/database/session.

## Trạng thái tham gia nhóm rõ ràng — 28/11/2026

Thông báo vào nhóm nay phân biệt mã nhóm ổn định và trạng thái: đã ở trong nhóm (không gửi lại), đã tham gia, yêu cầu đang chờ duyệt, và yêu cầu đã được duyệt khi lần kiểm tra sau xác nhận bot là thành viên. Khi kiểm tra phát hiện bot không còn trong nhóm đã bind, bot báo cảnh báo và không tự gửi lại yêu cầu. Bổ sung regression test cho chuyển trạng thái chờ duyệt → đã duyệt; không ghi UID/link đầy đủ vào log.

Đã triển khai bản build này lên VPS sau khi sao lưu source và các file SQLite lúc bot dừng; không ghi đè `.env`, database hoặc session. PM2 `zalo-bot` online, health `{"status":"ok","zalo":"online"}`, `pm2-zalobot.service` enabled/active và đã `pm2 save`.

## Giao diện quản lý web — 29/11/2026

Đã upload source `apps/web`, cài dependency và build thành công trên VPS (`vite build`, tạo `apps/web/dist`). Bot không bị dừng; health vẫn `{"status":"ok","zalo":"online"}`. VPS hiện chưa có Nginx/reverse proxy và giao diện quản lý chưa được mở public để tránh phơi API quản trị chưa có lớp xác thực; cần chốt domain, HTTPS và cơ chế đăng nhập trước khi phục vụ Internet.

Preview nội bộ chạy bằng PM2 `zalo-web` tại `127.0.0.1:4173`, proxy `/api` sang bot `127.0.0.1:3000`. API server đã build/restart; health và `/api/status` trả lời bình thường. Truy cập từ máy cá nhân qua SSH tunnel, không mở cổng public.

## Cập nhật tính năng lịch nhóm và quản trị — 29/11/2026

Đã đồng bộ bản cập nhật lên VPS: lịch nhắn nhóm hằng tuần theo giờ Việt Nam, nhóm đánh số riêng theo từng tài khoản và API gán nhóm, ghi chú nhắc lúc 06:00 với đánh số/đánh dấu hoàn thành, cùng giao diện web quản lý tương ứng. Parser giữ nguyên nội dung sau dấu hai chấm (ví dụ “gửi lịch”), và các ghi chú bị giới hạn độ dài được ưu tiên luân phiên để không bỏ sót lâu dài. Vite preview cho phép cả hostname nip.io và `admin.phonghuynh.dev`.

Kiểm tra trên VPS: typecheck, build server, build web và toàn bộ test đều pass trước khi restart PM2 và kiểm tra health.
# Cập nhật 2026-11-30

- Thêm vai trò `store_manager` (chủ cửa hàng): dùng được các chức năng nhóm, ghi chú, lịch và Gemini như chủ; bị từ chối riêng thao tác gửi lời mời kết bạn.
- Dashboard cho phép chọn vai trò khi cấp quyền; CLI hỗ trợ `pnpm admin add-store-manager --customer <mã-khách> --uid-stdin`.
- Migration SQLite v6 giữ một owner đang hoạt động cho mỗi khách hàng; đã kiểm thử 30 file / 349 test trên VPS.

