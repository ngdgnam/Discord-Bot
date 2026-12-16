'use strict';

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

process.env.GZW_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-v227-')), 'bot.sqlite');
process.env.ERROR_WEBHOOK_URL = '';
process.env.BACKUP_WEBHOOK_URL = '';

const test = require('node:test');
const assert = require('node:assert/strict');

const roleShop = require('../src/services/roleShop');
const commerce = require('../src/services/commerce');
const shopCmd = require('../src/commands/core/shop');

test('roleShop: đúng 12 cung hoàng đạo (20k), Custom Role (25k/30k), 3 Role Đôi (35k) & kênh ticket 1563624855067435098', () => {
  assert.equal(roleShop.TICKET_CHANNEL_ID, '1563624855067435098');
  assert.equal(roleShop.ZODIAC_ROLES.length, 12);
  assert.equal(roleShop.CUSTOM_ROLE_TIERS.length, 2);
  assert.equal(roleShop.CUSTOM_ROLE_TIERS[0].priceVnd, 25000);
  assert.equal(roleShop.CUSTOM_ROLE_TIERS[1].priceVnd, 30000);
  assert.equal(roleShop.COUPLE_ROLES.length, 3);
  for (const c of roleShop.COUPLE_ROLES) {
    assert.equal(c.priceVnd, 35000);
    assert.equal(c.roleIds.length, 2);
  }

  const full = roleShop.buildShowcasePayload(null, 'full', '123456');
  assert.equal(full.embeds.length, 3);
  assert.equal(full.components.length, 1);

  for (const tab of ['overview', 'zodiac', 'custom', 'couple']) {
    const p = roleShop.buildShowcasePayload(null, tab, '123456');
    assert.equal(p.embeds.length, 1);
    assert.equal(p.components.length, 2);
  }
});

test('commerce: đã gỡ bỏ hoàn toàn VPS, Bot Hosting, Web Hosting và thay bằng Role Shop', () => {
  const prods = commerce.listProducts('g-shop-test');
  const types = new Set(prods.map((p) => p.type));
  assert.ok(!types.has('VPS'));
  assert.ok(!types.has('BOT'));
  assert.ok(!types.has('WEB'));
  assert.ok(types.has('ZODIAC'));
  assert.ok(types.has('CUSTOM'));
  assert.ok(types.has('COUPLE'));
});

test('/shop command: gộp đủ server, showcase, coin và <= 25 options', () => {
  const json = shopCmd.data.toJSON();
  assert.ok(json.options.length <= 25);
  const names = json.options.map((o) => o.name);
  assert.ok(names.includes('server'));
  assert.ok(names.includes('showcase'));
  assert.ok(names.includes('coin'));
});
