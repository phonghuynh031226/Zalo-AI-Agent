# ZCA-JS: API đã xác minh

Ngày kiểm tra: 26/11/2026. Package đích: **`zca-js@2.4.0`**, upstream `RFS-ADRENO/zca-js`, MIT, Node yêu cầu `>=18.0.0`. Máy khảo sát Node `v24.11.1`, pnpm `11.25.0`.

## Phương pháp và mức độ xác minh

Đã truy vấn npm registry bằng `pnpm view zca-js version dist.integrity dist.tarball engines --json`, kết quả latest `2.4.0`; sau đó cài vào **repo dự án**, không phải repo mẫu, bằng `pnpm install --ignore-scripts`. Cài thành công 31 package; không chạy lifecycle scripts. Có cảnh báo deprecated transitive `crypto-js@4.2.0`; đây chưa phải kết luận có lỗ hổng, cần theo dõi khi triển khai. Không thực hiện nâng pnpm theo thông báo của CLI.

Ở cuối giai đoạn A, root `package.json` chỉ có dependency pin `zca-js: 2.4.0`, chưa có app/server hay script triển khai. Sang C dependency chuyển vào `apps/server`; các đường `node_modules/zca-js/` trong bằng chứng A hiện tương ứng `apps/server/node_modules/zca-js/`. `pnpm-lock.yaml` ghi integrity tarball gốc:

```text
sha512-6LsTerRCRLRkbXx3i9SSc58WtHgSzUgQ5LAO6Y3hjjdtQ/AbEumrvBsBh5fQACc1cn3XhImtWGntVHgTrAPyYg==
```

Tarball: [npm zca-js 2.4.0](https://registry.npmjs.org/zca-js/-/zca-js-2.4.0.tgz). Nguồn bổ sung: [upstream](https://github.com/RFS-ADRENO/zca-js), [npm package](https://www.npmjs.com/package/zca-js). Latest có thể thay đổi; kết quả trên chỉ đúng lúc khảo sát. Không dùng tài liệu `@softtynet/zca-js` thay cho package này.

Nguồn chính là types **và mã JS đã phát hành** nằm trong `node_modules/zca-js/`. Tất cả đường dưới đây tương đối từ root dự án; `:L` là dòng. Package không cần có source TypeScript gốc để kiểm tra implementation JS phát hành. `index.d.ts` re-export qua `dist/index.js`, package exports trỏ types vào file này.

**ĐÃ XÁC MINH TĨNH** nghĩa là symbol/chữ ký và nhánh implementation có thật. **Không có API nào ở đây đã được PoC trên tài khoản thật**: chưa QR login, chưa đọc tin người dùng, chưa gọi Zalo, chưa lưu cookie thật. Không suy diễn chữ ký hợp lệ thành dịch vụ hoạt động hay đủ quyền.

**Bổ sung C — lỗi type entrypoint:** tarball gốc `index.d.ts` dùng `export * from "./dist"`, không hợp lệ khi consumer dùng NodeNext strict. Bản vá pnpm `patches/zca-js@2.4.0.patch` đổi duy nhất thành `export * from "./dist/index.js"`; runtime JS không đổi. Đã thấy typecheck fail trước vá và pass sau vá. Các API gateway được kiểm bằng fake SDK, chưa thay thế PoC thật. MIT notice thư viện vẫn giữ nguyên trong package.

## 1. Khởi tạo và tùy chọn

| API/type | Chữ ký hoặc trường xác nhận | Nguồn |
|---|---|---|
| `Zalo` | `new Zalo(options?: Partial<Options>)` | `dist/zalo.d.ts:L27-L30`; `dist/zalo.js:L11` |
| `Options` | `selfListen`, `checkUpdate`, `logging` đều boolean; có `apiType`, `apiVersion`, `agent`, `polyfill`, `imageMetadataGetter` | `dist/context.d.ts`, type `Options` |
| Giá trị mặc định | `selfListen: false`, `checkUpdate: true`, `logging: true` | `dist/context.js:L21-L23` |
| `ThreadType` | `User = 0`, `Group = 1` | `dist/models/Enum.d.ts:L1-L4`; `Enum.js` |

**Đề xuất C**: đặt rõ `selfListen: false`, `logging: false`, `checkUpdate: false`, vẫn kiểm `message.isSelf`. Logging của SDK đi qua `ctx.options.logging` (`dist/utils.js:L410-L432`), nhưng ứng dụng vẫn phải tránh log raw error/context. Không cấu hình API version số cố định: types cho phép tự phát hiện khi bỏ qua. Các tùy chọn proxy/media chỉ được ghi nhận, không dùng trong MVP.

## 2. QR login và khôi phục phiên

| API | Chữ ký/hành vi xác nhận | Nguồn |
|---|---|---|
| `zalo.login` | `(credentials: Credentials): Promise<API>` | `dist/zalo.d.ts:L18-L33`; `zalo.js:L42-L56` |
| `Credentials` | `imei: string`, `userAgent: string`, `language?: string`; cookie là `Cookie[]`, `tough-cookie.SerializedCookie[]`, hoặc object `{url, cookies}` như types | `dist/zalo.d.ts:L18-L25` |
| `zalo.loginQR` | options tùy chọn `{userAgent?, language?, qrPath?}`, callback tùy chọn `LoginQRCallback`; trả `Promise<API>` | `dist/zalo.d.ts:L35-L39`; `zalo.js:L96-L127` |
| `LoginQRCallbackEventType` | `QRCodeGenerated=0`, `QRCodeExpired=1`, `QRCodeScanned=2`, `QRCodeDeclined=3`, `GotLoginInfo=4` | `dist/apis/loginQR.d.ts:L3-L9`; `loginQR.js:L8-L13` |
| QR generated payload | `data.code`, `image`, `options`, `token`; actions `saveToFile(qrPath?)`, `retry()`, `abort()` | `dist/apis/loginQR.d.ts`, nhánh `QRCodeGenerated` |
| `GotLoginInfo` | `data.cookie` là serialized cookie array, `imei`, `userAgent`; `actions: null` | `dist/apis/loginQR.d.ts`, nhánh `GotLoginInfo`; `dist/zalo.js:L109-L124` |
| `api.getContext()` | trả `ContextSession`, gồm CookieJar/imei/userAgent/language cùng dữ liệu phiên khác | `dist/apis.d.ts:L231`; `dist/apis/getContext.d.ts:L1`, `getContext.js` |
| `api.getCookie()` | trả `tough-cookie.CookieJar` | `dist/apis.d.ts:L232`; `dist/apis/getCookie.d.ts:L1`, `getCookie.js` |
| `api.getOwnId()` | trả `string` | `dist/apis.d.ts:L261`; `dist/apis/getOwnId.d.ts:L1`, `getOwnId.js` |

Điểm dễ sai đã kiểm tra:

- Khi **có callback QR**, `qrPath` một mình không làm ảnh tự được lưu. `dist/apis/loginQR.js:L269-L287` tách nhánh callback và nhánh tự lưu; cần gọi action `saveToFile` hoặc hiển thị ảnh có kiểm soát. QR/token cũng là dữ liệu phiên nhạy cảm.
- `GotLoginInfo` callback được gọi trước `loginCookie` hoàn tất (`dist/zalo.js:L109-L127`), không nên tuyên bố online ngay khi có event này. Chỉ coi login thành công khi Promise trả API và listener connected.
- Callback có kiểu trả `unknown`, implementation không await mọi callback; không coi `async callback` là cơ chế chắc chắn đợi persist. Đề xuất sau login thành công, lấy trường cần từ `getContext()` và await persist ở ứng dụng, kiểm lỗi trước khi start.
- SDK không hứa tự lưu phiên vào file của ứng dụng. Chỉ serialize cookie + imei + userAgent (+ language khi có); **không ghi toàn ContextSession** chứa secretKey, uid, map dịch vụ. CookieJar serialization cần kiểm shape khi C; dùng `ctx.cookie.toJSON().cookies` theo type thư viện, không dùng file session của mẫu.
- Trên Windows, `mode: 0o600` không đủ chứng minh ACL riêng tư. Cần thư mục session riêng, giới hạn quyền NTFS cho account chạy bot và system/admin cần thiết; kiểm ACL thực tế trước nghiệm thu. POSIX dùng 0700/0600. Không có key mã hóa mặc định.

## 3. Tin nhắn đầu vào

`api.listener` có kiểu `Listener` (`dist/apis.d.ts:L176`), là EventEmitter có typed events (`dist/apis/listen.d.ts:L41-L58`).

| Event/type | Dữ liệu đã xác minh | Nguồn |
|---|---|---|
| `listener.on("message", cb)` | callback nhận `Message = UserMessage \| GroupMessage` | `dist/apis/listen.d.ts:L47`; `dist/models/Message.d.ts:L71-L91`; `listen.js:L193,L212` |
| `Message` | `type`, `data`, `threadId: string`, `isSelf: boolean` | `dist/models/Message.d.ts:L71-L91` |
| `TMessage` | `msgId: string`, `cliMsgId: string`, `uidFrom: string`, `idTo: string`, `ts: string`, `content: string \| TAttachmentContent \| TOtherContent` | `dist/models/Message.d.ts:L15-L25` |
| `UserMessage` mapping | thread là sender, hoặc idTo nếu self; thay UID sentinel `"0"` bằng UID tài khoản trong dữ liệu | `dist/models/Message.js:L3-L16` |
| `GroupMessage` mapping | thread là `data.idTo`; có isSelf, mentions trong group data | `dist/models/Message.js:L18-L31`; `Message.d.ts:L51-L53` |
| `old_messages` | `(messages: Message[], type: ThreadType)` | `dist/apis/listen.d.ts:L48`; `listen.js:L303,L309` |

**Đề xuất C**: nhận riêng event `message`; bỏ self, mọi `ThreadType.Group`, non-string content; kiểm runtime shape và length, giữ ID dạng chuỗi (không ép sang Number). Chỉ dùng `data.msgId` đã có thật để dedup; message thiếu ID thì bỏ và log mã lỗi có giới hạn, không tự tạo id từ nội dung. Không đưa `old_messages`, quote, display name, media hoặc nội dung nhóm vào AI. `uidFrom`, threadId giữ backend để xác thực/route, không gửi Gemini.

## 4. Gửi text

`api.sendMessage` được gắn từ `sendMessageFactory` (`dist/apis.d.ts:L313`, `dist/apis.js`). Chữ ký ở `dist/apis/sendMessage.d.ts:L96`:

```text
(message: MessageContent | string, threadId: string, type?: ThreadType)
  -> Promise<{ message: SendMessageResult | null; attachment: SendMessageResult[] }>
SendMessageResult = { msgId: number }
```

Implementation `dist/apis/sendMessage.js:L410-L450`:

- `type` mặc định `ThreadType.User`; string đổi thành `{msg: string}`.
- Reject thiếu message/threadId; text được xử lý qua `handleMessage`, gửi và trả response.
- `MessageContent.msg` bắt buộc; các trường `styles`, `urgency`, `quote`, `mentions`, `attachments`, `ttl` là tùy chọn theo types. MVP chỉ dùng string, target backend, `ThreadType.User` truyền rõ ràng.
- Response có `message` nullable và msgId kiểu number; **không** chứng minh có idempotency key hoặc xác nhận người nhận đã đọc. Không dùng number trả về để thay ID string của tin đến. Response không đầy đủ được coi chưa xác định theo thiết kế.

Chưa xác minh giới hạn text thực tế hoặc đảm bảo retry exactly-once của server. Không lấy giới hạn 2000 ký tự Bot Platform áp lên ZCA-JS. Mặc định ứng dụng đề xuất trả text ngắn và cắt dưới trần cấu hình thận trọng, PoC trước triển khai rộng. Không dùng `MAX_MESSAGES_PER_SEND=50` (`dist/context.js:L31`) như hạn mức tin/phút: đây không phải rate limit gửi được xác nhận.

## 5. Vòng đời listener và reconnect

| API/event | Điều đã xác minh | Nguồn |
|---|---|---|
| `listener.start({retryOnClose?})` | trả void, mặc định `false` | `dist/apis/listen.d.ts:L98-L101`; `listen.js:L99` |
| `listener.stop()` | đóng socket bằng `ManualClosure`, reset | `dist/apis/listen.d.ts:L101`; `listen.js:L372-L377` |
| `connected` | không có tham số | `dist/apis/listen.d.ts:L42`; `listen.js:L120-L122` |
| `disconnected` | code `CloseReason`, reason string; phát khi onclose, trước quyết định retry | `listen.d.ts:L43`; `listen.js:L124-L127` |
| `closed` | code/reason, nhánh không tự retry | `listen.d.ts:L44`; `listen.js:L137-L139` |
| `error` | unknown, phát từ WS error và lỗi parse/decrypt | `listen.d.ts:L45`; `listen.js:L142-L144,L368` |
| `CloseReason` | ManualClosure=1000, AbnormalClosure=1006, DuplicateConnection=3000, KickConnection=3003 | `listen.d.ts:L35-L40` |

`listen.js:L74-L84` kiểm retry dựa socket settings từ phiên/server, có max/times theo code; `L127-L135` tự retry/rotate khi bật. Không có cam kết mọi code đều retry, không có bằng chứng SDK tự login lại khi cookie hết hạn. `start` khi socket còn tồn tại ném `Already started` (`L100-L101`). Các API `onConnected/onClosed/onError/onMessage` còn trong types nhưng **deprecated**; dùng `.on`.

**Đề xuất C**: ứng dụng là chủ sở hữu reconnect, `retryOnClose: false`; một timer + single-flight, nghe `disconnected` để lên lịch và `closed` chỉ cập nhật trạng thái, không tạo timer thứ hai. Có listener `error` trước start. Không tự nối lại nếu shutdown/manual stop hoặc code duplicate/kicked; dừng và yêu cầu kiểm tra phiên. Backoff có trần, retry login giới hạn với credential hợp lệ; cần QR nếu mất phiên, không retry vô tận. Những con số backoff trong design là policy ứng dụng, không phải API Zalo.

## 6. API ngoài MVP có thật trong package

Các hàng này **đã xác minh symbol/type/implementation**, không được coi đã PoC chức năng hoặc được phép triển khai ở C:

| Khả năng | Bằng chứng chính xác | Giới hạn |
|---|---|---|
| Mention thành viên | `MessageContent.mentions?: Mention[]`, `Mention={pos:number, uid:string, len:number}` ở `dist/apis/sendMessage.d.ts:L52-L64,L86`; `sendMessage.js:L121-L140` chỉ xử lý mentions cho Group | Chưa đo vị trí với emoji/Unicode, UID thành viên hợp lệ, quyền nhóm và hiển thị tag thật |
| Mention cả nhóm | `sendMessage.js:L132` chuyển `m.uid == "-1"` thành `type:1` | Có nhánh mã sentinel; **không** chứng minh notify mọi người, không phát minh method `tagAll` |
| Sự kiện kết bạn | `listener.on("friend_event", cb)` ở `listen.d.ts:L55`, `listen.js:L264`; `models/FriendEvent.d.ts` có enum REQUEST, ADD, REMOVE...; REQUEST có `fromUid`, `toUid`, `src`, `message`, `isSelf` | Chưa đo direction, replay, độ đầy đủ của event trên tài khoản thật |
| Chấp nhận lời mời | `api.acceptFriendRequest(friendId:string):Promise<"">`; `dist/apis.d.ts:L177`, `apis/acceptFriendRequest.d.ts:L2`, `.js:L12` | Chưa biết điều kiện quyền/trạng thái/quota thực tế |
| Từ chối lời mời | `api.rejectFriendRequest(friendId:string):Promise<"">`; `dist/apis.d.ts:L293`, `apis/rejectFriendRequest.d.ts:L2`, `.js` | Chưa chạy và không tự động từ chối/chấp nhận |
| Tra số điện thoại | `api.findUser(phoneNumber:string, avatarSize?:AvatarSize):Promise<UserBasic>`; `dist/apis.d.ts:L216`, `apis/findUser.d.ts:L3`, `.js:L14` | Chưa biết quyền riêng tư, định dạng chấp nhận hoặc hạn mức; không thử số thật |

## CHƯA XÁC MINH

1. **PoC cá nhân bắt buộc**: QR → API → listener connected; persist/restore sau restart; nhận private text và bỏ group/self/media; gửi một text; mất mạng rồi phục hồi; cookie hết hạn; shutdown sạch; kiểm duplicate connection/kick. Không có credential để thực hiện ở A+B.
2. **Tag thật và tag cả nhóm**: API mentions có thật như bảng, nhưng hiệu ứng thông báo, offset/len Unicode và quyền gửi phải thử trên nhóm kiểm thử riêng ở giai đoạn được phép sau này. Không code tag trong C.
3. **Kết bạn**: type và method có thật, nhưng event payload thực, hướng lời mời, bỏ trùng, quyền accept/reject và quota cần PoC riêng; không onboarding/auto-friend trong C.
4. **Tra số**: signature có thật; hành vi theo privacy/rate limit và format số cần PoC. Không đưa số điện thoại lên Gemini.
5. **Gửi**: giới hạn ký tự, response khi server nhận nhưng client timeout, replay tự động, idempotency, receipt/read semantics. Không có bằng chứng exactly-once; khi chưa rõ kết quả, giữ trạng thái `unknown`, không tự gửi lại.
6. **Reconnect**: mã close ngoài enum, cookie luân chuyển, event replay sau kết nối, tính bền session qua nhiều ngày và tác động mở Zalo Web đồng thời. Không tuyên bố account an toàn khỏi bị hạn chế nhờ delay ngẫu nhiên.
7. **Hạn mức**: chưa có hạn mức tin/phút chính thức được xác nhận cho ZCA-JS; mọi số trong thiết kế là giới hạn nội bộ thận trọng.
8. **Mã hóa end-to-end, sync/raw WS, lịch sử cũ, media**: không khảo sát đủ, không dùng cho MVP; không suy từ sự tồn tại method ra cam kết hỗ trợ.

## Kết quả kiểm tra ở A

Cài dependency, pin version/integrity và đối chiếu tĩnh đã thực hiện. Chưa chạy bot, chưa có test ứng dụng/typecheck/lint/build vì chưa triển khai C. Danh sách lệnh và giới hạn được cập nhật tại [PROGRESS.md](../PROGRESS.md).

## Bổ sung receipt gửi text — 26/11/2026

Đối chiếu lại `zca-js@2.4.0`: `dist/apis/sendMessage.d.ts` khai báo `message.msgId:number`; implementation `sendMessage.js` lấy phần tử đầu response `send()` làm `responses.message`. `dist/utils.js` (`handleZaloResponse`/`resolveResponse`) kiểm HTTP/error_code, giải mã JSON rồi trả `decodedData.data` nguyên trạng, không chuyển msgId thành number. Vì vậy type không bảo đảm dạng runtime.

Gateway nay nhận số nguyên dương safe hoặc chuỗi chữ số dương nguyên vẹn ở đúng `result.message.msgId`; không chuyển chuỗi ID lớn sang number. Sửa trường hợp response có ID chuỗi từng bị đánh dấu `missing_receipt`. Chưa quan sát raw response phiên người dùng, nên đây là khả năng được source và regression test chứng minh, chưa khẳng định đó là payload thực của lần báo lỗi.

ID chỉ là biên nhận server chấp nhận, không chứng minh thiết bị đã nhận/đọc. Nếu message null, thiếu ID, ID rỗng/0 hoặc number mất độ chính xác: giữ `unknown/missing_receipt`; timeout/lỗi SDK vẫn unknown, không tự gửi lại. Thư viện không bảo đảm biên nhận đáng tin cho mọi lần gửi, không có bằng chứng exactly-once/idempotency. Không thêm API Zalo, listener receipt hoặc quyền mới; không ghi ID/raw payload ra log.

## Bổ sung PoC nhóm/kết bạn — 26/11/2026

Đã đọc tĩnh thêm các cặp `.d.ts`/`.js` của `getAllGroups`, `getGroupInfo`, `getGroupMembersInfo`, `getGroupLinkInfo`, `joinGroupLink`, `findUser`, `sendFriendRequest`, `acceptFriendRequest`; `models/Group`, `models/User`, `models/FriendEvent`; listener friend_event và Options.polyfill trong package2.4.0 đã cài. Contract/đường nguồn và giới hạn từng API được ghi tại [POC_RESULTS](POC_RESULTS.md), cách chạy ở [POC_RUNBOOK](POC_RUNBOOK.md).

Code CLI độc lập `src/poc/` dùng các symbol trên, không thêm API vào gateway sản phẩm. Method thiếu thì api_not_found, không đoán method thay thế. Join API có thật nhưng code240/178 và quyền duyệt cần quan sát; sendFriendRequest có thể thành acceptance khi incoming tồn tại theo ghi chú source222. Mention-all sentinel -1 serialize thành type1 không chứng minh quyền/notification. `getAllGroups` chỉ ID/version, cần info riêng; danh sách/profile được giới hạn read, không crawl.

`utils.request` đọc Location ở mọi HTTP status, không chỉ3xx; PoC chặn cả Location ở200 trước khi SDK theo link. API-version detection có thể nuốt lỗi fetch; guard PoC chốt và giữ nguyên mã lỗi HTTP đầu, không cho request sau chạy tiếp sau lỗi. Không thay package/vendor hoặc tắt bảo vệ để PoC đi tiếp.

**Chưa đăng nhập/gọi Zalo thật trong đợt PoC này; mọi phần trên là xác minh source và kiểm thử giả.** Những nhận định lịch sử “chưa PoC” của tài liệu này là kết quả khảo sát của agent; người dùng báo C đã chạy thật, nhưng không dùng lời báo đó làm bằng chứng cho join/friend/mention mới. Không ghi UID/số/link/session thật vào tài liệu.

## PoC sửa list-members và bổ sung unfriend — 27/11/2026

Nguồn đã đọc lại: artifact **zca-js@2.4.0** cài trong `apps/server/node_modules/zca-js/`, cả types và JavaScript. Không đọc reference-repos, không gọi Zalo thật hoặc suy “API tồn tại” thành PoC HOẠT ĐỘNG.

| API / dữ liệu | Nguồn trong dist | Kết luận tĩnh |
|---|---|---|
| `getAllGroups()` | apis/getAllGroups.d.ts, .js | Chỉ có gridVerMap ID/version; muốn tên/số thành viên cần getGroupInfo, không có dữ liệu tên từ API đầu. |
| `getGroupInfo(groupId|string[])` | apis/getGroupInfo.d.ts:1–16, .js:12–32; models/Group.d.ts:95–118 | gridInfoMap có GroupInfo; types khai báo memberIds:string[], currentMems:GroupCurrentMem[], response bổ sung memVerList:string[]. memberIds chỉ UID. currentMems có id/dName/zaloName theo GroupCurrentMem. JS trả utils.resolve(response) nguyên trạng, không bảo đảm mọi field types luôn xuất hiện ở dịch vụ. Không lấy member count làm bằng chứng currentMems tồn tại/đầy đủ. |
| `getGroupLinkInfo({link,memberPage?})` | apis/getGroupLinkInfo.d.ts, .js | Có currentMems với id/dName/zaloName, không khai báo memberIds hoặc memVerList. Không phân trang trong PoC. |
| **`getGroupMembersInfo(memberId:string|string[])`** | apis/getGroupMembersInfo.d.ts:1–17, .js:12–28; apis.d.ts re-export method | **TÌM THẤY API hồ sơ riêng**. Trả profiles map, mỗi profile có id/displayName/zaloName, không cần Gemini để suy tên. Một batch các UID đã biết. JS tạo friend_pversion_map; UID đã kết thúc `_0` giữ nguyên, UID khác thêm `_0`. Không có lý do gọi API lần nữa khi profile không đủ. |
| **`removeFriend(friendId:string):Promise<"">`** | apis/removeFriend.d.ts:1–2, .js:3–30; apis.d.ts:119,294 | **TÌM THẤY API xóa bạn**. Một POST /api/friend/remove, payload fid/imei doSDK dựng. PoC chỉ gọi một lần với UID stdin đã xác nhận; không log payload/IMEI, không dùng removeFriendAlias thay thế, không tự undo/retry. |

Lỗi code đã xác định: getTrialGroup cũ đòi Array.isArray(currentMems) trước cả khi đọc memberIds; list-members chọn memberIds chỉ vì array tồn tại, nên mảng rỗng chặn fallback currentMems. Ngoài ra vòng cũ bỏ hẳn thành viên nếu profile thiếu id/name thay vì hiện UID đã biết. Đã tái hiện các trường hợp này bằng fetch/API giả và sửa. Người dùng báo nhóm3 thành viên nhưng chưa cung cấp summary field thực; không khẳng định server thiếu field cụ thể nào cho nhóm đó.

Bản sửa log whitelist `group_member_fields`: Present/Type/Count của memberIds/currentMems/memVerList; có/không và giá trị hợp lệ totalMember, có/không/known của hasMoreMember. `member_uid_sources` chỉ count UID đã nhận diện và count token chưa nhận diện. Không dump object, dynamic keys, UID/link/name thô hoặc exception. Member rows có số thứ tự, tên đã làm sạch (nếu có) và UID mask; profile thiếu thì vẫn giữ dòng UID, không tự bịa tên.

Chỉ nhận dạng UID chữ số hoặc token chính xác UID_0 theo input protocol đã thấy ở getGroupMembersInfo. **Chưa xác minh encoding tổng quát của memVerList**, không tự cắt mọi `_version`. Nếu chỉ có format chưa biết, báo count token không nhận diện/incomplete_members; cần quan sát đã che để quyết tiếp. Không tìm thấy API phân trang nào được dùng trong phạm vi này; PoC không tự thử thêm API để bù.

Trần mới do người dùng cho phép: list-groups/list-members tối đa3 thao tác nghiệp vụ (thường getAllGroups + batch getGroupInfo + một getGroupMembersInfo cho nhóm được chọn). Manual ID/link tách riêng cần tối đa2. Các lệnh cũ khác vẫn2; unfriend đúng1. Login SDK là setup như đã giải thích ở runbook, không phải chỉ1/2/3 gói HTTP tổng cộng. Chưa có PoC live thành công mới cho việc liệt kê/xóa bạn; không dùng kết quả unit test để mở cổng4b.

## Nhãn hiển thị tag-all và tag người — đối chiếu 27/11/2026

Đọc lại artifact zca-js2.4.0 đã cài tại apps/server/node_modules/zca-js. Nguồn: dist/apis/sendMessage.d.ts:56–91 khai Mention{pos,uid,len} và MessageContent.msg/mentions; dist/apis/sendMessage.js:121–142 handleMentions giữ nguyên pos/uid/len, thêm type1 cho uid=-1 (type0 cho UIDkhác), trả msgFinal:msg nguyên vẹn. handleMessage:164–202 gán message:msg và mentionInfo:JSON.stringify(mentionsFinal). **SDK không thay chữ giữ chỗ bằng tên hoặc @All**, không phải chỉ cần ký tự@ để thành mention.

Tìm trong types/JS/Markdown của package không thấy quy định literal@All/@all là chữ chuẩn bắt buộc. **CHƯA XÁC MINH chuẩn hiển thị bắt buộc của Zalo cho tag-all.** @All được chọn theo yêu cầu người dùng như giả thiết hiển thị cần thử lại, không tuyên bố SDK bắt buộc hay Zalo tự thay mọi label.

Tách source và quan sát: SDK gửi chuỗi msg do caller đặt cùng metadataUID. Người dùng quan sát Zalo hiển thị tên thật cho tagmột/nhiều người dù msg giữ@ThanhVien1/2; đây là hành vi giải quyết/hiển thị mention phíaZalo được xác nhận trên nhóm thử, không phải SDK tự thay. Với uid=-1, người dùng thấy@TatCa giữ nguyên nhưng tô xanh và notification đến. Source chỉ chứng minh kiểu metadata, không mô tả renderer của server/client; không suy toàn bộ client/locale đều xử lý giống nhau.

Bot không owner/admin của nhóm thử vẫn tag-all thành công theo quan sát người dùng. Điều này không chứng minh chính sách quyền tổngquát; permissionRequirementVerified vẫnfalse, cần thử nhóm thực tế được phép. Nhãn mới@All,pos/len đúngchuỗi vàpreview đã sửa; chưa có live retest@All. Payload tagngười giữ nguyên; chỉ annotatedText của preview thêm tên đã làm sạch trongngoặc, phần chú giải không đưa vào msg hay thay offsets.


## Chẩn đoán friend-request trước login_restored — 27/11/2026

Đọc lại **artifact zca-js@2.4.0 đang cài**, không dựa vào tên API suy đoán:

| Contract / đường chạy | Nguồn trong apps/server/node_modules/zca-js | Kết luận |
|---|---|---|
| sendFriendRequest(msg: string, userId: string): Promise<""> | dist/apis/sendFriendRequest.d.ts:1–2; dist/apis/sendFriendRequest.js:3–40; dist/apis.js:311 | API có thật. Hàm trả về nhận message trước, UID sau; code PoC truyền đúng. Factory đọc zpwServiceMap.friend[0] lúc khởi tạo API; bản thân hàm gửi chỉ POST sau xác nhận. Không đổi thứ tự tham số hay đoán API khác. |
| findUser(phoneNumber: string, avatarSize?) | dist/apis/findUser.d.ts:3; dist/apis/findUser.js:14 | Có thật, cả friend-lookup và friend-request gọi cùng hàm này sau khi nhập số. |
| Zalo.login(credentials): Promise<API> | dist/zalo.d.ts:33; dist/zalo.js:47–101 | Login tạo context, parse cookie, dò phiên bản, lấy login/server info rồi khởi tạo API trước khi trả về. Chưa trả về thì app chưa emit login_restored và chưa executeStep. |
| Khởi tạo API / listener | dist/apis.js:174–311; dist/apis/listen.js:19–50 | SDK tạo listener và nhiều factory ngay trong login, kể cả factory kết bạn. Dữ liệu settings/service map thiếu có thể gây TypeError ở đây; đây là khả năng từ source, CHƯA phải kết luận cho lần lỗi người dùng. |
| HTTP / version detection | dist/utils.js:request; dist/apiVersion.js:loadZaloWebPage/loadScript/fetchApiVersion | SDK dùng options.polyfill; fetchApiVersion có catch nuốt exception. Guard PoC chốt lỗi đầu để request sau không chạy tiếp. TypeError của native fetch được bọc thành PocError sdk_error, giải thích vì sao tên lớp TypeError có thể đi với code sdk_error trong login. Không mặc định mọi TypeError là mạng. |

**Kết luận có bằng chứng:** friend-request không có API nghiệp vụ riêng nào được gọi trước login_restored. Method thiếu được requireApi phát hiện thành api_not_found sau login, không phải TypeError trước login. friend-lookup dùng cùng login/options/session loader; lần khác chạy thành công không chứng minh nguyên nhân lần thất bại, vì mỗi lần login vẫn có HTTP và dữ liệu server mới.

**Chưa xác định nguyên nhân gốc của lần live đã xảy ra:** log cũ chỉ giữ code/lớp, mất stage và frame gốc. Không có bằng chứng để chọn giữa fetch/transport, dữ liệu khởi tạo SDK hoặc lỗi khác. Đã tái hiện bằng mock đường fetch TypeError → guard sdk_error → lỗi trước phone prompt; đây là tái hiện cơ chế, không xác nhận ENOTFOUND hay một field thiếu trong phiên thật. Không sửa SDK, ép phiên bản, thay cookie hay tự retry để che lỗi.

Sửa lỗi chẩn đoán: giữ stage và frame gốc ngay ở catch đầu tiên, xuyên qua guard/gate/login; phân biệt create_client, login, login_http, lookup, send_friend_request. Stack chỉ xuất tên hàm được đối chiếu với source local, file tương đối đã xác nhận tồn tại trong dự án/SDK hoặc khung native fetch đã cho phép, cùng dòng; không xuất cột, đường dẫn tuyệt đối, URL, message, raw stack hoặc cause thô. Frame ngoài phạm vi được bỏ qua; không có frame an toàn thì stackAvailable=false. transportCode chỉ nhận enum hữu hạn từ cause.code (DNS/socket/TLS/timeout), không ghi hostname. Không có nguyên nhân transport được xác nhận thì không tự gán lỗi mạng.


## Chat join riêng cho chủ — xác minh source 27/11/2026

Đọc lại artifact cài zca-js2.4.0: dist/apis/getGroupLinkInfo.d.ts và .js (payload {link,memberPage?}, output groupId/name/totalMember/setting), joinGroupLink.d.ts/.js (hàm link:string, Promise chuỗi rỗng; source ghi chú code240 cần duyệt và178 đã là thành viên), getGroupInfo.d.ts/.js (string ID, gridInfoMap với memberIds/currentMems/memVerList), getOwnId.d.ts/.js (getter UID local, không HTTP). Dùng đúng các symbol này trên API đã login của ZcaGateway, không khởi tạo thêm session/listener, không import code IO/consent PoC vào sản phẩm.

Flow chat: 1 read getGroupLinkInfo trước preview, xác nhận mới tối đa1 joinGroupLink; sau SDK success hoặc178 tối đa1 getGroupInfo để tìm ownId. Chỉ bằng chứng dương (memberIds chứa ownId, currentMems.id hoặc token ownId_0 đã biết) mới trả joined; không lấy absence trong danh sách có thể chưa đầy đủ làm bằng chứng chưa là thành viên. Không phân trang/poll/retry. SDK240 chỉ trả approval_required với lời báo chưa xác minh request được tạo, không hứa đã gửi duyệt. Rỗng/thiếu dữ liệu hoặc timeout: unknown, không tự thực hiện lại.

Nhận diện restriction bằng SDK numeric code/status và dấu hiệu message chỉ trong bộ nhớ; không xuất message/error/cause thô. Promise SDK được observe cả sau deadline để restriction về muộn vẫn mở breaker SQLite qua callback main; action timeout không được resubmit. Đây là kiểm source/mock, chưa phải xác nhận join live qua chat. Friend events và auto accept được người dùng loại khỏi phạm vi.


## Luồng chat v2 — auto join/friend và gửi/lịch nhóm — 27/11/2026

Không thêm symbol ZCA suy đoán. Dùng các API pin2.4.0 đã đọc: findUser(phoneNumber,avatarSize?) tại dist/apis/findUser.d.ts/.js; sendFriendRequest(msg,userId) tại sendFriendRequest.d.ts/.js (empty response,225 already friends,215 restriction,222 có thể chuyển thànhacceptance); getGroupInfo/getGroupMembersInfo/getOwnId tại các cặp files cùng tên; sendMessage({msg,mentions},groupId,ThreadType.Group) và Mention{uid,pos,len} tại sendMessage.d.ts/.js. @All uid=-1, pos/len theo JS UTF16 string, nhãn cá nhân @ThanhVienN được Zalo đổi hiển thị theo quan sát trước.

Member loader trong sản phẩm: union UID qua memberIds/currentMems/memVerList chỉ token UID hoặc UID_0 đã xác minh, tối đa50, một batchprofile nếu thiếu tên. Map profile.id trái với key UID được bỏ qua. Không phân trang; complete=false nếu chưa đủ, resolver không tự coi match đơn lẻ làunique khi thiếu roster. User chọn alias được kiểm UID còn trong snapshot thật; lịch và SDK send kiểm membership lại, không thay người bằng @All.

Mỗi API đi qua queue/pacing hiện có, không listener thứ hai, không retry side effect. Lời mời đi trảrequested chỉ có nghĩa API chấp nhận, không chứng minh hai nick đãlàbạn. Gửi nhóm nhận msgId positive string/number chỉ là server ID, không proof delivery/read. Request vềmuộn vớirestriction mở breaker nhưtrước. Không triểnkhai listener nhận lời mời/autoaccept.

Raw phone/link chỉ xử lý local. AI hints là một generate terminal khi cần gợi ý, không có lượt tiếp diễn function response/thought signature. Chỉ gửi tên đã lọc và candidateID tạm; phone/URL/UID và body gửi nhóm không vào request hints. Backend kiểm returned IDs thuộc roster, không execute UID doAI bịa.
