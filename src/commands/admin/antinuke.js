'use strict';

const {
  SlashCommandBuilder,
  EmbedBuilder,
  ChannelType,
  MessageFlags
} = require('discord.js');
const {
  ANTINUKE_OWNER_ID,
  DEFAULT_ANTINUKE_LOG_CHANNEL_ID,
  DEFAULT_ANTINUKE_EXTRA_LOG_CHANNELS,
  EXEMPT_ROLE_IDS,
  getAntiNukeSettings,
  saveAntiNukeSettings,
  getWhitelist,
  addWhitelist,
  removeWhitelist,
  listAntiNukeLogs,
  getServerBackup,
  createServerBackup,
  restoreMissingFromBackup,
  getLockdownState,
  setEmergencyLockdown,
  getExemptPrivilegedRoles
} = require('../../services/antinuke');

function buildDeniedEmbed(client) {
  const botAvatar = client?.user?.displayAvatarURL?.({ size: 256 }) || undefined;
  return new EmbedBuilder()
    .setColor(0xef4444)
    .setAuthor({ name: 'GZW Anti-Nuke Security • Truy Cập Bị Từ Chối', iconURL: botAvatar })
    .setTitle('🔒 Không Có Quyền Điều Khiển Anti-Nuke')
    .setDescription(
      '> Hệ thống phòng chống Nuke chỉ được điều khiển bởi **Chủ sở hữu tối cao**.\n' +
      `> 👤 **Chủ sở hữu:** <@${ANTINUKE_OWNER_ID}>`
    )
    .setFooter({ text: 'GZW Anti-Nuke • Bảo vệ máy chủ 24/7', iconURL: botAvatar })
    .setTimestamp();
}

module.exports = {
  group: 'Quản trị',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('antinuke')
    .setDescription('Hệ thống Anti-Nuke cao cấp (Tự bật • Chỉ chủ sở hữu 1015763488938938388 điều khiển)')
    .setDMPermission(false)
    .addSubcommand((sub) => sub
      .setName('status')
      .setDescription('Xem trạng thái bảo vệ, ngưỡng chặn, whitelist & các role xếp trên bot'))
    .addSubcommand((sub) => sub
      .setName('toggle')
      .setDescription('Bật hoặc tắt hệ thống Anti-Nuke')
      .addBooleanOption((o) => o
        .setName('kich-hoat')
        .setDescription('true = Bật bảo vệ, false = Tắt')
        .setRequired(true)))
    .addSubcommand((sub) => sub
      .setName('mode')
      .setDescription('Chọn chế độ xử lý khi phát hiện tấn công')
      .addStringOption((o) => o
        .setName('che-do')
        .setDescription('enforce = Tự động chặn thật | report = Chỉ cảnh báo')
        .setRequired(true)
        .addChoices(
          { name: 'ENFORCE — Tự động Kick/Ban Bot & Gỡ Role', value: 'enforce' },
          { name: 'REPORT — Chỉ giám sát & gửi cảnh báo', value: 'report' }
        )))
    .addSubcommand((sub) => sub
      .setName('log-channel')
      .setDescription('Đặt kênh nhận cảnh báo Anti-Nuke & thông báo thêm Bot')
      .addChannelOption((o) => o
        .setName('kenh')
        .setDescription('Kênh văn bản nhận log bảo mật')
        .addChannelTypes(ChannelType.GuildText)
        .setRequired(true)))
    .addSubcommand((sub) => sub
      .setName('thresholds')
      .setDescription('Tuỳ chỉnh ngưỡng phát hiện tài khoản mới & tốc độ huỷ diệt (mass-action)')
      .addIntegerOption((o) => o.setName('ngay-tai-khoan').setDescription('Tuổi tài khoản Discord tối thiểu (ngày, mặc định 7)').setMinValue(1).setMaxValue(365))
      .addIntegerOption((o) => o.setName('gio-vao-server').setDescription('Thời gian ở server tối thiểu (giờ, mặc định 24)').setMinValue(1).setMaxValue(720))
      .addIntegerOption((o) => o.setName('xoa-kenh').setDescription('Số lần xoá kênh tối đa / cửa sổ (mặc định 5)').setMinValue(1).setMaxValue(50))
      .addIntegerOption((o) => o.setName('tao-kenh').setDescription('Số lần tạo kênh tối đa / cửa sổ (mặc định 5)').setMinValue(1).setMaxValue(50))
      .addIntegerOption((o) => o.setName('xoa-role').setDescription('Số lần xoá role tối đa / cửa sổ (mặc định 3)').setMinValue(1).setMaxValue(50))
      .addIntegerOption((o) => o.setName('tao-role').setDescription('Số lần tạo role tối đa / cửa sổ (mặc định 3)').setMinValue(1).setMaxValue(50))
      .addIntegerOption((o) => o.setName('ban').setDescription('Số lần ban tối đa / cửa sổ (mặc định 5)').setMinValue(1).setMaxValue(50))
      .addIntegerOption((o) => o.setName('kick').setDescription('Số lần kick tối đa / cửa sổ (mặc định 5)').setMinValue(1).setMaxValue(50))
      .addIntegerOption((o) => o.setName('tao-webhook').setDescription('Số lần tạo webhook tối đa / cửa sổ (mặc định 3)').setMinValue(1).setMaxValue(50))
      .addIntegerOption((o) => o.setName('cua-so-giay').setDescription('Độ dài cửa sổ đo tốc độ (giây, mặc định 60)').setMinValue(10).setMaxValue(300)))
    .addSubcommand((sub) => sub
      .setName('whitelist')
      .setDescription('Quản lý danh sách miễn trừ Anti-Nuke')
      .addStringOption((o) => o
        .setName('hanh-dong')
        .setDescription('Thêm, xoá hoặc xem danh sách')
        .setRequired(true)
        .addChoices(
          { name: 'Xem danh sách Whitelist', value: 'list' },
          { name: 'Thêm vào Whitelist', value: 'add' },
          { name: 'Xoá khỏi Whitelist', value: 'remove' }
        ))
      .addUserOption((o) => o.setName('nguoi-dung').setDescription('Thành viên hoặc Bot cần thêm/xoá'))
      .addStringOption((o) => o.setName('ghi-chu').setDescription('Ghi chú lý do miễn trừ').setMaxLength(100)))
    .addSubcommand((sub) => sub
      .setName('logs')
      .setDescription('Xem lịch sử các sự cố Anti-Nuke đã ghi nhận gần đây')
      .addIntegerOption((o) => o.setName('so-luong').setDescription('Số bản ghi muốn xem (mặc định 10)').setMinValue(1).setMaxValue(20)))
    .addSubcommand((sub) => sub
      .setName('backup')
      .setDescription('Sao lưu ngay cấu trúc Roles & Channels của server vào database'))
    .addSubcommand((sub) => sub
      .setName('restore')
      .setDescription('Khôi phục các Roles & Channels bị xoá từ bản sao lưu gần nhất'))
    .addSubcommand((sub) => sub
      .setName('emergency')
      .setDescription('Bật/Tắt chế độ Khoá Khẩn Cấp toàn server (Emergency Lockdown)')
      .addBooleanOption((o) => o
        .setName('kich-hoat')
        .setDescription('true = Khoá khẩn cấp | false = Mở khoá khôi phục quyền')
        .setRequired(true))),

  async execute(interaction) {
    if (interaction.user.id !== ANTINUKE_OWNER_ID) {
      return interaction.reply({
        embeds: [buildDeniedEmbed(interaction.client)],
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] }
      });
    }

    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guildId;
    const botAvatar = interaction.client?.user?.displayAvatarURL?.({ size: 256 }) || undefined;

    if (sub === 'status') {
      const s = getAntiNukeSettings(guildId);
      const wl = getWhitelist(guildId);
      const exemptRoles = getExemptPrivilegedRoles(interaction.guild);
      const logChId = s.logChannelId || DEFAULT_ANTINUKE_LOG_CHANNEL_ID;
      const extraLogs = DEFAULT_ANTINUKE_EXTRA_LOG_CHANNELS.map((id) => `<#${id}>`).join(' · ');
      const backupRow = getServerBackup(guildId);
      const lockdown = getLockdownState(guildId);

      const embed = new EmbedBuilder()
        .setColor(lockdown.locked ? 0xef4444 : s.enabled ? (s.mode === 'enforce' ? 0x10b981 : 0xf59e0b) : 0xef4444)
        .setAuthor({ name: `GZW Anti-Nuke Security • ${interaction.guild.name}`, iconURL: botAvatar })
        .setThumbnail(botAvatar || null)
        .setTitle('🛡️ Bảng Điều Khiển Chống Nuke (10-Module Engine)')
        .setDescription(
          '> Giám sát Audit Log & Join Raid thời gian thực · Tích hợp Backup & Khoá khẩn cấp.'
        )
        .addFields(
          { name: '⚡ Trạng thái', value: s.enabled ? '`🟢 ĐANG BẬT (Tự động)`' : '`🔴 ĐANG TẮT`', inline: true },
          { name: '🛡️ Chế độ', value: s.mode === 'enforce' ? '`ENFORCE (Chặn thật)`' : '`REPORT (Chỉ báo cáo)`', inline: true },
          { name: '🚨 Lockdown', value: lockdown.locked ? '`🔴 ĐANG KHOÁ KHẨN CẤP`' : '`🟢 Bình thường`', inline: true },
          { name: '📢 Kênh Log chính', value: `<#${logChId}>`, inline: true },
          { name: '💾 Sao lưu cấu trúc', value: backupRow ? `<t:${Math.floor(backupRow.createdAt / 1000)}:R>` : '`Chưa sao lưu`', inline: true },
          { name: '📜 Kênh Logs bổ sung', value: extraLogs, inline: false },
          {
            name: '🧩 10 Module Bảo Vệ Đang Hoạt Động',
            value: '> `Anti-Nuke` · `Anti-Raid` · `Anti-Bot` · `Anti-Role` · `Anti-Channel`\n> `Anti-Webhook` · `Anti-Permission` · `Backup` · `Emergency` · `Security Logs`',
            inline: false
          },
          {
            name: '🆕 Ngưỡng tài khoản mới',
            value: `> • Tuổi tài khoản Discord: **< ${s.newAccountDays} ngày**\n> • Thời gian ở server: **< ${s.newMemberHours} giờ**`,
            inline: false
          },
          {
            name: `⏱️ Giới hạn Mass-Action (trong ${s.windowSeconds}s)`,
            value: [
              `> 🗑️ Xoá kênh: \`${s.channelDeleteLimit}\` · ➕ Tạo kênh: \`${s.channelCreateLimit}\``,
              `> 🎭 Xoá role: \`${s.roleDeleteLimit}\` · ✨ Tạo role: \`${s.roleCreateLimit}\``,
              `> 🔨 Ban: \`${s.banLimit}\` · 👢 Kick: \`${s.kickLimit}\` · 🔗 Webhook: \`${s.webhookCreateLimit}\``
            ].join('\n'),
            inline: false
          },
          {
            name: `📋 Whitelist (${wl.length})`,
            value: wl.length ? wl.slice(0, 8).map((w) => `<@${w.userId}>`).join(', ') : '`Chưa có thành viên nào`',
            inline: true
          },
          {
            name: `🛡️ Role miễn trừ Anti-Nuke (${EXEMPT_ROLE_IDS.length})`,
            value: EXEMPT_ROLE_IDS.map((id) => `<@&${id}>`).join(' · '),
            inline: false
          },
          {
            name: `⚠️ Role quyền cao xếp trên Bot (${exemptRoles.length})`,
            value: exemptRoles.length
              ? exemptRoles.slice(0, 6).map((r) => `<@&${r.id}>`).join(', ')
              : '`Không có (Bot bảo vệ toàn diện)`',
            inline: true
          }
        )
        .setFooter({ text: 'GZW Anti-Nuke • Chỉ ID chủ sở hữu tối cao được quyền điều khiển', iconURL: botAvatar })
        .setTimestamp();

      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    if (sub === 'toggle') {
      const enabled = interaction.options.getBoolean('kich-hoat', true);
      saveAntiNukeSettings(guildId, { enabled: enabled ? 1 : 0 });
      return interaction.reply({
        content: enabled
          ? '🟢 Đã **BẬT** hệ thống chống Nuke **GZW Anti-Nuke**!'
          : '🔴 Đã **TẮT** hệ thống chống Nuke **GZW Anti-Nuke**.',
        flags: MessageFlags.Ephemeral
      });
    }

    if (sub === 'mode') {
      const mode = interaction.options.getString('che-do', true);
      saveAntiNukeSettings(guildId, { mode });
      return interaction.reply({
        content: mode === 'enforce'
          ? '🛡️ Đã chuyển sang chế độ **`ENFORCE`** — Tự động Kick/Ban Bot và gỡ Role ngay khi phát hiện tấn công!'
          : '🔶 Đã chuyển sang chế độ **`REPORT`** — Chỉ giám sát và gửi cảnh báo, chưa tự động xử phạt.',
        flags: MessageFlags.Ephemeral
      });
    }

    if (sub === 'log-channel') {
      const ch = interaction.options.getChannel('kenh', true);
      saveAntiNukeSettings(guildId, { logChannelId: ch.id });
      return interaction.reply({
        content: `✅ Đã đặt kênh nhận cảnh báo **Anti-Nuke** tại <#${ch.id}>.`,
        flags: MessageFlags.Ephemeral
      });
    }

    if (sub === 'thresholds') {
      const patch = {};
      const map = {
        'ngay-tai-khoan': 'newAccountDays',
        'gio-vao-server': 'newMemberHours',
        'xoa-kenh': 'channelDeleteLimit',
        'tao-kenh': 'channelCreateLimit',
        'xoa-role': 'roleDeleteLimit',
        'tao-role': 'roleCreateLimit',
        ban: 'banLimit',
        kick: 'kickLimit',
        'tao-webhook': 'webhookCreateLimit',
        'cua-so-giay': 'windowSeconds'
      };
      for (const [opt, key] of Object.entries(map)) {
        const val = interaction.options.getInteger(opt);
        if (val !== null) patch[key] = val;
      }
      if (!Object.keys(patch).length) {
        return interaction.reply({ content: '⚠️ Bạn chưa chọn thông số nào để cập nhật.', flags: MessageFlags.Ephemeral });
      }
      const next = saveAntiNukeSettings(guildId, patch);
      return interaction.reply({
        content: `✅ Đã cập nhật ngưỡng Anti-Nuke (Cửa sổ: \`${next.windowSeconds}s\`, TK mới: \`<${next.newAccountDays}d / <${next.newMemberHours}h\`). Dùng \`/antinuke status\` để xem chi tiết.`,
        flags: MessageFlags.Ephemeral
      });
    }

    if (sub === 'whitelist') {
      const action = interaction.options.getString('hanh-dong', true);
      if (action === 'list') {
        const list = getWhitelist(guildId);
        const embed = new EmbedBuilder()
          .setColor(0x3b82f6)
          .setTitle(`📋 Danh Sách Miễn Trừ Anti-Nuke (${list.length})`)
          .setDescription(
            list.length
              ? list.map((w, idx) => `${idx + 1}. <@${w.userId}> (\`${w.userId}\`)${w.note ? ` — *${w.note}*` : ''}`).join('\n')
              : 'Danh sách Whitelist đang trống.'
          );
        return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
      }

      const target = interaction.options.getUser('nguoi-dung');
      if (!target) {
        return interaction.reply({ content: '❌ Vui lòng chọn `nguoi-dung` cần thêm hoặc xoá khỏi Whitelist.', flags: MessageFlags.Ephemeral });
      }
      if (action === 'add') {
        const note = interaction.options.getString('ghi-chu');
        addWhitelist(guildId, target.id, interaction.user.id, note);
        return interaction.reply({
          content: `✅ Đã thêm <@${target.id}> vào **Whitelist Anti-Nuke**${note ? ` (${note})` : ''}.`,
          flags: MessageFlags.Ephemeral,
          allowedMentions: { parse: [] }
        });
      }
      const removed = removeWhitelist(guildId, target.id);
      return interaction.reply({
        content: removed
          ? `✅ Đã xoá <@${target.id}> khỏi **Whitelist Anti-Nuke**.`
          : `⚠️ <@${target.id}> không có trong Whitelist.`,
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] }
      });
    }

    if (sub === 'logs') {
      const limit = interaction.options.getInteger('so-luong') ?? 10;
      const rows = listAntiNukeLogs(guildId, limit);
      if (!rows.length) {
        return interaction.reply({ content: '✅ Chưa ghi nhận sự cố Anti-Nuke nào.', flags: MessageFlags.Ephemeral });
      }
      const embed = new EmbedBuilder()
        .setColor(0xef4444)
        .setTitle(`📜 Nhật Ký Anti-Nuke (${rows.length} gần nhất)`)
        .setDescription(
          rows.map((r) =>
            `• <t:${Math.floor(r.createdAt / 1000)}:R> **[\`${r.rule}\`]** (${r.mode})\n  ${r.summary}\n  ↳ ${r.actionsText}`
          ).join('\n\n').slice(0, 4000)
        );
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    }

    if (sub === 'backup') {
      const snap = createServerBackup(interaction.guild, interaction.user.id);
      return interaction.reply({
        content: `💾 Đã sao lưu cấu trúc **${interaction.guild.name}**: **${snap.roles.length}** roles & **${snap.channels.length}** channels.`,
        flags: MessageFlags.Ephemeral
      });
    }

    if (sub === 'restore') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const res = await restoreMissingFromBackup(interaction.guild);
      if (res.error === 'NO_BACKUP') {
        return interaction.editReply('❌ Server chưa có bản sao lưu nào. Hãy chạy `/antinuke backup` trước!');
      }
      if (res.error) {
        return interaction.editReply('❌ Dữ liệu sao lưu không hợp lệ.');
      }
      return interaction.editReply(
        `♻️ Đã khôi phục từ bản sao lưu (<t:${Math.floor(res.capturedAt / 1000)}:R>): **+${res.rolesRestored}** roles, **+${res.channelsRestored}** channels.`
      );
    }

    if (sub === 'emergency') {
      const lock = interaction.options.getBoolean('kich-hoat', true);
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      try {
        await setEmergencyLockdown(interaction.guild, lock, interaction.user.id);
        return interaction.editReply(
          lock
            ? '🚨 Đã **KÍCH HOẠT KHOÁ KHẨN CẤP (Emergency Lockdown)** — Đã tạm khoá quyền nhắn tin/kết nối của `@everyone` trên toàn server!'
            : '🟢 Đã **TẮT KHOÁ KHẨN CẤP** — Đã khôi phục lại quyền `@everyone` về trạng thái trước đó.'
        );
      } catch (err) {
        return interaction.editReply(`❌ Không thể đổi trạng thái khoá khẩn cấp (kiểm tra quyền Manage Roles của bot): ${err.message}`);
      }
    }
  }
};
