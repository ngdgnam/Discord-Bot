'use strict';

const { GZW_COLORS, gzwEmbed } = require('./theme');

// Kênh chào & tạm biệt riêng (khác với kênh chào tự động 1539497707834572800)
const WELCOME_GATE_CHANNEL_ID = '1539496643026747452';
const BYE_GATE_CHANNEL_ID = '1578030905803677737';
const TICKET_CHANNEL_ID = '1563624855067435098';

async function resolveChannel(guild, channelId) {
  if (!guild || !channelId) return null;
  const cached = guild.channels.cache.get(channelId);
  if (cached && cached.isTextBased()) return cached;
  const fetched = await guild.channels.fetch(channelId).catch(() => null);
  return fetched && fetched.isTextBased() ? fetched : null;
}

function buildWelcomeGatePayload(member) {
  const guild = member.guild;
  const client = guild.client;
  const avatar = member.displayAvatarURL?.({ size: 256 }) || member.user?.displayAvatarURL?.({ size: 256 });
  const guildIcon = guild.iconURL?.({ size: 256 }) || undefined;
  const memberCount = guild.memberCount || 0;

  const embed = gzwEmbed(client, {
    color: GZW_COLORS.primary,
    section: 'GZW COMMUNITY • Welcome Gate',
    title: '❤️ WELCOME NEW MEMBER TO GZW ❤️',
    thumbnail: avatar || guildIcon || true,
    description: [
      `Chào mừng <@${member.id}> đến với **GZW Community** 🐺`,
      '',
      'GZW là một góc nhỏ để mọi người cùng nhau:',
      '💬 Trò chuyện & làm quen',
      '🎮 Chơi game cùng đồng đội',
      '🔊 Call & tám chuyện (`/voice`)',
      '🌙 Chill, nghe nhạc (`/music`) và thư giãn',
      '────────────────────',
      '📌 **Lưu ý khi tham gia:**',
      `• Tạo ticket hỗ trợ / nhận đặc quyền tại <#${TICKET_CHANNEL_ID}>`,
      '• Tôn trọng tất cả thành viên trong cộng đồng',
      '• Không spam, không toxic, tuân thủ nội quy server',
      '• Sử dụng đúng kênh chat / voice theo chủ đề',
      '',
      `✨ Bạn là thành viên thứ **#${memberCount.toLocaleString('vi-VN')}** của **${guild.name}**!`
    ].join('\n'),
    footer: 'GZW Community • Welcome to the pack 🐺'
  });

  return {
    content: `Chào mừng <@${member.id}> đã đến **${guild.name}**!\n• Chúc bạn có khoảng thời gian thật vui vẻ tại server ✨`,
    embeds: [embed],
    allowedMentions: { users: [member.id] }
  };
}

function buildByeGatePayload(member) {
  const guild = member.guild;
  const client = guild.client;
  const avatar = member.user?.displayAvatarURL?.({ size: 256 }) || undefined;
  const joinedTs = member.joinedTimestamp ? Math.floor(member.joinedTimestamp / 1000) : null;
  const memberCount = guild.memberCount || 0;

  const embed = gzwEmbed(client, {
    color: GZW_COLORS.night,
    section: 'GZW COMMUNITY • Farewell',
    title: '🌙 Tạm biệt một thành viên của GZW',
    thumbnail: avatar || true,
    description: [
      `👋 **${member.user?.tag || member.displayName || member.id}** (<@${member.id}>) vừa rời khỏi **${guild.name}**.`,
      '',
      joinedTs ? `> 📅 **Đã gia nhập từ:** <t:${joinedTs}:D> (<t:${joinedTs}:R>)` : null,
      `> 👥 **Thành viên còn lại:** \`${memberCount.toLocaleString('vi-VN')}\` người`,
      '',
      '*Cảm ơn bạn đã đồng hành cùng GZW. Cánh cổng GZW luôn rộng mở chào đón bạn quay lại!* 💜'
    ].filter(Boolean).join('\n'),
    footer: 'GZW Community • See you again 🐺'
  });

  return {
    embeds: [embed],
    allowedMentions: { parse: [] }
  };
}

async function sendWelcomeGate(member) {
  if (!member?.guild || member.user?.bot) return false;
  const ch = await resolveChannel(member.guild, WELCOME_GATE_CHANNEL_ID);
  if (!ch) return false;
  const payload = buildWelcomeGatePayload(member);
  return ch.send(payload).then(() => true).catch(() => false);
}

async function sendByeGate(member) {
  if (!member?.guild || member.user?.bot) return false;
  const ch = await resolveChannel(member.guild, BYE_GATE_CHANNEL_ID);
  if (!ch) return false;
  const payload = buildByeGatePayload(member);
  return ch.send(payload).then(() => true).catch(() => false);
}

module.exports = {
  WELCOME_GATE_CHANNEL_ID,
  BYE_GATE_CHANNEL_ID,
  buildWelcomeGatePayload,
  buildByeGatePayload,
  sendWelcomeGate,
  sendByeGate
};
