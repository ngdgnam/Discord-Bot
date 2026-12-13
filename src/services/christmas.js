'use strict';

/**
 * Hệ thống Sự Kiện Giáng Sinh GZW (/christmas) — Thiết kế độc lập 100% (dễ dàng gỡ bỏ sau mùa lễ).
 * Lấy cảm hứng từ freeCodeChristmas (25-day Advent Calendar & Daily Coding/Logic Trivia)
 * kết hợp Cây Thông Cộng Đồng (SVG->PNG), Thiệp Giáng Sinh PNG, Ném Tuyết PvP, Secret Santa & Gacha Tất Quà.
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
`);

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
    q: '💻 [freeCodeChristmas Logic] Nếu Santa phát quà cho 8 ngôi nhà, nhà đầu 1 món, mỗi nhà sau gấp đôi nhà trước. Tổng số quà đã phát là bao nhiêu?',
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
    q: '💻 [freeCodeChristmas Logic] Cỗ xe có mảng tuần lộc ["Dasher","Dancer","Prancer","Vixen"]. Biểu thức `reindeer.slice(1, 3)` trả về những ai?',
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
    q: '💻 [freeCodeChristmas Cipher] Giải mã chuỗi dịch chuyển +1 ký tự sau: `"IP!IP!IP!"` (lùi mỗi chữ cái về 1 bậc trong bảng chữ cái):',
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
function getAdventState(guildId, userId, now = Date.now()) {
  const { year, month, day } = vnDateParts(now);
  const claimedRows = db.prepare('SELECT dayNum FROM christmas_advent WHERE guildId = ? AND userId = ? AND year = ?')
    .all(guildId, userId, year);
  const claimedSet = new Set(claimedRows.map((r) => r.dayNum));
  // Cho phép mở ô của ngày hiện tại trong tháng 12 (1..25); ngoài tháng 12 cho mở thử Ô Ngày 1 để test quanh năm!
  const unlockedMaxDay = month === 12 ? Math.min(25, day) : 1;
  return { year, month, day, unlockedMaxDay, claimedSet };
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

  const isGrand = targetDay === 24 || targetDay === 25;
  const isMilestone = targetDay % 5 === 0;
  const candy = isGrand ? 100 : isMilestone ? 45 : 22;
  const coins = isGrand ? 500 : isMilestone ? 180 : 80;

  db.prepare('INSERT INTO christmas_advent (guildId, userId, year, dayNum, claimedAt) VALUES (?, ?, ?, ?, ?)')
    .run(guildId, userId, st.year, targetDay, now);
  db.prepare('UPDATE christmas_profiles SET candyCanes = candyCanes + ?, updatedAt = ? WHERE guildId = ? AND userId = ?')
    .run(candy, now, guildId, userId);
  eco.addCoins(guildId, userId, coins, 'christmas', `Quà Lịch Mùa Vọng Ngày ${targetDay}`);

  const updated = getAdventState(guildId, userId, now);
  return { ok: true, dayNum: targetDay, candy, coins, claimedCount: updated.claimedSet.size };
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

module.exports = {
  STOCKING_COST,
  ORNAMENT_TYPES,
  STOCKING_POOL,
  getCountdown,
  ensureProfile,
  ensureTree,
  treeNeedForLevel,
  getAdventState,
  claimAdventDay,
  decorateTree,
  throwSnowball,
  openStocking,
  pickChallenge,
  rewardChallengeWin,
  joinSecretSanta,
  drawSecretSantaPairs,
  sendHolidayGift,
  getChristmasLeaderboard,
  renderTreePng,
  renderGreetingCardPng
};
