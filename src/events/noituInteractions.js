'use strict';

const { PermissionFlagsBits, MessageFlags } = require('discord.js');
const game = require('../games/noitu/engine');
const { GZW_COLORS, gzwEmbed } = require('../services/theme');

module.exports = {
  name: 'interactionCreate',
  async execute(interaction, client) {
    if (!interaction.isButton() || !interaction.guild) return;
    const cid = interaction.customId || '';
    if (!cid.startsWith('noitu:')) return;

    // Chọn nhanh chế độ chơi từ bảng /noitu-add
    if (cid.startsWith('noitu:mode:')) {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        return interaction.reply({ content: '❌ Chỉ Quản trị viên (Manage Server) mới được đổi chế độ kênh Nối Từ.', flags: MessageFlags.Ephemeral });
      }
      const [, , mode, diff] = cid.split(':');
      game.addChannel(interaction.channelId, interaction.guildId, mode, diff || 'normal');
      const started = game.startGame(interaction.channelId);
      if (!started) {
        return interaction.reply({ content: '❌ Không tìm được từ mở màn phù hợp. Hãy thử lại!', flags: MessageFlags.Ephemeral });
      }
      return interaction.reply({
        embeds: [game.buildStartEmbed(client, started)],
        components: [game.buildActionRow()]
      });
    }

    if (cid === 'noitu:new') {
      if (!game.getChannel(interaction.channelId)) {
        return interaction.reply({ content: 'ℹ️ Kênh này chưa bật Nối Từ. Quản trị viên dùng `/noitu-add` trước nhé.', flags: MessageFlags.Ephemeral });
      }
      const started = game.startGame(interaction.channelId);
      if (!started) {
        return interaction.reply({ content: '❌ Không tìm được từ mở màn phù hợp. Thử lại sau nhé!', flags: MessageFlags.Ephemeral });
      }
      return interaction.reply({
        embeds: [game.buildStartEmbed(client, started)],
        components: [game.buildActionRow()]
      });
    }

    if (cid === 'noitu:hint') {
      const hints = game.getHints(interaction.channelId, 4);
      if (!hints.length) {
        return interaction.reply({ content: 'ℹ️ Kênh chưa có ván Nối Từ nào đang chạy.', flags: MessageFlags.Ephemeral });
      }
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.info,
          section: 'GZW Nối Từ • Gợi Ý Nhanh',
          description: `💡 Bạn có thể nối bằng một trong các từ sau:\n> ${hints.map((w) => `**\`${w}\`**`).join(' · ')}`
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    if (cid === 'noitu:lb') {
      const rows = game.getLeaderboard(interaction.guildId, 10);
      const medals = ['🥇', '🥈', '🥉'];
      const desc = rows.length
        ? rows.map((r, i) => `${medals[i] || `\`#${i + 1}\``} <@${r.userId}> — **${r.wins || 0}** thắng · Kỷ lục **${r.bestStreak}** · \`${r.totalWords}\` từ`).join('\n')
        : '*Chưa có dữ liệu nối từ nào trong server.*';
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: 'GZW Nối Từ • Bảng Xếp Hạng',
          title: `🏆 Top 10 Cao Thủ Nối Từ`,
          description: desc
        })],
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] }
      });
    }
  }
};
