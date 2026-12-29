'use strict';

/**
 * Sự kiện khi GZW Bot được mời vào một server mới (Public Multi-Server Onboarding)
 * Bản quyền thuộc về HQMT • GZW Team
 */
const {
  HOME_GUILD_ID,
  findBestOnboardingChannel,
  buildPublicOnboardingPayload
} = require('../services/publicGuild');
const { syncPrivateCommandsForGuild } = require('../services/commandSync');
const { gzwEmbed, GZW_COLORS } = require('../services/theme');
const { logToStaff } = require('../services/modTools');

module.exports = {
  name: 'guildCreate',
  async execute(guild, client) {
    console.log(`🌐 [PublicBot] Đã gia nhập server mới: "${guild.name}" (${guild.id}) — ${guild.memberCount || 0} thành viên | Tổng: ${client.guilds.cache.size} servers.`);

    // 1) Nếu server mới do chính Chủ Bot sở hữu -> tự đồng bộ lệnh riêng tư (/hqmt)
    await syncPrivateCommandsForGuild(client, guild).catch(() => {});

    // 2) Gửi thiệp chào mừng & hướng dẫn thiết lập nhanh vào server mới
    try {
      const targetCh = findBestOnboardingChannel(guild);
      if (targetCh) {
        const payload = buildPublicOnboardingPayload(guild, client);
        await targetCh.send(payload).catch(() => {});
      }
    } catch { /* bỏ qua nếu thiếu quyền */ }

    // 3) Ghi nhận log êm về Home Guild để Chủ Bot theo dõi số lượng server
    try {
      const home = client.guilds.cache.get(HOME_GUILD_ID);
      if (home && home.id !== guild.id) {
        const owner = await guild.fetchOwner().catch(() => null);
        const embed = gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'GZW Public Network • Server Mới',
          title: `➕ Bot Vừa Vào Server Mới: ${guild.name}`,
          thumbnail: guild.iconURL?.({ size: 256 }) || true,
          fields: [
            { name: '🆔 Guild ID', value: `\`${guild.id}\``, inline: true },
            { name: '👥 Thành viên', value: `\`${(guild.memberCount || 0).toLocaleString('vi-VN')}\``, inline: true },
            { name: '👑 Chủ Server', value: owner ? `<@${owner.id}> (\`${owner.user.tag}\`)` : `\`${guild.ownerId || 'Không rõ'}\``, inline: true },
            { name: '🌐 Tổng mạng lưới', value: `**${client.guilds.cache.size} servers**`, inline: true }
          ],
          footer: 'Bản quyền thuộc về HQMT • GZW Team'
        });
        await logToStaff(home, { embeds: [embed] });
      }
    } catch { /* bỏ qua */ }
  }
};
