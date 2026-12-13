'use strict';

/**
 * Đồng bộ bù khi bot online trở lại (sau sập / restart / mất kết nối gateway).
 *
 * Vấn đề: sự kiện guildMemberAdd chỉ tới bot khi bot đang online. Thành viên vào lúc bot sập thì
 * không được chào, không được gán auto-role.
 *
 * Cách làm:
 *  - `welcome_ledger`: sổ cái chào mừng, khoá (guildId, userId, joinedAt) => mỗi LẦN VÀO server chỉ được xử lý
 *    đúng 1 lần dù có tới từ sự kiện live, từ quét bù hay từ lượt thử lại (không bao giờ chào lặp).
 *    Vào lại server (joinedAt mới) vẫn được chào như bình thường.
 *  - `bot_state`: `syncedUntil` = mốc quét bù thành công gần nhất, `lastAliveAt` = nhịp sống gần nhất (để báo thời gian offline).
 *  - Khi ready / shardReady (phiên gateway mới) / mỗi 10 phút: quét thành viên có joinedAt >= mốc đồng bộ - biên an toàn,
 *    chào bù những ai chưa có trong sổ, và thử lại các lượt gửi lỗi (tối đa MAX_ATTEMPTS).
 *  - Lần chạy đầu tiên (chưa có mốc) chỉ đặt mốc, KHÔNG chào hàng loạt người cũ.
 */

const db = require('../database/db');
const { dispatchWelcome } = require('./welcome');
const { fetchGuildMembersSafe } = require('./memberFetch');

const MAX_ATTEMPTS = 3;
const STALE_PENDING_MS = 5 * 60_000;       // lượt 'pending' treo quá lâu (bot chết giữa chừng) thì cho xử lý lại
const SAFETY_MARGIN_MS = 10 * 60_000;      // quét lùi thêm cho chắc, sổ cái lo chống trùng
const SWEEP_INTERVAL_MS = 10 * 60_000;
const ALIVE_INTERVAL_MS = 30_000;
const PACE_MS = 2_000;                      // giãn cách giữa các lần chào bù để không dính rate limit
const MAX_PER_RUN = 40;
const MAX_LOOKBACK_MS = Math.max(1, Number.parseInt(process.env.CATCHUP_MAX_HOURS, 10) || 72) * 3_600_000;

db.exec(`
  CREATE TABLE IF NOT EXISTS bot_state (
    key TEXT PRIMARY KEY,
    value TEXT,
    updatedAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS welcome_ledger (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    joinedAt INTEGER NOT NULL,
    status TEXT NOT NULL,                 -- pending | sent | failed
    source TEXT NOT NULL,                 -- live | catchup | retry
    attempts INTEGER NOT NULL DEFAULT 0,
    channelSent INTEGER NOT NULL DEFAULT 0,
    dmSent INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    claimedAt INTEGER NOT NULL,
    welcomedAt INTEGER,
    PRIMARY KEY (guildId, userId, joinedAt)
  );
  CREATE INDEX IF NOT EXISTS idx_welcome_ledger_status ON welcome_ledger (status, guildId);
`);

const getState = (key) => db.prepare('SELECT value FROM bot_state WHERE key = ?').get(key)?.value ?? null;
const setState = (key, value) => db.prepare(`
  INSERT INTO bot_state (key, value, updatedAt) VALUES (?, ?, ?)
  ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt
`).run(key, String(value), Date.now());

const joinedAtOf = (member) => member.joinedTimestamp || member.joinedAt?.getTime?.() || Date.now();

/**
 * Giành quyền xử lý 1 lượt vào server. Trả về hàng sổ cái nếu giành được, null nếu đã có nơi khác xử lý / đã xong.
 * SQLite chạy đồng bộ nên INSERT OR IGNORE + UPDATE có điều kiện là nguyên tử với nhau trong 1 tiến trình
 * (instanceLock đảm bảo chỉ có 1 tiến trình bot).
 */
function claim(guildId, userId, joinedAt, source) {
  const now = Date.now();
  const ins = db.prepare(`
    INSERT OR IGNORE INTO welcome_ledger (guildId, userId, joinedAt, status, source, attempts, claimedAt)
    VALUES (?, ?, ?, 'pending', ?, 1, ?)
  `).run(guildId, userId, joinedAt, source, now);
  if (!ins.changes) {
    const upd = db.prepare(`
      UPDATE welcome_ledger SET status = 'pending', source = ?, attempts = attempts + 1, claimedAt = ?
      WHERE guildId = ? AND userId = ? AND joinedAt = ?
        AND ((status = 'failed' AND attempts < ?) OR (status = 'pending' AND claimedAt < ?))
    `).run(source, now, guildId, userId, joinedAt, MAX_ATTEMPTS, now - STALE_PENDING_MS);
    if (!upd.changes) return null;
  }
  return db.prepare('SELECT * FROM welcome_ledger WHERE guildId = ? AND userId = ? AND joinedAt = ?')
    .get(guildId, userId, joinedAt);
}

const getSettings = (guildId) => db.prepare(
  'SELECT welcomeChannelId, autoRoleId, welcomeMessage, welcomeTitle FROM guild_settings WHERE guildId = ?'
).get(guildId) || {};

/**
 * Chào + gán auto-role cho 1 thành viên, đúng 1 lần cho mỗi lượt vào. Dùng chung cho live / quét bù / thử lại.
 * @returns {Promise<'sent'|'failed'|'skipped'>}
 */
async function welcomeMember(member, { source = 'live', settings = null } = {}) {
  const joinedAt = joinedAtOf(member);
  const row = claim(member.guild.id, member.id, joinedAt, source);
  if (!row) return 'skipped';

  const cfg = settings || getSettings(member.guild.id);
  try {
    if (cfg.autoRoleId) {
      const role = member.guild.roles.cache.get(cfg.autoRoleId);
      if (role && !member.roles?.cache?.has(role.id)) {
        await member.roles.add(role, source === 'live' ? 'Welcome auto-role' : 'Welcome auto-role (đồng bộ bù)').catch(() => {});
      }
    }
    const result = await dispatchWelcome(member, cfg, { catchUp: source !== 'live', skipDm: Boolean(row.dmSent) });
    const channelSent = Boolean(result.channelSent || row.channelSent);
    const dmSent = Boolean(result.dmSent || row.dmSent);
    db.prepare(`
      UPDATE welcome_ledger SET status = ?, channelSent = ?, dmSent = ?, error = ?, welcomedAt = ?
      WHERE guildId = ? AND userId = ? AND joinedAt = ?
    `).run(channelSent ? 'sent' : 'failed', channelSent ? 1 : 0, dmSent ? 1 : 0, result.channelError || null,
      channelSent ? Date.now() : null, member.guild.id, member.id, joinedAt);
    return channelSent ? 'sent' : 'failed';
  } catch (error) {
    db.prepare(`UPDATE welcome_ledger SET status = 'failed', error = ? WHERE guildId = ? AND userId = ? AND joinedAt = ?`)
      .run(String(error.message || error).slice(0, 300), member.guild.id, member.id, joinedAt);
    return 'failed';
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let running = false;

/** Quét bù cho mọi guild. Trả về thống kê; không bao giờ ném lỗi ra ngoài. */
async function runCatchUp(client, { reason = 'sweep', fullFetch = false, pace = PACE_MS, offlineMs = 0 } = {}) {
  if (running) return { skipped: true };
  running = true;
  const startedAt = Date.now();
  const stats = { reason, welcomed: 0, failed: 0, considered: 0, offlineMs };
  try {
    const syncedUntil = Number(getState('syncedUntil')) || 0;
    if (!syncedUntil) {
      setState('syncedUntil', startedAt);
      console.log('ℹ️  [catch-up] Lần đầu bật đồng bộ bù: đặt mốc, không chào người cũ.');
      return { ...stats, baseline: true };
    }
    const since = Math.max(syncedUntil - SAFETY_MARGIN_MS, startedAt - MAX_LOOKBACK_MS);
    let budget = MAX_PER_RUN;
    let complete = true;

    for (const guild of client.guilds.cache.values()) {
      if (budget <= 0) { complete = false; break; }
      const needFull = fullFetch || guild.members.cache.size < Math.min(guild.memberCount || 0, 50);
      if (needFull) {
        const fetchRes = await fetchGuildMembersSafe(guild, { force: false, time: 60_000 });
        if (!fetchRes.ok) {
          complete = false;
          if (fetchRes.rateLimited && fetchRes.retryMs > 0) {
            setTimeout(() => {
              runCatchUp(client, { reason: 'sweep', fullFetch: true }).catch(() => {});
            }, fetchRes.retryMs).unref?.();
          } else if (fetchRes.error) {
            console.warn(`⚠️  [catch-up] Không tải được danh sách thành viên ${guild.name}: ${fetchRes.error.message} (dùng cache)`);
          }
        }
      }

      const settings = getSettings(guild.id);
      const candidates = [...guild.members.cache.values()]
        .filter((m) => joinedAtOf(m) >= since)
        .sort((a, b) => joinedAtOf(a) - joinedAtOf(b));

      // + các lượt gửi lỗi trước đó mà thành viên vẫn còn trong server
      const failedRows = db.prepare(`SELECT userId FROM welcome_ledger WHERE guildId = ? AND status = 'failed' AND attempts < ?`)
        .all(guild.id, MAX_ATTEMPTS);
      const seen = new Set(candidates.map((m) => m.id));
      for (const { userId } of failedRows) {
        const m = guild.members.cache.get(userId);
        if (m && !seen.has(userId)) candidates.push(m);
      }

      for (const member of candidates) {
        if (budget <= 0) { complete = false; break; }
        stats.considered++;
        const res = await welcomeMember(member, { source: reason === 'sweep' ? 'retry' : 'catchup', settings });
        if (res === 'skipped') continue;
        budget--;
        if (res === 'sent') stats.welcomed++; else stats.failed++;
        if (pace) await sleep(pace);
      }

      if (stats.welcomed || stats.failed) await reportToStaff(guild, stats, reason);
    }

    // Chỉ dời mốc khi quét trọn vẹn, để lần sau không bỏ sót phần chưa kịp xử lý.
    if (complete) setState('syncedUntil', startedAt);
    if (stats.welcomed || stats.failed) {
      console.log(`🔄 [catch-up/${reason}] chào bù ${stats.welcomed}, lỗi ${stats.failed}, đã xét ${stats.considered}.`);
    }
  } catch (error) {
    console.error('⚠️  [catch-up] Lỗi đồng bộ bù:', error);
  } finally {
    running = false;
  }
  return stats;
}

async function reportToStaff(guild, stats, reason) {
  if (reason === 'sweep') return;
  try {
    const { logToStaff } = require('./modTools');
    const gap = stats.offlineMs ? ` (offline khoảng ${formatDuration(stats.offlineMs)})` : '';
    await logToStaff(guild, {
      content: `🔄 **Bot online lại${gap}** — đã chào bù **${stats.welcomed}** thành viên mới${stats.failed ? `, **${stats.failed}** lượt lỗi sẽ tự thử lại` : ''}.`
    });
  } catch { /* log staff chỉ là phụ */ }
}

function formatDuration(ms) {
  const min = Math.round(ms / 60_000);
  if (min < 1) return '<1 phút';
  if (min < 120) return `${min} phút`;
  const h = Math.round(min / 60);
  return h < 48 ? `${h} giờ` : `${Math.round(h / 24)} ngày`;
}

let started = false;

/** Gọi 1 lần trong clientReady. */
function start(client) {
  if (started) return;
  started = true;

  const lastAlive = Number(getState('lastAliveAt')) || 0;
  const offlineMs = lastAlive ? Math.max(0, Date.now() - lastAlive) : 0;

  const beat = () => { try { setState('lastAliveAt', Date.now()); } catch { /* bỏ qua */ } };
  beat();
  setInterval(beat, ALIVE_INTERVAL_MS).unref();

  const run = (reason, opts) => runCatchUp(client, { reason, ...opts });

  // Lần đầu sau khi bật: tải đủ danh sách thành viên rồi chào bù (kèm thời gian offline để báo staff).
  run('ready', { fullFetch: true, offlineMs });

  // Gateway mở phiên mới (không resume được) => sự kiện trong lúc đứt kết nối đã mất, quét bù lại.
  let lastShardSync = 0;
  client.on('shardReady', () => {
    if (Date.now() - lastShardSync < 60_000) return;
    lastShardSync = Date.now();
    setTimeout(() => run('shard-reconnect', { fullFetch: true }), 3_000).unref();
  });

  // Quét định kỳ (dùng cache, rẻ) để thử lại các lượt gửi lỗi tạm thời (Discord API lỗi, thiếu quyền tạm...).
  setInterval(() => run('sweep'), SWEEP_INTERVAL_MS).unref();
}

module.exports = {
  start, runCatchUp, welcomeMember, claim, getState, setState,
  MAX_ATTEMPTS, SAFETY_MARGIN_MS, STALE_PENDING_MS
};
