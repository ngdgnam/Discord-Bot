'use strict';

const { MessageFlags } = require('discord.js');
const globalChat = require('../services/globalChat');
const { isSuper } = require('../services/superAdmin');

const OWNER_ID = '1015763488938938388';
const isIgnorableRace = (err) => Boolean(err && (err.code === 40060 || err.code === 10062));

module.exports = {
  name: 'interactionCreate',
  async execute(interaction, client) {
    if (!interaction.isButton()) return;
    const id = interaction.customId || '';
    if (!id.startsWith('gchat:')) return;

    try {
      if (interaction.user.id !== OWNER_ID && !isSuper(interaction.user.id)) {
        return interaction.reply({ content: '❌ Chỉ Admin Bot mới có quyền xét duyệt Chat Thế Giới.', flags: MessageFlags.Ephemeral });
      }
      const [, action, targetGuildId] = id.split(':');
      if (action === 'ban') {
        globalChat.banGuild(targetGuildId, interaction.user.id, 'Cấm từ bảng xét duyệt');
        return interaction.update({ content: `🚫 Đã cấm máy chủ \`${targetGuildId}\` khỏi Chat Thế Giới.`, components: [] });
      }
      const approve = action === 'approve';
      const decided = globalChat.decideGuild(targetGuildId, approve, interaction.user.id);
      if (!decided) {
        return interaction.reply({ content: '⚠️ Yêu cầu này không còn tồn tại.', flags: MessageFlags.Ephemeral });
      }
      if (approve) {
        const ch = client.channels.cache.get(decided.channelId) || await client.channels.fetch(decided.channelId).catch(() => null);
        if (ch?.isTextBased()) {
          ch.send('🌐 **Kết nối thành công!** Kênh này đã chính thức tham gia mạng lưới **GZW Chat Thế Giới**!').catch(() => {});
        }
      }
      return interaction.update({
        content: approve
          ? `✅ Đã **duyệt** máy chủ **${decided.guildName}** (\`${targetGuildId}\`) tham gia Chat Thế Giới!`
          : `✖️ Đã **từ chối** yêu cầu kết nối của máy chủ **${decided.guildName}** (\`${targetGuildId}\`).`,
        components: []
      });
    } catch (err) {
      if (isIgnorableRace(err)) return;
      console.error('[globalChatInteractions] Lỗi:', err);
    }
  }
};
