const db = require('./db');
const gzw = require('../config/core');

/* ============ Thời gian: chia ngày/tuần/tháng/năm theo múi giờ cấu hình (UTC+7) ============ */
const DAY_MS = 86400000;
const OFFSET_MS = gzw.utcOffsetHours * 3600000;
const dayKey = (t = Date.now()) => Math.floor((t + OFFSET_MS) / DAY_MS);
const weekKey = (t = Date.now()) => Math.floor((dayKey(t) + 3) / 7); // tuần bắt đầu thứ Hai
const monthKey = (t = Date.now()) => {
  const d = new Date(t + OFFSET_MS);
  return d.getUTCFullYear() * 100 + (d.getUTCMonth() + 1);
};
const yearKey = (t = Date.now()) => new Date(t + OFFSET_MS).getUTCFullYear();
const dayStartMs = (dk) => dk * DAY_MS - OFFSET_MS;

function periodKey(period, t = Date.now()) {
  if (period === 'weekly') return weekKey(t);
  if (period === 'monthly') return monthKey(t);
  if (period === 'yearly') return yearKey(t);
  if (period === 'lifetime') return 0;
  return dayKey(t);
}

function periodStartMs(period, t = Date.now()) {
  const d = new Date(t + OFFSET_MS);
  if (period === 'daily') return dayStartMs(dayKey(t));
  if (period === 'weekly') return dayStartMs(weekKey(t) * 7 - 3);
  if (period === 'monthly') return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - OFFSET_MS;
  if (period === 'yearly') return Date.UTC(d.getUTCFullYear(), 0, 1) - OFFSET_MS;
  return 0;
}

function periodResetAt(period, t = Date.now()) {
  const d = new Date(t + OFFSET_MS);
  if (period === 'daily') return dayStartMs(dayKey(t) + 1);
  if (period === 'weekly') return dayStartMs(weekKey(t) * 7 + 4);
  if (period === 'monthly') return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) - OFFSET_MS;
  if (period === 'yearly') return Date.UTC(d.getUTCFullYear() + 1, 0, 1) - OFFSET_MS;
  return null; // lifetime không bao giờ reset
}

/* ============ Prepared statements cache (tối ưu hiệu năng Node 25 + better-sqlite3) ============ */
const stmts = {
  insWallet: db.prepare('INSERT OR IGNORE INTO wallets (guildId, userId) VALUES (?, ?)'),
  getWallet: db.prepare('SELECT * FROM wallets WHERE guildId = ? AND userId = ?'),
  checkLedgerRef: db.prepare('SELECT 1 FROM coin_ledger WHERE source = ? AND refId = ?'),
  updWalletBalance: db.prepare('UPDATE wallets SET balance = ? WHERE guildId = ? AND userId = ?'),
  insLedger: db.prepare('INSERT INTO coin_ledger (guildId, userId, amount, balanceAfter, source, reason, createdAt, refId) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
  insQuestIgnore: db.prepare('INSERT OR IGNORE INTO quest_progress (guildId, userId, questId, periodKey, updatedAt) VALUES (?, ?, ?, ?, ?)'),
  getQuestRow: db.prepare('SELECT progress, completed, completedAt, updatedAt FROM quest_progress WHERE guildId = ? AND userId = ? AND questId = ? AND periodKey = ?'),
  updQuestRow: db.prepare('UPDATE quest_progress SET progress = ?, completed = ?, completedAt = ?, updatedAt = ? WHERE guildId = ? AND userId = ? AND questId = ? AND periodKey = ?'),
  upsertQuestStats: db.prepare(`
    INSERT INTO quest_user_stats (guildId, userId, totalCompleted, totalCoins, dailyStreak, lastCompleteDay, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(guildId, userId) DO UPDATE SET
      totalCompleted = quest_user_stats.totalCompleted + excluded.totalCompleted,
      totalCoins = quest_user_stats.totalCoins + excluded.totalCoins,
      dailyStreak = CASE
        WHEN excluded.lastCompleteDay = quest_user_stats.lastCompleteDay THEN quest_user_stats.dailyStreak
        WHEN excluded.lastCompleteDay = quest_user_stats.lastCompleteDay + 1 THEN quest_user_stats.dailyStreak + 1
        ELSE 1
      END,
      lastCompleteDay = MAX(quest_user_stats.lastCompleteDay, excluded.lastCompleteDay),
      updatedAt = excluded.updatedAt
  `),
  getQuestStats: db.prepare('SELECT * FROM quest_user_stats WHERE guildId = ? AND userId = ?')
};

/* ============ Ví & sổ cái ============ */
function ensureWallet(guildId, userId) {
  stmts.insWallet.run(guildId, userId);
  return stmts.getWallet.get(guildId, userId);
}

function getWallet(guildId, userId) {
  return ensureWallet(guildId, userId);
}

/**
 * Cộng (amount > 0) hoặc trừ (amount < 0) coin. Mọi thay đổi đều ghi vào coin_ledger.
 * Trừ quá số dư -> { ok:false } và KHÔNG thay đổi gì.
 */
const applyDelta = db.transaction((guildId, userId, amount, source, reason, refId = null) => {
  const wallet = ensureWallet(guildId, userId);
  // Idempotency: cùng (source, refId) đã ghi rồi -> không làm gì thêm
  if (refId && stmts.checkLedgerRef.get(source, refId)) {
    return { ok: false, duplicate: true, balance: wallet.balance };
  }
  const newBalance = wallet.balance + amount;
  if (newBalance < 0) return { ok: false, balance: wallet.balance };

  stmts.updWalletBalance.run(newBalance, guildId, userId);
  stmts.insLedger.run(guildId, userId, amount, newBalance, source, reason || null, Date.now(), refId);
  return { ok: true, balance: newBalance };
});

function addCoins(guildId, userId, amount, source, reason, refId = null) {
  if (!Number.isInteger(amount) || amount <= 0) throw new Error('addCoins: amount phải là số nguyên dương');
  return applyDelta(guildId, userId, amount, source, reason, refId);
}
function spendCoins(guildId, userId, amount, source, reason) {
  if (!Number.isInteger(amount) || amount <= 0) throw new Error('spendCoins: amount phải là số nguyên dương');
  return applyDelta(guildId, userId, -amount, source, reason);
}

function getLedger(guildId, userId, limit = 10) {
  return db
    .prepare('SELECT * FROM coin_ledger WHERE guildId = ? AND userId = ? ORDER BY id DESC LIMIT ?')
    .all(guildId, userId, limit);
}

function topBalances(guildId, limit = 10) {
  return db
    .prepare('SELECT userId, balance FROM wallets WHERE guildId = ? AND balance > 0 ORDER BY balance DESC LIMIT ?')
    .all(guildId, limit);
}

/* ============ Nhiệm vụ ============ */
function awardQuestCompletion(guildId, userId, q, pk, nowMs) {
  const refId = `quest:${guildId}:${userId}:${q.id}:${pk}`;
  addCoins(guildId, userId, q.reward, 'quest', q.id, refId);
  stmts.upsertQuestStats.run(guildId, userId, 1, q.reward, 1, dayKey(nowMs), nowMs);
}

function advanceQuestBatch(guildId, userId, event, amount, nowMs) {
  const completed = [];
  for (const q of gzw.quests) {
    if (q.event !== event) continue;
    const pk = periodKey(q.period, nowMs);
    stmts.insQuestIgnore.run(guildId, userId, q.id, pk, nowMs);
    const row = stmts.getQuestRow.get(guildId, userId, q.id, pk);
    if (!row || row.completed) continue;

    const progress = Math.min(q.target, row.progress + amount);
    const done = progress >= q.target ? 1 : 0;
    stmts.updQuestRow.run(progress, done, done ? nowMs : (row.completedAt || 0), nowMs, guildId, userId, q.id, pk);
    if (done) {
      awardQuestCompletion(guildId, userId, q, pk, nowMs);
      completed.push(q);
    }
  }
  return completed;
}

/**
 * Tăng tiến độ mọi nhiệm vụ có event tương ứng. Nhiệm vụ đạt mục tiêu sẽ tự trả thưởng (đúng 1 lần/kỳ, idempotent qua refId).
 * Trả về danh sách nhiệm vụ vừa hoàn thành (bao gồm cả meta-quest `quest_done`).
 */
const progressQuests = db.transaction((guildId, userId, event, amount = 1, nowMs = Date.now()) => {
  if (!guildId || !userId || !event || amount <= 0) return [];
  const gId = String(guildId);
  const uId = String(userId);
  const completedNow = advanceQuestBatch(gId, uId, event, amount, nowMs);
  if (completedNow.length > 0 && event !== 'quest_done') {
    const metaCompleted = advanceQuestBatch(gId, uId, 'quest_done', completedNow.length, nowMs);
    if (metaCompleted.length) completedNow.push(...metaCompleted);
  }
  return completedNow;
});

/**
 * Đảm bảo tiến độ của một quest đạt ít nhất `minProgress` (dùng khi tự động hồi phục / đồng bộ bù sau restart).
 */
const ensureQuestMinProgress = db.transaction((guildId, userId, questId, minProgress, nowMs = Date.now()) => {
  const q = gzw.quests.find((x) => x.id === questId);
  if (!q || minProgress <= 0) return null;
  const gId = String(guildId);
  const uId = String(userId);
  const pk = periodKey(q.period, nowMs);

  stmts.insQuestIgnore.run(gId, uId, q.id, pk, nowMs);
  const row = stmts.getQuestRow.get(gId, uId, q.id, pk);
  if (!row) return null;

  const targetVal = Math.min(q.target, Math.floor(minProgress));
  if (row.completed) {
    // Đảm bảo đã trả coin thưởng nếu trước đó crash ngay sau UPDATE
    const refId = `quest:${gId}:${uId}:${q.id}:${pk}`;
    addCoins(gId, uId, q.reward, 'quest', q.id, refId);
    return null;
  }
  if (targetVal <= row.progress) return null;

  const done = targetVal >= q.target ? 1 : 0;
  stmts.updQuestRow.run(targetVal, done, done ? nowMs : 0, nowMs, gId, uId, q.id, pk);
  if (done) {
    awardQuestCompletion(gId, uId, q, pk, nowMs);
    return q;
  }
  return null;
});

function getQuestStatus(guildId, userId, nowMs = Date.now()) {
  const gId = String(guildId);
  const uId = String(userId);
  return gzw.quests.map((q) => {
    const pk = periodKey(q.period, nowMs);
    const row = stmts.getQuestRow.get(gId, uId, q.id, pk);
    return {
      ...q,
      periodKey: pk,
      progress: row?.progress ?? 0,
      completed: !!row?.completed,
      completedAt: row?.completedAt || 0,
      resetAt: periodResetAt(q.period, nowMs)
    };
  });
}

function getQuestStats(guildId, userId, nowMs = Date.now()) {
  const gId = String(guildId);
  const uId = String(userId);
  const row = stmts.getQuestStats.get(gId, uId);
  const statuses = getQuestStatus(gId, uId, nowMs);
  const countRow = db.prepare('SELECT COUNT(*) AS c FROM quest_progress WHERE guildId = ? AND userId = ? AND completed = 1').get(gId, uId);
  const dbTotalCompleted = Number(countRow?.c || 0);
  const totalCompleted = Math.max(Number(row?.totalCompleted || 0), dbTotalCompleted);
  const totalCoins = Number(row?.totalCoins || 0);

  const byPeriod = {};
  for (const p of ['daily', 'weekly', 'monthly', 'yearly', 'lifetime']) {
    const list = statuses.filter((q) => q.period === p);
    byPeriod[p] = {
      total: list.length,
      completed: list.filter((q) => q.completed).length,
      resetAt: periodResetAt(p, nowMs)
    };
  }

  return {
    totalCompleted,
    totalCoins,
    dailyStreak: Number(row?.dailyStreak || 0),
    lastCompleteDay: Number(row?.lastCompleteDay || -1),
    byPeriod,
    statuses
  };
}

function getQuestLeaderboard(guildId, limit = 10) {
  const gId = String(guildId);
  const rows = db.prepare(`
    SELECT userId, totalCompleted, totalCoins, dailyStreak
    FROM quest_user_stats
    WHERE guildId = ? AND totalCompleted > 0
    ORDER BY totalCompleted DESC, totalCoins DESC
    LIMIT ?
  `).all(gId, limit);
  if (rows.length) return rows;

  // Fallback nếu DB cũ chưa có bảng quest_user_stats
  return db.prepare(`
    SELECT userId, COUNT(*) AS totalCompleted, 0 AS totalCoins, 0 AS dailyStreak
    FROM quest_progress
    WHERE guildId = ? AND completed = 1
    GROUP BY userId
    ORDER BY totalCompleted DESC
    LIMIT ?
  `).all(gId, limit);
}

function localDatePrefixes(nowMs = Date.now()) {
  const d = new Date(nowMs + OFFSET_MS);
  const y = String(d.getUTCFullYear());
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const wd = (d.getUTCDay() + 6) % 7;
  const ws = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - wd));
  return {
    dayStr: `${y}-${m}-${day}`,
    weekStr: ws.toISOString().slice(0, 10),
    monthPrefix: `${y}-${m}-%`,
    yearPrefix: `${y}-%`
  };
}

/**
 * Đồng bộ tiến độ nhiệm vụ voice từ dữ liệu voice_activity_periods + voice_sessions (chống mất khi restart).
 */
function syncVoiceQuests(guildId, userId, nowMs = Date.now()) {
  const gId = String(guildId);
  const uId = String(userId);
  const { dayStr, weekStr, monthPrefix, yearPrefix } = localDatePrefixes(nowMs);

  const dayMs = db.prepare("SELECT COALESCE(totalMs, 0) AS ms FROM voice_activity_periods WHERE guildId = ? AND userId = ? AND periodType = 'day' AND periodKey = ?").get(gId, uId, dayStr)?.ms || 0;
  const weekMs = db.prepare("SELECT COALESCE(totalMs, 0) AS ms FROM voice_activity_periods WHERE guildId = ? AND userId = ? AND periodType = 'week' AND periodKey = ?").get(gId, uId, weekStr)?.ms || 0;
  const monthMs = db.prepare("SELECT COALESCE(SUM(totalMs), 0) AS ms FROM voice_activity_periods WHERE guildId = ? AND userId = ? AND periodType = 'day' AND periodKey LIKE ?").get(gId, uId, monthPrefix)?.ms || 0;
  const yearMs = db.prepare("SELECT COALESCE(SUM(totalMs), 0) AS ms FROM voice_activity_periods WHERE guildId = ? AND userId = ? AND periodType = 'day' AND periodKey LIKE ?").get(gId, uId, yearPrefix)?.ms || 0;

  const active = db.prepare('SELECT periodizedAt FROM voice_sessions WHERE guildId = ? AND userId = ?').get(gId, uId);
  const extraMs = active ? Math.max(0, nowMs - Number(active.periodizedAt || nowMs)) : 0;

  const minsByPeriod = {
    daily: Math.floor((dayMs + extraMs) / 60000),
    weekly: Math.floor((weekMs + extraMs) / 60000),
    monthly: Math.floor((monthMs + extraMs) / 60000),
    yearly: Math.floor((yearMs + extraMs) / 60000)
  };

  const newlyDone = [];
  for (const q of gzw.quests) {
    if (q.event !== 'voice_min') continue;
    const m = minsByPeriod[q.period] || 0;
    if (m > 0) {
      const doneQ = ensureQuestMinProgress(gId, uId, q.id, m, nowMs);
      if (doneQ) newlyDone.push(doneQ);
    }
  }
  return newlyDone;
}

/**
 * Tự động hồi phục & đồng bộ bù toàn bộ tiến độ quest cho một thành viên từ dữ liệu thực trong SQLite:
 * - Voice minutes từ voice_activity_periods & voice_sessions
 * - Daily điểm danh từ wallets.lastDailyDay
 * - Chat messages từ chat_activity_periods (tối đa theo mốc hiện có nếu chưa được cộng)
 * - Meta-quest hoàn thành nhiệm vụ (quest_done) & bảng quest_user_stats
 */
const syncUserQuestsFromActivity = db.transaction((guildId, userId, nowMs = Date.now()) => {
  const gId = String(guildId);
  const uId = String(userId);
  const completedNow = [];

  // 1. Voice quests
  completedNow.push(...syncVoiceQuests(gId, uId, nowMs));

  // 2. Daily check-in quest nếu đã claim hôm nay
  const wallet = stmts.getWallet.get(gId, uId);
  if (wallet && wallet.lastDailyDay === dayKey(nowMs)) {
    const dDone = ensureQuestMinProgress(gId, uId, 'd_daily', 1, nowMs);
    if (dDone) completedNow.push(dDone);
    for (const qId of ['w_daily', 'm_daily', 'y_daily']) {
      const q = gzw.quests.find((x) => x.id === qId);
      if (!q) continue;
      const pk = periodKey(q.period, nowMs);
      const row = stmts.getQuestRow.get(gId, uId, q.id, pk);
      if (!row || row.progress === 0) {
        const res = ensureQuestMinProgress(gId, uId, q.id, 1, nowMs);
        if (res) completedNow.push(res);
      }
    }
  }

  // 3. Reconcile meta-quests (`quest_done`) từ số quest đã hoàn thành thực tế
  const mStart = periodStartMs('monthly', nowMs);
  const yStart = periodStartMs('yearly', nowMs);
  const mDoneCount = db.prepare("SELECT COUNT(*) AS c FROM quest_progress WHERE guildId = ? AND userId = ? AND completed = 1 AND questId NOT IN ('m_complete','y_complete','lt_first','lt_50') AND (completedAt >= ? OR periodKey = ?)").get(gId, uId, mStart, monthKey(nowMs)).c;
  const yDoneCount = db.prepare("SELECT COUNT(*) AS c FROM quest_progress WHERE guildId = ? AND userId = ? AND completed = 1 AND questId NOT IN ('m_complete','y_complete','lt_first','lt_50') AND (completedAt >= ? OR periodKey = ?)").get(gId, uId, yStart, yearKey(nowMs)).c;
  const ltDoneCount = db.prepare("SELECT COUNT(*) AS c FROM quest_progress WHERE guildId = ? AND userId = ? AND completed = 1 AND questId NOT IN ('m_complete','y_complete','lt_first','lt_50')").get(gId, uId).c;

  for (const [qId, cnt] of [['m_complete', mDoneCount], ['y_complete', yDoneCount], ['lt_first', ltDoneCount], ['lt_50', ltDoneCount]]) {
    if (cnt > 0) {
      const doneQ = ensureQuestMinProgress(gId, uId, qId, cnt, nowMs);
      if (doneQ) completedNow.push(doneQ);
    }
  }

  // 4. Đồng bộ quest_user_stats nếu thiếu so với quest_progress
  const totalRows = db.prepare('SELECT questId, periodKey FROM quest_progress WHERE guildId = ? AND userId = ? AND completed = 1').all(gId, uId);
  if (totalRows.length > 0) {
    const questMap = new Map(gzw.quests.map((q) => [q.id, q]));
    let expectedCoins = 0;
    for (const r of totalRows) {
      const q = questMap.get(r.questId);
      if (q) {
        expectedCoins += q.reward;
        // Bảo đảm đã trả coin idempotent cho các quest đã hoàn thành trước khi restart
        addCoins(gId, uId, q.reward, 'quest', q.id, `quest:${gId}:${uId}:${q.id}:${r.periodKey}`);
      }
    }
    const stats = stmts.getQuestStats.get(gId, uId);
    if (!stats) {
      db.prepare(`
        INSERT INTO quest_user_stats (guildId, userId, totalCompleted, totalCoins, dailyStreak, lastCompleteDay, updatedAt)
        VALUES (?, ?, ?, ?, 1, ?, ?)
      `).run(gId, uId, totalRows.length, expectedCoins, dayKey(nowMs), nowMs);
    } else if (stats.totalCompleted < totalRows.length || stats.totalCoins < expectedCoins) {
      db.prepare(`
        UPDATE quest_user_stats
        SET totalCompleted = MAX(totalCompleted, ?), totalCoins = MAX(totalCoins, ?), updatedAt = ?
        WHERE guildId = ? AND userId = ?
      `).run(totalRows.length, expectedCoins, nowMs, gId, uId);
    }
  }

  return { syncedCount: completedNow.length, completedNow };
});

/**
 * Chạy lúc khởi động bot: tự động hồi phục toàn bộ quest đang dở trong kỳ hiện tại & trả thưởng bị sót (nếu crash giữa chừng).
 */
function recoverQuestsOnBoot(nowMs = Date.now()) {
  const { dayStr } = localDatePrefixes(nowMs);
  const curKeys = [dayKey(nowMs), weekKey(nowMs), monthKey(nowMs), yearKey(nowMs), 0];
  const pairs = new Map();

  for (const r of db.prepare(`
    SELECT DISTINCT guildId, userId FROM quest_progress
    WHERE periodKey IN (${curKeys.map(() => '?').join(',')})
  `).all(...curKeys)) {
    pairs.set(`${r.guildId}:${r.userId}`, r);
  }
  for (const r of db.prepare("SELECT DISTINCT guildId, userId FROM voice_activity_periods WHERE periodType = 'day' AND periodKey = ?").all(dayStr)) {
    pairs.set(`${r.guildId}:${r.userId}`, r);
  }
  for (const r of db.prepare('SELECT DISTINCT guildId, userId FROM voice_sessions').all()) {
    pairs.set(`${r.guildId}:${r.userId}`, r);
  }

  let recoveredQuests = 0;
  for (const { guildId, userId } of pairs.values()) {
    const res = syncUserQuestsFromActivity(guildId, userId, nowMs);
    recoveredQuests += res.syncedCount;
  }
  return { usersChecked: pairs.size, recoveredQuests };
}

function hasEverCompletedQuest(guildId, userId) {
  return !!db
    .prepare('SELECT 1 FROM quest_progress WHERE guildId = ? AND userId = ? AND completed = 1 LIMIT 1')
    .get(guildId, userId);
}

/* ============ Upgrade Center ============ */
const playerLevel = (guildId, userId) =>
  db.prepare('SELECT level FROM levels WHERE guildId = ? AND userId = ?').get(guildId, userId)?.level ?? 0;
const findUpgrade = (id) => gzw.upgrades.find((u) => u.id === id);

function getUpgradeLevel(guildId, userId, upgradeId) {
  return db.prepare('SELECT level FROM upgrades WHERE guildId = ? AND userId = ? AND upgradeId = ?')
    .get(guildId, userId, upgradeId)?.level ?? 0;
}
/** Giá trị hiệu lực của một nâng cấp (base + perLevel × cấp). */
function upgradeValue(guildId, userId, upgradeId) {
  const def = findUpgrade(upgradeId);
  return def ? def.base + def.perLevel * getUpgradeLevel(guildId, userId, upgradeId) : 0;
}
function getUpgradeStatus(guildId, userId) {
  const plv = playerLevel(guildId, userId);
  return gzw.upgrades.map((def) => {
    const level = getUpgradeLevel(guildId, userId, def.id);
    const max = def.costs.length;
    return {
      def, level, max, maxed: level >= max, playerLevel: plv,
      nextCost: level < max ? def.costs[level] : null,
      nextMinLevel: level < max ? def.minPlayerLevel[level] : null,
      current: def.base + def.perLevel * level,
      next: level < max ? def.base + def.perLevel * (level + 1) : null
    };
  });
}
const buyUpgrade = db.transaction((guildId, userId, upgradeId) => {
  const def = findUpgrade(upgradeId);
  if (!def) return { ok: false, reason: 'notfound' };
  const level = getUpgradeLevel(guildId, userId, upgradeId);
  if (level >= def.costs.length) return { ok: false, reason: 'maxed', def };
  const needLv = def.minPlayerLevel[level];
  if (playerLevel(guildId, userId) < needLv) return { ok: false, reason: 'level', def, needLv };

  const spent = spendCoins(guildId, userId, def.costs[level], 'upgrade', `${upgradeId}→${level + 1}`);
  if (!spent.ok) return { ok: false, reason: 'funds', def, cost: def.costs[level], balance: spent.balance };

  db.prepare(`INSERT INTO upgrades (guildId, userId, upgradeId, level, updatedAt) VALUES (?, ?, ?, ?, ?)
              ON CONFLICT(guildId, userId, upgradeId) DO UPDATE SET level = excluded.level, updatedAt = excluded.updatedAt`)
    .run(guildId, userId, upgradeId, level + 1, Date.now());
  return { ok: true, def, level: level + 1, balance: spent.balance };
});

/* ============ Daily ============ */
const claimDaily = db.transaction((guildId, userId) => {
  const wallet = ensureWallet(guildId, userId);
  const today = dayKey();
  if (wallet.lastDailyDay === today) return { ok: false };

  const streak = wallet.lastDailyDay === today - 1 ? wallet.streak + 1 : 1;
  const bonusDays = Math.min(streak, gzw.daily.streakCapDays) - 1;
  const reward = gzw.daily.base + bonusDays * gzw.daily.streakBonusPerDay + upgradeValue(guildId, userId, 'daily_bonus');

  db.prepare('UPDATE wallets SET streak = ?, lastDailyDay = ? WHERE guildId = ? AND userId = ?')
    .run(streak, today, guildId, userId);
  const { balance } = addCoins(guildId, userId, reward, 'daily', `streak ${streak}`);
  const completedQuests = progressQuests(guildId, userId, 'daily', 1);
  return { ok: true, reward, streak, balance, completedQuests };
});

/* ============ Mini-game /hunt (không cược) ============ */
function earnedFromSourceToday(guildId, userId, source) {
  const start = dayStartMs(dayKey());
  const row = db
    .prepare('SELECT COALESCE(SUM(amount), 0) AS total FROM coin_ledger WHERE guildId = ? AND userId = ? AND source = ? AND amount > 0 AND createdAt >= ? AND createdAt < ?')
    .get(guildId, userId, source, start, start + DAY_MS);
  return row.total;
}

/** Xem trạng thái trước khi hiện nút chơi (không thay đổi dữ liệu). */
function playStatus(guildId, userId) {
  const wallet = ensureWallet(guildId, userId);
  const waitMs = wallet.lastPlayAt + gzw.play.cooldownSeconds * 1000 - Date.now();
  const remainingCap = gzw.play.dailyCap + upgradeValue(guildId, userId, 'game_cap') - earnedFromSourceToday(guildId, userId, 'play');
  if (waitMs > 0) return { ok: false, reason: 'cooldown', waitSeconds: Math.ceil(waitMs / 1000) };
  if (remainingCap <= 0) return { ok: false, reason: 'cap' };
  return { ok: true, remainingCap };
}

/** Thực hiện lượt chơi: kiểm tra lại cooldown/trần trong cùng transaction nên không thể lách bằng nhiều nút. */
const doPlay = db.transaction((guildId, userId) => {
  const status = playStatus(guildId, userId);
  if (!status.ok) return status;

  const [min, max] = gzw.play.rewardRange;
  let reward = Math.floor(Math.random() * (max - min + 1)) + min;
  const doubled = Math.random() < gzw.play.doubleChance;
  if (doubled) reward *= 2;
  reward = Math.min(reward, status.remainingCap);

  db.prepare('UPDATE wallets SET lastPlayAt = ? WHERE guildId = ? AND userId = ?').run(Date.now(), guildId, userId);
  const { balance } = addCoins(guildId, userId, reward, 'play', doubled ? 'x2' : null);
  const completedQuests = progressQuests(guildId, userId, 'play', 1);
  return { ok: true, reward, doubled, balance, completedQuests };
});

/* ============ Shop / Kho đồ ============ */
// Gồm cả vật phẩm độc quyền Booster (không nằm trong shop nên không mua/tặng được)
const findItem = (itemId) => gzw.shop.find((i) => i.id === itemId) || gzw.booster.perkItems.find((i) => i.id === itemId);

function getInventory(guildId, userId) {
  return db.prepare('SELECT itemId, acquiredAt FROM inventory WHERE guildId = ? AND userId = ? ORDER BY acquiredAt').all(guildId, userId)
    .map((r) => ({ ...r, item: findItem(r.itemId) }))
    .filter((r) => r.item);
}
const owns = (guildId, userId, itemId) =>
  !!db.prepare('SELECT 1 FROM inventory WHERE guildId = ? AND userId = ? AND itemId = ?').get(guildId, userId, itemId);

const buyItem = db.transaction((guildId, userId, itemId) => {
  const item = findItem(itemId);
  if (!item || item.boosterPerk) return { ok: false, reason: 'notfound' };
  if (owns(guildId, userId, itemId)) return { ok: false, reason: 'owned', item };

  const spent = spendCoins(guildId, userId, item.price, 'shop', itemId);
  if (!spent.ok) return { ok: false, reason: 'funds', item, balance: spent.balance };

  db.prepare('INSERT INTO inventory (guildId, userId, itemId, acquiredAt) VALUES (?, ?, ?, ?)')
    .run(guildId, userId, itemId, Date.now());
  return { ok: true, item, balance: spent.balance };
});

function equip(guildId, userId, itemId) {
  const item = findItem(itemId);
  if (!item || !['title', 'frame'].includes(item.type)) return { ok: false, reason: 'notequippable' };
  if (!owns(guildId, userId, itemId)) return { ok: false, reason: 'notowned' };
  ensureWallet(guildId, userId);
  const col = item.type === 'title' ? 'equippedTitle' : 'equippedFrame';
  db.prepare(`UPDATE wallets SET ${col} = ? WHERE guildId = ? AND userId = ?`).run(itemId, guildId, userId);
  return { ok: true, item };
}
function unequip(guildId, userId, slot) {
  const col = slot === 'title' ? 'equippedTitle' : 'equippedFrame';
  ensureWallet(guildId, userId);
  db.prepare(`UPDATE wallets SET ${col} = NULL WHERE guildId = ? AND userId = ?`).run(guildId, userId);
}

/* ============ Thành tích ============ */
/** Ghi thành tích vĩnh viễn. Trả true nếu là lần đầu (và trả thưởng coin một lần). */
const grantAchievement = db.transaction((guildId, userId, achievementId, grantedBy = null) => {
  const def = gzw.achievements.find((a) => a.id === achievementId);
  if (!def) return false;
  const res = db
    .prepare('INSERT OR IGNORE INTO achievements (guildId, userId, achievementId, earnedAt, grantedBy) VALUES (?, ?, ?, ?, ?)')
    .run(guildId, userId, achievementId, Date.now(), grantedBy);
  if (res.changes === 0) return false;
  if (def.reward > 0) addCoins(guildId, userId, def.reward, 'achievement', achievementId);
  return true;
});
function listAchievements(guildId, userId) {
  return db.prepare('SELECT achievementId, earnedAt FROM achievements WHERE guildId = ? AND userId = ? ORDER BY earnedAt').all(guildId, userId)
    .map((r) => ({ ...r, def: gzw.achievements.find((a) => a.id === r.achievementId) }))
    .filter((r) => r.def);
}

/* ============ Thống kê phục vụ thành tích tự động ============ */
const countPredictionsCorrect = (guildId, userId) =>
  db.prepare("SELECT COUNT(*) AS n FROM spectator_actions WHERE guildId = ? AND userId = ? AND kind = 'predict' AND correct = 1").get(guildId, userId).n;
const countSupportActions = (guildId, userId) =>
  db.prepare("SELECT COUNT(*) AS n FROM spectator_actions WHERE guildId = ? AND userId = ? AND kind = 'cheer'").get(guildId, userId).n
  + db.prepare('SELECT COUNT(*) AS n FROM transfers WHERE guildId = ? AND fromId = ?').get(guildId, userId).n;
const countFinishedDuels = (guildId, userId) =>
  db.prepare("SELECT COUNT(*) AS n FROM game_matches WHERE guildId = ? AND status = 'finished' AND game = 'duel' AND (p1 = ? OR p2 = ?)").get(guildId, userId, userId).n;

module.exports = {
  dayKey, weekKey, monthKey, yearKey, periodKey, periodStartMs, periodResetAt,
  getWallet, addCoins, spendCoins, getLedger, topBalances,
  progressQuests, ensureQuestMinProgress, getQuestStatus, getQuestStats, getQuestLeaderboard,
  syncVoiceQuests, syncUserQuestsFromActivity, recoverQuestsOnBoot, hasEverCompletedQuest,
  claimDaily, playStatus, doPlay,
  findItem, getInventory, owns, buyItem, equip, unequip,
  grantAchievement, listAchievements,
  playerLevel, findUpgrade, getUpgradeLevel, upgradeValue, getUpgradeStatus, buyUpgrade,
  earnedFromSourceToday, dayStartMs,
  countPredictionsCorrect, countSupportActions, countFinishedDuels
};
