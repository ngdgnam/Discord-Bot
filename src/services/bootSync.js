'use strict';

/**
 * Đồng bộ tập trung toàn bộ các hệ thống đang hoạt động ngay khi bot khởi động lại (clientReady)
 * — đặc biệt bảo đảm an toàn 100% khi bạn xoá toàn bộ file cũ & upload bản mới để update bot:
 *  - Counting: khớp số đếm & người đếm cuối cùng với lịch sử kênh thật (tránh lỗi phá chuỗi oan).
 *  - Giveaways: chốt ngay giveaway quá hạn trong lúc restart & làm mới nút tham gia.
 *  - TempVoice: dọn phòng voice tạm trống/mồ côi còn sót lại.
 *  - ServerStats: làm mới các kênh đếm mem/bot/ngày/mục tiêu.
 *  - Jail: đảm bảo tù nhân đang thi hành án vẫn giữ đúng role Tù Nhân.
 *  - Autoresponder / Embeds / Buttons / Tags: đồng bộ lại file JSON mirror cục bộ từ SQLite đã khôi phục.
 *  - Nối Từ: nạp lại kho từ đóng góp từ SQLite & kiểm tra kênh nối từ còn tồn tại.
 *  - Custom Roles: đảm bảo chủ sở hữu Custom Role vẫn đang giữ đúng vai trò riêng.
 *  - Donation Milestone Roles: đối chiếu & tự động cấp Role thưởng cho nhà tài trợ đã đạt mốc.
 */
async function syncAllActiveSystems(client) {
  const summary = {
    countingSynced: 0,
    giveawaysSettled: 0,
    giveawaysRefreshed: 0,
    tempVoiceCleaned: 0,
    serverStatsUpdated: 0,
    jailChecked: 0,
    autoresponderMirrored: false,
    noituCustomWords: 0,
    customRolesChecked: 0,
    donationRolesGranted: 0,
    auditLogsBackfilled: 0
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
        await require('./christmas').refreshAllPanels(client);
      } catch { /* sự kiện Noel tuỳ chọn */ }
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
    })(),
    (async () => {
      try {
        const ar = require('./autoresponder');
        ar.restoreFromMirrorIfEmpty();
        ar.syncJsonMirror();
        summary.autoresponderMirrored = true;
      } catch (err) {
        console.error('⚠️  [bootSync] autoresponder:', err?.message || err);
      }
    })(),
    (async () => {
      try {
        const noitu = require('../games/noitu/engine');
        const reloaded = noitu.reloadCustomWordsFromDb();
        summary.noituCustomWords = reloaded.customTotal || 0;
      } catch (err) {
        console.error('⚠️  [bootSync] noitu:', err?.message || err);
      }
    })(),
    (async () => {
      try {
        const customRole = require('./customRole');
        for (const guild of client.guilds.cache.values()) {
          const rows = customRole.listByGuild(guild.id);
          for (const row of rows) {
            const role = guild.roles.cache.get(row.roleId) || await guild.roles.fetch(row.roleId).catch(() => null);
            if (!role) {
              customRole.removeCustomRole(guild.id, row.userId);
              continue;
            }
            const member = guild.members.cache.get(row.userId) || await guild.members.fetch(row.userId).catch(() => null);
            if (member && role.editable && !member.roles.cache.has(role.id)) {
              await member.roles.add(role, 'GZW bootSync: đồng bộ Custom Role').catch(() => {});
            }
            summary.customRolesChecked++;
          }
        }
      } catch (err) {
        console.error('⚠️  [bootSync] customRole:', err?.message || err);
      }
    })(),
    (async () => {
      try {
        const donation = require('./donation');
        for (const guild of client.guilds.cache.values()) {
          const rewards = donation.listRewards(guild.id);
          if (!rewards.length) continue;
          const srv = donation.getServerStats(guild.id, 100);
          for (const donor of srv.top) {
            const unlocked = rewards.filter((r) => r.threshold <= donor.totalAmount);
            if (!unlocked.length) continue;
            const member = guild.members.cache.get(donor.userId) || await guild.members.fetch(donor.userId).catch(() => null);
            if (!member) continue;
            for (const rw of unlocked) {
              const role = guild.roles.cache.get(rw.roleId);
              if (role && role.editable && !member.roles.cache.has(role.id)) {
                await member.roles.add(role, `GZW bootSync: đồng bộ Role Donate mốc ${rw.threshold}`).catch(() => {});
                summary.donationRolesGranted++;
              }
            }
          }
        }
      } catch (err) {
        console.error('⚠️  [bootSync] donation:', err?.message || err);
      }
    })(),
    (async () => {
      try {
        const res = await require('./serverLogs').syncMissedAuditLogs(client);
        summary.auditLogsBackfilled = res?.entriesBackfilled || 0;
      } catch (err) {
        console.error('⚠️  [bootSync] serverLogs:', err?.message || err);
      }
    })()
  ]);

  console.log(
    `🔄 [bootSync] Đồng bộ toàn hệ thống hoàn tất: ` +
    `counting=${summary.countingSynced}, giveaways(chốt=${summary.giveawaysSettled}/làm mới=${summary.giveawaysRefreshed}), ` +
    `tempVoice=${summary.tempVoiceCleaned}, serverStats=${summary.serverStatsUpdated}, jail=${summary.jailChecked}, ` +
    `customRoles=${summary.customRolesChecked}, donationRoles=${summary.donationRolesGranted}, noituCustomWords=${summary.noituCustomWords}, ` +
    `auditLogsBackfilled=${summary.auditLogsBackfilled}.`
  );
  return summary;
}

module.exports = { syncAllActiveSystems };
