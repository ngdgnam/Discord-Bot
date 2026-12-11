'use strict';

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.GZW_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-loot-')), 'bot.sqlite');
process.env.ERROR_WEBHOOK_URL = '';
process.env.BACKUP_WEBHOOK_URL = '';

const eco = require('../src/database/economy');
const loot = require('../src/services/lootium');
const coinCmd = require('../src/commands/core/coin');
const marketCmd = require('../src/commands/core/market');
const arcadeCmd = require('../src/commands/core/arcade');

const G = 'g-loot-1';

test('/coin, /market, and /arcade integrate all Lootium subcommands within Discord 25-option cap', () => {
  const coinJson = coinCmd.data.toJSON();
  assert.ok(coinJson.options.length <= 25);
  for (const name of ['limits', 'pause', 'work', 'rob', 'redeem', 'top', 'lottery', 'code', 'trade']) {
    assert.ok(coinJson.options.some((o) => o.name === name), `Thiếu /coin ${name}`);
  }

  const marketJson = marketCmd.data.toJSON();
  assert.ok(marketJson.options.length <= 25);
  for (const name of ['roles', 'buy', 'gacha', 'role-add', 'role-remove', 'rarity', 'item']) {
    assert.ok(marketJson.options.some((o) => o.name === name), `Thiếu /market ${name}`);
  }

  const arcadeJson = arcadeCmd.data.toJSON();
  assert.ok(arcadeJson.options.length <= 25);
  for (const name of ['coinflip', 'dungeon', 'cactpot', 'color', 'spin', 'count']) {
    assert.ok(arcadeJson.options.some((o) => o.name === name), `Thiếu /arcade ${name}`);
  }
});

test('Lootium engine: work, codes, rarities/items/gacha, lottery, trades & cactpot work end-to-end', () => {
  const w = loot.doWork(G, 'u1');
  assert.equal(w.ok, true);
  assert.ok(w.earned >= 80 && w.earned <= 250);

  // Rarities & Custom Items & Gacha
  const rar = loot.upsertRarity(G, { name: 'Mythic', chance: 5, color: '#f59e0b' });
  assert.equal(rar.name, 'Mythic');
  const createdItem = loot.createItem(G, { name: 'Kiếm Sói GZW', rarity: 'Mythic', value: 1000, emoji: '⚔️' });
  assert.equal(createdItem.ok, true);
  const dropped = loot.rollCustomGacha(G);
  assert.equal(dropped.name, 'Kiếm Sói GZW');

  // Redeem Code
  const c = loot.createCode(G, { code: 'GZW2026', coins: 500, itemId: createdItem.item.id, maxUses: 10, createdBy: 'admin' });
  assert.equal(c.ok, true);
  const redeemed = loot.redeemCode(G, 'u2', 'gzw2026');
  assert.equal(redeemed.ok, true);
  assert.equal(redeemed.coins, 500);
  assert.equal(loot.getUserBag(G, 'u2').length, 1);

  // Duplicate claim blocked
  assert.equal(loot.redeemCode(G, 'u2', 'GZW2026').error, 'ALREADY_CLAIMED');

  // Lottery
  eco.addCoins(G, 'u3', 500, 'test', 'seed');
  const ticketRes = loot.buyLotteryTickets(G, 'u3', 3);
  assert.equal(ticketRes.ok, true);
  assert.equal(ticketRes.pot, 300);
  const drawn = loot.drawLottery(G);
  assert.equal(drawn.ok, true);
  assert.equal(drawn.winnerId, 'u3');
  assert.equal(drawn.prize, 300);

  // Trade
  const tr = loot.createTrade(G, { fromUserId: 'u2', toUserId: 'u3', offerItemId: createdItem.item.id, offerItemQty: 1, requestCoins: 200 });
  assert.equal(tr.ok, true);
  const acc = loot.acceptTrade(G, tr.trade.id, 'u3');
  assert.equal(acc.ok, true);
  assert.equal(loot.getUserBag(G, 'u3').length, 1);

  // Cactpot board has 1..9 unique
  const board = loot.generateCactpotBoard();
  assert.deepEqual([...board].sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
});
