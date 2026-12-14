'use strict';

const {
  SlashCommandBuilder, EmbedBuilder, MessageFlags, TextDisplayBuilder, ContainerBuilder,
  ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  ChannelType, PermissionFlagsBits
} = require('discord.js');
const db = require('../../database/db');
const core = require('../../config/core');
const social = require('../../services/social');
const quote = require('../../services/quote');
const snipe = require('../../services/snipe');
const globalChat = require('../../services/globalChat');
const nm = require('../../services/nekoMaySystems');
const { isSuper } = require('../../services/superAdmin');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');
const { FONTS, THEMES } = require('../../services/quoteArt');

const choices = (items) => Object.entries(items).map(([value, item]) => ({ name: item.label, value }));

module.exports = {
  group: 'Cộng đồng',
  cooldown: 5,
  data: new SlashCommandBuilder()
    .setName('social')
    .setDescription('Quote ảnh GZW, hồ sơ tự nguyện, confession và feedback trong server')
    .setDMPermission(false)
    .addSubcommand((subcommand) => subcommand.setName('profile').setDescription('Tạo/cập nhật hồ sơ; chỉ dành cho người từ 18 tuổi')
      .addIntegerOption((option) => option.setName('tuoi').setDescription('Xác nhận tuổi của bạn').setRequired(true).setMinValue(18).setMaxValue(99))
      .addStringOption((option) => option.setName('gioi-thieu').setDescription('Giới thiệu ngắn').setRequired(true).setMinLength(10).setMaxLength(300))
      .addStringOption((option) => option.setName('tim-kiem').setDescription('Bạn đang tìm kiếm điều gì?').setRequired(true).addChoices(...social.INTENTS)))
    .addSubcommand((subcommand) => subcommand.setName('discover').setDescription('Khám phá hồ sơ trong kênh đã cấu hình'))
    .addSubcommand((subcommand) => subcommand.setName('random').setDescription('Vào hàng chờ ghép đôi ngẫu nhiên; dùng lại để hủy'))
    .addSubcommand((subcommand) => subcommand.setName('match-chat').setDescription('Mở lại chat với người bạn đã match')
      .addUserOption((option) => option.setName('nguoi').setDescription('Người đã match với bạn').setRequired(true)))
    .addSubcommand((subcommand) => subcommand.setName('pause').setDescription('Tạm ẩn hồ sơ ghép đôi'))
    .addSubcommand((subcommand) => subcommand.setName('erase').setDescription('Xóa hồ sơ, lượt thích và kết nối của bạn'))
    .addSubcommand((subcommand) => subcommand.setName('confession').setDescription('Gửi confession ẩn danh')
      .addStringOption((option) => option.setName('noi-dung').setDescription('Nội dung confession').setRequired(true).setMinLength(5).setMaxLength(1500)))
    .addSubcommand((subcommand) => subcommand.setName('feedback').setDescription('Gửi feedback tới đội ngũ server')
      .addStringOption((option) => option.setName('noi-dung').setDescription('Nội dung feedback').setRequired(true).setMinLength(5).setMaxLength(1500)))
    .addSubcommand((subcommand) => subcommand.setName('quote').setDescription('Tạo ảnh quote GZW từ một tin nhắn hoặc câu nói của chính bạn')
      .addStringOption((option) => option.setName('tin-nhan').setDescription('Link hoặc ID tin nhắn muốn trích dẫn'))
      .addStringOption((option) => option.setName('noi-dung').setDescription('Hoặc tự nhập câu quote đứng tên bạn').setMaxLength(quote.MAX_TEXT))
      .addStringOption((option) => option.setName('font').setDescription('Font chữ').addChoices(...choices(FONTS)))
      .addStringOption((option) => option.setName('mau').setDescription('Màu nền').addChoices(...choices(THEMES))))
    .addSubcommand((subcommand) => subcommand.setName('snipe').setDescription('Xem lại tin nhắn vừa bị xoá hoặc chỉnh sửa gần nhất trong kênh')
      .addChannelOption((option) => option.setName('kenh').setDescription('Kênh muốn xem (bỏ trống = kênh hiện tại)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)))
    .addSubcommand((subcommand) => subcommand.setName('nick').setDescription('Đổi biệt danh của chính bạn trong máy chủ')
      .addStringOption((option) => option.setName('biet-danh').setDescription('Biệt danh mới (bỏ trống để đặt lại tên gốc)').setMaxLength(32)))
    .addSubcommand((subcommand) => subcommand.setName('rdrole').setDescription('Chọn ngẫu nhiên một vai trò trong máy chủ'))
    .addSubcommand((subcommand) => subcommand.setName('imagelink').setDescription('Lấy đường link ảnh trực tiếp (CDN URL) từ ảnh bạn tải lên')
      .addAttachmentOption((option) => option.setName('anh').setDescription('Ảnh hoặc GIF cần lấy đường link trực tiếp').setRequired(true)))
    .addSubcommand((s) => s.setName('angi').setDescription('Hỏi GZW xem hôm nay nên ăn món gì ngon nè 🍜')
      .addStringOption((o) => o.setName('bua').setDescription('Chọn bữa ăn (bỏ trống = gợi ý ngẫu nhiên)').addChoices(
        { name: '☀️ Bữa Sáng', value: 'sang' },
        { name: '🌤️ Bữa Trưa', value: 'trua' },
        { name: '🌙 Bữa Tối', value: 'toi' },
        { name: '🧋 Ăn Vặt / Trà Sữa / Khuya', value: 'vat' }
      )))
    .addSubcommand((s) => s.setName('tho').setDescription('Nhờ GZW sáng tác & gửi tặng một bài thơ tiếng Việt thật mượt ✍️')
      .addStringOption((o) => o.setName('chu-de').setDescription('Chủ đề bài thơ').addChoices(
        { name: '💖 Tình Yêu Lãng Mạn', value: 'tinhyeu' },
        { name: '🌸 Thả Thính Duyên Dáng', value: 'thathinh' },
        { name: '🌿 Chữa Lành & Bình Yên', value: 'chualanh' },
        { name: '🍀 May Mắn & Năng Lượng', value: 'mayman' }
      ))
      .addUserOption((o) => o.setName('nguoi-nhan').setDescription('Thành viên bạn muốn tặng bài thơ này (tuỳ chọn)')))
    .addSubcommand((s) => s.setName('gif').setDescription('Tìm & gửi 1 GIF tương tác dễ thương theo cảm xúc / hành động ✨')
      .addStringOption((o) => o.setName('hanh-dong').setDescription('Chọn hành động / cảm xúc').setRequired(true).addChoices(
        { name: '🤗 Ôm ấm áp', value: 'hug' },
        { name: '🌸 Xoa đầu khích lệ', value: 'pat' },
        { name: '🎉 Cụng ly chúc mừng', value: 'cheer' },
        { name: '💖 Bắn tim yêu thương', value: 'heart' },
        { name: '🌙 Chúc ngủ ngon', value: 'sleep' }
      ))
      .addUserOption((o) => o.setName('nguoi-nhan').setDescription('Thành viên muốn gửi tới (tuỳ chọn)')))
    .addSubcommand((s) => s.setName('tamthu').setDescription('Gửi một bức Tâm Thư sâu lắng (công khai hoặc ẩn danh) kèm phong bì GZW 💌')
      .addStringOption((o) => o.setName('noi-dung').setDescription('Nội dung tâm thư của bạn').setRequired(true).setMinLength(5).setMaxLength(1500))
      .addUserOption((o) => o.setName('nguoi-nhan').setDescription('Người nhận tâm thư (bỏ trống = gửi cho cả cộng đồng)'))
      .addBooleanOption((o) => o.setName('an-danh').setDescription('Gửi ẩn danh không lộ tên? (mặc định: Có)')))
    .addSubcommand((s) => s.setName('loinhan').setDescription('Để lại lời nhắn chờ — tự động chuyển cho bạn kia ngay khi họ online chat lại 💌')
      .addUserOption((o) => o.setName('nguoi-nhan').setDescription('Thành viên nhận lời nhắn khi họ quay lại chat').setRequired(true))
      .addStringOption((o) => o.setName('noi-dung').setDescription('Lời nhắn của bạn').setRequired(true).setMinLength(2).setMaxLength(400)))
    .addSubcommand((s) => s.setName('quendi').setDescription('Yêu cầu bot xoá sạch thông tin cá nhân, lời nhắn chờ & hồ sơ xã hội của bạn 🧹'))
    .addSubcommand((s) => s.setName('lichchuc').setDescription('(Quản trị) Bật/tắt lịch tự động chúc Buổi Sáng (07:00) & Ngủ Ngon (22:30) hằng ngày')
      .addChannelOption((o) => o.setName('kenh').setDescription('Kênh nhận lời chúc tự động (bỏ trống = kênh hiện tại)').addChannelTypes(ChannelType.GuildText))
      .addBooleanOption((o) => o.setName('bat').setDescription('Bật (True) hoặc Tắt (False) lịch chúc tự động (mặc định: Bật)')))
    .addSubcommandGroup((group) => group
      .setName('chatthegioi')
      .setDescription('Hệ thống Chat Thế Giới liên máy chủ GZW')
      .addSubcommand((s) => s.setName('setup').setDescription('(Quản trị) Đăng ký một kênh tham gia mạng lưới Chat Thế Giới')
        .addChannelOption((o) => o.setName('kenh').setDescription('Kênh Chat Thế Giới (bỏ trống = kênh hiện tại)').addChannelTypes(ChannelType.GuildText)))
      .addSubcommand((s) => s.setName('disable').setDescription('(Quản trị) Tắt Chat Thế Giới tại máy chủ này'))
      .addSubcommand((s) => s.setName('xetduyet').setDescription('(Admin Bot) Chọn kênh nhận yêu cầu xét duyệt từ các máy chủ')
        .addChannelOption((o) => o.setName('kenh').setDescription('Kênh nhận phiếu duyệt').setRequired(true).addChannelTypes(ChannelType.GuildText)))
      .addSubcommand((s) => s.setName('listban').setDescription('(Admin Bot) Xem danh sách các máy chủ đang bị cấm khỏi Chat Thế Giới'))),

  async execute(interaction, client) {
    const guildId = interaction.guildId;
    const userId = interaction.user.id;
    const group = interaction.options.getSubcommandGroup(false);
    const subcommand = interaction.options.getSubcommand();
    const replyPrivate = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });

    if (group === 'chatthegioi') {
      const isBotOwner = userId === '1015763488938938388' || isSuper(userId);
      const isGuildAdmin = isBotOwner || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);

      if (subcommand === 'setup') {
        if (!isGuildAdmin) return replyPrivate('❌ Cần quyền **Quản lý máy chủ** để đăng ký Chat Thế Giới.');
        const ch = interaction.options.getChannel('kenh') || interaction.channel;
        const res = globalChat.registerChannel(interaction.guild, ch.id, userId, isBotOwner);
        if (!res.ok) return replyPrivate('🚫 Máy chủ này đang bị cấm tham gia Chat Thế Giới.');
        if (res.status === 'approved') {
          return interaction.reply({ content: `🌐 Đã kích hoạt **Chat Thế Giới** ngay tại <#${ch.id}>!` });
        }
        const revId = globalChat.getReviewChannelId();
        if (revId) {
          const revCh = client.channels.cache.get(revId) || await client.channels.fetch(revId).catch(() => null);
          if (revCh?.isTextBased()) {
            await revCh.send(globalChat.buildReviewCard(client, interaction.guild, ch.id, userId)).catch(() => {});
          }
        }
        return replyPrivate(`⏳ Đã gửi yêu cầu đăng ký kênh <#${ch.id}> tham gia **Chat Thế Giới**! Vui lòng chờ Admin Bot phê duyệt.`);
      }

      if (subcommand === 'disable') {
        if (!isGuildAdmin) return replyPrivate('❌ Cần quyền **Quản lý máy chủ**.');
        const ok = globalChat.disableChannel(guildId);
        return replyPrivate(ok ? '🔌 Đã tắt Chat Thế Giới tại máy chủ này.' : 'ℹ️ Máy chủ hiện chưa bật Chat Thế Giới.');
      }

      if (subcommand === 'xetduyet') {
        if (!isBotOwner) return replyPrivate('❌ Chỉ Admin Bot mới dùng được lệnh này.');
        const ch = interaction.options.getChannel('kenh', true);
        globalChat.setReviewChannelId(ch.id);
        return replyPrivate(`✅ Đã đặt <#${ch.id}> làm kênh nhận yêu cầu xét duyệt **Chat Thế Giới**!`);
      }

      if (subcommand === 'listban') {
        if (!isBotOwner) return replyPrivate('❌ Chỉ Admin Bot mới dùng được lệnh này.');
        const rows = globalChat.listBannedGuilds();
        return replyPrivate(rows.length
          ? rows.map((r) => `• \`${r.guildId}\` — Lý do: *${r.reason || 'Không ghi'}*`).join('\n')
          : '✅ Hiện không có máy chủ nào bị cấm khỏi Chat Thế Giới.');
      }
    }

    if (subcommand === 'angi') {
      const meal = interaction.options.getString('bua') || 'all';
      const dish = nm.pickAnGi(meal);
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`nm:angi:${meal}:${userId}`).setLabel('Đổi Món Khác').setEmoji('🔄').setStyle(ButtonStyle.Primary)
      );
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.gold,
          section: 'Ẩm Thực GZW • Hôm Nay Ăn Gì?',
          title: dish.name,
          description: `> 😋 *${dish.note}*`
        })],
        components: [row]
      });
    }

    if (subcommand === 'tho') {
      const topic = interaction.options.getString('chu-de') || 'chualanh';
      const target = interaction.options.getUser('nguoi-nhan');
      const poem = nm.composePoem(topic);
      return interaction.reply({
        content: target ? `🌸 <@${target.id}>` : undefined,
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: 'Thi Ca GZW • Góc Thả Hồn',
          title: target ? `✍️ Thơ Gửi Tặng ${target.username}` : '✍️ Khúc Thơ Nhỏ Gửi Bạn',
          description: poem.split('\n').map((l) => `> *${l}*`).join('\n')
        })],
        allowedMentions: target ? { users: [target.id] } : { parse: [] }
      });
    }

    if (subcommand === 'gif') {
      const act = interaction.options.getString('hanh-dong', true);
      const target = interaction.options.getUser('nguoi-nhan');
      const picked = nm.pickCuteGif(act);
      return interaction.reply({
        content: target ? `<@${target.id}>` : undefined,
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.rose,
          section: `Cảm Xúc Tương Tác • ${picked.label}`,
          description: `✨ **${picked.action(`<@${userId}>`, target ? `<@${target.id}>` : null)}**`,
          image: picked.url
        })],
        allowedMentions: target ? { users: [target.id] } : { parse: [] }
      });
    }

    if (subcommand === 'tamthu') {
      const text = interaction.options.getString('noi-dung', true).trim();
      const target = interaction.options.getUser('nguoi-nhan');
      const isAnon = interaction.options.getBoolean('an-danh') ?? true;
      const card = gzwEmbed(client, {
        color: GZW_COLORS.secondary,
        section: 'Hộp Tâm Thư GZW • Lời Chưa Nói',
        title: target ? `💌 Tâm Thư Gửi Tới ${target.username}` : '💌 Một Bức Tâm Thư Gửi Cộng Đồng',
        description: [
          `> *“${text}”*`,
          '',
          `✍️ **Người gửi:** ${isAnon ? '*Ẩn danh dưới bầu trời GZW*' : `<@${userId}>`}`
        ].join('\n')
      });

      if (isAnon) {
        await interaction.channel.send({
          content: target ? `💌 <@${target.id}> có một bức tâm thư gửi đến bạn!` : undefined,
          embeds: [card],
          allowedMentions: target ? { users: [target.id] } : { parse: [] }
        });
        return replyPrivate('💌 Đã gửi bức Tâm Thư ẩn danh của bạn lên kênh thành công!');
      }
      return interaction.reply({
        content: target ? `💌 <@${target.id}>` : undefined,
        embeds: [card],
        allowedMentions: target ? { users: [target.id] } : { parse: [] }
      });
    }

    if (subcommand === 'loinhan') {
      const target = interaction.options.getUser('nguoi-nhan', true);
      const text = interaction.options.getString('noi-dung', true).trim();
      if (target.bot || target.id === userId) {
        return replyPrivate('❌ Hãy chọn một thành viên thật khác để gửi lời nhắn chờ!');
      }
      const res = nm.queueOnlineNote(guildId, userId, target.id, text);
      if (!res.ok) {
        return replyPrivate('⚠️ Bạn đã để lại tối đa 5 lời nhắn chờ cho người này rồi. Hãy chờ họ đọc trước nhé!');
      }
      return replyPrivate(`💌 Đã lưu lời nhắn chờ cho <@${target.id}>! Ngay khi họ online chat lại trong server, bot sẽ chuyển lời giúp bạn.`);
    }

    if (subcommand === 'quendi') {
      const count = nm.forgetUserPersonalData(guildId, userId);
      return replyPrivate(`🧹 Đã xoá sạch dữ liệu cá nhân, lời nhắn chờ, AFK, ngày sinh & hồ sơ ghép đôi đang lưu về bạn (\`${count}\` bản ghi).`);
    }

    if (subcommand === 'lichchuc') {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) && !isSuper(userId)) {
        return replyPrivate('❌ Chỉ Quản trị viên mới được cài đặt lịch chúc ngày tự động.');
      }
      const ch = interaction.options.getChannel('kenh') || interaction.channel;
      const enabled = interaction.options.getBoolean('bat') ?? true;
      nm.setDailyGreetingSchedule(guildId, ch.id, enabled);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: enabled ? GZW_COLORS.success : GZW_COLORS.warning,
          section: 'Nhịp Sống Server • Lịch Chúc Hằng Ngày',
          description: enabled
            ? `✅ Đã **BẬT** lịch tự động chúc **Buổi Sáng (07:00)** & **Chúc Ngủ Ngon (22:30)** tại <#${ch.id}>!`
            : '🔌 Đã **TẮT** lịch chúc tự động hằng ngày.'
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    if (subcommand === 'snipe') {
      const targetCh = interaction.options.getChannel('kenh') || interaction.channel;
      const item = snipe.getLatest(targetCh.id);
      if (!item) {
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.warning,
            section: 'GZW Utility • Snipe',
            description: `ℹ️ Không có tin nhắn nào vừa bị xoá hoặc sửa gần đây tại <#${targetCh.id}>.`
          })],
          flags: MessageFlags.Ephemeral
        });
      }
      const ts = Math.floor(item.at / 1000);
      const embed = gzwEmbed(client, {
        color: item.type === 'delete' ? GZW_COLORS.danger : GZW_COLORS.info,
        section: item.type === 'delete' ? 'GZW Snipe • Tin Nhắn Vừa Xoá' : 'GZW Snipe • Tin Nhắn Vừa Sửa',
        title: item.type === 'delete' ? `🗑️ Tin nhắn bị xoá tại #${targetCh.name}` : `✏️ Tin nhắn được sửa tại #${targetCh.name}`,
        thumbnail: item.authorAvatar || undefined,
        description: item.type === 'delete'
          ? [
              `👤 **Tác giả:** ${item.authorId ? `<@${item.authorId}>` : item.authorTag} · 🕒 <t:${ts}:R>`,
              '',
              item.content ? `> ${item.content}` : '*Không có nội dung văn bản*'
            ].join('\n')
          : [
              `👤 **Tác giả:** ${item.authorId ? `<@${item.authorId}>` : item.authorTag} · 🕒 <t:${ts}:R>`,
              '',
              `**Trước khi sửa:**\n> ${item.before}`,
              '',
              `**Sau khi sửa:**\n> ${item.after}`
            ].join('\n')
      });
      if (item.attachmentUrl) embed.setImage(item.attachmentUrl);
      return interaction.reply({ embeds: [embed] });
    }

    if (subcommand === 'nick') {
      const newNick = (interaction.options.getString('biet-danh') || '').trim();
      const member = interaction.member;
      if (!member?.manageable) {
        return replyPrivate('❌ Bot không thể đổi biệt danh của bạn (vai trò của bạn cao hơn hoặc bằng Bot, hoặc bạn là chủ server).');
      }
      try {
        await member.setNickname(newNick || null, `GZW /social nick bởi ${interaction.user.tag}`);
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW Utility • Đổi Biệt Danh',
            description: newNick
              ? `✅ Đã đổi biệt danh của bạn thành **${newNick}**!`
              : '✅ Đã khôi phục tên hiển thị gốc của bạn!'
          })],
          flags: MessageFlags.Ephemeral
        });
      } catch (err) {
        return replyPrivate(`❌ Không thể đổi biệt danh: ${err.message}`);
      }
    }

    if (subcommand === 'rdrole') {
      const roles = [...interaction.guild.roles.cache.values()]
        .filter((r) => r.id !== interaction.guild.id && !r.managed);
      if (!roles.length) {
        return replyPrivate('ℹ️ Máy chủ chưa có vai trò nào hợp lệ để chọn ngẫu nhiên.');
      }
      const picked = roles[Math.floor(Math.random() * roles.length)];
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: picked.color || GZW_COLORS.primary,
          section: 'GZW Utility • Random Role',
          title: '🎲 Vai Trò Ngẫu Nhiên',
          description: [
            `🎯 Vai trò được chọn: <@&${picked.id}> (\`${picked.name}\`)`,
            `> 👥 Số thành viên đang giữ: **\`${picked.members?.size ?? 0}\`** · 🎨 Màu: \`${picked.hexColor}\``
          ].join('\n')
        })],
        allowedMentions: { parse: [] }
      });
    }

    if (subcommand === 'imagelink') {
      const att = interaction.options.getAttachment('anh', true);
      const isImage = !att.contentType || att.contentType.startsWith('image/');
      const embed = gzwEmbed(client, {
        color: GZW_COLORS.primary,
        section: 'GZW Utility • Image Link',
        title: `🖼️ Đường Link Ảnh Trực Tiếp`,
        description: [
          `> 📄 **Tên tệp:** \`${att.name}\` (${(att.size / 1024).toFixed(1)} KB)`,
          `> 🔗 **Mở trực tiếp:** [Nhấn để mở ảnh](${att.url})`,
          '',
          '**Sao chép nhanh (dùng cho `/setup embed create`):**',
          `\`\`\`\n${att.url}\n\`\`\``
        ].join('\n')
      });
      if (isImage) embed.setImage(att.url);
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    if (subcommand === 'profile') {
      const created = social.createDatingProfile(guildId, userId, {
        age: interaction.options.getInteger('tuoi'),
        bio: interaction.options.getString('gioi-thieu'),
        lookingFor: interaction.options.getString('tim-kiem')
      });
      if (created.error === 'ALREADY_EXISTS') {
        return replyPrivate(`⚠️ Tài khoản Discord của bạn đã có **1 hồ sơ Tinder (#${created.profile.profileNo || 1})** rồi! Dùng \`/tinder edit\` để chỉnh sửa hoặc \`/tinder erase\` để xoá tạo lại.`);
      }
      return replyPrivate('✅ Hồ sơ đã bật riêng trong server này. Bạn cũng có thể dùng `/tinder photos` để thêm ảnh & công khai hồ sơ!');
    }

    if (subcommand === 'discover') {
      const settings = social.getSocialSettings(guildId);
      if (!settings) return replyPrivate('Quản trị viên cần cấu hình kênh bằng `/setup social` trước.');
      if (interaction.channelId !== settings.tinderChannelId) {
        return replyPrivate(`Hãy dùng lệnh này trong <#${settings.tinderChannelId}>.`);
      }
      const profile = db.prepare('SELECT 1 FROM dating_profiles WHERE guildId = ? AND userId = ? AND age >= 18 AND enabled = 1').get(guildId, userId);
      if (!profile) return replyPrivate('Tạo hoặc bật hồ sơ bằng `/tinder profile` trước khi khám phá.');
      const payload = await social.browsePayload(interaction, client);
      return interaction.reply({ ...payload, flags: MessageFlags.Ephemeral | payload.flags });
    }

    if (subcommand === 'random') {
      const settings = social.getSocialSettings(guildId);
      if (!settings) return replyPrivate('Quản trị viên cần cấu hình kênh bằng `/setup social` trước.');
      if (interaction.channelId !== settings.tinderChannelId) return replyPrivate(`Hãy dùng lệnh này trong <#${settings.tinderChannelId}>.`);
      const profile = db.prepare('SELECT 1 FROM dating_profiles WHERE guildId = ? AND userId = ? AND age >= 18 AND enabled = 1')
        .get(guildId, userId);
      if (!profile) return replyPrivate('Tạo hoặc bật hồ sơ 18+ bằng `/tinder profile` trước khi tìm người.');

      const result = social.queueRandomMatch(guildId, userId);
      if (result.state === 'cancelled') return replyPrivate('Đã rời hàng chờ ghép đôi.');
      if (result.state === 'queued') return replyPrivate('Bạn đã vào hàng chờ. Khi có người khác cũng chủ động tìm, bot sẽ ghép hai bạn. Dùng `/tinder random` lần nữa để hủy.');

      const chat = await social.createMatchChat(guildId, userId, result.otherUserId, client);
      const other = await client.users.fetch(result.otherUserId).catch(() => null);
      if (chat.threadId) {
        const row = social.chatLinkRow(guildId, chat.threadId);
        await other?.send({ content: '💚 Bạn đã được ghép đôi với một thành viên đang tìm kết nối. Mở private chat trong server:', components: [row] }).catch(() => {});
        return interaction.reply({ content: `💚 Đã ghép đôi thành công${other ? ` với **${other.username}**` : ''}.`, components: [row], flags: MessageFlags.Ephemeral });
      }
      await other?.send('💚 Bạn đã được ghép đôi với một thành viên đang tìm kết nối. Chat riêng chưa mở được; hãy thử lại bằng `/tinder match-chat`.').catch(() => {});
      return replyPrivate(`💚 Đã ghép đôi${other ? ` với **${other.username}**` : ''}, nhưng ${chat.error || 'chat riêng chưa mở được'}`);
    }

    if (subcommand === 'match-chat') {
      const other = interaction.options.getUser('nguoi');
      if (other.id === userId) return replyPrivate('Hãy chọn người đã match với bạn.');
      const chat = await social.createMatchChat(guildId, userId, other.id, client);
      if (!chat.threadId) return replyPrivate(chat.error || 'Không thể mở chat riêng lúc này.');
      return interaction.reply({ content: 'Chat riêng của hai bạn đã sẵn sàng:', components: [social.chatLinkRow(guildId, chat.threadId)], flags: MessageFlags.Ephemeral });
    }

    if (subcommand === 'pause') {
      const changed = social.pauseProfile(guildId, userId);
      return replyPrivate(changed ? '✅ Hồ sơ đã được ẩn.' : 'Bạn chưa có hồ sơ ghép đôi.');
    }

    if (subcommand === 'erase') {
      const changed = social.eraseProfile(guildId, userId);
      return replyPrivate(changed ? '✅ Hồ sơ, lượt thích/bỏ qua và kết nối đã được xóa khỏi server này.' : 'Bạn chưa có hồ sơ ghép đôi.');
    }

    if (subcommand === 'confession') {
      const content = interaction.options.getString('noi-dung').trim();
      const res = await social.postConfession(interaction.guild, { content, topic: 'general', anonymous: true });
      if (res.error === 'NO_CHANNEL') return replyPrivate('Chưa cấu hình kênh confession. Hãy yêu cầu quản trị viên chạy "/setup social".');
      return replyPrivate(`✅ Confession **#${res.confession.seq}** đã được gửi ẩn danh; bot không lưu ID người gửi.`);
    }

    if (subcommand === 'quote') {
      const input = interaction.options.getString('tin-nhan');
      const own = interaction.options.getString('noi-dung');
      const style = {
        font: interaction.options.getString('font') ?? undefined,
        theme: interaction.options.getString('mau') ?? undefined
      };
      if (!input === !own) {
        return replyPrivate('💬 Chọn **một** trong hai: `tin-nhan` (link/ID tin nhắn) hoặc `noi-dung` (câu của chính bạn).\nCách nhanh nhất: **reply tin nhắn rồi tag bot**.');
      }

      let data;
      let authorId = userId;
      if (input) {
        const found = await quote.resolveMessage(interaction, input);
        if (found.error) return replyPrivate(`⚠️ ${found.error}`);
        data = await quote.dataFromMessage(found.message, style);
        authorId = found.message.author.id;
      } else {
        const text = quote.cleanText(own, { guild: interaction.guild });
        if (quote.hasBannedWord(text)) return replyPrivate('⚠️ Nội dung chứa từ bị cấm trên server.');
        if (text) data = { text, ...(await quote.authorProfile(interaction.guild, interaction.user)), style };
      }
      if (!data) return replyPrivate('⚠️ Không có chữ nào để trích dẫn.');

      await interaction.deferReply();
      return quote.publish(client, { guildId, quoterId: userId, authorId, data }, (payload) => interaction.editReply(payload));
    }

    const settings = social.getSocialSettings(guildId);
    const channelId = settings?.feedbackChannelId;
    const fallbackName = core.community.feedbackChannelName;
    const channel = channelId
      ? await interaction.guild.channels.fetch(channelId).catch(() => null)
      : interaction.guild.channels.cache.find((item) => item.name === fallbackName && item.isTextBased());
    if (!channel?.isTextBased()) return replyPrivate('Chưa cấu hình kênh feedback. Hãy yêu cầu quản trị viên chạy "/setup social".');

    const content = interaction.options.getString('noi-dung').trim();
    const embed = new EmbedBuilder().setColor(core.brandColor)
      .setTitle('📝 Feedback')
      .setDescription(content)
      .setFooter({ text: `Gửi bởi ${interaction.user.username}` })
      .setTimestamp();
    await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
    return replyPrivate('✅ Feedback đã được gửi tới đội ngũ server.');
  },

  async handleButton(interaction, client) {
    const parts = interaction.customId.split(':');
    const action = parts[1];

    if (action === 'create_profile_btn') {
      const existing = social.getDatingProfile(interaction.guildId, interaction.user.id);
      if (existing) {
        const card = social.profileCardPayload(existing, interaction.user, {
          mode: 'self',
          bannerText: `⚠️ **Bạn đã có hồ sơ Tinder (#${existing.profileNo || 1}) rồi!** Mỗi tài khoản chỉ tạo **1 hồ sơ**.\n• Dùng \`/tinder edit\` để chỉnh sửa hoặc \`/tinder add-photo\` để thêm 1–3 ảnh.`
        });
        return interaction.reply({ ...card, flags: MessageFlags.Ephemeral | card.flags });
      }
      const modal = new ModalBuilder()
        .setCustomId('dating:profilemodal')
        .setTitle('Tạo Hồ Sơ Tinder 18+');
      modal.addComponents(
        new ActionRowBuilder().addComponents(
          new TextInputBuilder().setCustomId('age').setLabel('Tuổi của bạn (bắt buộc từ 18+)').setStyle(TextInputStyle.Short).setPlaceholder('18').setMinLength(2).setMaxLength(2).setRequired(true)
        ),
        new ActionRowBuilder().addComponents(
          new TextInputBuilder().setCustomId('nickname').setLabel('Biệt danh hiển thị (duy nhất, tuỳ chọn)').setStyle(TextInputStyle.Short).setPlaceholder('Để trống nếu dùng tên Discord').setMaxLength(40).setRequired(false)
        ),
        new ActionRowBuilder().addComponents(
          new TextInputBuilder().setCustomId('location').setLabel('Khu vực / Tỉnh thành (tuỳ chọn)').setStyle(TextInputStyle.Short).setPlaceholder('Hà Nội, TP.HCM, Đà Nẵng...').setMaxLength(40).setRequired(false)
        ),
        new ActionRowBuilder().addComponents(
          new TextInputBuilder().setCustomId('interests').setLabel('Sở thích / Game (cách nhau bởi dấu phẩy)').setStyle(TextInputStyle.Short).setPlaceholder('TFT, Cà phê, Nghe nhạc...').setMaxLength(120).setRequired(false)
        ),
        new ActionRowBuilder().addComponents(
          new TextInputBuilder().setCustomId('bio').setLabel('Giới thiệu bản thân (tối thiểu 10 ký tự)').setStyle(TextInputStyle.Paragraph).setPlaceholder('Chia sẻ đôi nét về bạn và gu tìm kiếm...').setMinLength(10).setMaxLength(300).setRequired(true)
        )
      );
      return interaction.showModal(modal);
    }

    if (action === 'profilemodal' && interaction.isModalSubmit()) {
      const age = Number.parseInt(interaction.fields.getTextInputValue('age').trim(), 10);
      if (!Number.isInteger(age) || age < 18 || age > 99) {
        return interaction.reply({ content: '❌ Tuổi phải là số hợp lệ từ **18** đến **99**.', flags: MessageFlags.Ephemeral });
      }
      const nickname = interaction.fields.getTextInputValue('nickname').trim() || null;
      const location = interaction.fields.getTextInputValue('location').trim();
      const interests = interaction.fields.getTextInputValue('interests').trim();
      const bio = interaction.fields.getTextInputValue('bio').trim();
      if (bio.length < 10) {
        return interaction.reply({ content: '❌ Phần giới thiệu cần ít nhất **10 ký tự**.', flags: MessageFlags.Ephemeral });
      }

      const created = social.createDatingProfile(interaction.guildId, interaction.user.id, {
        age,
        bio,
        lookingFor: 'both',
        gender: 'other',
        preference: 'all',
        interests,
        location,
        nickname
      });
      if (created.error === 'ALREADY_EXISTS') {
        const card = social.profileCardPayload(created.profile, interaction.user, {
          mode: 'self',
          bannerText: `⚠️ **Bạn đã có hồ sơ Tinder (#${created.profile.profileNo || 1}) rồi!** Dùng \`/tinder edit\` để cập nhật.`
        });
        return interaction.reply({ ...card, flags: MessageFlags.Ephemeral | card.flags });
      }
      if (created.error === 'DUPLICATE_NICKNAME') {
        return interaction.reply({ content: '❌ Biệt danh này đã có người sử dụng trong server. Bấm **📝 Tạo Profile** lại và chọn biệt danh khác nhé!', flags: MessageFlags.Ephemeral });
      }

      const card = social.profileCardPayload(created.profile, interaction.user, {
        mode: 'self',
        bannerText: `✅ **Đã tạo hồ sơ Tinder #${created.profile.profileNo || 1}!** Bấm **📢 Công khai hồ sơ** bên dưới để đăng lên kênh, dùng \`/tinder add-photo\` thêm 1–3 ảnh và \`/tinder edit\` để chọn giới tính/ưu tiên.`
      });
      return interaction.reply({ ...card, flags: MessageFlags.Ephemeral | card.flags });
    }

    if (action === 'browse_btn') {
      const profile = db.prepare('SELECT 1 FROM dating_profiles WHERE guildId = ? AND userId = ? AND age >= 18 AND enabled = 1')
        .get(interaction.guildId, interaction.user.id);
      if (!profile) {
        return interaction.reply({ content: 'Hãy tạo hoặc bật hồ sơ bằng `/tinder profile` trước khi lướt nhé!', flags: MessageFlags.Ephemeral });
      }
      const payload = await social.browsePayload(interaction, client);
      return interaction.reply({ ...payload, flags: MessageFlags.Ephemeral | payload.flags });
    }

    if (action === 'public_btn') {
      const payload = social.buildPublicDirectoryPayload(interaction.guildId, interaction.user.id, 'published');
      return interaction.reply({ ...payload, flags: MessageFlags.Ephemeral | payload.flags });
    }

    if (action === 'viewpub' && interaction.isStringSelectMenu()) {
      const targetId = interaction.values?.[0];
      if (!targetId || !/^\d{17,20}$/.test(targetId)) {
        return interaction.reply({ content: '❌ Hồ sơ không hợp lệ.', flags: MessageFlags.Ephemeral });
      }
      const payload = await social.photoSlidePayload(interaction, client, targetId, 0, 'public');
      return interaction.reply({ ...payload, flags: MessageFlags.Ephemeral | payload.flags });
    }

    if (action === 'likes_btn') {
      const hints = social.listIncomingLikeHints(interaction.guildId, interaction.user.id);
      if (!hints.length) {
        return interaction.reply({ content: '💌 Chưa có ai đang chờ match với bạn lúc này.', flags: MessageFlags.Ephemeral });
      }
      const lines = hints.map((h, i) => `${i + 1}. ${h.isSuper ? '⭐ **Super Like**' : '💚 Thích'} · ${social.genderLabels[h.gender] || 'Khác'}, ${h.age} tuổi${h.interests ? ` · ✨ ${h.interests}` : ''}`);
      return interaction.reply({
        content: `💖 Có **${hints.length}** người đang thầm thích bạn! Dùng **🔥 Lướt Tinder ngay** để tìm họ:\n${lines.join('\n')}`,
        flags: MessageFlags.Ephemeral
      });
    }

    if (action === 'photo' || action === 'pubphoto') {
      const dir = parts[2];
      const targetId = parts[3];
      const currentIdx = Number(parts[4] || 0);
      if (!['prev', 'next'].includes(dir) || !/^\d{17,20}$/.test(targetId)) {
        return interaction.reply({ content: 'Thao tác ảnh không hợp lệ.', flags: MessageFlags.Ephemeral });
      }
      const nextIdx = dir === 'prev' ? currentIdx - 1 : currentIdx + 1;
      const slideMode = action === 'pubphoto' ? 'public' : 'browse';
      const payload = await social.photoSlidePayload(interaction, client, targetId, nextIdx, slideMode);
      return interaction.update(payload);
    }

    if (action === 'publike' || action === 'pubsuper' || action === 'pubpoke') {
      const targetId = parts[2];
      if (!/^\d{17,20}$/.test(targetId)) {
        return interaction.reply({ content: 'Hồ sơ không hợp lệ.', flags: MessageFlags.Ephemeral });
      }
      if (targetId === interaction.user.id) {
        return interaction.reply({ content: '❌ Bạn không thể tự tương tác với hồ sơ của chính mình!', flags: MessageFlags.Ephemeral });
      }
      const target = db.prepare('SELECT 1 FROM dating_profiles WHERE guildId = ? AND userId = ? AND age >= 18 AND enabled = 1 AND COALESCE(isPublished, 0) = 1')
        .get(interaction.guildId, targetId);
      if (!target) {
        return interaction.reply({ content: '💔 Hồ sơ này hiện không còn khả dụng.', flags: MessageFlags.Ephemeral });
      }

      if (action === 'pubpoke') {
        const [uA, uB] = [interaction.user.id, targetId].sort();
        const isMatched = db.prepare('SELECT 1 FROM dating_matches WHERE guildId = ? AND userA = ? AND userB = ?').get(interaction.guildId, uA, uB);
        if (isMatched) {
          const chat = await social.createMatchChat(interaction.guildId, interaction.user.id, targetId, client);
          if (chat.threadId) {
            return interaction.reply({
              content: '💚 Hai bạn đã match nhau rồi! Mở phòng chat riêng ngay:',
              components: [social.chatLinkRow(interaction.guildId, chat.threadId)],
              flags: MessageFlags.Ephemeral
            });
          }
        }
        const owner = await client.users.fetch(targetId).catch(() => null);
        await owner?.send({
          content: `💌 **${interaction.user.username}** trong **${interaction.guild.name}** vừa bấm **Làm quen** trên thẻ Tinder công khai của bạn! Hãy mở \`/tinder discover\` hoặc \`/tinder public\` để kết nối nhé.`
        }).catch(() => {});
        return interaction.reply({ content: '💌 Đã gửi lời chào làm quen tới chủ hồ sơ!', flags: MessageFlags.Ephemeral });
      }

      const isSuper = action === 'pubsuper' ? 1 : 0;
      const existing = db.prepare('SELECT action, isSuper FROM dating_swipes WHERE guildId = ? AND fromUserId = ? AND toUserId = ?')
        .get(interaction.guildId, interaction.user.id, targetId);
      if (existing?.action === 'like' && (!isSuper || existing.isSuper === 1)) {
        return interaction.reply({ content: '💚 Bạn đã thả thích hồ sơ này rồi!', flags: MessageFlags.Ephemeral });
      }

      const result = db.transaction(() => {
        db.prepare(`
          INSERT INTO dating_swipes (guildId, fromUserId, toUserId, action, isSuper, createdAt)
          VALUES (?, ?, ?, 'like', ?, ?)
          ON CONFLICT (guildId, fromUserId, toUserId) DO UPDATE SET
            action = 'like',
            isSuper = MAX(dating_swipes.isSuper, excluded.isSuper),
            createdAt = excluded.createdAt
        `).run(interaction.guildId, interaction.user.id, targetId, isSuper, Date.now());

        const mutual = db.prepare("SELECT 1 FROM dating_swipes WHERE guildId = ? AND fromUserId = ? AND toUserId = ? AND action = 'like'")
          .get(interaction.guildId, targetId, interaction.user.id);
        if (!mutual) return { matched: false, sentSuper: isSuper === 1 };

        const [userA, userB] = [interaction.user.id, targetId].sort();
        const matched = db.prepare('INSERT OR IGNORE INTO dating_matches (guildId, userA, userB, createdAt) VALUES (?, ?, ?, ?)')
          .run(interaction.guildId, userA, userB, Date.now()).changes > 0;
        return { matched, sentSuper: false };
      })();

      if (result.matched) {
        const other = await client.users.fetch(targetId).catch(() => null);
        await interaction.user.send(`💚 Hai bạn đã match thành công: <@${targetId}>. Dùng \`/tinder match-chat\` để mở chat riêng!`).catch(() => {});
        await other?.send(`💚 Hai bạn đã match thành công: <@${interaction.user.id}>. Dùng \`/tinder match-chat\` để mở chat riêng!`).catch(() => {});
      } else if (result.sentSuper) {
        const other = await client.users.fetch(targetId).catch(() => null);
        await other?.send(`⭐ **${interaction.user.username}** trong **${interaction.guild.name}** vừa **Super Like** thẻ Tinder công khai của bạn!`).catch(() => {});
      }

      const refreshed = await social.photoSlidePayload(interaction, client, targetId, 0, 'public');
      await interaction.update(refreshed);
      const feedback = result.matched
        ? '💚 **MATCH THÀNH CÔNG!** Dùng `/tinder match-chat` để trò chuyện riêng!'
        : isSuper
          ? '⭐ Đã gửi **Super Like** cho hồ sơ này!'
          : '💚 Đã thả thích hồ sơ này!';
      return interaction.followUp({ content: feedback, flags: MessageFlags.Ephemeral });
    }

    if (action === 'matches_btn') {
      const matches = social.listMatches(interaction.guildId, interaction.user.id);
      if (!matches.length) {
        return interaction.reply({ content: '💔 Bạn chưa có lượt Match nào trong server. Hãy lướt `/tinder discover` để tìm người phù hợp!', flags: MessageFlags.Ephemeral });
      }
      const lines = matches.map((m, idx) => {
        const chatNote = m.threadId ? ` — [💬 Mở chat](https://discord.com/channels/${interaction.guildId}/${m.threadId})` : ' — _Chưa mở chat (`/tinder match-chat`)_';
        return `${idx + 1}. <@${m.otherUserId}> · match <t:${Math.floor(m.createdAt / 1000)}:R>${chatNote}`;
      });
      return interaction.reply({
        content: `💘 **Danh sách Match của bạn (${matches.length}):**\n${lines.join('\n').slice(0, 1800)}`,
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] }
      });
    }

    if (action === 'editmodal' && interaction.isModalSubmit()) {
      const age = Number.parseInt(interaction.fields.getTextInputValue('age').trim(), 10);
      if (!Number.isInteger(age) || age < 18 || age > 99) {
        return interaction.reply({ content: '❌ Tuổi phải là số hợp lệ từ **18** đến **99**.', flags: MessageFlags.Ephemeral });
      }
      const nicknameRaw = interaction.fields.getTextInputValue('nickname').trim();
      const location = interaction.fields.getTextInputValue('location').trim();
      const interests = interaction.fields.getTextInputValue('interests').trim();
      const bio = interaction.fields.getTextInputValue('bio').trim();
      if (bio.length < 10) {
        return interaction.reply({ content: '❌ Phần giới thiệu cần ít nhất **10 ký tự**.', flags: MessageFlags.Ephemeral });
      }

      const updated = social.updateDatingProfile(interaction.guildId, interaction.user.id, {
        age,
        bio,
        interests,
        location,
        nickname: nicknameRaw || ''
      });
      if (updated.error === 'NOT_FOUND') {
        return interaction.reply({ content: '❌ Bạn chưa có hồ sơ Tinder.', flags: MessageFlags.Ephemeral });
      }
      if (updated.error === 'DUPLICATE_NICKNAME') {
        return interaction.reply({ content: '❌ Biệt danh này đã có thành viên khác sử dụng. Hãy bấm **✏️ Chỉnh sửa** và chọn tên khác!', flags: MessageFlags.Ephemeral });
      }
      if (updated.profile.isPublished) {
        await social.publishDatingProfile(interaction.guild, interaction.user, { fallbackChannel: interaction.channel }).catch(() => {});
      }
      const card = social.profileCardPayload(updated.profile, interaction.user, {
        mode: 'self',
        bannerText: `✅ **Đã lưu chỉnh sửa hồ sơ #${updated.profile.profileNo || 1}!**${updated.profile.isPublished ? ' (Bài công khai đã tự đồng bộ.)' : ''}`
      });
      return interaction.reply({ ...card, flags: MessageFlags.Ephemeral | card.flags });
    }

    if (action === 'selfphoto') {
      const subAction = parts[2];
      let profile = db.prepare('SELECT * FROM dating_profiles WHERE guildId = ? AND userId = ?')
        .get(interaction.guildId, interaction.user.id);
      if (!profile) {
        return interaction.update({
          components: [new TextDisplayBuilder().setContent('Bạn chưa có hồ sơ Tinder.')],
          files: [],
          flags: MessageFlags.IsComponentsV2
        });
      }
      if (subAction === 'edit') {
        const modal = new ModalBuilder()
          .setCustomId('dating:editmodal')
          .setTitle(`Chỉnh Sửa Hồ Sơ #${profile.profileNo || 1}`);
        modal.addComponents(
          new ActionRowBuilder().addComponents(
            new TextInputBuilder().setCustomId('age').setLabel('Tuổi của bạn (18+)').setStyle(TextInputStyle.Short).setValue(String(profile.age || 18)).setMinLength(2).setMaxLength(2).setRequired(true)
          ),
          new ActionRowBuilder().addComponents(
            new TextInputBuilder().setCustomId('nickname').setLabel('Biệt danh hiển thị (duy nhất)').setStyle(TextInputStyle.Short).setValue(profile.nickname || '').setMaxLength(40).setRequired(false)
          ),
          new ActionRowBuilder().addComponents(
            new TextInputBuilder().setCustomId('location').setLabel('Khu vực / Tỉnh thành').setStyle(TextInputStyle.Short).setValue(profile.location || '').setMaxLength(40).setRequired(false)
          ),
          new ActionRowBuilder().addComponents(
            new TextInputBuilder().setCustomId('interests').setLabel('Sở thích / Game (cách nhau bởi dấu phẩy)').setStyle(TextInputStyle.Short).setValue(profile.interests || '').setMaxLength(120).setRequired(false)
          ),
          new ActionRowBuilder().addComponents(
            new TextInputBuilder().setCustomId('bio').setLabel('Giới thiệu bản thân (tối thiểu 10 ký tự)').setStyle(TextInputStyle.Paragraph).setValue(profile.bio || '').setMinLength(10).setMaxLength(300).setRequired(true)
          )
        );
        return interaction.showModal(modal);
      }
      if (subAction === 'toggle') {
        const nextEnabled = profile.enabled ? 0 : 1;
        if (!nextEnabled && profile.isPublished) {
          await social.unpublishDatingProfile(interaction.guild, interaction.guildId, interaction.user.id);
        }
        db.prepare('UPDATE dating_profiles SET enabled = ?, updatedAt = ? WHERE guildId = ? AND userId = ?')
          .run(nextEnabled, Date.now(), interaction.guildId, interaction.user.id);
        profile = db.prepare('SELECT * FROM dating_profiles WHERE guildId = ? AND userId = ?').get(interaction.guildId, interaction.user.id);
        const card = social.profileCardPayload(profile, interaction.user, {
          mode: 'self',
          bannerText: nextEnabled ? '▶️ **Đã bật lại hồ sơ Tinder!**' : '⏸️ **Đã tạm ẩn hồ sơ Tinder** (và gỡ khỏi công khai).'
        });
        return interaction.update(card);
      }
      if (subAction === 'erase_confirm') {
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('dating:selfphoto:erase_do').setLabel('Xác nhận xoá hẳn').setEmoji('🗑️').setStyle(ButtonStyle.Danger)
        );
        return interaction.reply({
          content: '⚠️ Bạn có chắc muốn xoá **toàn bộ hồ sơ, ảnh và lịch sử Match** không? Hành động này không thể hoàn tác.',
          components: [row],
          flags: MessageFlags.Ephemeral
        });
      }
      if (subAction === 'erase_do') {
        await social.unpublishDatingProfile(interaction.guild, interaction.guildId, interaction.user.id);
        social.eraseProfile(interaction.guildId, interaction.user.id);
        return interaction.update({
          content: '✅ Đã xoá toàn bộ hồ sơ Tinder, ảnh và lịch sử Match của bạn khỏi server.',
          components: []
        });
      }
      if (subAction === 'publish') {
        const pub = await social.publishDatingProfile(interaction.guild, interaction.user, { fallbackChannel: interaction.channel });
        if (pub.error === 'BUSY') {
          return interaction.reply({ content: '⏳ Đang xử lý công khai hồ sơ của bạn, vui lòng đợi vài giây!', flags: MessageFlags.Ephemeral });
        }
        if (pub.error === 'NO_CHANNEL') {
          return interaction.reply({ content: '❌ Quản trị viên cần cấu hình kênh bằng `/setup social` trước.', flags: MessageFlags.Ephemeral });
        }
        if (pub.error === 'NO_PROFILE') {
          return interaction.reply({ content: '❌ Hãy tạo/bật hồ sơ 18+ bằng `/tinder profile` trước.', flags: MessageFlags.Ephemeral });
        }
        profile = db.prepare('SELECT * FROM dating_profiles WHERE guildId = ? AND userId = ?').get(interaction.guildId, interaction.user.id);
        const banner = pub.updated
          ? `🔄 Đã cập nhật bài công khai tại <#${pub.channelId}> ([Xem bài](https://discord.com/channels/${interaction.guildId}/${pub.channelId}/${pub.messageId}))!`
          : `📢 Đã công khai hồ sơ lên <#${pub.channelId}> ([Xem bài](https://discord.com/channels/${interaction.guildId}/${pub.channelId}/${pub.messageId}))!`;
        const preview = social.profileCardPayload(profile, interaction.user, { photoIdx: 0, mode: 'self', bannerText: banner });
        return interaction.update(preview);
      }
      if (subAction === 'unpublish') {
        await social.unpublishDatingProfile(interaction.guild, interaction.guildId, interaction.user.id);
        profile = db.prepare('SELECT * FROM dating_profiles WHERE guildId = ? AND userId = ?').get(interaction.guildId, interaction.user.id);
        const preview = social.profileCardPayload(profile, interaction.user, {
          photoIdx: 0,
          mode: 'self',
          bannerText: '🙈 Đã gỡ bài công khai khỏi kênh Tinder.'
        });
        return interaction.update(preview);
      }
      if (subAction === 'del') {
        const photoId = Number(parts[3]);
        social.deleteDatingPhotoById(interaction.guildId, interaction.user.id, photoId);
        const count = social.getDatingPhotos(interaction.guildId, interaction.user.id).length;
        if (profile.isPublished) {
          await social.publishDatingProfile(interaction.guild, interaction.user, { fallbackChannel: interaction.channel }).catch(() => {});
        }
        const banner = count
          ? `🗑️ Đã xoá ảnh! Còn **${count}/${social.MAX_DATING_PHOTOS}** ảnh trong album.`
          : `🗑️ Đã xoá ảnh cuối cùng. Dùng \`/tinder add-photo\` để thêm ảnh mới nhé!`;
        const preview = social.profileCardPayload(profile, interaction.user, { photoIdx: 0, mode: 'self', bannerText: banner });
        return interaction.update(preview);
      }
      if (subAction === 'prev' || subAction === 'next') {
        const curIdx = Number(parts[3] || 0);
        const nextIdx = subAction === 'prev' ? curIdx - 1 : curIdx + 1;
        const preview = social.profileCardPayload(profile, interaction.user, { photoIdx: nextIdx, mode: 'self' });
        return interaction.update(preview);
      }
      return interaction.reply({ content: 'Thao tác không hợp lệ.', flags: MessageFlags.Ephemeral });
    }

    const targetId = parts[2];
    if (!['like', 'superlike', 'pass'].includes(action) || !/^\d{17,20}$/.test(targetId) || targetId === interaction.user.id) {
      return interaction.reply({ content: 'Lựa chọn này không hợp lệ.', flags: MessageFlags.Ephemeral });
    }

    const target = db.prepare('SELECT 1 FROM dating_profiles WHERE guildId = ? AND userId = ? AND age >= 18 AND enabled = 1')
      .get(interaction.guildId, targetId);
    if (!target) {
      return interaction.update({
        components: [new ContainerBuilder().setAccentColor(0xec4899).addTextDisplayComponents(new TextDisplayBuilder().setContent('💔 Hồ sơ này không còn khả dụng.'))],
        files: [],
        flags: MessageFlags.IsComponentsV2
      });
    }

    const swipeAction = action === 'pass' ? 'pass' : 'like';
    const isSuper = action === 'superlike' ? 1 : 0;

    const result = db.transaction(() => {
      const inserted = db.prepare(`INSERT OR IGNORE INTO dating_swipes (guildId, fromUserId, toUserId, action, isSuper, createdAt)
        VALUES (?, ?, ?, ?, ?, ?)`).run(interaction.guildId, interaction.user.id, targetId, swipeAction, isSuper, Date.now()).changes;
      if (!inserted || swipeAction !== 'like') return { matched: false, sentSuper: false };

      const mutual = db.prepare(`SELECT 1 FROM dating_swipes
        WHERE guildId = ? AND fromUserId = ? AND toUserId = ? AND action = 'like'`)
        .get(interaction.guildId, targetId, interaction.user.id);
      if (!mutual) return { matched: false, sentSuper: isSuper === 1 };

      const [userA, userB] = [interaction.user.id, targetId].sort();
      const matched = db.prepare('INSERT OR IGNORE INTO dating_matches (guildId, userA, userB, createdAt) VALUES (?, ?, ?, ?)')
        .run(interaction.guildId, userA, userB, Date.now()).changes > 0;
      return { matched, sentSuper: false };
    })();

    if (result.matched) {
      const other = await client.users.fetch(targetId).catch(() => null);
      await interaction.user.send(`💚 Hai bạn đã cùng thích nhau: <@${targetId}>. Dùng \`/tinder match-chat\` để mở phòng chat riêng!`).catch(() => {});
      await other?.send(`💚 Hai bạn đã cùng thích nhau: <@${interaction.user.id}>. Dùng \`/tinder match-chat\` để mở phòng chat riêng!`).catch(() => {});
    } else if (result.sentSuper) {
      const other = await client.users.fetch(targetId).catch(() => null);
      await other?.send(`⭐ Có người trong **${interaction.guild.name}** vừa **Super Like** hồ sơ Tinder của bạn! Vào lướt \`/tinder discover\` ngay nhé.`).catch(() => {});
    }

    const banner = result.matched
      ? '💚 **MATCH THÀNH CÔNG!** Dùng `/tinder match-chat` để trò chuyện riêng.'
      : action === 'superlike'
        ? '⭐ Đã gửi **Super Like**!'
        : action === 'like'
          ? '💚 Đã gửi lượt thích.'
          : null;
    const payload = await social.browsePayload(interaction, client, banner);
    return interaction.update(payload);
  }
};
