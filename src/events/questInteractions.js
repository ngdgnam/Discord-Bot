'use strict';

const { MessageFlags } = require('discord.js');
const eco = require('../database/economy');
const { buildQuestViewPayload } = require('../services/questUi');
const { checkAutoAchievements } = require('../services/coreLogic');

module.exports = {
  name: 'interactionCreate',
  async execute(interaction, client) {
    if (!interaction.isButton() || !interaction.guildId) return;
    if (!interaction.customId || !interaction.customId.startsWith('quest:')) return;

    const parts = interaction.customId.split(':');
    const action = parts[1];
    const tab = parts[2] || 'overview';
    const ownerId = parts[3] || interaction.user.id;

    if (action === 'sync') {
      const targetUserId = interaction.user.id;
      const res = eco.syncUserQuestsFromActivity(interaction.guildId, targetUserId);
      if (res.completedNow.length && interaction.guild) {
        await checkAutoAchievements(interaction.guild, targetUserId).catch(() => {});
      }
      const notice = res.completedNow.length
        ? `✅ Đã đồng bộ & hoàn thành thêm **${res.completedNow.length}** nhiệm vụ!`
        : '✅ Tiến độ đã được đồng bộ chính xác với dữ liệu hoạt động!';
      const display = interaction.member?.displayName || interaction.user.username;
      const payload = buildQuestViewPayload(interaction.guildId, targetUserId, client, {
        period: tab,
        syncNotice: notice,
        userDisplay: display
      });
      return interaction.update(payload);
    }

    if (action === 'tab') {
      // Nếu người khác bấm trên bảng công khai (/quest top), vẫn xem bằng dữ liệu của người bấm hoặc chủ bảng
      const viewUserId = (tab === 'top' || tab === 'guide') ? interaction.user.id : ownerId;
      if (tab !== 'top' && tab !== 'guide' && interaction.user.id !== ownerId) {
        const display = interaction.member?.displayName || interaction.user.username;
        const ownPayload = buildQuestViewPayload(interaction.guildId, interaction.user.id, client, {
          period: tab,
          userDisplay: display
        });
        return interaction.reply({ ...ownPayload, flags: MessageFlags.Ephemeral });
      }
      const display = viewUserId === interaction.user.id
        ? (interaction.member?.displayName || interaction.user.username)
        : null;
      const payload = buildQuestViewPayload(interaction.guildId, viewUserId, client, {
        period: tab,
        userDisplay: display
      });
      return interaction.update(payload);
    }
  }
};
