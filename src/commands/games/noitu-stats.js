'use strict';

const {
  SlashCommandBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionFlagsBits,
  MessageFlags
} = require('discord.js');
const game = require('../../games/noitu/engine');
const nm = require('../../services/nekoMaySystems');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

module.exports = {
  group: 'Nối Từ',
  cooldown: 5,
  data: new SlashCommandBuilder()
    .setName('noitu-stats')
    .setDescription('Xem thống kê Nối Từ hoặc đóng góp / báo từ 2 tiếng mới vào từ điển')
    .setDMPermission(false)
    .addUserOption((option) => option.setName('user').setDescription('Thành viên cần xem thống kê'))
    .addStringOption((option) => option.setName('gop-tu').setDescription('Đề xuất / báo cáo 1 cụm từ 2 tiếng mới để thêm vào từ điển Nối Từ').setMaxLength(40))
    .addChannelOption((option) => option.setName('kenh-duyet').setDescription('(Quản trị) Đặt kênh nhận phiếu đề xuất từ mới từ thành viên').addChannelTypes(ChannelType.GuildText)),

  async execute(interaction, client) {
    const revChOpt = interaction.options.getChannel('kenh-duyet');
    const gopTuOpt = interaction.options.getString('gop-tu');

    if (revChOpt) {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        return interaction.reply({ content: '❌ Chỉ Quản trị viên mới được đặt kênh duyệt từ mới.', flags: MessageFlags.Ephemeral });
      }
      nm.setNoituReviewChannel(interaction.guildId, revChOpt.id);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'Nối Từ • Kênh Duyệt Từ Điển',
          description: `✅ Đã đặt <#${revChOpt.id}> làm kênh nhận phiếu đóng góp từ mới Nối Từ!`
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    if (gopTuOpt) {
      const chk = game.checkWord(gopTuOpt);
      const norm = chk.phrase || gopTuOpt.trim().toLowerCase();
      if (norm.split(/\s+/).length !== 2) {
        return interaction.reply({ content: '❌ Cụm từ đề xuất phải gồm đúng **2 tiếng tiếng Việt** (ví dụ: `ánh trăng`).', flags: MessageFlags.Ephemeral });
      }
      if (chk.valid) {
        return interaction.reply({ content: `ℹ️ Cụm từ **\`${norm}\`** đã có sẵn trong từ điển Nối Từ rồi!`, flags: MessageFlags.Ephemeral });
      }

      const propId = nm.createNoituProposal(interaction.guildId, norm, interaction.user.id);
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`nm:noitu_ok:${propId}`).setLabel('Duyệt thêm từ').setEmoji('✅').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`nm:noitu_no:${propId}`).setLabel('Từ chối').setEmoji('❌').setStyle(ButtonStyle.Danger)
      );
      const card = gzwEmbed(client, {
        color: GZW_COLORS.info,
        section: 'Nối Từ • Đề Xuất Từ Mới',
        title: `📝 Phiếu Đóng Góp Từ Điển #${propId}`,
        description: [
          `🔤 **Cụm từ đề xuất:** **\`${norm}\`**`,
          `👤 **Người gửi:** <@${interaction.user.id}>`,
          '',
          '> *Quản trị viên bấm nút bên dưới để duyệt bổ sung thẳng vào kho từ điển Nối Từ!*'
        ].join('\n')
      });

      const revChId = nm.getNoituReviewChannel(interaction.guildId);
      const revCh = revChId ? (interaction.guild.channels.cache.get(revChId) || await interaction.guild.channels.fetch(revChId).catch(() => null)) : null;
      if (revCh?.isTextBased?.()) {
        await revCh.send({ embeds: [card], components: [row] });
        return interaction.reply({
          content: `✅ Đã gửi đề xuất từ **\`${norm}\`** tới kênh xét duyệt <#${revCh.id}>! Cảm ơn bạn đã đóng góp.`,
          flags: MessageFlags.Ephemeral
        });
      }
      return interaction.reply({ embeds: [card], components: [row] });
    }

    const user = interaction.options.getUser('user') || interaction.user;
    const stats = game.getStats(interaction.guildId, user.id);
    const embed = gzwEmbed(client, {
      color: GZW_COLORS.primary,
      section: 'Nối Từ • Hồ Sơ Cá Nhân',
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
