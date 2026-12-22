'use strict';

const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, EmbedBuilder, MessageFlags } = require('discord.js');
const db = require('../../database/db');
const { postSetupPanel } = require('../../services/werewolf');
const social = require('../../services/social');
const jail = require('../../services/jail');
const ar = require('../../services/autoresponder');
const videoDl = require('../../services/videoDownloader');
const rulesPanel = require('../../services/rulesPanel');
const ak = require('../../services/arcaneKoya');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

const MATCH_CHOICES = [
  { name: 'Khớp chính xác (exact)', value: 'exact' },
  { name: 'Bắt đầu bằng (startswith)', value: 'startswith' },
  { name: 'Chứa từ khoá (includes)', value: 'includes' },
  { name: 'Biểu thức Regex (regex)', value: 'regex' }
];

const BTN_STYLE_CHOICES = [
  { name: '🔵 Xanh dương (Primary)', value: 'Primary' },
  { name: '⚪ Xám (Secondary)', value: 'Secondary' },
  { name: '🟢 Xanh lá (Success)', value: 'Success' },
  { name: '🔴 Đỏ (Danger)', value: 'Danger' }
];

const TEXT_CHANNELS = [
  ChannelType.GuildText,
  ChannelType.GuildAnnouncement,
  ChannelType.PublicThread,
  ChannelType.PrivateThread
];

function canPost(channel, me) {
  if (!channel || !me) return false;
  if (me.permissions?.has(PermissionFlagsBits.Administrator)) return true;
  const permissions = channel.permissionsFor?.(me);
  return Boolean(permissions?.has([
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.EmbedLinks
  ]));
}

module.exports = {
  group: 'Cộng đồng (Quản trị)',
  cooldown: 5,
  data: new SlashCommandBuilder()
    .setName('setup')
    .setDescription('Cấu hình các kênh cộng đồng (Confession, Tinder, Ma Sói)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((subcommand) => subcommand
      .setName('social')
      .setDescription('Cấu hình riêng hoặc đồng thời Confession & Tinder (tự đăng bảng tương tác)')
      .addChannelOption((option) => option.setName('confession-channel').setDescription('Kênh đăng Confession (tuỳ chọn)').addChannelTypes(...TEXT_CHANNELS))
      .addChannelOption((option) => option.setName('tinder-channel').setDescription('Kênh Tinder 18+ & ghép đôi (tuỳ chọn)').addChannelTypes(...TEXT_CHANNELS))
      .addChannelOption((option) => option.setName('kenh-duyet-confession').setDescription('Kênh Admin duyệt Confession trước khi đăng (tuỳ chọn)').addChannelTypes(...TEXT_CHANNELS))
      .addBooleanOption((option) => option.setName('che-do-duyet').setDescription('Bật chế độ Admin duyệt Confession trước khi đăng? (tuỳ chọn)'))
      .addChannelOption((option) => option.setName('feedback-channel').setDescription('Kênh nhận feedback cộng đồng (tuỳ chọn)').addChannelTypes(...TEXT_CHANNELS))
      .addBooleanOption((option) => option.setName('dang-panel').setDescription('Tự động đăng bảng Confession / Tinder vào kênh vừa cấu hình? (mặc định: Có)')))
    .addSubcommand((subcommand) => subcommand
      .setName('werewolf')
      .setDescription('Đăng bảng tạo game Ma Sói 2.0')
      .addChannelOption((option) => option.setName('kenh').setDescription('Kênh bảng Ma Sói').setRequired(true).addChannelTypes(ChannelType.GuildText)))
    .addSubcommand((subcommand) => subcommand
      .setName('jail')
      .setDescription('Thiết lập hệ thống Nhà Tù GZW Jail (kênh nhà tù & vai trò Tù Nhân)')
      .addChannelOption((option) => option.setName('kenh').setDescription('Kênh Nhà Tù (bỏ trống sẽ tự tạo)').addChannelTypes(ChannelType.GuildText))
      .addRoleOption((option) => option.setName('role').setDescription('Vai trò Tù Nhân (bỏ trống sẽ tự tạo)')))
    .addSubcommand((subcommand) => subcommand
      .setName('video-dl')
      .setDescription('Bật/tắt tự động xuất file video khi gửi link TikTok, YouTube, Reels, X')
      .addBooleanOption((o) => o.setName('bat').setDescription('Bật (True) hoặc Tắt (False) tự động tải video toàn server'))
      .addChannelOption((o) => o.setName('chan-kenh').setDescription('Bật/tắt chặn tự tải video tại một kênh cụ thể').addChannelTypes(...TEXT_CHANNELS)))
    .addSubcommand((subcommand) => subcommand
      .setName('rules')
      .setDescription('Đăng khung Nội Quy GZW Community thiết kế mới (đẹp trên cả PC & Mobile + nút xác nhận)')
      .addChannelOption((o) => o.setName('kenh').setDescription('Kênh đăng Nội Quy (bỏ trống = kênh hiện tại)').addChannelTypes(...TEXT_CHANNELS))
      .addRoleOption((o) => o.setName('role-xac-nhan').setDescription('Role tự cấp khi thành viên bấm "✅ Đã đọc & Đồng ý Nội Quy" (tuỳ chọn)'))
      .addStringOption((o) => o.setName('tieu-de').setDescription('Tiêu đề tuỳ chỉnh (mặc định: 📜・NỘI QUY GZW COMMUNITY)').setMaxLength(100))
      .addStringOption((o) => o.setName('mau').setDescription('Mã màu hex viền Embed (vd: #8b5cf6, #f59e0b)').setMaxLength(7))
      .addStringOption((o) => o.setName('anh-banner').setDescription('Link ảnh banner đính kèm phía dưới (https://...)')))

    // ===== GZW AUTORESPONDERS (/setup autoresponder ...) =====
    .addSubcommandGroup((g) => g
      .setName('autoresponder')
      .setDescription('Quản lý Autoresponder tự động trả lời (lưu bền vững ngoài src/)')
      .addSubcommand((s) => s.setName('add').setDescription('Thêm Autoresponder mới')
        .addStringOption((o) => o.setName('trigger').setDescription('Từ khoá kích hoạt').setRequired(true).setMaxLength(120))
        .addStringOption((o) => o.setName('reply').setDescription('Nội dung trả lời (hỗ trợ {user}, {username}, {server}, {membercount})').setMaxLength(1500))
        .addStringOption((o) => o.setName('match').setDescription('Kiểu khớp từ khoá (mặc định: exact)').addChoices(...MATCH_CHOICES))
        .addStringOption((o) => o.setName('embed').setDescription('Tên Custom Embed đính kèm (tạo bằng /setup embed create)').setMaxLength(50))
        .addStringOption((o) => o.setName('button').setDescription('Tên Button Responder đính kèm (tạo bằng /setup button add)').setMaxLength(50)))
      .addSubcommand((s) => s.setName('edit-reply').setDescription('Chỉnh nội dung trả lời / embed / button của Autoresponder')
        .addStringOption((o) => o.setName('trigger').setDescription('Từ khoá cần sửa').setRequired(true).setMaxLength(120))
        .addStringOption((o) => o.setName('reply').setDescription('Nội dung trả lời mới').setMaxLength(1500))
        .addStringOption((o) => o.setName('embed').setDescription('Tên Embed mới (nhập "off" để gỡ)').setMaxLength(50))
        .addStringOption((o) => o.setName('button').setDescription('Tên Button mới (nhập "off" để gỡ)').setMaxLength(50)))
      .addSubcommand((s) => s.setName('edit-match').setDescription('Đổi kiểu khớp từ khoá của Autoresponder')
        .addStringOption((o) => o.setName('trigger').setDescription('Từ khoá cần sửa').setRequired(true).setMaxLength(120))
        .addStringOption((o) => o.setName('match').setDescription('Kiểu khớp mới').setRequired(true).addChoices(...MATCH_CHOICES)))
      .addSubcommand((s) => s.setName('remove').setDescription('Xoá một Autoresponder')
        .addStringOption((o) => o.setName('trigger').setDescription('Từ khoá cần xoá').setRequired(true).setMaxLength(120)))
      .addSubcommand((s) => s.setName('list').setDescription('Xem danh sách toàn bộ Autoresponder của server'))
      .addSubcommand((s) => s.setName('show').setDescription('Xem trước một Autoresponder')
        .addStringOption((o) => o.setName('trigger').setDescription('Từ khoá muốn xem').setRequired(true).setMaxLength(120)))
      .addSubcommand((s) => s.setName('showraw').setDescription('Xem mã thô (raw) của một Autoresponder')
        .addStringOption((o) => o.setName('trigger').setDescription('Từ khoá muốn xem raw').setRequired(true).setMaxLength(120))))

    // ===== GZW CUSTOM EMBED BUILDER (/setup embed ...) =====
    .addSubcommandGroup((g) => g
      .setName('embed')
      .setDescription('Tạo & quản lý Custom Embed dùng cho Autoresponder / Button / Gửi kênh')
      .addSubcommand((s) => s.setName('create').setDescription('Tạo hoặc cập nhật Custom Embed')
        .addStringOption((o) => o.setName('name').setDescription('Tên định danh Embed (không dấu cách càng tốt)').setRequired(true).setMaxLength(50))
        .addStringOption((o) => o.setName('title').setDescription('Tiêu đề Embed').setMaxLength(200))
        .addStringOption((o) => o.setName('description').setDescription('Nội dung Embed (hỗ trợ \\n để xuống dòng & {user}, {server})').setMaxLength(2000))
        .addStringOption((o) => o.setName('color').setDescription('Mã màu hex (vd: #7c3aed)').setMaxLength(7))
        .addStringOption((o) => o.setName('author').setDescription('Dòng Author phía trên').setMaxLength(150))
        .addStringOption((o) => o.setName('footer').setDescription('Dòng Footer phía dưới').setMaxLength(150))
        .addStringOption((o) => o.setName('image').setDescription('Link ảnh lớn (https://...)'))
        .addStringOption((o) => o.setName('thumbnail').setDescription('Link ảnh nhỏ góc phải (https://...)'))
        .addBooleanOption((o) => o.setName('timestamp').setDescription('Hiển thị thời gian? (mặc định: Có)')))
      .addSubcommand((s) => s.setName('delete').setDescription('Xoá một Custom Embed')
        .addStringOption((o) => o.setName('name').setDescription('Tên Embed cần xoá').setRequired(true).setMaxLength(50)))
      .addSubcommand((s) => s.setName('list').setDescription('Xem danh sách toàn bộ Custom Embed của server'))
      .addSubcommand((s) => s.setName('show').setDescription('Xem trước một Custom Embed')
        .addStringOption((o) => o.setName('name').setDescription('Tên Embed').setRequired(true).setMaxLength(50)))
      .addSubcommand((s) => s.setName('send').setDescription('Gửi một Custom Embed vào kênh chỉ định')
        .addStringOption((o) => o.setName('name').setDescription('Tên Embed').setRequired(true).setMaxLength(50))
        .addChannelOption((o) => o.setName('kenh').setDescription('Kênh muốn gửi (bỏ trống = kênh hiện tại)').addChannelTypes(...TEXT_CHANNELS))
        .addStringOption((o) => o.setName('button').setDescription('Đính kèm Button Responder (tuỳ chọn)').setMaxLength(50))))

    // ===== GZW BUTTON RESPONDER (/setup button ...) =====
    .addSubcommandGroup((g) => g
      .setName('button')
      .setDescription('Tạo & quản lý Button Responder bấm ra tin nhắn / Embed')
      .addSubcommand((s) => s.setName('add').setDescription('Tạo hoặc sửa một Button Responder')
        .addStringOption((o) => o.setName('name').setDescription('Tên định danh nút').setRequired(true).setMaxLength(50))
        .addStringOption((o) => o.setName('label').setDescription('Chữ hiển thị trên nút').setRequired(true).setMaxLength(80))
        .addStringOption((o) => o.setName('reply').setDescription('Tin nhắn trả lời khi bấm nút').setMaxLength(1500))
        .addStringOption((o) => o.setName('embed').setDescription('Tên Custom Embed trả lời khi bấm nút (tuỳ chọn)').setMaxLength(50))
        .addStringOption((o) => o.setName('color').setDescription('Màu nút').addChoices(...BTN_STYLE_CHOICES))
        .addStringOption((o) => o.setName('emoji').setDescription('Emoji trên nút (tuỳ chọn)').setMaxLength(32))
        .addBooleanOption((o) => o.setName('invoker-only').setDescription('Chỉ người kích hoạt tin gốc mới bấm được?'))
        .addRoleOption((o) => o.setName('required-role').setDescription('Giới hạn chỉ role này mới bấm được (tuỳ chọn)')))
      .addSubcommand((s) => s.setName('remove').setDescription('Xoá một Button Responder')
        .addStringOption((o) => o.setName('name').setDescription('Tên nút cần xoá').setRequired(true).setMaxLength(50)))
      .addSubcommand((s) => s.setName('list').setDescription('Xem danh sách toàn bộ Button Responder của server'))
      .addSubcommand((s) => s.setName('send').setDescription('Gửi nút bấm độc lập vào kênh')
        .addStringOption((o) => o.setName('name').setDescription('Tên Button Responder').setRequired(true).setMaxLength(50))
        .addStringOption((o) => o.setName('message').setDescription('Nội dung tin nhắn đi kèm nút').setMaxLength(1000))
        .addChannelOption((o) => o.setName('kenh').setDescription('Kênh muốn gửi (bỏ trống = kênh hiện tại)').addChannelTypes(...TEXT_CHANNELS))))

    // ===== SERVER TAGS (/setup tag ...) — lưu bền vững ngoài src/ =====
    .addSubcommandGroup((g) => g
      .setName('tag')
      .setDescription('Tạo & gửi nhanh các mẫu tin nhắn (Tags) tái sử dụng trong server')
      .addSubcommand((s) => s.setName('add').setDescription('(Quản trị) Tạo hoặc cập nhật một Tag')
        .addStringOption((o) => o.setName('ten').setDescription('Tên Tag (không dấu cách, vd: rule, donate)').setRequired(true).setMaxLength(40))
        .addStringOption((o) => o.setName('noi-dung').setDescription('Nội dung Tag (hỗ trợ {user}, {server}, {membercount}, \\n)').setMaxLength(1800))
        .addStringOption((o) => o.setName('embed').setDescription('Tên Custom Embed đính kèm (tuỳ chọn)').setMaxLength(50)))
      .addSubcommand((s) => s.setName('send').setDescription('Gửi một Tag vào kênh hiện tại')
        .addStringOption((o) => o.setName('ten').setDescription('Tên Tag cần gửi').setRequired(true).setMaxLength(40))
        .addUserOption((o) => o.setName('target').setDescription('Nhắc tới thành viên (tuỳ chọn)')))
      .addSubcommand((s) => s.setName('view').setDescription('Xem thông tin chi tiết & số lần dùng của một Tag')
        .addStringOption((o) => o.setName('ten').setDescription('Tên Tag').setRequired(true).setMaxLength(40)))
      .addSubcommand((s) => s.setName('list').setDescription('Xem danh sách toàn bộ Tags của server'))
      .addSubcommand((s) => s.setName('remove').setDescription('(Quản trị) Xoá một Tag')
        .addStringOption((o) => o.setName('ten').setDescription('Tên Tag cần xoá').setRequired(true).setMaxLength(40))))

    // ===== GZW DYNAMIC AUTOROLE (/setup autorole ...) =====
    .addSubcommandGroup((g) => g
      .setName('autorole')
      .setDescription('Quản lý danh sách Role tự động cấp khi có thành viên / bot mới vào server')
      .addSubcommand((s) => s.setName('add').setDescription('Thêm một Role vào danh sách tự động cấp khi tham gia')
        .addRoleOption((o) => o.setName('role').setDescription('Vai trò cần cấp tự động').setRequired(true))
        .addStringOption((o) => o.setName('doi-tuong').setDescription('Áp dụng cho ai?').addChoices(
          { name: '👤 Chỉ thành viên (mặc định)', value: 'member' },
          { name: '🤖 Chỉ Bot', value: 'bot' },
          { name: '🌐 Tất cả (Thành viên + Bot)', value: 'all' }
        ))
        .addIntegerOption((o) => o.setName('delay').setDescription('Độ trễ trước khi cấp Role (giây, 0 = ngay lập tức)').setMinValue(0).setMaxValue(3600)))
      .addSubcommand((s) => s.setName('remove').setDescription('Gỡ một Role khỏi danh sách AutoRole')
        .addRoleOption((o) => o.setName('role').setDescription('Vai trò cần gỡ').setRequired(true)))
      .addSubcommand((s) => s.setName('list').setDescription('Xem toàn bộ danh sách AutoRole đang hoạt động'))),

  async execute(interaction) {
    const group = interaction.options.getSubcommandGroup(false);
    const subcommand = interaction.options.getSubcommand();
    const guildId = interaction.guildId;

    // ==================== /setup rules ====================
    if (!group && subcommand === 'rules') {
      const targetChannel = interaction.options.getChannel('kenh') || interaction.channel;
      const verifyRole = interaction.options.getRole('role-xac-nhan');
      const title = interaction.options.getString('tieu-de') || '📜・NỘI QUY GZW COMMUNITY';
      const color = interaction.options.getString('mau') || null;
      const bannerUrl = interaction.options.getString('anh-banner') || null;

      if (!canPost(targetChannel, interaction.guild.members.me)) {
        return interaction.reply({
          content: `❌ Bot thiếu quyền **Xem kênh / Gửi tin nhắn / Nhúng liên kết** tại ${targetChannel}.`,
          flags: MessageFlags.Ephemeral
        });
      }

      if (verifyRole) {
        const me = interaction.guild.members.me;
        if (verifyRole.managed || verifyRole.id === interaction.guild.id || verifyRole.position >= me.roles.highest.position
          || verifyRole.permissions.has(PermissionFlagsBits.Administrator) || verifyRole.permissions.has(PermissionFlagsBits.ManageGuild)) {
          return interaction.reply({
            content: `❌ Không thể dùng role **${verifyRole.name}** làm role xác nhận nội quy (role hệ thống, quản trị hoặc cao hơn bot).`,
            flags: MessageFlags.Ephemeral
          });
        }
      }

      const payload = rulesPanel.buildRulesPanelPayload(interaction.client, interaction.guild, {
        title,
        color,
        bannerUrl,
        verifyRoleId: verifyRole?.id || null
      });
      await targetChannel.send(payload);
      return interaction.reply({
        content: `✅ Đã đăng khung **Nội Quy GZW Community** thiết kế mới tại ${targetChannel}!${verifyRole ? ` (Kèm tự cấp role <@&${verifyRole.id}> khi xác nhận)` : ''}`,
        allowedMentions: { parse: [] },
        flags: MessageFlags.Ephemeral
      });
    }

    // ==================== /setup video-dl ====================
    if (!group && subcommand === 'video-dl') {
      const toggle = interaction.options.getBoolean('bat');
      const blockCh = interaction.options.getChannel('chan-kenh');
      const cur = videoDl.getSettings(guildId);
      let disabledChannels = [...cur.disabledChannels];
      let note = '';

      if (blockCh) {
        if (disabledChannels.includes(blockCh.id)) {
          disabledChannels = disabledChannels.filter((id) => id !== blockCh.id);
          note = `✅ Đã **bật lại** tự xuất video tại <#${blockCh.id}>.`;
        } else {
          disabledChannels.push(blockCh.id);
          note = `🚫 Đã **tắt** tự xuất video tại <#${blockCh.id}>.`;
        }
      }

      const saved = (toggle !== null || blockCh)
        ? videoDl.saveSettings(guildId, { enabled: toggle !== null ? toggle : cur.enabled, disabledChannels })
        : cur;

      return interaction.reply({
        embeds: [gzwEmbed(interaction.client, {
          color: saved.enabled ? GZW_COLORS.success : GZW_COLORS.warning,
          section: 'GZW Video Auto-Export',
          title: '🎬 Cấu Hình Tự Động Xuất Video Từ Link',
          description: note || 'Khi thành viên gửi link **TikTok, YouTube Shorts/Video, Instagram Reels, Facebook Reels, X/Twitter, Douyin**, bot sẽ tự động xuất file `.mp4` ngay dưới tin nhắn.',
          fields: [
            { name: 'Trạng thái toàn server', value: saved.enabled ? '🟢 Đang BẬT' : '🔴 Đang TẮT', inline: true },
            { name: 'Kênh đang loại trừ', value: saved.disabledChannels.length ? saved.disabledChannels.map((id) => `<#${id}>`).join(', ') : '`Không có`', inline: true }
          ],
          footer: 'Mẹo: Bọc link trong <link> nếu muốn gửi link mà không xuất video.'
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    // ==================== /setup tag (send / view / list cho mọi thành viên) ====================
    if (group === 'tag') {
      if (subcommand === 'list') {
        const rows = ar.listTags(guildId);
        const desc = rows.length
          ? rows.map((t, i) => `**${i + 1}.** \`${t.name}\` — \`${t.uses}\` lượt dùng${t.embedName ? ` · 🎴 \`${t.embedName}\`` : ''}`).join('\n')
          : '*Chưa có Tag nào. Quản trị viên dùng `/setup tag add` để tạo.*';
        return interaction.reply({
          embeds: [gzwEmbed(interaction.client, {
            color: GZW_COLORS.primary,
            section: 'GZW Tags • Danh Sách',
            title: `🏷️ Server Tags (${rows.length})`,
            description: desc
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      if (subcommand === 'view') {
        const name = interaction.options.getString('ten', true);
        const tag = ar.getTag(guildId, name);
        if (!tag) return interaction.reply({ content: `❌ Không tìm thấy Tag \`${name}\`.`, flags: MessageFlags.Ephemeral });
        return interaction.reply({
          embeds: [gzwEmbed(interaction.client, {
            color: GZW_COLORS.info,
            section: 'GZW Tags • Chi Tiết',
            title: `🏷️ Tag: \`${tag.name}\``,
            fields: [
              { name: '📊 Lượt sử dụng', value: `\`${tag.uses}\``, inline: true },
              { name: '👤 Người tạo', value: `<@${tag.createdBy}>`, inline: true },
              { name: '🎴 Embed kèm', value: tag.embedName ? `\`${tag.embedName}\`` : '`Không`', inline: true },
              { name: '📝 Nội dung gốc', value: tag.content ? `\`\`\`\n${tag.content.slice(0, 950)}\n\`\`\`` : '*Chỉ hiển thị Embed*', inline: false }
            ]
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      if (subcommand === 'send') {
        const name = interaction.options.getString('ten', true);
        const target = interaction.options.getUser('target') || interaction.user;
        const tag = ar.getTag(guildId, name);
        if (!tag) return interaction.reply({ content: `❌ Không tìm thấy Tag \`${name}\`.`, flags: MessageFlags.Ephemeral });
        ar.incrementTagUses(guildId, tag.name);
        const ctx = {
          user: `<@${target.id}>`,
          username: target.username,
          displayname: target.globalName || target.username,
          server: interaction.guild.name,
          membercount: String(interaction.guild.memberCount || 0),
          channel: `<#${interaction.channelId}>`
        };
        const payload = { allowedMentions: { users: [target.id] } };
        if (tag.content) payload.content = ar.applyVars(tag.content, ctx).slice(0, 2000);
        if (tag.embedName) {
          const emb = ar.renderCustomEmbed(ar.getEmbed(guildId, tag.embedName), ctx);
          if (emb) payload.embeds = [emb];
        }
        return interaction.reply(payload);
      }

      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        return interaction.reply({ content: '❌ Chỉ Quản trị viên (Manage Server) mới được thêm hoặc xoá Tag.', flags: MessageFlags.Ephemeral });
      }

      if (subcommand === 'add') {
        const name = interaction.options.getString('ten', true);
        const content = (interaction.options.getString('noi-dung') || '').replace(/\\n/g, '\n');
        const embedName = interaction.options.getString('embed') || null;
        if (embedName && !ar.getEmbed(guildId, embedName)) {
          return interaction.reply({ content: `❌ Không tìm thấy Custom Embed \`${embedName}\`.`, flags: MessageFlags.Ephemeral });
        }
        const res = ar.upsertTag(guildId, { name, content, embedName, createdBy: interaction.user.id });
        if (!res.ok) return interaction.reply({ content: '❌ Tên Tag hoặc nội dung không hợp lệ.', flags: MessageFlags.Ephemeral });
        return interaction.reply({
          embeds: [gzwEmbed(interaction.client, {
            color: GZW_COLORS.success,
            section: 'GZW Tags • Đã Lưu Bền Vững',
            description: `✅ Đã lưu Tag \`${res.tag.name}\`! Dùng \`/setup tag send ten:${res.tag.name}\` để gửi bất kỳ lúc nào.\n💾 *Đã đồng bộ ra \`data/autoresponders-backup.json\` (ngoài \`src/\`).*`
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      if (subcommand === 'remove') {
        const name = interaction.options.getString('ten', true);
        const ok = ar.deleteTag(guildId, name);
        return interaction.reply({
          content: ok ? `🗑️ Đã xoá Tag \`${name}\`.` : `❌ Không tìm thấy Tag \`${name}\`.`,
          flags: MessageFlags.Ephemeral
        });
      }
    }

    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return interaction.reply({ content: '❌ Bạn cần quyền **Quản lý máy chủ** để dùng lệnh setup.', flags: MessageFlags.Ephemeral });
    }

    // ==================== /setup autorole ====================
    if (group === 'autorole') {
      if (subcommand === 'add') {
        const role = interaction.options.getRole('role', true);
        if (role.managed || role.id === guildId) {
          return interaction.reply({ content: '❌ Không thể đặt Role hệ thống/bot làm AutoRole.', flags: MessageFlags.Ephemeral });
        }
        const targetType = interaction.options.getString('doi-tuong') || 'member';
        const delaySeconds = interaction.options.getInteger('delay') ?? 0;
        ak.addAutoRole(guildId, role.id, { targetType, delaySeconds, createdBy: interaction.user.id });
        return interaction.reply({
          embeds: [gzwEmbed(interaction.client, {
            color: GZW_COLORS.success,
            section: 'GZW AutoRole • Đã Thêm',
            description: `✅ Đã thêm <@&${role.id}> vào danh sách AutoRole!\n> 🎯 Đối tượng: \`${targetType}\` · ⏱️ Độ trễ: \`${delaySeconds}s\``
          })],
          flags: MessageFlags.Ephemeral
        });
      }
      if (subcommand === 'remove') {
        const role = interaction.options.getRole('role', true);
        const ok = ak.removeAutoRole(guildId, role.id);
        return interaction.reply({
          content: ok ? `🗑️ Đã gỡ <@&${role.id}> khỏi danh sách AutoRole.` : `ℹ️ <@&${role.id}> không nằm trong danh sách AutoRole tuỳ chỉnh.`,
          flags: MessageFlags.Ephemeral
        });
      }
      const rows = ak.listAutoRoles(guildId);
      const joinGuard = require('../../services/joinGuard');
      const fixedLines = joinGuard.AUTO_JOIN_ROLE_IDS.map((id) => `• <@&${id}> *(Mặc định GZW)*`);
      const customLines = rows.map((r) => `• <@&${r.roleId}> — đối tượng \`${r.targetType}\`${r.delaySeconds ? ` · trễ \`${r.delaySeconds}s\`` : ''}`);
      return interaction.reply({
        embeds: [gzwEmbed(interaction.client, {
          color: GZW_COLORS.primary,
          section: 'GZW AutoRole • Danh Sách',
          title: `🏷️ AutoRole Đang Hoạt Động (${fixedLines.length + customLines.length})`,
          description: [...fixedLines, ...customLines].join('\n')
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    // ==================== /setup autoresponder ====================
    if (group === 'autoresponder') {
      if (subcommand === 'add') {
        const trigger = interaction.options.getString('trigger', true);
        const replyText = (interaction.options.getString('reply') || '').replace(/\\n/g, '\n');
        const matchMode = interaction.options.getString('match') || 'exact';
        const embedName = interaction.options.getString('embed') || null;
        const btnName = interaction.options.getString('button') || null;
        if (!replyText && !embedName) {
          return interaction.reply({ content: '⚠️ Vui lòng nhập `reply` hoặc chọn `embed` cho Autoresponder.', flags: MessageFlags.Ephemeral });
        }
        if (embedName && !ar.getEmbed(guildId, embedName)) {
          return interaction.reply({ content: `❌ Không tìm thấy Custom Embed \`${embedName}\`. Tạo trước bằng \`/setup embed create\`.`, flags: MessageFlags.Ephemeral });
        }
        let buttonId = null;
        if (btnName) {
          const btn = ar.getButtonByName(guildId, btnName);
          if (!btn) return interaction.reply({ content: `❌ Không tìm thấy Button \`${btnName}\`.`, flags: MessageFlags.Ephemeral });
          buttonId = btn.id;
        }
        const res = ar.addAutoresponder(guildId, { trigger, replyText, matchMode, embedName, buttonId, createdBy: interaction.user.id });
        return interaction.reply({
          embeds: [gzwEmbed(interaction.client, {
            color: GZW_COLORS.success,
            section: 'GZW Autoresponder • Đã Lưu An Toàn',
            description: `✅ Đã thêm Autoresponder cho \`${res.item.triggerText}\` (khớp: \`${res.item.matchMode}\`).\n💾 *Đã tự động sao lưu ra \`data/autoresponders-backup.json\` (ngoài \`src/\`) + Backup Discord!*`
          })],
          flags: MessageFlags.Ephemeral
        });
      }
      if (subcommand === 'edit-reply') {
        const trigger = interaction.options.getString('trigger', true);
        const replyOpt = interaction.options.getString('reply');
        const embedOpt = interaction.options.getString('embed');
        const btnOpt = interaction.options.getString('button');
        const patch = {};
        if (replyOpt !== null) patch.replyText = replyOpt.replace(/\\n/g, '\n');
        if (embedOpt !== null) patch.embedName = embedOpt.toLowerCase() === 'off' ? null : embedOpt;
        if (btnOpt !== null) {
          if (btnOpt.toLowerCase() === 'off') patch.buttonId = null;
          else {
            const btn = ar.getButtonByName(guildId, btnOpt);
            if (!btn) return interaction.reply({ content: `❌ Không tìm thấy Button \`${btnOpt}\`.`, flags: MessageFlags.Ephemeral });
            patch.buttonId = btn.id;
          }
        }
        const updated = ar.editAutoresponderReply(guildId, trigger, patch);
        return interaction.reply({
          content: updated ? `✅ Đã cập nhật phản hồi cho Autoresponder \`${updated.triggerText}\`.` : `❌ Không tìm thấy Autoresponder \`${trigger}\`.`,
          flags: MessageFlags.Ephemeral
        });
      }
      if (subcommand === 'edit-match') {
        const trigger = interaction.options.getString('trigger', true);
        const mode = interaction.options.getString('match', true);
        const updated = ar.editAutoresponderMatch(guildId, trigger, mode);
        return interaction.reply({
          content: updated ? `✅ Đã đổi kiểu khớp của \`${updated.triggerText}\` sang \`${updated.matchMode}\`.` : `❌ Không tìm thấy Autoresponder \`${trigger}\`.`,
          flags: MessageFlags.Ephemeral
        });
      }
      if (subcommand === 'remove') {
        const trigger = interaction.options.getString('trigger', true);
        const ok = ar.removeAutoresponder(guildId, trigger);
        return interaction.reply({
          content: ok ? `🗑️ Đã xoá Autoresponder \`${trigger}\`.` : `❌ Không tìm thấy Autoresponder \`${trigger}\`.`,
          flags: MessageFlags.Ephemeral
        });
      }
      if (subcommand === 'list') {
        const rows = ar.listAutoresponders(guildId);
        const lines = rows.length
          ? rows.slice(0, 30).map((r, i) => `${i + 1}. \`${r.triggerText}\` (\`${r.matchMode}\`)${r.embedName ? ` · Embed:\`${r.embedName}\`` : ''}${r.buttonId ? ' · 🔘' : ''}`)
          : ['*Chưa có Autoresponder nào. Dùng `/setup autoresponder add` để tạo.*'];
        return interaction.reply({
          embeds: [gzwEmbed(interaction.client, {
            color: GZW_COLORS.primary,
            section: 'GZW Autoresponder • Danh Sách',
            title: `🤖 Autoresponders (${rows.length})`,
            description: lines.join('\n'),
            footer: 'Lưu bền vững trong data/bot.sqlite + data/autoresponders-backup.json (an toàn khi xoá/update src/)'
          })],
          flags: MessageFlags.Ephemeral
        });
      }
      if (subcommand === 'show' || subcommand === 'showraw') {
        const trigger = interaction.options.getString('trigger', true);
        const item = ar.getAutoresponder(guildId, trigger);
        if (!item) return interaction.reply({ content: `❌ Không tìm thấy Autoresponder \`${trigger}\`.`, flags: MessageFlags.Ephemeral });
        if (subcommand === 'showraw') {
          return interaction.reply({
            content: `**Trigger:** \`${item.triggerText}\` | **Match:** \`${item.matchMode}\` | **Embed:** \`${item.embedName || 'không'}\`\n\`\`\`\n${item.replyText || '(trống)'}\n\`\`\``,
            flags: MessageFlags.Ephemeral
          });
        }
        const ctx = { user: interaction.user, member: interaction.member, guild: interaction.guild, channel: interaction.channel };
        const payload = { flags: MessageFlags.Ephemeral };
        if (item.replyText) payload.content = ar.applyVars(item.replyText, ctx);
        if (item.embedName) {
          const emb = ar.renderCustomEmbed(ar.getEmbed(guildId, item.embedName), ctx);
          if (emb) payload.embeds = [emb];
        }
        if (item.buttonId) {
          const row = ar.buildButtonComponent(ar.getButtonById(item.buttonId), interaction.user.id);
          if (row) payload.components = [row];
        }
        return interaction.reply(payload);
      }
    }

    // ==================== /setup embed ====================
    if (group === 'embed') {
      if (subcommand === 'create') {
        const desc = interaction.options.getString('description');
        const saved = ar.upsertEmbed(guildId, {
          name: interaction.options.getString('name', true),
          title: interaction.options.getString('title') ?? undefined,
          description: desc !== null ? desc.replace(/\\n/g, '\n') : undefined,
          color: interaction.options.getString('color') ?? undefined,
          authorText: interaction.options.getString('author') ?? undefined,
          footerText: interaction.options.getString('footer') ?? undefined,
          imageUrl: interaction.options.getString('image') ?? undefined,
          thumbnailUrl: interaction.options.getString('thumbnail') ?? undefined,
          showTimestamp: interaction.options.getBoolean('timestamp') ?? undefined,
          createdBy: interaction.user.id
        });
        const preview = ar.renderCustomEmbed(saved, { user: interaction.user, member: interaction.member, guild: interaction.guild, channel: interaction.channel });
        return interaction.reply({
          content: `✅ Đã lưu Custom Embed \`${saved.name}\`! Xem trước bên dưới:`,
          embeds: [preview],
          flags: MessageFlags.Ephemeral
        });
      }
      if (subcommand === 'delete') {
        const name = interaction.options.getString('name', true);
        const ok = ar.deleteEmbed(guildId, name);
        return interaction.reply({ content: ok ? `🗑️ Đã xoá Custom Embed \`${name}\`.` : `❌ Không tìm thấy Embed \`${name}\`.`, flags: MessageFlags.Ephemeral });
      }
      if (subcommand === 'list') {
        const rows = ar.listEmbeds(guildId);
        const lines = rows.length ? rows.map((r, i) => `${i + 1}. \`${r.name}\` — ${r.title || '(không tiêu đề)'} (\`${r.color}\`)`) : ['*Chưa có Custom Embed nào.*'];
        return interaction.reply({
          embeds: [gzwEmbed(interaction.client, { color: GZW_COLORS.primary, section: 'GZW Embed Builder', title: `🎨 Custom Embeds (${rows.length})`, description: lines.join('\n') })],
          flags: MessageFlags.Ephemeral
        });
      }
      if (subcommand === 'show' || subcommand === 'send') {
        const name = interaction.options.getString('name', true);
        const rec = ar.getEmbed(guildId, name);
        if (!rec) return interaction.reply({ content: `❌ Không tìm thấy Custom Embed \`${name}\`.`, flags: MessageFlags.Ephemeral });
        const ctx = { user: interaction.user, member: interaction.member, guild: interaction.guild, channel: interaction.channel };
        const emb = ar.renderCustomEmbed(rec, ctx);
        if (subcommand === 'show') return interaction.reply({ embeds: [emb], flags: MessageFlags.Ephemeral });

        const targetCh = interaction.options.getChannel('kenh') || interaction.channel;
        const btnName = interaction.options.getString('button');
        const components = [];
        if (btnName) {
          const btnRec = ar.getButtonByName(guildId, btnName);
          if (btnRec) components.push(ar.buildButtonComponent(btnRec));
        }
        await targetCh.send({ embeds: [emb], components });
        return interaction.reply({ content: `✅ Đã gửi Embed \`${rec.name}\` vào <#${targetCh.id}>!`, flags: MessageFlags.Ephemeral });
      }
    }

    // ==================== /setup button ====================
    if (group === 'button') {
      if (subcommand === 'add') {
        const replyOpt = interaction.options.getString('reply');
        const embedName = interaction.options.getString('embed') || null;
        if (embedName && !ar.getEmbed(guildId, embedName)) {
          return interaction.reply({ content: `❌ Không tìm thấy Embed \`${embedName}\`.`, flags: MessageFlags.Ephemeral });
        }
        const reqRole = interaction.options.getRole('required-role');
        const saved = ar.upsertButton(guildId, {
          name: interaction.options.getString('name', true),
          label: interaction.options.getString('label', true),
          replyText: replyOpt !== null ? replyOpt.replace(/\\n/g, '\n') : '',
          embedName,
          style: interaction.options.getString('color') || 'Primary',
          emoji: interaction.options.getString('emoji') || null,
          invokerOnly: interaction.options.getBoolean('invoker-only') ?? false,
          requiredRoleId: reqRole?.id || null,
          createdBy: interaction.user.id
        });
        return interaction.reply({
          content: `✅ Đã lưu Button Responder \`${saved.name}\`! Bấm thử bên dưới:`,
          components: [ar.buildButtonComponent(saved, interaction.user.id)],
          flags: MessageFlags.Ephemeral
        });
      }
      if (subcommand === 'remove') {
        const name = interaction.options.getString('name', true);
        const ok = ar.deleteButton(guildId, name);
        return interaction.reply({ content: ok ? `🗑️ Đã xoá Button Responder \`${name}\`.` : `❌ Không tìm thấy nút \`${name}\`.`, flags: MessageFlags.Ephemeral });
      }
      if (subcommand === 'list') {
        const rows = ar.listButtons(guildId);
        const lines = rows.length
          ? rows.map((r, i) => `${i + 1}. \`${r.name}\` — **${r.label}** (\`${r.style}\`)${r.invokerOnly ? ' · 🔒InvokerOnly' : ''}`)
          : ['*Chưa có Button Responder nào.*'];
        return interaction.reply({
          embeds: [gzwEmbed(interaction.client, { color: GZW_COLORS.primary, section: 'GZW Button Responders', title: `🔘 Button Responders (${rows.length})`, description: lines.join('\n') })],
          flags: MessageFlags.Ephemeral
        });
      }
      if (subcommand === 'send') {
        const name = interaction.options.getString('name', true);
        const rec = ar.getButtonByName(guildId, name);
        if (!rec) return interaction.reply({ content: `❌ Không tìm thấy nút \`${name}\`.`, flags: MessageFlags.Ephemeral });
        const targetCh = interaction.options.getChannel('kenh') || interaction.channel;
        const msgText = interaction.options.getString('message') || `🔘 Bấm nút **${rec.label}** bên dưới:`;
        await targetCh.send({ content: msgText, components: [ar.buildButtonComponent(rec)] });
        return interaction.reply({ content: `✅ Đã gửi nút \`${rec.name}\` vào <#${targetCh.id}>!`, flags: MessageFlags.Ephemeral });
      }
    }
    const me = interaction.guild.members.me || await interaction.guild.members.fetchMe().catch(() => null);
    if (!me) {
      return interaction.reply({ content: '❌ Bot chưa tải được thông tin quyền trong server. Vui lòng thử lại sau ít giây.', flags: MessageFlags.Ephemeral });
    }

    if (subcommand === 'werewolf') {
      const channel = interaction.options.getChannel('kenh', true);
      if (!canPost(channel, me)) {
        return interaction.reply({ content: `❌ Bot cần quyền **Xem kênh**, **Gửi tin nhắn** và **Nhúng liên kết** trong ${channel}.`, flags: MessageFlags.Ephemeral });
      }
      db.prepare(`INSERT INTO werewolf_settings (guildId, channelId, updatedAt) VALUES (?, ?, ?)
        ON CONFLICT (guildId) DO UPDATE SET channelId = excluded.channelId, updatedAt = excluded.updatedAt`)
        .run(interaction.guildId, channel.id, Date.now());
      await postSetupPanel(interaction.guild, channel);
      return interaction.reply({ content: `✅ Đã cấu hình bảng Ma Sói 2.0 tại ${channel}.`, flags: MessageFlags.Ephemeral });
    }

    if (subcommand === 'jail') {
      const channel = interaction.options.getChannel('kenh');
      const role = interaction.options.getRole('role');
      if (role && !role.editable) {
        return interaction.reply({ content: `❌ Bot không thể quản lý role <@&${role.id}> (role cao hơn bot).`, flags: MessageFlags.Ephemeral });
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const res = await jail.setupJail(interaction.guild, { channel, role });
      const embed = gzwEmbed(interaction.client, {
        color: GZW_COLORS.success,
        section: 'GZW Jail • Thiết Lập Hoàn Tất',
        title: '⛓️ Đã thiết lập hệ thống Nhà Tù GZW!',
        fields: [
          { name: '🔒 Kênh Nhà Tù', value: `<#${res.channel.id}>`, inline: true },
          { name: '⛓️ Vai trò Tù Nhân', value: `<@&${res.role.id}>`, inline: true },
          { name: '🛡️ Kênh đã khoá quyền xem', value: `\`${res.restrictedCount}\` kênh`, inline: true }
        ],
        footer: 'Dùng /mod jail để phạt tù, /mod unjail để ân xá, tù nhân dùng /mod laudon để giảm án!'
      });
      return interaction.editReply({ embeds: [embed] });
    }

    if (subcommand !== 'social') {
      return interaction.reply({ content: 'Subcommand không hợp lệ.', flags: MessageFlags.Ephemeral });
    }

    const confessionChannel = interaction.options.getChannel('confession-channel');
    const tinderChannel = interaction.options.getChannel('tinder-channel');
    const reviewChannel = interaction.options.getChannel('kenh-duyet-confession');
    const approvalMode = interaction.options.getBoolean('che-do-duyet');
    const feedbackChannel = interaction.options.getChannel('feedback-channel');
    const autoPostPanel = interaction.options.getBoolean('dang-panel') ?? true;

    const patch = {};
    const badChannels = [];
    if (confessionChannel) {
      if (!canPost(confessionChannel, me)) badChannels.push(`${confessionChannel}`);
      else patch.confessionChannelId = confessionChannel.id;
    }
    if (tinderChannel) {
      if (!canPost(tinderChannel, me)) badChannels.push(`${tinderChannel}`);
      else patch.tinderChannelId = tinderChannel.id;
    }
    if (reviewChannel) {
      if (!canPost(reviewChannel, me)) badChannels.push(`${reviewChannel}`);
      else {
        patch.confessionReviewChannelId = reviewChannel.id;
        if (approvalMode === null) patch.confessionApproval = true;
      }
    }
    if (approvalMode !== null) patch.confessionApproval = approvalMode;
    if (feedbackChannel) {
      if (!canPost(feedbackChannel, me)) badChannels.push(`${feedbackChannel}`);
      else patch.feedbackChannelId = feedbackChannel.id;
    }

    if (badChannels.length) {
      return interaction.reply({
        content: `❌ Bot thiếu quyền **Xem kênh / Gửi tin nhắn / Nhúng liên kết** tại: ${badChannels.join(', ')}. Hãy cấp quyền cho bot rồi chạy lại!`,
        flags: MessageFlags.Ephemeral
      });
    }

    const saved = Object.keys(patch).length
      ? social.saveSocialSettings(interaction.guildId, patch)
      : social.getSocialSettings(interaction.guildId);

    const posted = [];
    if (autoPostPanel && confessionChannel && patch.confessionChannelId) {
      const ok = await confessionChannel.send(social.buildConfessionPanelPayload()).then(() => true).catch(() => false);
      if (ok) posted.push(`🕊️ Đã đăng bảng Confession tại ${confessionChannel}`);
    }
    if (autoPostPanel && tinderChannel && patch.tinderChannelId) {
      const ok = await tinderChannel.send(social.buildTinderPanelPayload()).then(() => true).catch(() => false);
      if (ok) posted.push(`💘 Đã đăng bảng Tinder tại ${tinderChannel}`);
    }

    const embed = new EmbedBuilder()
      .setColor(0x10b981)
      .setTitle(Object.keys(patch).length ? '✅ Cấu Hình Confession & Tinder Thành Công' : '⚙️ Cấu Hình Confession & Tinder Hiện Tại')
      .addFields(
        { name: '🕊️ Kênh Confession', value: saved?.confessionChannelId ? `<#${saved.confessionChannelId}>` : '`Chưa cấu hình`', inline: true },
        { name: '💘 Kênh Tinder 18+', value: saved?.tinderChannelId ? `<#${saved.tinderChannelId}>` : '`Chưa cấu hình`', inline: true },
        { name: '🛡️ Duyệt Confession', value: saved?.confessionApproval ? `🟢 Bật (${saved.confessionReviewChannelId ? `<#${saved.confessionReviewChannelId}>` : 'chưa đặt kênh duyệt'})` : '⚪ Tắt (đăng ngay)', inline: true },
        { name: '📝 Kênh Feedback', value: saved?.feedbackChannelId ? `<#${saved.feedbackChannelId}>` : '`Mặc định`', inline: true }
      )
      .setFooter({ text: 'Mẹo: Bạn cũng có thể cấu hình riêng bằng /confession setup hoặc /tinder setup' });

    if (posted.length) {
      embed.addFields({ name: '📌 Đã tự đăng bảng', value: posted.join('\n'), inline: false });
    }

    return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  }
};
