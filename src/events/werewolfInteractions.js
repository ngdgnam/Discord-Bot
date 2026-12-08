'use strict';

const { MessageFlags } = require('discord.js');

module.exports = {
  name: 'interactionCreate',
  async execute(interaction, client) {
    const isComponent = interaction.isButton() || interaction.isStringSelectMenu();
    if (!isComponent || !interaction.customId.startsWith('werewolf:')) return;

    try {
      await require('../services/werewolf').handleInteraction(interaction, client);
    } catch (error) {
      const code = Number(error?.code ?? error?.rawError?.code);
      if (code === 40060 || code === 10062) return;
      console.error('Lỗi khi xử lý thành phần Ma Sói:', error);
      const reply = {
        content: '❌ Không thể xử lý hành động Ma Sói lúc này. Hãy thử lại!',
        flags: interaction.guild ? MessageFlags.Ephemeral : undefined
      };
      if (interaction.deferred && !interaction.replied) {
        await interaction.editReply({ content: reply.content }).catch(() => {});
      } else if (interaction.replied) {
        await interaction.followUp(reply).catch(() => {});
      } else {
        await interaction.reply(reply).catch(() => {});
      }
    }
  }
};
