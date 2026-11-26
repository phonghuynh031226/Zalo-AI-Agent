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
