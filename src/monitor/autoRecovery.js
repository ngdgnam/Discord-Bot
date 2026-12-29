'use strict';


const crypto = require('crypto');
const env = require('../config/env');
const notifier = require('./webhookNotifier');
const { reportError } = require('./errorReporter');
const { state, addIncident, firstLine, gatewayStatus } = require('./healthState');
const { isIgnorable } = require('./safeStdio');

const EXIT_CONFIG = 78; 
const EXIT_RESTART = 1;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const SESSION_BUFFER_MS = 10_000;
const SESSION_FALLBACK_MS = 15 * 60_000;
const MIN_LOGIN_GAP_MS = 10_000;
const LOGIN_WINDOW_MS = 60 * 60_000;
const MAX_LOGINS_PER_HOUR = 30;
const LOW_QUOTA_THRESHOLD = 100;
const MAX_LOGINS_WHEN_LOW = 8;
const MAX_SOFT_THROTTLE_WAIT_MS = 15_000;

function shouldAlertLoginBudget(nowMs = Date.now(), minIntervalMs = 30 * 60_000) {
  const store = getLocalStore();
  if (!store) return true;
  try {
    const last = store.getNum('discord_login_budget_alert_at', 0);
    if (nowMs - last < minIntervalMs) return false;
    store.set('discord_login_budget_alert_at', nowMs);
    return true;
  } catch {
    return true;
  }
}

function tokenFingerprint(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex').slice(0, 16);
}

/**
 * Nhận diện lỗi hết hạn mức 1.000 phiên IDENTIFY/24h của Discord:
 * "Not enough sessions remaining to spawn 1 shards; only 0 remaining; resets at 2026-12-08T04:36:09.818Z"
 */
function parseSessionLimitError(err, nowMs = Date.now()) {
  const msg = String((err && err.message) || err || '');
  if (!/not enough sessions remaining|session[_\s]?start[_\s]?limit/i.test(msg)) return null;
  const m = /resets\s+at\s+([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.+-]+Z?)/i.exec(msg);
  let parsed = m ? Date.parse(m[1]) : NaN;
  if (!Number.isFinite(parsed) || parsed <= nowMs) {
    parsed = nowMs + SESSION_FALLBACK_MS;
    return { isSessionLimit: true, resetAt: parsed, rawResetAt: null };
  }
  return { isSessionLimit: true, resetAt: parsed + SESSION_BUFFER_MS, rawResetAt: parsed };
}

function getLocalStore() {
  try {
    return require('../database/meta').local;
  } catch {
    return null;
  }
}

function readSessionCooldown(token, nowMs = Date.now()) {
  const store = getLocalStore();
  if (!store) return 0;
  try {
    const savedHash = store.get('discord_session_token_hash', '');
    if (!savedHash || savedHash !== tokenFingerprint(token)) return 0;
    const resetAt = store.getNum('discord_session_reset_at', 0);
    return resetAt > nowMs ? resetAt : 0;
  } catch {
    return 0;
  }
}

function saveSessionCooldown(token, resetAt) {
  const store = getLocalStore();
  if (!store) return;
  try {
    store.set('discord_session_token_hash', tokenFingerprint(token));
    store.set('discord_session_reset_at', Math.round(resetAt));
  } catch { /* bỏ qua */ }
}

function clearSessionCooldown() {
  const store = getLocalStore();
  if (!store) return;
  try {
    store.set('discord_session_reset_at', 0);
  } catch { /* bỏ qua */ }
}

/**
 * Bộ giới hạn tần suất gọi client.login() thông minh (lưu trong SQLite backup_state):
 * - Căn cứ trực tiếp vào hạn mức thật còn lại trên Discord (/gateway/bot):
 *   + Khi còn dồi dào (> 100 phiên): không khoá cứng cả tiếng làm bot offline oan, chỉ giãn nhẹ 10s–90s khi restart dày.
 *   + Khi còn thấp (<= 100 phiên): siết chặt tối đa 8 lần/giờ để bảo toàn hạn mức 1.000 phiên/24h.
 */
function readLoginStamps(token, nowMs = Date.now()) {
  const store = getLocalStore();
  if (!store) return [];
  try {
    const savedHash = store.get('discord_login_budget_hash', '');
    if (savedHash !== tokenFingerprint(token)) return [];
    const raw = store.get('discord_login_stamps', '[]');
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter((t) => Number.isFinite(t) && nowMs - t < LOGIN_WINDOW_MS).sort((a, b) => a - b);
  } catch {
    return [];
  }
}

function checkLoginRateBudget(token, nowMs = Date.now(), { remainingQuota = null } = {}) {
  const stamps = readLoginStamps(token, nowMs);
  const lowQuota = typeof remainingQuota === 'number' && remainingQuota <= LOW_QUOTA_THRESHOLD;
  const cap = lowQuota ? MAX_LOGINS_WHEN_LOW : MAX_LOGINS_PER_HOUR;

  if (stamps.length >= cap) {
    const rawWait = Math.max(5_000, stamps[0] + LOGIN_WINDOW_MS - nowMs);
    // Chỉ chờ lâu khi hạn mức Discord THỰC SỰ thấp (<= 100); còn dồi dào thì chỉ giãn nhẹ tối đa 90s để bot vẫn hoạt động bình thường!
    const waitMs = lowQuota ? Math.min(rawWait, 15 * 60_000) : Math.min(rawWait, MAX_SOFT_THROTTLE_WAIT_MS);
    return { allowed: false, reason: lowQuota ? 'low_quota_cap' : 'hourly_cap', waitMs, count: stamps.length, cap, lowQuota };
  }
  if (stamps.length > 0) {
    const last = stamps[stamps.length - 1];
    const gap = nowMs - last;
    if (gap < MIN_LOGIN_GAP_MS) {
      return { allowed: false, reason: 'min_gap', waitMs: MIN_LOGIN_GAP_MS - gap, count: stamps.length, cap, lowQuota };
    }
  }
  return { allowed: true, waitMs: 0, count: stamps.length, cap, lowQuota };
}

function recordLoginAttempt(token, nowMs = Date.now()) {
  const store = getLocalStore();
  if (!store) return 1;
  try {
    const stamps = readLoginStamps(token, nowMs);
    stamps.push(nowMs);
    store.set('discord_login_budget_hash', tokenFingerprint(token));
    store.set('discord_login_stamps', JSON.stringify(stamps.slice(-MAX_LOGINS_PER_HOUR - 5)));
    return stamps.length;
  } catch {
    return 1;
  }
}

function clearLoginBudget() {
  const store = getLocalStore();
  if (!store) return;
  try {
    store.set('discord_login_stamps', '[]');
  } catch { /* bỏ qua */ }
}

/**
 * Kiểm tra nhanh hạn mức phiên còn lại trên Discord (/gateway/bot) trước khi login
 * để phát hiện sớm khi remaining == 0 hoặc còn thấp (<= 50), không lãng phí phiên.
 */
async function checkGatewaySessionQuota(token) {
  if (!token || typeof fetch !== 'function') return null;
  try {
    const res = await fetch('https://discord.com/api/v10/gateway/bot', {
      headers: { Authorization: `Bot ${token}` },
      signal: AbortSignal.timeout(4000)
    });
    if (!res.ok) return null;
    const data = await res.json();
    const limit = data && data.session_start_limit;
    if (!limit || typeof limit.remaining !== 'number') return null;
    return {
      total: Number(limit.total || 1000),
      remaining: Number(limit.remaining),
      resetAfterMs: Number(limit.reset_after || 0)
    };
  } catch {
    return null;
  }
}

function shouldAlertSessionLimit(token, resetAt) {
  const store = getLocalStore();
  const key = `${tokenFingerprint(token)}:${Math.floor(resetAt / 60_000)}`;
  if (!store) return true;
  try {
    const prev = store.get('discord_session_alerted_key', '');
    if (prev === key) return false;
    store.set('discord_session_alerted_key', key);
    return true;
  } catch {
    return true;
  }
}

function shouldAlertLoginFail(nowMs = Date.now(), minIntervalMs = 5 * 60_000) {
  const store = getLocalStore();
  if (!store) return true;
  try {
    const last = store.getNum('discord_login_fail_alert_at', 0);
    if (nowMs - last < minIntervalMs) return false;
    store.set('discord_login_fail_alert_at', nowMs);
    return true;
  } catch {
    return true;
  }
}

const FATAL_CLOSE = {
  4004: 'Token bot không hợp lệ. Kiểm tra biến DISCORD_TOKEN (token có thể đã bị reset trong Developer Portal).',
  4010: 'Shard không hợp lệ.',
  4011: 'Bot cần sharding (quá nhiều server cho 1 shard).',
  4012: 'Phiên bản Gateway API không hợp lệ.',
  4013: 'Gateway Intents không hợp lệ.',
  4014: 'Chưa bật Privileged Gateway Intents. Vào Developer Portal → Bot → bật SERVER MEMBERS INTENT và MESSAGE CONTENT INTENT.'
};

function isFatalLoginError(err) {
  const code = err && err.code;
  if (['TokenInvalid', 'TokenMissing', 'DisallowedIntents', 'InvalidIntents'].includes(code)) return true;
  if (FATAL_CLOSE[code]) return true;
  return /invalid token|disallowed intents|invalid intents/i.test(String((err && err.message) || err));
}

function explainFatal(err) {
  const code = err && err.code;
  if (FATAL_CLOSE[code]) return FATAL_CLOSE[code];
  return /intents/i.test(String((err && err.message) || err)) ? FATAL_CLOSE[4014] : FATAL_CLOSE[4004];
}

const sec = (ts) => Math.floor(ts / 1000);

/** Đo mạng ngay lúc này (tối đa ~9 giây) để biết sập do mạng hay do Discord, rồi trả về tóm tắt + chẩn đoán. */
async function diagnoseNetwork() {
  const metrics = require('./metrics');
  try { await Promise.race([metrics.probeAll(), sleep(9000)]); } catch { /* dùng số đo gần nhất */ }
  const latest = metrics.snapshotLatest();
  const line = (p, label) => (!p ? `⚪ ${label}: chưa đo được` : p.ok ? `🟢 ${label}: thông · ${p.ms}ms` : `🔴 ${label}: ${p.error || `lỗi HTTP ${p.status}`}`);
  const text = `${line(latest.discord, 'Discord API')}\n${line(latest.internet, 'Internet')}`;

  let verdict;
  if (latest.internet && !latest.internet.ok) verdict = 'Máy chủ chạy bot đang **mất kết nối Internet** (hoặc DNS lỗi). Bot sẽ tự kết nối lại khi có mạng.';
  else if (latest.discord && !latest.discord.ok) verdict = 'Internet bình thường nhưng **không tới được Discord API** (Discord đang sự cố hoặc bị chặn).';
  else if (latest.discord && latest.internet) verdict = 'Mạng bình thường, lỗi nằm ở kết nối WebSocket/gateway tới Discord. Bot đang tự kết nối lại.';
  else verdict = 'Chưa đủ số liệu mạng để kết luận.';
  return { text, verdict };
}

const fmtDuration = (sec) => {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s} giây`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} phút ${s % 60} giây`;
  return `${Math.floor(m / 60)} giờ ${m % 60} phút`;
};

function attach(client, token) {
  const ctl = {
    downSince: null,
    downNotified: false,
    recovering: false,
    attempts: 0,
    nextAttemptAt: 0,
    exiting: false,
    tickCount: 0,
    highPing: 0,
    memHigh: 0,
    heapHigh: 0
  };

  async function shutdown(code, { level = 'error', title, description, ping = false } = {}) {
    if (ctl.exiting) return;
    ctl.exiting = true;
    let musicActive = false;
    try {
      const music = require('../services/music');
      musicActive = music.hasActiveSessions();
      music.prepareForShutdown();
    } catch { /* bỏ qua */ }
    try { require('../services/voice247').prepareForShutdown(); } catch { /* bỏ qua */ }
    // Nếu đang phát nhạc -> giữ kết nối voice chạy xuyên suốt lúc backup/flush rồi mới đóng ở bước cuối để giảm tối đa độ trễ ngắt tiếng
    if (!musicActive) {
      try { await resetWebSocket(); } catch { /* bỏ qua */ }
    }
    if (title) notifier.notify({ level, title, description, ping, dedupeMs: 0 });
    try {
      require('./uptime').flush();
      await require('./backup').finalBackup(8000);
    } catch { /* không để backup chặn việc tắt */ }
    await notifier.flush(5000);
    // Cập nhật lại mốc giây mới nhất ngay sát lúc thoát để tiến trình mới nối mạch sát 0ms
    if (musicActive) {
      try { require('../services/music').saveAllSessions(); } catch { /* bỏ qua */ }
      try { await resetWebSocket(); } catch { /* bỏ qua */ }
    }
    try { await Promise.race([Promise.resolve(client.destroy()), sleep(2000)]); } catch { /* bỏ qua */ }
    // Tắt gọn tiến trình Cloudflare Tunnel con (nếu đang chạy) để tránh tiến trình mồ côi khi restart VPS
    try { require('./cloudflareTunnel').stop(); } catch { /* bỏ qua */ }
    // Đóng DB cuối cùng (checkpoint WAL) để file dữ liệu gọn và nhất quán cho lần chạy sau.
    try { require('../database/db').closeSafely(); } catch { /* bỏ qua */ }
    process.exit(code);
  }

  function markDown(why) {
    if (ctl.exiting || ctl.downSince) return;
    ctl.downSince = Date.now();
    ctl.downNotified = false;
    state.lastDisconnectAt = ctl.downSince;
    state.lastDisconnectReason = why;
    addIncident({ level: 'warn', type: 'connection', message: `Mất kết nối Discord: ${why}` });
  }

  function markUp(source) {
    if (ctl.exiting) return;
    const now = Date.now();
    state.lastReadyAt = now;
    state.lastHeartbeatAckAt = now;
    if (!state.firstReadyAt) state.firstReadyAt = now;
    try {
      if (client.user && client.commands) {
        client.user.setPresence({
          activities: [{ name: `${client.commands.size} lệnh | /help`, type: 3 }],
          status: 'online'
        });
      }
      const cmdSync = require('../services/commandSync');
      if (cmdSync.isSynced && !cmdSync.isSynced()) {
        cmdSync.syncCommands(client).catch(() => {});
      }
    } catch { /* bỏ qua */ }
    if (ctl.downSince) {
      const wasNotified = ctl.downNotified;
      const secs = (now - ctl.downSince) / 1000;
      state.recoveries++;
      state.lastRecoveryAt = now;
      addIncident({ level: 'recovered', type: 'connection', message: `Đã kết nối lại sau ${fmtDuration(secs)} (${source})` });
      if (ctl.downNotified) {
        notifier.notify({
          level: 'success',
          title: '✅ Bot đã kết nối lại',
          description: `Gián đoạn khoảng **${fmtDuration(secs)}**. Bot đã hoạt động bình thường trở lại.`,
          fields: [
            { name: 'Lý do gián đoạn', value: state.lastDisconnectReason || 'Không rõ', inline: false },
            { name: 'Mất kết nối lúc', value: `<t:${sec(ctl.downSince)}:T>`, inline: true },
            { name: 'Kết nối lại lúc', value: `<t:${sec(now)}:T> (${source})`, inline: true },
            { name: 'Ping hiện tại', value: Number.isFinite(client.ws && client.ws.ping) && client.ws.ping >= 0 ? `${Math.round(client.ws.ping)}ms` : '–', inline: true },
            { name: 'Số lần phải tự khắc phục', value: String(ctl.attempts), inline: true }
          ],
          dedupeMs: 0
        });
      }
      try {
        require('./backup').onReconnect({ notify: wasNotified }).catch((err) => addIncident({ level: 'warn', type: 'backup', isPublic: false, message: `Sau khi kết nối lại: ${firstLine(err && err.message)}` }));
      } catch { /* backup là phần phụ */ }
      try {
        require('../services/music').resumeActiveVoices(client).catch(() => {});
      } catch { /* nhạc là phần phụ */ }
    }
    ctl.downSince = null;
    ctl.downNotified = false;
    ctl.attempts = 0;
    ctl.nextAttemptAt = 0;
    state.recoveryAttempts = 0;
  }

  function sendStartup() {
    const restarts = Number(process.env.SUPERVISOR_RESTARTS) || 0;
    const mb = Math.round(process.memoryUsage().rss / 1048576);
    const botTag = client.user?.tag || 'GZW Bot';
    const avatar = client.user?.displayAvatarURL?.({ size: 256 }) || undefined;
    const guildsCount = client.guilds?.cache?.size ?? '?';
    const commandsCount = client.commands?.size ?? '?';
    const startedSec = Math.floor(Date.now() / 1000);
    const uptimeLabel = (() => {
      try {
        const u = require('./uptime');
        const info = u.info(client);
        return `**${u.hours(info.totalOnlineMs)} giờ**\n_(Khởi động lần #${info.bootCount})_`;
      } catch {
        return '—';
      }
    })();

    const antiNukeStatus = (() => {
      try {
        const { ensureAntiNukeEnabledForAllGuilds } = require('../services/antinuke');
        const res = ensureAntiNukeEnabledForAllGuilds(client);
        if (res.autoEnabledGuilds.length > 0) {
          addIncident({
            level: 'warn',
            type: 'security',
            message: `Anti-Nuke chưa bật ở ${res.autoEnabledGuilds.length} server — đã tự động bật chế độ Enforce`
          });
          return `🟢 Đã tự động bật (${res.autoEnabledGuilds.length} server)`;
        }
        return '🟢 Đang bật (Enforce)';
      } catch {
        return '⚠️ Chưa kiểm tra được';
      }
    })();

    addIncident({ level: 'info', type: 'system', message: restarts ? `Bot khởi động lại (lần ${restarts}) sau sự cố` : 'Bot đã khởi động' });
    notifier.notify({
      level: restarts ? 'warn' : 'success',
      avatarUrl: avatar,
      author: { name: `${botTag} • Giám Sát Hệ Thống`, iconUrl: avatar },
      thumbnail: avatar,
      title: restarts ? '🔄 Bot Đã Khởi Động Lại Sau Sự Cố' : '🟢 Hệ Thống Đã Khởi Động & Sẵn Sàng',
      description: [
        restarts
          ? `> Supervisor vừa khởi chạy lại bot (lần thứ **#${restarts}** trong phiên).`
          : '> Bot đã kết nối Gateway Discord thành công và sẵn sàng phục vụ.',
        `> 🕒 **Thời điểm:** <t:${startedSec}:T> (<t:${startedSec}:R>)`
      ].join('\n'),
      fields: [
        { name: '🏠 Máy chủ', value: `\`${guildsCount}\` server`, inline: true },
        { name: '⚡ Lệnh Slash', value: `\`${commandsCount}\` lệnh`, inline: true },
        { name: '💾 Bộ nhớ (RAM)', value: `\`${mb} MB\``, inline: true },
        { name: '🧩 Node.js', value: `\`${process.version}\``, inline: true },
        { name: '🛡️ Tự sửa lỗi', value: env.AUTO_FIX ? '🟢 Đang bật' : '🔴 Đang tắt', inline: true },
        { name: '🔒 Anti-Nuke', value: antiNukeStatus, inline: true },
        { name: '⏱️ Thời gian online', value: uptimeLabel, inline: true }
      ],
      footer: botTag,
      dedupeMs: 0
    });
  }

  
  client.once('clientReady', () => {
    const now = Date.now();
    if (!state.firstReadyAt) state.firstReadyAt = now;
    state.lastReadyAt = now;
    state.lastHeartbeatAckAt = now;
    sendStartup();
  });
  client.on('shardReady', () => markUp('đăng nhập'));
  client.on('shardResume', () => markUp('resume phiên cũ'));
  client.on('shardReconnecting', () => markDown('đang kết nối lại'));
  client.on('debug', (msg) => {
    if (typeof msg === 'string' && /Heartbeat acknowledged/i.test(msg)) {
      state.lastHeartbeatAckAt = Date.now();
    }
  });
  client.on('raw', () => {
    state.lastGatewayEventAt = Date.now();
  });

  client.on('shardDisconnect', (closeEvent, shardId) => {
    if (ctl.exiting) return;
    const code = closeEvent && closeEvent.code;
    if (FATAL_CLOSE[code]) {
      addIncident({ level: 'error', type: 'connection', message: `Discord đóng kết nối (code ${code}): ${FATAL_CLOSE[code]}` });
      shutdown(EXIT_CONFIG, {
        title: `🛑 Bot dừng: cần sửa cấu hình (code ${code})`,
        description: `${FATAL_CLOSE[code]}\n\nBot sẽ không tự khởi động lại cho tới khi bạn sửa xong.`,
        ping: true
      });
      return;
    }
    markDown(`shard ${shardId} đóng (code ${code ?? '?'})`);
  });

  client.on('shardError', (error, shardId) => {
    if (ctl.exiting) return;
    const msg = firstLine((error && error.message) || error);
    addIncident({ level: 'warn', type: 'connection', message: `Lỗi WebSocket shard ${shardId}: ${msg}` });
    notifier.notify({
      level: 'warn',
      title: `⚠️ Lỗi WebSocket (shard ${shardId})`,
      description: msg,
      key: 'shardError',
      dedupeMs: 5 * 60_000
    });
  });

  // Không có listener 'error' thì EventEmitter ném lỗi và làm sập tiến trình.
  client.on('error', (error) => {
    if (ctl.exiting) return;
    reportError('Lỗi từ discord.js client', error, { key: `clientError|${firstLine(error && error.message)}` });
  });

  client.on('warn', (message) => {
    addIncident({ level: 'warn', type: 'discord', isPublic: false, message: String(message) });
  });

  
  client.on('invalidated', () => {
    addIncident({ level: 'error', type: 'connection', message: 'Phiên đăng nhập bị Discord vô hiệu hoá' });
    shutdown(EXIT_RESTART, {
      title: '🔁 Phiên Discord bị vô hiệu hoá',
      description: 'Bot sẽ thoát để chạy lại phiên mới (cần supervisor / Docker restart / PM2).',
      ping: true
    });
  });

  if (client.rest && typeof client.rest.on === 'function') {
    client.rest.on('rateLimited', (info) => {
      if (!info || !info.global) return;
      notifier.notify({
        level: 'warn',
        title: '⏱️ Bị rate limit toàn cục của Discord',
        description: `Tuyến ${info.method ?? ''} ${info.route ?? ''}, chờ khoảng ${Math.ceil((info.timeToReset ?? 0) / 1000)}s.`,
        key: 'globalRateLimit',
        dedupeMs: 5 * 60_000
      });
    });
    client.rest.on('invalidRequestWarning', (info) => {
      notifier.notify({
        level: 'warn',
        title: '🚨 Quá nhiều request không hợp lệ',
        description: `Đã có ${info?.count ?? '?'} request lỗi (401/403/429) trong 10 phút. Ở mức 10.000 Discord sẽ chặn IP tạm thời.`,
        key: 'invalidRequests',
        dedupeMs: 10 * 60_000
      });
    });
  }

  
  /**
   * Đóng riêng WebSocket manager để đăng nhập lại sạch mà KHÔNG làm hỏng Client vĩnh viễn
   * (trong discord.js v14, client.destroy() đặt ws.destroyed=true và login() không reset lại).
   */
  async function resetWebSocket() {
    try {
      if (client.ws) {
        if (client.ws._ws && typeof client.ws._ws.destroy === 'function') {
          await Promise.race([
            client.ws._ws.destroy({ code: 1000, reason: 'AutoRecovery reconnect' }),
            sleep(5000)
          ]);
        }
        client.ws._ws = null;
        client.ws.destroyed = false;
        client.ws.status = 3; // Status.Idle
        if (client.ws.shards) client.ws.shards.clear();
        if (Array.isArray(client.ws.packetQueue)) client.ws.packetQueue.length = 0;
      }
    } catch { /* bỏ qua */ }
  }

  async function loginWithTimeout(timeoutMs = 35_000) {
    let timer;
    try {
      await Promise.race([
        client.login(token),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`Đăng nhập lại quá thời gian (${Math.round(timeoutMs / 1000)}s)`)), timeoutMs);
          if (timer.unref) timer.unref();
        })
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  function enterSessionCooldown(resetAt, reason) {
    state.sessionResetAt = resetAt;
    saveSessionCooldown(token, resetAt);
    ctl.downSince = null;
    ctl.downNotified = false;
    ctl.attempts = 0;
    ctl.nextAttemptAt = resetAt;
    state.recoveryAttempts = 0;

    const resetSec = sec(resetAt);
    const waitText = fmtDuration((resetAt - Date.now()) / 1000);
    addIncident({
      level: 'warn',
      type: 'connection',
      message: `Hết hạn mức phiên đăng nhập Discord, tạm nghỉ ~${waitText} cho tới ${new Date(resetAt).toISOString()}`
    });
    console.warn(`[autoRecovery] Discord session limit (0 remaining). Tạm nghỉ đăng nhập đến ${new Date(resetAt).toISOString()} (~${waitText}).`);

    if (shouldAlertSessionLimit(token, resetAt)) {
      notifier.notify({
        level: 'warn',
        title: '⏳ Discord tạm giới hạn phiên đăng nhập (0/1000 phiên)',
        description: [
          `> Token bot đã dùng hết hạn mức **1.000 phiên đăng nhập / 24 giờ** của Discord.`,
          `> Bot đã **tự động tạm nghỉ** (không spam thử lại / không báo lặp) và sẽ tự đăng nhập lại lúc **<t:${resetSec}:F>** (**<t:${resetSec}:R>**).`,
          '',
          '💡 **Cần bot online lại ngay lập tức?**',
          'Vào **Discord Developer Portal → Bot → Reset Token**, cập nhật biến `DISCORD_TOKEN` mới trên hosting rồi khởi động lại — token mới sẽ có ngay 1.000 phiên và bot sẽ tự nhận token mới để đăng nhập lập tức!',
          reason ? `\n\`${firstLine(reason, 220)}\`` : null
        ].filter(Boolean).join('\n'),
        key: 'sessionLimit',
        dedupeMs: 30 * 60_000
      });
    }
  }

  async function waitUntilSessionReset() {
    while (!ctl.exiting && state.sessionResetAt && Date.now() < state.sessionResetAt) {
      const remaining = state.sessionResetAt - Date.now();
      await sleep(Math.min(15_000, Math.max(500, remaining)));
    }
    if (!ctl.exiting) {
      state.sessionResetAt = null;
      clearSessionCooldown();
    }
  }

  async function hardRecover() {
    if (ctl.recovering || ctl.exiting) return;
    if (state.sessionResetAt && Date.now() < state.sessionResetAt) return;
    ctl.recovering = true;
    ctl.attempts++;
    state.recoveryAttempts = ctl.attempts;

    if (ctl.attempts > env.RECOVERY_MAX_ATTEMPTS) {
      ctl.recovering = false;
      await shutdown(EXIT_RESTART, {
        title: '🛑 Không tự khắc phục được kết nối',
        description: `Đã thử ${env.RECOVERY_MAX_ATTEMPTS} lần nhưng vẫn mất kết nối. Bot sẽ thoát để tiến trình được chạy lại từ đầu.`,
        ping: true
      });
      return;
    }

    const backoff = Math.min(5 * 60_000, 30_000 * 2 ** (ctl.attempts - 1));
    ctl.nextAttemptAt = Date.now() + backoff;
    addIncident({ level: 'warn', type: 'recovery', message: `Tự sửa lỗi lần ${ctl.attempts}/${env.RECOVERY_MAX_ATTEMPTS}: làm mới kết nối` });
    notifier.notify({
      level: 'warn',
      title: `🔧 Tự khắc phục (lần ${ctl.attempts}/${env.RECOVERY_MAX_ATTEMPTS})`,
      description: 'Kết nối không tự phục hồi, bot đang đóng và đăng nhập lại.',
      fields: [
        { name: 'Lý do mất kết nối', value: state.lastDisconnectReason || 'Không rõ', inline: false },
        { name: 'Đã mất kết nối', value: ctl.downSince ? fmtDuration((Date.now() - ctl.downSince) / 1000) : '–', inline: true },
        { name: 'Lần kế tiếp (nếu vẫn lỗi)', value: `<t:${sec(ctl.nextAttemptAt)}:R>`, inline: true }
      ],
      dedupeMs: 0
    });

    try {
      await resetWebSocket();
      await sleep(2000);
      await loginWithTimeout(35_000);
      state.lastHeartbeatAckAt = Date.now();
    } catch (err) {
      if (isFatalLoginError(err)) {
        ctl.recovering = false;
        await shutdown(EXIT_CONFIG, { title: '🛑 Bot dừng: không đăng nhập được', description: explainFatal(err), ping: true });
        return;
      }
      const sl = parseSessionLimitError(err);
      if (sl) {
        await resetWebSocket();
        enterSessionCooldown(sl.resetAt, firstLine(err && err.message));
        return;
      }
      addIncident({ level: 'warn', type: 'recovery', message: `Đăng nhập lại thất bại: ${firstLine(err && err.message)}` });
    } finally {
      ctl.recovering = false;
    }
  }

  
  function slowChecks() {
    
    try {
      require('../database/db').prepare('SELECT 1').get();
      state.dbOk = true;
    } catch (err) {
      state.dbOk = false;
      addIncident({ level: 'error', type: 'database', isPublic: false, message: `Database lỗi: ${firstLine(err && err.message)}` });
      notifier.notify({
        level: 'error',
        title: '🗄️ Database SQLite không truy vấn được',
        description: firstLine(err && err.message),
        key: 'dbDown',
        dedupeMs: 30 * 60_000,
        ping: true
      });
    }

    
    const ping = client.ws && client.ws.ping;
    if (client.isReady() && ping > env.HIGH_PING_MS) ctl.highPing++;
    else ctl.highPing = 0;
    if (ctl.highPing === 3) {
      addIncident({ level: 'warn', type: 'connection', message: `Ping cao liên tục (${ping}ms)` });
      notifier.notify({
        level: 'warn',
        title: '🐢 Ping tới Discord cao',
        description: `Ping hiện tại **${ping}ms** (ngưỡng ${env.HIGH_PING_MS}ms) trong nhiều lần kiểm tra liên tiếp.`,
        key: 'highPing',
        dedupeMs: 15 * 60_000
      });
    }

    
    // Cần vượt ngưỡng ở 2 lần kiểm tra liên tiếp (~60 giây) mới khởi động lại, để một đợt RAM tăng vọt
    // thoáng qua (ví dụ lúc dump database để backup) không gây khởi động lại oan.
    if (env.MAX_MEMORY_MB > 0) {
      const rss = Math.round(process.memoryUsage().rss / 1048576);
      ctl.memHigh = rss > env.MAX_MEMORY_MB ? ctl.memHigh + 1 : 0;
      if (ctl.memHigh >= 2) {
        if (env.AUTO_FIX) {
          shutdown(EXIT_RESTART, {
            level: 'warn',
            title: '♻️ Khởi động lại do dùng quá nhiều RAM',
            description: `RAM hiện tại ${rss} MB, vượt ngưỡng ${env.MAX_MEMORY_MB} MB trong nhiều lần kiểm tra liên tiếp. Bot tắt gọn (có backup) để không bị hệ điều hành OOM-kill.`
          });
        } else {
          notifier.notify({
            level: 'warn',
            title: '💾 RAM vượt ngưỡng',
            description: `RAM hiện tại ${rss} MB, ngưỡng ${env.MAX_MEMORY_MB} MB.`,
            key: 'memory',
            dedupeMs: 30 * 60_000
          });
        }
      }
    }

    // Heap của V8 gần chạm giới hạn: nếu để chạm hẳn, Node chết ngay ("heap out of memory") mà không kịp backup/đóng DB.
    try {
      const hs = require('v8').getHeapStatistics();
      const ratio = hs.used_heap_size / hs.heap_size_limit;
      ctl.heapHigh = ratio > 0.92 ? ctl.heapHigh + 1 : 0;
      if (ctl.heapHigh >= 2) {
        const pct = Math.round(ratio * 100);
        if (env.AUTO_FIX) {
          shutdown(EXIT_RESTART, {
            level: 'warn',
            title: '♻️ Khởi động lại vì bộ nhớ heap gần đầy',
            description: `Heap đang dùng ${pct}% giới hạn của Node trong nhiều lần kiểm tra liên tiếp (nghi rò rỉ bộ nhớ). Bot tắt gọn để chạy lại sạch thay vì chết đột ngột.`
          });
        } else {
          notifier.notify({
            level: 'warn',
            title: '💾 Heap gần đầy',
            description: `Heap đang dùng ${pct}% giới hạn của Node (AUTO_FIX=false nên bot không tự khởi động lại).`,
            key: 'heap',
            dedupeMs: 30 * 60_000
          });
        }
      }
    } catch { /* không đọc được thống kê heap thì bỏ qua */ }
  }

  function tick() {
    if (ctl.exiting) return;
    const now = Date.now();
    if (state.sessionResetAt) {
      if (now < state.sessionResetAt) {
        if (++ctl.tickCount % 6 === 0) slowChecks();
        return;
      }
      state.sessionResetAt = null;
      clearSessionCooldown();
    }
    const graceMs = env.RECOVERY_GRACE_SECONDS * 1000;
    const gw = gatewayStatus(client);

    if (!gw.ok && !ctl.downSince && (state.firstReadyAt || now - state.startedAt > graceMs)) {
      markDown(gw.reason || 'client không ở trạng thái sẵn sàng');
    } else if (gw.ok && ctl.downSince) {
      markUp('kiểm tra kết nối định kỳ');
    }

    if (ctl.downSince) {
      const down = now - ctl.downSince;
      if (!ctl.downNotified && down > 20_000) {
        ctl.downNotified = true;
        const since = ctl.downSince;
        const reason = state.lastDisconnectReason || 'Không rõ';
        // Đo mạng rồi mới báo, để tin nhắn có luôn lý do (mạng hay Discord).
        diagnoseNetwork().then((net) => {
          notifier.notify({
            level: 'warn',
            title: '⚠️ Bot mất kết nối Discord',
            description: `${net.verdict}\n\n${env.AUTO_FIX
              ? `Bot đang tự kết nối lại; nếu quá ${Math.round(env.RECOVERY_GRACE_SECONDS / 60 * 10) / 10} phút chưa được, bot sẽ tự làm mới kết nối.`
              : 'Tự sửa lỗi đang tắt (AUTO_FIX=false), cần kiểm tra thủ công nếu kéo dài.'}`,
            fields: [
              { name: 'Lý do', value: reason, inline: false },
              { name: 'Mạng', value: net.text, inline: false },
              { name: 'Mất kết nối lúc', value: `<t:${sec(since)}:T> (<t:${sec(since)}:R>)`, inline: true },
              { name: 'Tự sửa lỗi', value: env.AUTO_FIX ? 'Bật' : 'Tắt', inline: true }
            ],
            dedupeMs: 0
          });
        }).catch(() => {
          notifier.notify({ level: 'warn', title: '⚠️ Bot mất kết nối Discord', description: `Lý do: ${reason}`, dedupeMs: 0 });
        });
      }
      if (env.AUTO_FIX && down > graceMs && now >= ctl.nextAttemptAt) hardRecover();
    }

    if (++ctl.tickCount % 6 === 0) slowChecks();
  }

  const timer = setInterval(tick, 5000);
  timer.unref();

  
  const crashes = [];
  process.on('uncaughtException', (err) => {
    if (isIgnorable(err)) return; // Lỗi broken pipe stdout/stderr trên Plesk không phải lỗi của bot
    reportError('Lỗi nghiêm trọng (uncaught exception)', err, { ping: true });
    const now = Date.now();
    crashes.push(now);
    while (crashes.length && now - crashes[0] > 5 * 60_000) crashes.shift();

    if (!env.AUTO_FIX) {
      shutdown(EXIT_RESTART, { title: '💥 Bot thoát do lỗi nghiêm trọng', description: 'AUTO_FIX đang tắt nên bot không tiếp tục chạy.' });
    } else if (crashes.length >= 3) {
      shutdown(EXIT_RESTART, {
        title: '💥 Quá nhiều lỗi nghiêm trọng liên tiếp',
        description: `Có ${crashes.length} lỗi trong 5 phút. Bot thoát để tiến trình được chạy lại sạch sẽ.`,
        ping: true
      });
    }
  });

  
  let signalled = false;
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      if (signalled) process.exit(0);
      signalled = true;
      addIncident({ level: 'info', type: 'system', message: `Bot nhận ${signal}, đang tắt` });
      shutdown(0, { level: 'warn', title: '⏹️ Bot đang tắt', description: `Nhận tín hiệu ${signal} (tắt thủ công hoặc nền tảng đang redeploy).` });
    });
  }

  
  async function loginWithRetry() {
    let n = 0;
    for (;;) {
      if (ctl.exiting) return;

      // 1) Kiểm tra hạn mức phiên đã lưu (nếu hosting vừa restart trong lúc Discord chưa reset -> chờ tiếp, không spam login/webhook)
      const savedReset = state.sessionResetAt || readSessionCooldown(token);
      if (savedReset > Date.now()) {
        enterSessionCooldown(savedReset, 'Đang chờ Discord reset hạn mức phiên đăng nhập.');
        await waitUntilSessionReset();
        if (ctl.exiting) return;
      }

      // 2) Kiểm tra trước hạn mức thật trên Discord (/gateway/bot) để quyết định thông minh
      const quota = await checkGatewaySessionQuota(token);
      if (quota) {
        if (quota.remaining <= 0) {
          const resetAt = Date.now() + Math.max(quota.resetAfterMs, SESSION_FALLBACK_MS) + SESSION_BUFFER_MS;
          enterSessionCooldown(resetAt, `Not enough sessions remaining (${quota.remaining}/${quota.total})`);
          await waitUntilSessionReset();
          if (ctl.exiting) return;
          continue;
        }
        if (quota.remaining <= 50) {
          notifier.notify({
            level: 'warn',
            title: `⚠️ Hạn mức phiên Discord còn thấp (${quota.remaining}/${quota.total})`,
            description: `Token bot chỉ còn **${quota.remaining}/${quota.total}** phiên đăng nhập trong chu kỳ 24h hiện tại. Hạn mức tự reset sau khoảng **${fmtDuration(quota.resetAfterMs / 1000)}**.`,
            key: 'lowSessionQuota',
            dedupeMs: 30 * 60_000
          });
        }
      }

      // 3) Bộ giãn cách đăng nhập thông minh theo hạn mức thật (không khoá oan 42 phút khi Discord vẫn còn nhiều phiên!)
      const budget = checkLoginRateBudget(token, Date.now(), { remainingQuota: quota ? quota.remaining : null });
      if (!budget.allowed) {
        if (budget.reason === 'low_quota_cap' || budget.reason === 'hourly_cap') {
          const waitText = fmtDuration(budget.waitMs / 1000);
          const quotaText = quota ? ` (Discord còn ${quota.remaining}/${quota.total} phiên)` : '';
          addIncident({ level: 'warn', type: 'connection', message: `Tạm giãn đăng nhập ${waitText} (${budget.count}/${budget.cap} lần/giờ)${quotaText}.` });
          // Chỉ gửi cảnh báo Discord khi hạn mức thực sự thấp (<= 100 phiên), và chống spam bền vững qua restart (30 phút/lần)
          if (budget.lowQuota && shouldAlertLoginBudget()) {
            notifier.notify({
              level: 'warn',
              title: '🛡️ Tạm giãn đăng nhập để bảo vệ hạn mức phiên Discord',
              description: `Bot khởi động lại dày (**${budget.count} lần/giờ**) trong khi token chỉ còn **${quota.remaining}/${quota.total}** phiên. Tự động chờ **${waitText}** rồi kết nối lại để tránh chạm giới hạn 1.000 phiên/24h.`,
              key: 'loginBudgetThrottle',
              dedupeMs: 30 * 60_000
            });
          } else {
            console.warn(`[autoRecovery] Tạm giãn đăng nhập ngắn ${waitText} (${budget.count}/${budget.cap} lần/giờ)${quotaText}.`);
          }
        }
        await sleep(budget.waitMs);
        // Nếu chỉ là giãn mềm (hạn mức vẫn dồi dào) -> cho phép đăng nhập ngay sau khi đã chờ xong nhịp giãn
        if (budget.reason === 'hourly_cap' && !budget.lowQuota) {
          // Tiếp tục chạy xuống client.login(token) ngay bên dưới
        } else {
          continue;
        }
      }

      try {
        recordLoginAttempt(token);
        await client.login(token);
        state.sessionResetAt = null;
        clearSessionCooldown();
        return;
      } catch (err) {
        if (isFatalLoginError(err)) {
          await shutdown(EXIT_CONFIG, {
            title: '🛑 Bot dừng: không đăng nhập được',
            description: `${explainFatal(err)}\n\nBot sẽ không tự khởi động lại cho tới khi bạn sửa xong.`,
            ping: true
          });
          return;
        }
        const sl = parseSessionLimitError(err);
        if (sl) {
          await resetWebSocket();
          enterSessionCooldown(sl.resetAt, firstLine((err && err.message) || err));
          await waitUntilSessionReset();
          n = 0;
          continue;
        }
        n++;
        const msg = firstLine((err && err.message) || err);
        addIncident({ level: 'warn', type: 'connection', message: `Đăng nhập thất bại (lần ${n}): ${msg}` });
        if (!env.AUTO_FIX) {
          await shutdown(EXIT_RESTART, { title: '🛑 Đăng nhập thất bại', description: msg });
          return;
        }
        const wait = Math.min(5 * 60_000, 10_000 * 2 ** Math.min(n - 1, 5)) + Math.floor(Math.random() * 2000);
        if ((n === 1 || n % 5 === 0) && shouldAlertLoginFail()) {
          notifier.notify({
            level: 'warn',
            title: '⚠️ Chưa đăng nhập được Discord',
            description: `Lần thử ${n}: ${msg}\nSẽ thử lại sau khoảng ${Math.round(wait / 1000)} giây.`,
            key: 'loginFail',
            dedupeMs: 5 * 60_000
          });
        }
        await resetWebSocket();
        await sleep(wait);
      }
    }
  }

  return { loginWithRetry, shutdown };
}

module.exports = {
  attach,
  EXIT_CONFIG,
  EXIT_RESTART,
  MIN_LOGIN_GAP_MS,
  MAX_LOGINS_PER_HOUR,
  parseSessionLimitError,
  readSessionCooldown,
  saveSessionCooldown,
  clearSessionCooldown,
  shouldAlertSessionLimit,
  checkLoginRateBudget,
  recordLoginAttempt,
  clearLoginBudget,
  checkGatewaySessionQuota
};