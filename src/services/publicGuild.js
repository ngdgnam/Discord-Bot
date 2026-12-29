'use strict';

/**
 * GZW Public Multi-Server Core — Quản lý phân tách Server Chính (Home Guild) & Các Server Công Khai
 * Bản quyền thuộc về HQMT • GZW Team
 */
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionFlagsBits
} = require('discord.js');
const config = require('../config/config');
const env = require('../config/env');
const { gzwEmbed, GZW_COLORS } = require('./theme');

const HOME_GUILD_ID = String(config.guildId || env.GUILD_ID || '1511329451311632494');
const BOT_OWNER_ID = '1015763488938938388';
const SUPPORT_SERVER_URL = 'https://discord.gg/ZmSHyCZPYt';
const DASHBOARD_URL = 'https://gzw.hqmt.io.vn/';

// Các lệnh riêng tư chỉ đăng ký cho Home Guild / Server do Chủ Bot sở hữu (không lộ ở server ngoài)
const PRIVATE_COMMAND_NAMES = new Set(['hqmt']);

function isHomeGuild(guildId) {
  if (!guildId) return false;
  return String(guildId) === HOME_GUILD_ID;
}

function isPrivateCommand(cmdOrName) {
  const name = typeof cmdOrName === 'string' ? cmdOrName : cmdOrName?.data?.name;
  return PRIVATE_COMMAND_NAMES.has(String(name || '').toLowerCase());
}

function buildBotInviteUrl(clientOrId) {
  const botId = typeof clientOrId === 'string'
    ? clientOrId
    : (clientOrId?.user?.id || env.CLIENT_ID || '');
  if (!botId) return SUPPORT_SERVER_URL;
  return `https://discord.com/oauth2/authorize?client_id=${botId}&permissions=8&scope=bot%20applications.commands`;
}

/**
 * Luôn xác minh kênh thuộc ĐÚNG guild hiện tại — tuyệt đối không rò rỉ tin nhắn/log sang server khác.
 */
async function resolveOwnGuildChannel(guild, channelId) {
  if (!guild || !channelId) return null;
  const cached = guild.channels.cache.get(channelId);
  if (cached && cached.guildId === guild.id && cached.isTextBased()) return cached;
  const fetched = await guild.channels.fetch(channelId).catch(() => null);
  if (fetched && fetched.guildId === guild.id && fetched.isTextBased()) return fetched;
  return null;
}

function findBestOnboardingChannel(guild) {
  if (!guild) return null;
  const me = guild.members.me;
  const canSend = (ch) => {
    if (!ch || (ch.type !== ChannelType.GuildText && ch.type !== ChannelType.GuildAnnouncement)) return false;
    const perms = me ? ch.permissionsFor(me) : null;
    return Boolean(perms?.has(PermissionFlagsBits.ViewChannel)
      && perms?.has(PermissionFlagsBits.SendMessages)
      && perms?.has(PermissionFlagsBits.EmbedLinks));
  };

  if (canSend(guild.systemChannel)) return guild.systemChannel;
  const preferredNames = ['general', 'chung', 'chat', 'bot', 'welcome', 'lobby', 'thong-bao'];
  for (const kw of preferredNames) {
    const found = guild.channels.cache.find((c) => canSend(c) && c.name.toLowerCase().includes(kw));
    if (found) return found;
  }
  return guild.channels.cache.find((c) => canSend(c)) || null;
}

function buildPublicOnboardingPayload(guild, client) {
  const inviteUrl = buildBotInviteUrl(client);
  const publicCmdCount = [...(client?.commands?.values() || [])].filter((c) => !isPrivateCommand(c)).length;

  const embed = gzwEmbed(client, {
    color: GZW_COLORS.primary,
    section: 'GZW Bot • Cảm Ơn Đã Mời Bot Vào Server!',
    title: `🌌 Xin Chào ${guild.name}! GZW Bot Đã Sẵn Sàng!`,
    thumbnail: true,
    description: [
      `Cảm ơn bạn đã thêm **${client.user?.username || 'GZW Bot'}** vào máy chủ **${guild.name}**!`,
      `Toàn bộ **${publicCmdCount} nhóm lệnh công khai** (nhạc, game, AI, kinh tế, leveling, bảo mật, ticket, tiện ích) đều đã sẵn sàng phục vụ máy chủ của bạn 24/7 — hoàn toàn tách biệt dữ liệu từng server!`,
      '',
      '🚀 **Bắt đầu nhanh trong 1 phút:**',
      '• **`/help`** — Mở menu tất cả lệnh màu xanh bấm trực tiếp ngay!',
      '• **`/setup`** — Cài đặt AI Chat, Auto-Responder, Rules, Reaction Role, Discord Quest Alert & Tự xuất Video/GIF.',
      '• **`/welcome channel`** — Cài kênh chào mừng thành viên mới kèm Banner PNG.',
      '• **`/rank config`** — Bật/tùy chỉnh Leveling, Thẻ Rank PNG & Role thưởng theo mốc Level.',
      '• **`/antinuke toggle`** & **`/antinuke log-channel`** — Kích hoạt lá chắn Anti-Nuke & Snapshot Backup bảo vệ server.',
      '• **`/music play`** • **`/games mini 2048`** • **`/explore adventure create`** • **`/fun rp love`** — Giải trí ngay!'
    ].join('\n'),
    footer: 'Bản quyền thuộc về HQMT • GZW Team'
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Mở GZW Dashboard').setEmoji('🌐').setURL(DASHBOARD_URL),
    new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Mời Bot Vào Server Khác').setEmoji('➕').setURL(inviteUrl),
    new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Support Server').setEmoji('🚀').setURL(SUPPORT_SERVER_URL)
  );

  return { embeds: [embed], components: [row] };
}

module.exports = {
  HOME_GUILD_ID,
  BOT_OWNER_ID,
  SUPPORT_SERVER_URL,
  DASHBOARD_URL,
  PRIVATE_COMMAND_NAMES,
  isHomeGuild,
  isPrivateCommand,
  buildBotInviteUrl,
  resolveOwnGuildChannel,
  findBestOnboardingChannel,
  buildPublicOnboardingPayload
};
