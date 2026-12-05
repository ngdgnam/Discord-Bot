const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { startHangman, renderHangman } = require('../../services/minigames');

module.exports = {
  group: 'Minigame',
  cooldown: 4,
  data: new SlashCommandBuilder()
    .setName('hangman')
    .setDescription('Chơi Đoán Chữ (Hangman) tiếng Việt & công nghệ kèm gợi ý'),
  async execute(interaction) {
    if (!interaction.inGuild()) {
      return interaction.reply({ content: '❌ Vui lòng dùng lệnh này trong server!', flags: MessageFlags.Ephemeral });
    }
    const session = startHangman(interaction.guildId, interaction.user.id);
    return interaction.reply(renderHangman(session));
  }
};
