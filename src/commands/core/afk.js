const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const afk = require('../../services/afk');

module.exports = {
  group: 'Tiện ích',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('afk')
    .setDescription('Đặt trạng thái AFK cho bản thân')
    .addStringOption((o) => o.setName('ly-do').setDescription('Lý do AFK').setRequired(false).setMaxLength(100))
    .addBooleanOption((o) => o.setName('toan-cuc').setDescription('AFK trên toàn bộ server có bot hay chỉ server này (mặc định: chỉ server này)').setRequired(false))
    .addBooleanOption((o) => o.setName('im-lang').setDescription('Chỉ mình bạn thấy phản hồi của lệnh này (mặc định: không)').setRequired(false)),

  async execute(interaction) {
    const reason = interaction.options.getString('ly-do')?.trim() || null;
    const isGlobal = interaction.options.getBoolean('toan-cuc') === true;
    const silent = interaction.options.getBoolean('im-lang') === true;

    const row = afk.setAfk(interaction.guildId, interaction.user.id, reason, isGlobal);
    const name = interaction.member?.displayName || interaction.user.globalName || interaction.user.username;
    return interaction.reply({
      embeds: [afk.buildSetEmbed(interaction.client, {
        name,
        avatar: interaction.user.displayAvatarURL?.({ size: 256 }),
        row
      })],
      allowedMentions: { parse: [] },
      ...(silent ? { flags: MessageFlags.Ephemeral } : {})
    });
  }
};
