'use strict';

const {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionFlagsBits,
  ChannelType,
  MessageFlags
} = require('discord.js');
const db = require('../../database/db');
const {
  formatVnd,
  parseVndPrice,
  getCommerceSettings,
  saveCommerceSettings,
  listProducts,
  addProduct,
  setProductPrice,
  toggleProduct,
  listRecentOrders,
  listUserSubscriptions,
  buildStorefrontPayload,
  buildStatsEmbed
} = require('../../services/commerce');
const {
  parseVndAmount,
  parseVoucherAmount,
  dateKeyUtc7,
  getStoreSettings,
  saveStoreSettings,
  createReceipt,
  getReceiptByOrderId,
  updateReceipt,
  searchOrderIds,
  buildReceiptEmbed,
  buildReceiptComponents,
  buildStoreDashboardPayload,
  buildOrderManagePayload,
  syncReceiptMessage
} = require('../../services/receipts');

const DEFAULT_STORE_CHANNEL_ID = '1579138487339323462';

const PAYMENT_CHOICES = [
  { name: 'PAID (Đã thanh toán)', value: 'PAID' },
  { name: 'PENDING (Chờ thanh toán)', value: 'PENDING' },
  { name: 'PARTIAL (Cọc / Một phần)', value: 'PARTIAL' },
  { name: 'REFUNDED (Đã hoàn tiền)', value: 'REFUNDED' }
];

const STATUS_CHOICES = [
  { name: 'COMPLETED (Hoàn tất)', value: 'COMPLETED' },
  { name: 'DELIVERED (Đã giao)', value: 'DELIVERED' },
  { name: 'PROCESSING (Đang xử lý)', value: 'PROCESSING' },
  { name: 'CANCELLED (Đã huỷ)', value: 'CANCELLED' }
];

function parseDateKey(input) {
  const raw = String(input || '').trim().toLowerCase();
  if (!raw) return null;
  if (raw === 'hom-nay' || raw === 'hôm nay' || raw === 'today') return dateKeyUtc7();
  if (/^\d{8}$/.test(raw)) return raw;
  const m = /^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{4}))?$/.exec(raw);
  if (!m) return null;
  const nowParts = dateKeyUtc7();
  const y = m[3] || nowParts.slice(0, 4);
  return `${y}${m[2].padStart(2, '0')}${m[1].padStart(2, '0')}`;
}

function hasStaffAccess(member, settings) {
  if (!member) return false;
  if (member.permissions?.has(PermissionFlagsBits.ManageGuild)) return true;
  if (member.permissions?.has(PermissionFlagsBits.ManageMessages)) return true;
  if (settings?.staffRoleId && member.roles?.cache?.has(settings.staffRoleId)) return true;
  return false;
}

module.exports = {
  group: 'Cộng đồng',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('store')
    .setDescription('Hệ thống Store tổng hợp: gian hàng, tạo/quản lý đơn, hóa đơn DM & feedback')
    .setDMPermission(false)
    .addSubcommand((sub) => sub
      .setName('open')
      .setDescription('Mở bảng Storefront (Mua VPS, Bot, Web & Liên hệ tư vấn)'))
    .addSubcommand((sub) => sub
      .setName('subscriptions')
      .setDescription('Xem các gói dịch vụ đang hoạt động của bạn'))
    .addSubcommand((sub) => sub
      .setName('create')
      .setDescription('[Quản trị] Tạo đơn hàng & gửi hóa đơn qua DM + kênh kèm link feedback')
      .addUserOption((o) => o.setName('khach-hang').setDescription('Khách hàng nhận hóa đơn (@user)').setRequired(true))
      .addStringOption((o) => o.setName('san-pham').setDescription('Tên sản phẩm (vd: Premium)').setRequired(true).setMaxLength(60))
      .addStringOption((o) => o.setName('gia').setDescription('Đơn giá (vd: 150.000, 150000, 150k)').setRequired(true))
      .addStringOption((o) => o.setName('ma-don').setDescription('Mã đơn hàng (bỏ trống bot tự tạo)').setMaxLength(32))
      .addIntegerOption((o) => o.setName('so-luong').setDescription('Số lượng (mặc định 1)').setMinValue(1).setMaxValue(999))
      .addStringOption((o) => o.setName('voucher').setDescription('Giảm giá: nhập số x1.000đ (vd: 2 = 2.000đ, 20 = 20.000đ; hoặc 20.000đ)'))
      .addStringOption((o) => o.setName('payment').setDescription('Trạng thái thanh toán (mặc định PAID)').addChoices(...PAYMENT_CHOICES))
      .addStringOption((o) => o.setName('status').setDescription('Trạng thái đơn hàng (mặc định COMPLETED)').addChoices(...STATUS_CHOICES))
      .addStringOption((o) => o.setName('cua-hang').setDescription('Tên cửa hàng (mặc định GZW STORE)').setMaxLength(28))
      .addStringOption((o) => o.setName('ghi-chu').setDescription('Ghi chú thêm trên hóa đơn').setMaxLength(300))
      .addChannelOption((o) => o.setName('kenh').setDescription('Kênh xuất hóa đơn (bỏ trống = kênh mặc định <#1579138487339323462>)')
        .addChannelTypes(ChannelType.GuildText, ChannelType.PublicThread, ChannelType.PrivateThread)))
    .addSubcommand((sub) => sub
      .setName('manage')
      .setDescription('[Quản trị] Bảng quản lý hóa đơn: xem đơn, tìm kiếm, sửa, huỷ & thống kê')
      .addStringOption((o) => o.setName('ma-don').setDescription('Tìm nhanh theo Mã đơn / Tên khách / Tên shop (tuỳ chọn)').setAutocomplete(true))
      .addUserOption((o) => o.setName('khach-hang').setDescription('Lọc đơn theo khách hàng (tuỳ chọn)'))
      .addStringOption((o) => o.setName('payment').setDescription('Lọc theo thanh toán (tuỳ chọn)').addChoices(...PAYMENT_CHOICES))
      .addStringOption((o) => o.setName('status').setDescription('Lọc theo trạng thái (tuỳ chọn)').addChoices(...STATUS_CHOICES))
      .addStringOption((o) => o.setName('ngay').setDescription('Lọc theo ngày: hom-nay, 04/12/2026, 20261204')))
    .addSubcommand((sub) => sub
      .setName('update')
      .setDescription('[Quản trị] Cập nhật nhanh thông tin một đơn theo Mã đơn')
      .addStringOption((o) => o.setName('ma-don').setDescription('Mã đơn hàng cần cập nhật').setRequired(true).setAutocomplete(true))
      .addUserOption((o) => o.setName('khach-hang').setDescription('Đổi khách hàng (@user)'))
      .addStringOption((o) => o.setName('san-pham').setDescription('Đổi tên sản phẩm').setMaxLength(60))
      .addStringOption((o) => o.setName('gia').setDescription('Đổi đơn giá (vd: 150.000, 150000, 150k)'))
      .addIntegerOption((o) => o.setName('so-luong').setDescription('Đổi số lượng').setMinValue(1).setMaxValue(999))
      .addStringOption((o) => o.setName('voucher').setDescription('Đổi voucher: nhập số x1.000đ (0 để xoá voucher)'))
      .addStringOption((o) => o.setName('payment').setDescription('Cập nhật thanh toán').addChoices(...PAYMENT_CHOICES))
      .addStringOption((o) => o.setName('status').setDescription('Cập nhật trạng thái đơn').addChoices(...STATUS_CHOICES))
      .addStringOption((o) => o.setName('cua-hang').setDescription('Đổi tên cửa hàng').setMaxLength(28))
      .addStringOption((o) => o.setName('ghi-chu').setDescription('Cập nhật ghi chú (nhập "-" để xoá)').setMaxLength(300)))
    .addSubcommand((sub) => sub
      .setName('orders')
      .setDescription('[Quản trị] Xem danh sách đơn đặt từ Ticket gần đây'))
    .addSubcommand((sub) => sub
      .setName('stats')
      .setDescription('[Quản trị] Xem hoặc đăng thống kê doanh thu')
      .addStringOption((o) => o
        .setName('loai')
        .setDescription('Khoảng thời gian thống kê')
        .setRequired(true)
        .addChoices(
          { name: 'Xem tổng quan (riêng tư)', value: 'view' },
          { name: 'Đăng thống kê 24 giờ qua', value: 'daily' },
          { name: 'Đăng thống kê 7 ngày qua', value: 'weekly' },
          { name: 'Đăng thống kê 30 ngày qua', value: 'monthly' }
        )))
    .addSubcommand((sub) => sub
      .setName('add-product')
      .setDescription('[Quản trị] Thêm sản phẩm mới vào Store')
      .addStringOption((o) => o.setName('danh-muc').setDescription('Danh mục (vd: VPS, BOT, WEB, NITRO...)').setRequired(true).setMaxLength(16))
      .addStringOption((o) => o.setName('ten').setDescription('Tên sản phẩm').setRequired(true).setMaxLength(80))
      .addStringOption((o) => o.setName('sku').setDescription('Mã SKU duy nhất (vd: VPS-ULTRA)').setRequired(true).setMaxLength(32))
      .addStringOption((o) => o.setName('gia').setDescription('Giá VNĐ (vd: 150000, 150k)').setRequired(true))
      .addStringOption((o) => o.setName('thong-so').setDescription('Thông số (vd: CPU=4 vCPU; RAM=8 GB; SSD=100 GB)').setMaxLength(300)))
    .addSubcommand((sub) => sub
      .setName('set-price')
      .setDescription('[Quản trị] Cập nhật giá sản phẩm theo SKU')
      .addStringOption((o) => o.setName('sku').setDescription('Mã SKU sản phẩm').setRequired(true))
      .addStringOption((o) => o.setName('gia').setDescription('Giá mới VNĐ (vd: 199000, 199k)').setRequired(true)))
    .addSubcommand((sub) => sub
      .setName('toggle-plan')
      .setDescription('[Quản trị] Bật hoặc tắt hiển thị một gói sản phẩm')
      .addStringOption((o) => o.setName('sku').setDescription('Mã SKU sản phẩm').setRequired(true))
      .addBooleanOption((o) => o.setName('kich-hoat').setDescription('true = Bật, false = Tắt').setRequired(true)))
    .addSubcommand((sub) => sub
      .setName('list-products')
      .setDescription('[Quản trị] Xem toàn bộ sản phẩm trong hệ thống Store'))
    .addSubcommand((sub) => sub
      .setName('setup')
      .setDescription('[Quản trị] Cấu hình danh mục Ticket, Role, Kênh hóa đơn & Feedback cho Store')
      .addStringOption((o) => o.setName('ten-shop').setDescription('Tên hiển thị của Store (vd: GZW STORE)').setMaxLength(32))
      .addChannelOption((o) => o.setName('category-ticket').setDescription('Danh mục (Category) chứa kênh Ticket').addChannelTypes(ChannelType.GuildCategory))
      .addRoleOption((o) => o.setName('role-staff').setDescription('Role nhân viên duyệt đơn & hỗ trợ'))
      .addRoleOption((o) => o.setName('role-khach').setDescription('Role tự động cấp cho khách sau khi thanh toán'))
      .addChannelOption((o) => o.setName('kenh-hoa-don').setDescription('Kênh xuất hóa đơn & nhận feedback (mặc định <#1579138487339323462>)').addChannelTypes(ChannelType.GuildText, ChannelType.PublicThread, ChannelType.PrivateThread))
      .addChannelOption((o) => o.setName('kenh-feedback').setDescription('Kênh nhận thẻ Feedback (mặc định <#1579138487339323462>)').addChannelTypes(ChannelType.GuildText, ChannelType.PublicThread, ChannelType.PrivateThread))
      .addChannelOption((o) => o.setName('kenh-admin-log').setDescription('Kênh log thao tác nhân viên (duyệt/huỷ/đóng ticket)').addChannelTypes(ChannelType.GuildText))
      .addChannelOption((o) => o.setName('kenh-stats').setDescription('Kênh đăng báo cáo doanh thu').addChannelTypes(ChannelType.GuildText))
      .addIntegerOption((o) => o.setName('chu-ky-ngay').setDescription('Số ngày chu kỳ gói gia hạn (mặc định 30)').setMinValue(1).setMaxValue(365))
      .addIntegerOption((o) => o.setName('cooldown-ticket').setDescription('Số phút chờ giữa 2 lần tạo ticket (mặc định 10)').setMinValue(0).setMaxValue(120))),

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
          name: `${r.orderId} · ${r.storeName} · @${r.customerTag}${sp} · ${formatVnd(r.total)}`.slice(0, 100),
          value: r.orderId
        };
      })
    ).catch(() => {});
  },

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guildId;
    const settings = getCommerceSettings(guildId);
    const receiptCfg = getStoreSettings(guildId);

    if (sub === 'open') {
      return interaction.reply(buildStorefrontPayload(guildId, interaction.client));
    }

    if (sub === 'subscriptions') {
      const subs = listUserSubscriptions(guildId, interaction.user.id);
      if (!subs.length) {
        return interaction.reply({
          content: '📭 Bạn chưa có gói dịch vụ nào đang hoạt động. Dùng `/store open` để đặt mua nhé!',
          flags: MessageFlags.Ephemeral
        });
      }
      const embed = new EmbedBuilder()
        .setColor(0x7c3aed)
        .setTitle('🔄 Gói Dịch Vụ Đang Hoạt Động')
        .setDescription(
          subs.map((s) =>
            `• **${s.productName}** (\`${s.productSku}\`) — \`${formatVnd(s.productPrice)}\`\n` +
            `  Hết hạn: <t:${Math.floor(s.currentPeriodEnd / 1000)}:F> (<t:${Math.floor(s.currentPeriodEnd / 1000)}:R>)`
          ).join('\n\n')
        );
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    if (!hasStaffAccess(interaction.member, settings)) {
      return interaction.reply({
        content: '❌ Bạn cần quyền **Quản lý Server / Tin nhắn** hoặc role Staff đã cấu hình để dùng lệnh quản trị Store.',
        flags: MessageFlags.Ephemeral
      });
    }

    if (sub === 'create') {
      const customer = interaction.options.getUser('khach-hang', true);
      const productName = interaction.options.getString('san-pham', true).trim();
      const priceRaw = interaction.options.getString('gia', true);
      const customOrderId = interaction.options.getString('ma-don')?.trim() || null;
      const qty = interaction.options.getInteger('so-luong') ?? 1;
      const voucherRaw = interaction.options.getString('voucher');
      const paymentStatus = interaction.options.getString('payment') || 'PAID';
      const orderStatus = interaction.options.getString('status') || 'COMPLETED';
      const storeName = interaction.options.getString('cua-hang')?.trim() || settings.storeName || receiptCfg.storeName;
      const note = interaction.options.getString('ghi-chu')?.trim() || null;

      let targetChannel = interaction.options.getChannel('kenh');
      const defaultChId = receiptCfg.receiptChannelId || settings.salesLogChannelId || DEFAULT_STORE_CHANNEL_ID;
      if (!targetChannel && defaultChId) {
        targetChannel = await interaction.guild.channels.fetch(defaultChId).catch(() => null);
      }
      if (!targetChannel) targetChannel = interaction.channel;

      const unitPrice = parseVndAmount(priceRaw);
      if (unitPrice === null || unitPrice <= 0) {
        return interaction.reply({
          content: '❌ Giá tiền không hợp lệ. Ví dụ hợp lệ: `150.000`, `150000`, `150k`.',
          flags: MessageFlags.Ephemeral
        });
      }

      const voucher = parseVoucherAmount(voucherRaw);
      if (voucher === null) {
        return interaction.reply({
          content: '❌ Voucher không hợp lệ. Nhập số để trừ x1.000đ (vd: `2` = 2.000đ, `20` = 20.000đ) hoặc `20.000đ`.',
          flags: MessageFlags.Ephemeral
        });
      }

      if (!targetChannel?.isTextBased()) {
        return interaction.reply({ content: '❌ Kênh xuất hóa đơn không hợp lệ.', flags: MessageFlags.Ephemeral });
      }

      const me = interaction.guild.members.me || await interaction.guild.members.fetchMe().catch(() => null);
      const perms = me && targetChannel.permissionsFor(me);
      if (!perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
        return interaction.reply({
          content: `❌ Bot cần quyền **Xem kênh**, **Gửi tin nhắn** và **Nhúng liên kết** trong ${targetChannel}.`,
          flags: MessageFlags.Ephemeral
        });
      }

      const member = await interaction.guild.members.fetch(customer.id).catch(() => null);
      const customerTag = member?.displayName || customer.globalName || customer.username;

      let receipt;
      try {
        receipt = createReceipt({
          guildId,
          storeName,
          customerId: customer.id,
          customerTag,
          sellerId: interaction.user.id,
          sellerTag: interaction.user.username,
          channelId: targetChannel.id,
          items: [{ name: productName, qty, price: unitPrice }],
          voucher,
          paymentStatus,
          orderStatus,
          customOrderId,
          note
        });
      } catch (err) {
        const dup = /UNIQUE/i.test(err.message);
        return interaction.reply({
          content: dup
            ? `❌ Mã đơn \`${customOrderId?.toUpperCase()}\` đã tồn tại. Dùng \`/store manage\` hoặc \`/store update\` để sửa đơn này.`
            : `❌ Không tạo được hóa đơn: ${err.message}`,
          flags: MessageFlags.Ephemeral
        });
      }

      const receiptEmbed = buildReceiptEmbed(receipt, interaction.guild);
      const payload = {
        content: `🧾 Hóa đơn **${receipt.orderId}** cho <@${customer.id}>`,
        embeds: [receiptEmbed],
        components: buildReceiptComponents(receipt),
        allowedMentions: { users: [customer.id] }
      };

      const sent = await targetChannel.send(payload);
      db.prepare('UPDATE store_receipts SET messageId = ? WHERE id = ?').run(sent.id, receipt.id);
      const receiptUrl = `https://discord.com/channels/${guildId}/${targetChannel.id}/${sent.id}`;

      // Gửi hóa đơn qua DM cho khách hàng kèm nút mở form Feedback trực tiếp
      const dmRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`feedback:confirm:${receipt.id}`)
          .setLabel('Gửi Feedback đơn hàng')
          .setEmoji('⭐')
          .setStyle(ButtonStyle.Primary)
      );
      const dmSent = await customer.send({
        content: `🧾 Hoá đơn đơn hàng **\`${receipt.orderId}\`** của bạn từ **${storeName}**!\n💡 Bạn có thể bấm nút bên dưới hoặc dùng \`/feedback ${receipt.orderId}\` để đánh giá đơn hàng.`,
        embeds: [receiptEmbed],
        components: [dmRow]
      }).then(() => true).catch(() => false);

      return interaction.reply({
        content: [
          `✅ Đã tạo đơn **\`${receipt.orderId}\`** và xuất hóa đơn tới ${targetChannel}!`,
          `🔗 **Link Feedback cho khách:** ${receiptUrl}`,
          `📩 **Gửi DM cho <@${customer.id}>:** ${dmSent ? 'Đã gửi thành công' : 'Không gửi được (khách đang khoá DM)'}`
        ].join('\n'),
        flags: MessageFlags.Ephemeral
      });
    }

    if (sub === 'manage') {
      const orderQuery = interaction.options.getString('ma-don')?.trim() || '';
      const customer = interaction.options.getUser('khach-hang');
      const paymentStatus = interaction.options.getString('payment');
      const orderStatus = interaction.options.getString('status');
      const dateRaw = interaction.options.getString('ngay');
      const dateKey = dateRaw ? parseDateKey(dateRaw) : null;
      if (dateRaw && !dateKey) {
        return interaction.reply({ content: '❌ Định dạng ngày không hợp lệ (vd: `hom-nay`, `04/12/2026`, `20261204`).', flags: MessageFlags.Ephemeral });
      }

      if (orderQuery && !customer && !paymentStatus && !orderStatus && !dateKey) {
        const exact = getReceiptByOrderId(guildId, orderQuery);
        if (exact) {
          return interaction.reply({ ...buildOrderManagePayload(guildId, exact), flags: MessageFlags.Ephemeral });
        }
      }

      const payload = buildStoreDashboardPayload(guildId, {
        page: 1,
        search: orderQuery,
        customerId: customer?.id || null,
        paymentStatus,
        orderStatus,
        dateKey
      });
      return interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
    }

    if (sub === 'update') {
      const orderId = interaction.options.getString('ma-don', true);
      const customer = interaction.options.getUser('khach-hang');
      const productName = interaction.options.getString('san-pham');
      const priceRaw = interaction.options.getString('gia');
      const qty = interaction.options.getInteger('so-luong');
      const voucherRaw = interaction.options.getString('voucher');
      const paymentStatus = interaction.options.getString('payment');
      const orderStatus = interaction.options.getString('status');
      const storeName = interaction.options.getString('cua-hang');
      const noteRaw = interaction.options.getString('ghi-chu');

      const patch = {};
      if (customer) {
        const member = await interaction.guild.members.fetch(customer.id).catch(() => null);
        patch.customerId = customer.id;
        patch.customerTag = member?.displayName || customer.globalName || customer.username;
      }
      if (productName !== null) patch.productName = productName;
      if (qty !== null) patch.qty = qty;
      if (priceRaw !== null) {
        const parsed = parseVndAmount(priceRaw);
        if (parsed === null || parsed <= 0) {
          return interaction.reply({ content: '❌ Giá tiền không hợp lệ.', flags: MessageFlags.Ephemeral });
        }
        patch.unitPrice = parsed;
      }
      if (voucherRaw !== null) {
        const v = parseVoucherAmount(voucherRaw);
        if (v === null) {
          return interaction.reply({
            content: '❌ Voucher không hợp lệ. Nhập số x1.000đ (vd: `0`, `2`, `20`) hoặc `20.000đ`.',
            flags: MessageFlags.Ephemeral
          });
        }
        patch.voucher = v;
      }
      if (paymentStatus) patch.paymentStatus = paymentStatus;
      if (orderStatus) patch.orderStatus = orderStatus;
      if (storeName !== null) patch.storeName = storeName;
      if (noteRaw !== null) patch.note = noteRaw.trim() === '-' ? null : noteRaw.trim();

      if (!Object.keys(patch).length) {
        return interaction.reply({
          content: '❌ Bạn cần chọn ít nhất 1 thông tin muốn cập nhật cho đơn hàng.',
          flags: MessageFlags.Ephemeral
        });
      }

      const res = updateReceipt(guildId, orderId, patch, {
        id: interaction.user.id,
        tag: interaction.user.username
      });
      if (res.error === 'NOT_FOUND') {
        return interaction.reply({
          content: `❌ Không tìm thấy mã đơn \`${orderId.toUpperCase()}\`. Dùng \`/store manage\` để tìm kiếm và chọn đơn.`,
          flags: MessageFlags.Ephemeral
        });
      }

      const sync = await syncReceiptMessage(interaction.guild, res.receipt);
      return interaction.reply({
        content: [
          `✅ Đã cập nhật đơn **${res.receipt.orderId}**${sync.messageUrl ? ` ([xem hóa đơn gốc](${sync.messageUrl}))` : ''}.`,
          res.changes.length ? `📝 Thay đổi: ${res.changes.join(' · ')}` : ''
        ].filter(Boolean).join('\n'),
        embeds: [buildReceiptEmbed(res.receipt)],
        flags: MessageFlags.Ephemeral
      });
    }

    if (sub === 'orders') {
      const orders = listRecentOrders(guildId, 12);
      if (!orders.length) {
        return interaction.reply({ content: '📭 Chưa có đơn hàng Ticket nào.', flags: MessageFlags.Ephemeral });
      }
      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle(`📋 ${orders.length} Đơn Hàng Ticket Gần Nhất`)
        .setDescription(
          orders.map((o) =>
            `• **\`${o.orderNo}\`** | \`${o.status}\` | **${formatVnd(o.amountVnd)}** | <@${o.userId}> — <t:${Math.floor(o.createdAt / 1000)}:R>`
          ).join('\n')
        );
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    if (sub === 'stats') {
      const range = interaction.options.getString('loai', true);
      const embed = buildStatsEmbed(guildId, range === 'view' ? 'all' : range, settings);
      if (range === 'view') {
        return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      }
      const targetId = settings.statsChannelId || interaction.channelId;
      const ch = await interaction.guild.channels.fetch(targetId).catch(() => null);
      if (!ch || !ch.isTextBased()) {
        return interaction.reply({ content: '❌ Không tìm thấy kênh stats.', flags: MessageFlags.Ephemeral });
      }
      await ch.send({ embeds: [embed] });
      return interaction.reply({ content: `✅ Đã đăng báo cáo doanh thu vào <#${ch.id}>.`, flags: MessageFlags.Ephemeral });
    }

    if (sub === 'add-product') {
      const type = interaction.options.getString('danh-muc', true);
      const name = interaction.options.getString('ten', true);
      const sku = interaction.options.getString('sku', true);
      const priceVnd = parseVndPrice(interaction.options.getString('gia', true));
      if (!Number.isFinite(priceVnd) || priceVnd < 1000) {
        return interaction.reply({ content: '❌ Giá không hợp lệ (tối thiểu 1.000đ).', flags: MessageFlags.Ephemeral });
      }
      const rawSpec = interaction.options.getString('thong-so') || '';
      const spec = {};
      for (const part of rawSpec.split(';')) {
        const [k, ...rest] = part.split('=');
        if (k && rest.length) spec[k.trim()] = rest.join('=').trim();
      }
      try {
        const prod = addProduct(guildId, { type, name, sku, spec, priceVnd });
        return interaction.reply({
          content: `✅ Đã thêm sản phẩm **${prod.name}** (\`${prod.sku}\` • \`${prod.type}\`) — **${formatVnd(prod.priceVnd)}**.`,
          flags: MessageFlags.Ephemeral
        });
      } catch (err) {
        return interaction.reply({
          content: `❌ Không thể thêm sản phẩm (SKU \`${sku.toUpperCase()}\` có thể đã tồn tại): ${err.message}`,
          flags: MessageFlags.Ephemeral
        });
      }
    }

    if (sub === 'set-price') {
      const sku = interaction.options.getString('sku', true);
      const priceVnd = parseVndPrice(interaction.options.getString('gia', true));
      if (!Number.isFinite(priceVnd) || priceVnd < 1000) {
        return interaction.reply({ content: '❌ Giá không hợp lệ (tối thiểu 1.000đ).', flags: MessageFlags.Ephemeral });
      }
      const updated = setProductPrice(guildId, sku, priceVnd);
      if (!updated) {
        return interaction.reply({ content: `❌ Không tìm thấy SKU \`${sku}\`.`, flags: MessageFlags.Ephemeral });
      }
      return interaction.reply({
        content: `✅ Đã cập nhật giá **${updated.name}** (\`${updated.sku}\`) thành **${formatVnd(updated.priceVnd)}**.`,
        flags: MessageFlags.Ephemeral
      });
    }

    if (sub === 'toggle-plan') {
      const sku = interaction.options.getString('sku', true);
      const enabled = interaction.options.getBoolean('kich-hoat', true);
      const updated = toggleProduct(guildId, sku, enabled);
      if (!updated) {
        return interaction.reply({ content: `❌ Không tìm thấy SKU \`${sku}\`.`, flags: MessageFlags.Ephemeral });
      }
      return interaction.reply({
        content: `✅ Đã ${enabled ? '**Bật**' : '**Tắt**'} gói **${updated.name}** (\`${updated.sku}\`).`,
        flags: MessageFlags.Ephemeral
      });
    }

    if (sub === 'list-products') {
      const prods = listProducts(guildId, { activeOnly: false });
      const embed = new EmbedBuilder()
        .setColor(0x7c3aed)
        .setTitle(`📦 Danh Sách Sản Phẩm (${prods.length})`)
        .setDescription(
          prods.map((p) =>
            `${p.active ? '🟢' : '🔴'} \`${p.sku}\` (**${p.type}**) — **${p.name}** • \`${formatVnd(p.priceVnd)}\``
          ).join('\n').slice(0, 4000)
        );
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    if (sub === 'setup') {
      const patch = {};
      const storeName = interaction.options.getString('ten-shop');
      const cat = interaction.options.getChannel('category-ticket');
      const staffRole = interaction.options.getRole('role-staff');
      const custRole = interaction.options.getRole('role-khach');
      const receiptCh = interaction.options.getChannel('kenh-hoa-don');
      const fbCh = interaction.options.getChannel('kenh-feedback');
      const adminLog = interaction.options.getChannel('kenh-admin-log');
      const statsCh = interaction.options.getChannel('kenh-stats');
      const billingDays = interaction.options.getInteger('chu-ky-ngay');
      const rateLimit = interaction.options.getInteger('cooldown-ticket');

      if (storeName) patch.storeName = storeName.trim();
      if (cat) patch.ticketCategoryId = cat.id;
      if (staffRole) patch.staffRoleId = staffRole.id;
      if (custRole) patch.customerRoleId = custRole.id;
      if (receiptCh) patch.salesLogChannelId = receiptCh.id;
      if (adminLog) patch.adminLogChannelId = adminLog.id;
      if (statsCh) patch.statsChannelId = statsCh.id;
      if (billingDays !== null) patch.billingDays = billingDays;
      if (rateLimit !== null) patch.rateLimitMinutes = rateLimit;

      const next = saveCommerceSettings(guildId, patch);
      const savedReceipt = saveStoreSettings(guildId, {
        storeName: storeName || undefined,
        receiptChannelId: receiptCh ? receiptCh.id : undefined,
        feedbackChannelId: fbCh ? fbCh.id : undefined
      });

      const embed = new EmbedBuilder()
        .setColor(0x10b981)
        .setTitle('⚙️ Cấu Hình Store Thành Công')
        .addFields(
          { name: 'Tên Store', value: `\`${next.storeName}\``, inline: true },
          { name: 'Category Ticket', value: next.ticketCategoryId ? `<#${next.ticketCategoryId}>` : '`Mặc định`', inline: true },
          { name: 'Role Staff', value: next.staffRoleId ? `<@&${next.staffRoleId}>` : '`Chưa đặt`', inline: true },
          { name: 'Role Khách hàng', value: next.customerRoleId ? `<@&${next.customerRoleId}>` : '`Chưa đặt`', inline: true },
          { name: 'Kênh Hoá đơn', value: `<#${savedReceipt.receiptChannelId || DEFAULT_STORE_CHANNEL_ID}>`, inline: true },
          { name: 'Kênh Feedback', value: `<#${savedReceipt.feedbackChannelId || DEFAULT_STORE_CHANNEL_ID}>`, inline: true },
          { name: 'Kênh Admin Log', value: next.adminLogChannelId ? `<#${next.adminLogChannelId}>` : '`Chưa đặt`', inline: true },
          { name: 'Kênh Stats', value: next.statsChannelId ? `<#${next.statsChannelId}>` : '`Chưa đặt`', inline: true },
          { name: 'Chu kỳ / Cooldown', value: `\`${next.billingDays} ngày\` / \`${next.rateLimitMinutes} phút\``, inline: true }
        );
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }
  }
};
