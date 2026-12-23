'use strict';

const crypto = require('crypto');

/**
 * Hệ thống Sự Kiện Giáng Sinh GZW (/christmas) — Bản quyền: HQMT • GZW Team.
 * Thiết kế độc lập 100% (dễ dàng gỡ bỏ sau mùa lễ): Lịch Mùa Vọng 25 ngày, Bảng Cố Định,
 * Cây Thông Cộng Đồng (SVG->PNG), Thiệp Giáng Sinh PNG, Ném Tuyết PvP, Secret Santa & Gacha Tất Quà.
 */

let Resvg = null;
try {
  ({ Resvg } = require('@resvg/resvg-js'));
} catch {
  Resvg = null;
}

const db = require('../database/db');
const eco = require('../database/economy');

const FONT = 'Segoe UI, DejaVu Sans, Liberation Sans, Arial, sans-serif';
const STOCKING_COST = 25; // 25 Kẹo Gậy / lượt mở Tất Quà
const SNOWBALL_COOLDOWN_MS = 45_000;
const CHALLENGE_COOLDOWN_MS = 60_000;

db.exec(`
  CREATE TABLE IF NOT EXISTS christmas_profiles (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    candyCanes INTEGER NOT NULL DEFAULT 30,
    ornamentsContributed INTEGER NOT NULL DEFAULT 0,
    snowballHits INTEGER NOT NULL DEFAULT 0,
    snowballDodges INTEGER NOT NULL DEFAULT 0,
    challengesSolved INTEGER NOT NULL DEFAULT 0,
    giftsSent INTEGER NOT NULL DEFAULT 0,
    collectionJson TEXT NOT NULL DEFAULT '{}',
    lastSnowballAt INTEGER NOT NULL DEFAULT 0,
    lastChallengeAt INTEGER NOT NULL DEFAULT 0,
    updatedAt INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guildId, userId)
  );

  CREATE TABLE IF NOT EXISTS christmas_advent (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    year INTEGER NOT NULL,
    dayNum INTEGER NOT NULL,
    claimedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId, year, dayNum)
  );

  CREATE TABLE IF NOT EXISTS christmas_trees (
    guildId TEXT PRIMARY KEY,
    level INTEGER NOT NULL DEFAULT 1,
    points INTEGER NOT NULL DEFAULT 0,
    baubles INTEGER NOT NULL DEFAULT 0,
    bells INTEGER NOT NULL DEFAULT 0,
    lights INTEGER NOT NULL DEFAULT 0,
    stars INTEGER NOT NULL DEFAULT 0,
    updatedAt INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS christmas_secret_santa (
    guildId TEXT NOT NULL,
    year INTEGER NOT NULL,
    userId TEXT NOT NULL,
    wishlist TEXT NOT NULL DEFAULT '',
    assignedTo TEXT NOT NULL DEFAULT '',
    joinedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, year, userId)
  );

  CREATE TABLE IF NOT EXISTS christmas_panels (
    guildId TEXT PRIMARY KEY,
    channelId TEXT NOT NULL,
    messageId TEXT NOT NULL,
    updatedAt INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS christmas_bosses (
    guildId TEXT PRIMARY KEY,
    tier INTEGER NOT NULL DEFAULT 1,
    hp INTEGER NOT NULL DEFAULT 350,
    maxHp INTEGER NOT NULL DEFAULT 350,
    buffActive INTEGER NOT NULL DEFAULT 0,
    damageMapJson TEXT NOT NULL DEFAULT '{}',
    defeats INTEGER NOT NULL DEFAULT 0,
    updatedAt INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS christmas_wishes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    wishText TEXT NOT NULL,
    blessCount INTEGER NOT NULL DEFAULT 0,
    createdAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS christmas_wish_blessings (
    wishId INTEGER NOT NULL,
    userId TEXT NOT NULL,
    blessedAt INTEGER NOT NULL,
    PRIMARY KEY (wishId, userId)
  );

  CREATE TABLE IF NOT EXISTS christmas_noel_claims (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    eventKey TEXT NOT NULL,
    year INTEGER NOT NULL,
    claimedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId, eventKey, year)
  );

  CREATE TABLE IF NOT EXISTS christmas_noel_announced (
    guildId TEXT NOT NULL,
    eventKey TEXT NOT NULL,
    year INTEGER NOT NULL,
    announcedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, eventKey, year)
  );
`);

const BOSS_COOLDOWN_MS = 8_000;
const bossAttackCooldowns = new Map();

const XMAS_BOSSES = [
  { tier: 1, name: 'Người Tuyết Khổng Lồ', emoji: '☃️', maxHp: 350, baseCandy: 30, baseCoins: 180 },
  { tier: 2, name: 'Grinch Đánh Cắp Quà', emoji: '👹', maxHp: 600, baseCandy: 55, baseCoins: 350 },
  { tier: 3, name: 'Vua Băng Tuyết Cổ Đại', emoji: '🧊', maxHp: 1000, baseCandy: 90, baseCoins: 600 }
];

const REINDEERS = [
  { id: 'rudolph', name: 'Rudolph Mũi Đỏ', emoji: '🔴' },
  { id: 'dasher', name: 'Dasher Tia Chớp', emoji: '⚡' },
  { id: 'frosty', name: 'Frosty Bão Tuyết', emoji: '❄️' },
  { id: 'comet', name: 'Comet Sao Chổi', emoji: '🌟' }
];

function triggerXmasBackup() {
  try {
    require('../monitor/backup').triggerBackupSoon('christmas');
  } catch { /* bỏ qua khi chạy test độc lập */ }
}

const ORNAMENT_TYPES = {
  bauble: { id: 'bauble', name: 'Quả Châu Đỏ', emoji: '🔴', cost: 10, pts: 15, col: 'baubles' },
  bell: { id: 'bell', name: 'Chuông Vàng', emoji: '🔔', cost: 18, pts: 30, col: 'bells' },
  light: { id: 'light', name: 'Dây Đèn Tuyết', emoji: '✨', cost: 25, pts: 45, col: 'lights' },
  star: { id: 'star', name: 'Ngôi Sao Bắc Cực', emoji: '🌟', cost: 50, pts: 100, col: 'stars' }
};

const STOCKING_POOL = [
  { id: 'gingerbread', name: 'Bánh Quy Gừng', emoji: '🍪', rarity: 'Common', weight: 40, coins: 40 },
  { id: 'hot_cocoa', name: 'Ca Cao Nóng Kẹo Dẻo', emoji: '☕', rarity: 'Common', weight: 30, coins: 55 },
  { id: 'snow_globe', name: 'Quả Cầu Tuyết Pha Lê', emoji: '🔮', rarity: 'Rare', weight: 16, coins: 120 },
  { id: 'golden_bell', name: 'Chuông Thánh Ca Cổ', emoji: '🔔', rarity: 'Epic', weight: 9, coins: 240 },
  { id: 'rudolph', name: 'Tuần Lộc Mũi Đỏ Rudolph', emoji: '🦌', rarity: 'Legendary', weight: 4, coins: 500 },
  { id: 'starlight_sleigh', name: 'Xe Trượt Tuyết Ánh Sao', emoji: '🛷', rarity: 'Mythic', weight: 1, coins: 1200 }
];

const CHRISTMAS_CHALLENGES = [
  {
    q: '🦌 Trong bài hát nổi tiếng, chú tuần lộc dẫn đầu đoàn xe của Ông Già Noel có chiếc mũi màu đỏ tên là gì?',
    opts: ['Rudolph', 'Dasher', 'Comet', 'Blitzen'],
    ans: 0,
    candy: 18,
    coins: 65
  },
  {
    q: '💻 [GZW Logic] Nếu Santa phát quà cho 8 ngôi nhà, nhà đầu 1 món, mỗi nhà sau gấp đôi nhà trước. Tổng số quà đã phát là bao nhiêu?',
    opts: ['255 món', '256 món', '128 món', '511 món'],
    ans: 0,
    candy: 25,
    coins: 90
  },
  {
    q: '🎄 Truyền thống trang trí Cây Thông Giáng Sinh hiện đại có nguồn gốc phổ biến đầu tiên từ quốc gia nào?',
    opts: ['Đức', 'Pháp', 'Ý', 'Canada'],
    ans: 0,
    candy: 18,
    coins: 65
  },
  {
    q: '💻 [GZW Logic] Cỗ xe có mảng tuần lộc ["Dasher","Dancer","Prancer","Vixen"]. Biểu thức `reindeer.slice(1, 3)` trả về những ai?',
    opts: ['Dancer & Prancer', 'Dasher & Dancer', 'Prancer & Vixen', 'Dancer, Prancer & Vixen'],
    ans: 0,
    candy: 24,
    coins: 85
  },
  {
    q: '❄️ Mỗi bông tuyết tự nhiên thường có cấu trúc đối xứng mấy cạnh?',
    opts: ['6 cạnh (Lục giác)', '8 cạnh (Bát giác)', '5 cạnh (Ngũ giác)', '4 cạnh (Tứ giác)'],
    ans: 0,
    candy: 16,
    coins: 60
  },
  {
    q: '🎁 Theo truyền thuyết phương Tây, Ông Già Noel thường bỏ quà vào vật dụng gì được treo bên lò sưởi?',
    opts: ['Chiếc tất dài (Stocking)', 'Chiếc mũ len', 'Chiếc ủng da', 'Chiếc giỏ mây'],
    ans: 0,
    candy: 15,
    coins: 55
  },
  {
    q: '💻 [GZW Cipher] Giải mã chuỗi dịch chuyển +1 ký tự sau: `"IP!IP!IP!"` (lùi mỗi chữ cái về 1 bậc trong bảng chữ cái):',
    opts: ['HO!HO!HO!', 'HA!HA!HA!', 'HI!HI!HI!', 'NO!EL!NO!'],
    ans: 0,
    candy: 26,
    coins: 95
  },
  {
    q: '🌟 Loài cây nào thường được treo trên khung cửa dịp Giáng Sinh với phong tục đứng dưới nó sẽ trao nhau nụ hôn may mắn?',
    opts: ['Tầm gửi (Mistletoe)', 'Thông tuyết', 'Quế hương', 'Phong đỏ'],
    ans: 0,
    candy: 20,
    coins: 75
  }
];

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function vnDateParts(ts = Date.now()) {
  const vn = new Date(ts + 7 * 3600_000);
  return {
    year: vn.getUTCFullYear(),
    month: vn.getUTCMonth() + 1, // 1..12
    day: vn.getUTCDate()
  };
}

function getCountdown(now = Date.now()) {
  const { year, month, day } = vnDateParts(now);
  let targetYear = year;
  if (month === 12 && day > 25) targetYear = year + 1;
  // 25/12 00:00 UTC+7 = 24/12 17:00 UTC
  const xmasEveUtc = Date.UTC(targetYear, 11, 23, 17, 0, 0);
  const xmasDayUtc = Date.UTC(targetYear, 11, 24, 17, 0, 0);
  const isChristmas = month === 12 && (day === 24 || day === 25);
  return {
    targetYear,
    isChristmas,
    eveSec: Math.floor(xmasEveUtc / 1000),
    daySec: Math.floor(xmasDayUtc / 1000),
    diffMs: Math.max(0, xmasDayUtc - now)
  };
}

function ensureProfile(guildId, userId) {
  db.prepare('INSERT OR IGNORE INTO christmas_profiles (guildId, userId, updatedAt) VALUES (?, ?, ?)').run(guildId, userId, Date.now());
  return db.prepare('SELECT * FROM christmas_profiles WHERE guildId = ? AND userId = ?').get(guildId, userId);
}

function ensureTree(guildId) {
  db.prepare('INSERT OR IGNORE INTO christmas_trees (guildId, updatedAt) VALUES (?, ?)').run(guildId, Date.now());
  return db.prepare('SELECT * FROM christmas_trees WHERE guildId = ?').get(guildId);
}

function treeNeedForLevel(lv) {
  return lv * 150;
}

/* ==================== Advent Calendar (25 Days) ==================== */
function adventRewardForDay(targetDay) {
  const isGrand = targetDay === 24 || targetDay === 25;
  const isMilestone = targetDay % 5 === 0;
  return {
    candy: isGrand ? 100 : isMilestone ? 45 : 22,
    coins: isGrand ? 500 : isMilestone ? 180 : 80
  };
}

function getAdventState(guildId, userId, now = Date.now()) {
  const { year, month, day } = vnDateParts(now);
  const claimedRows = db.prepare('SELECT dayNum FROM christmas_advent WHERE guildId = ? AND userId = ? AND year = ?')
    .all(guildId, userId, year);
  const claimedSet = new Set(claimedRows.map((r) => r.dayNum));
  // Cho phép mở ô từ 01/12 tới ngày hiện tại trong tháng 12 (1..25); ngoài tháng 12 mở thử Ô Ngày 1 để test quanh năm!
  const unlockedMaxDay = month === 12 ? Math.min(25, day) : 1;
  const missingDays = [];
  for (let d = 1; d <= unlockedMaxDay; d++) {
    if (!claimedSet.has(d)) missingDays.push(d);
  }
  return { year, month, day, unlockedMaxDay, claimedSet, missingDays };
}

function claimAdventDay(guildId, userId, requestedDay = null, now = Date.now()) {
  ensureProfile(guildId, userId);
  const st = getAdventState(guildId, userId, now);
  const targetDay = requestedDay || st.unlockedMaxDay;
  if (targetDay < 1 || targetDay > 25) return { ok: false, error: 'INVALID_DAY' };
  if (targetDay > st.unlockedMaxDay) {
    return { ok: false, error: 'LOCKED', targetDay, unlockedMaxDay: st.unlockedMaxDay };
  }
  if (st.claimedSet.has(targetDay)) {
    return { ok: false, error: 'ALREADY_CLAIMED', targetDay };
  }

  const { candy, coins } = adventRewardForDay(targetDay);

  db.prepare('INSERT INTO christmas_advent (guildId, userId, year, dayNum, claimedAt) VALUES (?, ?, ?, ?, ?)')
    .run(guildId, userId, st.year, targetDay, now);
  db.prepare('UPDATE christmas_profiles SET candyCanes = candyCanes + ?, updatedAt = ? WHERE guildId = ? AND userId = ?')
    .run(candy, now, guildId, userId);
  eco.addCoins(guildId, userId, coins, 'christmas', `Quà Lịch Mùa Vọng Ngày ${targetDay}`);
  triggerXmasBackup();

  const updated = getAdventState(guildId, userId, now);
  return { ok: true, dayNum: targetDay, candy, coins, claimedCount: updated.claimedSet.size };
}

function claimAllAdventDays(guildId, userId, now = Date.now()) {
  ensureProfile(guildId, userId);
  const st = getAdventState(guildId, userId, now);
  const toClaim = st.missingDays;
  if (!toClaim.length) {
    return { ok: false, error: 'NOTHING_TO_CLAIM', unlockedMaxDay: st.unlockedMaxDay };
  }

  let totalCandy = 0;
  let totalCoins = 0;
  const ins = db.prepare('INSERT INTO christmas_advent (guildId, userId, year, dayNum, claimedAt) VALUES (?, ?, ?, ?, ?)');
  const tx = db.transaction(() => {
    for (const d of toClaim) {
      const rw = adventRewardForDay(d);
      totalCandy += rw.candy;
      totalCoins += rw.coins;
      ins.run(guildId, userId, st.year, d, now);
    }
    db.prepare('UPDATE christmas_profiles SET candyCanes = candyCanes + ?, updatedAt = ? WHERE guildId = ? AND userId = ?')
      .run(totalCandy, now, guildId, userId);
  });
  tx();

  eco.addCoins(
    guildId,
    userId,
    totalCoins,
    'christmas',
    `Điểm danh bù Lịch Mùa Vọng (${toClaim.length} ngày: 01/12-${String(st.unlockedMaxDay).padStart(2, '0')}/12)`
  );
  triggerXmasBackup();

  const updated = getAdventState(guildId, userId, now);
  return {
    ok: true,
    claimedDays: toClaim,
    totalCandy,
    totalCoins,
    unlockedMaxDay: st.unlockedMaxDay,
    claimedCount: updated.claimedSet.size
  };
}

/* ==================== Community Tree ==================== */
function decorateTree(guildId, userId, ornamentId) {
  const orn = ORNAMENT_TYPES[ornamentId];
  if (!orn) return { ok: false, error: 'INVALID_ORNAMENT' };
  const prof = ensureProfile(guildId, userId);
  if (prof.candyCanes < orn.cost) {
    return { ok: false, error: 'NOT_ENOUGH_CANDY', need: orn.cost, current: prof.candyCanes };
  }
  const tree = ensureTree(guildId);
  let nextPts = tree.points + orn.pts;
  let nextLv = tree.level;
  let leveledUp = false;
  while (nextPts >= treeNeedForLevel(nextLv)) {
    nextPts -= treeNeedForLevel(nextLv);
    nextLv += 1;
    leveledUp = true;
  }

  const now = Date.now();
  db.prepare('UPDATE christmas_profiles SET candyCanes = candyCanes - ?, ornamentsContributed = ornamentsContributed + 1, updatedAt = ? WHERE guildId = ? AND userId = ?')
    .run(orn.cost, now, guildId, userId);
  db.prepare(`UPDATE christmas_trees SET level = ?, points = ?, ${orn.col} = ${orn.col} + 1, updatedAt = ? WHERE guildId = ?`)
    .run(nextLv, nextPts, now, guildId);

  const bonusCoins = leveledUp ? 120 : 25;
  eco.addCoins(guildId, userId, bonusCoins, 'christmas', `Trang trí Cây Thông (${orn.name})`);

  return {
    ok: true,
    ornament: orn,
    leveledUp,
    bonusCoins,
    tree: ensureTree(guildId),
    profile: ensureProfile(guildId, userId)
  };
}

/* ==================== Snowball Fight PvP ==================== */
function throwSnowball(guildId, fromId, toId) {
  if (fromId === toId) return { ok: false, error: 'SELF' };
  const prof = ensureProfile(guildId, fromId);
  ensureProfile(guildId, toId);
  const now = Date.now();
  if (now - prof.lastSnowballAt < SNOWBALL_COOLDOWN_MS) {
    return { ok: false, error: 'COOLDOWN', waitSec: Math.ceil((SNOWBALL_COOLDOWN_MS - (now - prof.lastSnowballAt)) / 1000) };
  }

  const hit = Math.random() < 0.68;
  const candyReward = hit ? (8 + Math.floor(Math.random() * 8)) : 3;
  if (hit) {
    db.prepare('UPDATE christmas_profiles SET candyCanes = candyCanes + ?, snowballHits = snowballHits + 1, lastSnowballAt = ?, updatedAt = ? WHERE guildId = ? AND userId = ?')
      .run(candyReward, now, now, guildId, fromId);
  } else {
    db.prepare('UPDATE christmas_profiles SET candyCanes = candyCanes + ?, lastSnowballAt = ?, updatedAt = ? WHERE guildId = ? AND userId = ?')
      .run(candyReward, now, now, guildId, fromId);
    db.prepare('UPDATE christmas_profiles SET snowballDodges = snowballDodges + 1, candyCanes = candyCanes + 4, updatedAt = ? WHERE guildId = ? AND userId = ?')
      .run(now, guildId, toId);
  }
  return { ok: true, hit, candyReward };
}

/* ==================== Stocking Gacha ==================== */
function openStocking(guildId, userId) {
  const prof = ensureProfile(guildId, userId);
  if (prof.candyCanes < STOCKING_COST) {
    return { ok: false, error: 'NOT_ENOUGH_CANDY', need: STOCKING_COST, current: prof.candyCanes };
  }
  const totalW = STOCKING_POOL.reduce((s, i) => s + i.weight, 0);
  let r = Math.random() * totalW;
  let picked = STOCKING_POOL[0];
  for (const item of STOCKING_POOL) {
    r -= item.weight;
    if (r <= 0) { picked = item; break; }
  }

  const col = JSON.parse(prof.collectionJson || '{}');
  col[picked.id] = (col[picked.id] || 0) + 1;
  db.prepare('UPDATE christmas_profiles SET candyCanes = candyCanes - ?, collectionJson = ?, updatedAt = ? WHERE guildId = ? AND userId = ?')
    .run(STOCKING_COST, JSON.stringify(col), Date.now(), guildId, userId);
  eco.addCoins(guildId, userId, picked.coins, 'christmas', `Mở Tất Quà: ${picked.name}`);

  return { ok: true, item: picked, countOwned: col[picked.id], remainingCandy: prof.candyCanes - STOCKING_COST };
}

/* ==================== Trivia / Logic Challenge ==================== */
function pickChallenge(guildId, userId) {
  const prof = ensureProfile(guildId, userId);
  const now = Date.now();
  if (now - prof.lastChallengeAt < CHALLENGE_COOLDOWN_MS) {
    return { ok: false, error: 'COOLDOWN', waitSec: Math.ceil((CHALLENGE_COOLDOWN_MS - (now - prof.lastChallengeAt)) / 1000) };
  }
  db.prepare('UPDATE christmas_profiles SET lastChallengeAt = ? WHERE guildId = ? AND userId = ?').run(now, guildId, userId);
  const idx = Math.floor(Math.random() * CHRISTMAS_CHALLENGES.length);
  const raw = CHRISTMAS_CHALLENGES[idx];
  const indexed = raw.opts.map((text, i) => ({ text, correct: i === raw.ans }));
  for (let i = indexed.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [indexed[i], indexed[j]] = [indexed[j], indexed[i]];
  }
  return {
    ok: true,
    question: raw.q,
    options: indexed,
    correctIndex: indexed.findIndex((o) => o.correct),
    candy: raw.candy,
    coins: raw.coins
  };
}

function rewardChallengeWin(guildId, userId, candy, coins) {
  ensureProfile(guildId, userId);
  db.prepare('UPDATE christmas_profiles SET candyCanes = candyCanes + ?, challengesSolved = challengesSolved + 1, updatedAt = ? WHERE guildId = ? AND userId = ?')
    .run(candy, Date.now(), guildId, userId);
  eco.addCoins(guildId, userId, coins, 'christmas', 'Giải đố Giáng Sinh');
}

/* ==================== Secret Santa ==================== */
function joinSecretSanta(guildId, userId, wishlist = '') {
  const { year } = vnDateParts();
  db.prepare(`
    INSERT INTO christmas_secret_santa (guildId, year, userId, wishlist, assignedTo, joinedAt)
    VALUES (?, ?, ?, ?, '', ?)
    ON CONFLICT(guildId, year, userId) DO UPDATE SET wishlist = excluded.wishlist
  `).run(guildId, year, userId, String(wishlist || '').trim().slice(0, 200), Date.now());
  const count = db.prepare('SELECT COUNT(*) AS c FROM christmas_secret_santa WHERE guildId = ? AND year = ?').get(guildId, year)?.c || 0;
  return { ok: true, year, count };
}

function drawSecretSantaPairs(guildId) {
  const { year } = vnDateParts();
  const rows = db.prepare('SELECT * FROM christmas_secret_santa WHERE guildId = ? AND year = ?').all(guildId, year);
  if (rows.length < 2) return { ok: false, error: 'TOO_FEW', count: rows.length };

  const shuffled = [...rows];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const pairs = [];
  const upd = db.prepare('UPDATE christmas_secret_santa SET assignedTo = ? WHERE guildId = ? AND year = ? AND userId = ?');
  const tx = db.transaction(() => {
    for (let i = 0; i < shuffled.length; i++) {
      const giver = shuffled[i];
      const receiver = shuffled[(i + 1) % shuffled.length];
      upd.run(receiver.userId, guildId, year, giver.userId);
      pairs.push({ giverId: giver.userId, receiverId: receiver.userId, receiverWish: receiver.wishlist });
    }
  });
  tx();
  return { ok: true, year, pairs };
}

/* ==================== Gift Card & Leaderboard ==================== */
function sendHolidayGift(guildId, fromId, toId, candyGift = 10) {
  if (fromId === toId) return { ok: false, error: 'SELF' };
  const qty = Math.max(0, Math.floor(Number(candyGift) || 0));
  const prof = ensureProfile(guildId, fromId);
  ensureProfile(guildId, toId);
  if (qty > 0 && prof.candyCanes < qty) {
    return { ok: false, error: 'NOT_ENOUGH_CANDY', need: qty, current: prof.candyCanes };
  }
  const now = Date.now();
  db.prepare('UPDATE christmas_profiles SET candyCanes = candyCanes - ?, giftsSent = giftsSent + 1, updatedAt = ? WHERE guildId = ? AND userId = ?')
    .run(qty, now, guildId, fromId);
  if (qty > 0) {
    db.prepare('UPDATE christmas_profiles SET candyCanes = candyCanes + ?, updatedAt = ? WHERE guildId = ? AND userId = ?')
      .run(qty, now, guildId, toId);
  }
  return { ok: true, qty };
}

function getChristmasLeaderboard(guildId, limit = 10) {
  return db.prepare(`
    SELECT *, (ornamentsContributed * 15 + snowballHits * 8 + challengesSolved * 12 + giftsSent * 10) AS spiritScore
    FROM christmas_profiles
    WHERE guildId = ?
    ORDER BY spiritScore DESC, candyCanes DESC
    LIMIT ?
  `).all(guildId, limit);
}

/* ==================== Fixed Advent & Countdown Channel Panel ==================== */
function getGuildAdventStats(guildId, now = Date.now()) {
  const { year, month, day } = vnDateParts(now);
  const unlockedMaxDay = month === 12 ? Math.min(25, day) : 1;
  const todayClaimers = db.prepare(
    'SELECT COUNT(*) AS c FROM christmas_advent WHERE guildId = ? AND year = ? AND dayNum = ?'
  ).get(guildId, year, unlockedMaxDay)?.c || 0;
  const totalClaims = db.prepare(
    'SELECT COUNT(*) AS c FROM christmas_advent WHERE guildId = ? AND year = ?'
  ).get(guildId, year)?.c || 0;
  const uniqueUsers = db.prepare(
    'SELECT COUNT(DISTINCT userId) AS c FROM christmas_advent WHERE guildId = ? AND year = ?'
  ).get(guildId, year)?.c || 0;
  return {
    year,
    month,
    day,
    unlockedMaxDay,
    todayReward: adventRewardForDay(unlockedMaxDay),
    todayClaimers,
    totalClaims,
    uniqueUsers
  };
}

function getPanel(guildId) {
  return db.prepare('SELECT * FROM christmas_panels WHERE guildId = ?').get(guildId) || null;
}

function savePanel(guildId, channelId, messageId) {
  db.prepare(`
    INSERT INTO christmas_panels (guildId, channelId, messageId, updatedAt)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(guildId) DO UPDATE SET
      channelId = excluded.channelId,
      messageId = excluded.messageId,
      updatedAt = excluded.updatedAt
  `).run(guildId, channelId, messageId, Date.now());
  triggerXmasBackup();
}

function removePanel(guildId) {
  const changed = db.prepare('DELETE FROM christmas_panels WHERE guildId = ?').run(guildId).changes > 0;
  if (changed) triggerXmasBackup();
  return changed;
}

function buildPublicMasterGrid(unlockedMaxDay) {
  const cells = [];
  for (let d = 1; d <= 25; d++) {
    const label = String(d).padStart(2, '0');
    if (d === unlockedMaxDay) cells.push(`🌟\`${label}\``);
    else if (d < unlockedMaxDay) cells.push(`🔓\`${label}\``);
    else cells.push(`🔒\`${label}\``);
  }
  const rows = [];
  for (let i = 0; i < 25; i += 5) {
    rows.push(cells.slice(i, i + 5).join('  '));
  }
  return rows.join('\n');
}

function buildFixedPanelPayload(client, guild, now = Date.now()) {
  const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
  const { GZW_COLORS, gzwDivider, gzwEmbed } = require('./theme');
  const gzw = require('../config/core');

  const guildId = guild?.id || '0';
  const guildName = guild?.name || 'GZW Kosmos';
  const cd = getCountdown(now);
  const stats = getGuildAdventStats(guildId, now);
  const tree = ensureTree(guildId);
  const treeNeed = treeNeedForLevel(tree.level);
  const maxLabel = `${String(stats.unlockedMaxDay).padStart(2, '0')}/12`;

  const countdownLines = cd.isChristmas
    ? ['🎅 **GIÁNG SINH ĐÃ TỚI! CHÚC CẢ SERVER MÙA LỄ AN LÀNH & ẤM ÁP!** 🎄']
    : [
        `🕯️ **Đêm Giáng Sinh (24/12):** <t:${cd.eveSec}:R> (<t:${cd.eveSec}:f>)`,
        `🎅 **Ngày Giáng Sinh (25/12):** <t:${cd.daySec}:R> (<t:${cd.daySec}:f>)`
      ];

  const embed = gzwEmbed(client, {
    color: GZW_COLORS.festive,
    section: `${guildName} • Lịch Mùa Vọng Cố Định`,
    title: `🎄 BẢNG ĐẾM NGƯỢC & LỊCH MÙA VỌNG ${stats.year}`,
    thumbnail: guild?.iconURL?.({ size: 256 }) || true,
    description: [
      '> ✨ **Điểm danh 1 chạm — Không cần gõ lệnh!** Chỉ cần ấn nút bên dưới để mở hộp quà hôm nay, nhận bù các ngày bị lỡ hoặc kiểm tra túi quà cá nhân (phản hồi hiển thị riêng tư, giữ kênh luôn sạch đẹp).',
      '',
      ...countdownLines,
      '',
      '🗓️ **LỊCH MÙA VỌNG 25 NGÀY THÁNG 12**',
      buildPublicMasterGrid(stats.unlockedMaxDay),
      '`🌟` Ô đang mở hôm nay · `🔓` Đã mở khoá (có thể nhận bù) · `🔒` Chưa tới ngày',
      '',
      gzwDivider('GZW WINTER FESTIVAL')
    ].join('\n'),
    fields: [
      {
        name: '🎁 Hộp Quà Hôm Nay',
        value: `**Ngày ${stats.unlockedMaxDay}/25**\n+${stats.todayReward.candy} 🍬 & +${stats.todayReward.coins} ${gzw.currency.emoji}`,
        inline: true
      },
      {
        name: '👥 Hoạt Động Server',
        value: `Hôm nay: **${stats.todayClaimers}** người\nTổng đã mở: **${stats.totalClaims}** ô`,
        inline: true
      },
      {
        name: '🎄 Cây Thông Chung',
        value: `**Cấp ${tree.level}** (\`${tree.points}/${treeNeed}\` PTS)\nTham gia: **${stats.uniqueUsers}** thành viên`,
        inline: true
      }
    ],
    footer: 'Bảng cố định tự động cập nhật sang ngày mới lúc 00:00 (Giờ VN)'
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('xmas:panel:today')
      .setLabel(`Điểm Danh Ngày ${stats.unlockedMaxDay}`)
      .setEmoji('🎁')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('xmas:panel:catchup')
      .setLabel(`Điểm Danh Bù (01/12 → ${maxLabel})`)
      .setEmoji('✨')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('xmas:panel:my')
      .setLabel('Lịch & Túi Quà Của Tôi')
      .setEmoji('🗓️')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('xmas:panel:gacha')
      .setLabel(`Rút Tất Quà (${STOCKING_COST}🍬)`)
      .setEmoji('🧦')
      .setStyle(ButtonStyle.Danger)
  );

  return {
    content: '✦ 🎄 **__LỊCH MÙA VỌNG & ĐẾM NGƯỢC GIÁNG SINH GZW__** 🎄 ✦',
    embeds: [embed],
    components: [row]
  };
}

async function refreshGuildPanel(client, guildId) {
  const row = getPanel(guildId);
  if (!row || !client) return false;
  const guild = client.guilds?.cache?.get(guildId) || await client.guilds?.fetch?.(guildId).catch(() => null);
  const ch = await client.channels?.fetch?.(row.channelId).catch(() => null);
  if (!ch || !ch.isTextBased?.()) return false;
  const msg = await ch.messages?.fetch?.(row.messageId).catch(() => null);
  if (!msg) {
    // Tin nhắn bảng cố định đã bị xoá thủ công khỏi kênh -> gỡ bản ghi cũ
    removePanel(guildId);
    return false;
  }
  await msg.edit(buildFixedPanelPayload(client, guild)).catch(() => {});
  return true;
}

async function refreshAllPanels(client) {
  if (!client) return 0;
  const rows = db.prepare('SELECT guildId FROM christmas_panels').all();
  let updated = 0;
  for (const r of rows) {
    const ok = await refreshGuildPanel(client, r.guildId).catch(() => false);
    if (ok) updated += 1;
  }
  return updated;
}

let panelTimer = null;
function startPanelScheduler(client) {
  if (panelTimer) return panelTimer;
  refreshAllPanels(client).catch(() => {});
  checkAndTriggerNoelEvents(client).catch(() => {});
  panelTimer = setInterval(() => {
    refreshAllPanels(client).catch(() => {});
    checkAndTriggerNoelEvents(client).catch(() => {});
  }, 5 * 60_000);
  if (typeof panelTimer.unref === 'function') panelTimer.unref();
  return panelTimer;
}

/* ==================== SVG -> PNG Renderers (Cây Thông & Thiệp Noel GZW) ==================== */
function renderTreePng(tree, guildName) {
  if (!Resvg) return null;
  const W = 760, H = 400;
  const need = treeNeedForLevel(tree.level);
  const pct = Math.min(100, Math.round((tree.points / Math.max(1, need)) * 100));
  const barW = Math.round((pct / 100) * 340);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs>
      <linearGradient id="xBg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#07131d" />
        <stop offset="55%" stop-color="#0f2537" />
        <stop offset="100%" stop-color="#1e1233" />
      </linearGradient>
    </defs>
    <rect width="${W}" height="${H}" rx="22" fill="url(#xBg)" />
    <rect x="16" y="16" width="${W - 32}" height="${H - 32}" rx="18" fill="#08111c" fill-opacity="0.6" stroke="#facc15" stroke-opacity="0.55" stroke-width="2" />
    <!-- Snowflakes -->
    <circle cx="70" cy="60" r="3" fill="#e2e8f0" fill-opacity="0.7" />
    <circle cx="140" cy="110" r="2" fill="#e2e8f0" fill-opacity="0.6" />
    <circle cx="290" cy="70" r="2.5" fill="#e2e8f0" fill-opacity="0.7" />
    <circle cx="680" cy="80" r="3" fill="#e2e8f0" fill-opacity="0.6" />
    <!-- Ground snow -->
    <ellipse cx="180" cy="348" rx="120" ry="18" fill="#e2e8f0" fill-opacity="0.22" />
    <!-- Tree Trunk & Layers -->
    <rect x="164" y="302" width="32" height="44" rx="5" fill="#78350f" />
    <polygon points="180,175 88,308 272,308" fill="#15803d" />
    <polygon points="180,128 104,246 256,246" fill="#16a34a" />
    <polygon points="180,82 122,184 238,184" fill="#22c55e" />
    <!-- Top Star -->
    <polygon points="180,46 187,64 206,64 191,75 197,93 180,82 163,93 169,75 154,64 173,64" fill="#fde047" />
    <!-- Ornaments on tree -->
    <circle cx="160" cy="155" r="7" fill="#ef4444" />
    <circle cx="202" cy="172" r="6" fill="#facc15" />
    <circle cx="142" cy="222" r="7" fill="#38bdf8" />
    <circle cx="212" cy="232" r="7" fill="#ec4899" />
    <circle cx="176" cy="272" r="8" fill="#ef4444" />
    <circle cx="132" cy="285" r="6.5" fill="#fde047" />
    <circle cx="226" cy="286" r="7" fill="#a855f7" />

    <!-- Right Info Panel -->
    <text x="340" y="82" fill="#fde047" font-size="14" font-weight="800" font-family="${FONT}">GZW WINTER FESTIVAL • CÂY THÔNG SERVER</text>
    <text x="340" y="122" fill="#ffffff" font-size="30" font-weight="900" font-family="${FONT}">${esc(String(guildName || 'GZW Kosmos').slice(0, 22))}</text>
    <text x="340" y="156" fill="#86efac" font-size="18" font-weight="800" font-family="${FONT}">Cấp Cây Thông: LV.${tree.level}  (${tree.points}/${need} PTS • ${pct}%)</text>

    <rect x="340" y="172" width="340" height="16" rx="8" fill="#1e293b" />
    <rect x="340" y="172" width="${Math.max(10, barW)}" height="16" rx="8" fill="#22c55e" />

    <rect x="340" y="214" width="162" height="54" rx="12" fill="#1e1b4b" stroke="#ef4444" stroke-opacity="0.6" />
    <text x="421" y="247" text-anchor="middle" fill="#fecaca" font-size="15" font-weight="800" font-family="${FONT}">Châu Đỏ: ${tree.baubles}</text>

    <rect x="518" y="214" width="162" height="54" rx="12" fill="#1e1b4b" stroke="#facc15" stroke-opacity="0.6" />
    <text x="599" y="247" text-anchor="middle" fill="#fef08a" font-size="15" font-weight="800" font-family="${FONT}">Chuông Vàng: ${tree.bells}</text>

    <rect x="340" y="282" width="162" height="54" rx="12" fill="#1e1b4b" stroke="#38bdf8" stroke-opacity="0.6" />
    <text x="421" y="315" text-anchor="middle" fill="#bae6fd" font-size="15" font-weight="800" font-family="${FONT}">Đèn Tuyết: ${tree.lights}</text>

    <rect x="518" y="282" width="162" height="54" rx="12" fill="#1e1b4b" stroke="#fde047" stroke-opacity="0.8" />
    <text x="599" y="315" text-anchor="middle" fill="#fef9c3" font-size="15" font-weight="800" font-family="${FONT}">Sao Bắc Cực: ${tree.stars}</text>
  </svg>`;

  try {
    return new Resvg(svg, { fitTo: { mode: 'width', value: W }, font: { loadSystemFonts: true } }).render().asPng();
  } catch {
    return null;
  }
}

function renderGreetingCardPng({ fromName, toName, message, candyGift }) {
  if (!Resvg) return null;
  const W = 760, H = 340;
  const cleanMsg = String(message || 'Chúc bạn một mùa Giáng Sinh ấm áp và tràn đầy niềm vui!').slice(0, 110);
  const line1 = cleanMsg.slice(0, 56);
  const line2 = cleanMsg.slice(56, 110);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs>
      <linearGradient id="cBg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#2a0a18" />
        <stop offset="50%" stop-color="#141e30" />
        <stop offset="100%" stop-color="#0b2820" />
      </linearGradient>
    </defs>
    <rect width="${W}" height="${H}" rx="22" fill="url(#cBg)" />
    <rect x="18" y="18" width="${W - 36}" height="${H - 36}" rx="16" fill="#090d18" fill-opacity="0.58" stroke="#fde047" stroke-width="2" />
    <text x="380" y="66" text-anchor="middle" fill="#fde047" font-size="15" font-weight="800" font-family="${FONT}">✦ MERRY CHRISTMAS • THIỆP GIÁNG SINH GZW ✦</text>
    <text x="380" y="114" text-anchor="middle" fill="#ffffff" font-size="28" font-weight="900" font-family="${FONT}">Gửi tới: ${esc(String(toName || 'Bạn').slice(0, 24))}</text>
    <text x="380" y="168" text-anchor="middle" fill="#e2e8f0" font-size="17" font-weight="600" font-family="${FONT}">“${esc(line1)}${line2 ? '' : '”'}</text>
    ${line2 ? `<text x="380" y="196" text-anchor="middle" fill="#e2e8f0" font-size="17" font-weight="600" font-family="${FONT}">${esc(line2)}”</text>` : ''}
    <rect x="230" y="226" width="300" height="40" rx="20" fill="#14532d" stroke="#4ade80" stroke-width="1.2" />
    <text x="380" y="252" text-anchor="middle" fill="#dcfce7" font-size="15" font-weight="800" font-family="${FONT}">Quà đính kèm: +${candyGift} Kẹo Gậy Noel</text>
    <text x="380" y="296" text-anchor="middle" fill="#fda4af" font-size="14" font-weight="700" font-family="${FONT}">Người gửi: ${esc(String(fromName || 'Ông Già Noel Bí Mật').slice(0, 26))}</text>
  </svg>`;

  try {
    return new Resvg(svg, { fitTo: { mode: 'width', value: W }, font: { loadSystemFonts: true } }).render().asPng();
  } catch {
    return null;
  }
}

/* ==================== 1. SNOW BOSS CO-OP RAID ==================== */
function getBossDef(tier) {
  return XMAS_BOSSES[(Math.max(1, Number(tier) || 1) - 1) % XMAS_BOSSES.length];
}

function ensureBoss(guildId) {
  let row = db.prepare('SELECT * FROM christmas_bosses WHERE guildId = ?').get(guildId);
  if (!row) {
    const def = getBossDef(1);
    db.prepare('INSERT INTO christmas_bosses (guildId, tier, hp, maxHp, buffActive, damageMapJson, defeats, updatedAt) VALUES (?, 1, ?, ?, 0, ?, 0, ?)')
      .run(guildId, def.maxHp, def.maxHp, '{}', Date.now());
    row = db.prepare('SELECT * FROM christmas_bosses WHERE guildId = ?').get(guildId);
  }
  return { ...row, def: getBossDef(row.tier) };
}

function buildBossHpBar(hp, maxHp, size = 14) {
  const ratio = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));
  const filled = Math.round(ratio * size);
  return `${'🟥'.repeat(filled)}${'⬛'.repeat(size - filled)} \`${hp}/${maxHp} HP\``;
}

function attackBoss(guildId, userId, mode = 'snowball') {
  const now = Date.now();
  const cdKey = `${guildId}:${userId}`;
  const last = bossAttackCooldowns.get(cdKey) || 0;
  if (now - last < BOSS_COOLDOWN_MS) {
    return { ok: false, waitSec: Math.ceil((BOSS_COOLDOWN_MS - (now - last)) / 1000), error: 'cooldown' };
  }

  const prof = ensureProfile(guildId, userId);
  const boss = ensureBoss(guildId);
  const dmgMap = JSON.parse(boss.damageMapJson || '{}');

  if (mode === 'buff') {
    bossAttackCooldowns.set(cdKey, now);
    db.prepare('UPDATE christmas_bosses SET buffActive = 1, updatedAt = ? WHERE guildId = ?').run(now, guildId);
    db.prepare('UPDATE christmas_profiles SET candyCanes = candyCanes + 5, updatedAt = ? WHERE guildId = ? AND userId = ?').run(now, guildId, userId);
    return { ok: true, mode: 'buff', boss: ensureBoss(guildId), rewardCandy: 5 };
  }

  let candyCost = 0;
  let dmg = crypto.randomInt(15, 36);
  let crit = false;

  if (mode === 'fireball') {
    candyCost = 10;
    if (prof.candyCanes < candyCost) {
      return { ok: false, error: 'no_candy', need: candyCost, current: prof.candyCanes };
    }
    dmg = crypto.randomInt(55, 96);
    if (Math.random() < 0.3) {
      dmg *= 2;
      crit = true;
    }
    db.prepare('UPDATE christmas_profiles SET candyCanes = candyCanes - ?, updatedAt = ? WHERE guildId = ? AND userId = ?')
      .run(candyCost, now, guildId, userId);
  } else if (Math.random() < 0.12) {
    dmg = Math.round(dmg * 1.6);
    crit = true;
  }

  const hadBuff = Boolean(boss.buffActive);
  if (hadBuff) dmg = Math.round(dmg * 1.25);

  bossAttackCooldowns.set(cdKey, now);
  dmgMap[userId] = (dmgMap[userId] || 0) + dmg;
  const nextHp = Math.max(0, boss.hp - dmg);

  if (nextHp > 0) {
    db.prepare('UPDATE christmas_bosses SET hp = ?, buffActive = 0, damageMapJson = ?, updatedAt = ? WHERE guildId = ?')
      .run(nextHp, JSON.stringify(dmgMap), now, guildId);
    db.prepare('UPDATE christmas_profiles SET candyCanes = candyCanes + 3, updatedAt = ? WHERE guildId = ? AND userId = ?')
      .run(now, guildId, userId);
    return { ok: true, mode, dmg, crit, hadBuff, defeated: false, boss: ensureBoss(guildId) };
  }

  // Boss bị hạ gục -> phát thưởng cho tất cả người tham gia & MVP!
  const contributors = Object.entries(dmgMap).sort((a, b) => b[1] - a[1]);
  const mvpId = contributors[0]?.[0] || userId;
  const rewards = [];
  for (const [uid, dealt] of contributors) {
    const isMvp = uid === mvpId;
    const candy = boss.def.baseCandy + (isMvp ? 50 : 0);
    const coins = boss.def.baseCoins + (isMvp ? 300 : 0);
    ensureProfile(guildId, uid);
    db.prepare('UPDATE christmas_profiles SET candyCanes = candyCanes + ?, updatedAt = ? WHERE guildId = ? AND userId = ?')
      .run(candy, now, guildId, uid);
    eco.addCoins(guildId, uid, coins, 'christmas', `boss_defeat_t${boss.tier}`);
    rewards.push({ userId: uid, dealt, candy, coins, isMvp });
  }

  const nextTier = (boss.tier % XMAS_BOSSES.length) + 1;
  const nextDef = getBossDef(nextTier);
  db.prepare('UPDATE christmas_bosses SET tier = ?, hp = ?, maxHp = ?, buffActive = 0, damageMapJson = ?, defeats = defeats + 1, updatedAt = ? WHERE guildId = ?')
    .run(nextTier, nextDef.maxHp, nextDef.maxHp, '{}', now, guildId);
  triggerXmasBackup();

  return {
    ok: true,
    mode,
    dmg,
    crit,
    hadBuff,
    defeated: true,
    defeatedBoss: boss.def,
    mvpId,
    rewards,
    boss: ensureBoss(guildId)
  };
}

/* ==================== 2. NAUGHTY OR NICE METER ==================== */
function evaluateNaughtyNice(guildId, userId) {
  const prof = ensureProfile(guildId, userId);
  const adv = getAdventState(guildId, userId);
  const hash = crypto.createHash('sha256').update(`${guildId}:${userId}:${vnDateParts().year}`).digest()[0];
  const baseScore = 45 + (hash % 36); // 45..80
  const activityBonus = Math.min(25, prof.ornamentsContributed * 3 + prof.giftsSent * 5 + adv.claimedSet.size * 2)
    - Math.min(20, Math.floor(prof.snowballHits * 1.5));
  const niceScore = Math.max(5, Math.min(100, baseScore + activityBonus));
  const isNice = niceScore >= 55;

  const niceVerdicts = [
    'Ông Già Noel chấm điểm 10/10! Đêm 24/12 nhớ treo chiếc tất to nhất nhé 🧦✨',
    'Thành viên gương mẫu của GZW! Tuần lộc Rudolph đang ship quà hoả tốc cho bạn 🦌🎁',
    'Trái tim ấm áp hơn cả lò sưởi mùa đông! Chắc chắn có quà xịn năm nay 🎄💖'
  ];
  const naughtyVerdicts = [
    'Suỵt! Ông Già Noel thấy bạn đi ném tuyết hơi nhiều rồi đó… tặng trước 1 cục than hồng 🪨🔥',
    'Danh sách Hư đang gọi tên bạn! Mau đi trang trí Cây Thông hoặc gửi thiệp để chuộc lỗi ngay 😈🎄',
    'Hơi nghịch một xíu nhưng vẫn dễ thương — tặng 1 cây Kẹo Gậy an ủi nha 🍬'
  ];
  const list = isNice ? niceVerdicts : naughtyVerdicts;
  const verdict = list[hash % list.length];
  return { niceScore, isNice, verdict, prof, adventCount: adv.claimedSet.size };
}

/* ==================== 3. REINDEER SLEIGH RACE ==================== */
function runSleighRace(guildId, userId, pickId, betCandy = 0) {
  const chosen = REINDEERS.find((r) => r.id === pickId);
  if (!chosen) return { ok: false, error: 'Tuần lộc không hợp lệ.' };

  const stake = Math.max(0, Math.min(200, Math.floor(Number(betCandy) || 0)));
  const prof = ensureProfile(guildId, userId);
  if (stake > 0 && prof.candyCanes < stake) {
    return { ok: false, error: `Bạn không đủ Kẹo Gậy để cược (cần \`${stake}\` 🍬, hiện có \`${prof.candyCanes}\` 🍬).` };
  }

  const now = Date.now();
  if (stake > 0) {
    db.prepare('UPDATE christmas_profiles SET candyCanes = candyCanes - ?, updatedAt = ? WHERE guildId = ? AND userId = ?')
      .run(stake, now, guildId, userId);
  }

  const racers = REINDEERS.map((r) => ({ ...r, pos: 4 + crypto.randomInt(7) }));
  const winnerIdx = crypto.randomInt(racers.length);
  racers[winnerIdx].pos = 12;
  const winner = racers[winnerIdx];
  const won = winner.id === chosen.id;

  let payout = 0;
  if (won) {
    payout = stake > 0 ? Math.round(stake * 3.5) : 15;
    db.prepare('UPDATE christmas_profiles SET candyCanes = candyCanes + ?, updatedAt = ? WHERE guildId = ? AND userId = ?')
      .run(payout, now, guildId, userId);
    triggerXmasBackup();
  }

  const tracks = racers.map((r) => {
    const done = '═'.repeat(r.pos);
    const left = '─'.repeat(Math.max(0, 12 - r.pos));
    const mark = r.id === winner.id ? '🏆' : (r.id === chosen.id ? '👈' : '');
    return `${r.emoji} \`${done}🦌${left}🏁\` **${r.name}** ${mark}`;
  });

  const updated = ensureProfile(guildId, userId);
  return { ok: true, chosen, winner, won, stake, payout, tracks, remainingCandy: updated.candyCanes };
}

/* ==================== 4. CHRISTMAS WISH WALL ==================== */
function createWish(guildId, userId, wishText) {
  const clean = String(wishText || '').trim().slice(0, 220);
  if (clean.length < 4) return { ok: false, error: 'Điều ước cần dài tối thiểu 4 ký tự.' };
  const now = Date.now();
  const info = db.prepare('INSERT INTO christmas_wishes (guildId, userId, wishText, blessCount, createdAt) VALUES (?, ?, ?, 0, ?)')
    .run(guildId, userId, clean, now);
  triggerXmasBackup();
  return { ok: true, wish: db.prepare('SELECT * FROM christmas_wishes WHERE id = ?').get(info.lastInsertRowid) };
}

function getWish(wishId) {
  return db.prepare('SELECT * FROM christmas_wishes WHERE id = ?').get(wishId) || null;
}

function blessWish(guildId, wishId, blesserId) {
  const wish = getWish(wishId);
  if (!wish || wish.guildId !== guildId) return { ok: false, error: 'Không tìm thấy điều ước này.' };
  if (wish.userId === blesserId) return { ok: false, error: 'Bạn không thể tự thả sao chúc phúc cho điều ước của chính mình!' };

  const now = Date.now();
  const ins = db.prepare('INSERT OR IGNORE INTO christmas_wish_blessings (wishId, userId, blessedAt) VALUES (?, ?, ?)')
    .run(wishId, blesserId, now);
  if (!ins.changes) return { ok: false, error: 'Bạn đã thả sao chúc phúc cho điều ước này rồi!' };

  db.prepare('UPDATE christmas_wishes SET blessCount = blessCount + 1 WHERE id = ?').run(wishId);
  ensureProfile(guildId, wish.userId);
  ensureProfile(guildId, blesserId);
  db.prepare('UPDATE christmas_profiles SET candyCanes = candyCanes + 10, updatedAt = ? WHERE guildId = ? AND userId = ?').run(now, guildId, wish.userId);
  db.prepare('UPDATE christmas_profiles SET candyCanes = candyCanes + 5, updatedAt = ? WHERE guildId = ? AND userId = ?').run(now, guildId, blesserId);
  triggerXmasBackup();

  return { ok: true, wish: getWish(wishId), wisherCandy: 10, blesserCandy: 5 };
}

/* ==================== 5. SỰ KIỆN ĐÊM GIÁNG SINH (24/12) & ĐẠI LỄ NOEL (25/12) ==================== */

const DEFAULT_NOEL_CHANNEL_ID = '1539497707834572800';

function getVnNowParts(nowMs = Date.now()) {
  const vn = new Date(nowMs + 7 * 3600_000);
  return {
    year: vn.getUTCFullYear(),
    month: vn.getUTCMonth() + 1,
    day: vn.getUTCDate(),
    hour: vn.getUTCHours(),
    minute: vn.getUTCMinutes()
  };
}

function getNoelPhase(nowMs = Date.now()) {
  const vn = getVnNowParts(nowMs);
  if (vn.month === 12 && vn.day === 24) {
    return {
      phase: 'eve',
      year: vn.year,
      label: '🕯️ Đêm Giáng Sinh (24/12)',
      multiplier: 2,
      coinGift: 1200,
      candyGift: 80,
      badge: '🕯️ Người Giữ Đêm Noel'
    };
  }
  if (vn.month === 12 && vn.day === 25) {
    return {
      phase: 'day',
      year: vn.year,
      label: '🎅 Đại Lễ Giáng Sinh (25/12)',
      multiplier: 3,
      coinGift: 2500,
      candyGift: 150,
      badge: '🎅 Đại Sứ Giáng Sinh GZW'
    };
  }
  return {
    phase: 'pre',
    year: vn.year,
    label: '❄️ Mùa Vọng Chuẩn Bị Noel',
    multiplier: 1,
    coinGift: 0,
    candyGift: 0,
    badge: ''
  };
}

function hasClaimedNoelEvent(guildId, userId, eventKey, year = getVnNowParts().year) {
  return Boolean(
    db.prepare('SELECT 1 FROM christmas_noel_claims WHERE guildId = ? AND userId = ? AND eventKey = ? AND year = ?')
      .get(guildId, userId, eventKey, year)
  );
}

function claimNoelEventGift(guildId, userId, eventKey, { force = false, year = getVnNowParts().year } = {}) {
  const phaseInfo = getNoelPhase();
  if (!force) {
    if (eventKey === 'eve' && !(phaseInfo.phase === 'eve' || phaseInfo.phase === 'day')) {
      return { ok: false, error: 'NOT_UNLOCKED', message: '⏳ Hộp Quà Đêm Giáng Sinh sẽ tự động mở vào **00:00 ngày 24/12**!' };
    }
    if (eventKey === 'day' && phaseInfo.phase !== 'day') {
      return { ok: false, error: 'NOT_UNLOCKED', message: '⏳ Đại Quà Giáng Sinh sẽ tự động mở vào **00:00 ngày 25/12**!' };
    }
  }

  const ins = db.prepare(`
    INSERT OR IGNORE INTO christmas_noel_claims (guildId, userId, eventKey, year, claimedAt)
    VALUES (?, ?, ?, ?, ?)
  `).run(guildId, userId, eventKey, year, Date.now());
  if (!ins.changes) {
    return { ok: false, error: 'ALREADY_CLAIMED', message: '✅ Bạn đã mở hộp quà sự kiện này rồi!' };
  }

  let coins = 0;
  let candy = 0;
  let badge = '';
  if (eventKey === 'eve') {
    coins = 1200;
    candy = 80;
    badge = '🕯️ Người Giữ Đêm Noel';
  } else if (eventKey === 'day') {
    coins = 2500;
    candy = 150;
    badge = '🎅 Đại Sứ Giáng Sinh GZW';
  } else {
    coins = 250 + crypto.randomInt(501); // 250 - 750 Coin
    candy = 25 + crypto.randomInt(36);   // 25 - 60 Kẹo Gậy
    badge = '🎁 Lộc Ông Già Noel';
  }

  const now = Date.now();
  ensureProfile(guildId, userId);
  db.prepare('UPDATE christmas_profiles SET candyCanes = candyCanes + ?, updatedAt = ? WHERE guildId = ? AND userId = ?')
    .run(candy, now, guildId, userId);

  if (eventKey === 'day') {
    const prof = ensureProfile(guildId, userId);
    const col = JSON.parse(prof.collectionJson || '{}');
    col.noel_ambassador_2026 = (col.noel_ambassador_2026 || 0) + 1;
    db.prepare('UPDATE christmas_profiles SET collectionJson = ?, updatedAt = ? WHERE guildId = ? AND userId = ?')
      .run(JSON.stringify(col), now, guildId, userId);
  }

  eco.addCoins(guildId, userId, coins, 'christmas_noel', `Quà Noel ${eventKey}`, `xmasnoel:${eventKey}:${year}:${userId}`);
  triggerXmasBackup();
  return { ok: true, coins, candy, badge, eventKey, year };
}

function buildNoelDropPayload(client, guild, { eventKey, year = getVnNowParts().year, customTitle = null } = {}) {
  const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
  const { gzwEmbed } = require('./theme');
  const gzw = require('../config/core');

  const isDay = eventKey === 'day';
  const isEve = eventKey === 'eve';
  const title = customTitle || (isDay
    ? '🎅 CHÚC MỪNG ĐẠI LỄ GIÁNG SINH 25/12 — MƯA QUÀ SIÊU TO! 🎄'
    : isEve
      ? '🕯️ CHÀO ĐÓN ĐÊM GIÁNG SINH 24/12 — ÔNG GIÀ NOEL GÕ CỬA! ✨'
      : '🎁 MƯA QUÀ ÔNG GIÀ NOEL BẤT NGỜ TẠI GZW! ❄️');

  const rewardDesc = isDay
    ? `• **+2.500** ${gzw.currency.emoji} **GZW Coin** + **+150 🍬 Kẹo Gậy**\n• **Huy hiệu độc quyền:** \`🎅 Đại Sứ Giáng Sinh GZW\`\n• **🔥 BUFF x3** toàn bộ phần thưởng lễ hội trong ngày 25/12!`
    : isEve
      ? `• **+1.200** ${gzw.currency.emoji} **GZW Coin** + **+80 🍬 Kẹo Gậy**\n• **Danh hiệu:** \`🕯️ Người Giữ Đêm Noel\`\n• **🔥 BUFF x2** toàn bộ phần thưởng lễ hội trong Đêm 24/12!`
      : `• Nhận ngẫu nhiên **+250 → +750** ${gzw.currency.emoji} **GZW Coin** & **+25 → +60 🍬 Kẹo Gậy**!\n• *Ai bấm nút trước đều có quà (mỗi thành viên nhận 1 lần)!*`;

  const embed = gzwEmbed(client, {
    color: isDay ? 0xdc2626 : (isEve ? 0xf59e0b : 0x16a34a),
    section: `${guild?.name || 'GZW Community'} • Sự Kiện Giáng Sinh GZW`,
    title,
    description: [
      isDay
        ? '❄️ **Giáng Sinh đã chính thức đến!** Chúc toàn thể thành viên **GZW** một mùa Noel an lành, ấm áp và rực rỡ nhất năm!'
        : isEve
          ? '✨ **Chuông Đêm Giáng Sinh đã điểm!** Ông Già Noel vừa ghé qua phát lộc đầu mùa cho cả server GZW!'
          : '🛷 **Tiếng chuông xe trượt tuần lộc vang lên!** Ông Già Noel vừa thả một đợt hộp quà bí mật xuống kênh này!',
      '',
      '**🎁 Phần Thưởng Khi Bấm Mở Quà:**',
      rewardDesc,
      '',
      '👉 **Bấm nút xanh bên dưới để nhận quà ngay lập tức!**'
    ].join('\n'),
    footer: 'Bản quyền thuộc về HQMT • GZW Team'
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`xmas:noel_claim:${eventKey}:${year}`)
      .setLabel(isDay ? 'Mở Đại Quà Noel 25/12' : isEve ? 'Mở Quà Đêm 24/12' : 'Mở Hộp Quà Ông Già Noel')
      .setEmoji('🎁')
      .setStyle(ButtonStyle.Success)
  );

  return { embeds: [embed], components: [row] };
}

async function checkAndTriggerNoelEvents(client) {
  if (!client || !client.isReady?.()) return 0;
  const info = getNoelPhase();
  if (info.phase !== 'eve' && info.phase !== 'day') return 0;

  let sentCount = 0;
  for (const guild of client.guilds.cache.values()) {
    const already = db.prepare('SELECT 1 FROM christmas_noel_announced WHERE guildId = ? AND eventKey = ? AND year = ?')
      .get(guild.id, info.phase, info.year);
    if (already) continue;

    const panel = getPanel(guild.id);
    const channelId = panel?.channelId || DEFAULT_NOEL_CHANNEL_ID || guild.systemChannelId;
    if (!channelId) continue;

    const channel = await guild.channels.fetch(channelId).catch(() => null);
    if (!channel || !channel.isTextBased()) continue;

    const payload = buildNoelDropPayload(client, guild, { eventKey: info.phase, year: info.year });
    const sent = await channel.send(payload).catch(() => null);
    if (sent) {
      db.prepare('INSERT OR IGNORE INTO christmas_noel_announced (guildId, eventKey, year, announcedAt) VALUES (?, ?, ?, ?)')
        .run(guild.id, info.phase, info.year, Date.now());
      sentCount += 1;
      triggerXmasBackup();
    }
  }
  return sentCount;
}

module.exports = {
  STOCKING_COST,
  ORNAMENT_TYPES,
  STOCKING_POOL,
  XMAS_BOSSES,
  REINDEERS,
  getCountdown,
  ensureProfile,
  ensureTree,
  treeNeedForLevel,
  getAdventState,
  claimAdventDay,
  claimAllAdventDays,
  decorateTree,
  throwSnowball,
  openStocking,
  pickChallenge,
  rewardChallengeWin,
  joinSecretSanta,
  drawSecretSantaPairs,
  sendHolidayGift,
  getChristmasLeaderboard,
  getGuildAdventStats,
  getPanel,
  savePanel,
  removePanel,
  buildPublicMasterGrid,
  buildFixedPanelPayload,
  refreshGuildPanel,
  refreshAllPanels,
  startPanelScheduler,
  renderTreePng,
  renderGreetingCardPng,
  ensureBoss,
  buildBossHpBar,
  attackBoss,
  evaluateNaughtyNice,
  runSleighRace,
  createWish,
  getWish,
  blessWish,
  getNoelPhase,
  hasClaimedNoelEvent,
  claimNoelEventGift,
  buildNoelDropPayload,
  checkAndTriggerNoelEvents
};
