'use strict';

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

function clip(str, max) {
  const s = String(str ?? '').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function suitEmblem(suit, cx, cy, color) {
  switch (suit) {
    case 'wands':
      return `
        <line x1="${cx}" y1="${cy + 38}" x2="${cx}" y2="${cy - 34}" stroke="${color}" stroke-width="6" stroke-linecap="round" />
        <path d="M${cx} ${cy - 44} Q${cx + 16} ${cy - 22} ${cx} ${cy - 10} Q${cx - 16} ${cy - 22} ${cx} ${cy - 44} Z" fill="#fef08a" stroke="${color}" stroke-width="2" />
        <circle cx="${cx - 16}" cy="${cy - 8}" r="4" fill="#fb923c" />
        <circle cx="${cx + 16}" cy="${cy + 10}" r="4" fill="#fb923c" />
      `;
    case 'cups':
      return `
        <path d="M${cx - 28} ${cy - 28} L${cx + 28} ${cy - 28} Q${cx + 24} ${cy + 8} ${cx} ${cy + 14} Q${cx - 24} ${cy + 8} ${cx - 28} ${cy - 28} Z" fill="${color}" fill-opacity="0.28" stroke="${color}" stroke-width="3" />
        <line x1="${cx}" y1="${cy + 14}" x2="${cx}" y2="${cy + 34}" stroke="${color}" stroke-width="4" />
        <rect x="${cx - 18}" y="${cy + 32}" width="36" height="7" rx="3.5" fill="${color}" />
        <circle cx="${cx}" cy="${cy - 10}" r="7" fill="#bae6fd" opacity="0.85" />
      `;
    case 'swords':
      return `
        <polygon points="${cx},${cy - 44} ${cx + 8},${cy + 12} ${cx},${cy + 18} ${cx - 8},${cy + 12}" fill="#e2e8f0" stroke="${color}" stroke-width="2" />
        <rect x="${cx - 22}" y="${cy + 12}" width="44" height="6" rx="3" fill="#fbbf24" />
        <rect x="${cx - 4}" y="${cy + 18}" width="8" height="18" rx="2" fill="#94a3b8" />
        <circle cx="${cx}" cy="${cy + 38}" r="5" fill="#fbbf24" />
      `;
    case 'pentacles':
      return `
        <circle cx="${cx}" cy="${cy}" r="36" fill="${color}" fill-opacity="0.18" stroke="${color}" stroke-width="3.5" />
        <polygon points="${cx},${cy - 28} ${cx + 8},${cy - 8} ${cx + 28},${cy - 8} ${cx + 12},${cy + 6} ${cx + 18},${cy + 26} ${cx},${cy + 14} ${cx - 18},${cy + 26} ${cx - 12},${cy + 6} ${cx - 28},${cy - 8} ${cx - 8},${cy - 8}" fill="none" stroke="#fef08a" stroke-width="2.5" />
      `;
    default:
      return `
        <circle cx="${cx}" cy="${cy}" r="38" fill="${color}" fill-opacity="0.16" stroke="#fde047" stroke-width="2.5" />
        <circle cx="${cx}" cy="${cy}" r="24" fill="none" stroke="${color}" stroke-width="2" stroke-dasharray="4 4" />
        <polygon points="${cx},${cy - 30} ${cx + 7},${cy - 7} ${cx + 30},${cy} ${cx + 7},${cy + 7} ${cx},${cy + 30} ${cx - 7},${cy + 7} ${cx - 30},${cy} ${cx - 7},${cy - 7}" fill="#fef08a" opacity="0.92" />
        <circle cx="${cx}" cy="${cy}" r="6" fill="#7c3aed" />
      `;
  }
}

function drawCardAt({ card, reversed = false, positionLabel = '' }, x, y, cw, ch) {
  const accent = card.suitColor || '#a855f7';
  const cx = x + cw / 2;
  const cy = y + ch / 2 - 8;
  const emblem = suitEmblem(card.suit, cx, cy, accent);
  const innerGroup = reversed
    ? `<g transform="rotate(180 ${cx} ${cy})">${emblem}</g>`
    : emblem;

  const badgeFill = reversed ? '#7f1d1d' : '#1e1b4b';
  const badgeStroke = reversed ? '#f87171' : '#fde047';
  const badgeText = reversed ? 'NGƯỢC (REV)' : 'XUÔI (UP)';

  return `
    ${positionLabel ? `<text x="${cx}" y="${y - 12}" text-anchor="middle" fill="#fde68a" font-size="13" font-weight="800" letter-spacing="0.8" font-family="${FONT}">${esc(clip(positionLabel.toUpperCase(), 22))}</text>` : ''}
    <rect x="${x}" y="${y}" width="${cw}" height="${ch}" rx="16" fill="#0b081a" stroke="#eab308" stroke-width="2.5" />
    <rect x="${x + 8}" y="${y + 8}" width="${cw - 16}" height="${ch - 16}" rx="11" fill="#130c2e" stroke="${accent}" stroke-opacity="0.65" stroke-width="1.2" />

    <!-- Numeral Top -->
    <text x="${cx}" y="${y + 34}" text-anchor="middle" fill="#fef08a" font-size="18" font-weight="900" font-family="${FONT}">${esc(card.numeral)}</text>
    <line x1="${x + 28}" y1="${y + 44}" x2="${x + cw - 28}" y2="${y + 44}" stroke="#eab308" stroke-opacity="0.45" stroke-width="1" />

    <!-- Center Emblem (flips 180deg if reversed) -->
    ${innerGroup}

    <!-- Orientation Badge -->
    <rect x="${cx - 48}" y="${y + ch - 76}" width="96" height="22" rx="11" fill="${badgeFill}" stroke="${badgeStroke}" stroke-width="1" />
    <text x="${cx}" y="${y + ch - 61}" text-anchor="middle" fill="#ffffff" font-size="10.5" font-weight="800" font-family="${FONT}">${badgeText}</text>

    <!-- Card Titles -->
    <text x="${cx}" y="${y + ch - 34}" text-anchor="middle" fill="#ffffff" font-size="14" font-weight="800" font-family="${FONT}">${esc(clip(card.vi, 18))}</text>
    <text x="${cx}" y="${y + ch - 16}" text-anchor="middle" fill="#cbd5e1" font-size="11" font-weight="600" font-family="${FONT}">${esc(clip(card.en, 22))}</text>
  `;
}

function renderTarotSpread({ title, subtitle = '', draws = [] }) {
  if (!Resvg || !draws.length) return null;
  const count = draws.length;
  const W = count >= 5 ? 1060 : count >= 3 ? 960 : 720;
  const H = 440;
  const cw = count >= 5 ? 182 : count >= 3 ? 236 : 220;
  const ch = 290;
  const gap = count >= 5 ? 18 : count >= 3 ? 36 : 0;
  const totalW = count * cw + (count - 1) * gap;
  const startX = Math.round((W - totalW) / 2);
  const cardY = 114;

  const stars = [
    [54, 48, 2], [130, 82, 1.5], [220, 42, 1.8], [390, 32, 2.2], [580, 46, 1.6],
    [W - 70, 54, 2.2], [W - 140, 86, 1.5], [70, H - 36, 1.6], [W - 90, H - 32, 1.8]
  ].map(([sx, sy, r]) => `<circle cx="${sx}" cy="${sy}" r="${r}" fill="#fef08a" opacity="0.7" />`).join('');

  const cardsSvg = draws.map((d, i) => drawCardAt(d, startX + i * (cw + gap), cardY, cw, ch)).join('\n');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs>
      <linearGradient id="tBg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#050410" />
        <stop offset="50%" stop-color="#14092d" />
        <stop offset="100%" stop-color="#1f0a33" />
      </linearGradient>
      <radialGradient id="tGlow" cx="50%" cy="55%" r="55%">
        <stop offset="0%" stop-color="#7c3aed" stop-opacity="0.32" />
        <stop offset="100%" stop-color="#050410" stop-opacity="0" />
      </radialGradient>
    </defs>
    <rect width="${W}" height="${H}" rx="22" fill="url(#tBg)" />
    <rect width="${W}" height="${H}" rx="22" fill="url(#tGlow)" />
    ${stars}
    <rect x="18" y="18" width="${W - 36}" height="${H - 36}" rx="18" fill="none" stroke="#eab308" stroke-opacity="0.45" stroke-width="1.5" />

    <text x="${W / 2}" y="54" text-anchor="middle" fill="#fef08a" font-size="24" font-weight="900" letter-spacing="1.4" font-family="${FONT}">${esc(clip(title || 'GZW TAROT READING', 48))}</text>
    ${subtitle ? `<text x="${W / 2}" y="78" text-anchor="middle" fill="#cbd5e1" font-size="13.5" font-weight="600" font-family="${FONT}">${esc(clip(subtitle, 74))}</text>` : ''}

    ${cardsSvg}
  </svg>`;

  try {
    const resvg = new Resvg(svg, {
      fitTo: { mode: 'width', value: W },
      font: { loadSystemFonts: true }
    });
    return resvg.render().asPng();
  } catch {
    return null;
  }
}

module.exports = { renderTarotSpread };
