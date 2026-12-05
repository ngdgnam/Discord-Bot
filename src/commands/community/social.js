'use strict';

const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const db = require('../../database/db');
const core = require('../../config/core');
const social = require('../../services/social');

module.exports = {
  group: 'Cộng đồng',
  cooldown: 5,
  data: new SlashCommandBuilder()
    .setName('social')
    .setDescription('Hồ sơ tự nguyện, confession và feedback trong server')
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
      .addStringOption((option) => option.setName('noi-dung').setDescription('Nội dung feedback').setRequired(true).setMinLength(5).setMaxLength(1500))),

  async execute(interaction, client) {
    const guildId = interaction.guildId;
    const userId = interaction.user.id;
    const subcommand = interaction.options.getSubcommand();
    const replyPrivate = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });

    if (subcommand === 'profile') {
      social.upsertDatingProfile(guildId, userId, {
        age: interaction.options.getInteger('tuoi'),
        bio: interaction.options.getString('gioi-thieu'),
        lookingFor: interaction.options.getString('tim-kiem')
      });
      return replyPrivate('✅ Hồ sơ đã bật riêng trong server này. Bạn cũng có thể dùng `/tinder profile` để thêm giới tính, sở thích và xem trước thẻ hồ sơ!');
    }

    if (subcommand === 'discover') {
      const settings = social.getSocialSettings(guildId);
      if (!settings) return replyPrivate('Quản trị viên cần cấu hình kênh bằng `/setup social` trước.');
      if (interaction.channelId !== settings.tinderChannelId) {
        return replyPrivate(`Hãy dùng lệnh này trong <#${settings.tinderChannelId}>.`);
      }
      const profile = db.prepare('SELECT 1 FROM dating_profiles WHERE guildId = ? AND userId = ? AND age >= 18 AND enabled = 1').get(guildId, userId);
      if (!profile) return replyPrivate('Tạo hoặc bật hồ sơ bằng `/tinder profile` trước khi khám phá.');
      return interaction.reply({ ...(await social.browsePayload(interaction, client)), flags: MessageFlags.Ephemeral });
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

    if (action === 'browse_btn') {
      const profile = db.prepare('SELECT 1 FROM dating_profiles WHERE guildId = ? AND userId = ? AND age >= 18 AND enabled = 1')
        .get(interaction.guildId, interaction.user.id);
      if (!profile) {
        return interaction.reply({ content: 'Hãy tạo hoặc bật hồ sơ bằng `/tinder profile` trước khi lướt nhé!', flags: MessageFlags.Ephemeral });
      }
      return interaction.reply({ ...(await social.browsePayload(interaction, client)), flags: MessageFlags.Ephemeral });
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

    const targetId = parts[2];
    if (!['like', 'superlike', 'pass'].includes(action) || !/^\d{17,20}$/.test(targetId) || targetId === interaction.user.id) {
      return interaction.reply({ content: 'Lựa chọn này không hợp lệ.', flags: MessageFlags.Ephemeral });
    }

    const target = db.prepare('SELECT 1 FROM dating_profiles WHERE guildId = ? AND userId = ? AND age >= 18 AND enabled = 1')
      .get(interaction.guildId, targetId);
    if (!target) return interaction.update({ content: 'Hồ sơ này không còn khả dụng.', embeds: [], components: [] });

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

    const payload = await social.browsePayload(interaction, client);
    if (result.matched) payload.content = `💚 **MATCH THÀNH CÔNG!** Dùng \`/tinder match-chat\` để trò chuyện riêng. ${payload.content || ''}`;
    else if (action === 'superlike') payload.content = `⭐ Đã gửi **Super Like**! ${payload.content || ''}`;
    else if (action === 'like') payload.content = `💚 Đã gửi lượt thích. ${payload.content || ''}`;
    return interaction.update(payload);
  }
};
