'use strict';

const { MessageFlags } = require('discord.js');
const tarot = require('../services/tarot');

const isIgnorableRace = (err) => Boolean(err && (err.code === 40060 || err.code === 10062));

module.exports = {
  name: 'interactionCreate',
  async execute(interaction) {
    if (!interaction.isButton() || !interaction.guildId) return;
    const id = interaction.customId || '';
    if (!id.startsWith('tarot:')) return;

    try {
      const parts = id.split(':');
      const action = parts[1];

      if (action === 'detail') {
        const readingId = Number(parts[2]);
        const deepMode = parts[3] === '1';
        const reading = tarot.getReadingById(readingId);
        if (!reading) {
          return interaction.reply({ content: '❌ Không tìm thấy phiên trải bài này.', flags: MessageFlags.Ephemeral });
        }
        await interaction.deferUpdate();
        const verdict = reading.spread === 'yesno' && reading.draws[0]
          ? tarot.computeYesNoVerdict(reading.draws[0].card, reading.draws[0].reversed)
          : null;
        const payload = tarot.buildReadingPayload({
          readingId: reading.id,
          spreadKey: tarot.SPREADS[reading.spread] ? reading.spread : 'one',
          title: tarot.SPREADS[reading.spread]?.name || (reading.spread === 'yesno' ? '⚖️ Tarot Có Hay Không' : '🌟 Tarot Hôm Nay'),
          question: reading.question,
          draws: reading.draws,
          user: interaction.user,
          deepMode,
          yesNoVerdict: verdict
        });
        return interaction.editReply({ ...payload, attachments: [] });
      }

      if (action === 'redraw') {
        const spreadKey = parts[2] || 'three';
        const spread = tarot.SPREADS[spreadKey] || tarot.SPREADS.three;
        await interaction.deferReply();
        const rawDraws = tarot.drawCards(spread.count, { allowReversed: true });
        const draws = rawDraws.map((d, idx) => ({
          ...d,
          positionLabel: spread.positions[idx] || `Lá ${idx + 1}`
        }));
        const readingId = tarot.saveReading(interaction.guildId, interaction.user.id, { spread: spread.id, draws });
        const payload = tarot.buildReadingPayload({
          readingId,
          spreadKey: spread.id,
          title: spread.name,
          draws,
          user: interaction.user,
          deepMode: spread.count === 1
        });
        return interaction.editReply(payload);
      }
    } catch (err) {
      if (isIgnorableRace(err)) return;
      console.error('⚠️  Lỗi tarotInteractions:', err);
      if (!interaction.replied && !interaction.deferred) {
        await interaction.reply({ content: '❌ Có lỗi khi xử lý bài Tarot. Hãy thử lại!', flags: MessageFlags.Ephemeral }).catch(() => {});
      }
    }
  }
};
