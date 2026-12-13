'use strict';

const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const db = require('../database/db');
const { meta } = require('../database/meta');
const { isInviteLink } = require('./guardRules');
const { GZW_COLORS, gzwEmbed } = require('./theme');

const REVIEW_CH_META_KEY = 'global_chat_review_channel_id';
const relayCooldown = new Map(); // userId -> timestamp

function getReviewChannelId() {
  return meta.get(REVIEW_CH_META_KEY) || '';
}

function setReviewChannelId(channelId) {
  meta.set(REVIEW_CH_META_KEY, String(channelId || ''));
}

function isGuildBanned(guildId) {
  return Boolean(db.prepare('SELECT 1 FROM global_chat_bans WHERE guildId = ?').get(guildId));
}

function banGuild(guildId, moderatorId, reason = '') {
  db.prepare('INSERT OR REPLACE INTO global_chat_bans (guildId, reason, bannedBy, createdAt) VALUES (?, ?, ?, ?)')
    .run(guildId, String(reason || '').slice(0, 200), moderatorId, Date.now());
  db.prepare('DELETE FROM global_chat_channels WHERE guildId = ?').run(guildId);
}

function unbanGuild(guildId) {
  return db.prepare('DELETE FROM global_chat_bans WHERE guildId = ?').run(guildId).changes > 0;
}

function listBannedGuilds() {
  return db.prepare('SELECT * FROM global_chat_bans ORDER BY createdAt DESC').all();
}

function registerChannel(guild, channelId, userId, autoApprove = false) {
  if (isGuildBanned(guild.id)) return { ok: false, error: 'BANNED' };
  const now = Date.now();
  const status = autoApprove ? 'approved' : 'pending';
  db.prepare(`
    INSERT INTO global_chat_channels (guildId, channelId, guildName, status, requestedBy, approvedBy, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(guildId) DO UPDATE SET
      channelId = excluded.channelId,
      guildName = excluded.guildName,
      status = excluded.status,
      requestedBy = excluded.requestedBy,
      approvedBy = excluded.approvedBy,
      updatedAt = excluded.updatedAt
  `).run(guild.id, channelId, guild.name, status, userId, autoApprove ? userId : '', now, now);
  return { ok: true, status, row: db.prepare('SELECT * FROM global_chat_channels WHERE guildId = ?').get(guild.id) };
}

function disableChannel(guildId) {
  return db.prepare('DELETE FROM global_chat_channels WHERE guildId = ?').run(guildId).changes > 0;
}

function decideGuild(guildId, approve, reviewerId) {
  const row = db.prepare('SELECT * FROM global_chat_channels WHERE guildId = ?').get(guildId);
  if (!row) return null;
  if (!approve) {
    db.prepare('DELETE FROM global_chat_channels WHERE guildId = ?').run(guildId);
    return { ...row, status: 'rejected' };
  }
  db.prepare("UPDATE global_chat_channels SET status = 'approved', approvedBy = ?, updatedAt = ? WHERE guildId = ?")
    .run(reviewerId, Date.now(), guildId);
  return db.prepare('SELECT * FROM global_chat_channels WHERE guildId = ?').get(guildId);
}

function buildReviewCard(client, guild, channelId, userId) {
  const embed = gzwEmbed(client, {
    color: GZW_COLORS.warning,
    section: 'GZW Global Chat • Yêu Cầu Kết Nối',
    title: `🌐 Đăng Ký Chat Thế Giới — ${guild.name}`,
    thumbnail: guild.iconURL({ size: 256 }) || true,
    description: [
      `• **Máy chủ:** **${guild.name}** (\`${guild.id}\`)`,
      `• **Thành viên:** \`${guild.memberCount}\` người`,
      `• **Kênh đăng ký:** \`#${channelId}\``,
      `• **Người gửi yêu cầu:** <@${userId}> (\`${userId}\`)`
    ].join('\n')
  });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`gchat:approve:${guild.id}`).setLabel('Duyệt kết nối').setEmoji('✅').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`gchat:reject:${guild.id}`).setLabel('Từ chối').setEmoji('✖️').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`gchat:ban:${guild.id}`).setLabel('Cấm server').setEmoji('🚫').setStyle(ButtonStyle.Secondary)
  );
  return { embeds: [embed], components: [row] };
}

async function relayMessage(message) {
  if (!message?.guild || message.author?.bot || message.system) return false;
  if (message.content.startsWith('!') || message.content.startsWith('/')) return false;

  const row = db.prepare("SELECT * FROM global_chat_channels WHERE guildId = ? AND channelId = ? AND status = 'approved'")
    .get(message.guild.id, message.channelId);
  if (!row || isGuildBanned(message.guild.id)) return false;

  const text = String(message.content || '').trim();
  const img = [...(message.attachments?.values?.() || [])].find((a) => a.contentType?.startsWith('image/'));
  if (!text && !img) return false;
  if (isInviteLink(text) || /@(?:everyone|here)\b/i.test(text)) return false;

  const now = Date.now();
  if (now - (relayCooldown.get(message.author.id) || 0) < 3000) return false;
  relayCooldown.set(message.author.id, now);

  const targets = db.prepare("SELECT * FROM global_chat_channels WHERE status = 'approved' AND guildId != ?").all(message.guild.id);
  if (!targets.length) return false;

  const embed = gzwEmbed(message.client, {
    color: GZW_COLORS.info,
    section: `🌐 ${message.guild.name}`,
    description: `**${message.author.displayName || message.author.username}:** ${text.slice(0, 900)}`,
    footer: `GZW Chat Thế Giới • ID: ${message.author.id}`
  });
  embed.setAuthor({
    name: `${message.author.username} • ${message.guild.name}`,
    iconURL: message.author.displayAvatarURL?.({ size: 128 })
  });
  if (img) embed.setImage(img.url);

  for (const t of targets) {
    const ch = message.client.channels?.cache?.get(t.channelId)
      || await message.client.channels?.fetch?.(t.channelId).catch(() => null);
    if (ch?.isTextBased?.()) {
      ch.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => {});
    }
  }
  return true;
}

module.exports = {
  getReviewChannelId,
  setReviewChannelId,
  isGuildBanned,
  banGuild,
  unbanGuild,
  listBannedGuilds,
  registerChannel,
  disableChannel,
  decideGuild,
  buildReviewCard,
  relayMessage
};
