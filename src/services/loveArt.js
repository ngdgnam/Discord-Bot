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

function wrapLines(text, maxChars = 54, maxLines = 2) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (next.length <= maxChars) {
      cur = next;
    } else {
      if (cur) lines.push(cur);
      cur = w;
      if (lines.length >= maxLines - 1) break;
    }
  }
  const used = lines.join(' ').split(/\s+/).filter(Boolean).length;
  if (lines.length < maxLines) {
    const rest = words.slice(used).join(' ');
    if (rest) lines.push(clip(rest, maxChars + 2));
  }
  return lines.slice(0, maxLines);
}

async function fetchImageDataUri(url, timeoutMs = 4500) {
  if (!url || typeof fetch !== 'function') return null;
  try {
    const cleanUrl = String(url).replace(/\.webp(\?|$)/i, '.png$1');
    const res = await fetch(cleanUrl, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > 4 * 1024 * 1024) return null;
    const rawType = String(res.headers.get('content-type') || 'image/png').split(';')[0].trim().toLowerCase();
    const mime = ['image/png', 'image/jpeg', 'image/jpg', 'image/gif'].includes(rawType) ? rawType : 'image/png';
    return `data:${mime};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

function heartPathAt(cx, cy, size) {
  const s = size / 24;
  return `M ${cx} ${cy + 10 * s} `
    + `C ${cx - 14 * s} ${cy + 1 * s}, ${cx - 16 * s} ${cy - 11 * s}, ${cx - 7 * s} ${cy - 12 * s} `
    + `C ${cx - 2 * s} ${cy - 12.5 * s}, ${cx} ${cy - 8 * s}, ${cx} ${cy - 6.5 * s} `
    + `C ${cx} ${cy - 8 * s}, ${cx + 2 * s} ${cy - 12.5 * s}, ${cx + 7 * s} ${cy - 12 * s} `
    + `C ${cx + 16 * s} ${cy - 11 * s}, ${cx + 14 * s} ${cy + 1 * s}, ${cx} ${cy + 10 * s} Z`;
}

function sparkleAt(cx, cy, r, fill = '#38bdf8', opacity = 0.85) {
  const inner = r * 0.24;
  return `<polygon points="${cx},${cy - r} ${cx + inner},${cy - inner} ${cx + r},${cy} ${cx + inner},${cy + inner} ${cx},${cy + r} ${cx - inner},${cy + inner} ${cx - r},${cy} ${cx - inner},${cy - inner}" fill="${fill}" opacity="${opacity}" />`;
}

function renderAvatarCircle({ cx, cy, r, dataUri, name, clipId, bg = '#160d2e', textColor = '#f472b6' }) {
  const initial = esc((String(name || '?').trim()[0] || '?').toUpperCase());
  if (dataUri) {
    return `<image href="${dataUri}" x="${cx - r}" y="${cy - r}" width="${r * 2}" height="${r * 2}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${clipId})" />`;
  }
  return `
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="${bg}" />
    <text x="${cx}" y="${cy + r * 0.28}" text-anchor="middle" fill="${textColor}" font-size="${Math.round(r * 0.78)}" font-weight="800" font-family="${FONT}">${initial}</text>
  `;
}

function renderCornerBrackets(W, H, pad = 18, len = 24) {
  return `
    <path d="M ${pad} ${pad + len} L ${pad} ${pad} L ${pad + len} ${pad}" fill="none" stroke="#38bdf8" stroke-width="2.5" stroke-linecap="round" />
    <path d="M ${W - pad - len} ${pad} L ${W - pad} ${pad} L ${W - pad} ${pad + len}" fill="none" stroke="#ec4899" stroke-width="2.5" stroke-linecap="round" />
    <path d="M ${pad} ${H - pad - len} L ${pad} ${H - pad} L ${pad + len} ${H - pad}" fill="none" stroke="#a855f7" stroke-width="2.5" stroke-linecap="round" />
    <path d="M ${W - pad - len} ${H - pad} L ${W - pad} ${H - pad} L ${W - pad} ${H - pad - len}" fill="none" stroke="#38bdf8" stroke-width="2.5" stroke-linecap="round" />
  `;
}

function renderStarfield(stars) {
  return stars
    .map(([x, y, r, fill, op]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" opacity="${op}" />`)
    .join('');
}

/**
 * Banner 1: Thẻ đo độ hợp nhau ĐỘC QUYỀN GZW — Chủ đề Đen Obsidian + Tím + Xanh Neon + Hồng Neon.
 */
async function renderLoveCheckBanner({
  user1Name = 'User 1',
  user2Name = 'User 2',
  user1Avatar = null,
  user2Avatar = null,
  percent = 79,
  mind = 75,
  heart = 82,
  destiny = 80,
  badge = 'COSMIC SYNC',
  headline = 'Tín hiệu đồng bộ độc quyền GZW',
  brand = 'GZW • SOUL SYNC'
} = {}) {
  if (!Resvg) return null;

  const [av1, av2] = await Promise.all([
    fetchImageDataUri(user1Avatar),
    fetchImageDataUri(user2Avatar)
  ]);

  const W = 960;
  const H = 490;
  const pct = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
  const sMind = Math.max(0, Math.min(100, Math.round(Number(mind) || pct)));
  const sHeart = Math.max(0, Math.min(100, Math.round(Number(heart) || pct)));
  const sDestiny = Math.max(0, Math.min(100, Math.round(Number(destiny) || pct)));

  // Circular Neon Progress Ring geometry
  const ringR = 82;
  const circ = 2 * Math.PI * ringR;
  const filledArc = Math.max(pct > 0 ? 6 : 0, (pct / 100) * circ);

  // Subtle cyber starfield
  const stars = [
    [68, 92, 1.6, '#38bdf8', 0.7], [124, 134, 1.2, '#f8fafc', 0.55], [90, 294, 1.5, '#a855f7', 0.7],
    [340, 102, 1.4, '#38bdf8', 0.6], [380, 316, 1.3, '#ec4899', 0.6], [585, 106, 1.4, '#f472b6', 0.65],
    [624, 314, 1.5, '#38bdf8', 0.6], [858, 96, 1.6, '#ec4899', 0.75], [892, 286, 1.4, '#a855f7', 0.7],
    [826, 142, 1.2, '#f8fafc', 0.5], [156, 76, 1.1, '#c084fc', 0.6], [798, 78, 1.2, '#38bdf8', 0.6]
  ];

  // 3 Telemetry Progress Bars
  const metricBar = ({ x, label, value, gradId, accent }) => {
    const barW = 246;
    const fillW = Math.max(8, Math.round((value / 100) * barW));
    return `
      <text x="${x}" y="394" fill="#cbd5e1" font-size="12.5" font-weight="800" letter-spacing="1.2" font-family="${FONT}">${label}</text>
      <text x="${x + barW}" y="394" text-anchor="end" fill="${accent}" font-size="14" font-weight="900" font-family="${FONT}">${value}%</text>
      <rect x="${x}" y="404" width="${barW}" height="10" rx="5" fill="#17112c" stroke="#2e2252" stroke-width="1" />
      <rect x="${x}" y="404" width="${fillW}" height="10" rx="5" fill="url(#${gradId})" />
    `;
  };

  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="obsBg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#05040b" />
      <stop offset="48%" stop-color="#0e0820" />
      <stop offset="100%" stop-color="#061224" />
    </linearGradient>
    <radialGradient id="nebCyan" cx="18%" cy="28%" r="42%">
      <stop offset="0%" stop-color="#0ea5e9" stop-opacity="0.28" />
      <stop offset="100%" stop-color="#0ea5e9" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="nebPurple" cx="50%" cy="46%" r="44%">
      <stop offset="0%" stop-color="#7c3aed" stop-opacity="0.32" />
      <stop offset="100%" stop-color="#7c3aed" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="nebPink" cx="84%" cy="72%" r="42%">
      <stop offset="0%" stop-color="#ec4899" stop-opacity="0.28" />
      <stop offset="100%" stop-color="#ec4899" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="gzwBorder" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#38bdf8" />
      <stop offset="50%" stop-color="#a855f7" />
      <stop offset="100%" stop-color="#ec4899" />
    </linearGradient>
    <linearGradient id="ringLeft" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#22d3ee" />
      <stop offset="55%" stop-color="#38bdf8" />
      <stop offset="100%" stop-color="#8b5cf6" />
    </linearGradient>
    <linearGradient id="ringRight" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ec4899" />
      <stop offset="55%" stop-color="#f472b6" />
      <stop offset="100%" stop-color="#8b5cf6" />
    </linearGradient>
    <linearGradient id="arcGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#38bdf8" />
      <stop offset="50%" stop-color="#a855f7" />
      <stop offset="100%" stop-color="#ec4899" />
    </linearGradient>
    <linearGradient id="barCyan" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#0284c7" />
      <stop offset="100%" stop-color="#38bdf8" />
    </linearGradient>
    <linearGradient id="barPink" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#be185d" />
      <stop offset="100%" stop-color="#f472b6" />
    </linearGradient>
    <linearGradient id="barPurple" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#6d28d9" />
      <stop offset="100%" stop-color="#c084fc" />
    </linearGradient>
    <clipPath id="av1Clip"><circle cx="204" cy="206" r="72" /></clipPath>
    <clipPath id="av2Clip"><circle cx="756" cy="206" r="72" /></clipPath>
  </defs>

  <!-- Obsidian Cosmic Base -->
  <rect width="${W}" height="${H}" rx="28" fill="url(#obsBg)" />
  <rect width="${W}" height="${H}" rx="28" fill="url(#nebCyan)" />
  <rect width="${W}" height="${H}" rx="28" fill="url(#nebPurple)" />
  <rect width="${W}" height="${H}" rx="28" fill="url(#nebPink)" />

  <!-- Subtle futuristic diagonal grid -->
  <g opacity="0.08" stroke="#a855f7" stroke-width="1">
    <line x1="0" y1="120" x2="${W}" y2="120" />
    <line x1="0" y1="206" x2="${W}" y2="206" />
    <line x1="0" y1="292" x2="${W}" y2="292" />
    <line x1="204" y1="74" x2="204" y2="352" />
    <line x1="480" y1="74" x2="480" y2="352" />
    <line x1="756" y1="74" x2="756" y2="352" />
  </g>

  ${renderStarfield(stars)}
  ${sparkleAt(344, 134, 9, '#38bdf8', 0.85)}
  ${sparkleAt(616, 136, 9, '#f472b6', 0.85)}
  ${sparkleAt(480, 96, 8, '#c084fc', 0.9)}
  ${sparkleAt(96, 174, 7, '#22d3ee', 0.75)}
  ${sparkleAt(864, 178, 7, '#ec4899', 0.75)}

  <!-- Outer Neon Border + Corner HUD Brackets -->
  <rect x="6" y="6" width="${W - 12}" height="${H - 12}" rx="24" fill="none" stroke="url(#gzwBorder)" stroke-width="2" opacity="0.78" />
  ${renderCornerBrackets(W, H, 18, 22)}

  <!-- Top HUD Bar -->
  <rect x="44" y="24" width="234" height="36" rx="18" fill="#0d091f" fill-opacity="0.9" stroke="url(#ringLeft)" stroke-width="1.6" />
  <circle cx="64" cy="42" r="5" fill="#38bdf8" />
  <text x="78" y="47" fill="#f8fafc" font-size="14" font-weight="900" letter-spacing="1.4" font-family="${FONT}">${esc(clip(brand, 20))}</text>

  <line x1="294" y1="42" x2="668" y2="42" stroke="url(#gzwBorder)" stroke-width="1.2" opacity="0.45" />
  <circle cx="480" cy="42" r="4" fill="#c084fc" />

  <rect x="684" y="24" width="232" height="36" rx="18" fill="#0d091f" fill-opacity="0.9" stroke="url(#ringRight)" stroke-width="1.6" />
  <text x="800" y="47" text-anchor="middle" fill="#f472b6" font-size="13.5" font-weight="900" letter-spacing="1.5" font-family="${FONT}">${esc(clip(badge, 18))}</text>

  <!-- Dual Energy Waves connecting both users through the central Sync Core -->
  <path d="M 284 206 C 340 156, 368 256, 398 206" fill="none" stroke="url(#ringLeft)" stroke-width="2.6" opacity="0.88" />
  <path d="M 284 206 C 340 248, 368 164, 398 206" fill="none" stroke="#a855f7" stroke-width="1.5" stroke-dasharray="5 5" opacity="0.65" />
  <path d="M 562 206 C 592 156, 620 256, 676 206" fill="none" stroke="url(#ringRight)" stroke-width="2.6" opacity="0.88" />
  <path d="M 562 206 C 592 248, 620 164, 676 206" fill="none" stroke="#a855f7" stroke-width="1.5" stroke-dasharray="5 5" opacity="0.65" />

  <!-- Left User Orbital Pod (Cyan -> Purple) -->
  <circle cx="204" cy="206" r="95" fill="#38bdf8" opacity="0.08" />
  <circle cx="204" cy="206" r="90" fill="none" stroke="#38bdf8" stroke-width="1.3" stroke-dasharray="7 7" opacity="0.58" />
  <circle cx="204" cy="206" r="80" fill="#090615" stroke="url(#ringLeft)" stroke-width="4.5" />
  ${renderAvatarCircle({ cx: 204, cy: 206, r: 72, dataUri: av1, name: user1Name, clipId: 'av1Clip', bg: '#0c1930', textColor: '#38bdf8' })}
  <rect x="94" y="302" width="220" height="38" rx="19" fill="#0c081c" fill-opacity="0.92" stroke="#38bdf8" stroke-opacity="0.65" stroke-width="1.5" />
  <rect x="108" y="313" width="4" height="16" rx="2" fill="#38bdf8" />
  <text x="208" y="326" text-anchor="middle" fill="#f8fafc" font-size="15.5" font-weight="800" font-family="${FONT}">${esc(clip(user1Name, 17))}</text>

  <!-- Right User Orbital Pod (Pink -> Purple) -->
  <circle cx="756" cy="206" r="95" fill="#ec4899" opacity="0.08" />
  <circle cx="756" cy="206" r="90" fill="none" stroke="#ec4899" stroke-width="1.3" stroke-dasharray="7 7" opacity="0.58" />
  <circle cx="756" cy="206" r="80" fill="#090615" stroke="url(#ringRight)" stroke-width="4.5" />
  ${renderAvatarCircle({ cx: 756, cy: 206, r: 72, dataUri: av2, name: user2Name, clipId: 'av2Clip', bg: '#260b24', textColor: '#f472b6' })}
  <rect x="646" y="302" width="220" height="38" rx="19" fill="#0c081c" fill-opacity="0.92" stroke="#ec4899" stroke-opacity="0.65" stroke-width="1.5" />
  <rect x="660" y="313" width="4" height="16" rx="2" fill="#ec4899" />
  <text x="760" y="326" text-anchor="middle" fill="#f8fafc" font-size="15.5" font-weight="800" font-family="${FONT}">${esc(clip(user2Name, 17))}</text>

  <!-- Center Cosmic Sync Core (Circular Neon Arc Gauge) -->
  <circle cx="480" cy="206" r="102" fill="#7c3aed" opacity="0.14" />
  <circle cx="480" cy="206" r="94" fill="#080514" stroke="#2b1e54" stroke-width="2" />
  <circle cx="480" cy="206" r="${ringR}" fill="none" stroke="#181233" stroke-width="11" />
  <circle cx="480" cy="206" r="${ringR}" fill="none" stroke="url(#arcGrad)" stroke-width="11"
          stroke-linecap="round" stroke-dasharray="${filledArc.toFixed(1)} ${circ.toFixed(1)}"
          transform="rotate(-90 480 206)" />
  <circle cx="480" cy="206" r="66" fill="none" stroke="#a855f7" stroke-opacity="0.35" stroke-width="1.2" stroke-dasharray="4 5" />

  <!-- Small Neon Heart + Crisp Percentage -->
  <path d="${heartPathAt(480, 168, 22)}" fill="url(#arcGrad)" />
  <text x="480" y="224" text-anchor="middle" fill="#f8fafc" font-size="44" font-weight="900" font-family="${FONT}">${pct}%</text>
  <text x="480" y="248" text-anchor="middle" fill="#c084fc" font-size="11" font-weight="800" letter-spacing="2" font-family="${FONT}">COMPATIBILITY</text>

  <!-- Bottom Telemetry HUD Card -->
  <rect x="44" y="362" width="872" height="104" rx="20" fill="#0b071b" fill-opacity="0.88" stroke="url(#gzwBorder)" stroke-opacity="0.48" stroke-width="1.5" />
  ${metricBar({ x: 74, label: 'TÂM Ý', value: sMind, gradId: 'barCyan', accent: '#38bdf8' })}
  ${metricBar({ x: 357, label: 'CẢM XÚC', value: sHeart, gradId: 'barPink', accent: '#f472b6' })}
  ${metricBar({ x: 640, label: 'DUYÊN PHẬN', value: sDestiny, gradId: 'barPurple', accent: '#c084fc' })}

  <!-- Verdict Line inside HUD -->
  <line x1="74" y1="428" x2="886" y2="428" stroke="#31245a" stroke-width="1" />
  <text x="74" y="451" fill="#e2e8f0" font-size="13.5" font-weight="700" font-family="${FONT}">✦  ${esc(clip(headline, 54))}</text>
  <text x="886" y="451" text-anchor="end" fill="#94a3b8" font-size="11.5" font-weight="800" letter-spacing="1.2" font-family="${FONT}">GZW EXCLUSIVE • FIXED SCORE</text>
</svg>`.trim();

  try {
    const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: W } });
    return resvg.render().asPng();
  } catch {
    return null;
  }
}

/**
 * Banner 2: Thẻ Kết Đôi ĐỘC QUYỀN "GZW SANCTUARY" — Chủ đề Đen + Tím + Xanh Neon + Hồng Neon (3 tab).
 */
async function renderMarriageCard({
  activeTab = 'home', // 'home' | 'gallery' | 'notes'
  botName = 'GZW',
  botAvatar = null,
  partnerA = { displayName: 'Partner A', username: 'user_a', avatar: null },
  partnerB = { displayName: 'Partner B', username: 'user_b', avatar: null },
  marriedDateText = '09/12/2026',
  marriedDays = 0,
  intimacy = 0,
  compatPercent = 88,
  rankLabel = 'Mới Kết Đôi',
  bio = '',
  galleryPhoto = null, // { url, caption, dateText, index, total }
  notes = []           // [{ authorName, dateText, content }]
} = {}) {
  if (!Resvg) return null;

  const fetches = [
    fetchImageDataUri(botAvatar),
    fetchImageDataUri(partnerA.avatar),
    fetchImageDataUri(partnerB.avatar),
    activeTab === 'gallery' && galleryPhoto?.url ? fetchImageDataUri(galleryPhoto.url, 5000) : Promise.resolve(null)
  ];
  const [botAv, avA, avB, photoUri] = await Promise.all(fetches);

  const W = 960;
  const H = 560;
  const pct = Math.max(0, Math.min(100, Math.round(Number(compatPercent) || 0)));

  const stars = [
    [42, 112, 1.4, '#38bdf8', 0.7], [918, 118, 1.5, '#ec4899', 0.75], [334, 108, 1.2, '#c084fc', 0.6],
    [624, 112, 1.3, '#38bdf8', 0.6], [480, 92, 1.4, '#f472b6', 0.7], [88, 532, 1.4, '#a855f7', 0.65],
    [872, 534, 1.4, '#38bdf8', 0.65], [480, 540, 1.2, '#ec4899', 0.6]
  ];

  // Tab pill style
  const renderTab = (x, w, label, key) => {
    const isActive = activeTab === key;
    return isActive
      ? `
        <rect x="${x}" y="17" width="${w}" height="38" rx="19" fill="url(#gzwGrad)" />
        <text x="${x + w / 2}" y="42" text-anchor="middle" fill="#ffffff" font-size="15.5" font-weight="900" font-family="${FONT}">${label}</text>
      `
      : `
        <rect x="${x}" y="17" width="${w}" height="38" rx="19" fill="#130d26" stroke="#2c2150" stroke-width="1.3" />
        <text x="${x + w / 2}" y="42" text-anchor="middle" fill="#cbd5e1" font-size="15" font-weight="700" font-family="${FONT}">${label}</text>
      `;
  };

  let bodySvg = '';

  if (activeTab === 'gallery') {
    const photoFrame = photoUri
      ? `<image href="${photoUri}" x="76" y="132" width="490" height="346" preserveAspectRatio="xMidYMid cover" clip-path="url(#galClip)" />`
      : `
        <rect x="76" y="132" width="490" height="346" rx="20" fill="#110b24" />
        <circle cx="321" cy="270" r="56" fill="#7c3aed" opacity="0.16" />
        <path d="${heartPathAt(321, 270, 56)}" fill="url(#gzwGrad)" opacity="0.85" />
        <text x="321" y="346" text-anchor="middle" fill="#f8fafc" font-size="18" font-weight="800" font-family="${FONT}">Chưa có ảnh kỷ niệm nào</text>
        <text x="321" y="376" text-anchor="middle" fill="#94a3b8" font-size="14" font-weight="600" font-family="${FONT}">Dùng /love photo để lưu khoảnh khắc của hai bạn</text>
      `;

    const capLines = galleryPhoto?.caption
      ? wrapLines(galleryPhoto.caption, 28, 3)
      : ['Lưu giữ những khoảnh khắc đáng nhớ trong không gian GZW Sanctuary.'];
    const capSvg = capLines.map((l, i) =>
      `<text x="606" y="${276 + i * 26}" fill="#e2e8f0" font-size="15" font-weight="600" font-family="${FONT}">${esc(l)}</text>`
    ).join('');

    const counterText = galleryPhoto
      ? `ẢNH ${galleryPhoto.index + 1} / ${galleryPhoto.total}`
      : '0 / 12 ẢNH';

    bodySvg = `
      <rect x="44" y="102" width="872" height="414" rx="24" fill="#0b071b" fill-opacity="0.86" stroke="url(#gzwGrad)" stroke-opacity="0.55" stroke-width="1.8" />
      <rect x="70" y="126" width="502" height="358" rx="22" fill="#06040e" stroke="url(#ringCyan)" stroke-width="2.2" />
      ${photoFrame}

      <!-- Right Info Column -->
      <rect x="604" y="132" width="274" height="38" rx="19" fill="url(#gzwGrad)" />
      <text x="741" y="157" text-anchor="middle" fill="#ffffff" font-size="14.5" font-weight="900" letter-spacing="1.2" font-family="${FONT}">ALBUM KỶ NIỆM</text>

      <rect x="604" y="186" width="136" height="32" rx="16" fill="#130d29" stroke="#38bdf8" stroke-width="1.4" />
      <text x="672" y="207" text-anchor="middle" fill="#38bdf8" font-size="13" font-weight="900" font-family="${FONT}">${esc(counterText)}</text>

      <text x="606" y="248" fill="#f472b6" font-size="12" font-weight="800" letter-spacing="1.2" font-family="${FONT}">CHÚ THÍCH</text>
      ${capSvg}

      <line x1="604" y1="392" x2="878" y2="392" stroke="#2c2150" stroke-width="1.4" />
      <text x="606" y="424" fill="#f8fafc" font-size="14.5" font-weight="800" font-family="${FONT}">${esc(clip(partnerA.displayName, 13))}  ✦  ${esc(clip(partnerB.displayName, 13))}</text>
      <text x="606" y="452" fill="#c084fc" font-size="13" font-weight="700" font-family="${FONT}">${galleryPhoto?.dateText ? `Lưu ngày: ${esc(galleryPhoto.dateText)}` : 'Dùng /love photo để thêm ảnh mới'}</text>
    `;
  } else if (activeTab === 'notes') {
    const shown = (notes || []).slice(0, 4);
    const barColors = ['#38bdf8', '#ec4899', '#a855f7', '#22d3ee'];
    const noteBoxes = shown.length
      ? shown.map((n, idx) => {
          const y = 154 + idx * 82;
          const accent = barColors[idx % barColors.length];
          return `
            <rect x="74" y="${y}" width="812" height="70" rx="16" fill="#110b26" fill-opacity="0.94" stroke="#2c2150" stroke-width="1.4" />
            <rect x="74" y="${y}" width="6" height="70" rx="3" fill="${accent}" />
            <text x="102" y="${y + 26}" fill="${accent}" font-size="13.5" font-weight="800" font-family="${FONT}">${esc(clip(n.authorName || 'Người thương', 24))}  •  ${esc(n.dateText || '')}</text>
            <text x="102" y="${y + 52}" fill="#f8fafc" font-size="15.5" font-weight="600" font-family="${FONT}">${esc(clip(n.content || '', 68))}</text>
          `;
        }).join('')
      : `
        <rect x="130" y="206" width="700" height="190" rx="22" fill="#110b26" fill-opacity="0.9" stroke="url(#gzwGrad)" stroke-opacity="0.55" stroke-width="1.6" />
        <path d="${heartPathAt(480, 264, 48)}" fill="url(#gzwGrad)" />
        <text x="480" y="324" text-anchor="middle" fill="#f8fafc" font-size="19" font-weight="800" font-family="${FONT}">Nhật ký cặp đôi chưa có dòng nào</text>
        <text x="480" y="354" text-anchor="middle" fill="#94a3b8" font-size="14.5" font-weight="600" font-family="${FONT}">Dùng /love note để ghi lại lời nhắn gửi nửa kia (+5 điểm thân mật)</text>
      `;

    bodySvg = `
      <rect x="44" y="102" width="872" height="418" rx="24" fill="#0b071b" fill-opacity="0.86" stroke="url(#gzwGrad)" stroke-opacity="0.55" stroke-width="1.8" />
      <text x="74" y="134" fill="#f8fafc" font-size="15.5" font-weight="900" letter-spacing="0.8" font-family="${FONT}">NHẬT KÝ CẶP ĐÔI  •  <tspan fill="#f472b6">${esc(rankLabel)}</tspan>  <tspan fill="#38bdf8">(${intimacy} điểm)</tspan></text>
      ${noteBoxes}
      <text x="480" y="504" text-anchor="middle" fill="#94a3b8" font-size="13" font-weight="700" font-family="${FONT}">Dùng /love note để viết thêm lời nhắn kỷ niệm (+5 điểm thân mật)</text>
    `;
  } else {
    // TAB HOME: GZW SANCTUARY (Obsidian + Purple + Blue/Cyan + Pink)
    const miniR = 54;
    const miniCirc = 2 * Math.PI * miniR;
    const miniFilled = Math.max(pct > 0 ? 5 : 0, (pct / 100) * miniCirc);

    const bioLines = bio
      ? wrapLines(bio, 56, 2)
      : ['Chưa đặt lời nhắn chung — dùng /love bio để ghi dấu riêng của hai bạn!'];
    const bioSvg = bioLines.length === 1
      ? `<text x="196" y="482" fill="#f8fafc" font-size="17" font-weight="700" font-family="${FONT}">${esc(bioLines[0])}</text>`
      : `
        <text x="196" y="470" fill="#f8fafc" font-size="16" font-weight="700" font-family="${FONT}">${esc(bioLines[0])}</text>
        <text x="196" y="496" fill="#cbd5e1" font-size="16" font-weight="700" font-family="${FONT}">${esc(bioLines[1])}</text>
      `;

    bodySvg = `
      <!-- Left Partner Obsidian Card (Cyan -> Purple) -->
      <rect x="44" y="100" width="260" height="284" rx="22" fill="#0c081d" fill-opacity="0.9" stroke="url(#ringCyan)" stroke-width="1.8" />
      <rect x="92" y="100" width="164" height="4" rx="2" fill="#38bdf8" />
      <text x="174" y="136" text-anchor="middle" fill="#f8fafc" font-size="17.5" font-weight="900" font-family="${FONT}">${esc(clip(partnerA.displayName, 16))}</text>
      <circle cx="174" cy="226" r="72" fill="none" stroke="#38bdf8" stroke-opacity="0.45" stroke-width="1.3" stroke-dasharray="6 6" />
      <circle cx="174" cy="226" r="65" fill="#070512" stroke="url(#ringCyan)" stroke-width="4" />
      ${renderAvatarCircle({ cx: 174, cy: 226, r: 59, dataUri: avA, name: partnerA.displayName, clipId: 'marAvAClip', bg: '#0d1a33', textColor: '#38bdf8' })}
      <rect x="74" y="324" width="200" height="34" rx="17" fill="#130e2b" stroke="#38bdf8" stroke-opacity="0.45" stroke-width="1.2" />
      <text x="174" y="346" text-anchor="middle" fill="#38bdf8" font-size="13.5" font-weight="800" font-family="${FONT}">@${esc(clip(partnerA.username, 18))}</text>

      <!-- Right Partner Obsidian Card (Pink -> Purple) -->
      <rect x="656" y="100" width="260" height="284" rx="22" fill="#0c081d" fill-opacity="0.9" stroke="url(#ringPink)" stroke-width="1.8" />
      <rect x="704" y="100" width="164" height="4" rx="2" fill="#ec4899" />
      <text x="786" y="136" text-anchor="middle" fill="#f8fafc" font-size="17.5" font-weight="900" font-family="${FONT}">${esc(clip(partnerB.displayName, 16))}</text>
      <circle cx="786" cy="226" r="72" fill="none" stroke="#ec4899" stroke-opacity="0.45" stroke-width="1.3" stroke-dasharray="6 6" />
      <circle cx="786" cy="226" r="65" fill="#070512" stroke="url(#ringPink)" stroke-width="4" />
      ${renderAvatarCircle({ cx: 786, cy: 226, r: 59, dataUri: avB, name: partnerB.displayName, clipId: 'marAvBClip', bg: '#280d26', textColor: '#f472b6' })}
      <rect x="686" y="324" width="200" height="34" rx="17" fill="#130e2b" stroke="#ec4899" stroke-opacity="0.45" stroke-width="1.2" />
      <text x="786" y="346" text-anchor="middle" fill="#f472b6" font-size="13.5" font-weight="800" font-family="${FONT}">@${esc(clip(partnerB.username, 18))}</text>

      <!-- Center Sanctuary Core Panel -->
      <rect x="322" y="100" width="316" height="284" rx="22" fill="#0c081d" fill-opacity="0.9" stroke="url(#gzwGrad)" stroke-opacity="0.65" stroke-width="1.8" />
      <text x="480" y="130" text-anchor="middle" fill="#c084fc" font-size="13" font-weight="900" letter-spacing="2.2" font-family="${FONT}">✦ MÁI ẤM GZW ✦</text>

      <!-- Center Sync Arc Gauge -->
      <circle cx="480" cy="204" r="62" fill="#070512" stroke="#281d4f" stroke-width="1.6" />
      <circle cx="480" cy="204" r="${miniR}" fill="none" stroke="#181233" stroke-width="8" />
      <circle cx="480" cy="204" r="${miniR}" fill="none" stroke="url(#gzwGrad)" stroke-width="8"
              stroke-linecap="round" stroke-dasharray="${miniFilled.toFixed(1)} ${miniCirc.toFixed(1)}"
              transform="rotate(-90 480 204)" />
      <path d="${heartPathAt(480, 182, 18)}" fill="url(#gzwGrad)" />
      <text x="480" y="218" text-anchor="middle" fill="#f8fafc" font-size="25" font-weight="900" font-family="${FONT}">${pct}%</text>
      <text x="480" y="236" text-anchor="middle" fill="#94a3b8" font-size="9.5" font-weight="800" letter-spacing="1.4" font-family="${FONT}">SOUL SYNC</text>

      <!-- Stat Chips -->
      <rect x="342" y="280" width="132" height="40" rx="12" fill="#130e2b" stroke="#38bdf8" stroke-opacity="0.45" stroke-width="1.2" />
      <text x="408" y="296" text-anchor="middle" fill="#94a3b8" font-size="10" font-weight="700" font-family="${FONT}">NGÀY KẾT ĐÔI</text>
      <text x="408" y="313" text-anchor="middle" fill="#38bdf8" font-size="13" font-weight="900" font-family="${FONT}">${esc(marriedDateText)}</text>

      <rect x="486" y="280" width="132" height="40" rx="12" fill="#130e2b" stroke="#ec4899" stroke-opacity="0.45" stroke-width="1.2" />
      <text x="552" y="296" text-anchor="middle" fill="#94a3b8" font-size="10" font-weight="700" font-family="${FONT}">BÊN NHAU</text>
      <text x="552" y="313" text-anchor="middle" fill="#f472b6" font-size="13" font-weight="900" font-family="${FONT}">${marriedDays} ngày</text>

      <rect x="342" y="330" width="276" height="38" rx="12" fill="#130e2b" stroke="#a855f7" stroke-opacity="0.55" stroke-width="1.2" />
      <text x="480" y="354" text-anchor="middle" fill="#f8fafc" font-size="13.5" font-weight="800" font-family="${FONT}">Thân mật: <tspan fill="#c084fc">${intimacy}</tspan>  •  <tspan fill="#f472b6">${esc(rankLabel)}</tspan></text>

      <!-- Bottom Bio / Slogan Obsidian Glass Bar -->
      <rect x="44" y="406" width="872" height="114" rx="22" fill="#0c081d" fill-opacity="0.92" stroke="url(#gzwGrad)" stroke-opacity="0.55" stroke-width="1.8" />

      <!-- Glowing Neon Ring Emblem -->
      <circle cx="116" cy="463" r="40" fill="#130d2b" stroke="url(#gzwGrad)" stroke-width="2.2" />
      <circle cx="116" cy="469" r="17" fill="none" stroke="#c084fc" stroke-width="4" />
      <circle cx="116" cy="469" r="17" fill="none" stroke="#f8fafc" stroke-width="1.4" opacity="0.65" />
      <polygon points="116,437 128,447 116,457 104,447" fill="#38bdf8" stroke="#f472b6" stroke-width="1.4" />
      ${sparkleAt(136, 440, 7, '#f472b6', 0.95)}

      <text x="196" y="442" fill="#38bdf8" font-size="12" font-weight="900" letter-spacing="1.6" font-family="${FONT}">LỜI NHẮN CHUNG • GZW SANCTUARY</text>
      ${bioSvg}
    `;
  }

  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="obsBg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#05040b" />
      <stop offset="50%" stop-color="#100824" />
      <stop offset="100%" stop-color="#061226" />
    </linearGradient>
    <radialGradient id="glowTop" cx="50%" cy="18%" r="45%">
      <stop offset="0%" stop-color="#7c3aed" stop-opacity="0.30" />
      <stop offset="100%" stop-color="#7c3aed" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="glowLeft" cx="14%" cy="84%" r="42%">
      <stop offset="0%" stop-color="#0ea5e9" stop-opacity="0.24" />
      <stop offset="100%" stop-color="#0ea5e9" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="glowRight" cx="88%" cy="82%" r="42%">
      <stop offset="0%" stop-color="#ec4899" stop-opacity="0.26" />
      <stop offset="100%" stop-color="#ec4899" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="gzwGrad" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#38bdf8" />
      <stop offset="50%" stop-color="#a855f7" />
      <stop offset="100%" stop-color="#ec4899" />
    </linearGradient>
    <linearGradient id="ringCyan" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#22d3ee" />
      <stop offset="100%" stop-color="#8b5cf6" />
    </linearGradient>
    <linearGradient id="ringPink" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ec4899" />
      <stop offset="100%" stop-color="#8b5cf6" />
    </linearGradient>
    <clipPath id="botAvClip"><circle cx="48" cy="36" r="21" /></clipPath>
    <clipPath id="marAvAClip"><circle cx="174" cy="226" r="59" /></clipPath>
    <clipPath id="marAvBClip"><circle cx="786" cy="226" r="59" /></clipPath>
    <clipPath id="galClip"><rect x="76" y="132" width="490" height="346" rx="18" /></clipPath>
  </defs>

  <!-- Obsidian Base & Nebulas -->
  <rect width="${W}" height="${H}" rx="28" fill="url(#obsBg)" />
  <rect width="${W}" height="${H}" rx="28" fill="url(#glowTop)" />
  <rect width="${W}" height="${H}" rx="28" fill="url(#glowLeft)" />
  <rect width="${W}" height="${H}" rx="28" fill="url(#glowRight)" />

  ${renderStarfield(stars)}
  <rect x="5" y="5" width="${W - 10}" height="${H - 10}" rx="24" fill="none" stroke="url(#gzwGrad)" stroke-width="2" opacity="0.72" />

  <!-- Top Dark Glass Header Bar -->
  <rect x="6" y="6" width="${W - 12}" height="68" rx="22" fill="#0b071a" fill-opacity="0.94" />
  <rect x="6" y="50" width="${W - 12}" height="24" fill="#0b071a" fill-opacity="0.94" />
  <line x1="24" y1="74" x2="${W - 24}" y2="74" stroke="url(#gzwGrad)" stroke-width="1.8" opacity="0.78" />

  <!-- Bot Emblem + GZW Sanctuary Wordmark -->
  <circle cx="48" cy="36" r="24" fill="#070512" stroke="url(#gzwGrad)" stroke-width="2.4" />
  ${renderAvatarCircle({ cx: 48, cy: 36, r: 21, dataUri: botAv, name: botName, clipId: 'botAvClip', bg: '#7c3aed', textColor: '#ffffff' })}
  <text x="86" y="34" fill="#f8fafc" font-size="18" font-weight="900" letter-spacing="1.4" font-family="${FONT}">${esc(clip(botName, 14))} SANCTUARY</text>
  <text x="86" y="53" fill="#c084fc" font-size="11" font-weight="800" letter-spacing="1.8" font-family="${FONT}">EXCLUSIVE COUPLE SPACE</text>

  <!-- 3 Dark Neon Navigation Tabs -->
  ${renderTab(442, 152, 'Tổng Quan', 'home')}
  ${renderTab(606, 152, 'Kỷ Niệm', 'gallery')}
  ${renderTab(770, 152, 'Nhật Ký', 'notes')}

  ${bodySvg}
</svg>`.trim();

  try {
    const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: W } });
    return resvg.render().asPng();
  } catch {
    return null;
  }
}

module.exports = {
  renderLoveCheckBanner,
  renderMarriageCard
};
