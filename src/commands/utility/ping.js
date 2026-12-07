const { SlashCommandBuilder } = require('discord.js');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

module.exports = {
  cooldown: 3,
  group: 'Tiện ích',
  data: new SlashCommandBuilder()
    .setName('ping')
    .setDescription('Kiểm tra độ trễ của bot'),

  async execute(interaction) {
    await interaction.reply({ content: '🏓 Đang đo độ trễ...' });
    const sent = await interaction.fetchReply();
    const latency = sent.createdTimestamp - interaction.createdTimestamp;
    const wsPing = Math.round(interaction.client.ws.ping);

    const embed = gzwEmbed(interaction.client, {
      color: latency < 200 ? GZW_COLORS.success : latency < 500 ? GZW_COLORS.warning : GZW_COLORS.danger,
      section: 'System • Network Latency',
      title: '🏓 Pong! Trạng Thái Kết Nối',
      fields: [
        { name: '💬 Độ trễ tin nhắn', value: `\`${latency} ms\``, inline: true },
        { name: '🌐 Độ trễ Gateway', value: `\`${wsPing} ms\``, inline: true },
        { name: '⚡ Trạng thái', value: latency < 300 ? '`🟢 Mượt mà`' : '`🟡 Hơi chậm`', inline: true }
      ]
    });

    await interaction.editReply({ content: null, embeds: [embed] });
  }
};
