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
    description: 'Nâng cấp role, đăng ký dịch vụ hoặc sở hữu các gói đặc quyền.',
    color: COLORS.purple,
    categoryId: '1563744907833778188',
    channelPrefix: 'mua',
    modalTitle: '🛒 Mua hàng • GZW',
    greeting: 'Hãy chọn gói ở menu bên dưới (nếu có), đội ngũ GZW sẽ phản hồi sớm nhất có thể.',
    fields: [
      { id: 'product', label: 'Bạn muốn mua gì?', placeholder: 'Role, VPS, Bot, Web, gói đặc quyền...', required: true, max: 100 },
      { id: 'service_name', label: 'Tên dịch vụ / Hostname / Tên Bot', placeholder: 'vd: gzw-vps-01 (bỏ trống nếu mua role)', max: 60 },
      { id: 'contact', label: 'Liên hệ khác (Zalo, Facebook, Email)', max: 80 },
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
    modalTitle: '🤝 Đăng ký Partner • GZW',
    greeting: 'Cảm ơn cậu đã quan tâm hợp tác cùng GZW! Đội ngũ sẽ xem thông tin và phản hồi sớm.',
    fields: [
      { id: 'representative', label: 'Đại diện server', placeholder: 'Tên / @tag người đại diện', required: true, max: 100 },
      { id: 'server_link', label: 'Link Server', placeholder: 'https://discord.gg/...', required: true, max: 200 },
      { id: 'server_name', label: 'Tên Server', required: true, max: 100 },
      { id: 'members', label: 'Số lượng thành viên', placeholder: 'vd: 500', max: 20 },
      { id: 'proposal', label: 'Nội dung muốn hợp tác', paragraph: true, max: 800 }
    ]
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
