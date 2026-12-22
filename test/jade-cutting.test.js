'use strict';

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.GZW_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-jade-')), 'bot.sqlite');
process.env.ERROR_WEBHOOK_URL = '';
process.env.BACKUP_WEBHOOK_URL = '';

const wallet = require('../src/utils/walletAdapter');
const jadeCfg = require('../src/config/jadeConfig');
const jade = require('../src/services/jadeCutting');

test('walletAdapter: connects to existing coin economy, blocks insufficient funds, logs tx & locks race', async () => {
  const G = 'g-jade-1';
  const U = 'u-jade-1';

  assert.equal(wallet.getCoins(G, U), 0);
  const failSpend = wallet.removeCoins(G, U, 500, 'test.fail');
  assert.equal(failSpend.ok, false);
  assert.equal(failSpend.insufficient, true);

  wallet.addCoins(G, U, 3000, 'test.seed');
  assert.equal(wallet.getCoins(G, U), 3000);

  const okSpend = wallet.removeCoins(G, U, 500, 'test.buy');
  assert.equal(okSpend.ok, true);
  assert.equal(okSpend.balanceAfter, 2500);

  const logs = wallet.getTxLogs(G, 10);
  assert.ok(logs.length >= 2);
  assert.equal(logs[0].delta, -500);

  // Kiểm tra chống race condition (khoá song song theo userId)
  let release;
  const p1 = wallet.withUserLock(G, U, () => new Promise((r) => { release = r; }));
  const p2 = await wallet.withUserLock(G, U, () => ({ ok: true }));
  assert.equal(p2.locked, true);
  release({ ok: true });
  assert.deepEqual(await p1, { ok: true });
});

test('jadeCutting: buy -> owner-only guard -> cut -> leaderboard -> admin toggle', async () => {
  const G = 'g-jade-2';
  const U1 = 'u-owner';
  const U2 = 'u-other';
  wallet.addCoins(G, U1, 20000, 'test.seed');

  assert.equal(jadeCfg.STONES.thoso.price, 500);
  assert.equal(jadeCfg.STONES.phithuy.price, 2000);
  assert.equal(jadeCfg.STONES.hoanggia.price, 10000);

  const buy = await jade.buyStoneSession(G, U1, 'phithuy');
  assert.equal(buy.ok, true);
  assert.equal(buy.balanceAfter, 18000);

  // Cooldown 10s phải chặn mua liên tiếp ngay lập tức
  const tooFast = await jade.buyStoneSession(G, U1, 'thoso');
  assert.equal(tooFast.ok, false);

  // Người khác không được bấm cắt phôi của U1
  const wrongUser = await jade.cutSessionStone(buy.session.id, U2, 'smash');
  assert.equal(wrongUser.ok, false);
  assert.equal(wrongUser.notOwner, true);

  // Chủ phôi cắt thành công
  const cut = await jade.cutSessionStone(buy.session.id, U1, 'gentle');
  assert.equal(cut.ok, true);
  assert.ok(cut.payout >= 0);

  // Không thể bấm cắt đúp cùng phiên
  const doubleCut = await jade.cutSessionStone(buy.session.id, U1, 'smash');
  assert.equal(doubleCut.ok, false);

  const profile = jade.getUserJadeProfile(G, U1);
  assert.equal(profile.stats.totalCuts, 1);
  assert.equal(profile.history.length, 1);

  const top = jade.getTopJadeProfit(G, 10);
  assert.equal(top.length, 1);
  assert.equal(top[0].userId, U1);

  // Admin tắt game
  assert.equal(jade.setEnabled(G, false), false);
  const blocked = await jade.buyStoneSession(G, U2, 'thoso');
  assert.equal(blocked.ok, false);
  assert.equal(jade.setEnabled(G, true), true);
});
