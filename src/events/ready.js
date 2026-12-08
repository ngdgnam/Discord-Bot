const { ActivityType } = require('discord.js');
const { abortStaleMatches } = require('../database/games');
const giveaways = require('../services/giveaways');
const { startBirthdayScheduler } = require('../services/birthdays');
const { runChecks, format } = require('../services/serverCheck');
const { logToStaff } = require('../services/modTools');
const { startVoiceHeartbeat } = require('../database/activity');
const { startDailyPlanScheduler } = require('../services/dailyPlans');
const { startCommerceScheduler } = require('../services/commerce');
const { ensureAntiNukeEnabledForAllGuilds } = require('../services/antinuke');

module.exports = {
  name: 'clientReady',
  once: true,
  execute(client) {
    console.log(`✅ Bot đã đăng nhập thành công: ${client.user.tag}`);
    const aborted = abortStaleMatches();
    if (aborted) console.log(`ℹ️  Đã huỷ ${aborted} trận dang dở từ lần chạy trước (không thưởng).`);
    ensureAntiNukeEnabledForAllGuilds(client);

    // Trì hoãn nhẹ tác vụ nền 1.5s sau khi ready để tránh nghẽn event loop khi user bấm lệnh ngay lúc bot vừa bật lại
    setTimeout(() => {
      require('../services/commandSync').syncCommands(client).catch((err) => {
        console.error(`⚠️  Không tự đăng ký được slash command (lệnh mới có thể chưa hiện trên Discord): ${err.message}. Bạn có thể chạy "npm run deploy" thủ công.`);
      });
      giveaways.startScheduler(client);
      startBirthdayScheduler(client);
      startVoiceHeartbeat(client);
      startDailyPlanScheduler(client);
      startCommerceScheduler(client);
      try {
        require('../services/werewolf').cleanupStaleGames(client).then((cleaned) => {
          if (cleaned) console.log(`ℹ️  Đã dọn ${cleaned} ván/phòng Ma Sói dang dở từ lần chạy trước.`);
        }).catch(() => {});
      } catch { /* bỏ qua */ }
      try {
        require('../services/antinuke').snapshotAllGuilds(client);
      } catch { /* bỏ qua */ }
      try {
        const { ensureTrapPanel } = require('../services/antiScam');
        for (const g of client.guilds.cache.values()) {
          ensureTrapPanel(g).catch(() => {});
        }
      } catch { /* bỏ qua */ }
      try {
        require('../services/updateAnnouncer').checkAndAnnounceUpdate(client).catch((err) => {
          console.error('⚠️  Lỗi báo cập nhật tự động:', err.message);
        });
      } catch { /* bỏ qua */ }
      for (const guild of client.guilds.cache.values()) {
        try {
          const issues = runChecks(guild).filter((x) => x.level === 'error');
          if (issues.length) {
            console.log(`⚠️  [${guild.name}] cấu hình cần chú ý:\n${format(issues)}`);
            logToStaff(guild, { content: `🛡️ **Kiểm tra cấu hình khi khởi động**\n${format(issues)}` });
          }
        } catch (err) { console.error('⚠️  Lỗi kiểm tra cấu hình:', err.message); }
      }
    }, 1500).unref();
    const updatePresence = (step = 0) => {
      if (client.__customPresenceOverride) return;
      const totalMembers = client.guilds.cache.reduce((sum, g) => sum + (g.memberCount || 0), 0);
      const activities = [
        { name: '🌌 Cộng đồng GZW Community • 24/7', type: ActivityType.Watching },
        { name: `✨ ${client.commands.size} lệnh • /help`, type: ActivityType.Playing },
        { name: `👥 ${totalMembers} thành viên • GZW`, type: ActivityType.Watching },
        { name: '🔗 discord.gg/ZmSHyCZPYt', state: '🔗 Tham gia: discord.gg/ZmSHyCZPYt', type: ActivityType.Custom }
      ];
      const current = activities[step % activities.length];
      client.user.setPresence({
        activities: [current],
        status: 'dnd'
      });
    };

    let presenceStep = 0;
    updatePresence(presenceStep);
    setInterval(() => {
      presenceStep = (presenceStep + 1) % 4;
      updatePresence(presenceStep);
    }, 25_000).unref();
  }
};