const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const mgdb = require('../../database/management');
const { audit } = require('../../database/safety');
const perm = require('../../services/perm');
const { logToStaff, confirmAction, dmUser } = require('../../services/modTools');
const mg = require('../../config/management');
const jail = require('../../services/jail');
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
    .addSubcommand((s) => s.setName('laudon').setDescription('Lau dọn trong Nhà Tù GZW để giảm án (dành cho tù nhân)')),

  async execute(interaction, client) {
    const guild = interaction.guild, gid = guild.id, actor = interaction.member;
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
