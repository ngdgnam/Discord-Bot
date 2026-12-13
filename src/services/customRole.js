'use strict';

const db = require('../database/db');

function parseHexColor(input) {
  if (!input) return null;
  const clean = String(input).trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return `#${clean.toUpperCase()}`;
}

function getByUser(guildId, userId) {
  return db.prepare('SELECT * FROM custom_roles WHERE guildId = ? AND userId = ?').get(guildId, userId) || null;
}

function listByGuild(guildId) {
  return db.prepare('SELECT * FROM custom_roles WHERE guildId = ? ORDER BY updatedAt DESC').all(guildId);
}

function triggerEarlyBackup() {
  try {
    const backup = require('../monitor/backup');
    if (typeof backup.scheduleEarlyBackup === 'function') backup.scheduleEarlyBackup();
  } catch { /* bỏ qua */ }
}

function setCustomRole(guildId, userId, roleId, createdBy) {
  const now = Date.now();
  db.prepare(`
    INSERT INTO custom_roles (guildId, userId, roleId, createdBy, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (guildId, userId) DO UPDATE SET
      roleId = excluded.roleId,
      updatedAt = excluded.updatedAt
  `).run(guildId, userId, roleId, createdBy, now, now);
  triggerEarlyBackup();
  return getByUser(guildId, userId);
}

function removeCustomRole(guildId, userId) {
  const existing = getByUser(guildId, userId);
  if (!existing) return null;
  db.prepare('DELETE FROM custom_roles WHERE guildId = ? AND userId = ?').run(guildId, userId);
  triggerEarlyBackup();
  return existing;
}

module.exports = {
  parseHexColor,
  getByUser,
  listByGuild,
  setCustomRole,
  removeCustomRole
};
