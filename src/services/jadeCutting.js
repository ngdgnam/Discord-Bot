'use strict';

const crypto = require('crypto');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const db = require('../database/db');
const wallet = require('../utils/walletAdapter');
const cfg = require('../config/jadeConfig');
const gzw = require('../config/core');
const { GZW_COLORS, gzwEmbed } = require('./theme');

/**
 * DB riêng của module Đổ Ngọc – Vua Đổ Thạch (không đụng vào bảng wallets gốc).
 */
db.exec(`
  CREATE TABLE IF NOT EXISTS jade_settings (
    guildId TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 1,
    updatedAt INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS jade_inventory (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    stoneId TEXT NOT NULL,
    qty INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guildId, userId, stoneId)
  );

  CREATE TABLE IF NOT EXISTS jade_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    stoneId TEXT NOT NULL,
    mode TEXT NOT NULL,
    outcomeId TEXT NOT NULL,
    cost INTEGER NOT NULL,
    payout INTEGER NOT NULL,
    netProfit INTEGER NOT NULL,
    createdAt INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_jade_hist_user ON jade_history(guildId, userId, createdAt DESC);

  CREATE TABLE IF NOT EXISTS jade_stats (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    totalCuts INTEGER NOT NULL DEFAULT 0,
    totalSpent INTEGER NOT NULL DEFAULT 0,
    totalWon INTEGER NOT NULL DEFAULT 0,
    netProfit INTEGER NOT NULL DEFAULT 0,
    emperorHits INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (guildId, userId)
  );
`);

const fmt = (n) => Number(n || 0).toLocaleString('vi-VN');
const cooldowns = new Map();       // guildId:userId -> timestamp
const activeSessions = new Map();  // sessionId -> { id, guildId, ownerId, stoneId, price, createdAt, done }

setInterval(() => {
  const now = Date.now();
  for (const [k, ts] of cooldowns) {
    if (now - ts > cfg.COOLDOWN_MS * 6) cooldowns.delete(k);
  }
  for (const [sid, s] of activeSessions) {
    if (now - s.createdAt > 10 * 60_000) activeSessions.delete(sid);
  }
}, 5 * 60_000).unref();

function isEnabled(guildId) {
  const row = db.prepare('SELECT enabled FROM jade_settings WHERE guildId = ?').get(guildId);
  return row ? Boolean(row.enabled) : true;
}

function setEnabled(guildId, enabled) {
  db.prepare(`
    INSERT INTO jade_settings (guildId, enabled, updatedAt)
    VALUES (?, ?, ?)
    ON CONFLICT(guildId) DO UPDATE SET enabled = excluded.enabled, updatedAt = excluded.updatedAt
  `).run(guildId, enabled ? 1 : 0, Date.now());
  return isEnabled(guildId);
}

function checkCooldown(guildId, userId) {
  const key = `${guildId}:${userId}`;
  const last = cooldowns.get(key) || 0;
  const remain = cfg.COOLDOWN_MS - (Date.now() - last);
  return remain > 0 ? Math.ceil(remain / 1000) : 0;
}

function rollOutcome(modeId) {
  const mode = cfg.CUT_MODES[modeId] || cfg.CUT_MODES.gentle;
  const total = mode.weights.reduce((s, w) => s + w.chance, 0);
  const roll = (crypto.randomInt(0, 100_000) / 100_000) * total;
  let acc = 0;
  for (const w of mode.weights) {
    acc += w.chance;
    if (roll <= acc) return cfg.OUTCOMES[w.id];
  }
  return cfg.OUTCOMES.phe_thach_vo;
}

async function buyStoneSession(guildId, userId, stoneId) {
  if (!isEnabled(guildId)) {
    return { ok: false, error: '🔒 Trò chơi **Đổ Ngọc – Vua Đổ Thạch** hiện đang tạm tắt bởi Quản trị viên.' };
  }
  const stone = cfg.STONES[stoneId];
  if (!stone) return { ok: false, error: 'Loại phôi đá không hợp lệ.' };

  const waitSec = checkCooldown(guildId, userId);
  if (waitSec > 0) {
    return { ok: false, error: `⏳ Chờ **${waitSec} giây** nữa để tiếp tục đổ thạch nhé!` };
  }

  return wallet.withUserLock(guildId, userId, async () => {
    const spent = wallet.removeCoins(guildId, userId, stone.price, 'jade.buy_stone', stone.id);
    if (!spent.ok) {
      return {
        ok: false,
        error: `❌ Số dư không đủ! Cần **${fmt(stone.price)}** ${gzw.currency.emoji} để mua **${stone.name}** (hiện có **${fmt(spent.balance || 0)}** ${gzw.currency.emoji}).`
      };
    }

    cooldowns.set(`${guildId}:${userId}`, Date.now());
    db.prepare(`
      INSERT INTO jade_inventory (guildId, userId, stoneId, qty)
      VALUES (?, ?, ?, 1)
      ON CONFLICT(guildId, userId, stoneId) DO UPDATE SET qty = qty + 1
    `).run(guildId, userId, stone.id);

    const sessionId = crypto.randomBytes(5).toString('hex');
    const session = {
      id: sessionId,
      guildId,
      ownerId: userId,
      stoneId: stone.id,
      price: stone.price,
      createdAt: Date.now(),
      done: false
    };
    activeSessions.set(sessionId, session);
    return { ok: true, session, stone, balanceAfter: spent.balanceAfter };
  });
}

function getSession(sessionId) {
  return activeSessions.get(sessionId) || null;
}

async function cutSessionStone(sessionId, userId, modeId) {
  const session = activeSessions.get(sessionId);
  if (!session) return { ok: false, error: '⌛ Phiên mở phôi này đã hết hạn hoặc không tồn tại.' };
  if (session.ownerId !== userId) {
    return { ok: false, notOwner: true, error: '🔒 Chỉ chủ phôi đá mới được bấm cắt phôi này!' };
  }
  if (session.done) {
    return { ok: false, error: '✅ Phôi đá này đã được mở xong rồi!' };
  }

  const stone = cfg.STONES[session.stoneId];
  const mode = cfg.CUT_MODES[modeId];
  if (!stone || !mode) return { ok: false, error: 'Thao tác cắt phôi không hợp lệ.' };

  return wallet.withUserLock(session.guildId, userId, async () => {
    if (session.done) return { ok: false, error: '✅ Phôi đá này đã được mở xong rồi!' };
    session.done = true;

    // Trừ 1 phôi trong kho phôi
    db.prepare('UPDATE jade_inventory SET qty = MAX(0, qty - 1) WHERE guildId = ? AND userId = ? AND stoneId = ?')
      .run(session.guildId, userId, stone.id);

    const outcome = rollOutcome(mode.id);
    const payout = Math.round(stone.price * outcome.multiplier);
    const netProfit = payout - stone.price;

    let balanceAfter = wallet.getCoins(session.guildId, userId);
    if (payout > 0) {
      const added = wallet.addCoins(session.guildId, userId, payout, `jade.cut.${outcome.id}`, `${stone.id}:${mode.id}`);
      balanceAfter = added.balanceAfter;
    }

    const now = Date.now();
    db.prepare(`
      INSERT INTO jade_history (guildId, userId, stoneId, mode, outcomeId, cost, payout, netProfit, createdAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(session.guildId, userId, stone.id, mode.id, outcome.id, stone.price, payout, netProfit, now);

    db.prepare(`
      INSERT INTO jade_stats (guildId, userId, totalCuts, totalSpent, totalWon, netProfit, emperorHits)
      VALUES (?, ?, 1, ?, ?, ?, ?)
      ON CONFLICT(guildId, userId) DO UPDATE SET
        totalCuts = totalCuts + 1,
        totalSpent = totalSpent + excluded.totalSpent,
        totalWon = totalWon + excluded.totalWon,
        netProfit = netProfit + excluded.netProfit,
        emperorHits = emperorHits + excluded.emperorHits
    `).run(session.guildId, userId, stone.price, payout, netProfit, outcome.id === 'de_vuong_luc' ? 1 : 0);

    activeSessions.delete(sessionId);
    return { ok: true, session, stone, mode, outcome, payout, netProfit, balanceAfter };
  });
}

function getUserJadeProfile(guildId, userId) {
  const coins = wallet.getCoins(guildId, userId);
  const invRows = db.prepare('SELECT stoneId, qty FROM jade_inventory WHERE guildId = ? AND userId = ? AND qty > 0').all(guildId, userId);
  const stats = db.prepare('SELECT * FROM jade_stats WHERE guildId = ? AND userId = ?').get(guildId, userId) || {
    totalCuts: 0, totalSpent: 0, totalWon: 0, netProfit: 0, emperorHits: 0
  };
  const history = db.prepare('SELECT * FROM jade_history WHERE guildId = ? AND userId = ? ORDER BY id DESC LIMIT 10').all(guildId, userId);
  return { coins, invRows, stats, history };
}

function getTopJadeProfit(guildId, limit = 10) {
  return db.prepare(`
    SELECT * FROM jade_stats
    WHERE guildId = ? AND totalCuts > 0
    ORDER BY netProfit DESC, totalWon DESC
    LIMIT ?
  `).all(guildId, Math.max(1, Math.min(25, limit)));
}

function buildCutSessionPayload(client, guild, session, stone, balanceAfter) {
  const embed = gzwEmbed(client, {
    color: stone.color,
    section: `${guild?.name || 'GZW'} • Đổ Ngọc — Vua Đổ Thạch`,
    title: `${stone.emoji} Phôi ${stone.name} Đã Lên Bàn Cắt!`,
    description: [
      `> *${stone.desc}*`,
      '',
      `👤 **Chủ phôi:** <@${session.ownerId}>`,
      `💰 **Giá phôi đã trừ:** \`${fmt(stone.price)}\` ${gzw.currency.emoji} · **Số dư còn:** \`${fmt(balanceAfter)}\` ${gzw.currency.emoji}`,
      '',
      '🔪 **Rạch Nhẹ:** An toàn hơn, tỉ lệ hoàn 10% & Băng Chủng x1.5 cao, ít nổ lớn.',
      '🔨 **Bổ Mạnh:** Dễ vỡ mất trắng, nhưng tăng mạnh tỉ lệ **Huyết Ngọc x3** & **Đế Vương Lục x10**!'
    ].join('\n'),
    footer: 'Chỉ chủ phôi mới được bấm nút cắt • Chọn kỹ trước khi xuống dao!'
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`jade:cut:${session.id}:gentle`)
      .setLabel('Rạch Nhẹ (An Toàn)')
      .setEmoji('🔪')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`jade:cut:${session.id}:smash`)
      .setLabel('Bổ Mạnh (Nổ Lớn)')
      .setEmoji('🔨')
      .setStyle(ButtonStyle.Danger)
  );
  return { embeds: [embed], components: [row], allowedMentions: { users: [session.ownerId] } };
}

function buildCutResultPayload(client, guild, res) {
  const sign = res.netProfit >= 0 ? '+' : '';
  const embed = gzwEmbed(client, {
    color: res.outcome.color,
    section: `${guild?.name || 'GZW'} • Kết Quả Đổ Thạch`,
    title: `${res.outcome.emoji} ${res.outcome.name}!`,
    description: [
      `> ${res.outcome.flavor}`,
      '',
      `🪨 **Phôi đá:** ${res.stone.emoji} **${res.stone.name}** (\`${fmt(res.stone.price)}\` ${gzw.currency.emoji})`,
      `⚒️ **Kỹ thuật cắt:** ${res.mode.emoji} **${res.mode.label}**`,
      `💎 **Thu về:** **${fmt(res.payout)}** ${gzw.currency.emoji} (**Lãi/Lỗ:** \`${sign}${fmt(res.netProfit)}\`)`,
      `👛 **Số dư hiện tại:** **${fmt(res.balanceAfter)}** ${gzw.currency.emoji}`
    ].join('\n'),
    footer: `Chủ phôi: ${res.session.ownerId} • Dùng /games muaphoi để chơi tiếp!`
  });

  const disabledRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('jade:done:1').setLabel(`Đã cắt: ${res.mode.label}`).setEmoji(res.mode.emoji).setStyle(ButtonStyle.Secondary).setDisabled(true),
    new ButtonBuilder().setCustomId('jade:done:2').setLabel(`${res.outcome.name} (${res.outcome.multiplier}x)`).setEmoji(res.outcome.emoji).setStyle(res.netProfit > 0 ? ButtonStyle.Success : ButtonStyle.Secondary).setDisabled(true)
  );
  return { embeds: [embed], components: [disabledRow], allowedMentions: { parse: [] } };
}

module.exports = {
  isEnabled,
  setEnabled,
  checkCooldown,
  rollOutcome,
  buyStoneSession,
  getSession,
  cutSessionStone,
  getUserJadeProfile,
  getTopJadeProfit,
  buildCutSessionPayload,
  buildCutResultPayload
};
