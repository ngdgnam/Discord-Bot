'use strict';

const {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags
} = require('discord.js');
const {
  formatVnd,
  getReceiptByOrderId,
  searchOrderIds
} = require('../../services/receipts');

module.exports = {
  group: 'Cộng đồng',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('feedback')
    .setDescription('Nhập mã đơn hàng để xác nhận và mở form gửi Feedback (hoạt động ngay cả khi bot khởi động lại)')
    .setDMPermission(false)
    .addStringOption((o) => o
      .setName('ma-don')
      .setDescription('Mã đơn hàng (vd: GZW-399D94 hoặc NV-20261206-0001)')
      .setRequired(true)
      .setAutocomplete(true)),

  async autocomplete(interaction) {
    const focused = interaction.options.getFocused(true);
    if (focused.name !== 'ma-don') return interaction.respond([]).catch(() => {});
    const matches = searchOrderIds(interaction.guildId, focused.value, 25);
    return interaction.respond(
      matches.map((r) => {
        let sp = '';
        try {
          const items = JSON.parse(r.itemsJson || '[]');
          if (items[0]) sp = ` · ${items[0].name}`;
        } catch { /* bỏ qua */ }
        return {
          name: `${r.orderId} · @${r.customerTag}${sp} · ${formatVnd(r.total)}`.slice(0, 100),
          value: r.orderId
        };
      })
    ).catch(() => {});
  },

  async execute(interaction) {
    const guildId = interaction.guildId;
    const rawOrderId = interaction.options.getString('ma-don', true).trim();
    const receipt = getReceiptByOrderId(guildId, rawOrderId);

    if (!receipt) {
      return interaction.reply({
        content: `❌ Không tìm thấy đơn hàng có mã \`${rawOrderId.toUpperCase()}\` trong hệ thống. Vui lòng kiểm tra lại mã đơn trong hoá đơn DM của bạn!`,
        flags: MessageFlags.Ephemeral
      });
    }

    let items = [];
    try { items = JSON.parse(receipt.itemsJson || '[]'); } catch { items = []; }
    const itemLines = items.length
      ? items.map((it) => `▸ **${it.name}** × ${it.qty} (\`${formatVnd(it.price * it.qty)}\`)`).join('\n')
      : '–';

    const rated = Boolean(receipt.feedbackAt);
    const cancelled = receipt.orderStatus === 'CANCELLED';

    const embed = new EmbedBuilder()
      .setColor(rated ? 0x10b981 : cancelled ? 0xef4444 : 0x7c3aed)
      .setTitle(`🧾 Kiểm Tra Đơn Hàng • ${receipt.orderId}`)
      .setDescription(
        rated
          ? `✅ Đơn hàng này đã được đánh giá **${receipt.feedbackRating}/5★**.\n> ${receipt.feedbackComment || ''}`
          : cancelled
            ? '⛔ Đơn hàng này đã bị huỷ nên không thể gửi feedback.'
            : 'Vui lòng kiểm tra thông tin đơn hàng bên dưới, sau đó bấm **Xác nhận & Mở Form Feedback**.'
      )
      .addFields(
        { name: '🏪 Cửa hàng', value: `\`${receipt.storeName}\``, inline: true },
        { name: '👤 Khách hàng', value: `<@${receipt.customerId}>`, inline: true },
        { name: '💰 Tổng thanh toán', value: `**\`${formatVnd(receipt.total)}\`**`, inline: true },
        { name: '📦 Sản phẩm', value: itemLines, inline: false },
        { name: '📅 Ngày tạo', value: `<t:${Math.floor(receipt.createdAt / 1000)}:F>`, inline: true }
      )
      .setFooter({ text: `ID lưu trữ #${receipt.id} • Hoạt động ổn định sau khi bot khởi động lại` });

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`feedback:confirm:${receipt.id}`)
        .setLabel(rated ? `Đã đánh giá (${receipt.feedbackRating}/5★)` : cancelled ? 'Đơn đã huỷ' : 'Xác nhận đúng đơn & Gửi Feedback')
        .setEmoji(rated ? '✅' : cancelled ? '⛔' : '⭐')
        .setStyle(rated ? ButtonStyle.Success : cancelled ? ButtonStyle.Secondary : ButtonStyle.Primary)
        .setDisabled(rated || cancelled)
    );

    return interaction.reply({
      embeds: [embed],
      components: [row]
    });
  }
};
