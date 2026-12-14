'use strict';

const {
  SlashCommandBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  AttachmentBuilder,
  MessageFlags
} = require('discord.js');
const nm = require('../../services/nekoMaySystems');
const { GZW_COLORS, gzwDivider, gzwEmbed } = require('../../services/theme');

module.exports = {
  group: 'Giải trí',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('avatar')
    .setDescription('Studio Ảnh & Avatar GZW: Xem Avatar/Banner HD, Check-var, Soi thần thái & Xoá nền ảnh RMBG')
    .setDMPermission(false)
    .addSubcommand((s) => s.setName('view').setDescription('Xem ảnh đại diện gốc, ảnh riêng trong Server & Banner HD của thành viên')
      .addUserOption((o) => o.setName('user').setDescription('Thành viên (mặc định là bạn)')))
    .addSubcommand((s) => s.setName('check-var').setDescription('Check-var hồ sơ & ảnh đại diện: tuổi tài khoản, ngày vào server, avatar gốc vs server')
      .addUserOption((o) => o.setName('user').setDescription('Thành viên cần check-var (mặc định là bạn)')))
    .addSubcommand((s) => s.setName('soi').setDescription('Ngắm & chấm điểm thần thái Avatar (nhận diện GIF/Anime, màu năng lượng & lời bình)')
      .addUserOption((o) => o.setName('user').setDescription('Thành viên muốn soi avatar (mặc định là bạn)')))
    .addSubcommand((s) => s.setName('rmbg').setDescription('Xoá nền ảnh tự động (Remove Background) xuất file PNG trong suốt miễn phí!')
      .addAttachmentOption((o) => o.setName('anh').setDescription('Ảnh muốn xoá nền (bỏ trống = tách nền Avatar của bạn/user)'))
      .addUserOption((o) => o.setName('user').setDescription('Hoặc chọn thành viên để tách nền Avatar của họ'))),

  async execute(interaction, client) {
    const sub = interaction.options?.getSubcommand?.(false) || 'view';
    const target = interaction.options?.getUser?.('user') || interaction.user;
    const member = interaction.guild
      ? (interaction.guild.members.cache.get(target.id) || await interaction.guild.members.fetch(target.id).catch(() => null))
      : null;

    if (sub === 'view') {
      const globalAv = target.displayAvatarURL({ size: 1024 });
      const serverAv = member ? member.displayAvatarURL({ size: 1024 }) : globalAv;
      const fetchedUser = await client?.users?.fetch?.(target.id, { force: true }).catch(() => target) || target;
      const bannerUrl = fetchedUser.bannerURL?.({ size: 1024 }) || null;

      const embed = gzwEmbed(client, {
        color: member?.displayColor || GZW_COLORS.primary,
        section: 'Visual Studio • Ảnh Đại Diện HD',
        title: `🖼️ Ảnh Đại Diện — ${member?.displayName || target.username}`,
        description: [
          `🔗 **[Tải Avatar Gốc](${globalAv})**`
            + (serverAv !== globalAv ? ` · **[Tải Avatar Server](${serverAv})**` : '')
            + (bannerUrl ? ` · **[Tải Banner HD](${bannerUrl})**` : '')
        ].join(''),
        image: serverAv
      });

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setLabel('Mở Ảnh Gốc 1024px').setEmoji('🔗').setStyle(ButtonStyle.Link).setURL(serverAv)
      );
      if (bannerUrl) {
        row.addComponents(new ButtonBuilder().setLabel('Mở Banner HD').setEmoji('🏞️').setStyle(ButtonStyle.Link).setURL(bannerUrl));
      }
      return interaction.reply({ embeds: [embed], components: [row] });
    }

    if (sub === 'check-var') {
      const createdSec = Math.floor((target.createdTimestamp || Date.now()) / 1000);
      const joinedSec = member?.joinedTimestamp ? Math.floor(member.joinedTimestamp / 1000) : null;
      const ageDays = Math.max(0, Math.floor((Date.now() - (target.createdTimestamp || Date.now())) / 86_400_000));
      const globalAv = target.displayAvatarURL({ size: 1024 });
      const serverAv = member ? member.displayAvatarURL({ size: 1024 }) : globalAv;
      const diffAv = serverAv !== globalAv;
      const trustBadge = ageDays >= 365
        ? '🟢 **Độ uy tín cao** (Tài khoản lâu năm ≥ 1 năm)'
        : ageDays >= 30
          ? '🟡 **Bình thường** (Tài khoản trên 30 ngày)'
          : '🔴 **Tài khoản mới tạo** (< 30 ngày — cần lưu ý khi giao dịch)';

      const embed = gzwEmbed(client, {
        color: ageDays >= 365 ? GZW_COLORS.success : ageDays >= 30 ? GZW_COLORS.info : GZW_COLORS.warning,
        section: 'Check-Var Hồ Sơ & Avatar',
        title: `🕵️ Hồ Sơ Check-Var — ${target.username}`,
        thumbnail: globalAv,
        image: diffAv ? serverAv : globalAv,
        description: [
          `> ${trustBadge}`,
          '',
          `👤 **Thành viên:** <@${target.id}> (\`${target.id}\`)`,
          `📅 **Ngày tạo Discord:** <t:${createdSec}:D> (<t:${createdSec}:R> · \`${ageDays}\` ngày tuổi)`,
          joinedSec ? `📥 **Gia nhập Server:** <t:${joinedSec}:D> (<t:${joinedSec}:R>)` : '📥 **Gia nhập Server:** *Không rõ*',
          `🎭 **Khác biệt Avatar:** ${diffAv ? '⚠️ **Đang dùng Avatar Server khác với Avatar gốc!** *(Ảnh nhỏ = gốc, ảnh lớn = server)*' : '✅ Dùng chung 1 Avatar đồng nhất'}`,
          member?.roles?.highest ? `🏅 **Role cao nhất:** <@&${member.roles.highest.id}>` : '',
          '',
          gzwDivider('GZW CHECK-VAR')
        ].filter(Boolean).join('\n')
      });
      return interaction.reply({ embeds: [embed], allowedMentions: { parse: [] } });
    }

    if (sub === 'soi') {
      const info = nm.analyzeAvatarSoi(target, member);
      const statusText = member?.presence?.status
        ? ({ online: '🟢 Trực tuyến', idle: '🌙 Chờ', dnd: '⛔ Không làm phiền', offline: '⚫ Ngoại tuyến' }[member.presence.status] || '✨ Bí ẩn')
        : '✨ Hoạt động trong GZW';

      const embed = gzwEmbed(client, {
        color: GZW_COLORS.primary,
        section: 'Góc Thẩm Mỹ • Soi Thần Thái Avatar',
        title: `✨ Ngắm Avatar Của ${member?.displayName || target.username}`,
        thumbnail: info.avUrl,
        description: [
          `> *“${info.aura.vibe}”*`,
          '',
          `👑 **Phong cách:** **${info.aura.style}**`,
          `🎨 ** Sắc thái năng lượng:** \`${info.aura.color}\``,
          `📸 **Định dạng ảnh:** ${info.formatLabel}`,
          `📡 **Trạng thái:** ${statusText}`,
          `💯 **Điểm cuốn hút GZW:** **\`${info.score}/100\`** ⭐`
        ].join('\n')
      });
      return interaction.reply({ embeds: [embed] });
    }

    if (sub === 'rmbg') {
      const att = interaction.options.getAttachment('anh');
      if (att && att.contentType && !att.contentType.startsWith('image/')) {
        return interaction.reply({ content: '❌ Tệp tải lên phải là định dạng hình ảnh (PNG, JPG, WebP).', flags: MessageFlags.Ephemeral });
      }
      const sourceUrl = att ? att.url : (member || target).displayAvatarURL({ extension: 'png', size: 512 });

      await interaction.deferReply();
      try {
        const res = await nm.removeImageBackground(sourceUrl);
        const file = new AttachmentBuilder(res.buffer, { name: 'gzw-rmbg.png' });
        const embed = gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'Visual Studio • Xoá Nền Ảnh (RMBG)',
          title: '✂️ Đã Tách Nền Ảnh Thành Công!',
          description: [
            `⚙️ **Công nghệ xử lý:** \`${res.engine}\``,
            `🎨 **Phông nền đã tách:** \`${res.bgColorHex}\` → **PNG Trong Suốt (Transparent)**`,
            '💡 *Bấm vào ảnh bên dưới và chọn **Mở bản gốc / Lưu ảnh** để lấy file PNG không nền!*'
          ].join('\n'),
          image: 'attachment://gzw-rmbg.png'
        });
        return interaction.editReply({ embeds: [embed], files: [file] });
      } catch (err) {
        return interaction.editReply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.danger,
            section: 'Visual Studio • Xoá Nền Ảnh',
            title: '❌ Không Thể Xử Lý Ảnh Này',
            description: `Chi tiết: \`${String(err.message || err).slice(0, 180)}\``
          })]
        });
      }
    }
  }
};
