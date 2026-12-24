'use strict';

const db = require('./db');

function getUser(guildId, userId) {
  let row = db.prepare('SELECT * FROM levels WHERE guildId = ? AND userId = ?').get(guildId, userId);
  if (!row) {
    db.prepare('INSERT INTO levels (guildId, userId, xp, level, lastMessageAt) VALUES (?, ?, 0, 0, 0)').run(guildId, userId);
    row = { guildId, userId, xp: 0, level: 0, lastMessageAt: 0 };
  }
  return row;
}

function xpForNextLevel(level) {
  const lv = Math.max(0, Math.floor(Number(level) || 0));
  return 5 * (lv ** 2) + 50 * lv + 100;
}

function getCumulativeXp(level, currentXp = 0) {
  let total = Math.max(0, Math.floor(Number(currentXp) || 0));
  const lv = Math.max(0, Math.floor(Number(level) || 0));
  for (let i = 0; i < lv; i++) total += xpForNextLevel(i);
  return total;
}

/**
 * Cộng XP cho user, trả về { leveledUp, oldLevel, newLevel, xp } nếu có thay đổi.
 */
function addXp(guildId, userId, amount, { updateTimestamp = true } = {}) {
  const user = getUser(guildId, userId);
  const oldLevel = user.level;
  let xp = user.xp + Math.max(0, Math.floor(Number(amount) || 0));
  let level = user.level;
  let leveledUp = false;

  while (xp >= xpForNextLevel(level)) {
    xp -= xpForNextLevel(level);
    level += 1;
    leveledUp = true;
  }

  const nextTs = updateTimestamp ? Date.now() : user.lastMessageAt;
  db.prepare('UPDATE levels SET xp = ?, level = ?, lastMessageAt = ? WHERE guildId = ? AND userId = ?')
    .run(xp, level, nextTs, guildId, userId);

  return { leveledUp, oldLevel, newLevel: level, xp };
}

/** Trừ XP cho user (tự hạ cấp nếu cần, không âm dưới Level 0 / 0 XP). */
function removeXp(guildId, userId, amount) {
  const user = getUser(guildId, userId);
  let xp = user.xp - Math.max(0, Math.floor(Number(amount) || 0));
  let level = user.level;

  while (xp < 0 && level > 0) {
    level -= 1;
    xp += xpForNextLevel(level);
  }
  if (xp < 0) xp = 0;

  db.prepare('UPDATE levels SET xp = ?, level = ? WHERE guildId = ? AND userId = ?')
    .run(xp, level, guildId, userId);

  return { newLevel: level, xp };
}

function setLevel(guildId, userId, level) {
  getUser(guildId, userId);
  const lv = Math.max(0, Math.min(500, Math.floor(Number(level) || 0)));
  db.prepare('UPDATE levels SET level = ?, xp = 0 WHERE guildId = ? AND userId = ?')
    .run(lv, guildId, userId);
  return { level: lv, xp: 0 };
}

function setXp(guildId, userId, xpAmount) {
  const user = getUser(guildId, userId);
  let xp = Math.max(0, Math.floor(Number(xpAmount) || 0));
  let level = user.level;
  while (xp >= xpForNextLevel(level)) {
    xp -= xpForNextLevel(level);
    level += 1;
  }
  db.prepare('UPDATE levels SET xp = ?, level = ? WHERE guildId = ? AND userId = ?')
    .run(xp, level, guildId, userId);
  return { level, xp };
}

function resetMember(guildId, userId) {
  db.prepare('DELETE FROM levels WHERE guildId = ? AND userId = ?').run(guildId, userId);
  return true;
}

function resetServer(guildId) {
  const res = db.prepare('DELETE FROM levels WHERE guildId = ?').run(guildId);
  return res.changes || 0;
}

function canGainXp(guildId, userId, cooldownSeconds) {
  const user = getUser(guildId, userId);
  return Date.now() - user.lastMessageAt >= cooldownSeconds * 1000;
}

function getRank(guildId, userId) {
  const rows = db.prepare('SELECT userId FROM levels WHERE guildId = ? ORDER BY level DESC, xp DESC').all(guildId);
  const idx = rows.findIndex((r) => r.userId === userId);
  return idx >= 0 ? idx + 1 : rows.length + 1;
}

function getTotalRanked(guildId) {
  return db.prepare('SELECT COUNT(*) AS cnt FROM levels WHERE guildId = ?').get(guildId)?.cnt || 0;
}

module.exports = {
  getUser,
  addXp,
  removeXp,
  setLevel,
  setXp,
  resetMember,
  resetServer,
  canGainXp,
  xpForNextLevel,
  getCumulativeXp,
  getRank,
  getTotalRanked
};
