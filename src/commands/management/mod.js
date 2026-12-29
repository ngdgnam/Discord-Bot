const { SlashCommandBuilder, EmbedBuilder, ChannelType, MessageFlags } = require('discord.js');
const db = require('../../database/db');
const mgdb = require('../../database/management');
const { audit } = require('../../database/safety');
const perm = require('../../services/perm');
const { logToStaff, confirmAction, dmUser } = require('../../services/modTools');
const mg = require('../../config/management');
const jail = require('../../services/jail');
const ak = require('../../services/arcaneKoya');
const partyExtras = require('../../services/gzwPartyExtras');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

const COLORS = { warn: 0xfee75c, timeout: 0xe8a24d, kick: 0xed7b45, ban: 0xed4245, unban: 0x57f287 };
const ICON = { warn: '⚠️', timeout: '🔇', kick: '👢', ban: '🔨', unban: '✅' };

function caseEmbed(c, user) {
  return new EmbedBuilder().setColor(COLORS[c.type] ?? 0x8b5cf6)
    .setTitle(`${ICON[c.type] ?? '📌'} Case #${c.id} — ${c.type}${c.revoked ? ' (đã thu hồi)' : ''}`)
    .addFields(
      { name: 'Thành viên', value: `<@${c.userId}> (${c.userId})`, inline: true },
      { name: 'Nhân sự', value: `<@${c.modId}>`, inline: true },
      { name: 'Thời gian', value: `<t:${Math.floor(c.createdAt / 1000)}:f>`, inline: true },
      { name: 'Lý do', value: c.reason || '—' }
    ).setFooter({ text: 'Có kháng nghị? Dùng /appeal gửi case này.' });
}

module.exports = {
  group: 'GZW Management',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('mod')
    .setDescription('Kiểm duyệt có ghi case (cần vai trò nhân sự phù hợp)')
    .setDMPermission(false)
    .addSubcommand((s) => s.setName('warn').setDescription('Cảnh cáo thành viên')
      .addUserOption((o) => o.setName('user').setDescription('Thành viên').setRequired(true))
      .addStringOption((o) => o.setName('ly-do').setDescription('Lý do (bắt buộc)').setRequired(true).setMaxLength(300)))
    .addSubcommand((s) => s.setName('timeout').setDescription('Timeout thành viên')
      .addUserOption((o) => o.setName('user').setDescription('Thành viên').setRequired(true))
      .addIntegerOption((o) => o.setName('phut').setDescription('Số phút').setRequired(true).setMinValue(1).setMaxValue(mg.modLimits.maxTimeoutMinutes))
      .addStringOption((o) => o.setName('ly-do').setDescription('Lý do (bắt buộc)').setRequired(true).setMaxLength(300)))
    .addSubcommand((s) => s.setName('kick').setDescription('Kick thành viên (có xác nhận)')
      .addUserOption((o) => o.setName('user').setDescription('Thành viên').setRequired(true))
      .addStringOption((o) => o.setName('ly-do').setDescription('Lý do (bắt buộc)').setRequired(true).setMaxLength(300)))
    .addSubcommand((s) => s.setName('ban').setDescription('Ban thành viên (có xác nhận)')
      .addUserOption((o) => o.setName('user').setDescription('Thành viên').setRequired(true))
      .addStringOption((o) => o.setName('ly-do').setDescription('Lý do (bắt buộc)').setRequired(true).setMaxLength(300)))
    .addSubcommand((s) => s.setName('unban').setDescription('Gỡ ban theo ID')
      .addStringOption((o) => o.setName('user-id').setDescription('ID người dùng').setRequired(true))
      .addStringOption((o) => o.setName('ly-do').setDescription('Lý do (bắt buộc)').setRequired(true).setMaxLength(300)))
    .addSubcommand((s) => s.setName('history').setDescription('Lịch sử case của thành viên')
      .addUserOption((o) => o.setName('user').setDescription('Thành viên').setRequired(true)))
    .addSubcommand((s) => s.setName('case').setDescription('Xem một case')
      .addIntegerOption((o) => o.setName('id').setDescription('Số case').setRequired(true).setMinValue(1)))
    .addSubcommand((s) => s.setName('revoke').setDescription('Thu hồi case cảnh cáo (không gỡ timeout/ban)')
      .addIntegerOption((o) => o.setName('id').setDescription('Số case').setRequired(true).setMinValue(1))
      .addStringOption((o) => o.setName('ly-do').setDescription('Lý do (bắt buộc)').setRequired(true).setMaxLength(300)))
    .addSubcommand((s) => s.setName('jail').setDescription('Phạt tù, lưu role cũ & ngắt kết nối voice thành viên')
      .addUserOption((o) => o.setName('user').setDescription('Thành viên bị phạt tù').setRequired(true))
      .addIntegerOption((o) => o.setName('so-luong').setDescription('Số lượt lau dọn cần hoàn thành để ra tù (1–200)').setRequired(true).setMinValue(1).setMaxValue(200))
      .addStringOption((o) => o.setName('ly-do').setDescription('Lý do phạt tù').setRequired(true).setMaxLength(300)))
    .addSubcommand((s) => s.setName('unjail').setDescription('Ân xá thành viên đang bị phạt tù và trả lại toàn bộ role cũ')
      .addUserOption((o) => o.setName('user').setDescription('Tù nhân cần ân xá').setRequired(true)))
    .addSubcommand((s) => s.setName('laudon').setDescription('Lau dọn trong Nhà Tù GZW để giảm án (dành cho tù nhân)'))
    .addSubcommand((s) => s.setName('lock').setDescription('Khoá kênh chat hiện tại hoặc kênh chỉ định (ngăn @everyone nhắn tin)')
      .addChannelOption((o) => o.setName('kenh').setDescription('Kênh cần khoá (bỏ trống = kênh hiện tại)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
      .addStringOption((o) => o.setName('ly-do').setDescription('Lý do khoá kênh (tuỳ chọn)').setMaxLength(200)))
    .addSubcommand((s) => s.setName('unlock').setDescription('Mở khoá kênh chat cho @everyone nhắn tin trở lại')
      .addChannelOption((o) => o.setName('kenh').setDescription('Kênh cần mở khoá (bỏ trống = kênh hiện tại)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)))
    .addSubcommand((s) => s.setName('slowmode').setDescription('Đặt chế độ chậm (Slowmode) cho kênh chat (0 = tắt, tối đa 21600s)')
      .addIntegerOption((o) => o.setName('giay').setDescription('Số giây chờ giữa mỗi tin nhắn (0 = tắt)').setRequired(true).setMinValue(0).setMaxValue(21600))
      .addChannelOption((o) => o.setName('kenh').setDescription('Kênh áp dụng (bỏ trống = kênh hiện tại)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)))
    .addSubcommand((s) => s.setName('reason').setDescription('Cập nhật / chỉnh sửa lý do cho một Case kiểm duyệt theo ID')
      .addIntegerOption((o) => o.setName('id').setDescription('Số Case cần sửa').setRequired(true).setMinValue(1))
      .addStringOption((o) => o.setName('ly-do').setDescription('Lý do mới').setRequired(true).setMaxLength(300)))
    .addSubcommand((s) => s.setName('modstats').setDescription('Xem thống kê số lượng xử lý kiểm duyệt của một nhân sự (Mod)')
      .addUserOption((o) => o.setName('mod').setDescription('Nhân sự cần xem (bỏ trống = chính bạn)')))
    .addSubcommand((s) => s.setName('bans').setDescription('Kiểm tra 1 User ID có bị Ban không hoặc xem danh sách thành viên bị Ban')
      .addStringOption((o) => o.setName('user-id').setDescription('Nhập User ID để kiểm tra riêng (bỏ trống = xem danh sách Ban)')))
    .addSubcommand((s) => s.setName('command-mute').setDescription('Tạm khoá một lệnh slash trong kênh hiện tại hoặc toàn server')
      .addStringOption((o) => o.setName('lenh').setDescription('Tên lệnh cần khoá (vd: arcade, music, social)').setRequired(true).setMaxLength(32))
      .addBooleanOption((o) => o.setName('toan-server').setDescription('Khoá trên toàn server? (mặc định: chỉ kênh hiện tại)')))
    .addSubcommand((s) => s.setName('command-unmute').setDescription('Mở khoá lại một lệnh slash đã bị tạm khoá')
      .addStringOption((o) => o.setName('lenh').setDescription('Tên lệnh cần mở khoá').setRequired(true).setMaxLength(32))
      .addBooleanOption((o) => o.setName('toan-server').setDescription('Mở khoá phạm vi toàn server? (mặc định: kênh hiện tại)')))
    .addSubcommand((s) => s.setName('command-list').setDescription('Xem danh sách toàn bộ lệnh đang bị tạm khoá trong server'))
    .addSubcommandGroup((g) => g
      .setName('warnings')
      .setDescription('⚠️ Quản lý Cảnh Cáo chuyên sâu: xem danh sách, sửa lý do, xoá từng ID, dọn sạch & BXH')
      .addSubcommand((s) => s.setName('list').setDescription('Xem toàn bộ cảnh cáo còn hiệu lực (kèm #ID) của thành viên')
        .addUserOption((o) => o.setName('user').setDescription('Thành viên').setRequired(true)))
      .addSubcommand((s) => s.setName('edit').setDescription('Chỉnh sửa lý do của một cảnh cáo theo #ID')
        .addIntegerOption((o) => o.setName('id').setDescription('Số #ID cảnh cáo').setRequired(true).setMinValue(1))
        .addStringOption((o) => o.setName('ly-do').setDescription('Lý do mới').setRequired(true).setMaxLength(300)))
      .addSubcommand((s) => s.setName('delete').setDescription('Xoá / thu hồi một cảnh cáo cụ thể theo #ID')
        .addIntegerOption((o) => o.setName('id').setDescription('Số #ID cảnh cáo cần xoá').setRequired(true).setMinValue(1)))
      .addSubcommand((s) => s.setName('clear').setDescription('Xoá sạch toàn bộ cảnh cáo còn hiệu lực của một thành viên')
        .addUserOption((o) => o.setName('user').setDescription('Thành viên cần dọn sạch cảnh cáo').setRequired(true)))
      .addSubcommand((s) => s.setName('top').setDescription('Xem Bảng Xếp Hạng thành viên có nhiều cảnh cáo nhất server'))),

  async execute(interaction, client) {
    const guild = interaction.guild, gid = guild.id, actor = interaction.member;
    const group = interaction.options.getSubcommandGroup(false);
    const sub = interaction.options.getSubcommand();

    // /mod laudon: mở cho mọi tù nhân đang bị giam (không cần quyền mod)
    if (sub === 'laudon') {
      const res = await jail.cleanJail(guild, actor);
      if (!res.ok) {
        if (res.error === 'NOT_JAILED') {
          return interaction.reply({ content: 'ℹ️ Bạn không bị phạt tù, không cần phải lau dọn!', flags: MessageFlags.Ephemeral });
        }
        return interaction.reply({ content: `⏳ Nghỉ tay chút! Chờ **${res.waitSec}s** nữa mới lau dọn tiếp được.`, flags: MessageFlags.Ephemeral });
      }
      if (res.released) {
        const embed = gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'GZW Jail • Mãn Hạn Tù!',
          title: '🎉 Chúc mừng bạn đã hoàn thành cải tạo!',
          description: `✅ <@${interaction.user.id}> đã hoàn thành đủ **\`${res.completed}/${res.required}\`** lượt lau dọn!\n> 🔓 Đã tự động trả tự do và hoàn trả **\`${res.restoredCount}\`** role cũ.`
        });
        return interaction.reply({ embeds: [embed] });
      }
      const embed = gzwEmbed(client, {
        color: GZW_COLORS.info,
        section: 'GZW Jail • Lao Động Cải Tạo',
        description: `${res.actionText}\n> 📊 Tiến độ: **\`${res.completed}/${res.required}\`** (còn lại **\`${res.remaining}\`** lượt để ra tù).`
      });
      return interaction.reply({ embeds: [embed] });
    }

    const err = perm.require(interaction, 'mod');
    if (err) return interaction.reply({ content: err, flags: MessageFlags.Ephemeral });

    if (group === 'warnings') {
      return partyExtras.handleWarningsPro(interaction, client);
    }

    // ==================== GZW Mod Utilities ====================
    if (sub === 'lock' || sub === 'unlock') {
      const targetCh = interaction.options.getChannel('kenh') || interaction.channel;
      const lockReason = interaction.options.getString('ly-do') || '';
      try {
        await targetCh.permissionOverwrites.edit(guild.id, { SendMessages: sub === 'lock' ? false : null }, {
          reason: `GZW /mod ${sub} bởi ${interaction.user.tag}${lockReason ? `: ${lockReason}` : ''}`
        });
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: sub === 'lock' ? GZW_COLORS.danger : GZW_COLORS.success,
            section: sub === 'lock' ? 'GZW Moderation • Khoá Kênh' : 'GZW Moderation • Mở Khoá Kênh',
            description: sub === 'lock'
              ? `🔒 Đã khoá kênh <#${targetCh.id}> — thành viên tạm thời không thể nhắn tin.${lockReason ? `\n> 📝 **Lý do:** ${lockReason}` : ''}`
              : `🔓 Đã mở khoá kênh <#${targetCh.id}> — mọi người có thể trò chuyện trở lại!`
          })]
        });
      } catch (e) {
        return interaction.reply({ content: `❌ Không thể ${sub === 'lock' ? 'khoá' : 'mở khoá'} kênh: ${e.message}`, flags: MessageFlags.Ephemeral });
      }
    }

    if (sub === 'slowmode') {
      const sec = interaction.options.getInteger('giay', true);
      const targetCh = interaction.options.getChannel('kenh') || interaction.channel;
      try {
        await targetCh.setRateLimitPerUser(sec, `GZW /mod slowmode bởi ${interaction.user.tag}`);
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.info,
            section: 'GZW Moderation • Slowmode',
            description: sec > 0
              ? `🐢 Đã bật chế độ chậm **\`${sec} giây\`** tại <#${targetCh.id}>.`
              : `⚡ Đã **TẮT** chế độ chậm tại <#${targetCh.id}>.`
          })]
        });
      } catch (e) {
        return interaction.reply({ content: `❌ Không thể chỉnh slowmode: ${e.message}`, flags: MessageFlags.Ephemeral });
      }
    }

    if (sub === 'reason') {
      const id = interaction.options.getInteger('id', true);
      const newReason = interaction.options.getString('ly-do', true).trim();
      const existing = mgdb.getCase(gid, id);
      if (!existing) return interaction.reply({ content: `❌ Không tìm thấy Case #${id}.`, flags: MessageFlags.Ephemeral });
      db.prepare('UPDATE mod_cases SET reason = ? WHERE guildId = ? AND id = ?').run(newReason, gid, id);
      audit(gid, interaction.user.id, 'mod.reason', String(id), newReason);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'GZW Moderation • Cập Nhật Case',
          description: `✅ Đã cập nhật lý do cho **Case #${id}** thành:\n> ${newReason}`
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    if (sub === 'modstats') {
      const targetMod = interaction.options.getUser('mod') || interaction.user;
      const rows = db.prepare('SELECT type, COUNT(*) AS cnt FROM mod_cases WHERE guildId = ? AND modId = ? GROUP BY type').all(gid, targetMod.id);
      const map = Object.fromEntries(rows.map((r) => [r.type, Number(r.cnt)]));
      const total = rows.reduce((s, r) => s + Number(r.cnt), 0);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: 'GZW Moderation • Thống Kê Nhân Sự',
          title: `🛡️ Hiệu Suất Kiểm Duyệt — ${targetMod.username}`,
          thumbnail: targetMod.displayAvatarURL({ size: 256 }),
          fields: [
            { name: '📊 Tổng Case', value: `\`${total}\``, inline: true },
            { name: '⚠️ Warn', value: `\`${map.warn || 0}\``, inline: true },
            { name: '🔇 Timeout', value: `\`${map.timeout || 0}\``, inline: true },
            { name: '👢 Kick', value: `\`${map.kick || 0}\``, inline: true },
            { name: '🔨 Ban', value: `\`${map.ban || 0}\``, inline: true },
            { name: '✅ Unban', value: `\`${map.unban || 0}\``, inline: true }
          ]
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    if (sub === 'bans') {
      const checkId = (interaction.options.getString('user-id') || '').trim();
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      try {
        if (checkId) {
          const ban = await guild.bans.fetch(checkId).catch(() => null);
          return interaction.editReply({
            embeds: [gzwEmbed(client, {
              color: ban ? GZW_COLORS.danger : GZW_COLORS.success,
              section: 'GZW Moderation • Kiểm Tra Ban',
              description: ban
                ? `🔨 **${ban.user.tag}** (\`${ban.user.id}\`) **ĐANG BỊ BAN**.\n> 📝 Lý do: ${ban.reason || 'Không ghi lý do'}`
                : `✅ User ID \`${checkId}\` hiện **KHÔNG** nằm trong danh sách Ban của server.`
            })]
          });
        }
        const bans = await guild.bans.fetch({ limit: 25 });
        const lines = bans.size
          ? [...bans.values()].map((b, i) => `**${i + 1}.** \`${b.user.tag}\` (\`${b.user.id}\`) — ${b.reason || '—'}`).join('\n').slice(0, 3800)
          : '*Danh sách Ban của server hiện đang trống.*';
        return interaction.editReply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.danger,
            section: 'GZW Moderation • Danh Sách Ban',
            title: `🔨 Thành Viên Bị Ban (${bans.size})`,
            description: lines
          })]
        });
      } catch (e) {
        return interaction.editReply({ content: `❌ Không thể đọc danh sách Ban (kiểm tra quyền BanMembers của bot): ${e.message}` });
      }
    }

    if (sub === 'command-mute') {
      const cmdName = interaction.options.getString('lenh', true);
      const serverWide = interaction.options.getBoolean('toan-server') ?? false;
      const scope = serverWide ? '*' : interaction.channelId;
      const res = ak.muteCommand(gid, scope, cmdName, interaction.user.id);
      if (!res.ok) return interaction.reply({ content: '❌ Không thể khoá lệnh `/mod`.', flags: MessageFlags.Ephemeral });
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.warning,
          section: 'GZW Command Mute',
          description: `🔇 Đã tạm khoá lệnh \`/${res.commandName}\` ${serverWide ? '**trên toàn server**' : `tại kênh <#${interaction.channelId}>`}.`
        })]
      });
    }

    if (sub === 'command-unmute') {
      const cmdName = interaction.options.getString('lenh', true);
      const serverWide = interaction.options.getBoolean('toan-server') ?? false;
      const scope = serverWide ? '*' : interaction.channelId;
      const ok = ak.unmuteCommand(gid, scope, cmdName);
      return interaction.reply({
        content: ok
          ? `🔊 Đã mở khoá lệnh \`/${cmdName.toLowerCase()}\` ${serverWide ? 'trên toàn server' : `tại <#${interaction.channelId}>`}!`
          : `ℹ️ Không tìm thấy lệnh \`/${cmdName.toLowerCase()}\` đang bị khoá ở phạm vi này.`,
        flags: MessageFlags.Ephemeral
      });
    }

    if (sub === 'command-list') {
      const rows = ak.listMutedCommands(gid);
      const desc = rows.length
        ? rows.map((r, i) => `**${i + 1}.** \`/${r.commandName}\` — ${r.channelId === '*' ? '🌐 Toàn server' : `<#${r.channelId}>`}`).join('\n')
        : '*Hiện không có lệnh nào bị tạm khoá.*';
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.info,
          section: 'GZW Command Mute • Danh Sách',
          title: `🔇 Các Lệnh Đang Bị Khoá (${rows.length})`,
          description: desc
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    if (sub === 'jail') {
      const targetUser = interaction.options.getUser('user', true);
      const count = interaction.options.getInteger('so-luong', true);
      const jailReason = interaction.options.getString('ly-do', true);
      const targetMember = await guild.members.fetch(targetUser.id).catch(() => null);
      if (!targetMember) return interaction.reply({ content: '❌ Không tìm thấy thành viên này trong server.', flags: MessageFlags.Ephemeral });
      const can = perm.canActOn(actor, targetMember);
      if (!can.ok) return interaction.reply({ content: can.msg, flags: MessageFlags.Ephemeral });

      const res = await jail.jailMember(guild, targetMember, interaction.user.id, count, jailReason);
      if (!res.ok) {
        return interaction.reply({
          content: res.error === 'NOT_SETUP'
            ? '⚠️ Server chưa thiết lập Nhà Tù. Hãy chạy `/setup jail` trước!'
            : '❌ Bot không đủ quyền quản lý Role Tù Nhân (hãy kéo role Bot lên cao hơn).',
          flags: MessageFlags.Ephemeral
        });
      }
      const embed = gzwEmbed(client, {
        color: GZW_COLORS.danger,
        section: 'GZW Jail • Đã Phạt Tù',
        description: [
          `⛓️ Đã đưa <@${targetUser.id}> vào Nhà Tù <#${res.settings.channelId}> (đã ngắt voice & lưu role cũ).`,
          `> 🧹 Án phạt: **\`${count}\`** lượt lau dọn · 📝 Lý do: ${jailReason}`
        ].join('\n')
      });
      logToStaff(guild, { embeds: [embed] });
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    if (sub === 'unjail') {
      const targetUser = interaction.options.getUser('user', true);
      const targetMember = await guild.members.fetch(targetUser.id).catch(() => null);
      if (!targetMember) return interaction.reply({ content: '❌ Không tìm thấy thành viên này trong server.', flags: MessageFlags.Ephemeral });

      const res = await jail.unjailMember(guild, targetMember, interaction.user.id, false);
      if (!res.ok) return interaction.reply({ content: `ℹ️ <@${targetUser.id}> hiện không bị phạt tù.`, flags: MessageFlags.Ephemeral });

      const embed = gzwEmbed(client, {
        color: GZW_COLORS.success,
        section: 'GZW Jail • Ân Xá Thành Công',
        description: `🔓 Đã ân xá <@${targetUser.id}> và hoàn trả **\`${res.restoredCount}\`** role cũ!`
      });
      logToStaff(guild, { embeds: [embed] });
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    if (sub === 'history') {
      const user = interaction.options.getUser('user');
      const cases = mgdb.userCases(gid, user.id);
      const e = new EmbedBuilder().setColor(0x8b5cf6).setTitle(`📚 Case của ${user.username}`)
        .setDescription(cases.length ? cases.map((c) => `${ICON[c.type] ?? '📌'} **#${c.id}** ${c.type}${c.revoked ? ' ~~' : ' '}— ${c.reason || '—'}${c.revoked ? '~~' : ''} · <t:${Math.floor(c.createdAt / 1000)}:d> · <@${c.modId}>`).join('\n') : 'Chưa có case nào.')
        .setFooter({ text: `Cảnh cáo còn hiệu lực: ${mgdb.activeWarnCount(gid, user.id)}` });
      return interaction.reply({ embeds: [e], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    }
    if (sub === 'case') {
      const c = mgdb.getCase(gid, interaction.options.getInteger('id'));
      return c ? interaction.reply({ embeds: [caseEmbed(c)], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } })
        : interaction.reply({ content: '❌ Không có case này.', flags: MessageFlags.Ephemeral });
    }
    if (sub === 'revoke') {
      const id = interaction.options.getInteger('id');
      const c = mgdb.getCase(gid, id);
      if (!c) return interaction.reply({ content: '❌ Không có case này.', flags: MessageFlags.Ephemeral });
      if (c.type !== 'warn') return interaction.reply({ content: '❌ Chỉ thu hồi được case cảnh cáo. Timeout/ban dùng gỡ timeout hoặc `/mod unban`.', flags: MessageFlags.Ephemeral });
      if (c.modId === interaction.user.id && !perm.has(actor, 'admin')) return interaction.reply({ content: '❌ Bạn không thể tự thu hồi case của chính mình (nhờ nhân sự khác).', flags: MessageFlags.Ephemeral });
      mgdb.revokeCase(gid, id);
      audit(gid, interaction.user.id, 'mod.revoke', c.userId, `case #${id} — ${interaction.options.getString('ly-do')}`);
      return interaction.reply({ content: `✅ Đã thu hồi case #${id}.`, flags: MessageFlags.Ephemeral });
    }

    const reason = interaction.options.getString('ly-do');

    if (sub === 'unban') {
      const userId = interaction.options.getString('user-id').trim();
      if (!/^\d{15,25}$/.test(userId)) return interaction.reply({ content: '❌ ID không hợp lệ.', flags: MessageFlags.Ephemeral });
      const ok = await guild.members.unban(userId, `${reason} (bởi ${interaction.user.tag})`).then(() => true).catch(() => false);
      if (!ok) return interaction.reply({ content: '❌ Không unban được (ID sai hoặc chưa bị ban).', flags: MessageFlags.Ephemeral });
      const id = mgdb.addCase(gid, userId, interaction.user.id, 'unban', reason);
      const e = caseEmbed(mgdb.getCase(gid, id));
      logToStaff(guild, { embeds: [e] });
      return interaction.reply({ embeds: [e], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    }

    const target = interaction.options.getUser('user');
    const member = await guild.members.fetch(target.id).catch(() => null);
    if (!member && sub !== 'ban') return interaction.reply({ content: '❌ Không tìm thấy thành viên trong server.', flags: MessageFlags.Ephemeral });
    const can = perm.canActOn(actor, member ?? { id: target.id, user: target, guild, roles: { cache: new Map(), highest: { position: -1 } }, permissions: null });
    if (!can.ok) return interaction.reply({ content: can.msg, flags: MessageFlags.Ephemeral });

    let reply = (payload) => interaction.reply(payload);
    let minutes = null;
    if (sub === 'timeout') {
      minutes = interaction.options.getInteger('phut');
      if (!member.moderatable) return interaction.reply({ content: '❌ Bot không đủ quyền timeout người này.', flags: MessageFlags.Ephemeral });
    }
    if (sub === 'kick' && !member.kickable) return interaction.reply({ content: '❌ Bot không đủ quyền kick người này.', flags: MessageFlags.Ephemeral });
    if (sub === 'ban' && member && !member.bannable) return interaction.reply({ content: '❌ Bot không đủ quyền ban người này.', flags: MessageFlags.Ephemeral });

    const needConfirm = sub === 'kick' || sub === 'ban' || (sub === 'timeout' && minutes > mg.modLimits.confirmAboveMinutes);
    if (needConfirm) {
      const c = await confirmAction(interaction, `Xác nhận **${sub}** ${target} — lý do: ${reason}${minutes ? ` (${minutes} phút)` : ''}?`);
      if (!c) return;
      reply = (payload) => c.btn.update({ content: '', components: [], ...payload });
    }

    const rtext = `${reason} (bởi ${interaction.user.tag})`;
    try {
      if (sub === 'timeout') await member.timeout(minutes * 60000, rtext);
      if (sub === 'kick') await member.kick(rtext);
      if (sub === 'ban') await guild.members.ban(target.id, { reason: rtext, deleteMessageSeconds: 0 });
    } catch (e) {
      return reply({ content: `❌ Thao tác thất bại: ${e.message}`, flags: MessageFlags.Ephemeral });
    }
    const id = mgdb.addCase(gid, target.id, interaction.user.id, sub, reason, minutes ? minutes * 60000 : null);
    const c = mgdb.getCase(gid, id);
    const dm = await dmUser(target, `${ICON[sub]} Bạn nhận xử lý **${sub}** tại **${guild.name}** (case #${id}).\nLý do: ${reason}\nNếu cho rằng quyết định chưa đúng, dùng \`/appeal\` trong server (nếu còn ở server) hoặc liên hệ ban quản trị.`);
    const e = caseEmbed(c);
    if (sub === 'warn') e.addFields({ name: 'Cảnh cáo còn hiệu lực', value: String(mgdb.activeWarnCount(gid, target.id)), inline: true });
    e.addFields({ name: 'Thông báo DM', value: dm ? 'Đã gửi' : 'Không gửi được', inline: true });
    logToStaff(guild, { embeds: [e] });
    return reply({ embeds: [e], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  }
};
