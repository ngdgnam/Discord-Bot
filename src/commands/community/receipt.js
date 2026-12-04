'use strict';

const {
  SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags
} = require('discord.js');
const db = require('../../database/db');
const {
  parseVndAmount,
  parseVoucherAmount,
  formatVnd,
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

module.exports = {
  group: 'Cộng đồng (Quản trị)',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('receipt')
    .setDescription('Hệ thống Store: tạo đơn, tra cứu/cập nhật/thống kê tổng hợp & feedback')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .setDMPermission(false)
    .addSubcommand((sub) => sub
      .setName('create')
      .setDescription('Tạo đơn hàng mới & xuất hóa đơn kèm nút feedback')
      .addUserOption((o) => o.setName('khach-hang').setDescription('Khách hàng nhận hóa đơn (@user)').setRequired(true))
      .addStringOption((o) => o.setName('san-pham').setDescription('Tên sản phẩm (vd: Premium)').setRequired(true).setMaxLength(60))
      .addStringOption((o) => o.setName('gia').setDescription('Đơn giá (vd: 150.000, 150000, 150k)').setRequired(true))
      .addStringOption((o) => o.setName('ma-don').setDescription('Mã đơn hàng (bỏ trống bot tự tạo NV-YYYYMMDD-0001)').setMaxLength(32))
      .addIntegerOption((o) => o.setName('so-luong').setDescription('Số lượng (mặc định 1)').setMinValue(1).setMaxValue(999))
      .addStringOption((o) => o.setName('voucher').setDescription('Giảm giá: nhập số x1.000đ (vd: 2 = 2.000đ, 20 = 20.000đ; hoặc 20.000đ)'))
      .addStringOption((o) => o.setName('payment').setDescription('Trạng thái thanh toán (mặc định PAID)').addChoices(...PAYMENT_CHOICES))
      .addStringOption((o) => o.setName('status').setDescription('Trạng thái đơn hàng (mặc định COMPLETED)').addChoices(...STATUS_CHOICES))
      .addStringOption((o) => o.setName('cua-hang').setDescription('Tên cửa hàng (mặc định theo /receipt setup hoặc NOVA STORE)').setMaxLength(28))
      .addStringOption((o) => o.setName('ghi-chu').setDescription('Ghi chú thêm trên hóa đơn').setMaxLength(300))
      .addChannelOption((o) => o.setName('kenh').setDescription('Kênh xuất hóa đơn (bỏ trống = kênh mặc định/hiện tại)')
        .addChannelTypes(ChannelType.GuildText, ChannelType.PublicThread, ChannelType.PrivateThread)))
    .addSubcommand((sub) => sub
      .setName('manage')
      .setDescription('Bảng quản lý tổng hợp: xem đơn, tìm kiếm, cập nhật nhanh, huỷ & thống kê')
      .addStringOption((o) => o.setName('ma-don').setDescription('Tìm nhanh theo Mã đơn / Tên khách / Tên shop (tuỳ chọn)').setAutocomplete(true))
      .addUserOption((o) => o.setName('khach-hang').setDescription('Lọc đơn theo khách hàng (tuỳ chọn)'))
      .addStringOption((o) => o.setName('payment').setDescription('Lọc theo thanh toán (tuỳ chọn)').addChoices(...PAYMENT_CHOICES))
      .addStringOption((o) => o.setName('status').setDescription('Lọc theo trạng thái (tuỳ chọn)').addChoices(...STATUS_CHOICES))
      .addStringOption((o) => o.setName('ngay').setDescription('Lọc theo ngày: hom-nay, 04/12/2026, 20261204')))
    .addSubcommand((sub) => sub
      .setName('update')
      .setDescription('Cập nhật nhanh nhiều thông tin của một đơn theo Mã đơn')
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
      .setName('setup')
      .setDescription('Cấu hình mặc định cho hệ thống Store')
      .addStringOption((o) => o.setName('cua-hang').setDescription('Tên cửa hàng mặc định (vd: NOVA STORE)').setMaxLength(28))
      .addChannelOption((o) => o.setName('kenh-hoa-don').setDescription('Kênh mặc định để xuất hóa đơn')
        .addChannelTypes(ChannelType.GuildText, ChannelType.PublicThread, ChannelType.PrivateThread))
      .addChannelOption((o) => o.setName('kenh-feedback').setDescription('Kênh nhận thẻ Feedback từ khách hàng')
        .addChannelTypes(ChannelType.GuildText, ChannelType.PublicThread, ChannelType.PrivateThread))),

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
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
      return interaction.reply({
        content: '❌ Bạn cần quyền **Quản lý tin nhắn** để dùng hệ thống Store.',
        flags: MessageFlags.Ephemeral
      });
    }

    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guildId;
    const settings = getStoreSettings(guildId);

    if (sub === 'setup') {
      const storeName = interaction.options.getString('cua-hang');
      const receiptCh = interaction.options.getChannel('kenh-hoa-don');
      const fbCh = interaction.options.getChannel('kenh-feedback');
      const saved = saveStoreSettings(guildId, {
        storeName: storeName || undefined,
        receiptChannelId: receiptCh ? receiptCh.id : undefined,
        feedbackChannelId: fbCh ? fbCh.id : undefined
      });
      return interaction.reply({
        content: [
          '✅ **Đã lưu cấu hình Store:**',
          `🏪 Tên cửa hàng: **${saved.storeName}**`,
          `🧾 Kênh hóa đơn mặc định: ${saved.receiptChannelId ? `<#${saved.receiptChannelId}>` : '_Kênh hiện tại khi dùng lệnh_'}`,
          `⭐ Kênh feedback: ${saved.feedbackChannelId ? `<#${saved.feedbackChannelId}>` : '_Theo cấu hình /setup social hoặc tại hóa đơn_'}`
        ].join('\n'),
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
      const storeName = interaction.options.getString('cua-hang')?.trim() || settings.storeName;
      const note = interaction.options.getString('ghi-chu')?.trim() || null;

      let targetChannel = interaction.options.getChannel('kenh');
      if (!targetChannel && settings.receiptChannelId) {
        targetChannel = await interaction.guild.channels.fetch(settings.receiptChannelId).catch(() => null);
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
            ? `❌ Mã đơn \`${customOrderId?.toUpperCase()}\` đã tồn tại. Dùng \`/receipt manage\` hoặc \`/receipt update\` để sửa đơn này.`
            : `❌ Không tạo được hóa đơn: ${err.message}`,
          flags: MessageFlags.Ephemeral
        });
      }

      const payload = {
        content: `🧾 Hóa đơn **${receipt.orderId}** cho <@${customer.id}>`,
        embeds: [buildReceiptEmbed(receipt)],
        components: buildReceiptComponents(receipt),
        allowedMentions: { users: [customer.id] }
      };

      if (targetChannel.id === interaction.channelId) {
        await interaction.reply(payload);
        const sent = await interaction.fetchReply().catch(() => null);
        if (sent?.id) db.prepare('UPDATE store_receipts SET messageId = ? WHERE id = ?').run(sent.id, receipt.id);
        return;
      }

      const sent = await targetChannel.send(payload);
      db.prepare('UPDATE store_receipts SET messageId = ? WHERE id = ?').run(sent.id, receipt.id);
      return interaction.reply({
        content: `✅ Đã tạo đơn **${receipt.orderId}** và xuất hóa đơn tới ${targetChannel} ([xem](https://discord.com/channels/${guildId}/${targetChannel.id}/${sent.id})).`,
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
          content: `❌ Không tìm thấy mã đơn \`${orderId.toUpperCase()}\`. Dùng \`/receipt manage\` để tìm kiếm và chọn đơn.`,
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
  }
};
