'use strict';

const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const ww = require('../../services/werewolf');

module.exports = {
  group: 'Minigame',
  cooldown: 4,
  autoDefer: false,
  data: new SlashCommandBuilder()
    .setName('werewolf')
    .setDescription('Chơi game Ma Sói 2.0 với phòng chơi riêng tư & hình ảnh sinh động')
    .setDMPermission(false)
    .addSubcommand((sub) => sub.setName('play').setDescription('Mở lobby Ma Sói mới (hoặc xem lobby đang mở trong kênh)'))
    .addSubcommand((sub) => sub.setName('status').setDescription('Xem trạng thái ván Ma Sói đang chạy'))
    .addSubcommand((sub) => sub.setName('force').setDescription('(Host/Quản trị) Chốt nhanh lượt Đêm/Ngày hiện tại nếu có người AFK'))
    .addSubcommand((sub) => sub.setName('end').setDescription('(Host/Quản trị) Huỷ ván Ma Sói đang chạy & đóng phòng riêng'))
    .addSubcommand((sub) => sub.setName('rules').setDescription('Xem luật chơi và các vai trò trong Ma Sói 2.0')),

  async execute(interaction, client) {
    const sub = interaction.options.getSubcommand();
    const game = ww.getActiveGameInChannel(interaction.guildId, interaction.channelId);

    if (sub === 'rules') {
      return interaction.reply({ embeds: [ww.rulesEmbed()], flags: MessageFlags.Ephemeral });
    }

    if (sub === 'play') {
      if (!game) return ww.createLobbyInChannel(interaction);
      return interaction.reply({
        content: game.status === 'lobby'
          ? `🐺 Kênh đang có **Lobby #${game.id}** đang chờ người! Hãy bấm nút **Tham gia** ở tin nhắn lobby hoặc xem trạng thái bên dưới.`
          : `🎮 Kênh đang có ván **Ma Sói #${game.id}** đang diễn ra${game.gameChannelId && game.gameChannelId !== game.channelId ? ` tại <#${game.gameChannelId}>` : ''}! Host/Quản trị có thể dùng \`/werewolf end\` để kết thúc.`,
        embeds: [ww.buildStatusSummary(game)],
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] }
      });
    }

    if (sub === 'status') {
      if (!game) {
        return interaction.reply({ content: 'ℹ️ Kênh này hiện không có ván Ma Sói nào. Dùng `/werewolf play` để tạo mới!', flags: MessageFlags.Ephemeral });
      }
      return interaction.reply({ embeds: [ww.buildStatusSummary(game)], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    }

    if (!game) {
      return interaction.reply({ content: 'ℹ️ Kênh này hiện không có ván Ma Sói nào.', flags: MessageFlags.Ephemeral });
    }

    const isAdmin = interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
    if (game.hostId !== interaction.user.id && !isAdmin) {
      return interaction.reply({ content: '❌ Chỉ chủ phòng (Host) hoặc Quản trị viên mới dùng được lệnh này.', flags: MessageFlags.Ephemeral });
    }

    if (sub === 'force') {
      if (game.status !== 'active') {
        return interaction.reply({ content: 'ℹ️ Ván đang ở phòng chờ Lobby, chưa bắt đầu.', flags: MessageFlags.Ephemeral });
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const res = ww.tryResolve(game.id, { force: true });
      if (!res) return interaction.editReply({ content: '❌ Không thể chốt lượt lúc này.' });
      await interaction.editReply({ content: '⏭️ Đã chốt lượt hiện tại!' });
      return ww.publishResolution(client, res);
    }

    if (sub === 'end') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await ww.forceCancelGame(client, game);
      await interaction.channel.send({
        content: `🛑 Ván Ma Sói **#${game.id}** đã được <@${interaction.user.id}> kết thúc. Có thể dùng \`/werewolf play\` để tạo ván mới!`,
        allowedMentions: { parse: [] }
      }).catch(() => {});
      return interaction.editReply({ content: `✅ Đã kết thúc ván Ma Sói #${game.id}.` });
    }
  }
};
