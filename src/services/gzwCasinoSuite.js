'use strict';

const eco = require('../database/economy');
const db = require('../database/db');
const gzw = require('../config/core');
const { GZW_COLORS, gzwEmbed } = require('./theme');

const MAX_CASINO_BET = 1_000_000_000;
const MIN_CASINO_BET = 10;

const SUITS = ['♠️', '♥️', '♦️', '♣️'];
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const RED_NUMBERS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

function createDeck() {
  const deck = [];
  for (const s of SUITS) {
    for (let i = 0; i < RANKS.length; i++) {
      deck.push({ rank: RANKS[i], suit: s, value: i + 1, label: `${RANKS[i]}${s}` });
    }
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function recordCasinoStat(guildId, userId, bet, payout) {
  try {
    db.prepare(`
      INSERT INTO casino_stats (guildId, userId, bets, wins, totalWagered, totalWon, updatedAt)
      VALUES (?, ?, 1, ?, ?, ?, ?)
      ON CONFLICT(guildId, userId) DO UPDATE SET
        bets = bets + 1,
        wins = wins + excluded.wins,
        totalWagered = totalWagered + excluded.totalWagered,
        totalWon = totalWon + excluded.totalWon,
        updatedAt = excluded.updatedAt
    `).run(guildId, userId, payout > bet ? 1 : 0, bet, payout, Date.now());
  } catch { /* bỏ qua nếu bảng chưa có */ }
}

function takeBet(guildId, userId, rawBet, gameKey, label) {
  const bet = Math.max(MIN_CASINO_BET, Math.min(MAX_CASINO_BET, Math.floor(Number(rawBet) || 0)));
  const wallet = eco.getWallet(guildId, userId);
  if (wallet.balance < bet) {
    return {
      ok: false,
      error: `❌ Bạn chỉ còn **\`${wallet.balance.toLocaleString('vi-VN')}\`** ${gzw.currency.emoji}, không đủ để cược **\`${bet.toLocaleString('vi-VN')}\`**!`
    };
  }
  const now = Date.now();
  eco.spendCoins(guildId, userId, bet, `casino_${gameKey}_bet`, `Cược ${label} ${bet}`, `cas:${gameKey}:bet:${now}:${userId}`);
  return { ok: true, bet, now };
}

function settleBet(guildId, userId, bet, payout, gameKey, label) {
  const safePayout = Math.max(0, Math.floor(Number(payout) || 0));
  if (safePayout > 0) {
    eco.addCoins(guildId, userId, safePayout, `casino_${gameKey}_win`, `Thắng ${label} +${safePayout}`, `cas:${gameKey}:win:${Date.now()}:${userId}`);
  }
  recordCasinoStat(guildId, userId, bet, safePayout);
  const balance = eco.getWallet(guildId, userId).balance;
  return { payout: safePayout, profit: safePayout - bet, balance };
}

// ==================== 1. BACCARAT (Bài Cào 9 Nút) ====================
function baccaratVal(card) {
  return card.value >= 10 ? 0 : card.value;
}
function baccaratPoints(hand) {
  return hand.reduce((s, c) => s + baccaratVal(c), 0) % 10;
}

function playBaccarat(client, guildId, userId, side, rawBet) {
  const took = takeBet(guildId, userId, rawBet, 'baccarat', 'Baccarat');
  if (!took.ok) return took;
  const { bet } = took;

  const deck = createDeck();
  const player = [deck.pop(), deck.pop()];
  const banker = [deck.pop(), deck.pop()];

  let pPts = baccaratPoints(player);
  let bPts = baccaratPoints(banker);

  // Luật rút lá thứ 3 chuẩn Baccarat
  if (pPts < 8 && bPts < 8) {
    let pThird = null;
    if (pPts <= 5) {
      pThird = deck.pop();
      player.push(pThird);
      pPts = baccaratPoints(player);
    }
    if (!pThird) {
      if (bPts <= 5) {
        banker.push(deck.pop());
        bPts = baccaratPoints(banker);
      }
    } else {
      const v3 = baccaratVal(pThird);
      const bankerDraws = bPts <= 2
        || (bPts === 3 && v3 !== 8)
        || (bPts === 4 && v3 >= 2 && v3 <= 7)
        || (bPts === 5 && v3 >= 4 && v3 <= 7)
        || (bPts === 6 && (v3 === 6 || v3 === 7));
      if (bankerDraws) {
        banker.push(deck.pop());
        bPts = baccaratPoints(banker);
      }
    }
  }

  const winner = pPts > bPts ? 'player' : (bPts > pPts ? 'banker' : 'tie');
  let payout = 0;
  if (side === winner) {
    if (side === 'player') payout = Math.floor(bet * 2);
    else if (side === 'banker') payout = Math.floor(bet * 1.95);
    else payout = Math.floor(bet * 9);
  } else if (winner === 'tie' && side !== 'tie') {
    // Hoà hoàn tiền cược cho cửa Player/Banker
    payout = bet;
  }

  const res = settleBet(guildId, userId, bet, payout, 'baccarat', 'Baccarat');
  const sideLabel = { player: '🔵 Player (Con)', banker: '🔴 Banker (Cái)', tie: '🟢 Tie (Hoà)' };
  const resultLine = payout > bet
    ? `🎉 **THẮNG LỚN!** Nhận **+${res.payout.toLocaleString('vi-VN')}** ${gzw.currency.emoji} *(lãi +${res.profit.toLocaleString('vi-VN')})*`
    : payout === bet
      ? `⚖️ **HOÀ!** Hoàn lại **${bet.toLocaleString('vi-VN')}** ${gzw.currency.emoji}`
      : `💨 **THUA!** Mất **-${bet.toLocaleString('vi-VN')}** ${gzw.currency.emoji}`;

  return {
    ok: true,
    embed: gzwEmbed(client, {
      color: payout > bet ? GZW_COLORS.success : (payout === bet ? GZW_COLORS.warning : GZW_COLORS.danger),
      section: 'GZW Casino • Baccarat',
      title: '🃏 BACCARAT HOÀNG GIA GZW',
      description: [
        `🎯 **Cửa bạn đặt:** ${sideLabel[side]} · 💵 **Cược:** \`${bet.toLocaleString('vi-VN')}\` ${gzw.currency.emoji}`,
        '┄・✦────────── ⇌ •• ⇌ ──────────・✦・┄',
        `🔵 **Player:** ${player.map((c) => `\`${c.label}\``).join(' ')} ➔ **${pPts} điểm**`,
        `🔴 **Banker:** ${banker.map((c) => `\`${c.label}\``).join(' ')} ➔ **${bPts} điểm**`,
        `🏆 **Kết quả:** ${sideLabel[winner]}`,
        '',
        resultLine,
        `> 💳 **Số dư hiện tại:** **\`${res.balance.toLocaleString('vi-VN')}\`** ${gzw.currency.emoji}`
      ].join('\n')
    })
  };
}

// ==================== 2. RỒNG HỔ (Dragon Tiger) ====================
function playRongHo(client, guildId, userId, side, rawBet) {
  const took = takeBet(guildId, userId, rawBet, 'rongho', 'Rồng Hổ');
  if (!took.ok) return took;
  const { bet } = took;

  const deck = createDeck();
  const dragon = deck.pop();
  const tiger = deck.pop();
  const winner = dragon.value > tiger.value ? 'dragon' : (tiger.value > dragon.value ? 'tiger' : 'tie');

  let payout = 0;
  if (side === winner) {
    payout = side === 'tie' ? Math.floor(bet * 9) : Math.floor(bet * 2);
  } else if (winner === 'tie' && side !== 'tie') {
    payout = Math.floor(bet * 0.5); // Luật Rồng Hổ: ra Hoà hoàn 50% cược
  }

  const res = settleBet(guildId, userId, bet, payout, 'rongho', 'Rồng Hổ');
  const map = { dragon: '🐉 Rồng', tiger: '🐯 Hổ', tie: '⚖️ Hoà' };
  const outcome = payout > bet
    ? `🎉 **THẮNG!** Nhận **+${res.payout.toLocaleString('vi-VN')}** ${gzw.currency.emoji}`
    : payout > 0
      ? `⚖️ **RA HOÀ!** Hoàn 50% cược (**+${res.payout.toLocaleString('vi-VN')}** ${gzw.currency.emoji})`
      : `💨 **THUA!** Mất **-${bet.toLocaleString('vi-VN')}** ${gzw.currency.emoji}`;

  return {
    ok: true,
    embed: gzwEmbed(client, {
      color: payout > bet ? GZW_COLORS.success : (payout > 0 ? GZW_COLORS.warning : GZW_COLORS.danger),
      section: 'GZW Casino • Rồng Hổ',
      title: '🐉 RỒNG HỔ ĐẠI CHIẾN 🐯',
      description: [
        `🎯 **Cửa bạn chọn:** ${map[side]} · 💵 **Cược:** \`${bet.toLocaleString('vi-VN')}\` ${gzw.currency.emoji}`,
        '┄・✦────────── ⇌ •• ⇌ ──────────・✦・┄',
        `🐉 **Rồng:** \`${dragon.label}\` (${dragon.value} điểm)   ⚔️   🐯 **Hổ:** \`${tiger.label}\` (${tiger.value} điểm)`,
        `🏆 **Bên thắng:** **${map[winner]}**`,
        '',
        outcome,
        `> 💳 **Số dư hiện tại:** **\`${res.balance.toLocaleString('vi-VN')}\`** ${gzw.currency.emoji}`
      ].join('\n')
    })
  };
}

// ==================== 3. ROULETTE HOÀNG GIA (0–36) ====================
function playRoulette(client, guildId, userId, betType, exactNum, rawBet) {
  const took = takeBet(guildId, userId, rawBet, 'roulette', 'Roulette');
  if (!took.ok) return took;
  const { bet } = took;

  const spin = Math.floor(Math.random() * 37); // 0..36
  const color = spin === 0 ? 'green' : (RED_NUMBERS.has(spin) ? 'red' : 'black');
  const colorEmoji = color === 'green' ? '🟢' : (color === 'red' ? '🔴' : '⚫');

  let mult = 0;
  let choiceLabel = '';
  if (exactNum !== null && exactNum !== undefined) {
    choiceLabel = `🎯 Số chính xác **${exactNum}** (x36)`;
    if (spin === exactNum) mult = 36;
  } else {
    const labels = {
      red: '🔴 Đỏ (x2)',
      black: '⚫ Đen (x2)',
      even: '⚡ Chẵn (x2)',
      odd: '🔥 Lẻ (x2)',
      dozen1: '1️⃣ Nhóm 1–12 (x3)',
      dozen2: '2️⃣ Nhóm 13–24 (x3)',
      dozen3: '3️⃣ Nhóm 25–36 (x3)',
      zero: '🟢 Số 0 Xanh (x36)'
    };
    choiceLabel = labels[betType] || '🔴 Đỏ (x2)';
    if (betType === 'red' && color === 'red') mult = 2;
    else if (betType === 'black' && color === 'black') mult = 2;
    else if (betType === 'even' && spin > 0 && spin % 2 === 0) mult = 2;
    else if (betType === 'odd' && spin % 2 === 1) mult = 2;
    else if (betType === 'dozen1' && spin >= 1 && spin <= 12) mult = 3;
    else if (betType === 'dozen2' && spin >= 13 && spin <= 24) mult = 3;
    else if (betType === 'dozen3' && spin >= 25 && spin <= 36) mult = 3;
    else if (betType === 'zero' && spin === 0) mult = 36;
  }

  const payout = mult > 0 ? Math.floor(bet * mult) : 0;
  const res = settleBet(guildId, userId, bet, payout, 'roulette', 'Roulette');

  return {
    ok: true,
    embed: gzwEmbed(client, {
      color: payout > 0 ? GZW_COLORS.success : GZW_COLORS.danger,
      section: 'GZW Casino • Roulette',
      title: '🎡 ROULETTE HOÀNG GIA GZW',
      description: [
        `🎯 **Bạn đặt:** ${choiceLabel} · 💵 **Cược:** \`${bet.toLocaleString('vi-VN')}\` ${gzw.currency.emoji}`,
        '┄・✦────────── ⇌ •• ⇌ ──────────・✦・┄',
        `# ${colorEmoji} Ô TRÚNG: **${spin}**`,
        '',
        payout > 0
          ? `🎉 **TRÚNG THƯỞNG x${mult}!** Nhận **+${res.payout.toLocaleString('vi-VN')}** ${gzw.currency.emoji}`
          : `💨 **TRƯỢT RỒI!** Mất **-${bet.toLocaleString('vi-VN')}** ${gzw.currency.emoji}`,
        `> 💳 **Số dư hiện tại:** **\`${res.balance.toLocaleString('vi-VN')}\`** ${gzw.currency.emoji}`
      ].join('\n')
    })
  };
}

// ==================== 4. XÓC ĐĨA 4 QUÂN VỊ ====================
function playXocDia(client, guildId, userId, side, rawBet) {
  const took = takeBet(guildId, userId, rawBet, 'xocdia', 'Xóc Đĩa');
  if (!took.ok) return took;
  const { bet } = took;

  const coins = [0, 1, 2, 3].map(() => (Math.random() < 0.5 ? 'red' : 'white'));
  const reds = coins.filter((c) => c === 'red').length;
  const whites = 4 - reds;
  const visual = coins.map((c) => (c === 'red' ? '🔴' : '⚪')).join('  ');

  let mult = 0;
  if (side === 'chan' && reds % 2 === 0) mult = 1.95;
  else if (side === 'le' && reds % 2 === 1) mult = 1.95;
  else if (side === '4do' && reds === 4) mult = 14;
  else if (side === '4trang' && whites === 4) mult = 14;
  else if (side === '3do' && reds === 3) mult = 3.8;
  else if (side === '3trang' && whites === 3) mult = 3.8;

  const payout = mult > 0 ? Math.floor(bet * mult) : 0;
  const res = settleBet(guildId, userId, bet, payout, 'xocdia', 'Xóc Đĩa');
  const labels = {
    chan: '⚡ Chẵn (x1.95)',
    le: '🔥 Lẻ (x1.95)',
    '4do': '🔴 4 Đỏ (x14)',
    '4trang': '⚪ 4 Trắng (x14)',
    '3do': '🎯 3 Đỏ 1 Trắng (x3.8)',
    '3trang': '🎯 3 Trắng 1 Đỏ (x3.8)'
  };

  return {
    ok: true,
    embed: gzwEmbed(client, {
      color: payout > 0 ? GZW_COLORS.success : GZW_COLORS.danger,
      section: 'GZW Casino • Xóc Đĩa',
      title: '🥣 XÓC ĐĨA GZW 4 QUÂN VỊ',
      description: [
        `🎯 **Cửa đặt:** ${labels[side]} · 💵 **Cược:** \`${bet.toLocaleString('vi-VN')}\` ${gzw.currency.emoji}`,
        '┄・✦────────── ⇌ •• ⇌ ──────────・✦・┄',
        `# [  ${visual}  ]`,
        `📊 **Kết quả:** \`${reds} Đỏ · ${whites} Trắng\` (**${reds % 2 === 0 ? 'CHẴN' : 'LẺ'}**)`,
        '',
        payout > 0
          ? `🎉 **ĂN ĐẬM x${mult}!** Nhận **+${res.payout.toLocaleString('vi-VN')}** ${gzw.currency.emoji}`
          : `💨 **MẤT CƯỢC!** **-${bet.toLocaleString('vi-VN')}** ${gzw.currency.emoji}`,
        `> 💳 **Số dư hiện tại:** **\`${res.balance.toLocaleString('vi-VN')}\`** ${gzw.currency.emoji}`
      ].join('\n')
    })
  };
}

// ==================== 5. BÀI 3 CÂY (SO ĐIỂM NHÀ CÁI) ====================
function evalBaCay(hand) {
  const vals = hand.map((c) => c.value);
  const isSap = vals[0] === vals[1] && vals[1] === vals[2];
  const rawSum = vals.reduce((a, b) => a + b, 0);
  const pts = rawSum % 10 === 0 ? 10 : rawSum % 10;
  return {
    isSap,
    pts,
    score: isSap ? 100 + vals[0] : pts,
    label: isSap ? `🔥 SÁP ${hand[0].rank}` : (pts === 10 ? '👑 10 NÚT (MƯỜI)' : `${pts} nút`)
  };
}

function playBaCay(client, guildId, userId, rawBet) {
  const took = takeBet(guildId, userId, rawBet, 'bacay', 'Bài 3 Cây');
  if (!took.ok) return took;
  const { bet } = took;

  // Bộ bài 3 cây chỉ gồm A..9 (36 lá)
  const deck = createDeck().filter((c) => c.value <= 9);
  const userHand = [deck.pop(), deck.pop(), deck.pop()];
  const houseHand = [deck.pop(), deck.pop(), deck.pop()];
  const u = evalBaCay(userHand);
  const h = evalBaCay(houseHand);

  let payout = 0;
  let status = '';
  if (u.score > h.score) {
    const mult = u.isSap ? 5 : (u.pts === 10 ? 2.5 : 2);
    payout = Math.floor(bet * mult);
    status = `🎉 **BẠN THẮNG x${mult}!** Nhận **+${payout.toLocaleString('vi-VN')}** ${gzw.currency.emoji}`;
  } else if (u.score === h.score) {
    payout = bet;
    status = `⚖️ **HOÀ ĐIỂM!** Hoàn lại **${bet.toLocaleString('vi-VN')}** ${gzw.currency.emoji}`;
  } else {
    status = `💨 **NHÀ CÁI THẮNG!** Mất **-${bet.toLocaleString('vi-VN')}** ${gzw.currency.emoji}`;
  }

  const res = settleBet(guildId, userId, bet, payout, 'bacay', 'Bài 3 Cây');
  return {
    ok: true,
    embed: gzwEmbed(client, {
      color: payout > bet ? GZW_COLORS.success : (payout === bet ? GZW_COLORS.warning : GZW_COLORS.danger),
      section: 'GZW Casino • Bài 3 Cây',
      title: '🎴 BÀI 3 CÂY — ĐẤU NHÀ CÁI',
      description: [
        `💵 **Tiền cược:** \`${bet.toLocaleString('vi-VN')}\` ${gzw.currency.emoji}`,
        '┄・✦────────── ⇌ •• ⇌ ──────────・✦・┄',
        `👤 **Bài của bạn:** ${userHand.map((c) => `\`${c.label}\``).join(' ')} ➔ **${u.label}**`,
        `🏦 **Bài Nhà Cái:** ${houseHand.map((c) => `\`${c.label}\``).join(' ')} ➔ **${h.label}**`,
        '',
        status,
        `> 💳 **Số dư hiện tại:** **\`${res.balance.toLocaleString('vi-VN')}\`** ${gzw.currency.emoji}`
      ].join('\n')
    })
  };
}

// ==================== 6. CRASH TÊN LỬA ====================
function playCrash(client, guildId, userId, targetMult, rawBet) {
  const took = takeBet(guildId, userId, rawBet, 'crash', 'Crash');
  if (!took.ok) return took;
  const { bet } = took;

  const target = Math.max(1.1, Math.min(50, Math.round(Number(targetMult) * 100) / 100));
  // Phân phối Crash công bằng (~4% house edge)
  const r = Math.random();
  const crashPoint = r < 0.04 ? 1.00 : Math.min(100, Math.max(1.01, Math.floor((0.96 / (1 - r)) * 100) / 100));

  const won = crashPoint >= target;
  const payout = won ? Math.floor(bet * target) : 0;
  const res = settleBet(guildId, userId, bet, payout, 'crash', 'Crash');

  return {
    ok: true,
    embed: gzwEmbed(client, {
      color: won ? GZW_COLORS.success : GZW_COLORS.danger,
      section: 'GZW Casino • Crash Tên Lửa',
      title: won ? '🚀 CHỐT LỜI THÀNH CÔNG!' : '💥 TÊN LỬA ĐÃ PHÁT NỔ!',
      description: [
        `🎯 **Mức chốt lời của bạn:** \`x${target.toFixed(2)}\` · 💵 **Cược:** \`${bet.toLocaleString('vi-VN')}\` ${gzw.currency.emoji}`,
        '┄・✦────────── ⇌ •• ⇌ ──────────・✦・┄',
        `# ${won ? '🚀' : '💥'} Điểm nổ: **x${crashPoint.toFixed(2)}**`,
        '',
        won
          ? `🎉 **NHẢY DÙ KỊP LÚC!** Nhận **+${res.payout.toLocaleString('vi-VN')}** ${gzw.currency.emoji} *(lãi +${res.profit.toLocaleString('vi-VN')})*`
          : `💨 **CHÁY TÀI KHOẢN!** Mất **-${bet.toLocaleString('vi-VN')}** ${gzw.currency.emoji}`,
        `> 💳 **Số dư hiện tại:** **\`${res.balance.toLocaleString('vi-VN')}\`** ${gzw.currency.emoji}`
      ].join('\n')
    })
  };
}

// ==================== 7. CAO THẤP (HI-LO BÀI TÂY) ====================
function playHiLo(client, guildId, userId, guess, rawBet) {
  const took = takeBet(guildId, userId, rawBet, 'hilo', 'Cao Thấp');
  if (!took.ok) return took;
  const { bet } = took;

  const deck = createDeck();
  const baseCard = deck.pop();
  const nextCard = deck.pop();

  let mult = 0;
  let won = false;
  if (guess === 'high') {
    won = nextCard.value > baseCard.value;
    mult = 1.95;
  } else if (guess === 'low') {
    won = nextCard.value < baseCard.value;
    mult = 1.95;
  } else {
    won = nextCard.value === baseCard.value;
    mult = 11;
  }

  const payout = won ? Math.floor(bet * mult) : (nextCard.value === baseCard.value && guess !== 'equal' ? bet : 0);
  const res = settleBet(guildId, userId, bet, payout, 'hilo', 'Cao Thấp');
  const guessMap = { high: '📈 Cao Hơn (x1.95)', low: '📉 Thấp Hơn (x1.95)', equal: '⚡ Bằng Nhau (x11)' };

  return {
    ok: true,
    embed: gzwEmbed(client, {
      color: payout > bet ? GZW_COLORS.success : (payout === bet ? GZW_COLORS.warning : GZW_COLORS.danger),
      section: 'GZW Casino • Cao Thấp (Hi-Lo)',
      title: '🃏 CAO THẤP BÀI TÂY GZW',
      description: [
        `🎯 **Dự đoán:** ${guessMap[guess]} · 💵 **Cược:** \`${bet.toLocaleString('vi-VN')}\` ${gzw.currency.emoji}`,
        '┄・✦────────── ⇌ •• ⇌ ──────────・✦・┄',
        `🃏 **Lá gốc:** \`${baseCard.label}\` (${baseCard.value})  ➔  **Lá rút ra:** \`${nextCard.label}\` (${nextCard.value})`,
        '',
        payout > bet
          ? `🎉 **ĐOÁN TRÚNG x${mult}!** Nhận **+${res.payout.toLocaleString('vi-VN')}** ${gzw.currency.emoji}`
          : payout === bet
            ? `⚖️ **BẰNG ĐIỂM!** Hoàn lại **${bet.toLocaleString('vi-VN')}** ${gzw.currency.emoji}`
            : `💨 **SAI RỒI!** Mất **-${bet.toLocaleString('vi-VN')}** ${gzw.currency.emoji}`,
        `> 💳 **Số dư hiện tại:** **\`${res.balance.toLocaleString('vi-VN')}\`** ${gzw.currency.emoji}`
      ].join('\n')
    })
  };
}

module.exports = {
  MAX_CASINO_BET,
  MIN_CASINO_BET,
  playBaccarat,
  playRongHo,
  playRoulette,
  playXocDia,
  playBaCay,
  playCrash,
  playHiLo
};
