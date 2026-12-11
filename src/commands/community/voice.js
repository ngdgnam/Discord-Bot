'use strict';

const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  MessageFlags
} = require('discord.js');
const tempVoice = require('../../services/tempVoice');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');
const { isSuper } = require('../../services/superAdmin');

const TOGGLE_CHOICES = Object.entries(tempVoice.TOGGLE_FEATURES).map(([value, meta]) => ({
  name: `${meta.label} (${value})`,
  value
}));

const REGION_CHOICES = tempVoice.RTC_REGIONS.map((r) => ({
  name: `${r.label} (${r.value})`,
  value: r.value
}));

function isVoiceAdmin(interaction) {
  if (isSuper(interaction.user.id)) return true;
  if (interaction.guild?.ownerId === interaction.user.id) return true;
  return Boolean(
    interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)
    || interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)
    || interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
  );
}

function isRoomOwnerOrAdmin(interaction, record) {
  if (!record) return false;
  if (record.ownerId === interaction.user.id) return true;
  return isVoiceAdmin(interaction);
}

async function ensureCategory(guild, requestedCategory) {
  if (requestedCategory && requestedCategory.type === ChannelType.GuildCategory) {
    return requestedCategory;
  }
  const existing = guild.channels.cache.find(
    (c) => c.type === ChannelType.GuildCategory && /gzw\s*voice/i.test(c.name)
  );
  if (existing) return existing;
  return guild.channels.create({
    name: '🎙️ GZW Voice',
    type: ChannelType.GuildCategory,
    reason: 'GZW TempVoice: tạo danh mục mặc định'
  });
}

async function ensureHubChannel(guild, existingChannel, category, hubName) {
  if (existingChannel && existingChannel.type === ChannelType.GuildVoice) {
    return existingChannel;
  }
  return guild.channels.create({
    name: String(hubName || '➕ Tạo Phòng Voice').slice(0, 100),
    type: ChannelType.GuildVoice,
    parent: category?.id || undefined,
    reason: 'GZW TempVoice: tạo kênh Hub tham gia tạo phòng'
  });
}

async function requireActiveTempRoom(interaction, client, { featureKey = null, requireOwner = true } = {}) {
  const guild = interaction.guild;
  const vc = interaction.member?.voice?.channel;
  if (!vc) {
    await interaction.reply({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.warning,
        section: 'TempVoice • Yêu Cầu Kênh Voice',
        description: '🎙️ Bạn cần **vào phòng voice tạm thời** của mình trước khi dùng lệnh này!'
      })],
      flags: MessageFlags.Ephemeral
    });
    return null;
  }

  const record = tempVoice.getTempChannel(vc.id);
  if (!record || record.guildId !== guild.id) {
    await interaction.reply({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.warning,
        section: 'TempVoice • Phòng Không Hợp Lệ',
        description: '⚠️ Kênh voice bạn đang ngồi **không phải phòng tạm thời** của GZW TempVoice.'
      })],
      flags: MessageFlags.Ephemeral
    });
    return null;
  }

  if (featureKey && tempVoice.TOGGLE_FEATURES[featureKey] && !tempVoice.isFeatureEnabled(guild.id, featureKey)) {
    const meta = tempVoice.TOGGLE_FEATURES[featureKey];
    await interaction.reply({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.warning,
        section: 'TempVoice • Tính Năng Đang Tắt',
        description: `🔒 Tính năng **${meta.label}** hiện đang bị Quản trị viên tắt trên máy chủ này.`
      })],
      flags: MessageFlags.Ephemeral
    });
    return null;
  }

  if (requireOwner && !isRoomOwnerOrAdmin(interaction, record)) {
    await interaction.reply({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.danger,
        section: 'TempVoice • Không Đủ Quyền',
        description: `❌ Chỉ chủ phòng (<@${record.ownerId}>) hoặc Quản trị viên mới có thể điều chỉnh phòng này.`
      })],
      flags: MessageFlags.Ephemeral
    });
    return null;
  }

  return { guild, channel: vc, record };
}

module.exports = {
  group: 'Tiện ích',
  cooldown: 2,
  data: new SlashCommandBuilder()
    .setName('voice')
    .setDescription('Hệ thống phòng Voice tạm thời GZW (full lệnh tạo, quản lý phòng & bảng điều khiển)')
    .setDMPermission(false)

    // 1. /voice setup <default|predefined|sequence|clone>
    .addSubcommandGroup((group) => group
      .setName('setup')
      .setDescription('Thiết lập kênh Hub tự động tạo phòng voice tạm thời')
      .addSubcommand((sub) => sub
        .setName('default')
        .setDescription('Tạo Hub chế độ mặc định (đặt tên phòng theo thành viên tham gia)')
        .addChannelOption((o) => o
          .setName('category')
          .setDescription('Danh mục chứa phòng voice tạm thời (bỏ trống sẽ tự tạo)')
          .addChannelTypes(ChannelType.GuildCategory))
        .addChannelOption((o) => o
          .setName('channel')
          .setDescription('Dùng kênh voice có sẵn làm Hub (bỏ trống sẽ tự tạo kênh mới)')
          .addChannelTypes(ChannelType.GuildVoice))
        .addStringOption((o) => o
          .setName('template')
          .setDescription('Mẫu tên phòng (hỗ trợ {user}, {username}, {count})')
          .setMaxLength(80)))
      .addSubcommand((sub) => sub
        .setName('predefined')
        .setDescription('Tạo Hub đặt tên phòng theo danh sách định sẵn')
        .addStringOption((o) => o
          .setName('names')
          .setDescription('Danh sách tên phòng cách nhau bằng dấu phẩy (vd: Phòng Chill, Phòng Game, Phòng Học)')
          .setRequired(true)
          .setMaxLength(500))
        .addChannelOption((o) => o
          .setName('category')
          .setDescription('Danh mục chứa phòng voice tạm thời')
          .addChannelTypes(ChannelType.GuildCategory))
        .addChannelOption((o) => o
          .setName('channel')
          .setDescription('Dùng kênh voice có sẵn làm Hub (tuỳ chọn)')
          .addChannelTypes(ChannelType.GuildVoice)))
      .addSubcommand((sub) => sub
        .setName('sequence')
        .setDescription('Tạo Hub đánh số phòng tuần tự (#1, #2, #3...)')
        .addStringOption((o) => o
          .setName('template')
          .setDescription('Mẫu tên đánh số (vd: 🔊 Phòng #{num})')
          .setMaxLength(80))
        .addChannelOption((o) => o
          .setName('category')
          .setDescription('Danh mục chứa phòng voice tạm thời')
          .addChannelTypes(ChannelType.GuildCategory))
        .addChannelOption((o) => o
          .setName('channel')
          .setDescription('Dùng kênh voice có sẵn làm Hub (tuỳ chọn)')
          .addChannelTypes(ChannelType.GuildVoice)))
      .addSubcommand((sub) => sub
        .setName('clone')
        .setDescription('Tạo Hub nhân bản quyền, bitrate & cấu hình từ 1 kênh voice mẫu')
        .addChannelOption((o) => o
          .setName('template-channel')
          .setDescription('Kênh voice mẫu cần sao chép cấu hình')
          .setRequired(true)
          .addChannelTypes(ChannelType.GuildVoice))
        .addChannelOption((o) => o
          .setName('category')
          .setDescription('Danh mục chứa phòng voice tạm thời')
          .addChannelTypes(ChannelType.GuildCategory))
        .addChannelOption((o) => o
          .setName('channel')
          .setDescription('Dùng kênh voice có sẵn làm Hub (tuỳ chọn)')
          .addChannelTypes(ChannelType.GuildVoice))))

    // 2. /voice set <channel|role|bitrate|text>
    .addSubcommandGroup((group) => group
      .setName('set')
      .setDescription('Tuỳ chỉnh cài đặt hệ thống TempVoice')
      .addSubcommand((sub) => sub
        .setName('channel')
        .setDescription('Cấu hình mẫu tên, giới hạn người & danh mục cho một kênh Hub')
        .addChannelOption((o) => o
          .setName('hub')
          .setDescription('Kênh Hub cần cấu hình (bỏ trống nếu server chỉ có 1 Hub)')
          .addChannelTypes(ChannelType.GuildVoice))
        .addStringOption((o) => o
          .setName('template')
          .setDescription('Mẫu tên phòng mới (hỗ trợ {user}, {username}, {num}, {count})')
          .setMaxLength(80))
        .addIntegerOption((o) => o
          .setName('limit')
          .setDescription('Giới hạn thành viên mặc định (0 = không giới hạn, 1–99)')
          .setMinValue(0)
          .setMaxValue(99))
        .addChannelOption((o) => o
          .setName('category')
          .setDescription('Danh mục tạo phòng mới')
          .addChannelTypes(ChannelType.GuildCategory)))
      .addSubcommand((sub) => sub
        .setName('role')
        .setDescription('Đặt Role tự động gắn khi thành viên vào phòng voice tạm thời')
        .addRoleOption((o) => o
          .setName('role')
          .setDescription('Role cần gắn (bỏ trống để tắt Role tạm)'))
        .addChannelOption((o) => o
          .setName('hub')
          .setDescription('Chỉ áp dụng riêng cho 1 kênh Hub (bỏ trống = áp dụng toàn server)')
          .addChannelTypes(ChannelType.GuildVoice)))
      .addSubcommand((sub) => sub
        .setName('bitrate')
        .setDescription('Đặt chất lượng âm thanh Bitrate mặc định (kbps)')
        .addIntegerOption((o) => o
          .setName('kbps')
          .setDescription('Chất lượng âm thanh từ 8 đến 384 kbps (tự giới hạn theo cấp Boost server)')
          .setRequired(true)
          .setMinValue(8)
          .setMaxValue(384))
        .addChannelOption((o) => o
          .setName('hub')
          .setDescription('Chỉ áp dụng riêng cho 1 kênh Hub (bỏ trống = áp dụng toàn server)')
          .addChannelTypes(ChannelType.GuildVoice)))
      .addSubcommand((sub) => sub
        .setName('text')
        .setDescription('Bật/tắt tự động tạo kênh chat riêng đi kèm mỗi phòng voice tạm')
        .addBooleanOption((o) => o
          .setName('enabled')
          .setDescription('Bật hay tắt kênh chat riêng đi kèm?')
          .setRequired(true))
        .addChannelOption((o) => o
          .setName('category')
          .setDescription('Danh mục đặt kênh chat riêng (tuỳ chọn)')
          .addChannelTypes(ChannelType.GuildCategory))
        .addChannelOption((o) => o
          .setName('hub')
          .setDescription('Chỉ áp dụng riêng cho 1 kênh Hub (bỏ trống = áp dụng toàn server)')
          .addChannelTypes(ChannelType.GuildVoice))))

    // 3. /voice toggle <list|set>
    .addSubcommandGroup((group) => group
      .setName('toggle')
      .setDescription('Xem hoặc bật/tắt từng nút tính năng của TempVoice')
      .addSubcommand((sub) => sub
        .setName('list')
        .setDescription('Xem danh sách trạng thái bật/tắt của toàn bộ tính năng điều khiển'))
      .addSubcommand((sub) => sub
        .setName('set')
        .setDescription('Bật hoặc tắt một tính năng điều khiển phòng voice')
        .addStringOption((o) => o
          .setName('feature')
          .setDescription('Chọn tính năng cần bật/tắt')
          .setRequired(true)
          .addChoices(...TOGGLE_CHOICES))
        .addBooleanOption((o) => o
          .setName('enabled')
          .setDescription('Bật (True) hoặc Tắt (False)')
          .setRequired(true))))

    // 4. /voice reset
    .addSubcommand((sub) => sub
      .setName('reset')
      .setDescription('Đặt lại cài đặt, toggle hoặc xoá toàn bộ Hub TempVoice')
      .addStringOption((o) => o
        .setName('scope')
        .setDescription('Phạm vi đặt lại (mặc định: cài đặt chung)')
        .addChoices(
          { name: 'Cài đặt chung (role, bitrate, limit, text)', value: 'settings' },
          { name: 'Bật lại toàn bộ Toggle tính năng', value: 'toggles' },
          { name: 'Xoá danh sách kênh Hub đã đăng ký', value: 'hubs' },
          { name: 'Đặt lại tất cả (cài đặt + toggle + Hub)', value: 'all' }
        )))

    // 5. /voice interface
    .addSubcommand((sub) => sub
      .setName('interface')
      .setDescription('Gửi bảng điều khiển phòng Voice tạm thời vào kênh chỉ định')
      .addChannelOption((o) => o
        .setName('channel')
        .setDescription('Kênh văn bản muốn gửi bảng điều khiển (bỏ trống = kênh hiện tại)')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)))

    // 6. /voice troubleshoot
    .addSubcommand((sub) => sub
      .setName('troubleshoot')
      .setDescription('Chẩn đoán lỗi quyền hạn, cấu hình Hub và dọn phòng tạm rỗng'))

    // 7. /voice help
    .addSubcommand((sub) => sub
      .setName('help')
      .setDescription('Xem hướng dẫn đầy đủ toàn bộ lệnh GZW TempVoice'))

    // 8. /voice info
    .addSubcommand((sub) => sub
      .setName('info')
      .setDescription('Xem thông tin phòng voice tạm hiện tại hoặc tổng quan TempVoice server'))

    // ==================== FULL USER ROOM COMMANDS (9..25) ====================

    // 9. /voice name
    .addSubcommand((sub) => sub
      .setName('name')
      .setDescription('Đổi tên phòng voice tạm thời của bạn')
      .addStringOption((o) => o
        .setName('name')
        .setDescription('Tên phòng mới (1–100 ký tự)')
        .setRequired(true)
        .setMinLength(1)
        .setMaxLength(100)))

    // 10. /voice limit
    .addSubcommand((sub) => sub
      .setName('limit')
      .setDescription('Đặt giới hạn số thành viên trong phòng voice của bạn')
      .addIntegerOption((o) => o
        .setName('number')
        .setDescription('Số người tối đa (0 = không giới hạn, 1–99)')
        .setRequired(true)
        .setMinValue(0)
        .setMaxValue(99)))

    // 11. /voice lock
    .addSubcommand((sub) => sub
      .setName('lock')
      .setDescription('Khoá phòng voice tạm thời (chỉ người được cho phép mới vào được)'))

    // 12. /voice unlock
    .addSubcommand((sub) => sub
      .setName('unlock')
      .setDescription('Mở khoá phòng voice tạm thời cho mọi người cùng vào'))

    // 13. /voice hide
    .addSubcommand((sub) => sub
      .setName('hide')
      .setDescription('Ẩn phòng voice tạm thời khỏi @everyone (chế độ riêng tư)'))

    // 14. /voice unhide
    .addSubcommand((sub) => sub
      .setName('unhide')
      .setDescription('Hiện lại phòng voice tạm thời công khai với @everyone'))

    // 15. /voice permit
    .addSubcommand((sub) => sub
      .setName('permit')
      .setDescription('Cho phép một thành viên hoặc role xem & vào phòng voice của bạn')
      .addUserOption((o) => o.setName('user').setDescription('Thành viên được cấp quyền'))
      .addRoleOption((o) => o.setName('role').setDescription('Role được cấp quyền')))

    // 16. /voice reject
    .addSubcommand((sub) => sub
      .setName('reject')
      .setDescription('Chặn thành viên hoặc role khỏi phòng voice và ngắt kết nối ngay')
      .addUserOption((o) => o.setName('user').setDescription('Thành viên bị chặn'))
      .addRoleOption((o) => o.setName('role').setDescription('Role bị chặn')))

    // 17. /voice invite
    .addSubcommand((sub) => sub
      .setName('invite')
      .setDescription('Mời thành viên vào phòng voice tạm thời (tự cấp quyền & gửi link mời)')
      .addUserOption((o) => o.setName('user').setDescription('Thành viên muốn mời vào phòng').setRequired(true))
      .addStringOption((o) => o.setName('message').setDescription('Lời nhắn kèm theo (tuỳ chọn)').setMaxLength(200)))

    // 18. /voice kick
    .addSubcommand((sub) => sub
      .setName('kick')
      .setDescription('Đuổi (ngắt kết nối) một thành viên đang ở trong phòng voice của bạn')
      .addUserOption((o) => o.setName('user').setDescription('Thành viên muốn đuổi').setRequired(true)))

    // 19. /voice claim
    .addSubcommand((sub) => sub
      .setName('claim')
      .setDescription('Nhận quyền chủ phòng khi chủ phòng hiện tại đã rời đi'))

    // 20. /voice transfer
    .addSubcommand((sub) => sub
      .setName('transfer')
      .setDescription('Chuyển quyền chủ phòng voice tạm thời cho thành viên khác')
      .addUserOption((o) => o.setName('user').setDescription('Thành viên nhận quyền chủ phòng').setRequired(true)))

    // 21. /voice lfm
    .addSubcommand((sub) => sub
      .setName('lfm')
      .setDescription('Đăng bảng Tìm Đồng Đội (Looking for Members) kèm nút tham gia phòng voice')
      .addStringOption((o) => o.setName('message').setDescription('Mô tả game / nội dung muốn rủ (tuỳ chọn)').setMaxLength(250))
      .addChannelOption((o) => o
        .setName('channel')
        .setDescription('Kênh đăng bảng LFM (bỏ trống = kênh hiện tại)')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)))

    // 22. /voice bitrate
    .addSubcommand((sub) => sub
      .setName('bitrate')
      .setDescription('Đổi chất lượng âm thanh (Bitrate) của phòng voice hiện tại')
      .addIntegerOption((o) => o
        .setName('kbps')
        .setDescription('Chất lượng âm thanh từ 8 đến 384 kbps')
        .setRequired(true)
        .setMinValue(8)
        .setMaxValue(384)))

    // 23. /voice region
    .addSubcommand((sub) => sub
      .setName('region')
      .setDescription('Đổi vùng máy chủ âm thanh (RTC Region) cho phòng voice hiện tại')
      .addStringOption((o) => o
        .setName('region')
        .setDescription('Chọn máy chủ vùng')
        .setRequired(true)
        .addChoices(...REGION_CHOICES)))

    // 24. /voice profile <save|load|view|reset>
    .addSubcommandGroup((group) => group
      .setName('profile')
      .setDescription('Lưu và tải hồ sơ cấu hình phòng voice cá nhân (1 chạm)')
      .addSubcommand((sub) => sub
        .setName('save')
        .setDescription('Lưu cấu hình phòng voice hiện tại vào hồ sơ cá nhân của bạn'))
      .addSubcommand((sub) => sub
        .setName('load')
        .setDescription('Áp dụng hồ sơ cá nhân đã lưu vào phòng voice hiện tại'))
      .addSubcommand((sub) => sub
        .setName('view')
        .setDescription('Xem cấu hình hồ sơ phòng voice cá nhân đang lưu'))
      .addSubcommand((sub) => sub
        .setName('reset')
        .setDescription('Xoá hồ sơ phòng voice cá nhân đã lưu')))

    // 25. /voice notifier <messages|toggle>
    .addSubcommandGroup((group) => group
      .setName('notifier')
      .setDescription('Tuỳ chỉnh tin nhắn thông báo khi có người vào/rời phòng voice')
      .addSubcommand((sub) => sub
        .setName('messages')
        .setDescription('Chỉnh nội dung tin nhắn thông báo Vào / Ra (hỗ trợ {user}, {username}, {channel}, {count})')
        .addStringOption((o) => o
          .setName('join')
          .setDescription('Tin nhắn khi có người vào phòng')
          .setMaxLength(250))
        .addStringOption((o) => o
          .setName('leave')
          .setDescription('Tin nhắn khi có người rời phòng')
          .setMaxLength(250)))
      .addSubcommand((sub) => sub
        .setName('toggle')
        .setDescription('Bật hoặc tắt thông báo người vào/rời phòng voice')
        .addBooleanOption((o) => o
          .setName('enabled')
          .setDescription('Bật (True) hay Tắt (False)')
          .setRequired(true)))),

  async execute(interaction, client) {
    const group = interaction.options.getSubcommandGroup(false);
    const sub = interaction.options.getSubcommand(true);
    const guild = interaction.guild;

    // ==================== PUBLIC INFO / HELP ====================
    if (!group && sub === 'help') {
      const embed = tempVoice.buildGetStartedEmbed(client, guild);
      return interaction.reply({ embeds: [embed] });
    }

    if (!group && sub === 'info') {
      const vc = interaction.member?.voice?.channel;
      if (vc) {
        const record = tempVoice.getTempChannel(vc.id);
        if (record) {
          const embed = tempVoice.buildRoomInfoEmbed(client, guild, vc, record);
          return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
        }
      }
      const hubs = tempVoice.listHubs(guild.id);
      const rooms = tempVoice.listTempChannels(guild.id);
      const settings = tempVoice.getGuildSettings(guild.id);
      const hubText = hubs.length
        ? hubs.map((h) => `• <#${h.channelId}> — \`${h.mode}\` · Mẫu: \`${h.nameTemplate}\``).join('\n')
        : '*Chưa có kênh Hub nào. Quản trị viên dùng `/voice setup default` để tạo.*';
      const embed = gzwEmbed(client, {
        color: GZW_COLORS.primary,
        section: 'TempVoice • Tổng Quan Máy Chủ',
        title: `🎙️ GZW TempVoice — ${guild.name}`,
        thumbnail: true,
        fields: [
          { name: `📡 Kênh Hub (${hubs.length})`, value: hubText, inline: false },
          { name: '🔊 Phòng đang hoạt động', value: `\`${rooms.length}\` phòng`, inline: true },
          { name: '🎧 Bitrate mặc định', value: `\`${Math.round(settings.defaultBitrate / 1000)} kbps\``, inline: true },
          { name: '🎭 Role tạm', value: settings.defaultRoleId ? `<@&${settings.defaultRoleId}>` : '`Không bật`', inline: true },
          { name: '💬 Kênh chat riêng', value: settings.defaultTextEnabled ? '🟢 Đang bật' : '🔴 Đang tắt', inline: true },
          { name: '🎛️ Bảng điều khiển', value: settings.interfaceChannelId ? `<#${settings.interfaceChannelId}>` : '`Chưa gửi`', inline: true }
        ],
        footer: 'Dùng /voice help để xem toàn bộ hướng dẫn'
      });
      return interaction.reply({ embeds: [embed] });
    }

    // ==================== USER PROFILE (/voice profile) ====================
    if (group === 'profile') {
      if (sub === 'view') {
        const prof = tempVoice.getUserProfile(guild.id, interaction.user.id);
        if (!prof) {
          return interaction.reply({
            embeds: [gzwEmbed(client, {
              color: GZW_COLORS.info,
              section: 'TempVoice • Hồ Sơ Cá Nhân',
              description: 'ℹ️ Bạn chưa lưu hồ sơ phòng voice nào. Hãy vào phòng voice tạm của bạn và dùng `/voice profile save` (hoặc bấm nút **💾 Lưu cài đặt**).'
            })],
            flags: MessageFlags.Ephemeral
          });
        }
        const embed = gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: 'TempVoice • Hồ Sơ Cá Nhân',
          title: `💾 Hồ Sơ Phòng Voice của ${interaction.user.username}`,
          fields: [
            { name: '🏷️ Tên phòng', value: prof.roomName ? `\`${prof.roomName}\`` : '`Mặc định`', inline: true },
            { name: '👥 Giới hạn', value: prof.userLimit === null ? '`Mặc định`' : (prof.userLimit === 0 ? '`Không giới hạn`' : `\`${prof.userLimit}\``), inline: true },
            { name: '🎧 Bitrate', value: prof.bitrate ? `\`${Math.round(prof.bitrate / 1000)} kbps\`` : '`Mặc định`', inline: true },
            { name: '🌍 Vùng RTC', value: `\`${prof.rtcRegion || 'auto'}\``, inline: true },
            { name: '🔒 Khoá / 🙈 Ẩn', value: `${prof.isLocked ? '🔒 Khoá' : '🔓 Mở'} · ${prof.isHidden ? '🙈 Ẩn' : '👁️ Hiện'}`, inline: true },
            { name: '🔔 Thông báo Vào/Ra', value: prof.notifierEnabled ? '🟢 Bật' : '🔴 Tắt', inline: true }
          ],
          footer: 'Dùng /voice profile load hoặc bấm ⚙️ Tải cài đặt trong phòng để áp dụng!'
        });
        return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      }

      if (sub === 'reset') {
        tempVoice.resetUserProfile(guild.id, interaction.user.id);
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.warning,
            section: 'TempVoice • Hồ Sơ Cá Nhân',
            description: '♻️ Đã xoá hồ sơ cấu hình phòng voice cá nhân của bạn.'
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'save') {
        const ctx = await requireActiveTempRoom(interaction, client, { requireOwner: true });
        if (!ctx) return;
        const { channel, record } = ctx;
        const saved = tempVoice.saveUserProfile(guild.id, interaction.user.id, {
          roomName: channel.name,
          userLimit: channel.userLimit || 0,
          bitrate: channel.bitrate || tempVoice.DEFAULT_BITRATE,
          rtcRegion: channel.rtcRegion || null,
          isLocked: record.isLocked,
          isHidden: record.isHidden,
          notifierEnabled: record.notifierEnabled,
          joinMessage: record.joinMessage,
          leaveMessage: record.leaveMessage
        });
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'TempVoice • Lưu Hồ Sơ',
            description: [
              `💾 Đã lưu cấu hình phòng **${saved.roomName}** vào hồ sơ cá nhân!`,
              `> 👥 Giới hạn: \`${saved.userLimit === 0 ? '∞' : saved.userLimit}\` · 🎧 \`${Math.round(saved.bitrate / 1000)} kbps\` · ${saved.isLocked ? '🔒 Khoá' : '🔓 Mở'} · ${saved.isHidden ? '🙈 Ẩn' : '👁️ Hiện'}`
            ].join('\n')
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'load') {
        const ctx = await requireActiveTempRoom(interaction, client, { requireOwner: true });
        if (!ctx) return;
        const prof = tempVoice.getUserProfile(guild.id, interaction.user.id);
        if (!prof) {
          return interaction.reply({
            embeds: [gzwEmbed(client, {
              color: GZW_COLORS.warning,
              section: 'TempVoice • Tải Hồ Sơ',
              description: '⚠️ Bạn chưa có hồ sơ nào được lưu. Dùng `/voice profile save` trước nhé!'
            })],
            flags: MessageFlags.Ephemeral
          });
        }
        const applied = await tempVoice.applyProfileToChannel(guild, ctx.channel, ctx.record, prof);
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'TempVoice • Tải Hồ Sơ Thành Công',
            description: applied.length
              ? `⚙️ Đã áp dụng hồ sơ cá nhân vào <#${ctx.channel.id}>:\n${applied.map((x) => `• ${x}`).join('\n')}`
              : `✅ Phòng <#${ctx.channel.id}> đã khớp sẵn với hồ sơ cá nhân của bạn!`
          })],
          flags: MessageFlags.Ephemeral
        });
      }
    }

    // ==================== USER NOTIFIER (/voice notifier) ====================
    if (group === 'notifier') {
      if (!tempVoice.isFeatureEnabled(guild.id, 'notifier')) {
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.warning,
            section: 'TempVoice • Thông Báo Vào/Ra',
            description: '🔒 Tính năng **Thông báo Vào / Ra** hiện đang bị Quản trị viên tắt.'
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'toggle') {
        const enabled = interaction.options.getBoolean('enabled', true);
        tempVoice.saveUserProfile(guild.id, interaction.user.id, { notifierEnabled: enabled });
        const vc = interaction.member?.voice?.channel;
        if (vc) {
          const rec = tempVoice.getTempChannel(vc.id);
          if (rec && isRoomOwnerOrAdmin(interaction, rec)) {
            rec.notifierEnabled = enabled;
            tempVoice.saveTempChannel(rec);
          }
        }
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: enabled ? GZW_COLORS.success : GZW_COLORS.warning,
            section: 'TempVoice • Thông Báo Vào/Ra',
            description: `🔔 Thông báo thành viên vào/rời phòng đã được chuyển sang: ${enabled ? '🟢 **BẬT**' : '🔴 **TẮT**'} (đã lưu vào hồ sơ cá nhân).`
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'messages') {
        const joinMsg = interaction.options.getString('join');
        const leaveMsg = interaction.options.getString('leave');
        if (joinMsg === null && leaveMsg === null) {
          const prof = tempVoice.getUserProfile(guild.id, interaction.user.id);
          return interaction.reply({
            embeds: [gzwEmbed(client, {
              color: GZW_COLORS.info,
              section: 'TempVoice • Mẫu Tin Nhắn Vào/Ra',
              description: [
                `**Khi có người vào:**\n> ${prof?.joinMessage || tempVoice.DEFAULT_JOIN_MESSAGE}`,
                '',
                `**Khi có người rời:**\n> ${prof?.leaveMessage || tempVoice.DEFAULT_LEAVE_MESSAGE}`,
                '',
                '*Biến hỗ trợ: `{user}`, `{username}`, `{channel}`, `{count}`*'
              ].join('\n')
            })],
            flags: MessageFlags.Ephemeral
          });
        }
        const patch = { notifierEnabled: true };
        if (joinMsg !== null) patch.joinMessage = joinMsg;
        if (leaveMsg !== null) patch.leaveMessage = leaveMsg;
        const saved = tempVoice.saveUserProfile(guild.id, interaction.user.id, patch);

        const vc = interaction.member?.voice?.channel;
        if (vc) {
          const rec = tempVoice.getTempChannel(vc.id);
          if (rec && isRoomOwnerOrAdmin(interaction, rec)) {
            rec.notifierEnabled = true;
            if (joinMsg !== null) rec.joinMessage = joinMsg;
            if (leaveMsg !== null) rec.leaveMessage = leaveMsg;
            tempVoice.saveTempChannel(rec);
          }
        }
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'TempVoice • Đã Cập Nhật Thông Báo',
            description: [
              '✅ Đã lưu mẫu tin nhắn & tự động **BẬT** thông báo Vào/Ra:',
              `• **Vào:** ${saved.joinMessage || tempVoice.DEFAULT_JOIN_MESSAGE}`,
              `• **Ra:** ${saved.leaveMessage || tempVoice.DEFAULT_LEAVE_MESSAGE}`
            ].join('\n')
          })],
          flags: MessageFlags.Ephemeral
        });
      }
    }

    // ==================== DIRECT USER ROOM COMMANDS ====================
    if (!group && sub === 'name') {
      const ctx = await requireActiveTempRoom(interaction, client, { featureKey: 'rename', requireOwner: true });
      if (!ctx) return;
      const newName = interaction.options.getString('name', true).trim().slice(0, 100);
      await ctx.channel.setName(newName, `GZW TempVoice: ${interaction.user.tag} đổi tên`);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'TempVoice • Đổi Tên Phòng',
          description: `✏️ Đã đổi tên phòng thành **${newName}**!`
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    if (!group && sub === 'limit') {
      const ctx = await requireActiveTempRoom(interaction, client, { featureKey: 'limit', requireOwner: true });
      if (!ctx) return;
      const num = interaction.options.getInteger('number', true);
      await ctx.channel.setUserLimit(num, `GZW TempVoice: ${interaction.user.tag} đặt giới hạn`);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'TempVoice • Giới Hạn Phòng',
          description: num === 0
            ? `👥 Đã bỏ giới hạn thành viên cho <#${ctx.channel.id}> (**Không giới hạn**).`
            : `👥 Đã đặt giới hạn phòng <#${ctx.channel.id}> là **${num} thành viên**.`
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    if (!group && (sub === 'lock' || sub === 'unlock')) {
      const ctx = await requireActiveTempRoom(interaction, client, { featureKey: 'lock', requireOwner: true });
      if (!ctx) return;
      const lockOn = sub === 'lock';
      await ctx.channel.permissionOverwrites.edit(guild.id, { Connect: lockOn ? false : null });
      ctx.record.isLocked = lockOn;
      tempVoice.saveTempChannel(ctx.record);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: lockOn ? GZW_COLORS.warning : GZW_COLORS.success,
          section: 'TempVoice • Khoá / Mở Phòng',
          description: lockOn
            ? `🔒 Đã **KHOÁ** phòng <#${ctx.channel.id}>. Người ngoài không thể tự vào.`
            : `🔓 Đã **MỞ KHOÁ** phòng <#${ctx.channel.id}>. Mọi người có thể tham gia bình thường.`
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    if (!group && (sub === 'hide' || sub === 'unhide')) {
      const ctx = await requireActiveTempRoom(interaction, client, { featureKey: 'hide', requireOwner: true });
      if (!ctx) return;
      const hideOn = sub === 'hide';
      await ctx.channel.permissionOverwrites.edit(guild.id, { ViewChannel: hideOn ? false : null });
      ctx.record.isHidden = hideOn;
      tempVoice.saveTempChannel(ctx.record);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: hideOn ? GZW_COLORS.warning : GZW_COLORS.success,
          section: 'TempVoice • Ẩn / Hiện Phòng',
          description: hideOn
            ? `🙈 Đã **ẨN** phòng <#${ctx.channel.id}> khỏi \`@everyone\`.`
            : `👁️ Đã **HIỆN** phòng <#${ctx.channel.id}> công khai trở lại.`
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    if (!group && sub === 'permit') {
      const ctx = await requireActiveTempRoom(interaction, client, { featureKey: 'permit', requireOwner: true });
      if (!ctx) return;
      const user = interaction.options.getUser('user');
      const role = interaction.options.getRole('role');
      if (!user && !role) {
        return interaction.reply({ content: '⚠️ Vui lòng chọn ít nhất một `user` hoặc `role` để cấp quyền.', flags: MessageFlags.Ephemeral });
      }
      const permitted = new Set(ctx.record.permitted);
      const rejected = new Set(ctx.record.rejected);
      const mentions = [];
      if (user) {
        await ctx.channel.permissionOverwrites.edit(user.id, { ViewChannel: true, Connect: true }).catch(() => {});
        permitted.add(user.id);
        rejected.delete(user.id);
        mentions.push(`<@${user.id}>`);
      }
      if (role) {
        await ctx.channel.permissionOverwrites.edit(role.id, { ViewChannel: true, Connect: true }).catch(() => {});
        mentions.push(`<@&${role.id}>`);
      }
      ctx.record.permitted = [...permitted];
      ctx.record.rejected = [...rejected];
      tempVoice.saveTempChannel(ctx.record);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'TempVoice • Cấp Quyền',
          description: `✅ Đã cho phép ${mentions.join(', ')} xem & vào phòng <#${ctx.channel.id}>.`
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    if (!group && sub === 'reject') {
      const ctx = await requireActiveTempRoom(interaction, client, { featureKey: 'reject', requireOwner: true });
      if (!ctx) return;
      const user = interaction.options.getUser('user');
      const role = interaction.options.getRole('role');
      if (!user && !role) {
        return interaction.reply({ content: '⚠️ Vui lòng chọn ít nhất một `user` hoặc `role` để chặn.', flags: MessageFlags.Ephemeral });
      }
      const permitted = new Set(ctx.record.permitted);
      const rejected = new Set(ctx.record.rejected);
      const mentions = [];
      if (user) {
        if (user.id === ctx.record.ownerId || user.id === client.user?.id) {
          return interaction.reply({ content: '⚠️ Không thể chặn chủ phòng hoặc bot.', flags: MessageFlags.Ephemeral });
        }
        await ctx.channel.permissionOverwrites.edit(user.id, { Connect: false }).catch(() => {});
        permitted.delete(user.id);
        rejected.add(user.id);
        const targetMem = ctx.channel.members.get(user.id);
        if (targetMem) await targetMem.voice.disconnect(`GZW TempVoice: bị chặn bởi ${interaction.user.tag}`).catch(() => {});
        mentions.push(`<@${user.id}>`);
      }
      if (role) {
        await ctx.channel.permissionOverwrites.edit(role.id, { Connect: false }).catch(() => {});
        mentions.push(`<@&${role.id}>`);
      }
      ctx.record.permitted = [...permitted];
      ctx.record.rejected = [...rejected];
      tempVoice.saveTempChannel(ctx.record);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.danger,
          section: 'TempVoice • Chặn Truy Cập',
          description: `🚫 Đã chặn ${mentions.join(', ')} khỏi phòng <#${ctx.channel.id}>.`
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    if (!group && sub === 'invite') {
      const ctx = await requireActiveTempRoom(interaction, client, { featureKey: 'invite', requireOwner: true });
      if (!ctx) return;
      const targetUser = interaction.options.getUser('user', true);
      const note = interaction.options.getString('message') || '';
      if (targetUser.bot) {
        return interaction.reply({ content: '⚠️ Không thể gửi lời mời cho bot.', flags: MessageFlags.Ephemeral });
      }

      // Tự cấp quyền xem & vào cho người được mời
      await ctx.channel.permissionOverwrites.edit(targetUser.id, { ViewChannel: true, Connect: true }).catch(() => {});
      const permitted = new Set(ctx.record.permitted);
      permitted.add(targetUser.id);
      ctx.record.permitted = [...permitted];
      tempVoice.saveTempChannel(ctx.record);

      const invite = await ctx.channel.createInvite({ maxAge: 3600, maxUses: 5, reason: `GZW TempVoice invite bởi ${interaction.user.tag}` }).catch(() => null);
      const link = invite?.url || `https://discord.com/channels/${guild.id}/${ctx.channel.id}`;

      const dmEmbed = gzwEmbed(client, {
        color: GZW_COLORS.primary,
        section: 'TempVoice • Lời Mời Vào Phòng',
        title: `✉️ ${interaction.user.username} mời bạn vào phòng Voice!`,
        description: [
          `🏠 **Máy chủ:** ${guild.name}`,
          `🔊 **Phòng:** **${ctx.channel.name}** (<#${ctx.channel.id}>)`,
          note ? `💬 **Lời nhắn:** *"${note}"*` : null,
          '',
          `🔗 **Link tham gia nhanh:** ${link}`
        ].filter(Boolean).join('\n'),
        footer: 'GZW TempVoice • Bạn đã được tự động cấp quyền vào phòng này'
      });

      const dmSent = await targetUser.send({ embeds: [dmEmbed] }).then(() => true).catch(() => false);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'TempVoice • Đã Gửi Lời Mời',
          description: dmSent
            ? `✅ Đã cấp quyền và gửi lời mời vào <#${ctx.channel.id}> qua DM cho <@${targetUser.id}>!`
            : `✅ Đã cấp quyền vào <#${ctx.channel.id}> cho <@${targetUser.id}> *(không gửi được DM do người này tắt nhận tin nhắn lạ — hãy gửi link: ${link})*.`
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    if (!group && sub === 'kick') {
      const ctx = await requireActiveTempRoom(interaction, client, { featureKey: 'kick', requireOwner: true });
      if (!ctx) return;
      const targetUser = interaction.options.getUser('user', true);
      if (targetUser.id === ctx.record.ownerId || targetUser.id === client.user?.id) {
        return interaction.reply({ content: '⚠️ Không thể đuổi chủ phòng hoặc bot.', flags: MessageFlags.Ephemeral });
      }
      const targetMem = ctx.channel.members.get(targetUser.id);
      if (!targetMem) {
        return interaction.reply({ content: `ℹ️ <@${targetUser.id}> hiện không ở trong phòng <#${ctx.channel.id}>.`, flags: MessageFlags.Ephemeral });
      }
      await targetMem.voice.disconnect(`GZW TempVoice: bị đuổi bởi ${interaction.user.tag}`).catch(() => {});
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.warning,
          section: 'TempVoice • Đuổi Thành Viên',
          description: `👢 Đã ngắt kết nối <@${targetUser.id}> khỏi phòng <#${ctx.channel.id}>.`
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    if (!group && sub === 'claim') {
      const ctx = await requireActiveTempRoom(interaction, client, { featureKey: 'claim', requireOwner: false });
      if (!ctx) return;
      if (ctx.record.ownerId === interaction.user.id) {
        return interaction.reply({ content: '👑 Bạn đã là chủ phòng của kênh này rồi!', flags: MessageFlags.Ephemeral });
      }
      if (ctx.channel.members.has(ctx.record.ownerId)) {
        return interaction.reply({
          content: `👑 Chủ phòng hiện tại (<@${ctx.record.ownerId}>) vẫn đang ở trong phòng, không thể nhận quyền.`,
          flags: MessageFlags.Ephemeral
        });
      }
      ctx.record.ownerId = interaction.user.id;
      tempVoice.saveTempChannel(ctx.record);
      await ctx.channel.permissionOverwrites.edit(interaction.user.id, {
        ViewChannel: true, Connect: true, Speak: true, Stream: true, UseVAD: true, SendMessages: true
      }).catch(() => {});
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'TempVoice • Nhận Quyền Chủ Phòng',
          description: `👑 Bạn đã trở thành **Chủ phòng mới** của <#${ctx.channel.id}>!`
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    if (!group && sub === 'transfer') {
      const ctx = await requireActiveTempRoom(interaction, client, { featureKey: 'transfer', requireOwner: true });
      if (!ctx) return;
      const targetUser = interaction.options.getUser('user', true);
      if (targetUser.id === ctx.record.ownerId) {
        return interaction.reply({ content: 'ℹ️ Người này đã là chủ phòng hiện tại.', flags: MessageFlags.Ephemeral });
      }
      const targetMem = ctx.channel.members.get(targetUser.id);
      if (!targetMem || targetUser.bot) {
        return interaction.reply({ content: '⚠️ Chủ phòng mới phải là thành viên thật đang ở trong phòng voice này.', flags: MessageFlags.Ephemeral });
      }
      ctx.record.ownerId = targetUser.id;
      tempVoice.saveTempChannel(ctx.record);
      await ctx.channel.permissionOverwrites.edit(targetUser.id, {
        ViewChannel: true, Connect: true, Speak: true, Stream: true, UseVAD: true, SendMessages: true
      }).catch(() => {});
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'TempVoice • Chuyển Chủ Phòng',
          description: `🔄 Đã chuyển quyền **Chủ phòng** của <#${ctx.channel.id}> cho <@${targetUser.id}>!`
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    if (!group && sub === 'lfm') {
      const ctx = await requireActiveTempRoom(interaction, client, { featureKey: 'lfm', requireOwner: false });
      if (!ctx) return;
      const messageText = interaction.options.getString('message') || '';
      const targetChannel = interaction.options.getChannel('channel') || interaction.channel;
      const invite = await ctx.channel.createInvite({ maxAge: 3600, maxUses: 0, reason: `GZW TempVoice LFM bởi ${interaction.user.tag}` }).catch(() => null);
      const inviteUrl = invite?.url || `https://discord.com/channels/${guild.id}/${ctx.channel.id}`;
      const payload = tempVoice.buildLfmPayload(client, guild, ctx.channel, ctx.record, interaction.member, messageText, inviteUrl);

      if (targetChannel.id === interaction.channelId) {
        return interaction.reply(payload);
      }
      await targetChannel.send(payload);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'TempVoice • LFM',
          description: `📢 Đã đăng bảng **Tìm Đồng Đội** cho phòng <#${ctx.channel.id}> tại <#${targetChannel.id}>!`
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    if (!group && sub === 'bitrate') {
      const ctx = await requireActiveTempRoom(interaction, client, { featureKey: 'bitrate', requireOwner: true });
      if (!ctx) return;
      const kbps = interaction.options.getInteger('kbps', true);
      const bps = tempVoice.clampBitrate(guild, kbps * 1000);
      await ctx.channel.setBitrate(bps, `GZW TempVoice: ${interaction.user.tag} đổi bitrate`);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'TempVoice • Bitrate',
          description: `🎧 Đã đặt chất lượng âm thanh phòng <#${ctx.channel.id}> thành **\`${Math.round(bps / 1000)} kbps\`**.`
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    if (!group && sub === 'region') {
      const ctx = await requireActiveTempRoom(interaction, client, { featureKey: 'region', requireOwner: true });
      if (!ctx) return;
      const val = interaction.options.getString('region', true);
      await ctx.channel.setRTCRegion(val === 'auto' ? null : val, `GZW TempVoice: ${interaction.user.tag} đổi vùng RTC`);
      const found = tempVoice.RTC_REGIONS.find((r) => r.value === val);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'TempVoice • Vùng RTC',
          description: `🌍 Đã chuyển máy chủ vùng của <#${ctx.channel.id}> sang **${found ? `${found.emoji} ${found.label}` : val}**.`
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    // ==================== ADMIN COMMANDS BELOW ====================
    if (!isVoiceAdmin(interaction)) {
      const embed = gzwEmbed(client, {
        color: GZW_COLORS.danger,
        section: 'TempVoice • Thiếu Quyền',
        description: '❌ Bạn cần quyền **Quản lý máy chủ** hoặc **Quản lý kênh** để dùng lệnh cấu hình `/voice` này.'
      });
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    // ==================== /voice setup ====================
    if (group === 'setup') {
      const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
      if (!me?.permissions.has([PermissionFlagsBits.ManageChannels, PermissionFlagsBits.MoveMembers])) {
        const embed = gzwEmbed(client, {
          color: GZW_COLORS.danger,
          section: 'TempVoice • Thiếu Quyền Bot',
          description: '❌ Bot cần quyền **Manage Channels (Quản lý kênh)** và **Move Members (Di chuyển thành viên)** để thiết lập TempVoice.'
        });
        return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      }

      const reqCategory = interaction.options.getChannel('category');
      const reqChannel = interaction.options.getChannel('channel');
      const settings = tempVoice.getGuildSettings(guild.id);
      const category = await ensureCategory(guild, reqCategory);

      let hubChannel;
      let hubConfig;

      if (sub === 'default') {
        const template = interaction.options.getString('template') || tempVoice.DEFAULT_NAME_TEMPLATE;
        hubChannel = await ensureHubChannel(guild, reqChannel, category, '➕ Tạo Phòng Voice');
        hubConfig = tempVoice.upsertHub({
          channelId: hubChannel.id,
          guildId: guild.id,
          categoryId: category.id,
          mode: 'default',
          nameTemplate: template,
          userLimit: settings.defaultUserLimit,
          bitrate: settings.defaultBitrate,
          roleId: settings.defaultRoleId,
          textEnabled: settings.defaultTextEnabled,
          textCategoryId: settings.defaultTextCategoryId
        });
      } else if (sub === 'predefined') {
        const rawNames = interaction.options.getString('names', true);
        const list = rawNames.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 50);
        if (list.length === 0) {
          return interaction.reply({
            content: '❌ Vui lòng nhập ít nhất 1 tên phòng hợp lệ (cách nhau bởi dấu phẩy `,`).',
            flags: MessageFlags.Ephemeral
          });
        }
        hubChannel = await ensureHubChannel(guild, reqChannel, category, '➕ Tạo Phòng (Định sẵn)');
        hubConfig = tempVoice.upsertHub({
          channelId: hubChannel.id,
          guildId: guild.id,
          categoryId: category.id,
          mode: 'predefined',
          nameTemplate: list[0],
          predefinedNames: list,
          userLimit: settings.defaultUserLimit,
          bitrate: settings.defaultBitrate,
          roleId: settings.defaultRoleId,
          textEnabled: settings.defaultTextEnabled,
          textCategoryId: settings.defaultTextCategoryId
        });
      } else if (sub === 'sequence') {
        const template = interaction.options.getString('template') || tempVoice.DEFAULT_SEQUENCE_TEMPLATE;
        hubChannel = await ensureHubChannel(guild, reqChannel, category, '➕ Tạo Phòng (#STT)');
        hubConfig = tempVoice.upsertHub({
          channelId: hubChannel.id,
          guildId: guild.id,
          categoryId: category.id,
          mode: 'sequence',
          nameTemplate: template,
          userLimit: settings.defaultUserLimit,
          bitrate: settings.defaultBitrate,
          roleId: settings.defaultRoleId,
          textEnabled: settings.defaultTextEnabled,
          textCategoryId: settings.defaultTextCategoryId
        });
      } else if (sub === 'clone') {
        const templateCh = interaction.options.getChannel('template-channel', true);
        hubChannel = await ensureHubChannel(guild, reqChannel, category, `➕ Tạo ${templateCh.name}`.slice(0, 100));
        hubConfig = tempVoice.upsertHub({
          channelId: hubChannel.id,
          guildId: guild.id,
          categoryId: category.id,
          mode: 'clone',
          nameTemplate: `${templateCh.name} #{num}`,
          cloneChannelId: templateCh.id,
          userLimit: templateCh.userLimit || settings.defaultUserLimit,
          bitrate: templateCh.bitrate || settings.defaultBitrate,
          roleId: settings.defaultRoleId,
          textEnabled: settings.defaultTextEnabled,
          textCategoryId: settings.defaultTextCategoryId
        });
      }

      const extraInfo = hubConfig.mode === 'predefined'
        ? `\`${hubConfig.predefinedNames.slice(0, 8).join(', ')}\`${hubConfig.predefinedNames.length > 8 ? ` (+${hubConfig.predefinedNames.length - 8})` : ''}`
        : hubConfig.mode === 'clone'
          ? `Nhân bản từ <#${hubConfig.cloneChannelId}>`
          : `\`${hubConfig.nameTemplate}\``;

      const embed = gzwEmbed(client, {
        color: GZW_COLORS.success,
        section: 'TempVoice • Thiết Lập Hub Thành Công',
        title: `✅ Đã tạo kênh Hub (${hubConfig.mode.toUpperCase()})`,
        fields: [
          { name: '📡 Kênh Hub', value: `<#${hubChannel.id}>`, inline: true },
          { name: '📁 Danh mục tạo phòng', value: `<#${category.id}>`, inline: true },
          { name: '⚙️ Chế độ', value: tempVoice.HUB_MODE_LABELS[hubConfig.mode] || hubConfig.mode, inline: false },
          { name: '🏷️ Quy tắc đặt tên', value: extraInfo, inline: false }
        ],
        footer: 'Khi thành viên vào Hub, bot sẽ tạo phòng & tự gửi Thẻ điều khiển GZW ngay trong phòng!'
      });
      return interaction.reply({ embeds: [embed] });
    }

    // ==================== /voice set ====================
    if (group === 'set') {
      const hubOpt = interaction.options.getChannel('hub');
      let targetHub = null;
      if (hubOpt) {
        targetHub = tempVoice.getHub(hubOpt.id);
        if (!targetHub || targetHub.guildId !== guild.id) {
          return interaction.reply({
            content: `❌ <#${hubOpt.id}> chưa được đăng ký làm kênh Hub. Hãy tạo Hub bằng \`/voice setup\` trước.`,
            flags: MessageFlags.Ephemeral
          });
        }
      }

      if (sub === 'channel') {
        if (!targetHub) {
          const allHubs = tempVoice.listHubs(guild.id);
          if (allHubs.length === 1) targetHub = allHubs[0];
          else if (allHubs.length === 0) {
            return interaction.reply({
              content: '❌ Server chưa có kênh Hub nào. Dùng `/voice setup default` để tạo trước!',
              flags: MessageFlags.Ephemeral
            });
          } else {
            return interaction.reply({
              content: '⚠️ Server đang có nhiều kênh Hub. Vui lòng chọn rõ tuỳ chọn `hub` khi chạy `/voice set channel`.',
              flags: MessageFlags.Ephemeral
            });
          }
        }
        const tpl = interaction.options.getString('template');
        const limit = interaction.options.getInteger('limit');
        const cat = interaction.options.getChannel('category');
        const patch = {};
        if (tpl !== null) patch.nameTemplate = tpl;
        if (limit !== null) patch.userLimit = limit;
        if (cat !== null) patch.categoryId = cat.id;

        if (Object.keys(patch).length === 0) {
          return interaction.reply({
            content: '⚠️ Hãy cung cấp ít nhất một tuỳ chọn (`template`, `limit`, hoặc `category`) để cập nhật.',
            flags: MessageFlags.Ephemeral
          });
        }

        const updated = tempVoice.updateHub(targetHub.channelId, patch);
        const embed = gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'TempVoice • Cập Nhật Kênh Hub',
          title: '✅ Đã cập nhật cấu hình Hub',
          fields: [
            { name: '📡 Kênh Hub', value: `<#${updated.channelId}>`, inline: true },
            { name: '🏷️ Mẫu tên', value: `\`${updated.nameTemplate}\``, inline: true },
            { name: '👥 Giới hạn mặc định', value: updated.userLimit > 0 ? `\`${updated.userLimit} người\`` : '`Không giới hạn`', inline: true },
            { name: '📁 Danh mục', value: updated.categoryId ? `<#${updated.categoryId}>` : '`Theo Hub`', inline: true }
          ]
        });
        return interaction.reply({ embeds: [embed] });
      }

      if (sub === 'role') {
        const role = interaction.options.getRole('role');
        if (role && !role.editable) {
          return interaction.reply({
            content: `❌ Bot không thể quản lý role <@&${role.id}> (role này cao hơn hoặc bằng role cao nhất của Bot).`,
            flags: MessageFlags.Ephemeral
          });
        }
        const roleId = role ? role.id : null;
        if (targetHub) {
          tempVoice.updateHub(targetHub.channelId, { roleId });
        } else {
          tempVoice.saveGuildSettings(guild.id, { defaultRoleId: roleId });
        }
        const embed = gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'TempVoice • Role Tạm Thời',
          description: roleId
            ? `✅ Đã đặt Role tạm thời là <@&${roleId}>${targetHub ? ` cho Hub <#${targetHub.channelId}>` : ' cho toàn máy chủ'}.\nThành viên vào phòng voice tạm sẽ tự nhận role và tự gỡ khi rời phòng.`
            : `✅ Đã **tắt** Role tạm thời${targetHub ? ` cho Hub <#${targetHub.channelId}>` : ' cho toàn máy chủ'}.`
        });
        return interaction.reply({ embeds: [embed] });
      }

      if (sub === 'bitrate') {
        const kbps = interaction.options.getInteger('kbps', true);
        const rawBps = kbps * 1000;
        const clampedBps = tempVoice.clampBitrate(guild, rawBps);
        const finalKbps = Math.round(clampedBps / 1000);
        const maxKbps = Math.round((guild.maximumBitrate || 96000) / 1000);

        if (targetHub) {
          tempVoice.updateHub(targetHub.channelId, { bitrate: clampedBps });
        } else {
          tempVoice.saveGuildSettings(guild.id, { defaultBitrate: clampedBps });
        }
        const embed = gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'TempVoice • Chất Lượng Bitrate',
          description: [
            `✅ Đã đặt Bitrate mặc định: **\`${finalKbps} kbps\`**${targetHub ? ` cho Hub <#${targetHub.channelId}>` : ' cho toàn máy chủ'}.`,
            kbps > maxKbps ? `⚠️ *Server hiện hỗ trợ tối đa \`${maxKbps} kbps\`, nên bot đã tự điều chỉnh cho phù hợp.*` : null
          ].filter(Boolean).join('\n')
        });
        return interaction.reply({ embeds: [embed] });
      }

      if (sub === 'text') {
        const enabled = interaction.options.getBoolean('enabled', true);
        const textCat = interaction.options.getChannel('category');
        if (targetHub) {
          tempVoice.updateHub(targetHub.channelId, {
            textEnabled: enabled,
            textCategoryId: textCat ? textCat.id : targetHub.textCategoryId
          });
        } else {
          tempVoice.saveGuildSettings(guild.id, {
            defaultTextEnabled: enabled,
            defaultTextCategoryId: textCat ? textCat.id : undefined
          });
        }
        const embed = gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'TempVoice • Kênh Chat Riêng',
          description: enabled
            ? `✅ Đã **BẬT** tự động tạo kênh chat riêng đi kèm mỗi phòng voice tạm${targetHub ? ` cho Hub <#${targetHub.channelId}>` : ''}${textCat ? ` tại danh mục <#${textCat.id}>` : ''}.`
            : `✅ Đã **TẮT** tự động tạo kênh chat riêng${targetHub ? ` cho Hub <#${targetHub.channelId}>` : ' cho toàn máy chủ'}.`
        });
        return interaction.reply({ embeds: [embed] });
      }
    }

    // ==================== /voice toggle ====================
    if (group === 'toggle') {
      if (sub === 'list') {
        const embed = tempVoice.buildToggleListEmbed(client, guild.id);
        return interaction.reply({ embeds: [embed] });
      }
      if (sub === 'set') {
        const feature = interaction.options.getString('feature', true);
        const enabled = interaction.options.getBoolean('enabled', true);
        const meta = tempVoice.TOGGLE_FEATURES[feature];
        if (!meta) {
          return interaction.reply({ content: '❌ Tính năng không hợp lệ.', flags: MessageFlags.Ephemeral });
        }
        tempVoice.setFeatureToggle(guild.id, feature, enabled);
        const embed = gzwEmbed(client, {
          color: enabled ? GZW_COLORS.success : GZW_COLORS.warning,
          section: 'TempVoice • Cập Nhật Toggle',
          description: `${meta.emoji} Tính năng **${meta.label}** (\`${feature}\`) đã được chuyển sang: ${enabled ? '🟢 **BẬT**' : '🔴 **TẮT**'}.`
        });
        return interaction.reply({ embeds: [embed] });
      }
    }

    // ==================== /voice reset ====================
    if (!group && sub === 'reset') {
      const scope = interaction.options.getString('scope') || 'settings';
      const res = tempVoice.resetGuildVoice(guild.id, scope);
      const lines = [];
      if (res.settingsReset) lines.push('• Đã khôi phục cài đặt mặc định (Role, Bitrate `64 kbps`, Limit `0`, Text `Tắt`).');
      if (res.togglesReset) lines.push(`• Đã bật lại toàn bộ ${Object.keys(tempVoice.TOGGLE_FEATURES).length} tính năng điều khiển.`);
      if (scope === 'hubs' || scope === 'all') lines.push(`• Đã gỡ đăng ký **${res.hubsRemoved}** kênh Hub khỏi hệ thống.`);

      const embed = gzwEmbed(client, {
        color: GZW_COLORS.warning,
        section: 'TempVoice • Đặt Lại Hệ Thống',
        title: '♻️ Đã đặt lại cấu hình GZW TempVoice',
        description: lines.join('\n')
      });
      return interaction.reply({ embeds: [embed] });
    }

    // ==================== /voice interface ====================
    if (!group && sub === 'interface') {
      const targetChannel = interaction.options.getChannel('channel') || interaction.channel;
      const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
      const perms = targetChannel.permissionsFor?.(me);
      if (!perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
        return interaction.reply({
          content: `❌ Bot thiếu quyền **Xem kênh / Gửi tin nhắn / Nhúng liên kết** tại <#${targetChannel.id}>.`,
          flags: MessageFlags.Ephemeral
        });
      }

      const payload = tempVoice.buildInterfacePayload(client, guild.id);
      const sent = await targetChannel.send(payload);
      tempVoice.saveGuildSettings(guild.id, {
        interfaceChannelId: targetChannel.id,
        interfaceMessageId: sent.id
      });

      const confirm = gzwEmbed(client, {
        color: GZW_COLORS.success,
        section: 'TempVoice • Bảng Điều Khiển',
        description: `✅ Đã gửi bảng điều khiển **GZW TempVoice** tại <#${targetChannel.id}>!`
      });
      return interaction.reply({ embeds: [confirm], flags: MessageFlags.Ephemeral });
    }

    // ==================== /voice troubleshoot ====================
    if (!group && sub === 'troubleshoot') {
      const checks = await tempVoice.runTroubleshoot(guild);
      const hasError = checks.some((c) => c.status === 'error');
      const hasWarn = checks.some((c) => c.status === 'warn');
      const icon = { ok: '✅', warn: '⚠️', error: '❌' };

      const embed = gzwEmbed(client, {
        color: hasError ? GZW_COLORS.danger : hasWarn ? GZW_COLORS.warning : GZW_COLORS.success,
        section: 'TempVoice • Chẩn Đoán Hệ Thống',
        title: hasError
          ? '🩺 Phát hiện lỗi cần khắc phục'
          : hasWarn
            ? '🩺 Hệ thống hoạt động (có lưu ý nhỏ)'
            : '🩺 Hệ thống GZW TempVoice hoàn hảo!',
        fields: checks.map((c) => ({
          name: `${icon[c.status] || '•'} ${c.title}`,
          value: c.detail,
          inline: false
        })),
        footer: 'GZW TempVoice Troubleshoot • Tự động dọn dẹp dữ liệu lỗi'
      });
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }
  }
};
