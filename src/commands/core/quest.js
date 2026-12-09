'use strict';

const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const eco = require('../../database/economy');
const { buildQuestViewPayload } = require('../../services/questUi');
const { checkAutoAchievements } = require('../../services/coreLogic');

module.exports = {
  group: 'GZW CORE',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('quest')
    .setDescription('Hệ thống nhiệm vụ GZW (Ngày · Tuần · Tháng · Năm · Cột mốc · Thống kê · BXH)')
    .setDMPermission(false)
    .addSubcommand((sub) =>
      sub
        .setName('view')
        .setDescription('Xem danh sách nhiệm vụ theo ngày, tuần, tháng, năm và cột mốc')
        .addStringOption((opt) =>
          opt
            .setName('ky')
            .setDescription('Chọn chu kỳ nhiệm vụ muốn xem (mặc định: Tổng quan)')
            .addChoices(
              { name: '📋 Tổng quan tất cả chu kỳ', value: 'overview' },
              { name: '☀️ Hằng ngày (làm mới 00:00 VN)', value: 'daily' },
              { name: '📅 Hằng tuần (làm mới Thứ Hai)', value: 'weekly' },
              { name: '🗓️ Hằng tháng (làm mới ngày 01)', value: 'monthly' },
              { name: '🌟 Hằng năm (làm mới 01/01)', value: 'yearly' },
              { name: '💎 Cột mốc vĩnh viễn', value: 'lifetime' }
            )
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('stats')
        .setDescription('Xem thống kê hoàn thành nhiệm vụ, chuỗi ngày & tổng coin nhận từ quest')
        .addUserOption((opt) =>
          opt.setName('nguoi').setDescription('Xem thống kê của thành viên khác (bỏ trống = của bạn)')
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('top')
        .setDescription('Bảng xếp hạng thành viên chăm chỉ hoàn thành nhiệm vụ nhất server')
    )
    .addSubcommand((sub) =>
      sub
        .setName('sync')
        .setDescription('Đồng bộ & hồi phục ngay tiến độ nhiệm vụ từ hoạt động chat, voice, daily')
    )
    .addSubcommand((sub) =>
      sub
        .setName('guide')
        .setDescription('Hướng dẫn chi tiết cách làm nhiệm vụ và quy tắc tính lệnh thành viên')
    ),

  async execute(interaction, client) {
    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guildId;
    const userId = interaction.user.id;

    if (sub === 'view') {
      const period = interaction.options.getString('ky') || 'overview';
      // Tự đồng bộ nhẹ trước khi hiển thị để voice/daily/meta luôn chuẩn xác
      eco.syncUserQuestsFromActivity(guildId, userId);
      const display = interaction.member?.displayName || interaction.user.username;
      const payload = buildQuestViewPayload(guildId, userId, client, { period, userDisplay: display });
      return interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
    }

    if (sub === 'stats') {
      const target = interaction.options.getUser('nguoi') || interaction.user;
      if (target.bot) {
        return interaction.reply({ content: '🤖 Bot không có bảng nhiệm vụ.', flags: MessageFlags.Ephemeral });
      }
      eco.syncUserQuestsFromActivity(guildId, target.id);
      const display = target.id === userId
        ? (interaction.member?.displayName || interaction.user.username)
        : (target.globalName || target.username);
      const payload = buildQuestViewPayload(guildId, target.id, client, { period: 'stats', userDisplay: display });
      return interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
    }

    if (sub === 'top') {
      const payload = buildQuestViewPayload(guildId, userId, client, { period: 'top' });
      return interaction.reply(payload);
    }

    if (sub === 'sync') {
      const res = eco.syncUserQuestsFromActivity(guildId, userId);
      if (res.completedNow.length) {
        await checkAutoAchievements(interaction.guild, userId).catch(() => {});
      }
      const notice = res.completedNow.length
        ? `✅ Đã đồng bộ & hoàn thành thêm **${res.completedNow.length}** nhiệm vụ: ${res.completedNow.map((q) => `**${q.name}** (+${q.reward} 🪙)`).join(', ')}`
        : '✅ Tiến độ nhiệm vụ của bạn đã được đồng bộ đầy đủ với dữ liệu server!';
      const display = interaction.member?.displayName || interaction.user.username;
      const payload = buildQuestViewPayload(guildId, userId, client, {
        period: 'overview',
        syncNotice: notice,
        userDisplay: display
      });
      return interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
    }

    if (sub === 'guide') {
      const payload = buildQuestViewPayload(guildId, userId, client, { period: 'guide' });
      return interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
    }
  }
};
