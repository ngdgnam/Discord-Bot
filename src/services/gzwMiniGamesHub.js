/**
 * GZW Minigames & Exploration Hub — 20 Minigame Tương Tác & Phiêu Lưu
 * Tích hợp vào /games mini (không tạo thêm lệnh gốc mới)
 * Copyright (c) HQMT • GZW Team
 */
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags
} = require('discord.js');
const db = require('../database/db');
const eco = require('../database/economy');
const gzw = require('../config/core');
const { gzwEmbed, GZW_COLORS } = require('./theme');

const fmt = (n) => Number(n || 0).toLocaleString('vi-VN');

function recordStat(guildId, userId, gameKey, won, score = 0, coins = 0) {
  const now = Date.now();
  db.prepare(`
    INSERT INTO minigame_hub_stats (guildId, userId, gameKey, played, won, bestScore, totalCoins, updatedAt)
    VALUES (?, ?, ?, 1, ?, ?, ?, ?)
    ON CONFLICT(guildId, userId, gameKey) DO UPDATE SET
      played = played + 1,
      won = won + excluded.won,
      bestScore = MAX(bestScore, excluded.bestScore),
      totalCoins = totalCoins + excluded.totalCoins,
      updatedAt = excluded.updatedAt
  `).run(guildId, userId, gameKey, won ? 1 : 0, Math.floor(score), Math.floor(coins), now);
  if (coins > 0) {
    eco.addCoins(guildId, userId, Math.floor(coins), `minigame_${gameKey}`, `Thưởng minigame ${gameKey}`);
  }
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// =====================================================================
// 1. 2048 INTERACTIVE
// =====================================================================
const TILE_EMOJI = {
  0: '⬛', 2: '2️⃣', 4: '4️⃣', 8: '8️⃣', 16: '🟦', 32: '🟩',
  64: '🟨', 128: '🟧', 256: '🟥', 512: '🟪', 1024: '💎', 2048: '👑'
};

async function run2048(interaction, client) {
  const userId = interaction.user.id;
  const board = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
  let score = 0;

  const spawn = () => {
    const empty = [];
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (board[r][c] === 0) empty.push([r, c]);
    if (!empty.length) return false;
    const [r, c] = empty[Math.floor(Math.random() * empty.length)];
    board[r][c] = Math.random() < 0.9 ? 2 : 4;
    return true;
  };
  spawn();
  spawn();

  const slideLine = (line) => {
    const nz = line.filter((v) => v !== 0);
    const out = [];
    for (let i = 0; i < nz.length; i++) {
      if (nz[i] === nz[i + 1]) {
        const merged = nz[i] * 2;
        score += merged;
        out.push(merged);
        i++;
      } else {
        out.push(nz[i]);
      }
    }
    while (out.length < 4) out.push(0);
    return out;
  };

  const move = (dir) => {
    const before = JSON.stringify(board);
    if (dir === 'left') {
      for (let r = 0; r < 4; r++) board[r] = slideLine(board[r]);
    } else if (dir === 'right') {
      for (let r = 0; r < 4; r++) board[r] = slideLine([...board[r]].reverse()).reverse();
    } else if (dir === 'up') {
      for (let c = 0; c < 4; c++) {
        const col = slideLine([board[0][c], board[1][c], board[2][c], board[3][c]]);
        for (let r = 0; r < 4; r++) board[r][c] = col[r];
      }
    } else if (dir === 'down') {
      for (let c = 0; c < 4; c++) {
        const col = slideLine([board[3][c], board[2][c], board[1][c], board[0][c]]).reverse();
        for (let r = 0; r < 4; r++) board[r][c] = col[r];
      }
    }
    const changed = JSON.stringify(board) !== before;
    if (changed) spawn();
    return changed;
  };

  const canMove = () => {
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        if (board[r][c] === 0) return true;
        if (c < 3 && board[r][c] === board[r][c + 1]) return true;
        if (r < 3 && board[r][c] === board[r + 1][c]) return true;
      }
    }
    return false;
  };

  const renderBoard = () => board.map((row) => row.map((v) => TILE_EMOJI[v] || `\`${v}\``).join(' ')).join('\n');

  const buildPayload = (ended = false, reward = 0) => {
    const maxTile = Math.max(...board.flat());
    const embed = gzwEmbed(client, {
      color: maxTile >= 2048 ? GZW_COLORS.gold : (ended ? GZW_COLORS.warning : GZW_COLORS.primary),
      section: 'GZW Minigames Hub • 2048',
      title: `🔢 GZW 2048 — Điểm: ${fmt(score)} (Ô lớn nhất: ${maxTile})`,
      description: `${renderBoard()}\n\n${ended ? `🏁 **Kết thúc!** Thưởng: **+${fmt(reward)} ${gzw.currency.emoji}**` : 'Bấm các nút mũi tên bên dưới để gộp ô số tới **2048**!'}`,
      footerText: 'HQMT • GZW Team | 2 = 2️⃣ • 16 = 🟦 • 32 = 🟩 • 64 = 🟨 • 128 = 🟧 • 256 = 🟥 • 512 = 🟪 • 1024 = 💎 • 2048 = 👑'
    });
    if (ended) return { embeds: [embed], components: [] };
    const row1 = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('g2048:pad1').setLabel('⠀').setStyle(ButtonStyle.Secondary).setDisabled(true),
      new ButtonBuilder().setCustomId('g2048:up').setEmoji('⬆️').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('g2048:pad2').setLabel('⠀').setStyle(ButtonStyle.Secondary).setDisabled(true),
      new ButtonBuilder().setCustomId('g2048:stop').setLabel('Chốt Điểm').setEmoji('🛑').setStyle(ButtonStyle.Danger)
    );
    const row2 = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('g2048:left').setEmoji('⬅️').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('g2048:down').setEmoji('⬇️').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('g2048:right').setEmoji('➡️').setStyle(ButtonStyle.Primary)
    );
    return { embeds: [embed], components: [row1, row2] };
  };

  await interaction.reply(buildPayload(false));
  const msg = await interaction.fetchReply();
  const col = msg.createMessageComponentCollector({ time: 180_000 });
  let finished = false;

  const finish = async (btn = null) => {
    if (finished) return;
    finished = true;
    col.stop();
    const reward = Math.min(2500, Math.floor(score * 0.6));
    const won = Math.max(...board.flat()) >= 256;
    recordStat(interaction.guildId, userId, '2048', won, score, reward);
    if (btn) return btn.update(buildPayload(true, reward));
    try { await msg.edit(buildPayload(true, reward)); } catch {}
  };

  col.on('collect', async (btn) => {
    if (btn.user.id !== userId) return btn.reply({ content: '❌ Đây là bàn 2048 của người khác!', flags: MessageFlags.Ephemeral });
    const dir = btn.customId.split(':')[1];
    if (dir === 'stop') return finish(btn);
    move(dir);
    if (!canMove()) return finish(btn);
    await btn.update(buildPayload(false));
  });
  col.on('end', () => finish(null));
}

// =====================================================================
// 2. MINESWEEPER (SPOILER GRID)
// =====================================================================
async function runMinesweeper(interaction, client) {
  const diff = interaction.options.getString('do-kho') || 'medium';
  const cfg = diff === 'easy'
    ? { size: 6, mines: 6, label: 'Dễ (6×6 • 6 mìn)', reward: 120 }
    : diff === 'hard'
      ? { size: 8, mines: 14, label: 'Khó (8×8 • 14 mìn)', reward: 320 }
      : { size: 7, mines: 10, label: 'Thường (7×7 • 10 mìn)', reward: 200 };

  const grid = Array.from({ length: cfg.size }, () => Array(cfg.size).fill(0));
  let placed = 0;
  while (placed < cfg.mines) {
    const r = Math.floor(Math.random() * cfg.size);
    const c = Math.floor(Math.random() * cfg.size);
    if (grid[r][c] === -1) continue;
    grid[r][c] = -1;
    placed++;
  }
  for (let r = 0; r < cfg.size; r++) {
    for (let c = 0; c < cfg.size; c++) {
      if (grid[r][c] === -1) continue;
      let cnt = 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const nr = r + dr, nc = c + dc;
          if (nr >= 0 && nr < cfg.size && nc >= 0 && nc < cfg.size && grid[nr][nc] === -1) cnt++;
        }
      }
      grid[r][c] = cnt;
    }
  }
  const NUM = ['🟦', '1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣'];
  const text = grid.map((row) => row.map((v) => `||${v === -1 ? '💣' : NUM[v]}||`).join('')).join('\n');
  recordStat(interaction.guildId, interaction.user.id, 'minesweeper', true, cfg.mines, cfg.reward);

  return interaction.reply({
    embeds: [gzwEmbed(client, {
      color: GZW_COLORS.primary,
      section: 'GZW Minigames Hub • Dò Mìn',
      title: `💣 Minesweeper — ${cfg.label}`,
      description: `${text}\n\nBấm từng ô để mở mà không chạm **💣**! (+${fmt(cfg.reward)} ${gzw.currency.emoji} thưởng mở bàn)`
    })]
  });
}

// =====================================================================
// 3. BINGO 5x5 INTERACTIVE
// =====================================================================
async function runBingo(interaction, client) {
  const userId = interaction.user.id;
  const nums = shuffle(Array.from({ length: 35 }, (_, i) => i + 1)).slice(0, 25);
  const card = Array.from({ length: 5 }, (_, r) => nums.slice(r * 5, r * 5 + 5));
  const marked = Array.from({ length: 5 }, () => Array(5).fill(false));
  marked[2][2] = true; // FREE center
  const pool = shuffle(Array.from({ length: 35 }, (_, i) => i + 1));
  const drawn = [];
  let maxDraws = 16;

  const checkLines = () => {
    let lines = 0;
    for (let i = 0; i < 5; i++) {
      if (marked[i].every(Boolean)) lines++;
      if ([0, 1, 2, 3, 4].every((r) => marked[r][i])) lines++;
    }
    if ([0, 1, 2, 3, 4].every((i) => marked[i][i])) lines++;
    if ([0, 1, 2, 3, 4].every((i) => marked[i][4 - i])) lines++;
    return lines;
  };

  const renderCard = () => {
    const header = '` B  |  I  |  N  |  G  |  O `';
    const rows = card.map((row, r) => row.map((n, c) => {
      if (r === 2 && c === 2) return '⭐';
      return marked[r][c] ? `✅` : `\`${String(n).padStart(2, '0')}\``;
    }).join(' | '));
    return `${header}\n${rows.join('\n')}`;
  };

  const buildPayload = (ended = false, reward = 0) => {
    const lines = checkLines();
    const embed = gzwEmbed(client, {
      color: lines > 0 ? GZW_COLORS.gold : GZW_COLORS.primary,
      section: 'GZW Minigames Hub • Bingo 5×5',
      title: `🎱 GZW Bingo — Đã rút ${drawn.length}/${maxDraws} bóng • Hàng Bingo: ${lines}`,
      description: `${renderCard()}\n\n**Bóng vừa rút:** ${drawn.length ? drawn.slice(-8).map((x) => `\`${x}\``).join(' ') : '*Chưa rút*'}${ended ? `\n\n🏁 **Kết thúc!** Bạn đạt **${lines} hàng BINGO** → Thưởng **+${fmt(reward)} ${gzw.currency.emoji}**!` : ''}`
    });
    if (ended) return { embeds: [embed], components: [] };
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('gbingo:draw').setLabel('Rút 1 Bóng').setEmoji('🎱').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('gbingo:draw3').setLabel('Rút Nhanh 3 Bóng').setEmoji('⚡').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId('gbingo:stop').setLabel('Dừng & Nhận Thưởng').setEmoji('🛑').setStyle(ButtonStyle.Secondary)
    );
    return { embeds: [embed], components: [row] };
  };

  await interaction.reply(buildPayload(false));
  const msg = await interaction.fetchReply();
  const col = msg.createMessageComponentCollector({ time: 120_000 });
  let finished = false;

  const finish = async (btn = null) => {
    if (finished) return;
    finished = true;
    col.stop();
    const lines = checkLines();
    const reward = lines > 0 ? 350 + lines * 350 : 60;
    recordStat(interaction.guildId, userId, 'bingo', lines > 0, lines, reward);
    if (btn) return btn.update(buildPayload(true, reward));
    try { await msg.edit(buildPayload(true, reward)); } catch {}
  };

  col.on('collect', async (btn) => {
    if (btn.user.id !== userId) return btn.reply({ content: '❌ Đây là thẻ Bingo của người khác!', flags: MessageFlags.Ephemeral });
    const act = btn.customId.split(':')[1];
    if (act === 'stop') return finish(btn);
    const count = act === 'draw3' ? 3 : 1;
    for (let k = 0; k < count && drawn.length < maxDraws && pool.length; k++) {
      const ball = pool.pop();
      drawn.push(ball);
      for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) if (card[r][c] === ball) marked[r][c] = true;
    }
    if (drawn.length >= maxDraws) return finish(btn);
    await btn.update(buildPayload(false));
  });
  col.on('end', () => finish(null));
}

// =====================================================================
// 4. BOMBPARTY (WORD BOMB SURVIVAL)
// =====================================================================
const SYLLABLES = [
  'AN', 'AT', 'CH', 'EN', 'ER', 'IN', 'LA', 'MA', 'NA', 'NG', 'ON', 'OR', 'RA', 'RE', 'ST', 'TH', 'TI', 'TR', 'UN', 'VI',
  'BA', 'CA', 'DA', 'GA', 'HA', 'KA', 'LO', 'MI', 'MO', 'NO', 'PA', 'SA', 'TA', 'TO', 'VA'
];

async function runBombParty(interaction, client) {
  const userId = interaction.user.id;
  const usedWords = new Set();
  let lives = 3;
  let round = 1;
  let score = 0;
  let currentSyl = SYLLABLES[Math.floor(Math.random() * SYLLABLES.length)];

  await interaction.reply({
    embeds: [gzwEmbed(client, {
      color: GZW_COLORS.danger,
      section: 'GZW Minigames Hub • BombParty',
      title: `💣 BOMBPARTY — Vòng ${round} | ❤️ ${'❤️'.repeat(lives)}`,
      description: `Nhắn nhanh **1 từ tiếng Anh hoặc tiếng Việt không dấu** (≥ 3 chữ cái) chứa cụm chữ:\n# 🔥 \`${currentSyl}\`\n⏱️ Thời gian: **14 giây** cho mỗi vòng! (Nhắn \`stop\` để dừng)`
    })]
  });

  const channel = interaction.channel;
  while (lives > 0 && round <= 10) {
    try {
      const collected = await channel.awaitMessages({
        filter: (m) => m.author.id === userId && !m.author.bot,
        max: 1,
        time: 14_000,
        errors: ['time']
      });
      const word = collected.first().content.trim().toUpperCase().replace(/[^A-Z]/g, '');
      if (word === 'STOP') break;
      if (word.length >= 3 && word.includes(currentSyl) && !usedWords.has(word)) {
        usedWords.add(word);
        score += 100 + word.length * 10;
        round++;
        currentSyl = SYLLABLES[Math.floor(Math.random() * SYLLABLES.length)];
        if (round <= 10) {
          await channel.send({
            embeds: [gzwEmbed(client, {
              color: GZW_COLORS.success,
              section: 'BombParty • Chính Xác!',
              title: `✅ Hợp lệ (\`${word}\`)! → Vòng ${round}/10 | ❤️ ${'❤️'.repeat(lives)}`,
              description: `Cụm chữ tiếp theo: # 🔥 \`${currentSyl}\` (14 giây!)`
            })]
          });
        }
      } else {
        lives--;
        await channel.send({
          content: `💥 Sai hoặc trùng từ! Bạn còn **${lives} ❤️** — vẫn là cụm \`${currentSyl}\`!`
        });
      }
    } catch {
      lives--;
      currentSyl = SYLLABLES[Math.floor(Math.random() * SYLLABLES.length)];
      if (lives > 0) {
        await channel.send({
          content: `💥 **BÙM! Hết giờ!** Bạn còn **${lives} ❤️**. Cụm chữ mới: **\`${currentSyl}\`** (14 giây!)`
        });
      }
    }
  }

  const reward = Math.min(1800, Math.floor(score * 0.9));
  const won = round >= 6;
  recordStat(interaction.guildId, userId, 'bombparty', won, score, reward);
  return channel.send({
    embeds: [gzwEmbed(client, {
      color: won ? GZW_COLORS.gold : GZW_COLORS.warning,
      section: 'GZW Minigames Hub • BombParty',
      title: won ? '🏆 PHÁ ĐẢO BOMBPARTY!' : '💥 BOM ĐÃ NỔ!',
      description: `• Vòng vượt qua: **${round - 1}/10**\n• Điểm số: **${fmt(score)}**\n• Thưởng Zeus Coin: **+${fmt(reward)} ${gzw.currency.emoji}**`
    })]
  });
}

// =====================================================================
// 5. HANGMAN INTERACTIVE
// =====================================================================
const HANGMAN_WORDS = [
  { word: 'KOSMOS', hint: 'Tên vũ trụ server GZW' },
  { word: 'TREASURE', hint: 'Kho báu hải tặc' },
  { word: 'GALAXY', hint: 'Thiên hà rộng lớn' },
  { word: 'DRAGON', hint: 'Sinh vật thần thoại phun lửa' },
  { word: 'DISCORD', hint: 'Nền tảng chat cộng đồng' },
  { word: 'PIRATE', hint: 'Cướp biển đại dương' },
  { word: 'COMPASS', hint: 'Dụng cụ chỉ phương hướng' },
  { word: 'VOLCANO', hint: 'Ngọn núi phun dung nham' },
  { word: 'PHOENIX', hint: 'Phượng hoàng bất tử' },
  { word: 'DIAMOND', hint: 'Viên đá quý cứng nhất' },
  { word: 'ZEUS', hint: 'Tên đơn vị tiền tệ GZW' },
  { word: 'ADVENTURE', hint: 'Chuyến phiêu lưu mạo hiểm' }
];

async function runHangman(interaction, client) {
  const userId = interaction.user.id;
  const pick = HANGMAN_WORDS[Math.floor(Math.random() * HANGMAN_WORDS.length)];
  const target = pick.word;
  const guessed = new Set();
  let lives = 6;

  const mask = () => target.split('').map((ch) => (guessed.has(ch) ? ch : '_')).join(' ');
  const isSolved = () => target.split('').every((ch) => guessed.has(ch));

  await interaction.reply({
    embeds: [gzwEmbed(client, {
      color: GZW_COLORS.primary,
      section: 'GZW Minigames Hub • Hangman',
      title: `🪢 GZW Hangman — Còn ${lives}/6 mạng`,
      description: `Từ bí mật: \`${mask()}\`\n💡 Gợi ý: **${pick.hint}**\n\nNhắn **1 chữ cái** (A–Z) hoặc **đoán nguyên từ** trong kênh! (Nhắn \`stop\` để dừng)`
    })]
  });

  const channel = interaction.channel;
  while (lives > 0 && !isSolved()) {
    try {
      const col = await channel.awaitMessages({
        filter: (m) => m.author.id === userId && !m.author.bot,
        max: 1,
        time: 25_000,
        errors: ['time']
      });
      const raw = col.first().content.trim().toUpperCase().replace(/[^A-Z]/g, '');
      if (raw === 'STOP') break;
      if (!raw) continue;
      if (raw === target) {
        target.split('').forEach((c) => guessed.add(c));
        break;
      }
      const ch = raw[0];
      if (guessed.has(ch)) {
        await channel.send(`⚠️ Bạn đã đoán chữ \`${ch}\` rồi!`);
        continue;
      }
      guessed.add(ch);
      if (!target.includes(ch)) lives--;
      if (!isSolved() && lives > 0) {
        await channel.send({
          embeds: [gzwEmbed(client, {
            color: target.includes(ch) ? GZW_COLORS.success : GZW_COLORS.warning,
            section: 'GZW Hangman',
            title: `${target.includes(ch) ? '✅ Đúng chữ' : '❌ Sai chữ'} \`${ch}\` — Còn ${lives}/6 ❤️`,
            description: `Từ bí mật: \`${mask()}\`\nĐã thử: ${[...guessed].map((x) => `\`${x}\``).join(' ')}`
          })]
        });
      }
    } catch {
      lives = 0;
      break;
    }
  }

  const won = isSolved();
  const reward = won ? 220 + lives * 40 : 40;
  recordStat(interaction.guildId, userId, 'hangman', won, won ? lives * 100 : 0, reward);
  return channel.send({
    embeds: [gzwEmbed(client, {
      color: won ? GZW_COLORS.gold : GZW_COLORS.danger,
      section: 'GZW Minigames Hub • Hangman',
      title: won ? '🎉 GIẢI MÃ THÀNH CÔNG!' : '💀 HẾT MẠNG!',
      description: `Đáp án là: **\`${target}\`** (${pick.hint})\nThưởng: **+${fmt(reward)} ${gzw.currency.emoji}**`
    })]
  });
}

// =====================================================================
// 6. GUESS GAME (SOLO & MULTIPLAYER MATCH)
// =====================================================================
const EMOJI_PUZZLES = [
  { emojis: '🕷️🧑🏙️', answer: 'Spider-Man', choices: ['Spider-Man', 'Batman', 'Iron Man', 'Superman'] },
  { emojis: '🏴‍☠️👒⛵', answer: 'One Piece', choices: ['One Piece', 'Naruto', 'Bleach', 'Fairy Tail'] },
  { emojis: '⚡🧙‍♂️🦉', answer: 'Harry Potter', choices: ['Harry Potter', 'Lord of the Rings', 'Percy Jackson', 'Merlin'] },
  { emojis: '🧊❄️👸⛄', answer: 'Frozen', choices: ['Frozen', 'Moana', 'Tangled', 'Brave'] },
  { emojis: '🦖🦕🏝️', answer: 'Jurassic Park', choices: ['Jurassic Park', 'King Kong', 'Godzilla', 'Avatar'] },
  { emojis: '🦁👑🌅', answer: 'The Lion King', choices: ['The Lion King', 'Madagascar', 'Jungle Book', 'Tarzan'] },
  { emojis: '🐉🔮🟠', answer: 'Dragon Ball', choices: ['Dragon Ball', 'Pokemon', 'Digimon', 'Yu-Gi-Oh'] },
  { emojis: '🚀🌌⭐⚔️', answer: 'Star Wars', choices: ['Star Wars', 'Star Trek', 'Interstellar', 'Dune'] }
];

async function runGuess(interaction, client) {
  const mode = interaction.options.getString('che-do') || 'play';
  const userId = interaction.user.id;
  const rounds = mode === 'match' ? 3 : 1;
  const picks = shuffle(EMOJI_PUZZLES).slice(0, rounds);
  const scores = new Map();

  await interaction.reply({
    embeds: [gzwEmbed(client, {
      color: GZW_COLORS.primary,
      section: `GZW Minigames Hub • Guess (${mode === 'match' ? 'Multiplayer Match' : 'Solo'})`,
      title: mode === 'match' ? '🏁 ĐẤU TRƯỜNG ĐOÁN EMOJI (3 VÒNG — AI NHANH NHẤT GHI ĐIỂM!)' : '🔍 ĐOÁN PHIM / ANIME QUA EMOJI!',
      description: 'Chuẩn bị... Câu hỏi xuất hiện ngay bên dưới!'
    })]
  });

  const channel = interaction.channel;
  for (let i = 0; i < picks.length; i++) {
    const q = picks[i];
    const opts = shuffle(q.choices);
    const row = new ActionRowBuilder().addComponents(
      opts.map((opt, idx) =>
        new ButtonBuilder().setCustomId(`gguess:${idx}`).setLabel(opt).setStyle(ButtonStyle.Primary)
      )
    );
    const qMsg = await channel.send({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.primary,
        section: `Guess Round ${i + 1}/${picks.length}`,
        title: `🔍 Emoji này nói về tác phẩm nào?`,
        description: `# ${q.emojis}\n⏱️ Thời gian: **15 giây**!`
      })],
      components: [row]
    });

    const winner = await new Promise((resolve) => {
      const col = qMsg.createMessageComponentCollector({ time: 15_000 });
      col.on('collect', async (btn) => {
        if (mode !== 'match' && btn.user.id !== userId) {
          return btn.reply({ content: '❌ Đây là lượt chơi Solo của người khác!', flags: MessageFlags.Ephemeral });
        }
        const chosen = opts[Number(btn.customId.split(':')[1])];
        if (chosen === q.answer) {
          col.stop('won');
          await btn.update({
            embeds: [gzwEmbed(client, {
              color: GZW_COLORS.success,
              section: `Guess Round ${i + 1}/${picks.length}`,
              title: `✅ ${btn.user.username} đoán đúng: **${q.answer}**!`,
              description: `${q.emojis} → **${q.answer}** (+150 ${gzw.currency.emoji})`
            })],
            components: []
          });
          resolve(btn.user);
        } else {
          await btn.reply({ content: `❌ **${chosen}** chưa đúng rồi!`, flags: MessageFlags.Ephemeral });
        }
      });
      col.on('end', async (_, reason) => {
        if (reason !== 'won') {
          try {
            await qMsg.edit({
              embeds: [gzwEmbed(client, {
                color: GZW_COLORS.warning,
                section: `Guess Round ${i + 1}/${picks.length}`,
                title: `⏰ Hết giờ! Đáp án là: ${q.answer}`,
                description: `${q.emojis} → **${q.answer}**`
              })],
              components: []
            });
          } catch {}
          resolve(null);
        }
      });
    });

    if (winner) {
      scores.set(winner.id, (scores.get(winner.id) || 0) + 1);
      recordStat(interaction.guildId, winner.id, 'guess', true, 1, 150);
    } else if (mode !== 'match') {
      recordStat(interaction.guildId, userId, 'guess', false, 0, 20);
    }
  }

  if (mode === 'match') {
    const board = [...scores.entries()].sort((a, b) => b[1] - a[1]);
    return channel.send({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.gold,
        section: 'GZW Guess Match • Tổng Kết',
        title: '🏆 Bảng Xếp Hạng Trận Đấu Guess',
        description: board.length
          ? board.map(([uid, sc], i) => `**#${i + 1}** <@${uid}> — **${sc}/${picks.length}** câu đúng (+${fmt(sc * 150)} ${gzw.currency.emoji})`).join('\n')
          : '*Chưa có ai ghi điểm trong trận này!*'
      })],
      allowedMentions: { parse: [] }
    });
  }
}

// =====================================================================
// 7. ALBUM / MUSIC GUESS
// =====================================================================
const ALBUM_BANK = [
  { clue: '💿 Album chứa siêu hit **"Lạc Trôi"**, **"Chúng Ta Không Thuộc Về Nhau"** (V-Pop)', answer: 'm-tp M-TP (Sơn Tùng M-TP)', choices: ['m-tp M-TP (Sơn Tùng M-TP)', 'Hoàng (Hoàng Thùy Linh)', '99% (MCK)', 'Đánh Đổi (Obito)'] },
  { clue: '💿 Album đình đám 2023 với **"Chìm Sâu"**, **"Tại Vì Sao"**, **"Anh Đã Ổn Hơn"**', answer: '99% (RPT MCK)', choices: ['99% (RPT MCK)', 'Ai Cũng Phải Bắt Đầu Từ Đâu Đó (HIEUTHUHAI)', 'Loi Choi (Wren Evans)', 'LINK (Hoàng Thùy Linh)'] },
  { clue: '💿 Album V-Pop đạt hàng trăm triệu view với **"See Tình"**, **"Bo Xì Bo"**', answer: 'LINK (Hoàng Thùy Linh)', choices: ['LINK (Hoàng Thùy Linh)', 'Stardom (Đông Nhi)', 'DreAMEE (AMEE)', 'CITOPIA (Phùng Khánh Linh)'] },
  { clue: '💿 Album huyền thoại của **Taylor Swift** với **"Blank Space"**, **"Shake It Off"**', answer: '1989', choices: ['1989', 'Reputation', 'Midnights', 'Folklore'] },
  { clue: '💿 Album của **The Weeknd** sở hữu bản hit tỷ view **"Blinding Lights"**', answer: 'After Hours', choices: ['After Hours', 'Starboy', 'Dawn FM', 'Beauty Behind the Madness'] },
  { clue: '💿 Album của **BLACKPINK** gồm **"How You Like That"**, **"Lovesick Girls"**', answer: 'THE ALBUM', choices: ['THE ALBUM', 'BORN PINK', 'SQUARE UP', 'KILL THIS LOVE'] },
  { clue: '💿 Album rap Việt gây bão với **"Đánh Đổi"**, **"Hà Nội"**, **"Sài Gòn Ơi"**', answer: 'Đánh Đổi (Obito)', choices: ['Đánh Đổi (Obito)', '99% (MCK)', 'Ái (tlinh)', 'Bật Nó Lên (SOOBIN)'] },
  { clue: '💿 Album của **SOOBIN** với **"Giá Như"**, **"Anh Đã Quen Với Cô Đơn"**', answer: 'Bật Nó Lên (SOOBIN)', choices: ['Bật Nó Lên (SOOBIN)', 'The Playah', 'Loi Choi (Wren Evans)', 'MUSE (Văn Mai Hương)'] }
];

async function runAlbumGuess(interaction, client) {
  const userId = interaction.user.id;
  const q = ALBUM_BANK[Math.floor(Math.random() * ALBUM_BANK.length)];
  const opts = shuffle(q.choices);
  const row = new ActionRowBuilder().addComponents(
    opts.map((opt, idx) =>
      new ButtonBuilder().setCustomId(`galbum:${idx}`).setLabel(opt.slice(0, 75)).setStyle(ButtonStyle.Primary)
    )
  );
  await interaction.reply({
    embeds: [gzwEmbed(client, {
      color: GZW_COLORS.primary,
      section: 'GZW Minigames Hub • Đoán Album Âm Nhạc',
      title: '🎵 Đây là Album nào?',
      description: `${q.clue}\n\n⏱️ Chọn đáp án đúng trong **20 giây** để nhận **+220 ${gzw.currency.emoji}**!`
    })],
    components: [row]
  });
  const msg = await interaction.fetchReply();

  const col = msg.createMessageComponentCollector({ time: 20_000 });
  let done = false;
  col.on('collect', async (btn) => {
    if (btn.user.id !== userId) return btn.reply({ content: '❌ Không phải lượt của bạn!', flags: MessageFlags.Ephemeral });
    done = true;
    col.stop();
    const chosen = opts[Number(btn.customId.split(':')[1])];
    const won = chosen === q.answer;
    const reward = won ? 220 : 25;
    recordStat(interaction.guildId, userId, 'album', won, won ? 1 : 0, reward);
    await btn.update({
      embeds: [gzwEmbed(client, {
        color: won ? GZW_COLORS.success : GZW_COLORS.danger,
        section: 'GZW Minigames Hub • Đoán Album',
        title: won ? '🎉 CHÍNH XÁC! BẠN LÀ FAN ÂM NHẠC THỨ THIỆT!' : '❌ CHƯA ĐÚNG RỒI!',
        description: `Đáp án đúng: **${q.answer}**\nThưởng: **+${fmt(reward)} ${gzw.currency.emoji}**`
      })],
      components: []
    });
  });
  col.on('end', async () => {
    if (!done) {
      recordStat(interaction.guildId, userId, 'album', false, 0, 0);
      try { await msg.edit({ components: [] }); } catch {}
    }
  });
}

// =====================================================================
// 8. QUIZ ARENA (3-ROUND RAPID QUIZ)
// =====================================================================
const QUIZ_BANK = [
  { q: 'Hành tinh nào lớn nhất trong Hệ Mặt Trời?', a: 'Sao Mộc (Jupiter)', c: ['Sao Mộc (Jupiter)', 'Sao Thổ (Saturn)', 'Trái Đất', 'Sao Hỏa'] },
  { q: 'Đỉnh núi cao nhất Việt Nam là gì?', a: 'Fansipan (3.143m)', c: ['Fansipan (3.143m)', 'Ngọc Linh', 'Bà Đen', 'Bạch Mã'] },
  { q: 'Ngôn ngữ lập trình nào chạy trực tiếp trên trình duyệt web?', a: 'JavaScript', c: ['JavaScript', 'C++', 'Rust', 'Swift'] },
  { q: 'Nguyên tố hóa học nào có ký hiệu là Au?', a: 'Vàng (Gold)', c: ['Vàng (Gold)', 'Bạc (Silver)', 'Đồng (Copper)', 'Sắt (Iron)'] },
  { q: 'Ai là tác giả của bộ truyện tranh One Piece?', a: 'Eiichiro Oda', c: ['Eiichiro Oda', 'Masashi Kishimoto', 'Akira Toriyama', 'Gege Akutami'] },
  { q: 'Quốc gia nào có diện tích lớn nhất thế giới?', a: 'Nga', c: ['Nga', 'Canada', 'Trung Quốc', 'Hoa Kỳ'] },
  { q: 'Tốc độ ánh sáng trong chân không xấp xỉ bao nhiêu?', a: '300.000 km/s', c: ['300.000 km/s', '150.000 km/s', '30.000 km/s', '1.000.000 km/s'] },
  { q: 'Đại dương sâu nhất và lớn nhất trên Trái Đất là gì?', a: 'Thái Bình Dương', c: ['Thái Bình Dương', 'Đại Tây Dương', 'Ấn Độ Dương', 'Bắc Băng Dương'] },
  { q: 'Năm 1945 Việt Nam tuyên bố độc lập vào ngày nào?', a: '02/09/1945', c: ['02/09/1945', '30/04/1945', '19/08/1945', '07/05/1945'] },
  { q: 'Trong cờ vua, quân nào chỉ đi theo đường chéo?', a: 'Quân Tượng (Bishop)', c: ['Quân Tượng (Bishop)', 'Quân Xe (Rook)', 'Quân Mã (Knight)', 'Quân Tốt (Pawn)'] }
];

async function runQuiz(interaction, client) {
  const userId = interaction.user.id;
  const qs = shuffle(QUIZ_BANK).slice(0, 3);
  let correct = 0;

  await interaction.reply({
    embeds: [gzwEmbed(client, {
      color: GZW_COLORS.primary,
      section: 'GZW Minigames Hub • Quiz Arena',
      title: '🧠 Đấu Trường Quiz Nhanh (3 Câu Hỏi)',
      description: 'Trả lời nhanh 3 câu hỏi liên tiếp để rinh tới **+450 Zeus Coin**!'
    })]
  });

  const channel = interaction.channel;
  for (let i = 0; i < qs.length; i++) {
    const item = qs[i];
    const opts = shuffle(item.c);
    const row = new ActionRowBuilder().addComponents(
      opts.map((opt, idx) => new ButtonBuilder().setCustomId(`gquiz:${idx}`).setLabel(opt).setStyle(ButtonStyle.Primary))
    );
    const qMsg = await channel.send({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.primary,
        section: `Quiz Câu ${i + 1}/3`,
        title: `🧠 ${item.q}`,
        description: '⏱️ Thời gian trả lời: **15 giây**!'
      })],
      components: [row]
    });

    await new Promise((resolve) => {
      const col = qMsg.createMessageComponentCollector({ time: 15_000 });
      let answered = false;
      col.on('collect', async (btn) => {
        if (btn.user.id !== userId) return btn.reply({ content: '❌ Không phải lượt Quiz của bạn!', flags: MessageFlags.Ephemeral });
        answered = true;
        col.stop();
        const chosen = opts[Number(btn.customId.split(':')[1])];
        const ok = chosen === item.a;
        if (ok) correct++;
        await btn.update({
          embeds: [gzwEmbed(client, {
            color: ok ? GZW_COLORS.success : GZW_COLORS.danger,
            section: `Quiz Câu ${i + 1}/3`,
            title: ok ? '✅ Chính xác!' : `❌ Sai rồi! Đáp án: ${item.a}`,
            description: `Bạn chọn: **${chosen}**`
          })],
          components: []
        });
        resolve();
      });
      col.on('end', async () => {
        if (!answered) {
          try { await qMsg.edit({ content: `⏰ Hết giờ! Đáp án: **${item.a}**`, components: [] }); } catch {}
          resolve();
        }
      });
    });
  }

  const reward = correct * 150 + (correct === 3 ? 100 : 20);
  recordStat(interaction.guildId, userId, 'quiz', correct >= 2, correct, reward);
  return channel.send({
    embeds: [gzwEmbed(client, {
      color: correct >= 2 ? GZW_COLORS.gold : GZW_COLORS.warning,
      section: 'GZW Quiz Arena • Kết Quả',
      title: `🏆 Hoàn Thành Quiz: ${correct}/3 Câu Đúng!`,
      description: `Phần thưởng của bạn: **+${fmt(reward)} ${gzw.currency.emoji}**`
    })]
  });
}

// =====================================================================
// 9-20. 12 EXPLORATION & ADVENTURE MINIGAMES
// =====================================================================
const ADVENTURE_GAMES = [
  { id: 'treasure-hunt', name: '🗺️ Truy Tìm Kho Báu (Radar 4×4)' },
  { id: 'dungeon-escape', name: '🏰 Thoát Khỏi Hầm Ngục (4 Tầng)' },
  { id: 'pirate-duel', name: '🏴‍☠️ Đấu Kiếm Hải Tặc (Turn-Based)' },
  { id: 'volcano-climb', name: '🌋 Chinh Phục Núi Lửa (Nhân Thưởng)' },
  { id: 'compass-run', name: '🧭 Mê Cung La Bàn (Phản Xạ Hướng)' },
  { id: 'relic-match', name: '🏺 Ghép Cổ Vật (Trí Nhớ 4×3)' },
  { id: 'sea-monster', name: '🐙 Săn Thủy Quái Kraken' },
  { id: 'anagram', name: '🔤 Giải Mã Cổ Tự (Xếp Chữ)' },
  { id: 'reaction', name: '⚡ Phản Xạ Thần Tốc (Đo ms)' },
  { id: 'math-blitz', name: '🧮 Thử Thách Tính Nhanh (3 Vòng)' },
  { id: 'flags', name: '🌍 Đấu Trường Quốc Kỳ (3 Vòng)' },
  { id: 'riddle', name: '🏮 Đố Vui Dân Gian GZW' }
];

async function runTreasureHunt(interaction, client) {
  const userId = interaction.user.id;
  const tx = Math.floor(Math.random() * 4);
  const ty = Math.floor(Math.random() * 4);
  const dug = new Set();
  let tries = 6;
  let found = false;
  let hint = 'Chọn 1 tọa độ trên đảo để đào kho báu!';

  const renderRows = (disabled = false) => {
    const rows = [];
    for (let r = 0; r < 4; r++) {
      const row = new ActionRowBuilder();
      for (let c = 0; c < 4; c++) {
        const key = `${r},${c}`;
        const isDug = dug.has(key);
        const isTarget = r === tx && c === ty;
        let label = `${String.fromCharCode(65 + r)}${c + 1}`;
        let style = ButtonStyle.Secondary;
        if (isDug && isTarget) { label = '💎'; style = ButtonStyle.Success; }
        else if (isDug) { label = '🕳️'; style = ButtonStyle.Danger; }
        else if (disabled && isTarget) { label = '💎'; style = ButtonStyle.Primary; }
        row.addComponents(new ButtonBuilder().setCustomId(`gth:${r}:${c}`).setLabel(label).setStyle(style).setDisabled(disabled || isDug));
      }
      rows.push(row);
    }
    return rows;
  };

  const buildEmbed = (ended = false, reward = 0) => gzwEmbed(client, {
    color: found ? GZW_COLORS.gold : (ended ? GZW_COLORS.danger : GZW_COLORS.primary),
    section: 'GZW Adventure Minigame • Truy Tìm Kho Báu',
    title: `🗺️ Radar Kho Báu 4×4 — Còn ${tries} lượt đào`,
    description: `${hint}${ended ? `\n\n🏁 **Kết thúc!** Thưởng: **+${fmt(reward)} ${gzw.currency.emoji}**` : ''}`
  });

  await interaction.reply({ embeds: [buildEmbed(false)], components: renderRows(false) });
  const msg = await interaction.fetchReply();
  const col = msg.createMessageComponentCollector({ time: 90_000 });
  let done = false;

  col.on('collect', async (btn) => {
    if (btn.user.id !== userId) return btn.reply({ content: '❌ Không phải bản đồ của bạn!', flags: MessageFlags.Ephemeral });
    const [, rs, cs] = btn.customId.split(':');
    const r = Number(rs), c = Number(cs);
    dug.add(`${r},${c}`);
    tries--;
    const dist = Math.abs(r - tx) + Math.abs(c - ty);
    if (dist === 0) {
      found = true;
      done = true;
      col.stop();
      const reward = 350 + tries * 120;
      hint = `🎉 **TÌM THẤY RƯƠNG KIM CƯƠNG!** Còn dư ${tries} lượt đào!`;
      recordStat(interaction.guildId, userId, 'treasure-hunt', true, reward, reward);
      return btn.update({ embeds: [buildEmbed(true, reward)], components: renderRows(true) });
    }
    hint = dist === 1 ? '🔥 **RẤT NÓNG!** Kho báu nằm ngay sát ô vừa đào!'
      : dist === 2 ? '🌡️ **ẤM!** Bạn đang tiến rất gần kho báu!'
        : '❄️ **LẠNH!** Kho báu ở khá xa khu vực này.';
    if (tries <= 0) {
      done = true;
      col.stop();
      recordStat(interaction.guildId, userId, 'treasure-hunt', false, 0, 40);
      return btn.update({ embeds: [buildEmbed(true, 40)], components: renderRows(true) });
    }
    await btn.update({ embeds: [buildEmbed(false)], components: renderRows(false) });
  });
  col.on('end', async () => {
    if (!done) try { await msg.edit({ components: renderRows(true) }); } catch {}
  });
}

async function runDungeonEscape(interaction, client) {
  const userId = interaction.user.id;
  let floor = 1;
  let hp = 100;
  let loot = 0;
  let log = 'Bạn bước vào Hầm Ngục Cổ Đại GZW! Hãy vượt qua **4 tầng** để mang toàn bộ kho báu ra ngoài.';

  const buildPayload = (ended = false) => {
    const embed = gzwEmbed(client, {
      color: ended ? (hp > 0 ? GZW_COLORS.gold : GZW_COLORS.danger) : GZW_COLORS.primary,
      section: 'GZW Adventure Minigame • Thoát Khỏi Hầm Ngục',
      title: `🏰 Hầm Ngục Tầng ${Math.min(floor, 4)}/4 — ❤️ ${hp} HP | 💰 ${fmt(loot)} Coin`,
      description: log
    });
    if (ended) return { embeds: [embed], components: [] };
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('gdung:safe').setLabel('Đi Lối An Toàn').setEmoji('🛡️').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('gdung:risk').setLabel('Mở Cửa Kho Báu (Rủi Ro)').setEmoji('💎').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId('gdung:heal').setLabel('Uống Bình Máu (+25 HP)').setEmoji('🧪').setStyle(ButtonStyle.Success)
    );
    return { embeds: [embed], components: [row] };
  };

  await interaction.reply(buildPayload(false));
  const msg = await interaction.fetchReply();
  const col = msg.createMessageComponentCollector({ time: 90_000 });
  let done = false;

  col.on('collect', async (btn) => {
    if (btn.user.id !== userId) return btn.reply({ content: '❌ Không phải hầm ngục của bạn!', flags: MessageFlags.Ephemeral });
    const act = btn.customId.split(':')[1];
    if (act === 'safe') {
      const gain = 90 + Math.floor(Math.random() * 80);
      const dmg = Math.floor(Math.random() * 18);
      loot += gain; hp -= dmg;
      log = `🛡️ Tầng ${floor}: Bạn đi lối an toàn, nhặt **+${gain} Coin** và mất **${dmg} HP**.`;
    } else if (act === 'risk') {
      if (Math.random() < 0.62) {
        const gain = 260 + Math.floor(Math.random() * 200);
        loot += gain;
        log = `💎 Tầng ${floor}: **TRÚNG LỚN!** Bạn mở rương cổ nhận **+${gain} Coin** nguyên vẹn!`;
      } else {
        const dmg = 35 + Math.floor(Math.random() * 25);
        hp -= dmg;
        log = `💥 Tầng ${floor}: Dính bẫy mũi tên! Bạn mất **${dmg} HP**!`;
      }
    } else {
      hp = Math.min(100, hp + 25);
      loot += 40;
      log = `🧪 Tầng ${floor}: Hồi phục **+25 HP** và nhặt **+40 Coin**.`;
    }
    floor++;
    if (hp <= 0 || floor > 4) {
      done = true;
      col.stop();
      const won = hp > 0;
      const finalReward = won ? loot + 150 : Math.floor(loot * 0.25);
      log += `\n\n${won ? `🏆 **THOÁT HẦM NGỤC THÀNH CÔNG!** Tổng thưởng: **+${fmt(finalReward)} ${gzw.currency.emoji}**` : `💀 **BẠN ĐÃ GỤC NGÃ!** Chỉ cứu được **+${fmt(finalReward)} ${gzw.currency.emoji}**.`}`;
      recordStat(interaction.guildId, userId, 'dungeon-escape', won, finalReward, finalReward);
      return btn.update(buildPayload(true));
    }
    await btn.update(buildPayload(false));
  });
  col.on('end', async () => { if (!done) try { await msg.edit({ components: [] }); } catch {} });
}

async function runPirateDuel(interaction, client) {
  const userId = interaction.user.id;
  let pHp = 100, bHp = 100;
  let log = '🏴‍☠️ Thuyền Trưởng Râu Đen khiêu chiến bạn trên boong tàu! Chọn đòn đánh:';

  const buildPayload = (ended = false) => {
    const embed = gzwEmbed(client, {
      color: ended ? (pHp > 0 ? GZW_COLORS.gold : GZW_COLORS.danger) : GZW_COLORS.primary,
      section: 'GZW Adventure Minigame • Đấu Kiếm Hải Tặc',
      title: `⚔️ Bạn: ${Math.max(0, pHp)} HP  VS  🏴‍☠️ Râu Đen: ${Math.max(0, bHp)} HP`,
      description: log
    });
    if (ended) return { embeds: [embed], components: [] };
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('gpirate:slash').setLabel('Chém Nhanh').setEmoji('⚔️').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('gpirate:cannon').setLabel('Đại Bác (Mạnh/Hụt)').setEmoji('💥').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId('gpirate:parry').setLabel('Phản Đòn (+Hồi HP)').setEmoji('🛡️').setStyle(ButtonStyle.Success)
    );
    return { embeds: [embed], components: [row] };
  };

  await interaction.reply(buildPayload(false));
  const msg = await interaction.fetchReply();
  const col = msg.createMessageComponentCollector({ time: 90_000 });
  let done = false;

  col.on('collect', async (btn) => {
    if (btn.user.id !== userId) return btn.reply({ content: '❌ Không phải trận đấu của bạn!', flags: MessageFlags.Ephemeral });
    const act = btn.customId.split(':')[1];
    let pDmg = 0, bDmg = 14 + Math.floor(Math.random() * 18);
    if (act === 'slash') {
      pDmg = 20 + Math.floor(Math.random() * 14);
      log = `⚔️ Bạn tung đòn Chém Nhanh gây **${pDmg} sát thương**! Râu Đen phản công **${bDmg} sát thương**.`;
    } else if (act === 'cannon') {
      if (Math.random() < 0.65) {
        pDmg = 38 + Math.floor(Math.random() * 18);
        log = `💥 **TRÚNG ĐẠI BÁC!** Gây **${pDmg} sát thương** cực mạnh! Râu Đen phản công **${bDmg} sát thương**.`;
      } else {
        log = `💨 Đạn đại bác trượt! Râu Đen chém trúng bạn **${bDmg} sát thương**.`;
      }
    } else {
      bDmg = Math.floor(bDmg * 0.35);
      pDmg = 12 + Math.floor(Math.random() * 10);
      pHp = Math.min(100, pHp + 10);
      log = `🛡️ Bạn đỡ đòn cực mượt! Giảm sát thương còn **${bDmg}**, hồi **+10 HP** và phản **${pDmg} sát thương**.`;
    }
    bHp -= pDmg;
    if (bHp > 0) pHp -= bDmg;

    if (bHp <= 0 || pHp <= 0) {
      done = true;
      col.stop();
      const won = bHp <= 0;
      const reward = won ? 420 + Math.max(0, pHp) * 3 : 50;
      log += `\n\n${won ? `🏆 **BẠN ĐÃ HẠ GỤC RÂU ĐEN!** Thưởng: **+${fmt(reward)} ${gzw.currency.emoji}**` : `💀 **THẤT BẠI!** Nhận an ủi **+${fmt(reward)} ${gzw.currency.emoji}**.`}`;
      recordStat(interaction.guildId, userId, 'pirate-duel', won, Math.max(0, pHp), reward);
      return btn.update(buildPayload(true));
    }
    await btn.update(buildPayload(false));
  });
  col.on('end', async () => { if (!done) try { await msg.edit({ components: [] }); } catch {} });
}

async function runVolcanoClimb(interaction, client) {
  const userId = interaction.user.id;
  let step = 0;
  let pot = 120;
  let erupted = false;

  const buildPayload = (ended = false, reward = 0) => {
    const risk = Math.min(60, 12 + step * 9);
    const embed = gzwEmbed(client, {
      color: erupted ? GZW_COLORS.danger : (ended ? GZW_COLORS.gold : GZW_COLORS.warning),
      section: 'GZW Adventure Minigame • Chinh Phục Núi Lửa',
      title: `🌋 Đỉnh Núi Lửa — Độ cao: Tầng ${step}/8 | Quỹ thưởng: ${fmt(pot)} Coin`,
      description: ended
        ? (erupted ? `💥 **NÚI LỬA PHUN TRÀO!** Bạn bị hất văng và chỉ giữ lại **+${fmt(reward)} ${gzw.currency.emoji}**!` : `🏆 **RÚT LUI AN TOÀN!** Bạn mang về trọn vẹn **+${fmt(reward)} ${gzw.currency.emoji}**!`)
        : `Tỷ lệ núi lửa phun ở bước tiếp theo: **${risk}%**.\nLeo tiếp để nhân quỹ thưởng hay chốt lời ngay bây giờ?`
    });
    if (ended) return { embeds: [embed], components: [] };
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('gvol:climb').setLabel('Leo Lên Cao Hơn').setEmoji('🧗').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId('gvol:cash').setLabel(`Chốt Lời (${fmt(pot)} Coin)`).setEmoji('💰').setStyle(ButtonStyle.Success)
    );
    return { embeds: [embed], components: [row] };
  };

  await interaction.reply(buildPayload(false));
  const msg = await interaction.fetchReply();
  const col = msg.createMessageComponentCollector({ time: 90_000 });
  let done = false;

  col.on('collect', async (btn) => {
    if (btn.user.id !== userId) return btn.reply({ content: '❌ Không phải lượt leo núi của bạn!', flags: MessageFlags.Ephemeral });
    const act = btn.customId.split(':')[1];
    if (act === 'cash') {
      done = true; col.stop();
      recordStat(interaction.guildId, userId, 'volcano-climb', true, pot, pot);
      return btn.update(buildPayload(true, pot));
    }
    const risk = Math.min(60, 12 + step * 9);
    if (Math.random() * 100 < risk) {
      erupted = true; done = true; col.stop();
      recordStat(interaction.guildId, userId, 'volcano-climb', false, 0, 30);
      return btn.update(buildPayload(true, 30));
    }
    step++;
    pot = Math.floor(pot * 1.45);
    if (step >= 8) {
      done = true; col.stop();
      recordStat(interaction.guildId, userId, 'volcano-climb', true, pot, pot);
      return btn.update(buildPayload(true, pot));
    }
    await btn.update(buildPayload(false));
  });
  col.on('end', async () => { if (!done) try { await msg.edit({ components: [] }); } catch {} });
}

async function runCompassRun(interaction, client) {
  const userId = interaction.user.id;
  const DIRS = [
    { id: 'N', label: 'Bắc ⬆️', clue: 'Mũi kim phát sáng hướng về **BẮC**!' },
    { id: 'S', label: 'Nam ⬇️', clue: 'Gió biển thổi từ phía **NAM**!' },
    { id: 'E', label: 'Đông ➡️', clue: 'Mặt trời mọc rực rỡ ở phương **ĐÔNG**!' },
    { id: 'W', label: 'Tây ⬅️', clue: 'Ánh hoàng hôn dẫn lối về hướng **TÂY**!' }
  ];
  let step = 1;
  let score = 0;
  let target = DIRS[Math.floor(Math.random() * DIRS.length)];

  const buildPayload = (ended = false, reward = 0) => {
    const embed = gzwEmbed(client, {
      color: ended ? GZW_COLORS.gold : GZW_COLORS.primary,
      section: 'GZW Adventure Minigame • Mê Cung La Bàn',
      title: `🧭 Mê Cung La Bàn — Chặng ${Math.min(step, 5)}/5 | Điểm: ${score}`,
      description: ended ? `🏁 **Hoàn thành!** Bạn đi đúng **${score}/5** chặng → Thưởng **+${fmt(reward)} ${gzw.currency.emoji}**!` : `📜 ${target.clue}\nBấm nhanh đúng hướng để thoát khỏi mê cung!`
    });
    if (ended) return { embeds: [embed], components: [] };
    const row = new ActionRowBuilder().addComponents(
      DIRS.map((d) => new ButtonBuilder().setCustomId(`gcomp:${d.id}`).setLabel(d.label).setStyle(ButtonStyle.Primary))
    );
    return { embeds: [embed], components: [row] };
  };

  await interaction.reply(buildPayload(false));
  const msg = await interaction.fetchReply();
  const col = msg.createMessageComponentCollector({ time: 60_000 });
  let done = false;
  col.on('collect', async (btn) => {
    if (btn.user.id !== userId) return btn.reply({ content: '❌ Không phải mê cung của bạn!', flags: MessageFlags.Ephemeral });
    if (btn.customId.split(':')[1] === target.id) score++;
    step++;
    if (step > 5) {
      done = true; col.stop();
      const reward = score * 80 + (score === 5 ? 120 : 20);
      recordStat(interaction.guildId, userId, 'compass-run', score >= 4, score, reward);
      return btn.update(buildPayload(true, reward));
    }
    target = DIRS[Math.floor(Math.random() * DIRS.length)];
    await btn.update(buildPayload(false));
  });
  col.on('end', async () => { if (!done) try { await msg.edit({ components: [] }); } catch {} });
}

async function runRelicMatch(interaction, client) {
  const userId = interaction.user.id;
  const icons = shuffle(['🏺', '👑', '💎', '🧭', '🗿', '⚡', '🏺', '👑', '💎', '🧭', '🗿', '⚡']);
  const matched = Array(12).fill(false);
  let open = [];
  let moves = 0;

  const renderRows = (disabled = false) => {
    const rows = [];
    for (let r = 0; r < 3; r++) {
      const row = new ActionRowBuilder();
      for (let c = 0; c < 4; c++) {
        const idx = r * 4 + c;
        const show = matched[idx] || open.includes(idx) || disabled;
        row.addComponents(
          new ButtonBuilder()
            .setCustomId(`grelic:${idx}`)
            .setLabel(show ? icons[idx] : '❓')
            .setStyle(matched[idx] ? ButtonStyle.Success : (open.includes(idx) ? ButtonStyle.Primary : ButtonStyle.Secondary))
            .setDisabled(disabled || matched[idx] || open.includes(idx))
        );
      }
      rows.push(row);
    }
    return rows;
  };

  const buildEmbed = (ended = false, reward = 0) => gzwEmbed(client, {
    color: ended ? GZW_COLORS.gold : GZW_COLORS.primary,
    section: 'GZW Adventure Minigame • Ghép Cổ Vật',
    title: `🏺 Ghép Cổ Vật 4×3 — Số lượt: ${moves}`,
    description: ended
      ? `🎉 **HOÀN THÀNH!** Bạn ghép xong 6 cặp cổ vật trong **${moves} lượt** → Thưởng **+${fmt(reward)} ${gzw.currency.emoji}**!`
      : 'Lật 2 ô giống nhau để thu thập trọn bộ 6 cặp cổ vật GZW!'
  });

  await interaction.reply({ embeds: [buildEmbed(false)], components: renderRows(false) });
  const msg = await interaction.fetchReply();
  const col = msg.createMessageComponentCollector({ time: 120_000 });
  let done = false;

  col.on('collect', async (btn) => {
    if (btn.user.id !== userId) return btn.reply({ content: '❌ Không phải bàn của bạn!', flags: MessageFlags.Ephemeral });
    const idx = Number(btn.customId.split(':')[1]);
    if (open.length === 2) open = [];
    open.push(idx);
    if (open.length === 2) {
      moves++;
      if (icons[open[0]] === icons[open[1]]) {
        matched[open[0]] = true;
        matched[open[1]] = true;
        open = [];
      }
    }
    if (matched.every(Boolean)) {
      done = true; col.stop();
      const reward = Math.max(200, 620 - moves * 20);
      recordStat(interaction.guildId, userId, 'relic-match', true, reward, reward);
      return btn.update({ embeds: [buildEmbed(true, reward)], components: renderRows(true) });
    }
    await btn.update({ embeds: [buildEmbed(false)], components: renderRows(false) });
  });
  col.on('end', async () => { if (!done) try { await msg.edit({ components: renderRows(true) }); } catch {} });
}

async function runSeaMonster(interaction, client) {
  const userId = interaction.user.id;
  let krakenHp = 120;
  let shipHp = 100;
  let log = '🐙 Thủy Quái **Kraken** trồi lên từ vực thẳm! Hãy phối hợp tấn công để hạ gục nó!';

  const buildPayload = (ended = false) => {
    const embed = gzwEmbed(client, {
      color: ended ? (krakenHp <= 0 ? GZW_COLORS.gold : GZW_COLORS.danger) : GZW_COLORS.primary,
      section: 'GZW Adventure Minigame • Săn Thủy Quái',
      title: `🚢 Tàu GZW: ${Math.max(0, shipHp)} HP  VS  🐙 Kraken: ${Math.max(0, krakenHp)} HP`,
      description: log
    });
    if (ended) return { embeds: [embed], components: [] };
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('gsea:harpoon').setLabel('Phóng Lao Sét').setEmoji('🔱').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('gsea:bomb').setLabel('Thủy Lôi').setEmoji('💣').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId('gsea:repair').setLabel('Vá Tàu (+25 HP)').setEmoji('🔧').setStyle(ButtonStyle.Success)
    );
    return { embeds: [embed], components: [row] };
  };

  await interaction.reply(buildPayload(false));
  const msg = await interaction.fetchReply();
  const col = msg.createMessageComponentCollector({ time: 90_000 });
  let done = false;
  col.on('collect', async (btn) => {
    if (btn.user.id !== userId) return btn.reply({ content: '❌ Không phải trận săn của bạn!', flags: MessageFlags.Ephemeral });
    const act = btn.customId.split(':')[1];
    let dmg = 0;
    const kDmg = 15 + Math.floor(Math.random() * 20);
    if (act === 'harpoon') {
      dmg = 24 + Math.floor(Math.random() * 14);
      log = `🔱 Lao Sét xuyên giáp Kraken gây **${dmg} sát thương**! Kraken quật xúc tu gây **${kDmg} sát thương**.`;
    } else if (act === 'bomb') {
      dmg = Math.random() < 0.65 ? (42 + Math.floor(Math.random() * 18)) : 8;
      log = `💣 Thủy Lôi phát nổ gây **${dmg} sát thương**! Kraken phản công **${kDmg} sát thương**.`;
    } else {
      shipHp = Math.min(100, shipHp + 25);
      dmg = 10;
      log = `🔧 Vá tàu **+25 HP** và bắn cảnh cáo **${dmg} sát thương**! Kraken gây **${kDmg} sát thương**.`;
    }
    krakenHp -= dmg;
    if (krakenHp > 0) shipHp -= kDmg;
    if (krakenHp <= 0 || shipHp <= 0) {
      done = true; col.stop();
      const won = krakenHp <= 0;
      const reward = won ? 480 + Math.max(0, shipHp) * 2 : 60;
      log += `\n\n${won ? `🏆 **HẠ GỤC KRAKEN THÀNH CÔNG!** Thưởng: **+${fmt(reward)} ${gzw.currency.emoji}**` : `💀 **TÀU BỊ ĐÁNH CHÌM!** Nhận an ủi **+${fmt(reward)} ${gzw.currency.emoji}**.`}`;
      recordStat(interaction.guildId, userId, 'sea-monster', won, Math.max(0, shipHp), reward);
      return btn.update(buildPayload(true));
    }
    await btn.update(buildPayload(false));
  });
  col.on('end', async () => { if (!done) try { await msg.edit({ components: [] }); } catch {} });
}

async function runReaction(interaction, client) {
  const userId = interaction.user.id;
  const waitMs = 2000 + Math.floor(Math.random() * 3200);
  let readyAt = 0;
  let finished = false;

  await interaction.reply({
    embeds: [gzwEmbed(client, {
      color: GZW_COLORS.danger,
      section: 'GZW Adventure Minigame • Phản Xạ Thần Tốc',
      title: '🔴 CHỜ TÍN HIỆU XANH...',
      description: 'Đừng bấm vội! Ngay khi nút chuyển sang **🟢 BẤM NGAY!**, hãy nhấn nhanh nhất có thể!'
    })],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('greact:go').setLabel('Chờ tín hiệu...').setEmoji('🔴').setStyle(ButtonStyle.Danger)
    )]
  });
  const msg = await interaction.fetchReply();

  const col = msg.createMessageComponentCollector({ time: 15_000 });
  const timer = setTimeout(async () => {
    if (finished) return;
    readyAt = Date.now();
    try {
      await msg.edit({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'GZW Adventure Minigame • Phản Xạ Thần Tốc',
          title: '🟢 BẤM NGAY BÂY GIỜ!!!',
          description: 'NHANH LÊN!'
        })],
        components: [new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('greact:go').setLabel('BẤM NGAY!').setEmoji('⚡').setStyle(ButtonStyle.Success)
        )]
      });
    } catch {}
  }, waitMs);

  col.on('collect', async (btn) => {
    if (btn.user.id !== userId) return btn.reply({ content: '❌ Không phải bài test của bạn!', flags: MessageFlags.Ephemeral });
    finished = true;
    clearTimeout(timer);
    col.stop();
    if (!readyAt) {
      recordStat(interaction.guildId, userId, 'reaction', false, 0, 10);
      return btn.update({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.danger,
          section: 'Phản Xạ Thần Tốc',
          title: '💥 BẤM SỚM QUÁ RỒI!',
          description: 'Bạn bấm trước khi đèn xanh bật! (+10 Coin an ủi)'
        })],
        components: []
      });
    }
    const ms = Date.now() - readyAt;
    const reward = ms < 450 ? 350 : (ms < 800 ? 220 : 120);
    recordStat(interaction.guildId, userId, 'reaction', ms < 800, Math.max(1, 2000 - ms), reward);
    return btn.update({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.gold,
        section: 'Phản Xạ Thần Tốc',
        title: `⚡ Tốc Độ Phản Xạ: ${ms} ms!`,
        description: `${ms < 450 ? '🔥 **SIÊU NHÂN PHẢN XẠ!**' : (ms < 800 ? '✨ **Rất nhanh!**' : '👍 **Ổn áp!**')}\nThưởng: **+${fmt(reward)} ${gzw.currency.emoji}**`
      })],
      components: []
    });
  });
  col.on('end', () => clearTimeout(timer));
}

async function runQuickChoiceGame(interaction, client, gameKey, title, items, rounds = 1) {
  const userId = interaction.user.id;
  const picks = shuffle(items).slice(0, rounds);
  let correct = 0;

  if (rounds > 1) {
    await interaction.reply({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.primary,
        section: `GZW Adventure Minigame • ${title}`,
        title: `${title} (${rounds} vòng)`,
        description: 'Bắt đầu ngay bên dưới!'
      })]
    });
  }

  for (let i = 0; i < picks.length; i++) {
    const item = picks[i];
    const opts = shuffle(item.c);
    const row = new ActionRowBuilder().addComponents(
      opts.map((opt, idx) => new ButtonBuilder().setCustomId(`gqc:${idx}`).setLabel(String(opt).slice(0, 75)).setStyle(ButtonStyle.Primary))
    );
    const payload = {
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.primary,
        section: `${title}${rounds > 1 ? ` • Vòng ${i + 1}/${rounds}` : ''}`,
        title: item.q,
        description: `${item.desc ? `${item.desc}\n\n` : ''}⏱️ Thời gian: **18 giây**!`
      })],
      components: [row]
    };
    let msg;
    if (rounds === 1) {
      await interaction.reply(payload);
      msg = await interaction.fetchReply();
    } else {
      msg = await interaction.channel.send(payload);
    }

    await new Promise((resolve) => {
      const col = msg.createMessageComponentCollector({ time: 18_000 });
      let answered = false;
      col.on('collect', async (btn) => {
        if (btn.user.id !== userId) return btn.reply({ content: '❌ Không phải lượt của bạn!', flags: MessageFlags.Ephemeral });
        answered = true;
        col.stop();
        const chosen = opts[Number(btn.customId.split(':')[1])];
        const ok = chosen === item.a;
        if (ok) correct++;
        await btn.update({
          embeds: [gzwEmbed(client, {
            color: ok ? GZW_COLORS.success : GZW_COLORS.danger,
            section: title,
            title: ok ? '✅ Chính xác!' : `❌ Sai rồi! Đáp án: ${item.a}`,
            description: `Bạn chọn: **${chosen}**`
          })],
          components: []
        });
        resolve();
      });
      col.on('end', async () => {
        if (!answered) {
          try { await msg.edit({ content: `⏰ Hết giờ! Đáp án: **${item.a}**`, components: [] }); } catch {}
          resolve();
        }
      });
    });
  }

  const reward = correct * 140 + (correct === rounds ? 100 : 25);
  recordStat(interaction.guildId, userId, gameKey, correct >= Math.ceil(rounds * 0.6), correct, reward);
  return interaction.channel.send({
    embeds: [gzwEmbed(client, {
      color: correct > 0 ? GZW_COLORS.gold : GZW_COLORS.warning,
      section: `GZW Minigames Hub • ${title}`,
      title: `🏆 Kết Quả: ${correct}/${rounds} Câu Đúng!`,
      description: `Thưởng Zeus Coin: **+${fmt(reward)} ${gzw.currency.emoji}**`
    })]
  });
}

async function runAdventurePlay(interaction, client) {
  const game = interaction.options.getString('tro-choi', true);
  if (game === 'treasure-hunt') return runTreasureHunt(interaction, client);
  if (game === 'dungeon-escape') return runDungeonEscape(interaction, client);
  if (game === 'pirate-duel') return runPirateDuel(interaction, client);
  if (game === 'volcano-climb') return runVolcanoClimb(interaction, client);
  if (game === 'compass-run') return runCompassRun(interaction, client);
  if (game === 'relic-match') return runRelicMatch(interaction, client);
  if (game === 'sea-monster') return runSeaMonster(interaction, client);
  if (game === 'reaction') return runReaction(interaction, client);

  if (game === 'anagram') {
    const items = [
      { q: '🔤 Sắp xếp lại chữ cổ: `S O M S K O`', desc: 'Gợi ý: Vũ trụ của server GZW', a: 'KOSMOS', c: ['KOSMOS', 'SMOKOS', 'MOSKOS', 'KOMSOS'] },
      { q: '🔤 Sắp xếp lại chữ cổ: `R A T E S U R E`', desc: 'Gợi ý: Kho báu trên đảo hoang', a: 'TREASURE', c: ['TREASURE', 'CREATURE', 'FEATURE', 'PLEASURE'] },
      { q: '🔤 Sắp xếp lại chữ cổ: `P A M C O S S`', desc: 'Gợi ý: Dụng cụ tìm hướng Bắc', a: 'COMPASS', c: ['COMPASS', 'CAMPUS', 'COMPOSE', 'COMPACT'] },
      { q: '🔤 Sắp xếp lại chữ cổ: `G A L A N O C V` → `V O L C A N O`?', desc: 'Chọn từ tiếng Anh nghĩa là Núi Lửa', a: 'VOLCANO', c: ['VOLCANO', 'FALCON', 'CANVAS', 'AVOCADO'] }
    ];
    return runQuickChoiceGame(interaction, client, 'anagram', '🔤 Giải Mã Cổ Tự', items, 2);
  }

  if (game === 'math-blitz') {
    const items = Array.from({ length: 3 }, () => {
      const a = 12 + Math.floor(Math.random() * 45);
      const b = 7 + Math.floor(Math.random() * 29);
      const op = Math.random() < 0.5 ? '+' : '×';
      const ans = op === '+' ? a + b : (a % 15 + 4) * (b % 12 + 3);
      const expr = op === '+' ? `${a} + ${b}` : `${a % 15 + 4} × ${b % 12 + 3}`;
      return {
        q: `🧮 Tính nhanh: **${expr} = ?**`,
        a: String(ans),
        c: [String(ans), String(ans + 2), String(ans - 3), String(ans + 7)]
      };
    });
    return runQuickChoiceGame(interaction, client, 'math-blitz', '🧮 Thử Thách Tính Nhanh', items, 3);
  }

  if (game === 'flags') {
    const items = [
      { q: '🌍 Quốc kỳ 🇻🇳 là của nước nào?', a: 'Việt Nam', c: ['Việt Nam', 'Trung Quốc', 'Ma-rốc', 'Thổ Nhĩ Kỳ'] },
      { q: '🌍 Quốc kỳ 🇯🇵 là của nước nào?', a: 'Nhật Bản', c: ['Nhật Bản', 'Hàn Quốc', 'Bangladesh', 'Palau'] },
      { q: '🌍 Quốc kỳ 🇰🇷 là của nước nào?', a: 'Hàn Quốc', c: ['Hàn Quốc', 'Triều Tiên', 'Nhật Bản', 'Mông Cổ'] },
      { q: '🌍 Quốc kỳ 🇧🇷 là của nước nào?', a: 'Brazil', c: ['Brazil', 'Argentina', 'Bồ Đào Nha', 'Mexico'] },
      { q: '🌍 Quốc kỳ 🇨🇭 là của nước nào?', a: 'Thụy Sĩ', c: ['Thụy Sĩ', 'Đan Mạch', 'Áo', 'Thụy Điển'] },
      { q: '🌍 Quốc kỳ 🇨🇦 là của nước nào?', a: 'Canada', c: ['Canada', 'Peru', 'Úc', 'New Zealand'] }
    ];
    return runQuickChoiceGame(interaction, client, 'flags', '🌍 Đấu Trường Quốc Kỳ', items, 3);
  }

  if (game === 'riddle') {
    const items = [
      { q: '🏮 Cái gì càng rửa càng bẩn?', a: 'Nước', c: ['Nước', 'Xà phòng', 'Khăn mặt', 'Gương'] },
      { q: '🏮 Con gì đập thì sống, không đập thì chết?', a: 'Con tim', c: ['Con tim', 'Con cá', 'Con muỗi', 'Con lắc'] },
      { q: '🏮 Tháng nào ngắn nhất trong năm?', a: 'Tháng 2', c: ['Tháng 2', 'Tháng 1', 'Tháng 4', 'Tháng 12'] },
      { q: '🏮 Cái gì có cổ nhưng không có miệng?', a: 'Cái chai / Áo', c: ['Cái chai / Áo', 'Cái bàn', 'Cái ghế', 'Cái đồng hồ'] },
      { q: '🏮 Cái gì luôn đi lên nhưng không bao giờ đi xuống?', a: 'Tuổi tác', c: ['Tuổi tác', 'Thang máy', 'Khinh khí cầu', 'Nhiệt độ'] }
    ];
    return runQuickChoiceGame(interaction, client, 'riddle', '🏮 Đố Vui Dân Gian GZW', items, 2);
  }
}

// =====================================================================
// STATS & LEADERBOARD
// =====================================================================
async function runStats(interaction, client) {
  const target = interaction.options.getUser('user') || interaction.user;
  const rows = db.prepare(`
    SELECT gameKey, played, won, bestScore, totalCoins
    FROM minigame_hub_stats
    WHERE guildId = ? AND userId = ?
    ORDER BY won DESC, played DESC
  `).all(interaction.guildId, target.id);

  const totalPlayed = rows.reduce((s, r) => s + r.played, 0);
  const totalWon = rows.reduce((s, r) => s + r.won, 0);
  const totalCoins = rows.reduce((s, r) => s + r.totalCoins, 0);

  const details = rows.length
    ? rows.slice(0, 12).map((r) => `• **\`${r.gameKey}\`**: \`${r.won}\` thắng / \`${r.played}\` ván • Kỷ lục: \`${fmt(r.bestScore)}\` • **+${fmt(r.totalCoins)}** ${gzw.currency.emoji}`).join('\n')
    : '*Chưa có dữ liệu! Hãy thử `/games mini 2048`, `/games mini bombparty`, hoặc `/games mini adventure-play`!*';

  return interaction.reply({
    embeds: [gzwEmbed(client, {
      color: GZW_COLORS.primary,
      section: `${interaction.guild.name} • GZW Minigames Hub`,
      title: `📊 Thống Kê Minigames — ${target.username}`,
      thumbnail: target.displayAvatarURL({ size: 256 }),
      fields: [
        { name: '🎮 Tổng ván đã chơi', value: `**${fmt(totalPlayed)}**`, inline: true },
        { name: '🏆 Tổng chiến thắng', value: `**${fmt(totalWon)}**`, inline: true },
        { name: '💰 Tổng Zeus Coin nhận', value: `**+${fmt(totalCoins)}** ${gzw.currency.emoji}`, inline: true },
        { name: '📋 Chi Tiết Từng Trò Chơi', value: details.slice(0, 1020), inline: false }
      ]
    })],
    allowedMentions: { parse: [] }
  });
}

async function handleMiniSubcommand(interaction, client) {
  const sub = interaction.options.getSubcommand();
  const extras = require('./gzwPartyExtras');
  if (sub === '2048') return run2048(interaction, client);
  if (sub === 'minesweeper') return runMinesweeper(interaction, client);
  if (sub === 'bingo') return runBingo(interaction, client);
  if (sub === 'bombparty') return runBombParty(interaction, client);
  if (sub === 'hangman') return runHangman(interaction, client);
  if (sub === 'guess') return runGuess(interaction, client);
  if (sub === 'album') return runAlbumGuess(interaction, client);
  if (sub === 'quiz') return runQuiz(interaction, client);
  if (sub === 'adventure-play') return runAdventurePlay(interaction, client);
  if (sub === 'crocodile') return extras.runCrocodile(interaction, client);
  if (sub === 'turbotac') return extras.runTurboTac(interaction, client);
  if (sub === 'chance-dice') return extras.runChanceDice(interaction, client);
  if (sub === 'guess-number') return extras.runGuessNumber(interaction, client);
  if (sub === 'question') return extras.runQuestionArena(interaction, client);
  if (sub === 'trivia-rank') return extras.runTriviaRank(interaction, client);
  if (sub === 'stats') return runStats(interaction, client);
}

module.exports = {
  ADVENTURE_GAMES,
  handleMiniSubcommand
};
