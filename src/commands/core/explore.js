'use strict';

const {
  SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags
} = require('discord.js');
const gzw = require('../../config/core');
const { CODEX_MILESTONES } = require('../../config/explore');
const exp = require('../../services/explore');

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
      .setDescription('Bảng xếp hạng Nhà Thám Hiểm toàn server')),

  buildBagPayload,

  async execute(interaction) {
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
  }
};
