'use strict';

const { EmbedBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const db = require('../database/db');
const gzw = require('../config/core');
const exp = require('../services/explore');
const { buildBagPayload } = require('../commands/core/explore');

const fmt = (n) => Number(n || 0).toLocaleString('vi-VN');
const isIgnorableRace = (err) => Boolean(err && (err.code === 40060 || err.code === 10062));

module.exports = {
  name: 'interactionCreate',
  async execute(interaction) {
    if (!interaction.isButton() || !interaction.guildId || !interaction.customId.startsWith('exp:')) return;

    const guildId = interaction.guildId;
    const userId = interaction.user.id;
    const parts = interaction.customId.split(':');

    try {
      /* --- 1) Lựa chọn sự kiện thám hiểm: exp:act:<encId>:<choiceIdx> --- */
      if (parts[1] === 'act') {
        const encId = Number(parts[2]);
        const choiceIdx = Number(parts[3]);
        const res = exp.resolveEncounter(guildId, userId, encId, choiceIdx);
        if (res.error === 'NOT_OWNER') {
          return interaction.reply({
            content: `❌ Đây là chuyến thám hiểm của <@${res.ownerId}>. Hãy dùng \`/explore go\` để bắt đầu chuyến của riêng bạn!`,
            flags: MessageFlags.Ephemeral
          });
        }
        if (res.error) {
          return interaction.reply({ content: '⌛ Sự kiện thám hiểm này đã kết thúc hoặc hết hạn.', flags: MessageFlags.Ephemeral });
        }
        return await interaction.update(res);
      }

      /* --- 2) Túi cổ vật: bán tất cả hoặc ghép bản đồ kho báu --- */
      if (parts[1] === 'bag') {
        const action = parts[2];
        const ownerId = parts[3];
        if (ownerId !== userId) {
          return interaction.reply({ content: '❌ Đây không phải túi cổ vật của bạn.', flags: MessageFlags.Ephemeral });
        }

        if (action === 'sell') {
          const sold = exp.sellAllRelics(guildId, userId);
          if (!sold.ok) {
            return interaction.reply({ content: '🎒 Túi cổ vật đang trống.', flags: MessageFlags.Ephemeral });
          }
          const updatedBag = buildBagPayload(guildId, userId, interaction.user.username);
          updatedBag.content = `💰 Đã bán **${sold.totalCount}** cổ vật, thu về **+${fmt(sold.totalCoins)}** ${gzw.currency.emoji}!`;
          return await interaction.update(updatedBag);
        }

        if (action === 'craft') {
          const crafted = exp.craftTreasureMap(guildId, userId);
          if (!crafted.ok) {
            return interaction.reply({
              content: `🗺️ Bạn cần đủ **${crafted.need}** mảnh bản đồ (hiện có **${crafted.have}**).`,
              flags: MessageFlags.Ephemeral
            });
          }
          const rInfo = exp.RARITIES[crafted.relic.rarity];
          const updatedBag = buildBagPayload(guildId, userId, interaction.user.username);
          updatedBag.content = [
            `🗺️ **ĐÃ GIẢI MÃ KHO BÁU (${crafted.biome.emoji} ${crafted.biome.name})!**`,
            `💰 **+${fmt(crafted.totalCoins)}** ${gzw.currency.emoji} · ✨ **+${crafted.xp}** EXP`,
            `${rInfo.emoji} Nhận được ${crafted.relic.emoji} **${crafted.relic.name}** _(${rInfo.label})_${crafted.newDiscovery ? ' 🆕 **Mở khoá Bách Khoa!**' : ''}`,
            crafted.leveledUp ? `🎉 **Lên cấp Thám Hiểm Lv.${crafted.profile.level}!**` : null
          ].filter(Boolean).join('\n');
          return await interaction.update(updatedBag);
        }
      }

      /* --- 3) World Boss: triệu hồi hoặc tấn công --- */
      if (parts[1] === 'boss') {
        if (parts[2] === 'summon') {
          if (exp.getActiveBoss(guildId)) {
            return await interaction.update(exp.buildBossPayload(guildId));
          }
          const isAdmin = interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
          const profile = exp.ensureProfile(guildId, userId);
          if (!isAdmin) {
            if (profile.mapFragments < 2) {
              return interaction.reply({
                content: `🗺️ Cần **2 Mảnh Bản Đồ** để triệu hồi Boss (bạn có ${profile.mapFragments}). Quản trị viên có thể triệu hồi miễn phí.`,
                flags: MessageFlags.Ephemeral
              });
            }
            db.prepare('UPDATE explore_profiles SET mapFragments = mapFragments - 2 WHERE guildId = ? AND userId = ?')
              .run(guildId, userId);
          }
          const unlocked = exp.BIOMES.filter((b) => b.minLevel <= profile.level);
          const biome = unlocked[unlocked.length - 1] || exp.BIOMES[0];
          const boss = exp.maybeSpawnBoss(guildId, biome.id, userId);
          const payload = exp.buildBossPayload(guildId, boss);
          payload.content = `🕯️ <@${userId}> đã triệu hồi **${boss.emoji} ${boss.name}**!`;
          return await interaction.update(payload);
        }

        if (parts[2] === 'hit') {
          const hit = exp.attackBoss(guildId, userId);
          if (hit.error === 'NO_BOSS') {
            return await interaction.update(exp.buildBossPayload(guildId, null));
          }
          if (hit.error === 'COOLDOWN') {
            return interaction.reply({
              content: `⏳ Hồi chiêu! Chờ **${hit.waitSec}s** nữa để tung đòn tiếp theo.`,
              flags: MessageFlags.Ephemeral
            });
          }

          if (!hit.defeated) {
            const payload = exp.buildBossPayload(guildId, hit.boss);
            payload.content = `${hit.crit ? '💥 **CHÍ MẠNG!** ' : '⚔️ '}<@${userId}> gây **${fmt(hit.dealt)}** sát thương lên **${hit.boss.name}**!`;
            return await interaction.update(payload);
          }

          const victory = new EmbedBuilder()
            .setColor(0x22c55e)
            .setTitle(`🏆 ĐÃ HẠ GỤC ${hit.boss.emoji} ${hit.boss.name}!`)
            .setDescription([
              `⚡ <@${userId}> tung đòn kết liễu (**${fmt(hit.dealt)}** dmg${hit.crit ? ' CHÍ MẠNG' : ''})!`,
              hit.mvpRelic ? `🎁 **Phần thưởng MVP:** ${hit.mvpRelic.emoji} **${hit.mvpRelic.name}**` : null,
              '',
              '**💰 Chia thưởng chiến công:**',
              ...hit.payouts.slice(0, 10).map((p, i) => `${p.isMvp ? '👑' : `#${i + 1}`} <@${p.userId}> — ${fmt(p.damage)} dmg → **+${fmt(p.coins)}** ${gzw.currency.emoji}`)
            ].filter(Boolean).join('\n'))
            .setTimestamp();

          return await interaction.update({ content: '🎉 **CHIẾN THẮNG WORLD BOSS!**', embeds: [victory], components: [] });
        }
      }
    } catch (err) {
      if (isIgnorableRace(err)) return;
      console.error('⚠️  Lỗi exploreInteractions:', err);
      if (!interaction.replied && !interaction.deferred) {
        await interaction.reply({ content: '❌ Có lỗi xảy ra khi xử lý thám hiểm.', flags: MessageFlags.Ephemeral }).catch(() => {});
      }
    }
  }
};
