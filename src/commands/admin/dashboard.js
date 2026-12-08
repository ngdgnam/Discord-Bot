'use strict';

const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags
} = require('discord.js');
const { createSession, getPanelBaseUrl } = require('../../monitor/panelAuth');
const { isSuperAdmin } = require('../../services/superAdmin');
const { ANTINUKE_OWNER_ID } = require('../../services/antinuke');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

module.exports = {
  group: 'Quản trị',
  cooldown: 5,
  data: new SlashCommandBuilder()
    .setName('dashboard')
    .setDescription('Mở Bảng Điều Khiển & Quản Lý Bot / Server Discord Online')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false),

  async execute(interaction) {
    const member = interaction.member;
    const isOwnerOrSuper = interaction.user.id === ANTINUKE_OWNER_ID
      || isSuperAdmin(interaction.user.id)
      || interaction.guild.ownerId === interaction.user.id;

    // Thu thập các server mà người dùng hiện đang có quyền quản trị
    const allowedGuildIds = [];
    if (!isOwnerOrSuper) {
      for (const guild of interaction.client.guilds.cache.values()) {
        const gm = guild.members.cache.get(interaction.user.id);
        if (gm?.permissions?.has(PermissionFlagsBits.ManageGuild) || gm?.permissions?.has(PermissionFlagsBits.Administrator)) {
          allowedGuildIds.push(guild.id);
        }
      }
      if (!allowedGuildIds.includes(interaction.guild.id)) {
        allowedGuildIds.push(interaction.guild.id);
      }
    }

    const { token, expiresAt } = createSession({
      userId: interaction.user.id,
      username: member?.displayName || interaction.user.username,
      avatar: interaction.user.displayAvatarURL?.({ size: 128 }) || null,
      guildIds: allowedGuildIds,
      isSuperAdmin: isOwnerOrSuper
    });

    const baseUrl = getPanelBaseUrl();
    const url = `${baseUrl}/?session=${encodeURIComponent(token)}#manage`;

    const embed = gzwEmbed(interaction.client, {
      color: GZW_COLORS.primary,
      section: 'Bảng Điều Khiển Online',
      title: '⚡ Liên Kết Quản Lý Bot & Server GZW',
      thumbnail: true,
      description: [
        'Phiên quản trị trực tuyến đã sẵn sàng. Nhấn nút bên dưới để mở **Trung Tâm Quản Lý GZW** trên trình duyệt:',
        '',
        '• 🤖 **Điều khiển Bot:** đổi trạng thái, đồng bộ Slash Command, sao lưu SQLite ngay, đăng tin lên `#update-logs`',
        '• ⚙️ **Cấu hình Server:** chọn kênh Welcome, Auto-Role, Mod Log, Confession, Tinder & bật/tắt module',
        '• 🛡️ **Bảo mật Anti-Nuke:** chỉnh chế độ Enforce/Report và các ngưỡng chống phá hoại',
        '• 📢 **Gửi Tin & Embed Builder:** soạn Embed kèm xem trước và gửi thẳng vào bất kỳ kênh nào',
        '• 👥 **Quản lý Thành viên:** tìm kiếm, Warn, Timeout, Cấp/Gỡ Role, Cộng/Trừ Coin & VNĐ, Kick, Ban',
        '',
        `⏳ Phiên đăng nhập tự hết hạn <t:${Math.floor(expiresAt / 1000)}:R>. **Không chia sẻ link này cho người khác.**`
      ].join('\n')
    });

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setLabel('Mở Bảng Quản Lý Online')
        .setEmoji('⚡')
        .setStyle(ButtonStyle.Link)
        .setURL(url)
    );

    return interaction.reply({
      embeds: [embed],
      components: [row],
      flags: MessageFlags.Ephemeral
    });
  }
};
