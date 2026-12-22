'use strict';

const { spawn } = require('child_process');
const { Readable } = require('stream');
const {
  joinVoiceChannel,
  getVoiceConnection,
  createAudioPlayer,
  createAudioResource,
  AudioPlayerStatus,
  VoiceConnectionStatus,
  StreamType,
  entersState
} = require('@discordjs/voice');
const db = require('../database/db');
const { GZW_COLORS, gzwEmbed } = require('./theme');

let ffmpegPath = process.env.FFMPEG_PATH || 'ffmpeg';
try {
  const fs = require('fs');
  const ff = require('ffmpeg-static');
  if (ff && fs.existsSync(ff) && (!process.env.FFMPEG_PATH || !fs.existsSync(process.env.FFMPEG_PATH))) {
    ffmpegPath = ff;
  }
} catch { /* dùng ffmpeg hệ thống */ }

const SUPPORTED_VOICES = [
  { code: 'vi',    label: 'Tiếng Việt (VN)',       emoji: '🇻🇳' },
  { code: 'en',    label: 'English (US)',          emoji: '🇺🇸' },
  { code: 'en-GB', label: 'English (UK)',          emoji: '🇬🇧' },
  { code: 'ja',    label: '日本語 (Japanese)',      emoji: '🇯🇵' },
  { code: 'ko',    label: '한국어 (Korean)',        emoji: '🇰🇷' },
  { code: 'zh-CN', label: '中文 (Chinese)',         emoji: '🇨🇳' },
  { code: 'fr',    label: 'Français (French)',     emoji: '🇫🇷' },
  { code: 'de',    label: 'Deutsch (German)',      emoji: '🇩🇪' },
  { code: 'es',    label: 'Español (Spanish)',     emoji: '🇪🇸' },
  { code: 'th',    label: 'ไทย (Thai)',            emoji: '🇹🇭' },
  { code: 'id',    label: 'Bahasa Indonesia',      emoji: '🇮🇩' },
  { code: 'ru',    label: 'Русский (Russian)',     emoji: '🇷🇺' },
  { code: 'pt',    label: 'Português',             emoji: '🇧🇷' },
  { code: 'it',    label: 'Italiano',              emoji: '🇮🇹' }
];

const VOICE_CODES = new Set(SUPPORTED_VOICES.map((v) => v.code));

// Trạng thái hàng chờ TTS theo từng guild
const guildSessions = new Map();

function getSession(guildId) {
  let s = guildSessions.get(guildId);
  if (!s) {
    const player = createAudioPlayer();
    s = {
      guildId,
      player,
      queue: [],
      playing: false,
      channelId: null,
      lastSpokenAt: 0,
      totalSpoken: 0
    };
    player.on(AudioPlayerStatus.Idle, () => {
      s.playing = false;
      processQueue(guildId).catch(() => {});
    });
    player.on('error', (err) => {
      console.error(`⚠️ [TTS] AudioPlayer error (${guildId}):`, err?.message || err);
      s.playing = false;
      processQueue(guildId).catch(() => {});
    });
    guildSessions.set(guildId, s);
  }
  return s;
}

// ==================== DB CRUD ====================

function getGuildSettings(guildId) {
  const row = db.prepare('SELECT * FROM tts_settings WHERE guildId = ?').get(guildId);
  if (!row) {
    return {
      guildId,
      channelId: null,
      autoJoin: true,
      botIgnore: true,
      requireVoice: true,
      textInVoice: true,
      skipEmoji: true,
      xSaid: false,
      serverVoice: 'vi',
      speakingRate: 1.0,
      maxLength: 200,
      repeatedChars: 4,
      requiredPrefix: '',
      requiredRoleId: null,
      translateEnabled: false,
      translateLang: 'vi',
      updatedAt: 0
    };
  }
  return {
    guildId: row.guildId,
    channelId: row.channelId || null,
    autoJoin: Boolean(row.autoJoin),
    botIgnore: Boolean(row.botIgnore),
    requireVoice: Boolean(row.requireVoice),
    textInVoice: Boolean(row.textInVoice),
    skipEmoji: Boolean(row.skipEmoji),
    xSaid: Boolean(row.xSaid),
    serverVoice: VOICE_CODES.has(row.serverVoice) ? row.serverVoice : 'vi',
    speakingRate: Math.max(0.5, Math.min(2.0, Number(row.speakingRate) || 1.0)),
    maxLength: Math.max(20, Math.min(500, Number(row.maxLength) || 200)),
    repeatedChars: Math.max(0, Math.min(20, Number(row.repeatedChars) || 0)),
    requiredPrefix: String(row.requiredPrefix || ''),
    requiredRoleId: row.requiredRoleId || null,
    translateEnabled: Boolean(row.translateEnabled),
    translateLang: VOICE_CODES.has(row.translateLang) ? row.translateLang : 'vi',
    updatedAt: Number(row.updatedAt) || 0
  };
}

function saveGuildSettings(guildId, patch = {}) {
  const cur = getGuildSettings(guildId);
  const next = {
    channelId: patch.channelId !== undefined ? patch.channelId : cur.channelId,
    autoJoin: patch.autoJoin !== undefined ? Boolean(patch.autoJoin) : cur.autoJoin,
    botIgnore: patch.botIgnore !== undefined ? Boolean(patch.botIgnore) : cur.botIgnore,
    requireVoice: patch.requireVoice !== undefined ? Boolean(patch.requireVoice) : cur.requireVoice,
    textInVoice: patch.textInVoice !== undefined ? Boolean(patch.textInVoice) : cur.textInVoice,
    skipEmoji: patch.skipEmoji !== undefined ? Boolean(patch.skipEmoji) : cur.skipEmoji,
    xSaid: patch.xSaid !== undefined ? Boolean(patch.xSaid) : cur.xSaid,
    serverVoice: patch.serverVoice && VOICE_CODES.has(patch.serverVoice) ? patch.serverVoice : cur.serverVoice,
    speakingRate: patch.speakingRate !== undefined ? Math.max(0.5, Math.min(2.0, Number(patch.speakingRate) || 1.0)) : cur.speakingRate,
    maxLength: patch.maxLength !== undefined ? Math.max(20, Math.min(500, Number(patch.maxLength) || 200)) : cur.maxLength,
    repeatedChars: patch.repeatedChars !== undefined ? Math.max(0, Math.min(20, Number(patch.repeatedChars) || 0)) : cur.repeatedChars,
    requiredPrefix: patch.requiredPrefix !== undefined ? String(patch.requiredPrefix || '').slice(0, 10) : cur.requiredPrefix,
    requiredRoleId: patch.requiredRoleId !== undefined ? patch.requiredRoleId : cur.requiredRoleId,
    translateEnabled: patch.translateEnabled !== undefined ? Boolean(patch.translateEnabled) : cur.translateEnabled,
    translateLang: patch.translateLang && VOICE_CODES.has(patch.translateLang) ? patch.translateLang : cur.translateLang
  };

  db.prepare(`
    INSERT INTO tts_settings (
      guildId, channelId, autoJoin, botIgnore, requireVoice, textInVoice,
      skipEmoji, xSaid, serverVoice, speakingRate, maxLength, repeatedChars,
      requiredPrefix, requiredRoleId, translateEnabled, translateLang, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (guildId) DO UPDATE SET
      channelId = excluded.channelId,
      autoJoin = excluded.autoJoin,
      botIgnore = excluded.botIgnore,
      requireVoice = excluded.requireVoice,
      textInVoice = excluded.textInVoice,
      skipEmoji = excluded.skipEmoji,
      xSaid = excluded.xSaid,
      serverVoice = excluded.serverVoice,
      speakingRate = excluded.speakingRate,
      maxLength = excluded.maxLength,
      repeatedChars = excluded.repeatedChars,
      requiredPrefix = excluded.requiredPrefix,
      requiredRoleId = excluded.requiredRoleId,
      translateEnabled = excluded.translateEnabled,
      translateLang = excluded.translateLang,
      updatedAt = excluded.updatedAt
  `).run(
    guildId,
    next.channelId,
    next.autoJoin ? 1 : 0,
    next.botIgnore ? 1 : 0,
    next.requireVoice ? 1 : 0,
    next.textInVoice ? 1 : 0,
    next.skipEmoji ? 1 : 0,
    next.xSaid ? 1 : 0,
    next.serverVoice,
    next.speakingRate,
    next.maxLength,
    next.repeatedChars,
    next.requiredPrefix,
    next.requiredRoleId,
    next.translateEnabled ? 1 : 0,
    next.translateLang,
    Date.now()
  );
  return getGuildSettings(guildId);
}

function getUserPrefs(guildId, userId) {
  const row = db.prepare('SELECT * FROM tts_user_prefs WHERE guildId = ? AND userId = ?').get(guildId, userId);
  if (!row) return { guildId, userId, voice: null, nick: null, speakingRate: null };
  return {
    guildId: row.guildId,
    userId: row.userId,
    voice: row.voice && VOICE_CODES.has(row.voice) ? row.voice : null,
    nick: row.nick || null,
    speakingRate: row.speakingRate ? Math.max(0.5, Math.min(2.0, Number(row.speakingRate))) : null
  };
}

function saveUserPrefs(guildId, userId, patch = {}) {
  const cur = getUserPrefs(guildId, userId);
  const next = {
    voice: patch.voice !== undefined ? (patch.voice && VOICE_CODES.has(patch.voice) ? patch.voice : null) : cur.voice,
    nick: patch.nick !== undefined ? (patch.nick ? String(patch.nick).trim().slice(0, 40) : null) : cur.nick,
    speakingRate: patch.speakingRate !== undefined ? (patch.speakingRate === null ? null : Math.max(0.5, Math.min(2.0, Number(patch.speakingRate) || 1.0))) : cur.speakingRate
  };
  db.prepare(`
    INSERT INTO tts_user_prefs (guildId, userId, voice, nick, speakingRate, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (guildId, userId) DO UPDATE SET
      voice = excluded.voice,
      nick = excluded.nick,
      speakingRate = excluded.speakingRate,
      updatedAt = excluded.updatedAt
  `).run(guildId, userId, next.voice, next.nick, next.speakingRate, Date.now());
  return getUserPrefs(guildId, userId);
}

// ==================== TEXT CLEANING, TRANSLATION & TTS AUDIO ====================

function cleanTtsText(rawText, settings) {
  let text = String(rawText || '').trim();
  if (!text) return '';

  // Bỏ link URL
  text = text.replace(/https?:\/\/\S+/gi, 'link');
  // Bỏ custom emoji Discord <:name:123456>
  if (settings.skipEmoji) {
    text = text.replace(/<a?:\w+:\d+>/g, '');
    text = text.replace(/[\p{Extended_Pictographic}]/gu, '');
  } else {
    text = text.replace(/<a?:(\w+):\d+>/g, '$1');
  }
  // Bỏ markdown dư
  text = text.replace(/[*_~`|>]/g, ' ');
  // Giảm ký tự lặp liên tiếp (vd: aaaaaa -> aaa)
  if (settings.repeatedChars > 0) {
    const maxRep = settings.repeatedChars;
    const re = new RegExp(`(.)\\1{${maxRep},}`, 'gu');
    text = text.replace(re, (_, ch) => ch.repeat(maxRep));
  }

  text = text.replace(/\s+/g, ' ').trim();
  if (text.length > settings.maxLength) {
    text = text.slice(0, settings.maxLength).trim();
  }
  return text;
}

function splitChunks(text, maxLen = 175) {
  const chunks = [];
  let rest = String(text || '').trim();
  while (rest.length > maxLen) {
    let idx = rest.lastIndexOf(' ', maxLen);
    if (idx < 20) idx = maxLen;
    chunks.push(rest.slice(0, idx).trim());
    rest = rest.slice(idx).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

async function translateText(text, targetLang) {
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(text)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8_000) });
    if (!res.ok) return text;
    const data = await res.json();
    if (Array.isArray(data?.[0])) {
      const translated = data[0].map((part) => (Array.isArray(part) ? part[0] : '')).join('').trim();
      return translated || text;
    }
  } catch { /* fallback giữ nguyên văn bản */ }
  return text;
}

async function fetchTtsMp3Buffer(text, lang = 'vi') {
  const chunks = splitChunks(text, 175);
  const buffers = [];
  for (const chunk of chunks) {
    const url = `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(lang)}&q=${encodeURIComponent(chunk)}`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(10_000),
      headers: { 'User-Agent': 'Mozilla/5.0' }
    });
    if (!res.ok) throw new Error(`TTS HTTP ${res.status}`);
    const arrBuf = await res.arrayBuffer();
    buffers.push(Buffer.from(arrBuf));
  }
  return Buffer.concat(buffers);
}

function createPcmStreamFromMp3(mp3Buffer, speakingRate = 1.0) {
  const rate = Math.max(0.5, Math.min(2.0, Number(speakingRate) || 1.0));
  const args = ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0'];
  if (Math.abs(rate - 1.0) >= 0.05) {
    args.push('-filter:a', `atempo=${rate.toFixed(2)}`);
  }
  args.push('-f', 's16le', '-ar', '48000', '-ac', '2', 'pipe:1');

  const ff = spawn(ffmpegPath, args, { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  Readable.from(mp3Buffer).pipe(ff.stdin);
  ff.stdin.on('error', () => {});
  return ff.stdout;
}

// ==================== VOICE CONNECTION & QUEUE ====================

/**
 * Bot nhạc đang chiếm kết nối voice của server: TTS không được vào/rời/gắn player,
 * nếu không âm nhạc sẽ bị cắt (subscribe của TTS thay thế subscribe của nhạc).
 */
function isMusicBusy(guildId) {
  try {
    const music = require('./music');
    return typeof music.isPlayingInGuild === 'function' && music.isPlayingInGuild(guildId);
  } catch {
    return false;
  }
}

async function joinChannel(voiceChannel) {
  const guild = voiceChannel.guild;
  if (isMusicBusy(guild.id)) {
    throw new Error('Bot đang phát nhạc (/music) trong server này — hãy dừng nhạc trước khi dùng TTS.');
  }
  let conn = getVoiceConnection(guild.id);
  if (conn && conn.joinConfig.channelId !== voiceChannel.id) {
    try { conn.destroy(); } catch { /* ignore */ }
    conn = null;
  }
  if (!conn) {
    conn = joinVoiceChannel({
      channelId: voiceChannel.id,
      guildId: guild.id,
      adapterCreator: guild.voiceAdapterCreator,
      selfDeaf: true
    });
  }
  await entersState(conn, VoiceConnectionStatus.Ready, 12_000);
  const session = getSession(guild.id);
  session.channelId = voiceChannel.id;
  conn.subscribe(session.player);
  return conn;
}

function leaveChannel(guildId) {
  if (isMusicBusy(guildId)) return false; // không phá kết nối voice của nhạc (dùng /music stop)
  const session = guildSessions.get(guildId);
  if (session) {
    session.queue.length = 0;
    session.playing = false;
    session.channelId = null;
    try { session.player.stop(true); } catch { /* ignore */ }
  }
  const conn = getVoiceConnection(guildId);
  if (conn) {
    try { conn.destroy(); } catch { /* ignore */ }
    return true;
  }
  return false;
}

function clearQueue(guildId) {
  const session = guildSessions.get(guildId);
  if (!session) return 0;
  const count = session.queue.length;
  session.queue.length = 0;
  try { session.player.stop(true); } catch { /* ignore */ }
  session.playing = false;
  return count;
}

async function processQueue(guildId) {
  const session = guildSessions.get(guildId);
  if (!session || session.playing || session.queue.length === 0) return;
  if (isMusicBusy(guildId)) {
    session.queue.length = 0;
    return;
  }

  const conn = getVoiceConnection(guildId);
  if (!conn) {
    session.queue.length = 0;
    return;
  }

  const next = session.queue.shift();
  session.playing = true;
  try {
    const mp3 = await fetchTtsMp3Buffer(next.text, next.lang);
    const pcmStream = createPcmStreamFromMp3(mp3, next.speakingRate);
    const resource = createAudioResource(pcmStream, { inputType: StreamType.Raw });
    conn.subscribe(session.player);
    session.player.play(resource);
    session.lastSpokenAt = Date.now();
    session.totalSpoken += 1;
  } catch (err) {
    console.error(`⚠️ [TTS] Lỗi phát âm thanh (${guildId}):`, err?.message || err);
    session.playing = false;
    processQueue(guildId).catch(() => {});
  }
}

async function enqueueSpeech(guild, voiceChannel, { text, lang = 'vi', speakingRate = 1.0 }) {
  // Kiểm tra xem bot nhạc có đang phát không để tránh đè audio của /music
  if (isMusicBusy(guild.id)) {
    return { ok: false, error: 'MUSIC_ACTIVE' };
  }

  await joinChannel(voiceChannel);
  const session = getSession(guild.id);
  if (session.queue.length >= 25) {
    return { ok: false, error: 'QUEUE_FULL' };
  }
  session.queue.push({ text, lang, speakingRate });
  await processQueue(guild.id);
  return { ok: true, position: session.queue.length };
}

// ==================== AUTO-READ MESSAGE HANDLER ====================

async function handleMessage(message) {
  if (!message?.guild || message.system) return false;
  const settings = getGuildSettings(message.guild.id);
  if (settings.botIgnore && (message.author?.bot || message.webhookId)) return false;

  const conn = getVoiceConnection(message.guild.id);
  const isConfiguredChannel = Boolean(settings.channelId && message.channelId === settings.channelId);
  const isTextInVoice = Boolean(settings.textInVoice && conn && message.channelId === conn.joinConfig.channelId);

  if (!isConfiguredChannel && !isTextInVoice) return false;

  // Kiểm tra role yêu cầu (nếu có)
  if (settings.requiredRoleId && !message.member?.roles?.cache?.has(settings.requiredRoleId)) {
    return false;
  }

  // Kiểm tra prefix yêu cầu (nếu có)
  let raw = String(message.content || '').trim();
  if (!raw) return false;
  if (settings.requiredPrefix) {
    if (!raw.startsWith(settings.requiredPrefix)) return false;
    raw = raw.slice(settings.requiredPrefix.length).trim();
  }

  // Xác định kênh Voice đích
  const memberVoice = message.member?.voice?.channel || null;
  if (settings.requireVoice && !memberVoice) return false;

  let targetVoice = null;
  if (conn) {
    targetVoice = message.guild.channels.cache.get(conn.joinConfig.channelId) || memberVoice;
    if (settings.requireVoice && memberVoice && conn.joinConfig.channelId !== memberVoice.id) {
      return false;
    }
  } else if (settings.autoJoin && memberVoice) {
    targetVoice = memberVoice;
  }
  if (!targetVoice) return false;

  let cleaned = cleanTtsText(raw, settings);
  if (!cleaned) return false;

  const userPrefs = getUserPrefs(message.guild.id, message.author.id);
  let lang = userPrefs.voice || settings.serverVoice || 'vi';
  const rate = userPrefs.speakingRate || settings.speakingRate || 1.0;

  if (settings.translateEnabled) {
    lang = settings.translateLang || 'vi';
    cleaned = await translateText(cleaned, lang);
  }

  if (settings.xSaid) {
    const spokenName = userPrefs.nick || message.member?.displayName || message.author.username;
    cleaned = lang.startsWith('vi') ? `${spokenName} nói: ${cleaned}` : `${spokenName} said: ${cleaned}`;
  }

  await enqueueSpeech(message.guild, targetVoice, { text: cleaned, lang, speakingRate: rate }).catch(() => {});
  return true;
}

function getDebugInfo(guild) {
  const s = guildSessions.get(guild.id);
  const conn = getVoiceConnection(guild.id);
  const settings = getGuildSettings(guild.id);
  return {
    connected: Boolean(conn),
    voiceChannelId: conn?.joinConfig?.channelId || null,
    queueLength: s?.queue?.length || 0,
    playing: Boolean(s?.playing),
    totalSpoken: s?.totalSpoken || 0,
    ttsChannelId: settings.channelId,
    serverVoice: settings.serverVoice,
    speakingRate: settings.speakingRate
  };
}

function buildHelpEmbed(client) {
  return gzwEmbed(client, {
    color: GZW_COLORS.primary,
    section: 'GZW TTS • Hướng Dẫn Text-to-Speech',
    title: '🗣️ Hệ Thống Đọc Văn Bản GZW TTS (`/music tts`)',
    thumbnail: true,
    description: [
      '**🎙️ Điều khiển nhanh:**',
      '• `/music tts speak <nội-dung>` — Đọc văn bản trong Voice (hoặc xuất file `.mp3` tại kênh chat)',
      '• `/music tts join` / `/music tts leave` — Gọi bot vào hoặc rời kênh Voice',
      '• `/music tts clear` — Xoá hàng chờ tin nhắn đang chờ đọc',
      '',
      '**👤 Cá nhân hoá giọng đọc của bạn:**',
      '• `/music tts my` — Chọn ngôn ngữ/giọng riêng (`voice`), biệt danh đọc (`nick`) và tốc độ (`speaking-rate`)',
      '• `/music tts voices` — Xem danh sách toàn bộ ngôn ngữ hỗ trợ',
      '',
      '**⚙️ Quản trị Server (Manage Server):**',
      '• `/music tts setup <kênh>` — Chọn kênh chat tự động đọc TTS vào Voice',
      '• `/music tts config` — Tuỳ chỉnh `autojoin`, `require-voice`, `text-in-voice`, `bot-ignore`, `skip-emoji`, `xsaid`, `server-voice`, `speaking-rate`, `max-length`, `repeated-chars`, `prefix`, `required-role`, `translate`',
      '• `/music tts settings` & `/music tts debug` — Xem toàn bộ cấu hình & trạng thái kết nối'
    ].join('\n'),
    footer: 'GZW TTS • Tích hợp gọn trong /music tts, hỗ trợ 14 ngôn ngữ miễn phí 100%'
  });
}

module.exports = {
  SUPPORTED_VOICES,
  getGuildSettings,
  saveGuildSettings,
  getUserPrefs,
  saveUserPrefs,
  cleanTtsText,
  splitChunks,
  translateText,
  fetchTtsMp3Buffer,
  isMusicBusy,
  joinChannel,
  leaveChannel,
  clearQueue,
  enqueueSpeech,
  handleMessage,
  getDebugInfo,
  buildHelpEmbed
};
