'use strict';

const { EmbedBuilder } = require('discord.js');

const GZW_COLORS = {
  primary: 0x7c3aed,
  secondary: 0x6366f1,
  success: 0x10b981,
  warning: 0xf59e0b,
  danger: 0xef4444,
  info: 0x3b82f6,
  night: 0x1e293b,
  day: 0xd97706
};

function getBotAvatar(client) {
  try {
    return client?.user?.displayAvatarURL?.({ size: 256 }) || undefined;
  } catch {
    return undefined;
  }
}

function getBotName(client) {
  return client?.user?.username || 'GZW Bot';
}

function gzwEmbed(client, {
  color = GZW_COLORS.primary,
  section = 'System',
  title = null,
  description = null,
  fields = null,
  thumbnail = false,
  footer = null,
  timestamp = true
} = {}) {
  const avatar = getBotAvatar(client);
  const botName = getBotName(client);
  const embed = new EmbedBuilder()
    .setColor(color)
    .setAuthor({ name: `${botName} • ${section}`, iconURL: avatar });

  if (title) embed.setTitle(title);
  if (description) embed.setDescription(description);
  if (Array.isArray(fields) && fields.length) embed.addFields(fields);
  if (thumbnail === true && avatar) embed.setThumbnail(avatar);
  else if (typeof thumbnail === 'string' && thumbnail) embed.setThumbnail(thumbnail);
  if (footer) embed.setFooter({ text: footer, iconURL: avatar });
  else embed.setFooter({ text: `${botName} • Hệ thống đồng bộ 24/7`, iconURL: avatar });
  if (timestamp) embed.setTimestamp();
  return embed;
}

module.exports = {
  GZW_COLORS,
  getBotAvatar,
  getBotName,
  gzwEmbed
};
