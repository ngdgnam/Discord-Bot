'use strict';

const { EmbedBuilder, MessageFlags } = require('discord.js');
const petSvc = require('../services/pet');
const petData = require('../services/petData');
const core = require('../config/core');

const isIgnorableRace = (err) => Boolean(err && (err.code === 40060 || err.code === 10062));

module.exports = {
  name: 'interactionCreate',
  async execute(interaction) {
    if (!interaction.isButton() || !interaction.guildId) return;
    const id = interaction.customId || '';
    if (!id.startsWith('pet:')) return;

    try {
      const parts = id.split(':');
      const kind = parts[1];

      if (kind === 'pvp_accept' || kind === 'pvp_decline') {
        const challengerId = parts[2];
        const targetId = parts[3];
        if (interaction.user.id !== targetId) {
          return interaction.reply({ content: '❌ Chỉ người được thách đấu mới có thể bấm nút này!', flags: MessageFlags.Ephemeral });
        }
        if (kind === 'pvp_decline') {
          return interaction.update({
            content: `✖️ <@${targetId}> đã từ chối lời thách đấu Pet PvP của <@${challengerId}>.`,
            embeds: [],
            components: []
          });
        }
        const res = petSvc.battlePvp(interaction.guildId, challengerId, targetId);
        if (res.error) {
          return interaction.update({ content: '❌ Không thể bắt đầu trận PvP (một trong hai người không có Pet).', embeds: [], components: [] });
        }
        const winSp = petData.getSpecies(res.winnerPet.species);
        const embed = new EmbedBuilder()
          .setColor(0x22c55e)
          .setTitle(`🏆 Đấu Trường Pet PvP • ${winSp.emoji} ${res.winnerPet.name} Chiến Thắng!`)
          .setDescription([
            res.sim.log.join('\n'),
            '',
            `🥇 **Người thắng:** <@${res.winnerUserId}> (**+${res.reward}** ${core.currency.emoji} · **+50 XP**)`,
            `🥈 **Tham gia:** <@${res.loserUserId}> (**+18 XP**)`
          ].join('\n'))
          .setTimestamp();
        return interaction.update({ content: null, embeds: [embed], components: [] });
      }

      if (kind === 'act') {
        const action = parts[2];
        const ownerId = parts[3];
        if (interaction.user.id !== ownerId) {
          return interaction.reply({ content: '❌ Đây là Pet của người khác! Dùng `/pet status` để mở bảng Pet của riêng bạn.', flags: MessageFlags.Ephemeral });
        }

        let res;
        if (action === 'feed') res = petSvc.feedPet(interaction.guildId, ownerId);
        else if (action === 'play') res = petSvc.playWithPet(interaction.guildId, ownerId);
        else if (action === 'clean') res = petSvc.cleanPet(interaction.guildId, ownerId);
        else if (action === 'sleep') res = petSvc.sleepPet(interaction.guildId, ownerId);
        else if (action === 'pet') res = petSvc.petAffection(interaction.guildId, ownerId);
        else if (action === 'kick') res = petSvc.kickPetChaos(interaction.guildId, ownerId);
        else if (action === 'walk') res = petSvc.walkPet(interaction.guildId, ownerId);
        else if (action === 'train') res = petSvc.trainPet(interaction.guildId, ownerId);
        else if (action === 'evolve') res = petSvc.evolvePet(interaction.guildId, ownerId);
        else if (action === 'battle') {
          const b = petSvc.battlePve(interaction.guildId, ownerId);
          if (b.error === 'COOLDOWN') return interaction.reply({ content: `⏳ Pet cần nghỉ thêm **${b.waitSec} giây** trước trận đánh tiếp theo.`, flags: MessageFlags.Ephemeral });
          if (b.error === 'TIRED') return interaction.reply({ content: '😴 Pet quá mệt! Hãy bấm **😴 Ngủ** để hồi Năng lượng.', flags: MessageFlags.Ephemeral });
          if (b.error === 'LOW_HP') return interaction.reply({ content: '❤️ Sức khoẻ Pet đang yếu! Hãy bấm **😴 Ngủ** hoặc **🍖 Cho ăn** trước.', flags: MessageFlags.Ephemeral });
          if (b.error) return interaction.reply({ content: '❌ Không thể chiến đấu lúc này.', flags: MessageFlags.Ephemeral });
          res = {
            ok: true,
            message: `${b.won ? `🏆 Thắng ${b.foe.emoji} **${b.foe.name}**!` : `💥 Thua trước ${b.foe.emoji} **${b.foe.name}**!`} **+${b.coins}** ${core.currency.emoji} · **+${b.xpGain} XP**${b.leveledUp ? ` · 🎉 LÊN CẤP ${b.pet.level}!` : ''}`
          };
        }

        if (!res || res.error) {
          const errMap = {
            NO_PET: '🐾 Bạn chưa có Pet. Dùng `/pet adopt` trước nhé!',
            TIRED: '😴 Pet quá mệt rồi! Hãy bấm **😴 Ngủ** để hồi Năng lượng.',
            HUNGRY: '🍖 Pet đói quá! Hãy bấm **🍖 Cho ăn** trước nhé.',
            COOLDOWN: `⏳ Chờ thêm **${res?.waitMin || 1} phút** nữa để thực hiện lại hành động này.`,
            MAX_STAGE: '👑 Pet của bạn đã đạt **Bậc tiến hoá tối đa (Bậc 3)**!',
            NEED_LEVEL_OR_STONE: `✨ Cần đạt **Level ${res?.needLevel || 10}** (hoặc mua 💎 Đá Tiến Hoá ở \`/pet shop\`) để tiến hoá!`
          };
          return interaction.reply({ content: errMap[res?.error] || '❌ Không thể thực hiện hành động này.', flags: MessageFlags.Ephemeral });
        }

        await interaction.deferUpdate();
        const payload = petSvc.buildPetDashboardPayload(interaction.guildId, ownerId, interaction.user, res.message);
        return interaction.editReply({ ...payload, attachments: [] });
      }
    } catch (err) {
      if (isIgnorableRace(err)) return;
      console.error('⚠️  Lỗi petInteractions:', err);
      if (!interaction.replied && !interaction.deferred) {
        await interaction.reply({ content: '❌ Có lỗi khi tương tác với Pet. Hãy thử lại!', flags: MessageFlags.Ephemeral }).catch(() => {});
      }
    }
  }
};
