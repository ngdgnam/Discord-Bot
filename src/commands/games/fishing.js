'use strict';

const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { startFishing, renderFishingCast, renderFishBag } = require('../../services/minigames');
const vf = require('../../services/virtualFisher');
const gzw = require('../../config/core');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

const fmt = (n) => Number(n || 0).toLocaleString('vi-VN');

module.exports = {
  group: 'Minigame',
  cooldown: 2,
  data: new SlashCommandBuilder()
    .setName('fishing')
    .setDescription('🎣 GZW GZW Fishing: Câu cá, 5 vùng nước, Cần/Thuyền/Mồi/Boost, Fishdex & BXH')
    .setDMPermission(false)
    .addSubcommand((sub) => sub.setName('fish').setDescription('🎣 Quăng cần câu cá nhanh (GZW Fishing: hỗ trợ Cần, Thuyền, Mồi, Biome & Boost!)'))
    .addSubcommand((sub) => sub.setName('sell').setDescription('💰 Bán toàn bộ cá trong thùng câu lấy Zeus Coin (cộng thêm % thưởng Thuyền)'))
    .addSubcommand((sub) => sub.setName('fishdex').setDescription('📖 Xem Bách Khoa Cá (Fishdex) 20 loài theo 5 vùng nước & độ hiếm')
      .addUserOption((o) => o.setName('user').setDescription('Thành viên muốn xem (bỏ trống = bạn)')))
    .addSubcommand((sub) => sub.setName('biome').setDescription('🗺️ Đổi vùng nước câu cá (Sông Quê, Hồ Sương Mù, Rạn San Hô, Bắc Cực, Vực Sâu)')
      .addStringOption((o) => o.setName('vung').setDescription('Chọn vùng nước muốn tới').setRequired(true)
        .addChoices(...Object.values(vf.BIOMES).map((b) => ({
          name: `${b.emoji} ${b.name} (Lv.${b.minLevel}+ · x${b.valueMult})`,
          value: b.id
        })))))
    .addSubcommand((sub) => sub.setName('bait').setDescription('🪱 Trang bị hoặc tháo mồi câu để tăng giá trị & tỉ lệ cá hiếm')
      .addStringOption((o) => o.setName('loai').setDescription('Chọn mồi câu (bỏ trống = xem túi mồi)').addChoices(
        { name: '❌ Không dùng mồi', value: 'none' },
        ...Object.values(vf.BAITS).map((b) => ({ name: `${b.emoji} ${b.name} (x${b.valueMult} · +${b.rareBonus}% hiếm)`, value: b.id }))
      )))
    .addSubcommand((sub) => sub.setName('buffs').setDescription('⚡ Xem toàn bộ chỉ số nhân, trang bị Cần/Thuyền/Mồi & Boost đang kích hoạt'))
    .addSubcommand((sub) => sub.setName('shop').setDescription('🛒 Cửa hàng GZW Fishing: mua Cần câu, Thuyền, Mồi & Bình Boost 30 phút')
      .addStringOption((o) => o.setName('danh-muc').setDescription('Chọn danh mục cửa hàng').setRequired(true).addChoices(
        { name: '🎣 Cần câu (Rods)', value: 'rods' },
        { name: '🚤 Thuyền (Boats)', value: 'boats' },
        { name: '🪱 Mồi câu (Bait)', value: 'bait' },
        { name: '⚡ Thuốc Boost 30p (Boosts)', value: 'boosts' }
      ))
      .addStringOption((o) => o.setName('ma-mon').setDescription('Nhập mã vật phẩm muốn mua (bỏ trống để xem danh sách giá)').setMaxLength(32))
      .addIntegerOption((o) => o.setName('so-luong').setDescription('Số lượng mua (dành cho Mồi câu, 1–50)').setMinValue(1).setMaxValue(50)))
    .addSubcommand((sub) => sub.setName('top').setDescription('🏆 Bảng xếp hạng Top 10 Cần Thủ GZW Fishing của server'))
    .addSubcommand((sub) => sub.setName('cast').setDescription('Chế độ thả phao bấm nút cổ điển'))
    .addSubcommand((sub) => sub.setName('bag').setDescription('Xem túi cá chế độ thả phao cổ điển')),

  async execute(interaction, client) {
    const gid = interaction.guildId;
    const uid = interaction.user.id;
    const sub = interaction.options.getSubcommand();

    if (sub === 'bag') {
      const displayName = interaction.member?.displayName || interaction.user.username;
      return interaction.reply(renderFishBag(gid, uid, displayName));
    }
    if (sub === 'cast') {
      const session = startFishing(gid, uid);
      return interaction.reply(renderFishingCast(session));
    }

    if (sub === 'fish') {
      const res = vf.goFish(gid, uid);
      if (!res.ok) return interaction.reply({ content: res.error, flags: MessageFlags.Ephemeral });

      const lines = res.caught.map((c) => {
        const rar = vf.RARITIES[c.fish.rarity];
        return `${rar.emoji} ${c.fish.emoji} **${c.fish.name}** (\`${rar.label}\`) — ~\`${fmt(c.value)}\` ${gzw.currency.emoji}`;
      });
      const needXp = vf.xpNeededForLevel(res.level);
      const embed = gzwEmbed(client, {
        color: res.caught.some((c) => c.fish.rarity === 'exotic') ? GZW_COLORS.gold : GZW_COLORS.info,
        section: `${res.buffs.biome.emoji} ${res.buffs.biome.name} • GZW Fishing`,
        title: `🎣 Câu Được ${res.caught.length} Con Cá!`,
        description: [
          lines.join('\n'),
          '',
          `✨ **+${res.xpGain} XP** → **Lv.${res.level}** (\`${res.xp}/${needXp} XP\`)${res.leveledUp ? ' 🎉 **LÊN CẤP!**' : ''}`,
          `💰 **Ước tính:** \`${fmt(res.estValue)}\` ${gzw.currency.emoji} · Dùng \`/fishing sell\` để bán toàn bộ thùng cá!`
        ].join('\n'),
        footer: `${res.buffs.rod.emoji} ${res.buffs.rod.name} · ${res.buffs.boat.emoji} ${res.buffs.boat.name} · Hệ số x${res.buffs.valueMult}`
      });
      return interaction.reply({ embeds: [embed] });
    }

    if (sub === 'sell') {
      const res = vf.sellAllFish(gid, uid);
      if (!res.ok) return interaction.reply({ content: res.error, flags: MessageFlags.Ephemeral });
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'GZW Fishing • Bán Cá Thành Công',
          title: `💰 Đã Bán ${fmt(res.totalFish)} Con Cá!`,
          description: [
            `🪙 **Thu về:** **+${fmt(res.totalCoins)}** ${gzw.currency.emoji}`,
            `👛 **Số dư ví Zeus Coin:** **${fmt(res.balanceAfter)}** ${gzw.currency.emoji}`
          ].join('\n')
        })]
      });
    }

    if (sub === 'fishdex') {
      const target = interaction.options.getUser('user') || interaction.user;
      const dex = vf.getFishDex(gid, target.id);
      const fields = Object.values(vf.BIOMES).map((b) => {
        const list = dex.entries.filter((e) => e.biome === b.id).map((e) => {
          const r = vf.RARITIES[e.rarity];
          return e.caughtCount > 0
            ? `${r.emoji} ${e.emoji} **${e.name}** ×${e.caughtCount} (\`${fmt(e.baseValue)}\` 🪙)`
            : `${r.emoji} 🔒 *??? (${r.label})*`;
        });
        return { name: `${b.emoji} ${b.name} (Lv.${b.minLevel}+)`, value: list.join('\n'), inline: false };
      });
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: 'GZW Fishing • Bách Khoa Cá',
          title: `📖 Fishdex của ${target.username} (${dex.unlockedCount}/${dex.totalSpecies})`,
          fields
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    if (sub === 'biome') {
      const biomeId = interaction.options.getString('vung', true);
      const res = vf.switchBiome(gid, uid, biomeId);
      if (!res.ok) return interaction.reply({ content: res.error, flags: MessageFlags.Ephemeral });
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'GZW Fishing • Chuyển Vùng Nước',
          title: `${res.biome.emoji} Đã Di Chuyển Tới ${res.biome.name}!`,
          description: `Hệ số giá trị cá tại đây: **x${res.biome.valueMult}**. Dùng \`/fishing fish\` để thả cần ngay!`
        })]
      });
    }

    if (sub === 'bait') {
      const pick = interaction.options.getString('loai');
      if (!pick) {
        const prof = vf.ensureProfile(gid, uid);
        const inv = vf.getBaitInventory(gid, uid);
        const lines = inv.length
          ? inv.map((r) => {
              const b = vf.BAITS[r.baitId];
              return b ? `${b.emoji} **${b.name}** (\`${b.id}\`) — còn **${r.qty}**` : `\`${r.baitId}\`: ${r.qty}`;
            })
          : ['*Túi mồi đang trống — mua bằng `/fishing shop danh-muc:bait`!*'];
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.info,
            section: 'GZW Fishing • Túi Mồi Câu',
            title: '🪱 Mồi Câu Của Bạn',
            description: `**Đang trang bị:** \`${prof.activeBaitId}\`\n\n${lines.join('\n')}`
          })],
          flags: MessageFlags.Ephemeral
        });
      }
      const res = vf.equipBait(gid, uid, pick);
      if (!res.ok) return interaction.reply({ content: `❌ ${res.error}`, flags: MessageFlags.Ephemeral });
      return interaction.reply({
        content: res.bait ? `🪱 Đã trang bị **${res.bait.emoji} ${res.bait.name}** (còn **${res.qty}** mồi)!` : '✅ Đã tháo mồi câu.',
        flags: MessageFlags.Ephemeral
      });
    }

    if (sub === 'buffs') {
      const prof = vf.ensureProfile(gid, uid);
      const b = vf.getActiveBuffs(prof);
      const now = Date.now();
      const boostLines = [
        b.lucky ? `🍀 **May Mắn:** còn <t:${Math.floor(prof.luckyUntil / 1000)}:R>` : '🍀 May Mắn: `Chưa bật`',
        b.gold ? `💰 **Vàng Ròng (x2):** còn <t:${Math.floor(prof.goldUntil / 1000)}:R>` : '💰 Vàng Ròng: `Chưa bật`',
        b.turbo ? `⚡ **Siêu Tốc (+1 cá):** còn <t:${Math.floor(prof.turboUntil / 1000)}:R>` : '⚡ Siêu Tốc: `Chưa bật`'
      ];
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: 'GZW Fishing • Chỉ Số & Buffs',
          title: `⚡ Hồ Sơ Cần Thủ — ${interaction.user.username} (Lv.${prof.level})`,
          fields: [
            { name: '🎣 Cần câu', value: `${b.rod.emoji} **${b.rod.name}** (\`x${b.rod.valueMult}\`)`, inline: true },
            { name: '🚤 Thuyền', value: `${b.boat.emoji} **${b.boat.name}** (\`${b.minCatch}–${b.maxCatch}\` cá)`, inline: true },
            { name: '🗺️ Vùng nước', value: `${b.biome.emoji} **${b.biome.name}** (\`x${b.biome.valueMult}\`)`, inline: true },
            { name: '🪱 Mồi đang dùng', value: b.bait ? `${b.bait.emoji} **${b.bait.name}**` : '`Không`', inline: true },
            { name: '📈 Tổng hệ số', value: `**x${b.valueMult}** giá trị · **+${b.rareBonus}%** cá hiếm`, inline: true },
            { name: '🧪 Boost tạm thời', value: boostLines.join('\n'), inline: false }
          ],
          footer: `Tổng cá đã câu: ${fmt(prof.totalCaught)} · Tổng thu nhập: ${fmt(prof.totalEarned)} Coin`
        })]
      });
    }

    if (sub === 'shop') {
      const cat = interaction.options.getString('danh-muc', true);
      const itemCode = interaction.options.getString('ma-mon')?.trim().toLowerCase();
      const qty = interaction.options.getInteger('so-luong') || 1;

      if (!itemCode) {
        const listMap = {
          rods: Object.values(vf.RODS).map((r) => `${r.emoji} **${r.name}** — mã \`${r.id}\` · \`${fmt(r.price)}\` ${gzw.currency.emoji} · \`x${r.valueMult}\` & \`+${r.rareBonus}%\` hiếm`),
          boats: Object.values(vf.BOATS).map((b) => `${b.emoji} **${b.name}** — mã \`${b.id}\` · \`${fmt(b.price)}\` ${gzw.currency.emoji} · \`${b.minCatch}–${b.maxCatch}\` cá/lượt & \`+${Math.round(b.sellBonus * 100)}%\` bán`),
          bait: Object.values(vf.BAITS).map((b) => `${b.emoji} **${b.name}** — mã \`${b.id}\` · \`${fmt(b.price)}\` ${gzw.currency.emoji}/con · \`x${b.valueMult}\` & \`+${b.rareBonus}%\` hiếm`),
          boosts: Object.values(vf.BOOSTS).map((b) => `${b.emoji} **${b.name}** — mã \`${b.id}\` · \`${fmt(b.price)}\` ${gzw.currency.emoji} · ${b.desc}`)
        };
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.gold,
            section: `GZW Fishing Shop • ${cat.toUpperCase()}`,
            title: '🛒 Cửa Hàng Câu Cá GZW',
            description: `${listMap[cat].join('\n')}\n\n💡 *Mua ngay bằng:* \`/fishing shop danh-muc:${cat} ma-mon:<mã>\``
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      const res = vf.buyShopItem(gid, uid, cat, itemCode, qty);
      if (!res.ok) return interaction.reply({ content: res.error, flags: MessageFlags.Ephemeral });
      if (res.equippedOnly) return interaction.reply({ content: res.message, flags: MessageFlags.Ephemeral });

      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'GZW Fishing Shop • Giao Dịch Thành Công',
          title: `✅ Đã Mua ${res.item.emoji} ${res.item.name}${res.count > 1 ? ` ×${res.count}` : ''}!`,
          description: [
            `💰 **Chi phí:** \`${fmt(res.cost)}\` ${gzw.currency.emoji}`,
            `👛 **Số dư ví còn lại:** **${fmt(res.balanceAfter)}** ${gzw.currency.emoji}`,
            res.until ? `⏳ **Hiệu lực đến:** <t:${Math.floor(res.until / 1000)}:R>` : ''
          ].filter(Boolean).join('\n')
        })]
      });
    }

    if (sub === 'top') {
      const rows = vf.getTopFishers(gid, 10);
      const medals = ['🥇', '🥈', '🥉'];
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.gold,
          section: `${interaction.guild.name} • GZW Fishing`,
          title: '🏆 Top 10 Cần Thủ Xuất Sắc Nhất',
          description: rows.length
            ? rows.map((r, i) => `${medals[i] || `**#${i + 1}**`} <@${r.userId}> — **Lv.${r.level}** · 🐟 \`${fmt(r.totalCaught)}\` con · 💰 \`${fmt(r.totalEarned)}\` ${gzw.currency.emoji}`).join('\n')
            : '*Chưa có cần thủ nào lên bảng vàng — dùng `/fishing fish` để mở màn!*'
        })],
        allowedMentions: { parse: [] }
      });
    }
  }
};
