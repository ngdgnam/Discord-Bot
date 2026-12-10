'use strict';

/** Banner panel ticket: đen + tím + hồng + xanh. Đặt file src/assets/ticket-banner.png để dùng banner riêng. */

const fs = require('fs');
const path = require('path');

let Resvg = null;
try {
  ({ Resvg } = require('@resvg/resvg-js'));
} catch {
  Resvg = null;
}

const ASSETS = path.join(__dirname, '..', 'assets');
const CUSTOM_BANNER = path.join(ASSETS, 'ticket-banner.png');
const FONT_FILES = ['ChakraPetch-Regular.ttf', 'BeVietnamPro-Regular.ttf'].map((f) => path.join(ASSETS, 'fonts', f));

let cached = null;

function buildSvg() {
  const cards = [
    { y: 52, color: '#a855f7', title: 'MUA HÀNG', sub: 'Role • Dịch vụ • Đặc quyền' },
    { y: 156, color: '#ec4899', title: 'HỢP TÁC / PARTNER', sub: 'Liên kết • Quảng bá • Phát triển' },
    { y: 260, color: '#38bdf8', title: 'HỖ TRỢ &amp; LIÊN HỆ BQT', sub: 'Báo lỗi • Thắc mắc • Trao đổi' }
  ].map((c) => `
    <rect x="660" y="${c.y}" width="392" height="88" rx="16" fill="#12101f" stroke="${c.color}" stroke-opacity="0.75" stroke-width="2"/>
    <rect x="682" y="${c.y + 22}" width="6" height="44" rx="3" fill="${c.color}"/>
    <text x="708" y="${c.y + 41}" font-family="Chakra Petch" font-size="25" fill="#ffffff">${c.title}</text>
    <text x="708" y="${c.y + 68}" font-family="Be Vietnam Pro" font-size="16" fill="#b8b4cc">${c.sub}</text>`).join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="400" viewBox="0 0 1100 400">
    <defs>
      <radialGradient id="p" cx="0.1" cy="0" r="0.7"><stop offset="0" stop-color="#7c3aed" stop-opacity="0.55"/><stop offset="1" stop-color="#7c3aed" stop-opacity="0"/></radialGradient>
      <radialGradient id="k" cx="0.5" cy="1.1" r="0.6"><stop offset="0" stop-color="#ec4899" stop-opacity="0.4"/><stop offset="1" stop-color="#ec4899" stop-opacity="0"/></radialGradient>
      <radialGradient id="b" cx="1" cy="0.1" r="0.6"><stop offset="0" stop-color="#38bdf8" stop-opacity="0.35"/><stop offset="1" stop-color="#38bdf8" stop-opacity="0"/></radialGradient>
      <linearGradient id="t" x1="0" x2="1"><stop offset="0" stop-color="#a855f7"/><stop offset="0.5" stop-color="#ec4899"/><stop offset="1" stop-color="#38bdf8"/></linearGradient>
    </defs>
    <rect width="1100" height="400" fill="#07060d"/>
    <rect width="1100" height="400" fill="url(#p)"/><rect width="1100" height="400" fill="url(#k)"/><rect width="1100" height="400" fill="url(#b)"/>
    <path d="M520 0 L440 400 M556 0 L476 400" stroke="url(#t)" stroke-opacity="0.3" stroke-width="3"/>
    <path d="M74 86 Q76 100 90 102 Q76 104 74 118 Q72 104 58 102 Q72 100 74 86Z" fill="#c4b5fd"/>
    <text x="108" y="114" font-family="Chakra Petch" font-size="34" letter-spacing="10" fill="#c4b5fd">GZW</text>
    <path d="M222 86 Q224 100 238 102 Q224 104 222 118 Q220 104 206 102 Q220 100 222 86Z" fill="#c4b5fd"/>
    <text x="54" y="232" font-family="Chakra Petch" font-size="104" fill="url(#t)" stroke="url(#t)" stroke-width="2">SUPPORT</text>
    <rect x="60" y="256" width="360" height="4" rx="2" fill="url(#t)"/>
    <text x="60" y="300" font-family="Chakra Petch" font-size="22" letter-spacing="3" fill="#ffffff">TICKET • STORE • COMMUNITY</text>
    <text x="60" y="338" font-family="Be Vietnam Pro" font-size="18" fill="#b8b4cc">Chọn nút bên dưới để mở ticket riêng</text>
    ${cards}
  </svg>`;
}

/** Trả về Buffer PNG, hoặc null nếu không vẽ được (panel vẫn gửi bình thường, chỉ thiếu ảnh). */
function renderTicketBanner() {
  if (cached) return cached;
  try {
    if (fs.existsSync(CUSTOM_BANNER)) return (cached = fs.readFileSync(CUSTOM_BANNER));
    if (!Resvg) return null;
    const resvg = new Resvg(buildSvg(), {
      font: { fontFiles: FONT_FILES, loadSystemFonts: true, defaultFontFamily: 'Be Vietnam Pro' }
    });
    return (cached = resvg.render().asPng());
  } catch {
    return null;
  }
}

module.exports = { renderTicketBanner };
