'use strict';

const db = require('../database/db');

function isBanned(guildId, userId) {
  if (!guildId || !userId) return false;
  return Boolean(db.prepare('SELECT 1 FROM confession_bans WHERE guildId = ? AND userId = ?').get(guildId, userId));
}

function banUser(guildId, userId, moderatorId, reason = '') {
  db.prepare(`
    INSERT OR REPLACE INTO confession_bans (guildId, userId, reason, bannedBy, createdAt)
    VALUES (?, ?, ?, ?, ?)
  `).run(guildId, userId, String(reason || '').slice(0, 200), moderatorId, Date.now());
}

function unbanUser(guildId, userId) {
  return db.prepare('DELETE FROM confession_bans WHERE guildId = ? AND userId = ?').run(guildId, userId).changes > 0;
}

function clearBans(guildId) {
  return db.prepare('DELETE FROM confession_bans WHERE guildId = ?').run(guildId).changes;
}

function listBans(guildId) {
  return db.prepare('SELECT * FROM confession_bans WHERE guildId = ? ORDER BY createdAt DESC').all(guildId);
}

function saveCustomConfig(guildId, { menuTitle, postTitle, colorHex, logChannelId }) {
  db.prepare('INSERT OR IGNORE INTO social_settings (guildId, updatedAt) VALUES (?, ?)').run(guildId, Date.now());
  const cur = db.prepare('SELECT * FROM social_settings WHERE guildId = ?').get(guildId) || {};
  const nextMenu = menuTitle !== undefined ? (menuTitle || null) : cur.confessionMenuTitle;
  const nextPost = postTitle !== undefined ? (postTitle || null) : cur.confessionPostTitle;
  const nextColor = colorHex !== undefined ? (colorHex || null) : cur.confessionColor;
  const nextLog = logChannelId !== undefined ? (logChannelId || null) : cur.confessionLogChannelId;
  db.prepare(`
    UPDATE social_settings
    SET confessionMenuTitle = ?, confessionPostTitle = ?, confessionColor = ?, confessionLogChannelId = ?, updatedAt = ?
    WHERE guildId = ?
  `).run(nextMenu, nextPost, nextColor, nextLog, Date.now(), guildId);
  return db.prepare('SELECT * FROM social_settings WHERE guildId = ?').get(guildId);
}

function resetConfessionConfig(guildId) {
  db.prepare('INSERT OR IGNORE INTO social_settings (guildId, updatedAt) VALUES (?, ?)').run(guildId, Date.now());
  db.prepare(`
    UPDATE social_settings
    SET confessionMenuTitle = NULL, confessionPostTitle = NULL, confessionColor = NULL, confessionApproval = 0, updatedAt = ?
    WHERE guildId = ?
  `).run(Date.now(), guildId);
}

function getCustomConfig(guildId) {
  if (!guildId) return {};
  return db.prepare('SELECT * FROM social_settings WHERE guildId = ?').get(guildId) || {};
}

function parseHexColor(hex, fallback = 0x8b5cf6) {
  if (!hex) return fallback;
  const m = /^#?([0-9a-fA-F]{6})$/.exec(String(hex).trim());
  return m ? Number.parseInt(m[1], 16) : fallback;
}

function createReport(guildId, seq, reporterId, reason) {
  const conf = db.prepare('SELECT * FROM confessions WHERE guildId = ? AND seq = ?').get(guildId, seq);
  if (!conf) return { ok: false, error: 'NOT_FOUND' };
  db.prepare(`
    INSERT INTO confession_reports (guildId, confessionNo, reporterId, reason, createdAt)
    VALUES (?, ?, ?, ?, ?)
  `).run(guildId, seq, reporterId, String(reason || '').slice(0, 400), Date.now());
  return { ok: true, confession: conf };
}

async function deleteConfessionBySeq(guild, seq) {
  const conf = db.prepare('SELECT * FROM confessions WHERE guildId = ? AND seq = ?').get(guild.id, seq);
  if (!conf) return { ok: false, error: 'NOT_FOUND' };
  if (conf.channelId && conf.messageId) {
    const ch = guild.channels.cache.get(conf.channelId) || await guild.channels.fetch(conf.channelId).catch(() => null);
    const msg = ch && await ch.messages.fetch(conf.messageId).catch(() => null);
    if (msg) await msg.delete().catch(() => {});
  }
  db.prepare('DELETE FROM confession_likes WHERE confessionId = ?').run(conf.id);
  db.prepare('DELETE FROM confessions WHERE id = ?').run(conf.id);
  return { ok: true, confession: conf };
}

function getRecentHistory(guildId, days = 30, limit = 15) {
  const since = Date.now() - days * 86_400_000;
  return db.prepare(`
    SELECT seq, topic, content, likesCount, repliesCount, createdAt
    FROM confessions
    WHERE guildId = ? AND status = 'approved' AND createdAt >= ?
    ORDER BY seq DESC
    LIMIT ?
  `).all(guildId, since, limit);
}

function removeUserStoredData(guildId, userId) {
  const likes = db.prepare(`
    DELETE FROM confession_likes
    WHERE userId = ? AND confessionId IN (SELECT id FROM confessions WHERE guildId = ?)
  `).run(userId, guildId).changes;
  const dms = db.prepare('DELETE FROM confession_anon_dms WHERE guildId = ? AND senderId = ?').run(guildId, userId).changes;
  const reports = db.prepare('DELETE FROM confession_reports WHERE guildId = ? AND reporterId = ?').run(guildId, userId).changes;
  return { likes, dms, reports };
}

function recordAnonDm(guildId, senderId, targetId, content) {
  const info = db.prepare(`
    INSERT INTO confession_anon_dms (guildId, senderId, targetId, content, createdAt)
    VALUES (?, ?, ?, ?, ?)
  `).run(guildId, senderId, targetId, String(content || '').slice(0, 1000), Date.now());
  return info.lastInsertRowid;
}

module.exports = {
  isBanned,
  banUser,
  unbanUser,
  clearBans,
  listBans,
  saveCustomConfig,
  resetConfessionConfig,
  getCustomConfig,
  parseHexColor,
  createReport,
  deleteConfessionBySeq,
  getRecentHistory,
  removeUserStoredData,
  recordAnonDm
};
