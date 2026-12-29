'use strict';

/**
 * GZW Media Studio — Tự động xuất Video, Ảnh động (GIF / Animated WebP / MP4)
 * Hỗ trợ 18+ nền tảng: TikTok, YouTube, Facebook Reels/Watch, Instagram Reels, X/Twitter,
 * Threads, Reddit, Bilibili, Twitch, Pinterest, Vimeo, Douyin, Tenor, Klipy, Giphy, Imgur,
 * RedGIFs và mọi đường link ảnh/GIF/MP4 trực tiếp.
 * Bản quyền thuộc về HQMT • GZW Team
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile, spawnSync } = require('child_process');
const {
  AttachmentBuilder,
  ContainerBuilder,
  TextDisplayBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags
} = require('discord.js');
const db = require('../database/db');

db.exec(`
  CREATE TABLE IF NOT EXISTS video_dl_settings (
    guildId TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 1,
    disabledChannelsJson TEXT NOT NULL DEFAULT '[]',
    updatedAt INTEGER NOT NULL DEFAULT 0
  );
`);

const PLATFORM_META = {
  tiktok: { name: 'TikTok', emoji: '🎵', color: 0xfe2c55 },
  youtube: { name: 'YouTube', emoji: '▶️', color: 0xef4444 },
  instagram: { name: 'Instagram Reels', emoji: '📸', color: 0xe1306c },
  facebook: { name: 'Facebook Reels', emoji: '📘', color: 0x1877f2 },
  twitter: { name: 'X / Twitter', emoji: '✖️', color: 0x38bdf8 },
  threads: { name: 'Threads', emoji: '🧵', color: 0x94a3b8 },
  reddit: { name: 'Reddit', emoji: '🤖', color: 0xff4500 },
  bilibili: { name: 'Bilibili', emoji: '📺', color: 0x00a1d6 },
  twitch: { name: 'Twitch Clips', emoji: '🟣', color: 0x9146ff },
  pinterest: { name: 'Pinterest', emoji: '📌', color: 0xe60023 },
  vimeo: { name: 'Vimeo', emoji: '🎞️', color: 0x1ab7ea },
  douyin: { name: 'Douyin', emoji: '🎶', color: 0xa855f7 },
  tenor: { name: 'Tenor GIF', emoji: '🎞️', color: 0x22d3ee },
  klipy: { name: 'Klipy GIF', emoji: '✨', color: 0xf472b6 },
  giphy: { name: 'Giphy GIF', emoji: '🎨', color: 0x10b981 },
  imgur: { name: 'Imgur', emoji: '🖼️', color: 0x22c55e },
  redgifs: { name: 'GIF / Clip', emoji: '🎬', color: 0x8b5cf6 },
  direct: { name: 'Media / GIF', emoji: '🖼️', color: 0x818cf8 }
};

// Dùng [^\s<>]+ để hỗ trợ 100% URL có dấu tiếng Việt (vd: tenor.com/view/chào-cậu-gif-...)
const VIDEO_PATTERNS = [
  { platform: 'tiktok', re: /https?:\/\/(?:www\.|m\.|vm\.|vt\.)?tiktok\.com\/[^\s<>]+/i },
  { platform: 'youtube', re: /https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:shorts\/[A-Za-z0-9_-]+|watch\?[^\s<>]*v=[A-Za-z0-9_-]+)|youtu\.be\/[A-Za-z0-9_-]{6,15})[^\s<>]*/i },
  { platform: 'instagram', re: /https?:\/\/(?:www\.|m\.)?(?:instagram\.com|ddinstagram\.com|instagr\.am)\/(?:(?:[A-Za-z0-9_.]+\/)?(?:reel|reels|p|tv)\/[^\s<>]+|share\/[^\s<>]+)/i },
  { platform: 'facebook', re: /https?:\/\/(?:www\.|m\.|mbasic\.|web\.)?(?:facebook\.com\/(?:reel|reels|watch|video\.php|share\/[rvp]|[^/\s<>]+\/videos\/)[^\s<>]+|fb\.watch\/[^\s<>]+)/i },
  { platform: 'twitter', re: /https?:\/\/(?:www\.|mobile\.)?(?:twitter\.com|x\.com|fxtwitter\.com|vxtwitter\.com)\/[^/\s<>]+\/status\/\d+[^\s<>]*/i },
  { platform: 'threads', re: /https?:\/\/(?:www\.)?threads\.(?:net|com)\/@?[^/\s<>]+\/post\/[^\s<>]+/i },
  { platform: 'reddit', re: /https?:\/\/(?:www\.|old\.|m\.)?(?:reddit\.com\/r\/[^/\s<>]+\/comments\/[^\s<>]+|v\.redd\.it\/[^\s<>]+)/i },
  { platform: 'bilibili', re: /https?:\/\/(?:www\.|m\.)?(?:bilibili\.com\/video\/[^\s<>]+|b23\.tv\/[^\s<>]+)/i },
  { platform: 'twitch', re: /https?:\/\/(?:clips\.twitch\.tv\/[^\s<>]+|(?:www\.)?twitch\.tv\/[^/\s<>]+\/clip\/[^\s<>]+)/i },
  { platform: 'pinterest', re: /https?:\/\/(?:www\.)?(?:pinterest\.[a-z.]+\/pin\/[^\s<>]+|pin\.it\/[^\s<>]+)/i },
  { platform: 'vimeo', re: /https?:\/\/(?:www\.)?vimeo\.com\/\d+[^\s<>]*/i },
  { platform: 'douyin', re: /https?:\/\/(?:v\.|www\.)?douyin\.com\/[^\s<>]+/i },
  // GIF & Animated Media Platforms
  { platform: 'tenor', re: /https?:\/\/(?:www\.|media\d*\.|c\.)?tenor\.com\/(?:view|gif|m)\/[^\s<>]+/i },
  { platform: 'klipy', re: /https?:\/\/(?:www\.|static\.)?klipy\.com\/(?:gifs|clips|stickers|memes)\/[^\s<>]+/i },
  { platform: 'giphy', re: /https?:\/\/(?:www\.|media\d*\.)?giphy\.com\/(?:gifs|media|clips|stickers)\/[^\s<>]+|https?:\/\/gph\.is\/[^\s<>]+/i },
  { platform: 'imgur', re: /https?:\/\/(?:www\.|m\.|i\.)?imgur\.com\/(?:gallery\/|a\/)?[^\s<>]+/i },
  { platform: 'redgifs', re: /https?:\/\/(?:www\.)?redgifs\.com\/watch\/[^\s<>]+/i },
  // Direct animated/video/image URLs from external sites (không lặp CDN Discord)
  { platform: 'direct', re: /https?:\/\/(?!(?:cdn\.discordapp\.com|media\.discordapp\.net)\/)[^\s<>]+\.(?:gif|gifv|mp4|webm|mov|webp|apng)(?:\?[^\s<>]*)?/i }
];

const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';
const MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

const USER_COOLDOWN_MS = 5_000;
const MAX_CONCURRENT_PER_GUILD = 3;
const userCooldowns = new Map();
const activeGuildDownloads = new Map();
let cachedSystemYtDlp;

setInterval(() => {
  const now = Date.now();
  for (const [k, ts] of userCooldowns) {
    if (now - ts > USER_COOLDOWN_MS * 4) userCooldowns.delete(k);
  }
}, 5 * 60_000).unref();

function formatCompactCount(num) {
  const n = Number(num || 0);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(Math.floor(n));
}

function safeEncodeUrl(raw) {
  try {
    return new URL(raw).href;
  } catch {
    try { return encodeURI(raw); } catch { return raw; }
  }
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    })
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function unescapeJsonUrl(str) {
  return decodeHtmlEntities(String(str || ''))
    .replace(/\\\//g, '/')
    .replace(/\\u0025/gi, '%')
    .replace(/\\u0026/gi, '&')
    .replace(/\\u003d/gi, '=')
    .replace(/\\u002f/gi, '/');
}

function getSettings(guildId) {
  const row = db.prepare('SELECT * FROM video_dl_settings WHERE guildId = ?').get(guildId);
  if (!row) {
    return { guildId, enabled: true, disabledChannels: [] };
  }
  let disabledChannels = [];
  try { disabledChannels = JSON.parse(row.disabledChannelsJson || '[]'); } catch { disabledChannels = []; }
  return {
    guildId,
    enabled: Boolean(row.enabled),
    disabledChannels: Array.isArray(disabledChannels) ? disabledChannels : []
  };
}

function saveSettings(guildId, { enabled, disabledChannels }) {
  const cur = getSettings(guildId);
  const nextEnabled = typeof enabled === 'boolean' ? enabled : cur.enabled;
  const nextDisabled = Array.isArray(disabledChannels) ? [...new Set(disabledChannels)] : cur.disabledChannels;
  db.prepare(`
    INSERT INTO video_dl_settings (guildId, enabled, disabledChannelsJson, updatedAt)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(guildId) DO UPDATE SET
      enabled = excluded.enabled,
      disabledChannelsJson = excluded.disabledChannelsJson,
      updatedAt = excluded.updatedAt
  `).run(guildId, nextEnabled ? 1 : 0, JSON.stringify(nextDisabled), Date.now());
  return getSettings(guildId);
}

function extractVideoLink(content) {
  const text = String(content || '');
  if (!text || !text.includes('http')) return null;
  const stripped = text.replace(/<https?:\/\/[^>]+>/gi, ' ');
  for (const { platform, re } of VIDEO_PATTERNS) {
    const m = re.exec(stripped);
    if (m) {
      const url = m[0].replace(/[),.;!?'"]+$/, '');
      return { platform, url };
    }
  }
  return null;
}

function getTmpVideoDir() {
  const dir = path.join(process.cwd(), 'data', 'tmp', 'video');
  try { fs.mkdirSync(dir, { recursive: true }); } catch { /* bỏ qua */ }
  return dir;
}

function getMaxUploadBytes(guild) {
  const tier = Number(guild?.premiumTier || 0);
  if (tier >= 2) return 24 * 1024 * 1024;
  return Math.floor(9.5 * 1024 * 1024);
}

function resolveFfmpegBin() {
  try {
    const p = require('ffmpeg-static');
    if (p && fs.existsSync(p)) return p;
  } catch { /* bỏ qua */ }
  const local = path.join(process.cwd(), 'data', 'bin', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
  if (fs.existsSync(local)) return local;
  return null;
}

function resolveYtDlpBin() {
  const local = path.join(process.cwd(), 'data', 'bin', process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
  if (fs.existsSync(local)) return local;
  if (cachedSystemYtDlp === undefined) {
    const bin = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
    try {
      const check = spawnSync(bin, ['--version'], { timeout: 3000, stdio: 'ignore' });
      cachedSystemYtDlp = check.status === 0 ? bin : null;
    } catch {
      cachedSystemYtDlp = null;
    }
  }
  return cachedSystemYtDlp;
}

function detectExtensionFromContentType(contentType, fallbackUrl = '') {
  const ct = String(contentType || '').toLowerCase();
  if (ct.includes('image/gif')) return '.gif';
  if (ct.includes('image/webp')) return '.webp';
  if (ct.includes('image/apng')) return '.apng';
  if (ct.includes('image/png')) return '.png';
  if (ct.includes('image/jpeg') || ct.includes('image/jpg')) return '.jpg';
  if (ct.includes('video/mp4')) return '.mp4';
  if (ct.includes('video/webm')) return '.webm';
  if (ct.includes('video/quicktime')) return '.mov';

  const cleanPath = String(fallbackUrl || '').split('?')[0].toLowerCase();
  for (const ext of ['.gif', '.mp4', '.webm', '.mov', '.webp', '.apng', '.png', '.jpg', '.jpeg']) {
    if (cleanPath.endsWith(ext)) return ext === '.jpeg' ? '.jpg' : ext;
  }
  return null;
}

function isValidMediaBuffer(buf, ext) {
  if (!buf || buf.length < 64) return false;
  // Chặn trang HTML lỗi ngụy trang thành file media
  const head = buf.subarray(0, 64).toString('utf8').trimStart().toLowerCase();
  if (head.startsWith('<!doctype') || head.startsWith('<html') || head.startsWith('{"error')) return false;
  if (ext === '.gif') {
    const sig = buf.subarray(0, 6).toString('ascii');
    return sig === 'GIF89a' || sig === 'GIF87a';
  }
  return true;
}

async function downloadMediaBuffer(mediaUrl, platform, maxBytes, { referer = '', meta = {} } = {}) {
  try {
    const encoded = safeEncodeUrl(mediaUrl);
    const headers = {
      'User-Agent': BROWSER_UA,
      Accept: '*/*'
    };
    if (referer) headers.Referer = safeEncodeUrl(referer);

    const res = await fetch(encoded, { headers, redirect: 'follow', signal: AbortSignal.timeout(22_000) });
    if (!res.ok) return null;

    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html') || ct.includes('application/json') || ct.includes('text/plain')) return null;

    const contentLen = Number(res.headers.get('content-length') || 0);
    if (contentLen > maxBytes) return null;

    const ext = detectExtensionFromContentType(ct, res.url || mediaUrl);
    if (!ext) return null;

    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > maxBytes) return null;
    if (!isValidMediaBuffer(buf, ext)) return null;

    const name = `gzw-${platform}${ext}`;
    return {
      files: [new AttachmentBuilder(buf, { name })],
      fileNames: [name],
      meta,
      cleanup: () => {}
    };
  } catch {
    return null;
  }
}

function buildMediaCardPayload({ platform, url, files, fileNames, meta = {} }) {
  const pInfo = PLATFORM_META[platform] || { name: 'Media', emoji: '🎬', color: 0x818cf8 };
  const authorName = String(meta.author || '').trim();
  const handle = String(meta.handle || '').replace(/^@+/, '').trim();
  const title = String(meta.title || '').replace(/\s+/g, ' ').trim().slice(0, 200);

  const headerParts = [];
  if (authorName && handle && authorName.toLowerCase() !== handle.toLowerCase()) {
    headerParts.push(`${pInfo.emoji} **${authorName}** (\`@${handle}\`)`);
  } else if (authorName) {
    headerParts.push(`${pInfo.emoji} **${authorName}**`);
  } else if (handle) {
    headerParts.push(`${pInfo.emoji} **@${handle}**`);
  } else {
    headerParts.push(`${pInfo.emoji} **GZW ${pInfo.name} Media**`);
  }
  if (title) headerParts.push(title);

  const statBits = [];
  const likes = formatCompactCount(meta.likes);
  const comments = formatCompactCount(meta.comments);
  const shares = formatCompactCount(meta.shares);
  const views = formatCompactCount(meta.views);
  if (likes) statBits.push(`❤️ **${likes}**`);
  if (comments) statBits.push(`💬 **${comments}**`);
  if (shares) statBits.push(`🔁 **${shares}**`);
  if (views) statBits.push(`👁️ **${views}**`);

  const safeLink = safeEncodeUrl(url);
  const footerLines = [
    `🔗 [Mở trên ${pInfo.name}](${safeLink}) · **GZW Media Studio**`,
    ...(statBits.length ? [statBits.join('   ')] : [])
  ];

  const gallery = new MediaGalleryBuilder().addItems(
    fileNames.map((name) => new MediaGalleryItemBuilder().setURL(`attachment://${name}`))
  );

  const btnRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setStyle(ButtonStyle.Link)
      .setLabel(`Mở trên ${pInfo.name}`.slice(0, 80))
      .setEmoji('🔗')
      .setURL(safeLink)
  );

  const container = new ContainerBuilder()
    .setAccentColor(pInfo.color)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(headerParts.join('\n')))
    .addMediaGalleryComponents(gallery)
    .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true))
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(footerLines.join('\n')))
    .addActionRowComponents(btnRow);

  return {
    components: [container],
    files,
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { repliedUser: false }
  };
}

// =====================================================================
// EXTRACTOR 1: DIRECT MEDIA / GIF / WEBP / MP4
// =====================================================================
async function fetchDirectMedia(url, platform, maxBytes) {
  let targetUrl = url;
  if (/\.gifv(?:\?|$)/i.test(targetUrl)) {
    targetUrl = targetUrl.replace(/\.gifv/i, '.mp4');
  }
  return downloadMediaBuffer(targetUrl, platform, maxBytes);
}

// =====================================================================
// EXTRACTOR 2: GIF & ANIMATED PAGES (TENOR, KLIPY, GIPHY, IMGUR, PINTEREST)
// =====================================================================
function extractMetaTag(html, propName) {
  const re1 = new RegExp(`<meta[^>]+(?:property|name)=["']${propName}["'][^>]+content=["']([^"']+)["']`, 'i');
  const re2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${propName}["']`, 'i');
  const m = re1.exec(html) || re2.exec(html);
  return m ? decodeHtmlEntities(m[1]).trim() : '';
}

async function fetchGifOrAnimatedPage(url, platform, maxBytes) {
  // Fast-path Giphy by ID
  if (platform === 'giphy') {
    const idMatch = /giphy\.com\/(?:gifs|clips)\/(?:[^/\s<>]*-)?([A-Za-z0-9]{8,24})/i.exec(url)
      || /media\d*\.giphy\.com\/media\/([A-Za-z0-9]{8,24})/i.exec(url);
    if (idMatch) {
      const gid = idMatch[1];
      for (const cand of [
        `https://media.giphy.com/media/${gid}/giphy.gif`,
        `https://i.giphy.com/media/${gid}/giphy.gif`,
        `https://media.giphy.com/media/${gid}/giphy.mp4`
      ]) {
        const res = await downloadMediaBuffer(cand, 'giphy', maxBytes, { referer: url });
        if (res) return res;
      }
    }
  }

  // Fast-path Imgur .gifv / direct ID
  if (platform === 'imgur' && /\.gifv(?:\?|$)/i.test(url)) {
    const res = await downloadMediaBuffer(url.replace(/\.gifv/i, '.mp4'), 'imgur', maxBytes);
    if (res) return res;
  }

  try {
    const res = await fetch(safeEncodeUrl(url), {
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7'
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(12_000)
    });
    if (!res.ok) return null;

    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct.startsWith('image/') || ct.startsWith('video/')) {
      return downloadMediaBuffer(res.url || url, platform, maxBytes);
    }

    const html = await res.text();
    const title = extractMetaTag(html, 'og:title') || extractMetaTag(html, 'twitter:title');
    const candidates = [];
    const pushCand = (u) => {
      if (!u) return;
      const clean = unescapeJsonUrl(u).trim();
      if (/^https?:\/\//i.test(clean) && !candidates.includes(clean)) candidates.push(clean);
    };

    // 1) Tenor specific animated URLs (ưu tiên .gif chuẩn để tự lặp trên Discord, sau đó .mp4)
    if (platform === 'tenor') {
      const tenorGifs = html.match(/https?:\/\/media\d*\.tenor\.com\/[^"'\\\s<>]+\.gif(?:\?[^"'\\\s<>]*)?/gi) || [];
      tenorGifs.forEach(pushCand);
      const tenorMp4s = html.match(/https?:\/\/media\d*\.tenor\.com\/[^"'\\\s<>]+\.mp4(?:\?[^"'\\\s<>]*)?/gi) || [];
      tenorMp4s.forEach(pushCand);
    }

    // 2) Klipy specific animated URLs (static.klipy.com .gif / .mp4 / .webp)
    if (platform === 'klipy') {
      const klipyAssets = html.match(/https?:\/\/static\.klipy\.com\/[^"'\\\s<>]+\.(?:gif|mp4|webp)(?:\?[^"'\\\s<>]*)?/gi) || [];
      // Ưu tiên gif -> mp4 -> webp
      klipyAssets.filter((u) => /\.gif/i.test(u)).forEach(pushCand);
      klipyAssets.filter((u) => /\.mp4/i.test(u)).forEach(pushCand);
      klipyAssets.filter((u) => /\.webp/i.test(u)).forEach(pushCand);
    }

    // 3) Pinterest video / gif URLs
    if (platform === 'pinterest') {
      const pinVids = html.match(/https?:\/\/v1\.pinimg\.com\/videos\/[^"'\\\s<>]+\.mp4(?:\?[^"'\\\s<>]*)?/gi) || [];
      pinVids.forEach(pushCand);
      const pinGifs = html.match(/https?:\/\/i\.pinimg\.com\/originals\/[^"'\\\s<>]+\.(?:gif|webp|jpg|png)/gi) || [];
      pinGifs.forEach(pushCand);
    }

    // 4) Generic OG / Twitter / JSON-LD / <source> tags
    pushCand(extractMetaTag(html, 'og:video:secure_url'));
    pushCand(extractMetaTag(html, 'og:video:url'));
    pushCand(extractMetaTag(html, 'og:video'));
    pushCand(extractMetaTag(html, 'twitter:player:stream'));
    pushCand(extractMetaTag(html, 'og:image:secure_url'));
    pushCand(extractMetaTag(html, 'og:image'));
    pushCand(extractMetaTag(html, 'twitter:image'));

    const contentUrlMatches = html.match(/"contentUrl"\s*:\s*"(https?:[^"]+)"/gi) || [];
    for (const m of contentUrlMatches) {
      const inner = /"contentUrl"\s*:\s*"(https?:[^"]+)"/i.exec(m);
      if (inner) pushCand(inner[1]);
    }
    const sourceMatches = html.match(/<source[^>]+src=["'](https?:[^"']+)["']/gi) || [];
    for (const m of sourceMatches) {
      const inner = /src=["'](https?:[^"']+)["']/i.exec(m);
      if (inner) pushCand(inner[1]);
    }

    // Thử tải ứng viên theo thứ tự ưu tiên (animated gif/mp4 trước ảnh tĩnh)
    const prioritized = [
      ...candidates.filter((u) => /\.(?:gif|mp4|webm|webp)(?:\?|$)/i.test(u)),
      ...candidates.filter((u) => !/\.(?:gif|mp4|webm|webp)(?:\?|$)/i.test(u))
    ];

    for (const cand of prioritized.slice(0, 8)) {
      const downloaded = await downloadMediaBuffer(cand, platform, maxBytes, {
        referer: res.url || url,
        meta: { title }
      });
      if (downloaded) return downloaded;
    }
    return null;
  } catch {
    return null;
  }
}

// =====================================================================
// EXTRACTOR 3: TIKTOK / DOUYIN (TIKWM)
// =====================================================================
async function fetchTikTokViaTikWm(url, maxBytes) {
  try {
    const apiUrl = `https://www.tikwm.com/api/?url=${encodeURIComponent(url)}`;
    const res = await fetch(apiUrl, {
      headers: { 'User-Agent': BROWSER_UA },
      signal: AbortSignal.timeout(12_000)
    });
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    const data = json?.data;
    if (!data) return null;

    const meta = {
      author: data.author?.nickname || data.author?.unique_id || '',
      handle: data.author?.unique_id || '',
      title: data.title || '',
      likes: data.digg_count || 0,
      comments: data.comment_count || 0,
      shares: data.share_count || 0,
      views: data.play_count || 0
    };

    if (Array.isArray(data.images) && data.images.length > 0 && !data.duration) {
      const files = [];
      const fileNames = [];
      for (let i = 0; i < Math.min(4, data.images.length); i++) {
        const imgRes = await fetch(data.images[i], { signal: AbortSignal.timeout(10_000) }).catch(() => null);
        if (!imgRes || !imgRes.ok) continue;
        const buf = Buffer.from(await imgRes.arrayBuffer());
        if (buf.length > 0 && buf.length <= maxBytes) {
          const name = `gzw-tiktok-${i + 1}.jpg`;
          files.push(new AttachmentBuilder(buf, { name }));
          fileNames.push(name);
        }
      }
      return files.length ? { files, fileNames, meta, cleanup: () => {} } : null;
    }

    const playUrl = data.play || data.wmplay;
    if (!playUrl || !/^https?:\/\//i.test(playUrl)) return null;
    return downloadMediaBuffer(playUrl, 'tiktok', maxBytes, { meta });
  } catch {
    return null;
  }
}

// =====================================================================
// EXTRACTOR 4: FACEBOOK REELS / WATCH / SHARE (MULTI-LAYER)
// =====================================================================
function extractFbVideoUrlsFromHtml(html, targetVideoId = '') {
  const found = [];
  const pushUrl = (raw) => {
    const u = unescapeJsonUrl(raw);
    if (/^https?:\/\//i.test(u) && !found.includes(u)) found.push(u);
  };
  const patterns = [
    /"browser_native_sd_url"\s*:\s*"(https?:[^"]+)"/gi,
    /"playable_url"\s*:\s*"(https?:[^"]+)"/gi,
    /"sd_src"\s*:\s*"(https?:[^"]+)"/gi,
    /"sd_src_no_ratelimit"\s*:\s*"(https?:[^"]+)"/gi,
    /"browser_native_hd_url"\s*:\s*"(https?:[^"]+)"/gi,
    /"playable_url_quality_hd"\s*:\s*"(https?:[^"]+)"/gi,
    /"hd_src"\s*:\s*"(https?:[^"]+)"/gi,
    /"hd_src_no_ratelimit"\s*:\s*"(https?:[^"]+)"/gi
  ];

  // Nếu biết ID của Reel/Video (vd: 1680803466864580), ưu tiên quét khối JSON chứa đúng ID đó trước!
  if (targetVideoId) {
    const idx = html.indexOf(`"${targetVideoId}"`);
    if (idx !== -1) {
      const slice = html.slice(Math.max(0, idx - 4000), Math.min(html.length, idx + 12000));
      for (const re of patterns) {
        let m;
        while ((m = re.exec(slice)) !== null) pushUrl(m[1]);
      }
    }
  }

  for (const re of patterns) {
    let m;
    while ((m = re.exec(html)) !== null) pushUrl(m[1]);
  }
  const ogVid = extractMetaTag(html, 'og:video:secure_url') || extractMetaTag(html, 'og:video');
  if (ogVid && /^https?:\/\//i.test(ogVid) && !found.includes(ogVid)) found.push(ogVid);
  return found;
}

async function fetchFacebookVideo(url, maxBytes) {
  const candidates = [];
  let title = '';
  const idMatch = /(?:reel|reels|videos)\/(\d{8,22})|[?&]v=(\d{8,22})/i.exec(url);
  const targetVideoId = idMatch ? (idMatch[1] || idMatch[2] || '') : '';

  // Layer 1: Direct Facebook Reel / Watch & public Video Embed page (không cần login với video public!)
  const probeUrls = [
    { target: url, ua: BROWSER_UA },
    { target: url.replace(/\/\/(?:www\.|m\.|web\.)?facebook\.com/i, '//mbasic.facebook.com'), ua: MOBILE_UA },
    { target: `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(url)}`, ua: BROWSER_UA }
  ];

  for (const { target, ua } of probeUrls) {
    try {
      const res = await fetch(safeEncodeUrl(target), {
        headers: {
          'User-Agent': ua,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
          'Sec-Fetch-Dest': 'document',
          'Sec-Fetch-Mode': 'navigate',
          'Sec-Fetch-Site': 'none',
          'Upgrade-Insecure-Requests': '1'
        },
        redirect: 'follow',
        signal: AbortSignal.timeout(12_000)
      });
      if (!res.ok) continue;
      const html = await res.text();
      if (!title) title = extractMetaTag(html, 'og:image:alt') || extractMetaTag(html, 'og:title') || extractMetaTag(html, 'og:description');
      const urls = extractFbVideoUrlsFromHtml(html, targetVideoId);
      for (const u of urls) if (!candidates.includes(u)) candidates.push(u);
      if (candidates.length) break;
    } catch { /* thử tầng tiếp theo */ }
  }

  // Layer 2: FDown public extractor fallback (xử lý tốt các Facebook Reel bị chặn IP datacenter)
  if (!candidates.length) {
    try {
      const form = new URLSearchParams({ URLz: url });
      const res = await fetch('https://fdown.net/download.php', {
        method: 'POST',
        headers: {
          'User-Agent': BROWSER_UA,
          'Content-Type': 'application/x-www-form-urlencoded',
          Origin: 'https://fdown.net',
          Referer: 'https://fdown.net/'
        },
        body: form.toString(),
        signal: AbortSignal.timeout(12_000)
      });
      if (res.ok) {
        const html = await res.text();
        const sdMatch = /id=["']sdlink["'][^>]+href=["'](https?:[^"']+)["']/i.exec(html)
          || /href=["'](https?:[^"']+)["'][^>]+id=["']sdlink["']/i.exec(html);
        const hdMatch = /id=["']hdlink["'][^>]+href=["'](https?:[^"']+)["']/i.exec(html)
          || /href=["'](https?:[^"']+)["'][^>]+id=["']hdlink["']/i.exec(html);
        if (sdMatch) candidates.push(decodeHtmlEntities(sdMatch[1]));
        if (hdMatch) candidates.push(decodeHtmlEntities(hdMatch[1]));
      }
    } catch { /* thử tầng tiếp theo */ }
  }

  // Ưu tiên SD trước nếu server chưa boost (<= 9.5MB) để tỷ lệ tải thành công cao nhất!
  const cleanTitle = (title && !/log in or sign up/i.test(title)) ? title : '';
  for (const cand of candidates.slice(0, 6)) {
    const result = await downloadMediaBuffer(cand, 'facebook', maxBytes, {
      referer: 'https://www.facebook.com/',
      meta: { title: cleanTitle }
    });
    if (result) return result;
  }
  return null;
}

// =====================================================================
// EXTRACTOR 5: X / TWITTER (FXTWITTER JSON API) & REDDIT (.JSON)
// =====================================================================
async function fetchTwitterViaFx(url, maxBytes) {
  try {
    const m = /(?:twitter\.com|x\.com|fxtwitter\.com|vxtwitter\.com)\/([^/\s<>]+)\/status\/(\d+)/i.exec(url);
    if (!m) return null;
    const res = await fetch(`https://api.fxtwitter.com/${m[1]}/status/${m[2]}`, {
      headers: { 'User-Agent': 'GZWBot/1.0' },
      signal: AbortSignal.timeout(10_000)
    });
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    const tw = json?.tweet;
    if (!tw) return null;
    const meta = {
      author: tw.author?.name || '',
      handle: tw.author?.screen_name || '',
      title: tw.text || '',
      likes: tw.likes || 0,
      comments: tw.replies || 0,
      shares: tw.retweets || 0,
      views: tw.views || 0
    };
    const videos = tw.media?.videos || [];
    if (videos.length) {
      const variants = [...videos].sort((a, b) => (a.bitrate || 0) - (b.bitrate || 0));
      for (const v of [videos[0], ...variants]) {
        if (!v?.url) continue;
        const r = await downloadMediaBuffer(v.url, 'twitter', maxBytes, { meta });
        if (r) return r;
      }
    }
    const photos = tw.media?.photos || [];
    if (photos.length) {
      const files = [];
      const fileNames = [];
      for (let i = 0; i < Math.min(4, photos.length); i++) {
        const pRes = await downloadMediaBuffer(photos[i].url, 'twitter', maxBytes, { meta });
        if (pRes) {
          const ext = path.extname(pRes.fileNames[0]) || '.jpg';
          const name = `gzw-twitter-${i + 1}${ext}`;
          files.push(new AttachmentBuilder(pRes.files[0].attachment, { name }));
          fileNames.push(name);
        }
      }
      if (files.length) return { files, fileNames, meta, cleanup: () => {} };
    }
    return null;
  } catch {
    return null;
  }
}

async function fetchRedditMedia(url, maxBytes) {
  try {
    const clean = url.split('?')[0].replace(/\/+$/, '');
    const res = await fetch(`${clean}.json`, {
      headers: { 'User-Agent': 'GZWBot/1.0 (Discord Media Helper)' },
      signal: AbortSignal.timeout(10_000)
    });
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    const post = json?.[0]?.data?.children?.[0]?.data;
    if (!post) return null;
    const meta = {
      author: post.author || '',
      title: post.title || '',
      likes: post.ups || 0,
      comments: post.num_comments || 0
    };
    const vidUrl = post.secure_media?.reddit_video?.fallback_url || post.url_overridden_by_dest;
    if (!vidUrl) return null;
    return downloadMediaBuffer(decodeHtmlEntities(vidUrl), 'reddit', maxBytes, { meta });
  } catch {
    return null;
  }
}

// =====================================================================
// EXTRACTOR 6: COBALT MULTI-PLATFORM FALLBACK (FB, IG, YT, THREADS, VIMEO)
// =====================================================================
const COBALT_ENDPOINTS = [
  'https://api.cobalt.tools/',
  'https://cobalt-api.meowing.de/',
  'https://cbl.imput.net/'
];

async function fetchViaCobalt(url, platform, maxBytes) {
  for (const endpoint of COBALT_ENDPOINTS) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'User-Agent': BROWSER_UA
        },
        body: JSON.stringify({
          url: safeEncodeUrl(url),
          videoQuality: '720',
          filenameStyle: 'basic'
        }),
        signal: AbortSignal.timeout(10_000)
      });
      if (!res.ok) continue;
      const data = await res.json().catch(() => null);
      const directUrl = data?.url || data?.picker?.[0]?.url;
      if (!directUrl || !/^https?:\/\//i.test(directUrl)) continue;
      const downloaded = await downloadMediaBuffer(directUrl, platform, maxBytes);
      if (downloaded) return downloaded;
    } catch { /* thử node kế tiếp */ }
  }
  return null;
}

// =====================================================================
// EXTRACTOR 7: YT-DLP FALLBACK (LOCAL HOẶC SYSTEM PATH)
// =====================================================================
async function downloadViaYtDlp(url, platform, maxBytes) {
  const ytBin = resolveYtDlpBin();
  if (!ytBin) return null;

  const tmpDir = getTmpVideoDir();
  const baseId = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const outTemplate = path.join(tmpDir, `${baseId}.%(ext)s`);

  const maxMb = Math.max(4, Math.floor(maxBytes / (1024 * 1024)));
  const args = [
    '--no-playlist',
    '--no-warnings',
    '--force-ipv4',
    '--no-check-certificates',
    '--js-runtimes', `node:${process.execPath}`,
    '--user-agent', BROWSER_UA,
    '--write-info-json',
    '--max-filesize', `${maxMb}M`,
    '--merge-output-format', 'mp4',
    '-f', `best[ext=mp4][filesize<=${maxMb}M]/bestvideo[ext=mp4][height<=720]+bestaudio[ext=m4a]/best[ext=mp4]/best`,
    '-o', outTemplate
  ];

  const ffmpegBin = resolveFfmpegBin();
  const env = {
    ...process.env,
    TMPDIR: path.join(process.cwd(), 'data', 'tmp', 'ytdlp'),
    TEMP: path.join(process.cwd(), 'data', 'tmp', 'ytdlp'),
    TMP: path.join(process.cwd(), 'data', 'tmp', 'ytdlp')
  };
  try { fs.mkdirSync(env.TMPDIR, { recursive: true }); } catch { /* bỏ qua */ }
  if (ffmpegBin) {
    args.push('--ffmpeg-location', ffmpegBin);
    const sep = process.platform === 'win32' ? ';' : ':';
    env.PATH = `${path.dirname(ffmpegBin)}${sep}${env.PATH || ''}`;
  }

  const cookiesMap = {
    youtube: path.join(process.cwd(), 'data', 'youtube-cookies.txt'),
    instagram: path.join(process.cwd(), 'data', 'instagram-cookies.txt'),
    facebook: path.join(process.cwd(), 'data', 'facebook-cookies.txt')
  };
  const cookieFile = cookiesMap[platform];
  if (cookieFile && fs.existsSync(cookieFile)) {
    args.push('--cookies', cookieFile);
  }
  args.push(safeEncodeUrl(url));

  const ok = await new Promise((resolve) => {
    execFile(ytBin, args, { timeout: 35_000, maxBuffer: 2 * 1024 * 1024, env }, (err) => resolve(!err));
  });

  const produced = fs.readdirSync(tmpDir)
    .filter((f) => f.startsWith(`${baseId}.`))
    .map((f) => path.join(tmpDir, f));

  const cleanup = () => {
    for (const p of produced) {
      try { fs.unlinkSync(p); } catch { /* bỏ qua */ }
    }
  };

  if (!ok || !produced.length) {
    cleanup();
    return null;
  }

  const mediaFiles = produced.filter((p) => !p.endsWith('.info.json'));
  const infoFile = produced.find((p) => p.endsWith('.info.json'));
  let meta = {};
  if (infoFile) {
    try {
      const info = JSON.parse(fs.readFileSync(infoFile, 'utf8'));
      meta = {
        author: info.uploader || info.channel || info.creator || '',
        handle: info.uploader_id || '',
        title: info.title || info.description || '',
        likes: info.like_count || 0,
        comments: info.comment_count || 0,
        shares: info.repost_count || 0,
        views: info.view_count || 0
      };
    } catch { /* bỏ qua */ }
  }

  const chosen = mediaFiles.find((p) => p.endsWith('.mp4') || p.endsWith('.gif')) || mediaFiles[0];
  if (!chosen) {
    cleanup();
    return null;
  }

  try {
    const stat = fs.statSync(chosen);
    if (!stat.size || stat.size > maxBytes) {
      cleanup();
      return null;
    }
    const ext = path.extname(chosen) || '.mp4';
    const name = `gzw-${platform}${ext}`;
    return {
      files: [new AttachmentBuilder(chosen, { name })],
      fileNames: [name],
      meta,
      cleanup
    };
  } catch {
    cleanup();
    return null;
  }
}

async function resolveMediaByPlatform(platform, url, maxBytes) {
  // 1) Direct .gif / .mp4 / .webp / .webm / .mov URLs
  if (platform === 'direct') {
    return fetchDirectMedia(url, platform, maxBytes);
  }

  // 2) GIF & Animated platforms (Tenor, Klipy, Giphy, Imgur, RedGIFs, Pinterest)
  if (['tenor', 'klipy', 'giphy', 'imgur', 'redgifs', 'pinterest'].includes(platform)) {
    const gifRes = await fetchGifOrAnimatedPage(url, platform, maxBytes);
    if (gifRes) return gifRes;
  }

  // 3) TikTok / Douyin
  if (platform === 'tiktok' || platform === 'douyin') {
    const tkRes = await fetchTikTokViaTikWm(url, maxBytes);
    if (tkRes) return tkRes;
  }

  // 4) Facebook Reels / Watch / Share (multi-layer FB extractor + Cobalt + yt-dlp)
  if (platform === 'facebook') {
    const fbRes = await fetchFacebookVideo(url, maxBytes);
    if (fbRes) return fbRes;
  }

  // 5) X / Twitter
  if (platform === 'twitter') {
    const twRes = await fetchTwitterViaFx(url, maxBytes);
    if (twRes) return twRes;
  }

  // 6) Reddit
  if (platform === 'reddit') {
    const rdRes = await fetchRedditMedia(url, maxBytes);
    if (rdRes) return rdRes;
  }

  // 7) Instagram / Threads / Vimeo / Facebook / YouTube — Cobalt API fallback (không cần yt-dlp trên VPS)
  const cobaltRes = await fetchViaCobalt(url, platform, maxBytes);
  if (cobaltRes) return cobaltRes;

  // 8) Generic OG video/gif scraper fallback
  if (['instagram', 'threads', 'vimeo', 'bilibili'].includes(platform)) {
    const ogRes = await fetchGifOrAnimatedPage(url, platform, maxBytes);
    if (ogRes) return ogRes;
  }

  // 9) yt-dlp fallback (nếu VPS có cài yt-dlp)
  return downloadViaYtDlp(url, platform, maxBytes);
}

async function handleMessage(message) {
  if (!message?.guild || message.author?.bot || message.system) return false;
  const hit = extractVideoLink(message.content);
  if (!hit) return false;

  const cfg = getSettings(message.guild.id);
  if (!cfg.enabled) return false;
  if (cfg.disabledChannels.includes(message.channelId)) return false;

  const cdKey = `${message.guild.id}:${message.author.id}`;
  const now = Date.now();
  if (now - (userCooldowns.get(cdKey) || 0) < USER_COOLDOWN_MS) return false;

  const running = activeGuildDownloads.get(message.guild.id) || 0;
  if (running >= MAX_CONCURRENT_PER_GUILD) return false;

  userCooldowns.set(cdKey, now);
  activeGuildDownloads.set(message.guild.id, running + 1);

  let reacted = false;
  let result = null;
  try {
    await message.react('⏳').then(() => { reacted = true; }).catch(() => {});
    const maxBytes = getMaxUploadBytes(message.guild);

    result = await resolveMediaByPlatform(hit.platform, hit.url, maxBytes);
    if (!result || !result.files?.length) return false;

    const payload = buildMediaCardPayload({
      platform: hit.platform,
      url: hit.url,
      files: result.files,
      fileNames: result.fileNames,
      meta: result.meta || {}
    });

    await message.reply(payload).catch(async () => {
      await message.reply({ files: result.files, allowedMentions: { repliedUser: false } });
    });
    await message.suppressEmbeds(true).catch(() => {});
    return true;
  } catch (err) {
    console.warn(`⚠️ [videoDownloader:${hit.platform}]`, err?.message || err);
    return false;
  } finally {
    if (result?.cleanup) {
      try { result.cleanup(); } catch { /* bỏ qua */ }
    }
    if (reacted) {
      message.reactions?.cache?.get('⏳')?.users?.remove?.(message.client?.user?.id).catch(() => {});
    }
    const cur = activeGuildDownloads.get(message.guild.id) || 1;
    if (cur <= 1) activeGuildDownloads.delete(message.guild.id);
    else activeGuildDownloads.set(message.guild.id, cur - 1);
  }
}

module.exports = {
  PLATFORM_META,
  getSettings,
  saveSettings,
  extractVideoLink,
  resolveMediaByPlatform,
  handleMessage
};
