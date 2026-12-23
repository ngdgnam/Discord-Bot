'use strict';

/**
 * Xử lý tương tác bền vững cho Sòng Dò Mìn GZW (24 Ô & 3x3 + Auto Panel 24/7)
 * Bản quyền thuộc về HQMT • GZW Team
 */

const { MessageFlags } = require('discord.js');
const eco = require('../database/economy');
const mines = require('../services/gzwMines');

module.exports = {
  name: 'interactionCreate',
  async execute(interaction, client) {
    if (interaction.isButton() && interaction.customId === 'gzwmines:panel_open') {
      return interaction.showModal(mines.buildMinesModal()).catch(() => {});
    }

    if (interaction.isModalSubmit() && interaction.customId === 'gzwmines:modal') {
      const rawBet = Number(String(interaction.fields.getTextInputValue('bet') || '').replace(/[^\d]/g, ''));
      const rawMines = Number(String(interaction.fields.getTextInputValue('mines') || '').replace(/[^\d]/g, ''));
      if (!Number.isFinite(rawBet) || rawBet < 10 || rawBet > 50000) {
        return interaction.reply({
          content: '❌ Tiền cược phải là số từ **10** đến **50.000** GZW Coin!',
          flags: MessageFlags.Ephemeral
        });
      }
      if (!Number.isFinite(rawMines) || rawMines < 1 || rawMines > 23) {
        return interaction.reply({
          content: '❌ Số lượng mìn phải từ **1** đến **23** quả!',
          flags: MessageFlags.Ephemeral
        });
      }
      return mines.startMinesGame(interaction, client, { bet: rawBet, mines: rawMines, mode: '24' });
    }

    if (!interaction.isButton() || !interaction.customId.startsWith('gzwmines:')) return;

    const parts = interaction.customId.split(':');
    const action = parts[1];
    const sessionId = parts[2];
    const session = mines.getMinesSession(sessionId);

    if (!session) {
      return interaction.reply({
        content: '⌛ Phiên Dò Mìn này đã hết hạn hoặc đã kết thúc.',
        flags: MessageFlags.Ephemeral
      }).catch(() => {});
    }

    if (interaction.user.id !== session.userId) {
      return interaction.reply({
        content: '🚫 Đây là ván Dò Mìn của người khác! Hãy bấm nút trên sòng hoặc dùng `/arcade mine` để mở ván riêng.',
        flags: MessageFlags.Ephemeral
      }).catch(() => {});
    }

    if (session.status !== 'playing') {
      return interaction.reply({
        content: 'ℹ️ Ván Dò Mìn này đã kết thúc rồi.',
        flags: MessageFlags.Ephemeral
      }).catch(() => {});
    }

    if (action === 'cashout') {
      const opened = session.opened.size;
      if (opened <= 0) {
        return interaction.reply({
          content: '⚠️ Bạn cần mở ít nhất 1 ô an toàn trước khi chốt lời!',
          flags: MessageFlags.Ephemeral
        }).catch(() => {});
      }
      const mult = mines.calcMinesMultiplier(session.totalCells, session.mines, opened);
      const payout = Math.round(session.bet * mult);
      session.status = 'cashed_out';
      session.payout = payout;
      eco.addCoins(session.guildId, session.userId, payout, 'mines_win', `Dò Mìn Cash Out x${mult}`, `mines:win:${session.id}`);
      eco.progressQuests(session.guildId, session.userId, 'play', 1);
      return interaction.update({
        embeds: [mines.buildMinesEmbed(client, session)],
        components: mines.buildMinesComponents(session)
      }).catch(() => {});
    }

    if (action === 'tile') {
      const idx = Number(parts[3]);
      if (!Number.isInteger(idx) || idx < 0 || idx >= session.totalCells || session.opened.has(idx)) {
        return interaction.deferUpdate().catch(() => {});
      }

      if (session.mineSet.has(idx)) {
        session.status = 'boom';
        session.explodedAt = idx;
        session.payout = 0;
        eco.progressQuests(session.guildId, session.userId, 'play', 1);
        return interaction.update({
          embeds: [mines.buildMinesEmbed(client, session)],
          components: mines.buildMinesComponents(session)
        }).catch(() => {});
      }

      session.opened.add(idx);
      const safeTotal = session.totalCells - session.mines;
      if (session.opened.size >= safeTotal) {
        const mult = mines.calcMinesMultiplier(session.totalCells, session.mines, session.opened.size);
        const payout = Math.round(session.bet * mult);
        session.status = 'cleared';
        session.payout = payout;
        eco.addCoins(session.guildId, session.userId, payout, 'mines_clear', `Phá đảo Dò Mìn x${mult}`, `mines:clear:${session.id}`);
        eco.progressQuests(session.guildId, session.userId, 'play', 1);
      }

      return interaction.update({
        embeds: [mines.buildMinesEmbed(client, session)],
        components: mines.buildMinesComponents(session)
      }).catch(() => {});
    }
  }
};
