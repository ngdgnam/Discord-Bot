'use strict';

const { ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits, MessageFlags } = require('discord.js');
const nm = require('../services/nekoMaySystems');
const noituEngine = require('../games/noitu/engine');
const { GZW_COLORS, gzwEmbed } = require('../services/theme');

const isIgnorableRace = (err) => Boolean(err && (err.code === 40060 || err.code === 10062));

module.exports = {
  name: 'interactionCreate',
  async execute(interaction, client) {
    if (!interaction.isButton() || !interaction.guildId) return;
    const id = interaction.customId || '';
    if (!id.startsWith('nm:')) return;

    try {
      const parts = id.split(':');
      const action = parts[1];

      // Đổi món ăn nhanh (/social angi)
      if (action === 'angi') {
        const meal = parts[2] || 'all';
        const ownerId = parts[3];
        if (ownerId && interaction.user.id !== ownerId) {
          return interaction.reply({ content: '🍜 Hãy gõ `/social angi` để chọn thực đơn của riêng bạn nhé!', flags: MessageFlags.Ephemeral });
        }
        const dish = nm.pickAnGi(meal);
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`nm:angi:${meal}:${interaction.user.id}`).setLabel('Đổi Món Khác').setEmoji('🔄').setStyle(ButtonStyle.Primary)
        );
        return interaction.update({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.gold,
            section: 'Ẩm Thực GZW • Hôm Nay Ăn Gì?',
            title: dish.name,
            description: `> 😋 *${dish.note}*`
          })],
          components: [row]
        });
      }

      // Duyệt hoặc từ chối phiếu góp từ Nối Từ (/noitu-stats gop-tu)
      if (action === 'noitu_ok' || action === 'noitu_no') {
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
          return interaction.reply({ content: '⛔ Chỉ Quản trị viên mới được duyệt từ điển Nối Từ.', flags: MessageFlags.Ephemeral });
        }
        const propId = Number(parts[2]);
        const prop = nm.getNoituProposal(propId);
        if (!prop || prop.status !== 'pending') {
          return interaction.update({ components: [] });
        }

        if (action === 'noitu_ok') {
          const added = noituEngine.addCustomWord(prop.phrase);
          nm.resolveNoituProposal(propId, 'approved', interaction.user.id);
          return interaction.update({
            embeds: [gzwEmbed(client, {
              color: GZW_COLORS.success,
              section: 'Nối Từ • Đã Duyệt Từ Mới',
              title: `✅ Đã Bổ Sung: "${prop.phrase}"`,
              description: [
                `• **Người đề xuất:** <@${prop.proposedBy}>`,
                `• **Người duyệt:** <@${interaction.user.id}>`,
                added.total ? `• **Tổng kho từ hiện tại:** \`${added.total.toLocaleString('vi-VN')}\` từ` : ''
              ].filter(Boolean).join('\n')
            })],
            components: []
          });
        }

        nm.resolveNoituProposal(propId, 'rejected', interaction.user.id);
        return interaction.update({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.danger,
            section: 'Nối Từ • Từ Chối Đề Xuất',
            title: `❌ Đã Từ Chối: "${prop.phrase}"`,
            description: `• **Người đề xuất:** <@${prop.proposedBy}>\n• **Xử lý bởi:** <@${interaction.user.id}>`
          })],
          components: []
        });
      }
    } catch (err) {
      if (isIgnorableRace(err)) return;
      console.error('[nekoMayInteractions] Lỗi:', err);
    }
  }
};
