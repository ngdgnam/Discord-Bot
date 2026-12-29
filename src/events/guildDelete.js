'use strict';

/**
 * Sự kiện khi GZW Bot rời khỏi một server (Public Multi-Server Monitor)
 * Bản quyền thuộc về HQMT • GZW Team
 */
const { HOME_GUILD_ID } = require('../services/publicGuild');
const { gzwEmbed, GZW_COLORS } = require('../services/theme');
const { logToStaff } = require('../services/modTools');

module.exports = {
  name: 'guildDelete',
  async execute(guild, client) {
    if (!guild?.id) return;
    console.log(`📤 [PublicBot] Đã rời server: "${guild.name || guild.id}" (${guild.id}) | Còn lại: ${client.guilds.cache.size} servers.`);

    try {
      const home = client.guilds.cache.get(HOME_GUILD_ID);
      if (home && home.id !== guild.id) {
        const embed = gzwEmbed(client, {
          color: GZW_COLORS.warning,
          section: 'GZW Public Network • Rời Server',
          title: `➖ Bot Đã Rời Server: ${guild.name || guild.id}`,
          fields: [
            { name: '🆔 Guild ID', value: `\`${guild.id}\``, inline: true },
            { name: '👥 Thành viên', value: `\`${(guild.memberCount || 0).toLocaleString('vi-VN')}\``, inline: true },
            { name: '🌐 Còn lại', value: `**${client.guilds.cache.size} servers**`, inline: true }
          ],
          footer: 'Bản quyền thuộc về HQMT • GZW Team'
        });
        await logToStaff(home, { embeds: [embed] });
      }
    } catch { /* bỏ qua */ }
  }
};
