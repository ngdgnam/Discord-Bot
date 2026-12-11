'use strict';

/**
 * Đồng bộ tập trung toàn bộ các hệ thống đang hoạt động ngay khi bot khởi động lại (clientReady):
 *  - Counting: khớp số đếm & người đếm cuối cùng với lịch sử kênh thật (tránh lỗi phá chuỗi oan sau restart).
 *  - Giveaways: chốt ngay giveaway quá hạn trong lúc restart & làm mới nút tham gia cho giveaway đang chạy.
 *  - TempVoice: dọn phòng voice tạm trống/mồ côi còn sót lại.
 *  - ServerStats: làm mới các kênh đếm mem/bot/ngày/mục tiêu.
 *  - Jail: đảm bảo tù nhân đang thi hành án vẫn giữ đúng role Tù Nhân.
 */
async function syncAllActiveSystems(client) {
  const summary = {
    countingSynced: 0,
    giveawaysSettled: 0,
    giveawaysRefreshed: 0,
    tempVoiceCleaned: 0,
    serverStatsUpdated: 0,
    jailChecked: 0
  };

  await Promise.allSettled([
    (async () => {
      try {
        summary.countingSynced = await require('./counting').syncOnBoot(client);
      } catch (err) {
        console.error('⚠️  [bootSync] counting:', err?.message || err);
      }
    })(),
    (async () => {
      try {
        const gwRes = await require('./giveaways').syncOnBoot(client);
        summary.giveawaysSettled = gwRes.settled || 0;
        summary.giveawaysRefreshed = gwRes.refreshed || 0;
      } catch (err) {
        console.error('⚠️  [bootSync] giveaways:', err?.message || err);
      }
    })(),
    (async () => {
      try {
        summary.tempVoiceCleaned = await require('./tempVoice').cleanupStaleTempVoices(client);
      } catch (err) {
        console.error('⚠️  [bootSync] tempVoice:', err?.message || err);
      }
    })(),
    (async () => {
      try {
        const ss = require('./serverStats');
        for (const guild of client.guilds.cache.values()) {
          const r = await ss.updateGuildStats(guild, { force: false }).catch(() => ({ updated: 0 }));
          summary.serverStatsUpdated += r.updated || 0;
        }
      } catch (err) {
        console.error('⚠️  [bootSync] serverStats:', err?.message || err);
      }
    })(),
    (async () => {
      try {
        summary.jailChecked = await require('./jail').syncOnBoot(client);
      } catch (err) {
        console.error('⚠️  [bootSync] jail:', err?.message || err);
      }
    })()
  ]);

  console.log(
    `🔄 [bootSync] Đồng bộ sau restart hoàn tất: ` +
    `counting=${summary.countingSynced}, giveaways(chốt=${summary.giveawaysSettled}/làm mới=${summary.giveawaysRefreshed}), ` +
    `tempVoice=${summary.tempVoiceCleaned}, serverStats=${summary.serverStatsUpdated}, jail=${summary.jailChecked}.`
  );
  return summary;
}

module.exports = { syncAllActiveSystems };
