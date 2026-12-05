const { MessageFlags } = require('discord.js');
const mg = require('../services/minigames');
const gzw = require('../config/core');

function isIgnorableRace(err) {
  const code = Number(err?.code ?? err?.rawError?.code);
  return code === 40060 || code === 10062;
}

const ERROR_TEXT = {
  EXPIRED: '⌛ Phiên chơi này đã hết hạn (sau 15 phút). Hãy gõ lệnh mới để chơi lại nhé!',
  NOT_OWNER: '🙅 Đây là ván chơi của người khác, hãy tự mở ván của riêng bạn nhé!',
  FINISHED: '🏁 Ván chơi này đã kết thúc rồi!',
  OCCUPIED: '⚠️ Ô này đã có người đánh rồi!',
  ALREADY: '⚠️ Ô này đã được lật hoặc đã khớp rồi!',
  INVALID: '⚠️ Vui lòng nhập chữ cái A-Z hợp lệ!'
};

async function replyError(interaction, res) {
  let msg = ERROR_TEXT[res.error] || '⚠️ Không thể thực hiện thao tác này.';
  if (res.error === 'NOT_YOUR_TURN' && res.expectedId) {
    msg = `⏳ Hiện tại là lượt của <@${res.expectedId}>!`;
  }
  await interaction.reply({ content: msg, flags: MessageFlags.Ephemeral });
}

module.exports = {
  name: 'interactionCreate',
  async execute(interaction) {
    const isBtn = interaction.isButton();
    const isModal = interaction.isModalSubmit();
    if (!isBtn && !isModal) return;

    const id = interaction.customId || '';
    if (!id.startsWith('mg:')) return;

    try {
      if (isModal && id.startsWith('mg:hmmodal:')) {
        const sessionId = id.slice('mg:hmmodal:'.length);
        const rawInput = interaction.fields.getTextInputValue('guess');
        const res = mg.playHangmanGuess(sessionId, interaction.user.id, rawInput);
        if (res.error) return await replyError(interaction, res);
        return await interaction.update(res.payload);
      }

      if (!isBtn) return;
      const parts = id.split(':');
      const scope = parts[1];

      if (scope === 'tod') {
        const mode = parts[2] || 'random';
        return await interaction.update(mg.buildTruthOrDare(mode));
      }

      if (scope === 'caro') {
        const [, , sessionId, idxStr] = parts;
        const res = mg.playCaroMove(sessionId, interaction.user.id, Number(idxStr));
        if (res.error) return await replyError(interaction, res);
        return await interaction.update(res.payload);
      }

      if (scope === 'bj') {
        const [, , sessionId, action] = parts;
        const res = mg.playBlackjackAction(sessionId, interaction.user.id, action);
        if (res.error) return await replyError(interaction, res);
        return await interaction.update(res.payload);
      }

      if (scope === 'hm') {
        const [, , sessionId, action] = parts;
        if (action === 'guess') {
          const s = mg.getSession(sessionId);
          if (!s || s.game !== 'hm') return await replyError(interaction, { error: 'EXPIRED' });
          if (s.userId !== interaction.user.id) return await replyError(interaction, { error: 'NOT_OWNER' });
          if (s.finished) return await replyError(interaction, { error: 'FINISHED' });
          return await interaction.showModal(mg.buildHangmanModal(sessionId));
        }
        if (action === 'giveup') {
          const res = mg.giveUpHangman(sessionId, interaction.user.id);
          if (res.error) return await replyError(interaction, res);
          return await interaction.update(res.payload);
        }
      }

      if (scope === 'mem') {
        const [, , sessionId, idxStr] = parts;
        const res = mg.playMemoryFlip(sessionId, interaction.user.id, Number(idxStr));
        if (res.error) return await replyError(interaction, res);
        return await interaction.update(res.payload);
      }

      if (scope === 'fish') {
        const [, , sessionId, pullType] = parts;
        const res = mg.resolveFishing(sessionId, interaction.user.id, pullType);
        if (res.error) return await replyError(interaction, res);
        return await interaction.update(res.payload);
      }

      if (scope === 'fishsell') {
        const ownerId = parts[2];
        if (ownerId !== interaction.user.id) {
          return await replyError(interaction, { error: 'NOT_OWNER' });
        }
        const sold = mg.sellAllFish(interaction.guildId, interaction.user.id);
        if (!sold.ok) {
          return await interaction.reply({
            content: '🧺 Túi của bạn hiện không còn cá chưa bán!',
            flags: MessageFlags.Ephemeral
          });
        }
        const displayName = interaction.member?.displayName || interaction.user.username;
        const bagPayload = mg.renderFishBag(interaction.guildId, interaction.user.id, displayName);
        await interaction.update(bagPayload);
        return await interaction.followUp({
          content: `💰 Đã bán **${sold.count}** con cá, nhận **+${sold.coins}** ${gzw.currency.emoji}!`,
          flags: MessageFlags.Ephemeral
        });
      }
    } catch (err) {
      if (isIgnorableRace(err)) return;
      console.error('[minigameInteractions] Lỗi xử lý tương tác:', err);
      const fallback = { content: '❌ Có lỗi xảy ra khi xử lý minigame.', flags: MessageFlags.Ephemeral };
      if (interaction.replied || interaction.deferred) {
        await interaction.followUp(fallback).catch(() => {});
      } else {
        await interaction.reply(fallback).catch(() => {});
      }
    }
  }
};
