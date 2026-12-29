'use strict';

const {
  SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags
} = require('discord.js');
const gzw = require('../../config/core');
const { CODEX_MILESTONES } = require('../../config/explore');
const exp = require('../../services/explore');
const tiko = require('../../services/tikoSystems');
const gzwAdventure = require('../../services/gzwAdventure');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

const fmt = (n) => Number(n || 0).toLocaleString('vi-VN');

function progressBar(cur, max, len = 10) {
  const ratio = Math.min(1, Math.max(0, cur / Math.max(1, max)));
  const filled = Math.round(ratio * len);
  return `${'🟦'.repeat(filled)}${'⬜'.repeat(len - filled)}`;
}

function buildBagPayload(guildId, userId, username) {
  const bag = exp.getBag(guildId, userId);
  const profile = exp.ensureProfile(guildId, userId);
  const totalValue = bag.reduce((s, i) => s + i.qty * i.relic.value, 0);

  const embed = new EmbedBuilder()
    .setColor(gzw.brandColor)
    .setTitle(`🎒 Túi Cổ Vật — ${username}`)
    .setDescription(
      bag.length
        ? bag.map((i) => `${exp.RARITIES[i.relic.rarity].emoji} ${i.relic.emoji} **${i.relic.name}** ×${i.qty} — _${fmt(i.relic.value)} ${gzw.currency.emoji}/món_`).join('\n').slice(0, 3800)
        : '_Túi cổ vật đang trống. Dùng `/explore go` để săn tìm bảo vật!_'
    )
    .addFields(
      { name: '💰 Tổng giá trị túi', value: `**${fmt(totalCoinsOrZero(totalValue))}** ${gzw.currency.emoji}`, inline: true },
      { name: '🗺️ Mảnh bản đồ', value: `**${profile.mapFragments}/${exp.MAP_COST}** mảnh`, inline: true },
      { name: '🍀 Bùa may mắn', value: `**${profile.luckCharges}** lượt`, inline: true }
    );

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`exp:bag:sell:${userId}`)
      .setLabel(bag.length ? `Bán tất cả (+${fmt(totalValue)} 🪙)` : 'Không có cổ vật để bán')
      .setEmoji('💰')
      .setStyle(ButtonStyle.Success)
      .setDisabled(!bag.length),
    new ButtonBuilder()
      .setCustomId(`exp:bag:craft:${userId}`)
      .setLabel(`Ghép Kho Báu (${profile.mapFragments}/${exp.MAP_COST})`)
      .setEmoji('🗺️')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(profile.mapFragments < exp.MAP_COST)
  );
  return { embeds: [embed], components: [row] };
}

const totalCoinsOrZero = (n) => Math.max(0, Number(n) || 0);

module.exports = {
  group: 'Khám phá & Thám hiểm',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('explore')
    .setDescription('Hệ thống thám hiểm: săn cổ vật, giải đố, ghép bản đồ kho báu & đánh World Boss')
    .setDMPermission(false)
    .addSubcommand((sub) => sub
      .setName('go')
      .setDescription('Lên đường thám hiểm vùng đất bí ẩn')
      .addStringOption((o) => o
        .setName('vung')
        .setDescription('Chọn vùng đất (bỏ trống = vùng cao nhất đã mở khoá)')
        .addChoices(...exp.BIOMES.map((b) => ({ name: `${b.emoji} ${b.name} (Lv.${b.minLevel}+)`, value: b.id })))))
    .addSubcommand((sub) => sub
      .setName('profile')
      .setDescription('Xem hồ sơ Nhà Thám Hiểm')
      .addUserOption((o) => o.setName('user').setDescription('Thành viên cần xem (bỏ trống = bạn)')))
    .addSubcommand((sub) => sub
      .setName('bag')
      .setDescription('Mở túi cổ vật, bán đổi Coin hoặc ghép 4 mảnh bản đồ kho báu'))
    .addSubcommand((sub) => sub
      .setName('codex')
      .setDescription('Xem Bách Khoa Toàn Thư cổ vật & các vùng đất đã khám phá'))
    .addSubcommand((sub) => sub
      .setName('boss')
      .setDescription('Xem & tham gia đánh World Boss cộng đồng cùng cả server'))
    .addSubcommand((sub) => sub
      .setName('top')
      .setDescription('Bảng xếp hạng Nhà Thám Hiểm toàn server'))
    .addSubcommand((sub) => sub
      .setName('farm')
      .setDescription('Xem nông trại & các ô đất trồng trọt của bạn'))
    .addSubcommand((sub) => sub
      .setName('plant')
      .setDescription('Gieo hạt giống vào ô đất trống trong nông trại')
      .addStringOption((o) => o.setName('cay').setDescription('Loại hạt giống muốn trồng').setRequired(true)
        .addChoices(...Object.values(tiko.CROPS).map((c) => ({
          name: `${c.emoji} ${c.name} (${c.cost} Coin → ${c.reward} Coin · ${c.growMin}p)`,
          value: c.id
        }))))
      .addIntegerOption((o) => o.setName('so-o').setDescription('Số ô muốn gieo cùng lúc (mặc định 1)').setMinValue(1).setMaxValue(6)))
    .addSubcommand((sub) => sub
      .setName('harvest')
      .setDescription('Thu hoạch tất cả cây trồng đã chín trong nông trại'))
    .addSubcommand((sub) => sub
      .setName('farm-unlock')
      .setDescription('Mở khoá thêm ô đất mới cho nông trại (tối đa 6 ô)'))
    .addSubcommandGroup((grp) => grp
      .setName('adventure')
      .setDescription('🌴 Hệ thống Phiêu Lưu Quần Đảo GZW (8 hòn đảo, Boss, Cổ Vật & Thuyền)')
      .addSubcommand((s) => s.setName('create').setDescription('🌴 Tạo hồ sơ Thuyền Trưởng & khởi hành Phiêu Lưu Đảo GZW')
        .addStringOption((o) => o.setName('ten-thuyen-truong').setDescription('Tên Thuyền Trưởng của bạn (tùy chọn)').setMaxLength(32))
        .addStringOption((o) => o.setName('ngon-ngu').setDescription('Ngôn ngữ hiển thị').addChoices(
          { name: '🇻🇳 Tiếng Việt', value: 'vi' },
          { name: '🇬🇧 English', value: 'en' }
        )))
      .addSubcommand((s) => s.setName('context').setDescription('🏝️ Xem bối cảnh hòn đảo hiện tại & bấm nút thám hiểm, săn rương, đánh Boss'))
      .addSubcommand((s) => s.setName('sail').setDescription('⛵ Ra khơi sang hòn đảo khác trong 8 quần đảo GZW')
        .addIntegerOption((o) => o.setName('dao').setDescription('Chọn hòn đảo muốn cập bến').setRequired(true)
          .addChoices(...gzwAdventure.ISLANDS.map((isl) => ({
            name: `${isl.emoji} ${isl.vi.name} (Lv.${isl.reqLevel} · Tàu Lv.${isl.reqShip})`,
            value: isl.idx
          })))))
      .addSubcommand((s) => s.setName('upgrade').setDescription('🛠️ Nâng cấp Chiến Thuyền bằng Vàng Đảo để tăng HP, Năng Lượng & mở đảo'))
      .addSubcommand((s) => s.setName('guide').setDescription('📖 Mở Sổ Tay hướng dẫn chế độ Phiêu Lưu Đảo GZW'))
      .addSubcommand((s) => s.setName('rules').setDescription('📜 Xem luật chơi & cơ chế của chế độ Phiêu Lưu Đảo'))
      .addSubcommand((s) => s.setName('language').setDescription('🌐 Chuyển đổi ngôn ngữ Phiêu Lưu Đảo (Tiếng Việt / English)')
        .addStringOption((o) => o.setName('ngon-ngu').setDescription('Chọn ngôn ngữ').setRequired(true).addChoices(
          { name: '🇻🇳 Tiếng Việt', value: 'vi' },
          { name: '🇬🇧 English', value: 'en' }
        )))
      .addSubcommand((s) => s.setName('notifications').setDescription('🔔 Quản lý thông báo DM hồi năng lượng & sự kiện đảo')
        .addBooleanOption((o) => o.setName('dm-nang-luong').setDescription('Bật/Tắt gửi DM khi năng lượng hồi đầy'))
        .addBooleanOption((o) => o.setName('su-kien-dao').setDescription('Bật/Tắt thông báo sự kiện bất ngờ trên đảo')))
      .addSubcommand((s) => s.setName('reminders').setDescription('⏰ Quản lý lịch nhắc nhở thám hiểm định kỳ')
        .addBooleanOption((o) => o.setName('bat').setDescription('Bật (True) hoặc Tắt (False) nhắc nhở'))
        .addIntegerOption((o) => o.setName('so-phut').setDescription('Chu kỳ nhắc nhở (15–720 phút)').setMinValue(15).setMaxValue(720)))
      .addSubcommand((s) => s.setName('delete').setDescription('🗑️ Xóa hồ sơ Phiêu Lưu Đảo của bạn (có xác nhận an toàn)'))
      .addSubcommand((s) => s.setName('top').setDescription('🏆 Bảng xếp hạng Top 10 Thuyền Trưởng Phiêu Lưu Đảo GZW'))),

  buildBagPayload,

  async execute(interaction, client) {
    const group = interaction.options.getSubcommandGroup(false);
    if (group === 'adventure') {
      return gzwAdventure.handleAdventureSubcommand(interaction, client || interaction.client);
    }
    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guildId;
    const userId = interaction.user.id;

    if (sub === 'go') {
      const biomeId = interaction.options.getString('vung');
      const res = exp.startExpedition(guildId, userId, biomeId);
      if (res.error === 'COOLDOWN') {
        return interaction.reply({
          content: `⏳ Bạn cần nghỉ ngơi **${res.waitSec}s** nữa trước chuyến thám hiểm tiếp theo.`,
          flags: MessageFlags.Ephemeral
        });
      }
      if (res.error === 'LOCKED') {
        return interaction.reply({
          content: `🔒 Vùng **${res.biome.emoji} ${res.biome.name}** yêu cầu **Cấp Thám Hiểm ${res.biome.minLevel}** (bạn đang ở Lv.${res.level}).`,
          flags: MessageFlags.Ephemeral
        });
      }
      return interaction.reply(exp.buildEncounterPayload(res.encounter, res.biome, res.profile, res.spawnedBoss));
    }

    if (sub === 'profile') {
      const target = interaction.options.getUser('user') || interaction.user;
      const p = exp.ensureProfile(guildId, target.id);
      const codex = exp.getCodexIds(guildId, target.id);
      const needXp = exp.xpNeededForLevel(p.level);
      const unlockedBiomes = exp.BIOMES.filter((b) => b.minLevel <= p.level);

      const embed = new EmbedBuilder()
        .setColor(gzw.brandColor)
        .setAuthor({ name: `🧭 Hồ sơ Nhà Thám Hiểm — ${target.username}`, iconURL: target.displayAvatarURL({ size: 128 }) })
        .setDescription([
          `**Cấp độ:** \`Lv.${p.level}\` (${p.xp}/${needXp} EXP)`,
          `${progressBar(p.xp, needXp)}`,
          `**Vùng đã mở:** ${unlockedBiomes.map((b) => `${b.emoji} ${b.name}`).join(' · ')}`
        ].join('\n'))
        .addFields(
          { name: '🥾 Số chuyến đi', value: `**${fmt(p.trips)}**`, inline: true },
          { name: '📖 Bách Khoa', value: `**${codex.size}/${exp.RELICS.length}** cổ vật`, inline: true },
          { name: '🗺️ Mảnh bản đồ', value: `**${p.mapFragments}/${exp.MAP_COST}**`, inline: true },
          { name: '🍀 Bùa may mắn', value: `**${p.luckCharges}** lượt`, inline: true },
          { name: '⚔️ Sát thương Boss', value: `**${fmt(p.bossDamageTotal)}** dmg`, inline: true }
        );
      return interaction.reply({ embeds: [embed] });
    }

    if (sub === 'bag') {
      return interaction.reply({ ...buildBagPayload(guildId, userId, interaction.user.username), flags: MessageFlags.Ephemeral });
    }

    if (sub === 'codex') {
      const codex = exp.getCodexIds(guildId, userId);
      const p = exp.ensureProfile(guildId, userId);
      const nextMilestone = CODEX_MILESTONES.find((m) => m.count > codex.size);

      const embed = new EmbedBuilder()
        .setColor(0xf59e0b)
        .setTitle(`📖 Bách Khoa Cổ Vật (${codex.size}/${exp.RELICS.length})`)
        .setDescription(
          nextMilestone
            ? `🎯 Mốc thưởng kế tiếp: **${nextMilestone.count}/${exp.RELICS.length}** cổ vật → **${nextMilestone.title}** (+${fmt(nextMilestone.reward)} ${gzw.currency.emoji})`
            : '👑 **Bạn đã hoàn thành toàn bộ Bách Khoa Toàn Thư!**'
        );

      for (const b of exp.BIOMES) {
        const list = exp.RELICS.filter((r) => r.biomeId === b.id);
        const locked = b.minLevel > p.level;
        const val = list.map((r) => {
          const rInfo = exp.RARITIES[r.rarity];
          if (codex.has(r.id)) return `${rInfo.emoji} ${r.emoji} **${r.name}** _(${fmt(r.value)} 🪙)_`;
          return `${rInfo.emoji} 🔒 _??? (${rInfo.label})_`;
        }).join('\n');
        embed.addFields({
          name: `${b.emoji} ${b.name} ${locked ? `🔒 (Lv.${b.minLevel})` : '✅'}`,
          value: val,
          inline: false
        });
      }
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    if (sub === 'boss') {
      return interaction.reply(exp.buildBossPayload(guildId));
    }

    if (sub === 'top') {
      const rows = exp.topExplorers(guildId, 10);
      const embed = new EmbedBuilder()
        .setColor(0xf59e0b)
        .setTitle('🏆 Bảng Xếp Hạng Nhà Thám Hiểm')
        .setDescription(
          rows.length
            ? rows.map((r, i) => `**#${i + 1}** <@${r.userId}> — **Lv.${r.level}** · 📖 ${r.codexCount}/${exp.RELICS.length} cổ vật · 🥾 ${r.trips} chuyến`).join('\n')
            : '_Chưa có ai đi thám hiểm. Hãy dùng `/explore go` để mở đầu!_'
        );
      return interaction.reply({ embeds: [embed], allowedMentions: { parse: [] } });
    }

    if (sub === 'farm') {
      const { profile, plots } = tiko.getFarmState(guildId, userId);
      const now = Date.now();
      const lines = plots.map((p) => {
        if (!p.crop) return `🟫 **Ô #${p.plotIndex}:** *Đất trống — dùng \`/explore plant\` để gieo hạt*`;
        const ready = p.readyAt <= now;
        return ready
          ? `✅ **Ô #${p.plotIndex}:** ${p.crop.emoji} **${p.crop.name}** — **ĐÃ CHÍN!** (+${fmt(p.crop.reward)} ${gzw.currency.emoji})`
          : `🌱 **Ô #${p.plotIndex}:** ${p.crop.emoji} **${p.crop.name}** — chín <t:${Math.floor(p.readyAt / 1000)}:R>`;
      });
      const nextUnlockCost = tiko.PLOT_UNLOCK_COSTS[profile.unlockedPlots + 1];
      const embed = gzwEmbed(interaction.client, {
        color: GZW_COLORS.success,
        section: 'GZW Farm • Nông Trại Zeus',
        title: `🌾 Nông Trại Của ${interaction.user.username} (${profile.unlockedPlots}/${tiko.MAX_PLOTS} ô)`,
        description: lines.join('\n'),
        fields: [
          { name: '🧺 Tổng lượt thu hoạch', value: `\`${fmt(profile.totalHarvests)}\``, inline: true },
          { name: '💰 Tổng thu nhập', value: `\`${fmt(profile.totalEarned)}\` ${gzw.currency.emoji}`, inline: true },
          {
            name: '🔓 Mở ô tiếp theo',
            value: nextUnlockCost ? `\`${fmt(nextUnlockCost)}\` ${gzw.currency.emoji} (\`/explore farm-unlock\`)` : '`Đã mở tối đa`',
            inline: true
          }
        ],
        footer: 'Thu hoạch cây chín có cơ hội rơi thêm 🥠 Bánh Quy May Mắn & 🎁 Rương Kho Báu!'
      });
      return interaction.reply({ embeds: [embed] });
    }

    if (sub === 'plant') {
      const cropId = interaction.options.getString('cay', true);
      const count = interaction.options.getInteger('so-o') || 1;
      const res = tiko.plantCrop(guildId, userId, cropId, count);
      if (!res.ok) return interaction.reply({ content: `❌ ${res.error}`, flags: MessageFlags.Ephemeral });
      const embed = gzwEmbed(interaction.client, {
        color: GZW_COLORS.success,
        section: 'GZW Farm • Gieo Hạt Thành Công',
        title: `${res.crop.emoji} Đã Gieo ${res.plantedCount} Ô ${res.crop.name}!`,
        description: [
          `• **Chi phí:** \`${fmt(res.totalCost)}\` ${gzw.currency.emoji}`,
          `• **Thời gian chín:** <t:${Math.floor(res.readyAt / 1000)}:R> (<t:${Math.floor(res.readyAt / 1000)}:t>)`,
          `• **Dự kiến thu hoạch:** \`+${fmt(res.crop.reward * res.plantedCount)}\` ${gzw.currency.emoji}`
        ].join('\n')
      });
      return interaction.reply({ embeds: [embed] });
    }

    if (sub === 'harvest') {
      const res = tiko.harvestFarm(guildId, userId);
      if (!res.ok) {
        const msg = res.nextReadyAt
          ? `⏳ Chưa có cây nào chín! Đợt chín gần nhất: <t:${Math.floor(res.nextReadyAt / 1000)}:R>.`
          : '🌾 Nông trại đang trống. Dùng `/explore plant` để gieo hạt trước nhé!';
        return interaction.reply({ content: msg, flags: MessageFlags.Ephemeral });
      }
      const extras = [];
      if (res.bonusCookies) extras.push(`🥠 **+${res.bonusCookies} Bánh Quy May Mắn**`);
      if (res.bonusBoxes) extras.push(`🎁 **+${res.bonusBoxes} Rương Kho Báu**`);
      const embed = gzwEmbed(interaction.client, {
        color: GZW_COLORS.gold,
        section: 'GZW Farm • Thu Hoạch Bội Thu',
        title: `🧺 Đã Thu Hoạch ${res.harvested.length} Ô Nông Trại!`,
        description: [
          `• **Cây đã thu:** ${res.harvested.map((c) => c.emoji).join(' ')}`,
          `• **Thưởng Zeus Coin:** **+${fmt(res.totalCoins)}** ${gzw.currency.emoji}`,
          ...(extras.length ? [`• **Quà rơi thêm:** ${extras.join(' · ')}`] : [])
        ].join('\n'),
        footer: 'Dùng /inventory fortune hoặc /inventory lootbox để mở quà rơi!'
      });
      return interaction.reply({ embeds: [embed] });
    }

    if (sub === 'farm-unlock') {
      const res = tiko.unlockNextPlot(guildId, userId);
      if (!res.ok) return interaction.reply({ content: `❌ ${res.error}`, flags: MessageFlags.Ephemeral });
      return interaction.reply({
        embeds: [gzwEmbed(interaction.client, {
          color: GZW_COLORS.primary,
          section: 'GZW Farm • Mở Rộng Nông Trại',
          title: `🔓 Đã Mở Khoá Ô Đất #${res.unlockedPlots}!`,
          description: `Bạn đã chi **${fmt(res.cost)}** ${gzw.currency.emoji} để mở rộng nông trại lên **${res.unlockedPlots}/${tiko.MAX_PLOTS}** ô đất.`
        })]
      });
    }
  }
};
