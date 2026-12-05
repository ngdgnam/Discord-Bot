const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { startMemory, renderMemory } = require('../../services/minigames');

module.exports = {
  group: 'Minigame',
  cooldown: 4,
  data: new SlashCommandBuilder()
    .setName('memory')
    .setDescription('Lật thẻ 4x4 (16 ô) tìm các cặp emoji giống nhau'),
  async execute(interaction) {
    if (!interaction.inGuild()) {
      return interaction.reply({ content: '❌ Vui lòng dùng lệnh này trong server!', flags: MessageFlags.Ephemeral });
    }
    const session = startMemory(interaction.guildId, interaction.user.id);
    return interaction.reply(renderMemory(session));
  }
};
