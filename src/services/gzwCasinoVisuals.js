'use strict';

/**
 * GZW Casino Visuals — Bộ render ảnh kết quả PNG sắc nét cho Trường Đua 6 Ngựa, Bầu Cua & Tài Xỉu
 * Bản quyền thuộc về HQMT • GZW Team
 */

let Resvg = null;
try {
  ({ Resvg } = require('@resvg/resvg-js'));
} catch {
  Resvg = null;
}

const FONT = 'Segoe UI, DejaVu Sans, Liberation Sans, Arial, sans-serif';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function renderSvgToPng(svg, width) {
  if (!Resvg) return null;
  try {
    const resvg = new Resvg(svg, {
      fitTo: { mode: 'width', value: width },
      font: { loadSystemFonts: true, defaultFontFamily: 'DejaVu Sans' }
    });
    return resvg.render().asPng();
  } catch {
    return null;
  }
}

// ==================== 1. TRƯỜNG ĐUA HOÀNG KIM GZW (6 CHIẾN MÃ) ====================

const LANE_COLORS = [
  { badge: '#34d399', horse: '#f8fafc', saddle: '#059669' },
  { badge: '#f87171', horse: '#c2410c', saddle: '#dc2626' },
  { badge: '#fbbf24', horse: '#eab308', saddle: '#b45309' },
  { badge: '#60a5fa', horse: '#334155', saddle: '#2563eb' },
  { badge: '#2dd4bf', horse: '#94a3b8', saddle: '#0d9488' },
  { badge: '#c084fc', horse: '#7e22ce', saddle: '#9333ea' }
];

function drawHorseVector(x, y, bodyColor, saddleColor, frame) {
  const bob = frame % 2 === 0 ? 0 : -2.5;
  const legA = frame % 2 === 0 ? -6 : 6;
  const legB = -legA;
  return `
    <g transform="translate(${x.toFixed(1)}, ${(y + bob).toFixed(1)})">
      <ellipse cx="26" cy="38" rx="22" ry="4.5" fill="rgba(0,0,0,0.34)"/>
      <path d="M8 22 Q0 18 -4 26 Q2 24 8 25 Z" fill="${bodyColor}" opacity="0.9"/>
      <line x1="15" y1="27" x2="${12 + legA}" y2="38" stroke="${bodyColor}" stroke-width="3.6" stroke-linecap="round"/>
      <line x1="21" y1="27" x2="${22 + legB}" y2="38" stroke="${bodyColor}" stroke-width="3.6" stroke-linecap="round"/>
      <line x1="35" y1="27" x2="${35 + legB}" y2="38" stroke="${bodyColor}" stroke-width="3.6" stroke-linecap="round"/>
      <line x1="41" y1="27" x2="${44 + legA}" y2="38" stroke="${bodyColor}" stroke-width="3.6" stroke-linecap="round"/>
      <rect x="10" y="16" width="32" height="13" rx="6.5" fill="${bodyColor}" stroke="#0f172a" stroke-width="1.2"/>
      <rect x="20" y="15" width="12" height="8" rx="3" fill="${saddleColor}"/>
      <circle cx="26" cy="11" r="4.5" fill="#fde68a" stroke="#0f172a" stroke-width="1"/>
      <path d="M22 14 L30 14 L32 21 L20 21 Z" fill="${saddleColor}"/>
      <path d="M38 18 L46 9 L53 11 L52 16 L44 21 Z" fill="${bodyColor}" stroke="#0f172a" stroke-width="1.1"/>
      <circle cx="48.5" cy="12" r="1.3" fill="#0f172a"/>
    </g>
  `;
}

function renderHorseRaceTrackPng({ tick = 0, horses = [], positions = [], maxPos = 16, statusText = 'Đua trực tiếp' }) {
  const W = 900;
  const H = 470;
  const trackLeft = 280;
  const trackRight = 832;
  const laneTop = 108;
  const laneH = 50;

  let checker = '';
  for (let row = 0; row < 30; row++) {
    for (let col = 0; col < 2; col++) {
      const isWhite = (row + col) % 2 === 0;
      checker += `<rect x="${trackRight + col * 10}" y="${laneTop + row * 10}" width="10" height="10" fill="${isWhite ? '#f8fafc' : '#0f172a'}"/>`;
    }
  }

  let lanesSvg = '';
  horses.forEach((h, i) => {
    const y = laneTop + i * laneH;
    const style = LANE_COLORS[i % LANE_COLORS.length];
    const pos = Math.max(0, Math.min(maxPos, Number(positions[i] || 0)));
    const ratio = maxPos > 0 ? pos / maxPos : 0;
    const hx = trackLeft + 8 + ratio * (trackRight - trackLeft - 68);
    const laneBg = i % 2 === 0 ? '#7c5a3c' : '#6f4f34';

    lanesSvg += `
      <rect x="${trackLeft}" y="${y}" width="${trackRight - trackLeft}" height="${laneH}" fill="${laneBg}" stroke="rgba(255,235,205,0.22)" stroke-width="1"/>
      <line x1="${trackLeft + 12}" y1="${y + laneH / 2}" x2="${trackRight - 10}" y2="${y + laneH / 2}" stroke="rgba(255,248,220,0.16)" stroke-width="1.5" stroke-dasharray="10 14"/>
      <rect x="24" y="${y + 4}" width="246" height="${laneH - 8}" rx="8" fill="#0f1b2d" stroke="#d4af37" stroke-width="1.4"/>
      <rect x="32" y="${y + 10}" width="30" height="30" rx="6" fill="${style.badge}"/>
      <text x="47" y="${y + 31}" text-anchor="middle" font-family="${FONT}" font-size="18" font-weight="800" fill="#090d16">${h.id}</text>
      <text x="74" y="${y + 24}" font-family="${FONT}" font-size="16" font-weight="800" fill="#f8fafc">${esc(h.name)}</text>
      <text x="74" y="${y + 41}" font-family="${FONT}" font-size="13" font-weight="700" fill="#fbbf24">×${Number(h.odds || 5).toFixed(2)}</text>
      ${drawHorseVector(hx, y + 6, style.horse, style.saddle, tick + i)}
    `;
  });

  const svg = `
  <svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#1e293b"/>
        <stop offset="55%" stop-color="#334155"/>
        <stop offset="100%" stop-color="#475569"/>
      </linearGradient>
      <linearGradient id="banner" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#0b1322"/>
        <stop offset="50%" stop-color="#14223a"/>
        <stop offset="100%" stop-color="#0b1322"/>
      </linearGradient>
    </defs>
    <rect width="${W}" height="${H}" rx="18" fill="#0b1120"/>
    <rect x="12" y="12" width="${W - 24}" height="${H - 24}" rx="14" fill="url(#sky)" stroke="#d4af37" stroke-width="2.5"/>
    <rect x="24" y="22" width="${W - 48}" height="74" rx="10" fill="url(#banner)" stroke="#eab308" stroke-width="2"/>
    <text x="${W / 2}" y="54" text-anchor="middle" font-family="${FONT}" font-size="28" font-weight="900" letter-spacing="2" fill="#fde68a">TRƯỜNG ĐUA HOÀNG KIM GZW</text>
    <text x="${W / 2}" y="80" text-anchor="middle" font-family="${FONT}" font-size="15" font-weight="700" fill="#cbd5e1">Nhịp ${tick} • ${esc(statusText)}</text>

    ${lanesSvg}
    ${checker}

    <rect x="24" y="416" width="${W - 48}" height="32" rx="8" fill="#0b1322" stroke="rgba(234,179,8,0.45)" stroke-width="1.2"/>
    <text x="${W / 2}" y="437" text-anchor="middle" font-family="${FONT}" font-size="14" font-weight="800" letter-spacing="1.2" fill="#fde68a">CHỌN NGỰA Ở CÁC NÚT BÊN DƯỚI • BẢN QUYỀN HQMT • GZW TEAM</text>
  </svg>`;

  return renderSvgToPng(svg, W);
}

// ==================== 2. BẦU CUA SÒNG LỚN GZW ====================

function drawBauCuaIcon(value) {
  switch (value) {
    case 'bau':
      return `
        <circle cx="0" cy="-22" r="18" fill="#4ade80" stroke="#166534" stroke-width="3.5"/>
        <circle cx="0" cy="14" r="28" fill="#22c55e" stroke="#166534" stroke-width="3.5"/>
        <path d="M-4 -40 Q2 -54 12 -48" fill="none" stroke="#854d0e" stroke-width="5" stroke-linecap="round"/>
        <ellipse cx="-9" cy="8" rx="6" ry="12" fill="rgba(255,255,255,0.28)"/>
      `;
    case 'cua':
      return `
        <ellipse cx="0" cy="6" rx="30" ry="22" fill="#ef4444" stroke="#991b1b" stroke-width="3.5"/>
        <path d="M-26 -6 Q-44 -28 -24 -34 Q-16 -20 -14 -8" fill="#dc2626" stroke="#991b1b" stroke-width="3"/>
        <path d="M26 -6 Q44 -28 24 -34 Q16 -20 14 -8" fill="#dc2626" stroke="#991b1b" stroke-width="3"/>
        <line x1="-26" y1="14" x2="-42" y2="24" stroke="#991b1b" stroke-width="4" stroke-linecap="round"/>
        <line x1="-24" y1="22" x2="-36" y2="34" stroke="#991b1b" stroke-width="4" stroke-linecap="round"/>
        <line x1="26" y1="14" x2="42" y2="24" stroke="#991b1b" stroke-width="4" stroke-linecap="round"/>
        <line x1="24" y1="22" x2="36" y2="34" stroke="#991b1b" stroke-width="4" stroke-linecap="round"/>
        <circle cx="-11" cy="-2" r="4.5" fill="#fff"/><circle cx="-11" cy="-2" r="2.2" fill="#111"/>
        <circle cx="11" cy="-2" r="4.5" fill="#fff"/><circle cx="11" cy="-2" r="2.2" fill="#111"/>
      `;
    case 'tom':
      return `
        <path d="M-28 20 Q-34 -18 4 -24 Q34 -24 30 6 Q24 28 -4 26 Q10 12 4 0 Q-6 -4 -14 14 Z" fill="#fb923c" stroke="#c2410c" stroke-width="3.5"/>
        <path d="M22 -14 Q40 -26 44 -10" fill="none" stroke="#c2410c" stroke-width="2.5" stroke-linecap="round"/>
        <path d="M24 -8 Q42 -16 46 -2" fill="none" stroke="#c2410c" stroke-width="2.5" stroke-linecap="round"/>
        <circle cx="16" cy="-10" r="4" fill="#111"/>
      `;
    case 'ca':
      return `
        <ellipse cx="-4" cy="2" rx="30" ry="20" fill="#38bdf8" stroke="#0369a1" stroke-width="3.5"/>
        <polygon points="24,2 44,-16 44,20" fill="#0ea5e9" stroke="#0369a1" stroke-width="3"/>
        <polygon points="-8,-17 6,-30 14,-15" fill="#0284c7" stroke="#0369a1" stroke-width="2.5"/>
        <circle cx="-18" cy="-3" r="4.8" fill="#fff"/><circle cx="-19" cy="-3" r="2.4" fill="#0f172a"/>
        <path d="M-4 -8 Q4 2 -4 12" fill="none" stroke="#0369a1" stroke-width="2.5"/>
      `;
    case 'ga':
      return `
        <ellipse cx="0" cy="10" rx="24" ry="20" fill="#f59e0b" stroke="#92400e" stroke-width="3.5"/>
        <circle cx="-14" cy="-12" r="14" fill="#fbbf24" stroke="#92400e" stroke-width="3"/>
        <path d="M-20 -26 Q-14 -38 -8 -26 Q-2 -36 2 -24" fill="#ef4444" stroke="#991b1b" stroke-width="2.5"/>
        <polygon points="-28,-12 -40,-7 -28,-3" fill="#f97316" stroke="#9a3412" stroke-width="2"/>
        <circle cx="-18" cy="-14" r="3" fill="#111"/>
        <line x1="-6" y1="30" x2="-8" y2="40" stroke="#92400e" stroke-width="3.5" stroke-linecap="round"/>
        <line x1="8" y1="30" x2="10" y2="40" stroke="#92400e" stroke-width="3.5" stroke-linecap="round"/>
      `;
    default: // huou / nai
      return `
        <ellipse cx="0" cy="12" rx="22" ry="24" fill="#b45309" stroke="#78350f" stroke-width="3.5"/>
        <ellipse cx="0" cy="20" rx="11" ry="11" fill="#fde68a"/>
        <path d="M-14 -10 L-28 -36 M-21 -23 L-34 -24 M-24 -30 L-16 -38" stroke="#78350f" stroke-width="4" stroke-linecap="round"/>
        <path d="M14 -10 L28 -36 M21 -23 L34 -24 M24 -30 L16 -38" stroke="#78350f" stroke-width="4" stroke-linecap="round"/>
        <circle cx="-9" cy="4" r="3.5" fill="#111"/><circle cx="9" cy="4" r="3.5" fill="#111"/>
        <ellipse cx="0" cy="17" rx="5" ry="3.5" fill="#451a03"/>
      `;
  }
}

function renderBauCuaResultPng({ rolled = [], roundNumber = 1 }) {
  const W = 820;
  const H = 430;
  const counts = new Map();
  for (const r of rolled) {
    const label = String(r.name || r.value).toUpperCase();
    counts.set(label, (counts.get(label) || 0) + 1);
  }
  const summaryLine = [...counts.entries()].map(([k, v]) => `${k} ×${v}`).join('  •  ');

  const cards = rolled.slice(0, 3).map((item, idx) => {
    const x = 44 + idx * 252;
    return `
      <g transform="translate(${x}, 102)">
        <rect width="228" height="236" rx="16" fill="#fefce8" stroke="#d4af37" stroke-width="3"/>
        <text x="16" y="28" font-family="${FONT}" font-size="14" font-weight="800" fill="#a16207">0${idx + 1}</text>
        <g transform="translate(114, 114)">
          ${drawBauCuaIcon(item.value)}
        </g>
        <text x="114" y="212" text-anchor="middle" font-family="${FONT}" font-size="24" font-weight="900" letter-spacing="1" fill="#7c2d12">${esc(String(item.name || '').toUpperCase())}</text>
      </g>
    `;
  }).join('');

  const svg = `
  <svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs>
      <linearGradient id="bcbg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#6b161a"/>
        <stop offset="100%" stop-color="#450a0d"/>
      </linearGradient>
    </defs>
    <rect width="${W}" height="${H}" rx="20" fill="url(#bcbg)"/>
    <rect x="14" y="14" width="${W - 28}" height="${H - 28}" rx="15" fill="none" stroke="#eab308" stroke-width="2.2" opacity="0.85"/>
    <text x="${W / 2}" y="54" text-anchor="middle" font-family="${FONT}" font-size="30" font-weight="900" letter-spacing="2" fill="#fde68a">BẦU CUA GZW</text>
    <text x="${W / 2}" y="80" text-anchor="middle" font-family="${FONT}" font-size="13" font-weight="700" letter-spacing="1.4" fill="#fca5a5">BA VIÊN XÚC XẮC • KẾT QUẢ VỪA MỞ #${roundNumber}</text>
    ${cards}
    <rect x="44" y="354" width="${W - 88}" height="46" rx="10" fill="rgba(0,0,0,0.34)" stroke="rgba(250,204,21,0.45)" stroke-width="1.4"/>
    <text x="${W / 2}" y="383" text-anchor="middle" font-family="${FONT}" font-size="18" font-weight="900" letter-spacing="1.2" fill="#fef08a">KẾT QUẢ: ${esc(summaryLine)}</text>
  </svg>`;

  return renderSvgToPng(svg, W);
}

// ==================== 3. TÀI XỈU SÒNG LỚN GZW ====================

const DICE_PIPS = {
  1: [[0, 0]],
  2: [[-22, -22], [22, 22]],
  3: [[-22, -22], [0, 0], [22, 22]],
  4: [[-22, -22], [22, -22], [-22, 22], [22, 22]],
  5: [[-22, -22], [22, -22], [0, 0], [-22, 22], [22, 22]],
  6: [[-22, -22], [22, -22], [-22, 0], [22, 0], [-22, 22], [22, 22]]
};

function drawDieSvg(cx, cy, value) {
  const pips = DICE_PIPS[value] || DICE_PIPS[1];
  const color = value === 1 || value === 4 ? '#dc2626' : '#0f172a';
  const circles = pips.map(([dx, dy]) => `<circle cx="${cx + dx}" cy="${cy + dy}" r="7.2" fill="${color}"/>`).join('');
  return `
    <rect x="${cx - 42}" y="${cy - 42}" width="84" height="84" rx="16" fill="#fffbeb" stroke="#cbd5e1" stroke-width="3"/>
    ${circles}
  `;
}

function renderTaiXiuResultPng({ dice = [1, 1, 1], total = 3, sideLabel = 'XỈU', parityLabel = 'LẺ', roundNumber = 1 }) {
  const W = 820;
  const H = 380;
  const isTai = /tài/i.test(sideLabel);
  const isBao = /bão/i.test(sideLabel);
  const sideColor = isBao ? '#eab308' : (isTai ? '#dc2626' : '#2563eb');

  const svg = `
  <svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs>
      <linearGradient id="txbg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#0b3b2e"/>
        <stop offset="100%" stop-color="#06281f"/>
      </linearGradient>
    </defs>
    <rect width="${W}" height="${H}" rx="20" fill="url(#txbg)"/>
    <rect x="14" y="14" width="${W - 28}" height="${H - 28}" rx="15" fill="none" stroke="#d4af37" stroke-width="2.4" opacity="0.85"/>
    <text x="${W / 2}" y="56" text-anchor="middle" font-family="${FONT}" font-size="30" font-weight="900" letter-spacing="2" fill="#fde68a">TÀI XỈU GZW</text>
    <text x="${W / 2}" y="80" text-anchor="middle" font-family="${FONT}" font-size="13" font-weight="700" letter-spacing="1.4" fill="#a7f3d0">SÒNG LỚN • KẾT QUẢ VỪA MỞ #${roundNumber}</text>

    <ellipse cx="290" cy="205" rx="224" ry="86" fill="#fef3c7" stroke="#d97706" stroke-width="6"/>
    <ellipse cx="290" cy="205" rx="208" ry="74" fill="#fffbeb" stroke="rgba(217,119,6,0.35)" stroke-width="2"/>
    ${drawDieSvg(184, 205, dice[0])}
    ${drawDieSvg(290, 205, dice[1])}
    ${drawDieSvg(396, 205, dice[2])}
    <text x="290" y="324" text-anchor="middle" font-family="${FONT}" font-size="22" font-weight="800" fill="#fde68a">${dice[0]} + ${dice[1]} + ${dice[2]} = ${total}</text>

    <rect x="556" y="114" width="224" height="202" rx="16" fill="rgba(0,0,0,0.32)" stroke="rgba(212,175,55,0.55)" stroke-width="2"/>
    <text x="668" y="148" text-anchor="middle" font-family="${FONT}" font-size="14" font-weight="800" letter-spacing="1.4" fill="#cbd5e1">TỔNG ĐIỂM</text>
    <text x="668" y="218" text-anchor="middle" font-family="${FONT}" font-size="68" font-weight="900" fill="#ffffff">${total}</text>

    <rect x="574" y="242" width="90" height="40" rx="10" fill="${sideColor}"/>
    <text x="619" y="268" text-anchor="middle" font-family="${FONT}" font-size="17" font-weight="900" fill="#ffffff">${esc(String(sideLabel).toUpperCase())}</text>

    <rect x="672" y="242" width="90" height="40" rx="10" fill="#0f766e"/>
    <text x="717" y="268" text-anchor="middle" font-family="${FONT}" font-size="17" font-weight="900" fill="#ffffff">${esc(String(parityLabel).toUpperCase())}</text>

    <text x="668" y="305" text-anchor="middle" font-family="${FONT}" font-size="11" font-weight="700" fill="#94a3b8">HQMT • GZW TEAM</text>
  </svg>`;

  return renderSvgToPng(svg, W);
}

module.exports = {
  renderHorseRaceTrackPng,
  renderBauCuaResultPng,
  renderTaiXiuResultPng,
  renderSvgToPng
};
