'use strict';

const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const game = require('../../games/noitu/engine');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

module.exports = {
  group: 'Nối Từ',
  cooldown: 5,
  data: new SlashCommandBuilder()
    .setName('noitu-leaderboard')
    .setDescription('Xem bảng xếp hạng Top 10 cao thủ Nối Từ của server')
    .setDMPermission(false),

  async execute(interaction, client) {
    const rows = game.getLeaderboard(interaction.guildId, 10);
    const medals = ['🥇', '🥈', '🥉'];
    const description = rows.length
      ? rows.map((row, index) => `${medals[index] || `\`#${index + 1}\``} <@${row.userId}> — **${row.wins || 0}** thắng · kỷ lục **${row.bestStreak}** · \`${row.totalWords}\` từ`).join('\n')
      : '*Chưa có dữ liệu. Bắt đầu bằng `/noitu-add` và `/noitu-new` nhé!*';
    const embed = gzwEmbed(client, {
      color: GZW_COLORS.primary,
      section: 'GZW Nối Từ • Bảng Xếp Hạng',
      title: `🏆 Top 10 Cao Thủ Nối Từ — ${interaction.guild.name}`,
      description
    });
    return interaction.reply({ embeds: [embed], allowedMentions: { parse: [] } });
  }
};
