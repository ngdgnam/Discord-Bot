'use strict';

const { ChannelType, PermissionFlagsBits, OverwriteType } = require('discord.js');
const db = require('../database/db');
const { GZW_COLORS, gzwEmbed } = require('./theme');

const CLEAN_COOLDOWN_MS = 8_000;
const CLEAN_ACTIONS = [
  '🧹 Bạn vừa quét sạch hành lang nhà tù GZW!',
  '🪣 Bạn vừa lau bóng loáng sàn buồng giam!',
  '🧽 Bạn vừa chà sạch cửa sổ song sắt!',
  '🗑️ Bạn vừa dọn gọn rác trong sân trại!',
  '🚿 Bạn vừa rửa sạch khu vực sinh hoạt chung!'
];

function getJailSettings(guildId) {
  return db.prepare('SELECT * FROM jail_settings WHERE guildId = ?').get(guildId) || null;
}

function saveJailSettings(guildId, channelId, roleId) {
  const now = Date.now();
  db.prepare(`
    INSERT INTO jail_settings (guildId, channelId, roleId, updatedAt)
    VALUES (?, ?, ?, ?)
    ON CONFLICT (guildId) DO UPDATE SET
      channelId = excluded.channelId,
      roleId = excluded.roleId,
      updatedAt = excluded.updatedAt
  `).run(guildId, channelId, roleId, now);
  return getJailSettings(guildId);
}

function getInmate(guildId, userId) {
  const row = db.prepare('SELECT * FROM jail_inmates WHERE guildId = ? AND userId = ?').get(guildId, userId);
  if (!row) return null;
  let savedRoles = [];
  try { savedRoles = JSON.parse(row.savedRolesJson || '[]'); } catch { savedRoles = []; }
  return {
    guildId: row.guildId,
    userId: row.userId,
    jailedBy: row.jailedBy,
    reason: row.reason || 'Không ghi lý do',
    requiredCleans: Number(row.requiredCleans) || 10,
    completedCleans: Number(row.completedCleans) || 0,
    savedRoles: Array.isArray(savedRoles) ? savedRoles : [],
    lastCleanAt: Number(row.lastCleanAt) || 0,
    jailedAt: Number(row.jailedAt) || 0
  };
}

async function setupJail(guild, { channel = null, role = null } = {}) {
  let jailRole = role;
  if (!jailRole) {
    jailRole = guild.roles.cache.find((r) => /tù nhân|jailed|jail/i.test(r.name))
      || await guild.roles.create({
        name: '⛓️ Tù Nhân',
        color: 0x475569,
        permissions: [],
        reason: 'GZW Jail: khởi tạo vai trò Tù Nhân'
      });
  }

  let jailChannel = channel;
  if (!jailChannel) {
    jailChannel = guild.channels.cache.find((c) => c.type === ChannelType.GuildText && /nha-tu|jail/i.test(c.name))
      || await guild.channels.create({
        name: '🔒・nha-tu-gzw',
        type: ChannelType.GuildText,
        permissionOverwrites: [
          { id: guild.id, type: OverwriteType.Role, deny: [PermissionFlagsBits.ViewChannel] },
          {
            id: jailRole.id,
            type: OverwriteType.Role,
            allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory]
          }
        ],
        reason: 'GZW Jail: khởi tạo kênh Nhà Tù'
      });
  } else {
    await jailChannel.permissionOverwrites.edit(guild.id, { ViewChannel: false }).catch(() => {});
    await jailChannel.permissionOverwrites.edit(jailRole.id, {
      ViewChannel: true,
      SendMessages: true,
      ReadMessageHistory: true
    }).catch(() => {});
  }

  // Chặn role Tù Nhân xem các kênh khác trong server
  let restrictedCount = 0;
  for (const ch of guild.channels.cache.values()) {
    if (ch.id === jailChannel.id) continue;
    if (!ch.permissionOverwrites?.edit) continue;
    if ([ChannelType.GuildText, ChannelType.GuildVoice, ChannelType.GuildAnnouncement, ChannelType.GuildForum, ChannelType.GuildStageVoice].includes(ch.type)) {
      const ok = await ch.permissionOverwrites.edit(jailRole.id, {
        ViewChannel: false,
        Connect: false,
        SendMessages: false
      }).then(() => true).catch(() => false);
      if (ok) restrictedCount += 1;
    }
  }

  const saved = saveJailSettings(guild.id, jailChannel.id, jailRole.id);
  return { settings: saved, channel: jailChannel, role: jailRole, restrictedCount };
}

async function jailMember(guild, targetMember, actorId, requiredCleans, reason) {
  const settings = getJailSettings(guild.id);
  if (!settings) return { ok: false, error: 'NOT_SETUP' };

  const jailRole = guild.roles.cache.get(settings.roleId)
    || await guild.roles.fetch(settings.roleId).catch(() => null);
  if (!jailRole || !jailRole.editable) return { ok: false, error: 'ROLE_UNEDITABLE' };

  // Lưu lại toàn bộ role hiện có (trừ @everyone, role booster/managed và role jail)
  const removableRoles = [...targetMember.roles.cache.values()]
    .filter((r) => r.id !== guild.id && !r.managed && r.id !== jailRole.id && r.editable);
  const savedRoleIds = removableRoles.map((r) => r.id);

  // Ngắt kết nối voice ngay lập tức nếu đang ở trong voice
  if (targetMember.voice?.channelId) {
    await targetMember.voice.disconnect(`GZW Jail: bị phạt tù bởi ${actorId}`).catch(() => {});
  }

  if (savedRoleIds.length) {
    await targetMember.roles.remove(savedRoleIds, 'GZW Jail: tạm giữ role khi phạt tù').catch(() => {});
  }
  await targetMember.roles.add(jailRole.id, `GZW Jail: ${reason}`).catch(() => {});

  const cleans = Math.max(1, Math.min(200, Number(requiredCleans) || 10));
  db.prepare(`
    INSERT INTO jail_inmates (guildId, userId, jailedBy, reason, requiredCleans, completedCleans, savedRolesJson, lastCleanAt, jailedAt)
    VALUES (?, ?, ?, ?, ?, 0, ?, 0, ?)
    ON CONFLICT (guildId, userId) DO UPDATE SET
      jailedBy = excluded.jailedBy,
      reason = excluded.reason,
      requiredCleans = excluded.requiredCleans,
      completedCleans = 0,
      savedRolesJson = CASE WHEN jail_inmates.savedRolesJson = '[]' THEN excluded.savedRolesJson ELSE jail_inmates.savedRolesJson END,
      jailedAt = excluded.jailedAt
  `).run(guild.id, targetMember.id, actorId, reason || 'Vi phạm nội quy', cleans, JSON.stringify(savedRoleIds), Date.now());

  const jailCh = guild.channels.cache.get(settings.channelId)
    || await guild.channels.fetch(settings.channelId).catch(() => null);
  if (jailCh && jailCh.isTextBased()) {
    const notice = gzwEmbed(guild.client, {
      color: GZW_COLORS.danger,
      section: 'GZW Jail • Thi Hành Án Phạt',
      title: '⛓️ Bạn đã bị đưa vào Nhà Tù GZW!',
      description: [
        `👤 **Tù nhân:** <@${targetMember.id}>`,
        `🛡️ **Người phạt:** <@${actorId}>`,
        `📝 **Lý do:** ${reason || 'Vi phạm nội quy'}`,
        `🧹 **Án phạt:** Hoàn thành **\`${cleans}\`** lượt lau dọn bằng lệnh \`/mod laudon\` để được trả tự do và nhận lại toàn bộ role cũ!`
      ].join('\n')
    });
    await jailCh.send({ content: `<@${targetMember.id}>`, embeds: [notice], allowedMentions: { users: [targetMember.id] } }).catch(() => {});
  }

  return { ok: true, inmate: getInmate(guild.id, targetMember.id), settings };
}

async function unjailMember(guild, targetMember, actorId = null, autoReleased = false) {
  const settings = getJailSettings(guild.id);
  const inmate = getInmate(guild.id, targetMember.id);
  if (!inmate) return { ok: false, error: 'NOT_JAILED' };

  if (settings?.roleId && targetMember.roles.cache.has(settings.roleId)) {
    await targetMember.roles.remove(settings.roleId, autoReleased ? 'GZW Jail: hoàn thành cải tạo' : `GZW Jail: ân xá bởi ${actorId}`).catch(() => {});
  }

  const restoreIds = inmate.savedRoles.filter((id) => {
    const r = guild.roles.cache.get(id);
    return r && !r.managed && r.editable;
  });
  if (restoreIds.length) {
    await targetMember.roles.add(restoreIds, 'GZW Jail: hoàn trả role cũ sau khi mãn hạn tù').catch(() => {});
  }

  db.prepare('DELETE FROM jail_inmates WHERE guildId = ? AND userId = ?').run(guild.id, targetMember.id);
  return { ok: true, restoredCount: restoreIds.length, inmate };
}

async function cleanJail(guild, member) {
  const inmate = getInmate(guild.id, member.id);
  if (!inmate) return { ok: false, error: 'NOT_JAILED' };

  const now = Date.now();
  if (now - inmate.lastCleanAt < CLEAN_COOLDOWN_MS) {
    return { ok: false, error: 'COOLDOWN', waitSec: Math.ceil((CLEAN_COOLDOWN_MS - (now - inmate.lastCleanAt)) / 1000) };
  }

  const nextCompleted = inmate.completedCleans + 1;
  if (nextCompleted >= inmate.requiredCleans) {
    const released = await unjailMember(guild, member, null, true);
    return {
      ok: true,
      released: true,
      completed: nextCompleted,
      required: inmate.requiredCleans,
      restoredCount: released.restoredCount || 0
    };
  }

  db.prepare('UPDATE jail_inmates SET completedCleans = ?, lastCleanAt = ? WHERE guildId = ? AND userId = ?')
    .run(nextCompleted, now, guild.id, member.id);

  const actionText = CLEAN_ACTIONS[Math.floor(Math.random() * CLEAN_ACTIONS.length)];
  return {
    ok: true,
    released: false,
    completed: nextCompleted,
    required: inmate.requiredCleans,
    remaining: inmate.requiredCleans - nextCompleted,
    actionText
  };
}

async function syncOnBoot(client) {
  if (!client?.guilds?.cache) return 0;
  let checked = 0;
  const inmates = db.prepare('SELECT * FROM jail_inmates').all();
  for (const row of inmates) {
    const guild = client.guilds.cache.get(row.guildId);
    if (!guild) continue;
    const settings = getJailSettings(row.guildId);
    if (!settings?.roleId) continue;
    const member = guild.members.cache.get(row.userId)
      || await guild.members.fetch(row.userId).catch(() => null);
    if (!member) continue;
    if (!member.roles.cache.has(settings.roleId)) {
      await member.roles.add(settings.roleId, 'GZW Jail: đồng bộ lại trạng thái phạt tù sau restart').catch(() => {});
    }
    checked += 1;
  }
  return checked;
}

module.exports = {
  CLEAN_COOLDOWN_MS,
  getJailSettings,
  saveJailSettings,
  getInmate,
  setupJail,
  jailMember,
  unjailMember,
  cleanJail,
  syncOnBoot
};
