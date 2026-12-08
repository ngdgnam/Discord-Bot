# GZW Community • Nhật Ký Cập Nhật (Update Logs)

> Kênh thông báo chính thức trên Discord: `#update-logs` (`1579683145006055474`)  
> Bảng điều khiển trực tuyến: https://gzw.hqmt.io.vn  
> Phát triển & Triển khai: <@1015763488938938388> • GZW Team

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
