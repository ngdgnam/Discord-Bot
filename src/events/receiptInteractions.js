'use strict';

const {
  ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, PermissionFlagsBits, MessageFlags
} = require('discord.js');
const db = require('../database/db');
const {
  getStoreSettings,
  writeOrderLog,
  updateReceipt,
  parseVndAmount,
  parseVoucherAmount,
  buildReceiptEmbed,
  buildReceiptComponents,
  buildStoreStatsEmbed,
  buildStoreDashboardPayload,
  buildOrderManagePayload,
  syncReceiptMessage,
  persistAndBackup,
  formatVnd
} = require('../services/receipts');
const vndTiers = require('../services/vndTiers');

const DEFAULT_STORE_CHANNEL_ID = '1579138487339323462';

const seenIds = new Set();
function claimInteraction(id) {
  if (!id || seenIds.has(id)) return false;
  seenIds.add(id);
  setTimeout(() => seenIds.delete(id), 60_000).unref();
  return true;
}

const isIgnorableDiscordRace = (err) => Boolean(err && (err.code === 40060 || err.code === 10062));

function statsButtons(activeRange = 'all') {
  const mk = (id, label) => new ButtonBuilder()
    .setCustomId(`receipt:dash:stats:${id}`)
    .setLabel(label)
    .setStyle(activeRange === id ? ButtonStyle.Primary : ButtonStyle.Secondary);
  return new ActionRowBuilder().addComponents(
    mk('today', 'Hôm nay'),
    mk('week', '7 ngày'),
    mk('month', '30 ngày'),
    mk('all', 'Tất cả'),
    new ButtonBuilder().setCustomId('receipt:dash:home').setLabel('Danh sách đơn').setEmoji('📋').setStyle(ButtonStyle.Secondary)
  );
}

module.exports = {
  name: 'interactionCreate',
  async execute(interaction) {
    try {
      /* --- 1) Khách hàng bấm nút Gửi Feedback (trên hóa đơn kênh, DM, hoặc /store feedback) --- */
      if (interaction.isButton() && (interaction.customId.startsWith('receipt:fb:') || interaction.customId.startsWith('feedback:confirm:'))) {
        if (!claimInteraction(interaction.id)) return;
        const prefix = interaction.customId.startsWith('feedback:confirm:') ? 'feedback:confirm:' : 'receipt:fb:';
        const receiptId = Number(interaction.customId.slice(prefix.length));
        const receipt = interaction.guildId
          ? db.prepare('SELECT * FROM store_receipts WHERE id = ? AND guildId = ?').get(receiptId, interaction.guildId)
          : db.prepare('SELECT * FROM store_receipts WHERE id = ?').get(receiptId);
        if (!receipt) {
          return interaction.reply({ content: '❌ Không tìm thấy hóa đơn này.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        if (receipt.orderStatus === 'CANCELLED') {
          return interaction.reply({ content: '⛔ Đơn hàng này đã bị huỷ.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        if (interaction.user.id !== receipt.customerId) {
          return interaction.reply({
            content: `❌ Chỉ khách hàng <@${receipt.customerId}> mới có thể gửi feedback cho đơn **${receipt.orderId}**.`,
            flags: MessageFlags.Ephemeral
          }).catch(() => {});
        }
        if (receipt.feedbackAt) {
          return interaction.reply({ content: '✅ Bạn đã gửi feedback cho đơn hàng này rồi.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }

        const modal = new ModalBuilder()
          .setCustomId(`receipt:modal:${receipt.id}`)
          .setTitle(`Đánh giá đơn ${receipt.orderId}`.slice(0, 45));

        const ratingInput = new TextInputBuilder()
          .setCustomId('rating')
          .setLabel('Số sao đánh giá (1 đến 5)')
          .setStyle(TextInputStyle.Short)
          .setValue('5')
          .setMinLength(1)
          .setMaxLength(1)
          .setRequired(true);

        const commentInput = new TextInputBuilder()
          .setCustomId('comment')
          .setLabel('Nhận xét của bạn về đơn hàng')
          .setStyle(TextInputStyle.Paragraph)
          .setPlaceholder('Sản phẩm chất lượng, giao nhanh, hỗ trợ nhiệt tình...')
          .setMinLength(2)
          .setMaxLength(500)
          .setRequired(true);

        modal.addComponents(
          new ActionRowBuilder().addComponents(ratingInput),
          new ActionRowBuilder().addComponents(commentInput)
        );
        return await interaction.showModal(modal);
      }

      /* --- 2) Modal: Khách hàng gửi Feedback đơn hàng (hỗ trợ cả DM lẫn trong Server) --- */
      if (interaction.isModalSubmit() && interaction.customId.startsWith('receipt:modal:')) {
        if (!claimInteraction(interaction.id)) return;
        const receiptId = Number(interaction.customId.slice('receipt:modal:'.length));
        const receipt = interaction.guildId
          ? db.prepare('SELECT * FROM store_receipts WHERE id = ? AND guildId = ?').get(receiptId, interaction.guildId)
          : db.prepare('SELECT * FROM store_receipts WHERE id = ?').get(receiptId);
        if (!receipt) {
          return interaction.reply({ content: '❌ Không tìm thấy hóa đơn này.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        if (interaction.user.id !== receipt.customerId) {
          return interaction.reply({ content: '❌ Chỉ khách hàng của đơn mới có thể gửi feedback.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }

        const rGuildId = receipt.guildId;
        const ratingRaw = interaction.fields.getTextInputValue('rating').trim();
        const rating = Number.parseInt(ratingRaw, 10);
        if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
          return interaction.reply({ content: '❌ Vui lòng nhập số sao từ **1** đến **5**.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        const comment = interaction.fields.getTextInputValue('comment').trim();
        const now = Date.now();

        const changed = db.prepare(`
          UPDATE store_receipts
          SET feedbackRating = ?, feedbackComment = ?, feedbackAt = ?, updatedAt = ?
          WHERE id = ? AND feedbackAt IS NULL
        `).run(rating, comment, now, now, receipt.id).changes;

        if (!changed) {
          return interaction.reply({ content: '✅ Đơn hàng này đã được đánh giá trước đó.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }

        writeOrderLog({
          guildId: rGuildId,
          receiptId: receipt.id,
          orderId: receipt.orderId,
          action: 'FEEDBACK',
          actorId: interaction.user.id,
          actorTag: interaction.user.username,
          detail: `${rating}/5 sao — ${comment}`,
          nowMs: now
        });
        persistAndBackup(`feedback đơn ${receipt.orderId}`);

        const updated = db.prepare('SELECT * FROM store_receipts WHERE id = ?').get(receipt.id);
        const targetGuild = interaction.guild || await interaction.client.guilds.fetch(rGuildId).catch(() => null);
        if (targetGuild) {
          await syncReceiptMessage(targetGuild, updated);

          const storeCfg = getStoreSettings(rGuildId);
          const fbChannelId = storeCfg?.feedbackChannelId || DEFAULT_STORE_CHANNEL_ID;
          if (fbChannelId) {
            const fbChannel = await targetGuild.channels.fetch(fbChannelId).catch(() => null);
            if (fbChannel?.isTextBased()) {
              const stars = '⭐'.repeat(rating);
              const fbEmbed = new EmbedBuilder()
                .setColor(0x10b981)
                .setTitle(`⭐ Customer Feedback • ${updated.storeName}`)
                .setDescription(`${stars} **(${rating}/5)**\n> ${comment}`)
                .addFields(
                  { name: '🆔 Order ID', value: `\`${updated.orderId}\``, inline: true },
                  { name: '👤 Khách hàng', value: `<@${updated.customerId}>`, inline: true },
                  { name: '💰 Tổng đơn', value: formatVnd(updated.total), inline: true }
                )
                .setThumbnail(interaction.user.displayAvatarURL({ size: 256 }))
                .setTimestamp(now);
              await fbChannel.send({ embeds: [fbEmbed], allowedMentions: { parse: [] } }).catch(() => {});
            }
          }
        }

        return interaction.reply({
          content: `✅ Cảm ơn bạn đã đánh giá **${rating}/5⭐** cho đơn **${updated.orderId}**!`,
          flags: MessageFlags.Ephemeral
        }).catch(() => {});
      }

      const guildId = interaction.guildId;
      if (!guildId) return;

      /* --- 2) Dashboard Store: chọn đơn từ Select Menu --- */
      if (interaction.isStringSelectMenu() && interaction.customId === 'receipt:dash:pick') {
        if (!claimInteraction(interaction.id)) return;
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
          return interaction.reply({ content: '❌ Chỉ nhân sự Store mới dùng được bảng này.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        const receiptId = Number(interaction.values?.[0]);
        const receipt = db.prepare('SELECT * FROM store_receipts WHERE id = ? AND guildId = ?').get(receiptId, guildId);
        if (!receipt) {
          return interaction.update(buildStoreDashboardPayload(guildId, { page: 1 }));
        }
        return interaction.update(buildOrderManagePayload(guildId, receipt));
      }

      /* --- 3) Dashboard Store: chuyển trang / quay lại / tìm kiếm / thống kê --- */
      if (interaction.isButton() && interaction.customId.startsWith('receipt:dash:')) {
        if (!claimInteraction(interaction.id)) return;
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
          return interaction.reply({ content: '❌ Chỉ nhân sự Store mới dùng được bảng này.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        const parts = interaction.customId.split(':');
        const cmd = parts[2];

        if (cmd === 'home') {
          return interaction.update(buildStoreDashboardPayload(guildId, { page: 1 }));
        }
        if (cmd === 'page') {
          const page = Number(parts[3]) || 1;
          return interaction.update(buildStoreDashboardPayload(guildId, { page }));
        }
        if (cmd === 'stats') {
          const range = parts[3] || 'all';
          return interaction.update({
            content: null,
            embeds: [buildStoreStatsEmbed(guildId, range)],
            components: [statsButtons(range)]
          });
        }
        if (cmd === 'search') {
          const modal = new ModalBuilder()
            .setCustomId('receipt:searchmodal')
            .setTitle('Tìm kiếm đơn hàng Store');
          modal.addComponents(
            new ActionRowBuilder().addComponents(
              new TextInputBuilder()
                .setCustomId('query')
                .setLabel('Mã đơn / Tên khách / Tên cửa hàng / Sản phẩm')
                .setStyle(TextInputStyle.Short)
                .setPlaceholder('vd: NV-20261204-0005 hoặc TEST222 hoặc Nam')
                .setRequired(true)
                .setMaxLength(60)
            )
          );
          return await interaction.showModal(modal);
        }
      }

      /* --- 4) Thao tác nhanh trên một đơn hàng (PAID, DELIVERED, EDIT, CANCEL, REPOST) --- */
      if (interaction.isButton() && interaction.customId.startsWith('receipt:act:')) {
        if (!claimInteraction(interaction.id)) return;
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
          return interaction.reply({ content: '❌ Chỉ nhân sự Store mới dùng được thao tác này.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        const [, , action, idText] = interaction.customId.split(':');
        const receiptId = Number(idText);
        const receipt = db.prepare('SELECT * FROM store_receipts WHERE id = ? AND guildId = ?').get(receiptId, guildId);
        if (!receipt) {
          return interaction.update(buildStoreDashboardPayload(guildId, { page: 1 }));
        }

        const actor = { id: interaction.user.id, tag: interaction.user.username };

        if (action === 'paid' || action === 'delivered' || action === 'cancel') {
          const patch = action === 'paid'
            ? { paymentStatus: 'PAID', orderStatus: 'COMPLETED' }
            : action === 'delivered'
              ? { orderStatus: 'DELIVERED' }
              : { orderStatus: 'CANCELLED', paymentStatus: 'REFUNDED' };
          const res = updateReceipt(guildId, receipt.orderId, patch, actor);
          await syncReceiptMessage(interaction.guild, res.receipt);

          // Tự động cộng hoặc hoàn tiền ảo vnđ & đồng bộ Role Buyer khi trạng thái thanh toán đổi
          if (action === 'paid' && res.receipt.total > 0) {
            let items = [];
            try { items = JSON.parse(res.receipt.itemsJson || '[]'); } catch { items = []; }
            const serviceName = items.map((i) => `${i.name}${i.qty > 1 ? ` ×${i.qty}` : ''}`).join(', ') || 'Dịch vụ Store';
            const vndRes = vndTiers.addVnd(guildId, res.receipt.customerId, res.receipt.total, {
              source: 'receipt',
              orderId: res.receipt.orderId,
              serviceName,
              staffId: res.receipt.claimedBy || res.receipt.sellerId || actor.id,
              staffTag: res.receipt.claimedByTag || res.receipt.sellerTag || actor.tag,
              refId: `order:${String(res.receipt.orderId).toUpperCase()}`
            });
            if (vndRes.ok) {
              await vndTiers.syncBuyerRoles(interaction.guild, res.receipt.customerId, vndRes.wallet.balanceVnd);
            }
          } else if (action === 'cancel' && receipt.paymentStatus === 'PAID' && receipt.orderStatus !== 'CANCELLED' && receipt.total > 0) {
            const refundRes = vndTiers.deductVnd(guildId, receipt.customerId, receipt.total, {
              source: 'refund',
              orderId: receipt.orderId,
              serviceName: `Hoàn/huỷ đơn ${receipt.orderId}`,
              staffId: actor.id,
              staffTag: actor.tag,
              refId: `refund:${String(receipt.orderId).toUpperCase()}`
            });
            if (refundRes.ok) {
              await vndTiers.syncBuyerRoles(interaction.guild, receipt.customerId, refundRes.wallet.balanceVnd);
            }
          }

          return interaction.update(buildOrderManagePayload(guildId, res.receipt));
        }

        if (action === 'edit') {
          let items = [];
          try { items = JSON.parse(receipt.itemsJson || '[]'); } catch { items = []; }
          const first = items[0] || { name: 'Sản phẩm', qty: 1, price: receipt.subtotal || 0 };
          const voucherHint = receipt.voucher > 0
            ? (receipt.voucher % 1000 === 0 ? String(receipt.voucher / 1000) : `${receipt.voucher}đ`)
            : '0';

          const modal = new ModalBuilder()
            .setCustomId(`receipt:editmodal:${receipt.id}`)
            .setTitle(`Sửa đơn ${receipt.orderId}`.slice(0, 45));

          modal.addComponents(
            new ActionRowBuilder().addComponents(
              new TextInputBuilder().setCustomId('product').setLabel('Tên sản phẩm').setStyle(TextInputStyle.Short)
                .setValue(String(first.name).slice(0, 60)).setRequired(true).setMaxLength(60)
            ),
            new ActionRowBuilder().addComponents(
              new TextInputBuilder().setCustomId('price').setLabel('Đơn giá (vd: 150.000 hoặc 150k)').setStyle(TextInputStyle.Short)
                .setValue(String(first.price)).setRequired(true).setMaxLength(20)
            ),
            new ActionRowBuilder().addComponents(
              new TextInputBuilder().setCustomId('qty').setLabel('Số lượng').setStyle(TextInputStyle.Short)
                .setValue(String(first.qty)).setRequired(true).setMaxLength(5)
            ),
            new ActionRowBuilder().addComponents(
              new TextInputBuilder().setCustomId('voucher').setLabel('Voucher (nhập số x1.000đ, vd: 20 = 20.000đ)').setStyle(TextInputStyle.Short)
                .setValue(voucherHint).setRequired(true).setMaxLength(20)
            ),
            new ActionRowBuilder().addComponents(
              new TextInputBuilder().setCustomId('note').setLabel('Ghi chú (để trống nếu xoá)').setStyle(TextInputStyle.Short)
                .setValue(receipt.note ? String(receipt.note).slice(0, 200) : '').setRequired(false).setMaxLength(200)
            )
          );
          return await interaction.showModal(modal);
        }
      }

      if (interaction.isButton() && interaction.customId.startsWith('receipt:repost:')) {
        if (!claimInteraction(interaction.id)) return;
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
          return interaction.reply({ content: '❌ Chỉ nhân sự Store mới dùng được nút này.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        const receiptId = Number(interaction.customId.slice('receipt:repost:'.length));
        const receipt = db.prepare('SELECT * FROM store_receipts WHERE id = ? AND guildId = ?').get(receiptId, guildId);
        if (!receipt) {
          return interaction.reply({ content: '❌ Không tìm thấy hóa đơn này.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        const sent = await interaction.channel.send({
          content: `🧾 Hóa đơn **${receipt.orderId}** cho <@${receipt.customerId}>`,
          embeds: [buildReceiptEmbed(receipt)],
          components: buildReceiptComponents(receipt),
          allowedMentions: { users: [receipt.customerId] }
        });
        db.prepare('UPDATE store_receipts SET channelId = ?, messageId = ? WHERE id = ?')
          .run(interaction.channelId, sent.id, receipt.id);
        persistAndBackup(`gửi lại đơn ${receipt.orderId}`);
        return interaction.reply({
          content: `✅ Đã gửi lại hóa đơn **${receipt.orderId}** vào ${interaction.channel}.`,
          flags: MessageFlags.Ephemeral
        });
      }

      /* --- 5) Modal: Tìm kiếm đơn hàng --- */
      if (interaction.isModalSubmit() && interaction.customId === 'receipt:searchmodal') {
        if (!claimInteraction(interaction.id)) return;
        const query = interaction.fields.getTextInputValue('query').trim();
        return interaction.update(buildStoreDashboardPayload(guildId, { page: 1, search: query }));
      }

      /* --- 6) Modal: Sửa nhanh thông tin đơn hàng --- */
      if (interaction.isModalSubmit() && interaction.customId.startsWith('receipt:editmodal:')) {
        if (!claimInteraction(interaction.id)) return;
        const receiptId = Number(interaction.customId.slice('receipt:editmodal:'.length));
        const receipt = db.prepare('SELECT * FROM store_receipts WHERE id = ? AND guildId = ?').get(receiptId, guildId);
        if (!receipt) {
          return interaction.reply({ content: '❌ Không tìm thấy hóa đơn này.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }

        const productName = interaction.fields.getTextInputValue('product').trim();
        const unitPrice = parseVndAmount(interaction.fields.getTextInputValue('price'));
        const qty = Number.parseInt(interaction.fields.getTextInputValue('qty').trim(), 10);
        const voucher = parseVoucherAmount(interaction.fields.getTextInputValue('voucher'));
        const note = interaction.fields.getTextInputValue('note').trim() || null;

        if (unitPrice === null || unitPrice <= 0) {
          return interaction.reply({ content: '❌ Đơn giá không hợp lệ.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        if (!Number.isInteger(qty) || qty < 1 || qty > 999) {
          return interaction.reply({ content: '❌ Số lượng phải từ 1 đến 999.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        if (voucher === null) {
          return interaction.reply({ content: '❌ Voucher không hợp lệ (nhập số x1.000đ, vd: 20 = 20.000đ).', flags: MessageFlags.Ephemeral }).catch(() => {});
        }

        const res = updateReceipt(guildId, receipt.orderId, {
          productName, qty, unitPrice, voucher, note
        }, { id: interaction.user.id, tag: interaction.user.username });
        await syncReceiptMessage(interaction.guild, res.receipt);
        return interaction.update(buildOrderManagePayload(guildId, res.receipt));
      }

    } catch (err) {
      if (isIgnorableDiscordRace(err)) return;
      console.error('⚠️  Lỗi xử lý feedback/store hóa đơn:', err);
      if (!interaction.replied && !interaction.deferred) {
        await interaction.reply({ content: '❌ Có lỗi xảy ra khi xử lý hóa đơn.', flags: MessageFlags.Ephemeral }).catch(() => {});
      }
    }
  }
};
