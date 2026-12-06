'use strict';

const {
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  PermissionFlagsBits,
  MessageFlags
} = require('discord.js');
const db = require('../database/db');
const {
  getStoreSettings,
  createReceipt,
  buildReceiptEmbed,
  buildReceiptComponents
} = require('../services/receipts');
const {
  BANK_CFG,
  formatVnd,
  getCommerceSettings,
  listProducts,
  getProductById,
  canOpenTicket,
  markTicketOpened,
  createDraftOrder,
  getOrderById,
  updateOrderPlan,
  updateOrderDetails,
  markOrderPaid,
  markOrderRejected,
  attachTicket,
  getTicketByChannel,
  getTicketByOrder,
  setTicketStatus,
  upsertSubscriptionForPaidOrder,
  getSubscriptionById,
  fetchOrderQrAttachment,
  buildPlanSelectPayload,
  buildReviewAndPayPayload,
  buildStaffControlsRow,
  buildTicketControlsRow,
  buildSalesLogEmbed,
  buildReceiptDmEmbed,
  createTicketChannel,
  sendGuildLog
} = require('../services/commerce');

const seenIds = new Set();
function claimInteraction(id) {
  if (!id || seenIds.has(id)) return false;
  seenIds.add(id);
  setTimeout(() => seenIds.delete(id), 60_000).unref();
  return true;
}

function isStaff(member, settings) {
  if (!member) return false;
  if (member.permissions?.has(PermissionFlagsBits.ManageGuild)) return true;
  if (settings?.staffRoleId && member.roles?.cache?.has(settings.staffRoleId)) return true;
  return false;
}

function buildCustomerModal(type) {
  return new ModalBuilder()
    .setCustomId(`store:modal_start:${type}`)
    .setTitle('Thông tin đặt hàng / Tư vấn')
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('name')
          .setLabel('Họ và tên (hoặc biệt danh)')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(60)
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('email')
          .setLabel('Email / Liên hệ (Zalo, Facebook...)')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(80)
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('note')
          .setLabel('Nhu cầu sơ bộ (tuỳ chọn)')
          .setStyle(TextInputStyle.Short)
          .setRequired(false)
          .setMaxLength(150)
      )
    );
}

module.exports = {
  name: 'interactionCreate',
  async execute(interaction, client) {
    try {
      const customId = interaction.customId || '';
      if (!customId.startsWith('store:')) return;

      /* --- 1) Nút Gia hạn từ DM (có thể bấm trong DM hoặc Guild) --- */
      if (interaction.isButton() && customId.startsWith('store:renew:')) {
        if (!claimInteraction(interaction.id)) return;
        const subId = Number(customId.slice('store:renew:'.length));
        const sub = getSubscriptionById(subId);
        if (!sub) {
          return interaction.reply({ content: '❌ Không tìm thấy gói đăng ký này.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        const guild = await client.guilds.fetch(sub.guildId).catch(() => null);
        if (!guild) {
          return interaction.reply({ content: '❌ Không tìm thấy server của gói đăng ký.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const settings = getCommerceSettings(sub.guildId);
        const order = createDraftOrder({
          guildId: sub.guildId,
          userId: interaction.user.id,
          customerName: interaction.user.username,
          productId: sub.productId,
          planSnapshot: {
            name: sub.productName,
            sku: sub.productSku,
            type: sub.productType,
            spec: JSON.parse(sub.productSpecJson || '{}'),
            renewal: true
          },
          amountVnd: sub.productPrice,
          status: 'PENDING'
        });

        const channel = await createTicketChannel(guild, interaction.user, 'RENEW', order.orderNo, settings);
        attachTicket({ guildId: sub.guildId, channelId: channel.id, orderId: order.id, userId: interaction.user.id, type: 'RENEW' });

        const prod = getProductById(sub.productId);
        const reviewPayload = buildReviewAndPayPayload(order, prod, settings, client);
        await channel.send({
          content: `🔄 <@${interaction.user.id}> Yêu cầu gia hạn gói **${sub.productName}** (\`${sub.productSku}\`)`,
          ...reviewPayload
        });

        return interaction.editReply({ content: `✅ Đã tạo Ticket gia hạn: <#${channel.id}>` });
      }

      const guildId = interaction.guildId;
      if (!guildId) return;
      const settings = getCommerceSettings(guildId);

      /* --- 2) Bấm nút danh mục hoặc Liên hệ tư vấn trên Storefront --- */
      if (interaction.isButton() && (customId.startsWith('store:buy:') || customId === 'store:contact')) {
        if (!claimInteraction(interaction.id)) return;
        const rl = canOpenTicket(interaction.user.id, settings.rateLimitMinutes);
        if (!rl.ok) {
          return interaction.reply({
            content: `⏳ Bạn vừa mở một Ticket gần đây. Vui lòng chờ khoảng **${rl.waitMin} phút** trước khi tạo Ticket mới.`,
            flags: MessageFlags.Ephemeral
          }).catch(() => {});
        }
        const type = customId === 'store:contact' ? 'CONTACT' : customId.slice('store:buy:'.length);
        return interaction.showModal(buildCustomerModal(type));
      }

      /* --- 3) Submit Modal Thông tin khách hàng -> Tạo Ticket --- */
      if (interaction.isModalSubmit() && customId.startsWith('store:modal_start:')) {
        if (!claimInteraction(interaction.id)) return;
        const type = customId.slice('store:modal_start:'.length);
        const customerName = interaction.fields.getTextInputValue('name').trim();
        const customerEmail = interaction.fields.getTextInputValue('email').trim();
        const customerNote = (interaction.fields.getTextInputValue('note') || '').trim();

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const order = createDraftOrder({
          guildId,
          userId: interaction.user.id,
          customerName,
          customerEmail,
          customerNote
        });

        const channel = await createTicketChannel(interaction.guild, interaction.user, type, order.orderNo, settings);
        attachTicket({ guildId, channelId: channel.id, orderId: order.id, userId: interaction.user.id, type });
        markTicketOpened(interaction.user.id);

        if (type === 'CONTACT') {
          const staffPing = settings.staffRoleId ? `<@&${settings.staffRoleId}> ` : '';
          const embed = new EmbedBuilder()
            .setColor(0x5865f2)
            .setTitle(`💬 Ticket Tư Vấn • ${order.orderNo}`)
            .setDescription(
              `**Khách hàng:** <@${interaction.user.id}> (${customerName})\n` +
              `**Liên hệ:** \`${customerEmail}\`\n` +
              `**Nhu cầu:** ${customerNote || 'Cần tư vấn dịch vụ'}`
            )
            .setTimestamp();
          await channel.send({
            content: `${staffPing}<@${interaction.user.id}> đã mở Ticket tư vấn!`,
            embeds: [embed],
            components: [buildTicketControlsRow(order.id, false)]
          });
        } else {
          const products = listProducts(guildId, { type, activeOnly: true });
          if (!products.length) {
            await channel.send({
              content: `⚠️ Hiện chưa có gói **${type}** nào đang mở bán. Nhân viên sẽ hỗ trợ <@${interaction.user.id}> ngay!`,
              components: [buildTicketControlsRow(order.id, false)]
            });
          } else {
            await channel.send({
              content: `🎫 Chào <@${interaction.user.id}>! Ticket đơn **${order.orderNo}** đã sẵn sàng.`,
              ...buildPlanSelectPayload(order, products)
            });
          }
        }

        return interaction.editReply({ content: `✅ Đã tạo Ticket riêng tư của bạn tại <#${channel.id}>!` });
      }

      /* --- 4) Chọn gói dịch vụ trong Ticket -> Hiện Modal chi tiết --- */
      if (interaction.isStringSelectMenu() && customId.startsWith('store:plan:')) {
        if (!claimInteraction(interaction.id)) return;
        const orderId = Number(customId.slice('store:plan:'.length));
        const order = getOrderById(orderId);
        if (!order) {
          return interaction.reply({ content: '❌ Không tìm thấy đơn hàng.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        if (interaction.user.id !== order.userId && !isStaff(interaction.member, settings)) {
          return interaction.reply({ content: '❌ Chỉ chủ Ticket mới có thể chọn gói.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        const prodId = Number(interaction.values[0]);
        const prod = getProductById(prodId);
        if (!prod) {
          return interaction.reply({ content: '❌ Gói dịch vụ không tồn tại.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        updateOrderPlan(order.id, prod);

        const modal = new ModalBuilder()
          .setCustomId(`store:modal_extras:${order.id}`)
          .setTitle(`Chi tiết gói ${prod.name}`.slice(0, 45))
          .addComponents(
            new ActionRowBuilder().addComponents(
              new TextInputBuilder()
                .setCustomId('server_name')
                .setLabel('Tên dịch vụ / Hostname / Tên Bot')
                .setStyle(TextInputStyle.Short)
                .setPlaceholder('vd: gzw-vps-01 hoặc my-discord-bot')
                .setRequired(true)
                .setMaxLength(60)
            ),
            new ActionRowBuilder().addComponents(
              new TextInputBuilder()
                .setCustomId('notes')
                .setLabel('Ghi chú / Yêu cầu thêm (tuỳ chọn)')
                .setStyle(TextInputStyle.Paragraph)
                .setRequired(false)
                .setMaxLength(300)
            )
          );
        return interaction.showModal(modal);
      }

      /* --- 5) Submit Modal Chi tiết -> Review & Pay --- */
      if (interaction.isModalSubmit() && customId.startsWith('store:modal_extras:')) {
        if (!claimInteraction(interaction.id)) return;
        const orderId = Number(customId.slice('store:modal_extras:'.length));
        const serverName = interaction.fields.getTextInputValue('server_name').trim();
        const orderNotes = (interaction.fields.getTextInputValue('notes') || '').trim();

        const order = updateOrderDetails(orderId, { serverName, orderNotes });
        const prod = getProductById(order.productId);
        await interaction.deferReply();
        return interaction.editReply(buildReviewAndPayPayload(order, prod, settings, client));
      }

      /* --- 6) Khách bấm Thanh toán QR (MBBank) --- */
      if (interaction.isButton() && customId.startsWith('store:pay_qr:')) {
        if (!claimInteraction(interaction.id)) return;
        const orderId = Number(customId.slice('store:pay_qr:'.length));
        const order = getOrderById(orderId);
        if (!order) {
          return interaction.reply({ content: '❌ Không tìm thấy đơn hàng.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const { attachment, imageUrl } = await fetchOrderQrAttachment(order.amountVnd, order.orderNo);
        const qrEmbed = new EmbedBuilder()
          .setColor(0x7c3aed)
          .setTitle(`💳 Quét Mã QR Thanh Toán • ${order.orderNo}`)
          .setDescription('Quét mã QR bên dưới bằng app ngân hàng. Nội dung và số tiền đã được điền sẵn!')
          .addFields(
            { name: '🏦 Ngân hàng', value: `\`${BANK_CFG.name}\``, inline: true },
            { name: '🔢 Số tài khoản', value: `\`${BANK_CFG.account}\``, inline: true },
            { name: '👤 Chủ tài khoản', value: `\`${BANK_CFG.owner}\``, inline: true },
            { name: '💰 Số tiền', value: `**\`${formatVnd(order.amountVnd)}\`**`, inline: true },
            { name: '📝 Nội dung CK', value: `\`${order.orderNo}\``, inline: true }
          )
          .setImage(imageUrl)
          .setFooter({ text: 'Sau khi chuyển khoản thành công, hãy bấm nút "Tôi đã chuyển khoản"' });

        return interaction.editReply({
          embeds: [qrEmbed],
          files: attachment ? [attachment] : []
        });
      }

      /* --- 7) Khách bấm Tôi đã chuyển khoản -> Ping Staff + Hiện nút duyệt --- */
      if (interaction.isButton() && customId.startsWith('store:i_paid:')) {
        if (!claimInteraction(interaction.id)) return;
        const orderId = Number(customId.slice('store:i_paid:'.length));
        const order = getOrderById(orderId);
        if (!order) {
          return interaction.reply({ content: '❌ Không tìm thấy đơn hàng.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        if (order.status === 'PAID') {
          return interaction.reply({ content: '✅ Đơn hàng này đã được xác nhận thanh toán trước đó!', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        const staffPing = settings.staffRoleId ? `<@&${settings.staffRoleId}> ` : '';
        return interaction.reply({
          content: `${staffPing}🔔 Khách hàng <@${order.userId}> báo **đã thanh toán** đơn **\`${order.orderNo}\`** (**${formatVnd(order.amountVnd)}**). Staff vui lòng kiểm tra và xác nhận bên dưới:`,
          components: [buildStaffControlsRow(order.id)]
        });
      }

      /* --- 8) Staff duyệt / từ chối đơn --- */
      if (interaction.isButton() && (customId.startsWith('store:staff_paid:') || customId.startsWith('store:staff_reject:'))) {
        if (!claimInteraction(interaction.id)) return;
        if (!isStaff(interaction.member, settings)) {
          return interaction.reply({ content: '❌ Chỉ Staff / Quản trị mới được thao tác nút này.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        const isApprove = customId.startsWith('store:staff_paid:');
        const orderId = Number(customId.slice(isApprove ? 'store:staff_paid:'.length : 'store:staff_reject:'.length));
        const order = getOrderById(orderId);
        if (!order) {
          return interaction.reply({ content: '❌ Không tìm thấy đơn hàng.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }

        if (!isApprove) {
          if (order.status === 'PAID') {
            return interaction.reply({ content: '⚠️ Đơn này đã thanh toán rồi, không thể từ chối.', flags: MessageFlags.Ephemeral }).catch(() => {});
          }
          markOrderRejected(order.id);
          await interaction.update({
            content: `❌ Đơn **\`${order.orderNo}\`** đã bị từ chối bởi <@${interaction.user.id}>. Khách hàng vui lòng kiểm tra lại giao dịch hoặc liên hệ Staff.`,
            components: []
          });
          const logEmbed = new EmbedBuilder()
            .setColor(0xef4444)
            .setTitle(`❌ Từ Chối Thanh Toán • ${order.orderNo}`)
            .setDescription(`Nhân viên <@${interaction.user.id}> đã từ chối đơn của <@${order.userId}> (\`${formatVnd(order.amountVnd)}\`).`)
            .setTimestamp();
          await sendGuildLog(client, settings.adminLogChannelId, logEmbed);
          return;
        }

        if (order.status === 'PAID') {
          return interaction.reply({ content: '✅ Đơn hàng này đã được duyệt trước đó.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }

        const paidOrder = markOrderPaid(order.id, 'VIETQR_MANUAL', order.orderNo);
        const sub = upsertSubscriptionForPaidOrder(paidOrder.id);
        const prod = getProductById(paidOrder.productId);
        const ticket = getTicketByOrder(paidOrder.id);

        // Tạo hoá đơn chính thức trong hệ thống /receipt để gắn nút Feedback
        const buyerUser = await client.users.fetch(paidOrder.userId).catch(() => null);
        const receiptCfg = getStoreSettings(guildId);
        const receiptChannelId = receiptCfg.receiptChannelId || settings.salesLogChannelId || '1579138487339323462';
        let createdReceiptId = null;
        try {
          const receipt = createReceipt({
            guildId,
            storeName: settings.storeName || receiptCfg.storeName,
            customerId: paidOrder.userId,
            customerTag: buyerUser?.tag || paidOrder.customerName || paidOrder.userId,
            sellerId: interaction.user.id,
            sellerTag: interaction.user.tag,
            channelId: receiptChannelId,
            items: [{ name: prod?.name || 'Dịch vụ Store', qty: 1, price: paidOrder.amountVnd }],
            paymentStatus: 'PAID',
            orderStatus: 'COMPLETED',
            customOrderId: paidOrder.orderNo,
            note: paidOrder.serverName ? `Dịch vụ: ${paidOrder.serverName}` : null
          });
          createdReceiptId = receipt.id;
          const targetCh = await interaction.guild.channels.fetch(receiptChannelId).catch(() => null);
          if (targetCh && targetCh.isTextBased()) {
            const posted = await targetCh.send({
              content: `🧾 Hóa đơn tự động cho <@${paidOrder.userId}>`,
              embeds: [buildReceiptEmbed(receipt, interaction.guild)],
              components: buildReceiptComponents(receipt)
            }).catch(() => null);
            if (posted) {
              db.prepare('UPDATE store_receipts SET messageId = ? WHERE id = ?').run(posted.id, receipt.id);
            }
          }
        } catch (err) {
          console.error('[commerce-receipt-sync]', err.message);
        }

        const ticketRows = [buildTicketControlsRow(paidOrder.id, false)];
        if (createdReceiptId) {
          ticketRows.push(
            new ActionRowBuilder().addComponents(
              new ButtonBuilder()
                .setCustomId(`feedback:confirm:${createdReceiptId}`)
                .setLabel('Gửi Feedback đơn hàng')
                .setEmoji('⭐')
                .setStyle(ButtonStyle.Primary)
            )
          );
        }

        await interaction.update({
          content: `✅ Đã xác nhận **ĐÃ THANH TOÁN** đơn **\`${paidOrder.orderNo}\`** bởi <@${interaction.user.id}>!`,
          components: ticketRows
        });

        // Cấp role khách hàng nếu có cấu hình
        if (settings.customerRoleId) {
          const buyerMember = await interaction.guild.members.fetch(paidOrder.userId).catch(() => null);
          if (buyerMember) {
            await buyerMember.roles.add(settings.customerRoleId).catch(() => {});
          }
        }

        // Gửi hóa đơn DM cho khách kèm nút mở form Feedback trực tiếp
        if (buyerUser) {
          const dmPayload = buildReceiptDmEmbed(paidOrder, prod, sub, settings, client, createdReceiptId);
          await buyerUser.send(dmPayload).catch(() => {});
        }

        // Gửi Sales Log & Admin Log
        if (settings.salesLogChannelId && settings.salesLogChannelId !== receiptChannelId) {
          const salesEmbed = buildSalesLogEmbed(paidOrder, prod, ticket?.channelId || interaction.channelId, interaction.user);
          await sendGuildLog(client, settings.salesLogChannelId, salesEmbed);
        }

        const adminEmbed = new EmbedBuilder()
          .setColor(0x10b981)
          .setTitle(`✅ Duyệt Đơn Thành Công • ${paidOrder.orderNo}`)
          .setDescription(`Nhân viên <@${interaction.user.id}> đã duyệt đơn của <@${paidOrder.userId}> (**${formatVnd(paidOrder.amountVnd)}**).`)
          .setTimestamp();
        await sendGuildLog(client, settings.adminLogChannelId, adminEmbed);
        return;
      }

      /* --- 9) Đóng / Mở lại Ticket --- */
      if (interaction.isButton() && (customId.startsWith('store:ticket_close:') || customId.startsWith('store:ticket_reopen:'))) {
        if (!claimInteraction(interaction.id)) return;
        if (!isStaff(interaction.member, settings)) {
          return interaction.reply({ content: '❌ Chỉ Staff / Quản trị mới được đóng hoặc mở lại Ticket.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        const isClose = customId.startsWith('store:ticket_close:');
        const orderId = Number(customId.slice(isClose ? 'store:ticket_close:'.length : 'store:ticket_reopen:'.length));
        const ticket = getTicketByChannel(interaction.channelId) || getTicketByOrder(orderId);
        const buyerId = ticket?.userId;

        if (buyerId) {
          await interaction.channel.permissionOverwrites.edit(buyerId, {
            ViewChannel: !isClose,
            SendMessages: !isClose
          }).catch(() => {});
        }
        if (ticket) {
          setTicketStatus(ticket.channelId, isClose ? 'CLOSED' : 'OPEN');
        }

        await interaction.update({
          content: isClose
            ? `🔒 Ticket đã được đóng bởi <@${interaction.user.id}>.`
            : `🔓 Ticket đã được mở lại bởi <@${interaction.user.id}>.`,
          components: [buildTicketControlsRow(orderId, isClose)]
        });

        const logEmbed = new EmbedBuilder()
          .setColor(isClose ? 0x6b7280 : 0x3b82f6)
          .setTitle(isClose ? '🔒 Đóng Ticket' : '🔓 Mở Lại Ticket')
          .setDescription(`Kênh: <#${interaction.channelId}>\nThực hiện bởi: <@${interaction.user.id}>`)
          .setTimestamp();
        await sendGuildLog(client, settings.adminLogChannelId, logEmbed);
        return;
      }

      /* --- 10) Xoá hẳn kênh Ticket --- */
      if (interaction.isButton() && customId.startsWith('store:ticket_delete:')) {
        if (!claimInteraction(interaction.id)) return;
        if (!isStaff(interaction.member, settings)) {
          return interaction.reply({ content: '❌ Chỉ Staff / Quản trị mới được xoá Ticket.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        const ticket = getTicketByChannel(interaction.channelId);
        const channelName = interaction.channel?.name || interaction.channelId;
        if (ticket) {
          setTicketStatus(ticket.channelId, 'DELETED');
        }

        await interaction.update({
          content: `🗑️ Ticket sẽ bị **xoá vĩnh viễn** sau 5 giây bởi <@${interaction.user.id}>...`,
          components: []
        }).catch(() => {});

        const logEmbed = new EmbedBuilder()
          .setColor(0xef4444)
          .setTitle('🗑️ Xoá Ticket')
          .setDescription(`Kênh: \`#${channelName}\`\nThực hiện bởi: <@${interaction.user.id}>`)
          .setTimestamp();
        await sendGuildLog(client, settings.adminLogChannelId, logEmbed);

        setTimeout(() => {
          interaction.channel?.delete('Store ticket deleted by staff').catch(() => {});
        }, 5000).unref();
      }
    } catch (err) {
      console.error('[commerce-interaction]', err);
      if (!interaction.replied && !interaction.deferred) {
        await interaction.reply({ content: '❌ Đã xảy ra lỗi khi xử lý yêu cầu Store.', flags: MessageFlags.Ephemeral }).catch(() => {});
      }
    }
  }
};
