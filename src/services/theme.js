'use strict';

const { EmbedBuilder } = require('discord.js');

const GZW_COLORS = {
  primary: 0x8b5cf6,   // GZW Signature Neon Violet
  secondary: 0x6366f1, // Cosmic Indigo
  success: 0x10b981,   // Emerald Glow
  warning: 0xf59e0b,   // Amber Gold
  danger: 0xef4444,    // Crimson Alert
  info: 0x38bdf8,      // Sky Cyan
  gold: 0xfacc15,      // Royal Gold
  festive: 0xdc2626,   // Noel Crimson
  rose: 0xf43f5e,      // Neon Rose
  night: 0x1e293b,     // Slate Midnight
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
  return client?.user?.username || 'GZW';
}

function gzwDivider(label = 'GZW KOSMOS') {
  return `୨ ──── • ✦ **${label}** ✦ • ──── ୧`;
}

/**
 * Chuẩn hoá tên phân mục trên Author để không bao giờ bị lặp "GZW • GZW ...".
 */
function formatGzwAuthorName(botName, section = 'System') {
  const raw = String(section || 'System').trim();
  const stripped = raw
    .replace(/^gzw(?:\s+bot)?\s*[•·\-|:]\s*/i, '')
    .replace(/^gzw\s+(?=kosmos|community|giveaway|advent|winter|secret|stocking|party|analytics|confession|guard|system)/i, '')
    .trim();
  return `${botName} • ${stripped || 'Kosmos'}`;
}

function gzwEmbed(client, {
  color = GZW_COLORS.primary,
  section = 'System',
  title = null,
  url = null,
  description = null,
  fields = null,
  thumbnail = false,
  image = null,
  footer = null,
  timestamp = true
} = {}) {
  const avatar = getBotAvatar(client);
  const botName = getBotName(client);
  const embed = new EmbedBuilder()
    .setColor(color)
    .setAuthor({ name: formatGzwAuthorName(botName, section), iconURL: avatar });

  if (title) embed.setTitle(title);
  if (url) embed.setURL(url);
  if (description) embed.setDescription(description);
  if (Array.isArray(fields) && fields.length) embed.addFields(fields);
  if (thumbnail === true && avatar) embed.setThumbnail(avatar);
  else if (typeof thumbnail === 'string' && thumbnail) embed.setThumbnail(thumbnail);
  if (typeof image === 'string' && image) embed.setImage(image);
  if (footer) embed.setFooter({ text: footer, iconURL: avatar });
  else embed.setFooter({ text: `${botName} • Hệ thống đồng bộ 24/7`, iconURL: avatar });
  if (timestamp) embed.setTimestamp();
  return embed;
}

/**
 * Đồng bộ tự động các Embed thô (new EmbedBuilder) của mọi lệnh cũ theo chuẩn phong cách GZW
 * mà không ghi đè những trường lệnh đã chủ động tuỳ biến.
 */
function styleEmbedAsGzw(client, rawEmbed, { section = 'Kosmos' } = {}) {
  if (!rawEmbed) return rawEmbed;
  const builder = rawEmbed instanceof EmbedBuilder ? rawEmbed : EmbedBuilder.from(rawEmbed);
  const data = builder.data || {};
  const avatar = getBotAvatar(client);
  const botName = getBotName(client);

  if (data.color == null) {
    builder.setColor(GZW_COLORS.primary);
  }
  if (!data.author || !data.author.name) {
    builder.setAuthor({ name: formatGzwAuthorName(botName, section), iconURL: avatar });
  } else if (data.author.name) {
    const cleaned = formatGzwAuthorName(botName, data.author.name);
    if (/^gzw\s*[•·]\s*gzw\b/i.test(data.author.name)) {
      builder.setAuthor({ name: cleaned, iconURL: data.author.icon_url || avatar });
    }
  }
  if (!data.footer || !data.footer.text) {
    builder.setFooter({ text: `${botName} • Hệ thống đồng bộ 24/7`, iconURL: avatar });
  } else if (!data.footer.icon_url && avatar) {
    builder.setFooter({ text: data.footer.text, iconURL: avatar });
  }
  if (!data.timestamp) {
    builder.setTimestamp();
  }
  return builder;
}

function normalizeGzwPayload(client, payload, { section = 'Kosmos' } = {}) {
  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.embeds) || !payload.embeds.length) {
    return payload;
  }
  return {
    ...payload,
    embeds: payload.embeds.map((e) => {
      try {
        return styleEmbedAsGzw(client, e, { section });
      } catch {
        return e;
      }
    })
  };
}

/**
 * Khoác tự động giao diện GZW lên các hàm phản hồi interaction (reply / editReply / followUp / update).
 */
function attachGzwInteractionTheme(interaction, client, section = 'Kosmos') {
  if (!interaction || interaction.__gzwThemed) return interaction;
  Object.defineProperty(interaction, '__gzwThemed', { value: true, enumerable: false });

  for (const method of ['reply', 'editReply', 'followUp', 'update']) {
    if (typeof interaction[method] !== 'function') continue;
    const orig = interaction[method].bind(interaction);
    interaction[method] = (payload, ...rest) => {
      const normalized = typeof payload === 'object' && payload !== null
        ? normalizeGzwPayload(client, payload, { section })
        : payload;
      return orig(normalized, ...rest);
    };
  }
  return interaction;
}

module.exports = {
  GZW_COLORS,
  getBotAvatar,
  getBotName,
  gzwDivider,
  formatGzwAuthorName,
  gzwEmbed,
  styleEmbedAsGzw,
  normalizeGzwPayload,
  attachGzwInteractionTheme
};
