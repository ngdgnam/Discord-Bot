'use strict';

let Resvg = null;
try {
  ({ Resvg } = require('@resvg/resvg-js'));
} catch {
  Resvg = null;
}

const BANNER_WIDTH = 960;
const BANNER_HEIGHT = 400;

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function clipText(str, max) {
  const s = String(str ?? '').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

async function fetchAvatarDataUri(url) {
  if (!url) return null;
  try {
    const cleanUrl = String(url).replace(/\.webp(\?|$)/i, '.png$1');
    const res = await fetch(cleanUrl, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > 4 * 1024 * 1024) return null;
    const rawType = String(res.headers.get('content-type') || 'image/png').split(';')[0].trim();
    const mime = ['image/png', 'image/jpeg', 'image/jpg'].includes(rawType) ? rawType : 'image/png';
    return `data:${mime};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

function buildBannerSvg({ username, serverName, memberCount, avatarDataUri }) {
  const safeUser = escapeXml(clipText(username || 'Thành viên mới', 24));
  const safeServer = escapeXml(clipText(serverName || 'Server', 30));
  const countText = memberCount ? `THÀNH VIÊN #${memberCount}` : 'NEW MEMBER';
  const initial = escapeXml((String(username || 'G').trim()[0] || 'G').toUpperCase());

  const userFontSize = safeUser.length > 18 ? 38 : safeUser.length > 13 ? 44 : 50;
  const serverPill = escapeXml(`✦  WELCOME TO ${clipText(serverName || 'SERVER', 26).toUpperCase()}  ✦`);

  const avatarLayer = avatarDataUri
    ? `<image href="${avatarDataUri}" x="92" y="112" width="176" height="176" preserveAspectRatio="xMidYMid slice" clip-path="url(#avtClip)" />`
    : `<circle cx="180" cy="200" r="88" fill="#1b102b" />
       <text x="180" y="218" text-anchor="middle" fill="#f9a8d4" font-size="68" font-weight="800" font-family="Segoe UI, DejaVu Sans, Liberation Sans, Arial, sans-serif">${initial}</text>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${BANNER_WIDTH}" height="${BANNER_HEIGHT}" viewBox="0 0 ${BANNER_WIDTH} ${BANNER_HEIGHT}">
  <defs>
    <linearGradient id="bgBase" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#06060b" />
      <stop offset="48%" stop-color="#130922" />
      <stop offset="100%" stop-color="#22092c" />
    </linearGradient>

    <radialGradient id="glowPurple" cx="18%" cy="32%" r="55%">
      <stop offset="0%" stop-color="#7c3aed" stop-opacity="0.55" />
      <stop offset="60%" stop-color="#6d28d9" stop-opacity="0.16" />
      <stop offset="100%" stop-color="#06060b" stop-opacity="0" />
    </radialGradient>

    <radialGradient id="glowPink" cx="86%" cy="76%" r="55%">
      <stop offset="0%" stop-color="#ec4899" stop-opacity="0.52" />
      <stop offset="55%" stop-color="#be185d" stop-opacity="0.15" />
      <stop offset="100%" stop-color="#06060b" stop-opacity="0" />
    </radialGradient>

    <linearGradient id="neonBorder" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#a855f7" />
      <stop offset="50%" stop-color="#ec4899" />
      <stop offset="100%" stop-color="#f472b6" />
    </linearGradient>

    <linearGradient id="ringGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#c084fc" />
      <stop offset="50%" stop-color="#ec4899" />
      <stop offset="100%" stop-color="#fb7185" />
    </linearGradient>

    <linearGradient id="nameGrad" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#ffffff" />
      <stop offset="65%" stop-color="#f5d0fe" />
      <stop offset="100%" stop-color="#f9a8d4" />
    </linearGradient>

    <linearGradient id="pillBg" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#7c3aed" stop-opacity="0.32" />
      <stop offset="100%" stop-color="#ec4899" stop-opacity="0.32" />
    </linearGradient>

    <clipPath id="avtClip">
      <circle cx="180" cy="200" r="88" />
    </clipPath>

    <pattern id="cyberGrid" width="32" height="32" patternUnits="userSpaceOnUse">
      <path d="M 32 0 L 0 0 0 32" fill="none" stroke="#ffffff" stroke-opacity="0.035" stroke-width="1" />
    </pattern>
  </defs>

  <!-- Base Dark Layer -->
  <rect width="${BANNER_WIDTH}" height="${BANNER_HEIGHT}" rx="24" fill="url(#bgBase)" />
  <rect width="${BANNER_WIDTH}" height="${BANNER_HEIGHT}" rx="24" fill="url(#cyberGrid)" />
  <rect width="${BANNER_WIDTH}" height="${BANNER_HEIGHT}" rx="24" fill="url(#glowPurple)" />
  <rect width="${BANNER_WIDTH}" height="${BANNER_HEIGHT}" rx="24" fill="url(#glowPink)" />

  <!-- Decorative Geometric Rings & Sparkles -->
  <circle cx="885" cy="68" r="95" fill="none" stroke="#ec4899" stroke-opacity="0.14" stroke-width="1.5" />
  <circle cx="885" cy="68" r="62" fill="none" stroke="#a855f7" stroke-opacity="0.18" stroke-width="1" stroke-dasharray="6 6" />
  <circle cx="88" cy="355" r="70" fill="none" stroke="#a855f7" stroke-opacity="0.14" stroke-width="1.5" />

  <circle cx="820" cy="72" r="3" fill="#f472b6" opacity="0.85" />
  <circle cx="855" cy="110" r="2" fill="#c084fc" opacity="0.7" />
  <circle cx="770" cy="52" r="2" fill="#f9a8d4" opacity="0.65" />
  <circle cx="892" cy="312" r="3" fill="#c084fc" opacity="0.8" />
  <circle cx="62" cy="70" r="2.5" fill="#ec4899" opacity="0.75" />

  <!-- Main Glass Card -->
  <rect x="28" y="28" width="904" height="344" rx="22" fill="#0b0814" fill-opacity="0.72" stroke="url(#neonBorder)" stroke-opacity="0.65" stroke-width="2" />

  <!-- Top Left & Bottom Right Accent Bars -->
  <rect x="28" y="88" width="4" height="224" rx="2" fill="url(#ringGrad)" />
  <rect x="928" y="130" width="4" height="140" rx="2" fill="url(#ringGrad)" opacity="0.7" />

  <!-- Avatar Aura + Double Ring -->
  <circle cx="180" cy="200" r="106" fill="#a855f7" fill-opacity="0.14" />
  <circle cx="180" cy="200" r="96" fill="none" stroke="url(#ringGrad)" stroke-width="5" />
  <circle cx="180" cy="200" r="90" fill="#09070f" />
  ${avatarLayer}

  <!-- Online Dot Accent on Avatar -->
  <circle cx="246" cy="264" r="15" fill="#0b0814" />
  <circle cx="246" cy="264" r="10" fill="#22c55e" />

  <!-- Right Side Typography -->
  <!-- Server Welcome Pill -->
  <rect x="316" y="76" width="560" height="36" rx="18" fill="url(#pillBg)" stroke="#c084fc" stroke-opacity="0.4" stroke-width="1" />
  <text x="596" y="99" text-anchor="middle" fill="#f5d0fe" font-size="14.5" font-weight="700" letter-spacing="1.6" font-family="Segoe UI, DejaVu Sans, Liberation Sans, Arial, sans-serif">${serverPill}</text>

  <!-- Member Username -->
  <text x="316" y="176" fill="url(#nameGrad)" font-size="${userFontSize}" font-weight="800" font-family="Segoe UI, DejaVu Sans, Liberation Sans, Arial, sans-serif">${safeUser}</text>

  <!-- Accent Divider -->
  <rect x="316" y="198" width="120" height="4" rx="2" fill="url(#ringGrad)" />
  <rect x="444" y="198" width="28" height="4" rx="2" fill="#a855f7" fill-opacity="0.45" />

  <!-- Subtitle -->
  <text x="316" y="236" fill="#e2e8f0" font-size="19" font-weight="600" font-family="Segoe UI, DejaVu Sans, Liberation Sans, Arial, sans-serif">Chào mừng bạn đã đặt chân tới ${safeServer}!</text>
  <text x="316" y="264" fill="#94a3b8" font-size="15" font-weight="500" font-family="Segoe UI, DejaVu Sans, Liberation Sans, Arial, sans-serif">Đọc nội quy, sắm role xịn &amp; cùng giao lưu với mọi người nhé.</text>

  <!-- Bottom Info Chips -->
  <rect x="316" y="294" width="192" height="36" rx="10" fill="#181029" stroke="#a855f7" stroke-opacity="0.5" stroke-width="1" />
  <text x="412" y="317" text-anchor="middle" fill="#e9d5ff" font-size="13.5" font-weight="700" font-family="Segoe UI, DejaVu Sans, Liberation Sans, Arial, sans-serif">${escapeXml(countText)}</text>

  <rect x="522" y="294" width="174" height="36" rx="10" fill="#1f0f24" stroke="#ec4899" stroke-opacity="0.5" stroke-width="1" />
  <text x="609" y="317" text-anchor="middle" fill="#fbcfe8" font-size="13.5" font-weight="700" font-family="Segoe UI, DejaVu Sans, Liberation Sans, Arial, sans-serif">✦  SHOP ROLE</text>

  <rect x="710" y="294" width="166" height="36" rx="10" fill="#141022" stroke="#f472b6" stroke-opacity="0.4" stroke-width="1" />
  <text x="793" y="317" text-anchor="middle" fill="#f3e8ff" font-size="13.5" font-weight="700" font-family="Segoe UI, DejaVu Sans, Liberation Sans, Arial, sans-serif">✦  RULES &amp; CHAT</text>
</svg>`;
}

async function renderWelcomeBanner({ username, serverName, memberCount, avatarUrl }) {
  if (!Resvg) return null;
  const avatarDataUri = await fetchAvatarDataUri(avatarUrl);
  const svg = buildBannerSvg({ username, serverName, memberCount, avatarDataUri });
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: BANNER_WIDTH },
    font: { loadSystemFonts: true }
  });
  return resvg.render().asPng();
}

module.exports = { renderWelcomeBanner, buildBannerSvg };
