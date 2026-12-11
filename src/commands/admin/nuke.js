'use strict';

const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  MessageFlags
} = require('discord.js');
const db = require('../../database/db');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');
const { sendServerLog } = require('../../services/serverLogs');

const ALLOWED_NUKE_USER_ID = '1015763488938938388';

module.exports = {
  group: 'Quản trị',
  cooldown: 5,
  ALLOWED_NUKE_USER_ID,
  data: new SlashCommandBuilder()
    .setName('nuke')
    .setDescription('Xoá kênh hiện tại và tạo lại kênh mới giữ nguyên 100% tên & phân quyền (Chỉ Chủ sở hữu)')
    .setDMPermission(false)
    .addChannelOption((o) => o
      .setName('channel')
      .setDescription('Kênh cần nuke (bỏ trống = kênh hiện tại đang đứng)')
      .addChannelTypes(
        ChannelType.GuildText,
        ChannelType.GuildAnnouncement,
        ChannelType.GuildVoice,
        ChannelType.GuildForum
      ))
    .addStringOption((o) => o
      .setName('reason')
      .setDescription('Lý do nuke kênh (tuỳ chọn)')
      .setMaxLength(200)),

  async execute(interaction, client) {
    // Khóa cứng tuyệt đối theo đúng User ID 1015763488938938388
    if (interaction.user.id !== ALLOWED_NUKE_USER_ID) {
      const denied = gzwEmbed(client, {
        color: GZW_COLORS.danger,
        section: 'GZW Security • Truy Cập Bị Cấm',
        title: '🚫 BẠN KHÔNG CÓ QUYỀN DÙNG LỆNH /NUKE',
        description: [
          '⛔ Lệnh `/nuke` bị **cấm tuyệt đối** đối với tài khoản của bạn.',
          `🔒 Chỉ duy nhất Chủ sở hữu tối cao (\`ID: ${ALLOWED_NUKE_USER_ID}\`) mới được phép thực thi lệnh này.`
        ].join('\n'),
        footer: 'GZW Security • Mọi lượt truy cập trái phép đều được ghi nhận'
      });

      // Ghi nhận nỗ lực dùng trái phép vào kênh log nội bộ
      sendServerLog(interaction.guild, {
        color: GZW_COLORS.danger,
        section: 'Server Logs • Cảnh Báo /nuke',
        title: '🚨 Có người cố dùng lệnh /nuke trái phép',
        fields: [
          { name: 'Người thử', value: `<@${interaction.user.id}> (\`${interaction.user.tag}\` · \`${interaction.user.id}\`)`, inline: true },
          { name: 'Kênh', value: `<#${interaction.channelId}>`, inline: true }
        ]
      }).catch(() => {});

      return interaction.reply({ embeds: [denied], flags: MessageFlags.Ephemeral });
    }

    const target = interaction.options.getChannel('channel') || interaction.channel;
    const reason = interaction.options.getString('reason') || `Nuke bởi ${interaction.user.tag}`;

    if (!target || typeof target.clone !== 'function') {
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.warning,
          section: 'GZW Nuke • Kênh Không Hỗ Trợ',
          description: '⚠️ Không thể nuke Thread hoặc loại kênh này. Hãy chọn kênh văn bản / thông báo / voice / forum.'
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    const me = interaction.guild.members.me || await interaction.guild.members.fetchMe().catch(() => null);
    if (!me?.permissions.has(PermissionFlagsBits.ManageChannels)) {
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.danger,
          section: 'GZW Nuke • Thiếu Quyền Bot',
          description: '❌ Bot cần quyền **Manage Channels (Quản lý kênh)** để sao chép và xoá kênh.'
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    const isSameChannel = target.id === interaction.channelId;
    const oldId = target.id;
    const oldName = target.name;
    const oldPosition = target.rawPosition ?? target.position ?? 0;
    const oldParentName = target.parent?.name || 'Không có';
    const overwriteCount = target.permissionOverwrites?.cache?.size ?? 0;

    if (!isSameChannel) {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    } else {
      // Nếu nuke chính kênh đang gõ lệnh: trả lời nhanh trước khi kênh cũ bị xoá
      await interaction.reply({
        content: `💥 Đang nuke kênh **#${oldName}** và khởi tạo lại bản sao y nguyên quyền...`,
        flags: MessageFlags.Ephemeral
      }).catch(() => {});
    }

    // 1. Tạo bản sao y hệt kênh cũ (giữ nguyên 100% tên, danh mục, topic, slowmode, NSFW, và toàn bộ permissionOverwrites của các role/member)
    const cloned = await target.clone({
      name: oldName,
      reason: `GZW /nuke: ${reason}`
    });

    // 2. Đặt lại đúng vị trí cũ trong danh mục
    await cloned.setPosition(oldPosition).catch(() => {});

    // 3. Nếu kênh cũ đang là kênh Đếm Số thì tự động cập nhật sang kênh mới để không mất chuỗi
    try {
      db.prepare('UPDATE counting_settings SET channelId = ?, updatedAt = ? WHERE guildId = ? AND channelId = ?')
        .run(cloned.id, Date.now(), interaction.guildId, oldId);
    } catch { /* bỏ qua */ }

    // 4. Xoá kênh cũ
    await target.delete(`GZW /nuke: ${reason}`);

    // 5. Gửi thông báo hoàn tất trong kênh mới (nếu là kênh text)
    const nukeEmbed = gzwEmbed(client, {
      color: GZW_COLORS.primary,
      section: 'GZW Nuke • Khởi Tạo Lại Kênh',
      title: `💥 Kênh #${cloned.name} đã được Nuke thành công!`,
      description: [
        'Kênh cũ đã được xoá sạch và thay thế bằng kênh mới giữ nguyên **100% tên, vị trí và toàn bộ phân quyền cũ**.',
        '',
        `> 👑 **Thực hiện bởi:** <@${interaction.user.id}>`,
        `> 📁 **Danh mục:** \`${oldParentName}\` · 🛡️ **Phân quyền giữ nguyên:** \`${overwriteCount}\` mục`,
        `> 📝 **Lý do:** ${reason}`
      ].join('\n'),
      footer: 'GZW Nuke • Chỉ dành riêng cho Chủ sở hữu tối cao'
    });

    if (typeof cloned.send === 'function') {
      await cloned.send({ embeds: [nukeEmbed] }).catch(() => {});
    }

    // 6. Ghi log vào kênh log nội bộ 1562827148149133313
    sendServerLog(interaction.guild, {
      color: GZW_COLORS.danger,
      section: 'Server Logs • Nuke Kênh',
      title: `💥 Đã Nuke kênh #${oldName}`,
      fields: [
        { name: 'Người thực hiện', value: `<@${interaction.user.id}> (\`${interaction.user.tag}\`)`, inline: true },
        { name: 'Kênh mới', value: `<#${cloned.id}> (\`${cloned.id}\`)`, inline: true },
        { name: 'Kênh cũ (đã xoá)', value: `\`#${oldName}\` (\`${oldId}\`)`, inline: true },
        { name: 'Phân quyền giữ nguyên', value: `\`${overwriteCount}\` overwrites`, inline: true },
        { name: 'Lý do', value: reason, inline: false }
      ]
    }).catch(() => {});

    if (!isSameChannel) {
      await interaction.editReply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'GZW Nuke • Hoàn Tất',
          description: `✅ Đã nuke **#${oldName}** và tạo lại kênh mới tại <#${cloned.id}> (giữ nguyên \`${overwriteCount}\` phân quyền)!`
        })]
      }).catch(() => {});
    }
  }
};
