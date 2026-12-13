'use strict';

const { MessageFlags } = require('discord.js');
const ar = require('../services/autoresponder');

module.exports = {
  name: 'interactionCreate',
  async execute(interaction) {
    if (!interaction.isButton() || !interaction.inGuild() || !interaction.customId?.startsWith('btnresp:')) return;

    const parts = interaction.customId.split(':');
    const btnId = Number(parts[1]);
    const lockedInvokerId = parts[2] || null;

    if (lockedInvokerId && lockedInvokerId !== interaction.user.id) {
      return interaction.reply({
        content: '🔒 Nút này chỉ dành riêng cho người đã gọi tin nhắn gốc!',
        flags: MessageFlags.Ephemeral
      });
    }

    const rec = ar.getButtonById(btnId);
    if (!rec || rec.guildId !== interaction.guildId) {
      return interaction.reply({
        content: '⚠️ Nút phản hồi này không còn tồn tại.',
        flags: MessageFlags.Ephemeral
      });
    }

    if (rec.requiredRoleId && !interaction.member?.roles?.cache?.has(rec.requiredRoleId)) {
      return interaction.reply({
        content: `🔒 Bạn cần có vai trò <@&${rec.requiredRoleId}> để bấm nút này!`,
        flags: MessageFlags.Ephemeral
      });
    }

    const ctx = {
      user: interaction.user,
      member: interaction.member,
      guild: interaction.guild,
      channel: interaction.channel
    };
    const payload = { flags: MessageFlags.Ephemeral };
    if (rec.replyText) payload.content = ar.applyVars(rec.replyText, ctx).slice(0, 2000);
    if (rec.embedName) {
      const embRec = ar.getEmbed(interaction.guildId, rec.embedName);
      const built = ar.renderCustomEmbed(embRec, ctx);
      if (built) payload.embeds = [built];
    }
    if (!payload.content && !payload.embeds?.length) {
      payload.content = '✅ Đã ghi nhận lượt bấm nút!';
    }

    return interaction.reply(payload).catch(() => {});
  }
};
