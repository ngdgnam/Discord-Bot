'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const partner = require('../src/services/partner');
const loot = require('../src/services/lootium');
const eco = require('../src/database/economy');
const veil = require('../src/services/veil');

test('Partner system: create, approve/reject, DM embeds & promote payload (no everyone ping)', () => {
  const gid = `g_partner_${Date.now()}`;
  const req = partner.createRequest(gid, 'ch_1', 'user_1', {
    serverName: 'Test Galaxy',
    representative: 'NgocHan',
    serverLink: 'https://discord.gg/testgalaxy',
    memberCount: '500',
    note: 'Giao lưu cộng đồng'
  });
  assert.ok(req.id > 0);
  assert.equal(req.status, 'pending');

  const approved = partner.reviewRequest(req.id, 'approved', 'staff_1');
  assert.equal(approved.status, 'approved');
  assert.equal(approved.staffId, 'staff_1');
  assert.equal(partner.reviewRequest(req.id, 'rejected', 'staff_2'), null);

  const dmOk = partner.buildApprovedDmEmbed(approved, null).toJSON();
  const dmText = JSON.stringify(dmOk);
  assert.ok(dmText.includes('Test Galaxy'));
  assert.ok(!dmText.includes('staff_1'));
  assert.ok(dmText.includes('1544897068802248792'));
  assert.ok(dmText.includes('https://discord.gg/gzwkosmos'));

  const req2 = partner.createRequest(gid, 'ch_2', 'user_2', {
    serverName: 'Small Hub',
    representative: 'Guest',
    serverLink: 'https://discord.gg/smallhub',
    memberCount: '15'
  });
  const rejected = partner.reviewRequest(req2.id, 'rejected', 'staff_1');
  assert.equal(rejected.status, 'rejected');
  const dmFail = partner.buildRejectedDmEmbed(rejected, null).toJSON();
  assert.ok(dmFail.description.includes('Small Hub'));

  const promo = partner.buildPromotePayload(null, null, {
    serverName: 'Test Galaxy',
    repUserId: 'user_1',
    repLabel: 'NgocHan',
    serverLink: 'https://discord.gg/testgalaxy',
    note: 'Cộng đồng vui vẻ'
  });
  assert.deepEqual(promo.allowedMentions.parse, []);
  assert.deepEqual(promo.allowedMentions.users, ['user_1']);
  assert.ok(promo.content.includes('<@user_1>'));
  assert.ok(JSON.stringify(promo.embeds[0].toJSON()).includes('1544897068802248792'));

  const wlc = partner.buildWelcomePartnerPayload(null, null, approved);
  assert.deepEqual(wlc.allowedMentions.parse, []);
  assert.deepEqual(wlc.allowedMentions.users, ['user_1']);
  assert.ok(wlc.content.includes('<@user_1>'));

  const resetRes = partner.resetPartners(gid);
  assert.ok(resetRes.deleted >= 2);
});

test('Lootium merge, exchangeCurrency & resetGuildEconomy hoạt động chuẩn', () => {
  const gid = `g_loot_${Date.now()}`;
  const uid = 'u_loot_1';

  loot.upsertRarity(gid, { name: 'Rare', chance: 15, color: '#3b82f6' });
  const rA = loot.createItem(gid, { name: 'Mảnh Lửa', rarity: 'Rare', value: 50, emoji: '🔥' });
  const rB = loot.createItem(gid, { name: 'Mảnh Băng', rarity: 'Rare', value: 50, emoji: '❄️' });
  const rRes = loot.createItem(gid, { name: 'Ngọc Hỗn Nguyên', rarity: 'Rare', value: 250, emoji: '🔮' });
  assert.equal(rA.ok && rB.ok && rRes.ok, true);

  const rec = loot.createMergeRecipe(gid, {
    resultName: 'Ngọc Hỗn Nguyên',
    itemAName: 'Mảnh Lửa',
    itemBName: 'Mảnh Băng',
    qtyA: 1,
    qtyB: 1,
    costCoins: 20
  });
  assert.equal(rec.ok, true);
  assert.equal(loot.listMergeRecipes(gid).length, 1);

  eco.addCoins(gid, uid, 500, 'test');
  loot.addUserItem(gid, uid, rA.item.id, 1);
  loot.addUserItem(gid, uid, rB.item.id, 1);
  const merged = loot.performMerge(gid, uid, 'Ngọc Hỗn Nguyên');
  assert.equal(merged.ok, true);
  assert.equal(merged.result.name, 'Ngọc Hỗn Nguyên');

  veil.createCharacter(gid, uid, { name: 'Test', originId: 'mortal', pathId: 'sword_dao' });
  const ex1 = loot.exchangeCurrency(gid, uid, 'coin_to_stone', 2);
  assert.equal(ex1.ok, true);
  assert.equal(ex1.stonesDelta, 2);

  const ex2 = loot.exchangeCurrency(gid, uid, 'stone_to_coin', 1);
  assert.equal(ex2.ok, true);
  assert.equal(ex2.coinsDelta, 80);

  const resetEco = loot.resetGuildEconomy(gid);
  assert.ok(resetEco.wallets >= 1);
});
