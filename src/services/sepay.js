'use strict';

const crypto = require('crypto');
const db = require('../database/db');
const env = require('../config/env');

const VALID_DISCORD_WEBHOOK = /^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api(?:\/v\d+)?\/webhooks\/\d+\/[\w-]+$/;
const ORDER_CODE_RE = /\b(NV-\d{8}-\d{4})\b/i;

function fmtVnd(amount) {
  return `${new Intl.NumberFormat('vi-VN').format(Math.round(Number(amount) || 0))}₫`;
}

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function verifyAuthHeader(req, expectedKey = env.SEPAY_API_KEY) {
  if (!expectedKey) return { ok: false, status: 503, error: 'sepay_api_key_not_configured' };
  const rawAuth = String(req?.headers?.authorization || '').trim();
  const match = rawAuth.match(/^(?:Apikey|Bearer)\s+(.+)$/i);
  const token = match ? match[1].trim() : String(req?.headers?.['x-sepay-apikey'] || '').trim();
  if (!token || !safeEqual(token, expectedKey)) {
    return { ok: false, status: 401, error: 'unauthorized' };
  }
  return { ok: true };
}

function buildTransferEmbed(tx, matchedOrder = null) {
  const isIncoming = tx.transferType === 'in';
  const sign = isIncoming ? '+' : '-';
  const fields = [
    { name: '🏦 Ngân hàng', value: tx.gateway || 'Ngân hàng', inline: true },
    { name: '💳 Số tài khoản', value: tx.accountNumber ? `\`${tx.accountNumber}\`` : '–', inline: true },
    { name: '💰 Số tiền', value: `**${sign}${fmtVnd(tx.transferAmount)}**`, inline: true },
    { name: '📝 Nội dung CK', value: tx.content ? `\`${String(tx.content).slice(0, 200)}\`` : '_Không có_', inline: false }
  ];
  if (tx.referenceCode) fields.push({ name: '🔖 Mã tham chiếu', value: `\`${tx.referenceCode}\``, inline: true });
  if (Number.isFinite(Number(tx.accumulated)) && Number(tx.accumulated) > 0) {
    fields.push({ name: '📊 Số dư sau GD', value: fmtVnd(tx.accumulated), inline: true });
  }
  if (tx.transactionDate) fields.push({ name: '🕒 Thời gian', value: tx.transactionDate, inline: true });
  if (matchedOrder) {
    fields.push({
      name: '🧾 Đối soát đơn Store',
      value: matchedOrder.updated
        ? `✅ Đã tự đánh dấu đơn **${matchedOrder.orderCode}** → **PAID**`
        : `ℹ️ Khớp đơn **${matchedOrder.orderCode}** (${matchedOrder.reason})`,
      inline: false
    });
  }

  return {
    username: 'SePay Ngân Hàng',
    embeds: [{
      color: isIncoming ? 0x22c55e : 0xef4444,
      title: isIncoming ? `💸 +${fmtVnd(tx.transferAmount)} • Tiền Vào Tài Khoản` : `📤 -${fmtVnd(tx.transferAmount)} • Tiền Ra Tài Khoản`,
      fields,
      footer: { text: `SePay Webhook • ID #${tx.sepayId ?? 'N/A'}` },
      timestamp: new Date().toISOString()
    }]
  };
}

function tryAutoMarkReceipt(tx) {
  if (tx.transferType !== 'in') return null;
  const hay = `${tx.code || ''} ${tx.content || ''}`;
  const m = hay.match(ORDER_CODE_RE);
  if (!m) return null;

  const orderCode = m[1].toUpperCase();
  const order = db.prepare('SELECT * FROM store_receipts WHERE orderId = ?').get(orderCode);
  if (!order) return null;

  if (order.paymentStatus === 'PAID') {
    return { orderCode, updated: false, reason: 'đã thanh toán trước đó' };
  }
  if (tx.transferAmount < order.total) {
    return { orderCode, updated: false, reason: `chuyển thiếu (${fmtVnd(tx.transferAmount)} / ${fmtVnd(order.total)})` };
  }

  const now = Date.now();
  db.transaction(() => {
    db.prepare('UPDATE store_receipts SET paymentStatus = ?, updatedAt = ?, updatedBy = ?, updatedByTag = ? WHERE id = ?')
      .run('PAID', now, 'SEPAY', 'SePay Webhook', order.id);
    db.prepare(`
      INSERT INTO store_order_logs (guildId, receiptId, orderId, action, actorId, actorTag, detail, createdAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(order.guildId, order.id, orderCode, 'AUTO_PAID_SEPAY', 'SEPAY', 'SePay Webhook', `Nhận ${fmtVnd(tx.transferAmount)} (${tx.referenceCode || tx.sepayId || ''})`, now);
  })();
  return { orderCode, updated: true };
}

async function sendDiscordWebhook(webhookUrl, payload) {
  if (!webhookUrl || !VALID_DISCORD_WEBHOOK.test(webhookUrl)) return false;
  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10_000)
  });
  return res.ok;
}

async function processSepayWebhook(payload, { forwardedByRelay = false, discordWebhookUrl = env.SEPAY_DISCORD_WEBHOOK_URL } = {}) {
  if (!payload || typeof payload !== 'object') {
    return { ok: false, status: 400, error: 'invalid_payload' };
  }

  const transferAmount = Math.round(Number(payload.transferAmount));
  const transferType = payload.transferType === 'out' ? 'out' : payload.transferType === 'in' ? 'in' : null;
  const sepayId = Number.isInteger(Number(payload.id)) ? Number(payload.id) : null;
  if (!transferType || !Number.isFinite(transferAmount) || transferAmount <= 0) {
    return { ok: false, status: 400, error: 'invalid_transfer_fields' };
  }

  const tx = {
    sepayId,
    gateway: String(payload.gateway || 'Bank').slice(0, 80),
    accountNumber: String(payload.accountNumber || '').slice(0, 40),
    transferType,
    transferAmount,
    accumulated: Number.isFinite(Number(payload.accumulated)) ? Math.round(Number(payload.accumulated)) : null,
    code: String(payload.code || '').slice(0, 80),
    content: String(payload.content || payload.description || '').slice(0, 500),
    referenceCode: String(payload.referenceCode || '').slice(0, 100),
    transactionDate: String(payload.transactionDate || '').slice(0, 40)
  };

  if (tx.sepayId !== null) {
    const dup = db.prepare('SELECT id FROM bank_transfers WHERE sepayId = ?').get(tx.sepayId);
    if (dup) return { ok: true, duplicate: true };
  }

  const matchedOrder = tryAutoMarkReceipt(tx);
  const insertRes = db.prepare(`
    INSERT OR IGNORE INTO bank_transfers
      (sepayId, gateway, accountNumber, transferType, transferAmount, accumulated, code, content, referenceCode, transactionDate, matchedOrderCode, createdAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    tx.sepayId, tx.gateway, tx.accountNumber, tx.transferType, tx.transferAmount,
    tx.accumulated, tx.code, tx.content, tx.referenceCode, tx.transactionDate,
    matchedOrder ? matchedOrder.orderCode : null, Date.now()
  );

  if (!insertRes.changes && tx.sepayId !== null) {
    return { ok: true, duplicate: true };
  }

  let notified = false;
  if (!forwardedByRelay && discordWebhookUrl) {
    try {
      notified = await sendDiscordWebhook(discordWebhookUrl, buildTransferEmbed(tx, matchedOrder));
    } catch { /* không làm hỏng phản hồi 200 OK trả về cho SePay */ }
  }

  return { ok: true, duplicate: false, matchedOrder, notified };
}

function listRecentTransfers(limit = 20) {
  return db.prepare('SELECT * FROM bank_transfers ORDER BY createdAt DESC, id DESC LIMIT ?')
    .all(Math.min(100, Math.max(1, Number(limit) || 20)));
}

module.exports = {
  verifyAuthHeader,
  buildTransferEmbed,
  processSepayWebhook,
  listRecentTransfers,
  fmtVnd
};
