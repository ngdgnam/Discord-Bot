'use strict';

const { ChannelType, PermissionFlagsBits, OverwriteType } = require('discord.js');
const db = require('../database/db');
const { GZW_COLORS, gzwEmbed } = require('./theme');

// Giới hạn rate limit đổi tên kênh của Discord: tối đa 2 lần / 10 phút / kênh
const MIN_CHANNEL_RENAME_GAP_MS = 5.5 * 60_000;
const PERIODIC_REFRESH_MS = 10 * 60_000;

const COUNTER_TYPES = {
  total:          { label: 'Tổng thành viên',     emoji: '🌍', defaultTpl: '🌍 Tổng thành viên: {count}' },
  members:        { label: 'Thành viên (người)',  emoji: '👥', defaultTpl: '👥 Thành viên: {count}' },
  bots:           { label: 'Bots',                emoji: '🤖', defaultTpl: '🤖 Bots: {count}' },
  boosts:         { label: 'Lượt Boost',          emoji: '💎', defaultTpl: '💎 Boosts: {count}' },
  boost_tier:     { label: 'Cấp Boost Server',    emoji: '🏆', defaultTpl: '🏆 Cấp Boost: {count}' },
  channels:       { label: 'Tổng số kênh',        emoji: '💬', defaultTpl: '💬 Tổng kênh: {count}' },
  text_channels:  { label: 'Kênh văn bản',        emoji: '📝', defaultTpl: '📝 Kênh Chat: {count}' },
  voice_channels: { label: 'Kênh thoại (Voice)',  emoji: '🔊', defaultTpl: '🔊 Kênh Voice: {count}' },
  roles:          { label: 'Tổng vai trò',        emoji: '🏷️', defaultTpl: '🏷️ Vai trò: {count}' },
  emojis:         { label: 'Tổng Emojis',         emoji: '😀', defaultTpl: '😀 Emojis: {count}' },
  in_voice:       { label: 'Đang trong Voice',    emoji: '🎙️', defaultTpl: '🎙️ Đang Voice: {count}' },
  role:           { label: 'Theo vai trò riêng',  emoji: '🎖️', defaultTpl: '🎖️ {role}: {count}' },
  date:           { label: 'Ngày hiện tại (VN)',  emoji: '📅', defaultTpl: '୨ ──── ・ {date} ・ ──── ୧' }
};

const GOAL_TYPES = {
  total:   { label: 'Tổng thành viên',    defaultTpl: '🎯 Mục tiêu: {current}/{target}' },
  members: { label: 'Thành viên (người)', defaultTpl: '🎯 Thành viên: {current}/{target}' },
  boosts:  { label: 'Lượt Boost Server',  defaultTpl: '💎 Mục tiêu Boost: {current}/{target}' }
};

let schedulerTimer = null;
const debouncedGuildTimers = new Map();
const lastMemberFetchAt = new Map();
const MEMBER_FETCH_COOLDOWN_MS = 5 * 60_000;

function formatVnDate(now = new Date()) {
  const vn = new Date(now.getTime() + 7 * 60 * 60_000);
  const dd = String(vn.getUTCDate()).padStart(2, '0');
  const mm = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = vn.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function listCounters(guildId) {
  return db.prepare('SELECT * FROM server_stats_counters WHERE guildId = ? ORDER BY createdAt ASC').all(guildId);
}

function getCounter(channelId) {
  return db.prepare('SELECT * FROM server_stats_counters WHERE channelId = ?').get(channelId) || null;
}

function upsertCounter({ channelId, guildId, type, template, roleId = null }) {
  const now = Date.now();
  db.prepare(`
    INSERT INTO server_stats_counters (channelId, guildId, type, template, roleId, lastValue, lastUpdatedAt, createdAt)
    VALUES (?, ?, ?, ?, ?, NULL, 0, ?)
    ON CONFLICT (channelId) DO UPDATE SET
      type = excluded.type,
      template = excluded.template,
      roleId = excluded.roleId
  `).run(channelId, guildId, type, String(template).slice(0, 100), roleId, now);
  return getCounter(channelId);
}

function deleteCounter(channelId) {
  return db.prepare('DELETE FROM server_stats_counters WHERE channelId = ?').run(channelId).changes > 0;
}

function listGoals(guildId) {
  return db.prepare('SELECT * FROM server_stats_goals WHERE guildId = ? ORDER BY id ASC').all(guildId);
}

function createGoalRecord({ guildId, type, target, channelId = null, announceChannelId = null, template }) {
  const info = db.prepare(`
    INSERT INTO server_stats_goals (guildId, type, target, channelId, announceChannelId, template, reached, reachedAt, createdAt)
    VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?)
  `).run(guildId, type, Math.max(1, Number(target) || 100), channelId, announceChannelId, String(template).slice(0, 100), Date.now());
  return db.prepare('SELECT * FROM server_stats_goals WHERE id = ?').get(info.lastInsertRowid);
}

function deleteGoalRecord(guildId, id) {
  const row = db.prepare('SELECT * FROM server_stats_goals WHERE guildId = ? AND id = ?').get(guildId, id);
  if (!row) return null;
  db.prepare('DELETE FROM server_stats_goals WHERE guildId = ? AND id = ?').run(guildId, id);
  return row;
}

function resetGuildStats(guildId) {
  const counters = listCounters(guildId);
  const goals = listGoals(guildId);
  db.prepare('DELETE FROM server_stats_counters WHERE guildId = ?').run(guildId);
  db.prepare('DELETE FROM server_stats_goals WHERE guildId = ?').run(guildId);
  return { counters, goals };
}

async function computeMetrics(guild, { fetchMembers = false } = {}) {
  const cachedCount = guild.members?.cache?.size || 0;
  const expectedCount = Number(guild.memberCount) || 0;
  const now = Date.now();
  const lastFetch = lastMemberFetchAt.get(guild.id) || 0;
  const needFetch = fetchMembers || (expectedCount > 0 && cachedCount < expectedCount && (now - lastFetch >= MEMBER_FETCH_COOLDOWN_MS));

  if (needFetch && guild.members?.fetch) {
    lastMemberFetchAt.set(guild.id, now);
    await guild.members.fetch().catch(() => {});
  }

  const memberCache = guild.members?.cache;
  const total = expectedCount || memberCache?.size || 0;
  let bots = 0;
  let humans = 0;
  if (memberCache && memberCache.size > 0) {
    for (const m of memberCache.values()) {
      if (m.user?.bot) bots += 1;
      else humans += 1;
    }
  }
  const members = (memberCache && memberCache.size >= total) ? humans : Math.max(0, total - bots);
  const chCache = guild.channels?.cache;
  let textChannels = 0;
  let voiceChannels = 0;
  let inVoice = 0;
  if (chCache) {
    for (const c of chCache.values()) {
      if (c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement || c.type === ChannelType.GuildForum) {
        textChannels += 1;
      } else if (c.type === ChannelType.GuildVoice || c.type === ChannelType.GuildStageVoice) {
        voiceChannels += 1;
        if (c.members) {
          for (const m of c.members.values()) {
            if (!m.user?.bot) inVoice += 1;
          }
        }
      }
    }
  }

  return {
    total,
    members,
    bots,
    boosts: Number(guild.premiumSubscriptionCount) || 0,
    boost_tier: Number(guild.premiumTier) || 0,
    channels: textChannels + voiceChannels,
    text_channels: textChannels,
    voice_channels: voiceChannels,
    roles: Math.max(0, (guild.roles?.cache?.size || 1) - 1),
    emojis: guild.emojis?.cache?.size || 0,
    in_voice: inVoice,
    date: formatVnDate()
  };
}

function formatCounterName(counter, metrics, guild) {
  let countVal = metrics[counter.type];
  let roleName = '';
  if (counter.type === 'role' && counter.roleId) {
    const role = guild?.roles?.cache?.get(counter.roleId);
    roleName = role?.name || 'Role';
    countVal = role?.members?.size ?? 0;
  }
  const countStr = countVal !== undefined ? String(countVal) : '0';
  return String(counter.template || '{count}')
    .replace(/\{count\}/gi, countStr)
    .replace(/\{date\}/gi, metrics.date || formatVnDate())
    .replace(/\{role\}/gi, roleName)
    .slice(0, 100);
}

function formatGoalName(goal, current) {
  const pct = Math.min(100, Math.floor((current / Math.max(1, goal.target)) * 100));
  return String(goal.template || '🎯 Mục tiêu: {current}/{target}')
    .replace(/\{current\}/gi, String(current))
    .replace(/\{target\}/gi, String(goal.target))
    .replace(/\{percent\}/gi, `${pct}%`)
    .slice(0, 100);
}

async function createLockedStatChannel(guild, { name, type = ChannelType.GuildVoice, parentId = null } = {}) {
  const meId = guild.members.me?.id || guild.client?.user?.id;
  const overwrites = type === ChannelType.GuildCategory
    ? []
    : [
        {
          id: guild.id,
          type: OverwriteType.Role,
          allow: [PermissionFlagsBits.ViewChannel],
          deny: [PermissionFlagsBits.Connect]
        }
      ];
  if (meId) {
    overwrites.push({
      id: meId,
      type: OverwriteType.Member,
      allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.Connect]
    });
  }
  return guild.channels.create({
    name: String(name).slice(0, 100),
    type,
    parent: parentId || undefined,
    permissionOverwrites: overwrites,
    reason: 'GZW ServerStats: tạo kênh đếm thông số server'
  });
}

async function setupDefaultCounters(guild) {
  const metrics = await computeMetrics(guild, { fetchMembers: true });
  const dateTpl = COUNTER_TYPES.date.defaultTpl;
  const category = await createLockedStatChannel(guild, {
    name: dateTpl.replace(/\{date\}/gi, metrics.date),
    type: ChannelType.GuildCategory
  });
  await category.setPosition(0).catch(() => {});
  upsertCounter({ channelId: category.id, guildId: guild.id, type: 'date', template: dateTpl });

  const created = [category];
  for (const key of ['total', 'members', 'bots']) {
    const tpl = COUNTER_TYPES[key].defaultTpl;
    const chName = formatCounterName({ type: key, template: tpl }, metrics, guild);
    const vc = await createLockedStatChannel(guild, {
      name: chName,
      type: ChannelType.GuildVoice,
      parentId: category.id
    });
    upsertCounter({ channelId: vc.id, guildId: guild.id, type: key, template: tpl });
    created.push(vc);
  }
  return { category, channels: created, metrics };
}

async function updateGuildStats(guild, { force = false } = {}) {
  if (!guild) return { updated: 0, removed: 0, goalsReached: 0 };
  const counters = listCounters(guild.id);
  const goals = listGoals(guild.id);
  if (!counters.length && !goals.length) return { updated: 0, removed: 0, goalsReached: 0 };

  const metrics = await computeMetrics(guild, { fetchMembers: force });
  const now = Date.now();
  let updated = 0;
  let removed = 0;
  let goalsReached = 0;

  for (const c of counters) {
    const ch = guild.channels.cache.get(c.channelId)
      || await guild.channels.fetch(c.channelId).catch(() => null);
    if (!ch) {
      deleteCounter(c.channelId);
      removed += 1;
      continue;
    }
    const desired = formatCounterName(c, metrics, guild);
    if (ch.name === desired) continue;
    if (!force && now - (Number(c.lastUpdatedAt) || 0) < MIN_CHANNEL_RENAME_GAP_MS) continue;

    const ok = await ch.setName(desired, 'GZW ServerStats: cập nhật số liệu').then(() => true).catch(() => false);
    if (ok) {
      db.prepare('UPDATE server_stats_counters SET lastValue = ?, lastUpdatedAt = ? WHERE channelId = ?')
        .run(desired, now, c.channelId);
      updated += 1;
    }
  }

  for (const g of goals) {
    const current = Number(metrics[g.type]) || 0;
    if (g.channelId) {
      const ch = guild.channels.cache.get(g.channelId)
        || await guild.channels.fetch(g.channelId).catch(() => null);
      if (ch) {
        const desired = formatGoalName(g, current);
        if (ch.name !== desired) {
          await ch.setName(desired, 'GZW ServerStats Goal: cập nhật tiến độ').catch(() => {});
          updated += 1;
        }
      }
    }

    if (!g.reached && current >= g.target) {
      db.prepare('UPDATE server_stats_goals SET reached = 1, reachedAt = ? WHERE id = ?').run(now, g.id);
      goalsReached += 1;
      if (g.announceChannelId) {
        const annCh = guild.channels.cache.get(g.announceChannelId)
          || await guild.channels.fetch(g.announceChannelId).catch(() => null);
        if (annCh && annCh.isTextBased()) {
          const meta = GOAL_TYPES[g.type] || { label: g.type };
          const embed = gzwEmbed(guild.client, {
            color: GZW_COLORS.success,
            section: 'GZW ServerStats • Hoàn Thành Mục Tiêu!',
            title: `🎉 Chúc mừng ${guild.name} đã đạt mốc ${g.target.toLocaleString('vi-VN')} ${meta.label}!`,
            description: `✨ Mục tiêu **#${g.id}** (${meta.label}) đã chính thức cán mốc **\`${current.toLocaleString('vi-VN')}/${g.target.toLocaleString('vi-VN')}\`**! Cảm ơn tất cả thành viên đã đồng hành cùng GZW! 💜`
          });
          await annCh.send({ embeds: [embed] }).catch(() => {});
        }
      }
    }
  }

  return { updated, removed, goalsReached, metrics };
}

function scheduleGuildRefresh(guild) {
  if (!guild?.id) return;
  if (debouncedGuildTimers.has(guild.id)) return;
  const timer = setTimeout(() => {
    debouncedGuildTimers.delete(guild.id);
    updateGuildStats(guild, { force: false }).catch(() => {});
  }, 45_000);
  if (typeof timer.unref === 'function') timer.unref();
  debouncedGuildTimers.set(guild.id, timer);
}

function startScheduler(client) {
  if (!client || schedulerTimer) return;
  client.on('guildMemberAdd', (m) => scheduleGuildRefresh(m.guild));
  client.on('guildMemberRemove', (m) => scheduleGuildRefresh(m.guild));

  schedulerTimer = setInterval(() => {
    for (const guild of client.guilds.cache.values()) {
      updateGuildStats(guild, { force: false }).catch(() => {});
    }
  }, PERIODIC_REFRESH_MS);
  if (typeof schedulerTimer.unref === 'function') schedulerTimer.unref();

  // Cập nhật nhẹ sau khi khởi động 15 giây
  const boot = setTimeout(() => {
    for (const guild of client.guilds.cache.values()) {
      updateGuildStats(guild, { force: false }).catch(() => {});
    }
  }, 15_000);
  if (typeof boot.unref === 'function') boot.unref();
}

module.exports = {
  COUNTER_TYPES,
  GOAL_TYPES,
  formatVnDate,
  listCounters,
  getCounter,
  upsertCounter,
  deleteCounter,
  listGoals,
  createGoalRecord,
  deleteGoalRecord,
  resetGuildStats,
  computeMetrics,
  formatCounterName,
  formatGoalName,
  createLockedStatChannel,
  setupDefaultCounters,
  updateGuildStats,
  scheduleGuildRefresh,
  startScheduler
};
