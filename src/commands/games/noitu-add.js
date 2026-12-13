'use strict';

const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const game = require('../../games/noitu/engine');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

module.exports = {
  group: 'Nối Từ',
  cooldown: 5,
  data: new SlashCommandBuilder()
    .setName('noitu-add')
    .setDescription('Bật trò chơi Nối Từ GZW trong kênh hiện tại (kèm bảng chọn chế độ)')
    .setDMPermission(false)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption((option) => option.setName('mode').setDescription('Chế độ chơi (bỏ trống để chọn qua nút)').addChoices(
      { name: '🤖 Chơi với Bot', value: 'bot' },
      { name: '⚔️ PvP — người chơi nối với nhau', value: 'pvp' }
    ))
    .addStringOption((option) => option.setName('do-kho').setDescription('Độ khó Bot (khi chơi với Bot)').addChoices(
      { name: '🌱 Dễ', value: 'easy' },
      { name: '⚖️ Thường (mặc định)', value: 'normal' },
      { name: '🔥 Khó (gài bẫy đường cụt)', value: 'hard' }
    )),

  async execute(interaction, client) {
    if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild)) {
      return interaction.reply({ content: '❌ Bạn cần quyền **Quản lý máy chủ** để bật Nối Từ.', flags: MessageFlags.Ephemeral });
    }
    const mode = interaction.options.getString('mode');
    const diff = interaction.options.getString('do-kho') || 'normal';
    const dict = game.getDictionarySize();

    if (!mode) {
      game.addChannel(interaction.channelId, interaction.guildId, 'bot', diff);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: 'GZW Nối Từ • Thiết Lập Kênh',
          title: '🔗 Đã Bật Nối Từ GZW!',
          description: [
            `📍 **Kênh:** <#${interaction.channelId}>`,
            `📚 **Từ điển:** **\`${dict.total.toLocaleString('vi-VN')}\`** từ tiếng Việt *(gồm \`${dict.custom}\` từ đóng góp)*`,
            '',
            '👉 **Chọn chế độ chơi bằng nút bên dưới** để bot mở màn ngay lập tức!'
          ].join('\n')
        })],
        components: [game.buildModePickerRow()]
      });
    }

    game.addChannel(interaction.channelId, interaction.guildId, mode, diff);
    const started = game.startGame(interaction.channelId);
    if (!started) {
      return interaction.reply({ content: '✅ Đã bật Nối Từ! Dùng `/noitu-new` để bắt đầu ván đầu tiên.' });
    }
    return interaction.reply({
      embeds: [game.buildStartEmbed(client, started)],
      components: [game.buildActionRow()]
    });
  }
};
