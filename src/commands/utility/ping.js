const { SlashCommandBuilder } = require('discord.js');
const db = require('../../database/db');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

module.exports = {
  cooldown: 2,
  group: 'Tiện ích',
  data: new SlashCommandBuilder()
    .setName('ping')
    .setDescription('Kiểm tra tốc độ phản hồi của bot & hệ thống'),

  async execute(interaction) {
    const t0 = performance.now();
    let dbMs = 0;
    try {
      db.prepare('SELECT 1').get();
      dbMs = Math.max(0.1, performance.now() - t0);
    } catch {
      dbMs = -1;
    }

    const apiMs = Math.max(1, Date.now() - (interaction.createdTimestamp || Date.now()));
    const rawWs = Math.round(interaction.client.ws.ping);
    const wsText = rawWs >= 0 ? `\`${rawWs} ms\`` : '`Đang đồng bộ`';
    const isHealthy = apiMs < 400 && (rawWs < 0 || rawWs < 300);

    const embed = gzwEmbed(interaction.client, {
      color: isHealthy ? GZW_COLORS.success : apiMs < 900 ? GZW_COLORS.warning : GZW_COLORS.danger,
      section: 'System • Network Latency',
      title: '🏓 Pong! Tốc Độ Phản Hồi',
      fields: [
        { name: '⚡ Phản hồi lệnh', value: `\`${apiMs} ms\``, inline: true },
        { name: '🌐 Gateway Ping', value: wsText, inline: true },
        { name: '💾 Database', value: dbMs >= 0 ? `\`${dbMs.toFixed(1)} ms\`` : '`Lỗi`', inline: true }
      ]
    });

    return interaction.reply({ embeds: [embed] });
  }
};
