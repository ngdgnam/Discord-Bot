'use strict';

const {
  SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  PermissionFlagsBits, MessageFlags
} = require('discord.js');
const social = require('../../services/social');

const TOPIC_CHOICES = Object.entries(social.CONFESSION_TOPICS).map(([value, meta]) => ({
  name: meta.name,
  value
}));

module.exports = {
  group: 'Cộng đồng',
  cooldown: 5,
  data: new SlashCommandBuilder()
    .setName('confession')
    .setDescription('Gửi confession ẩn danh theo chủ đề, trả lời ẩn danh & thống kê')
    .setDMPermission(false)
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
      .setName('stats')
      .setDescription('Xem thống kê confession nổi bật của server'))
    .addSubcommand((sub) => sub
      .setName('panel')
      .setDescription('(Quản trị) Đăng bảng gửi confession nhanh kèm nút bấm')),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    const replyPrivate = (payload) => interaction.reply(
      typeof payload === 'string'
        ? { content: payload, flags: MessageFlags.Ephemeral }
        : { ...payload, flags: MessageFlags.Ephemeral }
    );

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
        return replyPrivate('❌ Chưa cấu hình kênh confession. Hãy yêu cầu quản trị viên chạy `/setup social`.');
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
      const embed = new EmbedBuilder()
        .setColor(0x8b5cf6)
        .setTitle('🕊️ Góc Confession Ẩn Danh')
        .setDescription('Bạn có điều muốn tâm sự, tỏ tình, hỏi đáp hay chia sẻ ẩn danh?\nBấm nút **✉️ Viết Confession** bên dưới (hoặc dùng `/confession send`) — danh tính của bạn luôn được giữ bí mật.')
        .setFooter({ text: 'Hỗ trợ thả ❤️ đồng cảm và trả lời ẩn danh trực tiếp theo từng bài' });
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('confession:open_modal')
          .setLabel('Viết Confession ẩn danh')
          .setEmoji('✉️')
          .setStyle(ButtonStyle.Primary)
      );
      await target.send({ embeds: [embed], components: [row] });
      return replyPrivate(`✅ Đã đăng bảng viết confession tại ${target}.`);
    }
  }
};
