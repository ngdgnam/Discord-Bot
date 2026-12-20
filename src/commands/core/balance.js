const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const eco = require('../../database/economy');
const { coin, colorFor } = require('../../services/coreUi');
const gzw = require('../../config/core');
const vndTiers = require('../../services/vndTiers');
const tiko = require('../../services/tikoSystems');

module.exports = {
  group: 'GZW CORE',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('balance')
    .setDescription('Xem số dư, Tổng Tài Sản (Net Worth), Aura & vnđ dịch vụ')
    .addUserOption((o) => o.setName('user').setDescription('Thành viên muốn xem')),

  async execute(interaction) {
    const target = interaction.options.getUser('user') || interaction.user;
    const w = eco.getWallet(interaction.guild.id, target.id);
    const vnd = vndTiers.getVndWallet(interaction.guild.id, target.id);
    const tier = vndTiers.getTierForAmount(vnd.balanceVnd);
    const nw = tiko.computeNetWorth(interaction.guild.id, target.id);

    const embed = new EmbedBuilder()
      .setColor(colorFor(w))
      .setAuthor({ name: target.username, iconURL: target.displayAvatarURL() })
      .setTitle(`${gzw.currency.emoji} Số dư: ${coin(w.balance)}`)
      .addFields(
        { name: '💎 Tổng Tài Sản (Net Worth)', value: `**${coin(nw.total)}**`, inline: true },
        { name: '✨ Điểm Aura', value: `**${nw.auraPoints.toLocaleString('vi-VN')}** Aura`, inline: true },
        { name: '🎒 Quà trong túi', value: `🥠 **${nw.fortuneCookies}** · 🎁 **${nw.lootboxes}**`, inline: true },
        { name: '💵 Số dư dịch vụ (vnđ)', value: `**\`${vndTiers.formatVndCurrency(vnd.balanceVnd)}\`**`, inline: true },
        { name: '👑 Hạng Buyer', value: tier ? `${tier.emoji} **${tier.name}**` : '`Chưa đạt hạng`', inline: true }
      )
      .setFooter({ text: 'Dùng /explore farm, /inventory fortune, /daily để gia tăng tài sản!' });
    await interaction.reply({ embeds: [embed] });
  }
};
