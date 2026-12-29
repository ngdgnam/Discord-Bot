'use strict';

const { MessageFlags } = require('discord.js');
const { buildHelpPayload, ensureCommandIds } = require('../commands/utility/help');

function isIgnorableRace(err) {
  const code = Number(err?.code ?? err?.rawError?.code);
  return code === 40060 || code === 10062;
}

module.exports = {
  name: 'interactionCreate',
  async execute(interaction, client) {
    const isMenu = interaction.isStringSelectMenu() && interaction.customId === 'help:cat';
    const isBtn = interaction.isButton() && interaction.customId.startsWith('help:btn:');
    const isPage = interaction.isButton() && interaction.customId.startsWith('help:page:');
    if (!isMenu && !isBtn && !isPage) return;

    try {
      await ensureCommandIds(client, interaction.guild);
      let activeKey = 'overview';
      let page = 0;

      if (isMenu) {
        activeKey = interaction.values?.[0] || 'overview';
      } else if (isBtn) {
        activeKey = interaction.customId.slice('help:btn:'.length);
      } else if (isPage) {
        // format: help:page:<category>:<pageNumber>
        const rest = interaction.customId.slice('help:page:'.length);
        const lastColon = rest.lastIndexOf(':');
        if (lastColon !== -1) {
          activeKey = rest.slice(0, lastColon);
          page = Number(rest.slice(lastColon + 1)) || 0;
        }
      }

      const payload = buildHelpPayload(client, interaction.guild, activeKey, page, interaction.user?.id);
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
