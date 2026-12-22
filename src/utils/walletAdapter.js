'use strict';

const db = require('../database/db');
const eco = require('../database/economy');

/**
 * Bảng log đối soát biến động coin riêng của module Đổ Ngọc
 * (không chỉnh sửa cấu trúc bảng wallets gốc của bot).
 */
db.exec(`
  CREATE TABLE IF NOT EXISTS jade_tx_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    delta INTEGER NOT NULL,
    balanceBefore INTEGER NOT NULL,
    balanceAfter INTEGER NOT NULL,
    action TEXT NOT NULL,
    meta TEXT,
    createdAt INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_jade_tx_guild ON jade_tx_logs(guildId, createdAt DESC);
`);

// Khoá thao tác theo guildId:userId để chống race condition / bấm đúp khi mở phôi
const activeLocks = new Map();

async function withUserLock(guildId, userId, fn) {
  const key = `${guildId}:${userId}`;
  if (activeLocks.get(key)) {
    return { locked: true, error: '⏳ Bạn đang có một thao tác Đổ Ngọc đang xử lý, vui lòng chờ giây lát!' };
  }
  activeLocks.set(key, true);
  try {
    return await fn();
  } finally {
    activeLocks.delete(key);
  }
}

function getCoins(guildId, userId) {
  const wallet = eco.getWallet(guildId, userId);
  return Math.max(0, Number(wallet?.balance || 0));
}

function recordTx(guildId, userId, delta, balanceBefore, balanceAfter, action, meta = null) {
  db.prepare(`
    INSERT INTO jade_tx_logs (guildId, userId, delta, balanceBefore, balanceAfter, action, meta, createdAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(guildId, userId, delta, balanceBefore, balanceAfter, action, meta ? String(meta).slice(0, 240) : null, Date.now());
}

function removeCoins(guildId, userId, amount, action = 'jade.spend', meta = null) {
  const amt = Math.floor(Number(amount) || 0);
  if (amt <= 0) return { ok: false, error: 'Số coin trừ phải lớn hơn 0.' };

  const before = getCoins(guildId, userId);
  if (before < amt) {
    return { ok: false, insufficient: true, balance: before, need: amt };
  }

  const res = eco.spendCoins(guildId, userId, amt, 'jade', `${action}${meta ? `:${meta}` : ''}`);
  if (!res?.ok) {
    return { ok: false, insufficient: true, balance: res?.balance ?? before, need: amt };
  }

  const after = Number(res.balance);
  recordTx(guildId, userId, -amt, before, after, action, meta);
  return { ok: true, balanceBefore: before, balanceAfter: after };
}

function addCoins(guildId, userId, amount, action = 'jade.reward', meta = null) {
  const amt = Math.floor(Number(amount) || 0);
  if (amt <= 0) return { ok: true, balanceBefore: getCoins(guildId, userId), balanceAfter: getCoins(guildId, userId) };

  const before = getCoins(guildId, userId);
  const res = eco.addCoins(guildId, userId, amt, 'jade', `${action}${meta ? `:${meta}` : ''}`);
  const after = Number(res?.balance ?? (before + amt));
  recordTx(guildId, userId, amt, before, after, action, meta);
  return { ok: true, balanceBefore: before, balanceAfter: after };
}

function getTxLogs(guildId, limit = 15) {
  return db.prepare(`
    SELECT * FROM jade_tx_logs
    WHERE guildId = ?
    ORDER BY id DESC
    LIMIT ?
  `).all(guildId, Math.max(1, Math.min(50, limit)));
}

module.exports = {
  withUserLock,
  getCoins,
  removeCoins,
  addCoins,
  getTxLogs
};
