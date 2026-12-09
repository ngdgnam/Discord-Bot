'use strict';

const fs = require('fs');
const path = require('path');
const { PassThrough } = require('stream');
const { spawn, execFile } = require('child_process');
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags
} = require('discord.js');
const db = require('../database/db');
const { GZW_COLORS, gzwEmbed } = require('./theme');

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

let voiceLib = null;
let ytsLib = null;
let ytDlpBinReady = null;
let ytDlpInitPromise = null;

function ensureLibs() {
  if (!process.env.FFMPEG_PATH) {
    try {
      const ffmpegStatic = require('ffmpeg-static');
      if (ffmpegStatic) process.env.FFMPEG_PATH = ffmpegStatic;
    } catch { /* dùng ffmpeg hệ thống nếu có */ }
  }
  if (!voiceLib) voiceLib = require('@discordjs/voice');
  if (!ytsLib) ytsLib = require('yt-search');
  return { voice: voiceLib, yts: ytsLib };
}

function getFfmpegBin() {
  ensureLibs();
  return process.env.FFMPEG_PATH || 'ffmpeg';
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

async function ensureYtDlpBin() {
  if (ytDlpBinReady && fs.existsSync(ytDlpBinReady)) return ytDlpBinReady;
  if (ytDlpInitPromise) return ytDlpInitPromise;

  ytDlpInitPromise = (async () => {
    const binPath = getYtDlpBinPath();
    if (!fs.existsSync(binPath)) {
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
  return new Promise((resolve, reject) => {
    execFile(binPath, [url, '--dump-single-json', '--no-playlist', '--no-warnings'], { maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(stderr || err.message));
      try { resolve(JSON.parse(stdout)); } catch (e) { reject(e); }
    });
  });
}

function execYtDlpDirectUrl(binPath, url) {
  return new Promise((resolve, reject) => {
    execFile(
      binPath,
      [url, '-f', 'bestaudio/best', '--no-playlist', '--no-warnings', '-g'],
      { maxBuffer: 2 * 1024 * 1024, timeout: 15_000 },
      (err, stdout, stderr) => {
        if (err) return reject(new Error(stderr || err.message));
        const firstLine = String(stdout || '').split(/\r?\n/).map((s) => s.trim()).find((s) => /^https?:\/\//i.test(s));
        if (!firstLine) return reject(new Error('Không lấy được URL luồng âm thanh'));
        resolve(firstLine);
      }
    );
  });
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
    autoplay: false,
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
  state.manualStop = true;
  if (state.idleTimer) clearTimeout(state.idleTimer);
  if (state.aloneTimer) clearTimeout(state.aloneTimer);
  if (state.syncTimer) clearInterval(state.syncTimer);
  if (state.reconnectTimer) clearTimeout(state.reconnectTimer);
  killStreamProcesses(state);
  try { state.player.stop(true); } catch { /* bỏ qua */ }
  try { state.connection?.destroy(); } catch { /* bỏ qua */ }
  queues.delete(guildId);
  if (clearPersist) clearPersistedSession(guildId);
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

function spawnBufferedFfmpeg(state, directUrl, startSec = 0) {
  const { voice } = ensureLibs();
  const ffmpegBin = getFfmpegBin();
  const args = [
    '-reconnect', '1',
    '-reconnect_streamed', '1',
    '-reconnect_on_network_error', '1',
    '-reconnect_on_http_error', '4xx,5xx',
    '-reconnect_delay_max', '5'
  ];
  if (startSec >= 1) args.push('-ss', String(startSec));
  args.push(
    '-i', directUrl,
    '-vn',
    '-f', 's16le',
    '-ar', '48000',
    '-ac', '2',
    '-loglevel', 'error',
    'pipe:1'
  );

  const ff = spawn(ffmpegBin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  state.ffmpegProcess = ff;

  // Bộ đệm PCM 4MB (~21s âm thanh trong RAM) giúp phát mượt xuyên suốt lúc mạng chập chờn / tự nối lại HTTP
  const pcmBuffer = new PassThrough({ highWaterMark: PCM_BUFFER_BYTES });
  state.pcmBuffer = pcmBuffer;
  ff.stdout.pipe(pcmBuffer);

  let ffErr = '';
  ff.stderr.on('data', (c) => { if (ffErr.length < 512) ffErr += c.toString(); });
  ff.on('error', (err) => console.error('⚠️ [music-ffmpeg]', err?.message || err));
  ff.on('close', (code) => {
    if (state.ffmpegProcess === ff) state.ffmpegProcess = null;
    if (code && code !== 0 && !ff.killed && ffErr.trim()) {
      console.error('⚠️ [music-ffmpeg-stream]', ffErr.trim().split('\n')[0]);
    }
  });
  pcmBuffer.on('close', () => {
    if (!ff.killed) {
      try { ff.kill('SIGKILL'); } catch { /* bỏ qua */ }
    }
  });
  pcmBuffer.on('error', () => {});
  ff.stdout.on('error', (err) => console.error('⚠️ [music-ffmpeg-out]', err?.message || err));

  const resource = voice.createAudioResource(pcmBuffer, {
    inputType: voice.StreamType.Raw,
    inlineVolume: true
  });
  return resource;
}

/**
 * Tạo luồng âm thanh bền vững:
 * - Dùng cached directUrl (hoặc lấy qua yt-dlp -g) + ffmpeg auto-reconnect + 4MB RAM audio buffer
 *   để nhạc chạy xuyên suốt qua gián đoạn mạng ngắn và nối tức thì <150ms sau khi bot restart!
 * - Fallback tự động sang yt-dlp pipe stdout nếu directUrl hết hạn hoặc bị chặn.
 */
async function createTrackResource(state, track, startSec = 0, { cachedDirectUrl = null, cachedDirectUrlAt = 0 } = {}) {
  const { voice } = ensureLibs();
  const clampedStart = track.durationSec > 0
    ? Math.max(0, Math.min(Math.floor(startSec), Math.max(0, track.durationSec - 4)))
    : Math.max(0, Math.floor(startSec));

  const freshCached = cachedDirectUrl && cachedDirectUrlAt && (Date.now() - cachedDirectUrlAt < DIRECT_URL_TTL_MS)
    ? cachedDirectUrl
    : null;

  // 1) Nếu đã có directUrl hợp lệ hoặc cần tua giây chính xác -> chạy ffmpeg auto-reconnect + 4MB buffer ngay lập tức!
  if (freshCached || clampedStart >= 1) {
    try {
      const directUrl = freshCached || await execYtDlpDirectUrl(await ensureYtDlpBin(), track.url);
      state.currentDirectUrl = directUrl;
      state.currentDirectUrlAt = freshCached ? cachedDirectUrlAt : Date.now();
      const resource = spawnBufferedFfmpeg(state, directUrl, clampedStart);
      return { resource, appliedOffsetSec: clampedStart };
    } catch (err) {
      console.error('⚠️ [music-direct-fallback]', err?.message || err);
      killStreamProcesses(state);
      state.currentDirectUrl = null;
      state.currentDirectUrlAt = 0;
    }
  }

  // 2) Mặc định cho bài mới: thử directUrl + ffmpeg auto-reconnect trước (nhanh ~1s & chống đứt mạng cực tốt), fallback sang yt-dlp pipe
  const binPath = await ensureYtDlpBin();
  try {
    const directUrl = await execYtDlpDirectUrl(binPath, track.url);
    state.currentDirectUrl = directUrl;
    state.currentDirectUrlAt = Date.now();
    const resource = spawnBufferedFfmpeg(state, directUrl, 0);
    return { resource, appliedOffsetSec: 0 };
  } catch {
    killStreamProcesses(state);
  }

  const proc = spawn(binPath, [
    track.url,
    '-f', 'bestaudio/best',
    '--no-playlist',
    '--quiet',
    '--no-warnings',
    '-o', '-'
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  state.ytDlpProcess = proc;

  let stderrBuf = '';
  proc.stderr.on('data', (chunk) => {
    if (stderrBuf.length < 1024) stderrBuf += chunk.toString();
  });
  proc.on('error', (err) => console.error('⚠️ [music-ytdlp]', err?.message || err));
  proc.on('close', (code) => {
    if (state.ytDlpProcess === proc) state.ytDlpProcess = null;
    if (code && code !== 0 && !proc.killed && stderrBuf.trim()) {
      console.error('⚠️ [music-stream]', stderrBuf.trim().split('\n')[0]);
    }
  });
  proc.stdout.on('close', () => {
    if (!proc.killed) {
      try { proc.kill('SIGKILL'); } catch { /* bỏ qua */ }
    }
  });
  proc.stdout.on('error', (err) => console.error('⚠️ [music-stream]', err?.message || err));

  const resource = voice.createAudioResource(proc.stdout, {
    inputType: voice.StreamType.Arbitrary,
    inlineVolume: true
  });
  return { resource, appliedOffsetSec: 0 };
}

async function playTrack(state, track, { startSec = 0, silent = false, preservePaused = false, cachedDirectUrl = null, cachedDirectUrlAt = 0 } = {}) {
  if (state.idleTimer) {
    clearTimeout(state.idleTimer);
    state.idleTimer = null;
  }

  const seq = ++state.playSeq;
  killStreamProcesses(state);
  state.current = track;
  state.skipRequested = false;
  state.paused = Boolean(preservePaused);
  if (startSec === 0) {
    state.streamRetries = 0;
    state.currentDirectUrl = null;
    state.currentDirectUrlAt = 0;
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

async function handleTrackEnd(state, { fromError = false } = {}) {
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

  // Luồng bị đứt giữa chừng (chưa hết bài, không phải bấm Skip) -> tự nối lại đúng giây đang nghe!
  if (!wasSkip && finished && finished.durationSec > 15) {
    const pos = getPlaybackPositionSec(state);
    const remaining = finished.durationSec - pos;
    if ((fromError || remaining > 8) && pos >= 0 && state.streamRetries < 3) {
      state.streamRetries++;
      console.warn(`🔄 [music-autoheal] Luồng "${finished.title}" bị gián đoạn tại ${formatDuration(pos)} — tự phát tiếp (lần ${state.streamRetries}/3).`);
      await new Promise((r) => setTimeout(r, 700));
      if (state.manualStop || state.current?.id !== finished.id) return;
      try {
        // Nếu fail bằng cached URL thì bỏ cache để yt-dlp lấy URL mới
        await playTrack(state, finished, {
          startSec: pos,
          silent: true,
          preservePaused: state.paused,
          cachedDirectUrl: null,
          cachedDirectUrlAt: 0
        });
        return;
      } catch (err) {
        console.error('⚠️ [music-autoheal-fail]', err?.message || err);
      }
    }
  }

  state.streamRetries = 0;

  if (finished) {
    if (state.loopMode === 'track' && !wasSkip) {
      return playTrack(state, finished, { startSec: 0, silent: true });
    }
    state.history.push(finished);
    if (state.history.length > 30) state.history.shift();
    if (state.loopMode === 'queue') {
      state.queue.push(finished);
    }
  }

  const next = state.queue.shift();
  if (next) {
    return playTrack(state, next);
  }

  if (state.autoplay && finished) {
    try {
      const candidates = await searchTracks(`${finished.author} ${finished.title}`, 5);
      const historyIds = new Set(state.history.map((h) => h.id));
      const pick = candidates.find((c) => c.id !== finished.id && !historyIds.has(c.id)) || candidates[1];
      if (pick) {
        return playTrack(state, {
          ...pick,
          requesterId: state.client?.user?.id || '0',
          requesterTag: 'Autoplay'
        });
      }
    } catch { /* bỏ qua */ }
  }

  state.current = null;
  state.currentDirectUrl = null;
  state.currentDirectUrlAt = 0;
  state.resource = null;
  clearPersistedSession(state.guildId);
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

async function connectAndPlay(interaction, tracks) {
  const { voice } = ensureLibs();
  const vc = interaction.member?.voice?.channel;
  if (!vc) {
    return { error: '❌ Bạn cần vào một kênh thoại (Voice Channel) trước khi phát nhạc!' };
  }

  let state = getQueue(interaction.guildId);
  if (!state) {
    state = createQueueState(interaction.guildId, interaction.channelId, vc.id);
  }
  state.manualStop = false;
  state.voiceChannelId = vc.id;
  state.client = interaction.client;
  state.textChannelId = interaction.channelId;

  if (!state.connection || state.connection.state.status === voice.VoiceConnectionStatus.Destroyed) {
    const conn = voice.joinVoiceChannel({
      channelId: vc.id,
      guildId: interaction.guildId,
      adapterCreator: interaction.guild.voiceAdapterCreator,
      selfDeaf: true
    });
    conn.subscribe(state.player);
    attachConnectionHandlers(voice, state, conn, interaction.guild);
    state.connection = conn;
  }

  const wasIdle = !state.current;
  const first = tracks[0];
  const rest = tracks.slice(1);

  if (wasIdle) {
    state.queue.push(...rest);
    try {
      await playTrack(state, first);
    } catch (err) {
      state.current = null;
      state.resource = null;
      clearPersistedSession(state.guildId);
      throw err;
    }
    return { started: true, track: first, addedCount: tracks.length };
  }

  state.queue.push(...tracks);
  persistSession(state);
  return { started: false, track: first, addedCount: tracks.length, position: state.queue.length - tracks.length + 1 };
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
  const nextTrack = state.queue[0];

  const embed = gzwEmbed(client, {
    color: state.paused ? GZW_COLORS.warning : GZW_COLORS.primary,
    section: 'Music System • Now Playing',
    title: `${state.paused ? '⏸️ Đang tạm dừng' : '🎶 Đang phát'} • ${t.title}`.slice(0, 250),
    thumbnail: t.thumbnail || true,
    description: `> 🔗 **[Mở trên YouTube](${t.url})**\n> 🎤 **Kênh:** \`${t.author}\``,
    fields: [
      { name: '⏱️ Thời lượng', value: `\`${t.durationText}\``, inline: true },
      { name: '🔊 Âm lượng', value: `\`${state.volume}%\``, inline: true },
      { name: '🔁 Lặp', value: `\`${loopText}\``, inline: true },
      { name: '📋 Hàng chờ', value: `\`${state.queue.length} bài\``, inline: true },
      { name: '♾️ Autoplay', value: state.autoplay ? '`🟢 Bật`' : '`⚫ Tắt`', inline: true },
      { name: '👤 Yêu cầu bởi', value: `<@${t.requesterId}>`, inline: true },
      ...(nextTrack ? [{ name: '⏭️ Tiếp theo', value: `**${nextTrack.title}** (\`${nextTrack.durationText}\`)`, inline: false }] : [])
    ],
    footer: 'GZW Music • Bộ đệm chống rớt mạng & tự nối mạch 24/7'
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
  state.resource?.volume?.setVolume(clamped / 100);
  persistSession(state);
  return clamped;
}

function togglePause(guildId) {
  const state = getQueue(guildId);
  if (!state || !state.current) return null;
  if (state.paused) {
    state.player.unpause();
    state.paused = false;
    state.trackStartedAt = Date.now();
  } else {
    state.pausedPositionSec = getPlaybackPositionSec(state);
    state.player.pause();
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
  state.player.stop();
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
  const state = getQueue(guildId);
  if (!state) {
    return interaction.reply({ content: 'ℹ️ Hiện không có trình phát nhạc nào đang chạy.', flags: MessageFlags.Ephemeral });
  }
  const userVc = interaction.member?.voice?.channelId;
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
    destroyQueue(guildId);
    return interaction.update({ content: '⏹️ Đã dừng nhạc và rời kênh thoại.', embeds: [], components: [] });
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

module.exports = {
  formatDuration,
  getQueue,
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
  handleMusicButton,
  handleVoiceStateUpdate
};
