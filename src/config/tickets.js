'use strict';

/**
 * Cấu hình hệ thống Ticket GZW (dùng chung cho Store, Partner, Hỗ trợ).
 * Muốn thêm một hệ thống ticket mới chỉ cần khai báo thêm một mục trong TICKET_TYPES.
 * Mỗi form tối đa 5 ô (giới hạn của Discord), nhãn tối đa 45 ký tự.
 */

// Role được ping khi ticket mở, đồng thời được xem & xử lý ticket.
const PING_ROLE_IDS = ['1539504215368663050', '1539504616184487976'];
// Kênh nhận log ticket + transcript.
const LOG_CHANNEL_ID = '1562827148149133313';

const COLORS = {
  black: 0x0b0a12,
  purple: 0x8b5cf6,
  pink: 0xec4899,
  blue: 0x38bdf8
};

const TICKET_TYPES = {
  buy: {
    emoji: '🛒',
    button: 'Mua hàng',
    title: 'MUA HÀNG',
    description: 'Mua Role Cung Hoàng Đạo (20k), Custom Role (25k–30k), Role Đôi Thần Thoại (35k) & các gói đặc quyền.',
    color: COLORS.purple,
    categoryId: '1563744907833778188',
    channelPrefix: 'mua',
    modalTitle: '🛒 Mua hàng • GZW Role Shop',
    greeting: 'Cảm ơn cậu đã ghé GZW Role Shop! Hãy chọn gói ở menu bên dưới (nếu có) hoặc gửi thông tin Role muốn mua, đội ngũ Staff sẽ hỗ trợ ngay.',
    fields: [
      { id: 'product', label: 'Bạn muốn mua Role nào?', placeholder: 'Role Cung Hoàng Đạo 20k / Custom Role 25k-30k / Role Đôi 35k...', required: true, max: 100 },
      { id: 'service_name', label: 'Tên Role / Mã Màu / Cặp Role', placeholder: 'vd: Bạch Dương, hoặc Tên + #FF6B9D + link icon', max: 100 },
      { id: 'contact', label: 'Tag người đi cùng (nếu mua Role Đôi)', placeholder: 'vd: @username (bỏ trống nếu mua cá nhân)', max: 80 },
      { id: 'note', label: 'Ghi chú / Yêu cầu thêm', paragraph: true, max: 300 }
    ]
  },
  partner: {
    emoji: '🤝',
    button: 'Hợp tác / Partner',
    title: 'HỢP TÁC / PARTNER',
    description: 'Đăng ký liên kết, quảng bá cộng đồng hoặc hợp tác phát triển cùng GZW.',
    color: COLORS.pink,
    categoryId: '1563631533728862258',
    channelPrefix: 'partner',
    skipModal: true,
    modalTitle: '🤝 Đăng ký Partner • GZW',
    greeting: 'Cảm ơn cậu đã quan tâm hợp tác cùng GZW!\n📌 **Vui lòng sử dụng lệnh `/partner apply` ngay tại kênh này để điền đơn đăng ký Partner**, đội ngũ Staff sẽ xem xét và phản hồi sớm nhất.',
    fields: []
  },
  support: {
    emoji: '🛠️',
    button: 'Hỗ trợ & Liên hệ BQT',
    title: 'HỖ TRỢ & LIÊN HỆ BQT',
    description: 'Báo lỗi, giải đáp thắc mắc hoặc trao đổi trực tiếp với đội ngũ quản lý GZW.',
    color: COLORS.blue,
    categoryId: '1563631533728862258',
    channelPrefix: 'hotro',
    modalTitle: '🛠️ Hỗ trợ & Liên hệ BQT • GZW',
    greeting: 'Cậu có thể gửi thêm ảnh/video tại đây. Đội ngũ GZW sẽ phản hồi sớm nhất có thể.',
    fields: [
      { id: 'subject', label: 'Bạn cần hỗ trợ về việc gì?', placeholder: 'Báo lỗi, thắc mắc, liên hệ BQT...', required: true, max: 100 },
      { id: 'detail', label: 'Mô tả chi tiết', paragraph: true, required: true, max: 1000 },
      { id: 'evidence', label: 'Link bằng chứng / ảnh (nếu có)', max: 200 }
    ]
  }
};

/** Quy loại ticket lưu trong DB (kể cả loại cũ: VPS/BOT/WEB/CONTACT/RENEW) về một mục TICKET_TYPES. */
function typeKeyOf(type) {
  const raw = String(type || '');
  if (TICKET_TYPES[raw.toLowerCase()]) return raw.toLowerCase();
  if (raw.toUpperCase() === 'CONTACT') return 'support';
  return 'buy';
}

module.exports = { PING_ROLE_IDS, LOG_CHANNEL_ID, COLORS, TICKET_TYPES, typeKeyOf };
