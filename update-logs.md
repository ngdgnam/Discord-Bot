# GZW Community • Nhật Ký Cập Nhật (Update Logs)

> Kênh thông báo chính thức trên Discord: `#update-logs` (`1579683145006055474`)  
> Bảng điều khiển trực tuyến: https://gzw.hqmt.io.vn  
> Phát triển & Triển khai: <@1015763488938938388> • GZW Team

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
