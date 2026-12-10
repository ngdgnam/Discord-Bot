const { MessageFlags } = require('discord.js');
const quote = require('../services/quote');

module.exports = {
  name: 'interactionCreate',
  async execute(interaction) {
    if (!(interaction.isButton() || interaction.isStringSelectMenu()) || !interaction.customId.startsWith('quote:')) return;
    try {
      await quote.handleComponent(interaction);
    } catch (err) {
      const code = Number(err?.code ?? err?.rawError?.code);
      if (code === 40060 || code === 10062 || code === 10008) return;
      console.error('⚠️ Lỗi quoteInteractions:', err);
      const payload = { content: '❌ Không cập nhật được quote lúc này.', flags: MessageFlags.Ephemeral };
      if (interaction.replied || interaction.deferred) await interaction.followUp(payload).catch(() => {});
      else await interaction.reply(payload).catch(() => {});
    }
  }
};
