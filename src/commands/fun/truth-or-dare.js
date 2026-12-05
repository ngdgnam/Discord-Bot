const { SlashCommandBuilder } = require('discord.js');
const { buildTruthOrDare } = require('../../services/minigames');

module.exports = {
  group: 'Giải trí',
  cooldown: 2,
  data: new SlashCommandBuilder()
    .setName('truth-or-dare')
    .setDescription('Chơi Thật hay Thách (Truth or Dare) vui nhộn cùng cả server')
    .addStringOption((opt) =>
      opt.setName('loai')
        .setDescription('Chọn Thật, Thách hoặc Ngẫu nhiên')
        .addChoices(
          { name: '🎲 Ngẫu nhiên', value: 'random' },
          { name: '🗣️ Thật (Truth)', value: 'truth' },
          { name: '🔥 Thách (Dare)', value: 'dare' }
        )
    ),
  async execute(interaction) {
    const mode = interaction.options.getString('loai') || 'random';
    return interaction.reply(buildTruthOrDare(mode));
  }
};
