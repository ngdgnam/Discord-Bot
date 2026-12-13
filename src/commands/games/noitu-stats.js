'use strict';

const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const game = require('../../games/noitu/engine');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

module.exports = {
  group: 'Nối Từ',
  cooldown: 5,
  data: new SlashCommandBuilder()
    .setName('noitu-stats')
    .setDescription('Xem thống kê Nối Từ (trận thắng, tổng từ, chuỗi kỷ lục) của bạn hoặc thành viên')
    .setDMPermission(false)
    .addUserOption((option) => option.setName('user').setDescription('Thành viên cần xem')),

  async execute(interaction, client) {
    const user = interaction.options.getUser('user') || interaction.user;
    const stats = game.getStats(interaction.guildId, user.id);
    const embed = gzwEmbed(client, {
      color: GZW_COLORS.primary,
      section: 'GZW Nối Từ • Hồ Sơ Cá Nhân',
      title: `🔗 Thống Kê Nối Từ — ${user.username}`,
      thumbnail: user.displayAvatarURL({ size: 256 }),
      fields: [
        { name: '🏆 Trận thắng', value: `\`${stats.wins || 0}\``, inline: true },
        { name: '🔤 Tổng từ đã nối', value: `\`${stats.totalWords}\``, inline: true },
        { name: '🔥 Chuỗi hiện tại', value: `\`${stats.currentStreak}\``, inline: true },
        { name: '👑 Kỷ lục chuỗi', value: `\`${stats.bestStreak}\``, inline: true }
      ]
    });
    return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  }
};
