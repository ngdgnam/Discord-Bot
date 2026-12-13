'use strict';

const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const game = require('../../games/noitu/engine');

module.exports = {
  group: 'Nối Từ',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('noitu-new')
    .setDescription('Bắt đầu hoặc reset ván Nối Từ mới trong kênh hiện tại')
    .setDMPermission(false),

  async execute(interaction, client) {
    if (!game.getChannel(interaction.channelId)) {
      return interaction.reply({ content: 'ℹ️ Kênh này chưa bật Nối Từ. Quản trị viên dùng `/noitu-add` để bật.', flags: MessageFlags.Ephemeral });
    }
    const started = game.startGame(interaction.channelId);
    if (!started) return interaction.reply({ content: '❌ Không tìm được từ mở màn phù hợp. Thử lại sau nhé.', flags: MessageFlags.Ephemeral });
    return interaction.reply({
      embeds: [game.buildStartEmbed(client, started)],
      components: [game.buildActionRow()]
    });
  }
};
