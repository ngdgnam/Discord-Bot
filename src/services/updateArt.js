'use strict';

let Resvg = null;
try {
  ({ Resvg } = require('@resvg/resvg-js'));
} catch {
  Resvg = null;
}

const FONT = 'Segoe UI, DejaVu Sans, Liberation Sans, Arial, sans-serif';

const PALETTES = {
  major: {
    bg1: '#0d091f',
    bg2: '#231147',
    bg3: '#0b132b',
    accent: '#a855f7',
    accentSoft: '#e9d5ff',
    glow: '#7c3aed',
    badgeBg: '#3b0764',
    badgeBorder: '#c084fc',
    label: 'BẢN CẬP NHẬT LỚN'
  },
  feature: {
    bg1: '#071426',
    bg2: '#132a54',
    bg3: '#091f36',
    accent: '#38bdf8',
    accentSoft: '#bae6fd',
    glow: '#0284c7',
    badgeBg: '#0c2d48',
    badgeBorder: '#38bdf8',
    label: 'TÍNH NĂNG MỚI'
  },
  fix: {
    bg1: '#061a16',
    bg2: '#0b3b2e',
    bg3: '#0a1929',
    accent: '#34d399',
    accentSoft: '#a7f3d0',
    glow: '#10b981',
    badgeBg: '#063226',
    badgeBorder: '#34d399',
    label: 'BẢN VÁ & SỬA LỖI'
  },
  maintenance: {
    bg1: '#1a1207',
    bg2: '#3b240b',
    bg3: '#111827',
    accent: '#fbbf24',
    accentSoft: '#fde68a',
    glow: '#d97706',
    badgeBg: '#3b2106',
    badgeBorder: '#fbbf24',
    label: 'TỐI ƯU HỆ THỐNG'
  }
};

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function clip(str, max) {
  const s = String(str ?? '').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function wrapTitle(text, maxPerLine = 34, maxLines = 2) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return ['Cập nhật hệ thống GZW'];
  const lines = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxPerLine) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines - 1) break;
    }
  }
  const consumed = lines.join(' ').split(/\s+/).filter(Boolean).length;
  if (lines.length < maxLines) {
    const rest = words.slice(consumed).join(' ');
    if (rest) lines.push(clip(rest, maxPerLine + 2));
  }
  return lines.slice(0, maxLines);
}

/**
 * Render banner PNG 1080x320 sắc nét cho thông báo cập nhật GZW.
 * Trả về Buffer PNG hoặc null nếu thiếu @resvg/resvg-js.
 */
function renderUpdateBanner({
  version = 'v2.4.0',
  title = 'Cập nhật hệ thống mới',
  type = 'feature',
  date = '',
  addedCount = 0,
  improvedCount = 0,
  fixedCount = 0,
  brand = 'GZW COMMUNITY'
} = {}) {
  if (!Resvg) return null;

  const p = PALETTES[type] || PALETTES.feature;
  const W = 1080;
  const H = 320;
  const titleLines = wrapTitle(title, 34, 2);

  // Tạo lưới điểm trang trí tinh tế phía phải
  const dots = [];
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 7; col++) {
      const dx = 840 + col * 30;
      const dy = 52 + row * 28;
      const op = (0.08 + ((row + col) % 3) * 0.05).toFixed(2);
      dots.push(`<circle cx="${dx}" cy="${dy}" r="2.2" fill="${p.accentSoft}" opacity="${op}" />`);
    }
  }

  // Các chip thống kê thay đổi
  const chips = [];
  if (addedCount > 0) chips.push({ text: `+${addedCount} Mới`, bg: '#163529', stroke: '#34d399', fg: '#6ee7b7' });
  if (improvedCount > 0) chips.push({ text: `~${improvedCount} Tối ưu`, bg: '#172554', stroke: '#60a5fa', fg: '#93c5fd' });
  if (fixedCount > 0) chips.push({ text: `✓ ${fixedCount} Sửa lỗi`, bg: '#3b1f0b', stroke: '#fbbf24', fg: '#fde68a' });
  if (!chips.length) chips.push({ text: 'Ổn định hệ thống', bg: p.badgeBg, stroke: p.badgeBorder, fg: p.accentSoft });

  let chipX = 64;
  const chipSvg = chips.map((c) => {
    const cw = Math.max(114, c.text.length * 10 + 34);
    const out = `
      <rect x="${chipX}" y="242" width="${cw}" height="34" rx="17" fill="${c.bg}" stroke="${c.stroke}" stroke-opacity="0.7" stroke-width="1.4" />
      <text x="${chipX + cw / 2}" y="264" text-anchor="middle" fill="${c.fg}" font-size="15" font-weight="700" font-family="${FONT}">${esc(c.text)}</text>
    `;
    chipX += cw + 12;
    return out;
  }).join('');

  const versionText = clip(String(version || 'UPDATE').toUpperCase(), 16);
  const verWidth = Math.max(110, versionText.length * 12 + 34);
  const labelWidth = Math.max(170, p.label.length * 10 + 36);

  const titleSvg = titleLines.length === 1
    ? `<text x="64" y="176" fill="#f8fafc" font-size="40" font-weight="800" letter-spacing="-0.4" font-family="${FONT}">${esc(titleLines[0])}</text>`
    : `
      <text x="64" y="156" fill="#f8fafc" font-size="36" font-weight="800" letter-spacing="-0.3" font-family="${FONT}">${esc(titleLines[0])}</text>
      <text x="64" y="204" fill="#e2e8f0" font-size="36" font-weight="800" letter-spacing="-0.3" font-family="${FONT}">${esc(titleLines[1])}</text>
    `;

  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${p.bg1}" />
      <stop offset="52%" stop-color="${p.bg2}" />
      <stop offset="100%" stop-color="${p.bg3}" />
    </linearGradient>
    <radialGradient id="glow1" cx="84%" cy="22%" r="48%">
      <stop offset="0%" stop-color="${p.glow}" stop-opacity="0.45" />
      <stop offset="100%" stop-color="${p.glow}" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="glow2" cx="12%" cy="92%" r="42%">
      <stop offset="0%" stop-color="${p.accent}" stop-opacity="0.22" />
      <stop offset="100%" stop-color="${p.accent}" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="barGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="${p.accentSoft}" />
      <stop offset="100%" stop-color="${p.accent}" />
    </linearGradient>
  </defs>

  <!-- Base background -->
  <rect width="${W}" height="${H}" rx="22" fill="url(#bgGrad)" />
  <rect width="${W}" height="${H}" rx="22" fill="url(#glow1)" />
  <rect width="${W}" height="${H}" rx="22" fill="url(#glow2)" />

  <!-- Subtle outer frame -->
  <rect x="14" y="14" width="${W - 28}" height="${H - 28}" rx="16" fill="none" stroke="${p.accent}" stroke-opacity="0.28" stroke-width="1.5" />

  <!-- Left vertical accent bar -->
  <rect x="38" y="42" width="6" height="236" rx="3" fill="url(#barGrad)" />

  <!-- Decorative geometry right side -->
  ${dots.join('')}
  <circle cx="955" cy="215" r="96" fill="none" stroke="${p.accent}" stroke-opacity="0.16" stroke-width="2" />
  <circle cx="955" cy="215" r="64" fill="none" stroke="${p.accentSoft}" stroke-opacity="0.14" stroke-width="1.5" stroke-dasharray="6 6" />
  <circle cx="955" cy="215" r="26" fill="${p.accent}" fill-opacity="0.14" />
  <text x="955" y="222" text-anchor="middle" fill="${p.accentSoft}" font-size="22" font-weight="900" letter-spacing="2" font-family="${FONT}">GZW</text>

  <!-- Top badges: Brand + Type + Version -->
  <rect x="64" y="46" width="${labelWidth}" height="32" rx="16" fill="${p.badgeBg}" stroke="${p.badgeBorder}" stroke-width="1.4" />
  <text x="${64 + labelWidth / 2}" y="67" text-anchor="middle" fill="${p.accentSoft}" font-size="13" font-weight="800" letter-spacing="1.2" font-family="${FONT}">${esc(p.label)}</text>

  <rect x="${64 + labelWidth + 12}" y="46" width="${verWidth}" height="32" rx="16" fill="#0f172a" stroke="${p.accent}" stroke-opacity="0.7" stroke-width="1.4" />
  <text x="${64 + labelWidth + 12 + verWidth / 2}" y="67" text-anchor="middle" fill="#ffffff" font-size="14" font-weight="800" letter-spacing="0.8" font-family="${FONT}">${esc(versionText)}</text>

  <!-- Main release title -->
  ${titleSvg}

  <!-- Divider line -->
  <line x1="64" y1="224" x2="770" y2="224" stroke="${p.accentSoft}" stroke-opacity="0.18" stroke-width="1" />

  <!-- Bottom stat chips -->
  ${chipSvg}

  <!-- Footer brand & date -->
  <text x="1032" y="274" text-anchor="end" fill="#94a3b8" font-size="14" font-weight="700" letter-spacing="1.1" font-family="${FONT}">${esc(clip(brand, 26))}${date ? `  •  ${esc(clip(date, 18))}` : ''}</text>
</svg>`.trim();

  try {
    const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: W } });
    return resvg.render().asPng();
  } catch {
    return null;
  }
}

module.exports = {
  PALETTES,
  renderUpdateBanner
};
