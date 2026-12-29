'use strict';

const {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  AttachmentBuilder,
  ChannelType,
  PermissionFlagsBits,
  MessageFlags
} = require('discord.js');
const perm = require('../../services/perm');
const { audit } = require('../../database/safety');
const { runChecks, format } = require('../../services/serverCheck');
const serverStats = require('../../services/serverStats');
const customRole = require('../../services/customRole');
const netTools = require('../../services/networkTools');
const statbot = require('../../services/statbot');
const nm = require('../../services/nekoMaySystems');
const partyExtras = require('../../services/gzwPartyExtras');
const { ActivityType } = require('discord.js');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');
const mg = require('../../config/management');
const gzw = require('../../config/core');

// Theo dõi tiến trình /server role add-all / remove-all để hỗ trợ /server role abort-all
const activeBulkRoleJobs = new Map();

const roleOpts = (s, n = 5) => {
  for (let i = 1; i <= n; i++) {
    s.addRoleOption((o) => o.setName(`role${i}`).setDescription(`Role ${i}`).setRequired(i === 1));
  }
  return s;
};

const COUNTER_CHOICES = Object.entries(serverStats.COUNTER_TYPES).map(([value, meta]) => ({
  name: `${meta.emoji} ${meta.label}`,
  value
}));

const GOAL_CHOICES = Object.entries(serverStats.GOAL_TYPES).map(([value, meta]) => ({
  name: meta.label,
  value
}));

module.exports = {
  group: 'GZW Management',
  cooldown: 5,
  data: new SlashCommandBuilder()
    .setName('server')
    .setDescription('Quản lý cấu trúc server, ServerStats đếm mem/bot/mục tiêu & cấu hình bot')
    .setDMPermission(false)

    // Lệnh quản trị server có sẵn
    .addSubcommand((s) => s.setName('info').setDescription('Xem thông tin tổng quan về máy chủ Discord hiện tại'))
    .addSubcommand((s) => s.setName('check').setDescription('Kiểm tra cấu hình quan trọng của bot'))
    .addSubcommand((s) => s.setName('overview').setDescription('Danh sách danh mục, kênh và vai trò'))
    .addSubcommand((s) => roleOpts(s.setName('rolemenu').setDescription('Gửi role menu (game/sở thích/thông báo) vào kênh này')
      .addStringOption((o) => o.setName('tieu-de').setDescription('Tiêu đề menu').setRequired(true).setMaxLength(80))))

    // Tiện ích thông tin ServerStats (members export & roleinfo)
    .addSubcommand((s) => s.setName('members').setDescription('Xuất danh sách thành viên server ra file .txt'))
    .addSubcommand((s) => s.setName('roleinfo').setDescription('Xem thông tin chi tiết về một vai trò trong server')
      .addRoleOption((o) => o.setName('role').setDescription('Vai trò muốn xem').setRequired(true)))
    .addSubcommand((s) => s.setName('sync').setDescription('(Quản trị) Đồng bộ toàn bộ hệ thống & đẩy Cloud Backup ngay trước/sau khi update bot')
      .addBooleanOption((o) => o.setName('restore-cloud').setDescription('Khôi phục dữ liệu từ bản Backup Discord mới nhất? (mặc định: Không)')))
    .addSubcommand((s) => s.setName('doiten').setDescription('(Quản trị) Đổi biệt danh nhẹ nhàng cho một thành viên trong server')
      .addUserOption((o) => o.setName('user').setDescription('Thành viên cần đổi biệt danh').setRequired(true))
      .addStringOption((o) => o.setName('biet-danh').setDescription('Biệt danh mới (bỏ trống để khôi phục tên gốc)').setMaxLength(32)))

    // ===== KHO CUSTOM EMOJI (/server emoji ...) =====
    .addSubcommandGroup((g) => g
      .setName('emoji')
      .setDescription('Xem kho Custom Emoji của server & thêm nhanh Custom Emoji mới')
      .addSubcommand((s) => s.setName('list').setDescription('Xem danh sách toàn bộ Custom Emoji tĩnh & động hiện có trong server'))
      .addSubcommand((s) => s.setName('add').setDescription('(Quản trị) Lấy/thêm Emoji từ server khác về server mình (tự động gắn tiền tố GZW_)')
        .addStringOption((o) => o.setName('nguon').setDescription('Dán emoji từ server khác (vd <:hahaha:123...>) hoặc đường link URL ảnh/GIF'))
        .addStringOption((o) => o.setName('ten').setDescription('Phần đuôi tên emoji (bot tự gắn "GZW_" phía trước, vd: hahaha -> GZW_hahaha)').setMaxLength(28))
        .addAttachmentOption((o) => o.setName('anh').setDescription('Hoặc tải tệp ảnh/GIF lên trực tiếp')))
      .addSubcommand((s) => s.setName('reactions').setDescription('Lấy toàn bộ Custom Emoji từ reaction của 1 tin nhắn & thêm nhanh vào server')
        .addStringOption((o) => o.setName('tin-nhan').setDescription('Message ID (trong kênh này) hoặc Link tin nhắn Discord').setRequired(true).setMaxLength(160)))
      .addSubcommand((s) => s.setName('sticker').setDescription('Lấy Sticker từ 1 tin nhắn (xem ảnh tải về & thêm thẳng vào server chuẩn GZW_)')
        .addStringOption((o) => o.setName('tin-nhan').setDescription('Message ID (trong kênh này) hoặc Link tin nhắn Discord').setRequired(true).setMaxLength(160))
        .addStringOption((o) => o.setName('ten').setDescription('Phần đuôi tên Sticker (tuỳ chọn, bot tự gắn GZW_)').setMaxLength(26)))
      .addSubcommand((s) => s.setName('target').setDescription('Cài đặt server đích cá nhân & xem dung lượng slot Emoji / Sticker còn trống')
        .addStringOption((o) => o.setName('hanh-dong').setDescription('Thao tác').addChoices(
          { name: '📋 Xem server đích & slot hiện tại', value: 'view' },
          { name: '📌 Đặt server hiện tại làm server đích', value: 'set' }
        ))))

    // ===== TỦ ĐỒ AVATAR/BANNER & GHI CHÚ BOT (/server bot ...) =====
    .addSubcommandGroup((g) => g
      .setName('bot')
      .setDescription('(Chủ Bot / Quản trị) Quản lý tủ đồ thay Avatar/Banner & bong bóng trạng thái của Bot')
      .addSubcommand((s) => s.setName('doianh').setDescription('Quản lý tủ đồ thay Avatar & Banner cho Bot')
        .addStringOption((o) => o.setName('hanh-dong').setDescription('Thao tác').setRequired(true).addChoices(
          { name: '📋 Xem tủ đồ hiện tại', value: 'list' },
          { name: '➕ Lưu ảnh vào tủ đồ', value: 'add' },
          { name: '🔄 Đổi ngẫu nhiên ngay từ tủ đồ', value: 'rotate' },
          { name: '🗑️ Xoá ảnh khỏi tủ đồ theo ID', value: 'remove' }
        ))
        .addStringOption((o) => o.setName('loai').setDescription('Avatar hay Banner').addChoices(
          { name: '🖼️ Avatar Bot', value: 'avatar' },
          { name: '🏞️ Banner Bot', value: 'banner' }
        ))
        .addAttachmentOption((o) => o.setName('anh').setDescription('Tệp ảnh muốn thêm vào tủ đồ'))
        .addStringOption((o) => o.setName('url').setDescription('Hoặc đường link ảnh trực tiếp'))
        .addIntegerOption((o) => o.setName('id').setDescription('ID ảnh trong tủ đồ (khi xoá)').setMinValue(1)))
      .addSubcommand((s) => s.setName('ghichu').setDescription('Đổi bong bóng ghi chú trạng thái cho Bot (bỏ trống để Bot tự nghĩ câu mới)')
        .addStringOption((o) => o.setName('noi-dung').setDescription('Nội dung trạng thái muốn hiển thị (bỏ trống = tự nghĩ câu mới)').setMaxLength(100))
        .addBooleanOption((o) => o.setName('tu-dong').setDescription('Khôi phục xoay vòng trạng thái tự động mặc định?'))))

    // ===== HỆ THỐNG ĐẾM THÔNG SỐ SERVER (/server counter ...) =====
    .addSubcommandGroup((g) => g
      .setName('counter')
      .setDescription('Tạo & quản lý kênh đếm mem, bot, boost, ngày & thông số server (ServerStats)')
      .addSubcommand((s) => s
        .setName('setup')
        .setDescription('Thiết lập nhanh bộ ServerStats chuẩn GZW (Ngày + Tổng mem + Thành viên + Bots)'))
      .addSubcommand((s) => s
        .setName('create')
        .setDescription('Tạo thêm 1 kênh đếm thông số tuỳ chọn')
        .addStringOption((o) => o
          .setName('type')
          .setDescription('Loại thông số muốn đếm')
          .setRequired(true)
          .addChoices(...COUNTER_CHOICES))
        .addStringOption((o) => o
          .setName('template')
          .setDescription('Mẫu tên kênh (hỗ trợ {count}, {date}, {role})')
          .setMaxLength(90))
        .addRoleOption((o) => o
          .setName('role')
          .setDescription('Vai trò cần đếm (chỉ dùng khi type = Theo vai trò riêng)'))
        .addChannelOption((o) => o
          .setName('category')
          .setDescription('Danh mục đặt kênh đếm (tuỳ chọn)')
          .addChannelTypes(ChannelType.GuildCategory))
        .addChannelOption((o) => o
          .setName('channel')
          .setDescription('Gắn vào kênh có sẵn thay vì tạo kênh mới (tuỳ chọn)')
          .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildCategory, ChannelType.GuildText)))
      .addSubcommand((s) => s
        .setName('change')
        .setDescription('Đổi mẫu tên hoặc chuyển bộ đếm sang kênh khác')
        .addChannelOption((o) => o
          .setName('channel')
          .setDescription('Kênh đếm hiện tại')
          .setRequired(true)
          .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildCategory, ChannelType.GuildText))
        .addChannelOption((o) => o
          .setName('new-channel')
          .setDescription('Chuyển sang kênh mới (tuỳ chọn)')
          .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildCategory, ChannelType.GuildText))
        .addStringOption((o) => o
          .setName('template')
          .setDescription('Mẫu tên mới (hỗ trợ {count}, {date}, {role})')
          .setMaxLength(90)))
      .addSubcommand((s) => s
        .setName('delete')
        .setDescription('Xoá 1 kênh đếm khỏi hệ thống ServerStats')
        .addChannelOption((o) => o
          .setName('channel')
          .setDescription('Kênh đếm cần xoá')
          .setRequired(true)
          .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildCategory, ChannelType.GuildText))
        .addBooleanOption((o) => o
          .setName('delete-channel')
          .setDescription('Xoá luôn kênh trên Discord? (mặc định: Có)')))
      .addSubcommand((s) => s
        .setName('list')
        .setDescription('Xem danh sách toàn bộ kênh đếm ServerStats đang hoạt động'))
      .addSubcommand((s) => s
        .setName('update')
        .setDescription('Ép cập nhật ngay toàn bộ số liệu ServerStats & mục tiêu'))
      .addSubcommand((s) => s
        .setName('reset')
        .setDescription('Xoá toàn bộ cấu hình ServerStats & mục tiêu của server')
        .addBooleanOption((o) => o
          .setName('delete-channels')
          .setDescription('Xoá luôn các kênh đếm trên Discord? (mặc định: Không)'))))

    // ===== HỆ THỐNG MỤC TIÊU SERVER (/server goal ...) =====
    .addSubcommandGroup((g) => g
      .setName('goal')
      .setDescription('Tạo & theo dõi mục tiêu thành viên / boost của server')
      .addSubcommand((s) => s
        .setName('create')
        .setDescription('Tạo mục tiêu mới kèm kênh đếm tiến độ & thông báo khi đạt mốc')
        .addStringOption((o) => o
          .setName('type')
          .setDescription('Loại mục tiêu')
          .setRequired(true)
          .addChoices(...GOAL_CHOICES))
        .addIntegerOption((o) => o
          .setName('target')
          .setDescription('Con số mục tiêu (vd: 500, 1000)')
          .setRequired(true)
          .setMinValue(1)
          .setMaxValue(1000000))
        .addChannelOption((o) => o
          .setName('announce-channel')
          .setDescription('Kênh gửi chúc mừng khi đạt mục tiêu (tuỳ chọn)')
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
        .addChannelOption((o) => o
          .setName('category')
          .setDescription('Danh mục đặt kênh hiển thị mục tiêu (tuỳ chọn)')
          .addChannelTypes(ChannelType.GuildCategory))
        .addStringOption((o) => o
          .setName('template')
          .setDescription('Mẫu tên kênh mục tiêu (hỗ trợ {current}, {target}, {percent})')
          .setMaxLength(90)))
      .addSubcommand((s) => s
        .setName('list')
        .setDescription('Xem danh sách các mục tiêu đang theo dõi'))
      .addSubcommand((s) => s
        .setName('delete')
        .setDescription('Xoá một mục tiêu theo ID')
        .addIntegerOption((o) => o
          .setName('id')
          .setDescription('ID mục tiêu cần xoá (xem bằng /server goal list)')
          .setRequired(true)
          .setMinValue(1))
        .addBooleanOption((o) => o
          .setName('delete-channel')
          .setDescription('Xoá luôn kênh hiển thị mục tiêu? (mặc định: Có)'))))

    // ===== HỆ THỐNG CUSTOM ROLE (/server customrole ...) =====
    .addSubcommandGroup((g) => g
      .setName('customrole')
      .setDescription('Tạo & quản lý vai trò riêng (Custom Role) cho thành viên')
      .addSubcommand((s) => s.setName('create').setDescription('(Quản trị) Tạo & gán Custom Role không quyền cho thành viên')
        .addUserOption((o) => o.setName('user').setDescription('Thành viên nhận Custom Role').setRequired(true))
        .addStringOption((o) => o.setName('ten').setDescription('Tên vai trò').setRequired(true).setMaxLength(80))
        .addStringOption((o) => o.setName('mau').setDescription('Mã màu HEX (vd: #A78BFA)').setMaxLength(16)))
      .addSubcommand((s) => s.setName('edit').setDescription('Tự chỉnh sửa tên & màu Custom Role của chính bạn')
        .addStringOption((o) => o.setName('ten').setDescription('Tên mới (tuỳ chọn)').setMaxLength(80))
        .addStringOption((o) => o.setName('mau').setDescription('Mã màu HEX mới (vd: #FF6B9D)').setMaxLength(16)))
      .addSubcommand((s) => s.setName('migrate').setDescription('(Quản trị) Gắn một Role có sẵn làm Custom Role của thành viên')
        .addUserOption((o) => o.setName('user').setDescription('Chủ sở hữu Custom Role').setRequired(true))
        .addRoleOption((o) => o.setName('role').setDescription('Vai trò có sẵn').setRequired(true)))
      .addSubcommand((s) => s.setName('terminate').setDescription('(Quản trị) Thu hồi Custom Role của thành viên')
        .addUserOption((o) => o.setName('user').setDescription('Thành viên cần thu hồi').setRequired(true))
        .addBooleanOption((o) => o.setName('xoa-role').setDescription('Xoá luôn vai trò trên Discord? (mặc định: Có)')))
      .addSubcommand((s) => s.setName('list').setDescription('Xem danh sách toàn bộ Custom Role của server')))

    // ===== HỆ THỐNG QUẢN LÝ ROLE HÀNG LOẠT (/server role ...) =====
    .addSubcommandGroup((g) => g
      .setName('role')
      .setDescription('(Quản trị) Gán/gỡ vai trò cho 1 thành viên hoặc toàn bộ server')
      .addSubcommand((s) => s.setName('add').setDescription('Gán vai trò cho một thành viên')
        .addUserOption((o) => o.setName('user').setDescription('Thành viên').setRequired(true))
        .addRoleOption((o) => o.setName('role').setDescription('Vai trò cần gán').setRequired(true)))
      .addSubcommand((s) => s.setName('remove').setDescription('Gỡ vai trò khỏi một thành viên')
        .addUserOption((o) => o.setName('user').setDescription('Thành viên').setRequired(true))
        .addRoleOption((o) => o.setName('role').setDescription('Vai trò cần gỡ').setRequired(true)))
      .addSubcommand((s) => s.setName('add-all').setDescription('Gán 1 vai trò cho toàn bộ thành viên (không tính bot)')
        .addRoleOption((o) => o.setName('role').setDescription('Vai trò cần gán hàng loạt').setRequired(true)))
      .addSubcommand((s) => s.setName('remove-all').setDescription('Gỡ 1 vai trò khỏi toàn bộ thành viên trong server')
        .addRoleOption((o) => o.setName('role').setDescription('Vai trò cần gỡ hàng loạt').setRequired(true)))
      .addSubcommand((s) => s.setName('abort-all').setDescription('Dừng ngay tiến trình add-all hoặc remove-all đang chạy')))

    // ===== HỆ THỐNG CÔNG CỤ MẠNG (/server network ...) =====
    .addSubcommandGroup((g) => g
      .setName('network')
      .setDescription('Tra cứu DNS/IP, kiểm tra máy chủ online & đo TCP Ping (paping)')
      .addSubcommand((s) => s.setName('address').setDescription('Tra cứu DNS & thông tin địa chỉ IP / tên miền')
        .addStringOption((o) => o.setName('host').setDescription('Tên miền hoặc IP (vd: gzw.hqmt.io.vn)').setRequired(true).setMaxLength(150)))
      .addSubcommand((s) => s.setName('check-host').setDescription('Kiểm tra máy chủ/website có đang hoạt động không')
        .addStringOption((o) => o.setName('host').setDescription('Tên miền hoặc IP').setRequired(true).setMaxLength(150)))
      .addSubcommand((s) => s.setName('paping').setDescription('Đo độ trễ kết nối TCP (TCP Ping 4 gói) tới Host:Port')
        .addStringOption((o) => o.setName('host').setDescription('Tên miền hoặc IP').setRequired(true).setMaxLength(150))
        .addIntegerOption((o) => o.setName('port').setDescription('Cổng TCP (mặc định: 443)').setMinValue(1).setMaxValue(65535))))

    // ===== HỆ THỐNG PHÂN TÍCH & BIỂU ĐỒ GZW (/server stats ...) =====
    .addSubcommandGroup((g) => g
      .setName('stats')
      .setDescription('Thống kê chuyên sâu & Biểu đồ PNG (Tin nhắn, Voice, Kênh, Thành viên, Emoji, Invite, Privacy)')
      .addSubcommand((s) => s.setName('overview').setDescription('Tổng quan hoạt động Server & Biểu đồ PNG (7 hoặc 14 ngày)')
        .addIntegerOption((o) => o.setName('ngay').setDescription('Số ngày thống kê (7 hoặc 14, mặc định 7)').addChoices({ name: '7 ngày', value: 7 }, { name: '14 ngày', value: 14 })))
      .addSubcommand((s) => s.setName('user').setDescription('Xem thống kê & Biểu đồ PNG của bạn (/me) hoặc thành viên khác')
        .addUserOption((o) => o.setName('thanh-vien').setDescription('Thành viên muốn xem (bỏ trống = bản thân)'))
        .addIntegerOption((o) => o.setName('ngay').setDescription('Số ngày (7 hoặc 14)').addChoices({ name: '7 ngày', value: 7 }, { name: '14 ngày', value: 14 })))
      .addSubcommand((s) => s.setName('channel').setDescription('Xem thống kê & Biểu đồ PNG hoạt động của một kênh')
        .addChannelOption((o) => o.setName('kenh').setDescription('Kênh muốn xem (bỏ trống = kênh hiện tại)'))
        .addIntegerOption((o) => o.setName('ngay').setDescription('Số ngày (7 hoặc 14)').addChoices({ name: '7 ngày', value: 7 }, { name: '14 ngày', value: 14 })))
      .addSubcommand((s) => s.setName('emoji').setDescription('Bảng xếp hạng Top Emoji được dùng nhiều nhất trong server'))
      .addSubcommand((s) => s.setName('invite').setDescription('Thống kê lượt mời (Invites) thành viên vào server'))
      .addSubcommand((s) => s.setName('privacy').setDescription('Bật / Tắt chế độ ẩn thống kê cá nhân của bạn trên bảng công khai'))
      .addSubcommand((s) => s.setName('filter').setDescription('(Quản trị) Bỏ qua kênh / thành viên / emoji khỏi thống kê')
        .addStringOption((o) => o.setName('hanh-dong').setDescription('Thêm, xoá hoặc xem bộ lọc').setRequired(true).addChoices(
          { name: 'Xem danh sách bộ lọc', value: 'list' },
          { name: 'Thêm vào bộ lọc', value: 'add' },
          { name: 'Xoá khỏi bộ lọc', value: 'remove' }
        ))
        .addStringOption((o) => o.setName('loai').setDescription('Loại đối tượng lọc').addChoices(
          { name: 'Kênh (Channel)', value: 'channel' },
          { name: 'Thành viên (Member)', value: 'member' },
          { name: 'Emoji ID', value: 'emoji' }
        ))
        .addStringOption((o) => o.setName('id').setDescription('ID kênh / ID thành viên / ID emoji').setMaxLength(40)))),

  async execute(interaction, client) {
    const guild = interaction.guild;
    const group = interaction.options.getSubcommandGroup(false);
    const sub = interaction.options.getSubcommand();

    // /server stats ... (GZW Analytics & PNG Charts)
    if (group === 'stats') {
      const days = interaction.options.getInteger('ngay') || 7;

      if (sub === 'privacy') {
        const isPriv = statbot.togglePrivacy(guild.id, interaction.user.id);
        return interaction.reply({
          content: isPriv
            ? '🔒 Đã **BẬT** chế độ riêng tư: người khác không thể xem biểu đồ cá nhân của bạn và bạn được ẩn khỏi Top hoạt động.'
            : '🔓 Đã **TẮT** chế độ riêng tư: thống kê hoạt động của bạn hiển thị bình thường.',
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'filter') {
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) && !perm.has(interaction.member, 'admin')) {
          return interaction.reply({ content: '❌ Chỉ Quản trị viên mới được chỉnh bộ lọc thống kê.', flags: MessageFlags.Ephemeral });
        }
        const act = interaction.options.getString('hanh-dong', true);
        if (act === 'list') {
          const list = statbot.listFilters(guild.id);
          return interaction.reply({
            embeds: [gzwEmbed(client, {
              color: GZW_COLORS.info,
              section: 'GZW Analytics • Bộ Lọc Thống Kê',
              title: `🛡️ Danh Sách Đang Lọc (${list.length})`,
              description: list.length
                ? list.map((f) => `• \`${f.kind}\` → \`${f.targetId}\``).join('\n')
                : '*Chưa có kênh, thành viên hay emoji nào bị lọc.*'
            })],
            flags: MessageFlags.Ephemeral
          });
        }
        const kind = interaction.options.getString('loai');
        const targetId = (interaction.options.getString('id') || '').replace(/\D/g, '');
        if (!kind || !targetId) {
          return interaction.reply({ content: '⚠️ Vui lòng chọn `loai` và nhập `id` cần lọc.', flags: MessageFlags.Ephemeral });
        }
        if (act === 'add') {
          statbot.addFilter(guild.id, kind, targetId);
          return interaction.reply({ content: `✅ Đã thêm \`${kind}:${targetId}\` vào danh sách bỏ qua thống kê.`, flags: MessageFlags.Ephemeral });
        }
        const ok = statbot.removeFilter(guild.id, kind, targetId);
        return interaction.reply({ content: ok ? `✅ Đã gỡ \`${kind}:${targetId}\` khỏi bộ lọc.` : '❌ Không tìm thấy mục này trong bộ lọc.', flags: MessageFlags.Ephemeral });
      }

      if (sub === 'overview') {
        await interaction.deferReply();
        const ov = statbot.getServerOverview(guild.id, days);
        const png = statbot.renderStatsChartPng({
          title: `${guild.name} • Hoạt Động ${days} Ngày`,
          subtitle: `Tổng tin nhắn: ${ov.totalMessages.toLocaleString('vi-VN')}  •  Tổng phút Voice: ${ov.totalVoiceMins.toLocaleString('vi-VN')}`,
          series: ov.series
        });
        const files = png ? [new AttachmentBuilder(png, { name: 'gzw-server-chart.png' })] : [];
        const embed = gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: `${guild.name} • GZW Analytics (${days} ngày)`,
          title: '📊 Tổng Quan Hoạt Động Máy Chủ',
          fields: [
            { name: '💬 Tin nhắn', value: `**${ov.totalMessages.toLocaleString('vi-VN')}** tin`, inline: true },
            { name: '🎙️ Thời lượng Voice', value: `**${ov.totalVoiceMins.toLocaleString('vi-VN')}** phút`, inline: true },
            { name: '👥 Thành viên', value: `**${guild.memberCount}**`, inline: true },
            {
              name: '🔥 Top Kênh Sôi Nổi',
              value: ov.topChannels.length
                ? ov.topChannels.map((c, i) => `**#${i + 1}** <#${c.channelId}> — \`${c.msgs}\` tin · \`${c.voiceMins}\`p`).join('\n')
                : '*Chưa có dữ liệu*',
              inline: true
            },
            {
              name: '🏆 Top Thành Viên Năng Nổ',
              value: ov.topUsers.length
                ? ov.topUsers.map((u, i) => `**#${i + 1}** <@${u.userId}> — \`${u.msgs}\` tin · \`${u.voiceMins}\`p`).join('\n')
                : '*Chưa có dữ liệu*',
              inline: true
            }
          ]
        });
        if (png) embed.setImage('attachment://gzw-server-chart.png');
        return interaction.editReply({ embeds: [embed], files, allowedMentions: { parse: [] } });
      }

      if (sub === 'user') {
        const target = interaction.options.getUser('thanh-vien') || interaction.user;
        if (target.id !== interaction.user.id && statbot.isUserPrivate(guild.id, target.id)) {
          return interaction.reply({ content: '🔒 Thành viên này đang bật chế độ ẩn thống kê cá nhân.', flags: MessageFlags.Ephemeral });
        }
        await interaction.deferReply();
        const st = statbot.getUserStats(guild.id, target.id, days);
        const png = statbot.renderStatsChartPng({
          title: `Thống Kê Hoạt Động • ${target.username}`,
          subtitle: `${days} ngày qua: ${st.periodMessages} tin nhắn • ${st.periodVoiceMins} phút Voice`,
          series: st.series
        });
        const files = png ? [new AttachmentBuilder(png, { name: 'gzw-user-chart.png' })] : [];
        const embed = gzwEmbed(client, {
          color: GZW_COLORS.info,
          section: `${guild.name} • Hồ Sơ Hoạt Động`,
          title: `📈 Thống Kê Thành Viên — ${target.username}`,
          thumbnail: target.displayAvatarURL({ size: 256 }),
          fields: [
            { name: `💬 Tin nhắn (${days} ngày)`, value: `**${st.periodMessages.toLocaleString('vi-VN')}**`, inline: true },
            { name: `🎙️ Voice (${days} ngày)`, value: `**${st.periodVoiceMins.toLocaleString('vi-VN')}** phút`, inline: true },
            { name: '🏆 Tích luỹ toàn thời gian', value: `\`${st.allTimeMessages.toLocaleString('vi-VN')}\` tin · \`${st.allTimeVoiceHours}\` giờ`, inline: true }
          ]
        });
        if (png) embed.setImage('attachment://gzw-user-chart.png');
        return interaction.editReply({ embeds: [embed], files });
      }

      if (sub === 'channel') {
        const ch = interaction.options.getChannel('kenh') || interaction.channel;
        await interaction.deferReply();
        const st = statbot.getChannelStats(guild.id, ch.id, days);
        const png = statbot.renderStatsChartPng({
          title: `Kênh #${ch.name} • ${days} Ngày Gần Nhất`,
          subtitle: `Tổng tin nhắn: ${st.totalMessages.toLocaleString('vi-VN')}  •  Tổng phút Voice: ${st.totalVoiceMins.toLocaleString('vi-VN')}`,
          series: st.series
        });
        const files = png ? [new AttachmentBuilder(png, { name: 'gzw-channel-chart.png' })] : [];
        const embed = gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: `${guild.name} • Thống Kê Kênh`,
          title: `📺 Hoạt Động Kênh #${ch.name}`,
          description: `• **Tin nhắn (${days} ngày):** **${st.totalMessages.toLocaleString('vi-VN')}**\n• **Voice (${days} ngày):** **${st.totalVoiceMins.toLocaleString('vi-VN')}** phút`
        });
        if (png) embed.setImage('attachment://gzw-channel-chart.png');
        return interaction.editReply({ embeds: [embed], files });
      }

      if (sub === 'emoji') {
        const rows = statbot.getTopEmojis(guild.id, 15);
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.primary,
            section: `${guild.name} • Emoji Analytics`,
            title: '😀 Top Emoji Được Dùng Nhiều Nhất',
            description: rows.length
              ? rows.map((r, i) => `**#${i + 1}** ${r.emojiDisplay} — **${r.usedCount.toLocaleString('vi-VN')}** lượt`).join('\n')
              : '*Chưa ghi nhận lượt sử dụng Custom Emoji nào.*'
          })]
        });
      }

      if (sub === 'invite') {
        await interaction.deferReply();
        await statbot.cacheInvites(guild);
        let liveInvites = [];
        try {
          const col = await guild.invites.fetch();
          const map = new Map();
          for (const inv of col.values()) {
            if (!inv.inviter?.id) continue;
            map.set(inv.inviter.id, (map.get(inv.inviter.id) || 0) + (inv.uses || 0));
          }
          liveInvites = [...map.entries()].map(([inviterId, uses]) => ({ inviterId, uses })).sort((a, b) => b.uses - a.uses).slice(0, 10);
        } catch { /* fallback DB */ }
        const dbInvites = statbot.getTopInvites(guild.id, 10);
        const list = liveInvites.length ? liveInvites : dbInvites;
        return interaction.editReply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: `${guild.name} • Invite Tracker`,
            title: '📨 Thống Kê Lượt Mời Thành Viên',
            description: list.length
              ? list.map((r, i) => `**#${i + 1}** <@${r.inviterId}> — **${r.uses.toLocaleString('vi-VN')}** lượt mời`).join('\n')
              : '*Chưa có dữ liệu lượt mời trong máy chủ này.*'
          })],
          allowedMentions: { parse: [] }
        });
      }
    }

    // /server info: mọi thành viên đều xem được
    if (!group && sub === 'info') {
      const embed = gzwEmbed(client, {
        color: GZW_COLORS.primary,
        section: 'GZW Server • Thông Tin Máy Chủ',
        title: `🏠 ${guild.name}`,
        thumbnail: guild.iconURL({ size: 256 }) || undefined,
        fields: [
          { name: '👑 Chủ server', value: `<@${guild.ownerId}>`, inline: true },
          { name: '👥 Thành viên', value: `\`${guild.memberCount}\``, inline: true },
          { name: '📁 Kênh', value: `\`${guild.channels.cache.size}\``, inline: true },
          { name: '🏷️ Vai trò', value: `\`${guild.roles.cache.size}\``, inline: true },
          { name: '📅 Tạo lúc', value: `<t:${Math.floor(guild.createdTimestamp / 1000)}:D>`, inline: true },
          { name: '💎 Boost', value: `Cấp ${guild.premiumTier} (\`${guild.premiumSubscriptionCount || 0}\` boost)`, inline: true }
        ]
      });
      return interaction.reply({ embeds: [embed] });
    }

    // /server sync: Đồng bộ toàn hệ thống + Cloud Backup ngay lập tức (trước/sau khi xoá all file update bot)
    if (!group && sub === 'sync') {
      const isAdmin = interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)
        || perm.has(interaction.member, 'admin');
      if (!isAdmin) {
        return interaction.reply({ content: '❌ Chỉ Quản trị viên (Manage Server) mới được dùng `/server sync`.', flags: MessageFlags.Ephemeral });
      }
      const restoreCloud = interaction.options.getBoolean('restore-cloud') ?? false;
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      const backup = require('../../monitor/backup');
      const bootSync = require('../../services/bootSync');
      const commandSync = require('../../services/commandSync');

      let cloudLine = '⚠️ Backup Webhook chưa bật';
      if (backup.enabled()) {
        if (restoreCloud) {
          const r = await backup.restoreIfNeeded({ mode: 'boot', force: true }).catch((e) => ({ status: 'error', error: e.message }));
          cloudLine = r.status === 'restored'
            ? `♻️ Đã khôi phục **\`${r.rows}\`** dòng / \`${r.tables}\` bảng từ Discord Backup!`
            : `ℹ️ Khôi phục: \`${r.status}\`${r.error ? ` (${r.error})` : ''}`;
        } else {
          const b = await backup.runBackup({ reason: 'đồng bộ tay (/server sync)', force: true }).catch((e) => ({ ok: false, error: e }));
          cloudLine = b.ok
            ? `☁️ Đã đẩy Cloud Backup \`${b.id}\` (**\`${b.rows}\`** dòng · \`${(b.bytes / 1024).toFixed(1)} KB\`) — *an toàn để xoá all file update!*`
            : `⚠️ Backup: \`${b.skipped || b.error?.message || 'lỗi'}\``;
        }
      }

      const [syncRes, cmdRes] = await Promise.all([
        bootSync.syncAllActiveSystems(client).catch(() => null),
        commandSync.syncCommands(client).then(() => '✅ Đã đồng bộ').catch((e) => `⚠️ ${e.message}`)
      ]);

      return interaction.editReply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'GZW Full Sync • Đồng Bộ Toàn Hệ Thống',
          title: '🔄 Đã Đồng Bộ Toàn Bộ Bot GZW!',
          description: [
            `**1. Dữ liệu Cloud (Discord Backup):**\n> ${cloudLine}`,
            '',
            `**2. Đồng bộ Slash Commands:**\n> ${cmdRes}`,
            '',
            '**3. Đồng bộ hệ thống đang chạy (`bootSync`):**',
            syncRes
              ? [
                  `> 🔢 Counting: \`${syncRes.countingSynced}\` · 🎉 Giveaway: chốt \`${syncRes.giveawaysSettled}\` / làm mới \`${syncRes.giveawaysRefreshed}\``,
                  `> 🎙️ TempVoice dọn: \`${syncRes.tempVoiceCleaned}\` · 📊 ServerStats: \`${syncRes.serverStatsUpdated}\` · 🔒 Jail: \`${syncRes.jailChecked}\``,
                  `> 🎨 Custom Roles: \`${syncRes.customRolesChecked}\` · 💖 Donation Roles: \`${syncRes.donationRolesGranted}\``,
                  `> 🔗 Nối Từ (từ đóng góp): \`${syncRes.noituCustomWords}\` · 🤖 Autoresponder/Tags mirror: ${syncRes.autoresponderMirrored ? '✅' : '⚠️'}`
                ].join('\n')
              : '> ⚠️ Có lỗi nhẹ khi chạy bootSync.'
          ].join('\n')
        })]
      });
    }

    // /server roleinfo: mọi thành viên đều xem được
    if (!group && sub === 'roleinfo') {
      const role = interaction.options.getRole('role', true);
      const createdTs = Math.floor((role.createdTimestamp || Date.now()) / 1000);
      const embed = gzwEmbed(client, {
        color: role.color || GZW_COLORS.primary,
        section: 'GZW ServerStats • Thông Tin Vai Trò',
        title: `🏷️ ${role.name}`,
        fields: [
          { name: '🆔 ID', value: `\`${role.id}\``, inline: true },
          { name: '🎨 Màu sắc', value: `\`${role.hexColor}\``, inline: true },
          { name: '👥 Thành viên', value: `\`${role.members?.size ?? 0}\``, inline: true },
          { name: '📍 Vị trí', value: `\`#${role.position}\``, inline: true },
          { name: '📌 Tách riêng (Hoist)', value: role.hoist ? 'Có' : 'Không', inline: true },
          { name: '🔔 Cho phép Mention', value: role.mentionable ? 'Có' : 'Không', inline: true },
          { name: '📅 Tạo lúc', value: `<t:${createdTs}:D> (<t:${createdTs}:R>)`, inline: false }
        ]
      });
      return interaction.reply({ embeds: [embed] });
    }

    // ==================== /server network ... (mọi thành viên dùng được) ====================
    if (group === 'network') {
      await interaction.deferReply();
      if (sub === 'address') {
        const host = interaction.options.getString('host', true);
        const res = await netTools.lookupAddress(host);
        if (!res.ok) return interaction.editReply({ content: `❌ ${res.error}` });
        const fields = [
          { name: '🌐 IPv4 (A)', value: res.ipv4.length ? res.ipv4.map((ip) => `\`${ip}\``).join('\n') : '`Không có`', inline: true },
          { name: '🌐 IPv6 (AAAA)', value: res.ipv6.length ? res.ipv6.map((ip) => `\`${ip}\``).join('\n') : '`Không có`', inline: true }
        ];
        if (res.geo) {
          fields.push({
            name: '📍 Vị trí & ISP',
            value: `**Quốc gia:** ${res.geo.country || '—'} · **Thành phố:** ${res.geo.city || res.geo.regionName || '—'}\n**ISP/Org:** ${res.geo.isp || res.geo.org || '—'}\n**ASN:** \`${res.geo.as || '—'}\``,
            inline: false
          });
        }
        if (res.ns.length) fields.push({ name: '🧭 Nameservers (NS)', value: res.ns.map((n) => `\`${n}\``).join(' · '), inline: false });
        if (res.mx.length) fields.push({ name: '📧 Mail (MX)', value: res.mx.map((m) => `\`${m}\``).join('\n'), inline: false });
        return interaction.editReply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.info,
            section: 'GZW Network • Tra Cứu Địa Chỉ',
            title: `🔎 DNS & IP — ${res.host}`,
            fields
          })]
        });
      }

      if (sub === 'check-host') {
        const host = interaction.options.getString('host', true);
        const res = await netTools.checkHost(host);
        if (!res.ok) return interaction.editReply({ content: `❌ ${res.error}` });
        return interaction.editReply({
          embeds: [gzwEmbed(client, {
            color: res.alive ? GZW_COLORS.success : GZW_COLORS.danger,
            section: 'GZW Network • Check Host',
            title: `${res.alive ? '🟢 ONLINE' : '🔴 OFFLINE'} — ${res.host}`,
            fields: [
              { name: '📍 IP', value: `\`${res.ip}\``, inline: true },
              { name: '🌍 HTTP/HTTPS', value: res.httpStatus ? `\`${res.protocol.toUpperCase()} ${res.httpStatus}\` (${res.httpMs} ms)` : '`Không phản hồi`', inline: true },
              { name: '🔌 TCP :80 / :443', value: `:80 ${res.tcp80.ok ? `✅ ${res.tcp80.ms}ms` : '❌'} · :443 ${res.tcp443.ok ? `✅ ${res.tcp443.ms}ms` : '❌'}`, inline: false }
            ]
          })]
        });
      }

      if (sub === 'paping') {
        const host = interaction.options.getString('host', true);
        const port = interaction.options.getInteger('port') ?? 443;
        const res = await netTools.paping(host, port, 4);
        if (!res.ok) return interaction.editReply({ content: `❌ ${res.error}` });
        const lines = res.probes.map((p, i) => p.ok
          ? `\`#${i + 1}\` Kết nối tới \`${res.ip}:${res.port}\` — **${p.ms} ms** ✅`
          : `\`#${i + 1}\` Thất bại (${p.error}) ❌`);
        return interaction.editReply({
          embeds: [gzwEmbed(client, {
            color: res.received > 0 ? GZW_COLORS.success : GZW_COLORS.danger,
            section: 'GZW Network • TCP Paping',
            title: `📡 Paping ${res.host}:${res.port}`,
            description: lines.join('\n'),
            fields: [
              { name: '📦 Gói tin', value: `Gửi: \`${res.sent}\` · Nhận: \`${res.received}\` · Mất: \`${res.lossPct}%\``, inline: true },
              { name: '⚡ Độ trễ (ms)', value: res.avgMs !== null ? `Min: \`${res.minMs}\` · Avg: \`${res.avgMs}\` · Max: \`${res.maxMs}\`` : '`N/A`', inline: true }
            ]
          })]
        });
      }
    }

    // ==================== /server customrole ... ====================
    if (group === 'customrole') {
      const isAdmin = interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles)
        || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)
        || perm.has(interaction.member, 'admin');

      if (sub === 'list') {
        const rows = customRole.listByGuild(guild.id);
        const desc = rows.length
          ? rows.map((r, i) => `**${i + 1}.** <@${r.userId}> → <@&${r.roleId}>`).join('\n')
          : '*Chưa có Custom Role nào trong server. Admin dùng `/server customrole create` để tạo.*';
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.primary,
            section: 'GZW Custom Role • Danh Sách',
            title: `🎨 Custom Roles (${rows.length})`,
            description: desc
          })],
          allowedMentions: { parse: [] }
        });
      }

      if (sub === 'edit') {
        const rec = customRole.getByUser(guild.id, interaction.user.id);
        if (!rec) {
          return interaction.reply({ content: 'ℹ️ Bạn chưa có Custom Role riêng trong server. Hãy liên hệ Quản trị viên để được cấp!', flags: MessageFlags.Ephemeral });
        }
        const role = guild.roles.cache.get(rec.roleId) || await guild.roles.fetch(rec.roleId).catch(() => null);
        if (!role) {
          return interaction.reply({ content: '❌ Vai trò Custom Role của bạn không còn tồn tại trên Discord.', flags: MessageFlags.Ephemeral });
        }
        const newName = interaction.options.getString('ten');
        const newColorRaw = interaction.options.getString('mau');
        const patch = {};
        if (newName) patch.name = newName.trim().slice(0, 80);
        if (newColorRaw) {
          const hex = customRole.parseHexColor(newColorRaw);
          if (!hex) return interaction.reply({ content: '❌ Mã màu HEX không hợp lệ (ví dụ đúng: `#A78BFA`).', flags: MessageFlags.Ephemeral });
          patch.color = hex;
        }
        if (!Object.keys(patch).length) {
          return interaction.reply({ content: '⚠️ Vui lòng nhập `ten` hoặc `mau` muốn thay đổi.', flags: MessageFlags.Ephemeral });
        }
        try {
          await role.edit(patch, `GZW Custom Role edit bởi ${interaction.user.tag}`);
          return interaction.reply({
            embeds: [gzwEmbed(client, {
              color: role.color || GZW_COLORS.success,
              section: 'GZW Custom Role • Đã Cập Nhật',
              description: `✅ Đã cập nhật Custom Role của bạn: <@&${role.id}> (màu \`${role.hexColor}\`)!`
            })],
            flags: MessageFlags.Ephemeral
          });
        } catch (err) {
          return interaction.reply({ content: `❌ Không thể sửa vai trò (kiểm tra vị trí Role của Bot): ${err.message}`, flags: MessageFlags.Ephemeral });
        }
      }

      if (!isAdmin) {
        return interaction.reply({ content: '❌ Bạn cần quyền **Quản lý vai trò (Manage Roles)** để dùng lệnh này.', flags: MessageFlags.Ephemeral });
      }

      if (sub === 'create') {
        const target = interaction.options.getUser('user', true);
        const name = interaction.options.getString('ten', true).trim().slice(0, 80);
        const colorRaw = interaction.options.getString('mau') || '#A78BFA';
        const hex = customRole.parseHexColor(colorRaw);
        if (!hex) return interaction.reply({ content: '❌ Mã màu HEX không hợp lệ (vd: `#A78BFA`).', flags: MessageFlags.Ephemeral });
        const member = await guild.members.fetch(target.id).catch(() => null);
        if (!member) return interaction.reply({ content: '❌ Không tìm thấy thành viên trong server.', flags: MessageFlags.Ephemeral });
        try {
          const role = await guild.roles.create({
            name,
            color: hex,
            permissions: [],
            reason: `GZW Custom Role cho ${target.tag} bởi ${interaction.user.tag}`
          });
          await member.roles.add(role, 'GZW Custom Role');
          customRole.setCustomRole(guild.id, target.id, role.id, interaction.user.id);
          return interaction.reply({
            embeds: [gzwEmbed(client, {
              color: role.color || GZW_COLORS.success,
              section: 'GZW Custom Role • Tạo Mới',
              description: `✅ Đã tạo & gán Custom Role <@&${role.id}> (\`${hex}\`) cho <@${target.id}>!\n> 💡 <@${target.id}> có thể tự đổi tên/màu bất cứ lúc nào bằng \`/server customrole edit\`.`
            })]
          });
        } catch (err) {
          return interaction.reply({ content: `❌ Không thể tạo Custom Role: ${err.message}`, flags: MessageFlags.Ephemeral });
        }
      }

      if (sub === 'migrate') {
        const target = interaction.options.getUser('user', true);
        const role = interaction.options.getRole('role', true);
        if (role.managed || role.id === guild.id) {
          return interaction.reply({ content: '❌ Không thể chuyển đổi Role hệ thống / bot.', flags: MessageFlags.Ephemeral });
        }
        customRole.setCustomRole(guild.id, target.id, role.id, interaction.user.id);
        const member = await guild.members.fetch(target.id).catch(() => null);
        if (member && !member.roles.cache.has(role.id)) await member.roles.add(role).catch(() => {});
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW Custom Role • Chuyển Đổi',
            description: `✅ Đã gán <@&${role.id}> làm Custom Role chính thức của <@${target.id}>.`
          })]
        });
      }

      if (sub === 'terminate') {
        const target = interaction.options.getUser('user', true);
        const deleteDiscordRole = interaction.options.getBoolean('xoa-role') ?? true;
        const removed = customRole.removeCustomRole(guild.id, target.id);
        if (!removed) return interaction.reply({ content: `ℹ️ <@${target.id}> hiện không có Custom Role nào.`, flags: MessageFlags.Ephemeral });
        if (deleteDiscordRole) {
          const role = guild.roles.cache.get(removed.roleId) || await guild.roles.fetch(removed.roleId).catch(() => null);
          if (role?.editable) await role.delete(`Thu hồi Custom Role bởi ${interaction.user.tag}`).catch(() => {});
        }
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.warning,
            section: 'GZW Custom Role • Thu Hồi',
            description: `🗑️ Đã thu hồi Custom Role của <@${target.id}>${deleteDiscordRole ? ' và xoá vai trò trên Discord' : ''}.`
          })]
        });
      }
    }

    // ==================== /server role ... (Quản lý Role đơn & hàng loạt) ====================
    if (group === 'role') {
      const canManageRoles = interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles)
        || perm.has(interaction.member, 'admin');
      if (!canManageRoles) {
        return interaction.reply({ content: '❌ Bạn cần quyền **Quản lý vai trò (Manage Roles)** để dùng lệnh này.', flags: MessageFlags.Ephemeral });
      }

      if (sub === 'abort-all') {
        const job = activeBulkRoleJobs.get(guild.id);
        if (!job) return interaction.reply({ content: 'ℹ️ Hiện không có tiến trình `add-all` hay `remove-all` nào đang chạy.', flags: MessageFlags.Ephemeral });
        job.aborted = true;
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.warning,
            section: 'GZW Bulk Role • Đã Dừng',
            description: `🛑 Đã gửi lệnh dừng tiến trình **${job.type}** cho <@&${job.roleId}>!`
          })]
        });
      }

      const role = interaction.options.getRole('role', true);
      const botTop = guild.members.me.roles.highest.position;
      if (role.managed || role.id === guild.id || role.position >= botTop) {
        return interaction.reply({ content: '❌ Bot không thể thao tác với vai trò này (role hệ thống hoặc cao hơn/bằng vai trò cao nhất của Bot).', flags: MessageFlags.Ephemeral });
      }
      if (guild.ownerId !== interaction.user.id && role.position >= interaction.member.roles.highest.position) {
        return interaction.reply({ content: '❌ Bạn không thể gán/gỡ vai trò cao hơn hoặc bằng vai trò cao nhất của mình.', flags: MessageFlags.Ephemeral });
      }

      if (sub === 'add' || sub === 'remove') {
        const target = interaction.options.getUser('user', true);
        const member = await guild.members.fetch(target.id).catch(() => null);
        if (!member) return interaction.reply({ content: '❌ Không tìm thấy thành viên.', flags: MessageFlags.Ephemeral });
        try {
          if (sub === 'add') await member.roles.add(role, `GZW /server role add bởi ${interaction.user.tag}`);
          else await member.roles.remove(role, `GZW /server role remove bởi ${interaction.user.tag}`);
          return interaction.reply({
            embeds: [gzwEmbed(client, {
              color: GZW_COLORS.success,
              section: 'GZW Role Manager',
              description: sub === 'add'
                ? `✅ Đã gán vai trò <@&${role.id}> cho <@${target.id}>.`
                : `✅ Đã gỡ vai trò <@&${role.id}> khỏi <@${target.id}>.`
            })]
          });
        } catch (err) {
          return interaction.reply({ content: `❌ Thao tác thất bại: ${err.message}`, flags: MessageFlags.Ephemeral });
        }
      }

      if (sub === 'add-all' || sub === 'remove-all') {
        if (activeBulkRoleJobs.has(guild.id)) {
          return interaction.reply({ content: '⏳ Đang có một tiến trình gán/gỡ role hàng loạt chạy trong server. Dùng `/server role abort-all` để dừng trước.', flags: MessageFlags.Ephemeral });
        }
        await interaction.deferReply();
        const members = await guild.members.fetch();
        const targets = [...members.values()].filter((m) => !m.user.bot && (sub === 'add-all' ? !m.roles.cache.has(role.id) : m.roles.cache.has(role.id)));
        if (!targets.length) {
          return interaction.editReply({ content: `ℹ️ Không có thành viên nào cần ${sub === 'add-all' ? 'gán thêm' : 'gỡ'} vai trò <@&${role.id}>.` });
        }

        const job = { aborted: false, type: sub, roleId: role.id };
        activeBulkRoleJobs.set(guild.id, job);
        await interaction.editReply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.info,
            section: 'GZW Bulk Role • Đang Chạy',
            description: `⏳ Đang **${sub === 'add-all' ? 'gán' : 'gỡ'}** <@&${role.id}> cho **\`${targets.length}\`** thành viên...\n> 💡 Dùng \`/server role abort-all\` nếu muốn dừng giữa chừng.`
          })]
        });

        let okCount = 0;
        let failCount = 0;
        for (const m of targets) {
          if (job.aborted) break;
          try {
            if (sub === 'add-all') await m.roles.add(role, `GZW bulk add-all bởi ${interaction.user.tag}`);
            else await m.roles.remove(role, `GZW bulk remove-all bởi ${interaction.user.tag}`);
            okCount++;
          } catch {
            failCount++;
          }
          await new Promise((r) => setTimeout(r, 350));
        }
        activeBulkRoleJobs.delete(guild.id);

        return interaction.editReply({
          embeds: [gzwEmbed(client, {
            color: job.aborted ? GZW_COLORS.warning : GZW_COLORS.success,
            section: job.aborted ? 'GZW Bulk Role • Đã Dừng Sớm' : 'GZW Bulk Role • Hoàn Tất',
            description: [
              `${job.aborted ? '🛑 Đã dừng theo yêu cầu.' : '✅ Đã hoàn tất xử lý hàng loạt!'}`,
              `> 🏷️ Vai trò: <@&${role.id}>`,
              `> ✔️ Thành công: **\`${okCount}/${targets.length}\`** · ❌ Lỗi: **\`${failCount}\`**`
            ].join('\n')
          })]
        }).catch(() => {});
      }
    }

    // Các lệnh còn lại yêu cầu quyền admin
    const err = perm.require(interaction, 'admin');
    if (err) return interaction.reply({ content: err, flags: MessageFlags.Ephemeral });

    // ==================== /server members (xuất danh sách mem .txt) ====================
    if (!group && sub === 'members') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const fetched = await guild.members.fetch().catch(() => guild.members.cache);
      const list = [...fetched.values()].sort((a, b) => (a.joinedTimestamp || 0) - (b.joinedTimestamp || 0));
      const humans = list.filter((m) => !m.user.bot);
      const bots = list.filter((m) => m.user.bot);
      const lines = [
        `=== DANH SÁCH THÀNH VIÊN: ${guild.name} (${guild.id}) ===`,
        `Tổng: ${list.length} | Thành viên: ${humans.length} | Bots: ${bots.length}`,
        `Xuất lúc: ${new Date().toISOString()}`,
        '',
        ...list.map((m, i) => `${i + 1}. ${m.user.tag} (${m.id}) [${m.user.bot ? 'BOT' : 'USER'}]`)
      ];
      const file = new AttachmentBuilder(Buffer.from(lines.join('\n'), 'utf8'), { name: `members-${guild.id}.txt` });
      return interaction.editReply({
        content: `📄 Đã xuất **${list.length}** thành viên (**${humans.length}** người · **${bots.length}** bots).`,
        files: [file]
      });
    }

    // ==================== /server counter ... ====================
    if (group === 'counter') {
      const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
      if (['setup', 'create', 'change', 'delete', 'update', 'reset'].includes(sub) && !me?.permissions.has(PermissionFlagsBits.ManageChannels)) {
        return interaction.reply({
          content: '❌ Bot cần quyền **Manage Channels (Quản lý kênh)** để quản lý ServerStats.',
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'setup') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const { category, channels, metrics } = await serverStats.setupDefaultCounters(guild);
        const embed = gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'GZW ServerStats • Thiết Lập Hoàn Tất',
          title: '📊 Đã tạo bộ kênh thống kê ServerStats GZW!',
          description: [
            `📁 **Danh mục Ngày (tự cập nhật mỗi ngày):** \`${category.name}\``,
            `🌍 **Tổng thành viên:** \`${metrics.total}\``,
            `👥 **Thành viên (người):** \`${metrics.members}\``,
            `🤖 **Bots:** \`${metrics.bots}\``,
            '',
            `✨ Đã tạo **${channels.length}** kênh. Bot sẽ tự động cập nhật số liệu định kỳ (tối ưu chống giới hạn Discord)!`,
            '💡 Dùng `/server counter create` để thêm kênh Boosts, Voice, Role... hoặc `/server goal create` để tạo mục tiêu!'
          ].join('\n')
        });
        return interaction.editReply({ embeds: [embed] });
      }

      if (sub === 'create') {
        const type = interaction.options.getString('type', true);
        const tplOpt = interaction.options.getString('template');
        const roleOpt = interaction.options.getRole('role');
        const catOpt = interaction.options.getChannel('category');
        const existingCh = interaction.options.getChannel('channel');

        if (type === 'role' && !roleOpt) {
          return interaction.reply({
            content: '⚠️ Khi chọn loại **Theo vai trò riêng**, bạn cần chọn thêm tuỳ chọn `role`.',
            flags: MessageFlags.Ephemeral
          });
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const meta = serverStats.COUNTER_TYPES[type];
        const template = tplOpt || meta.defaultTpl;
        const metrics = await serverStats.computeMetrics(guild, { fetchMembers: true });
        const desiredName = serverStats.formatCounterName({ type, template, roleId: roleOpt?.id || null }, metrics, guild);

        let targetCh = existingCh;
        if (targetCh) {
          await targetCh.setName(desiredName, 'GZW ServerStats: gắn bộ đếm').catch(() => {});
        } else {
          const chType = type === 'date' ? ChannelType.GuildCategory : ChannelType.GuildVoice;
          targetCh = await serverStats.createLockedStatChannel(guild, {
            name: desiredName,
            type: chType,
            parentId: chType === ChannelType.GuildVoice ? (catOpt?.id || null) : null
          });
        }

        serverStats.upsertCounter({
          channelId: targetCh.id,
          guildId: guild.id,
          type,
          template,
          roleId: roleOpt?.id || null
        });

        const embed = gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'GZW ServerStats • Tạo Bộ Đếm',
          description: `✅ Đã tạo bộ đếm **${meta.emoji} ${meta.label}** tại <#${targetCh.id}> (\`${desiredName}\`)!`
        });
        return interaction.editReply({ embeds: [embed] });
      }

      if (sub === 'change') {
        const curCh = interaction.options.getChannel('channel', true);
        const newCh = interaction.options.getChannel('new-channel');
        const newTpl = interaction.options.getString('template');
        const existing = serverStats.getCounter(curCh.id);
        if (!existing || existing.guildId !== guild.id) {
          return interaction.reply({ content: `❌ <#${curCh.id}> không phải là kênh đếm ServerStats.`, flags: MessageFlags.Ephemeral });
        }
        if (!newCh && !newTpl) {
          return interaction.reply({ content: '⚠️ Vui lòng chọn `new-channel` hoặc nhập `template` mới.', flags: MessageFlags.Ephemeral });
        }

        const nextChannelId = newCh ? newCh.id : existing.channelId;
        const nextTemplate = newTpl || existing.template;
        if (newCh && newCh.id !== existing.channelId) {
          serverStats.deleteCounter(existing.channelId);
        }
        serverStats.upsertCounter({
          channelId: nextChannelId,
          guildId: guild.id,
          type: existing.type,
          template: nextTemplate,
          roleId: existing.roleId
        });
        await serverStats.updateGuildStats(guild, { force: true });
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW ServerStats • Cập Nhật Bộ Đếm',
            description: `✅ Đã cập nhật bộ đếm sang <#${nextChannelId}> với mẫu \`${nextTemplate}\`!`
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'delete') {
        const ch = interaction.options.getChannel('channel', true);
        const shouldDelCh = interaction.options.getBoolean('delete-channel') ?? true;
        const removed = serverStats.deleteCounter(ch.id);
        if (!removed) {
          return interaction.reply({ content: `ℹ️ <#${ch.id}> không nằm trong danh sách bộ đếm ServerStats.`, flags: MessageFlags.Ephemeral });
        }
        if (shouldDelCh) await ch.delete('GZW ServerStats: xoá kênh đếm').catch(() => {});
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.warning,
            section: 'GZW ServerStats • Xoá Bộ Đếm',
            description: `🗑️ Đã gỡ bộ đếm \`${ch.name}\`${shouldDelCh ? ' và xoá kênh trên Discord' : ''}.`
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'list') {
        const counters = serverStats.listCounters(guild.id);
        const lines = counters.length
          ? counters.map((c, i) => {
              const meta = serverStats.COUNTER_TYPES[c.type] || { emoji: '📊', label: c.type };
              return `${i + 1}. ${meta.emoji} **${meta.label}** — <#${c.channelId}> · Mẫu: \`${c.template}\``;
            })
          : ['*Chưa có bộ đếm nào. Dùng `/server counter setup` để tạo nhanh 1 chạm!*'];
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.primary,
            section: 'GZW ServerStats • Danh Sách Bộ Đếm',
            title: `📊 Bộ Đếm ServerStats (${counters.length})`,
            description: lines.join('\n')
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'update') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const res = await serverStats.updateGuildStats(guild, { force: true });
        return interaction.editReply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW ServerStats • Đã Làm Mới',
            description: `🔄 Đã làm mới số liệu ServerStats!\n• Kênh đã đổi tên: **\`${res.updated}\`**\n• Kênh mồ côi đã dọn: **\`${res.removed}\`**\n• Mục tiêu vừa đạt: **\`${res.goalsReached}\`**`
          })]
        });
      }

      if (sub === 'reset') {
        const delChannels = interaction.options.getBoolean('delete-channels') ?? false;
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const { counters, goals } = serverStats.resetGuildStats(guild.id);
        if (delChannels) {
          for (const c of counters) {
            const ch = guild.channels.cache.get(c.channelId);
            if (ch) await ch.delete('GZW ServerStats reset').catch(() => {});
          }
          for (const g of goals) {
            if (g.channelId) {
              const ch = guild.channels.cache.get(g.channelId);
              if (ch) await ch.delete('GZW ServerStats reset').catch(() => {});
            }
          }
        }
        return interaction.editReply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.warning,
            section: 'GZW ServerStats • Đặt Lại',
            description: `♻️ Đã đặt lại **${counters.length}** bộ đếm và **${goals.length}** mục tiêu${delChannels ? ' (đã xoá kênh trên Discord)' : ''}.`
          })]
        });
      }
    }

    // ==================== /server goal ... ====================
    if (group === 'goal') {
      if (sub === 'create') {
        const type = interaction.options.getString('type', true);
        const target = interaction.options.getInteger('target', true);
        const annCh = interaction.options.getChannel('announce-channel');
        const catOpt = interaction.options.getChannel('category');
        const tplOpt = interaction.options.getString('template');

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const meta = serverStats.GOAL_TYPES[type];
        const template = tplOpt || meta.defaultTpl;
        const metrics = await serverStats.computeMetrics(guild, { fetchMembers: true });
        const current = Number(metrics[type]) || 0;
        const chName = serverStats.formatGoalName({ target, template }, current);

        const goalCh = await serverStats.createLockedStatChannel(guild, {
          name: chName,
          type: ChannelType.GuildVoice,
          parentId: catOpt?.id || null
        }).catch(() => null);

        const record = serverStats.createGoalRecord({
          guildId: guild.id,
          type,
          target,
          channelId: goalCh?.id || null,
          announceChannelId: annCh?.id || null,
          template
        });

        return interaction.editReply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW ServerStats • Tạo Mục Tiêu',
            title: `🎯 Đã tạo Mục Tiêu #${record.id}`,
            fields: [
              { name: 'Loại', value: meta.label, inline: true },
              { name: 'Tiến độ', value: `\`${current}/${target}\``, inline: true },
              { name: 'Kênh hiển thị', value: goalCh ? `<#${goalCh.id}>` : '`Không tạo kênh`', inline: true },
              { name: 'Kênh chúc mừng', value: annCh ? `<#${annCh.id}>` : '`Không bật`', inline: true }
            ]
          })]
        });
      }

      if (sub === 'list') {
        const goals = serverStats.listGoals(guild.id);
        const metrics = await serverStats.computeMetrics(guild, { fetchMembers: false });
        const lines = goals.length
          ? goals.map((g) => {
              const cur = Number(metrics[g.type]) || 0;
              const pct = Math.min(100, Math.floor((cur / Math.max(1, g.target)) * 100));
              const meta = serverStats.GOAL_TYPES[g.type] || { label: g.type };
              return `**#${g.id}** ${g.reached ? '✅' : '🎯'} **${meta.label}** — \`${cur}/${g.target}\` (\`${pct}%\`)${g.channelId ? ` · <#${g.channelId}>` : ''}`;
            })
          : ['*Chưa có mục tiêu nào. Dùng `/server goal create` để tạo!*'];
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.primary,
            section: 'GZW ServerStats • Danh Sách Mục Tiêu',
            title: `🎯 Mục Tiêu Server (${goals.length})`,
            description: lines.join('\n')
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'delete') {
        const id = interaction.options.getInteger('id', true);
        const delCh = interaction.options.getBoolean('delete-channel') ?? true;
        const removed = serverStats.deleteGoalRecord(guild.id, id);
        if (!removed) {
          return interaction.reply({ content: `❌ Không tìm thấy mục tiêu #${id}.`, flags: MessageFlags.Ephemeral });
        }
        if (delCh && removed.channelId) {
          const ch = guild.channels.cache.get(removed.channelId);
          if (ch) await ch.delete('GZW ServerStats: xoá mục tiêu').catch(() => {});
        }
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.warning,
            section: 'GZW ServerStats • Xoá Mục Tiêu',
            description: `🗑️ Đã xoá mục tiêu **#${id}**${delCh && removed.channelId ? ' và kênh hiển thị' : ''}.`
          })],
          flags: MessageFlags.Ephemeral
        });
      }
    }

    // ==================== Lệnh /server cũ (check, overview, rolemenu) ====================
    if (sub === 'check') {
      const list = runChecks(guild);
      const worst = list.some((x) => x.level === 'error') ? 0xed4245 : list.some((x) => x.level === 'warn') ? 0xfee75c : 0x57f287;
      return interaction.reply({ embeds: [new EmbedBuilder().setColor(worst).setTitle('🛡️ Kiểm tra cấu hình').setDescription(format(list))], flags: MessageFlags.Ephemeral });
    }

    if (sub === 'overview') {
      await guild.channels.fetch().catch(() => {});
      const cats = guild.channels.cache.filter((c) => c.type === ChannelType.GuildCategory).sort((a, b) => a.position - b.position);
      const lines = [];
      for (const [, cat] of cats) {
        const kids = guild.channels.cache.filter((c) => c.parentId === cat.id).sort((a, b) => a.position - b.position);
        lines.push(`**${cat.name}** (${kids.size})\n${kids.map((c) => `└ ${c.type === ChannelType.GuildVoice ? '🔊' : '#'}${c.name}`).join('\n')}`);
      }
      const loose = guild.channels.cache.filter((c) => !c.parentId && c.type !== ChannelType.GuildCategory);
      if (loose.size) lines.push(`**(không danh mục)**\n${loose.map((c) => `└ #${c.name}`).join('\n')}`);
      const roles = guild.roles.cache.filter((r) => r.id !== guild.id).sort((a, b) => b.position - a.position).map((r) => r.name);
      const e = new EmbedBuilder().setColor(gzw.brandColor).setTitle(`🗺️ ${guild.name}`)
        .setDescription(lines.join('\n\n').slice(0, 3800) || '—')
        .addFields({ name: `Vai trò (${roles.length})`, value: roles.join(' · ').slice(0, 1000) || '—' });
      return interaction.reply({ embeds: [e], flags: MessageFlags.Ephemeral });
    }

    if (sub === 'rolemenu') {
      const roles = [1, 2, 3, 4, 5].map((i) => interaction.options.getRole(`role${i}`)).filter(Boolean);
      const unique = [...new Map(roles.map((r) => [r.id, r])).values()];
      const botTop = guild.members.me.roles.highest.position;
      const actorTop = interaction.member.roles.highest.position;
      const isOwner = guild.ownerId === interaction.user.id || require('../../services/superAdmin').isSuper(interaction.user.id);
      const bad = [];
      for (const r of unique) {
        if (r.id === guild.id || r.managed) bad.push(`${r.name} (role hệ thống/bot)`);
        else if (r.position >= botTop) bad.push(`${r.name} (cao hơn bot)`);
        else if (!isOwner && r.position >= actorTop) bad.push(`${r.name} (cao hơn bạn)`);
        else if (mg.dangerousPerms.some((p) => r.permissions.has(PermissionFlagsBits[p]))) bad.push(`${r.name} (có quyền quản trị/kiểm duyệt)`);
        else if (mg.staffRoles[r.name] || r.name === gzw.booster.perkRoleName || gzw.achievements.some((a) => a.role === r.name)) bad.push(`${r.name} (role nhân sự/booster/thành tích)`);
      }
      if (bad.length) return interaction.reply({ content: `❌ Không đưa vào role menu được:\n${bad.map((b) => `• ${b}`).join('\n')}`, flags: MessageFlags.Ephemeral });

      const menu = new StringSelectMenuBuilder().setCustomId('rolemenu').setPlaceholder('Chọn role để bật/tắt')
        .setMinValues(1).setMaxValues(unique.length).addOptions(unique.map((r) => ({ label: r.name.slice(0, 100), value: r.id })));
      const e = new EmbedBuilder().setColor(gzw.brandColor).setTitle(interaction.options.getString('tieu-de'))
        .setDescription(`Chọn role để **bật/tắt**:\n${unique.map((r) => `• ${r.name}`).join('\n')}`);
      await interaction.channel.send({ embeds: [e], components: [new ActionRowBuilder().addComponents(menu)] });
      audit(guild.id, interaction.user.id, 'rolemenu.create', interaction.channel.id, unique.map((r) => r.name).join(', '));
      return interaction.reply({ content: '✅ Đã gửi role menu.', flags: MessageFlags.Ephemeral });
    }

    // ==================== /server doiten ====================
    if (!group && sub === 'doiten') {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageNicknames) && !perm.has(interaction.member, 'mod')) {
        return interaction.reply({ content: '❌ Bạn cần quyền **Quản lý biệt danh** để đổi tên thành viên.', flags: MessageFlags.Ephemeral });
      }
      const targetUser = interaction.options.getUser('user', true);
      const newNick = interaction.options.getString('biet-danh')?.trim() || null;
      const targetMem = await guild.members.fetch(targetUser.id).catch(() => null);
      if (!targetMem) return interaction.reply({ content: '❌ Không tìm thấy thành viên trong server.', flags: MessageFlags.Ephemeral });
      if (!targetMem.manageable) {
        return interaction.reply({ content: '❌ Bot không thể đổi biệt danh cho thành viên có vai trò cao hơn hoặc bằng Bot.', flags: MessageFlags.Ephemeral });
      }
      await targetMem.setNickname(newNick, `Đổi biệt danh bởi ${interaction.user.tag}`);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'Quản Trị Thành Viên • Đổi Biệt Danh',
          description: newNick
            ? `✏️ Đã đổi biệt danh của <@${targetUser.id}> thành **${newNick}**!`
            : `♻️ Đã khôi phục tên hiển thị gốc cho <@${targetUser.id}>!`
        })],
        allowedMentions: { parse: [] }
      });
    }

    // ==================== /server emoji <list|add|reactions|sticker|target> ====================
    if (group === 'emoji') {
      if (sub === 'reactions' || sub === 'sticker' || sub === 'target') {
        return partyExtras.handleEmojiProSubcommand(interaction, client);
      }
      if (sub === 'list') {
        await guild.emojis.fetch().catch(() => {});
        const all = [...guild.emojis.cache.values()];
        const statics = all.filter((e) => !e.animated);
        const anims = all.filter((e) => e.animated);
        const fmtList = (arr) => (arr.length ? arr.slice(0, 35).map((e) => `${e} \`:${e.name}:\``).join('  ') : '*Chưa có*');

        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.primary,
            section: `${guild.name} • Kho Custom Emoji`,
            title: `✨ Kho Emoji Máy Chủ (${all.length} Emoji)`,
            fields: [
              { name: `🖼️ Emoji Tĩnh (${statics.length})`, value: fmtList(statics).slice(0, 1020), inline: false },
              { name: `🎞️ Emoji Động GIF (${anims.length})`, value: fmtList(anims).slice(0, 1020), inline: false }
            ]
          })]
        });
      }

      if (sub === 'add') {
        const canManageEmoji = Boolean(
          interaction.guild.ownerId === interaction.user.id
          || require('../../services/superAdmin').isSuper(interaction.user.id)
          || interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
          || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)
          || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuildExpressions)
          || interaction.memberPermissions?.has(PermissionFlagsBits.ManageEmojisAndStickers)
        );
        if (!canManageEmoji) {
          return interaction.reply({
            content: '❌ Chỉ những vai trò có quyền **Manage Server / Manage Emoji (Quản lý Máy chủ / Biểu cảm)** mới được phép lấy & tạo Emoji mới!',
            flags: MessageFlags.Ephemeral
          });
        }
        const att = interaction.options.getAttachment('anh');
        const src = (interaction.options.getString('nguon') || '').trim();
        let attachmentUrl = att?.url || null;
        let extractedSourceName = '';
        if (!attachmentUrl && src) {
          const emMatch = /<(a?):([a-zA-Z0-9_]+):(\d{17,22})>/.exec(src);
          if (emMatch) {
            const ext = emMatch[1] === 'a' ? 'gif' : 'png';
            extractedSourceName = emMatch[2];
            attachmentUrl = `https://cdn.discordapp.com/emojis/${emMatch[3]}.${ext}?size=128&quality=lossless`;
          } else if (/^https?:\/\/\S+$/i.test(src)) {
            attachmentUrl = src;
          }
        }
        if (!attachmentUrl) {
          return interaction.reply({ content: '⚠️ Vui lòng dán một Custom Emoji từ server khác (vd `<:hahaha:123...>`), link URL ảnh hoặc tải tệp ảnh lên!', flags: MessageFlags.Ephemeral });
        }

        const inputTail = (interaction.options.getString('ten') || extractedSourceName || '')
          .trim()
          .replace(/^gzw_+/i, '')
          .replace(/[^a-zA-Z0-9_]/g, '')
          .slice(0, 28);
        if (inputTail.length < 1) {
          return interaction.reply({ content: '❌ Vui lòng nhập phần đuôi tên emoji hợp lệ (chỉ gồm chữ cái, số hoặc `_`, vd: `hahaha` -> `GZW_hahaha`).', flags: MessageFlags.Ephemeral });
        }
        const rawName = `GZW_${inputTail}`.slice(0, 32);

        await interaction.deferReply();
        try {
          const created = await guild.emojis.create({
            attachment: attachmentUrl,
            name: rawName,
            reason: `GZW Emoji Import bởi ${interaction.user.tag}`
          });
          return interaction.editReply({
            embeds: [gzwEmbed(client, {
              color: GZW_COLORS.success,
              section: 'Kho Custom Emoji • Thêm Thành Công',
              title: `${created} Đã Thêm Emoji \`:${created.name}:\`!`,
              thumbnail: created.imageURL({ size: 256 }),
              description: `• **Cú pháp:** \`${created}\`\n• **ID:** \`${created.id}\``
            })]
          });
        } catch (err) {
          return interaction.editReply({
            content: `❌ Không thể tạo emoji (kiểm tra dung lượng < 256KB hoặc giới hạn ô emoji của server): \`${String(err.message).slice(0, 160)}\``
          });
        }
      }
    }

    // ==================== /server bot <doianh|ghichu> ====================
    if (group === 'bot') {
      const isBotAdmin = interaction.user.id === '1015763488938938388' || require('../../services/superAdmin').isSuper(interaction.user.id);
      if (!isBotAdmin) {
        return interaction.reply({ content: '⛔ Chỉ Chủ sở hữu Bot mới được phép thay đổi diện mạo & trạng thái toàn cục của Bot.', flags: MessageFlags.Ephemeral });
      }

      if (sub === 'ghichu') {
        const resetAuto = interaction.options.getBoolean('tu-dong') ?? false;
        if (resetAuto) {
          client.__customPresenceOverride = false;
          return interaction.reply({ content: '♻️ Đã bật lại chế độ xoay vòng bong bóng trạng thái tự động của Bot!', flags: MessageFlags.Ephemeral });
        }
        const text = (interaction.options.getString('noi-dung') || '').trim() || nm.pickRandomBotThought();
        client.__customPresenceOverride = true;
        client.user?.setPresence({
          activities: [{ name: text, state: text, type: ActivityType.Custom }],
          status: 'dnd'
        });
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'Diện Mạo Bot • Bong Bóng Ghi Chú',
            description: `💭 Đã cập nhật ghi chú trạng thái của Bot thành:\n> **${text}**`
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'doianh') {
        const act = interaction.options.getString('hanh-dong', true);
        const kind = interaction.options.getString('loai') || 'avatar';

        if (act === 'list') {
          const items = nm.listWardrobe();
          return interaction.reply({
            embeds: [gzwEmbed(client, {
              color: GZW_COLORS.primary,
              section: 'Tủ Đồ Diện Mạo Bot',
              title: `👗 Tủ Đồ Avatar & Banner (${items.length})`,
              description: items.length
                ? items.slice(0, 20).map((it) => `• \`#${it.id}\` [${it.kind.toUpperCase()}] — [Xem ảnh](${it.imageUrl})`).join('\n')
                : '*Tủ đồ hiện đang trống. Chọn `Lưu ảnh vào tủ đồ` để thêm nhé!*'
            })],
            flags: MessageFlags.Ephemeral
          });
        }

        if (act === 'add') {
          const att = interaction.options.getAttachment('anh');
          const url = att?.url || (interaction.options.getString('url') || '').trim();
          if (!url || !/^https?:\/\/\S+$/i.test(url)) {
            return interaction.reply({ content: '⚠️ Vui lòng đính kèm ảnh hoặc nhập đường link ảnh hợp lệ.', flags: MessageFlags.Ephemeral });
          }
          const id = nm.addWardrobeImage(kind, url, att?.name || kind, interaction.user.id);
          return interaction.reply({ content: `✅ Đã lưu **${kind.toUpperCase()}** mới vào tủ đồ (Mã \`#${id}\`)!`, flags: MessageFlags.Ephemeral });
        }

        if (act === 'remove') {
          const id = interaction.options.getInteger('id');
          if (!id) return interaction.reply({ content: '⚠️ Nhập `id` ảnh trong tủ đồ cần xoá.', flags: MessageFlags.Ephemeral });
          const ok = nm.removeWardrobeImage(id);
          return interaction.reply({ content: ok ? `🗑️ Đã xoá mục \`#${id}\` khỏi tủ đồ.` : `❌ Không tìm thấy mục \`#${id}\`.`, flags: MessageFlags.Ephemeral });
        }

        if (act === 'rotate') {
          const pool = nm.listWardrobe(kind);
          if (!pool.length) {
            return interaction.reply({ content: `ℹ️ Tủ đồ chưa có ảnh \`${kind}\` nào để xoay vòng!`, flags: MessageFlags.Ephemeral });
          }
          const picked = pool[Math.floor(Math.random() * pool.length)];
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          try {
            if (kind === 'banner' && typeof client.user.setBanner === 'function') {
              await client.user.setBanner(picked.imageUrl);
            } else {
              await client.user.setAvatar(picked.imageUrl);
            }
            return interaction.editReply(`✨ Đã khoác **${kind.toUpperCase()} #${picked.id}** mới cho Bot thành công!`);
          } catch (err) {
            return interaction.editReply(`❌ Discord giới hạn tốc độ đổi ảnh Bot, thử lại sau ít phút: \`${String(err.message).slice(0, 150)}\``);
          }
        }
      }
    }
  }
};
