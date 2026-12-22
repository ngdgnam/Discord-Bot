'use strict';

const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const plans = require('../../services/dailyPlans');
const eco = require('../../database/economy');
const ak = require('../../services/arcaneKoya');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

module.exports = {
  group: 'Tiện ích',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('plan')
    .setDescription('Quản lý kế hoạch hằng ngày & Danh sách Checklist cá nhân GZW')
    .setDMPermission(false)
    .addSubcommand((sub) => sub.setName('add').setDescription('Thêm việc hôm nay')
      .addStringOption((option) => option.setName('noidung').setDescription('Công việc cần làm').setRequired(true).setMinLength(2).setMaxLength(150))
      .addStringOption((option) => option.setName('gio').setDescription('Khung giờ, ví dụ 21:30').setRequired(false).setMaxLength(5)))
    .addSubcommand((sub) => sub.setName('list').setDescription('Xem kế hoạch hôm nay'))
    .addSubcommand((sub) => sub.setName('done').setDescription('Check-in hoàn thành công việc')
      .addStringOption((option) => option.setName('noidung').setDescription('Nội dung công việc đã hoàn thành').setRequired(true).setMinLength(2).setMaxLength(150)))

    // ===== GZW PERSONAL CHECKLIST (/plan checklist ...) =====
    .addSubcommandGroup((g) => g
      .setName('checklist')
      .setDescription('Quản lý danh sách Checklist cá nhân lâu dài (thêm, đánh dấu, sắp xếp, xoá)')
      .addSubcommand((s) => s.setName('view').setDescription('Xem toàn bộ Checklist cá nhân của bạn'))
      .addSubcommand((s) => s.setName('add').setDescription('Thêm 1 mục mới vào Checklist (tối đa 25 mục)')
        .addStringOption((o) => o.setName('muc').setDescription('Nội dung mục cần ghi nhớ').setRequired(true).setMaxLength(180)))
      .addSubcommand((s) => s.setName('toggle').setDescription('Đánh dấu hoàn thành / chưa hoàn thành theo số thứ tự')
        .addIntegerOption((o) => o.setName('stt').setDescription('Số thứ tự trong /plan checklist view').setRequired(true).setMinValue(1).setMaxValue(25)))
      .addSubcommand((s) => s.setName('remove').setDescription('Xoá 1 mục khỏi Checklist theo số thứ tự')
        .addIntegerOption((o) => o.setName('stt').setDescription('Số thứ tự mục cần xoá').setRequired(true).setMinValue(1).setMaxValue(25)))
      .addSubcommand((s) => s.setName('sort').setDescription('Sắp xếp lại Checklist')
        .addStringOption((o) => o.setName('kieu').setDescription('Kiểu sắp xếp').addChoices(
          { name: '📋 Chưa xong lên đầu (mặc định)', value: 'pending-first' },
          { name: '🔤 Theo thứ tự A → Z', value: 'alpha' }
        )))
      .addSubcommand((s) => s.setName('reset').setDescription('Xoá sạch toàn bộ Checklist hiện tại'))),

  async execute(interaction, client) {
    const group = interaction.options.getSubcommandGroup(false);
    const sub = interaction.options.getSubcommand();
    const gid = interaction.guildId;
    const uid = interaction.user.id;

    if (group === 'checklist') {
      if (sub === 'add') {
        const text = interaction.options.getString('muc', true);
        const res = ak.addChecklistItem(gid, uid, text);
        if (!res.ok) {
          return interaction.reply({
            content: res.error === 'LIMIT' ? '⚠️ Checklist tối đa 25 mục! Hãy xoá bớt bằng `/plan checklist remove`.' : '❌ Nội dung không hợp lệ.',
            flags: MessageFlags.Ephemeral
          });
        }
        return interaction.reply({ content: `✅ Đã thêm vào Checklist: **${res.content}**`, flags: MessageFlags.Ephemeral });
      }
      if (sub === 'toggle') {
        const idx = interaction.options.getInteger('stt', true);
        const item = ak.toggleChecklistItem(gid, uid, idx);
        if (!item) return interaction.reply({ content: `❌ Không tìm thấy mục #${idx}.`, flags: MessageFlags.Ephemeral });
        return interaction.reply({
          content: item.done ? `☑️ Đã đánh dấu hoàn thành: ~~${item.content}~~` : `⬜ Đã bỏ đánh dấu: **${item.content}**`,
          flags: MessageFlags.Ephemeral
        });
      }
      if (sub === 'remove') {
        const idx = interaction.options.getInteger('stt', true);
        const item = ak.removeChecklistItem(gid, uid, idx);
        if (!item) return interaction.reply({ content: `❌ Không tìm thấy mục #${idx}.`, flags: MessageFlags.Ephemeral });
        return interaction.reply({ content: `🗑️ Đã xoá mục #${idx}: **${item.content}**`, flags: MessageFlags.Ephemeral });
      }
      if (sub === 'sort') {
        const mode = interaction.options.getString('kieu') || 'pending-first';
        ak.sortChecklist(gid, uid, mode);
        return interaction.reply({ content: '✨ Đã sắp xếp lại Checklist của bạn! Dùng `/plan checklist view` để xem.', flags: MessageFlags.Ephemeral });
      }
      if (sub === 'reset') {
        const n = ak.resetChecklist(gid, uid);
        return interaction.reply({ content: `🧹 Đã xoá sạch **${n}** mục trong Checklist.`, flags: MessageFlags.Ephemeral });
      }
      // view
      const items = ak.listChecklist(gid, uid);
      const doneCnt = items.filter((i) => i.done).length;
      const desc = items.length
        ? items.map((it, i) => `\`${i + 1}.\` ${it.done ? `✅ ~~${it.content}~~` : `⬜ ${it.content}`}`).join('\n')
        : '*Checklist của bạn đang trống. Dùng `/plan checklist add` để thêm mục đầu tiên!*';
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: 'GZW Checklist • Ghi Chú Cá Nhân',
          title: `📝 Checklist của ${interaction.user.username} (${doneCnt}/${items.length})`,
          description: desc
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    if (sub === 'add') {
      const title = interaction.options.getString('noidung').trim();
      const timeSlot = interaction.options.getString('gio')?.trim() || null;
      if (timeSlot && !/^([01]\d|2[0-3]):[0-5]\d$/.test(timeSlot)) {
        return interaction.reply({ content: 'Giờ không hợp lệ. Dùng định dạng 24 giờ, ví dụ `21:30`.', flags: MessageFlags.Ephemeral });
      }
      plans.addPlan(gid, uid, title, timeSlot);
      await eco.progressQuests(gid, uid, 'plan', 1);
      return interaction.reply({
        content: `✅ Đã thêm: **${title}**${timeSlot ? ` · ${timeSlot}` : ''}. Bot sẽ nhắc${timeSlot ? ` vào khung giờ` : ' và check-in buổi tối'}.`,
        flags: MessageFlags.Ephemeral
      });
    }

    if (sub === 'done') {
      const title = interaction.options.getString('noidung').trim();
      const changed = plans.completePlan(gid, uid, title);
      return interaction.reply({
        content: changed ? `🌟 Check-in thành công: **${title}**.` : 'Không tìm thấy công việc đang chờ với nội dung này.',
        flags: MessageFlags.Ephemeral
      });
    }

    const rows = plans.listPlans(gid, uid);
    const embed = new EmbedBuilder().setColor(0x31a89c).setTitle('📋 Kế hoạch hôm nay')
      .setDescription(rows.length
        ? rows.map((row) => `${row.status === 'done' ? '✅' : '▫️'} ${row.timeSlot ? `**${row.timeSlot}** · ` : ''}${row.title}${row.status === 'missed' ? ' · chưa hoàn thành' : ''}`).join('\n')
        : 'Hôm nay chưa có công việc. Dùng `/plan add` để bắt đầu.');
    return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  }
};
