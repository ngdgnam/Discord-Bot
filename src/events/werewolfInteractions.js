const { MessageFlags } = require('discord.js');
const { armAutoDefer } = require('../services/interactionGuard');

module.exports = {
  name: 'interactionCreate',
  async execute(interaction, client) {
    const isComponent = interaction.isButton() || interaction.isStringSelectMenu();
    if (!isComponent || !interaction.customId.startsWith('werewolf:')) return;

    const disarm = armAutoDefer(interaction);
    try {
      await require('../services/werewolf').handleInteraction(interaction, client);
      disarm();
    } catch (error) {
      disarm();
      const code = Number(error?.code ?? error?.rawError?.code);
      if (code === 40060 || code === 10062) return;
      console.error('Lỗi khi xử lý thành phần Ma Sói:', error);
      const reply = { content: 'Không thể xử lý hành động Ma Sói. Hãy thử lại.', flags: interaction.guild ? MessageFlags.Ephemeral : undefined };
      if (interaction.replied || interaction.deferred) await interaction.followUp(reply).catch(() => {});
      else await interaction.reply(reply).catch(() => {});
    }
  }
};