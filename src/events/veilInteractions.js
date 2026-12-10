'use strict';

const { EmbedBuilder, MessageFlags } = require('discord.js');
const veil = require('../services/veil');
const veilCmd = require('../commands/core/veil');
const core = require('../config/core');

const isIgnorableRace = (err) => Boolean(err && (err.code === 40060 || err.code === 10062));

module.exports = {
  name: 'interactionCreate',
  async execute(interaction) {
    if (!interaction.isButton() || !interaction.guildId) return;
    const id = interaction.customId || '';
    if (!id.startsWith('veil:')) return;

    try {
      const parts = id.split(':');
      const kind = parts[1];
      const ownerId = parts[parts.length - 1];
      if (interaction.user.id !== ownerId) {
        return interaction.reply({ content: '❌ Chỉ chủ nhân của bảng này mới có thể thao tác!', flags: MessageFlags.Ephemeral });
      }

      const guildId = interaction.guildId;
      const userId = interaction.user.id;

      if (kind === 'act') {
        const action = parts[2];
        if (action === 'investigate') {
          const res = veil.investigateRegion(guildId, userId);
          if (res.error === 'COOLDOWN') return interaction.reply({ content: `⏳ Chờ **${res.waitSec}s** nữa.`, flags: MessageFlags.Ephemeral });
          if (res.error === 'LOW_STAMINA') return interaction.reply({ content: `⚡ Thể lực không đủ (${res.stamina}/15).`, flags: MessageFlags.Ephemeral });
          return interaction.reply({
            content: `🔍 Điều tra **${res.anomaly.id} · ${res.anomaly.name}** (+${res.clueRes.discoveryPct}% Hồ sơ, +${res.coinsGain} ${core.currency.emoji}, SAN -${res.sanLoss}, COR +${res.corGain})${res.foundArtifact ? `\n🏺 Nhặt được **${res.foundArtifact.emoji} ${res.foundArtifact.name}**!` : ''}${res.foundMemory ? `\n🧩 Mở khóa ký ức **${res.foundMemory.title}**!` : ''}`,
            flags: MessageFlags.Ephemeral
          });
        }
        if (action === 'train') {
          const res = veil.trainCultivation(guildId, userId);
          if (res.error === 'COOLDOWN') return interaction.reply({ content: `⏳ Chờ **${res.waitSec}s** nữa.`, flags: MessageFlags.Ephemeral });
          if (res.error === 'LOW_STAMINA') return interaction.reply({ content: `⚡ Thể lực không đủ (${res.stamina}/12).`, flags: MessageFlags.Ephemeral });
          const payload = veilCmd.buildProfilePayload(guildId, userId, interaction.user);
          return interaction.update({
            content: `🧘 Tu luyện hoàn tất! **+${res.xpGain} Tu Vi**${res.stoneGain ? ` · **+${res.stoneGain} Linh Thạch**` : ''}`,
            ...payload
          });
        }
        if (action === 'stabilize') {
          const res = veil.stabilizeCharacter(guildId, userId);
          if (res.error === 'NOT_ENOUGH_COINS') return interaction.reply({ content: `❌ Cần **${res.cost}** ${core.currency.emoji} để thanh tẩy.`, flags: MessageFlags.Ephemeral });
          const payload = veilCmd.buildProfilePayload(guildId, userId, interaction.user);
          return interaction.update({ content: `🕯️ Đã thanh tẩy (-${res.cost} Coin): SAN ${res.character.san}/100, COR ${res.character.cor}/100!`, ...payload });
        }
        if (action === 'battle') {
          const res = veil.startBattle(guildId, userId);
          if (res.error === 'LOW_HP') return interaction.reply({ content: '❤️ HP quá thấp! Hãy thanh tẩy trước.', flags: MessageFlags.Ephemeral });
          return interaction.reply(veilCmd.buildBattlePayload(res.battleId, res.anomaly, res.state, userId));
        }
      }

      if (kind === 'bat') {
        const action = parts[2];
        const battleId = Number(parts[3]);
        const res = veil.performBattleAction(guildId, userId, battleId, action);
        if (res.error === 'BATTLE_NOT_ACTIVE') return interaction.reply({ content: '❌ Trận chiến này đã kết thúc.', flags: MessageFlags.Ephemeral });
        if (res.error === 'LOW_SP') return interaction.reply({ content: `⚡ Không đủ SP (${res.currentSp}/${res.needSp}) để dùng kỹ năng!`, flags: MessageFlags.Ephemeral });

        if (res.outcome === 'ongoing') {
          return interaction.update(veilCmd.buildBattlePayload(battleId, res.anomaly, res.state, userId));
        }

        const color = res.outcome === 'won' ? 0x22c55e : res.outcome === 'retreated' ? 0x64748b : 0xef4444;
        const title = res.outcome === 'won'
          ? (res.sealed ? `🧿 Phong Ấn Thành Công ${res.anomaly.name}!` : `🏆 Đánh Bại ${res.anomaly.name}!`)
          : res.outcome === 'retreated'
            ? `🏃 Đã Rút Lui Khỏi ${res.anomaly.name}`
            : `💀 Thất Bại Trước ${res.anomaly.name}`;

        const extra = res.outcome === 'won'
          ? `\n🎁 **Phần thưởng:** +**${res.coins}** ${core.currency.emoji} · +**${res.xpGain} Tu Vi** · +**${res.stones} Linh Thạch**`
          : '';
        const embed = new EmbedBuilder()
          .setColor(color)
          .setTitle(title)
          .setDescription(res.state.logs.join('\n') + extra);
        return interaction.update({ embeds: [embed], components: [] });
      }

      if (kind === 'rule') {
        const anomalyId = parts[2];
        const optionId = parts[3];
        const res = veil.solveRulePuzzle(guildId, userId, anomalyId, optionId);
        if (res.error) return interaction.reply({ content: '❌ Không thể giải đố quy luật lúc này.', flags: MessageFlags.Ephemeral });
        const msg = res.correct
          ? `✅ **CHÍNH XÁC!** Bạn đã xác minh đúng quy luật của **${res.anomaly.id}**! (+30% Hồ sơ, +2 Linh Thạch, +35 Tu Vi, +6 SAN)\n> _${res.explanation}_`
          : `❌ **SAI QUY LUẬT!** Bạn chịu phản phệ tinh thần (-12 SAN, +5 COR).\n> _${res.explanation}_`;
        return interaction.update({ content: msg, components: [] });
      }

      if (kind === 'q1') {
        const endingKey = parts[2];
        const res = veil.completeMainQuestCh1(guildId, userId, endingKey);
        if (res.error === 'ALREADY_COMPLETED') {
          return interaction.reply({ content: `📜 Bạn đã hoàn thành Chương 1 với **Kết thúc ${res.endingId}** rồi!`, flags: MessageFlags.Ephemeral });
        }
        const embed = new EmbedBuilder()
          .setColor(0x22c55e)
          .setTitle(`📜 ${res.ending.title}`)
          .setDescription([
            res.ending.desc,
            '',
            `🎁 **Phần thưởng:** +**${res.ending.rewardCoins}** ${core.currency.emoji} · +**${res.ending.rewardStones} Linh Thạch**`
          ].join('\n'));
        return interaction.update({ embeds: [embed], components: [] });
      }
    } catch (err) {
      if (isIgnorableRace(err)) return;
      console.error('[veilInteractions] Lỗi:', err);
    }
  }
};
