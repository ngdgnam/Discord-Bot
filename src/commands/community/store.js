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
const vndTiers = require('../../services/vndTiers');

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

const VND_ACTION_CHOICES = [
  { name: 'Cộng tiền vnđ (tích luỹ dịch vụ)', value: 'add' },
  { name: 'Trừ tiền vnđ', value: 'sub' },
  { name: 'Đặt số dư vnđ cố định', value: 'set' },
  { name: 'Đồng bộ lại Role Buyer', value: 'sync' }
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
    .setDescription('Hệ thống Store tổng hợp: gian hàng, số dư vnđ, hạng Buyer, đơn hàng & feedback')
    .setDMPermission(false)
    .addSubcommand((sub) => sub
      .setName('open')
      .setDescription('Mở bảng Ticket GZW: Mua hàng, Partner, Hỗ trợ & Liên hệ BQT'))
    .addSubcommand((sub) => sub
      .setName('subscriptions')
      .setDescription('Xem các gói dịch vụ đang hoạt động của bạn'))
    .addSubcommand((sub) => sub
      .setName('my-stats')
      .setDescription('Xem số dư vnđ, hạng Buyer, dịch vụ đã dùng & Staff phụ trách')
      .addUserOption((o) => o.setName('khach-hang').setDescription('Xem thống kê của thành viên khác (tuỳ chọn)')))
    .addSubcommand((sub) => sub
      .setName('tiers')
      .setDescription('Xem bảng mốc Role Buyer theo số dư vnđ & Top VIP Buyer'))
    .addSubcommand((sub) => sub
      .setName('feedback')
      .setDescription('Nhập mã đơn hàng để xác nhận và mở form gửi Feedback')
      .addStringOption((o) => o
        .setName('ma-don')
        .setDescription('Mã đơn hàng (vd: GZW-399D94 hoặc NV-20261206-0001)')
        .setRequired(true)
        .setAutocomplete(true)))
    .addSubcommand((sub) => sub
      .setName('create')
      .setDescription('[Quản trị] Tạo đơn hàng, xuất hóa đơn, cộng vnđ & cấp Role Buyer')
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
      .addChannelOption((o) => o.setName('kenh').setDescription('Kênh xuất hóa đơn (bỏ trống = kênh mặc định)')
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
      .setDescription('[Quản trị] Xem danh sách đơn đặt từ Ticket gần đây & Staff phụ trách'))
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
      .setName('vnd')
      .setDescription('[Quản trị] Cộng/trừ/đặt số dư vnđ dịch vụ & tự động cấp Role Buyer')
      .addStringOption((o) => o.setName('hanh-dong').setDescription('Thao tác trên ví vnđ').setRequired(true).addChoices(...VND_ACTION_CHOICES))
      .addUserOption((o) => o.setName('khach-hang').setDescription('Khách hàng (@user)').setRequired(true))
      .addStringOption((o) => o.setName('so-tien').setDescription('Số tiền vnđ (vd: 50k, 100.000, 500000; bỏ trống nếu chọn sync)'))
      .addStringOption((o) => o.setName('dich-vu').setDescription('Tên dịch vụ khách sử dụng (vd: Thuê Bot, Mua VPS)').setMaxLength(100))
      .addStringOption((o) => o.setName('ghi-chu').setDescription('Ghi chú bổ sung (tuỳ chọn)').setMaxLength(200)))
    .addSubcommand((sub) => sub
      .setName('setup-tiers')
      .setDescription('[Quản trị] Liên kết hoặc tạo tự động 6 Role Buyer theo thứ tự mốc vnđ')
      .addRoleOption((o) => o.setName('starlight').setDescription('1. Starlight Buyer (50.000đ)'))
      .addRoleOption((o) => o.setName('nova').setDescription('2. Nova Buyer (100.000đ)'))
      .addRoleOption((o) => o.setName('nebula').setDescription('3. Nebula Buyer (500.000đ)'))
      .addRoleOption((o) => o.setName('supernova').setDescription('4. Supernova Buyer (1.000.000đ)'))
      .addRoleOption((o) => o.setName('galactic').setDescription('5. Galactic Buyer (1.500.000đ)'))
      .addRoleOption((o) => o.setName('cosmic').setDescription('6. Cosmic Buyer (2.000.000đ)'))
      .addBooleanOption((o) => o.setName('giu-role-cu').setDescription('true = giữ mọi role thấp hơn, false = chỉ giữ role hạng cao nhất'))
      .addBooleanOption((o) => o.setName('tao-role-tu-dong').setDescription('true = tự động tạo các Role Buyer còn thiếu trong server')))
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
      .addChannelOption((o) => o.setName('kenh-hoa-don').setDescription('Kênh xuất hóa đơn & nhận feedback').addChannelTypes(ChannelType.GuildText, ChannelType.PublicThread, ChannelType.PrivateThread))
      .addChannelOption((o) => o.setName('kenh-feedback').setDescription('Kênh nhận thẻ Feedback').addChannelTypes(ChannelType.GuildText, ChannelType.PublicThread, ChannelType.PrivateThread))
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

    if (sub === 'my-stats') {
      const targetUser = interaction.options.getUser('khach-hang') || interaction.user;
      const embed = vndTiers.buildCustomerStatsEmbed(interaction.guild, targetUser, guildId);
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    if (sub === 'tiers') {
      const embed = vndTiers.buildBuyerTiersEmbed(interaction.guild, guildId);
      return interaction.reply({ embeds: [embed] });
    }

    if (sub === 'feedback') {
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

    if (!hasStaffAccess(interaction.member, settings)) {
      return interaction.reply({
        content: '❌ Bạn cần quyền **Quản lý Server / Tin nhắn** hoặc role Staff đã cấu hình để dùng lệnh quản trị Store.',
        flags: MessageFlags.Ephemeral
      });
    }

    if (sub === 'vnd') {
      const action = interaction.options.getString('hanh-dong', true);
      const targetUser = interaction.options.getUser('khach-hang', true);
      const amountRaw = interaction.options.getString('so-tien');
      const serviceName = interaction.options.getString('dich-vu')?.trim() || null;
      const note = interaction.options.getString('ghi-chu')?.trim() || null;

      if (action === 'sync') {
        const wallet = vndTiers.getVndWallet(guildId, targetUser.id);
        const sync = await vndTiers.syncBuyerRoles(interaction.guild, targetUser.id, wallet.balanceVnd);
        return interaction.reply({
          content: [
            `✅ Đã đồng bộ Role Buyer cho <@${targetUser.id}>!`,
            `💵 Số dư tích luỹ: **${vndTiers.formatVndCurrency(wallet.balanceVnd)}**`,
            `👑 Hạng hiện tại: ${sync.tier ? `${sync.tier.emoji} **${sync.tier.name}**` : '`Chưa đạt mốc 50.000 vnđ`'}`,
            sync.addedRoles.length ? `➕ Đã cấp role: ${sync.addedRoles.map((r) => `<@&${r.id}>`).join(', ')}` : null,
            sync.removedRoles.length ? `➖ Đã gỡ role cũ: ${sync.removedRoles.map((r) => `<@&${r.id}>`).join(', ')}` : null,
            sync.missingRoleName ? `⚠️ Chưa tìm thấy role **${sync.missingRoleName}** trong server — hãy dùng \`/store setup-tiers\` để liên kết hoặc tạo tự động.` : null
          ].filter(Boolean).join('\n'),
          flags: MessageFlags.Ephemeral,
          allowedMentions: { parse: [] }
        });
      }

      const amountVnd = parseVndAmount(amountRaw);
      if (amountVnd === null || (action !== 'set' && amountVnd <= 0)) {
        return interaction.reply({
          content: '❌ Số tiền không hợp lệ. Ví dụ hợp lệ: `50k`, `100.000`, `500000`.',
          flags: MessageFlags.Ephemeral
        });
      }

      let res;
      if (action === 'add') {
        res = vndTiers.addVnd(guildId, targetUser.id, amountVnd, {
          source: 'manual_add',
          serviceName: serviceName || 'Sử dụng dịch vụ Server',
          staffId: interaction.user.id,
          staffTag: interaction.user.username,
          note
        });
      } else if (action === 'sub') {
        res = vndTiers.deductVnd(guildId, targetUser.id, amountVnd, {
          source: 'manual_sub',
          serviceName: serviceName || 'Điều chỉnh trừ vnđ',
          staffId: interaction.user.id,
          staffTag: interaction.user.username,
          note
        });
      } else {
        res = vndTiers.setVndBalance(guildId, targetUser.id, amountVnd, {
          serviceName: serviceName || 'Đặt lại số dư vnđ',
          staffId: interaction.user.id,
          staffTag: interaction.user.username,
          note
        });
      }

      const sync = await vndTiers.syncBuyerRoles(interaction.guild, targetUser.id, res.wallet.balanceVnd);
      const verb = action === 'add' ? `Đã cộng **+${vndTiers.formatVndCurrency(amountVnd)}**`
        : action === 'sub' ? `Đã trừ **-${vndTiers.formatVndCurrency(amountVnd)}**`
          : `Đã đặt số dư thành **${vndTiers.formatVndCurrency(amountVnd)}**`;

      return interaction.reply({
        content: [
          `✅ ${verb} cho <@${targetUser.id}>!`,
          `💵 Số dư mới: **${vndTiers.formatVndCurrency(res.wallet.balanceVnd)}**`,
          serviceName ? `🛍️ Dịch vụ ghi nhận: **${serviceName}**` : null,
          `👑 Hạng Buyer: ${sync.tier ? `${sync.tier.emoji} **${sync.tier.name}**` : '`Chưa đạt mốc 50.000 vnđ`'}`,
          sync.addedRoles.length ? `🎉 Tự động cấp role: ${sync.addedRoles.map((r) => `<@&${r.id}>`).join(', ')}` : null,
          sync.removedRoles.length ? `🔄 Đã cập nhật gỡ role cũ: ${sync.removedRoles.map((r) => `<@&${r.id}>`).join(', ')}` : null,
          sync.missingRoleName ? `⚠️ Server chưa có role **${sync.missingRoleName}** — dùng \`/store setup-tiers tao-role-tu-dong:true\` để tạo nhanh!` : null
        ].filter(Boolean).join('\n'),
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] }
      });
    }

    if (sub === 'setup-tiers') {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles) && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        return interaction.reply({ content: '❌ Bạn cần quyền **Quản lý Role / Quản lý Server** để cấu hình Role Buyer.', flags: MessageFlags.Ephemeral });
      }
      const stackOpt = interaction.options.getBoolean('giu-role-cu');
      const autoCreate = interaction.options.getBoolean('tao-role-tu-dong') || false;

      if (stackOpt !== null) {
        saveCommerceSettings(guildId, { stackBuyerRoles: stackOpt ? 1 : 0 });
      }

      const linked = [];
      for (const tier of vndTiers.BUYER_TIERS) {
        const pickedRole = interaction.options.getRole(tier.id);
        if (pickedRole) {
          vndTiers.setTierRole(guildId, tier.id, pickedRole.id);
          linked.push(`• **${tier.rank}. ${tier.name}** (${vndTiers.formatVndShort(tier.minVnd)}) → <@&${pickedRole.id}>`);
        } else if (autoCreate) {
          const existing = vndTiers.resolveTierRoleInGuild(interaction.guild, tier, vndTiers.getTierRolesConfig(guildId)[tier.id]);
          if (existing) {
            vndTiers.setTierRole(guildId, tier.id, existing.id);
            linked.push(`• **${tier.rank}. ${tier.name}** → Đã khớp sẵn <@&${existing.id}>`);
          } else {
            const created = await interaction.guild.roles.create({
              name: tier.name,
              color: tier.color,
              reason: 'Tự động tạo Role Buyer theo mốc chi tiêu vnđ'
            }).catch(() => null);
            if (created) {
              vndTiers.setTierRole(guildId, tier.id, created.id);
              linked.push(`• **${tier.rank}. ${tier.name}** → ✨ Đã tạo mới <@&${created.id}>`);
            } else {
              linked.push(`• **${tier.rank}. ${tier.name}** → ❌ Không thể tạo (kiểm tra quyền Manage Roles của bot)`);
            }
          }
        }
      }

      const updatedCfg = getCommerceSettings(guildId);
      const embed = vndTiers.buildBuyerTiersEmbed(interaction.guild, guildId);
      embed.addFields({
        name: '⚙️ Chế độ Role Buyer',
        value: updatedCfg.stackBuyerRoles ? 'Giữ tất cả role các mốc đã đạt (Stack)' : 'Chỉ giữ role hạng cao nhất hiện tại (Nâng cấp thay thế)',
        inline: false
      });

      return interaction.reply({
        content: linked.length ? `✅ Đã cập nhật cấu hình Role Buyer:\n${linked.join('\n')}` : '✅ Đã lưu cấu hình Role Buyer hiện tại:',
        embeds: [embed],
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] }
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
          claimedBy: interaction.user.id,
          claimedByTag: interaction.user.username,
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

      // Tự động cộng tiền ảo vnđ & cập nhật Role Buyer nếu đơn đã PAID và chưa CANCELLED
      let vndNote = null;
      if (receipt.paymentStatus === 'PAID' && receipt.orderStatus !== 'CANCELLED' && receipt.total > 0) {
        const vndRes = vndTiers.addVnd(guildId, customer.id, receipt.total, {
          source: 'receipt',
          orderId: receipt.orderId,
          serviceName: qty > 1 ? `${productName} ×${qty}` : productName,
          staffId: interaction.user.id,
          staffTag: interaction.user.username,
          refId: `order:${String(receipt.orderId).toUpperCase()}`
        });
        if (vndRes.ok) {
          const sync = await vndTiers.syncBuyerRoles(interaction.guild, customer.id, vndRes.wallet.balanceVnd);
          const tierStr = sync.tier ? `${sync.tier.emoji} **${sync.tier.name}**` : 'Chưa đạt mốc 50.000 vnđ';
          vndNote = `💎 **Số dư vnđ:** +${vndTiers.formatVndCurrency(receipt.total)} → Tổng **${vndTiers.formatVndCurrency(vndRes.wallet.balanceVnd)}** (${tierStr})`;
        }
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

      const dmRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`feedback:confirm:${receipt.id}`)
          .setLabel('Gửi Feedback đơn hàng')
          .setEmoji('⭐')
          .setStyle(ButtonStyle.Primary)
      );
      const dmSent = await customer.send({
        content: [
          `🧾 Hoá đơn đơn hàng **\`${receipt.orderId}\`** của bạn từ **${storeName}**!`,
          vndNote,
          `💡 Bạn có thể bấm nút bên dưới hoặc dùng \`/store feedback ma-don:${receipt.orderId}\` để đánh giá đơn hàng.`
        ].filter(Boolean).join('\n'),
        embeds: [receiptEmbed],
        components: [dmRow]
      }).then(() => true).catch(() => false);

      return interaction.reply({
        content: [
          `✅ Đã tạo đơn **\`${receipt.orderId}\`** và xuất hóa đơn tới ${targetChannel}!`,
          vndNote,
          `🔗 **Link Feedback cho khách:** ${receiptUrl}`,
          `📩 **Gửi DM cho <@${customer.id}>:** ${dmSent ? 'Đã gửi thành công' : 'Không gửi được (khách đang khoá DM)'}`
        ].filter(Boolean).join('\n'),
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
      const beforeReceipt = getReceiptByOrderId(guildId, orderId);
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

      // Đồng bộ ví vnđ nếu đơn chuyển sang PAID hoặc sang CANCELLED/REFUNDED
      const r = res.receipt;
      if (r.paymentStatus === 'PAID' && r.orderStatus !== 'CANCELLED' && r.total > 0) {
        let items = [];
        try { items = JSON.parse(r.itemsJson || '[]'); } catch { items = []; }
        const svc = items.map((i) => `${i.name}${i.qty > 1 ? ` ×${i.qty}` : ''}`).join(', ') || 'Dịch vụ Store';
        const vndRes = vndTiers.addVnd(guildId, r.customerId, r.total, {
          source: 'receipt',
          orderId: r.orderId,
          serviceName: svc,
          staffId: r.claimedBy || r.sellerId || interaction.user.id,
          staffTag: r.claimedByTag || r.sellerTag || interaction.user.username,
          refId: `order:${String(r.orderId).toUpperCase()}`
        });
        if (vndRes.ok) {
          await vndTiers.syncBuyerRoles(interaction.guild, r.customerId, vndRes.wallet.balanceVnd);
        }
      } else if (beforeReceipt && beforeReceipt.paymentStatus === 'PAID' && beforeReceipt.orderStatus !== 'CANCELLED' && (r.orderStatus === 'CANCELLED' || r.paymentStatus === 'REFUNDED') && beforeReceipt.total > 0) {
        const refRes = vndTiers.deductVnd(guildId, r.customerId, beforeReceipt.total, {
          source: 'refund',
          orderId: r.orderId,
          serviceName: `Hoàn/huỷ đơn ${r.orderId}`,
          staffId: interaction.user.id,
          staffTag: interaction.user.username,
          refId: `refund:${String(r.orderId).toUpperCase()}`
        });
        if (refRes.ok) {
          await vndTiers.syncBuyerRoles(interaction.guild, r.customerId, refRes.wallet.balanceVnd);
        }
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
          orders.map((o) => {
            const staffInfo = o.claimedBy ? `🧑‍💼 <@${o.claimedBy}>` : '⏳ Chưa nhận';
            return `• **\`${o.orderNo}\`** | \`${o.status}\` | **${formatVnd(o.amountVnd)}** | Khách: <@${o.userId}> | ${staffInfo} — <t:${Math.floor(o.createdAt / 1000)}:R>`;
          }).join('\n')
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
