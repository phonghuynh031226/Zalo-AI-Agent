# Zalo AI Agent

Trợ lý AI tiếng Việt cho chủ nhà hàng qua tài khoản Zalo cá nhân dành riêng cho bot.

Đã triển khai code **giai đoạn C và Đợt 4a**: chat Gemini, quyền chủ nhà hàng, ghi chú local, nhắc riêng một lần, báo ghi chú sáng và thông báo khởi động. Người dùng đã xác nhận C chạy thật; **Đợt 4a mới kiểm thử tự động, còn cần nghiệm thu local theo MANUAL_TEST**.

- [Nghiên cứu 9 repo mẫu](docs/research/REFERENCE_REPOS.md)
- [API ZCA-JS đã xác minh và phần cần PoC](docs/research/ZALO_API_VERIFIED.md)
- [Thiết kế chat AI và câu hỏi cần quyết định](docs/research/AI_CHAT_DESIGN.md)
- [Tiến độ và kết quả lệnh thực tế](docs/PROGRESS.md)
- [Hướng dẫn cấu hình và kiểm thử thật](docs/MANUAL_TEST.md)
- [SDK Gemini đã kiểm chứng](docs/GEMINI_SDK_VERIFIED.md)

## Chạy local

Cần Node 24 LTS và pnpm 11.25.0. Tại root repo:

```powershell
pnpm install --frozen-lockfile --ignore-scripts
pnpm typecheck
pnpm lint
pnpm build
pnpm test
Copy-Item .env.example .env
```

Điền key/model trong `.env` bằng editor local, không gửi giá trị thật vào chat. `GEMINI_MODEL` không có mặc định. Chọn model hỗ trợ text/function calling, kiểm quota project trong AI Studio; mặc định nội bộ 10 lượt/phút/chủ và 100 lượt/ngày, chỉnh qua env.

```powershell
Read-Host 'UID chủ nhà hàng' | pnpm admin add-owner --customer restaurant-a --name 'Nhà hàng A' --uid-stdin
pnpm start
```

Mở ảnh QR theo đường dẫn CLI in ra và quét bằng tài khoản Zalo của bot. Health local: `http://127.0.0.1:3000/health`. CLI không cần key Gemini để cấp/khóa quyền. Chi tiết ACL, lock, restart và thu hồi ở [hướng dẫn](docs/MANUAL_TEST.md).

## Hành vi ghi chú và quyền

- Chỉ UID owner active của customer active được dùng bot. Một owner/customer; nhóm, self, người lạ, nhân viên và khách khóa bị bỏ qua im lặng.
- `Lưu ghi chú: ...`, `Xem ghi chú của tôi`, `/ghi-chu <mã>`, `/xoa-ghi-chu <mã>` chạy local. Nội dung note và danh sách không gửi lại Gemini/history. Cú pháp note chưa rõ được hướng dẫn local.
- Từ chối password/OTP/thẻ/giấy tờ trước AI hoặc lưu note; filter bảo thủ, có thể từ chối nhầm chuỗi số. Không bảo đảm nhận diện mọi bí mật chưa có nhãn. Chat thông thường che phone/email/UID trước Google.
- Context giữ N message hoàn tất mới nhất và xóa nội dung sau 30 ngày khi app có cơ hội dọn. Note đến khi chủ xóa; CLI có purge customer. Đợt4a thêm scheduler SQLite trong cùng tiến trình.
- Gemini lỗi có fallback Việt; send Zalo chưa rõ → unknown + log mã, không tự resend. Không hứa exactly-once hoặc tránh khóa nick nhờ delay.

Stack: Fastify, TypeScript strict, Pino, SQLite/Drizzle, ZCA-JS 2.4.0, `@google/genai` 3.6.1, Zod, Vitest, ESLint. `patches/zca-js@2.4.0.patch` sửa duy nhất type entrypoint cho NodeNext, không đổi API/runtime. Không cài/chạy hoặc lấy code từ các ZIP mẫu, đặc biệt flow/alden. C + Đợt4a chỉ nhắn riêng chủ; chưa triển khai scheduler nhóm/tag/onboarding/dashboard/media/đa provider.

## PoC Zalo độc lập

Nhánh `codex/poc-zalo` có các lệnh thăm dò `pnpm poc <tên-bước>`; xem `pnpm poc --help` và [runbook](docs/research/POC_RUNBOOK.md). Đây là PoC chạy thủ công, không tích hợp vào AI/tools/scheduler sản phẩm. Dừng `pnpm start` trước; dùng phiên bot thử đã lưu, nhập đích qua stdin ẩn. Không retry hoặc tự gửi lại kết quả unknown. [Bảng kết quả](docs/research/POC_RESULTS.md) phân biệt API đã xác minh với các bước **chưa chạy thật**; không coi test giả là nghiệm thu live. Không merge.

## Nhắc riêng và báo ghi chú — Đợt 4a

Nhắn riêng `Nhắc tôi uống nước sau 2 phút`, hoặc `Nhắc tôi gọi bếp ngày mai 07:00`. Thiếu ngày/buổi như `7h` thì bot hỏi lại. Xác nhận tạo lịch do backend trả sau khi DB lưu thành công, có mã UUID và giờ Việt Nam. `/lich` hiện5 lịch gần nhất còn chờ và số còn lại; `/huy-lich <UUID>` hủy lịch scheduled của chính chủ. Lịch sending không thể hủy. Không nhắc định kỳ/sửa lịch/nhắn nhóm hoặc người thứ ba.

Backend chèn thứ/ngày/tháng/năm và giờ Asia/Ho_Chi_Minh vào system context mỗi lượt; không có lượt Gemini thứ2 sau get_current_time. Thời gian tương đối neo vào lúc nhận yêu cầu, được kiểm lại khi lưu. Công cụ xem giờ vẫn dùng khi chủ hỏi giờ. Bộ kiểm thời gian bảo thủ chỉ nhận biểu thức đã xác minh; câu hỏi tiếp nối cần nói rõ ngày/buổi, không đoán ý từ lịch sử cũ. Nội dung nhắc phải khớp toàn bộ phần backend xác định, không cho model lược bớt phủ định.

Mặc định quét15s, trễ tối đa15phút vẫn gửi; quá hạn thì missed và một tin báo lỡ có mã lịch. Ghi chú chưa báo trước07:00 được backend gom gửi buổi sáng, gửi bù đến12:00; phần không hiện do giới hạn tin giữ lại cho hôm sau. Notes không gửi Gemini. Unknown không tự gửi lại và các note thuộc báo cáo unknown không tự báo lại ngày sau; vẫn xem được bằng lệnh ghi chú local.

Sau kết nối đầu của tiến trình, chủ active nhận thông báo bot hoạt động, cooldown SQLite30phút (giữ cả unknown), tắt bằng STARTUP_NOTICE_ENABLED=false. Mọi gửi dùng chung delay/rate gateway và kiểm lại quyền sau pacing. Chỉ known rejection trước SDK mới retry tối đa3 lần, rồi failed; không retry timeout/missing receipt. MigrationV3 tự áp dụng khi mở DB bằng bản build mới; hãy sao lưu DB local khi bot đã dừng trước nâng cấp. Chi tiết cấu hình, backup và nghiệm thu ở [MANUAL_TEST](docs/MANUAL_TEST.md). Không đổi .env thật tự động.


## Điều khiển Zalo bằng chat — luồng tự thực hiện

Chỉ chủ active nhắn riêng cho bot. **Không cần tiền tố và không cần xác nhận** cho link nhóm/số điện thoại: gửi riêng một link https://zalo.me/g/<mã> để bot tham gia; gửi riêng một số Việt Nam hợp lệ (0… hoặc +84…) để bot tra cứu và gửi một lời mời kết bạn. Bot báo kết quả sau thao tác. Không tìm thấy trả lời trung tính; timeout/kết quả chưa rõ không tự gửi lại. SDK có thể xử lý lời mời đi thành acceptance nếu đối phương đã mời trước; không triển khai listener nhận lời mời hay tự accept người lạ.

Khi membership đã xác minh, bot cấp số nhóm cố định: **Nhóm 1 (Bếp), Nhóm 2 (Kho)**. /nhom xem nhóm của bạn. Số giữ qua restart/đổi tên, không phải Zalo ID; một nhóm chỉ thuộc một khách/tài khoản bot. Link lặp tới nhóm đã ở trong chỉ kiểm/xác nhận membership và giữ số cũ. Nhóm đang chờ duyệt/unknown: gửi lại link chỉ để kiểm tra trạng thái, không join lại; chỉ cấp số khi xác minh bot đã là thành viên. Cần Admin xử lý nếu nhóm thuộc khách khác.

Ví dụ gửi ngay hoặc hẹn giờ:

- **Nhắn ngay nhóm 1: chuẩn bị nguyên liệu sớm** → gửi “@All chuẩn bị nguyên liệu sớm”.
- **8h ngày mai nhắn vô nhóm 1 chuẩn bị nguyên liệu sớm** → đặt lịch 08:00 ngày mai theo giờ Việt Nam, bot báo lại ngày/giờ/mã lịch.
- **Nhắn ngay nhóm 1 tag Hùng: 9h lau sàn** → gửi ngay mention thật tới đúng thành viên, nội dung “9h lau sàn”; 9h là nội dung, không phải giờ gửi.
- **9h ngày mai nhắn nhóm 1 tag Hùng: lau sàn** → hẹn giờ gửi, chỉ tag người đã phân giải.

Không chỉ định tag thì **mặc định @All**. Có tag người thì không thêm @All. Tên khớp duy nhất trong danh sách đầy đủ được dùng ngay; tên gần giống/trùng/tên Zalo khác thì hỏi lựa chọn đánh số. AI chỉ gợi ý từ tên trong roster thật bằng mã ứng viên, backend không nhận UID do AI bịa. Không gửi UID/số/link/nội dung cần nhắn vào AI tìm tên. Người dùng chọn một lần có thể lưu bí danh riêng cho nhóm; người đó rời nhóm thì hỏi lại, không đổi UID âm thầm. Roster hiện giới hạn 50 người, không tự phân trang; dữ liệu chưa đầy đủ thì không coi một tên là khớp duy nhất.

Bot nhắn/đặt lịch ngay khi đủ dữ liệu; chỉ hỏi khi nhóm, người hoặc giờ chưa rõ. Nếu chỉ có một nhóm, có thể nói **tag Hùng nhắc lau sàn vào 9h**: đây là gửi ngay với giờ nằm trong nội dung; để hẹn gửi, ghi ngày/giờ trước câu lệnh và số nhóm. /lich liệt kê cả lịch riêng/lịch nhóm; /huy-lich <mã> hủy lịch chưa gửi. Lịch nhóm lưu SQLite, chạy một lần; lúc gửi kiểm lại quyền, nhóm và người được tag. Người đã rời nhóm/không xác minh được hoặc lịch lỡ quá ngưỡng thì không gửi, báo chủ. Restart khi sending thành unknown, không replay.

Giới hạn env mặc định: GROUP_JOINS_PER_DAY=3/khách, GROUP_JOINS_SYSTEM_PER_DAY=10/toàn DB; FRIEND_REQUESTS_PER_DAY=5 và FRIEND_REQUESTS_SYSTEM_PER_DAY=20; GROUP_MESSAGES_PER_DAY=50 và GROUP_MESSAGES_SYSTEM_PER_DAY=200; GROUP_MAX_MENTIONS=10. Ngày Việt Nam, dùng chung pacing/rate cap gateway. Hết quota hoặc bị Zalo hạn chế thì không vượt qua. Admin kiểm tra thủ công rồi dùng **pnpm admin reset-zalo-action-breaker --confirm MO_LAI_THAO_TAC**; không replay yêu cầu cũ. GROUP_JOIN_CONFIRM_SECONDS là biến cũ cho TTL nội bộ, không còn xác nhận chat v2.

Số/link xử lý backend trước AI/history; không lưu số thô. Audit không ghi nội dung hoặc UID/số/link đầy đủ. Schema SQLite v5 lưu binding, liên hệ, bí danh, lựa chọn và lịch; purge-customer xóa dữ liệu theo khách. Thay đổi không sửa role/binding chủ đã có. Biên nhận gửi là mã tin server, không phải thiết bị đã đọc/nhận thông báo. Kết quả unknown không tự gửi lại, kể cả sau restart.

Không cần terminal cho từng thao tác, chỉ cần bot server đang online trên một máy có mạng; máy cá nhân tắt thì bot cũng tắt nếu chưa triển khai máy chủ khác. Không tích hợp unfriend, friend-events/auto-accept hoặc gửi nhiều nhóm cùng lúc trong luồng này. PoC CLI vẫn độc lập, không chạy song song listener. Xem MANUAL_TEST để nghiệm thu live; unit test không chứng minh thao tác thực đã tới Zalo. Không merge.
