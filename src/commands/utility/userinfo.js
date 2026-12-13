'use strict';

const { SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

module.exports = {
  group: 'Tiện ích',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('userinfo')
    .setDescription('Xem thông tin chi tiết, Avatar HD & Banner của một thành viên')
    .addUserOption((opt) => opt.setName('user').setDescription('Thành viên muốn xem')),

  async execute(interaction, client) {
    const rawUser = interaction.options.getUser('user') || interaction.user;
    // Fetch đầy đủ để lấy Banner & Accent Color của user
    const target = await client.users.fetch(rawUser.id, { force: true }).catch(() => rawUser);
    const member = interaction.guild ? await interaction.guild.members.fetch(target.id).catch(() => null) : null;

    const avatarUrl = target.displayAvatarURL({ size: 1024, extension: 'png' });
    const bannerUrl = target.bannerURL({ size: 1024 }) || null;

    const fields = [
      { name: '🆔 ID', value: `\`${target.id}\``, inline: true },
      { name: '📅 Tạo tài khoản', value: `<t:${Math.floor(target.createdTimestamp / 1000)}:D> (<t:${Math.floor(target.createdTimestamp / 1000)}:R>)`, inline: true }
    ];

    if (member) {
      const roles = member.roles.cache
        .filter((r) => r.id !== interaction.guild.id)
        .sort((a, b) => b.position - a.position)
        .map((r) => r.toString());
      fields.push(
        { name: '📥 Tham gia server', value: `<t:${Math.floor(member.joinedTimestamp / 1000)}:D> (<t:${Math.floor(member.joinedTimestamp / 1000)}:R>)`, inline: true },
        { name: `🏷️ Vai trò (${roles.length})`, value: roles.length ? roles.slice(0, 20).join(' ').slice(0, 1000) : '`Không có`', inline: false }
      );
    }

    const embed = gzwEmbed(client, {
      color: target.accentColor || member?.displayColor || GZW_COLORS.primary,
      section: 'GZW Utility • Hồ Sơ Thành Viên',
      title: `👤 ${target.globalName || target.username} (@${target.username})`,
      thumbnail: avatarUrl,
      image: bannerUrl || undefined,
      fields
    });

    const buttons = [
      new ButtonBuilder().setLabel('Avatar HD').setEmoji('🖼️').setStyle(ButtonStyle.Link).setURL(avatarUrl)
    ];
    if (bannerUrl) {
      buttons.push(new ButtonBuilder().setLabel('Banner HD').setEmoji('🎨').setStyle(ButtonStyle.Link).setURL(bannerUrl));
    }

    await interaction.reply({
      embeds: [embed],
      components: [new ActionRowBuilder().addComponents(buttons)]
    });
  }
};
