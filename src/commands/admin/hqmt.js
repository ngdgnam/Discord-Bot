'use strict';

const {
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits,
  ChannelType,
  MessageFlags
} = require('discord.js');
const db = require('../../database/db');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');
const { sendServerLog } = require('../../services/serverLogs');
const boosterFlow = require('../../services/boosterFlow');
const birthdays = require('../../services/birthdays');
const {
  DEFAULT_WELCOME_CHANNEL_ID,
  DEFAULT_WELCOME_ROLE_ID,
  DEFAULT_RULES_CHANNEL_ID,
  DEFAULT_SHOP_ROLE_CHANNEL_ID,
  SERVER_INVITE_URL,
  generateMemberBanner,
  createWelcomePayload,
  createWelcomeDmPayload,
  dispatchWelcome
} = require('../../services/welcome');

const OWNER_ID = '1015763488938938388';

module.exports = {
  group: 'GZW Owner (HQMT)',
  cooldown: 3,
  OWNER_ID,
  ALLOWED_NUKE_USER_ID: OWNER_ID,
  ALLOWED_BOOSTER_TEST_USER_ID: OWNER_ID,
  data: new SlashCommandBuilder()
    .setName('hqmt')
    .setDescription('Bảng lệnh đặc quyền chỉ dành riêng cho Chủ sở hữu tối cao HQMT (ID 1015763488938938388)')
    .setDMPermission(false)
    .addSubcommand((s) => s
      .setName('nuke')
      .setDescription('Xoá kênh hiện tại và tạo lại bản sao giữ nguyên 100% tên & phân quyền')
      .addChannelOption((o) => o
        .setName('channel')
        .setDescription('Kênh cần nuke (bỏ trống = kênh hiện tại)')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice, ChannelType.GuildForum))
      .addStringOption((o) => o.setName('reason').setDescription('Lý do nuke kênh (tuỳ chọn)').setMaxLength(200)))
    .addSubcommand((s) => s
      .setName('welcome-view')
      .setDescription('Xem trước giao diện Auto Welcome, Banner & DM chào mừng'))
    .addSubcommand((s) => s
      .setName('welcome-test')
      .setDescription('Chạy thử gửi Auto Welcome ra kênh & DM thật')
      .addUserOption((o) => o.setName('thanh-vien').setDescription('Thành viên giả lập mới vào (bỏ trống = chính bạn)')))
    .addSubcommand((s) => s
      .setName('booster-test')
      .setDescription('Gửi thử thông báo cảm ơn Boost + kiểm tra gắn role Booster')
      .addUserOption((o) => o.setName('user').setDescription('Thành viên giả lập boost (mặc định: chính bạn)'))
      .addChannelOption((o) => o.setName('channel').setDescription('Kênh gửi thử thiệp cảm ơn (mặc định: kênh hiện tại)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
      .addBooleanOption((o) => o.setName('gan-role').setDescription('Thử gắn role Booster 1564237131109498981? (mặc định: Không)')))
    .addSubcommand((s) => s
      .setName('birthday')
      .setDescription('Quản trị & chạy thử lời chúc sinh nhật (xem thử, chúc ngay, đặt/xoá hộ)')
      .addStringOption((o) => o.setName('hanh-dong').setDescription('Hành động').setRequired(true).addChoices(
        { name: '👀 Xem thử thiệp sinh nhật', value: 'preview' },
        { name: '🎉 Gửi lời chúc ngay vào kênh sinh nhật', value: 'wish' },
        { name: '📅 Đặt ngày sinh giúp thành viên', value: 'set' },
        { name: '🗑️ Xoá ngày sinh của thành viên', value: 'remove' }
      ))
      .addUserOption((o) => o.setName('user').setDescription('Thành viên').setRequired(true))
      .addIntegerOption((o) => o.setName('ngay').setDescription('Ngày sinh (1–31, khi chọn Đặt)').setMinValue(1).setMaxValue(31))
      .addIntegerOption((o) => o.setName('thang').setDescription('Tháng sinh (1–12, khi chọn Đặt)').setMinValue(1).setMaxValue(12))),

  async execute(interaction, client) {
    if (interaction.user.id !== OWNER_ID) {
      const denied = gzwEmbed(client, {
        color: GZW_COLORS.danger,
        section: 'GZW Security • Truy Cập Bị Cấm',
        title: '🚫 BẠN KHÔNG CÓ QUYỀN DÙNG LỆNH /HQMT',
        description: [
          '⛔ Lệnh `/hqmt` bị **cấm tuyệt đối** đối với tài khoản của bạn.',
          `🔒 Chỉ duy nhất Chủ sở hữu tối cao (\`ID: ${OWNER_ID}\`) mới được phép thực thi.`
        ].join('\n'),
        footer: 'GZW Security • Mọi lượt truy cập trái phép đều được ghi nhận'
      });

      sendServerLog(interaction.guild, {
        color: GZW_COLORS.danger,
        section: 'Server Logs • Cảnh Báo /hqmt',
        title: '🚨 Có người cố dùng lệnh /hqmt trái phép',
        fields: [
          { name: 'Người thử', value: `<@${interaction.user.id}> (\`${interaction.user.tag}\` · \`${interaction.user.id}\`)`, inline: true },
          { name: 'Subcommand', value: `\`${interaction.options.getSubcommand()}\``, inline: true },
          { name: 'Kênh', value: `<#${interaction.channelId}>`, inline: true }
        ]
      }).catch(() => {});

      return interaction.reply({ embeds: [denied], flags: MessageFlags.Ephemeral });
    }

    const sub = interaction.options.getSubcommand();

    // ==================== /hqmt nuke ====================
    if (sub === 'nuke') {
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
        return interaction.reply({ content: '❌ Bot cần quyền **Manage Channels (Quản lý kênh)**.', flags: MessageFlags.Ephemeral });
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
        await interaction.reply({
          content: `💥 Đang nuke kênh **#${oldName}** và khởi tạo lại bản sao y nguyên quyền...`,
          flags: MessageFlags.Ephemeral
        }).catch(() => {});
      }

      const cloned = await target.clone({ name: oldName, reason: `GZW /hqmt nuke: ${reason}` });
      await cloned.setPosition(oldPosition).catch(() => {});

      try {
        db.prepare('UPDATE counting_settings SET channelId = ?, updatedAt = ? WHERE guildId = ? AND channelId = ?')
          .run(cloned.id, Date.now(), interaction.guildId, oldId);
      } catch { /* bỏ qua */ }

      await target.delete(`GZW /hqmt nuke bởi ${interaction.user.tag}: ${reason}`).catch(() => {});

      if (cloned.isTextBased?.()) {
        await cloned.send({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.primary,
            section: 'GZW Nuke • Làm Mới Kênh Thành Công',
            title: `💥 Kênh #${oldName} Đã Được Làm Mới!`,
            description: [
              `> 👤 **Thực hiện bởi:** <@${interaction.user.id}>`,
              `> 📁 **Danh mục:** \`${oldParentName}\` · 🔐 **Quyền giữ nguyên:** \`${overwriteCount}\` thiết lập`,
              `> 📝 **Lý do:** ${reason}`
            ].join('\n')
          })]
        }).catch(() => {});
      }

      sendServerLog(interaction.guild, {
        color: GZW_COLORS.warning,
        section: 'Server Logs • Nuke Kênh',
        title: `💥 Đã nuke & tạo lại #${oldName}`,
        fields: [
          { name: 'Người thực hiện', value: `<@${interaction.user.id}>`, inline: true },
          { name: 'Kênh mới', value: `<#${cloned.id}>`, inline: true },
          { name: 'Quyền giữ nguyên', value: `\`${overwriteCount}\` overwrites`, inline: true },
          { name: 'Lý do', value: reason, inline: false }
        ]
      }).catch(() => {});

      if (!isSameChannel) {
        return interaction.editReply({ content: `✅ Đã nuke **#${oldName}** và tạo lại kênh mới tại <#${cloned.id}> (giữ nguyên \`${overwriteCount}\` phân quyền)!` });
      }
      return;
    }

    // ==================== /hqmt welcome-view & welcome-test ====================
    if (sub === 'welcome-view' || sub === 'welcome-test') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const settings = db.prepare('SELECT welcomeChannelId, welcomeMessage, welcomeTitle FROM guild_settings WHERE guildId = ?')
        .get(interaction.guildId) || {};

      if (sub === 'welcome-view') {
        const bannerBuffer = await generateMemberBanner(interaction.member);
        const targetChannelId = settings.welcomeChannelId || DEFAULT_WELCOME_CHANNEL_ID;
        const channelPreview = createWelcomePayload(interaction.member, settings, { disablePing: true, bannerBuffer });
        const dmPreview = createWelcomeDmPayload(interaction.member, { bannerBuffer });

        const infoEmbed = new EmbedBuilder()
          .setColor(0x22c55e)
          .setTitle(`📋 Thông Tin Auto Welcome • ${interaction.guild.name}`)
          .setDescription([
            `• **Kênh chào mừng:** <#${targetChannelId}>`,
            `• **Role được ping:** <@&${DEFAULT_WELCOME_ROLE_ID}>`,
            `• **Kênh luật:** <#${DEFAULT_RULES_CHANNEL_ID}>`,
            `• **Shop Role:** <#${DEFAULT_SHOP_ROLE_CHANNEL_ID}>`,
            '• **Chọn role:** <id:customize>',
            `• **Link DM:** ${SERVER_INVITE_URL}`
          ].join('\n'));

        return interaction.editReply({
          content: `${channelPreview.content}\n*(Xem trước — không ping thật)*`,
          embeds: [infoEmbed, ...channelPreview.embeds, ...dmPreview.embeds],
          files: channelPreview.files,
          allowedMentions: { parse: [] }
        });
      }

      const pickedUser = interaction.options.getUser('thanh-vien');
      const targetMember = pickedUser
        ? await interaction.guild.members.fetch(pickedUser.id).catch(() => null)
        : interaction.member;
      if (!targetMember) return interaction.editReply('❌ Không tìm thấy thành viên này trong server.');

      const res = await dispatchWelcome(targetMember, settings);
      return interaction.editReply([
        `🧪 **Kết quả chạy thử Auto Welcome cho <@${targetMember.id}>:**`,
        res.channelSent
          ? `• Kênh chào mừng (<#${res.channelId}>): ✅ Đã gửi thành công`
          : `• Kênh chào mừng (<#${res.channelId}>): ❌ Thất bại (${res.channelError || 'thiếu quyền'})`,
        res.dmSent
          ? '• Tin nhắn DM: ✅ Đã gửi thành công'
          : '• Tin nhắn DM: ⚠️ Không gửi được (người nhận tắt DM hoặc là bot)'
      ].join('\n'));
    }

    // ==================== /hqmt booster-test ====================
    if (sub === 'booster-test') {
      const targetUser = interaction.options.getUser('user') || interaction.user;
      const targetChannel = interaction.options.getChannel('channel') || interaction.channel;
      const shouldAddRole = interaction.options.getBoolean('gan-role') ?? false;

      let roleNote = 'Không thử gắn role';
      if (shouldAddRole) {
        const ok = await boosterFlow.assignBoosterRole(interaction.guild, targetUser.id);
        roleNote = ok
          ? `✅ Đã gắn role <@&${boosterFlow.BOOSTER_ROLE_ID}> cho <@${targetUser.id}>`
          : `⚠️ Không gắn được role <@&${boosterFlow.BOOSTER_ROLE_ID}> (kiểm tra vị trí role Bot)`;
      }

      const payload = await boosterFlow.buildBoostThanksPayload(interaction.guild, targetUser.id, { isTest: true });
      await targetChannel.send(payload);

      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'GZW Boost • Test Thành Công',
          description: [
            `✅ Đã gửi thử thiệp cảm ơn Boost cho <@${targetUser.id}> tại <#${targetChannel.id}>!`,
            `• **Kênh Ticket Perks:** <#${boosterFlow.BOOSTER_TICKET_CHANNEL_ID}>`,
            `• **Role Booster:** ${roleNote}`
          ].join('\n')
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    // ==================== /hqmt birthday ====================
    if (sub === 'birthday') {
      const action = interaction.options.getString('hanh-dong', true);
      const target = interaction.options.getUser('user', true);
      const gid = interaction.guildId;

      if (action === 'set') {
        const day = interaction.options.getInteger('ngay');
        const month = interaction.options.getInteger('thang');
        if (!day || !month || !birthdays.isValidDayMonth(day, month)) {
          return interaction.reply({ content: '❌ Vui lòng nhập `ngay` (1–31) và `thang` (1–12) hợp lệ.', flags: MessageFlags.Ephemeral });
        }
        birthdays.setBirthday(gid, target.id, day, month);
        return interaction.reply({ content: `✅ Đã đặt sinh nhật cho <@${target.id}> là **${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}**.`, flags: MessageFlags.Ephemeral });
      }
      if (action === 'remove') {
        const ok = birthdays.removeBirthday(gid, target.id);
        return interaction.reply({ content: ok ? `🗑️ Đã xoá ngày sinh của <@${target.id}>.` : `ℹ️ <@${target.id}> chưa có ngày sinh.`, flags: MessageFlags.Ephemeral });
      }
      const embed = birthdays.buildBirthdayEmbed
        ? birthdays.buildBirthdayEmbed(client, target, interaction.guild)
        : gzwEmbed(client, {
            color: GZW_COLORS.primary,
            section: 'GZW Birthday • Chúc Mừng Sinh Nhật',
            title: `🎂 Chúc Mừng Sinh Nhật ${target.username}!`,
            thumbnail: target.displayAvatarURL({ size: 256 }),
            description: `Chúc <@${target.id}> tuổi mới thật nhiều sức khoẻ, niềm vui và thành công cùng **GZW Community**! 🎉✨`
          });
      if (action === 'preview') {
        return interaction.reply({ content: '👀 **Xem trước thiệp sinh nhật:**', embeds: [embed], flags: MessageFlags.Ephemeral });
      }
      const chId = birthdays.BIRTHDAY_CHANNEL_ID || '1539497707834572800';
      const ch = interaction.guild.channels.cache.get(chId) || await interaction.guild.channels.fetch(chId).catch(() => null) || interaction.channel;
      await ch.send({ content: `🎉 <@${target.id}>`, embeds: [embed] });
      return interaction.reply({ content: `✅ Đã gửi lời chúc sinh nhật cho <@${target.id}> vào <#${ch.id}>!`, flags: MessageFlags.Ephemeral });
    }
  }
};
