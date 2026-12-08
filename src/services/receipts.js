'use strict';

const {
  EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder
} = require('discord.js');
const db = require('../database/db');

const DEFAULT_STORE_NAME = 'GZW STORE';
const DEFAULT_STORE_CHANNEL_ID = '1579138487339323462';
const BOX_INNER_WIDTH = 30; // vừa đẹp cả trên điện thoại lẫn desktop

const PAYMENT_BADGES = {
  PAID: '🟢 PAID',
  PENDING: '🟡 PENDING',
  PARTIAL: '🔵 PARTIAL',
  REFUNDED: '🔴 REFUNDED'
};

const STATUS_BADGES = {
  COMPLETED: '✅ COMPLETED',
  DELIVERED: '📦 DELIVERED',
  PROCESSING: '⏳ PROCESSING',
  CANCELLED: '❌ CANCELLED'
};

function persistAndBackup(reason) {
  try { db.pragma('wal_checkpoint(PASSIVE)'); } catch { /* bỏ qua */ }
  try {
    const backup = require('../monitor/backup');
    if (typeof backup.triggerBackupSoon === 'function') backup.triggerBackupSoon(reason);
  } catch { /* bỏ qua */ }
}

/** Phân tích chuỗi tiền VNĐ như "150.000đ", "150000", "150k", "20,000". */
function parseVndAmount(input) {
  if (typeof input === 'number') {
    return Number.isFinite(input) && input >= 0 ? Math.round(input) : null;
  }
  const raw = String(input || '').trim().toLowerCase();
  if (!raw) return null;

  const kMatch = /^(-?\d+(?:[.,]\d+)?)\s*k$/.exec(raw.replace(/đ|vnd|vnđ/g, '').trim());
  if (kMatch) {
    const val = Number(kMatch[1].replace(',', '.')) * 1000;
    return Number.isFinite(val) && val >= 0 ? Math.round(val) : null;
  }

  const digits = raw.replace(/[đvnd\s.,]/g, '');
  if (!/^\d+$/.test(digits)) return null;
  const n = Number(digits);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

/**
 * Phân tích voucher theo quy tắc Store:
 * - Mặc định nhân số người dùng nhập với 1.000đ (vd: 1 -> 1.000đ, 2 -> 2.000đ, 20 -> 20.000đ).
 * - Nếu nhập rõ "20.000", "20.000đ", "20000đ" -> hiểu trực tiếp là số tiền VNĐ.
 * - Nếu nhập "20k" -> 20.000đ.
 */
function parseVoucherAmount(input) {
  if (input === null || input === undefined) return 0;
  if (typeof input === 'number') {
    return Number.isFinite(input) && input >= 0 ? Math.round(input * 1000) : null;
  }
  const raw = String(input).trim().toLowerCase();
  if (!raw) return 0;

  if (/(đ|vnd|vnđ)\s*$/.test(raw) || /^\d{1,3}([.,]\d{3})+$/.test(raw)) {
    return parseVndAmount(raw);
  }

  const cleaned = raw.replace(/^-/, '').trim();
  const kMatch = /^(\d+(?:[.,]\d+)?)\s*k$/.exec(cleaned);
  if (kMatch) {
    const val = Number(kMatch[1].replace(',', '.')) * 1000;
    return Number.isFinite(val) && val >= 0 ? Math.round(val) : null;
  }

  const numMatch = /^(\d+(?:[.,]\d+)?)$/.exec(cleaned);
  if (!numMatch) return null;
  const val = Number(numMatch[1].replace(',', '.')) * 1000;
  return Number.isSafeInteger(Math.round(val)) && val >= 0 ? Math.round(val) : null;
}

function formatVnd(amount) {
  const abs = Math.abs(Math.round(Number(amount) || 0));
  const formatted = abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return amount < 0 ? `-${formatted}đ` : `${formatted}đ`;
}

function normalizeOrderId(orderId) {
  return String(orderId || '').trim().toUpperCase().replace(/\s+/g, '-').slice(0, 32);
}

function dateKeyUtc7(nowMs = Date.now()) {
  const d = new Date(nowMs + 7 * 3_600_000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

function padCenter(text, width = BOX_INNER_WIDTH) {
  const s = String(text || '').slice(0, width);
  const left = Math.floor((width - s.length) / 2);
  const right = width - s.length - left;
  return `${' '.repeat(Math.max(0, left))}${s}${' '.repeat(Math.max(0, right))}`;
}

function padRow(label, value, width = BOX_INNER_WIDTH) {
  const l = String(label || '');
  const v = String(value || '');
  const avail = width - 2;
  if (l.length + 1 + v.length <= avail) {
    return ` ${l}${' '.repeat(avail - l.length - v.length)}${v} `;
  }
  const maxLabel = Math.max(4, avail - v.length - 1);
  const clipped = l.length > maxLabel ? `${l.slice(0, maxLabel - 1)}…` : l;
  const gap = Math.max(1, avail - clipped.length - v.length);
  return ` ${clipped}${' '.repeat(gap)}${v} `;
}

function boxLine(inner = '') {
  const s = String(inner).slice(0, BOX_INNER_WIDTH).padEnd(BOX_INNER_WIDTH, ' ');
  return `║${s}║`;
}

function receiptColor(paymentStatus, orderStatus) {
  if (paymentStatus === 'REFUNDED' || orderStatus === 'CANCELLED') return 0xef4444;
  if (paymentStatus === 'PENDING' || orderStatus === 'PROCESSING') return 0xf59e0b;
  return 0x10b981;
}

function getStoreSettings(guildId) {
  return db.prepare('SELECT * FROM store_settings WHERE guildId = ?').get(guildId) || {
    guildId,
    storeName: DEFAULT_STORE_NAME,
    receiptChannelId: DEFAULT_STORE_CHANNEL_ID,
    feedbackChannelId: DEFAULT_STORE_CHANNEL_ID
  };
}

function saveStoreSettings(guildId, { storeName, receiptChannelId, feedbackChannelId }) {
  const cur = getStoreSettings(guildId);
  const nextName = storeName ? String(storeName).trim().slice(0, 28) : cur.storeName || DEFAULT_STORE_NAME;
  const nextReceiptCh = receiptChannelId === undefined ? cur.receiptChannelId : receiptChannelId;
  const nextFeedbackCh = feedbackChannelId === undefined ? cur.feedbackChannelId : feedbackChannelId;
  const now = Date.now();
  db.prepare(`
    INSERT INTO store_settings (guildId, storeName, receiptChannelId, feedbackChannelId, updatedAt)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (guildId) DO UPDATE SET
      storeName = excluded.storeName,
      receiptChannelId = excluded.receiptChannelId,
      feedbackChannelId = excluded.feedbackChannelId,
      updatedAt = excluded.updatedAt
  `).run(guildId, nextName, nextReceiptCh, nextFeedbackCh, now);
  persistAndBackup('cấu hình store');
  return getStoreSettings(guildId);
}

function writeOrderLog({ guildId, receiptId, orderId, action, actorId, actorTag, detail, nowMs = Date.now() }) {
  db.prepare(`
    INSERT INTO store_order_logs (guildId, receiptId, orderId, action, actorId, actorTag, detail, createdAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(guildId, receiptId, orderId, action, actorId, actorTag, detail ? String(detail).slice(0, 400) : null, nowMs);
}

function createReceipt({
  guildId,
  storeName,
  customerId,
  customerTag,
  sellerId,
  sellerTag,
  claimedBy = null,
  claimedByTag = null,
  channelId,
  items,
  voucher = 0,
  paymentStatus = 'PAID',
  orderStatus = 'COMPLETED',
  customOrderId = null,
  note = null,
  nowMs = Date.now()
}) {
  const settings = getStoreSettings(guildId);
  const normalizedStore = String(storeName || settings.storeName || DEFAULT_STORE_NAME).trim().slice(0, 28) || DEFAULT_STORE_NAME;
  const cleanItems = items.map((it) => ({
    name: String(it.name || 'Sản phẩm').trim().slice(0, 60),
    qty: Math.max(1, Math.round(Number(it.qty) || 1)),
    price: Math.max(0, Math.round(Number(it.price) || 0))
  }));
  const subtotal = cleanItems.reduce((sum, it) => sum + it.qty * it.price, 0);
  const cleanVoucher = Math.max(0, Math.min(subtotal, Math.round(Number(voucher) || 0)));
  const total = Math.max(0, subtotal - cleanVoucher);
  const dateKey = dateKeyUtc7(nowMs);

  const created = db.transaction(() => {
    let seq = 0;
    let orderId = customOrderId ? normalizeOrderId(customOrderId) : '';
    if (!orderId) {
      const row = db.prepare('SELECT MAX(seq) AS maxSeq FROM store_receipts WHERE guildId = ? AND dateKey = ?').get(guildId, dateKey);
      seq = (row?.maxSeq || 0) + 1;
      orderId = `NV-${dateKey}-${String(seq).padStart(4, '0')}`;
    }

    const info = db.prepare(`
      INSERT INTO store_receipts (
        guildId, orderId, dateKey, seq, storeName, customerId, customerTag,
        sellerId, sellerTag, claimedBy, claimedByTag, channelId, itemsJson, subtotal, voucher, total,
        paymentStatus, orderStatus, note, updatedAt, updatedBy, updatedByTag, createdAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      guildId,
      orderId,
      dateKey,
      seq,
      normalizedStore,
      customerId,
      customerTag,
      sellerId,
      sellerTag,
      claimedBy || sellerId,
      claimedByTag || sellerTag,
      channelId,
      JSON.stringify(cleanItems),
      subtotal,
      cleanVoucher,
      total,
      paymentStatus,
      orderStatus,
      note ? String(note).trim().slice(0, 300) : null,
      nowMs,
      sellerId,
      sellerTag,
      nowMs
    );

    const receipt = db.prepare('SELECT * FROM store_receipts WHERE id = ?').get(info.lastInsertRowid);
    const summary = cleanItems.map((i) => `${i.name} x${i.qty}`).join(', ');
    writeOrderLog({
      guildId,
      receiptId: receipt.id,
      orderId: receipt.orderId,
      action: 'CREATED',
      actorId: sellerId,
      actorTag: sellerTag,
      detail: `${summary} · Tổng ${formatVnd(total)} · ${paymentStatus}/${orderStatus}`,
      nowMs
    });
    return receipt;
  })();

  persistAndBackup(`tạo đơn ${created.orderId}`);
  return created;
}

function getReceiptByOrderId(guildId, orderId) {
  const norm = normalizeOrderId(orderId);
  if (!norm) return null;
  return db.prepare('SELECT * FROM store_receipts WHERE guildId = ? AND UPPER(orderId) = ?').get(guildId, norm) || null;
}

function parseItems(receipt) {
  try {
    const parsed = JSON.parse(receipt.itemsJson || '[]');
    return Array.isArray(parsed) && parsed.length ? parsed : [{ name: 'Sản phẩm', qty: 1, price: receipt.subtotal || 0 }];
  } catch {
    return [{ name: 'Sản phẩm', qty: 1, price: receipt.subtotal || 0 }];
  }
}

function updateReceipt(guildId, orderId, patch, actor, nowMs = Date.now()) {
  const existing = getReceiptByOrderId(guildId, orderId);
  if (!existing) return { error: 'NOT_FOUND' };

  const prevItems = parseItems(existing);
  const firstItem = prevItems[0] || { name: 'Sản phẩm', qty: 1, price: 0 };

  const nextItems = patch.items || [{
    name: patch.productName !== undefined ? String(patch.productName).trim().slice(0, 60) : firstItem.name,
    qty: patch.qty !== undefined ? Math.max(1, Math.round(Number(patch.qty) || 1)) : firstItem.qty,
    price: patch.unitPrice !== undefined ? Math.max(0, Math.round(Number(patch.unitPrice) || 0)) : firstItem.price
  }];

  const subtotal = nextItems.reduce((sum, it) => sum + it.qty * it.price, 0);
  const rawVoucher = patch.voucher !== undefined ? Math.round(Number(patch.voucher) || 0) : existing.voucher;
  const voucher = Math.max(0, Math.min(subtotal, rawVoucher));
  const total = Math.max(0, subtotal - voucher);

  const nextStoreName = patch.storeName !== undefined
    ? (String(patch.storeName).trim().slice(0, 28) || existing.storeName)
    : existing.storeName;
  const nextCustomerId = patch.customerId ?? existing.customerId;
  const nextCustomerTag = patch.customerTag ?? existing.customerTag;
  const nextPayment = patch.paymentStatus ?? existing.paymentStatus;
  const nextStatus = patch.orderStatus ?? existing.orderStatus;
  const nextNote = patch.note !== undefined
    ? (patch.note ? String(patch.note).trim().slice(0, 300) : null)
    : existing.note;

  const changes = [];
  if (nextCustomerId !== existing.customerId) changes.push(`khách: <@${nextCustomerId}>`);
  if (JSON.stringify(nextItems) !== existing.itemsJson) changes.push(`sp: ${nextItems.map((i) => `${i.name} x${i.qty}`).join(', ')}`);
  if (voucher !== existing.voucher) changes.push(`voucher: ${formatVnd(voucher)}`);
  if (total !== existing.total) changes.push(`tổng: ${formatVnd(total)}`);
  if (nextPayment !== existing.paymentStatus) changes.push(`payment: ${existing.paymentStatus}→${nextPayment}`);
  if (nextStatus !== existing.orderStatus) changes.push(`status: ${existing.orderStatus}→${nextStatus}`);
  if (nextStoreName !== existing.storeName) changes.push(`store: ${nextStoreName}`);
  if (nextNote !== existing.note) changes.push('cập nhật ghi chú');

  const updated = db.transaction(() => {
    db.prepare(`
      UPDATE store_receipts
      SET storeName = ?, customerId = ?, customerTag = ?, itemsJson = ?,
          subtotal = ?, voucher = ?, total = ?, paymentStatus = ?, orderStatus = ?,
          note = ?, updatedAt = ?, updatedBy = ?, updatedByTag = ?
      WHERE id = ?
    `).run(
      nextStoreName,
      nextCustomerId,
      nextCustomerTag,
      JSON.stringify(nextItems),
      subtotal,
      voucher,
      total,
      nextPayment,
      nextStatus,
      nextNote,
      nowMs,
      actor.id,
      actor.tag,
      existing.id
    );

    writeOrderLog({
      guildId,
      receiptId: existing.id,
      orderId: existing.orderId,
      action: nextStatus === 'CANCELLED' && existing.orderStatus !== 'CANCELLED' ? 'CANCELLED' : 'UPDATED',
      actorId: actor.id,
      actorTag: actor.tag,
      detail: changes.join(' · ') || 'Cập nhật đơn hàng',
      nowMs
    });

    return db.prepare('SELECT * FROM store_receipts WHERE id = ?').get(existing.id);
  })();

  persistAndBackup(`cập nhật đơn ${updated.orderId}`);
  return { receipt: updated, changes };
}

function listReceipts(guildId, { customerId, paymentStatus, orderStatus, dateKey, search = '', limit = 10, offset = 0 } = {}) {
  const where = ['guildId = ?'];
  const params = [guildId];
  if (customerId) { where.push('customerId = ?'); params.push(customerId); }
  if (paymentStatus) { where.push('paymentStatus = ?'); params.push(paymentStatus); }
  if (orderStatus) { where.push('orderStatus = ?'); params.push(orderStatus); }
  if (dateKey) { where.push('dateKey = ?'); params.push(dateKey); }
  const qRaw = String(search || '').trim();
  if (qRaw) {
    const q = `%${qRaw.toUpperCase()}%`;
    where.push('(UPPER(orderId) LIKE ? OR UPPER(customerTag) LIKE ? OR customerId LIKE ? OR UPPER(storeName) LIKE ? OR UPPER(itemsJson) LIKE ?)');
    params.push(q, q, q, q, q);
  }

  const sqlWhere = where.join(' AND ');
  const rows = db.prepare(`SELECT * FROM store_receipts WHERE ${sqlWhere} ORDER BY createdAt DESC, id DESC LIMIT ? OFFSET ?`)
    .all(...params, limit, offset);
  const totalCount = db.prepare(`SELECT COUNT(*) AS n FROM store_receipts WHERE ${sqlWhere}`).get(...params).n;
  return { rows, totalCount };
}

function searchOrderIds(guildId, query = '', limit = 25) {
  const q = `%${String(query || '').trim().toUpperCase()}%`;
  return db.prepare(`
    SELECT orderId, storeName, customerTag, itemsJson, total, paymentStatus, orderStatus
    FROM store_receipts
    WHERE guildId = ? AND (
      UPPER(orderId) LIKE ?
      OR UPPER(customerTag) LIKE ?
      OR customerId LIKE ?
      OR UPPER(storeName) LIKE ?
      OR UPPER(itemsJson) LIKE ?
    )
    ORDER BY createdAt DESC, id DESC
    LIMIT ?
  `).all(guildId, q, q, q, q, q, limit);
}

function getOrderLogs(guildId, orderId, limit = 10) {
  return db.prepare(`
    SELECT * FROM store_order_logs
    WHERE guildId = ? AND UPPER(orderId) = ?
    ORDER BY createdAt DESC, id DESC
    LIMIT ?
  `).all(guildId, normalizeOrderId(orderId), limit);
}

function getStoreStats(guildId, sinceMs = 0) {
  const rows = db.prepare(`
    SELECT * FROM store_receipts
    WHERE guildId = ? AND createdAt >= ?
    ORDER BY createdAt DESC
  `).all(guildId, sinceMs);

  let paidCount = 0;
  let paidRevenue = 0;
  let pendingCount = 0;
  let pendingRevenue = 0;
  let cancelledCount = 0;
  let refundedCount = 0;
  let totalVoucher = 0;
  let ratingSum = 0;
  let ratingCount = 0;

  const productMap = new Map();
  const customerMap = new Map();

  for (const r of rows) {
    totalVoucher += r.voucher || 0;
    if (r.orderStatus === 'CANCELLED') cancelledCount++;
    if (r.paymentStatus === 'REFUNDED') refundedCount++;

    if (r.paymentStatus === 'PAID' && r.orderStatus !== 'CANCELLED') {
      paidCount++;
      paidRevenue += r.total || 0;

      const c = customerMap.get(r.customerId) || { id: r.customerId, count: 0, spent: 0 };
      c.count++;
      c.spent += r.total || 0;
      customerMap.set(r.customerId, c);

      for (const item of parseItems(r)) {
        const key = item.name;
        const p = productMap.get(key) || { name: key, qty: 0, revenue: 0 };
        p.qty += item.qty || 1;
        p.revenue += (item.qty || 1) * (item.price || 0);
        productMap.set(key, p);
      }
    } else if (r.orderStatus !== 'CANCELLED' && r.paymentStatus !== 'REFUNDED') {
      pendingCount++;
      pendingRevenue += r.total || 0;
    }

    if (r.feedbackRating) {
      ratingSum += r.feedbackRating;
      ratingCount++;
    }
  }

  return {
    totalOrders: rows.length,
    paidCount,
    paidRevenue,
    pendingCount,
    pendingRevenue,
    cancelledCount,
    refundedCount,
    totalVoucher,
    avgRating: ratingCount ? Math.round((ratingSum / ratingCount) * 10) / 10 : null,
    ratingCount,
    topProducts: [...productMap.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 5),
    topCustomers: [...customerMap.values()].sort((a, b) => b.spent - a.spent).slice(0, 5)
  };
}

function buildReceiptEmbed(receipt) {
  const items = parseItems(receipt);

  const top = `╔${'═'.repeat(BOX_INNER_WIDTH)}╗`;
  const mid = `╠${'═'.repeat(BOX_INNER_WIDTH)}╣`;
  const bot = `╚${'═'.repeat(BOX_INNER_WIDTH)}╝`;
  const divider = ` ${'─'.repeat(BOX_INNER_WIDTH - 2)} `;

  const customerLabel = receipt.customerTag.startsWith('@') ? receipt.customerTag : `@${receipt.customerTag}`;
  const productLines = [boxLine(' Product:')];
  for (const item of items) {
    const label = ` ${item.name} x${item.qty}`;
    const priceText = formatVnd(item.qty * item.price);
    if (label.length + 1 + priceText.length <= BOX_INNER_WIDTH - 2) {
      productLines.push(boxLine(padRow(label, priceText)));
    } else {
      productLines.push(boxLine(` ${label.slice(0, BOX_INNER_WIDTH - 2)}`));
      productLines.push(boxLine(padRow('  Thành tiền:', priceText)));
    }
  }

  const lines = [
    top,
    boxLine(padCenter(receipt.storeName.toUpperCase())),
    boxLine(padCenter('PURCHASE RECEIPT')),
    mid,
    boxLine(padRow('Order ID:', receipt.orderId)),
    boxLine(padRow('Customer:', customerLabel)),
    mid,
    ...productLines,
    mid,
    boxLine(padRow('Subtotal:', formatVnd(receipt.subtotal))),
    boxLine(padRow('Voucher:', receipt.voucher > 0 ? formatVnd(-receipt.voucher) : '0đ')),
    boxLine(divider),
    boxLine(padRow('TOTAL:', formatVnd(receipt.total))),
    mid,
    boxLine(padRow('Payment:', receipt.paymentStatus)),
    boxLine(padRow('Status:', receipt.orderStatus)),
    mid,
    boxLine(padCenter('★ THANK YOU! ★')),
    bot
  ];

  const embed = new EmbedBuilder()
    .setColor(receiptColor(receipt.paymentStatus, receipt.orderStatus))
    .setAuthor({ name: `🏪 ${receipt.storeName.toUpperCase()} • OFFICIAL RECEIPT` })
    .setTitle(`🧾 PURCHASE RECEIPT • ${receipt.orderId}`)
    .setDescription(`\`\`\`text\n${lines.join('\n')}\n\`\`\``)
    .addFields(
      { name: '👤 Khách hàng', value: `<@${receipt.customerId}>`, inline: true },
      { name: '💳 Thanh toán', value: PAYMENT_BADGES[receipt.paymentStatus] || receipt.paymentStatus, inline: true },
      { name: '📌 Trạng thái', value: STATUS_BADGES[receipt.orderStatus] || receipt.orderStatus, inline: true },
      { name: '🧑‍💼 Staff phụ trách', value: `<@${receipt.claimedBy || receipt.sellerId}>`, inline: true }
    )
    .setFooter({
      text: receipt.updatedByTag && receipt.updatedAt && receipt.updatedAt !== receipt.createdAt
        ? `${receipt.storeName} • Tạo bởi ${receipt.sellerTag} · Cập nhật bởi ${receipt.updatedByTag}`
        : `${receipt.storeName} • Xuất bởi ${receipt.sellerTag}`
    })
    .setTimestamp(receipt.updatedAt || receipt.createdAt);

  if (receipt.note) {
    embed.addFields({ name: '📝 Ghi chú', value: receipt.note, inline: false });
  }
  if (receipt.feedbackAt && receipt.feedbackRating) {
    const stars = '⭐'.repeat(receipt.feedbackRating);
    embed.addFields({
      name: `💬 Feedback từ khách hàng (${receipt.feedbackRating}/5)`,
      value: `${stars}\n${receipt.feedbackComment || '_Không có nhận xét thêm_'}`,
      inline: false
    });
  }

  return embed;
}

function buildReceiptComponents(receipt, { includeRepost = false } = {}) {
  const rated = Boolean(receipt.feedbackAt);
  const cancelled = receipt.orderStatus === 'CANCELLED';
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`receipt:fb:${receipt.id}`)
      .setLabel(
        rated ? `Đã đánh giá (${receipt.feedbackRating}/5★)` : cancelled ? 'Đơn đã huỷ' : 'Gửi Feedback đơn hàng'
      )
      .setEmoji(rated ? '✅' : cancelled ? '⛔' : '⭐')
      .setStyle(rated ? ButtonStyle.Success : cancelled ? ButtonStyle.Secondary : ButtonStyle.Primary)
      .setDisabled(rated || cancelled)
  );
  if (includeRepost) {
    row.addComponents(
      new ButtonBuilder()
        .setCustomId(`receipt:repost:${receipt.id}`)
        .setLabel('Gửi lại hóa đơn')
        .setEmoji('🧾')
        .setStyle(ButtonStyle.Secondary)
    );
  }
  return [row];
}

async function syncReceiptMessage(guild, receipt) {
  if (!guild || !receipt?.channelId || !receipt?.messageId) {
    return { ok: false, messageUrl: null };
  }
  const ch = await guild.channels.fetch(receipt.channelId).catch(() => null);
  const msg = ch?.messages ? await ch.messages.fetch(receipt.messageId).catch(() => null) : null;
  if (!msg) return { ok: false, messageUrl: null };

  await msg.edit({
    content: `🧾 Hóa đơn **${receipt.orderId}** cho <@${receipt.customerId}>`,
    embeds: [buildReceiptEmbed(receipt)],
    components: buildReceiptComponents(receipt),
    allowedMentions: { parse: [] }
  }).catch(() => null);

  return { ok: true, messageUrl: `https://discord.com/channels/${guild.id}/${receipt.channelId}/${receipt.messageId}` };
}

function buildStoreStatsEmbed(guildId, range = 'all') {
  const now = Date.now();
  let sinceMs = 0;
  if (range === 'today') {
    const d = new Date(now + 7 * 3_600_000);
    sinceMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - 7 * 3_600_000;
  } else if (range === 'week') {
    sinceMs = now - 7 * 86_400_000;
  } else if (range === 'month') {
    sinceMs = now - 30 * 86_400_000;
  }

  const st = getStoreStats(guildId, sinceMs);
  const labelMap = { today: 'Hôm nay', week: '7 ngày gần đây', month: '30 ngày gần đây', all: 'Toàn thời gian' };
  const embed = new EmbedBuilder()
    .setColor(0x10b981)
    .setTitle(`📊 Thống kê Store (${labelMap[range] || labelMap.all})`)
    .addFields(
      { name: '🧾 Tổng đơn', value: `**${st.totalOrders}** đơn`, inline: true },
      { name: '🟢 Đã thanh toán', value: `**${st.paidCount}** đơn · **${formatVnd(st.paidRevenue)}**`, inline: true },
      { name: '🟡 Chờ / Một phần', value: `**${st.pendingCount}** đơn · **${formatVnd(st.pendingRevenue)}**`, inline: true },
      { name: '🎟️ Tổng voucher đã giảm', value: `**${formatVnd(st.totalVoucher)}**`, inline: true },
      { name: '⛔ Huỷ / Hoàn tiền', value: `Huỷ: **${st.cancelledCount}** · Hoàn: **${st.refundedCount}**`, inline: true },
      {
        name: '⭐ Đánh giá TB',
        value: st.avgRating !== null ? `**${st.avgRating}/5** (${st.ratingCount} lượt)` : '_Chưa có feedback_',
        inline: true
      }
    );

  if (st.topProducts.length) {
    embed.addFields({
      name: '🏆 Sản phẩm bán chạy',
      value: st.topProducts.map((p, i) => `${i + 1}. **${p.name}** — ${p.qty} cái · ${formatVnd(p.revenue)}`).join('\n'),
      inline: false
    });
  }
  if (st.topCustomers.length) {
    embed.addFields({
      name: '💎 Khách hàng thân thiết',
      value: st.topCustomers.map((c, i) => `${i + 1}. <@${c.id}> — ${c.count} đơn · ${formatVnd(c.spent)}`).join('\n'),
      inline: false
    });
  }
  return embed;
}

function buildStoreDashboardPayload(guildId, { page = 1, search = '', customerId = null, paymentStatus = null, orderStatus = null, dateKey = null } = {}) {
  const limit = 8;
  const safePage = Math.max(1, Number(page) || 1);
  const { rows, totalCount } = listReceipts(guildId, {
    customerId,
    paymentStatus,
    orderStatus,
    dateKey,
    search,
    limit,
    offset: (safePage - 1) * limit
  });
  const maxPage = Math.max(1, Math.ceil(totalCount / limit));
  const st = getStoreStats(guildId, 0);
  const settings = getStoreSettings(guildId);

  const lines = rows.length
    ? rows.map((r) => {
        const items = parseItems(r);
        const sp = items[0] ? `${items[0].name} x${items[0].qty}` : 'Sản phẩm';
        const link = r.messageId ? ` · [bill](https://discord.com/channels/${guildId}/${r.channelId}/${r.messageId})` : '';
        const star = r.feedbackRating ? ` · ${'⭐'.repeat(r.feedbackRating)}` : '';
        return `• \`${r.orderId}\` (**${r.storeName}**) · <@${r.customerId}> · ${sp} · **${formatVnd(r.total)}** · ${PAYMENT_BADGES[r.paymentStatus] || r.paymentStatus}/${STATUS_BADGES[r.orderStatus] || r.orderStatus}${star}${link}`;
      })
    : ['_Chưa có đơn hàng nào khớp bộ lọc. Dùng `/receipt create` để tạo đơn mới._'];

  const filterNote = [
    search ? `Từ khoá: \`${search}\`` : null,
    customerId ? `Khách: <@${customerId}>` : null,
    paymentStatus ? `Payment: \`${paymentStatus}\`` : null,
    orderStatus ? `Status: \`${orderStatus}\`` : null,
    dateKey ? `Ngày: \`${dateKey}\`` : null
  ].filter(Boolean).join(' · ');

  const embed = new EmbedBuilder()
    .setColor(0x10b981)
    .setTitle(`🏪 ${settings.storeName.toUpperCase()} • Bảng quản lý đơn hàng`)
    .setDescription([
      `💰 **Doanh thu đã thu:** ${formatVnd(st.paidRevenue)} (**${st.paidCount}**/${st.totalOrders} đơn)`
        + (st.pendingCount ? ` · ⏳ Chờ: **${st.pendingCount}** đơn (${formatVnd(st.pendingRevenue)})` : '')
        + (st.avgRating !== null ? ` · ⭐ **${st.avgRating}/5**` : ''),
      filterNote ? `🔎 **Đang lọc:** ${filterNote}` : null,
      '',
      ...lines
    ].filter((x) => x !== null).join('\n').slice(0, 4000))
    .setFooter({ text: `Trang ${Math.min(safePage, maxPage)}/${maxPage} (${totalCount} đơn) • Chọn đơn bên dưới để xem & cập nhật` });

  const components = [];
  if (rows.length) {
    const select = new StringSelectMenuBuilder()
      .setCustomId('receipt:dash:pick')
      .setPlaceholder('Chọn một đơn hàng để xem / cập nhật nhanh...')
      .addOptions(
        rows.slice(0, 25).map((r) => {
          const items = parseItems(r);
          const sp = items[0] ? `${items[0].name} x${items[0].qty}` : 'Sản phẩm';
          return {
            label: `${r.orderId} • @${r.customerTag} • ${formatVnd(r.total)}`.slice(0, 100),
            description: `${r.storeName} · ${sp} · ${r.paymentStatus}/${r.orderStatus}`.slice(0, 100),
            value: String(r.id)
          };
        })
      );
    components.push(new ActionRowBuilder().addComponents(select));
  }

  const navRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`receipt:dash:page:${Math.max(1, safePage - 1)}`)
      .setLabel('Trước')
      .setEmoji('◀️')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(safePage <= 1),
    new ButtonBuilder()
      .setCustomId(`receipt:dash:page:${Math.min(maxPage, safePage + 1)}`)
      .setLabel('Sau')
      .setEmoji('▶️')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(safePage >= maxPage),
    new ButtonBuilder()
      .setCustomId('receipt:dash:search')
      .setLabel('Tìm đơn')
      .setEmoji('🔍')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('receipt:dash:stats')
      .setLabel('Thống kê')
      .setEmoji('📊')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('receipt:dash:home')
      .setLabel('Tất cả')
      .setEmoji('🔄')
      .setStyle(ButtonStyle.Secondary)
  );
  components.push(navRow);

  return { content: null, embeds: [embed], components };
}

function buildOrderManagePayload(guildId, receipt) {
  const logs = getOrderLogs(guildId, receipt.orderId, 6);
  const link = receipt.messageId
    ? `https://discord.com/channels/${guildId}/${receipt.channelId}/${receipt.messageId}`
    : null;
  const embed = buildReceiptEmbed(receipt);
  if (logs.length) {
    embed.addFields({
      name: '📜 Lịch sử đơn hàng',
      value: logs.map((l) => `• <t:${Math.floor(l.createdAt / 1000)}:R> **${l.action}** bởi <@${l.actorId}>${l.detail ? ` — ${l.detail}` : ''}`).join('\n').slice(0, 1000),
      inline: false
    });
  }

  const isCancelled = receipt.orderStatus === 'CANCELLED';
  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`receipt:act:paid:${receipt.id}`)
      .setLabel('PAID + COMPLETED')
      .setEmoji('🟢')
      .setStyle(ButtonStyle.Success)
      .setDisabled(receipt.paymentStatus === 'PAID' && receipt.orderStatus === 'COMPLETED'),
    new ButtonBuilder()
      .setCustomId(`receipt:act:delivered:${receipt.id}`)
      .setLabel('DELIVERED')
      .setEmoji('📦')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(receipt.orderStatus === 'DELIVERED' || isCancelled),
    new ButtonBuilder()
      .setCustomId(`receipt:act:edit:${receipt.id}`)
      .setLabel('Sửa đơn')
      .setEmoji('✏️')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`receipt:act:cancel:${receipt.id}`)
      .setLabel('Huỷ / Hoàn')
      .setEmoji('⛔')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(isCancelled && receipt.paymentStatus === 'REFUNDED')
  );

  const fbRow = buildReceiptComponents(receipt, { includeRepost: true })[0];
  fbRow.addComponents(
    new ButtonBuilder()
      .setCustomId('receipt:dash:home')
      .setLabel('Danh sách đơn')
      .setEmoji('📋')
      .setStyle(ButtonStyle.Secondary)
  );

  return {
    content: link ? `🔗 Hóa đơn gốc: ${link}` : `🧾 Đang quản lý đơn **${receipt.orderId}**`,
    embeds: [embed],
    components: [row1, fbRow]
  };
}

module.exports = {
  DEFAULT_STORE_NAME,
  PAYMENT_BADGES,
  STATUS_BADGES,
  parseVndAmount,
  parseVoucherAmount,
  formatVnd,
  normalizeOrderId,
  dateKeyUtc7,
  getStoreSettings,
  saveStoreSettings,
  writeOrderLog,
  createReceipt,
  getReceiptByOrderId,
  updateReceipt,
  listReceipts,
  searchOrderIds,
  getOrderLogs,
  getStoreStats,
  buildReceiptEmbed,
  buildReceiptComponents,
  buildStoreStatsEmbed,
  buildStoreDashboardPayload,
  buildOrderManagePayload,
  syncReceiptMessage,
  persistAndBackup
};
