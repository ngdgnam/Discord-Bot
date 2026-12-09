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

const AVATAR_CACHE_TTL_MS = 10 * 60_000;
const AVATAR_CACHE_MAX = 150;
const avatarCache = new Map();

async function fetchImageDataUri(url, timeoutMs = 4500) {
  if (!url || typeof fetch !== 'function') return null;
  const cleanUrl = String(url).replace(/\.webp(\?|$)/i, '.png$1');
  const now = Date.now();
  const cached = avatarCache.get(cleanUrl);
  if (cached && cached.expiresAt > now) {
    // Refresh LRU order
    avatarCache.delete(cleanUrl);
    avatarCache.set(cleanUrl, cached);
    return cached.uri;
  }
  try {
    const res = await fetch(cleanUrl, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > 4 * 1024 * 1024) return null;
    const rawType = String(res.headers.get('content-type') || 'image/png').split(';')[0].trim().toLowerCase();
    const mime = ['image/png', 'image/jpeg', 'image/jpg', 'image/gif'].includes(rawType) ? rawType : 'image/png';
    const uri = `data:${mime};base64,${buf.toString('base64')}`;
    if (buf.length <= 256 * 1024) {
      if (avatarCache.size >= AVATAR_CACHE_MAX) {
        const oldestKey = avatarCache.keys().next().value;
        if (oldestKey) avatarCache.delete(oldestKey);
      }
      avatarCache.set(cleanUrl, { uri, expiresAt: now + AVATAR_CACHE_TTL_MS });
    }
    return uri;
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

function renderActionArt(actionKey) {
  switch (actionKey) {
    case 'kiss':
      return `
        <path d="${heartPathAt(480, 198, 66)}" fill="url(#actGrad)" />
        <path d="${heartPathAt(442, 162, 24)}" fill="#f472b6" opacity="0.9" />
        <path d="${heartPathAt(522, 166, 20)}" fill="#38bdf8" opacity="0.88" />
        ${sparkleAt(480, 148, 9, '#f8fafc', 0.95)}
      `;
    case 'cuddle':
      return `
        <circle cx="464" cy="202" r="36" fill="none" stroke="#38bdf8" stroke-width="5" opacity="0.9" />
        <circle cx="496" cy="202" r="36" fill="none" stroke="#ec4899" stroke-width="5" opacity="0.9" />
        <path d="${heartPathAt(480, 202, 34)}" fill="url(#actGrad)" />
        ${sparkleAt(480, 152, 8, '#c084fc', 0.95)}
      `;
    case 'pat':
      return `
        <circle cx="480" cy="204" r="44" fill="#130d2b" stroke="url(#actGrad)" stroke-width="3" />
        <path d="M 454 202 Q 480 166 506 202" fill="none" stroke="#38bdf8" stroke-width="5" stroke-linecap="round" />
        <path d="M 462 218 Q 480 192 498 218" fill="none" stroke="#f472b6" stroke-width="4" stroke-linecap="round" />
        ${sparkleAt(450, 168, 9, '#38bdf8', 0.95)}
        ${sparkleAt(512, 168, 9, '#ec4899', 0.95)}
        ${sparkleAt(480, 148, 8, '#f8fafc', 0.9)}
      `;
    case 'hand':
      return `
        <path d="M 426 206 C 446 168, 474 168, 480 206 C 486 244, 514 244, 534 206" fill="none" stroke="#38bdf8" stroke-width="5.5" stroke-linecap="round" />
        <path d="M 426 206 C 446 244, 474 244, 480 206 C 486 168, 514 168, 534 206" fill="none" stroke="#ec4899" stroke-width="5.5" stroke-linecap="round" />
        <path d="${heartPathAt(480, 206, 26)}" fill="#f8fafc" />
      `;
    case 'flower':
      return `
        <line x1="480" y1="210" x2="480" y2="254" stroke="#38bdf8" stroke-width="4" stroke-linecap="round" />
        <line x1="464" y1="204" x2="478" y2="250" stroke="#a855f7" stroke-width="3.2" stroke-linecap="round" />
        <line x1="496" y1="204" x2="482" y2="250" stroke="#a855f7" stroke-width="3.2" stroke-linecap="round" />
        <circle cx="480" cy="182" r="22" fill="#ec4899" />
        <circle cx="458" cy="196" r="18" fill="#a855f7" />
        <circle cx="502" cy="196" r="18" fill="#38bdf8" />
        <circle cx="480" cy="194" r="12" fill="#f8fafc" opacity="0.92" />
        <polygon points="462,226 498,226 480,256" fill="url(#actGrad)" opacity="0.82" />
      `;
    case 'date':
      return `
        <rect x="456" y="196" width="16" height="46" rx="6" fill="#1e153d" stroke="#38bdf8" stroke-width="2" />
        <ellipse cx="464" cy="184" rx="6" ry="11" fill="#38bdf8" />
        <rect x="488" y="184" width="18" height="58" rx="6" fill="#23123b" stroke="#ec4899" stroke-width="2" />
        <ellipse cx="497" cy="170" rx="7" ry="12" fill="#f472b6" />
        <rect x="442" y="242" width="76" height="7" rx="3.5" fill="url(#actGrad)" />
        <path d="${heartPathAt(480, 152, 24)}" fill="#c084fc" />
      `;
    case 'gift':
      return `
        <rect x="446" y="186" width="68" height="56" rx="10" fill="#150d2e" stroke="url(#actGrad)" stroke-width="3" />
        <rect x="440" y="174" width="80" height="18" rx="6" fill="#1f1242" stroke="#ec4899" stroke-width="2.2" />
        <rect x="474" y="174" width="12" height="68" fill="#38bdf8" opacity="0.9" />
        <ellipse cx="468" cy="166" rx="13" ry="8" fill="none" stroke="#f472b6" stroke-width="3.2" />
        <ellipse cx="492" cy="166" rx="13" ry="8" fill="none" stroke="#38bdf8" stroke-width="3.2" />
        ${sparkleAt(480, 148, 8, '#f8fafc', 0.95)}
      `;
    case 'stargaze':
      return `
        <path d="M 498 164 A 34 34 0 1 0 498 232 A 25 25 0 1 1 498 164 Z" fill="url(#actGrad)" />
        ${sparkleAt(456, 174, 11, '#38bdf8', 0.95)}
        ${sparkleAt(512, 186, 10, '#f472b6', 0.95)}
        ${sparkleAt(496, 224, 8, '#f8fafc', 0.9)}
        <line x1="436" y1="226" x2="520" y2="160" stroke="#38bdf8" stroke-width="2.2" stroke-dasharray="6 5" opacity="0.7" />
      `;
    case 'coffee':
      return `
        <rect x="444" y="196" width="32" height="40" rx="8" fill="#121833" stroke="#38bdf8" stroke-width="2.6" />
        <path d="M 476 206 C 484 206, 484 224, 476 224" fill="none" stroke="#38bdf8" stroke-width="2.6" />
        <rect x="488" y="196" width="32" height="40" rx="8" fill="#26102d" stroke="#ec4899" stroke-width="2.6" />
        <path d="M 520 206 C 528 206, 528 224, 520 224" fill="none" stroke="#ec4899" stroke-width="2.6" />
        <path d="M 456 188 Q 460 176 456 166" fill="none" stroke="#38bdf8" stroke-width="2.2" stroke-linecap="round" />
        <path d="M 500 188 Q 504 176 500 166" fill="none" stroke="#f472b6" stroke-width="2.2" stroke-linecap="round" />
        <path d="${heartPathAt(482, 166, 20)}" fill="#c084fc" />
      `;
    case 'dance':
      return `
        <circle cx="480" cy="202" r="46" fill="none" stroke="url(#actGrad)" stroke-width="2.6" stroke-dasharray="10 6" />
        <path d="M 466 222 L 466 176 L 502 168 L 502 214" fill="none" stroke="#38bdf8" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" />
        <circle cx="458" cy="224" r="9" fill="#ec4899" />
        <circle cx="494" cy="216" r="9" fill="#38bdf8" />
        ${sparkleAt(442, 174, 8, '#f472b6', 0.9)}
        ${sparkleAt(518, 224, 8, '#38bdf8', 0.9)}
      `;
    case 'peck':
      return `
        <path d="${heartPathAt(480, 186, 48)}" fill="url(#actGrad)" />
        <path d="M 444 226 Q 480 202 516 226" fill="none" stroke="#38bdf8" stroke-width="4" stroke-linecap="round" />
        ${sparkleAt(442, 168, 8, '#38bdf8', 0.95)}
        ${sparkleAt(518, 168, 8, '#f472b6', 0.95)}
      `;
    case 'feed':
      return `
        <polygon points="448,226 512,226 502,194 458,194" fill="#1b1038" stroke="#ec4899" stroke-width="2.8" />
        <path d="M 454 194 Q 480 172 506 194" fill="none" stroke="#38bdf8" stroke-width="4.5" stroke-linecap="round" />
        <circle cx="480" cy="176" r="10" fill="#f472b6" />
        ${sparkleAt(446, 172, 8, '#38bdf8', 0.9)}
        ${sparkleAt(514, 172, 8, '#c084fc', 0.9)}
      `;
    case 'poke':
      return `
        <circle cx="480" cy="204" r="46" fill="none" stroke="#38bdf8" stroke-width="2.2" stroke-dasharray="6 5" opacity="0.65" />
        <circle cx="480" cy="204" r="30" fill="none" stroke="#ec4899" stroke-width="3" opacity="0.85" />
        <path d="${heartPathAt(480, 204, 28)}" fill="url(#actGrad)" />
        ${sparkleAt(516, 168, 9, '#f8fafc', 0.95)}
      `;
    case 'tickle':
      return `
        <path d="M 436 194 Q 452 172 468 194 T 500 194 T 524 194" fill="none" stroke="#38bdf8" stroke-width="4.5" stroke-linecap="round" />
        <path d="M 442 220 Q 458 198 474 220 T 506 220" fill="none" stroke="#ec4899" stroke-width="4.5" stroke-linecap="round" />
        ${sparkleAt(480, 158, 10, '#c084fc', 0.95)}
        ${sparkleAt(522, 224, 8, '#38bdf8', 0.9)}
      `;
    case 'blush':
      return `
        <ellipse cx="452" cy="212" rx="18" ry="9" fill="#ec4899" opacity="0.55" />
        <ellipse cx="508" cy="212" rx="18" ry="9" fill="#ec4899" opacity="0.55" />
        <path d="${heartPathAt(480, 184, 38)}" fill="url(#actGrad)" />
        ${sparkleAt(446, 164, 8, '#f472b6', 0.95)}
        ${sparkleAt(514, 164, 8, '#38bdf8', 0.95)}
      `;
    case 'wink':
      return `
        <path d="M 442 204 Q 460 186 476 204" fill="none" stroke="#38bdf8" stroke-width="4.5" stroke-linecap="round" />
        <circle cx="504" cy="200" r="10" fill="#ec4899" />
        <circle cx="507" cy="197" r="3.5" fill="#f8fafc" />
        <path d="${heartPathAt(524, 166, 22)}" fill="#f472b6" />
        ${sparkleAt(448, 168, 9, '#c084fc', 0.95)}
      `;
    case 'sleep':
      return `
        <path d="M 492 168 A 34 34 0 1 0 492 236 A 24 24 0 1 1 492 168 Z" fill="url(#actGrad)" />
        <text x="502" y="182" fill="#38bdf8" font-size="18" font-weight="900" font-family="${FONT}">Z</text>
        <text x="518" y="166" fill="#f472b6" font-size="14" font-weight="900" font-family="${FONT}">z</text>
        ${sparkleAt(448, 176, 8, '#c084fc', 0.9)}
      `;
    case 'loveletter':
      return `
        <rect x="434" y="176" width="92" height="60" rx="10" fill="#150d2e" stroke="url(#actGrad)" stroke-width="2.8" />
        <path d="M 436 180 L 480 212 L 524 180" fill="none" stroke="#38bdf8" stroke-width="2.6" stroke-linejoin="round" />
        <path d="${heartPathAt(480, 210, 24)}" fill="#ec4899" />
        ${sparkleAt(480, 154, 9, '#f472b6', 0.95)}
      `;
    case 'promise':
      return `
        <circle cx="464" cy="212" r="24" fill="none" stroke="#38bdf8" stroke-width="5" />
        <circle cx="496" cy="212" r="24" fill="none" stroke="#ec4899" stroke-width="5" />
        <polygon points="464,174 475,184 464,194 453,184" fill="#38bdf8" stroke="#f8fafc" stroke-width="1.2" />
        <polygon points="496,174 507,184 496,194 485,184" fill="#f472b6" stroke="#f8fafc" stroke-width="1.2" />
        ${sparkleAt(480, 156, 10, '#c084fc', 0.95)}
      `;
    case 'hug':
    default:
      return `
        <path d="${heartPathAt(480, 204, 72)}" fill="url(#actGrad)" />
        <path d="M 442 204 A 42 42 0 0 1 518 204" fill="none" stroke="#38bdf8" stroke-width="3.2" stroke-linecap="round" opacity="0.85" />
        <path d="M 518 208 A 42 42 0 0 1 442 208" fill="none" stroke="#f472b6" stroke-width="3.2" stroke-linecap="round" opacity="0.85" />
        ${sparkleAt(480, 150, 9, '#f8fafc', 0.95)}
      `;
  }
}

/**
 * Banner 3: Thẻ hành động tương tác Love (12 chủ đề) — Độc quyền GZW Đen + Tím + Xanh + Hồng.
 */
async function renderLoveActionBanner({
  actionKey = 'hug',
  actionLabel = 'Ôm thật chặt',
  badge = 'WARM EMBRACE',
  actorName = 'User A',
  targetName = 'User B',
  actorAvatar = null,
  targetAvatar = null,
  gainText = '',
  subtitle = 'GZW • AFFECTION ACTION'
} = {}) {
  if (!Resvg) return null;

  const [av1, av2] = await Promise.all([
    fetchImageDataUri(actorAvatar),
    fetchImageDataUri(targetAvatar)
  ]);

  const W = 960;
  const H = 440;
  const stars = [
    [66, 86, 1.5, '#38bdf8', 0.75], [142, 322, 1.3, '#c084fc', 0.65], [336, 98, 1.4, '#f472b6', 0.7],
    [624, 96, 1.4, '#38bdf8', 0.7], [834, 326, 1.3, '#ec4899', 0.7], [894, 88, 1.6, '#ec4899', 0.75]
  ];

  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="actBg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#05040b" />
      <stop offset="50%" stop-color="#110824" />
      <stop offset="100%" stop-color="#061224" />
    </linearGradient>
    <radialGradient id="actCyan" cx="18%" cy="32%" r="44%">
      <stop offset="0%" stop-color="#0ea5e9" stop-opacity="0.28" />
      <stop offset="100%" stop-color="#0ea5e9" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="actPurple" cx="50%" cy="50%" r="42%">
      <stop offset="0%" stop-color="#7c3aed" stop-opacity="0.34" />
      <stop offset="100%" stop-color="#7c3aed" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="actPink" cx="84%" cy="68%" r="44%">
      <stop offset="0%" stop-color="#ec4899" stop-opacity="0.28" />
      <stop offset="100%" stop-color="#ec4899" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="actGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#38bdf8" />
      <stop offset="50%" stop-color="#a855f7" />
      <stop offset="100%" stop-color="#ec4899" />
    </linearGradient>
    <linearGradient id="actLeftRing" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#22d3ee" />
      <stop offset="100%" stop-color="#8b5cf6" />
    </linearGradient>
    <linearGradient id="actRightRing" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ec4899" />
      <stop offset="100%" stop-color="#8b5cf6" />
    </linearGradient>
    <clipPath id="actAv1"><circle cx="204" cy="204" r="68" /></clipPath>
    <clipPath id="actAv2"><circle cx="756" cy="204" r="68" /></clipPath>
  </defs>

  <rect width="${W}" height="${H}" rx="28" fill="url(#actBg)" />
  <rect width="${W}" height="${H}" rx="28" fill="url(#actCyan)" />
  <rect width="${W}" height="${H}" rx="28" fill="url(#actPurple)" />
  <rect width="${W}" height="${H}" rx="28" fill="url(#actPink)" />

  ${renderStarfield(stars)}
  <rect x="6" y="6" width="${W - 12}" height="${H - 12}" rx="24" fill="none" stroke="url(#actGrad)" stroke-width="2" opacity="0.78" />
  ${renderCornerBrackets(W, H, 18, 20)}

  <!-- Top HUD Header -->
  <rect x="44" y="24" width="246" height="34" rx="17" fill="#0d091f" stroke="url(#actLeftRing)" stroke-width="1.5" />
  <text x="167" y="46" text-anchor="middle" fill="#f8fafc" font-size="13" font-weight="900" letter-spacing="1.4" font-family="${FONT}">${esc(clip(subtitle, 24))}</text>

  <rect x="676" y="24" width="240" height="34" rx="17" fill="#0d091f" stroke="url(#actRightRing)" stroke-width="1.5" />
  <text x="796" y="46" text-anchor="middle" fill="#f472b6" font-size="13" font-weight="900" letter-spacing="1.5" font-family="${FONT}">${esc(clip(badge, 20))}</text>

  <!-- Energy Link -->
  <path d="M 284 204 Q 344 156 392 204" fill="none" stroke="url(#actLeftRing)" stroke-width="2.6" opacity="0.86" />
  <path d="M 568 204 Q 616 252 676 204" fill="none" stroke="url(#actRightRing)" stroke-width="2.6" opacity="0.86" />

  <!-- Left Actor Pod -->
  <circle cx="204" cy="204" r="84" fill="none" stroke="#38bdf8" stroke-opacity="0.52" stroke-width="1.3" stroke-dasharray="6 6" />
  <circle cx="204" cy="204" r="76" fill="#090615" stroke="url(#actLeftRing)" stroke-width="4.2" />
  ${renderAvatarCircle({ cx: 204, cy: 204, r: 68, dataUri: av1, name: actorName, clipId: 'actAv1', bg: '#0c1930', textColor: '#38bdf8' })}
  <rect x="98" y="294" width="212" height="36" rx="18" fill="#0c081c" stroke="#38bdf8" stroke-opacity="0.6" stroke-width="1.4" />
  <text x="204" y="317" text-anchor="middle" fill="#f8fafc" font-size="15" font-weight="800" font-family="${FONT}">${esc(clip(actorName, 17))}</text>

  <!-- Right Target Pod -->
  <circle cx="756" cy="204" r="84" fill="none" stroke="#ec4899" stroke-opacity="0.52" stroke-width="1.3" stroke-dasharray="6 6" />
  <circle cx="756" cy="204" r="76" fill="#090615" stroke="url(#actRightRing)" stroke-width="4.2" />
  ${renderAvatarCircle({ cx: 756, cy: 204, r: 68, dataUri: av2, name: targetName, clipId: 'actAv2', bg: '#260b24', textColor: '#f472b6' })}
  <rect x="650" y="294" width="212" height="36" rx="18" fill="#0c081c" stroke="#ec4899" stroke-opacity="0.6" stroke-width="1.4" />
  <text x="756" y="317" text-anchor="middle" fill="#f8fafc" font-size="15" font-weight="800" font-family="${FONT}">${esc(clip(targetName, 17))}</text>

  <!-- Center Action Emblem Stage -->
  <circle cx="480" cy="204" r="86" fill="#0b071c" stroke="url(#actGrad)" stroke-width="2.4" />
  <circle cx="480" cy="204" r="74" fill="none" stroke="#a855f7" stroke-opacity="0.35" stroke-width="1.2" stroke-dasharray="4 5" />
  ${renderActionArt(actionKey)}

  <!-- Bottom Action Caption Bar -->
  <rect x="44" y="352" width="872" height="62" rx="18" fill="#0b071b" fill-opacity="0.92" stroke="url(#actGrad)" stroke-opacity="0.55" stroke-width="1.5" />
  <text x="74" y="389" fill="#f8fafc" font-size="18.5" font-weight="900" font-family="${FONT}">✦ ${esc(clip(actionLabel, 34))}</text>
  <rect x="616" y="366" width="276" height="34" rx="17" fill="#160f30" stroke="${gainText ? '#ec4899' : '#38bdf8'}" stroke-opacity="0.65" stroke-width="1.3" />
  <text x="754" y="388" text-anchor="middle" fill="${gainText ? '#f472b6' : '#38bdf8'}" font-size="13.5" font-weight="900" font-family="${FONT}">${esc(clip(gainText || 'GZW EXCLUSIVE ACTION', 28))}</text>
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
  renderMarriageCard,
  renderLoveActionBanner
};
