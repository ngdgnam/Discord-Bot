'use strict';

const {
  SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits, ChannelType, MessageFlags
} = require('discord.js');
const social = require('../../services/social');

const TOPIC_CHOICES = Object.entries(social.CONFESSION_TOPICS).map(([value, meta]) => ({
  name: meta.name,
  value
}));

const TEXT_CHANNELS = [
  ChannelType.GuildText,
  ChannelType.GuildAnnouncement,
  ChannelType.PublicThread,
  ChannelType.PrivateThread
];

module.exports = {
  group: 'Cộng đồng',
  cooldown: 5,
  data: new SlashCommandBuilder()
    .setName('confession')
    .setDescription('Hệ thống Confession 2.0: gửi ẩn danh, duyệt bài, trả lời ẩn danh, ngẫu nhiên & thống kê')
    .setDMPermission(false)
    .addSubcommand((sub) => sub
      .setName('setup')
      .setDescription('(Quản trị) Cấu hình kênh Confession, chế độ duyệt bài & tự đăng bảng')
      .addChannelOption((o) => o.setName('kenh').setDescription('Kênh đăng Confession (mặc định: kênh hiện tại)').addChannelTypes(...TEXT_CHANNELS))
      .addChannelOption((o) => o.setName('kenh-duyet').setDescription('Kênh Admin duyệt Confession trước khi đăng (tuỳ chọn)').addChannelTypes(...TEXT_CHANNELS))
      .addBooleanOption((o) => o.setName('che-do-duyet').setDescription('Bật chế độ Admin duyệt trước khi đăng? (mặc định: Tắt)'))
      .addBooleanOption((o) => o.setName('dang-panel').setDescription('Đăng luôn bảng Viết Confession vào kênh? (mặc định: Có)')))
    .addSubcommand((sub) => sub
      .setName('send')
      .setDescription('Gửi một confession tới kênh confession của server')
      .addStringOption((o) => o.setName('noi-dung').setDescription('Nội dung confession').setRequired(true).setMinLength(5).setMaxLength(1500))
      .addStringOption((o) => o.setName('chu-de').setDescription('Chủ đề confession').addChoices(...TOPIC_CHOICES))
      .addBooleanOption((o) => o.setName('an-danh').setDescription('Gửi ẩn danh hoàn toàn? (mặc định: Có)'))
      .addAttachmentOption((o) => o.setName('anh').setDescription('Đính kèm ảnh minh hoạ (tuỳ chọn)')))
    .addSubcommand((sub) => sub
      .setName('reply')
      .setDescription('Trả lời ẩn danh vào một bài confession theo mã số #')
      .addIntegerOption((o) => o.setName('ma-so').setDescription('Số thứ tự confession (vd: 5)').setRequired(true).setMinValue(1))
      .addStringOption((o) => o.setName('noi-dung').setDescription('Nội dung phản hồi ẩn danh').setRequired(true).setMinLength(2).setMaxLength(1500)))
    .addSubcommand((sub) => sub
      .setName('random')
      .setDescription('Đọc ngẫu nhiên một bài confession cũ trong server'))
    .addSubcommand((sub) => sub
      .setName('stats')
      .setDescription('Xem thống kê confession nổi bật của server'))
    .addSubcommand((sub) => sub
      .setName('panel')
      .setDescription('(Quản trị) Đăng bảng gửi confession nhanh & tự lưu kênh confession')),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    const replyPrivate = (payload) => interaction.reply(
      typeof payload === 'string'
        ? { content: payload, flags: MessageFlags.Ephemeral }
        : { ...payload, flags: MessageFlags.Ephemeral }
    );

    if (sub === 'setup') {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        return replyPrivate('❌ Bạn cần quyền **Quản lý máy chủ** để cấu hình Confession.');
      }
      const targetChannel = interaction.options.getChannel('kenh') || interaction.channel;
      const reviewChannel = interaction.options.getChannel('kenh-duyet');
      const approvalOpt = interaction.options.getBoolean('che-do-duyet');
      const postPanel = interaction.options.getBoolean('dang-panel') ?? true;

      const me = interaction.guild.members.me || await interaction.guild.members.fetchMe().catch(() => null);
      const hasPerm = (ch) => Boolean(
        me?.permissions?.has(PermissionFlagsBits.Administrator)
        || ch?.permissionsFor?.(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])
      );
      if (!hasPerm(targetChannel)) {
        return replyPrivate(`❌ Bot thiếu quyền **Xem kênh / Gửi tin nhắn / Nhúng liên kết** trong ${targetChannel}.`);
      }
      if (reviewChannel && !hasPerm(reviewChannel)) {
        return replyPrivate(`❌ Bot thiếu quyền **Xem kênh / Gửi tin nhắn / Nhúng liên kết** trong kênh duyệt ${reviewChannel}.`);
      }

      const patch = { confessionChannelId: targetChannel.id };
      if (reviewChannel) {
        patch.confessionReviewChannelId = reviewChannel.id;
        patch.confessionApproval = approvalOpt ?? true;
      } else if (approvalOpt !== null) {
        patch.confessionApproval = approvalOpt;
      }

      const saved = social.saveSocialSettings(interaction.guildId, patch);
      let panelPosted = false;
      if (postPanel) {
        panelPosted = await targetChannel.send(social.buildConfessionPanelPayload()).then(() => true).catch(() => false);
      }

      return replyPrivate([
        `✅ **Đã cấu hình Confession thành công!**`,
        `• 🕊️ **Kênh đăng:** <#${saved.confessionChannelId}>`,
        `• 🛡️ **Chế độ duyệt:** ${saved.confessionApproval ? `🟢 Bật (${saved.confessionReviewChannelId ? `<#${saved.confessionReviewChannelId}>` : 'chưa chọn kênh duyệt'})` : '⚪ Tắt (đăng ngay)'}`,
        panelPosted ? `• 📌 Đã đăng bảng **Viết Confession ẩn danh** tại <#${targetChannel.id}>.` : null
      ].filter(Boolean).join('\n'));
    }

    if (sub === 'send') {
      const content = interaction.options.getString('noi-dung', true).trim();
      const topic = interaction.options.getString('chu-de') || 'general';
      const anonymous = interaction.options.getBoolean('an-danh') ?? true;
      const att = interaction.options.getAttachment('anh');
      const imageUrl = att?.contentType?.startsWith('image/') ? att.url : null;
      if (att && !imageUrl) {
        return replyPrivate('❌ Tệp đính kèm phải là hình ảnh hợp lệ.');
      }

      const res = await social.postConfession(interaction.guild, {
        content,
        topic,
        anonymous,
        authorUser: interaction.user,
        imageUrl
      });
      if (res.error === 'NO_CHANNEL') {
        return replyPrivate('❌ Chưa cấu hình kênh confession. Quản trị viên hãy chạy `/confession setup` hoặc `/setup social`.');
      }
      if (res.pending) {
        return replyPrivate(`⏳ **Confession #${res.confession.seq}** đã được gửi vào hàng chờ duyệt của Admin! Bài sẽ xuất hiện tại ${res.channel} ngay khi được duyệt.`);
      }
      return replyPrivate(
        `✅ Đã đăng **Confession #${res.confession.seq}** tại ${res.channel} (${anonymous ? 'ẩn danh hoàn toàn; bot không lưu ID người gửi' : `hiện tên **${interaction.user.username}**`}).`
      );
    }

    if (sub === 'reply') {
      const seq = interaction.options.getInteger('ma-so', true);
      const content = interaction.options.getString('noi-dung', true).trim();
      const res = await social.postConfessionReply(interaction.guild, seq, content, { bySeq: true });
      if (res.error === 'NOT_FOUND') return replyPrivate(`❌ Không tìm thấy Confession **#${seq}**.`);
      if (res.error === 'MESSAGE_MISSING') return replyPrivate(`❌ Tin nhắn gốc của Confession **#${seq}** đã bị xoá hoặc không truy cập được.`);
      return replyPrivate(`✅ Đã gửi phản hồi ẩn danh vào **Confession #${seq}**!`);
    }

    if (sub === 'random') {
      const row = social.getRandomConfession(interaction.guildId);
      if (!row) return replyPrivate('📭 Server chưa có bài confession nào để đọc ngẫu nhiên.');
      const embed = social.buildConfessionEmbed(row);
      if (row.imageUrl) embed.setImage(row.imageUrl);
      const link = row.messageId ? `https://discord.com/channels/${interaction.guildId}/${row.channelId}/${row.messageId}` : null;
      return interaction.reply({
        content: link ? `🎲 Confession ngẫu nhiên — [Đi tới bài gốc](${link})` : '🎲 Confession ngẫu nhiên:',
        embeds: [embed]
      });
    }

    if (sub === 'stats') {
      const st = social.getConfessionStats(interaction.guildId);
      const topicLines = st.byTopic.length
        ? st.byTopic.map((t) => `${social.CONFESSION_TOPICS[t.topic]?.name || t.topic}: **${t.n}**`).join(' · ')
        : '_Chưa có bài viết_';
      const embed = new EmbedBuilder()
        .setColor(0x8b5cf6)
        .setTitle('🕊️ Thống kê Confession Server')
        .addFields(
          { name: '📝 Tổng số bài', value: `**${st.total}**`, inline: true },
          { name: '❤️ Tổng đồng cảm', value: `**${st.likes}**`, inline: true },
          { name: '💬 Tổng phản hồi', value: `**${st.replies}**`, inline: true },
          { name: '🏷️ Theo chủ đề', value: topicLines, inline: false }
        );
      if (st.top) {
        embed.addFields({
          name: `🔥 Nổi bật nhất: Confession #${st.top.seq} (${st.top.likesCount} ❤️ · ${st.top.repliesCount} 💬)`,
          value: `> ${st.top.content.slice(0, 200)}${st.top.content.length > 200 ? '…' : ''}`,
          inline: false
        });
      }
      return interaction.reply({ embeds: [embed] });
    }

    if (sub === 'panel') {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        return replyPrivate('❌ Bạn cần quyền **Quản lý máy chủ** để đăng bảng confession.');
      }
      const ch = await social.resolveConfessionChannel(interaction.guild);
      const target = ch || interaction.channel;
      if (!ch) {
        social.saveSocialSettings(interaction.guildId, { confessionChannelId: target.id });
      }
      await target.send(social.buildConfessionPanelPayload());
      return replyPrivate(`✅ Đã đăng bảng viết confession tại ${target}${!ch ? ' (và tự lưu làm kênh Confession mặc định)' : ''}.`);
    }
  }
};
