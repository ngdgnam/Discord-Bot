'use strict';

let Resvg = null;
try {
  ({ Resvg } = require('@resvg/resvg-js'));
} catch {
  Resvg = null;
}

const FONT = 'Segoe UI, DejaVu Sans, Liberation Sans, Arial, sans-serif';
const W = 960;
const H = 420;

const ROLE_THEMES = {
  wolf: {
    name: 'MA SÓI',
    faction: 'PHE MA SÓI',
    accent: '#ef4444',
    accent2: '#b91c1c',
    bg1: '#09040a',
    bg2: '#22070e',
    bg3: '#3b0a14',
    pillBg: '#7f1d1d',
    desc1: 'Săn mồi trong bóng tối mỗi đêm cùng đồng bọn.',
    desc2: 'Đánh lạc hướng dân làng vào ban ngày để sống sót đến cuối cùng.'
  },
  seer: {
    name: 'TIÊN TRI',
    faction: 'PHE DÂN LÀNG',
    accent: '#a855f7',
    accent2: '#38bdf8',
    bg1: '#070614',
    bg2: '#1a0c36',
    bg3: '#0f172a',
    pillBg: '#4c1d95',
    desc1: 'Mỗi đêm soi 1 người chơi để biết thuộc phe Ma Sói hay Dân Làng.',
    desc2: 'Dẫn dắt dân làng khéo léo mà đừng để lộ thân phận quá sớm.'
  },
  guard: {
    name: 'BẢO VỆ',
    faction: 'PHE DÂN LÀNG',
    accent: '#3b82f6',
    accent2: '#fbbf24',
    bg1: '#060c18',
    bg2: '#0f2042',
    bg3: '#1e293b',
    pillBg: '#1e3a8a',
    desc1: 'Mỗi đêm chọn 1 người để che chắn khỏi nanh vuốt Ma Sói.',
    desc2: 'Không thể bảo vệ cùng một người trong 2 đêm liên tiếp.'
  },
  witch: {
    name: 'PHÙ THỦY',
    faction: 'PHE DÂN LÀNG',
    accent: '#10b981',
    accent2: '#d946ef',
    bg1: '#050d0c',
    bg2: '#0c2924',
    bg3: '#240c2e',
    pillBg: '#064e3b',
    desc1: 'Sở hữu 1 Bình Cứu (hồi sinh nạn nhân Sói cắn) và 1 Bình Độc.',
    desc2: 'Mỗi bình chỉ dùng 1 lần duy nhất trong cả ván — hãy cân nhắc kỹ!'
  },
  hunter: {
    name: 'THỢ SĂN',
    faction: 'PHE DÂN LÀNG',
    accent: '#f59e0b',
    accent2: '#ef4444',
    bg1: '#120b05',
    bg2: '#2b1908',
    bg3: '#1f120b',
    pillBg: '#78350f',
    desc1: 'Ghim sẵn 1 mục tiêu trong tầm ngắm vào ban đêm.',
    desc2: 'Nếu bạn bị loại (đêm hoặc ngày), phát súng cuối cùng sẽ kéo mục tiêu đi cùng!'
  },
  villager: {
    name: 'DÂN LÀNG',
    faction: 'PHE DÂN LÀNG',
    accent: '#34d399',
    accent2: '#f59e0b',
    bg1: '#080e14',
    bg2: '#13242b',
    bg3: '#1e293b',
    pillBg: '#065f46',
    desc1: 'Không có kỹ năng ban đêm nhưng lá phiếu ban ngày quyết định số phận ngôi làng.',
    desc2: 'Lắng nghe lập luận, phát hiện sơ hở và vạch mặt bầy Ma Sói!'
  }
};

function escapeXml(str) {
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

async function fetchAvatarDataUri(url) {
  if (!url) return null;
  try {
    const cleanUrl = String(url).replace(/\.webp(\?|$)/i, '.png$1');
    const res = await fetch(cleanUrl, { signal: AbortSignal.timeout(3500) });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > 3 * 1024 * 1024) return null;
    const rawType = String(res.headers.get('content-type') || 'image/png').split(';')[0].trim();
    const mime = ['image/png', 'image/jpeg', 'image/jpg'].includes(rawType) ? rawType : 'image/png';
    return `data:${mime};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

function renderSvgToPng(svg, width = W) {
  if (!Resvg) return null;
  try {
    const resvg = new Resvg(svg, {
      fitTo: { mode: 'width', value: width },
      font: { loadSystemFonts: true }
    });
    return resvg.render().asPng();
  } catch {
    return null;
  }
}

function villageSilhouette(fill = '#070812', windowColor = '#fbbf24', windowOpacity = '0.55') {
  return `
    <!-- Distant Pine Trees & Gothic Village Rooftops -->
    <path d="M0 370 L30 330 L52 355 L78 312 L104 358 L135 335 L155 362 L155 420 L0 420 Z" fill="${fill}" opacity="0.85" />
    <path d="M130 365 L130 315 L175 280 L220 315 L220 365 L245 365 L245 300 L268 250 L292 300 L292 365 L340 365 L340 322 L382 292 L424 322 L424 365 L495 365 L525 322 L555 365 L615 365 L615 310 L665 275 L715 310 L715 365 L750 365 L780 318 L810 355 L842 295 L872 348 L912 315 L960 358 L960 420 L130 420 Z" fill="${fill}" />
    <!-- Glowing Cottage Windows -->
    <rect x="166" y="325" width="12" height="16" rx="2" fill="${windowColor}" opacity="${windowOpacity}" />
    <rect x="184" y="325" width="12" height="16" rx="2" fill="${windowColor}" opacity="${windowOpacity}" />
    <rect x="263" y="305" width="10" height="20" rx="5" fill="${windowColor}" opacity="${windowOpacity}" />
    <rect x="372" y="330" width="14" height="14" rx="2" fill="${windowColor}" opacity="${windowOpacity}" />
    <rect x="652" y="322" width="13" height="16" rx="2" fill="${windowColor}" opacity="${windowOpacity}" />
    <rect x="671" y="322" width="13" height="16" rx="2" fill="${windowColor}" opacity="${windowOpacity}" />
  `;
}

function starField(color = '#e2e8f0') {
  const pts = [
    [68, 52, 2.2, 0.9], [142, 88, 1.5, 0.7], [218, 44, 1.8, 0.8], [312, 72, 1.4, 0.6],
    [418, 38, 2.4, 0.85], [516, 66, 1.6, 0.65], [614, 48, 2.0, 0.8], [692, 92, 1.3, 0.6],
    [872, 58, 2.2, 0.9], [912, 128, 1.6, 0.7], [108, 146, 1.4, 0.55], [472, 122, 1.3, 0.5]
  ];
  return pts.map(([x, y, r, o]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}" opacity="${o}" />`).join('\n');
}

function roleEmblemSvg(role, cx, cy, accent, accent2) {
  switch (role) {
    case 'wolf':
      return `
        <circle cx="${cx}" cy="${cy}" r="66" fill="#1a050b" stroke="${accent}" stroke-width="3" />
        <polygon points="${cx - 34},${cy - 8} ${cx - 42},${cy - 44} ${cx - 12},${cy - 22}" fill="${accent}" />
        <polygon points="${cx + 34},${cy - 8} ${cx + 42},${cy - 44} ${cx + 12},${cy - 22}" fill="${accent}" />
        <polygon points="${cx},${cy + 40} ${cx - 36},${cy - 8} ${cx},${cy - 26} ${cx + 36},${cy - 8}" fill="#2b0912" stroke="${accent}" stroke-width="2.5" />
        <polygon points="${cx - 20},${cy - 4} ${cx - 6},${cy - 2} ${cx - 14},${cy + 6}" fill="#fef08a" />
        <polygon points="${cx + 20},${cy - 4} ${cx + 6},${cy - 2} ${cx + 14},${cy + 6}" fill="#fef08a" />
        <polygon points="${cx - 8},${cy + 22} ${cx},${cy + 34} ${cx + 8},${cy + 22}" fill="#fecaca" />
      `;
    case 'seer':
      return `
        <circle cx="${cx}" cy="${cy}" r="66" fill="#13092b" stroke="${accent}" stroke-width="3" />
        <circle cx="${cx}" cy="${cy - 4}" r="34" fill="${accent2}" fill-opacity="0.22" stroke="${accent2}" stroke-width="2.5" />
        <circle cx="${cx}" cy="${cy - 4}" r="18" fill="${accent}" fill-opacity="0.45" />
        <path d="M${cx - 24} ${cy - 4} Q${cx} ${cy - 22} ${cx + 24} ${cy - 4} Q${cx} ${cy + 14} ${cx - 24} ${cy - 4} Z" fill="none" stroke="#f8fafc" stroke-width="2.5" />
        <circle cx="${cx}" cy="${cy - 4}" r="6" fill="#fde047" />
        <rect x="${cx - 24}" y="${cy + 34}" width="48" height="10" rx="5" fill="${accent}" />
      `;
    case 'guard':
      return `
        <circle cx="${cx}" cy="${cy}" r="66" fill="#0b1730" stroke="${accent}" stroke-width="3" />
        <path d="M${cx} ${cy - 42} L${cx + 34} ${cy - 26} L${cx + 30} ${cy + 8} Q${cx + 22} ${cy + 34} ${cx} ${cy + 44} Q${cx - 22} ${cy + 34} ${cx - 30} ${cy + 8} L${cx - 34} ${cy - 26} Z" fill="#172554" stroke="${accent2}" stroke-width="3" />
        <path d="M${cx} ${cy - 26} L${cx} ${cy + 28} M${cx - 18} ${cy - 4} L${cx + 18} ${cy - 4}" stroke="${accent2}" stroke-width="5" stroke-linecap="round" />
      `;
    case 'witch':
      return `
        <circle cx="${cx}" cy="${cy}" r="66" fill="#071f1b" stroke="${accent}" stroke-width="3" />
        <path d="M${cx - 10} ${cy - 36} L${cx + 10} ${cy - 36} L${cx + 10} ${cy - 14} L${cx + 32} ${cy + 26} Q${cx + 34} ${cy + 38} ${cx + 20} ${cy + 38} L${cx - 20} ${cy + 38} Q${cx - 34} ${cy + 38} ${cx - 32} ${cy + 26} L${cx - 10} ${cy - 14} Z" fill="#064e3b" stroke="${accent}" stroke-width="3" />
        <path d="M${cx - 22} ${cy + 14} L${cx + 22} ${cy + 14} L${cx + 26} ${cy + 30} L${cx - 26} ${cy + 30} Z" fill="${accent2}" opacity="0.85" />
        <circle cx="${cx - 6}" cy="${cy + 4}" r="4" fill="#6ee7b7" />
        <circle cx="${cx + 9}" cy="${cy - 6}" r="3" fill="#f0abfc" />
      `;
    case 'hunter':
      return `
        <circle cx="${cx}" cy="${cy}" r="66" fill="#211206" stroke="${accent}" stroke-width="3" />
        <circle cx="${cx}" cy="${cy}" r="36" fill="none" stroke="${accent}" stroke-width="3.5" />
        <circle cx="${cx}" cy="${cy}" r="16" fill="none" stroke="${accent2}" stroke-width="2.5" />
        <circle cx="${cx}" cy="${cy}" r="5" fill="${accent2}" />
        <path d="M${cx} ${cy - 48} L${cx} ${cy - 24} M${cx} ${cy + 24} L${cx} ${cy + 48} M${cx - 48} ${cy} L${cx - 24} ${cy} M${cx + 24} ${cy} L${cx + 48} ${cy}" stroke="${accent}" stroke-width="3.5" stroke-linecap="round" />
      `;
    default:
      return `
        <circle cx="${cx}" cy="${cy}" r="66" fill="#0c1e24" stroke="${accent}" stroke-width="3" />
        <rect x="${cx - 6}" y="${cy - 4}" width="12" height="44" rx="4" fill="#b45309" />
        <path d="M${cx} ${cy - 44} Q${cx + 22} ${cy - 18} ${cx + 12} ${cy - 2} L${cx - 12} ${cy - 2} Q${cx - 22} ${cy - 18} ${cx} ${cy - 44} Z" fill="${accent2}" />
        <path d="M${cx} ${cy - 30} Q${cx + 10} ${cy - 16} ${cx + 5} ${cy - 4} L${cx - 5} ${cy - 4} Q${cx - 10} ${cy - 16} ${cx} ${cy - 30} Z" fill="#fef08a" />
      `;
  }
}

async function renderLobbyBanner({ gameId, hostName, playerCount, maxPlayers = 16, minPlayers = 4, playerNames = [] }) {
  const chips = playerNames.slice(0, 8).map((name, idx) => {
    const col = idx % 4;
    const row = Math.floor(idx / 4);
    const x = 52 + col * 142;
    const y = 250 + row * 40;
    return `
      <rect x="${x}" y="${y}" width="132" height="30" rx="15" fill="#13172b" fill-opacity="0.88" stroke="#6366f1" stroke-opacity="0.55" stroke-width="1" />
      <text x="${x + 66}" y="${y + 20}" text-anchor="middle" fill="#e2e8f0" font-size="13" font-weight="600" font-family="${FONT}">${escapeXml(clip(name, 14))}</text>
    `;
  }).join('');
  const extraCount = playerNames.length > 8 ? `+${playerNames.length - 8} người khác` : '';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs>
      <linearGradient id="sky" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#050714" />
        <stop offset="50%" stop-color="#141132" />
        <stop offset="100%" stop-color="#2c0b1e" />
      </linearGradient>
      <radialGradient id="moonGlow" cx="80%" cy="30%" r="36%">
        <stop offset="0%" stop-color="#fca5a5" stop-opacity="0.45" />
        <stop offset="45%" stop-color="#ef4444" stop-opacity="0.16" />
        <stop offset="100%" stop-color="#050714" stop-opacity="0" />
      </radialGradient>
      <linearGradient id="borderG" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="#6366f1" />
        <stop offset="50%" stop-color="#ec4899" />
        <stop offset="100%" stop-color="#ef4444" />
      </linearGradient>
    </defs>
    <rect width="${W}" height="${H}" rx="22" fill="url(#sky)" />
    <rect width="${W}" height="${H}" rx="22" fill="url(#moonGlow)" />
    ${starField('#f8fafc')}

    <!-- Giant Blood-Silver Moon -->
    <circle cx="775" cy="130" r="82" fill="#fee2e2" opacity="0.92" />
    <circle cx="752" cy="108" r="18" fill="#fca5a5" opacity="0.35" />
    <circle cx="804" cy="154" r="24" fill="#fca5a5" opacity="0.28" />
    <circle cx="788" cy="96" r="10" fill="#fca5a5" opacity="0.32" />

    <!-- Howling Wolf Crest on Moon -->
    <path d="M742 204 L754 166 L768 144 L782 118 L792 132 L804 128 L794 146 L806 164 L814 204 Z" fill="#110817" />

    ${villageSilhouette('#070612', '#fbbf24', '0.6')}

    <!-- Main Content Overlay Card -->
    <rect x="26" y="26" width="908" height="368" rx="20" fill="none" stroke="url(#borderG)" stroke-opacity="0.65" stroke-width="2" />

    <!-- Badge -->
    <rect x="52" y="52" width="256" height="32" rx="16" fill="#7f1d1d" fill-opacity="0.72" stroke="#f87171" stroke-opacity="0.6" stroke-width="1" />
    <text x="180" y="73" text-anchor="middle" fill="#fecaca" font-size="13.5" font-weight="800" letter-spacing="1.4" font-family="${FONT}">MA SÓI • PHÒNG CHỜ #${escapeXml(gameId)}</text>

    <text x="52" y="138" fill="#ffffff" font-size="44" font-weight="900" font-family="${FONT}">ĐẤU TRƯỜNG MA SÓI</text>
    <text x="52" y="170" fill="#cbd5e1" font-size="17" font-weight="600" font-family="${FONT}">Chủ phòng: ${escapeXml(clip(hostName || 'Host', 24))}  •  Phòng riêng tư tự động khi bắt đầu</text>

    <!-- Player Counter Pill -->
    <rect x="52" y="192" width="224" height="38" rx="10" fill="#1e1b4b" stroke="#818cf8" stroke-opacity="0.7" stroke-width="1.5" />
    <text x="164" y="216" text-anchor="middle" fill="#e0e7ff" font-size="15.5" font-weight="800" font-family="${FONT}">NGƯỜI CHƠI: ${playerCount} / ${maxPlayers}</text>

    <rect x="290" y="192" width="194" height="38" rx="10" fill="#1f1024" stroke="#ec4899" stroke-opacity="0.55" stroke-width="1.5" />
    <text x="387" y="216" text-anchor="middle" fill="#fbcfe8" font-size="14" font-weight="700" font-family="${FONT}">TỐI THIỂU ${minPlayers} NGƯỜI</text>

    ${chips}
    ${extraCount ? `<text x="52" y="352" fill="#94a3b8" font-size="13.5" font-weight="700" font-family="${FONT}">${escapeXml(extraCount)}</text>` : ''}
  </svg>`;

  return renderSvgToPng(svg, W);
}

async function renderPhaseBanner({ phase, round, gameId, aliveCount, deadCount, headline, subline }) {
  const isNight = phase === 'night';
  const safeHead = escapeXml(clip(headline || (isNight ? 'Bóng tối bao trùm ngôi làng...' : 'Bình minh đã ló rạng trên ngôi làng!'), 56));
  const safeSub = escapeXml(clip(subline || (isNight ? 'Ma Sói, Tiên Tri, Bảo Vệ, Phù Thủy & Thợ Săn hãy hành động bí mật!' : 'Thảo luận tìm ra kẻ giả mạo và bỏ phiếu treo cổ!'), 68));

  const skyStops = isNight
    ? `<stop offset="0%" stop-color="#030712" /><stop offset="55%" stop-color="#0f172a" /><stop offset="100%" stop-color="#1e1b4b" />`
    : `<stop offset="0%" stop-color="#1e1b4b" /><stop offset="45%" stop-color="#9a3412" /><stop offset="100%" stop-color="#f59e0b" />`;

  const celestial = isNight
    ? `
      <circle cx="805" cy="118" r="96" fill="#6366f1" opacity="0.16" />
      <circle cx="805" cy="118" r="64" fill="#e2e8f0" />
      <circle cx="786" cy="100" r="14" fill="#cbd5e1" opacity="0.65" />
      <circle cx="826" cy="134" r="19" fill="#cbd5e1" opacity="0.55" />
      ${starField('#f8fafc')}
    `
    : `
      <circle cx="805" cy="150" r="118" fill="#fef08a" opacity="0.22" />
      <circle cx="805" cy="150" r="70" fill="#fde047" />
      <circle cx="805" cy="150" r="56" fill="#fef9c3" />
    `;

  const accent = isNight ? '#818cf8' : '#fbbf24';
  const pillFill = isNight ? '#1e1b4b' : '#7c2d12';
  const pillText = isNight ? `ĐÊM THỨ ${round}  •  VÁN #${gameId}` : `NGÀY THỨ ${round}  •  VÁN #${gameId}`;
  const mainTitle = isNight ? `MÀN ĐÊM BUÔNG XUỐNG` : `BÌNH MINH TRỞ LẠI`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs>
      <linearGradient id="phaseSky" x1="0%" y1="0%" x2="0%" y2="100%">${skyStops}</linearGradient>
    </defs>
    <rect width="${W}" height="${H}" rx="22" fill="url(#phaseSky)" />
    ${celestial}
    ${villageSilhouette(isNight ? '#040711' : '#1c1008', isNight ? '#fef08a' : '#fed7aa', isNight ? '0.68' : '0.35')}

    <rect x="26" y="26" width="908" height="368" rx="20" fill="#060814" fill-opacity="0.46" stroke="${accent}" stroke-opacity="0.65" stroke-width="2" />

    <rect x="52" y="54" width="250" height="34" rx="17" fill="${pillFill}" fill-opacity="0.9" stroke="${accent}" stroke-width="1.2" />
    <text x="177" y="76" text-anchor="middle" fill="#f8fafc" font-size="14" font-weight="800" letter-spacing="1.4" font-family="${FONT}">${escapeXml(pillText)}</text>

    <text x="52" y="148" fill="#ffffff" font-size="44" font-weight="900" font-family="${FONT}">${mainTitle}</text>
    <rect x="52" y="166" width="140" height="4" rx="2" fill="${accent}" />

    <text x="52" y="210" fill="#f8fafc" font-size="20" font-weight="700" font-family="${FONT}">${safeHead}</text>
    <text x="52" y="242" fill="#e2e8f0" font-size="15.5" font-weight="500" font-family="${FONT}">${safeSub}</text>

    <!-- Alive / Dead Counters -->
    <rect x="52" y="294" width="206" height="46" rx="12" fill="#052e16" fill-opacity="0.88" stroke="#22c55e" stroke-opacity="0.7" stroke-width="1.5" />
    <text x="155" y="323" text-anchor="middle" fill="#bbf7d0" font-size="16" font-weight="800" font-family="${FONT}">CÒN SỐNG: ${aliveCount}</text>

    <rect x="276" y="294" width="206" height="46" rx="12" fill="#450a0a" fill-opacity="0.88" stroke="#ef4444" stroke-opacity="0.7" stroke-width="1.5" />
    <text x="379" y="323" text-anchor="middle" fill="#fecaca" font-size="16" font-weight="800" font-family="${FONT}">ĐÃ LOẠI: ${deadCount}</text>
  </svg>`;

  return renderSvgToPng(svg, W);
}

async function renderRoleCard({ role, username, avatarUrl, round, alive = true, extraNote = '' }) {
  const t = ROLE_THEMES[role] || ROLE_THEMES.villager;
  const avatarDataUri = await fetchAvatarDataUri(avatarUrl);
  const initial = escapeXml((String(username || 'P').trim()[0] || 'P').toUpperCase());
  const safeUser = escapeXml(clip(username || 'Người chơi', 24));
  const safeExtra = escapeXml(clip(extraNote, 62));

  const avtLayer = avatarDataUri
    ? `<image href="${avatarDataUri}" x="748" y="64" width="124" height="124" preserveAspectRatio="xMidYMid slice" clip-path="url(#roleAvtClip)" />`
    : `<circle cx="810" cy="126" r="62" fill="${t.pillBg}" /><text x="810" y="144" text-anchor="middle" fill="#ffffff" font-size="48" font-weight="900" font-family="${FONT}">${initial}</text>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="920" height="360" viewBox="0 0 920 360">
    <defs>
      <linearGradient id="rcBg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${t.bg1}" />
        <stop offset="55%" stop-color="${t.bg2}" />
        <stop offset="100%" stop-color="${t.bg3}" />
      </linearGradient>
      <linearGradient id="rcBorder" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${t.accent}" />
        <stop offset="100%" stop-color="${t.accent2}" />
      </linearGradient>
      <clipPath id="roleAvtClip"><circle cx="810" cy="126" r="62" /></clipPath>
    </defs>
    <rect width="920" height="360" rx="22" fill="url(#rcBg)" />
    <rect x="20" y="20" width="880" height="320" rx="18" fill="#070712" fill-opacity="0.62" stroke="url(#rcBorder)" stroke-width="2.5" />

    <!-- Role Crest -->
    ${roleEmblemSvg(role, 126, 178, t.accent, t.accent2)}

    <!-- Faction Pill -->
    <rect x="224" y="54" width="210" height="30" rx="15" fill="${t.pillBg}" stroke="${t.accent}" stroke-width="1.2" />
    <text x="329" y="74" text-anchor="middle" fill="#ffffff" font-size="13" font-weight="800" letter-spacing="1.4" font-family="${FONT}">${escapeXml(t.faction)}</text>

    <text x="224" y="134" fill="#ffffff" font-size="46" font-weight="900" font-family="${FONT}">${escapeXml(t.name)}</text>
    <rect x="224" y="150" width="128" height="4" rx="2" fill="url(#rcBorder)" />

    <text x="224" y="190" fill="#f1f5f9" font-size="16" font-weight="600" font-family="${FONT}">${escapeXml(t.desc1)}</text>
    <text x="224" y="218" fill="#cbd5e1" font-size="14.5" font-weight="500" font-family="${FONT}">${escapeXml(t.desc2)}</text>

    <!-- Avatar & Status -->
    <circle cx="810" cy="126" r="68" fill="none" stroke="url(#rcBorder)" stroke-width="4" />
    ${avtLayer}
    <text x="810" y="220" text-anchor="middle" fill="#f8fafc" font-size="16" font-weight="800" font-family="${FONT}">${safeUser}</text>
    <rect x="742" y="236" width="136" height="28" rx="14" fill="${alive ? '#065f46' : '#7f1d1d'}" />
    <text x="810" y="255" text-anchor="middle" fill="#ffffff" font-size="12.5" font-weight="800" font-family="${FONT}">${alive ? 'CÒN SỐNG' : 'ĐÃ BỊ LOẠI'}</text>

    <!-- Bottom Strip -->
    <rect x="224" y="264" width="490" height="42" rx="10" fill="#0f172a" fill-opacity="0.82" stroke="${t.accent}" stroke-opacity="0.45" stroke-width="1" />
    <text x="244" y="290" fill="#e2e8f0" font-size="14" font-weight="700" font-family="${FONT}">${safeExtra || `Lượt hiện tại: Đêm/Ngày ${round || 1} • Giữ bí mật thẻ vai trò này!`}</text>
  </svg>`;

  return renderSvgToPng(svg, 920);
}

async function renderEliminationCard({ username, avatarUrl, role, causeText, round, phase }) {
  const t = ROLE_THEMES[role] || ROLE_THEMES.villager;
  const avatarDataUri = await fetchAvatarDataUri(avatarUrl);
  const initial = escapeXml((String(username || 'X').trim()[0] || 'X').toUpperCase());
  const safeUser = escapeXml(clip(username || 'Người chơi', 24));
  const safeCause = escapeXml(clip(causeText || 'Đã bị loại khỏi ngôi làng', 52));

  const avtLayer = avatarDataUri
    ? `<image href="${avatarDataUri}" x="96" y="106" width="168" height="168" preserveAspectRatio="xMidYMid slice" clip-path="url(#deadAvtClip)" />`
    : `<circle cx="180" cy="190" r="84" fill="#2b0912" /><text x="180" y="210" text-anchor="middle" fill="#fca5a5" font-size="60" font-weight="900" font-family="${FONT}">${initial}</text>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="380" viewBox="0 0 ${W} 380">
    <defs>
      <linearGradient id="elBg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#09040a" />
        <stop offset="55%" stop-color="#2a0710" />
        <stop offset="100%" stop-color="#111827" />
      </linearGradient>
      <clipPath id="deadAvtClip"><circle cx="180" cy="190" r="84" /></clipPath>
    </defs>
    <rect width="${W}" height="380" rx="22" fill="url(#elBg)" />
    <rect x="24" y="24" width="912" height="332" rx="18" fill="#07050c" fill-opacity="0.65" stroke="#ef4444" stroke-opacity="0.75" stroke-width="2" />

    <!-- Red Cross Vignette Behind Avatar -->
    <circle cx="180" cy="190" r="96" fill="#ef4444" opacity="0.16" />
    <circle cx="180" cy="190" r="88" fill="none" stroke="#ef4444" stroke-width="4.5" />
    ${avtLayer}
    <circle cx="180" cy="190" r="84" fill="#7f1d1d" opacity="0.28" />

    <rect x="312" y="64" width="276" height="32" rx="16" fill="#7f1d1d" stroke="#f87171" stroke-width="1" />
    <text x="450" y="85" text-anchor="middle" fill="#fecaca" font-size="13.5" font-weight="800" letter-spacing="1.4" font-family="${FONT}">${phase === 'night' ? `THƯƠNG VONG ĐÊM ${round}` : `TREO CỔ NGÀY ${round}`}</text>

    <text x="312" y="158" fill="#ffffff" font-size="44" font-weight="900" font-family="${FONT}">${safeUser}</text>
    <text x="312" y="196" fill="#fca5a5" font-size="20" font-weight="700" font-family="${FONT}">${safeCause}</text>

    <rect x="312" y="234" width="380" height="62" rx="14" fill="#111827" stroke="${t.accent}" stroke-width="2" />
    <text x="336" y="260" fill="#94a3b8" font-size="13" font-weight="700" letter-spacing="1" font-family="${FONT}">THÂN PHẬN ĐƯỢC HÉ LỘ</text>
    <text x="336" y="285" fill="#ffffff" font-size="21" font-weight="900" font-family="${FONT}">${escapeXml(t.name)}  •  ${escapeXml(t.faction)}</text>
  </svg>`;

  return renderSvgToPng(svg, W);
}

async function renderVictoryBanner({ gameId, winSide, totalPlayers, survivorsCount, rewardCoins = 50 }) {
  const isWolfWin = winSide === 'Ma Sói';
  const c1 = isWolfWin ? '#1a040a' : '#051a14';
  const c2 = isWolfWin ? '#450a0a' : '#064e3b';
  const accent = isWolfWin ? '#ef4444' : '#34d399';
  const accent2 = isWolfWin ? '#f97316' : '#fbbf24';
  const title = isWolfWin ? 'PHE MA SÓI CHIẾN THẮNG!' : 'PHE DÂN LÀNG CHIẾN THẮNG!';
  const subtitle = isWolfWin
    ? 'Bầy Ma Sói đã hoàn toàn thôn tính ngôi làng trong bóng tối!'
    : 'Bầy Ma Sói đã bị tiêu diệt! Bình yên trở lại với ngôi làng!';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs>
      <linearGradient id="winBg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${c1}" />
        <stop offset="55%" stop-color="${c2}" />
        <stop offset="100%" stop-color="#0f172a" />
      </linearGradient>
      <linearGradient id="winBorder" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="${accent}" />
        <stop offset="100%" stop-color="${accent2}" />
      </linearGradient>
    </defs>
    <rect width="${W}" height="${H}" rx="22" fill="url(#winBg)" />
    ${starField(accent2)}
    ${villageSilhouette('#05070e', accent2, '0.7')}

    <rect x="26" y="26" width="908" height="368" rx="20" fill="#05070f" fill-opacity="0.58" stroke="url(#winBorder)" stroke-width="3" />

    <rect x="330" y="56" width="300" height="34" rx="17" fill="${c2}" stroke="${accent2}" stroke-width="1.5" />
    <text x="480" y="78" text-anchor="middle" fill="#fef9c3" font-size="14" font-weight="800" letter-spacing="1.6" font-family="${FONT}">KẾT THÚC VÁN MA SÓI #${escapeXml(gameId)}</text>

    <text x="480" y="160" text-anchor="middle" fill="#ffffff" font-size="44" font-weight="900" font-family="${FONT}">${title}</text>
    <rect x="350" y="180" width="260" height="5" rx="2.5" fill="url(#winBorder)" />

    <text x="480" y="226" text-anchor="middle" fill="#f1f5f9" font-size="19" font-weight="600" font-family="${FONT}">${subtitle}</text>

    <rect x="132" y="278" width="212" height="54" rx="12" fill="#0f172a" stroke="${accent}" stroke-width="1.5" />
    <text x="238" y="311" text-anchor="middle" fill="#f8fafc" font-size="16" font-weight="800" font-family="${FONT}">TỔNG NGƯỜI CHƠI: ${totalPlayers}</text>

    <rect x="374" y="278" width="212" height="54" rx="12" fill="#0f172a" stroke="${accent2}" stroke-width="1.5" />
    <text x="480" y="311" text-anchor="middle" fill="#fef08a" font-size="16" font-weight="800" font-family="${FONT}">SỐNG SÓT: ${survivorsCount}</text>

    <rect x="616" y="278" width="212" height="54" rx="12" fill="#0f172a" stroke="#22c55e" stroke-width="1.5" />
    <text x="722" y="311" text-anchor="middle" fill="#86efac" font-size="16" font-weight="800" font-family="${FONT}">THƯỞNG: +${rewardCoins} COIN</text>
  </svg>`;

  return renderSvgToPng(svg, W);
}

module.exports = {
  ROLE_THEMES,
  renderLobbyBanner,
  renderPhaseBanner,
  renderRoleCard,
  renderEliminationCard,
  renderVictoryBanner
};
