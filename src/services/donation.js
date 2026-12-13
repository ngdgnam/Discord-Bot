'use strict';

const db = require('../database/db');

function triggerEarlyBackup() {
  try {
    const backup = require('../monitor/backup');
    if (typeof backup.scheduleEarlyBackup === 'function') backup.scheduleEarlyBackup();
  } catch { /* bỏ qua */ }
}

function getUserStats(guildId, userId) {
  const row = db.prepare('SELECT * FROM server_donations WHERE guildId = ? AND userId = ?').get(guildId, userId)
    || { guildId, userId, totalAmount: 0, donationCount: 0, lastDonatedAt: 0 };
  const rankRow = db.prepare('SELECT COUNT(*) + 1 AS rank FROM server_donations WHERE guildId = ? AND totalAmount > ?')
    .get(guildId, row.totalAmount);
  const rewards = listRewards(guildId);
  const nextReward = rewards.find((r) => r.threshold > row.totalAmount) || null;
  const unlockedRewards = rewards.filter((r) => r.threshold <= row.totalAmount);
  return {
    ...row,
    rank: row.totalAmount > 0 ? Number(rankRow?.rank || 1) : null,
    unlockedRewards,
    nextReward
  };
}

function addDonation(guildId, userId, amount) {
  const clean = Math.max(1, Math.floor(Number(amount) || 0));
  const now = Date.now();
  const prev = getUserStats(guildId, userId).totalAmount;
  db.prepare(`
    INSERT INTO server_donations (guildId, userId, totalAmount, donationCount, lastDonatedAt)
    VALUES (?, ?, ?, 1, ?)
    ON CONFLICT (guildId, userId) DO UPDATE SET
      totalAmount = totalAmount + excluded.totalAmount,
      donationCount = donationCount + 1,
      lastDonatedAt = excluded.lastDonatedAt
  `).run(guildId, userId, clean, now);
  const updated = getUserStats(guildId, userId);
  const newlyUnlocked = updated.unlockedRewards.filter((r) => r.threshold > prev);
  triggerEarlyBackup();
  return { stats: updated, added: clean, newlyUnlocked };
}

function subtractDonation(guildId, userId, amount) {
  const clean = Math.max(1, Math.floor(Number(amount) || 0));
  const cur = getUserStats(guildId, userId);
  const nextTotal = Math.max(0, cur.totalAmount - clean);
  db.prepare(`
    INSERT INTO server_donations (guildId, userId, totalAmount, donationCount, lastDonatedAt)
    VALUES (?, ?, ?, 0, ?)
    ON CONFLICT (guildId, userId) DO UPDATE SET
      totalAmount = excluded.totalAmount
  `).run(guildId, userId, nextTotal, Date.now());
  triggerEarlyBackup();
  return { stats: getUserStats(guildId, userId), subtracted: clean };
}

function getServerStats(guildId, limit = 10) {
  const agg = db.prepare(`
    SELECT COALESCE(SUM(totalAmount), 0) AS totalAmount,
           COALESCE(SUM(donationCount), 0) AS totalCount,
           COUNT(*) AS donorCount
    FROM server_donations
    WHERE guildId = ? AND totalAmount > 0
  `).get(guildId);
  const top = db.prepare(`
    SELECT userId, totalAmount, donationCount, lastDonatedAt
    FROM server_donations
    WHERE guildId = ? AND totalAmount > 0
    ORDER BY totalAmount DESC, lastDonatedAt ASC
    LIMIT ?
  `).all(guildId, limit);
  return {
    totalAmount: Number(agg?.totalAmount || 0),
    totalCount: Number(agg?.totalCount || 0),
    donorCount: Number(agg?.donorCount || 0),
    top,
    rewards: listRewards(guildId)
  };
}

function addReward(guildId, threshold, roleId, createdBy) {
  const clean = Math.max(1, Math.floor(Number(threshold) || 0));
  db.prepare(`
    INSERT INTO server_donation_rewards (guildId, threshold, roleId, createdBy, createdAt)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (guildId, threshold) DO UPDATE SET
      roleId = excluded.roleId,
      createdBy = excluded.createdBy,
      createdAt = excluded.createdAt
  `).run(guildId, clean, roleId, createdBy, Date.now());
  triggerEarlyBackup();
  return listRewards(guildId);
}

function removeReward(guildId, threshold) {
  const clean = Math.max(1, Math.floor(Number(threshold) || 0));
  const ok = db.prepare('DELETE FROM server_donation_rewards WHERE guildId = ? AND threshold = ?').run(guildId, clean).changes > 0;
  if (ok) triggerEarlyBackup();
  return ok;
}

function listRewards(guildId) {
  return db.prepare('SELECT * FROM server_donation_rewards WHERE guildId = ? ORDER BY threshold ASC').all(guildId);
}

module.exports = {
  getUserStats,
  addDonation,
  subtractDonation,
  getServerStats,
  addReward,
  removeReward,
  listRewards
};
