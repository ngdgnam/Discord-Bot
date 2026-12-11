'use strict';

const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, EmbedBuilder, MessageFlags } = require('discord.js');
const db = require('../../database/db');
const { postSetupPanel } = require('../../services/werewolf');
const social = require('../../services/social');
const jail = require('../../services/jail');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

const TEXT_CHANNELS = [
  ChannelType.GuildText,
  ChannelType.GuildAnnouncement,
  ChannelType.PublicThread,
  ChannelType.PrivateThread
];

function canPost(channel, me) {
  if (!channel || !me) return false;
  if (me.permissions?.has(PermissionFlagsBits.Administrator)) return true;
  const permissions = channel.permissionsFor?.(me);
  return Boolean(permissions?.has([
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.EmbedLinks
  ]));
}

module.exports = {
  group: 'Cộng đồng (Quản trị)',
  cooldown: 5,
  data: new SlashCommandBuilder()
    .setName('setup')
    .setDescription('Cấu hình các kênh cộng đồng (Confession, Tinder, Ma Sói)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((subcommand) => subcommand
      .setName('social')
      .setDescription('Cấu hình riêng hoặc đồng thời Confession & Tinder (tự đăng bảng tương tác)')
      .addChannelOption((option) => option.setName('confession-channel').setDescription('Kênh đăng Confession (tuỳ chọn)').addChannelTypes(...TEXT_CHANNELS))
      .addChannelOption((option) => option.setName('tinder-channel').setDescription('Kênh Tinder 18+ & ghép đôi (tuỳ chọn)').addChannelTypes(...TEXT_CHANNELS))
      .addChannelOption((option) => option.setName('kenh-duyet-confession').setDescription('Kênh Admin duyệt Confession trước khi đăng (tuỳ chọn)').addChannelTypes(...TEXT_CHANNELS))
      .addBooleanOption((option) => option.setName('che-do-duyet').setDescription('Bật chế độ Admin duyệt Confession trước khi đăng? (tuỳ chọn)'))
      .addChannelOption((option) => option.setName('feedback-channel').setDescription('Kênh nhận feedback cộng đồng (tuỳ chọn)').addChannelTypes(...TEXT_CHANNELS))
      .addBooleanOption((option) => option.setName('dang-panel').setDescription('Tự động đăng bảng Confession / Tinder vào kênh vừa cấu hình? (mặc định: Có)')))
    .addSubcommand((subcommand) => subcommand
      .setName('werewolf')
      .setDescription('Đăng bảng tạo game Ma Sói 2.0')
      .addChannelOption((option) => option.setName('kenh').setDescription('Kênh bảng Ma Sói').setRequired(true).addChannelTypes(ChannelType.GuildText)))
    .addSubcommand((subcommand) => subcommand
      .setName('jail')
      .setDescription('Thiết lập hệ thống Nhà Tù GZW Jail (kênh nhà tù & vai trò Tù Nhân)')
      .addChannelOption((option) => option.setName('kenh').setDescription('Kênh Nhà Tù (bỏ trống sẽ tự tạo)').addChannelTypes(ChannelType.GuildText))
      .addRoleOption((option) => option.setName('role').setDescription('Vai trò Tù Nhân (bỏ trống sẽ tự tạo)'))),

  async execute(interaction) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return interaction.reply({ content: '❌ Bạn cần quyền **Quản lý máy chủ** để dùng lệnh setup.', flags: MessageFlags.Ephemeral });
    }

    const subcommand = interaction.options.getSubcommand();
    const me = interaction.guild.members.me || await interaction.guild.members.fetchMe().catch(() => null);
    if (!me) {
      return interaction.reply({ content: '❌ Bot chưa tải được thông tin quyền trong server. Vui lòng thử lại sau ít giây.', flags: MessageFlags.Ephemeral });
    }

    if (subcommand === 'werewolf') {
      const channel = interaction.options.getChannel('kenh', true);
      if (!canPost(channel, me)) {
        return interaction.reply({ content: `❌ Bot cần quyền **Xem kênh**, **Gửi tin nhắn** và **Nhúng liên kết** trong ${channel}.`, flags: MessageFlags.Ephemeral });
      }
      db.prepare(`INSERT INTO werewolf_settings (guildId, channelId, updatedAt) VALUES (?, ?, ?)
        ON CONFLICT (guildId) DO UPDATE SET channelId = excluded.channelId, updatedAt = excluded.updatedAt`)
        .run(interaction.guildId, channel.id, Date.now());
      await postSetupPanel(interaction.guild, channel);
      return interaction.reply({ content: `✅ Đã cấu hình bảng Ma Sói 2.0 tại ${channel}.`, flags: MessageFlags.Ephemeral });
    }

    if (subcommand === 'jail') {
      const channel = interaction.options.getChannel('kenh');
      const role = interaction.options.getRole('role');
      if (role && !role.editable) {
        return interaction.reply({ content: `❌ Bot không thể quản lý role <@&${role.id}> (role cao hơn bot).`, flags: MessageFlags.Ephemeral });
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const res = await jail.setupJail(interaction.guild, { channel, role });
      const embed = gzwEmbed(interaction.client, {
        color: GZW_COLORS.success,
        section: 'GZW Jail • Thiết Lập Hoàn Tất',
        title: '⛓️ Đã thiết lập hệ thống Nhà Tù GZW!',
        fields: [
          { name: '🔒 Kênh Nhà Tù', value: `<#${res.channel.id}>`, inline: true },
          { name: '⛓️ Vai trò Tù Nhân', value: `<@&${res.role.id}>`, inline: true },
          { name: '🛡️ Kênh đã khoá quyền xem', value: `\`${res.restrictedCount}\` kênh`, inline: true }
        ],
        footer: 'Dùng /mod jail để phạt tù, /mod unjail để ân xá, tù nhân dùng /mod laudon để giảm án!'
      });
      return interaction.editReply({ embeds: [embed] });
    }

    if (subcommand !== 'social') {
      return interaction.reply({ content: 'Subcommand không hợp lệ.', flags: MessageFlags.Ephemeral });
    }

    const confessionChannel = interaction.options.getChannel('confession-channel');
    const tinderChannel = interaction.options.getChannel('tinder-channel');
    const reviewChannel = interaction.options.getChannel('kenh-duyet-confession');
    const approvalMode = interaction.options.getBoolean('che-do-duyet');
    const feedbackChannel = interaction.options.getChannel('feedback-channel');
    const autoPostPanel = interaction.options.getBoolean('dang-panel') ?? true;

    const patch = {};
    const badChannels = [];
    if (confessionChannel) {
      if (!canPost(confessionChannel, me)) badChannels.push(`${confessionChannel}`);
      else patch.confessionChannelId = confessionChannel.id;
    }
    if (tinderChannel) {
      if (!canPost(tinderChannel, me)) badChannels.push(`${tinderChannel}`);
      else patch.tinderChannelId = tinderChannel.id;
    }
    if (reviewChannel) {
      if (!canPost(reviewChannel, me)) badChannels.push(`${reviewChannel}`);
      else {
        patch.confessionReviewChannelId = reviewChannel.id;
        if (approvalMode === null) patch.confessionApproval = true;
      }
    }
    if (approvalMode !== null) patch.confessionApproval = approvalMode;
    if (feedbackChannel) {
      if (!canPost(feedbackChannel, me)) badChannels.push(`${feedbackChannel}`);
      else patch.feedbackChannelId = feedbackChannel.id;
    }

    if (badChannels.length) {
      return interaction.reply({
        content: `❌ Bot thiếu quyền **Xem kênh / Gửi tin nhắn / Nhúng liên kết** tại: ${badChannels.join(', ')}. Hãy cấp quyền cho bot rồi chạy lại!`,
        flags: MessageFlags.Ephemeral
      });
    }

    const saved = Object.keys(patch).length
      ? social.saveSocialSettings(interaction.guildId, patch)
      : social.getSocialSettings(interaction.guildId);

    const posted = [];
    if (autoPostPanel && confessionChannel && patch.confessionChannelId) {
      const ok = await confessionChannel.send(social.buildConfessionPanelPayload()).then(() => true).catch(() => false);
      if (ok) posted.push(`🕊️ Đã đăng bảng Confession tại ${confessionChannel}`);
    }
    if (autoPostPanel && tinderChannel && patch.tinderChannelId) {
      const ok = await tinderChannel.send(social.buildTinderPanelPayload()).then(() => true).catch(() => false);
      if (ok) posted.push(`💘 Đã đăng bảng Tinder tại ${tinderChannel}`);
    }

    const embed = new EmbedBuilder()
      .setColor(0x10b981)
      .setTitle(Object.keys(patch).length ? '✅ Cấu Hình Confession & Tinder Thành Công' : '⚙️ Cấu Hình Confession & Tinder Hiện Tại')
      .addFields(
        { name: '🕊️ Kênh Confession', value: saved?.confessionChannelId ? `<#${saved.confessionChannelId}>` : '`Chưa cấu hình`', inline: true },
        { name: '💘 Kênh Tinder 18+', value: saved?.tinderChannelId ? `<#${saved.tinderChannelId}>` : '`Chưa cấu hình`', inline: true },
        { name: '🛡️ Duyệt Confession', value: saved?.confessionApproval ? `🟢 Bật (${saved.confessionReviewChannelId ? `<#${saved.confessionReviewChannelId}>` : 'chưa đặt kênh duyệt'})` : '⚪ Tắt (đăng ngay)', inline: true },
        { name: '📝 Kênh Feedback', value: saved?.feedbackChannelId ? `<#${saved.feedbackChannelId}>` : '`Mặc định`', inline: true }
      )
      .setFooter({ text: 'Mẹo: Bạn cũng có thể cấu hình riêng bằng /confession setup hoặc /tinder setup' });

    if (posted.length) {
      embed.addFields({ name: '📌 Đã tự đăng bảng', value: posted.join('\n'), inline: false });
    }

    return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  }
};
