'use strict';

const crypto = require('crypto');
const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  AttachmentBuilder,
  ChannelType,
  PermissionsBitField
} = require('discord.js');
const db = require('../database/db');

const BANK_CFG = {
  bin: process.env.BANK_CODE || 'MB',
  name: process.env.BANK_NAME || 'MBBank',
  account: process.env.BANK_ACCOUNT || '7271708207',
  owner: process.env.BANK_OWNER || 'HOANG QUOC MINH THIEN'
};

const DEFAULT_CATALOG = {
  VPS: [
    {
      name: 'VPS Starter',
      sku: 'VPS-STARTER',
      priceVnd: 99000,
      spec: { CPU: '2 vCPU', RAM: '4 GB', SSD: '50 GB NVMe', 'Băng thông': 'Không giới hạn' }
    },
    {
      name: 'VPS Pro',
      sku: 'VPS-PRO',
      priceVnd: 199000,
      spec: { CPU: '4 vCPU', RAM: '8 GB', SSD: '100 GB NVMe', 'Băng thông': 'Không giới hạn' }
    }
  ],
  BOT: [
    {
      name: 'Bot Hosting Basic',
      sku: 'BOT-BASIC',
      priceVnd: 49000,
      spec: { Runtime: 'Node.js / Python', RAM: '1 GB', Uptime: '24/7 Auto-Restart', 'Hỗ trợ': 'Cơ bản' }
    },
    {
      name: 'Bot Hosting Pro',
      sku: 'BOT-PRO',
      priceVnd: 99000,
      spec: { Runtime: 'Node.js / Python', RAM: '2 GB', Uptime: '24/7 Auto-Restart', Backup: 'Hàng ngày' }
    }
  ],
  WEB: [
    {
      name: 'Web Hosting Basic',
      sku: 'WEB-BASIC',
      priceVnd: 59000,
      spec: { 'Dung lượng': '10 GB NVMe', SSL: 'Miễn phí', Domain: '1 Tên miền', 'Băng thông': 'Không giới hạn' }
    },
    {
      name: 'Web Hosting Pro',
      sku: 'WEB-PRO',
      priceVnd: 129000,
      spec: { 'Dung lượng': '30 GB NVMe', SSL: 'Miễn phí', Domain: '5 Tên miền', Backup: 'Hàng ngày' }
    }
  ]
};

const TYPE_META = {
  VPS: { emoji: '🖥️', label: 'Mua VPS' },
  BOT: { emoji: '🤖', label: 'Mua Bot' },
  WEB: { emoji: '🌐', label: 'Mua Web' }
};

const lastTicketAt = new Map();

function formatVnd(amount) {
  const n = Math.max(0, Math.round(Number(amount) || 0));
  return `${new Intl.NumberFormat('vi-VN').format(n)}₫`;
}

function parseVndPrice(input) {
  if (typeof input === 'number' && Number.isFinite(input)) return Math.round(input);
  const raw = String(input || '').trim().toLowerCase().replace(/\s+/g, '');
  if (!raw) return NaN;
  if (/^\d+(?:[.,]\d+)?k$/.test(raw)) {
    return Math.round(parseFloat(raw.slice(0, -1).replace(',', '.')) * 1000);
  }
  const digits = raw.replace(/[.,đ₫vnd]/g, '');
  if (!/^\d+$/.test(digits)) return NaN;
  return parseInt(digits, 10);
}

function shortOrderNo() {
  const code = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `GZW-${code}`;
}

function specToLines(specObj) {
  if (!specObj || typeof specObj !== 'object') return '–';
  const entries = Object.entries(specObj);
  if (!entries.length) return '–';
  return entries.map(([k, v]) => `• **${k}:** ${v}`).join('\n');
}

function safeParseJson(str, fallback = {}) {
  try {
    return JSON.parse(str || '{}');
  } catch {
    return fallback;
  }
}

const DEFAULT_STORE_CHANNEL_ID = '1579138487339323462';

function getCommerceSettings(guildId) {
  const row = db.prepare('SELECT * FROM commerce_settings WHERE guildId = ?').get(guildId);
  if (row) return row;
  return {
    guildId,
    storeName: 'GZW STORE',
    ticketCategoryId: null,
    staffRoleId: null,
    customerRoleId: null,
    salesLogChannelId: DEFAULT_STORE_CHANNEL_ID,
    adminLogChannelId: null,
    statsChannelId: null,
    billingDays: 30,
    rateLimitMinutes: 10,
    stackBuyerRoles: 0,
    updatedAt: 0
  };
}

function saveCommerceSettings(guildId, patch) {
  const cur = getCommerceSettings(guildId);
  const next = { ...cur, ...patch, guildId, updatedAt: Date.now() };
  db.prepare(`
    INSERT INTO commerce_settings (
      guildId, storeName, ticketCategoryId, staffRoleId, customerRoleId,
      salesLogChannelId, adminLogChannelId, statsChannelId, billingDays, rateLimitMinutes, stackBuyerRoles, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(guildId) DO UPDATE SET
      storeName = excluded.storeName,
      ticketCategoryId = excluded.ticketCategoryId,
      staffRoleId = excluded.staffRoleId,
      customerRoleId = excluded.customerRoleId,
      salesLogChannelId = excluded.salesLogChannelId,
      adminLogChannelId = excluded.adminLogChannelId,
      statsChannelId = excluded.statsChannelId,
      billingDays = excluded.billingDays,
      rateLimitMinutes = excluded.rateLimitMinutes,
      stackBuyerRoles = excluded.stackBuyerRoles,
      updatedAt = excluded.updatedAt
  `).run(
    next.guildId,
    next.storeName,
    next.ticketCategoryId,
    next.staffRoleId,
    next.customerRoleId,
    next.salesLogChannelId,
    next.adminLogChannelId,
    next.statsChannelId,
    next.billingDays,
    next.rateLimitMinutes,
    next.stackBuyerRoles ? 1 : 0,
    next.updatedAt
  );
  return next;
}

function seedDefaultCatalog(guildId) {
  const count = db.prepare('SELECT COUNT(*) AS cnt FROM commerce_products WHERE guildId = ?').get(guildId).cnt;
  if (count > 0) return;
  const now = Date.now();
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO commerce_products (guildId, type, name, sku, specJson, priceVnd, active, createdAt)
    VALUES (?, ?, ?, ?, ?, ?, 1, ?)
  `);
  const tx = db.transaction(() => {
    for (const [type, items] of Object.entries(DEFAULT_CATALOG)) {
      for (const it of items) {
        stmt.run(guildId, type, it.name, it.sku, JSON.stringify(it.spec), it.priceVnd, now);
      }
    }
  });
  tx();
}

function listProducts(guildId, { type = null, activeOnly = false } = {}) {
  seedDefaultCatalog(guildId);
  const clauses = ['guildId = ?'];
  const params = [guildId];
  if (type) {
    clauses.push('type = ?');
    params.push(String(type).toUpperCase());
  }
  if (activeOnly) {
    clauses.push('active = 1');
  }
  return db.prepare(`SELECT * FROM commerce_products WHERE ${clauses.join(' AND ')} ORDER BY type ASC, priceVnd ASC, id ASC`).all(...params);
}

function getProductById(id) {
  return db.prepare('SELECT * FROM commerce_products WHERE id = ?').get(id);
}

function getProductBySku(guildId, sku) {
  seedDefaultCatalog(guildId);
  return db.prepare('SELECT * FROM commerce_products WHERE guildId = ? AND UPPER(sku) = UPPER(?)').get(guildId, String(sku).trim());
}

function addProduct(guildId, { type, name, sku, spec = {}, priceVnd }) {
  seedDefaultCatalog(guildId);
  const cleanType = String(type || 'OTHER').trim().toUpperCase().slice(0, 16);
  const cleanSku = String(sku).trim().toUpperCase().slice(0, 32);
  const now = Date.now();
  const info = db.prepare(`
    INSERT INTO commerce_products (guildId, type, name, sku, specJson, priceVnd, active, createdAt)
    VALUES (?, ?, ?, ?, ?, ?, 1, ?)
  `).run(guildId, cleanType, String(name).trim().slice(0, 80), cleanSku, JSON.stringify(spec), Math.round(priceVnd), now);
  return getProductById(info.lastInsertRowid);
}

function setProductPrice(guildId, sku, priceVnd) {
  const prod = getProductBySku(guildId, sku);
  if (!prod) return null;
  db.prepare('UPDATE commerce_products SET priceVnd = ? WHERE id = ?').run(Math.round(priceVnd), prod.id);
  return getProductById(prod.id);
}

function toggleProduct(guildId, sku, active) {
  const prod = getProductBySku(guildId, sku);
  if (!prod) return null;
  db.prepare('UPDATE commerce_products SET active = ? WHERE id = ?').run(active ? 1 : 0, prod.id);
  return getProductById(prod.id);
}

function canOpenTicket(userId, rateLimitMinutes) {
  const limitMin = Math.max(0, Number(rateLimitMinutes) || 0);
  if (limitMin === 0) return { ok: true };
  const last = lastTicketAt.get(userId);
  if (!last) return { ok: true };
  const diffMin = (Date.now() - last) / 60_000;
  if (diffMin >= limitMin) return { ok: true };
  return { ok: false, waitMin: Math.ceil(limitMin - diffMin) };
}

function markTicketOpened(userId) {
  lastTicketAt.set(userId, Date.now());
}

function createDraftOrder({ guildId, userId, customerName, customerEmail, customerNote, productId = null, planSnapshot = {}, amountVnd = 0, status = 'DRAFT' }) {
  const now = Date.now();
  let orderNo = shortOrderNo();
  while (db.prepare('SELECT 1 FROM commerce_orders WHERE orderNo = ?').get(orderNo)) {
    orderNo = shortOrderNo();
  }
  const info = db.prepare(`
    INSERT INTO commerce_orders (
      guildId, orderNo, userId, customerName, customerEmail, customerNote,
      productId, planSnapshotJson, amountVnd, status, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    guildId, orderNo, userId, customerName || null, customerEmail || null, customerNote || null,
    productId, JSON.stringify(planSnapshot), Math.round(amountVnd), status, now, now
  );
  return getOrderById(info.lastInsertRowid);
}

function getOrderById(orderId) {
  return db.prepare('SELECT * FROM commerce_orders WHERE id = ?').get(orderId);
}

function updateOrderPlan(orderId, product) {
  const snapshot = {
    name: product.name,
    sku: product.sku,
    type: product.type,
    spec: safeParseJson(product.specJson, {})
  };
  db.prepare(`
    UPDATE commerce_orders
    SET productId = ?, planSnapshotJson = ?, amountVnd = ?, status = 'PENDING', updatedAt = ?
    WHERE id = ?
  `).run(product.id, JSON.stringify(snapshot), product.priceVnd, Date.now(), orderId);
  return getOrderById(orderId);
}

function updateOrderDetails(orderId, { serverName, orderNotes }) {
  db.prepare(`
    UPDATE commerce_orders SET serverName = ?, orderNotes = ?, updatedAt = ? WHERE id = ?
  `).run(serverName || null, orderNotes || null, Date.now(), orderId);
  return getOrderById(orderId);
}

function markOrderPaid(orderId, provider = 'VIETQR', ref = null) {
  db.prepare(`
    UPDATE commerce_orders SET status = 'PAID', paymentProvider = ?, providerRef = ?, updatedAt = ? WHERE id = ?
  `).run(provider, ref, Date.now(), orderId);
  return getOrderById(orderId);
}

function markOrderRejected(orderId) {
  db.prepare(`UPDATE commerce_orders SET status = 'REJECTED', updatedAt = ? WHERE id = ?`).run(Date.now(), orderId);
  return getOrderById(orderId);
}

const claimOrder = db.transaction((orderId, staffId, staffTag) => {
  const existing = getOrderById(orderId);
  if (!existing) return { ok: false, reason: 'NOT_FOUND' };
  if (existing.claimedBy) {
    return {
      ok: false,
      reason: 'ALREADY_CLAIMED',
      claimedBy: existing.claimedBy,
      claimedByTag: existing.claimedByTag,
      order: existing
    };
  }
  const now = Date.now();
  const changed = db.prepare(`
    UPDATE commerce_orders
    SET claimedBy = ?, claimedByTag = ?, claimedAt = ?, updatedAt = ?
    WHERE id = ? AND claimedBy IS NULL
  `).run(staffId, staffTag || staffId, now, now, orderId).changes;

  if (!changed) {
    const cur = getOrderById(orderId);
    return {
      ok: false,
      reason: 'ALREADY_CLAIMED',
      claimedBy: cur?.claimedBy || null,
      claimedByTag: cur?.claimedByTag || null,
      order: cur
    };
  }

  db.prepare('UPDATE commerce_tickets SET claimedBy = ?, claimedAt = ? WHERE orderId = ?')
    .run(staffId, now, orderId);
  return { ok: true, order: getOrderById(orderId) };
});

const unclaimOrder = db.transaction((orderId) => {
  const existing = getOrderById(orderId);
  if (!existing) return null;
  db.prepare('UPDATE commerce_orders SET claimedBy = NULL, claimedByTag = NULL, claimedAt = NULL, updatedAt = ? WHERE id = ?')
    .run(Date.now(), orderId);
  db.prepare('UPDATE commerce_tickets SET claimedBy = NULL, claimedAt = NULL WHERE orderId = ?')
    .run(orderId);
  return getOrderById(orderId);
});

function attachTicket({ guildId, channelId, orderId, userId, type }) {
  const now = Date.now();
  db.prepare(`
    INSERT INTO commerce_tickets (guildId, channelId, orderId, userId, type, status, createdAt)
    VALUES (?, ?, ?, ?, ?, 'OPEN', ?)
    ON CONFLICT(channelId) DO UPDATE SET orderId = excluded.orderId, status = 'OPEN'
  `).run(guildId, channelId, orderId, userId, type, now);
  return getTicketByChannel(channelId);
}

function getTicketByChannel(channelId) {
  return db.prepare('SELECT * FROM commerce_tickets WHERE channelId = ?').get(channelId);
}

function getTicketByOrder(orderId) {
  return db.prepare('SELECT * FROM commerce_tickets WHERE orderId = ? ORDER BY id DESC LIMIT 1').get(orderId);
}

function setTicketStatus(channelId, status) {
  db.prepare('UPDATE commerce_tickets SET status = ? WHERE channelId = ?').run(status, channelId);
  return getTicketByChannel(channelId);
}

function listRecentOrders(guildId, limit = 10) {
  return db.prepare('SELECT * FROM commerce_orders WHERE guildId = ? ORDER BY id DESC LIMIT ?').all(guildId, limit);
}

function upsertSubscriptionForPaidOrder(orderId) {
  const order = getOrderById(orderId);
  if (!order || !order.productId) return null;
  const settings = getCommerceSettings(order.guildId);
  const billingDays = Math.max(1, Number(settings.billingDays) || 30);
  const addMs = billingDays * 86_400_000;
  const now = Date.now();

  const existing = db.prepare(`
    SELECT * FROM commerce_subscriptions
    WHERE guildId = ? AND userId = ? AND productId = ? AND status = 'ACTIVE'
    ORDER BY id DESC LIMIT 1
  `).get(order.guildId, order.userId, order.productId);

  if (!existing) {
    const info = db.prepare(`
      INSERT INTO commerce_subscriptions (
        guildId, userId, productId, lastOrderId, status, currentPeriodEnd, remindedExpiry, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, 'ACTIVE', ?, 0, ?, ?)
    `).run(order.guildId, order.userId, order.productId, order.id, now + addMs, now, now);
    return db.prepare('SELECT * FROM commerce_subscriptions WHERE id = ?').get(info.lastInsertRowid);
  }

  const base = existing.currentPeriodEnd > now ? existing.currentPeriodEnd : now;
  const nextEnd = base + addMs;
  db.prepare(`
    UPDATE commerce_subscriptions
    SET lastOrderId = ?, currentPeriodEnd = ?, remindedExpiry = 0, updatedAt = ?
    WHERE id = ?
  `).run(order.id, nextEnd, now, existing.id);
  return db.prepare('SELECT * FROM commerce_subscriptions WHERE id = ?').get(existing.id);
}

function listUserSubscriptions(guildId, userId) {
  return db.prepare(`
    SELECT s.*, p.name AS productName, p.sku AS productSku, p.type AS productType, p.priceVnd AS productPrice
    FROM commerce_subscriptions s
    JOIN commerce_products p ON p.id = s.productId
    WHERE s.guildId = ? AND s.userId = ? AND s.status = 'ACTIVE'
    ORDER BY s.currentPeriodEnd ASC
  `).all(guildId, userId);
}

function getSubscriptionById(subId) {
  return db.prepare(`
    SELECT s.*, p.name AS productName, p.sku AS productSku, p.type AS productType, p.specJson AS productSpecJson, p.priceVnd AS productPrice
    FROM commerce_subscriptions s
    JOIN commerce_products p ON p.id = s.productId
    WHERE s.id = ?
  `).get(subId);
}

function getSalesStats(guildId, sinceMs = 0) {
  const paidRows = db.prepare(`
    SELECT o.*, p.name AS productName, p.sku AS productSku
    FROM commerce_orders o
    LEFT JOIN commerce_products p ON p.id = o.productId
    WHERE o.guildId = ? AND o.status = 'PAID' AND o.createdAt >= ?
  `).all(guildId, sinceMs);

  const pendingCount = db.prepare(`
    SELECT COUNT(*) AS cnt FROM commerce_orders WHERE guildId = ? AND status = 'PENDING' AND createdAt >= ?
  `).get(guildId, sinceMs).cnt;

  const activeSubs = db.prepare(`
    SELECT COUNT(*) AS cnt FROM commerce_subscriptions WHERE guildId = ? AND status = 'ACTIVE'
  `).get(guildId).cnt;

  const revenueVnd = paidRows.reduce((sum, r) => sum + (Number(r.amountVnd) || 0), 0);
  const byProduct = new Map();
  for (const r of paidRows) {
    const key = r.productName || r.productSku || 'Dịch vụ khác';
    const cur = byProduct.get(key) || { name: key, count: 0, revenue: 0 };
    cur.count += 1;
    cur.revenue += Number(r.amountVnd) || 0;
    byProduct.set(key, cur);
  }
  const topProducts = [...byProduct.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 5);

  return { paidCount: paidRows.length, pendingCount, activeSubs, revenueVnd, topProducts };
}

async function fetchOrderQrAttachment(amountVnd, orderNo) {
  const params = new URLSearchParams();
  if (amountVnd > 0) params.set('amount', String(Math.round(amountVnd)));
  params.set('addInfo', String(orderNo || 'GZW'));
  params.set('accountName', BANK_CFG.owner);
  const url = `https://img.vietqr.io/image/${encodeURIComponent(BANK_CFG.bin)}-${encodeURIComponent(BANK_CFG.account)}-compact2.png?${params.toString()}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return { attachment: null, imageUrl: url };
    const buf = Buffer.from(await res.arrayBuffer());
    return {
      attachment: new AttachmentBuilder(buf, { name: 'gzw-order-qr.png' }),
      imageUrl: 'attachment://gzw-order-qr.png'
    };
  } catch {
    return { attachment: null, imageUrl: url };
  }
}

function buildStorefrontPayload(guildId, client) {
  seedDefaultCatalog(guildId);
  const settings = getCommerceSettings(guildId);
  const activeProds = listProducts(guildId, { activeOnly: true });
  const types = [...new Set(activeProds.map((p) => p.type))];
  const botAvatar = client?.user?.displayAvatarURL?.({ size: 256 }) || undefined;

  const embed = new EmbedBuilder()
    .setColor(0x7c3aed)
    .setAuthor({ name: `${settings.storeName} • Official Storefront`, iconURL: botAvatar })
    .setThumbnail(botAvatar || null)
    .setTitle('🛒 Hệ Thống Dịch Vụ Tự Động')
    .setDescription(
      '> Chọn danh mục bên dưới để mở **Ticket riêng tư**.\n' +
      '> ⚡ Kích hoạt nhanh · 💳 VietQR tự động · 🛡️ Bảo hành 24/7'
    )
    .setFooter({ text: `${settings.storeName} • Uy tín & Chuyên nghiệp`, iconURL: botAvatar })
    .setTimestamp();

  for (const t of types.slice(0, 6)) {
    const list = activeProds.filter((p) => p.type === t);
    const meta = TYPE_META[t] || { emoji: '📦', label: `Mua ${t}` };
    const preview = list
      .slice(0, 4)
      .map((p) => `▸ **${p.name}**\n　└ \`${formatVnd(p.priceVnd)}\``)
      .join('\n');
    embed.addFields({ name: `${meta.emoji} ${t}`, value: preview || 'Đang cập nhật', inline: true });
  }

  const buttons = types.slice(0, 4).map((t) => {
    const meta = TYPE_META[t] || { emoji: '📦', label: `Mua ${t}` };
    return new ButtonBuilder()
      .setCustomId(`store:buy:${t}`)
      .setLabel(meta.label)
      .setEmoji(meta.emoji)
      .setStyle(ButtonStyle.Primary);
  });
  buttons.push(
    new ButtonBuilder()
      .setCustomId('store:contact')
      .setLabel('Liên hệ tư vấn')
      .setEmoji('💬')
      .setStyle(ButtonStyle.Secondary)
  );

  return {
    embeds: [embed],
    components: [new ActionRowBuilder().addComponents(buttons)]
  };
}

function buildPlanSelectPayload(order, products) {
  const options = products.slice(0, 25).map((p) => ({
    label: `${p.name} — ${formatVnd(p.priceVnd)}`.slice(0, 100),
    description: `SKU: ${p.sku}`.slice(0, 100),
    value: String(p.id)
  }));

  const embed = new EmbedBuilder()
    .setColor(0x7c3aed)
    .setTitle(`🧾 Đơn Hàng ${order.orderNo} • Chọn Gói Dịch Vụ`)
    .setDescription(
      `Xin chào <@${order.userId}>, hãy chọn gói phù hợp ở menu bên dưới:`
    );

  for (const p of products.slice(0, 6)) {
    const specs = specToLines(safeParseJson(p.specJson))
      .split('\n')
      .map((line) => `> ${line}`)
      .join('\n');
    embed.addFields({
      name: `📦 ${p.name} (\`${p.sku}\`) — ${formatVnd(p.priceVnd)}`,
      value: specs,
      inline: false
    });
  }

  const row = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`store:plan:${order.id}`)
      .setPlaceholder('📦 Chọn gói dịch vụ muốn đăng ký...')
      .addOptions(options)
  );

  return { embeds: [embed], components: [row] };
}

function buildReviewAndPayPayload(order, product, settings, client) {
  const snap = safeParseJson(order.planSnapshotJson, {});
  const spec = snap.spec || safeParseJson(product?.specJson, {});
  const botAvatar = client?.user?.displayAvatarURL?.({ size: 256 }) || undefined;
  const quotedSpec = specToLines(spec)
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n');

  const embed = new EmbedBuilder()
    .setColor(0x6366f1)
    .setAuthor({ name: `${settings.storeName} • Xác Nhận Thanh Toán`, iconURL: botAvatar })
    .setThumbnail(botAvatar || null)
    .setTitle(`📋 Chi Tiết Đơn Hàng #${order.orderNo}`)
    .setDescription('Vui lòng kiểm tra kỹ thông tin bên dưới trước khi quét mã thanh toán.')
    .addFields(
      { name: '👤 Khách hàng', value: `<@${order.userId}>\n\`${order.customerName || '–'}\``, inline: true },
      { name: '📦 Gói dịch vụ', value: `**${snap.name || product?.name || '–'}**\n\`${snap.sku || product?.sku || '–'}\``, inline: true },
      { name: '💰 Thành tiền', value: `**\`${formatVnd(order.amountVnd)}\`**`, inline: true },
      { name: '⚙️ Thông số kỹ thuật', value: quotedSpec, inline: false },
      { name: '🏷️ Tên dịch vụ', value: `\`${order.serverName || 'Chưa nhập'}\``, inline: true },
      { name: '📝 Ghi chú', value: order.orderNotes ? `\`${order.orderNotes}\`` : '`Không có`', inline: true }
    )
    .setFooter({ text: 'Bước 1: Bấm Thanh toán QR  •  Bước 2: Bấm Tôi đã chuyển khoản', iconURL: botAvatar })
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`store:pay_qr:${order.id}`)
      .setLabel('Thanh toán QR (MBBank)')
      .setEmoji('💳')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`store:i_paid:${order.id}`)
      .setLabel('Tôi đã chuyển khoản')
      .setEmoji('✅')
      .setStyle(ButtonStyle.Success)
  );

  return { embeds: [embed], components: [row] };
}

function buildClaimCardPayload(order, settings) {
  const claimed = Boolean(order.claimedBy);
  const staffPing = !claimed && settings?.staffRoleId ? `<@&${settings.staffRoleId}> ` : '';

  const embed = new EmbedBuilder()
    .setColor(claimed ? 0x10b981 : 0xf59e0b)
    .setTitle(claimed ? `✅ Đơn ${order.orderNo} Đã Có Nhân Viên Phụ Trách` : `🔔 Đơn Hàng Mới • ${order.orderNo}`)
    .setDescription(
      claimed
        ? `🧑‍💼 **Staff phụ trách:** <@${order.claimedBy}> (nhận <t:${Math.floor((order.claimedAt || Date.now()) / 1000)}:R>)\n` +
          `🔒 Nhân viên này có **toàn quyền quản lý** đơn hàng (duyệt thanh toán, từ chối, đóng/mở/xoá Ticket).`
        : `👤 **Khách hàng:** <@${order.userId}> (${order.customerName || 'Khách'})\n` +
          `⚡ **Staff nào bấm nhận đơn nhanh nhất sẽ toàn quyền quản lý đơn hàng này!**`
    )
    .setTimestamp();

  const row = new ActionRowBuilder();
  if (!claimed) {
    row.addComponents(
      new ButtonBuilder()
        .setCustomId(`store:claim:${order.id}`)
        .setLabel('Nhận đơn ngay (Staff)')
        .setEmoji('🙋')
        .setStyle(ButtonStyle.Success)
    );
  } else {
    row.addComponents(
      new ButtonBuilder()
        .setCustomId(`store:claimed_badge:${order.id}`)
        .setLabel(`Phụ trách: ${(order.claimedByTag || 'Staff').slice(0, 40)}`)
        .setEmoji('✅')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(true),
      new ButtonBuilder()
        .setCustomId(`store:unclaim:${order.id}`)
        .setLabel('Nhường đơn')
        .setEmoji('🔄')
        .setStyle(ButtonStyle.Secondary)
    );
  }

  return {
    content: claimed ? `🛡️ <@${order.claimedBy}> đang phụ trách đơn **\`${order.orderNo}\`** của <@${order.userId}>.` : `${staffPing}📢 Có đơn hàng mới **\`${order.orderNo}\`** đang chờ Staff tiếp nhận!`,
    embeds: [embed],
    components: [row]
  };
}

function buildStaffControlsRow(orderId, claimedBy = null) {
  const row = new ActionRowBuilder();
  if (!claimedBy) {
    row.addComponents(
      new ButtonBuilder()
        .setCustomId(`store:claim:${orderId}`)
        .setLabel('Nhận đơn trước')
        .setEmoji('🙋')
        .setStyle(ButtonStyle.Primary)
    );
  }
  row.addComponents(
    new ButtonBuilder()
      .setCustomId(`store:staff_paid:${orderId}`)
      .setLabel('Xác nhận ĐÃ THANH TOÁN')
      .setEmoji('✅')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`store:staff_reject:${orderId}`)
      .setLabel('Từ chối')
      .setEmoji('❌')
      .setStyle(ButtonStyle.Danger)
  );
  return row;
}

function buildTicketControlsRow(orderId, isClosed = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`store:ticket_close:${orderId}`)
      .setLabel('Đóng Ticket')
      .setEmoji('🔒')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(isClosed),
    new ButtonBuilder()
      .setCustomId(`store:ticket_reopen:${orderId}`)
      .setLabel('Mở lại Ticket')
      .setEmoji('🔓')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(!isClosed),
    new ButtonBuilder()
      .setCustomId(`store:ticket_delete:${orderId}`)
      .setLabel('Xoá Ticket')
      .setEmoji('🗑️')
      .setStyle(ButtonStyle.Danger)
  );
}

function buildSalesLogEmbed(order, product, ticketChannelId, staffUser) {
  const snap = safeParseJson(order.planSnapshotJson, {});
  return new EmbedBuilder()
    .setColor(0x10b981)
    .setTitle(`🛒 Đơn Hàng Thành Công • ${order.orderNo}`)
    .addFields(
      { name: '👤 Khách hàng', value: `<@${order.userId}>`, inline: true },
      { name: '📦 Sản phẩm', value: `${snap.name || product?.name || '–'} (\`${snap.sku || product?.sku || '–'}\`)`, inline: true },
      { name: '💰 Số tiền', value: `**\`${formatVnd(order.amountVnd)}\`**`, inline: true },
      { name: '🎫 Ticket', value: ticketChannelId ? `<#${ticketChannelId}>` : '–', inline: true },
      { name: '🛡️ Duyệt bởi', value: staffUser ? `<@${staffUser.id}>` : 'Hệ thống', inline: true }
    )
    .setTimestamp();
}

function buildReceiptDmEmbed(order, product, sub, settings, client, receiptId = null, vndSummary = null) {
  const snap = safeParseJson(order.planSnapshotJson, {});
  const botAvatar = client?.user?.displayAvatarURL?.({ size: 256 }) || undefined;
  const endDateStr = sub?.currentPeriodEnd
    ? `<t:${Math.floor(sub.currentPeriodEnd / 1000)}:D> (<t:${Math.floor(sub.currentPeriodEnd / 1000)}:R>)`
    : '–';

  const embed = new EmbedBuilder()
    .setColor(0x10b981)
    .setAuthor({ name: `${settings.storeName} • Xác Nhận Thanh Toán`, iconURL: botAvatar })
    .setThumbnail(botAvatar || null)
    .setTitle('🧾 Hoá Đơn Điện Tử')
    .setDescription(
      `> Cảm ơn bạn đã tin tưởng và sử dụng dịch vụ tại **${settings.storeName}**!\n` +
      (receiptId ? `> ⭐ Bấm nút bên dưới hoặc dùng \`/store feedback ma-don:${order.orderNo}\` để gửi đánh giá.\n` : '') +
      (vndSummary ? `> 💎 ${vndSummary}` : '')
    )
    .addFields(
      { name: '🔖 Mã đơn', value: `\`${order.orderNo}\``, inline: true },
      { name: '📦 Gói dịch vụ', value: `**${snap.name || product?.name || '–'}**`, inline: true },
      { name: '💰 Đã thanh toán', value: `**\`${formatVnd(order.amountVnd)}\`**`, inline: true },
      { name: '🏷️ Tên dịch vụ', value: `\`${order.serverName || '–'}\``, inline: true },
      { name: '📅 Hạn sử dụng', value: endDateStr, inline: true },
      { name: '🧑‍💼 Staff phụ trách', value: order.claimedBy ? `<@${order.claimedBy}>` : '`Hệ thống`', inline: true }
    )
    .setFooter({ text: `${settings.storeName} • Lưu giữ hoá đơn để được hỗ trợ nhanh`, iconURL: botAvatar })
    .setTimestamp();

  const components = [];
  if (receiptId) {
    components.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`feedback:confirm:${receiptId}`)
          .setLabel('Gửi Feedback đơn hàng')
          .setEmoji('⭐')
          .setStyle(ButtonStyle.Primary)
      )
    );
  }

  return { embeds: [embed], components };
}

function buildStatsEmbed(guildId, rangeKey, settings) {
  const now = Date.now();
  let sinceMs = 0;
  let label = 'Toàn thời gian';
  if (rangeKey === 'daily') {
    sinceMs = now - 86_400_000;
    label = '24 giờ qua';
  } else if (rangeKey === 'weekly') {
    sinceMs = now - 7 * 86_400_000;
    label = '7 ngày qua';
  } else if (rangeKey === 'monthly') {
    sinceMs = now - 30 * 86_400_000;
    label = '30 ngày qua';
  }

  const stats = getSalesStats(guildId, sinceMs);
  const topLines = stats.topProducts.length
    ? stats.topProducts.map((p, idx) => `${idx + 1}. **${p.name}** — ${p.count} đơn (\`${formatVnd(p.revenue)}\`)`).join('\n')
    : 'Chưa có đơn hàng nào.';

  return new EmbedBuilder()
    .setColor(0x7c3aed)
    .setTitle(`📊 Thống Kê Doanh Thu • ${settings.storeName}`)
    .setDescription(`Khoảng thời gian: **${label}**`)
    .addFields(
      { name: '💰 Tổng doanh thu', value: `**\`${formatVnd(stats.revenueVnd)}\`**`, inline: true },
      { name: '✅ Đơn đã thanh toán', value: `\`${stats.paidCount}\``, inline: true },
      { name: '⏳ Đơn chờ duyệt', value: `\`${stats.pendingCount}\``, inline: true },
      { name: '🔄 Gói đang hoạt động', value: `\`${stats.activeSubs}\``, inline: true },
      { name: '🏆 Top sản phẩm', value: topLines, inline: false }
    )
    .setTimestamp();
}

async function createTicketChannel(guild, user, type, orderNo, settings) {
  const cleanName = `ticket-${type.toLowerCase()}-${orderNo.toLowerCase()}`.slice(0, 90);
  const overwrites = [
    { id: guild.roles.everyone.id, deny: [PermissionsBitField.Flags.ViewChannel] },
    {
      id: user.id,
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.AttachFiles
      ]
    },
    {
      id: guild.members.me.id,
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ManageChannels,
        PermissionsBitField.Flags.ReadMessageHistory
      ]
    }
  ];

  if (settings.staffRoleId) {
    overwrites.push({
      id: settings.staffRoleId,
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ReadMessageHistory
      ]
    });
  }

  return guild.channels.create({
    name: cleanName,
    type: ChannelType.GuildText,
    parent: settings.ticketCategoryId || undefined,
    permissionOverwrites: overwrites
  });
}

async function sendGuildLog(client, channelId, embed, content = undefined) {
  if (!channelId) return;
  try {
    const ch = await client.channels.fetch(channelId).catch(() => null);
    if (ch && ch.isTextBased()) {
      await ch.send({ content, embeds: embed ? [embed] : [] }).catch(() => {});
    }
  } catch {}
}

let schedulerStarted = false;
function startCommerceScheduler(client) {
  if (schedulerStarted) return;
  schedulerStarted = true;

  const runCheck = async () => {
    try {
      const now = Date.now();
      const threeDaysFromNow = now + 3 * 86_400_000;
      const dueSubs = db.prepare(`
        SELECT s.*, p.name AS productName, p.sku AS productSku, p.priceVnd AS productPrice
        FROM commerce_subscriptions s
        JOIN commerce_products p ON p.id = s.productId
        WHERE s.status = 'ACTIVE' AND s.remindedExpiry = 0 AND s.currentPeriodEnd <= ? AND s.currentPeriodEnd > ?
      `).all(threeDaysFromNow, now - 86_400_000);

      for (const sub of dueSubs) {
        const settings = getCommerceSettings(sub.guildId);
        const user = await client.users.fetch(sub.userId).catch(() => null);
        if (user) {
          const embed = new EmbedBuilder()
            .setColor(0xf59e0b)
            .setTitle(`⏰ Nhắc Gia Hạn Dịch Vụ • ${settings.storeName}`)
            .setDescription(
              `Gói **${sub.productName}** (\`${sub.productSku}\`) của bạn sẽ hết hạn vào <t:${Math.floor(sub.currentPeriodEnd / 1000)}:F>.\n` +
              `Giá gia hạn: **${formatVnd(sub.productPrice)}**.\n\n` +
              `Bấm nút bên dưới để mở Ticket gia hạn nhanh!`
            );
          const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
              .setCustomId(`store:renew:${sub.id}`)
              .setLabel('Gia hạn ngay')
              .setEmoji('🔄')
              .setStyle(ButtonStyle.Primary)
          );
          await user.send({ embeds: [embed], components: [row] }).catch(() => {});
        }
        db.prepare('UPDATE commerce_subscriptions SET remindedExpiry = 1, updatedAt = ? WHERE id = ?').run(now, sub.id);
      }
    } catch (err) {
      console.error('[commerce-scheduler]', err.message);
    }
  };

  setTimeout(() => {
    runCheck();
    setInterval(runCheck, 60 * 60_000).unref();
  }, 30_000).unref();
}

module.exports = {
  BANK_CFG,
  formatVnd,
  parseVndPrice,
  specToLines,
  safeParseJson,
  getCommerceSettings,
  saveCommerceSettings,
  seedDefaultCatalog,
  listProducts,
  getProductById,
  getProductBySku,
  addProduct,
  setProductPrice,
  toggleProduct,
  canOpenTicket,
  markTicketOpened,
  createDraftOrder,
  getOrderById,
  updateOrderPlan,
  updateOrderDetails,
  markOrderPaid,
  markOrderRejected,
  claimOrder,
  unclaimOrder,
  attachTicket,
  getTicketByChannel,
  getTicketByOrder,
  setTicketStatus,
  listRecentOrders,
  upsertSubscriptionForPaidOrder,
  listUserSubscriptions,
  getSubscriptionById,
  getSalesStats,
  fetchOrderQrAttachment,
  buildStorefrontPayload,
  buildPlanSelectPayload,
  buildReviewAndPayPayload,
  buildClaimCardPayload,
  buildStaffControlsRow,
  buildTicketControlsRow,
  buildSalesLogEmbed,
  buildReceiptDmEmbed,
  buildStatsEmbed,
  createTicketChannel,
  sendGuildLog,
  startCommerceScheduler
};
