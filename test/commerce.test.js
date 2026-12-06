'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const commerce = require('../src/services/commerce');

const TEST_GUILD = `guild-commerce-${Date.now()}`;

test('commerce catalog, orders, subscriptions và stats hoạt động chuẩn', () => {
  const prods = commerce.listProducts(TEST_GUILD, { activeOnly: true });
  assert.ok(prods.length >= 6, 'Phải seed sẵn catalog mặc định VPS/BOT/WEB');

  const added = commerce.addProduct(TEST_GUILD, {
    type: 'VPS',
    name: 'VPS Ultra',
    sku: 'VPS-ULTRA',
    spec: { CPU: '8 vCPU', RAM: '16 GB' },
    priceVnd: 350000
  });
  assert.equal(added.sku, 'VPS-ULTRA');
  assert.equal(added.priceVnd, 350000);

  const repriced = commerce.setProductPrice(TEST_GUILD, 'VPS-ULTRA', 390000);
  assert.equal(repriced.priceVnd, 390000);

  const toggled = commerce.toggleProduct(TEST_GUILD, 'VPS-ULTRA', false);
  assert.equal(toggled.active, 0);

  const draft = commerce.createDraftOrder({
    guildId: TEST_GUILD,
    userId: 'user-1',
    customerName: 'Nguyen Van A',
    customerEmail: 'a@example.com'
  });
  assert.equal(draft.status, 'DRAFT');
  assert.ok(draft.orderNo.startsWith('GZW-'));

  const vpsStarter = prods.find((p) => p.sku === 'VPS-STARTER');
  const planned = commerce.updateOrderPlan(draft.id, vpsStarter);
  assert.equal(planned.status, 'PENDING');
  assert.equal(planned.amountVnd, vpsStarter.priceVnd);

  const detailed = commerce.updateOrderDetails(draft.id, {
    serverName: 'gzw-node-01',
    orderNotes: 'Cài Ubuntu 24.04'
  });
  assert.equal(detailed.serverName, 'gzw-node-01');

  const paid = commerce.markOrderPaid(draft.id, 'VIETQR_MANUAL', draft.orderNo);
  assert.equal(paid.status, 'PAID');

  const sub = commerce.upsertSubscriptionForPaidOrder(paid.id);
  assert.ok(sub && sub.status === 'ACTIVE');
  assert.ok(sub.currentPeriodEnd > Date.now());

  const userSubs = commerce.listUserSubscriptions(TEST_GUILD, 'user-1');
  assert.equal(userSubs.length, 1);

  const stats = commerce.getSalesStats(TEST_GUILD, 0);
  assert.equal(stats.paidCount, 1);
  assert.equal(stats.revenueVnd, vpsStarter.priceVnd);

  const storefront = commerce.buildStorefrontPayload(TEST_GUILD, null);
  assert.ok(storefront.embeds.length === 1);
  assert.ok(storefront.components.length === 1);
});
