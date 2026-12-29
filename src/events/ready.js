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

let commandSyncService = null;
try {
  commandSyncService = require('../services/commandSync');
} catch {
  // Bỏ qua nếu file đang được cập nhật trên đĩa; sẽ thử nạp lại trong setTimeout với try/catch
}

module.exports = {
  name: 'clientReady',
  once: true,
  execute(client) {
    console.log(`✅ Bot đã đăng nhập thành công: ${client.user.tag}`);
    const aborted = abortStaleMatches();
    if (aborted) console.log(`ℹ️  Đã huỷ ${aborted} trận dang dở từ lần chạy trước (không thưởng).`);
    ensureAntiNukeEnabledForAllGuilds(client);
    try { require('../services/serverLogs').attach(client); } catch (err) { console.error('⚠️  Lỗi gắn serverLogs:', err.message); }
    try { require('../services/serverStats').startScheduler(client); } catch (err) { console.error('⚠️  Lỗi bật serverStats:', err.message); }

    // Chuẩn bị sẵn yt-dlp/ffmpeg & kết nối động cơ Lavalink v4 từ xa (vượt hoàn toàn chặn IP YouTube của VPS)
    try {
      require('../services/lavalink').attach(client);
    } catch (err) {
      console.error('⚠️  Lỗi gắn GZW Lavalink v4:', err?.message || err);
    }
    try {
      require('../services/music').warmup().catch(() => {});
    } catch { /* bỏ qua */ }

    // Khôi phục ngay lập tức các phiên nhạc đang phát trước khi restart (vào lại voice & phát tiếp đúng giây đang dở)
    try {
      require('../services/music').restoreMusicSessions(client).catch((err) => {
        console.error('⚠️  Lỗi khôi phục phiên nhạc:', err.message);
      });
    } catch { /* bỏ qua */ }

    // Khởi động hệ thống Treo Voice 24/7 siêu bền bỉ & Hệ thống Phân Thân Nghe Nhạc (Music Clones)
    try {
      require('../services/voice247').startVoice247Scheduler(client);
    } catch (err) {
      console.error('⚠️  Lỗi khởi động Voice 24/7:', err?.message || err);
    }
    try {
      require('../services/musicClones').startMusicClones(client).catch((err) => {
        console.error('⚠️  Lỗi khởi động Phân Thân Music:', err?.message || err);
      });
    } catch { /* bỏ qua */ }

    // Đồng bộ ngay lập tức toàn bộ hệ thống đang chạy (Counting, Giveaway, TempVoice, ServerStats, Jail) để tránh lệch trạng thái sau restart
    try {
      require('../services/bootSync').syncAllActiveSystems(client).catch((err) => {
        console.error('⚠️  Lỗi bootSync:', err.message);
      });
    } catch { /* bỏ qua */ }

    // Trì hoãn nhẹ tác vụ nền 1.5s sau khi ready để tránh nghẽn event loop khi user bấm lệnh ngay lúc bot vừa bật lại
    setTimeout(async () => {
      let cmdSyncLabel = 'sẵn sàng';
      try {
        const syncMod = commandSyncService || require('../services/commandSync');
        const syncRes = await syncMod.syncCommands(client);
        if (syncRes?.status === 'synced') cmdSyncLabel = 'vừa cập nhật mới';
        else if (syncRes?.status === 'unchanged') cmdSyncLabel = 'đã đồng bộ';
        else if (syncRes?.status === 'disabled') cmdSyncLabel = 'tắt auto-deploy';
      } catch (err) {
        cmdSyncLabel = 'dùng bản đã đăng ký';
        console.error(`⚠️  Không tự đăng ký được slash command (lệnh mới có thể chưa hiện trên Discord): ${err.message}. Bạn có thể chạy "npm run deploy" thủ công.`);
      }
      try { require('../services/catchUp').start(client); } catch (err) { console.error('⚠️  Không bật được đồng bộ bù:', err.message); }
      giveaways.startScheduler(client);
      startBirthdayScheduler(client);
      startVoiceHeartbeat(client);
      try { require('../services/nekoMaySystems').startDailyGreetingScheduler(client); } catch { /* lịch chúc ngày tự động */ }
      try {
        const rec = require('../database/economy').recoverQuestsOnBoot();
        if (rec.recoveredQuests > 0) {
          console.log(`🔄 [quest] Đã tự động hồi phục & đồng bộ ${rec.recoveredQuests} nhiệm vụ cho ${rec.usersChecked} thành viên.`);
        }
      } catch (err) { console.error('⚠️  Lỗi khôi phục quest:', err.message); }
      startDailyPlanScheduler(client);
      startCommerceScheduler(client);
      try { require('../services/discordQuestNotify').startScheduler(client); } catch (err) { console.error('⚠️  Lỗi bật discordQuestNotify:', err.message); }
      try { require('../services/geminiChat').startModelSyncScheduler(); } catch (err) { console.error('⚠️  Lỗi bật geminiChat sync:', err.message); }
      try { require('../services/levelingPro').startVoiceXpScheduler(client); } catch (err) { console.error('⚠️  Lỗi bật Voice XP:', err.message); }
      try { require('../services/receptionist').startDailyResetScheduler(); } catch (err) { console.error('⚠️  Lỗi bật lịch reset Lễ Tân:', err.message); }
      try {
        require('../services/werewolf').cleanupStaleGames(client).then((cleaned) => {
          if (cleaned) console.log(`ℹ️  Đã dọn ${cleaned} ván/phòng Ma Sói dang dở từ lần chạy trước.`);
        }).catch(() => {});
      } catch { /* bỏ qua */ }
      try {
        require('../services/tempVoice').cleanupStaleTempVoices(client).then((cleaned) => {
          if (cleaned) console.log(`ℹ️  [TempVoice] Đã dọn ${cleaned} phòng voice tạm thời trống/cũ từ lần chạy trước.`);
        }).catch(() => {});
      } catch { /* bỏ qua */ }
      try {
        require('../services/antinuke').snapshotAllGuilds(client);
      } catch { /* bỏ qua */ }
      try {
        const { ensureTrapPanel } = require('../services/antiScam');
        const { isHomeGuild } = require('../services/publicGuild');
        for (const g of client.guilds.cache.values()) {
          if (isHomeGuild(g.id)) ensureTrapPanel(g).catch(() => {});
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
      console.log(
        `🚀 [GZW Ready] Toàn bộ hệ thống đã khởi chạy hoàn tất 100% — ` +
        `Slash Commands: ${client.commands.size} lệnh (${cmdSyncLabel}) | ` +
        `Servers: ${client.guilds.cache.size} | Trạng thái: Đang trực 24/7!`
      );
    }, 1500).unref();
    const updatePresence = (step = 0) => {
      if (client.__customPresenceOverride) return;
      const guildCount = client.guilds.cache.size;
      const totalMembers = client.guilds.cache.reduce((sum, g) => sum + (g.memberCount || 0), 0);
      const activities = [
        { name: `🌐 ${guildCount} servers • ${totalMembers.toLocaleString('vi-VN')} thành viên`, type: ActivityType.Watching },
        { name: `✨ ${client.commands.size} lệnh • /help`, type: ActivityType.Playing },
        { name: '🌌 GZW Bot Public • 24/7', type: ActivityType.Watching },
        { name: '🔗 gzw.hqmt.io.vn', state: '🔗 Mời Bot: gzw.hqmt.io.vn', type: ActivityType.Custom }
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