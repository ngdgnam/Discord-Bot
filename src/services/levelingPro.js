'use strict';

const { PermissionFlagsBits } = require('discord.js');
const db = require('../database/db');
const levelsDb = require('../database/levels');
const { GZW_COLORS, gzwEmbed } = require('./theme');
const { isHomeGuild } = require('./publicGuild');

const DEFAULT_LEVEL_UP_CHANNEL_ID = '1552181212188250143';
let voiceXpTimer = null;

function getLevelSettings(guildId) {
  const home = isHomeGuild(guildId);
  const row = db.prepare('SELECT * FROM level_settings WHERE guildId = ?').get(guildId);
  if (row) {
    return {
      ...row,
      announceChannelId: row.announceChannelId || (home ? DEFAULT_LEVEL_UP_CHANNEL_ID : 'current')
    };
  }
  return {
    guildId,
    enabled: 1,
    announceChannelId: home ? DEFAULT_LEVEL_UP_CHANNEL_ID : 'current',
    announceMessage: '',
    xpMin: 15,
    xpMax: 25,
    cooldownSec: 45,
    voiceXpPerMin: 10,
    stackRoles: 1,
    updatedAt: 0
  };
}

function saveLevelSettings(guildId, patch) {
  const cur = getLevelSettings(guildId);
  const next = {
    ...cur,
    ...patch,
    guildId,
    updatedAt: Date.now()
  };
  db.prepare(`
    INSERT INTO level_settings (
      guildId, enabled, announceChannelId, announceMessage,
      xpMin, xpMax, cooldownSec, voiceXpPerMin, stackRoles, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(guildId) DO UPDATE SET
      enabled = excluded.enabled,
      announceChannelId = excluded.announceChannelId,
      announceMessage = excluded.announceMessage,
      xpMin = excluded.xpMin,
      xpMax = excluded.xpMax,
      cooldownSec = excluded.cooldownSec,
      voiceXpPerMin = excluded.voiceXpPerMin,
      stackRoles = excluded.stackRoles,
      updatedAt = excluded.updatedAt
  `).run(
    next.guildId,
    next.enabled ? 1 : 0,
    next.announceChannelId || null,
    String(next.announceMessage || '').slice(0, 400),
    Math.max(1, Math.min(200, Number(next.xpMin) || 15)),
    Math.max(1, Math.min(300, Number(next.xpMax) || 25)),
    Math.max(5, Math.min(300, Number(next.cooldownSec) || 45)),
    Math.max(0, Math.min(100, Number(next.voiceXpPerMin) || 10)),
    next.stackRoles ? 1 : 0,
    next.updatedAt
  );
  return next;
}

// ==================== Level Role Rewards ====================
function listRewards(guildId) {
  return db.prepare('SELECT * FROM level_rewards WHERE guildId = ? ORDER BY level ASC').all(guildId);
}

function setReward(guildId, level, roleId) {
  const lv = Math.max(1, Math.min(500, Math.floor(Number(level) || 1)));
  db.prepare(`
    INSERT INTO level_rewards (guildId, level, roleId)
    VALUES (?, ?, ?)
    ON CONFLICT(guildId, level) DO UPDATE SET roleId = excluded.roleId
  `).run(guildId, lv, roleId);
  return listRewards(guildId);
}

function removeReward(guildId, level) {
  return db.prepare('DELETE FROM level_rewards WHERE guildId = ? AND level = ?').run(guildId, Number(level)).changes > 0;
}

// ==================== XP Boosters & Ignored Channels ====================
function listBoosters(guildId) {
  return db.prepare('SELECT * FROM level_boosters WHERE guildId = ? ORDER BY targetType ASC, multiplier DESC').all(guildId);
}

function setBooster(guildId, targetType, targetId, multiplier) {
  const mult = Math.max(0, Math.min(10, Number(multiplier) || 1));
  db.prepare(`
    INSERT INTO level_boosters (guildId, targetType, targetId, multiplier)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(guildId, targetType, targetId) DO UPDATE SET multiplier = excluded.multiplier
  `).run(guildId, targetType === 'channel' ? 'channel' : 'role', targetId, mult);
  return listBoosters(guildId);
}

function removeBooster(guildId, targetType, targetId) {
  return db.prepare('DELETE FROM level_boosters WHERE guildId = ? AND targetType = ? AND targetId = ?')
    .run(guildId, targetType === 'channel' ? 'channel' : 'role', targetId).changes > 0;
}

/**
 * Tính hệ số nhân XP thực tế của 1 thành viên tại 1 kênh:
 * - Nếu kênh có multiplier = 0 -> kênh bị tắt XP (trả về 0).
 * - Lấy hệ số cao nhất trong các Role Booster của member, nhân với hệ số kênh (nếu có).
 */
function computeEffectiveMultiplier(guildId, member, channelId = null) {
  const boosters = listBoosters(guildId);
  let channelMult = 1;
  if (channelId) {
    const chB = boosters.find((b) => b.targetType === 'channel' && b.targetId === channelId);
    if (chB) {
      if (Number(chB.multiplier) <= 0) return 0;
      channelMult = Number(chB.multiplier);
    }
  }

  let roleMult = 1;
  if (member?.roles?.cache) {
    for (const b of boosters) {
      if (b.targetType === 'role' && member.roles.cache.has(b.targetId)) {
        if (Number(b.multiplier) <= 0) return 0;
        if (Number(b.multiplier) > roleMult) roleMult = Number(b.multiplier);
      }
    }
  }

  return Math.round(roleMult * channelMult * 100) / 100;
}

// ==================== Custom Rank Card Prefs ====================
function getCardPrefs(userId) {
  const row = db.prepare('SELECT * FROM level_card_prefs WHERE userId = ?').get(userId);
  if (row) return row;
  return { userId, theme: 'kosmos', accentColor: '#8b5cf6', updatedAt: 0 };
}

function saveCardPrefs(userId, { theme, accentColor }) {
  const cur = getCardPrefs(userId);
  const nextTheme = ['kosmos', 'cyber', 'gold', 'emerald', 'crimson'].includes(theme) ? theme : cur.theme;
  const nextColor = /^#[0-9a-fA-F]{6}$/.test(String(accentColor || '').trim())
    ? String(accentColor).trim()
    : cur.accentColor;

  db.prepare(`
    INSERT INTO level_card_prefs (userId, theme, accentColor, updatedAt)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(userId) DO UPDATE SET theme = excluded.theme, accentColor = excluded.accentColor, updatedAt = excluded.updatedAt
  `).run(userId, nextTheme, nextColor, Date.now());
  return getCardPrefs(userId);
}

/**
 * Tự động trao Role thưởng khi thành viên đạt mốc Level (tôn trọng cài đặt stackRoles & an toàn quyền).
 */
async function syncLevelRoles(guild, member, newLevel) {
  if (!guild || !member || member.user?.bot) return [];
  const rewards = listRewards(guild.id);
  if (!rewards.length) return [];

  const settings = getLevelSettings(guild.id);
  const me = guild.members.me;
  if (!me) return [];

  const eligible = rewards.filter((r) => newLevel >= r.level);
  if (!eligible.length) return [];

  const toKeepIds = settings.stackRoles
    ? eligible.map((r) => r.roleId)
    : [eligible[eligible.length - 1].roleId];

  const granted = [];
  for (const roleId of toKeepIds) {
    const role = guild.roles.cache.get(roleId);
    if (!role || role.managed || role.position >= me.roles.highest.position
      || role.permissions.has(PermissionFlagsBits.Administrator)
      || role.permissions.has(PermissionFlagsBits.ManageGuild)) continue;
    if (!member.roles.cache.has(roleId)) {
      const ok = await member.roles.add(role, `GZW Leveling Reward (Level ${newLevel})`).then(() => true).catch(() => false);
      if (ok) granted.push(role);
    }
  }

  // Nếu không cộng dồn (stackRoles = 0) thì gỡ các role mốc thấp hơn
  if (!settings.stackRoles) {
    const keepSet = new Set(toKeepIds);
    for (const r of rewards) {
      if (!keepSet.has(r.roleId) && member.roles.cache.has(r.roleId)) {
        const role = guild.roles.cache.get(r.roleId);
        if (role && role.position < me.roles.highest.position) {
          await member.roles.remove(role, 'GZW Leveling Reward replace').catch(() => {});
        }
      }
    }
  }

  return granted;
}

/**
 * Gửi thông báo lên cấp đẹp mắt khi thành viên lên Level mới.
 */
async function announceLevelUp(client, guild, member, newLevel, grantedRoles = [], fallbackChannel = null) {
  const settings = getLevelSettings(guild.id);
  if (!settings.enabled) return;

  let targetCh = null;
  if (settings.announceChannelId === 'off') return;
  if (settings.announceChannelId === 'current') {
    targetCh = fallbackChannel;
  } else {
    const chId = settings.announceChannelId || DEFAULT_LEVEL_UP_CHANNEL_ID;
    targetCh = guild.channels.cache.get(chId)
      || await guild.channels.fetch(chId).catch(() => null)
      || fallbackChannel;
  }
  if (!targetCh || !targetCh.isTextBased()) return;

  const template = settings.announceMessage?.trim()
    || '🎉 Chúc mừng {user} đã thăng hạng lên **Level {level}** tại **{server}**!';
  const text = template
    .replace(/\{user\}/gi, `<@${member.id}>`)
    .replace(/\{username\}/gi, member.user.username)
    .replace(/\{level\}/gi, String(newLevel))
    .replace(/\{server\}/gi, guild.name);

  const rewardLine = grantedRoles.length
    ? `\n🏅 **Mở khoá Role thưởng:** ${grantedRoles.map((r) => `<@&${r.id}>`).join(', ')}`
    : '';

  const embed = gzwEmbed(client, {
    color: GZW_COLORS.gold,
    section: 'GZW Leveling • Thăng Cấp',
    title: `⬆️ LEVEL UP — Cấp ${newLevel}!`,
    description: `${text}${rewardLine}`,
    thumbnail: member.user.displayAvatarURL({ size: 256 }),
    footer: `Dùng /rank view để xem Thẻ Rank PNG của bạn • HQMT • GZW Team`
  });

  await targetCh.send({
    content: `<@${member.id}>`,
    embeds: [embed],
    allowedMentions: { users: [member.id] }
  }).catch(() => {});
}

/**
 * Xử lý cộng XP chat (dùng hệ số Booster + tự trao Role thưởng + thông báo lên cấp).
 */
async function handleChatXp(message, client) {
  if (!message?.guild || !message.member || message.author?.bot) return null;
  const settings = getLevelSettings(message.guildId);
  if (!settings.enabled) return null;
  if (!levelsDb.canGainXp(message.guildId, message.author.id, settings.cooldownSec)) return null;

  const mult = computeEffectiveMultiplier(message.guildId, message.member, message.channelId);
  if (mult <= 0) return null;

  const min = Math.min(settings.xpMin, settings.xpMax);
  const max = Math.max(settings.xpMin, settings.xpMax);
  const baseXp = Math.floor(Math.random() * (max - min + 1)) + min;
  const finalXp = Math.max(1, Math.round(baseXp * mult));

  const res = levelsDb.addXp(message.guildId, message.author.id, finalXp);
  if (res.leveledUp) {
    const granted = await syncLevelRoles(message.guild, message.member, res.newLevel).catch(() => []);
    await announceLevelUp(client, message.guild, message.member, res.newLevel, granted, message.channel).catch(() => {});
  }
  return res;
}

/**
 * Bộ cộng Voice XP mỗi 60 giây cho thành viên đang thoại thực sự (không tự tắt mic/loa, không AFK, phòng >= 2 người).
 */
function startVoiceXpScheduler(client) {
  if (voiceXpTimer) clearInterval(voiceXpTimer);
  voiceXpTimer = setInterval(async () => {
    for (const guild of client.guilds.cache.values()) {
      const settings = getLevelSettings(guild.id);
      if (!settings.enabled || !settings.voiceXpPerMin || settings.voiceXpPerMin <= 0) continue;

      for (const ch of guild.channels.cache.values()) {
        if (!ch.isVoiceBased?.()) continue;
        if (guild.afkChannelId && ch.id === guild.afkChannelId) continue;

        const humans = [...ch.members.values()].filter((m) => !m.user.bot && !m.voice.deaf && !m.voice.selfDeaf);
        if (humans.length < 2) continue; // yêu cầu tối thiểu 2 người thật để chống treo farm XP

        for (const member of humans) {
          if (member.voice.mute || member.voice.selfMute) continue;
          const mult = computeEffectiveMultiplier(guild.id, member, ch.id);
          if (mult <= 0) continue;
          const gain = Math.max(1, Math.round(settings.voiceXpPerMin * mult));
          const res = levelsDb.addXp(guild.id, member.id, gain, { updateTimestamp: false });
          if (res.leveledUp) {
            const granted = await syncLevelRoles(guild, member, res.newLevel).catch(() => []);
            await announceLevelUp(client, guild, member, res.newLevel, granted, null).catch(() => {});
          }
        }
      }
    }
  }, 60_000);
  if (typeof voiceXpTimer.unref === 'function') voiceXpTimer.unref();
}

module.exports = {
  DEFAULT_LEVEL_UP_CHANNEL_ID,
  getLevelSettings,
  saveLevelSettings,
  listRewards,
  setReward,
  removeReward,
  listBoosters,
  setBooster,
  removeBooster,
  computeEffectiveMultiplier,
  getCardPrefs,
  saveCardPrefs,
  syncLevelRoles,
  announceLevelUp,
  handleChatXp,
  startVoiceXpScheduler
};
