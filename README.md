# Discord Bot

Bot Discord viết bằng Node.js và discord.js, dùng SQLite để lưu dữ liệu. Các nhóm tính năng gồm quản trị server, cộng đồng, game, hoạt động thành viên và kinh tế ảo.

## Yêu cầu

- Node.js 20 trở lên
- npm
- Ứng dụng bot được tạo tại [Discord Developer Portal](https://discord.com/developers/applications)

## Cài đặt

```bash
git clone https://github.com/ngdgnam/Discord-Bot.git
cd Discord-Bot
npm install
```

Thiết lập các biến môi trường dưới đây trong hosting, Docker hoặc file `.env` cục bộ:

```dotenv
DISCORD_TOKEN=token-cua-bot
CLIENT_ID=id-ung-dung-discord
GUILD_ID=id-server-thu-nghiem
```

`GUILD_ID` là tùy chọn. Có giá trị này thì slash command được đăng ký cho server thử nghiệm; bỏ trống để đăng ký command toàn cục. Không chia sẻ hoặc commit `.env`.

Trong Developer Portal, bật **Server Members Intent** và **Message Content Intent**. Bot cũng cần được mời với scope `bot` và `applications.commands`. Chỉ cấp thêm quyền Discord theo tính năng sử dụng, ví dụ Manage Messages cho kiểm duyệt, Manage Roles cho role, và quyền gửi tin/embed ở các kênh đã cấu hình.

## Chạy bot

```bash
npm run deploy  # đăng ký slash command; chạy lại sau khi command thay đổi
npm start       # chạy bot
```

Khi phát triển, dùng `npm run dev` để chạy chế độ theo dõi file. Command đăng ký theo server thường cập nhật ngay; command toàn cục có thể cần thời gian để Discord đồng bộ.

## Cập nhật gần đây

- **Tinder và ghép đôi:** thêm hồ sơ tự nguyện 18+, khám phá hồ sơ, hàng chờ ghép ngẫu nhiên và private chat sau khi hai người được ghép. Có thể tạm ẩn hoặc xóa hồ sơ.
- **Confession và feedback:** gửi confession ẩn danh tới kênh đã cấu hình hoặc gửi feedback cho đội ngũ server.
- **Thống kê chat/voice:** lưu số lượng tin nhắn và thời lượng tham gia voice theo tổng/ngày/tuần; thêm lựa chọn Chat và Voice cho `/leaderboard`. Không lưu nội dung tin nhắn.
- **Ma Sói:** thêm lobby 5–16 người, chia vai trò qua DM, hành động ban đêm và bỏ phiếu ban ngày.
- **Giám sát và tự khôi phục:** thêm dashboard trạng thái, báo lỗi qua webhook, backup SQLite và supervisor tự khởi động lại khi tiến trình gặp sự cố.
- **Kế hoạch và check-in:** `/plan add` thêm công việc theo khung giờ, `/plan list` xem ngày và `/plan done` xác nhận hoàn thành; bot DM nhắc và check-in buổi tối.
- **Pet:** `/pet adopt`, `/pet status`, `/pet feed` và `/pet play` giúp nuôi pet, tăng cấp và kinh nghiệm.
- **Role shop và gacha:** `/market roles`, `/market buy`, `/market gacha`; quản trị dùng `/market role-add|role-remove` để quản lý role bán.
- **Arcade:** `/arcade bau-cua`, `/arcade mine`, `/arcade tower`, `/arcade horse`, `/arcade boss` với thưởng tiền ảo miễn cược.
- **AFK:** `/afk set|status|clear` và bot tự thông báo thành viên quay lại khi gửi tin nhắn đầu tiên.
- **Bỏ thanh toán cũ:** loại bỏ luồng donate/SePay; vẫn giữ ví tiền ảo và sổ cái giao dịch.
- **Chống sập:** supervisor phát hiện bot bị treo qua heartbeat, tự cách ly và khôi phục database hỏng từ backup, tắt gọn khi nhận tín hiệu, tự khởi động lại trước khi bị OOM-kill, thêm `docker-compose.yml`, `HEALTHCHECK`, systemd unit, CI và smoke test. Xem mục "Chống sập và chạy bền vững".
- **Các file chính:** `src/commands/community/social.js`, `src/commands/community/setup.js`, `src/database/activity.js`, `src/events/voiceStateUpdate.js`, `src/events/werewolfInteractions.js`, `src/services/werewolf.js`, `src/monitor/`, `src/supervisor.js`.

## Cấu hình bằng biến môi trường (không cần file `.env`)

Bot đọc cấu hình trực tiếp từ **biến môi trường** của nơi chạy bot, nên token không phải nằm trong file nào của dự án:

| Nơi chạy | Cách đặt biến |
| --- | --- |
| Hosting (Replit, Railway, Render, Fly, Pterodactyl...) | Mục **Secrets / Variables / Environment** trên giao diện của hosting |
| Docker | `docker run -e DISCORD_TOKEN=... -p 3000:3000 ...` hoặc `environment:` trong docker-compose |
| Docker/Kubernetes secrets | `DISCORD_TOKEN_FILE=/run/secrets/discord_token` (bot đọc nội dung file) |
| Linux/macOS | `export DISCORD_TOKEN=...` |
| Windows | `setx DISCORD_TOKEN "..."` rồi mở lại terminal |

File `.env` vẫn dùng được khi chạy trên máy cá nhân, nhưng biến môi trường thật luôn được ưu tiên và không còn bắt buộc.

| Biến | Bắt buộc | Ý nghĩa |
| --- | --- | --- |
| `DISCORD_TOKEN` | Có | Token bot |
| `CLIENT_ID`, `GUILD_ID` | Khi deploy lệnh | Như hướng dẫn ở trên |
| `CASH_PRIZE_APPROVER_IDS` | Không | Như cũ |
| `ERROR_WEBHOOK_URL` | Không | Webhook Discord nhận thông báo lỗi/ngắt kết nối |
| `ALERT_MENTION_USER_ID` | Không | ID người được ping khi sự cố nghiêm trọng |
| `DASHBOARD_TOKEN` | Không | Mật khẩu xem web trạng thái (không đặt = trang công khai, chỉ hiện thông tin tổng quát) |
| `PORT` | Không | Cổng web trạng thái (mặc định 3000) |
| `AUTO_FIX` | Không | `true` (mặc định) hoặc `false` để tắt tự khắc phục |
| `KEEPALIVE_URL`, `KEEPALIVE_AUTO` | Không | URL công khai để tự ping chống Passenger tắt tiến trình; không đặt thì tự học URL (tắt bằng `KEEPALIVE_AUTO=false`) |
| `RECOVERY_GRACE_SECONDS`, `RECOVERY_MAX_ATTEMPTS` | Không | Sau bao lâu mất kết nối thì chủ động đăng nhập lại (120s), số lần thử tối đa trước khi thoát (5) |
| `MAX_MEMORY_MB` | Không | Vượt ngưỡng RAM này (2 lần kiểm tra liên tiếp, ~60 giây) thì tự khởi động lại gọn. Không đặt = tự tính bằng 85% giới hạn RAM của container/cgroup (Docker `mem_limit`, systemd `MemoryMax`...), không phát hiện được giới hạn thì tắt. `0` = tắt hẳn |
| `HANG_TIMEOUT_SECONDS` | Không | Supervisor kill và chạy lại bot nếu không nhận được heartbeat quá số giây này, tức bot bị treo (120) |
| `SHUTDOWN_GRACE_SECONDS` | Không | Thời gian supervisor chờ bot tắt gọn (backup lần cuối, đóng DB) trước khi SIGKILL (20) |

 Nếu mất mạng, tin được giữ lại và gửi bù khi có mạng trở lại (ghi chú "gửi trễ"). URL webhook dán thừa dấu nháy hoặc dấu `/` cuối vẫn được chấp nhận.

**Báo cáo định kỳ (mặc định 5 phút/lần).** Dù không có lỗi, bot vẫn gửi một báo cáo gồm: kết luận (✅/🟡/🔴), các lỗi/cảnh báo đã gộp kèm lý do và giờ xảy ra, lý do và giờ mất kết nối gần nhất, độ trễ mạng tới Discord API và Internet (trung bình/cao nhất/số lần lỗi), tốc độ bot (ping gateway thấp/TB/cao, thời gian xử lý lệnh, độ trễ vòng lặp), CPU/RAM, tình trạng database, tổng giờ online, backup, và mốc thời gian báo cáo (khoảng đo, lần báo kế tiếp). Khi mất kết nối quá 20 giây, bot đo mạng ngay và báo luôn là do **mất Internet**, **Discord API không tới được**, hay **lỗi WebSocket/gateway**.
| `HIGH_PING_MS`, `CAPTURE_CONSOLE_ERRORS`, `DASHBOARD_ENABLED`, `HOST` | Không | Ngưỡng cảnh báo ping (1500), gửi `console.error` lên webhook (`true`), bật/tắt web, địa chỉ bind |

## Giám sát, thông báo lỗi và tự khắc phục (`src/monitor/`)

**Thông báo qua webhook.** Tạo webhook ở *Cài đặt kênh → Tích hợp → Webhook*, đặt URL vào `ERROR_WEBHOOK_URL`, rồi chạy `npm run webhook:test` để thử. Bot sẽ báo: khởi động / khởi động lại, mất kết nối và đã kết nối lại, lỗi WebSocket, ping cao, rate limit toàn cục, database lỗi, lỗi nghiêm trọng, và mọi `console.error` của bot (lỗi lệnh, lỗi event, unhandled rejection). Thông báo trùng được gộp, token và URL webhook luôn bị che.

**Tự khắc phục.**
1. discord.js tự reconnect/resume như bình thường.
2. Mất kết nối quá 20 giây: báo webhook. Quá `RECOVERY_GRACE_SECONDS`: bot tự đóng và đăng nhập lại (chờ lâu dần giữa các lần).
3. Đăng nhập thất bại do mạng: tự thử lại với thời gian chờ tăng dần.
4. Không hồi phục sau `RECOVERY_MAX_ATTEMPTS` lần, bị Discord vô hiệu phiên, hoặc có ≥3 lỗi nghiêm trọng trong 5 phút: bot báo rồi thoát để được chạy lại sạch.
5. Lỗi chỉ sửa được bằng cấu hình (token sai, chưa bật Privileged Intents): báo rõ cách sửa và thoát mã 78, không lặp vô hạn.

Để bước 4 thực sự "tự chạy lại", `npm start` / `node .` mặc định đã chạy bot dưới supervisor (`src/supervisor.js`): tiến trình chết, kể cả bị OOM-kill, sẽ được bật lại (chờ 2s, 4s, 8s... tối đa 60s nếu sập liên tục) và báo lên webhook kèm nguyên nhân. Nếu đã có Docker (`--restart unless-stopped`) / PM2 / hosting lo việc này, đặt `AUTO_SUPERVISE=false`.

**Web báo tình hình.** Mở `http://<địa-chỉ-bot>:3000/` (hoặc URL do hosting cấp): trạng thái, ping (có đường theo dõi), thời gian chạy, số server/thành viên/lệnh, RAM, shard, số lần tự khắc phục và danh sách sự cố gần đây, tự làm mới mỗi 5 giây. `GET /api/status` trả JSON, `GET /health` trả 200/503 cho UptimeRobot hay health check của hosting. **Nên đặt `DASHBOARD_TOKEN`**: khi đó cần mật khẩu và mới thấy chi tiết lỗi; nếu không, trang công khai chỉ hiện sự cố kết nối.  Web được bật đầu tiên khi khởi động nên vẫn mở được kể cả khi webhook hoặc backup đang lỗi; cổng bị chiếm thì tự thử lại mỗi 15 giây. Có hiển thị tình trạng webhook (đang lỗi, số tin chờ gửi) và lý do trong báo cáo gần nhất.

## Chống sập và chạy bền vững

Bot được bảo vệ ở ba tầng, để sự cố ở tầng dưới không kéo cả bot sập:

| Tầng | Cơ chế | Xử lý được |
| --- | --- | --- |
| Mạng / Discord | discord.js reconnect + tự đăng nhập lại (`src/monitor/autoRecovery.js`) | Mất mạng, WebSocket lỗi, rate limit, phiên bị vô hiệu |
| Tiến trình | Supervisor (`src/supervisor.js`) + heartbeat (`src/monitor/heartbeat.js`) | Tiến trình chết, OOM-kill, **bị treo** |
| Máy chủ | Docker `restart: unless-stopped`, systemd `Restart=always`, hoặc watchdog cron (Plesk) | Máy chủ reboot, mất điện, container chết |

- **Phát hiện bị treo.** Bot gửi heartbeat cho supervisor mỗi 10 giây. Vòng lặp sự kiện bị kẹt thì heartbeat ngừng; sau `HANG_TIMEOUT_SECONDS` supervisor kill bot, báo webhook (kèm RAM và độ trễ vòng lặp lần cuối) rồi chạy lại. Bot tự thoát mã 0 mà không có lệnh tắt cũng được chạy lại.
- **Chống chạy trùng.** Supervisor chết đột ngột thì bot tự tắt gọn, không để lại một bản bot chạy song song với bản mới cùng token.
- **RAM.** Vượt `MAX_MEMORY_MB` hoặc heap V8 dùng quá 92% giới hạn trong 2 lần kiểm tra liên tiếp thì bot tắt gọn (backup lần cuối, đóng DB) để được chạy lại sạch, thay vì bị OOM-kill đột ngột.
- **Database.** SQLite dùng WAL với `synchronous=NORMAL` và giới hạn kích thước WAL; được checkpoint và đóng khi tắt bot. Khi mở, bot chạy `PRAGMA quick_check`: nếu file hỏng **và đã bật backup webhook**, file hỏng được đổi tên thành `data/bot.sqlite.corrupt-<thời gian>` (giữ 3 bản gần nhất để điều tra), bot tạo DB mới rồi nạp lại từ backup mới nhất. Chưa bật backup thì bot không đụng vào file và báo lỗi rõ ràng.
- **Tắt gọn.** Nhận SIGTERM/SIGINT, bot backup lần cuối, gửi nốt thông báo, đăng xuất Discord rồi đóng DB. Supervisor chờ tối đa `SHUTDOWN_GRACE_SECONDS` trước khi SIGKILL.

### Docker Compose (khuyên dùng)

Tạo file `.env` cạnh `docker-compose.yml` với `DISCORD_TOKEN=...` (và các biến khác nếu cần), rồi:

```bash
docker compose up -d --build   # chạy nền, tự bật lại sau reboot
docker compose logs -f         # xem log
docker compose ps              # cột STATUS hiện (healthy) khi bot khoẻ
```

`docker-compose.yml` đã bật `restart: unless-stopped`, `init`, `stop_grace_period: 30s`, giới hạn log của Docker (log không giới hạn dễ làm đầy ổ đĩa và sập cả server) và lưu dữ liệu ở `./data`. Muốn đặt giới hạn RAM, bỏ comment `mem_limit`; bot tự phát hiện và khởi động lại gọn ở 85%.

Chạy bằng `docker run` thì thêm `--restart unless-stopped --init --stop-timeout 30 -v "$PWD/data:/usr/src/app/data"`.

### systemd (VPS Linux)

```bash
sudo cp deploy/discord-bot.service /etc/systemd/system/   # sửa WorkingDirectory và đường dẫn node trong file
sudo systemctl daemon-reload
sudo systemctl enable --now discord-bot                   # enable = tự chạy sau mỗi lần reboot
journalctl -u discord-bot -f
```

### Hosting Plesk (Passenger)

**Vì sao bot hay "mất" lệnh / báo "The application did not respond" trên Plesk:** Passenger tự tắt tiến trình Node khi không có request web nào trong ~5 phút, và chỉ bật lại khi có người truy cập web. Bot Discord lúc đó offline, lệnh slash không ai trả lời cho tới khi restart app.

Bot đã tự xử lý:

- **Keep-alive tự động:** khi chạy trong Passenger mà chưa đặt `KEEPALIVE_URL`, bot tự học URL công khai từ request đầu tiên, xác minh rồi tự ping `/health` mỗi 4 phút để Passenger không tắt tiến trình. Đặt `KEEPALIVE_URL=https://ten-mien-cua-ban` nếu muốn chỉ định rõ.
- **Tự defer lệnh chậm:** lệnh nào chưa trả lời sau ~2 giây sẽ được bot tự `deferReply` (hiện "đang suy nghĩ…") nên không còn lỗi hết hạn 3 giây.
- **Backup không chặn bot:** nén backup chạy nền, không làm đứng vòng lặp sự kiện.

Nên thêm trong Plesk → Websites & Domains → **Apache & nginx Settings** → *Additional nginx directives*:

```nginx
passenger_min_instances 1;
passenger_max_instances 1;
```

(`min_instances 1` giữ tiến trình không bị tắt khi rảnh; `max_instances 1` tránh Passenger bật thêm tiến trình thứ hai làm bot đăng nhập lại.) Nếu Plesk dùng Apache cho Node.js thì thêm vào *Additional Apache directives*: `PassengerMinInstances 1` và `PassengerMaxInstances 1`.


Thêm Scheduled Task mỗi 5 phút chạy `/bin/sh /đường/dẫn/bot/scripts/watchdog.sh`. Watchdog gọi `/health`, tự bật lại app khi lỗi, tự deploy code mới từ GitHub (quay lại bản cũ nếu `/health` lỗi sau khi deploy) và báo webhook. Cấu hình tuỳ chọn ở `scripts/watchdog.conf` (xem `scripts/watchdog.conf.example`); để trống `ALERT_WEBHOOK` thì watchdog dùng `ERROR_WEBHOOK_URL` trong `.env`.

### Kiểm tra sức khoẻ và CI

- `npm run healthcheck` (hoặc `node scripts/healthcheck.js`) thoát mã 0 nếu bot khoẻ, mã 1 nếu không; Docker `HEALTHCHECK` dùng chính script này.
- `npm test` chạy test đơn vị và smoke test (cú pháp, nạp mọi command/event, trùng tên lệnh, supervisor phát hiện treo, tự phục hồi DB hỏng). GitHub Actions (`.github/workflows/ci.yml`) chạy bộ test này trên mọi push và pull request, để code lỗi bị phát hiện trước khi watchdog tự deploy.

## Tính năng

### Quản trị và tiện ích

- Kiểm duyệt thành viên, cảnh cáo, timeout, kick/ban, dọn tin nhắn và công cụ guard.
- Chào mừng thành viên, role tự động, poll, nhắc việc, tóm tắt trò chuyện (`/summary`), hóa đơn cửa hàng (`/receipt`), thông tin server/thành viên và thông báo sự kiện.
- Giveaway, gợi ý có bình chọn, reaction role, sinh nhật và công cụ quản lý server.

### Cộng đồng và ghép đôi

- Quản trị viên dùng `/setup social` để chọn kênh confession và Tinder; kênh feedback có thể cấu hình thêm.
- **`/tinder`**: `/tinder profile` tạo 1 hồ sơ duy nhất cho mỗi tài khoản (18+, khu vực, giới tính, ưu tiên, sở thích, biệt danh duy nhất, ảnh đầu tiên ≤ 8 MB) kèm nút **📢 Công khai hồ sơ**, `/tinder my-profile` xem & quản lý riêng thẻ của chính mình (Chỉnh sửa, Công khai/Gỡ, Tạm ẩn, Ai thích mình, Match, Xoá), `/tinder edit` cập nhật nhanh, `/tinder add-photo` tải lên 1–3 ảnh cùng lúc (`anh-1..3` / link ảnh, tối đa 3 ảnh) gộp chung 1 thẻ kèm nút chuyển ảnh `⬅️ 1/3 ➡️` khi có > 1 ảnh, `/tinder photos|del-photo`, `/tinder public` chỉ xem được hồ sơ đã công khai, `/tinder discover` lướt thẻ Components V2 + % hợp gu + nút Thích / Super Like / Bỏ qua, `/tinder matches`, `/tinder likes`, `/tinder random`, `/tinder match-chat`, `/tinder reset-passes`, `/tinder pause|erase`, `/tinder panel` (có nút **📝 Tạo Profile**).
- **`/confession`**: `/confession send` gửi confession theo chủ đề (ẩn danh hoặc hiện tên, kèm ảnh), tự đánh số `#ID` và gắn nút ❤️ Đồng cảm + 💬 Trả lời ẩn danh trực tiếp trong thread; `/confession reply`, `/confession stats`, `/confession panel`. (`/social` vẫn hoạt động tương thích ngược.)

### GZW Quote

- **Reply một tin nhắn rồi tag bot** để tạo ảnh quote. Có thể thêm mã font/màu sau tag, ví dụ `@bot sakura script`.
- **`/social quote`**: `tin-nhan` (link/ID tin nhắn) hoặc `noi-dung` (câu của chính bạn), tuỳ chọn `font` và `mau`. Tin ở kênh riêng tư chỉ trích được ngay trong kênh đó.
- Nút trên thẻ: Sáng/Tối, ảnh B&W, đảo bên, đậm, ngẫu nhiên, lấy GIF, gỡ quote. Chỉ người tạo, người được trích dẫn hoặc người có quyền Quản lý tin nhắn mới chỉnh/gỡ được.
- Nội dung quote được lưu trong bảng `quote_cards` để nút còn hoạt động; xoá khi gỡ quote, và các dòng quá 90 ngày được dọn khi có quote mới.
- Font nằm ở `src/assets/fonts` (giấy phép SIL OFL kèm theo). Emoji được tải từ Twemoji (jsDelivr).

### Game và hoạt động

- **Ma Sói (`/werewolf`):** dùng `/werewolf play` (hoặc `/setup werewolf kenh:<kênh>`) để mở lobby cho 4–16 người. Hỗ trợ xem vai trò & hành động Đêm trực tiếp qua nút bấm trong kênh (không cần mở DM), `/werewolf status`, `/werewolf force` chốt lượt nếu có người AFK và `/werewolf end` huỷ ván. Phe thắng nhận GZW Coin.
- **Nối Từ:** quản trị viên bật game trong kênh bằng `/noitu-add`, chọn chế độ bot hoặc PvP. Các lệnh `/noitu-new`, `/noitu-hint`, `/noitu-stats`, `/noitu-leaderboard`, `/noitu-mode` và `/noitu-remove` quản lý ván chơi.
- **Quiz:** `/games play` chơi solo; `/games duel` thách đấu thành viên khác.
- **Minigame tương tác mới:**
  - `/caro [doi-thu]` — Cờ Caro 3x3 bằng nút bấm (đấu với Bot AI hoặc thách đấu thành viên).
  - `/blackjack [cuoc]` — Xì Dách (21 điểm) với nút Rút bài / Dằn bài, hỗ trợ chơi miễn phí hoặc cược GZW Coin.
  - `/hangman` — Đoán chữ tiếng Việt & công nghệ kèm gợi ý, hình treo cổ ASCII và thưởng Coin.
  - `/memory` — Lật thẻ 4x4 (16 ô) tìm các cặp emoji giống nhau tính lượt & tốc độ.
  - `/fishing cast|bag` — Câu cá chill theo tín hiệu phao, lưu kỷ lục cân nặng và bán cá lấy Coin.
  - `/truth-or-dare [loai]` — Thật hay Thách vui nhộn cùng cả nhóm với nút đổi lượt tức thì.
- **Chat và voice:** `/leaderboard loai:chat` hoặc `voice`; chọn kỳ `all`, `day` hoặc `week` để xem tổng, hôm nay hoặc tuần này. Bot đếm tin nhắn, không lưu nội dung; thời lượng voice được tính khi thành viên tham gia voice.
- **Level:** `/rank` xem cấp độ và `/leaderboard loai:level` xem bảng xếp hạng.

### Kinh tế ảo, thám hiểm và giải đấu

- `/explore go|profile|bag|codex|boss|top`: thám hiểm 5 vùng đất theo cấp, tương tác rương bẫy/câu đố/thủ vệ/thương nhân, sưu tầm 20 cổ vật vào Bách Khoa, ghép 4 mảnh bản đồ kho báu và hợp lực đánh World Boss.

- `/daily`, `/hunt`, `/quests`, `/shop`, `/inventory`, `/profile`, `/achievements` và `/coin-history` dùng hệ thống GZW Coin trong server.
- `/gift` chuyển vật phẩm; `/coin limits` xem hạn mức và `/coin pause` tự tạm dừng một số hoạt động.
- Coin được lưu trong ví SQLite và mọi thay đổi được ghi vào `coin_ledger`, sổ cái không cho sửa/xóa. Coin là vật phẩm ảo trong server, không phải tiền thật.
- `/booster` xem trạng thái Booster. Quản trị dùng `/booster-admin` để cấu hình và xử lý quyền lợi Boost.
- `/tournament` dành cho người chơi; `/gzw-admin tournament` dành cho ban tổ chức quản lý giải. Coin thưởng được ghi qua ledger; bot không chuyển tiền mặt.
- Bot không có luồng nạp coin, donate hoặc thanh toán SePay.

## Dữ liệu và cấu hình

- SQLite được lưu tại `data/bot.sqlite`; thư mục `data/` nằm trong `.gitignore`.
- Cấu hình chung, XP và automod: `src/config/config.js`.
- Kinh tế, nhiệm vụ, thành tích và giải đấu: `src/config/core.js`.
- Cấu hình vai trò nhân sự và giới hạn quản trị: `src/config/management.js`.
- Dữ liệu chat/voice chỉ gồm số lượng và thời lượng hoạt động, không chứa nội dung tin nhắn.

## Cấu trúc mã nguồn

```text
src/
  commands/       Slash command theo nhóm tính năng
  config/         Cấu hình bot và tính năng
  database/       SQLite schema và truy vấn dữ liệu
  events/         Discord gateway events và component interactions
  handlers/       Nạp command và event
  services/       Luồng nghiệp vụ dùng chung
```

Thêm command trong `src/commands/` hoặc event trong `src/events/`, theo cấu trúc export hiện có. Sau khi thay đổi slash command, chạy lại `npm run deploy`.