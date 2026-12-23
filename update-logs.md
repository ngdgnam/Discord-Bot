# GZW Community • Nhật Ký Cập Nhật (Update Logs)

> Kênh thông báo chính thức trên Discord: `#update-logs` (`1579683145006055474`)  
> Bảng điều khiển trực tuyến: https://gzw.hqmt.io.vn  
> Phát triển & Triển khai: <@1015763488938938388> • HQMT • GZW Team

---

## v2.32.0 — 22/12/2026 • GZW Games Expansion & Trường Đua Ngựa Pro *(Giữ Nguyên 74/100 Lệnh)*

### Có gì mới *(bản quyền thuộc về HQMT • GZW Team)*
- **Nâng cấp Trường Đua Ngựa GZW Pro (`/arcade horse`)**:
  - 5 chiến mã đặc biệt (**⚡ Hắc Phong `x3.6`**, **🔥 Xích Thố `x3.8`**, **❄️ Bạch Tuyết `x4.0`**, **🌟 Hoàng Kim `x4.4`**, **🌪️ Bão Táp `x4.8`**).
  - Hỗ trợ chơi vui miễn phí (`+80 Coin`) hoặc đặt cược **20 – 20.000 GZW Coin**, mở sảnh **8 giây** để nhiều thành viên cùng bấm nút chọn ngựa đua chung trên đường đua hoạt ảnh trực tiếp.
- **4 trò chơi tương tác mới tích hợp trong `/games`**:
  - **`/games connect4 [doi-thu]`**: Cờ Thả 4 (7×6) đấu PvP hoặc GZW AI (`+70 Coin`).
  - **`/games tictactoe [doi-thu]`**: Cờ XO 3×3 đấu PvP hoặc GZW AI (`+50 Coin`).
  - **`/games wordle [ngon-ngu]`**: Đoán từ 5 chữ cái (English / Tiếng Việt không dấu) trong 6 lượt với ô màu `🟩🟨⬛` (`+100 Coin`).
  - **`/games trivia [chu-de] [do-kho]`**: Đấu Trường Kiến Thức 5 chủ đề × 3 độ khó (`+40 / +75 / +120 Coin`).

---

## v2.31.0 — 22/12/2026 • Tối Ưu Kiến Trúc Slash Commands (`99 → 74` Lệnh), Hợp Nhất `/hqmt` & Chuẩn Hoá Thương Hiệu GZW

### Tối ưu & Hợp nhất *(không cắt bỏ bất kỳ tính năng nào)*
- **Giảm tổng số lệnh gốc từ `99/100` xuống `74/100`** (mở trống **26 slot**):
  - **`/hqmt`** *(chỉ ID `1015763488938938388`)*: gộp toàn bộ lệnh đặc quyền chủ sở hữu (`nuke`, `welcome-view`, `welcome-test`, `booster-test`, `birthday`).
  - **`/noitu`**: gộp 7 lệnh `noitu-*` cũ (`add`, `remove`, `new`, `mode`, `hint`, `stats`, `leaderboard`) vào 1 lệnh duy nhất.
  - **`/fun`**: gộp 5 lệnh giải trí nhanh (`8ball`, `choose`, `dice`, `flip`, `howl`) vào 1 lệnh duy nhất.
  - **Loại bỏ 6 lệnh kiểm duyệt trùng lặp** (`ban`, `kick`, `timeout`, `unban`, `warn`, `warnings` — tất cả dùng chuẩn tại `/mod`).
  - **Gộp gọn các cặp lệnh quản trị/tiện ích**: `/rank top` (thay `/leaderboard`), `/coin history` & `/coin admin`, `/achievements grant`, `/booster` (`status`, `policy`, `pending`, `grant`, `sync`), `/suggest review`, `/ping chi-tiet:True` (thay `/uptime`), `/server info` (thay `/serverinfo`).
- **Đồng bộ thương hiệu & bản quyền 100% GZW (`HQMT • GZW Team`)**: dọn sạch các nhãn tham khảo bot ngoài trên toàn bộ lệnh & hệ thống.

---

## v2.30.0 — 22/12/2026 • Tích Hợp Hệ Thống Arcane & Koya *(Không Tạo Thêm Slash Command Mới)*

### Có gì mới
- **Hệ thống Rank Card & Quản trị XP (`/rank`)**: `view` (thẻ Rank có thanh tiến độ, màu riêng, bio, banner), `card` (tự tuỳ chỉnh màu/bio/banner), `xp-add`, `xp-remove`, `xp-set`, `level-set`, `reset` (1 thành viên hoặc toàn server).
- **Mở rộng Kiểm duyệt (`/mod`)**: `lock`, `unlock`, `slowmode`, `reason` (sửa lý do Case), `modstats` (thống kê xử lý của Mod), `bans` (kiểm tra & danh sách Ban), `command-mute` / `command-unmute` / `command-list` (tạm khoá lệnh slash theo kênh hoặc toàn server).
- **Checklist cá nhân (`/plan checklist`)**: `view`, `add`, `toggle`, `remove`, `sort`, `reset`.
- **AutoRole động (`/setup autorole`)**: `add`, `remove`, `list` (chọn đối tượng thành viên/bot/tất cả + độ trễ giây).
- **Casino Jackpot luỹ tiến (`/arcade casino`)**: `bet`, `jackpot`, `stats` (15% mỗi lượt cược cộng dồn vào hũ nổ `7️⃣7️⃣7️⃣`).
- **Animals, Meme & Color Studio (`/avatar`)**: `animal` (14 loài động vật dễ thương), `meme` (7 mẫu Meme xuất PNG tức thì), `color` (tra cứu HEX/RGB/HSL/màu tương phản kèm ảnh bảng màu PNG).

---

## v2.28.0 — 16/12/2026 • Gian Hàng GZW Role Shop Mới & Lệnh Trưng Bày `/shop showcase`

### Có gì mới
- **Làm mới hoàn toàn Shop Server GZW** *(bỏ VPS, Bot Hosting, Web Hosting — tất cả mua qua ticket tại `<#1563624855067435098>`)*:
  - **12 Role Cung Hoàng Đạo — Đồng giá `20.000đ`**: hiển thị đầy đủ 12 cung kèm đúng Role ID.
  - **Custom Role**: Loại 1 (**`25.000đ`** — Tên + Màu) & Loại 2 (**`30.000đ`** — Tên + Màu + Ảnh/Icon riêng), hỗ trợ đổi tên/màu 2 lần miễn phí.
  - **3 Cặp Role Đôi Thần Thoại — Đồng giá `35.000đ`**: **Eros & Psyche**, **Apollo & Daphne**, **Selene & Endymion** kèm đầy đủ câu chuyện thần thoại & cặp Role ID.
- **Gộp gọn vào `/shop`** *(không tạo thêm slash command mới)*:
  - `/shop showcase [kieu] [kenh]`: Quản trị viên đăng bảng trưng bày gian hàng siêu đẹp (trọn bộ 3 bảng hoặc bảng tương tác có nút chuyển tab + nút nhảy thẳng sang kênh ticket).
  - `/shop server`: thành viên xem nhanh gian hàng Role Server.
  - `/shop coin`: mở GZW Coin Shop (shop tiền ảo).

---

## v2.26.0 — 14/12/2026 • Hệ Thống Nhạc Chuẩn Rythm & GZW Web Dashboard App-Shell Thế Hệ Mới

### Có gì mới
- **7 tính năng nhạc chuẩn Rythm tích hợp gọn trong `/music`** *(không tạo thêm slash command mới)*:
  - `/music playskip`: bỏ qua bài hiện tại và phát ngay bài mới.
  - `/music playtop`: chèn bài hát lên vị trí **#1** đầu hàng chờ.
  - `/music voteskip`: bỏ phiếu bỏ qua bài (cần `>= 50%` người trong kênh thoại đồng ý).
  - `/music jump <giay>`: tua tới (`+30`) hoặc lùi lại (`-15`) ngay trong bài đang nghe.
  - `/music like`: thích/bỏ thích bài đang phát, xem danh sách yêu thích hoặc phát toàn bộ danh sách yêu thích *(lưu SQLite `music_likes` + tự động đồng bộ Cloud Backup)*.
  - `/music leavecleanup`: dọn khỏi hàng chờ các bài của thành viên đã rời kênh thoại.
  - `/music summon`: gọi bot vào kênh thoại hiện tại của bạn.
- **Thiết kế mới hoàn toàn GZW Web Dashboard (Control Center)**:
  - Bố cục **App-Shell SaaS** chuyên nghiệp với **Sidebar Obsidian** cố định (tự thu gọn thành drawer trên điện thoại) + **Sticky Command Topbar**.
  - **Hộp tìm kiếm nhanh `Ctrl+K`** (Command Palette) nhảy tức thì tới mọi mục & lệnh.
  - **4 bảng màu chủ đạo** lưu vĩnh viễn (`Cosmic Violet`, `Cyber Cyan`, `Emerald Pulse`, `Sunset Rose`).
  - **Trình Phát Nhạc Live (`/api/music`)** hiển thị bài đang phát, ảnh bìa, cột sóng Equalizer động, thanh tiến trình, hiệu ứng Filter & danh sách Tiếp theo ngay trên Web!

---

## v2.24.0 — 13/12/2026 • Giao Diện `/afk` Chuẩn GZW & Nâng Cấp Hệ Thống Sinh Nhật

- `/afk` thiết kế lại bằng embed GZW: xác nhận, báo khi bị ping, chào mừng quay lại kèm **Các ping đã nhận** có link nhảy tới tin nhắn.
- `/birthday`: lời chúc dạng embed tại kênh sinh nhật `153949770783457280`, thêm `/birthday view`, sinh nhật 29/2 chúc vào 28/2 ở năm không nhuận.
- `/birthday hqmt` *(chỉ chủ bot, phản hồi ẩn)*: xem thử, chúc mừng chay, cài đặt/xoá ngày sinh giúp thành viên.
- Sửa: lỗi mạng không còn làm mất ngày sinh; chỉ đánh dấu đã chúc khi gửi thành công.

---

## v2.23.0 — 13/12/2026 • Làm Lại `/afk`: Toàn Cục, Im Lặng, Báo Ping & Tóm Tắt Khi Quay Lại

- `/afk` là lệnh đơn với 3 tuỳ chọn: `ly-do`, `toan-cuc` (AFK mọi server có bot), `im-lang` (chỉ mình bạn thấy phản hồi).
- Có người ping bạn lúc AFK: bot reply "🪧 Hiện tại *tên* đang AFK (thời gian): lý do".
- Khi bạn nhắn tin lại: bot chào mừng, báo thời gian vắng + số ping, kèm embed **Các ping đã nhận** có link nhảy tới từng tin.

---

## v2.22.0 — 13/12/2026 • Nâng Cấp `/afk` (Công Khai / Riêng Tư + Báo Khi Bị Ping) & Sửa Lệnh `/server`

### Có gì mới & Cải thiện
- **`/afk set` chọn chế độ**: 🌐 *Công khai* (hiện lý do, báo cả kênh khi quay lại) hoặc 🔒 *Riêng tư* (chỉ báo "đang AFK", giữ kín lý do, quay lại im lặng).
- **Bot tự reply ngay khi có người ping bạn lúc AFK** (gộp tối đa 5 người, chống spam 30 giây/kênh, không ping lại ai).
- TTS không còn cắt kết nối voice khi bot đang phát nhạc.

### Sửa lỗi
- Lệnh `/server` không nạp được do sai cấu trúc ngoặc của các nhóm lệnh.
- Nhãn ô nhập confession vượt 45 ký tự (`ExpectedConstraintError`).

---

## v2.21.0 — 12/12/2026 • Sửa Triệt Để Lỗi Vào Voice Không Ra Tiếng (DAVE E2EE) & Nâng Cấp Hệ Thống Nhạc GZW v2

### Sửa lỗi quan trọng
- **Sửa triệt để lỗi bot vào phòng Voice nhưng không phát ra tiếng**:
  - Bổ sung `@snazzah/davey` (`^0.2.0`) cho giao thức mã hoá đầu cuối **Discord Voice DAVE E2EE** bắt buộc 2026.
  - Sửa `connectAndPlay` buộc phải **đợi `VoiceConnectionStatus.Ready`** (và `selfMute: false`) trước khi đẩy khung âm thanh vào phòng Voice.
  - Nâng cấp luồng `yt-dlp` sang **đa-client tự động** (`android_vr` → `ios` → `tv_embedded` → `web_safari`), ép IPv4 (`--force-ipv4`), hỗ trợ `data/youtube-cookies.txt`, tự động fallback sang pipe trực tiếp `yt-dlp → ffmpeg PCM` và **xác thực đã có byte PCM thật** trước khi gửi thẻ *Đang phát*.
- **Sửa lỗi crash nút LFM TempVoice (`voiceInteractions.js:125`)**: rút gọn nhãn TextInput xuống dưới 45 ký tự theo chuẩn Discord.

### Nâng cấp hệ thống nhạc *(tích hợp vào `/music`, không tạo lệnh mới)*
- **`/music filter`**: hiệu ứng âm thanh thời gian thực — **Bassboost 🔊**, **Nightcore ⚡**, **Âm thanh 8D 🎧**, **Vaporwave 🌆**, **Karaoke 🎤**, **Êm dịu Lo-Fi 🌙** & **Tắt**.
- **`/music seek`**: tua bài hát đang phát tới bất kỳ thời điểm nào (`1:30`, `02:45`, `90`).
- **`/music doctor`**: bảng chẩn đoán âm thanh kiểm tra ngay DAVE E2EE, Sodium, Opus, FFmpeg, yt-dlp, Cookies, trạng thái Voice & lưu lượng PCM.
- **Now Playing v2**: bổ sung **thanh tiến trình trực tiếp** (`01:20 ▬▬▬🔘▬▬▬▬▬ 04:10`) và trạng thái Filter đang bật.

---

## v2.20.0 — 12/12/2026 • Đồng Bộ Toàn Diện 100% Khi Xoá All File Update Bot & Lệnh `/server sync`

### Có gì mới & Cải thiện
- **Khôi phục & Đồng bộ 100% dù xoá sạch toàn bộ file (kể cả `data/`)**:
  - Lưu kho từ đóng góp Nối Từ vào bảng SQLite `noitu_custom_words` để tự động đồng bộ qua Discord Cloud Backup, tự nạp lại vào RAM ngay sau khi restore.
  - Sửa & kích hoạt `scheduleEarlyBackup` tự động đẩy Cloud Backup sớm sau mỗi thay đổi của **Autoresponder, Custom Embed, Button, Tag, Custom Role, Donation, Nối Từ & Counting**.
  - Nâng cấp `bootSync` tự động đồng bộ đồng thời **9 hệ thống** ngay khi khởi động: Counting, Giveaways, TempVoice, ServerStats, Jail, Autoresponder/Tags mirror, Nối Từ custom words, Custom Roles và Donation Milestone Roles.
- **Lệnh `/server sync`** *(tích hợp vào `/server`, không tạo lệnh mới)*: 1 chạm đẩy Cloud Backup ngay trước khi xoá file update (hoặc bật `restore-cloud: True` để ép khôi phục từ Cloud) + đồng bộ toàn bộ hệ thống & slash command tức thì.

---

## v2.19.0 — 12/12/2026 • Nối Từ GZW Hoàn Chỉnh (60k+ Từ) & Tích Hợp Custom Role, Donation, Bulk Role, Tags, Network Tools

### Có gì mới *(tích hợp gọn vào lệnh sẵn có, không tạo thêm slash command mới)*
- **Nâng cấp toàn diện Hệ Thống Nối Từ GZW** *(tham khảo `minhqnd/Noi-Tu-Discord`)*:
  - Từ điển **60.000+ từ tiếng Việt** kèm **kho từ đóng góp tuỳ chỉnh** (`data/noitu-custom-words.json` lưu ngoài `src/` — update bot không bao giờ mất từ đã thêm).
  - **3 mức độ khó Bot** (`Dễ 🌱`, `Thường ⚖️`, `Khó 🔥` biết gài bẫy từ cụt) + chế độ **Đấu PvP**.
  - Bảng chọn chế độ bằng nút bấm ở `/noitu-add`, nút **🔄 Ván Mới / 💡 Gợi Ý / 🏆 Bảng Xếp Hạng** ngay trên embed, đếm số trận thắng + thưởng **+50 GZW Coin** mỗi ván thắng, hỗ trợ chat bình thường bằng tiền tố `//`, quản lý từ điển (`them-tu`, `xoa-tu`, `kiem-tra-tu`) ngay trong `/noitu-mode`.
- **Custom Role (`/server customrole`)**: `create`, `edit` (thành viên tự đổi tên & màu vai trò riêng), `migrate`, `terminate`, `list`.
- **Donation Tracking & Milestone Role (`/coin donation`)**: `add`, `subtract`, `reward-add`, `reward-remove`, `userstats`, `serverstats` (tự động trao Role thưởng khi đạt mốc donate).
- **Quản lý Role hàng loạt (`/server role`)**: `add`, `remove`, `add-all`, `remove-all`, `abort-all` (dừng khẩn cấp tiến trình đang chạy).
- **Server Tags bền vững (`/setup tag`)**: `add`, `send`, `view`, `list`, `remove` — lưu đồng bộ ngoài `src/` trong `data/autoresponders-backup.json`.
- **Công cụ Mạng (`/server network`)**: `address` (tra DNS & vị trí IP/ISP), `check-host` (kiểm tra HTTP/HTTPS & TCP :80/:443), `paping` (TCP Ping 4 gói min/avg/max/loss).
- **Nâng cấp `/userinfo`**: giao diện GZW đồng bộ kèm hiển thị **Banner** & nút link **Avatar HD / Banner HD**.

---

## v2.18.0 — 12/12/2026 • Nâng Cấp `/summary`, Auto Role, Anti-Nuke `<7 ngày` & Hệ Thống Autoresponder Bền Vững

### Có gì mới *(tích hợp gọn vào lệnh sẵn có, không tạo thêm slash command mới)*
- **Sửa & nâng cấp `/summary`**: lọc sạch từ nối/rác không dấu (`ben`, `con`, `noi`, ...), gộp các tin nhắn ngắn liên tiếp của cùng tác giả, ưu tiên cụm từ tiếng Việt có dấu và bổ sung mục **Diễn biến chính** giúp đọc phát hiểu ngay cuộc trò chuyện đang nói gì.
- **Auto Role khi thành viên mới tham gia**: tự động gắn 3 vai trò `1578482146736341002`, `1578481153571295342`, `1539645099468914707` cho thành viên mới hợp lệ.
- **Nâng cấp Anti-Nuke quét tài khoản dưới 7 ngày**:
  - Tài khoản tạo dưới **7 ngày** khi vào server sẽ nhận **DM cảnh báo** + bị **Auto Kick** (lần 1–3).
  - Nếu cố tình tham gia lại **quá 3 lần** (`> 3`) sẽ bị **Auto Ban** vĩnh viễn + gửi thông báo chi tiết về kênh `1562827078099796028`.
- **Hệ thống Autoresponder, Custom Embed & Button Responder** *(tích hợp trong `/setup`)*:
  - `/setup autoresponder add | edit-reply | edit-match | remove | list | show | showraw` (hỗ trợ chế độ khớp `exact`, `startswith`, `includes`, `regex`, biến động `{user}`, `{username}`, `{server}`, `{membercount}`, `{channel}`, đính kèm Embed & Button).
  - `/setup embed create | delete | list | show | send`.
  - `/setup button add | remove | list | send` (hỗ trợ nút chỉ người gọi mới bấm được & yêu cầu Role).
  - **Lưu trữ bền vững 3 lớp ngoài `src/`**: tự động lưu đồng thời vào `data/bot.sqlite`, sao chép tức thì sang `data/autoresponders-backup.json` (tự động khôi phục khi DB trống) và đẩy backup sớm qua Discord Webhook — xoá `src/` cũ và upload `src/` mới **không bao giờ mất Autoresponder**.
- **Tiện ích Mimu tích hợp**: `/coin drop` (thả túi GZW Coin), `/coin wish` (ước nguyện nhận lộc mỗi ngày) và `/social imagelink` (lấy link ảnh CDN trực tiếp).

---

## v2.17.0 — 11/12/2026 • Nâng Cấp Giveaway GZW, Đồng Bộ Tức Thì Khi Restart (`bootSync`) & Sửa Lỗi Counting

### Sửa lỗi & Cải thiện
- **Sửa triệt để lỗi Counting sau restart**: thêm cơ chế tự đồng bộ ngược từ lịch sử tin nhắn đã tick `✅` trong kênh đếm lúc bot vừa khởi động AND đối chiếu lại kênh thật ngay trước khi báo lỗi phá chuỗi, kết hợp backup sớm sau mỗi lượt đếm — không còn lỗi phá chuỗi oan do lệch DB.
- **Đồng bộ toàn hệ thống ngay khi restart (`bootSync`)**: ngay khi `clientReady`, bot tự động đồng bộ song song **Counting**, **Giveaways** (chốt giveaway quá hạn & làm mới nút tham gia), **TempVoice**, **ServerStats** và **Jail** (cùng Music & Quest).
- **Nâng cấp `/giveaway` phong cách GZW** *(giữ nguyên 1 lệnh `/giveaway`, không tạo lệnh mới)*: giao diện thẻ GZW nổi bật (`🎉 Giveaway đang diễn ra` / `🪽 Giveaway đã kết thúc`), nút đếm lượt tham gia thời gian thực, reply chúc mừng người thắng ngay dưới bài giveaway, hỗ trợ `s/m/h/d`, chọn kênh đăng và cho phép `end`/`reroll`/`cancel` bằng cả `id` lẫn `message-id`.

---

## v2.16.0 — 11/12/2026 • Hệ Thống Kinh Tế, Custom Gacha & Minigame Lootium (`/coin`, `/market`, `/arcade`)

### Có gì mới *(tích hợp gọn bằng subcommands, không tạo thêm slash command mới)*
- **`/coin`**: bổ sung `work` (làm việc kiếm Coin), `rob` (cướp Coin), `redeem` (nhập mã quà tặng), `top` (BXH đại gia), `lottery` (Xổ Số GZW), `code` (`create/edit/delete/list` — quản lý Redeem Code) và `trade` (`create/accept/cancel` — giao dịch Coin & Item 2 chiều).
- **`/market`**: bổ sung `rarity` (`create/edit/delete/list`), `item` (`create/edit/delete/list/details/give/remove/bag/sell`) và nâng cấp `/market gacha` quay theo bảng Custom Items & độ hiếm riêng của server.
- **`/arcade`**: bổ sung `coinflip` (solo & thách đấu 1v1), `dungeon` (Hầm Ngục 5 tầng nhân kho báu tới `x5.0`) và `cactpot` (Mini Cactpot 3x3 Jackpot `x10`).

---

## v2.15.0 — 11/12/2026 • Ra Mắt Hệ Thống Đọc Văn Bản GZW TTS (`/music tts`)

### Có gì mới
- **Hệ thống Text-to-Speech GZW tích hợp gọn vào `/music tts`** *(không tạo thêm slash command mới, hỗ trợ 14 ngôn ngữ miễn phí)*:
  - `/music tts speak` (đọc trong kênh Voice hoặc xuất file `.mp3` trong kênh chat), `/music tts join`, `/music tts leave`, `/music tts clear`.
  - `/music tts setup` & `/music tts config`: cài kênh tự động đọc TTS, hỗ trợ `autojoin`, `require-voice`, `text-in-voice`, `bot-ignore`, `skip-emoji`, `xsaid` (`<tên> nói:`), `server-voice`, `speaking-rate` (0.5x–2.0x), `max-length`, `repeated-chars`, `prefix`, `required-role` và **tự động dịch ngôn ngữ** trước khi đọc.
  - `/music tts my`, `/music tts settings`, `/music tts voices`, `/music tts debug`, `/music tts help`.

---

## v2.14.0 — 11/12/2026 • Sửa Lỗi `safeDeferUpdate` & Ra Mắt Hệ Thống ServerStats (`/server`)

### Sửa lỗi
- Khắc phục triệt để lỗi `TypeError: safeDeferUpdate is not a function` tại `src/events/loveInteractions.js:209` bằng cách bổ sung hàm `safeDeferUpdate` & `safeDeferReply` vào `src/services/interactionGuard.js`.

### Có gì mới
- **Hệ thống ServerStats tích hợp gọn trong `/server`** *(không tạo thêm slash command mới)*:
  - `/server counter setup`: 1 chạm tạo danh mục ngày tự cập nhật (`୨ ──── ・ DD/MM/YYYY ・ ──── ୧`) + 3 kênh voice khoá `🌍 Tổng thành viên`, `👥 Thành viên`, `🤖 Bots`.
  - `/server counter create|change|delete|list|update|reset`: hỗ trợ đủ 13 loại bộ đếm (Tổng mem, Thành viên, Bots, Boosts, Cấp Boost, Tổng kênh, Kênh chat, Kênh voice, Vai trò, Emojis, Đang Voice, Theo Role riêng, Ngày VN) với cơ chế tự cập nhật chống rate-limit Discord.
  - `/server goal create|list|delete`: tạo kênh theo dõi mục tiêu (`🎯 Mục tiêu: 454/500`) và tự chúc mừng khi cán mốc.
  - `/server members` (xuất danh sách thành viên ra `.txt`) & `/server roleinfo` (xem thông tin chi tiết vai trò).

---

## v2.13.0 — 11/12/2026 • Chào/Bye Mem GZW, Cảm Ơn Boost (+Role & Test), Nhà Tù Jail & Minigame/Tiện Ích Mới

### Có gì mới
- **Chào mem & Bye mem riêng phong cách GZW** *(độc lập với chào tự động tại `1539497707834572800`)*:
  - Chào mem mới kèm thẻ giới thiệu cộng đồng tại kênh `1539496643026747452`.
  - Tạm biệt thành viên rời server tại kênh `1578030905803677737`.
- **Lời cảm ơn Boost Server nâng cấp**:
  - Tự động gắn role `1564237131109498981` cho Booster, gửi thiệp cảm ơn GZW kèm nút mở kênh Ticket nhận đặc quyền (`1563624855067435098`).
  - Thêm `/booster-admin test` (khoá cứng chỉ ID `1015763488938938388` được dùng).
- **Hệ thống Nhà Tù GZW Jail** *(tích hợp vào `/setup` & `/mod`)*: `/setup jail`, `/mod jail` (lưu role cũ + ngắt voice), `/mod unjail` (ân xá + trả role cũ), `/mod laudon` (tù nhân lau dọn giảm án, đủ lượt tự ra tù).
- **Entertainment & Utility tích hợp gọn** *(không tạo thêm slash command mới)*: `/arcade color`, `/arcade spin`, `/arcade random`, `/arcade math`, `/social snipe`, `/social nick`, `/social rdrole`.

---

## v2.12.0 — 11/12/2026 • Server Audit Logs Toàn Diện, Lệnh `/nuke` Độc Quyền & Hệ Thống Đếm Số (`/arcade count`)

### Có gì mới
- **Server Logs nội bộ toàn diện → kênh `1562827148149133313`** *(tách biệt hoàn toàn với `#update-logs`)*: tự động ghi nhận Join/Leave/Move Voice, Server Mute/Deafen, Tạo/Xoá/Sửa kênh & chi tiết thay đổi phân quyền, Tạo/Xoá/Sửa Role, Thêm/Gỡ Role thành viên, Biệt danh, Timeout, Join/Leave/Kick/Ban/Unban, tin nhắn xoá/sửa và cài đặt Server kèm tên người thực hiện.
- **Lệnh `/nuke` độc quyền (chỉ ID `1015763488938938388`)**: xoá kênh hiện tại và tạo lại kênh mới giữ nguyên 100% tên, danh mục, vị trí và toàn bộ phân quyền của các role/thành viên cũ. Người khác sử dụng sẽ bị chặn ngay lập tức và ghi cảnh báo vào kênh log.
- **Hệ thống Đếm Số GZW Counting (`/arcade count`)** *(tích hợp subcommand vào `/arcade`, không tạo thêm slash command mới)*:
  - Hỗ trợ đếm bằng biểu thức toán học (`24-12`, `100-98`, `(2+3)*4`, `sqrt(144)`...), chặn đếm 2 số liên tiếp.
  - **Điểm hồi sinh (Saves)**: `/arcade count claim` (+0.5 mỗi 12h miễn phí), `/arcade count donate` (+0.2 quỹ server), `/arcade count transfer` (tặng bạn bè, phí 0.5) — tự động cứu chuỗi khi đếm sai.
  - Đầy đủ `/arcade count setup` (kênh, toán học, Fail Role + thời hạn gỡ, luật đếm), `/arcade count server`, `/arcade count user`, `/arcade count top`, `/arcade count calc`, `/arcade count reset`, `/arcade count help`.

---

## v2.11.1 — 11/12/2026 • Sửa Lỗi Cloudflare Tunnel (Error 1033) & Tối Ưu VPS Node.js 25

### Sửa lỗi & Cải thiện
- **Sửa lỗi Cloudflare Tunnel Error 1033 trên VPS**:
  - Chuyển mặc định sang `--protocol http2 --edge-ip-version 4` (chạy qua TCP 443, tránh lỗi VPS chặn UDP 7844 / lỗi IPv6).
  - Tự lọc token nếu dán nguyên lệnh `cloudflared.exe service install <token>`, hỗ trợ đọc token từ `.env` hoặc `data/cloudflared.token`.
  - Tự tìm binary `cloudflared-linux-amd64` / `cloudflared`, kiểm tra kích thước file hợp lệ (> 1MB), tự `chmod +x` và tự tải bản chính thức vào `data/cloudflared` (giữ nguyên qua mỗi lần `git pull`).
  - Tự tắt gọn tiến trình con `cloudflared` khi bot shutdown/restart để không để lại tiến trình mồ côi.
- **Tối ưu VPS Node.js 25 & Dọn module Plesk cũ**:
  - Bật `dns.setDefaultResultOrder('ipv4first')` ngay khi khởi động.
  - Tối ưu `Dockerfile` (`node:25-bookworm-slim` + cài sẵn `cloudflared`), `deploy/discord-bot.service` (`KillMode=control-group`, `NODE_OPTIONS`), `start.sh` và thêm `scripts/vps-update.sh` (`npm run update`).
  - Tắt self-ping KeepAlive dư thừa trên VPS và gỡ bộ `scripts/watchdog.*` của hosting Plesk/Passenger cũ.

---

## v2.11.0 — 11/12/2026 • GZW TempVoice Full Lệnh (25 chức năng `/voice`) + Thẻ Điều Khiển Trong Phòng

### Có gì mới
- **Thẻ Chào Mừng & Điều Khiển GZW tự động trong Voice Text Chat**: ngay khi bạn vào Hub tạo phòng, bot tự gửi bảng điều khiển GZW vào khung chat của chính phòng voice đó với 2 dropdown **Cài đặt phòng** & **Quyền phòng**, kèm nút **⚙️ Tải cài đặt**, **💾 Lưu cài đặt**, **🔔 Thông báo Vào/Ra** và **🌐 Dashboard**.
- **Full bộ lệnh thành viên trực tiếp dưới `/voice`**: `/voice name`, `/voice limit`, `/voice lock`, `/voice unlock`, `/voice hide`, `/voice unhide`, `/voice permit`, `/voice reject`, `/voice invite`, `/voice kick`, `/voice claim`, `/voice transfer`, `/voice lfm`, `/voice bitrate`, `/voice region`.
- **Hồ sơ phòng cá nhân (`/voice profile save|load|view|reset`)**: lưu cấu hình phòng yêu thích và áp dụng lại chỉ trong 1 chạm.
- **Thông báo Vào / Ra tuỳ chỉnh (`/voice notifier messages|toggle`)**: tự gửi tin nhắn khi có thành viên vào/rời phòng (hỗ trợ `{user}`, `{username}`, `{channel}`, `{count}`).

---

## v2.10.0 — 11/12/2026 • GZW TempVoice: Hệ Thống Phòng Voice Tạm Thời (`/voice`)

### Có gì mới
- **Hợp nhất toàn bộ vào 1 lệnh `/voice` duy nhất** (tách biệt hoàn toàn với `/music` và thiết kế cố định theo giao diện GZW):
  - **`/voice setup` (`default`, `predefined`, `sequence`, `clone`)**: tạo kênh Hub tham gia mở phòng tự động theo tên người vào, danh sách tên định sẵn, đánh số tuần tự (`#1, #2...`) hoặc nhân bản quyền & bitrate từ kênh mẫu.
  - **`/voice set` (`channel`, `role`, `bitrate`, `text`)**: tuỳ chỉnh mẫu tên, giới hạn người, tự gắn/gỡ Role tạm khi vào/rời phòng, đặt Bitrate theo cấp Boost server và bật/tắt kênh chat riêng đi kèm.
  - **`/voice toggle` (`list`, `set`) & `/voice reset`**: bật/tắt từng quyền điều khiển phòng và khôi phục cài đặt mặc định nhanh gọn.
  - **`/voice interface`**: gửi bảng điều khiển tương tác GZW với 13 nút quản lý phòng trực tiếp (Đổi tên, Giới hạn, Khoá/Mở, Ẩn/Hiện, Bitrate, Cho phép, Chặn, Đuổi, Nhận phòng, Chuyển chủ, Vùng RTC, Thông tin, Xoá phòng) bền bỉ qua mọi lần restart.
  - **`/voice troubleshoot`, `/voice help`, `/voice info`**: tự chẩn đoán lỗi quyền/cấu hình, tự dọn phòng rỗng khi bot khởi động lại và hướng dẫn bắt đầu nhanh.

---

## v2.8.0 — 10/12/2026 • GZW Quote: Biến Tin Nhắn Thành Ảnh

### Có gì mới
- **Reply tin nhắn + tag bot** để tạo thẻ quote phong cách GZW; kèm tên font/màu nếu muốn (`@bot sakura script`).
- **`/social quote`**: trích dẫn bằng link tin nhắn hoặc tự nhập câu đứng tên bạn (không tốn thêm slash command).
- **16 font tiếng Việt & 15 màu**, nút Sáng/Tối, ảnh B&W, đảo bên, đậm, ngẫu nhiên, lấy GIF, gỡ quote; nút vẫn dùng được sau khi bot khởi động lại (lưu 90 ngày).

---

## v2.7.0 — 09/12/2026 • Nâng Cấp `/love` (DM + 20 Action), Hợp Nhất `/quest` & Tối Ưu Node.js 25.9.0

### Có gì mới
- **Thiệp chúc mừng kết đôi qua DM cho cả hai**: khi A cầu hôn B bằng `/love marry` và B bấm đồng ý, bot tự động gửi tin nhắn chúc mừng kèm thẻ **Mái Ấm GZW Sanctuary** tới cả A và B.
- **20 hành động yêu thương `/love interact`**: bổ sung thêm hôn trán, đút đồ ăn ngọt, chọc má, cù lét, thả thính đỏ mặt, nháy mắt, tựa vai ngủ ngon, gửi thư tình bí mật… mỗi hành động đều có ảnh vector GZW riêng biệt, nút đổi sang GIF động, nút quay lại thẻ GZW và menu chọn nhanh ngay trên thẻ `/love home`.
- **Hợp nhất hệ thống nhiệm vụ vào duy nhất `/quest`**: gộp `/quests` cũ vào `/quest` với 5 subcommand (`view`, `stats`, `top`, `sync`, `guide`) cùng nút chuyển tab Ngày · Tuần · Tháng · Năm · Cột mốc vĩnh viễn.
- **Bền bỉ & tự động hồi phục khi restart**: nhiệm vụ không bị reset/đổi khi bot khởi động lại; tự động đồng bộ bù tiến độ voice, daily và meta-quest khi bot bật lại, đồng thời tính nhiệm vụ sử dụng mọi lệnh thành viên (trừ lệnh admin, QTV, nhân sự, cấp cao).

### Cải thiện & Tối ưu
- **Tối ưu hiệu năng cho Node.js 25.9.0 (chống lag & giật)**: cấu hình giới hạn cache & sweeper trên `discord.js`, cache prepared statements + mmap + WAL passive checkpoint trên SQLite, cache avatar LRU khi vẽ thẻ PNG, cache danh mục lệnh trên web dashboard và dọn sạch các map tạm theo định kỳ.
- **Dọn bỏ module dư thừa**: xoá `/quests` cũ và script relay cũ không còn sử dụng.

---

## v2.6.1 — 09/12/2026 • Giao Diện `/love` Độc Quyền GZW (Đen · Tím · Xanh · Hồng) & Nút Bền Bỉ 72 Giờ

### Có gì mới
- **Bộ banner `/love check` (GZW Soul Sync) độc quyền**: thiết kế mới hoàn toàn trên nền Đen Obsidian kết hợp ánh sáng Tím · Xanh Neon · Hồng Neon, vòng đo phần trăm động theo đúng điểm số cố định cùng 3 thanh chi tiết **Tâm ý · Cảm xúc · Duyên phận**.
- **Thẻ `/love home` (GZW Sanctuary) độc quyền**: giao diện tối sang trọng (Obsidian Glass) với 3 tab **Tổng Quan · Kỷ Niệm · Nhật Ký**, khung avatar phát sáng riêng cho từng nửa kia và biểu tượng nhẫn phát sáng.

### Cải thiện & Tối ưu
- **Nâng thời gian chờ lời cầu hôn lên 72 giờ (3 ngày)** (thay cho 15 phút trước đây) kèm bộ đếm ngược trực tiếp.
- **Nút bấm bền bỉ khi bot sập / khởi động lại**: khai báo sớm toàn bộ bảng `love_*` trong lõi SQLite để backup/restore lúc khởi động luôn đủ dữ liệu, tự kích hoạt sao lưu sớm sau mỗi thao tác và nhúng thông tin dự phòng ngay trong `customId` để nút Đồng ý / Từ chối / Chuyển tab luôn hoạt động ổn định.
- **Làm mới toàn bộ lời thoại & embed**: câu chữ gọn gàng, đậm chất riêng GZW và sửa lỗi lặp tiêu đề `GZW • GZW`.

---

## v2.6.0 — 09/12/2026 • Hệ Thống `/love` — Check Độ Hợp Nhau (%) & Ngôi Nhà Mái Ấm

### Có gì mới
- **`/love check`**: kiểm tra độ hợp nhau (%) **cố định vĩnh viễn** theo cặp đôi (đối xứng 100%, không đổi số mỗi lần check) kèm banner PNG pastel kem-hồng vẽ riêng với avatar thật của cả hai, đường nhịp tim và thanh 10 trái tim.
- **`/love marry` & `/love home`**: hệ thống cầu hôn & **Ngôi nhà mái ấm** với thẻ PNG phong cách pastel tím-hồng tích hợp 3 tab tương tác trực tiếp ngay trên tin nhắn (**Trang chủ · Thư viện · Ghi chú**) + nút **Tương tác** tăng Điểm thân mật.
- **Đầy đủ tiện ích cặp đôi gói gọn trong 1 lệnh `/love`**: `/love bio` (slogan chung), `/love photo` (lưu ảnh kỷ niệm vào Thư viện), `/love note` (sổ ghi chú tình yêu), `/love interact` (ôm/hôn/nắm tay/tặng hoa/hẹn hò), `/love top` (BXH cặp đôi), `/love divorce`.

---

## v2.5.4 — 09/12/2026 • Tối Ưu KeepAlive 25 Giây & Bộ Bảo Vệ Phiên Thông Minh

### Cải thiện & Tối ưu
- **KeepAlive 25 giây + tự lưu URL công khai**: ghi nhớ URL đã học vào SQLite (`backup_state`) để bật ping `/health` ngay sau 10 giây khi khởi động, giữ tiến trình Plesk Passenger luôn chạy 24/7 không bị tắt lúc rảnh (~60s).
- **Bộ giãn cách đăng nhập theo hạn mức thật trên Discord**: kiểm tra `/gateway/bot` trước — khi còn > 100 phiên chỉ giãn nhẹ tối đa 90 giây rồi kết nối lại ngay (không khoá cứng 42 phút); chỉ siết 8 lần/giờ khi hạn mức thực sự xuống ≤ 100 phiên.

### Đã sửa
- Xử lý triệt để tình trạng hosting tự tắt tiến trình mỗi phút làm tăng `bootCount` và kích hoạt cảnh báo tạm giãn đăng nhập.

---

## v2.5.3 — 09/12/2026 • Tối Ưu Node.js 25.9.0 & Nâng Cấp Phát Nhạc Xuyên Suốt

### Có gì mới
- **Bộ đệm PCM 4MB (~21 giây trong RAM) + FFmpeg HTTP auto-reconnect**: giữ nhạc chạy mượt không vấp kể cả khi mạng hoặc luồng YouTube chập chờn 10–15 giây giữa bài.
- **Lưu sẵn `directUrl` trong `music_sessions`**: sau khi bot restart, tiến trình mới bỏ qua bước chờ `yt-dlp` và nối lại đúng giây đang nghe trong ~150ms (kèm vòng thử lại tự động +0s / +3s / +7s).

### Cải thiện & Tối ưu (Node.js 25.9.0)
- Nâng cấp `discord.js` (`^14.28.1`), `opusscript` (`^0.1.1`), `engines.node` (`>=22.12.0`), CI matrix (`Node 22 / 24 / 25`) và `Dockerfile` (`node:25-bookworm`).
- Chuyển sang API gốc `process.loadEnvFile()` của Node.js 25, loại bỏ các gói thừa (`dotenv`, `prism-media` trùng lặp) và thêm `npm prune --omit=dev` vào `scripts/watchdog.sh`.
- KeepAlive tự rút nhịp ping xuống 60 giây khi đang phát nhạc để Plesk Passenger không bao giờ đưa tiến trình vào chế độ nghỉ.

### Đã sửa
- Khắc phục triệt để lỗi `restoreMusicSessions` đếm nhầm `humans === 0` do `guild.members.cache` chưa nạp lúc `clientReady` (chuyển sang đếm trực tiếp bằng `guild.voiceStates.cache`).
- Không ngắt kết nối voice sớm trước khi `finalBackup()` hoàn tất lúc shutdown.

---

## v2.5.2 — 09/12/2026 • Giữ Mạch Phát Nhạc Xuyên Suốt Khi Ngắt Kết Nối & Khởi Động Lại

### Có gì mới
- **Lưu phiên nhạc bền vững vào SQLite (`music_sessions`)**: liên tục ghi bài đang phát, hàng chờ, lịch sử, âm lượng, chế độ lặp, Autoplay và mốc giây đang phát (đồng bộ mỗi 5 giây và ngay trước khi tắt).
- **Tự động vào lại voice & phát tiếp đúng đoạn đang nghe**: ngay khi bot khởi động lại, bot lập tức vào lại kênh thoại cũ và dùng `ffmpeg` có HTTP auto-reconnect (`-reconnect 1 -ss <giây>`) phát tiếp đúng đoạn đang dở (bù luôn vài giây restart).

### Đã sửa
- Sửa lỗi bot tự thoát voice và mất hàng chờ khi restart hoặc rớt kết nối Gateway.
- Sửa lỗi luồng nhạc bị cắt ngang giữa chừng khiến bot bỏ bài thay vì tự phát tiếp đúng giây.

---

## v2.5.1 — 09/12/2026 • Khắc Phục Triệt Để Lỗi Cạn Hạn Mức Phiên Đăng Nhập Discord

### Có gì mới
- **Cơ chế Leader / Standby cho hosting Plesk/Passenger**: khi web nhận nhiều lượt truy cập cùng lúc và Passenger mở thêm worker phụ, worker phụ chỉ phục vụ giao diện Dashboard & `/health` ở chế độ Standby, **không tắt tiến trình chính và không gọi đăng nhập Discord trùng**.
- **Bộ bảo vệ hạn mức phiên đăng nhập xuyên restart**: giãn cách tối thiểu 20 giây giữa các lần đăng nhập, giới hạn tối đa 15 lần/giờ và tự kiểm tra hạn mức `/gateway/bot` trước khi kết nối (cảnh báo sớm khi còn dưới 50 phiên).

### Đã sửa
- Xử lý dứt điểm vòng lặp các worker Passenger tự tắt lẫn nhau làm cháy hạn mức 1.000 phiên đăng nhập / 24 giờ của Discord.

---

## v2.5.0 — 08/12/2026 • Trung Tâm Quản Lý Bot & Server Discord Online

### Có gì mới
- **Bảng Điều Khiển & Quản Lý Online toàn diện** ngay trên web dashboard (`https://gzw.hqmt.io.vn`), đăng nhập bảo mật bằng lệnh `/dashboard` (tạo link phiên làm việc riêng cho Staff/Admin) hoặc mật khẩu quản trị.
- **Điều khiển Bot trực tuyến**: đổi trạng thái Online / Idle / DND & hoạt động của bot tức thì, đồng bộ Slash Command, sao lưu SQLite ngay lập tức, tải lại module lệnh và đăng thẳng bản cập nhật mới kèm banner PNG vào `#update-logs`.
- **Quản lý Cấu hình Server & Bảo mật Anti-Nuke**: chọn trực tiếp kênh Welcome, Auto-Role, Mod Log, Confession, Tinder; bật/tắt chế độ Anti-Nuke (`Enforce` / `Report`), chỉnh ngưỡng chống phá hoại và tạm dừng/mở lại từng module.
- **Trình soạn Tin nhắn & Embed trực tiếp**: chọn kênh bất kỳ trong server, soạn Embed tuỳ màu, ảnh, footer kèm khung xem trước y hệt Discord trước khi gửi.
- **Quản lý Thành viên & Kiểm duyệt trực tuyến**: tìm thành viên theo tên/ID, xem hồ sơ (Role, Cảnh cáo, GZW Coin, VNĐ, hạng Buyer) và thao tác nhanh Warn, Timeout, Gỡ Timeout, Cấp/Gỡ Role, Cộng/Trừ Coin & VNĐ, Kick, Ban.
- **Nhật ký kiểm toán trực tuyến**: theo dõi toàn bộ Audit Log, Mod Cases và cảnh báo Anti-Nuke theo thời gian thực.

### Cải thiện & Tối ưu
- Hệ thống báo cập nhật `#update-logs` tự động gắn thông tin phụ trách phát hành chuyên nghiệp kèm ảnh banner PNG độ nét cao.
- Tăng cường lớp bảo mật xác thực phiên web, giới hạn tần suất request và ghi log kiểm toán cho mọi thao tác quản trị.

---

## v2.4.1 — 08/12/2026 • Nâng Cấp Giao Diện Web Dashboard GZW

### Có gì mới
- Giao diện Cosmic Glassmorphism hoàn toàn mới, hỗ trợ đầy đủ trên máy tính và điện thoại.
- Thư viện lệnh 2 chế độ (Danh mục thu gọn + Lưới tìm kiếm nhanh) đồng bộ trực tiếp từ bot.
- Tích hợp hiệu ứng tiêu đề động, lớp bảo vệ nội dung và tối ưu cấu hình máy chủ (`.htaccess`).

---

## v2.4.0 — 08/12/2026 • Ma Sói 2.0, Tarot, Nuôi Pet & Hệ Thống Store Mới

### Có gì mới
- **Ma Sói 2.0**: tự tạo kênh chơi riêng và tự xoá sau khi kết thúc ván, bổ sung vai Phù Thuỷ & Thợ Săn cùng hình ảnh trực quan.
- **Đơn vị VNĐ & 6 mốc Buyer Role** (`Starlight Buyer` → `Cosmic Buyer`), Staff bấm nhận đơn nhanh nhất toàn quyền xử lý, gộp `/feedback` vào `/store feedback`.
- **Tarot 78 lá chuẩn Rider-Waite** (`/tarot`) và **Nuôi Pet RPG** (`/pet`) kèm hình ảnh PNG sắc nét.
- Khắc phục triệt để lỗi setup Confession & Tinder và tối ưu ổn định hệ thống.
