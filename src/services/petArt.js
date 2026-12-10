'use strict';

let Resvg = null;
try {
  ({ Resvg } = require('@resvg/resvg-js'));
} catch {
  Resvg = null;
}

const FONT = 'Segoe UI, DejaVu Sans, Liberation Sans, Arial, sans-serif';
const { getSpecies, getRarity, getElement } = require('./petData');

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

function statBar(label, value, y, barColor) {
  const v = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
  const barW = 325;
  const fillW = Math.round((v / 100) * barW);
  return `
    <text x="330" y="${y}" fill="#cbd5e1" font-size="13.5" font-weight="700" font-family="${FONT}">${esc(label)}</text>
    <rect x="445" y="${y - 12}" width="${barW}" height="14" rx="7" fill="#1e293b" />
    <rect x="445" y="${y - 12}" width="${v > 0 ? Math.max(8, fillW) : 0}" height="14" rx="7" fill="${barColor}" />
    <text x="850" y="${y}" text-anchor="end" fill="#f8fafc" font-size="13.5" font-weight="800" font-family="${FONT}">${v}/100</text>
  `;
}

function renderPetCard({ pet, ownerName }) {
  if (!Resvg || !pet) return null;
  const sp = getSpecies(pet.species);
  const rar = getRarity(pet.rarity || sp.rarity);
  const el = getElement(sp.element);
  const stageIdx = Math.max(0, Math.min(2, (pet.stage || 1) - 1));
  const stageName = sp.stages[stageIdx] || sp.name;
  const needXp = (pet.level || 1) * 100;
  const xpPct = Math.min(100, Math.round(((pet.xp || 0) / Math.max(1, needXp)) * 100));
  const shiny = Boolean(pet.shiny);

  const W = 900;
  const H = 390;
  const accent = shiny ? '#fde047' : rar.hex;
  const initial = esc((sp.name[0] || 'P').toUpperCase());

  const sparkles = shiny
    ? `
      <circle cx="96" cy="96" r="4" fill="#fef08a" />
      <circle cx="242" cy="84" r="3" fill="#fde047" />
      <circle cx="252" cy="242" r="4.5" fill="#fef08a" />
      <circle cx="84" cy="252" r="3" fill="#facc15" />
    `
    : '';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs>
      <linearGradient id="pBg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#070816" />
        <stop offset="55%" stop-color="#13102b" />
        <stop offset="100%" stop-color="#1e1136" />
      </linearGradient>
      <radialGradient id="pAura" cx="19%" cy="48%" r="36%">
        <stop offset="0%" stop-color="${accent}" stop-opacity="0.34" />
        <stop offset="100%" stop-color="#070816" stop-opacity="0" />
      </radialGradient>
    </defs>
    <rect width="${W}" height="${H}" rx="22" fill="url(#pBg)" />
    <rect width="${W}" height="${H}" rx="22" fill="url(#pAura)" />
    <rect x="20" y="20" width="860" height="350" rx="18" fill="#090a18" fill-opacity="0.68" stroke="${accent}" stroke-opacity="0.72" stroke-width="2.5" />

    <!-- Pet Emblem Medallion -->
    <circle cx="168" cy="166" r="88" fill="#11132b" stroke="${accent}" stroke-width="4" />
    <circle cx="168" cy="166" r="74" fill="none" stroke="${accent}" stroke-opacity="0.4" stroke-width="1.5" stroke-dasharray="6 5" />
    <!-- Cute Paw / Crest Vector -->
    <circle cx="168" cy="176" r="28" fill="${accent}" fill-opacity="0.9" />
    <circle cx="136" cy="138" r="13" fill="${accent}" fill-opacity="0.9" />
    <circle cx="158" cy="122" r="13" fill="${accent}" fill-opacity="0.9" />
    <circle cx="182" cy="122" r="13" fill="${accent}" fill-opacity="0.9" />
    <circle cx="202" cy="138" r="13" fill="${accent}" fill-opacity="0.9" />
    <text x="168" y="185" text-anchor="middle" fill="#0b0a16" font-size="24" font-weight="900" font-family="${FONT}">${initial}</text>
    ${sparkles}

    <!-- Stage & Rarity Badges Under Medallion -->
    <rect x="64" y="274" width="208" height="30" rx="15" fill="#1e1b4b" stroke="${accent}" stroke-width="1.2" />
    <text x="168" y="294" text-anchor="middle" fill="#f8fafc" font-size="13" font-weight="800" font-family="${FONT}">${esc(rar.label.toUpperCase())}${shiny ? ' • SHINY' : ''} • BẬC ${pet.stage || 1}</text>
    <text x="168" y="330" text-anchor="middle" fill="#94a3b8" font-size="12.5" font-weight="700" font-family="${FONT}">Chủ nhân: ${esc(clip(ownerName || 'Trainer', 20))}</text>

    <!-- Header -->
    <text x="330" y="74" fill="#ffffff" font-size="34" font-weight="900" font-family="${FONT}">${esc(clip(pet.name, 22))}</text>
    <text x="330" y="102" fill="#cbd5e1" font-size="15" font-weight="600" font-family="${FONT}">${esc(stageName)}  •  Hệ ${esc(el.name)}  •  LV.${pet.level || 1} (${pet.xp || 0}/${needXp} XP • ${xpPct}%)</text>

    <!-- 5 Tamagotchi Stat Bars -->
    ${statBar('Độ No', pet.hunger, 144, '#f97316')}
    ${statBar('Hạnh Phúc', pet.happiness, 178, '#ec4899')}
    ${statBar('Năng Lượng', pet.energy, 212, '#eab308')}
    ${statBar('Vệ Sinh', pet.hygiene, 246, '#38bdf8')}
    ${statBar('Sức Khoẻ', pet.health, 280, '#22c55e')}

    <!-- Bottom RPG Combat Chips -->
    <rect x="330" y="304" width="108" height="40" rx="10" fill="#1f1024" stroke="#ef4444" stroke-opacity="0.7" stroke-width="1.2" />
    <text x="384" y="329" text-anchor="middle" fill="#fecaca" font-size="14" font-weight="800" font-family="${FONT}">ATK ${pet.atk || 12}</text>

    <rect x="448" y="304" width="108" height="40" rx="10" fill="#0f1e36" stroke="#3b82f6" stroke-opacity="0.7" stroke-width="1.2" />
    <text x="502" y="329" text-anchor="middle" fill="#bfdbfe" font-size="14" font-weight="800" font-family="${FONT}">DEF ${pet.def || 10}</text>

    <rect x="566" y="304" width="108" height="40" rx="10" fill="#1c1917" stroke="#eab308" stroke-opacity="0.7" stroke-width="1.2" />
    <text x="620" y="329" text-anchor="middle" fill="#fef08a" font-size="14" font-weight="800" font-family="${FONT}">SPD ${pet.spd || 10}</text>

    <rect x="684" y="304" width="166" height="40" rx="10" fill="#17102a" stroke="#a855f7" stroke-opacity="0.7" stroke-width="1.2" />
    <text x="767" y="329" text-anchor="middle" fill="#e9d5ff" font-size="13.5" font-weight="800" font-family="${FONT}">BOND ${pet.bond || 0} • ${pet.wins || 0}W/${pet.losses || 0}L</text>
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

module.exports = { renderPetCard };
