'use strict';

const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const game = require('../../games/noitu/engine');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

module.exports = {
  group: 'Nối Từ',
  cooldown: 5,
  data: new SlashCommandBuilder()
    .setName('noitu-hint')
    .setDescription('Gợi ý một vài cụm từ có thể nối tiếp trong ván hiện tại')
    .setDMPermission(false),

  async execute(interaction, client) {
    const hints = game.getHints(interaction.channelId, 4);
    if (!hints.length) return interaction.reply({ content: 'ℹ️ Kênh chưa có ván Nối Từ nào đang chạy.', flags: MessageFlags.Ephemeral });
    return interaction.reply({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.info,
        section: 'GZW Nối Từ • Gợi Ý',
        description: `💡 Bạn có thể nối tiếp bằng:\n> ${hints.map((word) => `**\`${word}\`**`).join(' · ')}`
      })],
      flags: MessageFlags.Ephemeral
    });
  }
};
