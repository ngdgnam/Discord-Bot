'use strict';

const crypto = require('crypto');
const db = require('../database/db');
const wallet = require('../utils/walletAdapter');

db.exec(`
  CREATE TABLE IF NOT EXISTS vfish_profiles (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    level INTEGER NOT NULL DEFAULT 1,
    xp INTEGER NOT NULL DEFAULT 0,
    rodId TEXT NOT NULL DEFAULT 'bamboo',
    boatId TEXT NOT NULL DEFAULT 'none',
    biomeId TEXT NOT NULL DEFAULT 'river',
    activeBaitId TEXT NOT NULL DEFAULT 'none',
    ownedRodsJson TEXT NOT NULL DEFAULT '["bamboo"]',
    ownedBoatsJson TEXT NOT NULL DEFAULT '["none"]',
    luckyUntil INTEGER NOT NULL DEFAULT 0,
    goldUntil INTEGER NOT NULL DEFAULT 0,
    turboUntil INTEGER NOT NULL DEFAULT 0,
    totalCaught INTEGER NOT NULL DEFAULT 0,
    totalEarned INTEGER NOT NULL DEFAULT 0,
    lastFishAt INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guildId, userId)
  );

  CREATE TABLE IF NOT EXISTS vfish_baits (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    baitId TEXT NOT NULL,
    qty INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guildId, userId, baitId)
  );

  CREATE TABLE IF NOT EXISTS vfish_bag (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    fishId TEXT NOT NULL,
    qty INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guildId, userId, fishId)
  );

  CREATE TABLE IF NOT EXISTS vfish_dex (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    fishId TEXT NOT NULL,
    caughtCount INTEGER NOT NULL DEFAULT 0,
    firstCaughtAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId, fishId)
  );
`);

const FISH_COOLDOWN_MS = 5_000;
const BOOST_DURATION_MS = 30 * 60_000;

const BIOMES = {
  river: { id: 'river', name: 'Sông Quê Yên Bình', emoji: '🏞️', minLevel: 1, valueMult: 1.0 },
  lake: { id: 'lake', name: 'Hồ Sương Mù', emoji: '🌊', minLevel: 3, valueMult: 1.4 },
  coral: { id: 'coral', name: 'Rạn San Hô Nhiệt Đới', emoji: '🪸', minLevel: 6, valueMult: 2.0 },
  arctic: { id: 'arctic', name: 'Vịnh Băng Bắc Cực', emoji: '🧊', minLevel: 10, valueMult: 3.0 },
  abyss: { id: 'abyss', name: 'Vực Sâu Thần Thoại', emoji: '🌌', minLevel: 15, valueMult: 4.8 }
};

const RODS = {
  bamboo: { id: 'bamboo', name: 'Cần Tre Mộc', emoji: '🎣', price: 0, valueMult: 1.0, rareBonus: 0 },
  carbon: { id: 'carbon', name: 'Cần Sợi Carbon', emoji: '🥢', price: 600, valueMult: 1.45, rareBonus: 8 },
  titanium: { id: 'titanium', name: 'Cần Hợp Kim Titan', emoji: '🔱', price: 2200, valueMult: 2.1, rareBonus: 16 },
  crystal: { id: 'crystal', name: 'Cần Pha Lê Ánh Sao', emoji: '💎', price: 6500, valueMult: 3.2, rareBonus: 26 },
  poseidon: { id: 'poseidon', name: 'Cần Thần Biển Poseidon', emoji: '👑', price: 18000, valueMult: 5.0, rareBonus: 40 }
};

const BOATS = {
  none: { id: 'none', name: 'Đứng Bờ Câu', emoji: '🪨', price: 0, minCatch: 1, maxCatch: 1, sellBonus: 0 },
  wooden: { id: 'wooden', name: 'Thuyền Gỗ', emoji: '🛶', price: 1000, minCatch: 1, maxCatch: 2, sellBonus: 0.05 },
  speedboat: { id: 'speedboat', name: 'Ca Nô Tốc Độ', emoji: '🚤', price: 4500, minCatch: 2, maxCatch: 3, sellBonus: 0.1 },
  yacht: { id: 'yacht', name: 'Du Thuyền Hoàng Gia', emoji: '🛳️', price: 14000, minCatch: 3, maxCatch: 4, sellBonus: 0.2 }
};

const BAITS = {
  worm: { id: 'worm', name: 'Giun Đất Tươi', emoji: '🪱', price: 25, valueMult: 1.15, rareBonus: 5 },
  shrimp: { id: 'shrimp', name: 'Tôm Tươi Sống', emoji: '🦐', price: 70, valueMult: 1.35, rareBonus: 12 },
  glow: { id: 'glow', name: 'Mồi Phát Sáng', emoji: '✨', price: 160, valueMult: 1.65, rareBonus: 24 },
  pearl: { id: 'pearl', name: 'Mồi Ngọc Trai Thần', emoji: '🫧', price: 400, valueMult: 2.2, rareBonus: 38 }
};

const BOOSTS = {
  lucky: { id: 'lucky', name: 'Thuốc May Mắn (30p)', emoji: '🍀', price: 500, desc: '+30% tỉ lệ câu cá hiếm & Exotic' },
  gold: { id: 'gold', name: 'Thuốc Vàng Ròng (30p)', emoji: '💰', price: 750, desc: 'x2 toàn bộ giá trị cá câu được' },
  turbo: { id: 'turbo', name: 'Thuốc Siêu Tốc (30p)', emoji: '⚡', price: 600, desc: 'Giảm hồi chiêu còn 2s & +1 cá/lượt' }
};

const RARITIES = {
  common: { label: 'Thường', emoji: '⚪', xp: 10 },
  uncommon: { label: 'Khá Hiếm', emoji: '🟢', xp: 20 },
  rare: { label: 'Hiếm', emoji: '🔵', xp: 40 },
  epic: { label: 'Sử Thi', emoji: '🟣', xp: 80 },
  exotic: { label: 'Exotic Thần Thoại', emoji: '🌟', xp: 180 }
};

const FISH_SPECIES = [
  // River
  { id: 'carp', name: 'Cá Chép Đồng', emoji: '🐟', biome: 'river', rarity: 'common', baseValue: 35 },
  { id: 'catfish', name: 'Cá Trê Vàng', emoji: '🐠', biome: 'river', rarity: 'uncommon', baseValue: 65 },
  { id: 'koi', name: 'Cá Koi Nhật Bản', emoji: '🎏', biome: 'river', rarity: 'rare', baseValue: 140 },
  { id: 'golden_carp', name: 'Cá Chép Hoá Rồng', emoji: '🐉', biome: 'river', rarity: 'epic', baseValue: 320 },
  // Lake
  { id: 'trout', name: 'Cá Hồi Hồ', emoji: '🐟', biome: 'lake', rarity: 'common', baseValue: 55 },
  { id: 'pike', name: 'Cá Măng Sương', emoji: '🐠', biome: 'lake', rarity: 'uncommon', baseValue: 100 },
  { id: 'sturgeon', name: 'Cá Tầm Hoàng Kim', emoji: '🐡', biome: 'lake', rarity: 'rare', baseValue: 220 },
  { id: 'mist_eel', name: 'Lươn Điện Sương Mù', emoji: '⚡', biome: 'lake', rarity: 'epic', baseValue: 480 },
  // Coral
  { id: 'clownfish', name: 'Cá Hề San Hô', emoji: '🐠', biome: 'coral', rarity: 'common', baseValue: 85 },
  { id: 'puffer', name: 'Cá Nóc Nhím', emoji: '🐡', biome: 'coral', rarity: 'uncommon', baseValue: 150 },
  { id: 'manta', name: 'Cá Đuối Ánh Trăng', emoji: '🦈', biome: 'coral', rarity: 'rare', baseValue: 340 },
  { id: 'coral_dragon', name: 'Hải Long San Hô', emoji: '🐲', biome: 'coral', rarity: 'exotic', baseValue: 1100 },
  // Arctic
  { id: 'cod', name: 'Cá Tuyết Bắc Cực', emoji: '🐟', biome: 'arctic', rarity: 'common', baseValue: 130 },
  { id: 'narwhal', name: 'Kỳ Lân Biển Băng', emoji: '🐋', biome: 'arctic', rarity: 'rare', baseValue: 520 },
  { id: 'frost_shark', name: 'Cá Mập Băng Giá', emoji: '🦈', biome: 'arctic', rarity: 'epic', baseValue: 950 },
  { id: 'aurora_whale', name: 'Cá Voi Cực Quang', emoji: '🌌', biome: 'arctic', rarity: 'exotic', baseValue: 2200 },
  // Abyss
  { id: 'angler', name: 'Cá Đèn Lồng Vực Sâu', emoji: '🏮', biome: 'abyss', rarity: 'uncommon', baseValue: 260 },
  { id: 'kraken', name: 'Bạch Tuộc Kraken Nhỏ', emoji: '🐙', biome: 'abyss', rarity: 'rare', baseValue: 780 },
  { id: 'leviathan', name: 'Thủy Quái Leviathan', emoji: '🐉', biome: 'abyss', rarity: 'epic', baseValue: 1650 },
  { id: 'zeus_whale', name: 'Thần Ngư Zeus Cổ Đại', emoji: '👑', biome: 'abyss', rarity: 'exotic', baseValue: 4500 }
];

const FISH_BY_ID = Object.fromEntries(FISH_SPECIES.map((f) => [f.id, f]));

function xpNeededForLevel(level) {
  return 80 + (Math.max(1, level) - 1) * 65;
}

function ensureProfile(guildId, userId) {
  db.prepare('INSERT OR IGNORE INTO vfish_profiles (guildId, userId) VALUES (?, ?)').run(guildId, userId);
  return db.prepare('SELECT * FROM vfish_profiles WHERE guildId = ? AND userId = ?').get(guildId, userId);
}

function getBaitInventory(guildId, userId) {
  return db.prepare('SELECT baitId, qty FROM vfish_baits WHERE guildId = ? AND userId = ? AND qty > 0').all(guildId, userId);
}

function getActiveBuffs(profile, now = Date.now()) {
  const rod = RODS[profile.rodId] || RODS.bamboo;
  const boat = BOATS[profile.boatId] || BOATS.none;
  const biome = BIOMES[profile.biomeId] || BIOMES.river;
  const bait = profile.activeBaitId !== 'none' ? (BAITS[profile.activeBaitId] || null) : null;

  const lucky = profile.luckyUntil > now;
  const gold = profile.goldUntil > now;
  const turbo = profile.turboUntil > now;

  const valueMult = Number((rod.valueMult * biome.valueMult * (bait ? bait.valueMult : 1) * (gold ? 2 : 1)).toFixed(2));
  const rareBonus = rod.rareBonus + (bait ? bait.rareBonus : 0) + (lucky ? 30 : 0);
  const cooldownMs = turbo ? 2_000 : FISH_COOLDOWN_MS;
  const minCatch = boat.minCatch + (turbo ? 1 : 0);
  const maxCatch = boat.maxCatch + (turbo ? 1 : 0);

  return { rod, boat, biome, bait, lucky, gold, turbo, valueMult, rareBonus, cooldownMs, minCatch, maxCatch };
}

function rollFishFromBiome(biomeId, rareBonus) {
  const pool = FISH_SPECIES.filter((f) => f.biome === biomeId);
  const rarityWeight = {
    common: Math.max(18, 56 - rareBonus * 0.55),
    uncommon: 28,
    rare: 12 + rareBonus * 0.35,
    epic: 3.5 + rareBonus * 0.16,
    exotic: 0.7 + rareBonus * 0.08
  };

  const weighted = pool.map((f) => ({ fish: f, w: rarityWeight[f.rarity] || 10 }));
  const total = weighted.reduce((s, x) => s + x.w, 0);
  const roll = (crypto.randomInt(0, 100_000) / 100_000) * total;
  let acc = 0;
  for (const x of weighted) {
    acc += x.w;
    if (roll <= acc) return x.fish;
  }
  return pool[0];
}

function goFish(guildId, userId) {
  const now = Date.now();
  const prof = ensureProfile(guildId, userId);

  // Kiểm tra xem mồi đang chọn còn số lượng không
  let activeBaitId = prof.activeBaitId;
  if (activeBaitId !== 'none') {
    const bRow = db.prepare('SELECT qty FROM vfish_baits WHERE guildId = ? AND userId = ? AND baitId = ?').get(guildId, userId, activeBaitId);
    if (!bRow || bRow.qty <= 0) {
      activeBaitId = 'none';
      db.prepare('UPDATE vfish_profiles SET activeBaitId = ? WHERE guildId = ? AND userId = ?').run('none', guildId, userId);
      prof.activeBaitId = 'none';
    }
  }

  const buffs = getActiveBuffs(prof, now);
  const wait = buffs.cooldownMs - (now - (prof.lastFishAt || 0));
  if (wait > 0) {
    return { ok: false, waitSec: Math.ceil(wait / 1000), error: `⏳ Chờ **${Math.ceil(wait / 1000)}s** nữa để quăng cần tiếp!` };
  }

  // Trừ 1 mồi nếu đang trang bị
  if (activeBaitId !== 'none') {
    db.prepare('UPDATE vfish_baits SET qty = MAX(0, qty - 1) WHERE guildId = ? AND userId = ? AND baitId = ?')
      .run(guildId, userId, activeBaitId);
  }

  const catchCount = buffs.minCatch === buffs.maxCatch
    ? buffs.minCatch
    : crypto.randomInt(buffs.minCatch, buffs.maxCatch + 1);

  const caught = [];
  let xpGain = 0;
  let estValue = 0;

  const upsertBag = db.prepare(`
    INSERT INTO vfish_bag (guildId, userId, fishId, qty) VALUES (?, ?, ?, 1)
    ON CONFLICT(guildId, userId, fishId) DO UPDATE SET qty = qty + 1
  `);
  const upsertDex = db.prepare(`
    INSERT INTO vfish_dex (guildId, userId, fishId, caughtCount, firstCaughtAt) VALUES (?, ?, ?, 1, ?)
    ON CONFLICT(guildId, userId, fishId) DO UPDATE SET caughtCount = caughtCount + 1
  `);

  for (let i = 0; i < catchCount; i++) {
    const fish = rollFishFromBiome(prof.biomeId, buffs.rareBonus);
    const val = Math.round(fish.baseValue * buffs.valueMult);
    upsertBag.run(guildId, userId, fish.id);
    upsertDex.run(guildId, userId, fish.id, now);
    xpGain += RARITIES[fish.rarity]?.xp || 10;
    estValue += val;
    caught.push({ fish, value: val });
  }

  let level = prof.level;
  let xp = prof.xp + xpGain;
  let leveledUp = false;
  while (xp >= xpNeededForLevel(level)) {
    xp -= xpNeededForLevel(level);
    level += 1;
    leveledUp = true;
  }

  db.prepare(`
    UPDATE vfish_profiles
    SET level = ?, xp = ?, totalCaught = totalCaught + ?, lastFishAt = ?
    WHERE guildId = ? AND userId = ?
  `).run(level, xp, catchCount, now, guildId, userId);

  return { ok: true, caught, xpGain, estValue, level, xp, leveledUp, buffs };
}

function sellAllFish(guildId, userId) {
  const prof = ensureProfile(guildId, userId);
  const buffs = getActiveBuffs(prof);
  const rows = db.prepare('SELECT fishId, qty FROM vfish_bag WHERE guildId = ? AND userId = ? AND qty > 0').all(guildId, userId);
  if (!rows.length) return { ok: false, error: '🪣 Thùng cá của bạn đang trống! Dùng `/fishing fish` để câu thêm nhé.' };

  let totalFish = 0;
  let totalCoins = 0;
  for (const r of rows) {
    const fish = FISH_BY_ID[r.fishId];
    if (!fish) continue;
    totalFish += r.qty;
    totalCoins += Math.round(fish.baseValue * buffs.rod.valueMult * (1 + buffs.boat.sellBonus)) * r.qty;
  }

  db.prepare('DELETE FROM vfish_bag WHERE guildId = ? AND userId = ?').run(guildId, userId);
  db.prepare('UPDATE vfish_profiles SET totalEarned = totalEarned + ? WHERE guildId = ? AND userId = ?').run(totalCoins, guildId, userId);
  const added = wallet.addCoins(guildId, userId, totalCoins, 'vfish.sell', `${totalFish}fish`);
  return { ok: true, totalFish, totalCoins, balanceAfter: added.balanceAfter };
}

function switchBiome(guildId, userId, biomeId) {
  const biome = BIOMES[biomeId];
  if (!biome) return { ok: false, error: 'Vùng nước không tồn tại.' };
  const prof = ensureProfile(guildId, userId);
  if (prof.level < biome.minLevel) {
    return { ok: false, error: `🔒 Cần đạt **Cấp Câu Cá ${biome.minLevel}** để mở khoá **${biome.emoji} ${biome.name}** (bạn đang ở Lv.${prof.level}).` };
  }
  db.prepare('UPDATE vfish_profiles SET biomeId = ? WHERE guildId = ? AND userId = ?').run(biome.id, guildId, userId);
  return { ok: true, biome };
}

function equipBait(guildId, userId, baitId) {
  ensureProfile(guildId, userId);
  if (baitId === 'none') {
    db.prepare('UPDATE vfish_profiles SET activeBaitId = ? WHERE guildId = ? AND userId = ?').run('none', guildId, userId);
    return { ok: true, bait: null };
  }
  const bait = BAITS[baitId];
  if (!bait) return { ok: false, error: 'Loại mồi không hợp lệ.' };
  const row = db.prepare('SELECT qty FROM vfish_baits WHERE guildId = ? AND userId = ? AND baitId = ?').get(guildId, userId, baitId);
  if (!row || row.qty <= 0) {
    return { ok: false, error: `Bạn chưa có **${bait.emoji} ${bait.name}**! Mua thêm bằng \`/fishing shop loai:bait\`.` };
  }
  db.prepare('UPDATE vfish_profiles SET activeBaitId = ? WHERE guildId = ? AND userId = ?').run(baitId, guildId, userId);
  return { ok: true, bait, qty: row.qty };
}

function buyShopItem(guildId, userId, category, itemId, qty = 1) {
  const prof = ensureProfile(guildId, userId);
  const count = Math.max(1, Math.min(50, Math.floor(Number(qty) || 1)));

  if (category === 'rods') {
    const rod = RODS[itemId];
    if (!rod) return { ok: false, error: 'Không tìm thấy cần câu này.' };
    const owned = JSON.parse(prof.ownedRodsJson || '["bamboo"]');
    if (owned.includes(rod.id)) {
      db.prepare('UPDATE vfish_profiles SET rodId = ? WHERE guildId = ? AND userId = ?').run(rod.id, guildId, userId);
      return { ok: true, equippedOnly: true, item: rod, message: `🎣 Bạn đã sở hữu sẵn và vừa trang bị **${rod.emoji} ${rod.name}**!` };
    }
    const spent = wallet.removeCoins(guildId, userId, rod.price, 'vfish.buy_rod', rod.id);
    if (!spent.ok) return { ok: false, error: `❌ Cần **${rod.price.toLocaleString('vi-VN')}** Zeus Coin để mua **${rod.name}** (hiện có **${(spent.balance || 0).toLocaleString('vi-VN')}**).` };
    owned.push(rod.id);
    db.prepare('UPDATE vfish_profiles SET rodId = ?, ownedRodsJson = ? WHERE guildId = ? AND userId = ?')
      .run(rod.id, JSON.stringify(owned), guildId, userId);
    return { ok: true, item: rod, cost: rod.price, balanceAfter: spent.balanceAfter };
  }

  if (category === 'boats') {
    const boat = BOATS[itemId];
    if (!boat) return { ok: false, error: 'Không tìm thấy thuyền này.' };
    const owned = JSON.parse(prof.ownedBoatsJson || '["none"]');
    if (owned.includes(boat.id)) {
      db.prepare('UPDATE vfish_profiles SET boatId = ? WHERE guildId = ? AND userId = ?').run(boat.id, guildId, userId);
      return { ok: true, equippedOnly: true, item: boat, message: `🚤 Bạn đã sở hữu sẵn và vừa trang bị **${boat.emoji} ${boat.name}**!` };
    }
    const spent = wallet.removeCoins(guildId, userId, boat.price, 'vfish.buy_boat', boat.id);
    if (!spent.ok) return { ok: false, error: `❌ Cần **${boat.price.toLocaleString('vi-VN')}** Zeus Coin để mua **${boat.name}** (hiện có **${(spent.balance || 0).toLocaleString('vi-VN')}**).` };
    owned.push(boat.id);
    db.prepare('UPDATE vfish_profiles SET boatId = ?, ownedBoatsJson = ? WHERE guildId = ? AND userId = ?')
      .run(boat.id, JSON.stringify(owned), guildId, userId);
    return { ok: true, item: boat, cost: boat.price, balanceAfter: spent.balanceAfter };
  }

  if (category === 'bait') {
    const bait = BAITS[itemId];
    if (!bait) return { ok: false, error: 'Không tìm thấy loại mồi này.' };
    const totalCost = bait.price * count;
    const spent = wallet.removeCoins(guildId, userId, totalCost, 'vfish.buy_bait', `${bait.id}x${count}`);
    if (!spent.ok) return { ok: false, error: `❌ Cần **${totalCost.toLocaleString('vi-VN')}** Zeus Coin để mua ${count} **${bait.name}** (hiện có **${(spent.balance || 0).toLocaleString('vi-VN')}**).` };
    db.prepare(`
      INSERT INTO vfish_baits (guildId, userId, baitId, qty) VALUES (?, ?, ?, ?)
      ON CONFLICT(guildId, userId, baitId) DO UPDATE SET qty = qty + excluded.qty
    `).run(guildId, userId, bait.id, count);
    return { ok: true, item: bait, count, cost: totalCost, balanceAfter: spent.balanceAfter };
  }

  if (category === 'boosts') {
    const boost = BOOSTS[itemId];
    if (!boost) return { ok: false, error: 'Không tìm thấy bình Boost này.' };
    const spent = wallet.removeCoins(guildId, userId, boost.price, 'vfish.buy_boost', boost.id);
    if (!spent.ok) return { ok: false, error: `❌ Cần **${boost.price.toLocaleString('vi-VN')}** Zeus Coin để mua **${boost.name}** (hiện có **${(spent.balance || 0).toLocaleString('vi-VN')}**).` };
    const now = Date.now();
    const col = boost.id === 'lucky' ? 'luckyUntil' : (boost.id === 'gold' ? 'goldUntil' : 'turboUntil');
    const curUntil = Math.max(now, Number(prof[col] || 0));
    const nextUntil = curUntil + BOOST_DURATION_MS;
    db.prepare(`UPDATE vfish_profiles SET ${col} = ? WHERE guildId = ? AND userId = ?`).run(nextUntil, guildId, userId);
    return { ok: true, item: boost, cost: boost.price, until: nextUntil, balanceAfter: spent.balanceAfter };
  }

  return { ok: false, error: 'Danh mục shop không hợp lệ.' };
}

function getFishDex(guildId, userId) {
  const rows = db.prepare('SELECT fishId, caughtCount FROM vfish_dex WHERE guildId = ? AND userId = ?').all(guildId, userId);
  const byId = new Map(rows.map((r) => [r.fishId, r.caughtCount]));
  return {
    unlockedCount: byId.size,
    totalSpecies: FISH_SPECIES.length,
    entries: FISH_SPECIES.map((f) => ({ ...f, caughtCount: byId.get(f.id) || 0 }))
  };
}

function getTopFishers(guildId, limit = 10) {
  return db.prepare(`
    SELECT * FROM vfish_profiles
    WHERE guildId = ? AND totalCaught > 0
    ORDER BY level DESC, totalEarned DESC, totalCaught DESC
    LIMIT ?
  `).all(guildId, Math.max(1, Math.min(25, limit)));
}

module.exports = {
  BIOMES,
  RODS,
  BOATS,
  BAITS,
  BOOSTS,
  RARITIES,
  FISH_SPECIES,
  xpNeededForLevel,
  ensureProfile,
  getBaitInventory,
  getActiveBuffs,
  goFish,
  sellAllFish,
  switchBiome,
  equipBait,
  buyShopItem,
  getFishDex,
  getTopFishers
};
