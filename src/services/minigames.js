'use strict';

const crypto = require('crypto');
const {
  EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  ModalBuilder, TextInputBuilder, TextInputStyle
} = require('discord.js');
const db = require('../database/db');
const eco = require('../database/economy');
const gzw = require('../config/core');

const SESSION_TTL_MS = 10 * 60_000;
const sessions = new Map();

function createSession(data) {
  const id = crypto.randomBytes(4).toString('hex');
  sessions.set(id, { ...data, id, createdAt: Date.now() });
  if (sessions.size > 500) {
    const now = Date.now();
    for (const [k, v] of sessions) if (now - v.createdAt > SESSION_TTL_MS) sessions.delete(k);
  }
  return sessions.get(id);
}

function getSession(id) {
  const s = sessions.get(id);
  if (!s) return null;
  if (Date.now() - s.createdAt > SESSION_TTL_MS) {
    sessions.delete(id);
    return null;
  }
  return s;
}

const fmt = (n) => Number(n || 0).toLocaleString('vi-VN');
const randInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

/* ============================================================================
 * 1) CARO / TIC-TAC-TOE (3x3 PvP & PvBot)
 * ========================================================================== */
const WIN_LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6]
];

function checkCaroWinner(board) {
  for (const [a, b, c] of WIN_LINES) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return { winner: board[a], line: [a, b, c] };
    }
  }
  if (board.every(Boolean)) return { winner: 'DRAW', line: [] };
  return null;
}

function pickBotCaroMove(board) {
  const empty = [];
  for (let i = 0; i < 9; i++) if (!board[i]) empty.push(i);
  if (!empty.length) return -1;

  // 1) Thắng ngay nếu có thể
  for (const idx of empty) {
    const copy = [...board];
    copy[idx] = 'O';
    if (checkCaroWinner(copy)?.winner === 'O') return idx;
  }
  // 2) Chặn đối thủ thắng
  for (const idx of empty) {
    const copy = [...board];
    copy[idx] = 'X';
    if (checkCaroWinner(copy)?.winner === 'X') return idx;
  }
  // 3) Ưu tiên ô giữa hoặc góc
  if (!board[4]) return 4;
  const corners = [0, 2, 6, 8].filter((i) => !board[i]);
  if (corners.length) return corners[Math.floor(Math.random() * corners.length)];
  return empty[Math.floor(Math.random() * empty.length)];
}

function startCaro(guildId, playerX, playerO = null) {
  return createSession({
    game: 'caro',
    guildId,
    playerX,
    playerO, // null = đấu với Bot
    turn: 'X',
    board: Array(9).fill(null),
    finished: false,
    resultText: null,
    winLine: []
  });
}

function renderCaro(s) {
  const vsBot = !s.playerO;
  const statusLine = s.finished
    ? s.resultText
    : `Lượt hiện tại: ${s.turn === 'X' ? `❌ <@${s.playerX}>` : `⭕ ${vsBot ? 'Bot GZW' : `<@${s.playerO}>`}`}`;

  const embed = new EmbedBuilder()
    .setColor(s.finished ? 0x22c55e : gzw.brandColor)
    .setTitle(`❎ Cờ Ca-rô 3×3 ${vsBot ? '(vs Bot)' : '(PvP)'}`)
    .setDescription(`❌ <@${s.playerX}> vs ⭕ ${vsBot ? 'Bot GZW' : `<@${s.playerO}>`}\n\n${statusLine}`);

  const winSet = new Set(s.winLine || []);
  const rows = [];
  for (let r = 0; r < 3; r++) {
    const row = new ActionRowBuilder();
    for (let c = 0; c < 3; c++) {
      const idx = r * 3 + c;
      const cell = s.board[idx];
      const style = winSet.has(idx)
        ? ButtonStyle.Success
        : cell === 'X'
          ? ButtonStyle.Primary
          : cell === 'O'
            ? ButtonStyle.Danger
            : ButtonStyle.Secondary;
      row.addComponents(
        new ButtonBuilder()
          .setCustomId(`mg:caro:${s.id}:${idx}`)
          .setLabel(cell === 'X' ? '❌' : cell === 'O' ? '⭕' : '·')
          .setStyle(style)
          .setDisabled(Boolean(cell) || s.finished)
      );
    }
    rows.push(row);
  }
  return { embeds: [embed], components: rows, allowedMentions: { parse: [] } };
}

function playCaroMove(sessionId, userId, cellIdx) {
  const s = getSession(sessionId);
  if (!s || s.game !== 'caro') return { error: 'EXPIRED' };
  if (s.finished) return { error: 'FINISHED' };

  const expectedId = s.turn === 'X' ? s.playerX : s.playerO;
  if (expectedId && userId !== expectedId) {
    return { error: 'NOT_YOUR_TURN', expectedId };
  }
  if (s.board[cellIdx]) return { error: 'OCCUPIED' };

  s.board[cellIdx] = s.turn;
  let outcome = checkCaroWinner(s.board);

  if (!outcome && !s.playerO) {
    // Bot đánh ngay
    const botIdx = pickBotCaroMove(s.board);
    if (botIdx >= 0) s.board[botIdx] = 'O';
    outcome = checkCaroWinner(s.board);
  } else if (!outcome) {
    s.turn = s.turn === 'X' ? 'O' : 'X';
  }

  if (outcome) {
    s.finished = true;
    s.winLine = outcome.line;
    if (outcome.winner === 'DRAW') {
      eco.addCoins(s.guildId, s.playerX, 10, 'minigame', 'Hoà cờ Ca-rô');
      if (s.playerO) eco.addCoins(s.guildId, s.playerO, 10, 'minigame', 'Hoà cờ Ca-rô');
      s.resultText = `🤝 **Hoà!** Mỗi người nhận **+10** ${gzw.currency.emoji}`;
    } else if (outcome.winner === 'X') {
      const prize = s.playerO ? 40 : 25;
      eco.addCoins(s.guildId, s.playerX, prize, 'minigame', 'Thắng cờ Ca-rô');
      s.resultText = `🏆 <@${s.playerX}> (**❌**) chiến thắng! (**+${prize}** ${gzw.currency.emoji})`;
    } else {
      if (s.playerO) {
        eco.addCoins(s.guildId, s.playerO, 40, 'minigame', 'Thắng cờ Ca-rô');
        s.resultText = `🏆 <@${s.playerO}> (**⭕**) chiến thắng! (**+40** ${gzw.currency.emoji})`;
      } else {
        s.resultText = '🤖 **Bot GZW thắng!** Thử phục thù ván khác nhé.';
      }
    }
  }
  return { payload: renderCaro(s) };
}

/* ============================================================================
 * 2) BLACKJACK / XÌ DÁCH
 * ========================================================================== */
const SUITS = ['♠️', '♥️', '♦️', '♣️'];
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

function createShuffledDeck() {
  const deck = [];
  for (const suit of SUITS) for (const rank of RANKS) deck.push({ suit, rank });
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function scoreHand(hand) {
  let total = 0;
  let aces = 0;
  for (const c of hand) {
    if (c.rank === 'A') { total += 11; aces++; }
    else if (['J', 'Q', 'K'].includes(c.rank)) total += 10;
    else total += Number(c.rank);
  }
  while (total > 21 && aces > 0) { total -= 10; aces--; }
  return total;
}

const formatHand = (hand, hideSecond = false) => hand
  .map((c, idx) => (hideSecond && idx === 1 ? '`[?]`' : `\`${c.rank}${c.suit}\``))
  .join(' ');

function startBlackjack(guildId, userId, bet = 0) {
  if (bet > 0) {
    const sp = eco.spendCoins(guildId, userId, bet, 'minigame', 'Cược Blackjack');
    if (!sp.ok) return { error: 'NO_COINS', balance: sp.balance };
  }
  const deck = createShuffledDeck();
  const player = [deck.pop(), deck.pop()];
  const dealer = [deck.pop(), deck.pop()];
  const s = createSession({
    game: 'bj',
    guildId,
    userId,
    bet,
    deck,
    player,
    dealer,
    finished: false,
    resultText: null,
    color: gzw.brandColor
  });

  if (scoreHand(player) === 21) {
    return { session: finishBlackjack(s, true) };
  }
  return { session: s };
}

function finishBlackjack(s, naturalCheck = false) {
  s.finished = true;
  const pScore = scoreHand(s.player);
  while (pScore <= 21 && scoreHand(s.dealer) < 17) {
    s.dealer.push(s.deck.pop());
  }
  const dScore = scoreHand(s.dealer);

  const isNatural = naturalCheck && pScore === 21 && s.player.length === 2;
  if (pScore > 21) {
    s.color = 0xef4444;
    s.resultText = `💥 **Quắc (${pScore} điểm)!** Bạn thua ván này.`;
  } else if (isNatural && dScore !== 21) {
    const win = s.bet > 0 ? Math.round(s.bet * 2.5) : 60;
    eco.addCoins(s.guildId, s.userId, win, 'minigame', 'Blackjack tự nhiên');
    s.color = 0xf59e0b;
    s.resultText = `🃏 **BLACKJACK!** Nhận **+${fmt(win)}** ${gzw.currency.emoji}!`;
  } else if (dScore > 21 || pScore > dScore) {
    const win = s.bet > 0 ? s.bet * 2 : 35;
    eco.addCoins(s.guildId, s.userId, win, 'minigame', 'Thắng Blackjack');
    s.color = 0x22c55e;
    s.resultText = `🎉 **Bạn thắng (${pScore} vs ${dScore})!** Nhận **+${fmt(win)}** ${gzw.currency.emoji}`;
  } else if (pScore === dScore) {
    if (s.bet > 0) eco.addCoins(s.guildId, s.userId, s.bet, 'minigame', 'Hoà Blackjack');
    else eco.addCoins(s.guildId, s.userId, 10, 'minigame', 'Hoà Blackjack');
    s.color = 0xfee75c;
    s.resultText = `🤝 **Hoà (${pScore} điểm)!** ${s.bet > 0 ? 'Hoàn lại tiền cược.' : '+10 tiền ảo.'}`;
  } else {
    s.color = 0xef4444;
    s.resultText = `😔 **Nhà cái thắng (${dScore} vs ${pScore}).**`;
  }
  return s;
}

function renderBlackjack(s) {
  const pScore = scoreHand(s.player);
  const dScore = s.finished ? scoreHand(s.dealer) : '?';
  const embed = new EmbedBuilder()
    .setColor(s.color)
    .setTitle(`🃏 Blackjack ${s.bet > 0 ? `(Cược ${fmt(s.bet)} 🪙)` : '(Miễn phí)'}`)
    .addFields(
      { name: `Bạn (${pScore} điểm)`, value: formatHand(s.player), inline: false },
      { name: `Nhà cái (${dScore} điểm)`, value: formatHand(s.dealer, !s.finished), inline: false }
    );
  if (s.resultText) embed.setDescription(s.resultText);

  const components = s.finished
    ? []
    : [
        new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`mg:bj:${s.id}:hit`).setLabel('Rút bài').setEmoji('🃏').setStyle(ButtonStyle.Primary),
          new ButtonBuilder().setCustomId(`mg:bj:${s.id}:stand`).setLabel('Dừng bài').setEmoji('✋').setStyle(ButtonStyle.Secondary)
        )
      ];
  return { embeds: [embed], components };
}

function playBlackjackAction(sessionId, userId, action) {
  const s = getSession(sessionId);
  if (!s || s.game !== 'bj') return { error: 'EXPIRED' };
  if (s.userId !== userId) return { error: 'NOT_OWNER' };
  if (s.finished) return { error: 'FINISHED' };

  if (action === 'hit') {
    s.player.push(s.deck.pop());
    if (scoreHand(s.player) >= 21) finishBlackjack(s, false);
  } else {
    finishBlackjack(s, false);
  }
  return { payload: renderBlackjack(s) };
}

/* ============================================================================
 * 3) HANGMAN / ĐOÁN CHỮ
 * ========================================================================== */
const HANGMAN_WORDS = [
  { topic: 'Công nghệ', word: 'DISCORD', hint: 'Nền tảng chat bạn đang dùng' },
  { topic: 'Công nghệ', word: 'JAVASCRIPT', hint: 'Ngôn ngữ lập trình chạy bot này' },
  { topic: 'Công nghệ', word: 'DATABASE', hint: 'Nơi lưu trữ dữ liệu' },
  { topic: 'Động vật', word: 'CHIM CANH CUT', hint: 'Loài chim không biết bay sống ở Nam Cực' },
  { topic: 'Động vật', word: 'BACH TUOC', hint: 'Sinh vật biển có 8 xúc tu' },
  { topic: 'Ẩm thực', word: 'PHO BO', hint: 'Món nước truyền thống nổi tiếng của Việt Nam' },
  { topic: 'Ẩm thực', word: 'BANH MI', hint: 'Món ăn đường phố giòn rụm kèm pate thịt' },
  { topic: 'Ẩm thực', word: 'TRA SUA', hint: 'Đồ uống có trân châu được giới trẻ yêu thích' },
  { topic: 'Địa danh', word: 'HA LONG', hint: 'Kỳ quan thiên nhiên nổi tiếng ở Quảng Ninh' },
  { topic: 'Địa danh', word: 'DA NANG', hint: 'Thành phố biển có cầu Rồng' }
];

const HANGMAN_ART = [
  '```\n  +---+\n  |   |\n      |\n      |\n      |\n      |\n=========\n```',
  '```\n  +---+\n  |   |\n  O   |\n      |\n      |\n      |\n=========\n```',
  '```\n  +---+\n  |   |\n  O   |\n  |   |\n      |\n      |\n=========\n```',
  '```\n  +---+\n  |   |\n  O   |\n /|   |\n      |\n      |\n=========\n```',
  '```\n  +---+\n  |   |\n  O   |\n /|\\  |\n      |\n      |\n=========\n```',
  '```\n  +---+\n  |   |\n  O   |\n /|\\  |\n /    |\n      |\n=========\n```',
  '```\n  +---+\n  |   |\n  O   |\n /|\\  |\n / \\  |\n      |\n=========\n```'
];

function startHangman(guildId, userId) {
  const item = HANGMAN_WORDS[Math.floor(Math.random() * HANGMAN_WORDS.length)];
  return createSession({
    game: 'hm',
    guildId,
    userId,
    word: item.word,
    topic: item.topic,
    hint: item.hint,
    guessed: new Set(),
    wrong: 0,
    finished: false,
    won: false
  });
}

function renderHangman(s) {
  const masked = s.word.split('').map((ch) => (ch === ' ' ? '   ' : (s.guessed.has(ch) || s.finished ? `\`${ch}\`` : '` _ `'))).join(' ');
  const tried = [...s.guessed].join(', ') || '_Chưa đoán chữ nào_';
  const embed = new EmbedBuilder()
    .setColor(s.finished ? (s.won ? 0x22c55e : 0xef4444) : gzw.brandColor)
    .setTitle(`🔤 Đoán Chữ (Hangman) • ${s.topic}`)
    .setDescription([
      HANGMAN_ART[Math.min(6, s.wrong)],
      `**Từ khoá:** ${masked}`,
      `💡 **Gợi ý:** ${s.hint}`,
      `📝 **Đã đoán:** ${tried} · ❤️ Còn **${6 - s.wrong}/6** mạng`
    ].join('\n'));

  if (s.finished) {
    embed.addFields({
      name: 'Kết quả',
      value: s.won
        ? `🎉 Chính xác! Từ khoá là **${s.word}** (**+45** ${gzw.currency.emoji})`
        : `💀 Hết lượt! Đáp án đúng là **${s.word}**.`
    });
  }

  const components = s.finished
    ? []
    : [
        new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`mg:hm:${s.id}:guess`).setLabel('Đoán chữ cái / Cả từ').setEmoji('⌨️').setStyle(ButtonStyle.Primary),
          new ButtonBuilder().setCustomId(`mg:hm:${s.id}:giveup`).setLabel('Bỏ cuộc').setStyle(ButtonStyle.Secondary)
        )
      ];
  return { embeds: [embed], components };
}

function playHangmanGuess(sessionId, userId, rawInput) {
  const s = getSession(sessionId);
  if (!s || s.game !== 'hm') return { error: 'EXPIRED' };
  if (s.userId !== userId) return { error: 'NOT_OWNER' };
  if (s.finished) return { error: 'FINISHED' };

  const clean = String(rawInput || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toUpperCase().replace(/[^A-Z ]/g, '').trim();
  if (!clean) return { error: 'INVALID' };

  if (clean.length > 1) {
    if (clean === s.word) {
      s.finished = true;
      s.won = true;
      eco.addCoins(s.guildId, s.userId, 45, 'minigame', 'Thắng Hangman');
    } else {
      s.wrong = Math.min(6, s.wrong + 1);
      if (s.wrong >= 6) s.finished = true;
    }
    return { payload: renderHangman(s) };
  }

  const letter = clean;
  if (!s.guessed.has(letter)) {
    s.guessed.add(letter);
    if (!s.word.includes(letter)) s.wrong = Math.min(6, s.wrong + 1);
  }
  const allRevealed = s.word.split('').every((ch) => ch === ' ' || s.guessed.has(ch));
  if (allRevealed) {
    s.finished = true;
    s.won = true;
    eco.addCoins(s.guildId, s.userId, 45, 'minigame', 'Thắng Hangman');
  } else if (s.wrong >= 6) {
    s.finished = true;
  }
  return { payload: renderHangman(s) };
}

function giveUpHangman(sessionId, userId) {
  const s = getSession(sessionId);
  if (!s || s.game !== 'hm') return { error: 'EXPIRED' };
  if (s.userId !== userId) return { error: 'NOT_OWNER' };
  if (s.finished) return { error: 'FINISHED' };
  s.finished = true;
  s.won = false;
  return { payload: renderHangman(s) };
}

/* ============================================================================
 * 4) MEMORY MATCH 4x4 (16 NÚT)
 * ========================================================================== */
const MEMORY_EMOJIS = ['🐺', '🔥', '💎', '🍀', '👑', '⚡', '🌙', '🐉'];

function startMemory(guildId, userId) {
  const cards = [...MEMORY_EMOJIS, ...MEMORY_EMOJIS];
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return createSession({
    game: 'mem',
    guildId,
    userId,
    cards,
    matched: Array(16).fill(false),
    opened: [],
    moves: 0,
    startedAt: Date.now(),
    finished: false,
    note: 'Chọn 2 ô để tìm 8 cặp giống nhau!'
  });
}

function renderMemory(s) {
  const pairsDone = s.matched.filter(Boolean).length / 2;
  const embed = new EmbedBuilder()
    .setColor(s.finished ? 0x22c55e : gzw.brandColor)
    .setTitle('🧠 Lật Thẻ Trí Nhớ 4×4')
    .setDescription(`${s.note}\n📊 Đã mở: **${pairsDone}/8** cặp · 🔄 Lượt lật: **${s.moves}**`);

  const openSet = new Set(s.opened);
  const rows = [];
  for (let r = 0; r < 4; r++) {
    const row = new ActionRowBuilder();
    for (let c = 0; c < 4; c++) {
      const idx = r * 4 + c;
      const isMatched = s.matched[idx];
      const isOpen = openSet.has(idx);
      const show = isMatched || isOpen || s.finished;
      row.addComponents(
        new ButtonBuilder()
          .setCustomId(`mg:mem:${s.id}:${idx}`)
          .setLabel(show ? s.cards[idx] : '❓')
          .setStyle(isMatched ? ButtonStyle.Success : isOpen ? ButtonStyle.Primary : ButtonStyle.Secondary)
          .setDisabled(isMatched || isOpen || s.finished)
      );
    }
    rows.push(row);
  }
  return { embeds: [embed], components: rows };
}

function playMemoryFlip(sessionId, userId, idx) {
  const s = getSession(sessionId);
  if (!s || s.game !== 'mem') return { error: 'EXPIRED' };
  if (s.userId !== userId) return { error: 'NOT_OWNER' };
  if (s.finished) return { error: 'FINISHED' };
  if (s.matched[idx]) return { error: 'ALREADY' };

  if (s.opened.length >= 2) {
    s.opened = [];
  }
  if (s.opened.includes(idx)) return { error: 'ALREADY' };

  s.opened.push(idx);
  if (s.opened.length === 1) {
    s.note = `Đang mở ${s.cards[idx]} — hãy chọn ô thứ 2!`;
    return { payload: renderMemory(s) };
  }

  s.moves++;
  const [a, b] = s.opened;
  if (s.cards[a] === s.cards[b]) {
    s.matched[a] = true;
    s.matched[b] = true;
    s.opened = [];
    s.note = `✅ Khớp cặp ${s.cards[a]}!`;
    if (s.matched.every(Boolean)) {
      s.finished = true;
      const sec = Math.max(1, Math.round((Date.now() - s.startedAt) / 1000));
      const prize = Math.max(25, 100 - Math.max(0, s.moves - 8) * 4);
      eco.addCoins(s.guildId, s.userId, prize, 'minigame', 'Hoàn thành Memory 4x4');
      s.note = `🏆 **HOÀN TẤT TRONG ${s.moves} LƯỢT (${sec}s)!** Nhận **+${prize}** ${gzw.currency.emoji}!`;
    }
  } else {
    s.note = `❌ ${s.cards[a]} và ${s.cards[b]} chưa khớp — bấm ô mới để lật tiếp!`;
  }
  return { payload: renderMemory(s) };
}

/* ============================================================================
 * 5) FISHING / CÂU CÁ CHILL
 * ========================================================================== */
const FISH_POOL = [
  { id: 'carp', name: 'Cá Chép', emoji: '🐟', rarity: 'Thường', minKg: 0.8, maxKg: 4.5, price: 20, weight: 32 },
  { id: 'clown', name: 'Cá Hề', emoji: '🐠', rarity: 'Thường', minKg: 0.2, maxKg: 0.9, price: 25, weight: 24 },
  { id: 'puffer', name: 'Cá Nóc', emoji: '🐡', rarity: 'Hiếm', minKg: 1.0, maxKg: 3.5, price: 45, weight: 16 },
  { id: 'squid', name: 'Mực Ống', emoji: '🦑', rarity: 'Hiếm', minKg: 1.5, maxKg: 6.0, price: 60, weight: 12 },
  { id: 'octopus', name: 'Bạch Tuộc', emoji: '🐙', rarity: 'Sử Thi', minKg: 3.0, maxKg: 12.0, price: 110, weight: 8 },
  { id: 'lobster', name: 'Tôm Hùm Hoàng Đế', emoji: '🦞', rarity: 'Sử Thi', minKg: 2.0, maxKg: 8.0, price: 140, weight: 5 },
  { id: 'shark', name: 'Cá Mập Trắng', emoji: '🦈', rarity: 'Thần Thoại', minKg: 40.0, maxKg: 180.0, price: 320, weight: 2 },
  { id: 'whale', name: 'Cá Voi Vàng', emoji: '🐳', rarity: 'Thần Thoại', minKg: 150.0, maxKg: 500.0, price: 550, weight: 1 }
];

const fishById = (id) => FISH_POOL.find((f) => f.id === id);

function startFishing(guildId, userId) {
  const hints = [
    { signal: '🌊 Phao đang khẽ rung nhẹ...', best: 'gentle' },
    { signal: '⚡ Cần câu cong vút, cá lớn đang kéo mạnh!', best: 'hard' },
    { signal: '💦 Mặt nước sủi bọt dữ dội dưới phao!', best: 'hard' },
    { signal: '🫧 Có cá nhỏ đang rỉa mồi từ từ...', best: 'gentle' }
  ];
  const pickHint = hints[Math.floor(Math.random() * hints.length)];
  return createSession({
    game: 'fish',
    guildId,
    userId,
    signal: pickHint.signal,
    best: pickHint.best,
    finished: false
  });
}

function renderFishingCast(s) {
  const embed = new EmbedBuilder()
    .setColor(0x0ea5e9)
    .setTitle('🎣 Đang Thả Cần Câu...')
    .setDescription([
      s.signal,
      '',
      'Chọn nhịp giật cần phù hợp với tín hiệu phao bên trên!'
    ].join('\n'))
    .setFooter({ text: 'Giật đúng nhịp giúp cá không tuột và tăng tỉ lệ cá hiếm' });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`mg:fish:${s.id}:gentle`).setLabel('Kéo từ từ').setEmoji('🪶').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`mg:fish:${s.id}:hard`).setLabel('Giật mạnh').setEmoji('🎣').setStyle(ButtonStyle.Danger)
  );
  return { embeds: [embed], components: [row] };
}

function renderFishBag(guildId, userId, displayName = 'Bạn') {
  const rows = getFishBag(guildId, userId);
  const unsoldTotal = rows.reduce((sum, r) => sum + r.unsoldCount * r.fish.price, 0);
  const unsoldCount = rows.reduce((sum, r) => sum + r.unsoldCount, 0);

  const lines = rows.length
    ? rows.map((r) => `${r.fish.emoji} **${r.fish.name}** (${r.fish.rarity}) — Đã câu: **${r.count}** · Chưa bán: **${r.unsoldCount}** · Max: **${r.maxWeight} kg**`)
    : ['_Túi cá đang trống. Dùng `/fishing cast` để thả cần nhé!_'];

  const embed = new EmbedBuilder()
    .setColor(0x0ea5e9)
    .setTitle(`🎒 Túi Cá của ${displayName}`)
    .setDescription(lines.join('\n'))
    .addFields({
      name: 'Giá trị cá chưa bán',
      value: `🐟 **${unsoldCount}** con · 💰 **${fmt(unsoldTotal)}** ${gzw.currency.emoji}`
    });

  const components = unsoldCount > 0
    ? [
        new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId(`mg:fishsell:${userId}`)
            .setLabel(`Bán toàn bộ cá (+${fmt(unsoldTotal)} Coin)`)
            .setEmoji('💰')
            .setStyle(ButtonStyle.Success)
        )
      ]
    : [];

  return { embeds: [embed], components };
}

function resolveFishing(sessionId, userId, pullType) {
  const s = getSession(sessionId);
  if (!s || s.game !== 'fish') return { error: 'EXPIRED' };
  if (s.userId !== userId) return { error: 'NOT_OWNER' };
  if (s.finished) return { error: 'FINISHED' };
  s.finished = true;

  const matchedStyle = pullType === s.best;
  const successRate = matchedStyle ? 0.92 : 0.6;
  if (Math.random() > successRate) {
    return {
      payload: {
        embeds: [
          new EmbedBuilder()
            .setColor(0x94a3b8)
            .setTitle('🎣 Cá tuột mất rồi!')
            .setDescription('Cú giật không đúng nhịp làm cá thoát khỏi lưỡi câu. Thả cần lại nhé!')
        ],
        components: []
      }
    };
  }

  const weights = FISH_POOL.map((f) => (matchedStyle && f.price >= 60 ? f.weight * 1.8 : f.weight));
  const total = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  let caught = FISH_POOL[0];
  for (let i = 0; i < FISH_POOL.length; i++) {
    r -= weights[i];
    if (r <= 0) { caught = FISH_POOL[i]; break; }
  }
  const kg = Math.round((caught.minKg + Math.random() * (caught.maxKg - caught.minKg)) * 10) / 10;
  const now = Date.now();
  const prev = db.prepare('SELECT maxWeight FROM fishing_catches WHERE guildId = ? AND userId = ? AND fishId = ?')
    .get(s.guildId, s.userId, caught.id);
  const newRecord = !prev || kg > prev.maxWeight;

  db.prepare(`
    INSERT INTO fishing_catches (guildId, userId, fishId, count, unsoldCount, maxWeight, lastCaughtAt)
    VALUES (?, ?, ?, 1, 1, ?, ?)
    ON CONFLICT (guildId, userId, fishId) DO UPDATE SET
      count = count + 1,
      unsoldCount = unsoldCount + 1,
      maxWeight = MAX(maxWeight, excluded.maxWeight),
      lastCaughtAt = excluded.lastCaughtAt
  `).run(s.guildId, s.userId, caught.id, kg, now);

  const embed = new EmbedBuilder()
    .setColor(caught.price >= 110 ? 0xf59e0b : 0x0ea5e9)
    .setTitle(`🎣 Câu được ${caught.emoji} ${caught.name}!`)
    .setDescription([
      `⚖️ **Cân nặng:** **${kg} kg**${newRecord ? ' 🏆 _Kỷ lục mới!_' : ''}`,
      `✨ **Độ hiếm:** ${caught.rarity} · 💰 Giá bán: **${fmt(caught.price)}** ${gzw.currency.emoji}`,
      matchedStyle ? '🎯 _Giật đúng nhịp nên tăng tỉ lệ cá hiếm!_' : null
    ].filter(Boolean).join('\n'))
    .setFooter({ text: 'Dùng /fishing bag để xem bộ sưu tập và bán cá lấy Coin' });

  return { payload: { embeds: [embed], components: [] } };
}

function getFishBag(guildId, userId) {
  return db.prepare('SELECT * FROM fishing_catches WHERE guildId = ? AND userId = ? ORDER BY maxWeight DESC')
    .all(guildId, userId)
    .map((r) => ({ ...r, fish: fishById(r.fishId) }))
    .filter((r) => r.fish);
}

function sellAllFish(guildId, userId) {
  return db.transaction(() => {
    const rows = getFishBag(guildId, userId).filter((r) => r.unsoldCount > 0);
    if (!rows.length) return { ok: false };
    let count = 0;
    let coins = 0;
    for (const r of rows) {
      count += r.unsoldCount;
      coins += r.unsoldCount * r.fish.price;
    }
    db.prepare('UPDATE fishing_catches SET unsoldCount = 0 WHERE guildId = ? AND userId = ?').run(guildId, userId);
    eco.addCoins(guildId, userId, coins, 'minigame', `Bán ${count} cá`);
    return { ok: true, count, coins };
  })();
}

/* ============================================================================
 * 6) TRUTH OR DARE
 * ========================================================================== */
const TRUTHS = [
  'Điều ngượng ngùng nhất bạn từng làm trên Discord là gì?',
  'Trong server này, ai là người bạn nhắn tin nhiều nhất gần đây?',
  'Món ăn bạn ghét nhất nhưng bạn bè lại thích là gì?',
  'Lần gần nhất bạn thức khuya tới 3h sáng là để làm gì?',
  'Nếu được xoá 1 thói quen xấu của bản thân ngay lập tức, bạn chọn gì?',
  'Kỷ niệm chơi game đáng nhớ nhất của bạn là gì?',
  'Bạn đã từng giả vờ AFK để né một cuộc trò chuyện chưa?',
  'Biệt danh thời đi học của bạn là gì?'
];

const DARES = [
  'Đổi biệt danh (nickname) của bạn trong 10 phút thành một tên đồ ăn đáng yêu!',
  'Gửi một câu khen ngợi thật lòng cho người nhắn tin ngay phía trên bạn.',
  'Gửi 1 meme hoặc sticker hài hước nhất mà bạn có ngay vào kênh chat này.',
  'Nhắn một câu tiếng Anh bất kỳ bằng giọng điệu quý tộc.',
  'Tag 1 người bạn trong server và rủ họ chơi `/caro` hoặc `/explore`!',
  'Kể một câu chuyện cười trong đúng 2 câu.',
  'Dùng toàn emoji để miêu tả tâm trạng hôm nay của bạn.'
];

function buildTruthOrDare(mode = 'random') {
  const pickedMode = mode === 'random' ? (Math.random() < 0.5 ? 'truth' : 'dare') : mode;
  const text = pickedMode === 'truth'
    ? TRUTHS[Math.floor(Math.random() * TRUTHS.length)]
    : DARES[Math.floor(Math.random() * DARES.length)];

  const embed = new EmbedBuilder()
    .setColor(pickedMode === 'truth' ? 0x3b82f6 : 0xef4444)
    .setTitle(pickedMode === 'truth' ? '🗣️ THẬT (TRUTH)' : '🔥 THÁCH (DARE)')
    .setDescription(`> **${text}**`)
    .setFooter({ text: 'Bấm nút bên dưới để chọn lượt tiếp theo cho cả nhóm!' });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('mg:tod:truth').setLabel('Thật (Truth)').setEmoji('🗣️').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('mg:tod:dare').setLabel('Thách (Dare)').setEmoji('🔥').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('mg:tod:random').setLabel('Ngẫu nhiên').setEmoji('🎲').setStyle(ButtonStyle.Secondary)
  );
  return { embeds: [embed], components: [row] };
}

function buildHangmanModal(sessionId) {
  const modal = new ModalBuilder()
    .setCustomId(`mg:hmmodal:${sessionId}`)
    .setTitle('Đoán chữ cái hoặc cả từ');
  modal.addComponents(
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId('guess')
        .setLabel('Nhập 1 chữ cái (vd: A) hoặc đoán cả từ')
        .setStyle(TextInputStyle.Short)
        .setMinLength(1)
        .setMaxLength(30)
        .setRequired(true)
    )
  );
  return modal;
}

module.exports = {
  FISH_POOL,
  getSession,
  startCaro,
  renderCaro,
  playCaroMove,
  startBlackjack,
  renderBlackjack,
  playBlackjackAction,
  startHangman,
  renderHangman,
  playHangmanGuess,
  giveUpHangman,
  buildHangmanModal,
  startMemory,
  renderMemory,
  playMemoryFlip,
  startFishing,
  renderFishingCast,
  resolveFishing,
  getFishBag,
  renderFishBag,
  sellAllFish,
  buildTruthOrDare
};
