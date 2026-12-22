'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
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
  instagram: { name: 'Instagram', emoji: '📸', color: 0xe1306c },
  facebook: { name: 'Facebook', emoji: '📘', color: 0x1877f2 },
  twitter: { name: 'X / Twitter', emoji: '✖️', color: 0x38bdf8 },
  douyin: { name: 'Douyin', emoji: '🎶', color: 0xa855f7 }
};

const VIDEO_PATTERNS = [
  { platform: 'tiktok', re: /https?:\/\/(?:www\.|m\.|vm\.|vt\.)?tiktok\.com\/[^\s<>]+/i },
  { platform: 'youtube', re: /https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:shorts\/[A-Za-z0-9_-]+|watch\?[^\s<>]*v=[A-Za-z0-9_-]+)|youtu\.be\/[A-Za-z0-9_-]{6,15})[^\s<>]*/i },
  { platform: 'instagram', re: /https?:\/\/(?:www\.)?instagram\.com\/(?:reel|reels|p)\/[^\s<>]+/i },
  { platform: 'facebook', re: /https?:\/\/(?:www\.|m\.|web\.)?(?:facebook\.com\/(?:reel|watch|share\/[rv])[^\s<>]+|fb\.watch\/[^\s<>]+)/i },
  { platform: 'twitter', re: /https?:\/\/(?:www\.|mobile\.)?(?:twitter\.com|x\.com)\/[^/\s<>]+\/status\/\d+[^\s<>]*/i },
  { platform: 'douyin', re: /https?:\/\/(?:v\.)?douyin\.com\/[^\s<>]+/i }
];

const USER_COOLDOWN_MS = 6_000;
const MAX_CONCURRENT_PER_GUILD = 2;
const userCooldowns = new Map();
const activeGuildDownloads = new Map();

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
      const url = m[0].replace(/[),.;!?]+$/, '');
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
  return null;
}

function buildMediaCardPayload({ platform, url, files, fileNames, meta = {} }) {
  const pInfo = PLATFORM_META[platform] || { name: 'Video', emoji: '🎬', color: 0x818cf8 };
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

  const footerLines = [
    `🔗 [Mở trên ${pInfo.name}](${url}) · **GZW Media Studio**`,
    ...(statBits.length ? [statBits.join('   ')] : [])
  ];

  const gallery = new MediaGalleryBuilder().addItems(
    fileNames.map((name) => new MediaGalleryItemBuilder().setURL(`attachment://${name}`))
  );

  const btnRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setStyle(ButtonStyle.Link)
      .setLabel(`Mở trên ${pInfo.name}`)
      .setEmoji('🔗')
      .setURL(url)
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

async function fetchTikTokViaTikWm(url, maxBytes) {
  try {
    const apiUrl = `https://www.tikwm.com/api/?url=${encodeURIComponent(url)}`;
    const res = await fetch(apiUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; GZWBot/1.0)' },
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

    const vidRes = await fetch(playUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; GZWBot/1.0)' },
      signal: AbortSignal.timeout(20_000)
    });
    if (!vidRes.ok) return null;
    const contentLen = Number(vidRes.headers.get('content-length') || 0);
    if (contentLen > maxBytes) return null;

    const buf = Buffer.from(await vidRes.arrayBuffer());
    if (!buf.length || buf.length > maxBytes) return null;
    const name = 'gzw-tiktok.mp4';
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

  const cookiesPath = path.join(process.cwd(), 'data', 'youtube-cookies.txt');
  if (platform === 'youtube' && fs.existsSync(cookiesPath)) {
    args.push('--cookies', cookiesPath);
  }
  args.push(url);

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

  const chosen = mediaFiles.find((p) => p.endsWith('.mp4')) || mediaFiles[0];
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

    if (hit.platform === 'tiktok') {
      result = await fetchTikTokViaTikWm(hit.url, maxBytes);
    }
    if (!result) {
      result = await downloadViaYtDlp(hit.url, hit.platform, maxBytes);
    }
    if (!result || !result.files?.length) return false;

    const payload = buildMediaCardPayload({
      platform: hit.platform,
      url: hit.url,
      files: result.files,
      fileNames: result.fileNames,
      meta: result.meta || {}
    });

    await message.reply(payload).catch(async () => {
      // Fallback gửi file thuần nếu kênh giới hạn Components V2
      await message.reply({ files: result.files, allowedMentions: { repliedUser: false } });
    });
    await message.suppressEmbeds(true).catch(() => {});
    return true;
  } catch {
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
  VIDEO_PATTERNS,
  formatCompactCount,
  buildMediaCardPayload,
  getSettings,
  saveSettings,
  extractVideoLink,
  getMaxUploadBytes,
  handleMessage
};
