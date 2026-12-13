'use strict';

const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const xmas = require('../services/christmas');
const xmasCmd = require('../commands/fun/christmas');
const { gzwEmbed } = require('../services/theme');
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
        const st = xmas.getAdventState(gid, uid);
        return interaction.update({
          embeds: [gzwEmbed(client, {
            color: 0x22c55e,
            section: 'GZW Advent Calendar • Mở Quà Thành Công',
            title: `🎁 Đã Mở Ô Ngày ${res.dayNum}/25!`,
            description: [
              `🎉 Nhận **+${res.candy} 🍬 Kẹo Gậy** & **+${res.coins.toLocaleString('vi-VN')}** ${gzw.currency.emoji}!`,
              '',
              xmasCmd.buildAdventGrid(st)
            ].join('\n')
          })],
          components: []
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
            section: 'GZW Stocking Gacha • Tất Quà Lò Sưởi',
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
    } catch (err) {
      if (isIgnorableRace(err)) return;
      console.error('[christmasInteractions] Lỗi:', err);
    }
  }
};
