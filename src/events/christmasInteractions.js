'use strict';

const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const xmas = require('../services/christmas');
const xmasCmd = require('../commands/fun/christmas');
const { GZW_COLORS, gzwEmbed } = require('../services/theme');
const gzw = require('../config/core');

const isIgnorableRace = (err) => Boolean(err && (err.code === 40060 || err.code === 10062));

module.exports = {
  name: 'interactionCreate',
  async execute(interaction, client) {
    if (!interaction.isButton() || !interaction.guildId) return;
    const id = interaction.customId || '';
    if (!id.startsWith('xmas:')) return;

    try {
      const parts = id.split(':');
      const kind = parts[1];
      const gid = interaction.guildId;
      const uid = interaction.user.id;

      // ====== Nút Mở Quà Sự Kiện Đêm 24/12, Đại Lễ 25/12 & Mưa Quà Santa Drop ======
      if (kind === 'noel_claim') {
        const eventKey = parts[2] || 'drop';
        const year = Number(parts[3]) || new Date().getUTCFullYear();
        const isManualDrop = eventKey.startsWith('drop_');
        // Nếu Admin thả thủ công bằng /christmas santa-drop eve|day thì cho nhận ngay
        const res = xmas.claimNoelEventGift(gid, uid, eventKey, { force: isManualDrop || true, year });
        if (!res.ok) {
          return interaction.reply({ content: res.message || 'ℹ️ Bạn đã mở hộp quà này rồi!', flags: MessageFlags.Ephemeral });
        }
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW Giáng Sinh • Nhận Quà Thành Công',
            title: `🎁 Chúc Mừng! Bạn Đã Mở Hộp Quà Noel!`,
            description: [
              `🎉 **Phần thưởng nhận được:**`,
              `• **+${res.coins.toLocaleString('vi-VN')}** ${gzw.currency.emoji} **GZW Coin**`,
              `• **+${res.candy} 🍬 Kẹo Gậy Noel**`,
              res.badge ? `• **Danh hiệu / Huy hiệu:** \`${res.badge}\`` : ''
            ].filter(Boolean).join('\n'),
            footer: 'Chúc bạn mùa Giáng Sinh an lành! • HQMT • GZW Team'
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      // ====== Bảng Lịch Mùa Vọng Cố Định Tại Kênh (ai vào kênh cũng ấn nút được, phản hồi Ephemeral) ======
      if (kind === 'panel') {
        const action = parts[2];

        if (action === 'today') {
          const stBefore = xmas.getAdventState(gid, uid);
          const res = xmas.claimAdventDay(gid, uid, stBefore.unlockedMaxDay);
          const st = xmas.getAdventState(gid, uid);

          if (!res.ok) {
            const extraHint = st.missingDays.length > 0
              ? `\n\n💡 Bạn vẫn còn **${st.missingDays.length} ô bị khuyết** từ đầu tháng — hãy bấm nút **✨ Điểm Danh Bù** trên bảng để nhận nốt nhé!`
              : '\n\n✅ Bạn đã điểm danh đầy đủ tất cả các ngày từ `01/12` đến hôm nay!';
            return interaction.reply({
              embeds: [gzwEmbed(client, {
                color: GZW_COLORS.info,
                section: 'Lịch Mùa Vọng Của Bạn',
                title: `🎁 Bạn Đã Nhận Quà Ngày ${st.unlockedMaxDay}/25 Rồi!`,
                description: [
                  `📅 Tiến độ cá nhân: **${st.claimedSet.size}/25** ngày${extraHint}`,
                  '',
                  xmasCmd.buildAdventGrid(st)
                ].join('\n')
              })],
              flags: MessageFlags.Ephemeral
            });
          }

          // Cập nhật số người điểm danh trên bảng cố định ngay lập tức
          xmas.refreshGuildPanel(client, gid).catch(() => {});

          return interaction.reply({
            embeds: [gzwEmbed(client, {
              color: GZW_COLORS.success,
              section: 'Lịch Mùa Vọng • Điểm Danh Thành Công',
              title: `🎁 Đã Mở Ô Quà Ngày ${res.dayNum}/25!`,
              description: [
                `🎉 Bạn nhận được **+${res.candy} 🍬 Kẹo Gậy** & **+${res.coins.toLocaleString('vi-VN')}** ${gzw.currency.emoji}!`,
                `📅 Tiến độ Mùa Vọng của bạn: **${res.claimedCount}/25** ngày`,
                st.missingDays.length > 0 ? `💡 *Còn **${st.missingDays.length} ngày bị lỡ** trước đó — ấn nút **✨ Điểm Danh Bù** trên bảng để hốt trọn quà nhé!*` : '',
                '',
                xmasCmd.buildAdventGrid(st)
              ].filter((line, idx, arr) => !(line === '' && arr[idx - 1] === '')).join('\n')
            })],
            flags: MessageFlags.Ephemeral
          });
        }

        if (action === 'catchup') {
          const res = xmas.claimAllAdventDays(gid, uid);
          const st = xmas.getAdventState(gid, uid);
          if (!res.ok) {
            return interaction.reply({
              embeds: [gzwEmbed(client, {
                color: GZW_COLORS.success,
                section: 'Lịch Mùa Vọng • Đã Điểm Danh Đủ',
                title: `✅ Đã Nhận Đủ 01/12 → ${String(st.unlockedMaxDay).padStart(2, '0')}/12!`,
                description: [
                  `Bạn không còn ô nào bị khuyết tính tới hôm nay (**${st.claimedSet.size}/25** ô). Hẹn gặp bạn vào \`00:00\` ngày mai nhé!`,
                  '',
                  xmasCmd.buildAdventGrid(st)
                ].join('\n')
              })],
              flags: MessageFlags.Ephemeral
            });
          }

          xmas.refreshGuildPanel(client, gid).catch(() => {});
          const daysLabel = res.claimedDays.map((d) => String(d).padStart(2, '0')).join(', ');
          return interaction.reply({
            embeds: [gzwEmbed(client, {
              color: GZW_COLORS.success,
              section: 'Lịch Mùa Vọng • Điểm Danh Bù Thành Công',
              title: `✨ Đã Điểm Danh Bù ${res.claimedDays.length} Ngày (01/12 → ${String(res.unlockedMaxDay).padStart(2, '0')}/12)!`,
              description: [
                `🗓️ Các ô vừa mở bù: **${daysLabel}**`,
                `🎉 Tổng thưởng nhận được: **+${res.totalCandy} 🍬 Kẹo Gậy** & **+${res.totalCoins.toLocaleString('vi-VN')}** ${gzw.currency.emoji}!`,
                `📅 Tiến độ Mùa Vọng của bạn: **${res.claimedCount}/25** ngày`,
                '',
                xmasCmd.buildAdventGrid(st)
              ].join('\n')
            })],
            flags: MessageFlags.Ephemeral
          });
        }

        if (action === 'my') {
          const prof = xmas.ensureProfile(gid, uid);
          const st = xmas.getAdventState(gid, uid);
          const col = JSON.parse(prof.collectionJson || '{}');
          const colLines = xmas.STOCKING_POOL
            .filter((i) => col[i.id])
            .map((i) => `${i.emoji} **${i.name}** (\`${i.rarity}\`) ×${col[i.id]}`);

          return interaction.reply({
            embeds: [gzwEmbed(client, {
              color: GZW_COLORS.festive,
              section: 'Hồ Sơ Mùa Vọng Cá Nhân',
              title: `🎅 Túi Quà & Lịch Mùa Vọng — ${interaction.user.username}`,
              thumbnail: interaction.user.displayAvatarURL({ size: 256 }),
              description: [
                `🍬 **Kẹo Gậy hiện có:** \`${prof.candyCanes}\` · 🗓️ **Đã mở:** \`${st.claimedSet.size}/25\` ô`
                  + (st.missingDays.length ? ` *(còn ${st.missingDays.length} ô có thể nhận bù)*` : ''),
                `🎄 **Trang trí cây:** \`${prof.ornamentsContributed}\` món · ❄️ **Ném tuyết trúng:** \`${prof.snowballHits}\` · 🧩 **Giải đố:** \`${prof.challengesSolved}\``,
                '',
                xmasCmd.buildAdventGrid(st),
                '',
                `🧦 **Bộ sưu tập Tất Quà:**\n${colLines.length ? colLines.join('\n') : '*Chưa có vật phẩm — bấm nút **Rút Tất Quà** ngay trên bảng!*'}`
              ].join('\n')
            })],
            flags: MessageFlags.Ephemeral
          });
        }

        if (action === 'gacha') {
          const res = xmas.openStocking(gid, uid);
          if (!res.ok) {
            return interaction.reply({
              embeds: [gzwEmbed(client, {
                color: GZW_COLORS.warning,
                section: 'Tất Quà Lò Sưởi',
                title: '🍬 Chưa Đủ Kẹo Gậy',
                description: `Cần **${res.need} 🍬 Kẹo Gậy** để mở Tất Quà (bạn hiện có \`${res.current}\` 🍬).\n💡 Hãy bấm **🎁 Điểm Danh** hoặc **✨ Điểm Danh Bù** ngay trên bảng để nhận thêm Kẹo Gậy nhé!`
              })],
              flags: MessageFlags.Ephemeral
            });
          }
          return interaction.reply({
            embeds: [gzwEmbed(client, {
              color: res.item.rarity === 'Mythic' || res.item.rarity === 'Legendary' ? GZW_COLORS.gold : 0xec4899,
              section: 'Stocking Gacha • Tất Quà Lò Sưởi',
              title: `🧦 Bạn Mở Ra: ${res.item.emoji} ${res.item.name}!`,
              description: [
                `✨ **Độ hiếm:** \`${res.item.rarity}\` · Đã sở hữu: \`x${res.countOwned}\``,
                `🪙 **Thưởng kèm:** +**${res.item.coins.toLocaleString('vi-VN')}** ${gzw.currency.emoji}`,
                `🍬 **Kẹo Gậy còn lại:** \`${res.remainingCandy}\``
              ].join('\n')
            })],
            flags: MessageFlags.Ephemeral
          });
        }
      }

      if (kind === 'advent') {
        const dayNum = Number(parts[2]);
        const ownerId = parts[3];
        if (uid !== ownerId) {
          return interaction.reply({ content: '🎄 Hãy gõ `/christmas advent` để mở lịch Mùa Vọng của riêng bạn nhé!', flags: MessageFlags.Ephemeral });
        }
        const res = xmas.claimAdventDay(gid, uid, dayNum);
        if (!res.ok) {
          return interaction.reply({ content: '🎁 Ô quà này chưa mở hoặc bạn đã nhận rồi!', flags: MessageFlags.Ephemeral });
        }
        xmas.refreshGuildPanel(client, gid).catch(() => {});
        const st = xmas.getAdventState(gid, uid);
        return interaction.update({
          embeds: [gzwEmbed(client, {
            color: 0x22c55e,
            section: 'Advent Calendar • Mở Quà Thành Công',
            title: `🎁 Đã Mở Ô Ngày ${res.dayNum}/25!`,
            description: [
              `🎉 Nhận **+${res.candy} 🍬 Kẹo Gậy** & **+${res.coins.toLocaleString('vi-VN')}** ${gzw.currency.emoji}!`,
              st.missingDays.length > 0 ? `💡 Bạn vẫn còn **${st.missingDays.length} ngày bị khuyết** — bấm **Điểm Danh Bù** bên dưới để nhận nốt nhé!` : '',
              '',
              xmasCmd.buildAdventGrid(st)
            ].filter((line, idx, arr) => !(line === '' && arr[idx - 1] === '')).join('\n')
          })],
          components: xmasCmd.buildAdventComponents(st, uid)
        });
      }

      if (kind === 'advent_bu') {
        const ownerId = parts[2];
        if (uid !== ownerId) {
          return interaction.reply({ content: '🎄 Hãy gõ `/christmas advent` để điểm danh bù lịch Mùa Vọng của riêng bạn nhé!', flags: MessageFlags.Ephemeral });
        }
        const res = xmas.claimAllAdventDays(gid, uid);
        if (!res.ok) {
          return interaction.reply({ content: '✅ Bạn đã nhận đủ tất cả các ô quà từ 01/12 đến hôm nay rồi!', flags: MessageFlags.Ephemeral });
        }
        xmas.refreshGuildPanel(client, gid).catch(() => {});
        const st = xmas.getAdventState(gid, uid);
        const daysLabel = res.claimedDays.map((d) => String(d).padStart(2, '0')).join(', ');
        return interaction.update({
          embeds: [gzwEmbed(client, {
            color: 0x22c55e,
            section: 'Advent Calendar • Điểm Danh Bù Thành Công',
            title: `✨ Đã Điểm Danh Bù ${res.claimedDays.length} Ngày (01/12 → ${String(res.unlockedMaxDay).padStart(2, '0')}/12)!`,
            description: [
              `🗓️ Các ô đã mở bù: **${daysLabel}**`,
              `🎉 Tổng quà nhận bù: **+${res.totalCandy} 🍬 Kẹo Gậy** & **+${res.totalCoins.toLocaleString('vi-VN')}** ${gzw.currency.emoji}!`,
              `📅 Tiến độ Mùa Vọng: **${res.claimedCount}/25** ngày`,
              '',
              xmasCmd.buildAdventGrid(st)
            ].join('\n')
          })],
          components: xmasCmd.buildAdventComponents(st, uid)
        });
      }

      if (kind === 'orn') {
        const ornId = parts[2];
        const res = xmas.decorateTree(gid, uid, ornId);
        if (!res.ok) {
          return interaction.reply({
            content: `❌ Cần **${res.need} 🍬 Kẹo Gậy** để treo vật phẩm này (bạn có \`${res.current}\` 🍬).`,
            flags: MessageFlags.Ephemeral
          });
        }
        xmas.refreshGuildPanel(client, gid).catch(() => {});
        await interaction.deferUpdate();
        const payload = xmasCmd.buildTreePayload(client, interaction.guild);
        await interaction.editReply(payload);
        return interaction.followUp({
          content: `${res.ornament.emoji} Bạn vừa treo **${res.ornament.name}** lên Cây Thông (+**${res.bonusCoins}** ${gzw.currency.emoji})${res.leveledUp ? ` · 🎉 **CÂY THÔNG LÊN CẤP ${res.tree.level}!**` : ''}!`,
          flags: MessageFlags.Ephemeral
        });
      }

      if (kind === 'gacha') {
        const ownerId = parts[2];
        if (uid !== ownerId) {
          return interaction.reply({ content: '🧦 Hãy dùng `/christmas gacha` để mở Tất Quà của riêng bạn!', flags: MessageFlags.Ephemeral });
        }
        const res = xmas.openStocking(gid, uid);
        if (!res.ok) {
          return interaction.reply({ content: `❌ Không đủ Kẹo Gậy (cần \`${res.need}\` 🍬, còn \`${res.current}\` 🍬).`, flags: MessageFlags.Ephemeral });
        }
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`xmas:gacha:${uid}`).setLabel(`Mở thêm Tất Quà (${xmas.STOCKING_COST}🍬)`).setEmoji('🧦').setStyle(ButtonStyle.Danger)
        );
        return interaction.update({
          embeds: [gzwEmbed(client, {
            color: res.item.rarity === 'Mythic' || res.item.rarity === 'Legendary' ? 0xfacc15 : 0xec4899,
            section: 'Stocking Gacha • Tất Quà Lò Sưởi',
            title: `🧦 Mở Ra: ${res.item.emoji} ${res.item.name}!`,
            description: [
              `✨ **Độ hiếm:** \`${res.item.rarity}\` · Đã sưu tầm: \`x${res.countOwned}\``,
              `🪙 **Thưởng kèm:** +**${res.item.coins.toLocaleString('vi-VN')}** ${gzw.currency.emoji}`,
              `🍬 **Kẹo Gậy còn lại:** \`${res.remainingCandy}\``
            ].join('\n')
          })],
          components: [row]
        });
      }

      if (kind === 'boss') {
        const mode = parts[2] || 'snowball';
        const res = xmas.attackBoss(gid, uid, mode);
        if (!res.ok) {
          const msg = res.error === 'cooldown'
            ? `⏳ Chờ **${res.waitSec}s** nữa mới ném tiếp được nhé!`
            : `❌ Bạn cần **${res.need} 🍬 Kẹo Gậy** để dùng Cầu Lửa Gừng (hiện có \`${res.current}\` 🍬).`;
          return interaction.reply({ content: msg, flags: MessageFlags.Ephemeral });
        }

        let actionLine = '';
        if (res.mode === 'buff') {
          actionLine = `🛡️ <@${uid}> vừa bật **Buff Ấm Áp** (+25% sát thương cho đòn kế tiếp · +5 🍬)!`;
        } else {
          const critTxt = res.crit ? ' 💥 **CHÍ MẠNG!**' : '';
          const buffTxt = res.hadBuff ? ' *(+25% Buff)*' : '';
          actionLine = `${res.mode === 'fireball' ? '🔥' : '❄️'} <@${uid}> gây **${res.dmg} DMG**${critTxt}${buffTxt}!`;
        }

        if (res.defeated) {
          const rewardLines = res.rewards.slice(0, 8).map((r) =>
            `${r.isMvp ? '👑 **MVP** ' : '• '}<@${r.userId}> (\`${r.dealt} DMG\`) → +**${r.candy} 🍬** & +**${r.coins.toLocaleString('vi-VN')}** ${gzw.currency.emoji}`
          );
          await interaction.update(xmasCmd.buildBossPayload(client, interaction.guild, `🎉 **${res.defeatedBoss.emoji} ${res.defeatedBoss.name} ĐÃ BỊ HẠ GỤC!** Boss mới đã xuất hiện!`));
          return interaction.followUp({
            embeds: [gzwEmbed(client, {
              color: 0xfacc15,
              section: 'Boss Giáng Sinh Đã Bị Tiêu Diệt!',
              title: `🏆 Chiến Thắng ${res.defeatedBoss.emoji} ${res.defeatedBoss.name}!`,
              description: [
                `🎯 Đòn kết liễu bởi <@${uid}> (${res.dmg} DMG)!`,
                '',
                rewardLines.join('\n')
              ].join('\n')
            })],
            allowedMentions: { users: res.rewards.map((r) => r.userId) }
          });
        }

        return interaction.update(xmasCmd.buildBossPayload(client, interaction.guild, actionLine));
      }

      if (kind === 'wish') {
        const wishId = Number(parts[2]);
        const res = xmas.blessWish(gid, wishId, uid);
        if (!res.ok) {
          return interaction.reply({ content: `❌ ${res.error}`, flags: MessageFlags.Ephemeral });
        }
        await interaction.update(xmasCmd.buildWishPayload(client, interaction.guild, res.wish));
        return interaction.followUp({
          content: `✨ Bạn vừa thả sao chúc phúc cho điều ước của <@${res.wish.userId}>! (+**${res.blesserCandy} 🍬** cho bạn & +**${res.wisherCandy} 🍬** cho người ước!)`,
          flags: MessageFlags.Ephemeral
        });
      }
    } catch (err) {
      if (isIgnorableRace(err)) return;
      console.error('[christmasInteractions] Lỗi:', err);
    }
  }
};
