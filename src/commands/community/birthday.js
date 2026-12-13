const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const db = require('../../database/db');
const birthdays = require('../../services/birthdays');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

const OWNER_ID = '1015763488938938388'; // chỉ ID này dùng được /birthday hqmt
const EPHEMERAL = { flags: MessageFlags.Ephemeral };

const fmt = (d, m) => `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
const whenText = (days) => (days === 0 ? '🎉 **Hôm nay!**' : days === 1 ? 'Ngày mai' : `Còn **${days}** ngày`);

function notice(client, { color = GZW_COLORS.primary, title, description, fields }) {
  return gzwEmbed(client, { color, section: 'Birthday', title, description, fields });
}

module.exports = {
  group: 'Cộng đồng',
  cooldown: 5,
  data: new SlashCommandBuilder()
    .setName('birthday')
    .setDescription('Sinh nhật: bot sẽ chúc mừng bạn trong kênh sinh nhật')
    .setDMPermission(false)
    .addSubcommand((s) => s.setName('set').setDescription('Đặt ngày sinh (chỉ ngày/tháng, không lưu năm)')
      .addIntegerOption((o) => o.setName('ngay').setDescription('Ngày').setRequired(true).setMinValue(1).setMaxValue(31))
      .addIntegerOption((o) => o.setName('thang').setDescription('Tháng').setRequired(true).setMinValue(1).setMaxValue(12)))
    .addSubcommand((s) => s.setName('view').setDescription('Xem sinh nhật của bạn hoặc của thành viên khác')
      .addUserOption((o) => o.setName('user').setDescription('Thành viên cần xem (mặc định: bạn)')))
    .addSubcommand((s) => s.setName('remove').setDescription('Xoá ngày sinh đã đặt'))
    .addSubcommand((s) => s.setName('upcoming').setDescription('Sinh nhật sắp tới trong server'))
    .addSubcommand((s) => s.setName('hqmt').setDescription('(Chỉ chủ bot) Thử, chúc mừng chay hoặc cài đặt sinh nhật giúp thành viên')
      .addStringOption((o) => o.setName('hanh-dong').setDescription('Việc cần làm').setRequired(true)
        .addChoices(
          { name: '👁️ Xem thử lời chúc (chỉ mình tôi thấy)', value: 'xem-thu' },
          { name: '🎉 Chúc mừng chay ngay (gửi vào kênh sinh nhật)', value: 'chuc-mung' },
          { name: '🛠️ Cài đặt ngày sinh giúp thành viên', value: 'cai-dat' },
          { name: '🗑️ Xoá ngày sinh của thành viên', value: 'xoa' }
        ))
      .addUserOption((o) => o.setName('user').setDescription('Thành viên').setRequired(true))
      .addIntegerOption((o) => o.setName('ngay').setDescription('Ngày (dùng khi cài đặt)').setMinValue(1).setMaxValue(31))
      .addIntegerOption((o) => o.setName('thang').setDescription('Tháng (dùng khi cài đặt)').setMinValue(1).setMaxValue(12))),

  async execute(interaction) {
    const gid = interaction.guild.id;
    const uid = interaction.user.id;
    const client = interaction.client;
    const sub = interaction.options.getSubcommand();

    if (sub === 'set') {
      const day = interaction.options.getInteger('ngay');
      const month = interaction.options.getInteger('thang');
      if (!birthdays.isValidDayMonth(day, month)) {
        return interaction.reply({ embeds: [notice(client, { color: GZW_COLORS.danger, title: '❌ Ngày không hợp lệ', description: `Tháng ${month} không có ngày ${day}. Hãy kiểm tra lại nhé!` })], ...EPHEMERAL });
      }
      birthdays.setBirthday(gid, uid, day, month);
      return interaction.reply({
        embeds: [notice(client, {
          title: '🎂 Đã lưu sinh nhật của bạn',
          description: 'Đến đúng ngày, bot sẽ tự chúc mừng bạn trong kênh sinh nhật của server!',
          fields: [
            { name: '📅 Ngày sinh', value: `**${fmt(day, month)}**`, inline: true },
            { name: '⏳ Còn lại', value: whenText(birthdays.daysUntil(day, month)), inline: true }
          ]
        })],
        ...EPHEMERAL
      });
    }

    if (sub === 'remove') {
      const ok = birthdays.removeBirthday(gid, uid);
      return interaction.reply({
        embeds: [notice(client, ok
          ? { color: GZW_COLORS.success, title: '✅ Đã xoá ngày sinh', description: 'Bot sẽ không chúc mừng sinh nhật bạn nữa. Bạn có thể đặt lại bất cứ lúc nào bằng `/birthday set`.' }
          : { color: GZW_COLORS.info, title: 'ℹ️ Chưa có ngày sinh', description: 'Bạn chưa đặt ngày sinh. Dùng `/birthday set` để đặt nhé!' })],
        ...EPHEMERAL
      });
    }

    if (sub === 'view') {
      const target = interaction.options.getUser('user') || interaction.user;
      const row = birthdays.getBirthday(gid, target.id);
      if (!row) {
        return interaction.reply({
          embeds: [notice(client, { color: GZW_COLORS.info, title: '🎂 Chưa đặt sinh nhật', description: target.id === uid ? 'Bạn chưa đặt ngày sinh. Dùng `/birthday set` nhé!' : `<@${target.id}> chưa đặt ngày sinh.` })],
          allowedMentions: { parse: [] }, ...EPHEMERAL
        });
      }
      return interaction.reply({
        embeds: [notice(client, {
          title: '🎂 Sinh nhật',
          description: `Sinh nhật của <@${target.id}>`,
          fields: [
            { name: '📅 Ngày sinh', value: `**${fmt(row.day, row.month)}**`, inline: true },
            { name: '⏳ Còn lại', value: whenText(birthdays.daysUntil(row.day, row.month)), inline: true }
          ]
        })],
        allowedMentions: { parse: [] }, ...EPHEMERAL
      });
    }

    if (sub === 'upcoming') {
      const rows = db.prepare('SELECT * FROM birthdays WHERE guildId = ?').all(gid)
        .map((r) => ({ ...r, left: birthdays.daysUntil(r.day, r.month) }))
        .sort((a, b) => a.left - b.left).slice(0, 10);
      return interaction.reply({
        embeds: [notice(client, {
          title: '🎂 Sinh nhật sắp tới',
          description: rows.length
            ? rows.map((r) => `${r.left === 0 ? '🎉' : '🎈'} <@${r.userId}> — **${fmt(r.day, r.month)}** • ${whenText(r.left)}`).join('\n')
            : 'Chưa có ai đặt sinh nhật. Dùng `/birthday set` để là người đầu tiên!'
        })],
        allowedMentions: { parse: [] }, ...EPHEMERAL
      });
    }

    // ===== /birthday hqmt — chỉ chủ bot, phản hồi luôn ẩn =====
    if (uid !== OWNER_ID) {
      return interaction.reply({ embeds: [notice(client, { color: GZW_COLORS.danger, title: '⛔ Không có quyền', description: 'Lệnh này chỉ dành cho chủ bot.' })], ...EPHEMERAL });
    }

    const action = interaction.options.getString('hanh-dong', true);
    const target = interaction.options.getUser('user', true);
    const member = interaction.options.getMember('user') || await interaction.guild.members.fetch(target.id).catch(() => null);
    const display = member?.displayName || target.globalName || target.username;
    const mention = { allowedMentions: { parse: [] } };

    if (target.bot) {
      return interaction.reply({ embeds: [notice(client, { color: GZW_COLORS.danger, title: '❌ Không áp dụng cho bot', description: 'Hãy chọn một thành viên thật.' })], ...EPHEMERAL });
    }

    if (action === 'xem-thu') {
      const preview = birthdays.buildBirthdayMessage(client, target, display, { rehearsal: true });
      return interaction.reply({ content: `👁️ **Xem thử** — lời chúc dành cho ${display} (chỉ mình bạn thấy, không ping ai):\n${preview.content.replace(/<@\d+>/, `**${display}**`)}`, embeds: preview.embeds, ...mention, ...EPHEMERAL });
    }

    if (action === 'chuc-mung') {
      const ch = await birthdays.resolveBirthdayChannel(client, interaction.guild);
      if (!ch) {
        return interaction.reply({ embeds: [notice(client, { color: GZW_COLORS.danger, title: '❌ Không tìm thấy kênh sinh nhật', description: 'Bot không truy cập được kênh sinh nhật nào trong server này.' })], ...EPHEMERAL });
      }
      const sent = await ch.send(birthdays.buildBirthdayMessage(client, target, display)).catch((e) => e);
      if (sent instanceof Error) {
        return interaction.reply({ embeds: [notice(client, { color: GZW_COLORS.danger, title: '❌ Không gửi được lời chúc', description: `Bot thiếu quyền gửi tin trong <#${ch.id}>.\n\`${String(sent.message).slice(0, 200)}\`` })], ...EPHEMERAL });
      }
      return interaction.reply({ embeds: [notice(client, { color: GZW_COLORS.success, title: '🎉 Đã chúc mừng chay', description: `Đã gửi lời chúc sinh nhật cho <@${target.id}> tại <#${ch.id}>.\n> Không thay đổi ngày sinh đã lưu nên lần chúc tự động vẫn diễn ra đúng ngày.` })], ...mention, ...EPHEMERAL });
    }

    if (action === 'cai-dat') {
      const day = interaction.options.getInteger('ngay');
      const month = interaction.options.getInteger('thang');
      if (day == null || month == null) {
        return interaction.reply({ embeds: [notice(client, { color: GZW_COLORS.danger, title: '❌ Thiếu ngày hoặc tháng', description: 'Hãy điền cả `ngay` và `thang` khi cài đặt sinh nhật giúp.' })], ...EPHEMERAL });
      }
      if (!birthdays.isValidDayMonth(day, month)) {
        return interaction.reply({ embeds: [notice(client, { color: GZW_COLORS.danger, title: '❌ Ngày không hợp lệ', description: `Tháng ${month} không có ngày ${day}.` })], ...EPHEMERAL });
      }
      birthdays.setBirthday(gid, target.id, day, month);
      return interaction.reply({
        embeds: [notice(client, {
          color: GZW_COLORS.success,
          title: '🛠️ Đã cài đặt sinh nhật giúp',
          description: `Sinh nhật của <@${target.id}> đã được lưu, bot sẽ tự chúc đúng ngày.`,
          fields: [
            { name: '📅 Ngày sinh', value: `**${fmt(day, month)}**`, inline: true },
            { name: '⏳ Còn lại', value: whenText(birthdays.daysUntil(day, month)), inline: true }
          ]
        })],
        ...mention, ...EPHEMERAL
      });
    }

    const removed = birthdays.removeBirthday(gid, target.id);
    return interaction.reply({
      embeds: [notice(client, removed
        ? { color: GZW_COLORS.success, title: '🗑️ Đã xoá ngày sinh', description: `Đã xoá ngày sinh của <@${target.id}>.` }
        : { color: GZW_COLORS.info, title: 'ℹ️ Không có dữ liệu', description: `<@${target.id}> chưa đặt ngày sinh.` })],
      ...mention, ...EPHEMERAL
    });
  }
};
