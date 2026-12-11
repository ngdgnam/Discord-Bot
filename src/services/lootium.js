'use strict';

const db = require('../database/db');
const eco = require('../database/economy');

const WORK_COOLDOWN_MS = 30 * 60_000; // 30 phút
const ROB_COOLDOWN_MS = 20 * 60_000;  // 20 phút
const LOTTERY_TICKET_PRICE = 100;

const workCooldowns = new Map();
const robCooldowns = new Map();

const WORK_JOBS = [
  '💻 Fix bug cho VPS GZW',
  '🎧 Làm DJ trong phòng Voice',
  '📦 Giao hàng cho GZW Store',
  '🎨 Thiết kế banner cho cộng đồng',
  '🛡️ Tuần tra chống spam server',
  '☕ Pha cà phê cho dàn Admin',
  '🎮 Kéo rank cho đồng đội GZW'
];

// ==================== WORK & ROB ====================

function doWork(guildId, userId) {
  const key = `${guildId}:${userId}`;
  const now = Date.now();
  const last = workCooldowns.get(key) || 0;
  if (now - last < WORK_COOLDOWN_MS) {
    return { ok: false, error: 'COOLDOWN', nextAt: last + WORK_COOLDOWN_MS };
  }
  workCooldowns.set(key, now);
  const job = WORK_JOBS[Math.floor(Math.random() * WORK_JOBS.length)];
  const earned = 80 + Math.floor(Math.random() * 171); // 80 - 250 coin
  eco.addCoins(guildId, userId, earned, 'work', job, `work:${now}:${userId}`);
  const wallet = eco.getWallet(guildId, userId);
  return { ok: true, job, earned, balance: wallet.balance };
}

function doRob(guildId, actorId, targetId) {
  if (actorId === targetId) return { ok: false, error: 'SELF' };
  const key = `${guildId}:${actorId}`;
  const now = Date.now();
  const last = robCooldowns.get(key) || 0;
  if (now - last < ROB_COOLDOWN_MS) {
    return { ok: false, error: 'COOLDOWN', nextAt: last + ROB_COOLDOWN_MS };
  }

  const actorWallet = eco.getWallet(guildId, actorId);
  const targetWallet = eco.getWallet(guildId, targetId);
  if (targetWallet.balance < 150) {
    return { ok: false, error: 'TARGET_POOR', targetBalance: targetWallet.balance };
  }
  if (actorWallet.balance < 100) {
    return { ok: false, error: 'ACTOR_POOR', balance: actorWallet.balance };
  }

  robCooldowns.set(key, now);
  const success = Math.random() < 0.45;
  if (success) {
    const maxSteal = Math.min(800, Math.floor(targetWallet.balance * 0.25));
    const stolen = Math.max(50, Math.floor(Math.random() * Math.max(50, maxSteal)) + 1);
    eco.spendCoins(guildId, targetId, stolen, 'rob_victim', `Bị ${actorId} cướp`, `rob:v:${now}:${actorId}`);
    eco.addCoins(guildId, actorId, stolen, 'rob_win', `Cướp của ${targetId}`, `rob:w:${now}:${actorId}`);
    return { ok: true, success: true, amount: stolen, balance: eco.getWallet(guildId, actorId).balance };
  }

  const fine = Math.min(actorWallet.balance, Math.max(50, Math.floor(actorWallet.balance * 0.12)));
  eco.spendCoins(guildId, actorId, fine, 'rob_fine', `Bị bắt khi cướp ${targetId}`, `rob:f:${now}:${actorId}`);
  return { ok: true, success: false, amount: fine, balance: eco.getWallet(guildId, actorId).balance };
}

// ==================== REDEEM CODES ====================

function createCode(guildId, { code, coins = 0, itemId = null, maxUses = 0, createdBy }) {
  const cleanCode = String(code || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!cleanCode || cleanCode.length > 32) return { ok: false, error: 'INVALID_CODE' };
  const existing = db.prepare('SELECT 1 FROM loot_codes WHERE guildId = ? AND code = ? COLLATE NOCASE').get(guildId, cleanCode);
  if (existing) return { ok: false, error: 'EXISTS' };
  db.prepare(`
    INSERT INTO loot_codes (guildId, code, coins, itemId, maxUses, usedCount, createdBy, createdAt)
    VALUES (?, ?, ?, ?, ?, 0, ?, ?)
  `).run(guildId, cleanCode, Math.max(0, Number(coins) || 0), itemId || null, Math.max(0, Number(maxUses) || 0), createdBy, Date.now());
  return { ok: true, code: getCode(guildId, cleanCode) };
}

function getCode(guildId, code) {
  return db.prepare('SELECT * FROM loot_codes WHERE guildId = ? AND code = ? COLLATE NOCASE').get(guildId, String(code || '').trim()) || null;
}

function listCodes(guildId) {
  return db.prepare('SELECT * FROM loot_codes WHERE guildId = ? ORDER BY createdAt DESC').all(guildId);
}

function editCode(guildId, code, { coins, maxUses }) {
  const cur = getCode(guildId, code);
  if (!cur) return null;
  db.prepare('UPDATE loot_codes SET coins = ?, maxUses = ? WHERE guildId = ? AND code = ? COLLATE NOCASE')
    .run(
      coins !== null && coins !== undefined ? Math.max(0, Number(coins)) : cur.coins,
      maxUses !== null && maxUses !== undefined ? Math.max(0, Number(maxUses)) : cur.maxUses,
      guildId,
      cur.code
    );
  return getCode(guildId, cur.code);
}

function deleteCode(guildId, code) {
  const cur = getCode(guildId, code);
  if (!cur) return false;
  db.prepare('DELETE FROM loot_codes WHERE guildId = ? AND code = ? COLLATE NOCASE').run(guildId, cur.code);
  db.prepare('DELETE FROM loot_code_claims WHERE guildId = ? AND code = ? COLLATE NOCASE').run(guildId, cur.code);
  return true;
}

function redeemCode(guildId, userId, rawCode) {
  const rec = getCode(guildId, rawCode);
  if (!rec) return { ok: false, error: 'NOT_FOUND' };
  if (rec.maxUses > 0 && rec.usedCount >= rec.maxUses) return { ok: false, error: 'EXHAUSTED' };
  const claimed = db.prepare('SELECT 1 FROM loot_code_claims WHERE guildId = ? AND code = ? COLLATE NOCASE AND userId = ?').get(guildId, rec.code, userId);
  if (claimed) return { ok: false, error: 'ALREADY_CLAIMED' };

  db.transaction(() => {
    db.prepare('INSERT INTO loot_code_claims (guildId, code, userId, claimedAt) VALUES (?, ?, ?, ?)').run(guildId, rec.code, userId, Date.now());
    db.prepare('UPDATE loot_codes SET usedCount = usedCount + 1 WHERE guildId = ? AND code = ? COLLATE NOCASE').run(guildId, rec.code);
  })();

  if (rec.coins > 0) {
    eco.addCoins(guildId, userId, rec.coins, 'redeem_code', `Code ${rec.code}`, `code:${rec.code}:${userId}`);
  }
  let item = null;
  if (rec.itemId) {
    item = getItemById(rec.itemId);
    if (item) addUserItem(guildId, userId, item.id, 1);
  }
  return { ok: true, code: rec.code, coins: rec.coins, item, balance: eco.getWallet(guildId, userId).balance };
}

// ==================== CUSTOM RARITIES & ITEMS & GACHA ====================

function upsertRarity(guildId, { name, chance, color = '#7c3aed' }) {
  const cleanName = String(name || '').trim().slice(0, 40);
  const safeChance = Math.max(0.1, Math.min(100, Number(chance) || 10));
  const safeColor = /^#[0-9a-f]{6}$/i.test(String(color || '').trim()) ? String(color).trim() : '#7c3aed';
  db.prepare(`
    INSERT INTO loot_rarities (guildId, name, chance, color, createdAt)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (guildId, name COLLATE NOCASE) DO UPDATE SET
      chance = excluded.chance,
      color = excluded.color
  `).run(guildId, cleanName, safeChance, safeColor, Date.now());
  return db.prepare('SELECT * FROM loot_rarities WHERE guildId = ? AND name = ? COLLATE NOCASE').get(guildId, cleanName);
}

function listRarities(guildId) {
  return db.prepare('SELECT * FROM loot_rarities WHERE guildId = ? ORDER BY chance DESC').all(guildId);
}

function deleteRarity(guildId, name) {
  return db.prepare('DELETE FROM loot_rarities WHERE guildId = ? AND name = ? COLLATE NOCASE').run(guildId, String(name || '').trim()).changes > 0;
}

function createItem(guildId, { name, rarity, value = 100, emoji = '🎁', description = '' }) {
  const cleanName = String(name || '').trim().slice(0, 60);
  const existing = getItemByName(guildId, cleanName);
  if (existing) return { ok: false, error: 'EXISTS' };
  const info = db.prepare(`
    INSERT INTO loot_items (guildId, name, rarity, value, emoji, description, createdAt)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(guildId, cleanName, String(rarity || 'Common').trim(), Math.max(1, Number(value) || 100), String(emoji || '🎁').slice(0, 8), String(description || '').slice(0, 200), Date.now());
  return { ok: true, item: getItemById(info.lastInsertRowid) };
}

function editItem(guildId, name, { rarity, value, emoji, description }) {
  const cur = getItemByName(guildId, name);
  if (!cur) return null;
  db.prepare('UPDATE loot_items SET rarity = ?, value = ?, emoji = ?, description = ? WHERE id = ?')
    .run(
      rarity !== null && rarity !== undefined ? String(rarity).trim() : cur.rarity,
      value !== null && value !== undefined ? Math.max(1, Number(value)) : cur.value,
      emoji !== null && emoji !== undefined ? String(emoji).slice(0, 8) : cur.emoji,
      description !== null && description !== undefined ? String(description).slice(0, 200) : cur.description,
      cur.id
    );
  return getItemById(cur.id);
}

function deleteItem(guildId, name) {
  const cur = getItemByName(guildId, name);
  if (!cur) return false;
  db.prepare('DELETE FROM loot_items WHERE id = ?').run(cur.id);
  db.prepare('DELETE FROM loot_user_items WHERE itemId = ?').run(cur.id);
  return true;
}

function getItemById(id) {
  return db.prepare('SELECT * FROM loot_items WHERE id = ?').get(id) || null;
}

function getItemByName(guildId, name) {
  return db.prepare('SELECT * FROM loot_items WHERE guildId = ? AND name = ? COLLATE NOCASE').get(guildId, String(name || '').trim()) || null;
}

function listItems(guildId) {
  return db.prepare('SELECT * FROM loot_items WHERE guildId = ? ORDER BY value DESC, name ASC').all(guildId);
}

function addUserItem(guildId, userId, itemId, qty = 1) {
  const n = Math.max(1, Number(qty) || 1);
  db.prepare(`
    INSERT INTO loot_user_items (guildId, userId, itemId, qty, updatedAt)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (guildId, userId, itemId) DO UPDATE SET
      qty = qty + excluded.qty,
      updatedAt = excluded.updatedAt
  `).run(guildId, userId, itemId, n, Date.now());
}

function removeUserItem(guildId, userId, itemId, qty = 1) {
  const n = Math.max(1, Number(qty) || 1);
  const row = db.prepare('SELECT qty FROM loot_user_items WHERE guildId = ? AND userId = ? AND itemId = ?').get(guildId, userId, itemId);
  if (!row || row.qty < n) return false;
  if (row.qty === n) {
    db.prepare('DELETE FROM loot_user_items WHERE guildId = ? AND userId = ? AND itemId = ?').run(guildId, userId, itemId);
  } else {
    db.prepare('UPDATE loot_user_items SET qty = qty - ?, updatedAt = ? WHERE guildId = ? AND userId = ? AND itemId = ?')
      .run(n, Date.now(), guildId, userId, itemId);
  }
  return true;
}

function getUserBag(guildId, userId) {
  return db.prepare(`
    SELECT ui.qty, i.*
    FROM loot_user_items ui
    JOIN loot_items i ON i.id = ui.itemId
    WHERE ui.guildId = ? AND ui.userId = ? AND ui.qty > 0
    ORDER BY i.value DESC, i.name ASC
  `).all(guildId, userId);
}

function rollCustomGacha(guildId) {
  const items = listItems(guildId);
  if (!items.length) return null;
  const rarities = listRarities(guildId);
  const chanceMap = new Map(rarities.map((r) => [r.name.toLowerCase(), Number(r.chance) || 10]));

  const weighted = items.map((item) => ({
    item,
    weight: chanceMap.get(String(item.rarity || '').toLowerCase()) || 10
  }));
  const totalWeight = weighted.reduce((s, x) => s + x.weight, 0);
  let r = Math.random() * totalWeight;
  for (const w of weighted) {
    r -= w.weight;
    if (r <= 0) return w.item;
  }
  return weighted[weighted.length - 1].item;
}

// ==================== LOTTERY ====================

function getCurrentLotteryRound(guildId) {
  const row = db.prepare('SELECT MAX(roundId) AS m FROM loot_lottery WHERE guildId = ?').get(guildId);
  return Math.max(1, Number(row?.m) || 1);
}

function buyLotteryTickets(guildId, userId, count = 1) {
  const n = Math.max(1, Math.min(50, Number(count) || 1));
  const cost = n * LOTTERY_TICKET_PRICE;
  const spent = eco.spendCoins(guildId, userId, cost, 'lottery', `Mua ${n} vé xổ số`);
  if (!spent.ok) return { ok: false, error: 'NO_COINS', cost, balance: spent.balance };

  const roundId = getCurrentLotteryRound(guildId);
  db.prepare(`
    INSERT INTO loot_lottery (guildId, roundId, userId, tickets, updatedAt)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (guildId, roundId, userId) DO UPDATE SET
      tickets = tickets + excluded.tickets,
      updatedAt = excluded.updatedAt
  `).run(guildId, roundId, userId, n, Date.now());

  const stats = getLotteryStats(guildId, roundId);
  return { ok: true, roundId, bought: n, cost, balance: spent.balance, ...stats };
}

function getLotteryStats(guildId, roundId = null) {
  const rid = roundId || getCurrentLotteryRound(guildId);
  const rows = db.prepare('SELECT userId, tickets FROM loot_lottery WHERE guildId = ? AND roundId = ?').all(guildId, rid);
  const totalTickets = rows.reduce((s, r) => s + Number(r.tickets), 0);
  return { roundId: rid, entries: rows, totalTickets, pot: totalTickets * LOTTERY_TICKET_PRICE };
}

function drawLottery(guildId) {
  const stats = getLotteryStats(guildId);
  if (stats.totalTickets === 0) return { ok: false, error: 'EMPTY' };

  let pick = Math.floor(Math.random() * stats.totalTickets);
  let winnerId = stats.entries[0].userId;
  for (const e of stats.entries) {
    pick -= e.tickets;
    if (pick < 0) { winnerId = e.userId; break; }
  }
  const prize = stats.pot;
  eco.addCoins(guildId, winnerId, prize, 'lottery_win', `Trúng xổ số kỳ #${stats.roundId}`, `lottery:${guildId}:${stats.roundId}`);
  // Chuyển sang kỳ mới bằng cách xoá vé kỳ cũ và chèn marker kỳ mới nếu cần
  db.prepare('DELETE FROM loot_lottery WHERE guildId = ? AND roundId = ?').run(guildId, stats.roundId);
  return { ok: true, roundId: stats.roundId, winnerId, prize, totalTickets: stats.totalTickets };
}

// ==================== TRADES ====================

function createTrade(guildId, { fromUserId, toUserId, offerCoins = 0, requestCoins = 0, offerItemId = null, offerItemQty = 0 }) {
  if (fromUserId === toUserId) return { ok: false, error: 'SELF' };
  const info = db.prepare(`
    INSERT INTO loot_trades (guildId, fromUserId, toUserId, offerCoins, requestCoins, offerItemId, offerItemQty, status, createdAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)
  `).run(guildId, fromUserId, toUserId, Math.max(0, offerCoins), Math.max(0, requestCoins), offerItemId || null, Math.max(0, offerItemQty), Date.now());
  return { ok: true, trade: db.prepare('SELECT * FROM loot_trades WHERE id = ?').get(info.lastInsertRowid) };
}

function acceptTrade(guildId, tradeId, acceptorId) {
  const t = db.prepare('SELECT * FROM loot_trades WHERE guildId = ? AND id = ? AND status = ?').get(guildId, tradeId, 'pending');
  if (!t) return { ok: false, error: 'NOT_FOUND' };
  if (t.toUserId !== acceptorId) return { ok: false, error: 'NOT_RECIPIENT' };

  if (t.offerCoins > 0 && eco.getWallet(guildId, t.fromUserId).balance < t.offerCoins) {
    return { ok: false, error: 'SENDER_NO_COINS' };
  }
  if (t.requestCoins > 0 && eco.getWallet(guildId, t.toUserId).balance < t.requestCoins) {
    return { ok: false, error: 'RECEIVER_NO_COINS' };
  }
  if (t.offerItemId && t.offerItemQty > 0) {
    const okItem = removeUserItem(guildId, t.fromUserId, t.offerItemId, t.offerItemQty);
    if (!okItem) return { ok: false, error: 'SENDER_NO_ITEM' };
    addUserItem(guildId, t.toUserId, t.offerItemId, t.offerItemQty);
  }

  const ts = Date.now();
  if (t.offerCoins > 0) {
    eco.spendCoins(guildId, t.fromUserId, t.offerCoins, 'trade', `Trade #${t.id}`, `trade:out:${t.id}:${ts}`);
    eco.addCoins(guildId, t.toUserId, t.offerCoins, 'trade', `Trade #${t.id}`, `trade:in:${t.id}:${ts}`);
  }
  if (t.requestCoins > 0) {
    eco.spendCoins(guildId, t.toUserId, t.requestCoins, 'trade', `Trade #${t.id}`, `trade:reqout:${t.id}:${ts}`);
    eco.addCoins(guildId, t.fromUserId, t.requestCoins, 'trade', `Trade #${t.id}`, `trade:reqin:${t.id}:${ts}`);
  }

  db.prepare('UPDATE loot_trades SET status = ? WHERE id = ?').run('completed', t.id);
  return { ok: true, trade: t };
}

function cancelTrade(guildId, tradeId, actorId) {
  const t = db.prepare('SELECT * FROM loot_trades WHERE guildId = ? AND id = ? AND status = ?').get(guildId, tradeId, 'pending');
  if (!t) return { ok: false, error: 'NOT_FOUND' };
  if (t.fromUserId !== actorId && t.toUserId !== actorId) return { ok: false, error: 'FORBIDDEN' };
  db.prepare('UPDATE loot_trades SET status = ? WHERE id = ?').run('cancelled', t.id);
  return { ok: true, trade: t };
}

function getTopBalances(guildId, limit = 10) {
  return db.prepare('SELECT userId, balance FROM wallets WHERE guildId = ? AND balance > 0 ORDER BY balance DESC LIMIT ?').all(guildId, limit);
}

// ==================== MINI CACTPOT PAYOUT TABLE ====================

const CACTPOT_PAYOUT_MULT = {
  6: 10, 7: 2, 8: 3, 9: 2, 10: 1.5, 11: 1.2, 12: 1.2,
  13: 1, 14: 1, 15: 1.5, 16: 1, 17: 1.5, 18: 1.5,
  19: 1, 20: 2, 21: 2.5, 22: 1.5, 23: 3, 24: 5
};

function generateCactpotBoard() {
  const nums = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  for (let i = nums.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [nums[i], nums[j]] = [nums[j], nums[i]];
  }
  return nums;
}

/* ==================== Ghép vật phẩm (Item Merge) ==================== */
function createMergeRecipe(guildId, { resultName, itemAName, qtyA = 1, itemBName, qtyB = 1, costCoins = 0 }) {
  const result = getItemByName(guildId, resultName);
  const itemA = getItemByName(guildId, itemAName);
  const itemB = getItemByName(guildId, itemBName);
  if (!result || !itemA || !itemB) return { ok: false, error: 'ITEM_NOT_FOUND' };
  if (result.id === itemA.id || result.id === itemB.id) return { ok: false, error: 'SAME_RESULT' };

  const qA = Math.max(1, Number(qtyA) || 1);
  const qB = Math.max(1, Number(qtyB) || 1);
  const cost = Math.max(0, Number(costCoins) || 0);
  const now = Date.now();

  db.prepare(`
    INSERT INTO loot_merges (guildId, resultItemId, ingredientAId, qtyA, ingredientBId, qtyB, costCoins, createdAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(guildId, resultItemId) DO UPDATE SET
      ingredientAId = excluded.ingredientAId,
      qtyA = excluded.qtyA,
      ingredientBId = excluded.ingredientBId,
      qtyB = excluded.qtyB,
      costCoins = excluded.costCoins
  `).run(guildId, result.id, itemA.id, qA, itemB.id, qB, cost, now);

  return { ok: true, result, itemA, qtyA: qA, itemB, qtyB: qB, costCoins: cost };
}

function listMergeRecipes(guildId) {
  const rows = db.prepare('SELECT * FROM loot_merges WHERE guildId = ? ORDER BY id ASC').all(guildId);
  return rows.map((r) => ({
    ...r,
    result: getItemById(r.resultItemId),
    itemA: getItemById(r.ingredientAId),
    itemB: getItemById(r.ingredientBId)
  })).filter((r) => r.result && r.itemA && r.itemB);
}

const performMerge = db.transaction((guildId, userId, resultName) => {
  const result = getItemByName(guildId, resultName);
  if (!result) return { ok: false, error: 'ITEM_NOT_FOUND' };
  const recipe = db.prepare('SELECT * FROM loot_merges WHERE guildId = ? AND resultItemId = ?').get(guildId, result.id);
  if (!recipe) return { ok: false, error: 'RECIPE_NOT_FOUND' };

  const itemA = getItemById(recipe.ingredientAId);
  const itemB = getItemById(recipe.ingredientBId);
  if (!itemA || !itemB) return { ok: false, error: 'ITEM_NOT_FOUND' };

  if (recipe.ingredientAId === recipe.ingredientBId) {
    const needTotal = recipe.qtyA + recipe.qtyB;
    if (!removeUserItem(guildId, userId, recipe.ingredientAId, needTotal)) {
      return { ok: false, error: 'MISSING_INGREDIENTS', itemA, qtyA: needTotal };
    }
  } else {
    const bagA = db.prepare('SELECT qty FROM loot_user_items WHERE guildId = ? AND userId = ? AND itemId = ?').get(guildId, userId, recipe.ingredientAId)?.qty || 0;
    const bagB = db.prepare('SELECT qty FROM loot_user_items WHERE guildId = ? AND userId = ? AND itemId = ?').get(guildId, userId, recipe.ingredientBId)?.qty || 0;
    if (bagA < recipe.qtyA || bagB < recipe.qtyB) {
      return { ok: false, error: 'MISSING_INGREDIENTS', itemA, qtyA: recipe.qtyA, itemB, qtyB: recipe.qtyB };
    }
    removeUserItem(guildId, userId, recipe.ingredientAId, recipe.qtyA);
    removeUserItem(guildId, userId, recipe.ingredientBId, recipe.qtyB);
  }

  if (recipe.costCoins > 0) {
    const paid = eco.spendCoins(guildId, userId, recipe.costCoins, 'merge', `Ghép ${result.name}`);
    if (!paid.ok) throw new Error('INSUFFICIENT_COINS');
  }

  addUserItem(guildId, userId, result.id, 1);
  return { ok: true, result, itemA, qtyA: recipe.qtyA, itemB, qtyB: recipe.qtyB, costCoins: recipe.costCoins };
});

/* ==================== Quy đổi tiền tệ (Currency Exchange) ==================== */
function exchangeCurrency(guildId, userId, direction, amount) {
  const qty = Math.floor(Number(amount) || 0);
  if (qty <= 0) return { ok: false, error: 'INVALID_AMOUNT' };

  const char = db.prepare('SELECT spiritStones FROM veil_characters WHERE guildId = ? AND userId = ?').get(guildId, userId);
  if (!char) return { ok: false, error: 'NO_VEIL_CHAR' };

  if (direction === 'coin_to_stone') {
    const coinCost = qty * 100;
    const paid = eco.spendCoins(guildId, userId, coinCost, 'exchange', `Đổi ${qty} Zeus`);
    if (!paid.ok) return { ok: false, error: 'NOT_ENOUGH_COINS', need: coinCost, balance: paid.balance };
    db.prepare('UPDATE veil_characters SET spiritStones = spiritStones + ?, updatedAt = ? WHERE guildId = ? AND userId = ?')
      .run(qty, Date.now(), guildId, userId);
    return { ok: true, direction, stonesDelta: qty, coinsDelta: -coinCost, balance: paid.balance, spiritStones: char.spiritStones + qty };
  }

  if (direction === 'stone_to_coin') {
    if (char.spiritStones < qty) return { ok: false, error: 'NOT_ENOUGH_STONES', need: qty, spiritStones: char.spiritStones };
    const coinGain = qty * 80;
    db.prepare('UPDATE veil_characters SET spiritStones = spiritStones - ?, updatedAt = ? WHERE guildId = ? AND userId = ?')
      .run(qty, Date.now(), guildId, userId);
    const added = eco.addCoins(guildId, userId, coinGain, 'exchange', `Đổi ${qty} Zeus sang Coin`);
    return { ok: true, direction, stonesDelta: -qty, coinsDelta: coinGain, balance: added.balance, spiritStones: char.spiritStones - qty };
  }

  return { ok: false, error: 'INVALID_DIRECTION' };
}

/* ==================== Reset kinh tế server ==================== */
const resetGuildEconomy = db.transaction((guildId) => {
  const wallets = db.prepare('DELETE FROM wallets WHERE guildId = ?').run(guildId).changes;
  const bags = db.prepare('DELETE FROM loot_user_items WHERE guildId = ?').run(guildId).changes;
  const trades = db.prepare('DELETE FROM loot_trades WHERE guildId = ?').run(guildId).changes;
  return { wallets, bags, trades };
});

module.exports = {
  LOTTERY_TICKET_PRICE,
  CACTPOT_PAYOUT_MULT,
  doWork,
  doRob,
  createCode,
  getCode,
  listCodes,
  editCode,
  deleteCode,
  redeemCode,
  upsertRarity,
  listRarities,
  deleteRarity,
  createItem,
  editItem,
  deleteItem,
  getItemById,
  getItemByName,
  listItems,
  addUserItem,
  removeUserItem,
  getUserBag,
  rollCustomGacha,
  buyLotteryTickets,
  getLotteryStats,
  drawLottery,
  createTrade,
  acceptTrade,
  cancelTrade,
  getTopBalances,
  generateCactpotBoard,
  createMergeRecipe,
  listMergeRecipes,
  performMerge,
  exchangeCurrency,
  resetGuildEconomy
};
