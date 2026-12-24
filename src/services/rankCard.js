'use strict';

const { Resvg } = require('@resvg/resvg-js');

const RANK_THEMES = {
  kosmos: { name: 'Kosmos Violet', bg1: '#090915', bg2: '#15102b', accent: '#8b5cf6', accent2: '#38bdf8' },
  cyber: { name: 'Cyber Cyan', bg1: '#050c18', bg2: '#0b2239', accent: '#06b6d4', accent2: '#34d399' },
  gold: { name: 'Royal Gold', bg1: '#120e07', bg2: '#271c09', accent: '#f59e0b', accent2: '#fde047' },
  emerald: { name: 'Emerald Glow', bg1: '#06130e', bg2: '#0c291f', accent: '#10b981', accent2: '#38bdf8' },
  crimson: { name: 'Crimson Rose', bg1: '#16070c', bg2: '#2c0b16', accent: '#f43f5e', accent2: '#fb923c' }
};

function escXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

async function fetchAvatarDataUri(url) {
  if (!url) return null;
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(t);
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') || 'image/png';
    const buf = Buffer.from(await res.arrayBuffer());
    return `data:${ct.split(';')[0]};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

/**
 * Render Thẻ Rank PNG độ phân giải cao (920×280) phong cách GZW Kosmos bằng @resvg/resvg-js.
 */
async function renderRankCardPng({
  username,
  displayName,
  avatarUrl,
  rank,
  totalRanked,
  level,
  xp,
  neededXp,
  totalXp,
  chatCount = 0,
  voiceHours = 0,
  multiplier = 1,
  themeKey = 'kosmos',
  customAccent = null,
  guildName = 'GZW Community'
}) {
  const t = RANK_THEMES[themeKey] || RANK_THEMES.kosmos;
  const accent = /^#[0-9a-fA-F]{6}$/.test(String(customAccent || '')) ? customAccent : t.accent;
  const accent2 = t.accent2;

  const pct = neededXp > 0 ? Math.max(0, Math.min(100, Math.round((xp / neededXp) * 100))) : 100;
  const barWidth = 596;
  const fillWidth = Math.max(18, Math.round((barWidth * pct) / 100));

  const safeDisplay = escXml(String(displayName || username || 'Member').slice(0, 22));
  const safeUser = escXml(`@${String(username || 'user').slice(0, 24)}`);
  const safeGuild = escXml(String(guildName || 'GZW Community').slice(0, 26));
  const avatarUri = await fetchAvatarDataUri(avatarUrl);
  const multBadge = multiplier && multiplier !== 1
    ? `<rect x="758" y="28" width="128" height="32" rx="16" fill="${accent}" fill-opacity="0.22" stroke="${accent}" stroke-opacity="0.65"/>
       <text x="822" y="49" text-anchor="middle" font-family="sans-serif" font-size="14" font-weight="700" fill="#ffffff">BOOST x${multiplier}</text>`
    : '';

  const svg = `
  <svg xmlns="http://www.w3.org/2000/svg" width="920" height="280" viewBox="0 0 920 280">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${t.bg1}"/>
        <stop offset="100%" stop-color="${t.bg2}"/>
      </linearGradient>
      <linearGradient id="barGrad" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="${accent}"/>
        <stop offset="100%" stop-color="${accent2}"/>
      </linearGradient>
      <radialGradient id="glow1" cx="0.16" cy="0.5" r="0.35">
        <stop offset="0%" stop-color="${accent}" stop-opacity="0.32"/>
        <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="glow2" cx="0.88" cy="0.2" r="0.36">
        <stop offset="0%" stop-color="${accent2}" stop-opacity="0.22"/>
        <stop offset="100%" stop-color="${accent2}" stop-opacity="0"/>
      </radialGradient>
      <clipPath id="avatarClip"><circle cx="136" cy="140" r="82"/></clipPath>
    </defs>

    <rect x="0" y="0" width="920" height="280" rx="28" fill="url(#bg)"/>
    <rect x="0" y="0" width="920" height="280" rx="28" fill="url(#glow1)"/>
    <rect x="0" y="0" width="920" height="280" rx="28" fill="url(#glow2)"/>
    <rect x="12" y="12" width="896" height="256" rx="22" fill="#0b0d18" fill-opacity="0.58" stroke="#ffffff" stroke-opacity="0.11" stroke-width="1.5"/>

    <!-- Avatar Ring -->
    <circle cx="136" cy="140" r="88" fill="none" stroke="url(#barGrad)" stroke-width="5"/>
    <circle cx="136" cy="140" r="82" fill="#181b2c"/>
    ${avatarUri
      ? `<image href="${avatarUri}" x="54" y="58" width="164" height="164" clip-path="url(#avatarClip)" preserveAspectRatio="xMidYMid slice"/>`
      : `<text x="136" y="158" text-anchor="middle" font-family="sans-serif" font-size="60" font-weight="800" fill="#ffffff">${safeDisplay.charAt(0).toUpperCase()}</text>`
    }

    <!-- Brand & Booster pill -->
    <text x="262" y="49" font-family="sans-serif" font-size="13" font-weight="700" letter-spacing="2" fill="${accent2}">GZW LEVELING • ${safeGuild.toUpperCase()}</text>
    ${multBadge}

    <!-- Username -->
    <text x="262" y="96" font-family="sans-serif" font-size="34" font-weight="800" fill="#ffffff">${safeDisplay}</text>
    <text x="262" y="122" font-family="sans-serif" font-size="16" font-weight="500" fill="#94a3b8">${safeUser}</text>

    <!-- Stat Badges -->
    <rect x="262" y="138" width="136" height="46" rx="12" fill="#ffffff" fill-opacity="0.05" stroke="#ffffff" stroke-opacity="0.09"/>
    <text x="278" y="156" font-family="sans-serif" font-size="11" font-weight="700" fill="#94a3b8">HẠNG SERVER</text>
    <text x="278" y="176" font-family="sans-serif" font-size="19" font-weight="800" fill="#ffffff">#${rank} <tspan font-size="12" fill="#64748b">/ ${Math.max(rank, totalRanked || 1)}</tspan></text>

    <rect x="410" y="138" width="130" height="46" rx="12" fill="${accent}" fill-opacity="0.16" stroke="${accent}" stroke-opacity="0.45"/>
    <text x="426" y="156" font-family="sans-serif" font-size="11" font-weight="700" fill="${accent2}">CẤP ĐỘ</text>
    <text x="426" y="176" font-family="sans-serif" font-size="20" font-weight="800" fill="#ffffff">LV. ${level}</text>

    <rect x="552" y="138" width="146" height="46" rx="12" fill="#ffffff" fill-opacity="0.05" stroke="#ffffff" stroke-opacity="0.09"/>
    <text x="568" y="156" font-family="sans-serif" font-size="11" font-weight="700" fill="#94a3b8">CHAT / VOICE</text>
    <text x="568" y="176" font-family="sans-serif" font-size="16" font-weight="700" fill="#e2e8f0">${Number(chatCount).toLocaleString('en-US')} • ${Number(voiceHours).toFixed(1)}h</text>

    <rect x="710" y="138" width="148" height="46" rx="12" fill="#ffffff" fill-opacity="0.05" stroke="#ffffff" stroke-opacity="0.09"/>
    <text x="726" y="156" font-family="sans-serif" font-size="11" font-weight="700" fill="#94a3b8">TỔNG XP</text>
    <text x="726" y="176" font-family="sans-serif" font-size="16" font-weight="700" fill="#e2e8f0">${Number(totalXp).toLocaleString('en-US')}</text>

    <!-- Progress bar -->
    <text x="262" y="210" font-family="sans-serif" font-size="13" font-weight="600" fill="#cbd5e1">Tiến độ lên Level ${level + 1}</text>
    <text x="858" y="210" text-anchor="end" font-family="sans-serif" font-size="13" font-weight="700" fill="#ffffff">${Number(xp).toLocaleString('en-US')} / ${Number(neededXp).toLocaleString('en-US')} XP (${pct}%)</text>
    <rect x="262" y="220" width="${barWidth}" height="20" rx="10" fill="#ffffff" fill-opacity="0.08"/>
    <rect x="262" y="220" width="${fillWidth}" height="20" rx="10" fill="url(#barGrad)"/>

    <text x="858" y="258" text-anchor="end" font-family="sans-serif" font-size="11" font-weight="600" fill="#64748b">Powered By HQMT - GZW Team</text>
  </svg>`;

  const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: 920 } });
  return resvg.render().asPng();
}

module.exports = {
  RANK_THEMES,
  renderRankCardPng
};
