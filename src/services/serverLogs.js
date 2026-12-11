'use strict';

const { AuditLogEvent, ChannelType, PermissionsBitField } = require('discord.js');
const db = require('../database/db');
const { GZW_COLORS, gzwEmbed } = require('./theme');

// Kênh log nội bộ server cố định (KHÔNG dùng chung với kênh update-logs 1579683145006055474)
const SERVER_LOG_CHANNEL_ID = '1562827148149133313';

const CHANNEL_TYPE_LABELS = {
  [ChannelType.GuildText]: 'Kênh văn bản',
  [ChannelType.GuildVoice]: 'Kênh thoại (Voice)',
  [ChannelType.GuildCategory]: 'Danh mục (Category)',
  [ChannelType.GuildAnnouncement]: 'Kênh thông báo',
  [ChannelType.GuildStageVoice]: 'Kênh sân khấu (Stage)',
  [ChannelType.GuildForum]: 'Diễn đàn (Forum)',
  [ChannelType.PublicThread]: 'Chủ đề công khai',
  [ChannelType.PrivateThread]: 'Chủ đề riêng tư'
};

function resolveLogChannel(guild) {
  if (!guild) return null;
  const fixed = guild.channels.cache.get(SERVER_LOG_CHANNEL_ID);
  if (fixed && fixed.isTextBased()) return fixed;

  try {
    const row = db.prepare('SELECT logChannelId FROM guild_settings WHERE guildId = ?').get(guild.id);
    if (row?.logChannelId) {
      const configured = guild.channels.cache.get(row.logChannelId);
      if (configured && configured.isTextBased()) return configured;
    }
  } catch { /* bỏ qua */ }
  return null;
}

async function sendServerLog(guild, embedOrOpts) {
  if (!guild) return false;
  let ch = resolveLogChannel(guild);
  if (!ch) {
    try {
      const fetched = await guild.channels.fetch(SERVER_LOG_CHANNEL_ID).catch(() => null);
      if (fetched && fetched.isTextBased()) ch = fetched;
    } catch { /* bỏ qua */ }
  }
  if (!ch) return false;

  const embed = typeof embedOrOpts?.toJSON === 'function'
    ? embedOrOpts
    : gzwEmbed(guild.client, embedOrOpts);

  return ch.send({ embeds: [embed], allowedMentions: { parse: [] } }).then(() => true).catch(() => false);
}

async function fetchAuditEntry(guild, type, targetId = null) {
  if (!guild || !guild.fetchAuditLogs) return null;
  try {
    const logs = await guild.fetchAuditLogs({ type, limit: 5 });
    const now = Date.now();
    for (const entry of logs.entries.values()) {
      if (now - entry.createdTimestamp > 8000) continue;
      if (targetId && entry.target?.id !== targetId) continue;
      return entry;
    }
  } catch { /* thiếu quyền ViewAuditLog -> bỏ qua */ }
  return null;
}

function formatExecutor(entry) {
  if (!entry?.executor) return '`Không rõ`';
  return `<@${entry.executor.id}> (\`${entry.executor.tag || entry.executor.username}\`)`;
}

function diffChannelOverwrites(oldCh, newCh) {
  const oldMap = oldCh?.permissionOverwrites?.cache;
  const newMap = newCh?.permissionOverwrites?.cache;
  if (!oldMap || !newMap) return [];

  const changes = [];
  const allIds = new Set([...oldMap.keys(), ...newMap.keys()]);
  for (const id of allIds) {
    const a = oldMap.get(id);
    const b = newMap.get(id);
    const label = (b?.type ?? a?.type) === 0 ? `<@&${id}>` : `<@${id}>`;
    if (!a && b) {
      changes.push(`➕ Thêm phân quyền cho ${label}`);
    } else if (a && !b) {
      changes.push(`➖ Gỡ phân quyền của ${label}`);
    } else if (a && b && (a.allow.bitfield !== b.allow.bitfield || a.deny.bitfield !== b.deny.bitfield)) {
      const addedAllow = new PermissionsBitField(b.allow.bitfield & ~a.allow.bitfield).toArray();
      const addedDeny = new PermissionsBitField(b.deny.bitfield & ~a.deny.bitfield).toArray();
      const details = [];
      if (addedAllow.length) details.push(`Cho phép: \`${addedAllow.slice(0, 5).join(', ')}\``);
      if (addedDeny.length) details.push(`Từ chối: \`${addedDeny.slice(0, 5).join(', ')}\``);
      changes.push(`🔧 Cập nhật quyền ${label}${details.length ? ` (${details.join(' · ')})` : ''}`);
    }
  }
  return changes.slice(0, 8);
}

function attach(client) {
  if (!client || client.__gzwServerLogsAttached) return;
  client.__gzwServerLogsAttached = true;

  // 1. Voice: Join / Leave / Move / Server Mute / Server Deafen
  client.on('voiceStateUpdate', async (oldState, newState) => {
    try {
      const guild = newState.guild || oldState.guild;
      const member = newState.member || oldState.member;
      if (!guild || !member || member.user?.bot) return;

      const oldId = oldState.channelId;
      const newId = newState.channelId;

      if (!oldId && newId) {
        await sendServerLog(guild, {
          color: GZW_COLORS.success,
          section: 'Server Logs • Voice',
          title: '🎙️ Thành viên tham gia kênh Voice',
          thumbnail: member.displayAvatarURL?.({ size: 128 }),
          fields: [
            { name: 'Thành viên', value: `<@${member.id}> (\`${member.user.tag}\`)`, inline: true },
            { name: 'Kênh Voice', value: `<#${newId}> (\`${newState.channel?.name || newId}\`)`, inline: true }
          ]
        });
      } else if (oldId && !newId) {
        await sendServerLog(guild, {
          color: GZW_COLORS.warning,
          section: 'Server Logs • Voice',
          title: '🔇 Thành viên rời kênh Voice',
          thumbnail: member.displayAvatarURL?.({ size: 128 }),
          fields: [
            { name: 'Thành viên', value: `<@${member.id}> (\`${member.user.tag}\`)`, inline: true },
            { name: 'Kênh Voice', value: `<#${oldId}> (\`${oldState.channel?.name || oldId}\`)`, inline: true }
          ]
        });
      } else if (oldId && newId && oldId !== newId) {
        await sendServerLog(guild, {
          color: GZW_COLORS.info,
          section: 'Server Logs • Voice',
          title: '🔀 Thành viên chuyển kênh Voice',
          thumbnail: member.displayAvatarURL?.({ size: 128 }),
          fields: [
            { name: 'Thành viên', value: `<@${member.id}> (\`${member.user.tag}\`)`, inline: false },
            { name: 'Từ kênh', value: `<#${oldId}>`, inline: true },
            { name: 'Sang kênh', value: `<#${newId}>`, inline: true }
          ]
        });
      } else if (oldState.serverMute !== newState.serverMute || oldState.serverDeaf !== newState.serverDeaf) {
        const changes = [];
        if (oldState.serverMute !== newState.serverMute) {
          changes.push(newState.serverMute ? '🔇 Bị tắt mic server (Server Mute)' : '🎙️ Được mở mic server');
        }
        if (oldState.serverDeaf !== newState.serverDeaf) {
          changes.push(newState.serverDeaf ? '🔕 Bị tắt loa server (Server Deafen)' : '🔊 Được mở loa server');
        }
        const entry = await fetchAuditEntry(guild, AuditLogEvent.MemberUpdate, member.id);
        await sendServerLog(guild, {
          color: GZW_COLORS.secondary,
          section: 'Server Logs • Voice Moderation',
          title: '🎛️ Thay đổi trạng thái Voice thành viên',
          fields: [
            { name: 'Thành viên', value: `<@${member.id}>`, inline: true },
            { name: 'Người thực hiện', value: formatExecutor(entry), inline: true },
            { name: 'Thay đổi', value: changes.join('\n'), inline: false }
          ]
        });
      }
    } catch { /* bỏ qua */ }
  });

  // 2. Channel Create
  client.on('channelCreate', async (channel) => {
    try {
      if (!channel.guild) return;
      const entry = await fetchAuditEntry(channel.guild, AuditLogEvent.ChannelCreate, channel.id);
      await sendServerLog(channel.guild, {
        color: GZW_COLORS.success,
        section: 'Server Logs • Kênh',
        title: '➕ Tạo kênh mới',
        fields: [
          { name: 'Kênh', value: `<#${channel.id}> (\`${channel.name}\`)`, inline: true },
          { name: 'Loại', value: CHANNEL_TYPE_LABELS[channel.type] || `Type ${channel.type}`, inline: true },
          { name: 'Danh mục', value: channel.parent ? `\`${channel.parent.name}\`` : '`Không có`', inline: true },
          { name: 'Người tạo', value: formatExecutor(entry), inline: false }
        ]
      });
    } catch { /* bỏ qua */ }
  });

  // 3. Channel Delete
  client.on('channelDelete', async (channel) => {
    try {
      if (!channel.guild) return;
      const entry = await fetchAuditEntry(channel.guild, AuditLogEvent.ChannelDelete, channel.id);
      await sendServerLog(channel.guild, {
        color: GZW_COLORS.danger,
        section: 'Server Logs • Kênh',
        title: '🗑️ Xoá kênh',
        fields: [
          { name: 'Tên kênh', value: `\`${channel.name}\` (\`${channel.id}\`)`, inline: true },
          { name: 'Loại', value: CHANNEL_TYPE_LABELS[channel.type] || `Type ${channel.type}`, inline: true },
          { name: 'Người xoá', value: formatExecutor(entry), inline: false }
        ]
      });
    } catch { /* bỏ qua */ }
  });

  // 4. Channel Update (tên, topic, giới hạn, slowmode, phân quyền)
  client.on('channelUpdate', async (oldCh, newCh) => {
    try {
      if (!newCh.guild) return;
      const diffs = [];
      if (oldCh.name !== newCh.name) diffs.push(`• **Tên:** \`${oldCh.name}\` → \`${newCh.name}\``);
      if ((oldCh.topic || '') !== (newCh.topic || '')) diffs.push('• **Chủ đề (Topic):** đã cập nhật');
      if (oldCh.parentId !== newCh.parentId) diffs.push(`• **Danh mục:** ${oldCh.parent?.name || 'Không'} → ${newCh.parent?.name || 'Không'}`);
      if (oldCh.nsfw !== newCh.nsfw) diffs.push(`• **NSFW:** \`${Boolean(oldCh.nsfw)}\` → \`${Boolean(newCh.nsfw)}\``);
      if (oldCh.rateLimitPerUser !== newCh.rateLimitPerUser) diffs.push(`• **Slowmode:** \`${oldCh.rateLimitPerUser || 0}s\` → \`${newCh.rateLimitPerUser || 0}s\``);
      if (oldCh.bitrate !== newCh.bitrate) diffs.push(`• **Bitrate:** \`${Math.round((oldCh.bitrate || 0) / 1000)}k\` → \`${Math.round((newCh.bitrate || 0) / 1000)}k\``);
      if (oldCh.userLimit !== newCh.userLimit) diffs.push(`• **Giới hạn người:** \`${oldCh.userLimit || 0}\` → \`${newCh.userLimit || 0}\``);

      const owDiffs = diffChannelOverwrites(oldCh, newCh);
      if (owDiffs.length) diffs.push(...owDiffs);
      if (diffs.length === 0) return;

      const auditType = owDiffs.length ? AuditLogEvent.ChannelOverwriteUpdate : AuditLogEvent.ChannelUpdate;
      const entry = await fetchAuditEntry(newCh.guild, auditType, newCh.id)
        || await fetchAuditEntry(newCh.guild, AuditLogEvent.ChannelUpdate, newCh.id);

      await sendServerLog(newCh.guild, {
        color: GZW_COLORS.info,
        section: 'Server Logs • Chỉnh Sửa Kênh',
        title: `⚙️ Cập nhật kênh #${newCh.name}`,
        fields: [
          { name: 'Kênh', value: `<#${newCh.id}>`, inline: true },
          { name: 'Người thực hiện', value: formatExecutor(entry), inline: true },
          { name: 'Chi tiết thay đổi', value: diffs.join('\n').slice(0, 1000), inline: false }
        ]
      });
    } catch { /* bỏ qua */ }
  });

  // 5. Role Create / Delete / Update
  client.on('roleCreate', async (role) => {
    try {
      const entry = await fetchAuditEntry(role.guild, AuditLogEvent.RoleCreate, role.id);
      await sendServerLog(role.guild, {
        color: GZW_COLORS.success,
        section: 'Server Logs • Role',
        title: '🏷️ Tạo Role mới',
        fields: [
          { name: 'Role', value: `<@&${role.id}> (\`${role.name}\`)`, inline: true },
          { name: 'Màu', value: `\`${role.hexColor}\``, inline: true },
          { name: 'Người tạo', value: formatExecutor(entry), inline: false }
        ]
      });
    } catch { /* bỏ qua */ }
  });

  client.on('roleDelete', async (role) => {
    try {
      const entry = await fetchAuditEntry(role.guild, AuditLogEvent.RoleDelete, role.id);
      await sendServerLog(role.guild, {
        color: GZW_COLORS.danger,
        section: 'Server Logs • Role',
        title: '🗑️ Xoá Role',
        fields: [
          { name: 'Role', value: `\`${role.name}\` (\`${role.id}\`)`, inline: true },
          { name: 'Người xoá', value: formatExecutor(entry), inline: true }
        ]
      });
    } catch { /* bỏ qua */ }
  });

  client.on('roleUpdate', async (oldRole, newRole) => {
    try {
      const diffs = [];
      if (oldRole.name !== newRole.name) diffs.push(`• **Tên:** \`${oldRole.name}\` → \`${newRole.name}\``);
      if (oldRole.hexColor !== newRole.hexColor) diffs.push(`• **Màu:** \`${oldRole.hexColor}\` → \`${newRole.hexColor}\``);
      if (oldRole.hoist !== newRole.hoist) diffs.push(`• **Hiển thị tách biệt:** \`${oldRole.hoist}\` → \`${newRole.hoist}\``);
      if (oldRole.permissions.bitfield !== newRole.permissions.bitfield) {
        const added = new PermissionsBitField(newRole.permissions.bitfield & ~oldRole.permissions.bitfield).toArray();
        const removed = new PermissionsBitField(oldRole.permissions.bitfield & ~newRole.permissions.bitfield).toArray();
        if (added.length) diffs.push(`• **Thêm quyền:** \`${added.slice(0, 8).join(', ')}\``);
        if (removed.length) diffs.push(`• **Gỡ quyền:** \`${removed.slice(0, 8).join(', ')}\``);
      }
      if (diffs.length === 0) return;

      const entry = await fetchAuditEntry(newRole.guild, AuditLogEvent.RoleUpdate, newRole.id);
      await sendServerLog(newRole.guild, {
        color: GZW_COLORS.warning,
        section: 'Server Logs • Chỉnh Quyền Role',
        title: `🛡️ Cập nhật Role @${newRole.name}`,
        fields: [
          { name: 'Role', value: `<@&${newRole.id}>`, inline: true },
          { name: 'Người thực hiện', value: formatExecutor(entry), inline: true },
          { name: 'Thay đổi', value: diffs.join('\n').slice(0, 1000), inline: false }
        ]
      });
    } catch { /* bỏ qua */ }
  });

  // 6. Member Update (Thêm/Gỡ Role, Đổi Biệt Danh, Timeout)
  client.on('guildMemberUpdate', async (oldMember, newMember) => {
    try {
      if (!newMember.guild || newMember.user?.bot) return;
      const guild = newMember.guild;
      const diffs = [];

      const oldRoles = oldMember.roles?.cache;
      const newRoles = newMember.roles?.cache;
      let roleChanged = false;
      if (oldRoles && newRoles) {
        const added = [...newRoles.keys()].filter((id) => !oldRoles.has(id));
        const removed = [...oldRoles.keys()].filter((id) => !newRoles.has(id));
        if (added.length) {
          roleChanged = true;
          diffs.push(`➕ **Thêm Role:** ${added.map((id) => `<@&${id}>`).join(', ')}`);
        }
        if (removed.length) {
          roleChanged = true;
          diffs.push(`➖ **Gỡ Role:** ${removed.map((id) => `<@&${id}>`).join(', ')}`);
        }
      }

      if (oldMember.nickname !== newMember.nickname) {
        diffs.push(`✏️ **Biệt danh:** \`${oldMember.nickname || '(không)'}\` → \`${newMember.nickname || '(không)'}\``);
      }

      const oldTo = oldMember.communicationDisabledUntilTimestamp || 0;
      const newTo = newMember.communicationDisabledUntilTimestamp || 0;
      if (oldTo !== newTo) {
        diffs.push(newTo > Date.now()
          ? `⏳ **Timeout đến:** <t:${Math.floor(newTo / 1000)}:F>`
          : '✅ **Gỡ Timeout**');
      }

      if (diffs.length === 0) return;

      const entry = await fetchAuditEntry(guild, roleChanged ? AuditLogEvent.MemberRoleUpdate : AuditLogEvent.MemberUpdate, newMember.id);
      await sendServerLog(guild, {
        color: GZW_COLORS.secondary,
        section: 'Server Logs • Thành Viên',
        title: '👤 Cập nhật Thành viên / Role',
        thumbnail: newMember.displayAvatarURL?.({ size: 128 }),
        fields: [
          { name: 'Thành viên', value: `<@${newMember.id}> (\`${newMember.user.tag}\`)`, inline: true },
          { name: 'Người thực hiện', value: formatExecutor(entry), inline: true },
          { name: 'Chi tiết', value: diffs.join('\n').slice(0, 1000), inline: false }
        ]
      });
    } catch { /* bỏ qua */ }
  });

  // 7. Member Join / Leave / Ban / Unban
  client.on('guildMemberAdd', async (member) => {
    try {
      if (!member.guild) return;
      const createdTs = Math.floor((member.user.createdTimestamp || Date.now()) / 1000);
      await sendServerLog(member.guild, {
        color: GZW_COLORS.success,
        section: 'Server Logs • Thành Viên',
        title: '📥 Thành viên mới tham gia server',
        thumbnail: member.displayAvatarURL?.({ size: 128 }),
        fields: [
          { name: 'Thành viên', value: `<@${member.id}> (\`${member.user.tag}\`)`, inline: true },
          { name: 'Tạo tài khoản', value: `<t:${createdTs}:R>`, inline: true },
          { name: 'Tổng thành viên', value: `\`${member.guild.memberCount}\``, inline: true }
        ]
      });
    } catch { /* bỏ qua */ }
  });

  client.on('guildMemberRemove', async (member) => {
    try {
      if (!member.guild) return;
      const kickEntry = await fetchAuditEntry(member.guild, AuditLogEvent.MemberKick, member.id);
      await sendServerLog(member.guild, {
        color: kickEntry ? GZW_COLORS.danger : GZW_COLORS.warning,
        section: 'Server Logs • Thành Viên',
        title: kickEntry ? '👢 Thành viên bị Kick khỏi server' : '📤 Thành viên rời server',
        thumbnail: member.user?.displayAvatarURL?.({ size: 128 }),
        fields: [
          { name: 'Thành viên', value: `<@${member.id}> (\`${member.user?.tag || member.id}\`)`, inline: true },
          ...(kickEntry ? [
            { name: 'Người Kick', value: formatExecutor(kickEntry), inline: true },
            { name: 'Lý do', value: kickEntry.reason || '`Không ghi lý do`', inline: false }
          ] : []),
          { name: 'Còn lại', value: `\`${member.guild.memberCount}\` thành viên`, inline: true }
        ]
      });
    } catch { /* bỏ qua */ }
  });

  client.on('guildBanAdd', async (ban) => {
    try {
      const entry = await fetchAuditEntry(ban.guild, AuditLogEvent.MemberBanAdd, ban.user.id);
      await sendServerLog(ban.guild, {
        color: GZW_COLORS.danger,
        section: 'Server Logs • Cấm (Ban)',
        title: '🔨 Thành viên bị Ban khỏi server',
        fields: [
          { name: 'Thành viên', value: `<@${ban.user.id}> (\`${ban.user.tag}\`)`, inline: true },
          { name: 'Người thực hiện', value: formatExecutor(entry), inline: true },
          { name: 'Lý do', value: entry?.reason || ban.reason || '`Không ghi lý do`', inline: false }
        ]
      });
    } catch { /* bỏ qua */ }
  });

  client.on('guildBanRemove', async (ban) => {
    try {
      const entry = await fetchAuditEntry(ban.guild, AuditLogEvent.MemberBanRemove, ban.user.id);
      await sendServerLog(ban.guild, {
        color: GZW_COLORS.success,
        section: 'Server Logs • Gỡ Cấm (Unban)',
        title: '🔓 Thành viên được Unban',
        fields: [
          { name: 'Thành viên', value: `<@${ban.user.id}> (\`${ban.user.tag}\`)`, inline: true },
          { name: 'Người thực hiện', value: formatExecutor(entry), inline: true }
        ]
      });
    } catch { /* bỏ qua */ }
  });

  // 8. Guild Update
  client.on('guildUpdate', async (oldGuild, newGuild) => {
    try {
      const diffs = [];
      if (oldGuild.name !== newGuild.name) diffs.push(`• **Tên server:** \`${oldGuild.name}\` → \`${newGuild.name}\``);
      if (oldGuild.verificationLevel !== newGuild.verificationLevel) diffs.push(`• **Mức xác minh:** \`${oldGuild.verificationLevel}\` → \`${newGuild.verificationLevel}\``);
      if (oldGuild.icon !== newGuild.icon) diffs.push('• **Ảnh đại diện server** đã được thay đổi');
      if (diffs.length === 0) return;

      const entry = await fetchAuditEntry(newGuild, AuditLogEvent.GuildUpdate);
      await sendServerLog(newGuild, {
        color: GZW_COLORS.primary,
        section: 'Server Logs • Máy Chủ',
        title: '🏛️ Cập nhật cài đặt Server',
        fields: [
          { name: 'Người thực hiện', value: formatExecutor(entry), inline: false },
          { name: 'Thay đổi', value: diffs.join('\n'), inline: false }
        ]
      });
    } catch { /* bỏ qua */ }
  });
}

module.exports = {
  SERVER_LOG_CHANNEL_ID,
  resolveLogChannel,
  sendServerLog,
  attach
};
