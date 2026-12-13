'use strict';

const {
  ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, EmbedBuilder, PermissionFlagsBits, MessageFlags
} = require('discord.js');
const db = require('../database/db');
const social = require('../services/social');

const isIgnorableRace = (err) => Boolean(err && (err.code === 40060 || err.code === 10062));

module.exports = {
  name: 'interactionCreate',
  async execute(interaction) {
    if (!interaction.guildId) return;
    if (!interaction.isButton() && !interaction.isModalSubmit()) return;
    const id = interaction.customId || '';
    if (!id.startsWith('confession:')) return;

    try {
      if (interaction.isButton() && id === 'confession:open_modal') {
        const modal = new ModalBuilder()
          .setCustomId('confession:sendmodal')
          .setTitle('Gửi Confession Ẩn Danh');

        modal.addComponents(
          new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId('content')
              .setLabel('Nội dung confession của bạn')
              .setStyle(TextInputStyle.Paragraph)
              .setPlaceholder('Chia sẻ tâm sự, câu hỏi hoặc điều bạn muốn nói...')
              .setMinLength(5)
              .setMaxLength(1500)
              .setRequired(true)
          ),
          new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId('topic')
              .setLabel('Chủ đề (tâm sự/tình cảm/học tập/hài/hỏi)')
              .setStyle(TextInputStyle.Short)
              .setValue('Tâm sự')
              .setRequired(false)
              .setMaxLength(30)
          )
        );
        return await interaction.showModal(modal);
      }

      if (interaction.isButton() && id === 'confession:random_btn') {
        const row = social.getRandomConfession(interaction.guildId);
        if (!row) {
          return interaction.reply({ content: '📭 Server chưa có bài confession nào.', flags: MessageFlags.Ephemeral });
        }
        const embed = social.buildConfessionEmbed(row);
        if (row.imageUrl) embed.setImage(row.imageUrl);
        const link = row.messageId ? `https://discord.com/channels/${interaction.guildId}/${row.channelId}/${row.messageId}` : null;
        return interaction.reply({
          content: link ? `🎲 Confession ngẫu nhiên — [Đi tới bài gốc](${link})` : '🎲 Confession ngẫu nhiên:',
          embeds: [embed],
          flags: MessageFlags.Ephemeral
        });
      }

      if (interaction.isButton() && id === 'confession:stats_btn') {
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
        return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      }

      if (interaction.isButton() && id.startsWith('confession:approve:')) {
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages) && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
          return interaction.reply({ content: '❌ Chỉ Quản trị viên / Mod mới được duyệt Confession.', flags: MessageFlags.Ephemeral });
        }
        const confessionId = Number(id.slice('confession:approve:'.length));
        const res = await social.approveConfession(interaction.guild, confessionId, interaction.user);
        if (res.error) {
          return interaction.reply({
            content: res.error === 'ALREADY_DECIDED' ? `ℹ️ Confession này đã được xử lý (${res.status}).` : '❌ Không thể duyệt Confession này.',
            flags: MessageFlags.Ephemeral
          });
        }
        return interaction.update({
          content: `✅ Đã duyệt và đăng **Confession #${res.confession.seq}** tới ${res.channel} bởi <@${interaction.user.id}>.`,
          components: []
        });
      }

      if (interaction.isButton() && id.startsWith('confession:reject:')) {
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages) && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
          return interaction.reply({ content: '❌ Chỉ Quản trị viên / Mod mới được từ chối Confession.', flags: MessageFlags.Ephemeral });
        }
        const confessionId = Number(id.slice('confession:reject:'.length));
        const res = social.rejectConfession(interaction.guildId, confessionId, interaction.user);
        if (res.error) {
          return interaction.reply({
            content: res.error === 'ALREADY_DECIDED' ? `ℹ️ Confession này đã được xử lý (${res.status}).` : '❌ Không tìm thấy Confession này.',
            flags: MessageFlags.Ephemeral
          });
        }
        return interaction.update({
          content: `❌ Đã từ chối **Confession #${res.confession.seq}** bởi <@${interaction.user.id}>.`,
          components: []
        });
      }

      if (interaction.isButton() && id.startsWith('confession:report:')) {
        const confessionId = Number(id.slice('confession:report:'.length));
        const row = db.prepare('SELECT * FROM confessions WHERE id = ? AND guildId = ?').get(confessionId, interaction.guildId);
        if (!row) {
          return interaction.reply({ content: '❌ Không tìm thấy confession này.', flags: MessageFlags.Ephemeral });
        }
        const settings = social.getSocialSettings(interaction.guildId);
        const logChId = settings?.confessionReviewChannelId || settings?.confessionLogChannelId;
        if (logChId) {
          const logCh = await interaction.guild.channels.fetch(logChId).catch(() => null);
          if (logCh?.isTextBased()) {
            const link = row.messageId ? `https://discord.com/channels/${interaction.guildId}/${row.channelId}/${row.messageId}` : '';
            const repEmbed = new EmbedBuilder()
              .setColor(0xef4444)
              .setTitle(`🚨 Báo Cáo Confession #${row.seq}`)
              .setDescription(`Người báo cáo: <@${interaction.user.id}>${link ? `\n[Đi tới bài viết](${link})` : ''}\n\n> ${row.content.slice(0, 500)}`)
              .setTimestamp();
            await logCh.send({ embeds: [repEmbed], allowedMentions: { parse: [] } }).catch(() => {});
          }
        }
        return interaction.reply({
          content: `🚨 Đã ghi nhận báo cáo cho **Confession #${row.seq}** và gửi tới đội ngũ kiểm duyệt!`,
          flags: MessageFlags.Ephemeral
        });
      }

      if (interaction.isButton() && id.startsWith('confession:like:')) {
        const confessionId = Number(id.slice('confession:like:'.length));
        const res = social.toggleConfessionLike(confessionId, interaction.user.id);
        if (!res) {
          return interaction.reply({ content: '❌ Không tìm thấy confession này.', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        return await interaction.update({
          components: social.buildConfessionComponents(res.confession)
        });
      }

      if (interaction.isButton() && id.startsWith('confession:reply:')) {
        const confessionId = Number(id.slice('confession:reply:'.length));
        const modal = new ModalBuilder()
          .setCustomId(`confession:replymodal:${confessionId}`)
          .setTitle('Trả Lời Ẩn Danh');
        modal.addComponents(
          new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId('reply_content')
              .setLabel('Nội dung phản hồi ẩn danh')
              .setStyle(TextInputStyle.Paragraph)
              .setPlaceholder('Viết lời khuyên, đồng cảm hoặc câu trả lời của bạn...')
              .setMinLength(2)
              .setMaxLength(1500)
              .setRequired(true)
          )
        );
        return await interaction.showModal(modal);
      }

      if (interaction.isModalSubmit() && id === 'confession:sendmodal') {
        const content = interaction.fields.getTextInputValue('content').trim();
        const rawTopic = (interaction.fields.getTextInputValue('topic') || '').toLowerCase();
        let topic = 'general';
        if (/tình|crush|yêu|love/.test(rawTopic)) topic = 'love';
        else if (/học|việc|study|work/.test(rawTopic)) topic = 'study_work';
        else if (/hài|vui|meme|funny/.test(rawTopic)) topic = 'funny';
        else if (/hỏi|đáp|question/.test(rawTopic)) topic = 'question';

        if (require('../services/confessionPro').isBanned(interaction.guildId, interaction.user.id)) {
          return interaction.reply({ content: '🚫 Bạn đang bị hạn chế gửi Confession tại máy chủ này.', flags: MessageFlags.Ephemeral });
        }
        const res = await social.postConfession(interaction.guild, {
          content,
          topic,
          anonymous: true
        });
        if (res.error === 'NO_CHANNEL') {
          return interaction.reply({ content: '❌ Chưa cấu hình kênh confession. Quản trị viên hãy chạy `/confession setup`.', flags: MessageFlags.Ephemeral });
        }
        if (res.pending) {
          return interaction.reply({
            content: `⏳ **Confession #${res.confession.seq}** đã gửi vào hàng chờ duyệt của Admin!`,
            flags: MessageFlags.Ephemeral
          });
        }
        return interaction.reply({
          content: `✅ Đã đăng **Confession #${res.confession.seq}** ẩn danh hoàn toàn tại ${res.channel}!`,
          flags: MessageFlags.Ephemeral
        });
      }

      if (interaction.isModalSubmit() && id.startsWith('confession:replymodal:')) {
        const confessionId = Number(id.slice('confession:replymodal:'.length));
        const replyContent = interaction.fields.getTextInputValue('reply_content').trim();
        const res = await social.postConfessionReply(interaction.guild, confessionId, replyContent, { bySeq: false });
        if (res.error) {
          return interaction.reply({ content: '❌ Không thể gửi phản hồi cho confession này.', flags: MessageFlags.Ephemeral });
        }
        return interaction.reply({
          content: `✅ Đã gửi phản hồi ẩn danh vào **Confession #${res.confession.seq}**!`,
          flags: MessageFlags.Ephemeral
        });
      }
    } catch (err) {
      if (isIgnorableRace(err)) return;
      console.error('⚠️  Lỗi confessionInteractions:', err);
      if (!interaction.replied && !interaction.deferred) {
        await interaction.reply({ content: '❌ Có lỗi xảy ra khi xử lý confession.', flags: MessageFlags.Ephemeral }).catch(() => {});
      }
    }
  }
};
