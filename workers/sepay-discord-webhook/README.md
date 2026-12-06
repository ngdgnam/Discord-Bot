# SePay -> Discord Webhook (Cloudflare Worker độc lập)

Worker này chạy hoàn toàn độc lập trên Cloudflare Workers (24/7, không phụ thuộc bot Discord trên Plesk), giúp nhận thông báo chuyển khoản SePay tức thì ngay cả khi bot chính đang restart.

## 1. Tạo Worker mới trên Cloudflare
1. Vào **Cloudflare Dashboard** → **Workers & Pages** → **+ Create application** → **Start with Hello World!**.
2. Đặt tên mới hoàn toàn (ví dụ: **`sepay-discord-alert`**) để không đụng Worker `sepay-relay` cũ → bấm **Deploy**.
3. Bấm **Edit code** → xoá hết code cũ, dán toàn bộ nội dung file `worker.js` vào → bấm **Deploy**.

## 2. Thêm biến bảo mật (Variables and Secrets)
Vào tab **Settings** → **Variables and Secrets** → **Add** các biến sau (nên chọn kiểu **Secret**):
- `DISCORD_WEBHOOK_URL`: URL Discord Webhook của kênh bạn muốn nhận thông báo tiền về.
- `SEPAY_API_KEY`: Chuỗi bí mật bất kỳ do bạn tự đặt (ví dụ `gzw_sepay_2026_secret`) để xác thực đúng SePay gửi tới.
- *(Tuỳ chọn)* `TRANSFER_FILTER`: mặc định `in` (chỉ báo tiền vào); đặt `all` nếu muốn báo cả tiền ra.
- *(Tuỳ chọn)* `MENTION_ROLE_ID` hoặc `MENTION_USER_ID`: ID Role/User muốn ping mỗi khi có tiền về.

## 3. Gắn vào SePay Dashboard
1. Mở trang quản trị **SePay** → **Tích hợp Webhooks** → **Thêm Webhook**.
2. **URL nhận Webhook:** Dán link Worker vừa tạo (dạng `https://sepay-discord-alert.<subdomain>.workers.dev`).
3. **Kiểu chứng thực (Authentication):** Chọn **API Key** → nhập đúng giá trị `SEPAY_API_KEY` bạn đã đặt ở Bước 2.
4. **Sự kiện:** Chọn **Tiền vào** (hoặc **Tất cả**) → Lưu.

> Kiểm tra nhanh: mở thẳng link Worker trên trình duyệt, nếu thấy `{"ok":true,"service":"sepay-discord-webhook","configured":true,...}` là đã sẵn sàng!
