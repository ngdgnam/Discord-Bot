const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { startFishing, renderFishingCast, renderFishBag } = require('../../services/minigames');

module.exports = {
  group: 'Minigame',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('fishing')
    .setDescription('Câu cá chill kiếm GZW Coin và sưu tầm cá hiếm')
    .addSubcommand((sub) =>
      sub.setName('cast').setDescription('Thả cần câu và giật theo tín hiệu phao')
    )
    .addSubcommand((sub) =>
      sub.setName('bag').setDescription('Xem túi cá đã câu được và bán lấy GZW Coin')
    ),
  async execute(interaction) {
    if (!interaction.inGuild()) {
      return interaction.reply({ content: '❌ Vui lòng dùng lệnh này trong server!', flags: MessageFlags.Ephemeral });
    }

    const sub = interaction.options.getSubcommand();
    if (sub === 'bag') {
      const displayName = interaction.member?.displayName || interaction.user.username;
      return interaction.reply(renderFishBag(interaction.guildId, interaction.user.id, displayName));
    }

    const session = startFishing(interaction.guildId, interaction.user.id);
    return interaction.reply(renderFishingCast(session));
  }
};
