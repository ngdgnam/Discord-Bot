const { EmbedBuilder, MessageFlags } = require('discord.js');
const core = require('../config/core');

const TITLES = {
  plan: '📋 Kế hoạch', pet: '🐾 Pet', market: '🛍️ Cửa hàng', arcade: '🎮 Arcade', afk: '🌙 Trạng thái AFK',
  social: '🌿 Cộng đồng', setup: '⚙️ Thiết lập', tinder: '💚 Ghép đôi', confession: '🕊️ Confession',
  games: '🎲 Game Hub', hunt: '🐺 Săn mồi', shop: '🛒 Cửa hàng', inventory: '🎒 Kho đồ',
  balance: '🪙 Tiền ảo', daily: '🎁 Thưởng hằng ngày', quests: '📜 Nhiệm vụ', profile: '👤 Hồ sơ',
  leaderboard: '🏆 Bảng xếp hạng', rank: '📈 Cấp độ', giveaway: '🎉 Giveaway', birthday: '🎂 Sinh nhật',
  reactionrole: '🏷️ Reaction Role', suggest: '💡 Gợi ý', ticket: '🎫 Ticket', poll: '📊 Bình chọn',
  announce: '📢 Thông báo', welcome: '👋 Chào mừng', tournament: '🏟️ Giải đấu', werewolf: '🐺 Ma Sói'
};

function titleFor(interaction) {
  const commandName = interaction.commandName || interaction.customId?.split(':')[0] || 'bot';
  return TITLES[commandName] || `✨ ${commandName.charAt(0).toUpperCase() + commandName.slice(1)}`;
}

function cleanPayload(payload) {
  if (typeof payload === 'string') payload = { content: payload };
  if (!payload || typeof payload !== 'object') return payload;

  const result = { ...payload };
  delete result._interaction;
  if (payload.ephemeral) {
    delete result.ephemeral;
    result.flags = (result.flags || 0) | MessageFlags.Ephemeral;
  }

  if (payload.embeds?.length) {
    result.embeds = payload.embeds.map((embed, index) => {
      if (embed instanceof EmbedBuilder) {
        if (!embed.data.title) embed.setTitle(titleFor(payload._interaction || {}));
        if (!embed.data.footer) embed.setFooter({ text: `GZW • Hệ thống bot` });
        return embed;
      }
      const data = { ...embed };
      if (!data.title && index === 0) data.title = titleFor(payload._interaction || {});
      if (!data.footer) data.footer = { text: 'GZW • Hệ thống bot' };
      return data;
    });
  } else if (payload.content) {
    const text = String(payload.content).trim();
    delete result.content;
    if (text) {
      result.embeds = [new EmbedBuilder()
        .setColor(core.brandColor)
        .setTitle(titleFor(payload._interaction || {}))
        .setDescription(text.slice(0, 4096))
        .setFooter({ text: 'GZW • Hệ thống bot' })];
    }
  } else if (payload.embeds === undefined) {
    return result;
  }

  return result;
}

function patchMethod(interaction, methodName) {
  const method = interaction[methodName];
  if (typeof method !== 'function') return;

  interaction[methodName] = async function styledMethod(payload, ...args) {
    if (typeof payload === 'string') payload = { content: payload, _interaction: interaction };
    else if (payload && typeof payload === 'object') payload = { ...payload, _interaction: interaction };
    const styled = cleanPayload(payload);
    return method.call(interaction, styled, ...args);
  };
}

function installInteractionStyle(interaction) {
  for (const methodName of ['reply', 'followUp', 'editReply', 'update']) {
    if (interaction[methodName]) patchMethod(interaction, methodName);
  }
}

module.exports = { installInteractionStyle, cleanPayload, titleFor };
