'use strict';

const db = require('../database/db');
const eco = require('../database/economy');

const CREATE_COST = 500;

const ROLES = {
  leader: { label: 'Guild Master (Chủ hội)', rank: 6 },
  deputy: { label: 'Deputy (Phó hội)', rank: 5 },
  commander: { label: 'Commander (Chỉ huy)', rank: 4 },
  officer: { label: 'Officer (Quản lý)', rank: 3 },
  member: { label: 'Member (Thành viên)', rank: 2 },
  recruit: { label: 'Recruit (Tân binh)', rank: 1 }
};

function getMemberGuild(guildId, userId) {
  const mem = db.prepare('SELECT * FROM rpg_guild_members WHERE guildId = ? AND userId = ?').get(guildId, userId);
  if (!mem) return null;
  const g = db.prepare('SELECT * FROM rpg_guilds WHERE id = ?').get(mem.rpgGuildId);
  if (!g) return null;
  return { guild: g, member: mem };
}

function createGuild(guildId, userId, { name, tag, emblem = '⚔️', description = '' }) {
  if (getMemberGuild(guildId, userId)) return { error: 'ALREADY_IN_GUILD' };
  const bal = eco.getWallet(guildId, userId).balance;
  if (bal < CREATE_COST) return { error: 'NOT_ENOUGH_COINS', cost: CREATE_COST, bal };

  const cleanName = String(name || '').trim().slice(0, 30);
  const cleanTag = String(tag || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  if (!cleanName || cleanTag.length < 2) return { error: 'INVALID_INPUT' };

  const dup = db.prepare('SELECT id FROM rpg_guilds WHERE guildId = ? AND (LOWER(name) = LOWER(?) OR LOWER(tag) = LOWER(?))')
    .get(guildId, cleanName, cleanTag);
  if (dup) return { error: 'DUPLICATE' };

  eco.spendCoins(guildId, userId, CREATE_COST, 'guild', `Thành lập bang hội [${cleanTag}]`);
  const now = Date.now();
  const info = db.prepare(`
    INSERT INTO rpg_guilds (guildId, name, tag, emblem, description, leaderId, level, xp, treasuryCoins, treasuryStones, researchLv, trainingLv, reputation, createdAt)
    VALUES (?, ?, ?, ?, ?, ?, 1, 0, 0, 0, 1, 1, 10, ?)
  `).run(guildId, cleanName, cleanTag, emblem || '⚔️', String(description || '').slice(0, 140), userId, now);

  db.prepare(`
    INSERT INTO rpg_guild_members (guildId, userId, rpgGuildId, role, contribution, joinedAt)
    VALUES (?, ?, ?, 'leader', ?, ?)
  `).run(guildId, userId, info.lastInsertRowid, CREATE_COST, now);

  db.prepare('INSERT INTO rpg_guild_logs (guildId, rpgGuildId, actorId, action, detail, createdAt) VALUES (?, ?, ?, ?, ?, ?)')
    .run(guildId, info.lastInsertRowid, userId, 'create', `Thành lập bang [${cleanTag}] ${cleanName}`, now);

  return { ok: true, guild: db.prepare('SELECT * FROM rpg_guilds WHERE id = ?').get(info.lastInsertRowid) };
}

function joinGuild(guildId, userId, query) {
  if (getMemberGuild(guildId, userId)) return { error: 'ALREADY_IN_GUILD' };
  const q = String(query || '').trim();
  const g = db.prepare('SELECT * FROM rpg_guilds WHERE guildId = ? AND (LOWER(tag) = LOWER(?) OR LOWER(name) = LOWER(?))')
    .get(guildId, q, q);
  if (!g) return { error: 'NOT_FOUND' };

  const now = Date.now();
  db.prepare('INSERT INTO rpg_guild_members (guildId, userId, rpgGuildId, role, contribution, joinedAt) VALUES (?, ?, ?, ?, 0, ?)')
    .run(guildId, userId, g.id, 'recruit', now);
  db.prepare('INSERT INTO rpg_guild_logs (guildId, rpgGuildId, actorId, action, detail, createdAt) VALUES (?, ?, ?, ?, ?, ?)')
    .run(guildId, g.id, userId, 'join', 'Gia nhập bang hội', now);
  return { ok: true, guild: g };
}

function leaveGuild(guildId, userId) {
  const cur = getMemberGuild(guildId, userId);
  if (!cur) return { error: 'NOT_IN_GUILD' };
  if (cur.member.role === 'leader') return { error: 'LEADER_CANNOT_LEAVE' };
  db.prepare('DELETE FROM rpg_guild_members WHERE guildId = ? AND userId = ?').run(guildId, userId);
  return { ok: true, guild: cur.guild };
}

function donateToGuild(guildId, userId, amount) {
  const cur = getMemberGuild(guildId, userId);
  if (!cur) return { error: 'NOT_IN_GUILD' };
  const coins = Math.floor(Number(amount) || 0);
  if (coins < 10) return { error: 'MIN_DONATE' };
  const bal = eco.getWallet(guildId, userId).balance;
  if (bal < coins) return { error: 'NOT_ENOUGH_COINS', bal };

  eco.spendCoins(guildId, userId, coins, 'guild', `Đóng góp bang [${cur.guild.tag}]`);
  const xpGain = Math.max(5, Math.floor(coins / 10));
  let nextXp = cur.guild.xp + xpGain;
  let nextLv = cur.guild.level;
  while (nextXp >= nextLv * 150) {
    nextXp -= nextLv * 150;
    nextLv += 1;
  }

  db.prepare('UPDATE rpg_guilds SET treasuryCoins = treasuryCoins + ?, xp = ?, level = ?, reputation = reputation + ? WHERE id = ?')
    .run(coins, nextXp, nextLv, Math.max(1, Math.floor(coins / 50)), cur.guild.id);
  db.prepare('UPDATE rpg_guild_members SET contribution = contribution + ? WHERE guildId = ? AND userId = ?')
    .run(coins, guildId, userId);

  return {
    ok: true,
    coins,
    xpGain,
    leveledUp: nextLv > cur.guild.level,
    guild: db.prepare('SELECT * FROM rpg_guilds WHERE id = ?').get(cur.guild.id)
  };
}

function upgradeFacility(guildId, userId, facility) {
  const cur = getMemberGuild(guildId, userId);
  if (!cur) return { error: 'NOT_IN_GUILD' };
  if (!['leader', 'deputy'].includes(cur.member.role)) return { error: 'NO_PERMISSION' };

  const col = facility === 'research' ? 'researchLv' : 'trainingLv';
  const curLv = cur.guild[col];
  const cost = curLv * 300;
  if (cur.guild.treasuryCoins < cost) return { error: 'LOW_TREASURY', cost, current: cur.guild.treasuryCoins };

  db.prepare(`UPDATE rpg_guilds SET treasuryCoins = treasuryCoins - ?, ${col} = ${col} + 1 WHERE id = ?`)
    .run(cost, cur.guild.id);
  return { ok: true, facility, newLevel: curLv + 1, cost };
}

function getGuildMembers(rpgGuildId) {
  return db.prepare('SELECT * FROM rpg_guild_members WHERE rpgGuildId = ? ORDER BY contribution DESC').all(rpgGuildId);
}

function getGuildLeaderboard(guildId, limit = 10) {
  return db.prepare(`
    SELECT g.*, (SELECT COUNT(*) FROM rpg_guild_members m WHERE m.rpgGuildId = g.id) AS memberCount
    FROM rpg_guilds g
    WHERE g.guildId = ?
    ORDER BY g.level DESC, g.reputation DESC, g.treasuryCoins DESC
    LIMIT ?
  `).all(guildId, limit);
}

module.exports = {
  CREATE_COST,
  ROLES,
  getMemberGuild,
  createGuild,
  joinGuild,
  leaveGuild,
  donateToGuild,
  upgradeFacility,
  getGuildMembers,
  getGuildLeaderboard
};
