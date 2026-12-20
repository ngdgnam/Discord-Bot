'use strict';

const { MessageFlags } = require('discord.js');
const jade = require('../services/jadeCutting');
const gzw = require('../config/core');
const { gzwEmbed } = require('../services/theme');

const isIgnorableRace = (err) => Boolean(err && (err.code === 40060 || err.code === 10062));
const fmt = (n) => Number(n || 0).toLocaleString('vi-VN');

module.exports = {
  name: 'interactionCreate',
  async execute(interaction, client) {
    if (!interaction.isButton() || !interaction.guildId) return;
    const id = interaction.customId || '';
    if (!id.startsWith('jade:cut:')) return;

    try {
      const [, , sessionId, modeId] = id.split(':');
      const res = await jade.cutSessionStone(sessionId, interaction.user.id, modeId);

      if (!res.ok) {
        return interaction.reply({
          content: res.error || '❌ Không thể thực hiện cắt phôi lúc này.',
          flags: MessageFlags.Ephemeral
        });
      }

      await interaction.update(jade.buildCutResultPayload(client, interaction.guild, res));

      // Nổ Đế Vương Lục (x10) -> thông báo chúc mừng toàn server ngay tại kênh!
      if (res.outcome.announceAll) {
        const announceEmbed = gzwEmbed(client, {
          color: 0x22c55e,
          section: `${interaction.guild.name} • ĐẠI BẠO ĐỔ THẠCH`,
          title: '👑 NỔ HŨ ĐẾ VƯƠNG LỤC (x10)! 👑',
          thumbnail: interaction.user.displayAvatarURL({ size: 256 }),
          description: [
            `🎉 Chúc mừng <@${interaction.user.id}> vừa dùng **${res.mode.emoji} ${res.mode.label}** chẻ phôi **${res.stone.emoji} ${res.stone.name}** và nổ **👑 ĐẾ VƯƠNG LỤC x10**!`,
            '',
            `💰 **Tiền thưởng đổ về ví:** **+${fmt(res.payout)}** ${gzw.currency.emoji}`
          ].join('\n'),
          footer: 'Vua Đổ Thạch GZW • Dùng /games muaphoi để thử vận may!'
        });
        await interaction.followUp({
          content: `🚨 👑 **TOÀN SERVER CHÚC MỪNG <@${interaction.user.id}> NỔ ĐẾ VƯƠNG LỤC +${fmt(res.payout)} ${gzw.currency.emoji}!**`,
          embeds: [announceEmbed],
          allowedMentions: { users: [interaction.user.id] }
        }).catch(() => {});
      }
    } catch (err) {
      if (isIgnorableRace(err)) return;
      console.error('⚠️ [jadeInteractions]', err?.message || err);
    }
  }
};
