'use strict';

/**
 * GZW Ultra-Persistent 24/7 Voice Stay Engine
 * - Neo bot chính trong kênh Voice 24/7 bền bỉ nhất có thể:
 *   + Gửi gói Opus im lặng (keepalive) mỗi 45s khi rảnh để Discord không tự ngắt do idle.
 *   + Tự nối lại tức thì khi rớt mạng, mất voice WS, bị kéo/kick khỏi voice hoặc khi bot restart.
 *   + Lưu vĩnh viễn thời điểm bắt đầu (startedAt) & tổng thời gian treo (totalMs) trong SQLite
 *     -> không bao giờ bị mất dữ liệu thời gian treo khi bot reconnect / restart!
 * Bản quyền thuộc về HQMT • GZW Team
 */
const { Readable } = require('stream');
const db = require('../database/db');

let voiceLib = null;
function getVoiceLib() {
  if (!voiceLib) voiceLib = require('@discordjs/voice');
  return voiceLib;
}

// Gói Opus im lặng chuẩn 20ms (3 bytes) giữ phiên Voice UDP/DAVE luôn sống
const OPUS_SILENCE_FRAME = Buffer.from([0xf8, 0xff, 0xfe]);

const activeKeepalives = new Map(); // guildId -> { connection, player, keepaliveTimer, reconnecting }
let watchdogTimer = null;
let mainClientRef = null;

function getAnchor(guildId) {
  if (!guildId) return null;
  const row = db.prepare('SELECT * FROM voice_247_anchors WHERE guildId = ?').get(String(guildId));
  return row && row.enabled ? row : null;
}

function listAllAnchors() {
  return db.prepare('SELECT * FROM voice_247_anchors WHERE enabled = 1 ORDER BY startedAt ASC').all();
}

function isAnchored(guildId, channelId = null) {
  const row = getAnchor(guildId);
  if (!row) return false;
  if (channelId) return String(row.channelId) === String(channelId);
  return true;
}

function formatStayDuration(ms) {
  const totalSec = Math.max(0, Math.floor(Number(ms || 0) / 1000));
  const days = Math.floor(totalSec / 86400);
  const hrs = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const parts = [];
  if (days) parts.push(`${days} ngày`);
  if (hrs) parts.push(`${hrs} giờ`);
  if (mins) parts.push(`${mins} phút`);
  if (!parts.length || (days === 0 && hrs === 0)) parts.push(`${secs} giây`);
  return parts.join(' ');
}

function flushUptimeProgress(guildId) {
  const row = getAnchor(guildId);
  if (!row || !row.lastConnectedAt) return;
  const now = Date.now();
  const delta = Math.max(0, now - row.lastConnectedAt);
  // Tránh cộng bước nhảy thời gian bất thường (> 2 phút giữa các nhịp)
  const safeDelta = Math.min(delta, 120_000);
  db.prepare('UPDATE voice_247_anchors SET totalMs = totalMs + ?, lastConnectedAt = ?, updatedAt = ? WHERE guildId = ?')
    .run(safeDelta, now, now, String(guildId));
}

function createSilenceResource(voice) {
  let count = 0;
  const stream = new Readable({
    read() {
      if (count < 5) {
        count++;
        this.push(OPUS_SILENCE_FRAME);
      } else {
        this.push(null);
      }
    }
  });
  return voice.createAudioResource(stream, { inputType: voice.StreamType.Opus });
}

function isMusicActivelyUsingMainBot(guildId) {
  try {
    const music = require('./music');
    const q = music.getQueue(guildId);
    return Boolean(q && q.current && !q.manualStop);
  } catch {
    return false;
  }
}

async function connectAnchorChannel(client, guildId, channelId, { isReconnect = false, forceRejoin = false } = {}) {
  const gid = String(guildId);
  const cid = String(channelId);
  const guild = client?.guilds?.cache?.get(gid) || await client?.guilds?.fetch?.(gid).catch(() => null);
  if (!guild) return { ok: false, error: 'Không tìm thấy máy chủ.' };

  const vc = guild.channels.cache.get(cid) || await guild.channels.fetch(cid).catch(() => null);
  if (!vc || !vc.isVoiceBased()) return { ok: false, error: 'Kênh thoại không tồn tại hoặc không phải Voice Channel.' };

  // Nếu bot chính đang phát nhạc ngay trong cùng kênh neo -> không ghi đè kết nối nhạc!
  if (isMusicActivelyUsingMainBot(gid)) {
    const now = Date.now();
    db.prepare('UPDATE voice_247_anchors SET lastConnectedAt = ?, updatedAt = ? WHERE guildId = ?')
      .run(now, now, gid);
    return { ok: true, reusedMusic: true, channelName: vc.name };
  }

  const voice = getVoiceLib();
  let slot = activeKeepalives.get(gid);
  if (slot?.reconnecting) return { ok: true, pending: true, channelName: vc.name };

  if (!slot) {
    const player = voice.createAudioPlayer({
      behaviors: { noSubscriber: voice.NoSubscriberBehavior.Play }
    });
    player.on('error', () => { /* bỏ qua lỗi frame im lặng */ });
    slot = { connection: null, player, keepaliveTimer: null, reconnecting: false };
    activeKeepalives.set(gid, slot);
  }

  slot.reconnecting = true;
  try {
    let conn = voice.getVoiceConnection(gid) || slot.connection;
    const alreadyInTarget = !forceRejoin
      && conn
      && conn.state.status !== voice.VoiceConnectionStatus.Destroyed
      && String(conn.joinConfig?.channelId || '') === cid;

    if (!alreadyInTarget) {
      if (conn && conn.state.status !== voice.VoiceConnectionStatus.Destroyed && !forceRejoin) {
        try { conn.destroy(); } catch { /* bỏ qua */ }
      }
      conn = voice.joinVoiceChannel({
        channelId: cid,
        guildId: gid,
        adapterCreator: guild.voiceAdapterCreator,
        selfDeaf: true,
        selfMute: false
      });

      conn.on(voice.VoiceConnectionStatus.Disconnected, async () => {
        if (!isAnchored(gid) || isMusicActivelyUsingMainBot(gid)) return;
        try {
          await Promise.race([
            voice.entersState(conn, voice.VoiceConnectionStatus.Signalling, 5_000),
            voice.entersState(conn, voice.VoiceConnectionStatus.Connecting, 5_000)
          ]);
        } catch {
          if (!isAnchored(gid) || isMusicActivelyUsingMainBot(gid)) return;
          try { conn.destroy(); } catch { /* bỏ qua */ }
          if (slot.connection === conn) slot.connection = null;
          setTimeout(() => {
            if (isAnchored(gid) && !isMusicActivelyUsingMainBot(gid) && mainClientRef) {
              connectAnchorChannel(mainClientRef, gid, cid, { isReconnect: true }).catch(() => {});
            }
          }, 1_800).unref();
        }
      });

      conn.on(voice.VoiceConnectionStatus.Destroyed, () => {
        if (slot.connection === conn) slot.connection = null;
      });
    }

    slot.connection = conn;
    conn.subscribe(slot.player);

    if (conn.state.status !== voice.VoiceConnectionStatus.Ready) {
      await voice.entersState(conn, voice.VoiceConnectionStatus.Ready, 15_000).catch(() => {});
    }

    // Gửi 1 nhịp im lặng nhẹ ngay khi kết nối
    try { slot.player.play(createSilenceResource(voice)); } catch { /* bỏ qua */ }

    if (slot.keepaliveTimer) clearInterval(slot.keepaliveTimer);
    slot.keepaliveTimer = setInterval(() => {
      if (!isAnchored(gid)) {
        clearInterval(slot.keepaliveTimer);
        slot.keepaliveTimer = null;
        return;
      }
      if (isMusicActivelyUsingMainBot(gid)) return;
      try {
        if (slot.connection && slot.connection.state.status === voice.VoiceConnectionStatus.Ready) {
          slot.connection.subscribe(slot.player);
          slot.player.play(createSilenceResource(voice));
        }
      } catch { /* bỏ qua */ }
    }, 45_000);
    if (slot.keepaliveTimer.unref) slot.keepaliveTimer.unref();

    const now = Date.now();
    if (isReconnect) {
      db.prepare('UPDATE voice_247_anchors SET reconnectCount = reconnectCount + 1, lastConnectedAt = ?, updatedAt = ? WHERE guildId = ?')
        .run(now, now, gid);
    } else {
      db.prepare('UPDATE voice_247_anchors SET lastConnectedAt = ?, updatedAt = ? WHERE guildId = ?')
        .run(now, now, gid);
    }

    return { ok: true, channelName: vc.name };
  } catch (err) {
    return { ok: false, error: err?.message || 'Không thể kết nối Voice 24/7' };
  } finally {
    slot.reconnecting = false;
  }
}

async function enableAnchor(client, guildId, channelId, userId = '') {
  const gid = String(guildId);
  const cid = String(channelId);
  const now = Date.now();
  const existing = db.prepare('SELECT * FROM voice_247_anchors WHERE guildId = ?').get(gid);
  const keepStart = existing && existing.enabled && String(existing.channelId) === cid
    ? existing.startedAt
    : now;
  const keepTotal = existing ? Number(existing.totalMs || 0) : 0;

  db.prepare(`
    INSERT INTO voice_247_anchors (guildId, channelId, enabled, startedAt, totalMs, lastConnectedAt, reconnectCount, setBy, updatedAt)
    VALUES (?, ?, 1, ?, ?, ?, 0, ?, ?)
    ON CONFLICT(guildId) DO UPDATE SET
      channelId = excluded.channelId,
      enabled = 1,
      startedAt = excluded.startedAt,
      totalMs = excluded.totalMs,
      lastConnectedAt = excluded.lastConnectedAt,
      setBy = excluded.setBy,
      updatedAt = excluded.updatedAt
  `).run(gid, cid, keepStart, keepTotal, now, String(userId || ''), now);

  mainClientRef = client;
  const res = await connectAnchorChannel(client, gid, cid, { isReconnect: false });
  return { ...res, anchor: getAnchor(gid) };
}

function disableAnchor(guildId, { leaveVoice = true } = {}) {
  const gid = String(guildId);
  flushUptimeProgress(gid);
  db.prepare('UPDATE voice_247_anchors SET enabled = 0, updatedAt = ? WHERE guildId = ?').run(Date.now(), gid);

  const slot = activeKeepalives.get(gid);
  if (slot) {
    if (slot.keepaliveTimer) clearInterval(slot.keepaliveTimer);
    if (leaveVoice && !isMusicActivelyUsingMainBot(gid)) {
      try { slot.player?.stop(true); } catch { /* bỏ qua */ }
      try { slot.connection?.destroy(); } catch { /* bỏ qua */ }
    }
    activeKeepalives.delete(gid);
  }
  return true;
}

/**
 * Nhường quyền điều khiển audio socket cho Lavalink khi Bot Chính phát nhạc ngay tại phòng neo 24/7
 * (KHÔNG gửi rời voice — giữ liền mạch 100%).
 */
function yieldForMusic(guildId) {
  const slot = activeKeepalives.get(String(guildId));
  if (!slot) return;
  if (slot.keepaliveTimer) {
    clearInterval(slot.keepaliveTimer);
    slot.keepaliveTimer = null;
  }
  try { slot.player?.stop(true); } catch { /* bỏ qua */ }
}

/**
 * Đưa bot chính quay lại chế độ treo im lặng 24/7 ngay sau khi nhạc kết thúc/dừng trong cùng phòng neo.
 */
async function resumeAfterMusic(client, guildId) {
  const row = getAnchor(guildId);
  if (!row) return false;
  await connectAnchorChannel(client || mainClientRef, row.guildId, row.channelId, { isReconnect: false, forceRejoin: true }).catch(() => {});
  return true;
}

function handleVoiceStateUpdate(oldState, newState, client) {
  if (!client?.user?.id) return;
  const memberId = newState?.id || oldState?.id;
  if (memberId !== client.user.id) return;
  const gid = newState?.guild?.id || oldState?.guild?.id;
  if (!gid) return;

  const anchor = getAnchor(gid);
  if (!anchor) return;
  if (isMusicActivelyUsingMainBot(gid)) return;

  // Nếu bot bị ngắt hoặc bị kéo sang phòng khác -> tự quay lại kênh neo sau 1.5s!
  if (String(newState?.channelId || '') !== String(anchor.channelId)) {
    setTimeout(() => {
      if (isAnchored(gid) && !isMusicActivelyUsingMainBot(gid)) {
        connectAnchorChannel(client, gid, anchor.channelId, { isReconnect: true }).catch(() => {});
      }
    }, 1_500).unref();
  }
}

function startVoice247Scheduler(client) {
  mainClientRef = client;

  // Gắn lắng nghe voiceStateUpdate để phục hồi tức thì nếu bot bị disconnect/moved
  if (!client.__gzwVoice247ListenerAttached) {
    client.__gzwVoice247ListenerAttached = true;
    client.on('voiceStateUpdate', (oldS, newS) => {
      try { handleVoiceStateUpdate(oldS, newS, client); } catch { /* bỏ qua */ }
    });
  }

  // Khôi phục toàn bộ kênh neo ngay khi bot vừa khởi động xong (giữ nguyên tổng thời gian treo!)
  const anchors = listAllAnchors();
  for (const row of anchors) {
    connectAnchorChannel(client, row.guildId, row.channelId, { isReconnect: true }).then((r) => {
      if (r.ok) {
        console.log(`🎙️ [Voice 24/7] Đã tự khôi phục neo treo voice tại "${r.channelName}" (guild ${row.guildId}) — giữ nguyên tổng thời gian treo!`);
      }
    }).catch(() => {});
  }

  // Watchdog 25 giây: đảm bảo bot không bao giờ rời phòng neo & cập nhật bộ đếm tích luỹ vào SQLite
  if (watchdogTimer) clearInterval(watchdogTimer);
  watchdogTimer = setInterval(() => {
    const rows = listAllAnchors();
    for (const row of rows) {
      const guild = client.guilds.cache.get(row.guildId);
      if (!guild) continue;
      const meVcId = guild.members.me?.voice?.channelId || null;
      if (String(meVcId || '') === String(row.channelId)) {
        flushUptimeProgress(row.guildId);
      } else if (!isMusicActivelyUsingMainBot(row.guildId)) {
        connectAnchorChannel(client, row.guildId, row.channelId, { isReconnect: true }).catch(() => {});
      }
    }
  }, 25_000);
  if (watchdogTimer.unref) watchdogTimer.unref();
}

function prepareForShutdown() {
  for (const row of listAllAnchors()) {
    flushUptimeProgress(row.guildId);
  }
}

function getAnchorStatusSummary(client, guildId) {
  const row = getAnchor(guildId);
  if (!row) return null;
  const now = Date.now();
  const liveSpan = row.startedAt ? Math.max(0, now - row.startedAt) : 0;
  const guild = client?.guilds?.cache?.get(String(guildId));
  const meVcId = guild?.members?.me?.voice?.channelId || null;
  const connected = String(meVcId || '') === String(row.channelId);
  const effectiveTotalMs = Number(row.totalMs || 0) + (connected && row.lastConnectedAt ? Math.min(120_000, Math.max(0, now - row.lastConnectedAt)) : 0);
  return {
    ...row,
    connected,
    sinceAnchorMs: liveSpan,
    sinceAnchorText: formatStayDuration(liveSpan),
    totalStayMs: effectiveTotalMs,
    totalStayText: formatStayDuration(effectiveTotalMs)
  };
}

module.exports = {
  getAnchor,
  listAllAnchors,
  isAnchored,
  enableAnchor,
  disableAnchor,
  yieldForMusic,
  resumeAfterMusic,
  startVoice247Scheduler,
  prepareForShutdown,
  getAnchorStatusSummary,
  formatStayDuration
};
