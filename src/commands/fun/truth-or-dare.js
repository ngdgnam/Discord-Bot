const { SlashCommandBuilder } = require('discord.js');
const { buildTruthOrDare } = require('../../services/minigames');
const { pickDiscussionTopic } = require('../../services/tikoSystems');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

module.exports = {
  group: 'Giải trí',
  cooldown: 2,
  data: new SlashCommandBuilder()
    .setName('truth-or-dare')
    .setDescription('Chơi Thật hay Thách (Truth/Dare) hoặc lấy Chủ đề thảo luận (Topic) sôi nổi')
    .addStringOption((opt) =>
      opt.setName('loai')
        .setDescription('Chọn Thật, Thách, Chủ đề thảo luận hoặc Ngẫu nhiên')
        .addChoices(
          { name: '🎲 Ngẫu nhiên', value: 'random' },
          { name: '🗣️ Thật (Truth)', value: 'truth' },
          { name: '🔥 Thách (Dare)', value: 'dare' },
          { name: '💬 Chủ đề thảo luận (Topic)', value: 'topic' }
        )
    ),
  async execute(interaction) {
    const mode = interaction.options.getString('loai') || 'random';
    if (mode === 'topic') {
      const topic = pickDiscussionTopic();
      return interaction.reply({
        embeds: [gzwEmbed(interaction.client, {
          color: GZW_COLORS.info,
          section: 'GZW Topic • Khuấy Động Kênh Chat',
          title: '💬 Chủ Đề Thảo Luận Hôm Nay',
          description: `> **${topic}**`,
          footer: `Gợi ý bởi ${interaction.user.username}`
        })]
      });
    }
    return interaction.reply(buildTruthOrDare(mode));
  }
};
