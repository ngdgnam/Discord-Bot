'use strict';

const { MessageFlags } = require('discord.js');
const { armAutoDefer } = require('../services/interactionGuard');
const music = require('../services/music');

module.exports = {
  name: 'interactionCreate',
  async execute(interaction) {
    if (!interaction.guildId) return;

    if (interaction.isButton() && interaction.customId.startsWith('music:')) {
      const disarm = armAutoDefer(interaction);
      try {
        await music.handleMusicButton(interaction);
        disarm();
      } catch (err) {
        disarm();
        const code = Number(err?.code ?? err?.rawError?.code);
        if (code === 10062 || code === 40060) return;
        console.error('⚠️ [music-button]', err.message);
        const msg = { content: '❌ Không thể thực hiện thao tác nhạc.', flags: MessageFlags.Ephemeral };
        if (interaction.replied || interaction.deferred) await interaction.followUp(msg).catch(() => {});
        else await interaction.reply(msg).catch(() => {});
      }
    }
  }
};
