'use strict';

const {
  SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  PermissionFlagsBits, MessageFlags
} = require('discord.js');
const db = require('../../database/db');
const social = require('../../services/social');

module.exports = {
  group: 'Cộng đồng',
  cooldown: 4,
  data: new SlashCommandBuilder()
    .setName('tinder')
    .setDescription('Ghép đôi 18+: tạo hồ sơ, lọc giới tính, Super Like, xem Match & chat riêng')
    .setDMPermission(false)
    .addSubcommand((sub) => sub
      .setName('profile')
      .setDescription('Tạo/cập nhật hồ sơ Tinder; chỉ dành cho người từ 18 tuổi')
      .addIntegerOption((o) => o.setName('tuoi').setDescription('Xác nhận tuổi của bạn (18+)').setRequired(true).setMinValue(18).setMaxValue(99))
      .addStringOption((o) => o.setName('gioi-thieu').setDescription('Giới thiệu bản thân ngắn gọn').setRequired(true).setMinLength(10).setMaxLength(300))
      .addStringOption((o) => o.setName('tim-kiem').setDescription('Bạn đang tìm kiếm điều gì?').setRequired(true).addChoices(...social.INTENTS))
      .addStringOption((o) => o.setName('gioi-tinh').setDescription('Giới tính của bạn').addChoices(...social.GENDERS))
      .addStringOption((o) => o.setName('uu-tien').setDescription('Bạn muốn xem hồ sơ của ai?').addChoices(...social.PREFERENCES))
      .addStringOption((o) => o.setName('so-thich').setDescription('Sở thích cách nhau bởi dấu phẩy (vd: Game, Nhạc, Cà phê)').setMaxLength(120))
      .addStringOption((o) => o.setName('biet-danh').setDescription('Tên hiển thị trên thẻ Tinder (tuỳ chọn)').setMaxLength(40)))
    .addSubcommand((sub) => sub
      .setName('discover')
      .setDescription('Lướt khám phá hồ sơ phù hợp trong kênh Tinder'))
    .addSubcommand((sub) => sub
      .setName('matches')
      .setDescription('Xem danh sách những người bạn đã Match & mở chat riêng'))
    .addSubcommand((sub) => sub
      .setName('likes')
      .setDescription('Xem có bao nhiêu người đang thầm thích / Super Like bạn'))
    .addSubcommand((sub) => sub
      .setName('random')
      .setDescription('Vào/rời hàng chờ ghép đôi ngẫu nhiên'))
    .addSubcommand((sub) => sub
      .setName('match-chat')
      .setDescription('Mở lại private chat với người bạn đã match')
      .addUserOption((o) => o.setName('nguoi').setDescription('Người đã match với bạn').setRequired(true)))
    .addSubcommand((sub) => sub
      .setName('reset-passes')
      .setDescription('Làm mới các hồ sơ bạn đã bỏ qua để lướt lại từ đầu'))
    .addSubcommand((sub) => sub
      .setName('pause')
      .setDescription('Tạm ẩn hồ sơ Tinder của bạn'))
    .addSubcommand((sub) => sub
      .setName('erase')
      .setDescription('Xoá toàn bộ hồ sơ, lượt thích và lịch sử ghép đôi của bạn'))
    .addSubcommand((sub) => sub
      .setName('panel')
      .setDescription('(Quản trị) Đăng bảng giới thiệu & nút lướt Tinder nhanh trong kênh')),

  async execute(interaction, client) {
    const guildId = interaction.guildId;
    const userId = interaction.user.id;
    const sub = interaction.options.getSubcommand();
    const replyPrivate = (payload) => interaction.reply(
      typeof payload === 'string'
        ? { content: payload, flags: MessageFlags.Ephemeral }
        : { ...payload, flags: MessageFlags.Ephemeral }
    );

    if (sub === 'profile') {
      const profile = social.upsertDatingProfile(guildId, userId, {
        age: interaction.options.getInteger('tuoi', true),
        bio: interaction.options.getString('gioi-thieu', true),
        lookingFor: interaction.options.getString('tim-kiem', true),
        gender: interaction.options.getString('gioi-tinh') || 'other',
        preference: interaction.options.getString('uu-tien') || 'all',
        interests: interaction.options.getString('so-thich') || '',
        nickname: interaction.options.getString('biet-danh')
      });
      return replyPrivate({
        content: '✅ **Hồ sơ Tinder đã được bật!** Xem trước thẻ hồ sơ của bạn bên dưới (tuổi chỉ là tự xác nhận). Dùng `/tinder discover` để bắt đầu lướt!',
        embeds: [social.profileEmbed(profile, interaction.user)]
      });
    }

    if (sub === 'discover') {
      const settings = social.getSocialSettings(guildId);
      if (!settings) return replyPrivate('Quản trị viên cần cấu hình kênh bằng `/setup social` trước.');
      if (interaction.channelId !== settings.tinderChannelId) {
        return replyPrivate(`Hãy dùng lệnh này trong <#${settings.tinderChannelId}>.`);
      }
      const profile = db.prepare('SELECT 1 FROM dating_profiles WHERE guildId = ? AND userId = ? AND age >= 18 AND enabled = 1')
        .get(guildId, userId);
      if (!profile) return replyPrivate('Hãy tạo hoặc bật hồ sơ bằng `/tinder profile` trước khi khám phá.');
      return replyPrivate(await social.browsePayload(interaction, client));
    }

    if (sub === 'matches') {
      const matches = social.listMatches(guildId, userId);
      if (!matches.length) {
        return replyPrivate('💔 Bạn chưa có lượt Match nào trong server. Hãy dùng `/tinder discover` hoặc `/tinder random` để tìm người phù hợp!');
      }
      const lines = matches.map((m, idx) => {
        const chatNote = m.threadId ? ` — [💬 Mở chat](https://discord.com/channels/${guildId}/${m.threadId})` : ' — _Chưa mở chat (`/tinder match-chat`)_';
        return `${idx + 1}. <@${m.otherUserId}> · match <t:${Math.floor(m.createdAt / 1000)}:R>${chatNote}`;
      });
      const embed = new EmbedBuilder()
        .setColor(0xec4899)
        .setTitle(`💘 Danh sách Match của bạn (${matches.length})`)
        .setDescription(lines.join('\n').slice(0, 4000));
      return replyPrivate({ embeds: [embed], allowedMentions: { parse: [] } });
    }

    if (sub === 'likes') {
      const hints = social.listIncomingLikeHints(guildId, userId);
      if (!hints.length) {
        return replyPrivate('💌 Chưa có ai đang chờ match với bạn lúc này. Hãy cập nhật `/tinder profile` thật cuốn hút nhé!');
      }
      const supers = hints.filter((h) => h.isSuper).length;
      const lines = hints.map((h, i) => {
        const tag = h.isSuper ? '⭐ **Super Like**' : '💚 Thích';
        const g = social.genderLabels[h.gender] || 'Khác';
        const ints = h.interests ? ` · ✨ ${h.interests}` : '';
        return `${i + 1}. ${tag} · ${g}, ${h.age} tuổi${ints}`;
      });
      const embed = new EmbedBuilder()
        .setColor(0xf43f5e)
        .setTitle(`💖 Có ${hints.length} người đang thầm thích bạn!`)
        .setDescription([
          supers ? `🌟 Trong đó có **${supers} Super Like** dành riêng cho bạn!` : null,
          'Danh tính được giữ bí mật cho đến khi bạn cũng thích lại họ qua `/tinder discover`:',
          '',
          ...lines
        ].filter((x) => x !== null).join('\n').slice(0, 4000));
      return replyPrivate({ embeds: [embed] });
    }

    if (sub === 'random') {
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
        return replyPrivate({ content: `💚 Đã ghép đôi thành công${other ? ` với **${other.username}**` : ''}.`, components: [row] });
      }
      await other?.send('💚 Bạn đã được ghép đôi với một thành viên đang tìm kết nối. Chat riêng chưa mở được; hãy thử lại bằng `/tinder match-chat`.').catch(() => {});
      return replyPrivate(`💚 Đã ghép đôi${other ? ` với **${other.username}**` : ''}, nhưng ${chat.error || 'chat riêng chưa mở được'}`);
    }

    if (sub === 'match-chat') {
      const other = interaction.options.getUser('nguoi', true);
      if (other.id === userId) return replyPrivate('Hãy chọn người đã match với bạn.');
      const chat = await social.createMatchChat(guildId, userId, other.id, client);
      if (!chat.threadId) return replyPrivate(chat.error || 'Không thể mở chat riêng lúc này.');
      return replyPrivate({ content: 'Chat riêng của hai bạn đã sẵn sàng:', components: [social.chatLinkRow(guildId, chat.threadId)] });
    }

    if (sub === 'reset-passes') {
      const count = social.resetPasses(guildId, userId);
      return replyPrivate(count
        ? `🔄 Đã làm mới **${count}** hồ sơ bạn từng bỏ qua. Dùng \`/tinder discover\` để lướt lại nhé!`
        : 'ℹ️ Bạn chưa bỏ qua hồ sơ nào.');
    }

    if (sub === 'pause') {
      const changed = social.pauseProfile(guildId, userId);
      return replyPrivate(changed ? '✅ Hồ sơ Tinder đã được tạm ẩn.' : 'Bạn chưa có hồ sơ Tinder.');
    }

    if (sub === 'erase') {
      const changed = social.eraseProfile(guildId, userId);
      return replyPrivate(changed ? '✅ Hồ sơ, lượt thích/bỏ qua và kết nối đã được xóa khỏi server này.' : 'Bạn chưa có hồ sơ Tinder.');
    }

    if (sub === 'panel') {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        return replyPrivate('❌ Bạn cần quyền **Quản lý máy chủ** để đăng bảng Tinder.');
      }
      const settings = social.getSocialSettings(guildId);
      const target = settings?.tinderChannelId
        ? (await interaction.guild.channels.fetch(settings.tinderChannelId).catch(() => null)) || interaction.channel
        : interaction.channel;
      const embed = new EmbedBuilder()
        .setColor(0xec4899)
        .setTitle('💘 Khu Vực Ghép Đôi Tinder 18+')
        .setDescription([
          '• Dùng `/tinder profile` để tạo hồ sơ, chọn giới tính, đối tượng ưu tiên và sở thích.',
          '• Bấm **🔥 Lướt Tinder ngay** bên dưới (hoặc `/tinder discover`) để xem % hợp gu, Thích / Super Like!',
          '• Dùng `/tinder matches` và `/tinder likes` để xem người đã match hoặc đang thầm thích bạn.'
        ].join('\n'));
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('dating:browse_btn').setLabel('Lướt Tinder ngay').setEmoji('🔥').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('dating:likes_btn').setLabel('Ai đang thích mình?').setEmoji('💖').setStyle(ButtonStyle.Secondary)
      );
      await target.send({ embeds: [embed], components: [row] });
      return replyPrivate(`✅ Đã đăng bảng Tinder tại ${target}.`);
    }
  }
};
