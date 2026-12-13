'use strict';

const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const game = require('../../games/noitu/engine');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

module.exports = {
  group: 'Nối Từ',
  cooldown: 5,
  data: new SlashCommandBuilder()
    .setName('noitu-remove')
    .setDescription('Tắt trò chơi Nối Từ trong kênh hiện tại')
    .setDMPermission(false)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

  async execute(interaction, client) {
    if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild)) {
      return interaction.reply({ content: '❌ Bạn cần quyền **Quản lý máy chủ** để tắt game.', flags: MessageFlags.Ephemeral });
    }
    if (!game.removeChannel(interaction.channelId)) {
      return interaction.reply({ content: 'ℹ️ Kênh này chưa bật Nối Từ.', flags: MessageFlags.Ephemeral });
    }
    return interaction.reply({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.warning,
        section: 'GZW Nối Từ • Đã Tắt',
        description: `✅ Đã tắt trò chơi Nối Từ tại <#${interaction.channelId}>.`
      })]
    });
  }
};
