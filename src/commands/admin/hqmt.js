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
const joinGuard = require('../../services/joinGuard');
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
      .addIntegerOption((o) => o.setName('thang').setDescription('Tháng sinh (1–12, khi chọn Đặt)').setMinValue(1).setMaxValue(12)))
    .addSubcommand((s) => s
      .setName('autokick-exempt')
      .setDescription('Quản lý danh sách ngoại lệ Auto-Kick <7 ngày của Anti-Nuke (CHỈ áp dụng NGƯỜI, KHÔNG áp dụng BOT)')
      .addStringOption((o) => o.setName('hanh-dong').setDescription('Thao tác').setRequired(true).addChoices(
        { name: '➕ Thêm người ngoại lệ Auto-Kick', value: 'add' },
        { name: '🗑️ Gỡ người khỏi danh sách ngoại lệ', value: 'remove' },
        { name: '📋 Xem danh sách ngoại lệ hiện tại', value: 'list' }
      ))
      .addStringOption((o) => o.setName('user-id').setDescription('ID tài khoản người dùng (dùng khi họ chưa vào server)').setMaxLength(25))
      .addUserOption((o) => o.setName('user').setDescription('Hoặc chọn trực tiếp thành viên'))
      .addStringOption((o) => o.setName('ly-do').setDescription('Ghi chú / lý do ngoại lệ (tuỳ chọn)').setMaxLength(200)))
    .addSubcommand((s) => s
      .setName('servers')
      .setDescription('🌐 Quản lý Bot Công Khai: xem toàn bộ server, lấy link mời, đồng bộ Global & rời server')
      .addStringOption((o) => o.setName('roi-server').setDescription('Nhập Guild ID của server muốn bot rời khỏi (không cho rời Home Guild)').setMaxLength(25))
      .addBooleanOption((o) => o.setName('dong-bo-global').setDescription('Ép đồng bộ lại toàn bộ lệnh công khai Global + lệnh riêng tư ngay?')))
    .addSubcommand((s) => s
      .setName('voice247')
      .setDescription('🎙️ Treo Voice 24/7 siêu bền bỉ không ngắt kết nối & giữ nguyên tổng thời gian treo')
      .addStringOption((o) => o.setName('hanh-dong').setDescription('Chọn thao tác (Bật / Tắt / Xem trạng thái)').setRequired(true).addChoices(
        { name: '🟢 Bật Treo Voice 24/7 tại kênh', value: 'on' },
        { name: '🔴 Tắt Treo Voice 24/7', value: 'off' },
        { name: '📊 Xem trạng thái & tổng thời gian treo', value: 'status' }
      ))
      .addChannelOption((o) => o.setName('kenh').setDescription('Kênh thoại muốn neo 24/7 (bỏ trống = kênh bạn đang ngồi)')
        .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice)))
    .addSubcommand((s) => s
      .setName('clones')
      .setDescription('🧬 Quản lý hệ thống Phân Thân nghe nhạc đa phòng & lấy link mời')),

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

    // ==================== /hqmt autokick-exempt ====================
    if (sub === 'autokick-exempt') {
      const action = interaction.options.getString('hanh-dong', true);
      const gid = interaction.guildId;

      if (action === 'list') {
        const rows = joinGuard.listAutoKickExempt(gid);
        const lines = rows.length
          ? rows.map((r, i) => `**${i + 1}.** <@${r.userId}> (\`${r.userId}\`)${r.note ? ` — *${r.note}*` : ''} · <t:${Math.floor(r.createdAt / 1000)}:R>`)
          : ['*Chưa có tài khoản nào trong danh sách ngoại lệ Auto-Kick.*'];
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.primary,
            section: 'GZW Anti-Nuke • Ngoại Lệ Auto-Kick (Chỉ Người)',
            title: `🛡️ Danh Sách Ngoại Lệ Auto-Kick < 7 Ngày (${rows.length})`,
            description: [
              '> ⚠️ *Quy tắc bảo mật: Ngoại lệ này **CHỈ áp dụng cho tài khoản NGƯỜI THẬT**, tuyệt đối **KHÔNG áp dụng cho BOT**.*',
              '',
              ...lines
            ].join('\n')
          })],
          allowedMentions: { parse: [] },
          flags: MessageFlags.Ephemeral
        });
      }

      const pickedUser = interaction.options.getUser('user');
      const rawId = (interaction.options.getString('user-id') || '').replace(/[<@!>\s]/g, '');
      const targetId = pickedUser?.id || (/^\d{17,22}$/.test(rawId) ? rawId : null);
      if (!targetId) {
        return interaction.reply({ content: '⚠️ Vui lòng chọn `user` hoặc nhập đúng `user-id` (17–22 chữ số).', flags: MessageFlags.Ephemeral });
      }

      if (action === 'remove') {
        const ok = joinGuard.removeAutoKickExempt(gid, targetId);
        return interaction.reply({
          content: ok ? `🗑️ Đã gỡ <@${targetId}> (\`${targetId}\`) khỏi danh sách ngoại lệ Auto-Kick.` : `ℹ️ ID \`${targetId}\` không có trong danh sách ngoại lệ.`,
          allowedMentions: { parse: [] },
          flags: MessageFlags.Ephemeral
        });
      }

      // action === 'add' -> kiểm tra nghiêm ngặt KHÔNG cho phép thêm BOT!
      const fetchedUser = pickedUser || await client.users.fetch(targetId).catch(() => null);
      if (fetchedUser?.bot) {
        return interaction.reply({
          content: `🚫 Không thể thêm **${fetchedUser.tag}** (\`${targetId}\`) vào ngoại lệ Auto-Kick vì đây là **BOT**! Ngoại lệ này chỉ áp dụng cho tài khoản **người thật**.`,
          flags: MessageFlags.Ephemeral
        });
      }

      const note = interaction.options.getString('ly-do') || '';
      joinGuard.addAutoKickExempt(gid, targetId, interaction.user.id, note);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'GZW Anti-Nuke • Ngoại Lệ Auto-Kick',
          title: '✅ Đã Thêm Ngoại Lệ Auto-Kick (< 7 Ngày)',
          description: [
            `• **Tài khoản người dùng:** <@${targetId}> (\`${targetId}\`)`,
            note ? `• **Ghi chú:** *${note}*` : null,
            '• 🛡️ *Tài khoản này sẽ không bị Auto-Kick dù tuổi tài khoản dưới 7 ngày (chỉ áp dụng cho người thật, không áp dụng cho bot).*'
          ].filter(Boolean).join('\n')
        })],
        allowedMentions: { parse: [] },
        flags: MessageFlags.Ephemeral
      });
    }

    // ==================== /hqmt servers (Quản lý Bot Công Khai) ====================
    if (sub === 'servers') {
      const { HOME_GUILD_ID, buildBotInviteUrl } = require('../../services/publicGuild');
      const leaveId = (interaction.options.getString('roi-server') || '').trim();
      const forceSync = Boolean(interaction.options.getBoolean('dong-bo-global'));

      if (leaveId) {
        if (leaveId === HOME_GUILD_ID) {
          return interaction.reply({ content: '🛡️ Không thể cho bot rời khỏi Home Guild (Server Chính)!', flags: MessageFlags.Ephemeral });
        }
        const targetGuild = client.guilds.cache.get(leaveId);
        if (!targetGuild) {
          return interaction.reply({ content: `❌ Bot hiện không ở trong server có ID \`${leaveId}\`.`, flags: MessageFlags.Ephemeral });
        }
        const gName = targetGuild.name;
        await targetGuild.leave();
        return interaction.reply({
          content: `📤 Bot đã rời khỏi server **${gName}** (\`${leaveId}\`) thành công! Còn lại **${client.guilds.cache.size} servers**.`,
          flags: MessageFlags.Ephemeral
        });
      }

      if (forceSync) {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const syncRes = await require('../../services/commandSync').syncCommands(client, { force: true });
        return interaction.editReply({
          content: `✅ Đã ép đồng bộ lại hệ thống Bot Công Khai (**${syncRes.count || client.commands.size} lệnh**: lệnh công khai Global cho mọi server + lệnh riêng tư \`/hqmt\` cho server chủ)!`
        });
      }

      const guilds = [...client.guilds.cache.values()].sort((a, b) => (b.memberCount || 0) - (a.memberCount || 0));
      const totalMembers = guilds.reduce((s, g) => s + (g.memberCount || 0), 0);
      const inviteUrl = buildBotInviteUrl(client);
      const lines = guilds.slice(0, 20).map((g, i) => {
        const homeBadge = g.id === HOME_GUILD_ID ? ' 🏠 **[HOME]**' : '';
        return `**#${i + 1}** **${g.name}**${homeBadge}\n> 🆔 \`${g.id}\` • 👥 \`${(g.memberCount || 0).toLocaleString('vi-VN')}\` mem • 👑 <@${g.ownerId}>`;
      });

      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: 'GZW Owner • Hệ Thống Bot Công Khai',
          title: `🌐 Mạng Lưới GZW Bot (${guilds.length} Servers • ${totalMembers.toLocaleString('vi-VN')} Thành Viên)`,
          description: [
            `🔗 **Link mời GZW Bot vào server mới:**\n${inviteUrl}`,
            '',
            ...lines,
            guilds.length > 20 ? `\n*...và ${guilds.length - 20} server khác.*` : ''
          ].filter(Boolean).join('\n'),
          footer: 'Dùng /hqmt servers roi-server:<ID> để rời server | HQMT • GZW Team'
        })],
        allowedMentions: { parse: [] },
        flags: MessageFlags.Ephemeral
      });
    }

    // ==================== /hqmt voice247 (Treo Voice 24/7 siêu bền bỉ) ====================
    if (sub === 'voice247') {
      const voice247 = require('../../services/voice247');
      const musicClones = require('../../services/musicClones');
      const action = interaction.options.getString('hanh-dong', true);
      const gid = interaction.guildId;

      if (action === 'off') {
        const prev = voice247.getAnchorStatusSummary(client, gid);
        voice247.disableAnchor(gid, { leaveVoice: true });
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.warning,
            section: 'GZW Voice 24/7 • Đã Tắt Neo Phòng',
            title: '🔴 Đã Tắt Chế Độ Treo Voice 24/7',
            description: prev
              ? `• Bot đã rời khỏi phòng <#${prev.channelId}>.\n• ⏱️ Tổng thời gian treo tích luỹ đã được lưu an toàn: **\`${prev.totalStayText}\`** (tự nối tiếp nếu bật lại).`
              : 'ℹ️ Máy chủ hiện không bật chế độ Treo Voice 24/7.'
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      if (action === 'status') {
        const info = voice247.getAnchorStatusSummary(client, gid);
        const clones = musicClones.getCloneStatuses(gid);
        const readyClones = clones.filter((c) => c.ready && c.inGuild).length;
        if (!info) {
          return interaction.reply({
            embeds: [gzwEmbed(client, {
              color: GZW_COLORS.info,
              section: 'GZW Voice 24/7 • Trạng Thái',
              title: '⚪ Chưa Bật Treo Voice 24/7',
              description: 'Dùng `/hqmt voice247 hanh-dong:Bật` (hoặc `/music summon treo-247:True`) để neo Bot Chính ở 1 kênh thoại cố định vĩnh viễn.'
            })],
            flags: MessageFlags.Ephemeral
          });
        }
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: info.connected ? GZW_COLORS.success : GZW_COLORS.warning,
            section: 'GZW Voice 24/7 • Siêu Bền Bỉ',
            title: `${info.connected ? '🟢 Đang Treo Voice 24/7' : '🟡 Đang Tự Nối Lại...'}`,
            fields: [
              { name: '🎙️ Kênh thoại neo', value: `<#${info.channelId}>`, inline: true },
              { name: '⏱️ Tổng thời gian treo', value: `\`${info.totalStayText}\``, inline: true },
              { name: '📅 Bắt đầu treo từ', value: `<t:${Math.floor(info.startedAt / 1000)}:R>`, inline: true },
              { name: '🔄 Số lần tự cứu kết nối', value: `\`${info.reconnectCount}\` lần`, inline: true },
              { name: '🧬 Phân Thân Music sẵn sàng', value: `\`${readyClones}/${clones.length}\` con`, inline: true }
            ],
            footer: 'Opus Keepalive 45s + Watchdog 25s + Lưu SQLite bất tử • HQMT • GZW Team'
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      // action === 'on'
      const targetVc = interaction.options.getChannel('kenh') || interaction.member?.voice?.channel;
      if (!targetVc || !targetVc.isVoiceBased?.()) {
        return interaction.reply({
          content: '❌ Vui lòng chọn một **Kênh Thoại (Voice Channel)** ở tham số `kenh` hoặc vào sẵn một phòng thoại rồi gọi lệnh!',
          flags: MessageFlags.Ephemeral
        });
      }

      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const res = await voice247.enableAnchor(client, gid, targetVc.id, interaction.user.id);
      if (!res.ok) {
        return interaction.editReply(`❌ Không thể bật Treo Voice 24/7: ${res.error}`);
      }
      const info = voice247.getAnchorStatusSummary(client, gid);
      return interaction.editReply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'GZW Voice 24/7 • Kích Hoạt Thành Công',
          title: `🟢 Đã Neo Bot Chính 24/7 Tại #${res.channelName}`,
          description: [
            `• 🎙️ **Kênh neo cố định:** <#${targetVc.id}>`,
            `• 🛡️ **Chống ngắt kết nối:** Gửi nhịp Opus im lặng 45s/lần + Watchdog tự nối lại mỗi 25s nếu rớt mạng / restart / bị kéo phòng.`,
            `• 💾 **Giữ nguyên thời gian treo:** Lưu vĩnh viễn trong SQLite (hiện tích luỹ: **\`${info?.totalStayText || '0 giây'}\`**).`,
            `• 🧬 **Phân Thân Music:** Khi người dùng ở phòng khác gọi \`/music play\`, Bot Chính vẫn ở nguyên <#${targetVc.id}> còn Phân Thân sẽ tự bay vào phòng đó phát nhạc! (Xem \`/hqmt clones\`)`
          ].join('\n'),
          footer: 'HQMT • GZW Team'
        })]
      });
    }

    // ==================== /hqmt clones (Hệ thống Phân Thân Nghe Nhạc Đa Phòng) ====================
    if (sub === 'clones') {
      const musicClones = require('../../services/musicClones');
      const list = musicClones.getCloneStatuses(interaction.guildId);
      const lines = list.length
        ? list.map((c) => {
            const stIcon = c.ready ? (c.lavalinkReady ? '🟢 Online + Lavalink' : '🟡 Online (đang nối Lavalink)') : '🔴 Đang khởi động';
            const room = c.busy ? `🎶 Đang phát tại <#${c.voiceChannelId}>: *${String(c.currentTitle || '').slice(0, 50)}*` : '⚪ Đang rảnh (chờ lệnh `/music play`)';
            const guildBadge = c.inGuild ? '✅ Đã ở trong server này' : (c.inviteUrl ? `⚠️ Chưa vào server -> **[Bấm mời ngay](${c.inviteUrl})**` : '⏳ Chưa lấy được link mời');
            return `**🧬 Phân Thân #${c.index} — \`${c.tag}\`**\n> ${stIcon} • ${guildBadge}\n> ${room}`;
          })
        : ['*Chưa có Phân Thân nào được cấu hình trong `.env`.*'];

      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: 'GZW Owner • Hệ Thống Phân Thân Nghe Nhạc',
          title: `🧬 Danh Sách Phân Thân GZW Music (${list.length} con)`,
          description: [
            ...lines,
            '',
            '📌 **Hướng dẫn tạo thêm Phân Thân (chạy chung 1 VPS, KHÔNG tốn thêm VPS):**',
            '1. Vào [Discord Developer Portal](https://discord.com/developers/applications) → tạo thêm 1 (hoặc nhiều) Bot phụ (vd: `GZW Music #1`, `GZW Music #2`) rồi copy Token.',
            '2. Mở file `.env` trên VPS và thêm 1 dòng duy nhất:',
            '```env\nMUSIC_CLONE_TOKENS=TOKEN_PHAN_THAN_1,TOKEN_PHAN_THAN_2\n```',
            '3. Khởi động lại bot → gõ lại `/hqmt clones` để bấm **link mời** Phân Thân vào server!',
            '✨ *Khi Bot Chính đang Treo Voice 24/7 ở phòng A, thành viên ở phòng B/C gõ `/music play` sẽ tự động gọi Phân Thân #1/#2 bay vào phát nhạc song song!*'
          ].join('\n'),
          footer: 'Tối đa 10 Phân Thân trong cùng 1 tiến trình • HQMT • GZW Team'
        })],
        allowedMentions: { parse: [] },
        flags: MessageFlags.Ephemeral
      });
    }
  }
};
