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

test('staff nhận đơn nhanh nhất toàn quyền quản lý và chống nhận trùng', () => {
  const order = commerce.createDraftOrder({
    guildId: TEST_GUILD,
    userId: 'buyer-claim-1',
    customerName: 'Khach Hang'
  });

  const c1 = commerce.claimOrder(order.id, 'staff-A', 'StaffA');
  assert.equal(c1.ok, true);
  assert.equal(c1.order.claimedBy, 'staff-A');

  // Staff thứ 2 bấm chậm hơn phải bị từ chối
  const c2 = commerce.claimOrder(order.id, 'staff-B', 'StaffB');
  assert.equal(c2.ok, false);
  assert.equal(c2.reason, 'ALREADY_CLAIMED');
  assert.equal(c2.claimedBy, 'staff-A');

  const tickets = require('../src/services/tickets');
  const cardClaimed = tickets.buildTicketCard(c1.order, { type: 'support', userId: 'buyer-claim-1', claimedBy: 'staff-A', status: 'OPEN' });
  assert.ok(JSON.stringify(cardClaimed.components[0].toJSON()).includes('store:unclaim:'));

  // Sau khi nhường đơn, Staff B có thể nhận
  const released = commerce.unclaimOrder(order.id);
  assert.equal(released.claimedBy, null);
  const c3 = commerce.claimOrder(order.id, 'staff-B', 'StaffB');
  assert.equal(c3.ok, true);
  assert.equal(c3.order.claimedBy, 'staff-B');
});

test('tiền tệ vnđ, 6 mốc Role Buyer, đồng bộ role tự động, thống kê khách hàng và gộp /store feedback', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { PermissionFlagsBits } = require('discord.js');
  const vndTiers = require('../src/services/vndTiers');
  const storeCmd = require('../src/commands/community/store');

  // 1. Kiểm tra đã gộp /feedback vào /store feedback
  assert.equal(fs.existsSync(path.join(__dirname, '..', 'src', 'commands', 'community', 'feedback.js')), false);
  const subNames = storeCmd.data.toJSON().options.map((o) => o.name);
  for (const name of ['feedback', 'my-stats', 'tiers', 'vnd', 'setup-tiers']) {
    assert.ok(subNames.includes(name), `Thiếu subcommand /store ${name}`);
  }

  // 2. Kiểm tra đúng thứ tự 6 mốc Role Buyer
  assert.deepEqual(
    vndTiers.BUYER_TIERS.map((t) => [t.name, t.minVnd]),
    [
      ['Starlight Buyer', 50_000],
      ['Nova Buyer', 100_000],
      ['Nebula Buyer', 500_000],
      ['Supernova Buyer', 1_000_000],
      ['Galactic Buyer', 1_500_000],
      ['Cosmic Buyer', 2_000_000]
    ]
  );

  // 3. Cộng tiền vnđ (idempotent) và kiểm tra thăng hạng
  const gId = `guild-vnd-${Date.now()}`;
  const uId = 'cust-vnd-1';
  const r1 = vndTiers.addVnd(gId, uId, 50_000, {
    source: 'order',
    orderId: 'GZW-AAA111',
    serviceName: 'Bot Hosting Basic',
    staffId: 'staff-1',
    staffTag: 'Staff1',
    refId: 'order:GZW-AAA111'
  });
  assert.equal(r1.ok, true);
  assert.equal(r1.wallet.balanceVnd, 50_000);
  assert.equal(r1.nextTier.name, 'Starlight Buyer');

  // Chống cộng trùng theo refId
  const dup = vndTiers.addVnd(gId, uId, 50_000, { refId: 'order:GZW-AAA111' });
  assert.equal(dup.ok, false);
  assert.equal(dup.duplicate, true);

  // Mock Guild để test tự động cấp và nâng cấp Role Buyer
  const roleMap = new Map(
    vndTiers.BUYER_TIERS.map((t, idx) => [`role-${t.id}`, { id: `role-${t.id}`, name: t.name, position: idx + 1 }])
  );
  const memberRoles = new Set();
  const mockMember = {
    id: uId,
    roles: {
      cache: { has: (id) => memberRoles.has(id) },
      add: async (id) => { memberRoles.add(id); },
      remove: async (id) => { memberRoles.delete(id); }
    }
  };
  const mockGuild = {
    id: gId,
    roles: {
      cache: {
        get: (id) => roleMap.get(id),
        find: (fn) => [...roleMap.values()].find(fn)
      }
    },
    members: {
      cache: new Map([[uId, mockMember]]),
      me: {
        permissions: { has: (p) => p === PermissionFlagsBits.ManageRoles },
        roles: { highest: { position: 99 } }
      },
      fetch: async () => mockMember
    }
  };

  const s1 = await vndTiers.syncBuyerRoles(mockGuild, uId);
  assert.equal(s1.ok, true);
  assert.equal(memberRoles.has('role-starlight'), true);

  // Cộng thêm 60.000 -> 110.000 vnđ => lên Nova Buyer và thay thế Starlight Buyer
  const r2 = vndTiers.addVnd(gId, uId, 60_000, {
    source: 'order',
    orderId: 'GZW-BBB222',
    serviceName: 'VPS Starter',
    staffId: 'staff-2',
    staffTag: 'Staff2',
    refId: 'order:GZW-BBB222'
  });
  assert.equal(r2.nextTier.name, 'Nova Buyer');
  const s2 = await vndTiers.syncBuyerRoles(mockGuild, uId);
  assert.equal(s2.ok, true);
  assert.equal(memberRoles.has('role-nova'), true);
  assert.equal(memberRoles.has('role-starlight'), false);

  // Kiểm tra thống kê khách hàng (tổng vnđ, dịch vụ đã dùng, staff nhận đơn)
  const st = vndTiers.getCustomerServiceStats(gId, uId);
  assert.equal(st.wallet.balanceVnd, 110_000);
  assert.equal(st.currentTier.name, 'Nova Buyer');
  assert.equal(st.nextTier.name, 'Nebula Buyer');
  assert.equal(st.services.length, 2);
  assert.equal(st.staffs.length, 2);

  const fakeUser = { id: uId, username: 'KhachVIP', displayAvatarURL: () => 'https://example.com/a.png' };
  const statsEmbed = vndTiers.buildCustomerStatsEmbed(mockGuild, fakeUser, gId).toJSON();
  assert.ok(JSON.stringify(statsEmbed).includes('110.000 vnđ'));
  assert.ok(JSON.stringify(statsEmbed).includes('Nova Buyer'));
  assert.ok(JSON.stringify(statsEmbed).includes('<@staff-1>'));

  const tiersEmbed = vndTiers.buildBuyerTiersEmbed(mockGuild, gId).toJSON();
  assert.ok(JSON.stringify(tiersEmbed).includes('2.000.000'));
});
