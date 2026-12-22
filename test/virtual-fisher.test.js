'use strict';

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.GZW_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-vfish-')), 'bot.sqlite');
process.env.ERROR_WEBHOOK_URL = '';
process.env.BACKUP_WEBHOOK_URL = '';

const wallet = require('../src/utils/walletAdapter');
const vf = require('../src/services/virtualFisher');
const fishingCmd = require('../src/commands/games/fishing');

test('virtualFisher: fish -> fishdex -> sell -> shop (rod/boat/bait/boost) -> biome -> top', () => {
  const G = 'g-vf-1';
  const U = 'u-vf-1';
  wallet.addCoins(G, U, 10000, 'test.seed');

  // Kiểm tra lệnh /fishing <= 25 options và giữ nguyên cast/bag
  const json = fishingCmd.data.toJSON();
  assert.ok(json.options.length <= 25);
  const subNames = json.options.map((o) => o.name);
  for (const s of ['fish', 'sell', 'fishdex', 'biome', 'bait', 'buffs', 'shop', 'top', 'cast', 'bag']) {
    assert.ok(subNames.includes(s), `thiếu subcommand /fishing ${s}`);
  }

  // Mua cần, thuyền, mồi & boost
  assert.equal(vf.buyShopItem(G, U, 'rods', 'carbon').ok, true);
  assert.equal(vf.buyShopItem(G, U, 'boats', 'wooden').ok, true);
  assert.equal(vf.buyShopItem(G, U, 'bait', 'worm', 5).ok, true);
  assert.equal(vf.buyShopItem(G, U, 'boosts', 'gold').ok, true);
  assert.equal(vf.equipBait(G, U, 'worm').ok, true);

  // Kiểm tra buff được tính đúng
  const prof = vf.ensureProfile(G, U);
  const buffs = vf.getActiveBuffs(prof);
  assert.equal(buffs.gold, true);
  assert.ok(buffs.valueMult > 2);

  // Câu cá & mở Fishdex
  const caught = vf.goFish(G, U);
  assert.equal(caught.ok, true);
  assert.ok(caught.caught.length >= 1);

  const dex = vf.getFishDex(G, U);
  assert.ok(dex.unlockedCount >= 1);

  // Bán toàn bộ thùng cá
  const sold = vf.sellAllFish(G, U);
  assert.equal(sold.ok, true);
  assert.ok(sold.totalCoins > 0);

  // Biome cấp cao bị khoá khi chưa đủ level
  const lockedBiome = vf.switchBiome(G, U, 'abyss');
  assert.equal(lockedBiome.ok, false);

  // BXH
  const top = vf.getTopFishers(G, 10);
  assert.equal(top.length, 1);
  assert.equal(top[0].userId, U);
});
