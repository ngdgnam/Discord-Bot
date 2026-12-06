const { MessageFlags } = require('discord.js');
const { buildHelpPayload } = require('../commands/utility/help');

function isIgnorableRace(err) {
  const code = Number(err?.code ?? err?.rawError?.code);
  return code === 40060 || code === 10062;
}

module.exports = {
  name: 'interactionCreate',
  async execute(interaction, client) {
    const isMenu = interaction.isStringSelectMenu() && interaction.customId === 'help:cat';
    const isBtn = interaction.isButton() && interaction.customId.startsWith('help:btn:');
    if (!isMenu && !isBtn) return;

    try {
      const activeKey = isMenu
        ? (interaction.values?.[0] || 'overview')
        : interaction.customId.slice('help:btn:'.length);
      const payload = buildHelpPayload(client, interaction.guild, activeKey);
      return await interaction.update(payload);
    } catch (err) {
      if (isIgnorableRace(err)) return;
      console.error('⚠️ Lỗi helpInteractions:', err);
      if (!interaction.replied && !interaction.deferred) {
        await interaction.reply({ content: '❌ Không thể chuyển danh mục help lúc này.', flags: MessageFlags.Ephemeral }).catch(() => {});
      }
    }
  }
};
