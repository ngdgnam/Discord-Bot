const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const config = require('../../config/config');

module.exports = {
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('help')
    .setDescription('Xem danh sách lệnh của bot'),

  async execute(interaction, client) {
    const byFolder = {};
    for (const [, cmd] of client.commands) {
      const group = cmd.group || 'Khác';
      byFolder[group] = byFolder[group] || [];
      byFolder[group].push(`\`/${cmd.data.name}\` — ${cmd.data.description}`);
    }

    const embeds = [];
    let current = new EmbedBuilder()
      .setColor(config.colors.primary)
      .setTitle('📖 Danh sách lệnh')
      .setDescription(`Tổng cộng ${client.commands.size} lệnh khả dụng.`);
    let charCount = 60;

    const pushField = (name, value) => {
      if (charCount + name.length + value.length > 5500 || current.data.fields?.length >= 25) {
        embeds.push(current);
        current = new EmbedBuilder().setColor(config.colors.primary);
        charCount = 0;
      }
      current.addFields({ name, value });
      charCount += name.length + value.length;
    };

    for (const [group, list] of Object.entries(byFolder)) {
      let chunk = '';
      let part = 1;
      for (const line of list) {
        if (chunk.length + line.length + 1 > 1000) {
          pushField(part === 1 ? group : `${group} (tiếp)`, chunk);
          chunk = line;
          part++;
        } else {
          chunk = chunk ? `${chunk}\n${line}` : line;
        }
      }
      if (chunk) pushField(part === 1 ? group : `${group} (tiếp)`, chunk);
    }
    embeds.push(current);

    await interaction.reply({ embeds: embeds.slice(0, 10), flags: MessageFlags.Ephemeral });
  }
};
