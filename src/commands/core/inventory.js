'use strict';

const {
  SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ComponentType, MessageFlags
} = require('discord.js');
const eco = require('../../database/economy');
const gzw = require('../../config/core');
const tiko = require('../../services/tikoSystems');
const { colorFor } = require('../../services/coreUi');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

const fmt = (n) => Number(n || 0).toLocaleString('vi-VN');

function buildView(gid, uid) {
  const wallet = eco.getWallet(gid, uid);
  const inv = eco.getInventory(gid, uid);
  const bag = tiko.ensureTikoBag(gid, uid);
  const equippedTitle = wallet.equippedTitle && eco.findItem(wallet.equippedTitle);
  const equippedFrame = wallet.equippedFrame && eco.findItem(wallet.equippedFrame);

  const embed = new EmbedBuilder()
    .setColor(colorFor(wallet))
    .setTitle('🎒 Kho đồ & Vật phẩm')
    .addFields(
      { name: 'Đang trang bị', value: `Danh hiệu: ${equippedTitle ? `${equippedTitle.emoji} ${equippedTitle.name}` : '—'}\nKhung: ${equippedFrame ? `${equippedFrame.emoji} ${equippedFrame.name}` : '—'}`, inline: true },
      { name: 'Vật phẩm đặc biệt', value: `🥠 Bánh Quy May Mắn: **${bag.fortuneCookies}**\n🎁 Rương Kho Báu: **${bag.lootboxes}**\n✨ Điểm Aura: **${fmt(bag.auraPoints)}**`, inline: true },
      { name: `Vật phẩm trang trí (${inv.length})`, value: inv.length ? inv.map((r) => `${r.item.emoji} ${r.item.name}`).join('\n') : 'Trống. Ghé `/shop` nhé.' }
    )
    .setFooter({ text: 'Dùng /inventory fortune · /inventory lootbox · /inventory aura để sử dụng!' });

  const equippable = inv.filter((r) => ['title', 'frame'].includes(r.item.type));
  const components = [];
  if (equippable.length) {
    components.push(new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder().setCustomId('inv_equip').setPlaceholder('Chọn để trang bị')
        .addOptions(equippable.map((r) => ({ label: r.item.name, value: r.item.id, emoji: r.item.emoji, description: r.item.type === 'title' ? 'Danh hiệu' : 'Khung hồ sơ' })))
    ));
    components.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('inv_unequip_title').setLabel('Gỡ danh hiệu').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('inv_unequip_frame').setLabel('Gỡ khung').setStyle(ButtonStyle.Secondary)
    ));
  }
  return { embeds: [embed], components };
}

module.exports = {
  group: 'GZW CORE',
  cooldown: 4,
  data: new SlashCommandBuilder()
    .setName('inventory')
    .setDescription('Kho đồ, mở Bánh Quy May Mắn, mở Rương Kho Báu & tặng quà Aura')
    .setDMPermission(false)
    .addSubcommand((s) => s.setName('view').setDescription('Xem & trang bị vật phẩm trong kho đồ của bạn'))
    .addSubcommand((s) => s.setName('fortune').setDescription('Mở Bánh Quy May Mắn nhận lời tiên tri & thưởng Zeus Coin / Aura')
      .addBooleanOption((o) => o.setName('mua-neu-het').setDescription(`Tự mua nếu đã hết bánh (${tiko.FORTUNE_COOKIE_PRICE} Coin/bánh)`)))
    .addSubcommand((s) => s.setName('lootbox').setDescription('Mở Rương Kho Báu (Common → Mythic) nhận thưởng lớn')
      .addBooleanOption((o) => o.setName('mua-neu-het').setDescription(`Tự mua nếu chưa có rương (${tiko.LOOTBOX_PRICE} Coin/rương)`)))
    .addSubcommand((s) => s.setName('aura').setDescription('Tặng quà Aura cho thành viên khác để tăng điểm Hào Quang')
      .addUserOption((o) => o.setName('user').setDescription('Người nhận quà Aura').setRequired(true))
      .addStringOption((o) => o.setName('goi-qua').setDescription('Chọn gói quà Aura').setRequired(true)
        .addChoices(...Object.values(tiko.AURA_GIFTS).map((g) => ({
          name: `${g.emoji} ${g.name} (${g.cost} Coin → +${g.aura} Aura)`,
          value: g.id
        }))))),

  async execute(interaction) {
    const gid = interaction.guild.id;
    const uid = interaction.user.id;
    const sub = interaction.options.getSubcommand();

    if (sub === 'fortune') {
      const buyIfEmpty = interaction.options.getBoolean('mua-neu-het') || false;
      const res = tiko.openFortuneCookie(gid, uid, { buyIfEmpty });
      if (!res.ok) return interaction.reply({ content: `🥠 ${res.error}`, flags: MessageFlags.Ephemeral });

      const rewards = [`+${fmt(res.bonusCoin)} ${gzw.currency.emoji}`];
      if (res.bonusAura) rewards.push(`+${res.bonusAura} ✨ Aura`);
      if (res.bonusBox) rewards.push(`+${res.bonusBox} 🎁 Rương Kho Báu`);

      const embed = gzwEmbed(interaction.client, {
        color: GZW_COLORS.gold,
        section: 'GZW Fortune Cookie',
        title: '🥠 Bánh Quy May Mắn Của Bạn',
        description: `> *"${res.quote}"*\n\n🎁 **Lộc đi kèm:** **${rewards.join(' · ')}**`,
        footer: `Còn lại: ${res.remainingCookies} bánh quy • Nhận miễn phí mỗi 6 giờ`
      });
      return interaction.reply({ embeds: [embed] });
    }

    if (sub === 'lootbox') {
      const buyIfEmpty = interaction.options.getBoolean('mua-neu-het') || false;
      const res = tiko.openLootbox(gid, uid, { buyIfEmpty });
      if (!res.ok) return interaction.reply({ content: `🎁 ${res.error}`, flags: MessageFlags.Ephemeral });

      const embed = gzwEmbed(interaction.client, {
        color: res.tier.color,
        section: 'GZW Lootbox • Mở Rương Kho Báu',
        title: `${res.tier.emoji} Rương ${res.tier.name}!`,
        description: [
          `💰 **Zeus Coin:** **+${fmt(res.coins)}** ${gzw.currency.emoji}`,
          `🥠 **Bánh Quy May Mắn:** **+${res.cookies}**`,
          `✨ **Điểm Aura:** **+${res.aura}**`
        ].join('\n'),
        footer: `Còn lại: ${res.remainingBoxes} rương kho báu`
      });
      return interaction.reply({ embeds: [embed] });
    }

    if (sub === 'aura') {
      const target = interaction.options.getUser('user', true);
      if (target.bot) return interaction.reply({ content: '❌ Không thể tặng quà Aura cho bot!', flags: MessageFlags.Ephemeral });
      const giftId = interaction.options.getString('goi-qua', true);
      const res = tiko.sendAuraGift(gid, uid, target.id, giftId);
      if (!res.ok) return interaction.reply({ content: `❌ ${res.error}`, flags: MessageFlags.Ephemeral });

      const embed = gzwEmbed(interaction.client, {
        color: GZW_COLORS.primary,
        section: 'GZW Aura Gift',
        title: `${res.gift.emoji} Quà Hào Quang Đã Được Gửi!`,
        thumbnail: target.displayAvatarURL?.({ size: 256 }),
        description: `<@${uid}> vừa tặng **${res.gift.emoji} ${res.gift.name}** cho <@${target.id}>!`,
        fields: [
          { name: '✨ Aura cộng thêm', value: `**+${res.gift.aura}** Aura`, inline: true },
          { name: '🌟 Tổng Aura người nhận', value: `**${fmt(res.receiverAura)}** Aura`, inline: true }
        ]
      });
      return interaction.reply({ embeds: [embed], allowedMentions: { users: [target.id] } });
    }

    // sub === 'view'
    await interaction.reply({ ...buildView(gid, uid), flags: MessageFlags.Ephemeral });
    const message = await interaction.fetchReply();
    const collector = message.createMessageComponentCollector({ filter: (i) => i.user.id === uid, time: 90000 });

    collector.on('collect', async (i) => {
      if (i.componentType === ComponentType.StringSelect && i.customId === 'inv_equip') eco.equip(gid, uid, i.values[0]);
      if (i.customId === 'inv_unequip_title') eco.unequip(gid, uid, 'title');
      if (i.customId === 'inv_unequip_frame') eco.unequip(gid, uid, 'frame');
      await i.update(buildView(gid, uid));
    });
    collector.on('end', () => interaction.editReply({ components: [] }).catch(() => {}));
  }
};
