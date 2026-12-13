'use strict';

const game = require('../games/noitu/engine');
const { GZW_COLORS, gzwEmbed } = require('../services/theme');
const gzw = require('../config/core');

module.exports = {
  name: 'messageCreate',
  async execute(message, client) {
    if (!message.guild || message.author.bot || !message.content.trim()) return;

    const channel = game.getChannel(message.channelId);
    if (!channel || !channel.word) return;

    const result = game.processMove(message.channelId, message.author.id, message.content);
    if (result.type === 'ignored') return;

    if (result.type === 'error') {
      await message.react('❌').catch(() => {});
      await message.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.danger,
          section: 'GZW Nối Từ • Chưa Hợp Lệ',
          description: `❌ ${result.message}`
        })],
        allowedMentions: { repliedUser: false, parse: [] }
      }).catch(() => {});
      return;
    }

    if (result.type === 'bot') {
      await message.react('✅').catch(() => {});
      await message.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: `GZW Nối Từ • Lượt #${result.turns}`,
          description: [
            `✅ Bạn nối: **\`${result.phrase}\`**`,
            `🤖 Bot nối: **\`${result.botWord}\`**`,
            `> 👉 Tới lượt bạn! Nối tiếp bằng tiếng **\`${result.nextSyllable}\`**`
          ].join('\n')
        })],
        allowedMentions: { repliedUser: false, parse: [] }
      }).catch(() => {});
      return;
    }

    if (result.type === 'bot_win') {
      await message.react('✅').catch(() => {});
      await message.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.warning,
          section: 'GZW Nối Từ • Bot Giành Chiến Thắng!',
          title: '🤖 Bot GZW Đã Chiếu Bí!',
          description: [
            `✅ Bạn nối: **\`${result.phrase}\`**`,
            `🔥 Bot đáp trả bằng từ cụt: **\`${result.botWord}\`** *(không còn từ nào nối tiếp!)*`,
            `> 📊 Tổng số lượt ván vừa rồi: **\`${result.turns}\`** lượt`,
            '',
            '👉 Bấm nút **Ván Mới** bên dưới để phục thù ngay!'
          ].join('\n')
        })],
        components: [game.buildActionRow()],
        allowedMentions: { repliedUser: false, parse: [] }
      }).catch(() => {});
      return;
    }

    if (result.type === 'win') {
      await message.react('🏆').catch(() => {});
      await message.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'GZW Nối Từ • Chiến Thắng!',
          title: `🏆 ${message.author.username} Đã Chiến Thắng!`,
          description: [
            `✅ Từ chốt hạ: **\`${result.phrase}\`**`,
            `🎯 ${result.reason}`,
            `> 📊 Tổng số lượt: **\`${result.turns}\`** · 💰 Thưởng: **+${result.reward}** ${gzw.currency.emoji}`,
            '',
            '👉 Bấm **Ván Mới** để tiếp tục chuỗi thắng!'
          ].join('\n')
        })],
        components: [game.buildActionRow()],
        allowedMentions: { users: [message.author.id] }
      }).catch(() => {});
      return;
    }

    // PvP valid move
    await message.react('✅').catch(() => {});
  }
};
