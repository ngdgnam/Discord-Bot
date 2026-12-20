'use strict';

const { AuditLogEvent, ChannelType, PermissionsBitField } = require('discord.js');
const db = require('../database/db');
const { GZW_COLORS, gzwEmbed } = require('./theme');

// Kênh log nội bộ server cố định (KHÔNG dùng chung với kênh update-logs 1579683145006055474)
const SERVER_LOG_CHANNEL_ID = '1562827148149133313';

db.exec(`
  CREATE TABLE IF NOT EXISTS server_log_cursors (
    guildId TEXT PRIMARY KEY,
    lastAuditId TEXT NOT NULL,
    updatedAt INTEGER NOT NULL
  );
`);

const sentAuditIds = new Set();

function markAuditSent(auditId) {
  if (!auditId) return;
  sentAuditIds.add(String(auditId));
  if (sentAuditIds.size > 500) {
    const first = sentAuditIds.values().next().value;
    if (first) sentAuditIds.delete(first);
  }
}

function getLastAuditId(guildId) {
  if (!guildId) return null;
  try {
    const row = db.prepare('SELECT lastAuditId FROM server_log_cursors WHERE guildId = ?').get(guildId);
    return row?.lastAuditId || null;
  } catch {
    return null;
  }
}

function setLastAuditId(guildId, auditId) {
  if (!guildId || !auditId) return;
  const nextId = String(auditId);
  try {
    const cur = getLastAuditId(guildId);
    if (cur && /^\d+$/.test(cur) && /^\d+$/.test(nextId) && BigInt(nextId) <= BigInt(cur)) {
      return;
    }
    db.prepare(`
      INSERT INTO server_log_cursors (guildId, lastAuditId, updatedAt)
      VALUES (?, ?, ?)
      ON CONFLICT(guildId) DO UPDATE SET lastAuditId = excluded.lastAuditId, updatedAt = excluded.updatedAt
    `).run(guildId, nextId, Date.now());
  } catch { /* bỏ qua */ }
}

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
  const botTag = entry.executor.bot ? ' 🤖' : '';
  return `<@${entry.executor.id}> (\`${entry.executor.tag || entry.executor.username}\`)${botTag}`;
}

// Các action Audit Log đã có event chi tiết riêng ở trên (tránh gửi trùng 2 embed giống nhau)
const DEDUPED_AUDIT_ACTIONS = new Set([
  AuditLogEvent.ChannelCreate,
  AuditLogEvent.ChannelDelete,
  AuditLogEvent.ChannelUpdate,
  AuditLogEvent.ChannelOverwriteCreate,
  AuditLogEvent.ChannelOverwriteUpdate,
  AuditLogEvent.ChannelOverwriteDelete,
  AuditLogEvent.RoleCreate,
  AuditLogEvent.RoleDelete,
  AuditLogEvent.RoleUpdate,
  AuditLogEvent.MemberUpdate,
  AuditLogEvent.MemberRoleUpdate,
  AuditLogEvent.MemberKick,
  AuditLogEvent.MemberBanAdd,
  AuditLogEvent.MemberBanRemove,
  AuditLogEvent.GuildUpdate
]);

const AUDIT_ACTION_META = {
  [AuditLogEvent.ChannelCreate]: { section: 'Kênh', title: '➕ Tạo kênh mới', color: GZW_COLORS.success },
  [AuditLogEvent.ChannelUpdate]: { section: 'Chỉnh Sửa Kênh', title: '⚙️ Cập nhật kênh', color: GZW_COLORS.info },
  [AuditLogEvent.ChannelDelete]: { section: 'Kênh', title: '🗑️ Xoá kênh', color: GZW_COLORS.danger },
  [AuditLogEvent.ChannelOverwriteCreate]: { section: 'Phân Quyền Kênh', title: '➕ Thêm phân quyền kênh', color: GZW_COLORS.success },
  [AuditLogEvent.ChannelOverwriteUpdate]: { section: 'Phân Quyền Kênh', title: '🔧 Cập nhật phân quyền kênh', color: GZW_COLORS.info },
  [AuditLogEvent.ChannelOverwriteDelete]: { section: 'Phân Quyền Kênh', title: '➖ Gỡ phân quyền kênh', color: GZW_COLORS.warning },
  [AuditLogEvent.RoleCreate]: { section: 'Role', title: '🏷️ Tạo Role mới', color: GZW_COLORS.success },
  [AuditLogEvent.RoleUpdate]: { section: 'Chỉnh Quyền Role', title: '🛡️ Cập nhật Role', color: GZW_COLORS.warning },
  [AuditLogEvent.RoleDelete]: { section: 'Role', title: '🗑️ Xoá Role', color: GZW_COLORS.danger },
  [AuditLogEvent.MemberUpdate]: { section: 'Thành Viên', title: '👤 Cập nhật thành viên', color: GZW_COLORS.secondary },
  [AuditLogEvent.MemberRoleUpdate]: { section: 'Thành Viên', title: '👤 Cập nhật Role thành viên', color: GZW_COLORS.secondary },
  [AuditLogEvent.MemberKick]: { section: 'Thành Viên', title: '👢 Thành viên bị Kick', color: GZW_COLORS.danger },
  [AuditLogEvent.MemberBanAdd]: { section: 'Cấm (Ban)', title: '🔨 Thành viên bị Ban', color: GZW_COLORS.danger },
  [AuditLogEvent.MemberBanRemove]: { section: 'Gỡ Cấm (Unban)', title: '🔓 Thành viên được Unban', color: GZW_COLORS.success },
  [AuditLogEvent.GuildUpdate]: { section: 'Máy Chủ', title: '🏛️ Cập nhật cài đặt Server', color: GZW_COLORS.primary },
  [AuditLogEvent.EmojiCreate]: { section: 'Emoji', title: '😄 Tạo Emoji mới', color: GZW_COLORS.success },
  [AuditLogEvent.EmojiUpdate]: { section: 'Emoji', title: '✏️ Cập nhật Emoji', color: GZW_COLORS.info },
  [AuditLogEvent.EmojiDelete]: { section: 'Emoji', title: '🗑️ Xoá Emoji', color: GZW_COLORS.danger },
  [AuditLogEvent.StickerCreate]: { section: 'Sticker', title: '🏷️ Tạo Sticker mới', color: GZW_COLORS.success },
  [AuditLogEvent.StickerUpdate]: { section: 'Sticker', title: '✏️ Cập nhật Sticker', color: GZW_COLORS.info },
  [AuditLogEvent.StickerDelete]: { section: 'Sticker', title: '🗑️ Xoá Sticker', color: GZW_COLORS.danger },
  [AuditLogEvent.WebhookCreate]: { section: 'Webhook', title: '🪝 Tạo Webhook mới', color: GZW_COLORS.success },
  [AuditLogEvent.WebhookUpdate]: { section: 'Webhook', title: '🔧 Cập nhật Webhook', color: GZW_COLORS.info },
  [AuditLogEvent.WebhookDelete]: { section: 'Webhook', title: '🗑️ Xoá Webhook', color: GZW_COLORS.danger },
  [AuditLogEvent.InviteCreate]: { section: 'Lời mời', title: '🔗 Tạo link mời (Invite)', color: GZW_COLORS.success },
  [AuditLogEvent.InviteUpdate]: { section: 'Lời mời', title: '✏️ Cập nhật link mời', color: GZW_COLORS.info },
  [AuditLogEvent.InviteDelete]: { section: 'Lời mời', title: '🗑️ Xoá link mời', color: GZW_COLORS.danger },
  [AuditLogEvent.ThreadCreate]: { section: 'Thread', title: '🧵 Tạo chủ đề (Thread)', color: GZW_COLORS.success },
  [AuditLogEvent.ThreadUpdate]: { section: 'Thread', title: '✏️ Cập nhật chủ đề (Thread)', color: GZW_COLORS.info },
  [AuditLogEvent.ThreadDelete]: { section: 'Thread', title: '🗑️ Xoá chủ đề (Thread)', color: GZW_COLORS.danger },
  [AuditLogEvent.MessageDelete]: { section: 'Tin nhắn', title: '🗑️ Xoá tin nhắn (Audit Log)', color: GZW_COLORS.danger },
  [AuditLogEvent.MessageBulkDelete]: { section: 'Tin nhắn', title: '🧹 Xoá hàng loạt tin nhắn', color: GZW_COLORS.danger },
  [AuditLogEvent.MessagePin]: { section: 'Tin nhắn', title: '📌 Ghim tin nhắn', color: GZW_COLORS.success },
  [AuditLogEvent.MessageUnpin]: { section: 'Tin nhắn', title: '📍 Bỏ ghim tin nhắn', color: GZW_COLORS.warning },
  [AuditLogEvent.BotAdd]: { section: 'Bot', title: '🤖 Thêm Bot vào server', color: GZW_COLORS.primary },
  [AuditLogEvent.IntegrationCreate]: { section: 'Tích hợp', title: '🔌 Thêm tích hợp (Integration)', color: GZW_COLORS.success },
  [AuditLogEvent.IntegrationUpdate]: { section: 'Tích hợp', title: '🔧 Cập nhật tích hợp', color: GZW_COLORS.info },
  [AuditLogEvent.IntegrationDelete]: { section: 'Tích hợp', title: '🗑️ Gỡ tích hợp', color: GZW_COLORS.danger },
  [AuditLogEvent.MemberMove]: { section: 'Voice', title: '🔀 Di chuyển thành viên Voice', color: GZW_COLORS.info },
  [AuditLogEvent.MemberDisconnect]: { section: 'Voice', title: '🔌 Ngắt kết nối thành viên Voice', color: GZW_COLORS.warning },
  [AuditLogEvent.MemberPrune]: { section: 'Thành viên', title: '🧹 Thanh lọc thành viên (Prune)', color: GZW_COLORS.danger },
  [AuditLogEvent.StageInstanceCreate]: { section: 'Stage', title: '🎤 Mở sân khấu (Stage)', color: GZW_COLORS.success },
  [AuditLogEvent.StageInstanceUpdate]: { section: 'Stage', title: '✏️ Cập nhật sân khấu', color: GZW_COLORS.info },
  [AuditLogEvent.StageInstanceDelete]: { section: 'Stage', title: '⏹️ Đóng sân khấu', color: GZW_COLORS.warning },
  [AuditLogEvent.GuildScheduledEventCreate]: { section: 'Sự kiện', title: '📅 Tạo sự kiện server', color: GZW_COLORS.success },
  [AuditLogEvent.GuildScheduledEventUpdate]: { section: 'Sự kiện', title: '✏️ Cập nhật sự kiện server', color: GZW_COLORS.info },
  [AuditLogEvent.GuildScheduledEventDelete]: { section: 'Sự kiện', title: '🗑️ Xoá sự kiện server', color: GZW_COLORS.danger },
  [AuditLogEvent.AutoModerationRuleCreate]: { section: 'AutoMod', title: '🛡️ Tạo luật AutoMod', color: GZW_COLORS.success },
  [AuditLogEvent.AutoModerationRuleUpdate]: { section: 'AutoMod', title: '🔧 Cập nhật luật AutoMod', color: GZW_COLORS.info },
  [AuditLogEvent.AutoModerationRuleDelete]: { section: 'AutoMod', title: '🗑️ Xoá luật AutoMod', color: GZW_COLORS.danger },
  [AuditLogEvent.AutoModerationBlockMessage]: { section: 'AutoMod', title: '🚫 AutoMod chặn tin nhắn', color: GZW_COLORS.danger },
  [AuditLogEvent.AutoModerationFlagToChannel]: { section: 'AutoMod', title: '🚩 AutoMod gắn cờ tin nhắn', color: GZW_COLORS.warning },
  [AuditLogEvent.AutoModerationUserCommunicationDisabled]: { section: 'AutoMod', title: '⏳ AutoMod Timeout thành viên', color: GZW_COLORS.danger },
  [AuditLogEvent.ApplicationCommandPermissionUpdate]: { section: 'Quyền lệnh', title: '⚙️ Cập nhật quyền Slash Command', color: GZW_COLORS.warning }
};

const AUDIT_ACTION_NAMES = Object.entries(AuditLogEvent || {}).reduce((acc, [name, val]) => {
  if (typeof val === 'number') acc[val] = name;
  return acc;
}, {});

function formatAuditValue(val) {
  if (val === undefined || val === null || val === '') return '*(trống)*';
  if (typeof val === 'boolean') return val ? '`Bật`' : '`Tắt`';
  if (typeof val === 'object') {
    if (Array.isArray(val)) {
      if (!val.length) return '*(trống)*';
      return val.slice(0, 5).map((x) => (x?.name || x?.id || String(x))).join(', ');
    }
    const raw = JSON.stringify(val);
    return raw.length > 120 ? `${raw.slice(0, 120)}…` : raw;
  }
  const s = String(val);
  return s.length > 120 ? `${s.slice(0, 120)}…` : s;
}

function formatAuditChanges(changes) {
  if (!Array.isArray(changes) || !changes.length) return null;
  const lines = changes.slice(0, 8).map((c) => {
    const key = String(c?.key || 'unknown');
    if (c.old !== undefined && c.new !== undefined) {
      return `• **${key}:** \`${formatAuditValue(c.old)}\` → \`${formatAuditValue(c.new)}\``;
    }
    if (c.new !== undefined) return `• **${key}:** \`${formatAuditValue(c.new)}\``;
    if (c.old !== undefined) return `• **${key}:** đã xoá (\`${formatAuditValue(c.old)}\`)`;
    return `• **${key}:** đã thay đổi`;
  });
  if (changes.length > 8) lines.push(`*… và ${changes.length - 8} thay đổi khác.*`);
  return lines.join('\n').slice(0, 1000);
}

function formatAuditTarget(entry) {
  const target = entry?.target;
  const targetId = entry?.targetId || target?.id;
  if (!target && !targetId) return '`Không xác định`';
  const name = target?.tag || target?.username || target?.name || target?.code || null;
  if (target?.bot) return `<@${targetId}> (\`${name || targetId}\`) 🤖`;
  if (target?.username && targetId) return `<@${targetId}> (\`${name}\`)`;
  if (name && targetId) return `**${name}** (\`${targetId}\`)`;
  if (name) return `**${name}**`;
  return `\`${targetId}\``;
}

function buildAuditEntryEmbed(client, entry, { isBackfill = false } = {}) {
  const meta = AUDIT_ACTION_META[entry?.action] || {
    section: 'Audit Log',
    title: `📋 ${AUDIT_ACTION_NAMES[entry?.action] || `Audit Action #${entry?.action}`}`,
    color: GZW_COLORS.secondary
  };

  const fields = [
    { name: 'Người thực hiện', value: formatExecutor(entry), inline: true },
    { name: 'Đối tượng', value: formatAuditTarget(entry), inline: true }
  ];

  if (isBackfill && entry?.createdTimestamp) {
    fields.push({
      name: 'Thời điểm xảy ra',
      value: `<t:${Math.floor(entry.createdTimestamp / 1000)}:F>`,
      inline: false
    });
  }

  const extra = entry?.extra;
  if (extra && typeof extra === 'object') {
    const extraParts = [];
    if (extra.channel?.id) extraParts.push(`Kênh: <#${extra.channel.id}>`);
    if (extra.count) extraParts.push(`Số lượng: \`${extra.count}\``);
    if (extra.roleName) extraParts.push(`Role: \`${extra.roleName}\``);
    if (extra.removed) extraParts.push(`Đã lọc: \`${extra.removed}\``);
    if (extraParts.length) fields.push({ name: 'Chi tiết bổ sung', value: extraParts.join(' · '), inline: false });
  }

  const diffText = formatAuditChanges(entry?.changes);
  if (diffText) {
    fields.push({ name: 'Thay đổi (Audit Log)', value: diffText, inline: false });
  }

  if (entry?.reason) {
    fields.push({ name: 'Lý do', value: String(entry.reason).slice(0, 500), inline: false });
  }

  const avatar = entry?.executor?.displayAvatarURL?.({ size: 128 }) || undefined;
  return gzwEmbed(client, {
    color: meta.color,
    section: isBackfill ? `Server Logs • ${meta.section} (Bù Offline)` : `Server Logs • ${meta.section}`,
    title: meta.title,
    thumbnail: avatar,
    fields,
    footer: isBackfill
      ? `🔄 Tự động cập nhật bù khi bot online lại • Audit Log ID #${entry?.id || 'n/a'}`
      : `Audit Log ID #${entry?.id || 'n/a'}`
  });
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
      if (!guild || !member) return;
      const botSuffix = member.user?.bot ? ' 🤖' : '';

      const oldId = oldState.channelId;
      const newId = newState.channelId;

      if (!oldId && newId) {
        await sendServerLog(guild, {
          color: GZW_COLORS.success,
          section: 'Server Logs • Voice',
          title: '🎙️ Thành viên tham gia kênh Voice',
          thumbnail: member.displayAvatarURL?.({ size: 128 }),
          fields: [
            { name: 'Thành viên', value: `<@${member.id}> (\`${member.user?.tag || member.id}\`)${botSuffix}`, inline: true },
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
            { name: 'Thành viên', value: `<@${member.id}> (\`${member.user?.tag || member.id}\`)${botSuffix}`, inline: true },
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
            { name: 'Thành viên', value: `<@${member.id}> (\`${member.user?.tag || member.id}\`)${botSuffix}`, inline: false },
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
      if (!newMember.guild) return;
      const guild = newMember.guild;
      const botSuffix = newMember.user?.bot ? ' 🤖' : '';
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
          { name: 'Thành viên', value: `<@${newMember.id}> (\`${newMember.user?.tag || newMember.id}\`)${botSuffix}`, inline: true },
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

  // 9. Đồng bộ toàn bộ Audit Log (Emoji, Sticker, Webhook, Invite, Thread, AutoMod, BotAdd, MessageBulkDelete, v.v. — tính cả Bot khác & User)
  client.on('guildAuditLogEntryCreate', async (auditLogEntry, guild) => {
    try {
      if (!guild || !auditLogEntry) return;
      setLastAuditId(guild.id, auditLogEntry.id);
      if (sentAuditIds.has(String(auditLogEntry.id))) return;
      markAuditSent(auditLogEntry.id);
      if (DEDUPED_AUDIT_ACTIONS.has(auditLogEntry.action)) return;
      const embed = buildAuditEntryEmbed(client, auditLogEntry);
      await sendServerLog(guild, embed);
    } catch { /* bỏ qua */ }
  });

  // 10. Tự động cập nhật bù Audit Log mỗi khi kết nối Discord được nối lại sau khi rớt mạng/offline ngắn
  client.on('shardResume', () => {
    syncMissedAuditLogs(client).catch(() => {});
  });
}

/**
 * Quét bù toàn bộ Audit Log phát sinh trong khoảng thời gian bot offline rồi gửi về kênh logs (1562827148149133313).
 * - Lần chạy đầu tiên chưa có con trỏ DB: lấy mốc thời gian tin nhắn gần nhất trong #logs (trong vòng 24h) để bù,
 *   nếu không có thì đặt con trỏ tại Audit Log mới nhất để tránh spam lịch sử cũ.
 */
async function syncMissedAuditLogs(client, { maxEntriesPerGuild = 40, delayMs = 350 } = {}) {
  if (!client?.guilds?.cache) return { guildsChecked: 0, entriesBackfilled: 0 };
  let guildsChecked = 0;
  let entriesBackfilled = 0;

  for (const guild of client.guilds.cache.values()) {
    if (!guild || typeof guild.fetchAuditLogs !== 'function') continue;
    guildsChecked += 1;
    try {
      const logs = await guild.fetchAuditLogs({ limit: 50 });
      const entries = [...(logs?.entries?.values?.() || [])]
        .filter((e) => e && e.id && /^\d+$/.test(String(e.id)));
      if (!entries.length) continue;

      entries.sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : BigInt(a.id) > BigInt(b.id) ? 1 : 0));
      const newestId = String(entries[entries.length - 1].id);
      const lastId = getLastAuditId(guild.id);

      let missed = [];
      if (lastId && /^\d+$/.test(lastId)) {
        const cursorBig = BigInt(lastId);
        missed = entries.filter((e) => BigInt(e.id) > cursorBig && !sentAuditIds.has(String(e.id)));
      } else {
        // Lần đầu tiên triển khai con trỏ: kiểm tra tin nhắn gần nhất trong kênh #logs (tối đa 24h trước)
        let sinceTs = 0;
        const ch = resolveLogChannel(guild) || await guild.channels.fetch?.(SERVER_LOG_CHANNEL_ID).catch(() => null);
        if (ch?.messages?.fetch) {
          const recentMsgs = await ch.messages.fetch({ limit: 1 }).catch(() => null);
          const lastMsg = recentMsgs?.first?.();
          if (lastMsg?.createdTimestamp && Date.now() - lastMsg.createdTimestamp <= 86_400_000) {
            sinceTs = lastMsg.createdTimestamp;
          }
        }
        if (sinceTs > 0) {
          missed = entries.filter((e) => Number(e.createdTimestamp || 0) > sinceTs && !sentAuditIds.has(String(e.id)));
        } else {
          setLastAuditId(guild.id, newestId);
          continue;
        }
      }

      if (missed.length > maxEntriesPerGuild) {
        missed = missed.slice(-maxEntriesPerGuild);
      }

      for (const entry of missed) {
        markAuditSent(entry.id);
        const embed = buildAuditEntryEmbed(client, entry, { isBackfill: true });
        const sent = await sendServerLog(guild, embed);
        if (sent) entriesBackfilled += 1;
        setLastAuditId(guild.id, entry.id);
        if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
      }

      setLastAuditId(guild.id, newestId);
    } catch { /* thiếu quyền ViewAuditLog hoặc lỗi tạm thời -> bỏ qua */ }
  }

  return { guildsChecked, entriesBackfilled };
}

module.exports = {
  SERVER_LOG_CHANNEL_ID,
  DEDUPED_AUDIT_ACTIONS,
  AUDIT_ACTION_META,
  resolveLogChannel,
  sendServerLog,
  buildAuditEntryEmbed,
  formatExecutor,
  formatAuditChanges,
  getLastAuditId,
  setLastAuditId,
  syncMissedAuditLogs,
  attach
};
