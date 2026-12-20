'use strict';

const crypto = require('crypto');
const db = require('../database/db');
const eco = require('../database/economy');

db.exec(`
  CREATE TABLE IF NOT EXISTS gzw_farm_profiles (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    unlockedPlots INTEGER NOT NULL DEFAULT 3,
    totalHarvests INTEGER NOT NULL DEFAULT 0,
    totalEarned INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guildId, userId)
  );
  CREATE TABLE IF NOT EXISTS gzw_farm_plots (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    plotIndex INTEGER NOT NULL,
    cropId TEXT NOT NULL,
    plantedAt INTEGER NOT NULL,
    readyAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId, plotIndex)
  );
  CREATE TABLE IF NOT EXISTS gzw_tiko_bag (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    fortuneCookies INTEGER NOT NULL DEFAULT 1,
    lootboxes INTEGER NOT NULL DEFAULT 0,
    auraPoints INTEGER NOT NULL DEFAULT 0,
    auraSent INTEGER NOT NULL DEFAULT 0,
    lastFreeCookieAt INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guildId, userId)
  );
`);

const MAX_PLOTS = 6;
const PLOT_UNLOCK_COSTS = { 4: 500, 5: 1200, 6: 2500 };

const CROPS = {
  wheat: { id: 'wheat', name: 'Lúa Mì Vàng', emoji: '🌾', cost: 40, reward: 95, growMin: 15, cookieChance: 0.12, boxChance: 0.03 },
  carrot: { id: 'carrot', name: 'Cà Rốt Giòn', emoji: '🥕', cost: 90, reward: 210, growMin: 30, cookieChance: 0.18, boxChance: 0.05 },
  strawberry: { id: 'strawberry', name: 'Dâu Tây Ngọt', emoji: '🍓', cost: 180, reward: 430, growMin: 60, cookieChance: 0.25, boxChance: 0.1 },
  sunflower: { id: 'sunflower', name: 'Hoa Hướng Dương', emoji: '🌻', cost: 320, reward: 780, growMin: 120, cookieChance: 0.35, boxChance: 0.16 },
  ginseng: { id: 'ginseng', name: 'Nhân Sâm Cổ Đại', emoji: '🪴', cost: 600, reward: 1500, growMin: 240, cookieChance: 0.5, boxChance: 0.28 },
  diamond_tree: { id: 'diamond_tree', name: 'Cây Kim Cương Zeus', emoji: '💎', cost: 1200, reward: 3200, growMin: 480, cookieChance: 0.75, boxChance: 0.5 }
};

const FORTUNE_QUOTES = [
  'Vận may đang mỉm cười với bạn — hôm nay là ngày tuyệt vời để bắt đầu điều mới!',
  'Một bất ngờ ngọt ngào sẽ tìm đến bạn trước khi tuần này khép lại.',
  'Kiên nhẫn một chút nữa thôi, thành quả lớn nhất đang ở ngay phía trước.',
  'Năng lượng tích cực của bạn đang thu hút những người bạn cực kỳ đáng tin cậy.',
  'Đừng ngại thử sức — lần này trực giác của bạn hoàn toàn chính xác!',
  'Hôm nay nên tự thưởng cho bản thân một ly trà sữa hoặc một giấc ngủ thật ngon.',
  'Tài lộc gõ cửa: một cơ hội kiếm Zeus Coin cực hời sắp xuất hiện!',
  'Mọi nỗ lực thầm lặng của bạn đều đang được vũ trụ ghi nhận.',
  'Cười nhiều hơn một chút, mọi chuyện rắc rối sẽ tự khắc nhẹ tênh.',
  'Một cuộc trò chuyện bất ngờ hôm nay có thể mang lại niềm vui lớn cho bạn.'
];

const DISCUSSION_TOPICS = [
  'Nếu được chọn sống trong thế giới của một tựa game hoặc bộ anime bất kỳ, bạn sẽ chọn thế giới nào?',
  'Món ăn nào bạn có thể ăn liên tục 7 ngày mà không thấy ngán?',
  'Kỷ niệm đáng nhớ nhất của bạn trên Discord từ trước đến giờ là gì?',
  'Nếu có 1 tỷ nhưng bắt buộc phải tiêu hết trong 24 giờ (không được gửi tiết kiệm/mua đất), bạn sẽ mua gì?',
  'Bạn thuộc team thức khuya cày game hay team ngủ sớm dậy sớm?',
  'Siêu năng lực nào nghe có vẻ bình thường nhưng ngoài đời lại cực kỳ hữu ích?',
  'Bài hát nào mỗi lần nghe lại khiến bạn thấy chill hoặc nhớ về một kỷ niệm cũ?',
  'Nếu được quay lại quá khứ nói với bản thân 5 năm trước đúng 1 câu, bạn sẽ nói gì?',
  'Thể loại game nào bạn chơi dở nhất nhưng vẫn rất thích chơi cùng bạn bè?',
  'Mùa nào trong năm bạn thích nhất và vì sao?',
  'Bạn thích đi du lịch biển, lên núi săn mây hay ở nhà bật điều hoà chơi game?',
  'Nếu cả server GZW cùng đi ăn lẩu, bạn nghĩ ai sẽ là người gắp nhanh nhất?'
];

const AURA_GIFTS = {
  spark: { id: 'spark', name: 'Tia Sáng Aura', emoji: '✨', cost: 100, aura: 15 },
  star: { id: 'star', name: 'Ngôi Sao May Mắn', emoji: '🌟', cost: 300, aura: 50 },
  crystal: { id: 'crystal', name: 'Pha Lê Hào Quang', emoji: '💎', cost: 700, aura: 130 },
  crown: { id: 'crown', name: 'Vương Miện Tối Thượng', emoji: '👑', cost: 1500, aura: 320 }
};

const FORTUNE_COOKIE_PRICE = 150;
const LOOTBOX_PRICE = 500;
const FREE_COOKIE_COOLDOWN_MS = 6 * 3600_000;

function ensureFarmProfile(guildId, userId) {
  db.prepare('INSERT OR IGNORE INTO gzw_farm_profiles (guildId, userId) VALUES (?, ?)').run(guildId, userId);
  return db.prepare('SELECT * FROM gzw_farm_profiles WHERE guildId = ? AND userId = ?').get(guildId, userId);
}

function ensureTikoBag(guildId, userId) {
  db.prepare('INSERT OR IGNORE INTO gzw_tiko_bag (guildId, userId) VALUES (?, ?)').run(guildId, userId);
  return db.prepare('SELECT * FROM gzw_tiko_bag WHERE guildId = ? AND userId = ?').get(guildId, userId);
}

function getFarmState(guildId, userId) {
  const profile = ensureFarmProfile(guildId, userId);
  const rows = db.prepare('SELECT * FROM gzw_farm_plots WHERE guildId = ? AND userId = ? ORDER BY plotIndex ASC').all(guildId, userId);
  const byIdx = new Map(rows.map((r) => [r.plotIndex, r]));
  const plots = [];
  for (let i = 1; i <= profile.unlockedPlots; i++) {
    const p = byIdx.get(i) || null;
    plots.push({
      plotIndex: i,
      crop: p ? CROPS[p.cropId] || null : null,
      plantedAt: p?.plantedAt || 0,
      readyAt: p?.readyAt || 0
    });
  }
  return { profile, plots };
}

function plantCrop(guildId, userId, cropId, count = 1) {
  const crop = CROPS[cropId];
  if (!crop) return { ok: false, error: 'Loại cây trồng không hợp lệ.' };

  const { profile, plots } = getFarmState(guildId, userId);
  const emptyPlots = plots.filter((p) => !p.crop);
  if (!emptyPlots.length) {
    return { ok: false, error: `Tất cả **${profile.unlockedPlots}** ô đất của bạn đều đang trồng cây. Hãy thu hoạch hoặc mở khoá thêm ô đất!` };
  }

  const toPlant = emptyPlots.slice(0, Math.max(1, Math.min(count, emptyPlots.length)));
  const totalCost = crop.cost * toPlant.length;
  const wallet = eco.getWallet(guildId, userId);
  if (wallet.balance < totalCost) {
    return { ok: false, error: `Bạn cần **${totalCost.toLocaleString('vi-VN')}** Zeus Coin để gieo ${toPlant.length} ô **${crop.name}** (hiện có **${wallet.balance.toLocaleString('vi-VN')}**).` };
  }

  const now = Date.now();
  const readyAt = now + crop.growMin * 60_000;
  const spent = eco.spendCoins(guildId, userId, totalCost, 'farm', `plant:${crop.id}x${toPlant.length}`);
  if (!spent.ok) return { ok: false, error: 'Số dư Zeus Coin không đủ.' };
  const ins = db.prepare(`
    INSERT OR REPLACE INTO gzw_farm_plots (guildId, userId, plotIndex, cropId, plantedAt, readyAt)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  for (const p of toPlant) {
    ins.run(guildId, userId, p.plotIndex, crop.id, now, readyAt);
  }

  return { ok: true, crop, plantedCount: toPlant.length, totalCost, readyAt };
}

function harvestFarm(guildId, userId) {
  const now = Date.now();
  const rows = db.prepare('SELECT * FROM gzw_farm_plots WHERE guildId = ? AND userId = ? AND readyAt <= ? ORDER BY plotIndex ASC')
    .all(guildId, userId, now);
  if (!rows.length) {
    const next = db.prepare('SELECT MIN(readyAt) AS nextAt FROM gzw_farm_plots WHERE guildId = ? AND userId = ?').get(guildId, userId);
    return { ok: false, nextReadyAt: next?.nextAt || 0 };
  }

  let totalCoins = 0;
  let bonusCookies = 0;
  let bonusBoxes = 0;
  const harvested = [];

  const del = db.prepare('DELETE FROM gzw_farm_plots WHERE guildId = ? AND userId = ? AND plotIndex = ?');
  for (const r of rows) {
    const crop = CROPS[r.cropId];
    del.run(guildId, userId, r.plotIndex);
    if (!crop) continue;
    totalCoins += crop.reward;
    if (Math.random() < crop.cookieChance) bonusCookies += 1;
    if (Math.random() < crop.boxChance) bonusBoxes += 1;
    harvested.push(crop);
  }

  ensureFarmProfile(guildId, userId);
  db.prepare(`
    UPDATE gzw_farm_profiles
    SET totalHarvests = totalHarvests + ?, totalEarned = totalEarned + ?
    WHERE guildId = ? AND userId = ?
  `).run(harvested.length, totalCoins, guildId, userId);

  if (totalCoins > 0) eco.addCoins(guildId, userId, totalCoins, `farm.harvest:${harvested.length}`);
  if (bonusCookies > 0 || bonusBoxes > 0) {
    ensureTikoBag(guildId, userId);
    db.prepare(`
      UPDATE gzw_tiko_bag
      SET fortuneCookies = fortuneCookies + ?, lootboxes = lootboxes + ?
      WHERE guildId = ? AND userId = ?
    `).run(bonusCookies, bonusBoxes, guildId, userId);
  }

  return { ok: true, harvested, totalCoins, bonusCookies, bonusBoxes };
}

function unlockNextPlot(guildId, userId) {
  const profile = ensureFarmProfile(guildId, userId);
  if (profile.unlockedPlots >= MAX_PLOTS) {
    return { ok: false, error: `Nông trại của bạn đã mở tối đa **${MAX_PLOTS}/${MAX_PLOTS}** ô đất!` };
  }
  const nextPlot = profile.unlockedPlots + 1;
  const cost = PLOT_UNLOCK_COSTS[nextPlot] || 2500;
  const wallet = eco.getWallet(guildId, userId);
  if (wallet.balance < cost) {
    return { ok: false, error: `Cần **${cost.toLocaleString('vi-VN')}** Zeus Coin để mở ô đất #${nextPlot} (hiện có **${wallet.balance.toLocaleString('vi-VN')}**).` };
  }
  const spent = eco.spendCoins(guildId, userId, cost, 'farm', `unlock:${nextPlot}`);
  if (!spent.ok) return { ok: false, error: 'Số dư Zeus Coin không đủ.' };
  db.prepare('UPDATE gzw_farm_profiles SET unlockedPlots = ? WHERE guildId = ? AND userId = ?').run(nextPlot, guildId, userId);
  return { ok: true, unlockedPlots: nextPlot, cost };
}

function openFortuneCookie(guildId, userId, { buyIfEmpty = false } = {}) {
  const bag = ensureTikoBag(guildId, userId);
  const now = Date.now();
  let source = 'bag';

  if (bag.fortuneCookies > 0) {
    db.prepare('UPDATE gzw_tiko_bag SET fortuneCookies = fortuneCookies - 1 WHERE guildId = ? AND userId = ?').run(guildId, userId);
  } else if (now - bag.lastFreeCookieAt >= FREE_COOKIE_COOLDOWN_MS) {
    source = 'free';
    db.prepare('UPDATE gzw_tiko_bag SET lastFreeCookieAt = ? WHERE guildId = ? AND userId = ?').run(now, guildId, userId);
  } else if (buyIfEmpty) {
    const wallet = eco.getWallet(guildId, userId);
    if (wallet.balance < FORTUNE_COOKIE_PRICE) {
      return { ok: false, error: `Bạn hết Bánh Quy May Mắn và cần **${FORTUNE_COOKIE_PRICE}** Zeus Coin để mua thêm.` };
    }
    source = 'bought';
    const spent = eco.spendCoins(guildId, userId, FORTUNE_COOKIE_PRICE, 'tiko', 'fortune.buy');
    if (!spent.ok) return { ok: false, error: 'Số dư Zeus Coin không đủ.' };
  } else {
    const nextFreeAt = bag.lastFreeCookieAt + FREE_COOKIE_COOLDOWN_MS;
    return { ok: false, nextFreeAt, error: `Bạn đã hết Bánh Quy May Mắn! Nhận miễn phí tiếp theo <t:${Math.floor(nextFreeAt / 1000)}:R> hoặc chọn \`mua-neu-het: True\` (${FORTUNE_COOKIE_PRICE} Coin).` };
  }

  const quote = FORTUNE_QUOTES[crypto.randomInt(FORTUNE_QUOTES.length)];
  const roll = Math.random();
  let bonusCoin = 0;
  let bonusAura = 0;
  let bonusBox = 0;

  if (roll < 0.08) {
    bonusBox = 1;
    bonusCoin = 200;
  } else if (roll < 0.35) {
    bonusAura = crypto.randomInt(10, 31);
    bonusCoin = crypto.randomInt(80, 181);
  } else {
    bonusCoin = crypto.randomInt(60, 260);
  }

  if (bonusCoin > 0) eco.addCoins(guildId, userId, bonusCoin, 'tiko.fortune.reward');
  if (bonusAura > 0 || bonusBox > 0) {
    db.prepare('UPDATE gzw_tiko_bag SET auraPoints = auraPoints + ?, lootboxes = lootboxes + ? WHERE guildId = ? AND userId = ?')
      .run(bonusAura, bonusBox, guildId, userId);
  }

  const updated = ensureTikoBag(guildId, userId);
  return { ok: true, source, quote, bonusCoin, bonusAura, bonusBox, remainingCookies: updated.fortuneCookies };
}

function openLootbox(guildId, userId, { buyIfEmpty = false } = {}) {
  const bag = ensureTikoBag(guildId, userId);
  let source = 'bag';

  if (bag.lootboxes > 0) {
    db.prepare('UPDATE gzw_tiko_bag SET lootboxes = lootboxes - 1 WHERE guildId = ? AND userId = ?').run(guildId, userId);
  } else if (buyIfEmpty) {
    const wallet = eco.getWallet(guildId, userId);
    if (wallet.balance < LOOTBOX_PRICE) {
      return { ok: false, error: `Bạn chưa có Rương Kho Báu nào và cần **${LOOTBOX_PRICE}** Zeus Coin để mua 1 rương.` };
    }
    source = 'bought';
    const spent = eco.spendCoins(guildId, userId, LOOTBOX_PRICE, 'tiko', 'lootbox.buy');
    if (!spent.ok) return { ok: false, error: 'Số dư Zeus Coin không đủ.' };
  } else {
    return { ok: false, error: `Bạn chưa có Rương Kho Báu nào! Hãy thu hoạch nông trại hoặc chọn \`mua-neu-het: True\` (${LOOTBOX_PRICE} Coin/rương).` };
  }

  const roll = Math.random();
  let tier;
  let coins = 0;
  let cookies = 0;
  let aura = 0;

  if (roll < 0.05) {
    tier = { name: 'MYTHIC', emoji: '🌈', color: 0xf59e0b };
    coins = crypto.randomInt(2500, 5001);
    cookies = 3;
    aura = 120;
  } else if (roll < 0.2) {
    tier = { name: 'EPIC', emoji: '💜', color: 0xa855f7 };
    coins = crypto.randomInt(1000, 2001);
    cookies = 2;
    aura = 50;
  } else if (roll < 0.55) {
    tier = { name: 'RARE', emoji: '💙', color: 0x3b82f6 };
    coins = crypto.randomInt(500, 951);
    cookies = 1;
    aura = 20;
  } else {
    tier = { name: 'COMMON', emoji: '📦', color: 0x64748b };
    coins = crypto.randomInt(200, 481);
    cookies = 1;
    aura = 5;
  }

  eco.addCoins(guildId, userId, coins, `tiko.lootbox.${tier.name.toLowerCase()}`);
  db.prepare('UPDATE gzw_tiko_bag SET fortuneCookies = fortuneCookies + ?, auraPoints = auraPoints + ? WHERE guildId = ? AND userId = ?')
    .run(cookies, aura, guildId, userId);

  const updated = ensureTikoBag(guildId, userId);
  return { ok: true, source, tier, coins, cookies, aura, remainingBoxes: updated.lootboxes };
}

function sendAuraGift(guildId, fromUserId, toUserId, giftId) {
  if (fromUserId === toUserId) return { ok: false, error: 'Bạn không thể tự tặng Aura cho chính mình!' };
  const gift = AURA_GIFTS[giftId];
  if (!gift) return { ok: false, error: 'Gói quà Aura không hợp lệ.' };

  const wallet = eco.getWallet(guildId, fromUserId);
  if (wallet.balance < gift.cost) {
    return { ok: false, error: `Bạn cần **${gift.cost.toLocaleString('vi-VN')}** Zeus Coin để tặng **${gift.name}** (hiện có **${wallet.balance.toLocaleString('vi-VN')}**).` };
  }

  const spent = eco.spendCoins(guildId, fromUserId, gift.cost, 'tiko', `aura.gift:${gift.id}:${toUserId}`);
  if (!spent.ok) return { ok: false, error: 'Số dư Zeus Coin không đủ.' };
  ensureTikoBag(guildId, fromUserId);
  ensureTikoBag(guildId, toUserId);
  db.prepare('UPDATE gzw_tiko_bag SET auraSent = auraSent + ? WHERE guildId = ? AND userId = ?').run(gift.aura, guildId, fromUserId);
  db.prepare('UPDATE gzw_tiko_bag SET auraPoints = auraPoints + ? WHERE guildId = ? AND userId = ?').run(gift.aura, guildId, toUserId);

  const receiverBag = ensureTikoBag(guildId, toUserId);
  return { ok: true, gift, receiverAura: receiverBag.auraPoints };
}

function computeNetWorth(guildId, userId) {
  const wallet = eco.getWallet(guildId, userId);
  const inv = eco.getInventory(guildId, userId);
  const invValue = inv.reduce((sum, r) => sum + (Number(r.item?.price) || 0), 0);

  const { profile, plots } = getFarmState(guildId, userId);
  let farmValue = 0;
  for (let p = 4; p <= profile.unlockedPlots; p++) farmValue += PLOT_UNLOCK_COSTS[p] || 0;
  for (const pl of plots) {
    if (pl.crop) farmValue += pl.crop.cost;
  }

  const bag = ensureTikoBag(guildId, userId);
  const bagValue = bag.fortuneCookies * FORTUNE_COOKIE_PRICE + bag.lootboxes * LOOTBOX_PRICE + bag.auraPoints * 5;

  let relicValue = 0;
  try {
    const exp = require('./explore');
    const relicBag = exp.getBag(guildId, userId);
    relicValue = relicBag.reduce((s, i) => s + i.qty * (i.relic?.value || 0), 0);
  } catch { /* bỏ qua */ }

  const total = Number(wallet.balance || 0) + invValue + farmValue + bagValue + relicValue;
  return {
    total,
    coins: Number(wallet.balance || 0),
    invValue,
    farmValue,
    bagValue,
    relicValue,
    auraPoints: bag.auraPoints,
    fortuneCookies: bag.fortuneCookies,
    lootboxes: bag.lootboxes
  };
}

function pickDiscussionTopic() {
  return DISCUSSION_TOPICS[crypto.randomInt(DISCUSSION_TOPICS.length)];
}

module.exports = {
  MAX_PLOTS,
  PLOT_UNLOCK_COSTS,
  CROPS,
  AURA_GIFTS,
  FORTUNE_COOKIE_PRICE,
  LOOTBOX_PRICE,
  DISCUSSION_TOPICS,
  ensureFarmProfile,
  ensureTikoBag,
  getFarmState,
  plantCrop,
  harvestFarm,
  unlockNextPlot,
  openFortuneCookie,
  openLootbox,
  sendAuraGift,
  computeNetWorth,
  pickDiscussionTopic
};
