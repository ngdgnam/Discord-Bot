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
  clearTicketCooldown,
  createDraftOrder,
  getOrderById,
  updateOrderPlan,
  updateOrderDetails,
  markOrderPaid,
  markOrderRejected,
  claimOrder,
  unclaimOrder,
  attachTicket,
  getTicketByChannel,
  getTicketByOrder,
  setTicketStatus,
  updateTicket,
  upsertSubscriptionForPaidOrder,
  getSubscriptionById,
  fetchOrderQrAttachment,
  buildPlanSelectPayload,
  buildReviewAndPayPayload,
  buildStaffControlsRow,
  buildTicketControlsRow,
  buildSalesLogEmbed,
  buildReceiptDmEmbed,
  sendGuildLog
} = require('../services/commerce');
const vndTiers = require('../services/vndTiers');
const tickets = require('../services/tickets');
const { COLORS, TICKET_TYPES } = require('../config/tickets');
const { isStaff } = tickets;

const seenIds = new Set();
function claimInteraction(id) {
  if (!id || seenIds.has(id)) return false;
  seenIds.add(id);
  setTimeout(() => seenIds.delete(id), 60_000).unref();
  return true;
}

function checkOrderExclusiveAccess(interaction, order, settings) {
  if (!isStaff(interaction.member, settings)) {
    return { ok: false, message: '❌ Chỉ Staff / Quản trị mới được thao tác nút này.' };
  }
  if (!order) {
    return { ok: false, message: '❌ Không tìm thấy đơn hàng.' };
  }
  if (!order.claimedBy) {
    return {
      ok: false,
      unclaimed: true,
      message: `⚠️ Đơn **\`${order.orderNo}\`** chưa có Staff nhận! Hãy bấm nút **🙋 Nhận đơn** bên dưới để tiếp nhận toàn quyền quản lý đơn này.`,
      components: [
        new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId(`store:claim:${order.id}`)
            .setLabel('Nhận đơn ngay')
            .setEmoji('🙋')
            .setStyle(ButtonStyle.Success)
        )
      ]
    };
  }
  if (order.claimedBy !== interaction.user.id) {
    return {
      ok: false,
      message: `🔒 Đơn **\`${order.orderNo}\`** thuộc **toàn quyền quản lý** của <@${order.claimedBy}>. Chỉ nhân viên nhận đơn mới có thể thực hiện thao tác này!`
    };
  }
  return { ok: true };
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

        const { channel } = await tickets.openTicket({
          client,
          guild,
          user: interaction.user,
          typeKey: 'buy',
          dbType: 'RENEW',
          form: [{ id: 'product', label: 'Yêu cầu gia hạn', value: `${sub.productName} (${sub.productSku})` }],
          settings,
          order
        });

        const prod = getProductById(sub.productId);
        await channel.send(buildReviewAndPayPayload(order, prod, settings, client));

        return interaction.editReply({ content: `✅ Đã tạo Ticket gia hạn: <#${channel.id}>` });
      }

      const guildId = interaction.guildId;
      if (!guildId) return;
      const settings = getCommerceSettings(guildId);

      /* --- 2) Bấm nút trên panel -> hiện form theo loại ticket (store:buy / store:contact là panel cũ) --- */
      if (interaction.isButton() && (customId.startsWith('store:open:') || customId.startsWith('store:buy:') || customId === 'store:contact')) {
        if (!claimInteraction(interaction.id)) return;
        let typeKey = 'support';
        let category = '';
        if (customId.startsWith('store:open:')) typeKey = customId.slice('store:open:'.length);
        else if (customId.startsWith('store:buy:')) {
          typeKey = 'buy';
          category = customId.slice('store:buy:'.length);
        }
        if (!TICKET_TYPES[typeKey]) return;
        const bl = require('../services/gzwTicketPro').isBlacklisted(guildId, interaction.user.id);
        if (bl) {
          return interaction.reply({
            content: `🚫 Bạn đang nằm trong danh sách hạn chế mở Ticket của server.\n**Lý do:** ${bl.reason || 'Vi phạm quy định mở Ticket'}`,
            flags: MessageFlags.Ephemeral
          }).catch(() => {});
        }
        const rl = canOpenTicket(`${guildId}:${interaction.user.id}:${typeKey}`, settings.rateLimitMinutes);
        if (!rl.ok) {
          return interaction.reply({
            content: `⏳ Bạn vừa mở một ticket **${TICKET_TYPES[typeKey].title}**. Vui lòng chờ khoảng **${rl.waitMin} phút** trước khi tạo thêm.`,
            flags: MessageFlags.Ephemeral
          }).catch(() => {});
        }
        if (TICKET_TYPES[typeKey].skipModal) {
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          const cooldownKey = `${guildId}:${interaction.user.id}:${typeKey}`;
          markTicketOpened(cooldownKey);
          try {
            const order = createDraftOrder({
              guildId,
              userId: interaction.user.id,
              customerName: interaction.user.username,
              customerEmail: '',
              customerNote: '',
              status: 'TICKET'
            });
            const { channel } = await tickets.openTicket({
              client, guild: interaction.guild, user: interaction.user, typeKey, form: [], settings, order
            });
            return interaction.editReply({
              content: `✅ Đã tạo Ticket Partner của bạn tại <#${channel.id}>!\n📌 Vui lòng vào kênh và dùng lệnh \`/partner apply\` để điền đơn đăng ký.`
            });
          } catch (err) {
            clearTicketCooldown(cooldownKey);
            console.error('[ticket-open-partner]', err);
            return interaction.editReply({
              content: '❌ Không tạo được ticket. Nhờ quản trị viên kiểm tra quyền **Quản lý kênh / Quản lý vai trò** của bot và category ticket.'
            });
          }
        }
        return interaction.showModal(tickets.buildTicketModal(typeKey, category));
      }

      /* --- 3) Gửi form -> tạo ticket tương ứng và ghi nội dung người dùng nhập --- */
      if (interaction.isModalSubmit() && customId.startsWith('store:modal_open:')) {
        if (!claimInteraction(interaction.id)) return;
        const [typeKey, category] = customId.slice('store:modal_open:'.length).split(':');
        if (!TICKET_TYPES[typeKey]) return;
        const form = tickets.readTicketForm(typeKey, interaction.fields);
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const cooldownKey = `${guildId}:${interaction.user.id}:${typeKey}`;
        if (!canOpenTicket(cooldownKey, settings.rateLimitMinutes).ok) {
          return interaction.editReply({ content: '⏳ Bạn vừa mở ticket loại này rồi.' });
        }
        markTicketOpened(cooldownKey);

        let order;
        let channel;
        try {
          order = createDraftOrder({
            guildId,
            userId: interaction.user.id,
            customerName: interaction.user.username,
            customerEmail: tickets.formValue(form, 'contact'),
            customerNote: tickets.formValue(form, 'note'),
            status: typeKey === 'buy' ? 'DRAFT' : 'TICKET'
          });
          ({ channel } = await tickets.openTicket({
            client, guild: interaction.guild, user: interaction.user, typeKey, form, settings, order
          }));
        } catch (err) {
          clearTicketCooldown(cooldownKey);
          console.error('[ticket-open]', err);
          return interaction.editReply({
            content: '❌ Không tạo được ticket. Nhờ quản trị viên kiểm tra quyền **Quản lý kênh / Quản lý vai trò** của bot và category ticket.'
          });
        }

        if (typeKey === 'buy') {
          let products = listProducts(guildId, { type: category || null, activeOnly: true });
          if (!products.length) products = listProducts(guildId, { activeOnly: true });
          if (products.length) await channel.send(buildPlanSelectPayload(order, products));
        }

        return interaction.editReply({ content: `✅ Đã tạo Ticket riêng tư của bạn tại <#${channel.id}>!` });
      }

      /* --- 3.5) Staff bấm Nhận (nhanh nhất toàn quyền quản lý) --- */
      if (interaction.isButton() && customId.startsWith('store:claim:')) {
        if (!claimInteraction(interaction.id)) return;
        if (!isStaff(interaction.member, settings)) {
          return interaction.reply({ content: '❌ Chỉ Staff / Quản trị mới được nhận ticket.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        const orderId = Number(customId.slice('store:claim:'.length));
        const current = getTicketByOrder(orderId);
        if (current && current.status !== 'OPEN') {
          return interaction.reply({ content: '⚠️ Ticket này đã đóng.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        const staffName = interaction.member?.displayName || interaction.user.globalName || interaction.user.username;
        const res = claimOrder(orderId, interaction.user.id, staffName);

        if (!res.ok) {
          if (res.reason === 'ALREADY_CLAIMED') {
            return interaction.reply({
              content: `⚠️ Ticket **\`${res.order?.orderNo || orderId}\`** đã được <@${res.claimedBy}> nhận trước mất rồi!`,
              flags: MessageFlags.Ephemeral
            }).catch(() => {});
          }
          return interaction.reply({ content: '❌ Không tìm thấy ticket để nhận.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }

        const claimedOrder = res.order;
        let ticket = getTicketByOrder(orderId);
        // Nút "Nhận" nằm trên thẻ ticket (kể cả thẻ kiểu cũ), hoặc trên thanh duyệt thanh toán / nhắc nhở ẩn
        const onCard = Boolean(ticket) && (interaction.message?.id === ticket.panelMessageId
          || Boolean(interaction.message?.embeds?.[0]?.title?.includes('Đơn Hàng Mới')));
        if (onCard) {
          ticket = updateTicket(ticket.channelId, { panelMessageId: interaction.message.id });
          await interaction.update(tickets.buildTicketCard(claimedOrder, ticket)).catch(() => {});
        } else {
          await interaction.update({
            content: `🛡️ <@${interaction.user.id}> đã nhận toàn quyền quản lý đơn **\`${claimedOrder.orderNo}\`** (**${formatVnd(claimedOrder.amountVnd)}**). Vui lòng kiểm tra và thao tác bên dưới:`,
            components: [buildStaffControlsRow(claimedOrder.id, claimedOrder.claimedBy)]
          }).catch(() => {});
        }

        // Staff nhận được toàn quyền chat; các role staff khác chỉ xem
        if (interaction.channel?.permissionOverwrites) {
          const granted = await interaction.channel.permissionOverwrites.edit(interaction.user.id, {
            ViewChannel: true,
            SendMessages: true,
            ManageMessages: true,
            AttachFiles: true,
            ReadMessageHistory: true
          }).then(() => true).catch(() => false);
          // Không cấp được quyền riêng thì không khoá chat của role, tránh staff nhận mà không nhắn được.
          for (const roleId of granted ? tickets.staffRoleIds(interaction.guild, settings) : []) {
            await interaction.channel.permissionOverwrites.edit(roleId, {
              ViewChannel: true,
              SendMessages: false,
              ReadMessageHistory: true
            }).catch(() => {});
          }
        }
        if (!onCard && ticket) await tickets.refreshTicketCard(interaction.channel, ticket);
        await interaction.channel?.send?.({
          content: `🙋 <@${interaction.user.id}> đã tiếp nhận ticket **\`${claimedOrder.orderNo}\`**!`,
          allowedMentions: { parse: [] }
        }).catch(() => {});

        await tickets.sendTicketLog(client, guildId, {
          embeds: [new EmbedBuilder()
            .setColor(COLORS.blue)
            .setTitle(`🙋 Staff Nhận Ticket • ${claimedOrder.orderNo}`)
            .setDescription(`<@${interaction.user.id}> nhận ticket của <@${claimedOrder.userId}>.\nKênh: <#${interaction.channelId}>`)
            .setTimestamp()]
        });
        return;
      }

      /* --- 3.6) Nhường đơn (chỉ Staff đang nhận hoặc Administrator mới dùng được) --- */
      if (interaction.isButton() && customId.startsWith('store:unclaim:')) {
        if (!claimInteraction(interaction.id)) return;
        const orderId = Number(customId.slice('store:unclaim:'.length));
        const order = getOrderById(orderId);
        if (!order) {
          return interaction.reply({ content: '❌ Không tìm thấy đơn hàng.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        const isOwnerAdmin = interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
        if (order.claimedBy !== interaction.user.id && !isOwnerAdmin) {
          return interaction.reply({
            content: `🔒 Chỉ <@${order.claimedBy}> (người đang nhận đơn) hoặc Administrator mới có thể nhường đơn này.`,
            flags: MessageFlags.Ephemeral
          }).catch(() => {});
        }
        const prevClaimer = order.claimedBy;
        const updated = unclaimOrder(order.id);
        const ticket = getTicketByOrder(order.id);
        if (ticket) await interaction.update(tickets.buildTicketCard(updated, ticket)).catch(() => {});

        if (interaction.channel?.permissionOverwrites) {
          for (const roleId of tickets.staffRoleIds(interaction.guild, settings)) {
            await interaction.channel.permissionOverwrites.edit(roleId, {
              ViewChannel: true,
              SendMessages: true,
              ReadMessageHistory: true
            }).catch(() => {});
          }
          if (prevClaimer && prevClaimer !== order.userId) {
            await interaction.channel.permissionOverwrites.delete(prevClaimer).catch(() => {});
          }
        }
        return;
      }

      /* --- 4) Chọn gói dịch vụ trong Ticket -> Hiện Modal chi tiết --- */
      if (interaction.isStringSelectMenu() && customId.startsWith('store:plan:')) {
        if (!claimInteraction(interaction.id)) return;
        const orderId = Number(customId.slice('store:plan:'.length));
        const order = getOrderById(orderId);
        if (!order) {
          return interaction.reply({ content: '❌ Không tìm thấy đơn hàng.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        if (interaction.user.id !== order.userId && interaction.user.id !== order.claimedBy && !isStaff(interaction.member, settings)) {
          return interaction.reply({ content: '❌ Chỉ chủ Ticket mới có thể chọn gói.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        const prodId = Number(interaction.values[0]);
        const prod = getProductById(prodId);
        if (!prod) {
          return interaction.reply({ content: '❌ Gói dịch vụ không tồn tại.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        updateOrderPlan(order.id, prod);
        const planTicket = getTicketByOrder(order.id);
        const answers = planTicket ? tickets.formOf(planTicket, order) : [];
        const preset = { name: tickets.formValue(answers, 'service_name'), note: tickets.formValue(answers, 'note') };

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
                .setValue(preset.name.slice(0, 60))
            ),
            new ActionRowBuilder().addComponents(
              new TextInputBuilder()
                .setCustomId('notes')
                .setLabel('Ghi chú / Yêu cầu thêm (tuỳ chọn)')
                .setStyle(TextInputStyle.Paragraph)
                .setRequired(false)
                .setMaxLength(300)
                .setValue(preset.note.slice(0, 300))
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
          .setColor(0x8b5cf6)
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

      /* --- 7) Khách bấm Tôi đã chuyển khoản -> Ping Staff nhận đơn (hoặc @Staff) + Hiện nút duyệt --- */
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
        const pingTarget = order.claimedBy
          ? `<@${order.claimedBy}> `
          : tickets.staffRoleIds(interaction.guild, settings).map((id) => `<@&${id}> `).join('');
        const claimHint = order.claimedBy
          ? `Chỉ <@${order.claimedBy}> (Staff phụ trách) có quyền xác nhận đơn này:`
          : 'Staff vui lòng bấm **🙋 Nhận đơn trước** rồi kiểm tra & xác nhận bên dưới:';
        return interaction.reply({
          content: `${pingTarget}🔔 Khách hàng <@${order.userId}> báo **đã thanh toán** đơn **\`${order.orderNo}\`** (**${formatVnd(order.amountVnd)}**). ${claimHint}`,
          components: [buildStaffControlsRow(order.id, order.claimedBy)]
        });
      }

      /* --- 8) Staff duyệt / từ chối đơn (toàn quyền thuộc Staff đã nhận đơn) --- */
      if (interaction.isButton() && (customId.startsWith('store:staff_paid:') || customId.startsWith('store:staff_reject:'))) {
        if (!claimInteraction(interaction.id)) return;
        const isApprove = customId.startsWith('store:staff_paid:');
        const orderId = Number(customId.slice(isApprove ? 'store:staff_paid:'.length : 'store:staff_reject:'.length));
        const order = getOrderById(orderId);
        const access = checkOrderExclusiveAccess(interaction, order, settings);
        if (!access.ok) {
          return interaction.reply({ content: access.message, components: access.components || [], flags: MessageFlags.Ephemeral }).catch(() => {});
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
            .setColor(0xec4899)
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

        // Cộng tiền ảo đơn vị "vnđ" & tự động cấp Role Buyer tương ứng
        const serviceName = prod?.name || 'Dịch vụ Store';
        const vndRes = vndTiers.addVnd(guildId, paidOrder.userId, paidOrder.amountVnd, {
          source: 'order',
          orderId: paidOrder.orderNo,
          serviceName,
          staffId: paidOrder.claimedBy || interaction.user.id,
          staffTag: paidOrder.claimedByTag || interaction.user.username,
          refId: `order:${paidOrder.orderNo.toUpperCase()}`
        });
        const roleSync = await vndTiers.syncBuyerRoles(interaction.guild, paidOrder.userId, vndRes.wallet?.balanceVnd);
        const tierLine = roleSync.tier
          ? `${roleSync.tier.emoji} **${roleSync.tier.name}**${roleSync.addedRoles?.length ? ` (vừa nâng hạng 🎉)` : ''}`
          : 'Chưa đạt mốc 50.000 vnđ';
        const vndSummaryText = vndRes.ok
          ? `Đã cộng **+${vndTiers.formatVndCurrency(paidOrder.amountVnd)}** (Tổng tích luỹ: **${vndTiers.formatVndCurrency(vndRes.wallet.balanceVnd)}** · Hạng: ${tierLine})`
          : null;

        // Tạo hoá đơn chính thức trong hệ thống store_receipts để gắn nút Feedback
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
            claimedBy: paidOrder.claimedBy || interaction.user.id,
            claimedByTag: paidOrder.claimedByTag || interaction.user.username,
            channelId: receiptChannelId,
            items: [{ name: serviceName, qty: 1, price: paidOrder.amountVnd }],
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
          content: [
            `✅ Đã xác nhận **ĐÃ THANH TOÁN** đơn **\`${paidOrder.orderNo}\`** bởi <@${interaction.user.id}>!`,
            vndSummaryText ? `💎 ${vndSummaryText}` : null
          ].filter(Boolean).join('\n'),
          components: ticketRows
        });

        // Cấp role khách hàng cơ bản nếu có cấu hình
        if (settings.customerRoleId) {
          const buyerMember = await interaction.guild.members.fetch(paidOrder.userId).catch(() => null);
          if (buyerMember) {
            await buyerMember.roles.add(settings.customerRoleId).catch(() => {});
          }
        }

        // Gửi hóa đơn DM cho khách kèm nút mở form Feedback trực tiếp & thông tin VNĐ
        if (buyerUser) {
          const dmPayload = buildReceiptDmEmbed(paidOrder, prod, sub, settings, client, createdReceiptId, vndSummaryText);
          await buyerUser.send(dmPayload).catch(() => {});
        }

        // Gửi Sales Log & Admin Log
        if (settings.salesLogChannelId && settings.salesLogChannelId !== receiptChannelId) {
          const salesEmbed = buildSalesLogEmbed(paidOrder, prod, ticket?.channelId || interaction.channelId, interaction.user);
          await sendGuildLog(client, settings.salesLogChannelId, salesEmbed);
        }

        const adminEmbed = new EmbedBuilder()
          .setColor(0x38bdf8)
          .setTitle(`✅ Duyệt Đơn Thành Công • ${paidOrder.orderNo}`)
          .setDescription(
            `Nhân viên <@${interaction.user.id}> đã duyệt đơn của <@${paidOrder.userId}> (**${formatVnd(paidOrder.amountVnd)}**).\n` +
            (vndSummaryText ? `💎 ${vndSummaryText}` : '')
          )
          .setTimestamp();
        await sendGuildLog(client, settings.adminLogChannelId, adminEmbed);
        return;
      }

      /* --- 9) Đóng ticket (có hoặc không kèm lý do) --- */
      const closeMatch = /^store:(ticket_close|ticket_reason|modal_close):(\d+)$/.exec(customId);
      if (closeMatch && (interaction.isButton() || interaction.isModalSubmit())) {
        if (!claimInteraction(interaction.id)) return;
        const [, action, orderId] = closeMatch;
        const ticket = getTicketByChannel(interaction.channelId);
        if (!ticket || ticket.orderId !== Number(orderId)) {
          return interaction.reply({ content: '❌ Không tìm thấy ticket của kênh này.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        const access = tickets.canManageTicket(interaction.member, interaction.user.id, ticket, settings, { allowOpener: true });
        if (!access.ok) {
          return interaction.reply({ content: access.message, flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        if (ticket.status !== 'OPEN') {
          return interaction.reply({ content: '⚠️ Ticket này đã đóng rồi.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        if (action === 'ticket_reason') {
          return interaction.showModal(new ModalBuilder()
            .setCustomId(`store:modal_close:${orderId}`)
            .setTitle('Đóng ticket')
            .addComponents(new ActionRowBuilder().addComponents(
              new TextInputBuilder().setCustomId('reason').setLabel('Lý do đóng')
                .setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(500)
            )));
        }

        const reason = action === 'modal_close' ? interaction.fields.getTextInputValue('reason').trim() : '';
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const res = await tickets.closeTicket(client, interaction.channel, { closedBy: interaction.user.id, reason });
        if (!res.ok) return interaction.editReply({ content: '⚠️ Ticket này đã đóng rồi.' }).catch(() => {});
        const notes = ['✅ Đã đóng ticket.'];
        if (res.logStatus === 'failed') notes.push('⚠️ Chưa gửi được log/transcript, hãy kiểm tra quyền của bot ở kênh log.');
        if (res.dmFailed.length) notes.push(`⚠️ Không DM được: ${res.dmFailed.map((id) => `<@${id}>`).join(', ')} (đang tắt tin nhắn riêng).`);
        // Người mở đã bị ẩn kênh nên câu trả lời ẩn có thể không còn gửi được.
        return interaction.editReply({ content: notes.join('\n') }).catch(() => {});
      }

      /* --- 10) Mở lại / Xoá ticket (Staff) --- */
      const manageMatch = /^store:(ticket_reopen|ticket_delete):(\d+)$/.exec(customId);
      if (manageMatch && interaction.isButton()) {
        if (!claimInteraction(interaction.id)) return;
        const [, action, orderId] = manageMatch;
        let ticket = getTicketByChannel(interaction.channelId);
        if (!ticket || ticket.orderId !== Number(orderId)) {
          return interaction.reply({ content: '❌ Không tìm thấy ticket của kênh này.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        const access = tickets.canManageTicket(interaction.member, interaction.user.id, ticket, settings);
        if (!access.ok) {
          return interaction.reply({ content: access.message, flags: MessageFlags.Ephemeral }).catch(() => {});
        }

        if (action === 'ticket_reopen') {
          if (ticket.status !== 'CLOSED') {
            return interaction.reply({ content: '⚠️ Ticket này đang mở.', flags: MessageFlags.Ephemeral }).catch(() => {});
          }
          ticket = setTicketStatus(ticket.channelId, 'OPEN');
          await interaction.update({
            content: `🔓 Ticket đã được mở lại bởi <@${interaction.user.id}>.`,
            embeds: [],
            components: [buildTicketControlsRow(ticket.orderId, false)]
          });
          await interaction.channel.permissionOverwrites.edit(ticket.userId, {
            ViewChannel: true,
            SendMessages: true
          }).catch(() => {});
          await tickets.refreshTicketCard(interaction.channel, ticket);
          await tickets.sendTicketLog(client, guildId, {
            embeds: [new EmbedBuilder()
              .setColor(COLORS.blue)
              .setTitle('🔓 Mở Lại Ticket')
              .setDescription(`Kênh: <#${interaction.channelId}>\nThực hiện bởi: <@${interaction.user.id}>`)
              .setTimestamp()]
          });
          return;
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        // Xoá thẳng ticket đang mở: đóng trước để có log + DM như bình thường.
        if (ticket.status === 'OPEN') {
          await tickets.closeTicket(client, interaction.channel, { closedBy: interaction.user.id, reason: 'Xoá ticket' });
          ticket = getTicketByChannel(interaction.channelId);
        }
        // Ghi log lại nếu lần trước lỗi hoặc có người chat thêm sau khi đóng.
        const recent = await interaction.channel.messages.fetch({ limit: 100 }).catch(() => null);
        const chattedAfterClose = recent && [...recent.values()].some((m) => !m.author.bot && m.createdTimestamp > (ticket.closedAt || 0));
        if (!ticket.logged || chattedAfterClose) {
          const { status } = await tickets.logClosedTicket(client, interaction.channel, ticket);
          if (status !== 'sent') {
            return interaction.editReply({ content: '⚠️ Chưa lưu được transcript vào kênh log nên **chưa xoá** kênh. Kiểm tra kênh log và quyền của bot ở đó (hoặc đặt `/store setup kenh-admin-log`) rồi bấm lại.' });
          }
        }
        setTicketStatus(ticket.channelId, 'DELETED');
        await interaction.editReply({ content: '🗑️ Ticket sẽ bị **xoá vĩnh viễn** sau 5 giây.' }).catch(() => {});
        await tickets.sendTicketLog(client, guildId, {
          embeds: [new EmbedBuilder()
            .setColor(COLORS.pink)
            .setTitle('🗑️ Xoá Ticket')
            .setDescription(`Kênh: \`#${interaction.channel.name}\`\nThực hiện bởi: <@${interaction.user.id}>`)
            .setTimestamp()]
        });
        setTimeout(() => {
          interaction.channel?.delete('Ticket deleted by staff').catch(() => {});
        }, 5000).unref();
      }
    } catch (err) {
      console.error('[commerce-interaction]', err);
      if (interaction.deferred && !interaction.replied) {
        await interaction.editReply({ content: '❌ Đã xảy ra lỗi khi xử lý yêu cầu.' }).catch(() => {});
      } else if (!interaction.replied && !interaction.deferred) {
        await interaction.reply({ content: '❌ Đã xảy ra lỗi khi xử lý yêu cầu Store.', flags: MessageFlags.Ephemeral }).catch(() => {});
      }
    }
  }
};
