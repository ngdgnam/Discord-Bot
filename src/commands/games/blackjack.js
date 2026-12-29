const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { startBlackjack, renderBlackjack } = require('../../services/minigames');
const gzw = require('../../config/core');

module.exports = {
  group: 'Minigame',
  cooldown: 4,
  data: new SlashCommandBuilder()
    .setName('blackjack')
    .setDescription('Chơi Xì Dách (Blackjack 21) với nút Rút bài / Dằn bài')
    .addIntegerOption((opt) =>
      opt.setName('cuoc')
        .setDescription('Số GZW Coin muốn cược (0 = chơi miễn phí, tối đa 1.000.000.000)')
        .setMinValue(0)
        .setMaxValue(1000000000)
    ),
  async execute(interaction) {
    if (!interaction.inGuild()) {
      return interaction.reply({ content: '❌ Vui lòng dùng lệnh này trong server!', flags: MessageFlags.Ephemeral });
    }

    const bet = interaction.options.getInteger('cuoc') ?? 0;
    const res = startBlackjack(interaction.guildId, interaction.user.id, bet);
    if (res.error === 'NO_COINS') {
      return interaction.reply({
        content: `❌ Bạn chỉ có **${res.balance}** ${gzw.currency.emoji}, không đủ để cược **${bet}** ${gzw.currency.emoji}!`,
        flags: MessageFlags.Ephemeral
      });
    }

    return interaction.reply(renderBlackjack(res.session));
  }
};
