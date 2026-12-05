const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { startCaro, renderCaro } = require('../../services/minigames');

module.exports = {
  group: 'Minigame',
  cooldown: 4,
  data: new SlashCommandBuilder()
    .setName('caro')
    .setDescription('Chơi Cờ Caro 3x3 bằng nút bấm (đấu với Bot AI hoặc rủ bạn bè)')
    .addUserOption((opt) =>
      opt.setName('doi-thu').setDescription('Tag người muốn thách đấu (bỏ trống để đấu với Bot AI)')
    ),
  async execute(interaction) {
    if (!interaction.inGuild()) {
      return interaction.reply({ content: '❌ Vui lòng dùng lệnh này trong server!', flags: MessageFlags.Ephemeral });
    }

    const opponent = interaction.options.getUser('doi-thu');
    if (opponent && opponent.id === interaction.user.id) {
      return interaction.reply({ content: '❌ Bạn không thể tự thách đấu chính mình!', flags: MessageFlags.Ephemeral });
    }
    if (opponent && opponent.bot) {
      return interaction.reply({ content: '❌ Để đấu với Bot AI, hãy bỏ trống tuỳ chọn `@doi-thu`!', flags: MessageFlags.Ephemeral });
    }

    const session = startCaro(interaction.guildId, interaction.user.id, opponent ? opponent.id : null);
    return interaction.reply(renderCaro(session));
  }
};
