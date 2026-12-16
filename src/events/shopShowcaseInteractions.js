'use strict';

const { MessageFlags } = require('discord.js');
const roleShop = require('../services/roleShop');
const { GZW_COLORS, gzwEmbed } = require('../services/theme');

module.exports = {
  name: 'interactionCreate',
  async execute(interaction, client) {
    if (!interaction.isButton()) return;
    const cid = interaction.customId || '';
    if (!cid.startsWith('gzwshop:')) return;

    if (cid === 'gzwshop:buyguide') {
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: 'GZW Role Shop • Hướng Dẫn Mua Hàng',
          description: [
            `🛒 Để mua **Role Cung Hoàng Đạo (20K)**, **Custom Role (25K–30K)** hoặc **Role Đôi Thần Thoại (35K)**:`,
            `> 🎫 Hãy mở ticket ngay tại kênh <#${roleShop.TICKET_CHANNEL_ID}> để Staff hỗ trợ thanh toán & trao role nhanh nhất ♡♡`
          ].join('\n')
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    if (cid.startsWith('gzwshop:tab:')) {
      const tab = cid.slice('gzwshop:tab:'.length);
      const valid = ['overview', 'zodiac', 'custom', 'couple'].includes(tab) ? tab : 'overview';
      const payload = roleShop.buildShowcasePayload(client, valid, interaction.guildId);

      // Nếu đang bấm trên bảng trưng bày công khai thì gửi phản hồi ẩn (ephemeral) để không làm nhảy màn hình người khác;
      // nếu là tin ephemeral của chính user từ /shop server thì update tại chỗ.
      const isEphemeralMsg = Boolean(interaction.message?.flags?.has?.(MessageFlags.Ephemeral));
      if (isEphemeralMsg) {
        return interaction.update(payload).catch(() => {});
      }
      return interaction.reply({ ...payload, flags: MessageFlags.Ephemeral }).catch(() => {});
    }
  }
};
