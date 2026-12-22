'use strict';

const {
  SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  StringSelectMenuBuilder, ComponentType, PermissionFlagsBits, ChannelType, MessageFlags
} = require('discord.js');
const eco = require('../../database/economy');
const { coin, colorFor } = require('../../services/coreUi');
const gzw = require('../../config/core');
const safety = require('../../database/safety');
const roleShop = require('../../services/roleShop');
const { isSuper } = require('../../services/superAdmin');

const TYPE_LABEL = { title: 'Danh hiệu', frame: 'Khung hồ sơ', badge: 'Huy hiệu sưu tầm' };

const SHOWCASE_CHOICES = [
  { name: '✨ Bảng Tương Tác (có nút chuyển tab)', value: 'overview' },
  { name: '🛍️ Trọn Bộ 3 Bảng Trưng Bày (Cung + Custom + Đôi)', value: 'full' },
  { name: '♈ Chỉ Bảng Role Cung Hoàng Đạo (20K)', value: 'zodiac' },
  { name: '💎 Chỉ Bảng Custom Role (25K / 30K)', value: 'custom' },
  { name: '💞 Chỉ Bảng Role Đôi Thần Thoại (35K)', value: 'couple' }
];

function buildCoinShop(gid, uid) {
  const wallet = eco.getWallet(gid, uid);
  const embed = new EmbedBuilder()
    .setColor(colorFor(wallet))
    .setTitle('🛒 Cửa hàng tiền ảo GZW Coin')
    .setDescription(`Số dư của bạn: **${coin(wallet.balance)}**\nChỉ bán vật phẩm **trang trí**. Thành tích và quyền hạn không có trong shop.`);

  for (const type of Object.keys(TYPE_LABEL)) {
    const items = gzw.shop.filter((i) => i.type === type);
    if (!items.length) continue;
    embed.addFields({
      name: TYPE_LABEL[type],
      value: items.map((i) => `${i.emoji} **${i.name}** — ${eco.owns(gid, uid, i.id) ? '✅ đã sở hữu' : coin(i.price)}`).join('\n')
    });
  }

  const buyable = gzw.shop.filter((i) => !eco.owns(gid, uid, i.id)).slice(0, 25);
  const components = [];
  if (buyable.length) {
    components.push(new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId('shop_select')
        .setPlaceholder('Chọn vật phẩm muốn mua bằng tiền ảo')
        .addOptions(buyable.map((i) => ({ label: `${i.name} — ${i.price} tiền ảo`, value: i.id, emoji: i.emoji, description: i.desc })))
    ));
  } else {
    embed.setFooter({ text: 'Bạn đã sở hữu toàn bộ vật phẩm hiện có 🎉' });
  }
  return { embeds: [embed], components };
}

module.exports = {
  group: 'GZW CORE',
  cooldown: 5,
  data: new SlashCommandBuilder()
    .setName('shop')
    .setDescription('Shop Server GZW (Role Cung Hoàng Đạo, Custom Role, Role Đôi), Trưng bày hàng & Coin Shop')
    .setDMPermission(false)
    .addSubcommand((s) => s
      .setName('server')
      .setDescription('Xem gian hàng Role Server GZW (Cung Hoàng Đạo 20K, Custom Role 25K-30K, Role Đôi 35K)')
      .addStringOption((o) => o
        .setName('danh-muc')
        .setDescription('Mở trực tiếp danh mục bạn muốn xem')
        .addChoices(
          { name: '🏠 Tổng quan Gian hàng', value: 'overview' },
          { name: '♈ Role Cung Hoàng Đạo (20K)', value: 'zodiac' },
          { name: '✨ Custom Role (25K / 30K)', value: 'custom' },
          { name: '💞 Role Đôi Thần Thoại (35K)', value: 'couple' }
        )))
    .addSubcommand((s) => s
      .setName('showcase')
      .setDescription('(Quản trị) Đăng bảng Trưng Bày Gian Hàng GZW cực đẹp vào kênh bán hàng')
      .addStringOption((o) => o
        .setName('kieu')
        .setDescription('Kiểu bảng trưng bày muốn đăng (mặc định: Trọn bộ 3 bảng)')
        .addChoices(...SHOWCASE_CHOICES))
      .addChannelOption((o) => o
        .setName('kenh')
        .setDescription('Kênh đăng bảng trưng bày (bỏ trống = kênh hiện tại)')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)))
    .addSubcommand((s) => s
      .setName('coin')
      .setDescription('Mở GZW Coin Shop (mua danh hiệu, khung hồ sơ, huy hiệu bằng tiền ảo)')),

  async execute(interaction, client) {
    const gid = interaction.guild.id;
    const uid = interaction.user.id;
    const sub = interaction.options.getSubcommand();

    // ==================== /shop server ====================
    if (sub === 'server') {
      const mode = interaction.options.getString('danh-muc') || 'overview';
      const payload = roleShop.buildShowcasePayload(client, mode, gid);
      return interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
    }

    // ==================== /shop showcase (Trưng bày hàng để bán) ====================
    if (sub === 'showcase') {
      const isAdmin = isSuper(uid)
        || interaction.guild.ownerId === uid
        || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)
        || interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels);
      if (!isAdmin) {
        return interaction.reply({ content: '❌ Chỉ Quản trị viên mới được dùng `/shop showcase` để đăng bảng trưng bày.', flags: MessageFlags.Ephemeral });
      }

      const mode = interaction.options.getString('kieu') || 'full';
      const targetChannel = interaction.options.getChannel('kenh') || interaction.channel;
      const payload = roleShop.buildShowcasePayload(client, mode, gid);

      try {
        await targetChannel.send(payload);
        return interaction.reply({
          content: `✅ Đã đăng bảng trưng bày **GZW Role Shop** tại <#${targetChannel.id}>!\n> 🛒 Khách mua hàng sẽ mở ticket trực tiếp tại <#${roleShop.TICKET_CHANNEL_ID}>.`,
          flags: MessageFlags.Ephemeral
        });
      } catch (err) {
        return interaction.reply({ content: `❌ Không thể gửi vào <#${targetChannel.id}>: ${err.message}`, flags: MessageFlags.Ephemeral });
      }
    }

    // ==================== /shop coin (GZW Coin Shop cũ) ====================
    await interaction.reply({ ...buildCoinShop(gid, uid), flags: MessageFlags.Ephemeral });
    const message = await interaction.fetchReply();

    const collector = message.createMessageComponentCollector({
      filter: (i) => i.user.id === uid,
      time: 90000
    });
    let selected = null;

    collector.on('collect', async (i) => {
      if (i.customId === 'shop_select' && i.componentType === ComponentType.StringSelect) {
        selected = eco.findItem(i.values[0]);
        if (!selected) return i.update(buildCoinShop(gid, uid));
        const confirm = new EmbedBuilder()
          .setColor(gzw.brandColor)
          .setTitle('Xác nhận mua?')
          .setDescription(`${selected.emoji} **${selected.name}** (${TYPE_LABEL[selected.type]})\nGiá: **${coin(selected.price)}**`);
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('shop_confirm').setLabel('Mua').setStyle(ButtonStyle.Success),
          new ButtonBuilder().setCustomId('shop_cancel').setLabel('Huỷ').setStyle(ButtonStyle.Secondary)
        );
        return i.update({ embeds: [confirm], components: [row] });
      }

      if (i.customId === 'shop_cancel') {
        selected = null;
        return i.update(buildCoinShop(gid, uid));
      }

      if (i.customId === 'shop_confirm' && selected) {
        const blocked = safety.gate(gid, uid, 'shop');
        if (blocked) { selected = null; return i.update({ content: blocked, ...buildCoinShop(gid, uid) }); }
        const res = eco.buyItem(gid, uid, selected.id);
        const item = selected;
        selected = null;
        const view = buildCoinShop(gid, uid);
        const note = res.ok
          ? `✅ Đã mua **${item.name}**. Dùng \`/inventory\` để trang bị.`
          : res.reason === 'funds' ? `❌ Không đủ tiền ảo (cần ${coin(item.price)}, bạn có ${coin(res.balance)}).`
          : res.reason === 'owned' ? '❌ Bạn đã sở hữu vật phẩm này.'
          : '❌ Không mua được vật phẩm này.';
        return i.update({ content: note, ...view });
      }
    });

    collector.on('end', () => interaction.editReply({ components: [] }).catch(() => {}));
  }
};
