'use strict';

/**
 * GZW Dò Mìn Pro (24 Ô & 3x3) + Sòng Dò Mìn Tự Động 24/7
 * Bản quyền thuộc về HQMT • GZW Team
 */

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  MessageFlags
} = require('discord.js');
const eco = require('../database/economy');
const gzw = require('../config/core');
const { GZW_COLORS, gzwEmbed } = require('./theme');

const activeMinesSessions = new Map();
let roundCounter = 100;

function nextRoundId() {
  roundCounter += 1;
  return roundCounter;
}

/**
 * Tính hệ số thưởng công bằng theo xác suất tổ hợp (RTP 97%).
 */
function calcMinesMultiplier(totalCells, mines, opened) {
  if (opened <= 0) return 1;
  const safeCells = totalCells - mines;
  if (opened > safeCells) return 1;
  let prob = 1;
  for (let i = 0; i < opened; i++) {
    prob *= (safeCells - i) / (totalCells - i);
  }
  if (prob <= 0) return 1;
  const mult = Math.max(1.01, (0.97 / prob));
  return Math.round(mult * 100) / 100;
}

function generateMineSet(totalCells, mines) {
  const pool = Array.from({ length: totalCells }, (_, i) => i);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return new Set(pool.slice(0, mines));
}

function createMinesSession({ guildId, userId, bet, mines, mode = '24' }) {
  const totalCells = mode === '9' ? 9 : 24;
  const safeMines = Math.max(1, Math.min(totalCells - 1, Number(mines || 3)));
  const sessionId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const session = {
    id: sessionId,
    roundId: nextRoundId(),
    guildId,
    userId,
    bet,
    mines: safeMines,
    totalCells,
    mode: totalCells === 9 ? '9' : '24',
    mineSet: generateMineSet(totalCells, safeMines),
    opened: new Set(),
    explodedAt: -1,
    status: 'playing', // playing | cashed_out | boom | cleared
    payout: 0,
    createdAt: Date.now()
  };
  activeMinesSessions.set(sessionId, session);
  setTimeout(() => activeMinesSessions.delete(sessionId), 30 * 60_000).unref();
  return session;
}

function getMinesSession(sessionId) {
  return activeMinesSessions.get(sessionId) || null;
}

function buildMinesComponents(session) {
  const isEnded = session.status !== 'playing';
  const openedCount = session.opened.size;
  const mult = calcMinesMultiplier(session.totalCells, session.mines, openedCount);
  const rows = [];

  if (session.mode === '24') {
    // 5 hàng x 5 cột = 24 ô mìn/kim cương + ô thứ 25 là nút Dừng (Cash Out)
    for (let r = 0; r < 5; r++) {
      const row = new ActionRowBuilder();
      for (let c = 0; c < 5; c++) {
        const idx = r * 5 + c;
        if (idx === 24) {
          row.addComponents(
            new ButtonBuilder()
              .setCustomId(`gzwmines:cashout:${session.id}`)
              .setLabel(openedCount > 0 ? `Dừng (x${mult.toFixed(2)})` : 'Dừng')
              .setEmoji('💰')
              .setStyle(ButtonStyle.Success)
              .setDisabled(isEnded || openedCount === 0)
          );
          continue;
        }
        const isOpened = session.opened.has(idx);
        const isMine = session.mineSet.has(idx);
        const isBoom = session.explodedAt === idx;
        let emoji = '❔';
        let style = ButtonStyle.Secondary;

        if (isBoom) {
          emoji = '💥';
          style = ButtonStyle.Danger;
        } else if (isOpened) {
          emoji = '💎';
          style = ButtonStyle.Success;
        } else if (isEnded) {
          emoji = isMine ? '💣' : '💎';
          style = isMine ? ButtonStyle.Danger : ButtonStyle.Secondary;
        }

        row.addComponents(
          new ButtonBuilder()
            .setCustomId(`gzwmines:tile:${session.id}:${idx}`)
            .setEmoji(emoji)
            .setStyle(style)
            .setDisabled(isEnded || isOpened)
        );
      }
      rows.push(row);
    }
    return rows;
  }

  // Chế độ nhanh 3x3 (9 ô) + hàng nút Cash Out riêng bên dưới
  for (let r = 0; r < 3; r++) {
    const row = new ActionRowBuilder();
    for (let c = 0; c < 3; c++) {
      const idx = r * 3 + c;
      const isOpened = session.opened.has(idx);
      const isMine = session.mineSet.has(idx);
      const isBoom = session.explodedAt === idx;
      let emoji = '❔';
      let style = ButtonStyle.Secondary;

      if (isBoom) {
        emoji = '💥';
        style = ButtonStyle.Danger;
      } else if (isOpened) {
        emoji = '💎';
        style = ButtonStyle.Success;
      } else if (isEnded) {
        emoji = isMine ? '💣' : '💎';
        style = isMine ? ButtonStyle.Danger : ButtonStyle.Secondary;
      }

      row.addComponents(
        new ButtonBuilder()
          .setCustomId(`gzwmines:tile:${session.id}:${idx}`)
          .setEmoji(emoji)
          .setStyle(style)
          .setDisabled(isEnded || isOpened)
      );
    }
    rows.push(row);
  }
  rows.push(
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`gzwmines:cashout:${session.id}`)
        .setLabel(openedCount > 0 ? `Cash Out (x${mult.toFixed(2)})` : 'Cash Out')
        .setEmoji('💵')
        .setStyle(ButtonStyle.Success)
        .setDisabled(isEnded || openedCount === 0)
    )
  );
  return rows;
}

function buildMinesEmbed(client, session) {
  const safeTotal = session.totalCells - session.mines;
  const opened = session.opened.size;
  const curMult = calcMinesMultiplier(session.totalCells, session.mines, opened);
  const nextMult = opened < safeTotal
    ? calcMinesMultiplier(session.totalCells, session.mines, opened + 1)
    : curMult;
  const curCashout = opened > 0 ? Math.round(session.bet * curMult) : 0;
  const nextCashout = Math.round(session.bet * nextMult);

  if (session.status === 'boom') {
    return gzwEmbed(client, {
      color: GZW_COLORS.danger,
      section: `GZW Dò Mìn (${session.totalCells} Ô) • #${session.roundId}`,
      title: `💥 DÒ MÌN • #${session.roundId} — Trúng mìn!`,
      description: [
        `<@${session.userId}> • **${session.mines} mìn** • Đã mở **${opened}/${safeTotal}** ô an toàn`,
        `~~Cash Out: \`${curCashout.toLocaleString('vi-VN')}\` (x${curMult.toFixed(2)})~~`
      ].join('\n'),
      fields: [
        { name: '💵 Tiền cược', value: `**${session.bet.toLocaleString('vi-VN')}** ${gzw.currency.emoji}`, inline: true },
        { name: '💰 Đã nhận', value: `**0** ${gzw.currency.emoji}`, inline: true },
        { name: '📊 Lãi / lỗ', value: `**-${session.bet.toLocaleString('vi-VN')}** ${gzw.currency.emoji}`, inline: true }
      ],
      footer: 'Ván đã kết thúc • Toàn bộ ô đã được mở • HQMT • GZW Team'
    });
  }

  if (session.status === 'cashed_out' || session.status === 'cleared') {
    const profit = session.payout - session.bet;
    return gzwEmbed(client, {
      color: GZW_COLORS.success,
      section: `GZW Dò Mìn (${session.totalCells} Ô) • #${session.roundId}`,
      title: session.status === 'cleared'
        ? `👑 DÒ MÌN • #${session.roundId} — Phá đảo toàn bảng!`
        : `💰 DÒ MÌN • #${session.roundId} — Đã dừng an toàn`,
      description: `<@${session.userId}> • **${session.mines} mìn** • Đã mở **${opened}/${safeTotal}** ô an toàn`,
      fields: [
        { name: '💵 Tiền cược', value: `**${session.bet.toLocaleString('vi-VN')}** ${gzw.currency.emoji}`, inline: true },
        { name: `💰 Đã nhận • x${curMult.toFixed(2)}`, value: `**${session.payout.toLocaleString('vi-VN')}** ${gzw.currency.emoji}\n*Đã gồm vốn cược*`, inline: true },
        { name: '📊 Lãi / lỗ', value: `**+${profit.toLocaleString('vi-VN')}** ${gzw.currency.emoji}`, inline: true }
      ],
      footer: 'Ván đã kết thúc • Toàn bộ ô đã được mở • HQMT • GZW Team'
    });
  }

  return gzwEmbed(client, {
    color: GZW_COLORS.primary,
    section: `GZW Dò Mìn (${session.totalCells} Ô) • #${session.roundId}`,
    title: `💎 DÒ MÌN • #${session.roundId} — Đang đào kho báu`,
    description: [
      `<@${session.userId}> • **Cược:** \`${session.bet.toLocaleString('vi-VN')}\` ${gzw.currency.emoji} • **Mìn:** \`${session.mines}\` • **Đã mở:** \`${opened}/${safeTotal}\``,
      `💰 **Cash Out hiện tại:** \`${curCashout.toLocaleString('vi-VN')}\` ${gzw.currency.emoji} (\`x${curMult.toFixed(2)}\`)`,
      `✨ **Ô tiếp theo:** \`${nextCashout.toLocaleString('vi-VN')}\` ${gzw.currency.emoji} (\`x${nextMult.toFixed(2)}\`)`
    ].join('\n'),
    footer: 'Chọn ô bí ẩn để tìm 💎 hoặc bấm Dừng (Cash Out) bất cứ lúc nào • HQMT • GZW Team'
  });
}

function buildAutoMinesPanelPayload(client) {
  const embed = gzwEmbed(client, {
    color: GZW_COLORS.success,
    section: 'GZW Casino • Sòng Tự Động 24/7',
    title: '💣 SÒNG DÒ MÌN (24 Ô) TỰ ĐỘNG 24/7',
    description: [
      'Chào mừng đến với khu mỏ kho báu GZW!',
      '',
      '• Lưới gồm **24 ô bí ẩn** chứa Kim cương 💎 và Mìn 💣.',
      '• Tự chọn số lượng mìn từ **1 đến 23 quả** (càng nhiều mìn, hệ số nhân càng khủng!).',
      '• Dùng chung ví **GZW Coin** — dừng chốt lời bất cứ lúc nào bằng nút `💰 Dừng`.',
      '• Bấm nút bên dưới để nhập tiền cược, số mìn và bắt đầu chơi ngay tại kênh!'
    ].join('\n'),
    footer: 'Hệ thống Casino tự động GZW • Chúc bạn may mắn! • HQMT • GZW Team'
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('gzwmines:panel_open')
      .setLabel('Đặt Cược & Đào Mìn')
      .setEmoji('💣')
      .setStyle(ButtonStyle.Success)
  );

  return { embeds: [embed], components: [row] };
}

function buildMinesModal() {
  const modal = new ModalBuilder()
    .setCustomId('gzwmines:modal')
    .setTitle('💣 GZW Dò Mìn 24 Ô — Đặt Cược');

  const betInput = new TextInputBuilder()
    .setCustomId('bet')
    .setLabel('Tiền cược GZW Coin (10 – 1.000.000.000)')
    .setStyle(TextInputStyle.Short)
    .setPlaceholder('Ví dụ: 500')
    .setRequired(true)
    .setMaxLength(12);

  const minesInput = new TextInputBuilder()
    .setCustomId('mines')
    .setLabel('Số quả mìn (1 – 23, mặc định 3)')
    .setStyle(TextInputStyle.Short)
    .setPlaceholder('3')
    .setValue('3')
    .setRequired(true)
    .setMaxLength(2);

  modal.addComponents(
    new ActionRowBuilder().addComponents(betInput),
    new ActionRowBuilder().addComponents(minesInput)
  );
  return modal;
}

async function startMinesGame(interaction, client, { bet, mines, mode = '24' }) {
  const guildId = interaction.guildId;
  const userId = interaction.user.id;
  const totalCells = mode === '9' ? 9 : 24;
  const safeMines = Math.max(1, Math.min(totalCells - 1, Number(mines || 3)));
  const safeBet = Math.max(10, Math.min(1000000000, Math.floor(Number(bet || 0))));

  const w = eco.getWallet(guildId, userId);
  if (w.balance < safeBet) {
    return interaction.reply({
      content: `❌ Bạn chỉ có **\`${w.balance.toLocaleString('vi-VN')}\`** ${gzw.currency.emoji}, không đủ cược **\`${safeBet.toLocaleString('vi-VN')}\`**!`,
      flags: MessageFlags.Ephemeral
    });
  }

  eco.spendCoins(guildId, userId, safeBet, 'mines_bet', `Cược Dò Mìn ${totalCells} ô (${safeMines} mìn)`, `mines:bet:${Date.now()}:${userId}`);
  const session = createMinesSession({ guildId, userId, bet: safeBet, mines: safeMines, mode });
  return interaction.reply({
    embeds: [buildMinesEmbed(client, session)],
    components: buildMinesComponents(session)
  });
}

module.exports = {
  calcMinesMultiplier,
  createMinesSession,
  getMinesSession,
  buildMinesComponents,
  buildMinesEmbed,
  buildAutoMinesPanelPayload,
  buildMinesModal,
  startMinesGame
};
