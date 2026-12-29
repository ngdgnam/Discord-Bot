'use strict';

const fs = require('fs');
const path = require('path');
const { PassThrough, Transform } = require('stream');
const { spawn, execFile } = require('child_process');
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags
} = require('discord.js');
const db = require('../database/db');
const { GZW_COLORS, gzwEmbed } = require('./theme');
const lavalink = require('./lavalink');

db.exec(`
  CREATE TABLE IF NOT EXISTS music_sessions (
    guildId TEXT PRIMARY KEY,
    voiceChannelId TEXT NOT NULL,
    textChannelId TEXT,
    currentJson TEXT,
    queueJson TEXT NOT NULL DEFAULT '[]',
    historyJson TEXT NOT NULL DEFAULT '[]',
    volume INTEGER NOT NULL DEFAULT 80,
    loopMode TEXT NOT NULL DEFAULT 'off',
    autoplay INTEGER NOT NULL DEFAULT 0,
    paused INTEGER NOT NULL DEFAULT 0,
    positionSec INTEGER NOT NULL DEFAULT 0,
    directUrl TEXT,
    directUrlAt INTEGER NOT NULL DEFAULT 0,
    updatedAt INTEGER NOT NULL
  );
`);

// Safe migration cho bảng cũ chưa có cột directUrl / directUrlAt
for (const col of [
  'ALTER TABLE music_sessions ADD COLUMN directUrl TEXT',
  'ALTER TABLE music_sessions ADD COLUMN directUrlAt INTEGER NOT NULL DEFAULT 0'
]) {
  try { db.exec(col); } catch { /* cột đã tồn tại */ }
}

const SESSION_MAX_AGE_MS = 30 * 60_000;   // Tự khôi phục phiên nhạc trong vòng 30 phút
const DIRECT_URL_TTL_MS = 3.5 * 60 * 60_000; // URL âm thanh YouTube dùng lại an toàn trong ~3.5 giờ
const POSITION_SYNC_MS = 4_000;
const PCM_BUFFER_BYTES = 4 * 1024 * 1024; // ~21 giây PCM 48kHz stereo đệm sẵn trong RAM chống rớt mạng
const STREAM_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';
const YTDLP_PLAYER_CLIENTS = ['android_vr', 'tv', 'ios', 'mweb', 'web_safari', 'default'];
const PYI_ERROR_RE = /PYI-\d+:ERROR|Failed to extract|decompression resulted in return code/i;
const YT_BLOCKED_RE = /Sign in to confirm you.?re not a bot|HTTP Error 403|Forbidden|403|Unable to download|Video unavailable/i;
const YT_BOTCHECK_RE = /Sign in to confirm you.?re not a bot/i;
const INVIDIOUS_INSTANCES = [
  'https://inv.nadeko.net',
  'https://yewtu.be',
  'https://iv.ggtyler.dev',
  'https://invidious.nerdvpn.de'
];
const PIPED_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.adminforge.de',
  'https://api.piped.private.coffee'
];
let youtubeIpBlockedUntil = 0;

const AUDIO_FILTERS = {
  off: { label: 'Mặc định (Tắt)', emoji: '🎵', af: null },
  bassboost: { label: 'Bassboost', emoji: '🔊', af: 'bass=g=10:f=110:w=0.6' },
  nightcore: { label: 'Nightcore', emoji: '⚡', af: 'asetrate=48000*1.2,aresample=48000,atempo=1.02' },
  '8d': { label: 'Âm thanh 8D', emoji: '🎧', af: 'apulsator=hz=0.125' },
  vaporwave: { label: 'Vaporwave', emoji: '🌆', af: 'asetrate=48000*0.85,aresample=48000,atempo=1.0' },
  karaoke: { label: 'Karaoke', emoji: '🎤', af: 'stereotools=mlev=0.05' },
  soft: { label: 'Êm dịu (Lo-Fi)', emoji: '🌙', af: 'lowpass=f=3200,highpass=f=80' }
};

const lastErrorByGuild = new Map();

function recordMusicError(guildId, message) {
  if (!guildId || !message) return;
  lastErrorByGuild.set(guildId, String(message).slice(0, 400));
}

function getCookiesPath() {
  const candidates = [
    process.env.YTDLP_COOKIES_PATH,
    path.join(process.cwd(), 'data', 'youtube-cookies.txt'),
    path.join(process.cwd(), 'data', 'cookies.txt')
  ].filter(Boolean);
  for (const p of candidates) {
    try {
      if (fs.existsSync(p) && fs.statSync(p).size > 20) return p;
    } catch { /* bỏ qua */ }
  }
  return null;
}

function getYtDlpTmpDir() {
  const dir = path.join(process.cwd(), 'data', 'tmp', 'ytdlp');
  try { fs.mkdirSync(dir, { recursive: true }); } catch { /* bỏ qua */ }
  return dir;
}

function buildYtDlpEnv() {
  const tmpDir = getYtDlpTmpDir();
  const env = {
    ...process.env,
    TMPDIR: tmpDir,
    TEMP: tmpDir,
    TMP: tmpDir
  };
  const ffmpegBin = getFfmpegBin();
  if (ffmpegBin && ffmpegBin !== 'ffmpeg') {
    const ffDir = path.dirname(ffmpegBin);
    const sep = process.platform === 'win32' ? ';' : ':';
    env.PATH = `${ffDir}${sep}${env.PATH || ''}`;
  }
  return env;
}

function buildYtDlpBaseArgs(playerClient = null) {
  const args = [
    '--no-playlist',
    '--no-warnings',
    '--force-ipv4',
    '--geo-bypass',
    '--no-check-certificates',
    '--js-runtimes', `node:${process.execPath}`
  ];
  const ffmpegBin = getFfmpegBin();
  if (ffmpegBin && ffmpegBin !== 'ffmpeg') {
    args.push('--ffmpeg-location', ffmpegBin);
  }
  const cookies = getCookiesPath();
  if (cookies) args.push('--cookies', cookies);
  if (playerClient && playerClient !== 'default') {
    args.push('--extractor-args', `youtube:player_client=${playerClient}`);
  }
  return args;
}

function buildSoundCloudQuery(track, { multi = false } = {}) {
  const rawTitle = String(track?.title || '')
    .replace(/\[[^\]]*\]|\([^)]*(official|lyric|lyrics|audio|mv|video|hd|4k|visualizer)[^)]*\)/gi, ' ')
    .replace(/[|•·]/g, ' ');
  if (!rawTitle.trim() || /^unknown track$/i.test(rawTitle.trim())) return null;
  const author = track?.author && !/^(youtube|unknown|various artists)$/i.test(track.author) ? track.author : '';
  const clean = `${rawTitle} ${author}`.replace(/\s+/g, ' ').trim().slice(0, 100);
  if (!clean) return null;
  return `${multi ? 'scsearch3' : 'scsearch1'}:${clean}`;
}

function pickFullSoundCloudUrl(binPath, scMultiQuery) {
  return new Promise((resolve) => {
    execFile(
      binPath,
      [...buildYtDlpBaseArgs(null), '--flat-playlist', '--print', '%(duration)s\t%(webpage_url)s', scMultiQuery],
      { maxBuffer: 1024 * 1024, timeout: 12_000, env: buildYtDlpEnv() },
      (err, stdout) => {
        if (err || !stdout) return resolve(null);
        const rows = String(stdout).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        const parsed = rows.map((r) => {
          const [durRaw, u] = r.split('\t');
          return { dur: Number(durRaw) || 0, url: u };
        }).filter((x) => x.url && /^https?:\/\//i.test(x.url));
        // Ưu tiên bản đầy đủ (> 45s), tránh bản preview 30s của SoundCloud Go+
        const full = parsed.find((x) => x.dur > 45) || parsed[0];
        resolve(full ? full.url : null);
      }
    );
  });
}

function parseTimeToSeconds(input) {
  const s = String(input || '').trim();
  if (!s) return null;
  if (/^\d+$/.test(s)) return Number(s);
  const parts = s.split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

function buildProgressBar(posSec, totalSec, size = 14) {
  if (!totalSec || totalSec <= 0) return '🔴 `LIVE`';
  const ratio = Math.max(0, Math.min(1, posSec / totalSec));
  const idx = Math.min(size - 1, Math.floor(ratio * size));
  const bar = '▬'.repeat(idx) + '🔘' + '▬'.repeat(Math.max(0, size - 1 - idx));
  return `\`${formatDuration(posSec)}\` ${bar} \`${formatDuration(totalSec)}\``;
}

let voiceLib = null;
let ytsLib = null;
let ytDlpBinReady = null;
let ytDlpInitPromise = null;

let ffmpegBinReady = null;
let ffmpegInitPromise = null;

function resolveFfmpegBin() {
  const candidates = [];
  if (process.env.FFMPEG_PATH) {
    if (process.env.FFMPEG_PATH === 'ffmpeg' || fs.existsSync(process.env.FFMPEG_PATH)) {
      return process.env.FFMPEG_PATH;
    }
  }
  try {
    const ffmpegStatic = require('ffmpeg-static');
    if (ffmpegStatic && fs.existsSync(ffmpegStatic)) candidates.push(ffmpegStatic);
  } catch { /* bỏ qua */ }
  const localBin = path.join(process.cwd(), 'data', 'bin', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
  if (fs.existsSync(localBin)) candidates.push(localBin);
  for (const sysPath of ['/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/bin/ffmpeg']) {
    if (fs.existsSync(sysPath)) candidates.push(sysPath);
  }
  return candidates[0] || 'ffmpeg';
}

async function ensureFfmpegBin() {
  if (ffmpegBinReady && (ffmpegBinReady === 'ffmpeg' || fs.existsSync(ffmpegBinReady))) return ffmpegBinReady;
  const resolved = resolveFfmpegBin();
  if (resolved !== 'ffmpeg') {
    ffmpegBinReady = resolved;
    process.env.FFMPEG_PATH = resolved;
    return resolved;
  }
  // Kiểm tra xem lệnh `ffmpeg` có sẵn trong PATH hệ thống không
  const sysOk = await new Promise((r) => {
    execFile('ffmpeg', ['-version'], { timeout: 4000 }, (err) => r(!err));
  });
  if (sysOk) {
    ffmpegBinReady = 'ffmpeg';
    return 'ffmpeg';
  }
  if (ffmpegInitPromise) return ffmpegInitPromise;
  if (process.platform !== 'linux' || process.arch !== 'x64') {
    return 'ffmpeg';
  }

  ffmpegInitPromise = (async () => {
    const binPath = path.join(process.cwd(), 'data', 'bin', 'ffmpeg');
    fs.mkdirSync(path.dirname(binPath), { recursive: true });
    const url = 'https://github.com/eugeneware/ffmpeg-static/releases/latest/download/ffmpeg-linux-x64';
    const res = await fetch(url, { redirect: 'follow' });
    if (!res.ok) throw new Error(`Không tải được ffmpeg (${res.status})`);
    const buf = Buffer.from(await res.arrayBuffer());
    const tmpPath = `${binPath}.tmp`;
    fs.writeFileSync(tmpPath, buf);
    fs.renameSync(tmpPath, binPath);
    try { fs.chmodSync(binPath, 0o755); } catch { /* bỏ qua */ }
    ffmpegBinReady = binPath;
    process.env.FFMPEG_PATH = binPath;
    console.log('✅ [music] Đã tự tải ffmpeg tĩnh vào data/bin/ffmpeg.');
    return binPath;
  })();

  try {
    return await ffmpegInitPromise;
  } finally {
    ffmpegInitPromise = null;
  }
}

function ensureLibs() {
  const resolved = resolveFfmpegBin();
  if (resolved && resolved !== 'ffmpeg') process.env.FFMPEG_PATH = resolved;
  if (!voiceLib) voiceLib = require('@discordjs/voice');
  if (!ytsLib) ytsLib = require('yt-search');
  return { voice: voiceLib, yts: ytsLib };
}

function getFfmpegBin() {
  ensureLibs();
  return resolveFfmpegBin();
}

function getYtDlpAssetName() {
  if (process.platform === 'win32') return 'yt-dlp.exe';
  if (process.platform === 'darwin') return 'yt-dlp_macos';
  return 'yt-dlp_linux';
}

function getYtDlpBinPath() {
  const binName = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
  return path.join(process.cwd(), 'data', 'bin', binName);
}

async function ensureYtDlpBin({ forceRedownload = false } = {}) {
  if (!forceRedownload && ytDlpBinReady && fs.existsSync(ytDlpBinReady)) return ytDlpBinReady;
  if (!forceRedownload && ytDlpInitPromise) return ytDlpInitPromise;

  ytDlpInitPromise = (async () => {
    const binPath = getYtDlpBinPath();
    if (forceRedownload && fs.existsSync(binPath)) {
      try { fs.unlinkSync(binPath); } catch { /* bỏ qua */ }
      ytDlpBinReady = null;
    }
    let validExisting = false;
    if (fs.existsSync(binPath)) {
      try { validExisting = fs.statSync(binPath).size > 1_000_000; } catch { validExisting = false; }
      if (!validExisting) {
        try { fs.unlinkSync(binPath); } catch { /* file hỏng hoặc tải dở */ }
      }
    }
    if (!validExisting) {
      fs.mkdirSync(path.dirname(binPath), { recursive: true });
      const url = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${getYtDlpAssetName()}`;
      const res = await fetch(url, { redirect: 'follow' });
      if (!res.ok) {
        throw new Error(`Không tải được yt-dlp (${res.status} ${res.statusText})`);
      }
      const buf = Buffer.from(await res.arrayBuffer());
      const tmpPath = `${binPath}.tmp`;
      fs.writeFileSync(tmpPath, buf);
      fs.renameSync(tmpPath, binPath);
      if (process.platform !== 'win32') {
        try { fs.chmodSync(binPath, 0o755); } catch { /* bỏ qua */ }
      }
    }
    ytDlpBinReady = binPath;
    return binPath;
  })();

  try {
    return await ytDlpInitPromise;
  } finally {
    ytDlpInitPromise = null;
  }
}

function execYtDlpJson(binPath, url) {
  const execOpts = { maxBuffer: 8 * 1024 * 1024, timeout: 20_000, env: buildYtDlpEnv() };
  return new Promise((resolve, reject) => {
    execFile(binPath, [...buildYtDlpBaseArgs('tv'), '--dump-single-json', url], execOpts, (err, stdout, stderr) => {
      if (err) {
        return execFile(binPath, [...buildYtDlpBaseArgs(null), '--dump-single-json', url], execOpts, (err2, stdout2, stderr2) => {
          if (err2) return reject(new Error(stderr2 || stderr || err2.message));
          try { resolve(JSON.parse(stdout2)); } catch (e) { reject(e); }
        });
      }
      try { resolve(JSON.parse(stdout)); } catch (e) { reject(e); }
    });
  });
}

function execYtDlpDirectUrlOnce(binPath, url, playerClient) {
  return new Promise((resolve, reject) => {
    const args = [
      ...buildYtDlpBaseArgs(playerClient),
      '-f', 'bestaudio[protocol^=http][protocol!=m3u8_native][ext=webm]/bestaudio[protocol^=http][protocol!=m3u8_native][ext=m4a]/bestaudio[protocol^=http]/bestaudio/best',
      '--print', '%(url)s\n%(http_headers)j',
      url
    ];
    execFile(
      binPath,
      args,
      { maxBuffer: 2 * 1024 * 1024, timeout: 15_000, env: buildYtDlpEnv() },
      (err, stdout, stderr) => {
        if (err) return reject(new Error(String(stderr || err.message || 'yt-dlp error').split('\n')[0]));
        const lines = String(stdout || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
        const mediaUrl = lines.find((s) => /^https?:\/\//i.test(s));
        if (!mediaUrl) return reject(new Error('Không lấy được URL luồng âm thanh'));
        let httpHeaders = null;
        const jsonLine = lines.find((s) => s.startsWith('{'));
        if (jsonLine) {
          try { httpHeaders = JSON.parse(jsonLine); } catch { httpHeaders = null; }
        }
        resolve({ url: mediaUrl, headers: httpHeaders });
      }
    );
  });
}

async function resolveViaInvidiousOrPiped(videoId) {
  if (!videoId) return null;
  // 1. Thử Piped API (trả về direct audioStreams có proxy sẵn, không bị chặn IP VPS)
  for (const base of PIPED_INSTANCES) {
    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 5_000);
      const res = await fetch(`${base}/streams/${encodeURIComponent(videoId)}`, {
        headers: { 'User-Agent': STREAM_USER_AGENT, Accept: 'application/json' },
        signal: controller.signal
      });
      clearTimeout(t);
      if (!res.ok) continue;
      const data = await res.json();
      const audioStreams = (data?.audioStreams || [])
        .filter((s) => s?.url && /^https?:\/\//i.test(s.url))
        .sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));
      if (audioStreams.length) {
        return { url: audioStreams[0].url, source: `piped:${base}` };
      }
    } catch { /* thử instance tiếp theo */ }
  }

  // 2. Thử Invidious API (local=true giúp proxy luồng qua instance, không dính IP VPS)
  for (const base of INVIDIOUS_INSTANCES) {
    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 5_000);
      const res = await fetch(`${base}/api/v1/videos/${encodeURIComponent(videoId)}?fields=adaptiveFormats`, {
        headers: { 'User-Agent': STREAM_USER_AGENT, Accept: 'application/json' },
        signal: controller.signal
      });
      clearTimeout(t);
      if (!res.ok) continue;
      const data = await res.json();
      const audioFormats = (data?.adaptiveFormats || [])
        .filter((f) => String(f?.type || '').startsWith('audio/') && f?.url)
        .sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));
      if (audioFormats.length) {
        const rawUrl = audioFormats[0].url;
        const proxied = rawUrl.startsWith('/') ? `${base}${rawUrl}` : rawUrl;
        return { url: proxied, source: `invidious:${base}` };
      }
    } catch { /* thử instance tiếp theo */ }
  }
  return null;
}

async function execYtDlpDirectUrl(binPath, url) {
  let lastErr = null;
  let repaired = false;
  let activeBin = binPath;
  let botCheckHits = 0;
  const hasCookies = Boolean(getCookiesPath());
  for (const client of YTDLP_PLAYER_CLIENTS) {
    try {
      return await execYtDlpDirectUrlOnce(activeBin, url, client);
    } catch (err) {
      lastErr = err;
      if (YT_BOTCHECK_RE.test(err?.message || '') && !hasCookies) {
        botCheckHits += 1;
        // Nếu 2 client mạnh nhất (android_vr + tv) đều bị YouTube chặn IP VPS -> thoát sớm ngay để chuyển sang Piped/SoundCloud (không phí 30s!)
        if (botCheckHits >= 2) {
          youtubeIpBlockedUntil = Date.now() + 30 * 60_000;
          break;
        }
      }
      if (!repaired && PYI_ERROR_RE.test(err?.message || '')) {
        repaired = true;
        activeBin = await ensureYtDlpBin({ forceRedownload: true }).catch(() => activeBin);
        try {
          return await execYtDlpDirectUrlOnce(activeBin, url, client);
        } catch (err2) {
          lastErr = err2;
        }
      }
    }
  }
  throw lastErr || new Error('Không lấy được luồng âm thanh YouTube');
}

function killStreamProcesses(state) {
  for (const key of ['ytDlpProcess', 'ffmpegProcess']) {
    const proc = state?.[key];
    if (!proc) continue;
    try {
      if (!proc.killed) proc.kill('SIGKILL');
    } catch { /* bỏ qua */ }
    state[key] = null;
  }
  if (state?.pcmBuffer) {
    try { state.pcmBuffer.destroy(); } catch { /* bỏ qua */ }
    state.pcmBuffer = null;
  }
}

function extractYouTubeId(url) {
  const s = String(url || '').trim();
  const patterns = [
    /[?&]v=([a-zA-Z0-9_-]{11})/,
    /youtu\.be\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/(?:shorts|live|embed)\/([a-zA-Z0-9_-]{11})/
  ];
  for (const re of patterns) {
    const m = re.exec(s);
    if (m) return m[1];
  }
  return null;
}

const queues = new Map(); // guildId -> QueueState

// Nhận sự kiện TrackEnd / TrackException từ Lavalink v4 để tự động chuyển bài tiếp theo
lavalink.on('lavalinkEvent', (evt) => {
  const state = queues.get(String(evt.guildId || ''));
  if (!state || state.backend !== 'lavalink' || state.manualStop) return;
  if (evt.type === 'TrackEndEvent') {
    const reason = String(evt.reason || '').toLowerCase();
    if (reason === 'replaced' || reason === 'stopped') return;
    handleTrackEnd(state, {
      fromError: reason === 'loadfailed',
      cleanFinish: reason === 'finished'
    }).catch((err) => {
      console.error('⚠️ [music-lavalink-end]', err?.message || err);
    });
  } else if (evt.type === 'TrackExceptionEvent') {
    const msg = evt.exception?.message || 'Lavalink track exception';
    recordMusicError(state.guildId, `Lavalink: ${msg}`);
    console.warn('⚠️ [music-lavalink-exc]', msg);
  } else if (evt.type === 'WebSocketClosedEvent' && Number(evt.code) === 4017 && state.current) {
    // Node Lavalink chưa hỗ trợ Discord DAVE (4017) -> tự động chuyển bài đang phát sang động cơ cục bộ có DAVE E2EE (SoundCloud/OggOpus)!
    const track = state.current;
    const pos = getPlaybackPositionSec(state);
    state.backend = 'local';
    lavalink.destroyPlayer(state.guild, state.guildId).catch(() => {});
    console.warn(`🔄 [music-dave-fallback] Node Lavalink báo 4017 (thiếu DAVE) -> tự chuyển "${track.title}" sang DAVE cục bộ!`);
    playTrack(state, track, { startSec: pos, silent: true, preservePaused: state.paused, isAutoHeal: true }).catch((err) => {
      console.error('⚠️ [music-dave-fallback-fail]', err?.message || err);
    });
  }
});

function formatDuration(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  if (s === 0) return 'LIVE / 0:00';
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${mins}:${pad(secs)}`;
}

function getQueue(guildId) {
  return queues.get(guildId) || null;
}

/** Đang có phiên nhạc hoạt động trong server (TTS không được chiếm/cắt kết nối voice lúc này). */
function isPlayingInGuild(guildId) {
  const s = queues.get(String(guildId));
  return Boolean(s && !s.manualStop && (s.current || s.queue.length));
}

function hasActiveSessions() {
  for (const state of queues.values()) {
    if (!state.manualStop && state.current) return true;
  }
  return false;
}

/**
 * Đếm chính xác số người nghe trong kênh voice dựa trên guild.voiceStates.cache
 * (Discord luôn gửi đủ voiceStates ngay khi READY, kể cả lúc guild.members.cache chưa nạp xong).
 */
function countVoiceListeners(guild, voiceChannelId, botId = null) {
  if (!guild || !voiceChannelId) return 0;
  const selfId = botId || guild.members?.me?.id || guild.client?.user?.id || null;
  const vsCache = guild.voiceStates?.cache;
  if (vsCache && vsCache.size > 0) {
    let count = 0;
    for (const vs of vsCache.values()) {
      if (vs.channelId !== voiceChannelId) continue;
      if (selfId && vs.id === selfId) continue;
      if (vs.member?.user?.bot) continue;
      count++;
    }
    return count;
  }
  const vc = guild.channels?.cache?.get(voiceChannelId);
  if (vc?.members) {
    return vc.members.filter((m) => (!selfId || m.id !== selfId) && !m.user?.bot).size;
  }
  return 0;
}

function getPlaybackPositionSec(state) {
  if (!state || !state.current) return 0;
  if (state.backend === 'lavalink') {
    const lvPos = lavalink.getPositionSec(state.guildId);
    if (lvPos > 0) return state.current.durationSec > 0 ? Math.min(state.current.durationSec, lvPos) : lvPos;
  }
  const base = Math.max(0, Number(state.trackSeekOffsetSec) || 0);
  if (state.resource && Number.isFinite(state.resource.playbackDuration) && state.resource.playbackDuration > 0) {
    const pos = Math.floor(base + state.resource.playbackDuration / 1000);
    return state.current.durationSec > 0 ? Math.min(state.current.durationSec, pos) : pos;
  }
  if (state.paused && Number.isFinite(state.pausedPositionSec)) {
    return Math.max(0, Math.floor(state.pausedPositionSec));
  }
  if (state.trackStartedAt) {
    const elapsed = Math.max(0, (Date.now() - state.trackStartedAt) / 1000);
    const pos = Math.floor(base + elapsed);
    return state.current.durationSec > 0 ? Math.min(state.current.durationSec, pos) : pos;
  }
  return Math.floor(base);
}

/* ==================== Lưu & khôi phục phiên nhạc qua SQLite ==================== */

function persistSession(state) {
  if (!state || !state.guildId || !state.voiceChannelId || state.manualStop) return false;
  if (!state.current && !state.queue.length) {
    clearPersistedSession(state.guildId);
    return false;
  }
  try {
    const pos = getPlaybackPositionSec(state);
    db.prepare(`
      INSERT INTO music_sessions (
        guildId, voiceChannelId, textChannelId, currentJson, queueJson, historyJson,
        volume, loopMode, autoplay, paused, positionSec, directUrl, directUrlAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(guildId) DO UPDATE SET
        voiceChannelId = excluded.voiceChannelId,
        textChannelId = excluded.textChannelId,
        currentJson = excluded.currentJson,
        queueJson = excluded.queueJson,
        historyJson = excluded.historyJson,
        volume = excluded.volume,
        loopMode = excluded.loopMode,
        autoplay = excluded.autoplay,
        paused = excluded.paused,
        positionSec = excluded.positionSec,
        directUrl = excluded.directUrl,
        directUrlAt = excluded.directUrlAt,
        updatedAt = excluded.updatedAt
    `).run(
      state.guildId,
      state.voiceChannelId,
      state.textChannelId || null,
      state.current ? JSON.stringify(state.current) : null,
      JSON.stringify((state.queue || []).slice(0, 60)),
      JSON.stringify((state.history || []).slice(-20)),
      Math.round(Number(state.volume) || 80),
      state.loopMode || 'off',
      state.autoplay ? 1 : 0,
      state.paused ? 1 : 0,
      pos,
      state.currentDirectUrl || null,
      Number(state.currentDirectUrlAt) || 0,
      Date.now()
    );
    return true;
  } catch (err) {
    console.error('⚠️ [music-persist]', err.message);
    return false;
  }
}

function clearPersistedSession(guildId) {
  try {
    db.prepare('DELETE FROM music_sessions WHERE guildId = ?').run(String(guildId));
    return true;
  } catch {
    return false;
  }
}

function listPersistedSessions(maxAgeMs = SESSION_MAX_AGE_MS) {
  try {
    const cutoff = Date.now() - maxAgeMs;
    const rows = db.prepare('SELECT * FROM music_sessions WHERE updatedAt >= ? ORDER BY updatedAt DESC').all(cutoff);
    return rows.map((r) => {
      let current = null;
      let queue = [];
      let history = [];
      try { current = r.currentJson ? JSON.parse(r.currentJson) : null; } catch { /* bỏ qua */ }
      try { queue = r.queueJson ? JSON.parse(r.queueJson) : []; } catch { /* bỏ qua */ }
      try { history = r.historyJson ? JSON.parse(r.historyJson) : []; } catch { /* bỏ qua */ }
      return {
        guildId: r.guildId,
        voiceChannelId: r.voiceChannelId,
        textChannelId: r.textChannelId || null,
        current,
        queue: Array.isArray(queue) ? queue : [],
        history: Array.isArray(history) ? history : [],
        volume: Number(r.volume) || 80,
        loopMode: ['off', 'track', 'queue'].includes(r.loopMode) ? r.loopMode : 'off',
        autoplay: Boolean(r.autoplay),
        paused: Boolean(r.paused),
        positionSec: Math.max(0, Number(r.positionSec) || 0),
        directUrl: r.directUrl || null,
        directUrlAt: Number(r.directUrlAt) || 0,
        updatedAt: Number(r.updatedAt) || Date.now()
      };
    });
  } catch {
    return [];
  }
}

function saveAllSessions() {
  let saved = 0;
  for (const state of queues.values()) {
    if (!state.manualStop && (state.current || state.queue.length)) {
      if (persistSession(state)) saved++;
    }
  }
  return saved;
}

/**
 * Chuẩn bị tắt tiến trình gọn gàng: lưu vị trí nhạc mới nhất + cached directUrl vào SQLite
 * và khoá trạng thái để quá trình đóng kết nối không xoá phiên đang lưu.
 */
function prepareForShutdown() {
  const saved = saveAllSessions();
  for (const state of queues.values()) {
    state.reconnecting = true;
    if (state.idleTimer) clearTimeout(state.idleTimer);
    if (state.aloneTimer) clearTimeout(state.aloneTimer);
    if (state.syncTimer) clearInterval(state.syncTimer);
  }
  return saved;
}

function createQueueState(guildId, textChannelId, voiceChannelId) {
  const { voice } = ensureLibs();
  const player = voice.createAudioPlayer({
    behaviors: { noSubscriber: voice.NoSubscriberBehavior.Pause }
  });
  const state = {
    guildId,
    textChannelId,
    voiceChannelId,
    connection: null,
    player,
    resource: null,
    current: null,
    currentDirectUrl: null,
    currentDirectUrlAt: 0,
    queue: [],
    history: [],
    volume: 80,
    loopMode: 'off', // 'off' | 'track' | 'queue'
    autoplay: true,
    paused: false,
    manualStop: false,
    skipRequested: false,
    reconnecting: false,
    playSeq: 0,
    streamRetries: 0,
    trackSeekOffsetSec: 0,
    trackStartedAt: 0,
    pausedPositionSec: 0,
    ytDlpProcess: null,
    ffmpegProcess: null,
    pcmBuffer: null,
    idleTimer: null,
    aloneTimer: null,
    syncTimer: null,
    reconnectTimer: null,
    nowPlayingMessageId: null,
    client: null
  };

  player.on(voice.AudioPlayerStatus.Idle, () => {
    handleTrackEnd(state).catch((err) => console.error('⚠️ [music-idle]', err.message));
  });

  player.on('error', (err) => {
    console.error('⚠️ [music-player]', err.message);
    handleTrackEnd(state, { fromError: true }).catch(() => {});
  });

  state.syncTimer = setInterval(() => {
    if (!state.manualStop && state.current) {
      persistSession(state);
    }
  }, POSITION_SYNC_MS);
  if (state.syncTimer.unref) state.syncTimer.unref();

  queues.set(guildId, state);
  return state;
}

function destroyQueue(guildId, { clearPersist = true } = {}) {
  const state = queues.get(guildId);
  if (!state) {
    if (clearPersist) clearPersistedSession(guildId);
    return false;
  }
  const voice247 = require('./voice247');
  const keepAnchored = voice247.isAnchored(guildId, state.voiceChannelId);
  state.manualStop = true;
  if (state.idleTimer) clearTimeout(state.idleTimer);
  if (state.aloneTimer) clearTimeout(state.aloneTimer);
  if (state.syncTimer) clearInterval(state.syncTimer);
  if (state.reconnectTimer) clearTimeout(state.reconnectTimer);
  killStreamProcesses(state);
  if (state.backend === 'lavalink') {
    lavalink.destroyPlayer(state.guild, guildId, { keepVoice: keepAnchored }).catch(() => {});
  }
  try { state.player.stop(true); } catch { /* bỏ qua */ }
  if (!keepAnchored) {
    try { state.connection?.destroy(); } catch { /* bỏ qua */ }
  }
  const clientRef = state.client;
  queues.delete(guildId);
  if (clearPersist) clearPersistedSession(guildId);
  if (keepAnchored && clientRef) {
    voice247.resumeAfterMusic(clientRef, guildId).catch(() => {});
  }
  return true;
}

async function resolveTracks(query, requester) {
  const { yts } = ensureLibs();
  const clean = String(query || '').trim();
  if (!clean) return [];

  const reqId = requester?.id || '0';
  const reqTag = requester?.username || requester?.tag || 'Member';

  // 1) YouTube Playlist URL
  const listMatch = /[?&]list=([a-zA-Z0-9_-]+)/.exec(clean);
  if (listMatch && /youtube\.com|youtu\.be/i.test(clean) && !/[?&]v=/.test(clean)) {
    const res = await yts({ listId: listMatch[1] });
    const videos = Array.isArray(res?.videos) ? res.videos.slice(0, 50) : [];
    return videos.map((v) => ({
      id: v.videoId,
      title: v.title || 'Unknown Track',
      url: `https://www.youtube.com/watch?v=${v.videoId}`,
      durationSec: Number(v.duration?.seconds) || 0,
      durationText: v.duration?.timestamp || formatDuration(v.duration?.seconds),
      thumbnail: v.thumbnail || null,
      author: v.author?.name || 'YouTube',
      requesterId: reqId,
      requesterTag: reqTag
    }));
  }

  // 2) Direct YouTube Video URL
  const videoId = extractYouTubeId(clean);
  if (videoId && /youtube\.com|youtu\.be/i.test(clean)) {
    try {
      const v = await yts({ videoId });
      if (v && v.videoId) {
        const sec = Number(v.seconds) || 0;
        return [{
          id: v.videoId,
          title: v.title || 'Unknown Track',
          url: v.url || `https://www.youtube.com/watch?v=${v.videoId}`,
          durationSec: sec,
          durationText: v.timestamp || formatDuration(sec),
          thumbnail: v.thumbnail || null,
          author: v.author?.name || 'YouTube',
          requesterId: reqId,
          requesterTag: reqTag
        }];
      }
    } catch { /* fallback sang yt-dlp bên dưới */ }

    const binPath = await ensureYtDlpBin();
    const d = await execYtDlpJson(binPath, clean);
    const sec = Number(d.duration) || 0;
    return [{
      id: d.id || videoId,
      title: d.title || 'Unknown Track',
      url: d.webpage_url || `https://www.youtube.com/watch?v=${videoId}`,
      durationSec: sec,
      durationText: formatDuration(sec),
      thumbnail: d.thumbnail || null,
      author: d.uploader || d.channel || 'YouTube',
      requesterId: reqId,
      requesterTag: reqTag
    }];
  }

  // 3) Keyword search
  const search = await yts(clean);
  const first = search?.videos?.[0];
  if (!first) return [];
  return [{
    id: first.videoId,
    title: first.title || 'Unknown Track',
    url: first.url,
    durationSec: Number(first.seconds) || 0,
    durationText: first.timestamp || formatDuration(first.seconds),
    thumbnail: first.thumbnail || null,
    author: first.author?.name || 'YouTube',
    requesterId: reqId,
    requesterTag: reqTag
  }];
}

async function searchTracks(query, limit = 5) {
  const { yts } = ensureLibs();
  const res = await yts(String(query || '').trim());
  return (res?.videos || []).slice(0, limit).map((v) => ({
    id: v.videoId,
    title: v.title || 'Unknown Track',
    url: v.url,
    durationSec: Number(v.seconds) || 0,
    durationText: v.timestamp || formatDuration(v.seconds),
    thumbnail: v.thumbnail || null,
    author: v.author?.name || 'YouTube'
  }));
}

function waitForFirstAudioChunk(stream, proc, timeoutMs = 10_000) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (fn, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stream.off('readable', onReadable);
      stream.off('end', onEnd);
      stream.off('close', onEnd);
      stream.off('error', onErr);
      if (proc) proc.off('exit', onExit);
      fn(val);
    };
    const onReadable = () => done(resolve, true);
    const onEnd = () => done(reject, new Error('Luồng âm thanh kết thúc mà không có dữ liệu (0 byte)'));
    const onErr = (err) => done(reject, err || new Error('Lỗi luồng âm thanh'));
    const onExit = (code) => {
      if (code && code !== 0) done(reject, new Error(`Tiến trình giải mã âm thanh thoát sớm (mã ${code})`));
    };
    const timer = setTimeout(() => done(reject, new Error('Quá thời gian chờ luồng âm thanh (10s)')), timeoutMs);
    if (timer.unref) timer.unref();
    stream.once('readable', onReadable);
    stream.once('end', onEnd);
    stream.once('close', onEnd);
    stream.once('error', onErr);
    if (proc) proc.once('exit', onExit);
  });
}

function buildFfmpegAudioFilters(state) {
  const parts = [];
  const volRatio = Math.max(0.01, Math.min(1.5, (Number(state?.volume) || 80) / 100));
  if (Math.abs(volRatio - 1) > 0.01) {
    parts.push(`volume=${volRatio.toFixed(2)}`);
  }
  const filterSpec = AUDIO_FILTERS[state?.filter || 'off']?.af;
  if (filterSpec) parts.push(filterSpec);
  return parts.length ? parts.join(',') : null;
}

function createAudioByteCounter(state) {
  return new Transform({
    highWaterMark: PCM_BUFFER_BYTES,
    transform(chunk, _enc, cb) {
      state.lastStreamBytes = (state.lastStreamBytes || 0) + chunk.length;
      cb(null, chunk);
    }
  });
}

function spawnBufferedFfmpeg(state, directUrl, startSec = 0, httpHeaders = null) {
  const ffmpegBin = getFfmpegBin();
  const userAgent = httpHeaders?.['User-Agent'] || httpHeaders?.['user-agent'] || STREAM_USER_AGENT;
  const args = [
    '-protocol_whitelist', 'file,http,https,tcp,tls,crypto',
    '-reconnect', '1',
    '-reconnect_streamed', '1',
    '-reconnect_on_network_error', '1',
    '-reconnect_on_http_error', '4xx,5xx',
    '-reconnect_delay_max', '5',
    '-user_agent', userAgent
  ];
  if (httpHeaders && typeof httpHeaders === 'object') {
    const headerLines = Object.entries(httpHeaders)
      .filter(([k, v]) => v && !/^(user-agent|accept-encoding|host|connection|content-length)$/i.test(k))
      .map(([k, v]) => `${k}: ${v}`)
      .join('\r\n');
    if (headerLines) args.push('-headers', `${headerLines}\r\n`);
  }
  if (startSec >= 1) args.push('-ss', String(startSec));
  args.push('-i', directUrl, '-vn');
  const af = buildFfmpegAudioFilters(state);
  if (af) args.push('-af', af);
  // Mã hoá Ogg/Opus trực tiếp bằng libopus C của FFmpeg (không tốn CPU opusscript JS & không xung đột VolumeTransformer!)
  args.push(
    '-c:a', 'libopus',
    '-b:a', '128k',
    '-vbr', 'on',
    '-application', 'audio',
    '-ar', '48000',
    '-ac', '2',
    '-f', 'ogg',
    '-loglevel', 'error',
    'pipe:1'
  );

  const ff = spawn(ffmpegBin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  state.ffmpegProcess = ff;
  state.lastStreamBytes = 0;

  // Một luồng Transform duy nhất (không gắn đồng thời ff.stdout.on('data') + pipe gây race condition!)
  const audioBuffer = createAudioByteCounter(state);
  state.pcmBuffer = audioBuffer;
  ff.stdout.pipe(audioBuffer);

  let ffErr = '';
  ff.stderr.on('data', (c) => { if (ffErr.length < 512) ffErr += c.toString(); });
  ff.on('error', (err) => console.error('⚠️ [music-ffmpeg]', err?.message || err));
  ff.on('close', (code) => {
    if (state.ffmpegProcess === ff) state.ffmpegProcess = null;
    if (code && code !== 0 && !ff.killed && ffErr.trim()) {
      recordMusicError(state.guildId, `ffmpeg: ${ffErr.trim().split('\n')[0]}`);
      console.error('⚠️ [music-ffmpeg-stream]', ffErr.trim().split('\n')[0]);
    }
  });
  audioBuffer.on('close', () => {
    if (!ff.killed) {
      try { ff.kill('SIGKILL'); } catch { /* bỏ qua */ }
    }
  });
  audioBuffer.on('error', () => {});
  ff.stdout.on('error', (err) => console.error('⚠️ [music-ffmpeg-out]', err?.message || err));

  return { stream: audioBuffer, proc: ff };
}

function spawnYtDlpToFfmpegPipe(state, trackUrl, startSec = 0, { playerClient = 'android_vr', binPathOverride = null } = {}) {
  const ffmpegBin = getFfmpegBin();
  const binPath = binPathOverride || ytDlpBinReady || getYtDlpBinPath();

  const ytArgs = [
    ...buildYtDlpBaseArgs(playerClient),
    '-f', 'bestaudio[protocol^=http]/bestaudio[ext=webm]/bestaudio[ext=m4a]/bestaudio/best',
    '--quiet',
    '--no-progress',
    '-o', '-',
    trackUrl
  ];
  const env = buildYtDlpEnv();
  const yt = spawn(binPath, ytArgs, { stdio: ['ignore', 'pipe', 'pipe'], env });
  state.ytDlpProcess = yt;

  const ffArgs = ['-i', 'pipe:0', '-vn'];
  if (startSec >= 1) ffArgs.push('-ss', String(startSec));
  const af = buildFfmpegAudioFilters(state);
  if (af) ffArgs.push('-af', af);
  ffArgs.push(
    '-c:a', 'libopus',
    '-b:a', '128k',
    '-vbr', 'on',
    '-application', 'audio',
    '-ar', '48000',
    '-ac', '2',
    '-f', 'ogg',
    '-loglevel', 'error',
    'pipe:1'
  );

  const ff = spawn(ffmpegBin, ffArgs, { stdio: ['pipe', 'pipe', 'pipe'], env });
  state.ffmpegProcess = ff;
  state.lastStreamBytes = 0;
  state.lastPipeStderr = '';

  const audioBuffer = createAudioByteCounter(state);
  state.pcmBuffer = audioBuffer;
  yt.stdout.pipe(ff.stdin);
  ff.stdout.pipe(audioBuffer);

  let stderrBuf = '';
  yt.stderr.on('data', (c) => {
    if (stderrBuf.length < 512) stderrBuf += c.toString();
    state.lastPipeStderr = stderrBuf.trim();
  });
  ff.stderr.on('data', (c) => {
    if (stderrBuf.length < 1024) stderrBuf += c.toString();
    state.lastPipeStderr = stderrBuf.trim();
  });
  yt.on('error', (err) => {
    recordMusicError(state.guildId, `yt-dlp: ${err?.message || err}`);
    console.error('⚠️ [music-ytdlp-pipe]', err?.message || err);
  });
  ff.on('error', (err) => {
    recordMusicError(state.guildId, `ffmpeg: ${err?.message || err}`);
    console.error('⚠️ [music-ffmpeg-pipe]', err?.message || err);
  });
  yt.stdout.on('error', () => {});
  ff.stdin.on('error', () => {});
  ff.stdout.on('error', () => {});
  audioBuffer.on('error', () => {});
  audioBuffer.on('close', () => {
    for (const p of [yt, ff]) {
      if (!p.killed) {
        try { p.kill('SIGKILL'); } catch { /* bỏ qua */ }
      }
    }
  });
  yt.on('close', (code) => {
    if (state.ytDlpProcess === yt) state.ytDlpProcess = null;
    if (code && code !== 0 && !yt.killed && stderrBuf.trim()) {
      const firstLine = stderrBuf.trim().split('\n')[0];
      recordMusicError(state.guildId, firstLine);
      console.warn('⚠️ [music-ytdlp-stream]', firstLine);
    }
  });
  ff.on('close', () => {
    if (state.ffmpegProcess === ff) state.ffmpegProcess = null;
  });

  return { stream: audioBuffer, proc: ff };
}

/**
 * Tạo luồng âm thanh bền vững + xác thực đã có byte PCM thật trước khi phát:
 * 1) Dùng directUrl (đa client YouTube + khớp chính xác HTTP Headers/UA) + ffmpeg auto-reconnect + 4MB RAM buffer.
 * 2) Nếu directUrl lỗi hoặc 403 -> thử pipe trực tiếp yt-dlp (xoay vòng client tv -> ios -> default).
 * 3) Nếu IP VPS bị YouTube chặn ("Sign in to confirm you're not a bot") -> tự động phát bản tương ứng trên SoundCloud (scsearch1:).
 */
async function createTrackResource(state, track, startSec = 0, { cachedDirectUrl = null, cachedDirectUrlAt = 0 } = {}) {
  const clampedStart = track.durationSec > 0
    ? Math.max(0, Math.min(Math.floor(startSec), Math.max(0, track.durationSec - 4)))
    : Math.max(0, Math.floor(startSec));

  const freshCached = cachedDirectUrl && cachedDirectUrlAt && (Date.now() - cachedDirectUrlAt < DIRECT_URL_TTL_MS)
    ? cachedDirectUrl
    : null;

  await ensureFfmpegBin().catch(() => {});
  let binPath = await ensureYtDlpBin();
  let lastErr = null;

  const { voice } = ensureLibs();
  const hasCookies = Boolean(getCookiesPath());
  const ytIpKnownBlocked = !hasCookies && Date.now() < youtubeIpBlockedUntil;
  const ytId = extractYouTubeId(track.url);
  let ytBotBlockedThisTrack = ytIpKnownBlocked;

  // 1) Thử directUrl YouTube (chỉ chạy nếu IP VPS chưa bị đánh dấu YouTube bot-check, hoặc đã có cookies.txt)
  if (!ytIpKnownBlocked || freshCached) {
    try {
      const resolved = freshCached
        ? { url: freshCached, headers: null }
        : await execYtDlpDirectUrl(binPath, track.url);
      state.currentDirectUrl = resolved.url;
      state.currentDirectUrlAt = freshCached ? cachedDirectUrlAt : Date.now();
      const { stream, proc } = spawnBufferedFfmpeg(state, resolved.url, clampedStart, resolved.headers);
      await waitForFirstAudioChunk(stream, proc, 12_000);
      const resource = voice.createAudioResource(stream, {
        inputType: voice.StreamType.OggOpus,
        inlineVolume: false
      });
      return { resource, appliedOffsetSec: clampedStart };
    } catch (err) {
      lastErr = err;
      if (YT_BOTCHECK_RE.test(err?.message || '')) {
        ytBotBlockedThisTrack = true;
        if (!hasCookies) youtubeIpBlockedUntil = Date.now() + 30 * 60_000;
      }
      console.warn('⚠️ [music-direct-fallback]', err?.message || err);
      killStreamProcesses(state);
      state.currentDirectUrl = null;
      state.currentDirectUrlAt = 0;
    }
  }

  // 2) Fallback pipe trực tiếp yt-dlp -> ffmpeg (BỎ QUA NGAY nếu YouTube đã báo bot-check IP VPS để không mất 20-30s vô ích!)
  if (!ytBotBlockedThisTrack) {
    for (const client of ['android_vr', 'tv', 'ios', 'default']) {
      try {
        const { stream, proc } = spawnYtDlpToFfmpegPipe(state, track.url, clampedStart, { playerClient: client, binPathOverride: binPath });
        await waitForFirstAudioChunk(stream, proc, 12_000);
        const resource = voice.createAudioResource(stream, {
          inputType: voice.StreamType.OggOpus,
          inlineVolume: false
        });
        return { resource, appliedOffsetSec: clampedStart };
      } catch (err) {
        lastErr = err;
        killStreamProcesses(state);
        if (YT_BOTCHECK_RE.test(state.lastPipeStderr || err?.message || '')) {
          ytBotBlockedThisTrack = true;
          if (!hasCookies) youtubeIpBlockedUntil = Date.now() + 30 * 60_000;
          break;
        }
        if (PYI_ERROR_RE.test(err?.message || '')) {
          binPath = await ensureYtDlpBin({ forceRedownload: true }).catch(() => binPath);
        }
      }
    }
  }

  // 3) Fallback SoundCloud (NHANH NHẤT khi IP VPS bị YouTube chặn bot-check — SoundCloud không bao giờ chặn IP Datacenter!)
  const scMulti = buildSoundCloudQuery(track, { multi: true });
  if (scMulti) {
    try {
      const pickedScUrl = await pickFullSoundCloudUrl(binPath, scMulti);
      const scTarget = pickedScUrl || buildSoundCloudQuery(track, { multi: false });
      console.warn(`🔄 [music-sc-fallback] IP VPS bị YouTube chặn — chuyển tức thì sang SoundCloud cho "${track.title}" (${scTarget}).`);
      const { stream, proc } = spawnYtDlpToFfmpegPipe(state, scTarget, clampedStart, { playerClient: null, binPathOverride: binPath });
      await waitForFirstAudioChunk(stream, proc, 15_000);
      const resource = voice.createAudioResource(stream, {
        inputType: voice.StreamType.OggOpus,
        inlineVolume: false
      });
      return { resource, appliedOffsetSec: clampedStart };
    } catch (scErr) {
      const pipeDetail = state.lastPipeStderr ? ` (${state.lastPipeStderr.split('\n')[0]})` : '';
      lastErr = new Error(`${scErr?.message || scErr}${pipeDetail}`);
      console.error('❌ [music-sc-fallback-fail]', lastErr.message);
      killStreamProcesses(state);
    }
  }

  // 4) Fallback Piped / Invidious Proxy cho đúng video ID YouTube (nếu bài hát không có trên SoundCloud)
  if (ytId) {
    try {
      const proxied = await resolveViaInvidiousOrPiped(ytId);
      if (proxied?.url) {
        console.warn(`🔄 [music-proxy-fallback] Dùng luồng dự phòng ${proxied.source} cho "${track.title}".`);
        const { stream, proc } = spawnBufferedFfmpeg(state, proxied.url, clampedStart, null);
        await waitForFirstAudioChunk(stream, proc, 12_000);
        const resource = voice.createAudioResource(stream, {
          inputType: voice.StreamType.OggOpus,
          inlineVolume: false
        });
        return { resource, appliedOffsetSec: clampedStart };
      }
    } catch (proxyErr) {
      lastErr = proxyErr;
      killStreamProcesses(state);
    }
  }

  state.lastError = lastErr?.message || 'Không rõ lỗi luồng âm thanh';
  recordMusicError(state.guildId, state.lastError);
  throw new Error(`Không thể tải luồng âm thanh (${state.lastError}). Hãy dùng \`/music doctor\` hoặc thêm \`data/youtube-cookies.txt\`.`);
}

async function playTrack(state, track, { startSec = 0, silent = false, preservePaused = false, cachedDirectUrl = null, cachedDirectUrlAt = 0, isAutoHeal = false } = {}) {
  if (state.idleTimer) {
    clearTimeout(state.idleTimer);
    state.idleTimer = null;
  }

  const seq = ++state.playSeq;
  killStreamProcesses(state);
  state.current = track;
  state.skipRequested = false;
  state.skipVotes = new Set();
  state.paused = Boolean(preservePaused);
  if (startSec === 0 && !isAutoHeal) {
    state.streamRetries = 0;
    state.currentDirectUrl = null;
    state.currentDirectUrlAt = 0;
  }

  // Ưu tiên phát qua Lavalink v4 (kiểu Lavamusic: chạy trên node từ xa, không dính chặn IP YouTube của VPS!)
  const guild = state.guild || state.client?.guilds?.cache?.get(state.guildId) || null;
  if (lavalink.isReady() && guild && state.voiceChannelId) {
    try {
      const lvTrack = await lavalink.loadTrackForGzw(track);
      if (lvTrack?.encoded) {
        if (state.playSeq !== seq || state.manualStop) return;
        // Giải phóng kết nối @discordjs/voice cục bộ (nếu có) để nhường quyền Voice cho Lavalink v4
        if (state.connection) {
          try { state.connection.destroy(); } catch { /* bỏ qua */ }
          state.connection = null;
        }
        await lavalink.playOnLavalink(guild, state.voiceChannelId, lvTrack.encoded, {
          positionMs: Math.max(0, Math.floor(startSec)) * 1000,
          volume: state.volume,
          paused: Boolean(preservePaused),
          filterKey: state.filter || 'off'
        });
        state.backend = 'lavalink';
        state.guild = guild;
        state.trackSeekOffsetSec = Math.max(0, Math.floor(startSec));
        state.trackStartedAt = Date.now();
        state.pausedPositionSec = state.trackSeekOffsetSec;
        state.resource = null;
        persistSession(state);
        if (!silent && state.client && state.textChannelId) {
          const ch = await state.client.channels.fetch(state.textChannelId).catch(() => null);
          if (ch?.isTextBased()) {
            const payload = buildNowPlayingPayload(state.guildId, state.client);
            const sent = await ch.send(payload).catch(() => null);
            if (sent) state.nowPlayingMessageId = sent.id;
          }
        }
        return;
      }
    } catch (lvErr) {
      console.warn('⚠️ [music-lavalink-fallback]', lvErr?.message || lvErr);
      recordMusicError(state.guildId, `Lavalink: ${lvErr?.message || lvErr}`);
    }
  }

  // Fallback cục bộ (SoundCloud / Piped / FFmpeg OggOpus) nếu chưa có node Lavalink v4 hoạt động
  state.backend = 'local';
  if (guild && state.voiceChannelId && (!state.connection || state.connection.state.status === ensureLibs().voice.VoiceConnectionStatus.Destroyed)) {
    const ok = await ensureVoiceConnected(state, guild, { maxRetries: 3 });
    if (!ok) throw new Error('Không thể thiết lập kết nối âm thanh Voice.');
  }

  const { resource, appliedOffsetSec } = await createTrackResource(state, track, startSec, { cachedDirectUrl, cachedDirectUrlAt });
  if (state.playSeq !== seq || state.manualStop) {
    killStreamProcesses(state);
    return;
  }

  state.trackSeekOffsetSec = appliedOffsetSec;
  state.trackStartedAt = Date.now();
  state.pausedPositionSec = appliedOffsetSec;
  resource.volume?.setVolume(Math.max(0, Math.min(1.5, state.volume / 100)));
  state.resource = resource;
  // Luôn đảm bảo VoiceConnection đang subscribe player trước khi phát
  if (state.connection) {
    try { state.connection.subscribe(state.player); } catch { /* bỏ qua */ }
  }
  state.player.play(resource);
  if (preservePaused) {
    try { state.player.pause(); } catch { /* bỏ qua */ }
  }
  persistSession(state);

  if (!silent && state.client && state.textChannelId) {
    const ch = await state.client.channels.fetch(state.textChannelId).catch(() => null);
    if (ch?.isTextBased()) {
      const payload = buildNowPlayingPayload(state.guildId, state.client);
      const sent = await ch.send(payload).catch(() => null);
      if (sent) state.nowPlayingMessageId = sent.id;
    }
  }
}

async function findAutoplayTrack(finished, history = [], customLavalink = null) {
  if (!finished) return null;
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9\u00C0-\u024F\u1E00-\u1EFF]+/gi, ' ').trim();
  const seenIds = new Set([finished.id, ...history.map((h) => h.id)].filter(Boolean));
  const seenTitles = new Set([norm(finished.title), ...history.map((h) => norm(h.title))].filter(Boolean));

  const cleanAuthor = String(finished.author || '').replace(/^(youtube|soundcloud|unknown|vevo)$/i, '').trim();
  const cleanTitle = String(finished.title || '')
    .replace(/\[[^\]]*\]|\([^)]*(official|lyric|lyrics|audio|mv|video|hd|4k|full)[^)]*\)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const queries = [
    cleanAuthor && cleanTitle ? `${cleanAuthor} ${cleanTitle}` : cleanTitle,
    cleanAuthor ? `${cleanAuthor} songs mix` : `${cleanTitle} mix`,
    `${cleanTitle} official`
  ].filter(Boolean);

  for (const q of queries) {
    try {
      const candidates = await searchTracks(q, 8);
      const pick = candidates.find((c) => c?.id && !seenIds.has(c.id) && !seenTitles.has(norm(c.title)));
      if (pick) return pick;
    } catch { /* thử chiến lược tiếp theo */ }
  }

  // Fallback trực tiếp qua Lavalink remote (ytmsearch / scsearch) nếu yt-search trả rỗng
  const lv = customLavalink || lavalink;
  if (lv && lv.isReady() && cleanTitle) {
    for (const prefix of ['ytmsearch:', 'scsearch:']) {
      try {
        const res = await lv.restRequest(`/v4/loadtracks?identifier=${encodeURIComponent(`${prefix}${cleanAuthor || cleanTitle}`)}`, { timeoutMs: 8_000 });
        const list = Array.isArray(res?.data) ? res.data : [];
        const picked = list.find((it) => it?.info?.identifier && !seenIds.has(it.info.identifier) && !seenTitles.has(norm(it.info.title)));
        if (picked?.info) {
          const sec = Math.floor((Number(picked.info.length) || 0) / 1000);
          return {
            id: picked.info.identifier,
            title: picked.info.title || 'Related Track',
            url: picked.info.uri || '',
            durationSec: sec,
            durationText: formatDuration(sec),
            thumbnail: picked.info.artworkUrl || null,
            author: picked.info.author || 'Autoplay'
          };
        }
      } catch { /* thử nguồn tiếp */ }
    }
  }
  return null;
}

async function handleTrackEnd(state, { fromError = false, cleanFinish = false } = {}) {
  if (state.manualStop) return;

  const finished = state.current;
  const wasSkip = state.skipRequested;
  state.skipRequested = false;

  if (state.reconnecting && finished) {
    const resumePos = getPlaybackPositionSec(state);
    state.pausedPositionSec = resumePos;
    persistSession(state);
    return;
  }

  // CHỈ auto-heal khi luồng bị đứt bất thường (TUYỆT ĐỐI không auto-heal khi Lavalink báo bài đã kết thúc trọn vẹn cleanFinish=true!)
  if (!cleanFinish && !wasSkip && finished && finished.durationSec > 15 && (state.lastStreamBytes > 0 || getPlaybackPositionSec(state) > 2)) {
    const pos = getPlaybackPositionSec(state);
    const remaining = finished.durationSec - pos;
    if ((fromError || remaining > 8) && pos >= 0 && state.streamRetries < 3) {
      state.streamRetries++;
      console.warn(`🔄 [music-autoheal] Luồng "${finished.title}" bị gián đoạn tại ${formatDuration(pos)} — tự phát tiếp (lần ${state.streamRetries}/3).`);
      await new Promise((r) => setTimeout(r, 700));
      if (state.manualStop || state.current?.id !== finished.id) return;
      try {
        await playTrack(state, finished, {
          startSec: pos,
          silent: true,
          preservePaused: state.paused,
          cachedDirectUrl: null,
          cachedDirectUrlAt: 0,
          isAutoHeal: true
        });
        return;
      } catch (err) {
        console.error('⚠️ [music-autoheal-fail]', err?.message || err);
      }
    }
  }

  state.streamRetries = 0;

  if (finished) {
    if (state.loopMode === 'track' && !wasSkip && !fromError) {
      return playTrack(state, finished, { startSec: 0, silent: true }).catch((err) => {
        console.error('⚠️ [music-loop-track-fail]', err?.message || err);
      });
    }
    state.history.push(finished);
    if (state.history.length > 30) state.history.shift();
    if (state.loopMode === 'queue') {
      state.queue.push(finished);
    }
  }

  // Vòng lặp chịu lỗi: nếu 1 bài trong hàng chờ lỗi nguồn thì tự nhảy sang bài kế tiếp thay vì đứng im!
  let skippedBroken = 0;
  while (state.queue.length && skippedBroken < 4) {
    const next = state.queue.shift();
    try {
      await playTrack(state, next);
      return;
    } catch (err) {
      skippedBroken++;
      console.warn(`⚠️ [music-queue-skip] Bỏ qua bài lỗi "${next?.title}":`, err?.message || err);
    }
  }

  if (state.autoplay && finished) {
    try {
      const pick = await findAutoplayTrack(finished, state.history);
      if (pick) {
        await playTrack(state, {
          ...pick,
          requesterId: state.client?.user?.id || '0',
          requesterTag: 'Autoplay'
        });
        return;
      }
    } catch (apErr) {
      console.warn('⚠️ [music-autoplay-fail]', apErr?.message || apErr);
    }
  }

  state.current = null;
  state.currentDirectUrl = null;
  state.currentDirectUrlAt = 0;
  state.resource = null;
  clearPersistedSession(state.guildId);

  // Nếu Bot Chính đang neo Treo Voice 24/7 ở phòng này -> tuyệt đối KHÔNG ngắt kết nối, chuyển êm sang keepalive im lặng!
  const voice247 = require('./voice247');
  if (voice247.isAnchored(state.guildId, state.voiceChannelId)) {
    if (state.backend === 'lavalink') {
      lavalink.destroyPlayer(state.guild, state.guildId, { keepVoice: true }).catch(() => {});
    }
    voice247.resumeAfterMusic(state.client, state.guildId).catch(() => {});
    return;
  }

  state.idleTimer = setTimeout(() => {
    destroyQueue(state.guildId);
  }, 180_000);
  if (state.idleTimer.unref) state.idleTimer.unref();
}

async function ensureVoiceConnected(state, guild, { maxRetries = 6 } = {}) {
  const { voice } = ensureLibs();
  if (!guild || !state || state.manualStop) return false;
  const targetVc = guild.channels?.cache?.get(state.voiceChannelId)
    || await guild.channels?.fetch?.(state.voiceChannelId).catch(() => null);
  if (!targetVc) return false;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    if (state.manualStop) return false;
    try {
      let conn = state.connection;
      const dead = !conn || conn.state.status === voice.VoiceConnectionStatus.Destroyed;
      if (!dead && conn.state.status === voice.VoiceConnectionStatus.Ready) {
        conn.subscribe(state.player);
        return true;
      }

      if (!dead && typeof conn.rejoin === 'function') {
        conn.rejoin({ channelId: state.voiceChannelId, selfDeaf: true, selfMute: false });
      } else {
        try { conn?.destroy(); } catch { /* bỏ qua */ }
        conn = voice.joinVoiceChannel({
          channelId: state.voiceChannelId,
          guildId: state.guildId,
          adapterCreator: guild.voiceAdapterCreator,
          selfDeaf: true
        });
        conn.subscribe(state.player);
        attachConnectionHandlers(voice, state, conn, guild);
        state.connection = conn;
      }

      await voice.entersState(conn, voice.VoiceConnectionStatus.Ready, 12_000);
      conn.subscribe(state.player);
      return true;
    } catch {
      try { state.connection?.destroy(); } catch { /* bỏ qua */ }
      state.connection = null;
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, Math.min(4_000, attempt * 1_200)));
      }
    }
  }
  return false;
}

function attachConnectionHandlers(voice, state, conn, guild) {
  // Ngay khi Voice về trạng thái Ready sau bất kỳ lần chập chờn nào -> tự unpause ngay lập tức
  conn.on(voice.VoiceConnectionStatus.Ready, () => {
    if (state.manualStop || !state.current) return;
    conn.subscribe(state.player);
    if (!state.paused) {
      try { state.player.unpause(); } catch { /* bỏ qua */ }
    }
  });

  conn.on(voice.VoiceConnectionStatus.Disconnected, async () => {
    if (state.manualStop) return;
    try {
      // Cho Discord đủ 8 giây tự resume voice (giữ nguyên âm thanh không bị cắt đột ngột)
      await Promise.race([
        voice.entersState(conn, voice.VoiceConnectionStatus.Signalling, 8_000),
        voice.entersState(conn, voice.VoiceConnectionStatus.Connecting, 8_000)
      ]);
      return;
    } catch {
      if (state.manualStop || !state.current || state.reconnecting) {
        if (!state.current) destroyQueue(state.guildId);
        return;
      }
      state.reconnecting = true;
      const resumePos = getPlaybackPositionSec(state);
      state.pausedPositionSec = resumePos;
      persistSession(state);
      try {
        const ok = await ensureVoiceConnected(state, guild, { maxRetries: 6 });
        if (ok && !state.manualStop && state.current) {
          const isIdle = state.player.state.status === voice.AudioPlayerStatus.Idle;
          if (isIdle) {
            await playTrack(state, state.current, {
              startSec: resumePos,
              silent: true,
              preservePaused: state.paused,
              cachedDirectUrl: state.currentDirectUrl,
              cachedDirectUrlAt: state.currentDirectUrlAt
            });
          } else if (!state.paused) {
            state.player.unpause();
          }
        }
      } catch { /* sẽ nối lại ngay khi shardResume/shardReady */ } finally {
        state.reconnecting = false;
      }
    }
  });
}

async function resumeActiveVoices(client) {
  if (!client) return 0;
  let resumed = 0;
  for (const state of queues.values()) {
    if (state.manualStop || !state.current) continue;
    const guild = client.guilds.cache.get(state.guildId);
    if (!guild) continue;
    state.client = client;
    if (state.reconnecting) continue;
    state.reconnecting = true;
    try {
      const { voice } = ensureLibs();
      const resumePos = getPlaybackPositionSec(state);
      const ok = await ensureVoiceConnected(state, guild, { maxRetries: 5 });
      if (ok && !state.manualStop && state.current) {
        const isIdle = state.player.state.status === voice.AudioPlayerStatus.Idle;
        if (isIdle) {
          await playTrack(state, state.current, {
            startSec: resumePos,
            silent: true,
            preservePaused: state.paused,
            cachedDirectUrl: state.currentDirectUrl,
            cachedDirectUrlAt: state.currentDirectUrlAt
          });
        } else if (!state.paused) {
          state.player.unpause();
        }
        resumed++;
      }
    } catch { /* bỏ qua */ } finally {
      state.reconnecting = false;
    }
  }
  return resumed;
}

/**
 * Tự động khôi phục tất cả phiên nhạc sau khi bot khởi động lại:
 * - Dùng guild.voiceStates.cache để kiểm tra người nghe chính xác ngay tại thời điểm clientReady (không bao giờ xoá nhầm phiên khi members cache chưa nạp).
 * - Dùng directUrl đã cache sẵn để phát tiếp chỉ trong ~150ms và có vòng thử lại tự động nếu voice handshake chậm.
 */
async function restoreMusicSessions(client, { attempt = 1 } = {}) {
  if (!client) return 0;
  const saved = listPersistedSessions(SESSION_MAX_AGE_MS);
  if (!saved.length) return 0;

  let restored = 0;
  let needsRetry = false;

  for (const sess of saved) {
    if (!sess.current && !sess.queue.length) {
      clearPersistedSession(sess.guildId);
      continue;
    }
    if (queues.has(sess.guildId)) continue;

    const guild = client.guilds.cache.get(sess.guildId)
      || await client.guilds.fetch(sess.guildId).catch(() => null);
    if (!guild) {
      if (attempt < 3) needsRetry = true;
      continue;
    }

    const vc = guild.channels.cache.get(sess.voiceChannelId)
      || await guild.channels.fetch(sess.voiceChannelId).catch(() => null);
    if (!vc || !vc.isVoiceBased?.()) {
      clearPersistedSession(sess.guildId);
      continue;
    }

    // Chỉ dọn phiên nếu Discord ĐÃ nạp voiceStates mà thực sự không còn ai nghe và phiên đã cũ > 20s
    const vsPopulated = (guild.voiceStates?.cache?.size || 0) > 0;
    const listeners = countVoiceListeners(guild, sess.voiceChannelId, client.user?.id);
    const sessionAgeMs = Date.now() - sess.updatedAt;
    if (vsPopulated && listeners === 0 && sessionAgeMs > 20_000) {
      clearPersistedSession(sess.guildId);
      continue;
    }

    const state = createQueueState(sess.guildId, sess.textChannelId, sess.voiceChannelId);
    state.client = client;
    state.volume = sess.volume;
    state.loopMode = sess.loopMode;
    state.autoplay = sess.autoplay;
    state.queue = [...sess.queue];
    state.history = [...sess.history];
    state.paused = sess.paused;
    state.currentDirectUrl = sess.directUrl;
    state.currentDirectUrlAt = sess.directUrlAt;

    const connected = await ensureVoiceConnected(state, guild, { maxRetries: 4 });
    if (!connected) {
      destroyQueue(sess.guildId, { clearPersist: false });
      needsRetry = true;
      continue;
    }

    const track = sess.current || state.queue.shift();
    if (!track) {
      destroyQueue(sess.guildId, { clearPersist: true });
      continue;
    }

    const downSec = sess.paused ? 0 : Math.min(25, Math.max(0, Math.floor((Date.now() - sess.updatedAt) / 1000)));
    let resumeSec = sess.positionSec + downSec;
    if (track.durationSec > 0 && resumeSec >= track.durationSec - 4) {
      const next = state.queue.shift();
      if (next) {
        await playTrack(state, next, { startSec: 0, silent: true, preservePaused: sess.paused });
        restored++;
        continue;
      }
      resumeSec = 0;
    }

    try {
      await playTrack(state, track, {
        startSec: resumeSec,
        silent: true,
        preservePaused: sess.paused,
        cachedDirectUrl: sess.directUrl,
        cachedDirectUrlAt: sess.directUrlAt
      });
      console.log(`🎶 [music-restore] Đã nối mạch "${track.title}" tại ${formatDuration(resumeSec)} trong #${vc.name} (${guild.name}).`);
      restored++;
    } catch (err) {
      console.error(`⚠️ [music-restore] Lỗi phát tiếp trong ${guild.name}:`, err?.message || err);
      destroyQueue(sess.guildId, { clearPersist: false });
      needsRetry = true;
    }
  }

  if (needsRetry && attempt < 3) {
    const delayMs = attempt === 1 ? 3_000 : 7_000;
    setTimeout(() => {
      restoreMusicSessions(client, { attempt: attempt + 1 }).catch(() => {});
    }, delayMs).unref();
  }

  return restored;
}

async function connectAndPlay(interaction, tracks, { mode = 'append' } = {}) {
  const { voice } = ensureLibs();
  const vc = interaction.member?.voice?.channel;
  if (!vc) {
    return { error: '❌ Bạn cần vào một kênh thoại (Voice Channel) trước khi phát nhạc!' };
  }

  // Hệ thống Phân Thân + Bảo vệ phòng Treo Voice 24/7 của Bot Chính:
  const voice247 = require('./voice247');
  const musicClones = require('./musicClones');
  const existingClone = musicClones.findCloneInChannel(interaction.guildId, vc.id);
  if (existingClone) {
    return musicClones.enqueueOnClone(existingClone, interaction, tracks, { mode });
  }

  const anchor = voice247.getAnchor(interaction.guildId);
  const mainBusyElsewhere = Boolean(
    (anchor && String(anchor.channelId) !== String(vc.id))
    || (getQueue(interaction.guildId)?.current && String(getQueue(interaction.guildId).voiceChannelId) !== String(vc.id))
  );
  if (mainBusyElsewhere) {
    const freeClone = musicClones.findAvailableCloneForGuild(interaction.guildId, vc.id);
    if (freeClone) {
      return musicClones.enqueueOnClone(freeClone, interaction, tracks, { mode });
    }
    if (anchor && String(anchor.channelId) !== String(vc.id)) {
      return {
        error: `🔒 Bot chính đang được neo **Treo Voice 24/7** tại <#${anchor.channelId}> (không được rời phòng để giữ nguyên thời gian treo)!\n`
          + `🧬 Để phát nhạc ở phòng khác song song, Chủ Bot hãy thêm token **Phân Thân** vào \`.env\` (\`MUSIC_CLONE_TOKENS=...\`) rồi mời Phân Thân vào server bằng \`/hqmt clones\`, hoặc mời mọi người vào chung <#${anchor.channelId}> để nghe nhạc trực tiếp!`
      };
    }
  }

  let state = getQueue(interaction.guildId);
  if (!state) {
    state = createQueueState(interaction.guildId, interaction.channelId, vc.id);
  }
  state.manualStop = false;
  state.voiceChannelId = vc.id;
  state.client = interaction.client;
  state.guild = interaction.guild;
  state.textChannelId = interaction.channelId;

  // Nếu Lavalink v4 đã sẵn sàng -> để Lavalink tự vào Voice qua Gateway OP 4 (không mở @discordjs/voice trùng lặp!)
  if (anchor && String(anchor.channelId) === String(vc.id)) {
    voice247.yieldForMusic(interaction.guildId);
  }
  if (!lavalink.isReady()) {
    if (!state.connection || state.connection.state.status === voice.VoiceConnectionStatus.Destroyed) {
      const conn = voice.joinVoiceChannel({
        channelId: vc.id,
        guildId: interaction.guildId,
        adapterCreator: interaction.guild.voiceAdapterCreator,
        selfDeaf: true,
        selfMute: false
      });
      conn.subscribe(state.player);
      attachConnectionHandlers(voice, state, conn, interaction.guild);
      state.connection = conn;
    }

    if (state.connection.state.status !== voice.VoiceConnectionStatus.Ready) {
      try {
        await voice.entersState(state.connection, voice.VoiceConnectionStatus.Ready, 15_000);
      } catch {
        destroyQueue(interaction.guildId);
        return { error: '❌ Không thể thiết lập kết nối âm thanh Voice (Ready timeout). Hãy kiểm tra quyền **Connect/Speak** của bot hoặc chạy `/music doctor`.' };
      }
    }
    state.connection.subscribe(state.player);
  }

  const wasIdle = !state.current;
  const first = tracks[0];
  const rest = tracks.slice(1);

  if (wasIdle || mode === 'playskip') {
    if (mode === 'playskip' && state.current) {
      state.history.push(state.current);
      if (state.history.length > 30) state.history.shift();
      state.skipRequested = true;
    }
    if (rest.length) {
      if (mode === 'playskip') state.queue.unshift(...rest);
      else state.queue.push(...rest);
    }
    try {
      await playTrack(state, first);
    } catch (err) {
      state.current = null;
      state.resource = null;
      clearPersistedSession(state.guildId);
      if (wasIdle && !state.queue.length) {
        destroyQueue(state.guildId);
      }
      throw err;
    }
    return { started: true, track: first, addedCount: tracks.length, skippedPrevious: mode === 'playskip' && !wasIdle };
  }

  if (mode === 'playtop') {
    state.queue.unshift(...tracks);
    persistSession(state);
    return { started: false, track: first, addedCount: tracks.length, position: 1, mode: 'playtop' };
  }

  state.queue.push(...tracks);
  persistSession(state);
  return { started: false, track: first, addedCount: tracks.length, position: state.queue.length - tracks.length + 1 };
}

async function summonToVoice(interaction) {
  const { voice } = ensureLibs();
  const vc = interaction.member?.voice?.channel;
  if (!vc) return { ok: false, error: '❌ Bạn cần vào một kênh thoại (Voice Channel) trước khi gọi bot!' };

  let state = getQueue(interaction.guildId);
  if (!state) state = createQueueState(interaction.guildId, interaction.channelId, vc.id);
  state.manualStop = false;
  state.voiceChannelId = vc.id;
  state.client = interaction.client;
  state.textChannelId = interaction.channelId;

  try {
    if (state.connection && state.connection.state.status !== voice.VoiceConnectionStatus.Destroyed) {
      if (state.connection.joinConfig?.channelId !== vc.id) {
        state.connection.rejoin({ channelId: vc.id, selfDeaf: true, selfMute: false });
      }
    } else {
      const conn = voice.joinVoiceChannel({
        channelId: vc.id,
        guildId: interaction.guildId,
        adapterCreator: interaction.guild.voiceAdapterCreator,
        selfDeaf: true,
        selfMute: false
      });
      conn.subscribe(state.player);
      attachConnectionHandlers(voice, state, conn, interaction.guild);
      state.connection = conn;
    }
    if (state.connection.state.status !== voice.VoiceConnectionStatus.Ready) {
      await voice.entersState(state.connection, voice.VoiceConnectionStatus.Ready, 15_000);
    }
    state.connection.subscribe(state.player);
    return { ok: true, channelId: vc.id, channelName: vc.name };
  } catch (err) {
    return { ok: false, error: `❌ Không thể vào kênh thoại: ${err?.message || 'Ready timeout'}` };
  }
}

async function voteSkip(guildId, userId, guild) {
  const state = getQueue(guildId);
  if (!state || !state.current) return { ok: false, error: 'Không có bài hát nào đang phát.' };
  if (!state.skipVotes) state.skipVotes = new Set();
  const humans = Math.max(1, countVoiceListeners(guild, state.voiceChannelId));
  const required = Math.max(1, Math.ceil(humans / 2));
  const already = state.skipVotes.has(userId);
  state.skipVotes.add(userId);
  const count = state.skipVotes.size;
  if (count >= required) {
    const skipped = await skipTrack(guildId);
    return { ok: true, skipped: true, track: skipped, count, required };
  }
  return { ok: true, skipped: false, already, count, required, track: state.current };
}

async function jumpTrack(guildId, deltaSec) {
  const state = getQueue(guildId);
  if (!state || !state.current) return { ok: false, error: 'Không có bài hát nào đang phát.' };
  const cur = getPlaybackPositionSec(state);
  const maxSec = state.current.durationSec > 4 ? state.current.durationSec - 2 : cur + Math.max(0, deltaSec);
  const target = Math.max(0, Math.min(maxSec, cur + Math.round(Number(deltaSec) || 0)));
  return seekTrack(guildId, target);
}

function leaveCleanup(guildId, guild) {
  const state = getQueue(guildId);
  if (!state || !state.queue.length) return { removed: 0, remaining: state?.queue?.length || 0 };
  const activeIds = new Set();
  for (const vs of guild.voiceStates?.cache?.values() || []) {
    if (vs.channelId === state.voiceChannelId && !vs.member?.user?.bot) activeIds.add(vs.id);
  }
  const before = state.queue.length;
  state.queue = state.queue.filter((t) => !t.requesterId || t.requesterId === '0' || activeIds.has(t.requesterId));
  const removed = before - state.queue.length;
  if (removed > 0) persistSession(state);
  return { removed, remaining: state.queue.length };
}

function toggleLike(guildId, userId, track) {
  if (!track || !track.url) return { ok: false, error: 'Không có bài hát hợp lệ.' };
  const trackId = String(track.id || extractYouTubeId(track.url) || track.url).slice(0, 120);
  const exists = db.prepare('SELECT 1 FROM music_likes WHERE guildId = ? AND userId = ? AND trackId = ?').get(guildId, userId, trackId);
  let liked = false;
  if (exists) {
    db.prepare('DELETE FROM music_likes WHERE guildId = ? AND userId = ? AND trackId = ?').run(guildId, userId, trackId);
    liked = false;
  } else {
    db.prepare(`
      INSERT OR REPLACE INTO music_likes (guildId, userId, trackId, title, url, author, durationSec, durationText, thumbnail, likedAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(guildId, userId, trackId, track.title || 'Unknown', track.url, track.author || 'YouTube', Number(track.durationSec) || 0, track.durationText || formatDuration(track.durationSec), track.thumbnail || null, Date.now());
    liked = true;
  }
  try {
    const backup = require('../monitor/backup');
    if (typeof backup.scheduleEarlyBackup === 'function') backup.scheduleEarlyBackup();
  } catch { /* bỏ qua */ }
  return { ok: true, liked, track };
}

function listLikedTracks(guildId, userId, limit = 25) {
  return db.prepare(`
    SELECT trackId AS id, title, url, author, durationSec, durationText, thumbnail, likedAt
    FROM music_likes
    WHERE guildId = ? AND userId = ?
    ORDER BY likedAt DESC
    LIMIT ?
  `).all(guildId, userId, limit);
}

function getPublicMusicSnapshot() {
  const sessions = [];
  for (const state of queues.values()) {
    if (state.manualStop || !state.current) continue;
    const guild = state.client?.guilds?.cache?.get(state.guildId);
    const vc = guild?.channels?.cache?.get(state.voiceChannelId);
    const posSec = getPlaybackPositionSec(state);
    sessions.push({
      guildId: state.guildId,
      guildName: guild?.name || 'GZW Server',
      voiceChannelName: vc?.name || 'Voice Channel',
      listeners: countVoiceListeners(guild, state.voiceChannelId),
      paused: Boolean(state.paused),
      volume: state.volume,
      loopMode: state.loopMode,
      autoplay: Boolean(state.autoplay),
      filter: state.filter || 'off',
      filterLabel: (AUDIO_FILTERS[state.filter || 'off'] || AUDIO_FILTERS.off).label,
      positionSec: posSec,
      positionText: formatDuration(posSec),
      current: {
        title: state.current.title,
        url: state.current.url,
        author: state.current.author,
        thumbnail: state.current.thumbnail,
        durationSec: state.current.durationSec,
        durationText: state.current.durationText,
        requesterTag: state.current.requesterTag || 'Member'
      },
      queueCount: state.queue.length,
      upNext: state.queue.slice(0, 5).map((t) => ({
        title: t.title,
        author: t.author,
        durationText: t.durationText
      }))
    });
  }
  const lastErrors = [];
  for (const [gid, msg] of lastErrorByGuild.entries()) {
    lastErrors.push({ guildId: gid, error: msg });
  }
  return {
    activeCount: sessions.length,
    sessions,
    lavalink: lavalink.getStatus(),
    lastErrors: lastErrors.slice(-5)
  };
}

function buildNowPlayingPayload(guildId, client) {
  const state = getQueue(guildId);
  if (!state || !state.current) {
    const empty = gzwEmbed(client, {
      color: GZW_COLORS.night,
      section: 'Music System • DJ GZW',
      title: '🎵 Hiện không có bài hát nào đang phát',
      description: '> Dùng `/music play <tên bài hoặc link>` để bắt đầu phát nhạc!'
    });
    return { embeds: [empty], components: [] };
  }

  const t = state.current;
  const loopText = state.loopMode === 'track' ? '🔂 Lặp 1 bài' : state.loopMode === 'queue' ? '🔁 Lặp hàng chờ' : '➡️ Tắt';
  const filterMeta = AUDIO_FILTERS[state.filter || 'off'] || AUDIO_FILTERS.off;
  const posSec = getPlaybackPositionSec(state);
  const nextTrack = state.queue[0];

  const embed = gzwEmbed(client, {
    color: state.paused ? GZW_COLORS.warning : GZW_COLORS.primary,
    section: 'Music System • Now Playing',
    title: `${state.paused ? '⏸️ Đang tạm dừng' : '🎶 Đang phát'} • ${t.title}`.slice(0, 250),
    thumbnail: t.thumbnail || true,
    description: [
      `> 🔗 **[Mở trên YouTube](${t.url})**`,
      `> 🎤 **Kênh:** \`${t.author}\``,
      `> ${buildProgressBar(posSec, t.durationSec)}`
    ].join('\n'),
    fields: [
      { name: '⏱️ Thời lượng', value: `\`${t.durationText}\``, inline: true },
      { name: '🔊 Âm lượng', value: `\`${state.volume}%\``, inline: true },
      { name: '🔁 Lặp', value: `\`${loopText}\``, inline: true },
      { name: '🎛️ Hiệu ứng', value: `\`${filterMeta.emoji} ${filterMeta.label}\``, inline: true },
      { name: '📋 Hàng chờ', value: `\`${state.queue.length} bài\``, inline: true },
      { name: '♾️ Autoplay', value: state.autoplay ? '`🟢 Bật`' : '`⚫ Tắt`', inline: true },
      { name: '👤 Yêu cầu bởi', value: `<@${t.requesterId}>`, inline: true },
      ...(nextTrack ? [{ name: '⏭️ Tiếp theo', value: `**${nextTrack.title}** (\`${nextTrack.durationText}\`)`, inline: false }] : [])
    ],
    footer: 'GZW Music v2 • DAVE E2EE + Bộ đệm 4MB chống rớt mạng 24/7'
  });

  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('music:prev').setEmoji('⏮️').setStyle(ButtonStyle.Secondary).setDisabled(state.history.length === 0),
    new ButtonBuilder().setCustomId('music:pause').setEmoji(state.paused ? '▶️' : '⏸️').setLabel(state.paused ? 'Tiếp tục' : 'Tạm dừng').setStyle(state.paused ? ButtonStyle.Success : ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('music:skip').setEmoji('⏭️').setLabel('Bỏ qua').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('music:stop').setEmoji('⏹️').setLabel('Dừng').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('music:loop').setEmoji('🔁').setLabel('Lặp').setStyle(state.loopMode === 'off' ? ButtonStyle.Secondary : ButtonStyle.Primary)
  );

  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('music:voldown').setEmoji('🔉').setLabel('-15%').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('music:volup').setEmoji('🔊').setLabel('+15%').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('music:shuffle').setEmoji('🔀').setLabel('Trộn').setStyle(ButtonStyle.Secondary).setDisabled(state.queue.length < 2),
    new ButtonBuilder().setCustomId('music:autoplay').setEmoji('♾️').setLabel('Autoplay').setStyle(state.autoplay ? ButtonStyle.Success : ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('music:queue').setEmoji('📜').setLabel('Hàng chờ').setStyle(ButtonStyle.Secondary)
  );

  return { embeds: [embed], components: [row1, row2] };
}

function buildQueueEmbed(guildId, client, page = 1) {
  const state = getQueue(guildId);
  if (!state || (!state.current && !state.queue.length)) {
    return gzwEmbed(client, {
      color: GZW_COLORS.night,
      section: 'Music System • Hàng Chờ',
      title: '📜 Hàng chờ đang trống',
      description: '> Dùng `/music play <tên bài hoặc link>` để thêm nhạc!'
    });
  }

  const perPage = 10;
  const totalPages = Math.max(1, Math.ceil(state.queue.length / perPage));
  const curPage = Math.max(1, Math.min(page, totalPages));
  const slice = state.queue.slice((curPage - 1) * perPage, curPage * perPage);

  const lines = slice.length
    ? slice.map((t, i) => {
        const idx = (curPage - 1) * perPage + i + 1;
        return `\`${idx}.\` **[${t.title}](${t.url})** — \`${t.durationText}\` (<@${t.requesterId}>)`;
      }).join('\n')
    : '_Không có bài nào tiếp theo trong hàng chờ._';

  const totalSec = state.queue.reduce((s, t) => s + (t.durationSec || 0), state.current?.durationSec || 0);

  return gzwEmbed(client, {
    color: GZW_COLORS.primary,
    section: 'Music System • Danh Sách Phát',
    title: `📜 Hàng Chờ Nhạc (${state.queue.length} bài chờ)`,
    description: [
      state.current ? `🎶 **Đang phát:** [${state.current.title}](${state.current.url}) (\`${state.current.durationText}\`)` : null,
      '',
      lines
    ].filter((x) => x !== null).join('\n'),
    footer: `Trang ${curPage}/${totalPages} • Tổng thời lượng: ${formatDuration(totalSec)}`
  });
}

function shuffleQueue(guildId) {
  const state = getQueue(guildId);
  if (!state || state.queue.length < 2) return false;
  for (let i = state.queue.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [state.queue[i], state.queue[j]] = [state.queue[j], state.queue[i]];
  }
  persistSession(state);
  return true;
}

function setVolume(guildId, vol) {
  const state = getQueue(guildId);
  if (!state) return null;
  const clamped = Math.max(1, Math.min(150, Math.round(Number(vol) || 80)));
  state.volume = clamped;
  if (state.backend === 'lavalink') {
    lavalink.setVolume(guildId, clamped).catch(() => {});
  } else if (state.resource?.volume) {
    state.resource.volume.setVolume(clamped / 100);
  } else if (state.current && !state.manualStop) {
    const pos = getPlaybackPositionSec(state);
    playTrack(state, state.current, {
      startSec: pos,
      silent: true,
      preservePaused: state.paused,
      cachedDirectUrl: state.currentDirectUrl,
      cachedDirectUrlAt: state.currentDirectUrlAt,
      isAutoHeal: true
    }).catch(() => {});
  }
  persistSession(state);
  return clamped;
}

function togglePause(guildId) {
  const state = getQueue(guildId);
  if (!state || !state.current) return null;
  if (state.paused) {
    if (state.backend === 'lavalink') lavalink.setPaused(guildId, false).catch(() => {});
    else state.player.unpause();
    state.paused = false;
    state.trackStartedAt = Date.now();
  } else {
    state.pausedPositionSec = getPlaybackPositionSec(state);
    if (state.backend === 'lavalink') lavalink.setPaused(guildId, true).catch(() => {});
    else state.player.pause();
    state.paused = true;
  }
  persistSession(state);
  return state.paused;
}

function cycleLoop(guildId, explicitMode = null) {
  const state = getQueue(guildId);
  if (!state) return null;
  if (explicitMode && ['off', 'track', 'queue'].includes(explicitMode)) {
    state.loopMode = explicitMode;
    persistSession(state);
    return state.loopMode;
  }
  const order = ['off', 'track', 'queue'];
  state.loopMode = order[(order.indexOf(state.loopMode) + 1) % order.length];
  persistSession(state);
  return state.loopMode;
}

async function skipTrack(guildId) {
  const state = getQueue(guildId);
  if (!state || !state.current) return null;
  const skipped = state.current;
  state.skipRequested = true;
  if (state.loopMode === 'track') state.loopMode = 'off';
  if (state.backend === 'lavalink') {
    await handleTrackEnd(state);
  } else {
    state.player.stop();
  }
  return skipped;
}

async function previousTrack(guildId) {
  const state = getQueue(guildId);
  if (!state || !state.history.length) return null;
  const prev = state.history.pop();
  if (state.current) state.queue.unshift(state.current);
  await playTrack(state, prev);
  return prev;
}

async function handleMusicButton(interaction) {
  const guildId = interaction.guildId;
  const userVc = interaction.member?.voice?.channelId;
  const musicClones = require('./musicClones');
  const clone = userVc ? musicClones.findCloneInChannel(guildId, userVc) : null;

  if (clone) {
    const cState = clone.queues.get(String(guildId));
    const cmd = interaction.customId.slice('music:'.length);
    if (cmd === 'queue') {
      return interaction.reply({ embeds: [musicClones.buildCloneQueueEmbed(clone, guildId, interaction.client, 1)], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    }
    if (cmd === 'pause') {
      musicClones.togglePauseOnClone(clone, guildId);
      return interaction.update(musicClones.buildCloneNowPlayingPayload(clone, guildId, interaction.client));
    }
    if (cmd === 'skip') {
      await musicClones.skipOnClone(clone, guildId);
      return interaction.reply({ content: `⏭️ [Phân Thân #${clone.index}] Đã chuyển sang bài tiếp theo!`, flags: MessageFlags.Ephemeral });
    }
    if (cmd === 'prev') {
      const prev = await musicClones.previousOnClone(clone, guildId);
      return interaction.reply({ content: prev ? `⏮️ [Phân Thân #${clone.index}] Đang phát lại: **${prev.title}**` : '⚠️ Không có bài trước đó.', flags: MessageFlags.Ephemeral });
    }
    if (cmd === 'stop') {
      await musicClones.stopCloneInGuild(clone, guildId);
      return interaction.update({ content: `⏹️ Phân Thân #${clone.index} đã dừng nhạc và rời kênh thoại.`, embeds: [], components: [] });
    }
    if (cmd === 'loop') {
      musicClones.cycleLoopOnClone(clone, guildId);
      return interaction.update(musicClones.buildCloneNowPlayingPayload(clone, guildId, interaction.client));
    }
    if (cmd === 'voldown') {
      musicClones.setVolumeOnClone(clone, guildId, (cState?.volume || 80) - 15);
      return interaction.update(musicClones.buildCloneNowPlayingPayload(clone, guildId, interaction.client));
    }
    if (cmd === 'volup') {
      musicClones.setVolumeOnClone(clone, guildId, (cState?.volume || 80) + 15);
      return interaction.update(musicClones.buildCloneNowPlayingPayload(clone, guildId, interaction.client));
    }
    if (cmd === 'shuffle') {
      musicClones.shuffleOnClone(clone, guildId);
      return interaction.reply({ content: `🔀 [Phân Thân #${clone.index}] Đã trộn ngẫu nhiên hàng chờ!`, flags: MessageFlags.Ephemeral });
    }
    if (cmd === 'autoplay' && cState) {
      cState.autoplay = !cState.autoplay;
      return interaction.update(musicClones.buildCloneNowPlayingPayload(clone, guildId, interaction.client));
    }
  }

  const state = getQueue(guildId);
  if (!state) {
    return interaction.reply({ content: 'ℹ️ Hiện không có trình phát nhạc nào đang chạy.', flags: MessageFlags.Ephemeral });
  }
  if (!userVc || userVc !== state.voiceChannelId) {
    return interaction.reply({ content: '❌ Bạn cần ở cùng kênh thoại với bot để điều khiển nhạc!', flags: MessageFlags.Ephemeral });
  }

  const cmd = interaction.customId.slice('music:'.length);
  if (cmd === 'queue') {
    return interaction.reply({ embeds: [buildQueueEmbed(guildId, interaction.client, 1)], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  }
  if (cmd === 'pause') {
    togglePause(guildId);
    return interaction.update(buildNowPlayingPayload(guildId, interaction.client));
  }
  if (cmd === 'skip') {
    await skipTrack(guildId);
    return interaction.reply({ content: '⏭️ Đã chuyển sang bài tiếp theo!', flags: MessageFlags.Ephemeral });
  }
  if (cmd === 'prev') {
    const prev = await previousTrack(guildId);
    return interaction.reply({ content: prev ? `⏮️ Đang phát lại: **${prev.title}**` : '⚠️ Không có bài trước đó.', flags: MessageFlags.Ephemeral });
  }
  if (cmd === 'stop') {
    const anchored = require('./voice247').isAnchored(guildId, state.voiceChannelId);
    destroyQueue(guildId);
    return interaction.update({
      content: anchored
        ? '⏹️ Đã dừng phát nhạc (Bot chính vẫn giữ nguyên chế độ **Treo Voice 24/7** trong phòng!).'
        : '⏹️ Đã dừng nhạc và rời kênh thoại.',
      embeds: [],
      components: []
    });
  }
  if (cmd === 'loop') {
    cycleLoop(guildId);
    return interaction.update(buildNowPlayingPayload(guildId, interaction.client));
  }
  if (cmd === 'voldown') {
    setVolume(guildId, state.volume - 15);
    return interaction.update(buildNowPlayingPayload(guildId, interaction.client));
  }
  if (cmd === 'volup') {
    setVolume(guildId, state.volume + 15);
    return interaction.update(buildNowPlayingPayload(guildId, interaction.client));
  }
  if (cmd === 'shuffle') {
    shuffleQueue(guildId);
    return interaction.reply({ content: '🔀 Đã trộn ngẫu nhiên hàng chờ!', flags: MessageFlags.Ephemeral });
  }
  if (cmd === 'autoplay') {
    state.autoplay = !state.autoplay;
    persistSession(state);
    return interaction.update(buildNowPlayingPayload(guildId, interaction.client));
  }
}

function handleVoiceStateUpdate(oldState, newState) {
  const guild = newState?.guild || oldState?.guild;
  if (!guild) return;
  const state = getQueue(guild.id);
  if (!state) return;

  const botId = guild.members?.me?.id || state.client?.user?.id;
  if (botId && newState?.id === botId) {
    if (newState.channelId && newState.channelId !== state.voiceChannelId) {
      state.voiceChannelId = newState.channelId;
      persistSession(state);
    } else if (!newState.channelId && !state.manualStop && state.current && !state.reconnecting) {
      state.reconnecting = true;
      const resumePos = getPlaybackPositionSec(state);
      state.pausedPositionSec = resumePos;
      persistSession(state);
      ensureVoiceConnected(state, guild, { maxRetries: 6 }).then(async (ok) => {
        if (!ok || state.manualStop || !state.current) return;
        const { voice } = ensureLibs();
        const isIdle = state.player.state.status === voice.AudioPlayerStatus.Idle;
        if (isIdle) {
          await playTrack(state, state.current, {
            startSec: resumePos,
            silent: true,
            preservePaused: state.paused,
            cachedDirectUrl: state.currentDirectUrl,
            cachedDirectUrlAt: state.currentDirectUrlAt
          });
        } else if (!state.paused) {
          state.player.unpause();
        }
      }).catch(() => {}).finally(() => {
        state.reconnecting = false;
      });
    }
  }

  const vc = guild.channels.cache.get(state.voiceChannelId);
  if (!vc) return destroyQueue(guild.id);

  // Dùng guild.voiceStates.cache để đếm chính xác kể cả khi members cache vừa khởi động
  const humans = countVoiceListeners(guild, state.voiceChannelId, botId);
  if (humans === 0) {
    if (!state.aloneTimer) {
      state.aloneTimer = setTimeout(() => {
        const cur = getQueue(guild.id);
        if (!cur || cur.reconnecting) return;
        if (countVoiceListeners(guild, cur.voiceChannelId, botId) === 0) {
          destroyQueue(guild.id);
        }
      }, 60_000);
      if (state.aloneTimer.unref) state.aloneTimer.unref();
    }
  } else if (state.aloneTimer) {
    clearTimeout(state.aloneTimer);
    state.aloneTimer = null;
  }
}

async function seekTrack(guildId, seconds) {
  const state = getQueue(guildId);
  if (!state || !state.current) return { ok: false, error: 'Không có bài hát nào đang phát.' };
  const target = Math.max(0, Math.floor(Number(seconds) || 0));
  if (state.current.durationSec > 0 && target >= state.current.durationSec) {
    return { ok: false, error: `Thời gian tua vượt quá độ dài bài hát (\`${state.current.durationText}\`).` };
  }
  if (state.backend === 'lavalink') {
    await lavalink.seek(guildId, target * 1000);
    state.trackSeekOffsetSec = target;
    state.trackStartedAt = Date.now();
    state.pausedPositionSec = target;
    return { ok: true, positionSec: target, track: state.current };
  }
  await playTrack(state, state.current, {
    startSec: target,
    silent: true,
    preservePaused: state.paused,
    cachedDirectUrl: state.currentDirectUrl,
    cachedDirectUrlAt: state.currentDirectUrlAt
  });
  return { ok: true, positionSec: target, track: state.current };
}

async function setFilter(guildId, filterKey) {
  const state = getQueue(guildId);
  if (!state || !state.current) return { ok: false, error: 'Không có bài hát nào đang phát.' };
  if (!AUDIO_FILTERS[filterKey]) return { ok: false, error: 'Hiệu ứng không hợp lệ.' };
  state.filter = filterKey;
  if (state.backend === 'lavalink') {
    await lavalink.setFilter(guildId, filterKey);
    return { ok: true, filter: AUDIO_FILTERS[filterKey], key: filterKey };
  }
  const pos = getPlaybackPositionSec(state);
  await playTrack(state, state.current, {
    startSec: pos,
    silent: true,
    preservePaused: state.paused,
    cachedDirectUrl: state.currentDirectUrl,
    cachedDirectUrlAt: state.currentDirectUrlAt
  });
  return { ok: true, filter: AUDIO_FILTERS[filterKey], key: filterKey };
}

function getDiagnostics(guildId) {
  const checkMod = (name) => {
    try { require.resolve(name); return true; } catch { return false; }
  };
  const state = guildId ? getQueue(guildId) : null;
  const ffmpegBin = getFfmpegBin();
  const ytDlpBin = getYtDlpBinPath();
  return {
    daveyInstalled: checkMod('@snazzah/davey'),
    sodiumInstalled: checkMod('libsodium-wrappers') || checkMod('sodium-native'),
    opusInstalled: checkMod('@discordjs/opus') || checkMod('opusscript'),
    ffmpegAvailable: Boolean(ffmpegBin && (ffmpegBin === 'ffmpeg' || fs.existsSync(ffmpegBin))),
    ffmpegPath: ffmpegBin,
    ytDlpAvailable: fs.existsSync(ytDlpBin),
    ytDlpPath: ytDlpBin,
    cookiesConfigured: Boolean(getCookiesPath()),
    connectionStatus: state?.connection?.state?.status || 'none',
    playerStatus: state?.player?.state?.status || 'none',
    currentTrack: state?.current?.title || null,
    filter: state?.filter || 'off',
    lastStreamBytes: state?.lastStreamBytes || 0,
    lastError: state?.lastError || (guildId ? lastErrorByGuild.get(guildId) : null) || null
  };
}

async function runMusicSelfCheck() {
  const execLine = (bin, args, opts = {}) => new Promise((resolve) => {
    execFile(bin, args, { timeout: 12_000, maxBuffer: 1024 * 1024, ...opts }, (err, stdout, stderr) => {
      if (err) return resolve(`ERR: ${(stderr || err.message || '').trim().split('\n')[0]}`);
      return resolve(String(stdout || '').trim().split('\n')[0] || 'OK');
    });
  });

  await ensureFfmpegBin().catch(() => {});
  const ffmpegBin = getFfmpegBin();
  const ytDlpBin = await ensureYtDlpBin().catch(() => getYtDlpBinPath());
  const ffExists = ffmpegBin === 'ffmpeg' ? 'PATH' : (fs.existsSync(ffmpegBin) ? 'OK' : 'MISSING');
  const ytExists = fs.existsSync(ytDlpBin) ? 'OK' : 'MISSING';

  const [ffVer, ytVer, scProbe] = await Promise.all([
    execLine(ffmpegBin, ['-version']),
    execLine(ytDlpBin, ['--version'], { env: buildYtDlpEnv() }),
    execLine(
      ytDlpBin,
      [...buildYtDlpBaseArgs(null), '-f', 'bestaudio[protocol^=http]/bestaudio/best', '--print', '%(title)s | %(duration)s | %(ext)s | %(protocol)s', 'scsearch1:Nhac Chill TikTok'],
      { env: buildYtDlpEnv() }
    )
  ]);

  const lines = [
    '=== GZW MUSIC SELF-CHECK ===',
    `Node: ${process.version} (${process.platform}/${process.arch})`,
    `FFmpeg: ${ffmpegBin} [${ffExists}] -> ${ffVer}`,
    `yt-dlp: ${ytDlpBin} [${ytExists}] -> ${ytVer}`,
    `SoundCloud probe: ${scProbe}`,
    `LastErrors: ${lastErrorByGuild.size ? [...lastErrorByGuild.entries()].map(([g, e]) => `${g}: ${e}`).join(' ; ') : 'none'}`,
    '============================'
  ];
  return lines.join('\n');
}

module.exports = {
  AUDIO_FILTERS,
  YTDLP_PLAYER_CLIENTS,
  buildYtDlpBaseArgs,
  buildYtDlpEnv,
  buildSoundCloudQuery,
  parseTimeToSeconds,
  buildProgressBar,
  formatDuration,
  getQueue,
  isPlayingInGuild,
  hasActiveSessions,
  countVoiceListeners,
  getPlaybackPositionSec,
  createQueueState,
  destroyQueue,
  persistSession,
  clearPersistedSession,
  listPersistedSessions,
  saveAllSessions,
  prepareForShutdown,
  restoreMusicSessions,
  resumeActiveVoices,
  resolveTracks,
  searchTracks,
  connectAndPlay,
  buildNowPlayingPayload,
  buildQueueEmbed,
  shuffleQueue,
  setVolume,
  togglePause,
  cycleLoop,
  skipTrack,
  previousTrack,
  seekTrack,
  setFilter,
  getDiagnostics,
  runMusicSelfCheck,
  findAutoplayTrack,
  summonToVoice,
  voteSkip,
  jumpTrack,
  leaveCleanup,
  toggleLike,
  listLikedTracks,
  getPublicMusicSnapshot,
  handleMusicButton,
  handleVoiceStateUpdate
};
