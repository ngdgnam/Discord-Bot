'use strict';

const {
  ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, MessageFlags
} = require('discord.js');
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
              .setLabel('Chủ đề (tâm sự / tình cảm / hài hước / hỏi)')
              .setStyle(TextInputStyle.Short)
              .setValue('Tâm sự')
              .setRequired(false)
              .setMaxLength(30)
          )
        );
        return await interaction.showModal(modal);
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

        const res = await social.postConfession(interaction.guild, {
          content,
          topic,
          anonymous: true
        });
        if (res.error === 'NO_CHANNEL') {
          return interaction.reply({ content: '❌ Chưa cấu hình kênh confession.', flags: MessageFlags.Ephemeral });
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
