# Discord Bot

Bot đa chức năng viết bằng Node.js, discord.js và SQLite. Dự án có slash command cho quản trị server, cộng đồng, game, hoạt động thành viên và kinh tế ảo.

## Yêu cầu

- Node.js 20 trở lên
- npm
- Ứng dụng bot trên [Discord Developer Portal](https://discord.com/developers/applications)

## Cài đặt và cấu hình

```bash
git clone https://github.com/ngdgnam/Discord-Bot.git
cd Discord-Bot
npm install
```

Đặt các biến môi trường trong hosting hoặc tạo file `.env` ở thư mục gốc khi chạy local:

```dotenv
DISCORD_TOKEN=token-cua-bot
CLIENT_ID=id-ung-dung-discord
GUILD_ID=id-server-thu-nghiem
```

`DISCORD_TOKEN` cần để chạy bot. `CLIENT_ID` cần để đăng ký slash command. `GUILD_ID` là tùy chọn: nếu đặt, command được đăng ký cho server đó; nếu bỏ trống, command được đăng ký toàn cục.

Không chia sẻ hoặc commit `.env`. Với Docker secrets có thể dùng `DISCORD_TOKEN_FILE`, `CLIENT_ID_FILE` và các biến dạng `<TÊN>_FILE` được hỗ trợ.

Trong Developer Portal, bật **Server Members Intent** và **Message Content Intent**. Mời bot với scope `bot` và `applications.commands`, rồi chỉ cấp những quyền cần thiết cho các tính năng được dùng.

## Chạy bot và kiểm thử

```bash
npm start
npm test
```

`npm start` chạy bot dưới supervisor theo mặc định. Đặt `AUTO_SUPERVISE=false` nếu nền tảng chạy bot đã tự khởi động lại tiến trình. Dùng `npm run dev` khi phát triển.

### Đăng ký slash command

Bot tự đồng bộ slash command khi khởi động theo mặc định. Có thể tắt bằng:

```dotenv
AUTO_DEPLOY_COMMANDS=false
```

Để đăng ký thủ công, cấu hình `DISCORD_TOKEN`, `CLIENT_ID` và tùy chọn `GUILD_ID`, sau đó chạy:

```bash
npm run deploy
```

**Lưu ý:** Discord đăng ký command bằng thao tác thay thế toàn bộ danh sách command của ứng dụng ở phạm vi guild hoặc global đã chọn. Chỉ chạy khi đã kiểm tra cấu hình và muốn cập nhật danh sách đó.

## Tính năng chính

### Quản trị và tiện ích server

- Kiểm duyệt thành viên, cảnh cáo, timeout, kick/ban, dọn tin nhắn và công cụ guard.
- Chào mừng thành viên, role tự động, ticket, poll, nhắc việc, giveaway, reaction role và thông báo sự kiện.
- Sinh nhật, kế hoạch cá nhân, check-in và trạng thái AFK.
- Dashboard trạng thái, webhook thông báo lỗi, backup SQLite và supervisor khởi động lại tiến trình.

### Cộng đồng

- `/setup social` cấu hình kênh Confession, Tinder và feedback.
- Hồ sơ Tinder tự nguyện, khám phá, tạm ẩn/xóa hồ sơ, hàng chờ ghép đôi và private chat.
- Confession ẩn danh có cooldown và báo cáo kiểm duyệt.
- `/setup voice` cấu hình thông báo voice; thành viên có thể theo dõi hoặc bỏ theo dõi kênh.
- `/setup boost` cấu hình thông báo Boost/Unboost, ảnh announcement, DM và log.

### Game và hoạt động

- `/tarot single` rút một lá; `/tarot three` trải bài ba lá với hướng xuôi/ngược.
- Ma Sói với lobby, vai trò, hành động theo pha và bỏ phiếu.
- Nối Từ ở chế độ bot hoặc PvP; quiz solo/đối kháng.
- `/rank` và `/leaderboard` cho cấp độ, chat và voice. Thống kê chat chỉ lưu số lượng, không lưu nội dung tin nhắn.

### Kinh tế ảo

- Ví GZW Coin, daily, hunt, quest, shop, inventory, profile, achievement và lịch sử giao dịch.
- Mọi thay đổi coin được ghi vào sổ cái SQLite. Coin chỉ là vật phẩm ảo trong server, không có giá trị tiền thật.
- Role shop, gacha, arcade và giải đấu; không có luồng nạp coin hoặc thanh toán.

## Nuôi pet Zodiac

Pet được lưu riêng theo server và người dùng. Dữ liệu pet cũ được migration sang collection, giữ lại tên, cấp, XP, chỉ số và trạng thái chăm sóc.

| Lệnh | Tác dụng |
| --- | --- |
| `/pet start ngay:<ngày> thang:<tháng> ten:<tên>` | Tạo hồ sơ và nhận Zodiac tự động theo ngày/tháng sinh |
| `/pet collection` | Xem các pet sở hữu và mã pet |
| `/pet active id:<mã>` | Chọn pet đang hoạt động |
| `/pet status` | Xem pet đang hoạt động, chỉ số và ảnh GIF |
| `/pet feed` | Cho pet ăn; hồi chiêu 4 giờ |
| `/pet play` | Chơi để nhận XP; tốn 20 coin, hồi chiêu 30 phút |
| `/pet codex` | Xem 12 Zodiac và 7 linh thú Đại Tội |
| `/pet sins` | Xem tiến trình mở khóa Đại Tội |
| `/pet sin linh-thu:<loài>` | Kết nối một Sin đã mở khóa; pet cần đạt cấp 3 |
| `/pet fuse` và `/pet unfuse` | Bật/tắt Fusion; cần Zodiac, Sin đã kết nối và cấp 5 |

Ngày và tháng sinh được lưu để xác định Zodiac; bot không yêu cầu hoặc lưu năm sinh. Lệnh trả lời riêng tư. Hệ thống có bảng lưu unlock Sin, nhưng luồng nhiệm vụ/sự kiện cấp unlock chưa được tích hợp trong phiên bản này. GIF Zodiac, Sin, Fusion và pet cổ điển được lưu local trong `assets/pets/`; chạy `npm run generate:pet-assets` để tạo lại ảnh.

## Cấu hình tùy chọn

| Biến | Mặc định | Mục đích |
| --- | --- | --- |
| `GZW_DB_PATH` | `data/bot.sqlite` | Đường dẫn file SQLite |
| `AUTO_DEPLOY_COMMANDS` | `true` | Tự đồng bộ command khi khởi động |
| `AUTO_SUPERVISE` | `true` | Tự khởi động lại bot sau khi tiến trình dừng |
| `AUTO_FIX` | `true` | Cho phép cơ chế tự phục hồi |
| `ERROR_WEBHOOK_URL` | — | Webhook nhận báo cáo và lỗi |
| `BACKUP_ENABLED` | `true` | Bật backup theo cấu hình |
| `BACKUP_WEBHOOK_URL` | `ERROR_WEBHOOK_URL` | Webhook nhận bản backup |
| `DASHBOARD_ENABLED` | `true` | Bật dashboard trạng thái |
| `DASHBOARD_TOKEN` | — | Bảo vệ dashboard và thông tin chi tiết |
| `PORT` / `HOST` | `3000` / `0.0.0.0` | Địa chỉ dashboard |
| `CASH_PRIZE_APPROVER_IDS` | — | Danh sách ID được duyệt giải thưởng tiền mặt |

Có thể xem thêm các biến cấu hình trong `src/config/env.js`. Thư mục `data/` bị loại khỏi Git; hãy sao lưu dữ liệu SQLite trước khi di chuyển hoặc thay đổi môi trường chạy.

## Cấu trúc dự án

```text
src/
  commands/       Slash command theo nhóm tính năng
  config/         Cấu hình bot và tính năng
  database/       SQLite schema, migration và truy vấn
  events/         Discord gateway events
  handlers/       Nạp command và event
  services/       Logic nghiệp vụ dùng chung
assets/           Ảnh và GIF local
test/             Kiểm thử tự động và mô phỏng
```

Sau khi chỉnh sửa slash command, kiểm tra bằng `npm test` và chỉ đồng bộ command lên Discord khi đã sẵn sàng.
