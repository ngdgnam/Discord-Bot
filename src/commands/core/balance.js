const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const eco = require('../../database/economy');
const { coin, colorFor } = require('../../services/coreUi');
const gzw = require('../../config/core');
const vndTiers = require('../../services/vndTiers');

module.exports = {
  group: 'GZW CORE',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('balance')
    .setDescription('Xem số dư tiền ảo (Coin & vnđ dịch vụ)')
    .addUserOption((o) => o.setName('user').setDescription('Thành viên muốn xem')),

  async execute(interaction) {
    const target = interaction.options.getUser('user') || interaction.user;
    const w = eco.getWallet(interaction.guild.id, target.id);
    const vnd = vndTiers.getVndWallet(interaction.guild.id, target.id);
    const tier = vndTiers.getTierForAmount(vnd.balanceVnd);

    const embed = new EmbedBuilder()
      .setColor(colorFor(w))
      .setAuthor({ name: target.username, iconURL: target.displayAvatarURL() })
      .setTitle(`${gzw.currency.emoji} Số dư: ${coin(w.balance)}`)
      .addFields(
        { name: '💵 Số dư dịch vụ (vnđ)', value: `**\`${vndTiers.formatVndCurrency(vnd.balanceVnd)}\`**`, inline: true },
        { name: '👑 Hạng Buyer', value: tier ? `${tier.emoji} **${tier.name}**` : '`Chưa đạt hạng`', inline: true }
      )
      .setFooter({ text: 'Dùng /daily, /quests, /hunt để kiếm Coin • /store my-stats để xem chi tiết vnđ' });
    await interaction.reply({ embeds: [embed] });
  }
};
