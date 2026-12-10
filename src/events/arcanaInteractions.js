'use strict';

const { EmbedBuilder, MessageFlags } = require('discord.js');
const arcana = require('../services/arcana');

const isIgnorableRace = (err) => Boolean(err && (err.code === 40060 || err.code === 10062));

module.exports = {
  name: 'interactionCreate',
  async execute(interaction) {
    if (!interaction.isButton() || !interaction.guildId) return;
    const id = interaction.customId || '';
    if (!id.startsWith('arcana:')) return;

    try {
      const parts = id.split(':');
      const action = parts[1];
      const challengerId = parts[2];
      const targetId = parts[3];
      const tarotId = parts[4];

      if (interaction.user.id !== targetId) {
        return interaction.reply({ content: '❌ Chỉ người được thách đấu mới có thể bấm nút này!', flags: MessageFlags.Ephemeral });
      }

      if (action === 'duel_decline') {
        return interaction.update({
          content: `✖️ <@${targetId}> đã từ chối lời thách đấu tranh đoạt \`${tarotId}\` của <@${challengerId}>.`,
          embeds: [],
          components: []
        });
      }

      if (action === 'duel_accept') {
        const res = arcana.duelForCard(interaction.guildId, challengerId, targetId, tarotId);
        if (res.error === 'TARGET_PROTECTED') {
          return interaction.update({
            content: `🛡️ <@${targetId}> đang trong thời gian bảo hộ sau mất Tarot (**còn ${res.waitHours} giờ**).`,
            embeds: [],
            components: []
          });
        }
        if (res.error) {
          return interaction.update({ content: '❌ Không thể thực hiện Arcana Duel lúc này.', embeds: [], components: [] });
        }
        const winnerId = res.challengerWon ? challengerId : targetId;
        const embed = new EmbedBuilder()
          .setColor(res.challengerWon ? 0xdc2626 : 0x22c55e)
          .setTitle(`⚔️ Kết Quả Arcana Duel — ${res.meta.numeral} · ${res.meta.vi}`)
          .setDescription([
            `⚡ <@${challengerId}>: **${res.powerA}** lực chiến`,
            `🛡️ <@${targetId}>: **${res.powerB}** lực chiến`,
            '',
            res.challengerWon
              ? `🏆 <@${winnerId}> chiến thắng và đoạt được bản gốc **${res.meta.vi}** (\`${tarotId}\`)!`
              : `🛡️ <@${targetId}> bảo vệ thành công lá bài **${res.meta.vi}** (\`${tarotId}\`)!`
          ].join('\n'));
        return interaction.update({ content: null, embeds: [embed], components: [] });
      }
    } catch (err) {
      if (isIgnorableRace(err)) return;
      console.error('[arcanaInteractions] Lỗi:', err);
    }
  }
};
