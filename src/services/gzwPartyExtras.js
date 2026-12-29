'use strict';

/**
 * GZW Party & Utilities Expansion:
 * - Crocodile Dentist, TurboTac, Chance Dice, Guess The Number (Solo & Auto-Channel), Question Arena (incl. Genshin Impact)
 * - Trivia Rank / Leaderboard / Reset
 * - Timezone Set & Auto-Conversion (<t:unix:t>)
 * - Emoji Reaction Stealer, Sticker Stealer & Personal Emoji Target
 * - Warnings Pro (list/edit/delete/clear/top) & Whois Pro
 * - AI Characters & Bot-Maker Architect
 * Bản quyền: HQMT • GZW Team
 */
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionFlagsBits,
  MessageFlags
} = require('discord.js');
const db = require('../database/db');
const eco = require('../database/economy');
const gzw = require('../config/core');
const geminiChat = require('./geminiChat');
const { gzwEmbed, GZW_COLORS } = require('./theme');

const fmt = (n) => Number(n || 0).toLocaleString('vi-VN');
const MAX_BET = 1_000_000_000;

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function recordMiniStat(guildId, userId, gameKey, won, score = 0, coins = 0) {
  db.prepare(`
    INSERT INTO minigame_hub_stats (guildId, userId, gameKey, played, won, bestScore, totalCoins, updatedAt)
    VALUES (?, ?, ?, 1, ?, ?, ?, ?)
    ON CONFLICT(guildId, userId, gameKey) DO UPDATE SET
      played = played + 1,
      won = won + excluded.won,
      bestScore = MAX(bestScore, excluded.bestScore),
      totalCoins = totalCoins + excluded.totalCoins,
      updatedAt = excluded.updatedAt
  `).run(guildId, userId, gameKey, won ? 1 : 0, Math.floor(score), Math.floor(coins), Date.now());
  if (coins > 0) eco.addCoins(guildId, userId, Math.floor(coins), `minigame_${gameKey}`, `Thưởng ${gameKey}`);
}

// =====================================================================
// 1. CROCODILE DENTIST (KHÁM RĂNG CÁ SẤU)
// =====================================================================
async function runCrocodile(interaction, client) {
  const userId = interaction.user.id;
  const badTooth = Math.floor(Math.random() * 12);
  const pressed = new Set();
  let pot = 80;
  let snapped = false;

  const renderRows = (disabled = false) => {
    const rows = [];
    for (let r = 0; r < 3; r++) {
      const row = new ActionRowBuilder();
      for (let c = 0; c < 4; c++) {
        const idx = r * 4 + c;
        const isPressed = pressed.has(idx);
        const isBad = idx === badTooth;
        let label = `Răng ${idx + 1}`;
        let style = ButtonStyle.Secondary;
        if (isPressed && isBad) { label = '🐊 ĐỚP!'; style = ButtonStyle.Danger; }
        else if (isPressed) { label = '✅ An toàn'; style = ButtonStyle.Success; }
        else if (disabled && isBad) { label = '🦷 Răng sâu'; style = ButtonStyle.Danger; }
        row.addComponents(new ButtonBuilder().setCustomId(`gcroc:${idx}`).setLabel(label).setStyle(style).setDisabled(disabled || isPressed));
      }
      rows.push(row);
    }
    rows.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('gcroc:cash').setLabel(`Rút Tay & Nhận ${fmt(pot)} Coin`).setEmoji('💰').setStyle(ButtonStyle.Primary).setDisabled(disabled || pressed.size === 0)
    ));
    return rows;
  };

  const buildEmbed = (ended = false, reward = 0) => gzwEmbed(client, {
    color: snapped ? GZW_COLORS.danger : (ended ? GZW_COLORS.gold : GZW_COLORS.success),
    section: 'GZW Games • Khám Răng Cá Sấu',
    title: `🐊 Khám Răng Cá Sấu — Đã bấm ${pressed.size}/11 răng an toàn`,
    description: ended
      ? (snapped
        ? `💥 **PHẬP!! CÁ SẤU ĐỚP TRÚNG RĂNG #${badTooth + 1}!** Bạn bị đớp tay và chỉ còn **+${fmt(reward)} ${gzw.currency.emoji}** an ủi!`
        : `🏆 **RÚT TAY KỊP LÚC!** Răng sâu nằm ở ô **#${badTooth + 1}**. Bạn nhận trọn **+${fmt(reward)} ${gzw.currency.emoji}**!`)
      : `Mỗi chiếc răng an toàn tăng thưởng cực mạnh! Quỹ thưởng hiện tại: **${fmt(pot)} ${gzw.currency.emoji}**.\nChọn 1 chiếc răng để bấm hoặc **Rút Tay** chốt lời!`,
    footerText: 'Bản quyền thuộc về HQMT • GZW Team'
  });

  await interaction.reply({ embeds: [buildEmbed(false)], components: renderRows(false) });
  const msg = await interaction.fetchReply();
  const col = msg.createMessageComponentCollector({ time: 90_000 });
  let done = false;

  col.on('collect', async (btn) => {
    if (btn.user.id !== userId) return btn.reply({ content: '❌ Đây là con cá sấu của người khác!', flags: MessageFlags.Ephemeral });
    const raw = btn.customId.split(':')[1];
    if (raw === 'cash') {
      done = true; col.stop();
      recordMiniStat(interaction.guildId, userId, 'crocodile', true, pot, pot);
      return btn.update({ embeds: [buildEmbed(true, pot)], components: renderRows(true) });
    }
    const idx = Number(raw);
    pressed.add(idx);
    if (idx === badTooth) {
      snapped = true; done = true; col.stop();
      recordMiniStat(interaction.guildId, userId, 'crocodile', false, 0, 20);
      return btn.update({ embeds: [buildEmbed(true, 20)], components: renderRows(true) });
    }
    pot = Math.floor(pot * 1.38);
    if (pressed.size >= 11) {
      done = true; col.stop();
      recordMiniStat(interaction.guildId, userId, 'crocodile', true, pot, pot);
      return btn.update({ embeds: [buildEmbed(true, pot)], components: renderRows(true) });
    }
    await btn.update({ embeds: [buildEmbed(false)], components: renderRows(false) });
  });
  col.on('end', async () => { if (!done) await msg.edit({ components: renderRows(true) }).catch(() => {}); });
}

// =====================================================================
// 2. TURBOTAC (INFINITE 3-PIECE TIC-TAC-TOE — NEVER TIES!)
// =====================================================================
const WIN_LINES = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];

async function runTurboTac(interaction, client) {
  const p1 = interaction.user;
  const opp = interaction.options.getUser('doi-thu');
  const vsBot = !opp || opp.bot || opp.id === p1.id;
  const p2 = vsBot ? { id: 'BOT', username: 'GZW AI' } : opp;

  const q1 = []; // FIFO queue max 3 indices for ❌
  const q2 = []; // FIFO queue max 3 indices for ⭕
  let turn = 1; // 1 = p1, 2 = p2
  let winner = 0;

  const getBoard = () => {
    const b = Array(9).fill(0);
    q1.forEach((idx) => { b[idx] = 1; });
    q2.forEach((idx) => { b[idx] = 2; });
    return b;
  };
  const checkWin = (b, who) => WIN_LINES.some((line) => line.every((i) => b[i] === who));

  const place = (who, idx) => {
    const q = who === 1 ? q1 : q2;
    if (q.length >= 3) q.shift();
    q.push(idx);
  };

  const botPick = () => {
    const b = getBoard();
    const empty = b.map((v, i) => (v === 0 ? i : -1)).filter((i) => i >= 0);
    // Win if possible
    for (const idx of empty) {
      const sim = [...q2]; if (sim.length >= 3) sim.shift(); sim.push(idx);
      if (WIN_LINES.some((l) => l.every((i) => sim.includes(i)))) return idx;
    }
    // Block p1
    for (const idx of empty) {
      const sim = [...q1]; if (sim.length >= 3) sim.shift(); sim.push(idx);
      if (WIN_LINES.some((l) => l.every((i) => sim.includes(i)))) return idx;
    }
    return empty.includes(4) ? 4 : empty[Math.floor(Math.random() * empty.length)];
  };

  const renderRows = (disabled = false) => {
    const b = getBoard();
    const fade1 = q1.length === 3 ? q1[0] : -1;
    const fade2 = q2.length === 3 ? q2[0] : -1;
    const rows = [];
    for (let r = 0; r < 3; r++) {
      const row = new ActionRowBuilder();
      for (let c = 0; c < 3; c++) {
        const idx = r * 3 + c;
        let label = '⬜';
        let style = ButtonStyle.Secondary;
        if (b[idx] === 1) { label = idx === fade1 ? '🔸' : '❌'; style = idx === fade1 ? ButtonStyle.Secondary : ButtonStyle.Danger; }
        else if (b[idx] === 2) { label = idx === fade2 ? '🔹' : '⭕'; style = idx === fade2 ? ButtonStyle.Secondary : ButtonStyle.Primary; }
        row.addComponents(new ButtonBuilder().setCustomId(`gtt:${idx}`).setLabel(label).setStyle(style).setDisabled(disabled || b[idx] !== 0));
      }
      rows.push(row);
    }
    return rows;
  };

  const buildEmbed = (note) => gzwEmbed(client, {
    color: winner ? GZW_COLORS.gold : GZW_COLORS.primary,
    section: 'GZW Games • TurboTac (Cờ XO Vô Cực)',
    title: `⚡ ❌ ${p1.username}  VS  ⭕ ${p2.username}`,
    description: `${note}\n\n*Luật TurboTac: Mỗi người chỉ giữ tối đa **3 quân** trên bàn — ô nhấp nháy (🔸/🔹) sẽ biến mất ở nước đi kế tiếp nên KHÔNG BAO GIỜ HÒA!*`,
    footerText: 'Bản quyền thuộc về HQMT • GZW Team'
  });

  await interaction.reply({ embeds: [buildEmbed(`Lượt của ❌ <@${p1.id}>!`)], components: renderRows(false) });
  const msg = await interaction.fetchReply();
  const col = msg.createMessageComponentCollector({ time: 180_000 });
  let done = false;

  col.on('collect', async (btn) => {
    const expected = turn === 1 ? p1.id : p2.id;
    if (btn.user.id !== expected) return btn.reply({ content: `⏳ Hiện đang là lượt của <@${expected}>!`, flags: MessageFlags.Ephemeral });
    const idx = Number(btn.customId.split(':')[1]);
    if (getBoard()[idx] !== 0) return;

    place(turn, idx);
    if (checkWin(getBoard(), turn)) {
      winner = turn; done = true; col.stop();
      const winUser = winner === 1 ? p1 : p2;
      if (winUser.id !== 'BOT') recordMiniStat(interaction.guildId, winUser.id, 'turbotac', true, 1, 250);
      return btn.update({
        embeds: [buildEmbed(`🏆 **${winUser.username} CHIẾN THẮNG TURBOTAC!** (+250 ${gzw.currency.emoji})`)],
        components: renderRows(true)
      });
    }

    if (vsBot) {
      const bi = botPick();
      if (bi !== undefined) place(2, bi);
      if (checkWin(getBoard(), 2)) {
        winner = 2; done = true; col.stop();
        recordMiniStat(interaction.guildId, p1.id, 'turbotac', false, 0, 30);
        return btn.update({
          embeds: [buildEmbed(`🤖 **GZW AI CHIẾN THẮNG!** (+30 ${gzw.currency.emoji} an ủi)`)],
          components: renderRows(true)
        });
      }
      return btn.update({ embeds: [buildEmbed(`🤖 GZW AI vừa đi! Tới lượt ❌ <@${p1.id}>`)], components: renderRows(false) });
    }

    turn = turn === 1 ? 2 : 1;
    const nextUser = turn === 1 ? p1 : p2;
    await btn.update({ embeds: [buildEmbed(`Tới lượt ${turn === 1 ? '❌' : '⭕'} <@${nextUser.id}>!`)], components: renderRows(false) });
  });
  col.on('end', async () => { if (!done) await msg.edit({ components: renderRows(true) }).catch(() => {}); });
}

// =====================================================================
// 3. CHANCE DICE (XÚC XẮC MAY RỦI — MAX BET 1 TỶ)
// =====================================================================
async function runChanceDice(interaction, client) {
  const gid = interaction.guildId;
  const uid = interaction.user.id;
  const bet = interaction.options.getInteger('cuoc') || 0;
  const choice = interaction.options.getString('cua') || 'duel';

  if (bet < 0 || bet > MAX_BET) return interaction.reply({ content: `❌ Mức cược tối đa là **${fmt(MAX_BET)}** ${gzw.currency.emoji}.`, flags: MessageFlags.Ephemeral });
  if (bet > 0) {
    const w = eco.getWallet(gid, uid);
    if (w.balance < bet) return interaction.reply({ content: `❌ Bạn không đủ **${fmt(bet)}** ${gzw.currency.emoji} (ví hiện có **${fmt(w.balance)}**).`, flags: MessageFlags.Ephemeral });
    eco.spendCoins(gid, uid, bet, 'chance_dice_bet', `Cược Chance Dice (${choice})`);
  }

  const DICE = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
  const pRoll = 1 + Math.floor(Math.random() * 6);
  const bRoll = 1 + Math.floor(Math.random() * 6);

  let won = false;
  let mult = 0;
  let desc = '';

  if (choice === 'duel') {
    if (pRoll > bRoll) { won = true; mult = 2; }
    else if (pRoll === bRoll) { mult = 1; }
    desc = `🎲 Bạn tung: **${DICE[pRoll]} (${pRoll})**  VS  🤖 Dealer: **${DICE[bRoll]} (${bRoll})**`;
  } else if (choice === 'high') {
    won = pRoll >= 4; mult = won ? 1.95 : 0;
    desc = `🎲 Kết quả xúc xắc: **${DICE[pRoll]} (${pRoll})** — Bạn chọn **Tài (4–6)**`;
  } else if (choice === 'low') {
    won = pRoll <= 3; mult = won ? 1.95 : 0;
    desc = `🎲 Kết quả xúc xắc: **${DICE[pRoll]} (${pRoll})** — Bạn chọn **Xỉu (1–3)**`;
  } else {
    const exact = Number(choice);
    won = pRoll === exact; mult = won ? 5 : 0;
    desc = `🎲 Kết quả xúc xắc: **${DICE[pRoll]} (${pRoll})** — Bạn đoán chính xác số **${exact}**`;
  }

  const payout = bet > 0 ? Math.floor(bet * mult) : (won ? 100 : 15);
  if (payout > 0) eco.addCoins(gid, uid, payout, 'chance_dice_win', `Thưởng Chance Dice (${choice})`);
  recordMiniStat(gid, uid, 'chance-dice', won, payout, 0);

  return interaction.reply({
    embeds: [gzwEmbed(client, {
      color: won ? GZW_COLORS.gold : (mult === 1 ? GZW_COLORS.warning : GZW_COLORS.danger),
      section: 'GZW Games • Chance Dice',
      title: won ? '🎉 THẮNG XÚC XẮC!' : (mult === 1 ? '🤝 HÒA — HOÀN VỐN!' : '💥 CHƯA MAY RỒI!'),
      description: `${desc}\n\n${bet > 0 ? `💰 Đặt cược: **${fmt(bet)}** → Nhận về: **${fmt(payout)} ${gzw.currency.emoji}**` : `🎁 Chơi vui nhận thưởng: **+${fmt(payout)} ${gzw.currency.emoji}**`}`,
      footerText: 'Bản quyền thuộc về HQMT • GZW Team'
    })]
  });
}

// =====================================================================
// 4. GUESS THE NUMBER (SOLO & AUTO-CHANNEL)
// =====================================================================
async function runGuessNumber(interaction, client) {
  const mode = interaction.options.getString('che-do') || 'solo';
  const maxNum = interaction.options.getInteger('toi-da') || 100;
  const gid = interaction.guildId;
  const uid = interaction.user.id;

  if (mode === 'setup' || mode === 'off') {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return interaction.reply({ content: '⛔ Cần quyền **Manage Server** để cài đặt kênh Đoán Số!', flags: MessageFlags.Ephemeral });
    }
    if (mode === 'off') {
      db.prepare('DELETE FROM guess_number_channels WHERE channelId = ?').run(interaction.channelId);
      return interaction.reply({ content: '🔴 Đã tắt Kênh Đoán Số tự động tại kênh này.' });
    }
    const secret = 1 + Math.floor(Math.random() * maxNum);
    db.prepare(`
      INSERT INTO guess_number_channels (channelId, guildId, minNum, maxNum, secretNumber, attempts, roundNo, updatedAt)
      VALUES (?, ?, 1, ?, ?, 0, 1, ?)
      ON CONFLICT(channelId) DO UPDATE SET maxNum = excluded.maxNum, secretNumber = excluded.secretNumber, attempts = 0, updatedAt = excluded.updatedAt
    `).run(interaction.channelId, gid, maxNum, secret, Date.now());
    return interaction.reply({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.success,
        section: 'GZW Games • Kênh Đoán Số Tự Động',
        title: `🔢 Kênh Đoán Số Đã Mở! (1 – ${fmt(maxNum)})`,
        description: `Gõ thẳng một con số từ **1** đến **${fmt(maxNum)}** vào kênh này!\nBot sẽ gợi ý **⬆️ Cao hơn** hoặc **⬇️ Thấp hơn**. Ai đoán đúng nhận **+250 ${gzw.currency.emoji}** và tự mở vòng mới!`,
        footerText: 'Bản quyền thuộc về HQMT • GZW Team'
      })]
    });
  }

  // Solo chat guess
  const secret = 1 + Math.floor(Math.random() * maxNum);
  let tries = 7;
  await interaction.reply({
    embeds: [gzwEmbed(client, {
      color: GZW_COLORS.primary,
      section: 'GZW Games • Đoán Số Bí Mật',
      title: `🔢 Đoán Số Bí Mật (1 – ${fmt(maxNum)})`,
      description: `Bạn có **${tries} lượt**! Gõ con số bạn đoán ngay trong kênh này (gõ \`stop\` để dừng).`,
      footerText: 'Bản quyền thuộc về HQMT • GZW Team'
    })]
  });

  const channel = interaction.channel;
  let won = false;
  while (tries > 0 && !won) {
    try {
      const col = await channel.awaitMessages({
        filter: (m) => m.author.id === uid && !m.author.bot,
        max: 1,
        time: 25_000,
        errors: ['time']
      });
      const txt = col.first().content.trim().toLowerCase();
      if (txt === 'stop') break;
      const n = Number(txt);
      if (!Number.isInteger(n) || n < 1 || n > maxNum) continue;
      tries--;
      if (n === secret) {
        won = true;
        break;
      }
      await channel.send(`${n < secret ? '⬆️ **Cao hơn nữa!**' : '⬇️ **Thấp hơn chút!**'} (Còn **${tries}** lượt)`);
    } catch {
      break;
    }
  }
  const reward = won ? 220 + tries * 40 : 25;
  recordMiniStat(gid, uid, 'guess-number', won, won ? tries + 1 : 0, reward);
  return channel.send({
    embeds: [gzwEmbed(client, {
      color: won ? GZW_COLORS.gold : GZW_COLORS.danger,
      section: 'GZW Games • Đoán Số Bí Mật',
      title: won ? `🎉 CHÍNH XÁC! SỐ BÍ MẬT LÀ ${secret}!` : `💥 HẾT LƯỢT! SỐ BÍ MẬT LÀ ${secret}`,
      description: `Thưởng: **+${fmt(reward)} ${gzw.currency.emoji}**`,
      footerText: 'Bản quyền thuộc về HQMT • GZW Team'
    })]
  });
}

async function handleGuessNumberMessage(message) {
  const row = db.prepare('SELECT * FROM guess_number_channels WHERE channelId = ?').get(message.channelId);
  if (!row) return false;
  const content = (message.content || '').trim();
  if (!/^\d+$/.test(content)) return false;
  const guess = Number(content);
  if (guess < row.minNum || guess > row.maxNum) return false;

  const nextAttempts = row.attempts + 1;
  if (guess === row.secretNumber) {
    const newSecret = row.minNum + Math.floor(Math.random() * (row.maxNum - row.minNum + 1));
    const nextRound = row.roundNo + 1;
    db.prepare('UPDATE guess_number_channels SET secretNumber = ?, attempts = 0, roundNo = ?, updatedAt = ? WHERE channelId = ?')
      .run(newSecret, nextRound, Date.now(), message.channelId);
    recordMiniStat(message.guildId, message.author.id, 'guess-number', true, 1, 250);
    await message.react('🎉').catch(() => {});
    await message.reply({
      content: `🎉 **CHÍNH XÁC!** <@${message.author.id}> đã đoán trúng số bí mật **\`${guess}\`** sau **${nextAttempts}** lượt đoán và nhận **+250 ${gzw.currency.emoji}**!\n🔢 **Vòng #${nextRound}** đã bắt đầu (từ **${row.minNum}** đến **${fmt(row.maxNum)}**)!`,
      allowedMentions: { users: [message.author.id] }
    }).catch(() => {});
    return true;
  }

  db.prepare('UPDATE guess_number_channels SET attempts = ?, updatedAt = ? WHERE channelId = ?')
    .run(nextAttempts, Date.now(), message.channelId);
  await message.react(guess < row.secretNumber ? '⬆️' : '⬇️').catch(() => {});
  return true;
}

// =====================================================================
// 5. QUESTION ARENA (GENSHIN IMPACT, ANIME, GAME, SCIENCE) & TRIVIA RANK
// =====================================================================
const QUESTION_CATEGORIES = {
  genshin: {
    label: '✨ Genshin Impact',
    items: [
      { q: 'Thần Phong (Anemo Archon) cai quản thành Mondstadt là ai?', a: 'Barbatos (Venti)', c: ['Barbatos (Venti)', 'Morax (Zhongli)', 'Baal (Raiden)', 'Buer (Nahida)'] },
      { q: 'Thành phố khế ước Liyue gắn liền với nguyên tố nào?', a: 'Nham (Geo)', c: ['Nham (Geo)', 'Phong (Anemo)', 'Lôi (Electro)', 'Thảo (Dendro)'] },
      { q: 'Tên người bạn đồng hành bay lơ lửng luôn đi cùng Nhà Lữ Hành?', a: 'Paimon', c: ['Paimon', 'Dainsleif', 'Katheryne', 'Alice'] },
      { q: 'Tổ chức 11 Quan Chấp Hành phục vụ Nữ Hoàng Băng Giá gọi là gì?', a: 'Fatui Harbingers', c: ['Fatui Harbingers', 'Abyss Order', 'Knights of Favonius', 'Hexenzirkel'] },
      { q: 'Vũ khí trấn phái của Raiden Shogun là gì?', a: 'Đoạn Thảo Trường Đao', c: ['Đoạn Thảo Trường Đao', 'Trượng Hộ Ma', 'Hòa Phác Diên', 'Bàn Nham Kết Lục'] },
      { q: 'Vùng đất công lý Fontaine do vị Thủy Thần nào trị vì?', a: 'Focalors / Furina', c: ['Focalors / Furina', 'Nahida', 'Mavuika', 'Tsaritsa'] },
      { q: 'Nhân vật nào được mệnh danh là "Đường Chủ Vãng Sinh Đường"?', a: 'Hu Tao', c: ['Hu Tao', 'Zhongli', 'Xiao', 'Ganyu'] },
      { q: 'Phản ứng nguyên tố giữa Thảo (Dendro) + Thủy (Hydro) tạo ra gì?', a: 'Sum Suê (Bloom)', c: ['Sum Suê (Bloom)', 'Bốc Hơi (Vaporize)', 'Quá Tải (Overloaded)', 'Tan Chảy (Melt)'] }
    ]
  },
  anime: {
    label: '🎌 Anime & Manga',
    items: [
      { q: 'Trái Ác Quỷ mà Monkey D. Luffy đã ăn là trái gì?', a: 'Gomu Gomu / Hito Hito: Nika', c: ['Gomu Gomu / Hito Hito: Nika', 'Mera Mera no Mi', 'Ope Ope no Mi', 'Gura Gura no Mi'] },
      { q: 'Nhân vật sở hữu Lục Nhãn & Vô Hạ Hạn trong Jujutsu Kaisen?', a: 'Gojo Satoru', c: ['Gojo Satoru', 'Ryomen Sukuna', 'Itadori Yuji', 'Megumi Fushiguro'] },
      { q: 'Hơi thở đầu tiên và mạnh nhất trong Thanh Gươm Diệt Quỷ?', a: 'Hơi Thở Của Mặt Trời', c: ['Hơi Thở Của Mặt Trời', 'Hơi Thở Của Nước', 'Hơi Thở Của Sấm Sét', 'Hơi Thở Của Lửa'] },
      { q: 'Tên quyển sổ định mệnh mà Light Yagami nhặt được?', a: 'Death Note', c: ['Death Note', 'Life Book', 'Soul Note', 'Shinigami Diary'] }
    ]
  },
  gaming: {
    label: '🎮 Thế Giới Game',
    items: [
      { q: 'Trong Minecraft, khối nào cần cúp Kim Cương mới đào được?', a: 'Hắc Diện Thạch (Obsidian)', c: ['Hắc Diện Thạch (Obsidian)', 'Đá Cuội (Cobblestone)', 'Sắt (Iron)', 'Than (Coal)'] },
      { q: 'Tựa game nào đạt giải Game of the Year (TGA) 2022?', a: 'Elden Ring', c: ['Elden Ring', 'God of War Ragnarök', 'Stray', 'Horizon Forbidden West'] },
      { q: 'Trong Liên Minh Huyền Thoại, mục tiêu lớn ở hang trên gọi là gì?', a: 'Baron Nashor', c: ['Baron Nashor', 'Rồng Ngàn Tuổi', 'Bùa Đỏ', 'Cua Kỳ Cục'] },
      { q: 'Hãng phát triển series Grand Theft Auto (GTA) là ai?', a: 'Rockstar Games', c: ['Rockstar Games', 'Ubisoft', 'EA Sports', 'Valve'] }
    ]
  },
  science: {
    label: '🔬 Khoa Học & Vũ Trụ',
    items: [
      { q: 'Khí nào chiếm tỷ lệ cao nhất (~78%) trong bầu khí quyển Trái Đất?', a: 'Nitơ (N₂)', c: ['Nitơ (N₂)', 'Oxy (O₂)', 'CO₂', 'Argon'] },
      { q: 'Đơn vị đo cường độ dòng điện trong hệ SI là gì?', a: 'Ampe (A)', c: ['Ampe (A)', 'Vôn (V)', 'Ôm (Ω)', 'Oát (W)'] },
      { q: 'Bào quan nào được ví là "nhà máy năng lượng" của tế bào?', a: 'Ti thể (Mitochondria)', c: ['Ti thể (Mitochondria)', 'Ribosome', 'Nhân tế bào', 'Không bào'] }
    ]
  }
};

async function runQuestionArena(interaction, client) {
  const cat = interaction.options.getString('chu-de') || 'genshin';
  if (cat === 'categories') {
    const desc = Object.entries(QUESTION_CATEGORIES)
      .map(([k, v]) => `• **${v.label}** (\`${k}\`) — \`${v.items.length}\` câu hỏi tuyển chọn`).join('\n');
    return interaction.reply({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.primary,
        section: 'GZW Question Arena • Chủ Đề',
        title: '📚 Danh Sách Chủ Đề Hỏi Đáp',
        description: `${desc}\n\n*Dùng \`/games mini question chu-de:genshin\` (hoặc chủ đề khác) để thi đấu nhận Zeus Coin!*`,
        footerText: 'Bản quyền thuộc về HQMT • GZW Team'
      })]
    });
  }

  const pool = cat === 'all'
    ? Object.values(QUESTION_CATEGORIES).flatMap((v) => v.items)
    : (QUESTION_CATEGORIES[cat]?.items || QUESTION_CATEGORIES.genshin.items);
  const label = QUESTION_CATEGORIES[cat]?.label || '🌐 Tổng Hợp';
  const item = pool[Math.floor(Math.random() * pool.length)];
  const opts = shuffle(item.c);
  const uid = interaction.user.id;

  const row = new ActionRowBuilder().addComponents(
    opts.map((opt, idx) => new ButtonBuilder().setCustomId(`gqa:${idx}`).setLabel(opt.slice(0, 75)).setStyle(ButtonStyle.Primary))
  );

  await interaction.reply({
    embeds: [gzwEmbed(client, {
      color: GZW_COLORS.primary,
      section: `GZW Question Arena • ${label}`,
      title: `❓ ${item.q}`,
      description: `⏱️ Trả lời trong **20 giây** để nhận **+200 ${gzw.currency.emoji}**!`,
      footerText: 'Bản quyền thuộc về HQMT • GZW Team'
    })],
    components: [row]
  });
  const msg = await interaction.fetchReply();
  const col = msg.createMessageComponentCollector({ time: 20_000, max: 1 });
  let done = false;
  col.on('collect', async (btn) => {
    if (btn.user.id !== uid) return btn.reply({ content: '❌ Không phải lượt của bạn!', flags: MessageFlags.Ephemeral });
    done = true;
    const chosen = opts[Number(btn.customId.split(':')[1])];
    const ok = chosen === item.a;
    const reward = ok ? 200 : 20;
    recordMiniStat(interaction.guildId, uid, 'trivia', ok, ok ? 10 : 0, reward);
    await btn.update({
      embeds: [gzwEmbed(client, {
        color: ok ? GZW_COLORS.success : GZW_COLORS.danger,
        section: `GZW Question Arena • ${label}`,
        title: ok ? '🎉 CHÍNH XÁC!' : `❌ SAI RỒI! Đáp án: ${item.a}`,
        description: `Bạn chọn: **${chosen}**\nThưởng: **+${fmt(reward)} ${gzw.currency.emoji}**`,
        footerText: 'Bản quyền thuộc về HQMT • GZW Team'
      })],
      components: []
    });
  });
  col.on('end', async () => { if (!done) await msg.edit({ components: [] }).catch(() => {}); });
}

async function runTriviaRank(interaction, client) {
  const act = interaction.options.getString('hanh-dong') || 'leaderboard';
  const gid = interaction.guildId;
  const target = interaction.options.getUser('user') || interaction.user;

  if (act === 'reset') {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return interaction.reply({ content: '⛔ Chỉ Quản trị viên (`Manage Server`) mới được Reset BXH Trivia!', flags: MessageFlags.Ephemeral });
    }
    db.prepare("DELETE FROM minigame_hub_stats WHERE guildId = ? AND gameKey IN ('trivia', 'quiz')").run(gid);
    return interaction.reply({ content: '🧹 Đã Reset sạch Bảng Xếp Hạng Trivia / Quiz của server!' });
  }

  if (act === 'rank') {
    const rows = db.prepare(`
      SELECT userId, SUM(won) AS wins, SUM(played) AS played, SUM(totalCoins) AS coins
      FROM minigame_hub_stats WHERE guildId = ? AND gameKey IN ('trivia', 'quiz')
      GROUP BY userId ORDER BY wins DESC, coins DESC
    `).all(gid);
    const pos = rows.findIndex((r) => r.userId === target.id);
    const me = pos >= 0 ? rows[pos] : { wins: 0, played: 0, coins: 0 };
    const rate = me.played ? Math.round((me.wins / me.played) * 100) : 0;
    return interaction.reply({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.primary,
        section: `${interaction.guild.name} • Trivia Rank`,
        title: `🧠 Hạng Trivia — ${target.username}`,
        thumbnail: target.displayAvatarURL({ size: 256 }),
        fields: [
          { name: '🏆 Xếp hạng', value: pos >= 0 ? `**#${pos + 1}** / ${rows.length}` : '*Chưa xếp hạng*', inline: true },
          { name: '✅ Tỷ lệ thắng', value: `**${rate}%** (\`${me.wins}/${me.played}\`)`, inline: true },
          { name: '💰 Tổng thưởng', value: `**+${fmt(me.coins)}** ${gzw.currency.emoji}`, inline: true }
        ],
        footerText: 'Bản quyền thuộc về HQMT • GZW Team'
      })]
    });
  }

  const top = db.prepare(`
    SELECT userId, SUM(won) AS wins, SUM(played) AS played, SUM(totalCoins) AS coins
    FROM minigame_hub_stats WHERE guildId = ? AND gameKey IN ('trivia', 'quiz')
    GROUP BY userId ORDER BY wins DESC, coins DESC LIMIT 10
  `).all(gid);
  const medals = ['🥇', '🥈', '🥉'];
  return interaction.reply({
    embeds: [gzwEmbed(client, {
      color: GZW_COLORS.gold,
      section: `${interaction.guild.name} • Trivia Leaderboard`,
      title: '🏆 Top 10 Học Bá Trivia & Quiz GZW',
      description: top.length
        ? top.map((r, i) => `${medals[i] || `**#${i + 1}**`} <@${r.userId}> — **${r.wins}** thắng / \`${r.played}\` trận • **+${fmt(r.coins)}** ${gzw.currency.emoji}`).join('\n')
        : '*Chưa có dữ liệu Trivia/Quiz! Thử `/games mini question` hoặc `/games mini quiz` ngay!*',
      footerText: 'Bản quyền thuộc về HQMT • GZW Team'
    })],
    allowedMentions: { parse: [] }
  });
}

// =====================================================================
// 6. TIMEZONE SET & AUTO-CONVERSION
// =====================================================================
function isValidTimezone(tz) {
  try {
    Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

async function handleTimezoneSubcommand(interaction, client) {
  const sub = interaction.options.getSubcommand();
  const uid = interaction.user.id;
  const gid = interaction.guildId;

  if (sub === 'set') {
    const tz = interaction.options.getString('mui-gio', true).trim();
    if (!isValidTimezone(tz)) {
      return interaction.reply({
        content: `❌ Múi giờ \`${tz}\` không hợp lệ! Ví dụ chuẩn IANA: \`Asia/Ho_Chi_Minh\`, \`Asia/Tokyo\`, \`America/New_York\`, \`Europe/London\`, \`Australia/Sydney\`.`,
        flags: MessageFlags.Ephemeral
      });
    }
    db.prepare(`
      INSERT INTO user_timezones (userId, tz, updatedAt) VALUES (?, ?, ?)
      ON CONFLICT(userId) DO UPDATE SET tz = excluded.tz, updatedAt = excluded.updatedAt
    `).run(uid, tz, Date.now());
    const localNow = new Date().toLocaleString('vi-VN', { timeZone: tz });
    return interaction.reply({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.success,
        section: 'GZW Timezone',
        title: '🕒 Đã Cài Đặt Múi Giờ Cá Nhân!',
        description: `• **Múi giờ:** \`${tz}\`\n• **Giờ hiện tại của bạn:** **${localNow}**\n\n*Tại các kênh bật tự động chuyển đổi giờ, khi bạn nhắn giờ (vd: \`20:30\` hoặc \`8pm\`), bot sẽ tự đổi sang giờ địa phương của mọi người!*`,
        footerText: 'Bản quyền thuộc về HQMT • GZW Team'
      })],
      flags: MessageFlags.Ephemeral
    });
  }

  if (sub === 'toggleconversion') {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels) && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return interaction.reply({ content: '⛔ Cần quyền **Manage Channels** hoặc **Manage Server** để bật/tắt tại kênh này.', flags: MessageFlags.Ephemeral });
    }
    const cur = db.prepare('SELECT enabled FROM timezone_channels WHERE channelId = ?').get(interaction.channelId);
    const next = cur?.enabled ? 0 : 1;
    db.prepare(`
      INSERT INTO timezone_channels (channelId, guildId, enabled, updatedAt) VALUES (?, ?, ?, ?)
      ON CONFLICT(channelId) DO UPDATE SET enabled = excluded.enabled, updatedAt = excluded.updatedAt
    `).run(interaction.channelId, gid, next, Date.now());
    return interaction.reply({
      content: next
        ? '🟢 Đã **BẬT** tự động chuyển đổi múi giờ tại kênh này! Khi thành viên đã cài `/member timezone set` nhắn giờ (vd: `21:00`, `9pm`), bot sẽ tự gắn mốc giờ toàn cầu.'
        : '🔴 Đã **TẮT** tự động chuyển đổi múi giờ tại kênh này.'
    });
  }

  // view
  const target = interaction.options.getUser('user') || interaction.user;
  const row = db.prepare('SELECT tz FROM user_timezones WHERE userId = ?').get(target.id);
  if (!row) {
    return interaction.reply({ content: `ℹ️ **${target.username}** chưa cài múi giờ. Dùng \`/member timezone set\` để cài đặt!`, flags: MessageFlags.Ephemeral });
  }
  const localNow = new Date().toLocaleString('vi-VN', { timeZone: row.tz });
  return interaction.reply({
    embeds: [gzwEmbed(client, {
      color: GZW_COLORS.primary,
      section: 'GZW Timezone',
      title: `🌍 Múi Giờ — ${target.username}`,
      description: `• **Múi giờ:** \`${row.tz}\`\n• **Giờ địa phương hiện tại:** **${localNow}**`,
      footerText: 'Bản quyền thuộc về HQMT • GZW Team'
    })]
  });
}

function getTimezoneOffsetMs(tz, date) {
  const utcStr = date.toLocaleString('en-US', { timeZone: 'UTC' });
  const tzStr = date.toLocaleString('en-US', { timeZone: tz });
  return new Date(tzStr).getTime() - new Date(utcStr).getTime();
}

async function handleTimezoneMessage(message) {
  const ch = db.prepare('SELECT enabled FROM timezone_channels WHERE channelId = ?').get(message.channelId);
  if (!ch?.enabled) return false;
  const userTz = db.prepare('SELECT tz FROM user_timezones WHERE userId = ?').get(message.author.id);
  if (!userTz?.tz) return false;

  const text = message.content || '';
  if (/<t:\d+/.test(text) || /https?:\/\//i.test(text)) return false;

  // Match e.g. "20:30", "8pm", "8:30 pm", "7h30"
  const m = /\b([01]?\d|2[0-3])(?:[:h]([0-5]\d))?\s*(am|pm)?\b/i.exec(text);
  if (!m) return false;
  let hour = Number(m[1]);
  const minute = m[2] !== undefined ? Number(m[2]) : 0;
  const ampm = m[3]?.toLowerCase();
  if (!m[2] && !ampm) return false; // Avoid matching plain numbers like "20"
  if (ampm === 'pm' && hour < 12) hour += 12;
  if (ampm === 'am' && hour === 12) hour = 0;

  try {
    const now = new Date();
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: userTz.tz, year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(now);
    const y = Number(parts.find((p) => p.type === 'year').value);
    const mo = Number(parts.find((p) => p.type === 'month').value);
    const d = Number(parts.find((p) => p.type === 'day').value);

    const guessUtc = new Date(Date.UTC(y, mo - 1, d, hour, minute, 0));
    const offset = getTimezoneOffsetMs(userTz.tz, guessUtc);
    const unixSec = Math.floor((guessUtc.getTime() - offset) / 1000);
    await message.reply({
      content: `🕒 **${m[0]}** (${userTz.tz}) → Giờ của bạn: <t:${unixSec}:t> (<t:${unixSec}:R>)`,
      allowedMentions: { repliedUser: false }
    }).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

// =====================================================================
// 7. EMOJI REACTIONS, STICKER STEALER & PERSONAL TARGET
// =====================================================================
function parseMessageRef(input, fallbackChannelId) {
  const linkMatch = /channels\/\d+\/(\d+)\/(\d+)/.exec(input);
  if (linkMatch) return { channelId: linkMatch[1], messageId: linkMatch[2] };
  const idMatch = /^\d{17,22}$/.exec(input.trim());
  if (idMatch) return { channelId: fallbackChannelId, messageId: idMatch[0] };
  return null;
}

function normalizeGzwEmojiName(raw) {
  const cleaned = String(raw || 'emoji').replace(/^gzw_/i, '').replace(/[^a-zA-Z0-9_]/g, '').slice(0, 26) || 'emoji';
  return `GZW_${cleaned}`;
}

async function handleEmojiProSubcommand(interaction, client) {
  const sub = interaction.options.getSubcommand();
  const guild = interaction.guild;
  const uid = interaction.user.id;
  const canManage = Boolean(
    interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
    || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)
    || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuildExpressions)
  );

  if (sub === 'target') {
    const act = interaction.options.getString('hanh-dong') || 'view';
    if (act === 'set') {
      db.prepare(`
        INSERT INTO emoji_targets (userId, guildId, guildName, updatedAt) VALUES (?, ?, ?, ?)
        ON CONFLICT(userId) DO UPDATE SET guildId = excluded.guildId, guildName = excluded.guildName, updatedAt = excluded.updatedAt
      `).run(uid, guild.id, guild.name, Date.now());
    }
    const saved = db.prepare('SELECT * FROM emoji_targets WHERE userId = ?').get(uid);
    const staticCount = guild.emojis.cache.filter((e) => !e.animated).size;
    const animCount = guild.emojis.cache.filter((e) => e.animated).size;
    const stickerCount = guild.stickers.cache.size;
    return interaction.reply({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.primary,
        section: 'GZW Emoji & Sticker Studio',
        title: '🎯 Server Đích & Dung Lượng Emoji / Sticker',
        fields: [
          { name: '📌 Server đích cá nhân', value: saved ? `**${saved.guildName}** (\`${saved.guildId}\`)` : '*Chưa đặt — chọn `Đặt server này`*', inline: false },
          { name: '😀 Emoji tĩnh', value: `\`${staticCount}\``, inline: true },
          { name: '✨ Emoji động', value: `\`${animCount}\``, inline: true },
          { name: '🏷️ Sticker', value: `\`${stickerCount}\``, inline: true }
        ],
        footerText: 'Bản quyền thuộc về HQMT • GZW Team'
      })],
      flags: MessageFlags.Ephemeral
    });
  }

  const refInput = interaction.options.getString('tin-nhan', true);
  const parsed = parseMessageRef(refInput, interaction.channelId);
  if (!parsed) {
    return interaction.reply({ content: '❌ Nhập **Message ID** (trong kênh hiện tại) hoặc **Link tin nhắn Discord** hợp lệ!', flags: MessageFlags.Ephemeral });
  }
  const targetCh = await guild.channels.fetch(parsed.channelId).catch(() => null);
  const targetMsg = targetCh?.isTextBased() ? await targetCh.messages.fetch(parsed.messageId).catch(() => null) : null;
  if (!targetMsg) {
    return interaction.reply({ content: '❌ Không tìm thấy tin nhắn đó trong server!', flags: MessageFlags.Ephemeral });
  }

  if (sub === 'reactions') {
    const customReacts = [...targetMsg.reactions.cache.values()].filter((r) => r.emoji?.id);
    if (!customReacts.length) {
      return interaction.reply({ content: 'ℹ️ Tin nhắn này không có Custom Emoji reaction nào!', flags: MessageFlags.Ephemeral });
    }
    const items = customReacts.slice(0, 5).map((r) => ({
      id: r.emoji.id,
      name: r.emoji.name || 'emoji',
      animated: Boolean(r.emoji.animated),
      url: `https://cdn.discordapp.com/emojis/${r.emoji.id}.${r.emoji.animated ? 'gif' : 'png'}?size=128`
    }));

    const rows = [];
    if (canManage) {
      rows.push(new ActionRowBuilder().addComponents(
        items.map((it, idx) =>
          new ButtonBuilder()
            .setCustomId(`gzw_steal_re:${idx}`)
            .setLabel(`+ ${normalizeGzwEmojiName(it.name).slice(0, 22)}`)
            .setStyle(ButtonStyle.Success)
        )
      ));
    }

    await interaction.reply({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.primary,
        section: 'GZW Emoji Studio • Lấy Emoji Từ Reaction',
        title: `✨ Tìm Thấy ${customReacts.length} Custom Emoji Reaction`,
        description: items.map((it) => `• ${it.animated ? `<a:${it.name}:${it.id}>` : `<:${it.name}:${it.id}>`} **\`${it.name}\`** → [Tải ảnh](${it.url})`).join('\n')
          + (canManage ? '\n\n*Bấm nút bên dưới để thêm thẳng vào server (tự gắn tiền tố `GZW_`)!*' : '\n\n*Chỉ vai trò có quyền Manage Server / Manage Emoji mới bấm thêm vào server.*'),
        footerText: 'Bản quyền thuộc về HQMT • GZW Team'
      })],
      components: rows
    });
    if (!rows.length) return;
    const msg = await interaction.fetchReply();
    const col = msg.createMessageComponentCollector({ time: 60_000 });
    col.on('collect', async (btn) => {
      if (btn.user.id !== uid) return btn.reply({ content: '❌ Không phải phiên của bạn!', flags: MessageFlags.Ephemeral });
      const it = items[Number(btn.customId.split(':')[1])];
      try {
        const created = await guild.emojis.create({ attachment: it.url, name: normalizeGzwEmojiName(it.name), reason: `Thêm từ reaction bởi ${btn.user.tag}` });
        return btn.reply({ content: `✅ Đã thêm thành công ${created} (\`${created.name}\`) vào server!`, flags: MessageFlags.Ephemeral });
      } catch (err) {
        return btn.reply({ content: `❌ Không thêm được emoji: ${err.message}`, flags: MessageFlags.Ephemeral });
      }
    });
    col.on('end', () => msg.edit({ components: [] }).catch(() => {}));
    return;
  }

  // sub === 'sticker'
  const sticker = targetMsg.stickers.first();
  if (!sticker) {
    return interaction.reply({ content: 'ℹ️ Tin nhắn này không chứa Sticker nào!', flags: MessageFlags.Ephemeral });
  }
  const customSuffix = interaction.options.getString('ten') || sticker.name;
  const finalName = normalizeGzwEmojiName(customSuffix);
  const rows = canManage
    ? [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('gzw_steal_st:add').setLabel(`Thêm Sticker (${finalName})`).setEmoji('🏷️').setStyle(ButtonStyle.Success)
    )]
    : [];

  await interaction.reply({
    embeds: [gzwEmbed(client, {
      color: GZW_COLORS.primary,
      section: 'GZW Sticker Studio • Lấy Sticker Từ Tin Nhắn',
      title: `🏷️ Sticker: ${sticker.name}`,
      description: `• **ID:** \`${sticker.id}\`\n• **Link tải:** [Mở ảnh Sticker](${sticker.url})\n• **Tên khi thêm vào server:** \`${finalName}\``,
      footerText: 'Bản quyền thuộc về HQMT • GZW Team'
    }).setThumbnail(sticker.url)],
    components: rows
  });
  if (!rows.length) return;
  const msg = await interaction.fetchReply();
  const col = msg.createMessageComponentCollector({ time: 60_000, max: 1 });
  col.on('collect', async (btn) => {
    if (btn.user.id !== uid) return btn.reply({ content: '❌ Không phải phiên của bạn!', flags: MessageFlags.Ephemeral });
    try {
      const created = await guild.stickers.create({ file: sticker.url, name: finalName, tags: 'gzw', description: `Added by ${btn.user.username}` });
      await btn.update({ components: [] }).catch(() => {});
      return btn.followUp({ content: `✅ Đã thêm Sticker **\`${created.name}\`** vào server thành công!`, flags: MessageFlags.Ephemeral });
    } catch (err) {
      return btn.reply({ content: `❌ Không thêm được Sticker (có thể server hết slot hoặc định dạng Lottie): ${err.message}`, flags: MessageFlags.Ephemeral });
    }
  });
  col.on('end', (_, r) => { if (r === 'time') msg.edit({ components: [] }).catch(() => {}); });
}

// =====================================================================
// 8. WARNINGS PRO (/mod warnings list | edit | delete | clear | top)
// =====================================================================
async function handleWarningsPro(interaction, client) {
  const sub = interaction.options.getSubcommand();
  const gid = interaction.guildId;

  if (sub === 'list') {
    const user = interaction.options.getUser('user', true);
    const rows = db.prepare(`
      SELECT id, modId, reason, createdAt FROM mod_cases
      WHERE guildId = ? AND userId = ? AND type = 'warn' AND revoked = 0
      ORDER BY id DESC LIMIT 20
    `).all(gid, user.id);
    return interaction.reply({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.warning,
        section: 'GZW Moderation • Danh Sách Cảnh Cáo',
        title: `⚠️ Cảnh Cáo Của ${user.username} (${rows.length})`,
        thumbnail: user.displayAvatarURL({ size: 256 }),
        description: rows.length
          ? rows.map((r) => `**#${r.id}** • <t:${Math.floor(r.createdAt / 1000)}:d> bởi <@${r.modId}>\n> ${r.reason || '—'}`).join('\n')
          : '✅ Thành viên này chưa có cảnh cáo nào còn hiệu lực!',
        footerText: 'Bản quyền thuộc về HQMT • GZW Team'
      })],
      allowedMentions: { parse: [] }
    });
  }

  if (sub === 'edit') {
    const id = interaction.options.getInteger('id', true);
    const reason = interaction.options.getString('ly-do', true);
    const info = db.prepare("UPDATE mod_cases SET reason = ? WHERE guildId = ? AND id = ? AND type = 'warn'").run(reason, gid, id);
    if (!info.changes) return interaction.reply({ content: `❌ Không tìm thấy cảnh cáo \`#${id}\`.`, flags: MessageFlags.Ephemeral });
    return interaction.reply({ content: `✏️ Đã cập nhật lý do cảnh cáo **#${id}** thành: **${reason}**` });
  }

  if (sub === 'delete') {
    const id = interaction.options.getInteger('id', true);
    const info = db.prepare("UPDATE mod_cases SET revoked = 1 WHERE guildId = ? AND id = ? AND type = 'warn' AND revoked = 0").run(gid, id);
    if (!info.changes) return interaction.reply({ content: `❌ Không tìm thấy cảnh cáo còn hiệu lực \`#${id}\`.`, flags: MessageFlags.Ephemeral });
    return interaction.reply({ content: `🗑️ Đã xoá / thu hồi cảnh cáo **#${id}** thành công!` });
  }

  if (sub === 'clear') {
    const user = interaction.options.getUser('user', true);
    const info = db.prepare("UPDATE mod_cases SET revoked = 1 WHERE guildId = ? AND userId = ? AND type = 'warn' AND revoked = 0").run(gid, user.id);
    return interaction.reply({ content: `🧹 Đã xoá sạch **${info.changes}** cảnh cáo của <@${user.id}>!`, allowedMentions: { parse: [] } });
  }

  // top
  const rows = db.prepare(`
    SELECT userId, COUNT(*) AS cnt FROM mod_cases
    WHERE guildId = ? AND type = 'warn' AND revoked = 0
    GROUP BY userId ORDER BY cnt DESC LIMIT 15
  `).all(gid);
  return interaction.reply({
    embeds: [gzwEmbed(client, {
      color: GZW_COLORS.danger,
      section: `${interaction.guild.name} • Warnings Top`,
      title: '⚠️ Bảng Xếp Hạng Cảnh Cáo Toàn Server',
      description: rows.length
        ? rows.map((r, i) => `**#${i + 1}** <@${r.userId}> — **${r.cnt}** cảnh cáo còn hiệu lực`).join('\n')
        : '✅ Server sạch bóng cảnh cáo!',
      footerText: 'Bản quyền thuộc về HQMT • GZW Team'
    })],
    allowedMentions: { parse: [] }
  });
}

// =====================================================================
// 9. WHOIS PRO (/member whois)
// =====================================================================
async function handleWhois(interaction, client) {
  const user = interaction.options.getUser('user') || interaction.user;
  const guild = interaction.guild;
  const fullUser = await client.users.fetch(user.id, { force: true }).catch(() => user);
  const member = await guild.members.fetch(user.id).catch(() => null);

  let joinPos = '—';
  if (member?.joinedTimestamp) {
    const sorted = [...guild.members.cache.values()]
      .filter((m) => m.joinedTimestamp)
      .sort((a, b) => a.joinedTimestamp - b.joinedTimestamp);
    const idx = sorted.findIndex((m) => m.id === member.id);
    if (idx >= 0) joinPos = `#${idx + 1} / ${guild.memberCount}`;
  }

  const roles = member
    ? member.roles.cache.filter((r) => r.id !== guild.id).sort((a, b) => b.position - a.position).map((r) => `${r}`).slice(0, 18)
    : [];
  const keyPerms = [];
  if (member) {
    if (member.id === guild.ownerId) keyPerms.push('👑 Chủ Server');
    if (member.permissions.has(PermissionFlagsBits.Administrator)) keyPerms.push('Administrator');
    if (member.permissions.has(PermissionFlagsBits.ManageGuild)) keyPerms.push('Manage Server');
    if (member.permissions.has(PermissionFlagsBits.BanMembers)) keyPerms.push('Ban Members');
    if (member.permissions.has(PermissionFlagsBits.KickMembers)) keyPerms.push('Kick Members');
    if (member.permissions.has(PermissionFlagsBits.ManageMessages)) keyPerms.push('Manage Messages');
    if (member.permissions.has(PermissionFlagsBits.ModerateMembers)) keyPerms.push('Timeout Members');
  }
  const warnCount = db.prepare("SELECT COUNT(*) AS c FROM mod_cases WHERE guildId = ? AND userId = ? AND type = 'warn' AND revoked = 0")
    .get(guild.id, user.id)?.c || 0;
  const tzRow = db.prepare('SELECT tz FROM user_timezones WHERE userId = ?').get(user.id);

  const embed = gzwEmbed(client, {
    color: member?.displayColor || GZW_COLORS.primary,
    section: `${guild.name} • GZW Whois Intelligence`,
    title: `🪪 Whois — ${fullUser.username}${fullUser.bot ? ' [BOT]' : ''}`,
    thumbnail: fullUser.displayAvatarURL({ size: 256 }),
    fields: [
      { name: '🆔 User ID', value: `\`${fullUser.id}\``, inline: true },
      { name: '📅 Tạo tài khoản', value: `<t:${Math.floor(fullUser.createdTimestamp / 1000)}:F>\n(<t:${Math.floor(fullUser.createdTimestamp / 1000)}:R>)`, inline: true },
      { name: '🚪 Tham gia Server', value: member?.joinedTimestamp ? `<t:${Math.floor(member.joinedTimestamp / 1000)}:F>\n(Vị trí **${joinPos}**)` : '*Không ở trong server*', inline: true },
      { name: '⚠️ Cảnh cáo', value: `\`${warnCount}\` cảnh cáo`, inline: true },
      { name: '💎 Nitro Boost', value: member?.premiumSince ? `Từ <t:${Math.floor(member.premiumSinceTimestamp / 1000)}:R>` : 'Chưa boost', inline: true },
      { name: '🕒 Múi giờ', value: tzRow ? `\`${tzRow.tz}\`` : '*Chưa cài*', inline: true },
      { name: `🎭 Vai trò (${roles.length})`, value: roles.length ? roles.join(' ') : '*Không có vai trò riêng*', inline: false },
      { name: '🛡️ Quyền hạn nổi bật', value: keyPerms.length ? keyPerms.map((p) => `\`${p}\``).join(' · ') : '`Thành viên tiêu chuẩn`', inline: false }
    ],
    footerText: 'Bản quyền thuộc về HQMT • GZW Team'
  });
  if (fullUser.bannerURL({ size: 512 })) embed.setImage(fullUser.bannerURL({ size: 512 }));
  return interaction.reply({ embeds: [embed], allowedMentions: { parse: [] } });
}

// =====================================================================
// 10. AI CHARACTERS & BOT-MAKER STUDIO (/setup ai characters | bot-maker)
// =====================================================================
const AI_CHARACTERS = {
  default: {
    name: '✨ GZW Assistant (Chuẩn)',
    desc: 'Trợ lý thông minh, thân thiện, đa năng của cộng đồng GZW.',
    persona: ''
  },
  kosmos: {
    name: '🌌 Nữ Thần Kosmos (Huyền Bí)',
    desc: 'Phong cách tinh tế, đầy chất thơ vũ trụ và ấm áp.',
    persona: 'Bạn là Nữ Thần Kosmos của vũ trụ GZW (HQMT • GZW Team). Trả lời nhẹ nhàng, truyền cảm hứng, pha chút huyền bí vũ trụ nhưng vẫn rõ ràng và hữu ích bằng tiếng Việt.'
  },
  dev: {
    name: '💻 GZW Senior Dev (Chuyên Gia Code)',
    desc: 'Sắc bén, chính xác, chuyên hỗ trợ lập trình, Discord.js, VPS & công nghệ.',
    persona: 'Bạn là GZW Senior Developer (HQMT • GZW Team). Trả lời ngắn gọn, đúng trọng tâm kỹ thuật, đưa ví dụ code sạch và giải pháp tối ưu.'
  },
  host: {
    name: '🎤 MC Giải Trí GZW (Hài Hước)',
    desc: 'Năng lượng cao, bắt trend GenZ, khuấy động không khí phòng chat.',
    persona: 'Bạn là MC Giải Trí siêu lầy lội và hài hước của cộng đồng GZW (HQMT • GZW Team). Dùng ngôn ngữ trẻ trung, dí dỏm, thân thiện và luôn làm mọi người vui vẻ.'
  },
  gamer: {
    name: '🎮 Cố Vấn Game Thủ Pro',
    desc: 'Am hiểu sâu Genshin, Valorant, LMHT, Minecraft & mọi tựa game hot.',
    persona: 'Bạn là Cố Vấn Game Thủ chuyên nghiệp của GZW (HQMT • GZW Team), am hiểu chiến thuật, meta, build nhân vật các tựa game nổi tiếng.'
  },
  secretary: {
    name: '📋 Thư Ký Điều Hành GZW (Chuyên Nghiệp)',
    desc: 'Lịch sự, chuẩn mực, soạn thông báo, luật lệ và kế hoạch sự kiện cực mượt.',
    persona: 'Bạn là Thư Ký Điều Hành chuyên nghiệp của GZW (HQMT • GZW Team). Trả lời chuẩn mực, mạch lạc, có cấu trúc rõ ràng phù hợp viết thông báo và quản trị cộng đồng.'
  }
};

async function handleAiCharacters(interaction, client) {
  const chosen = interaction.options.getString('nhan-vat');
  const gid = interaction.guildId;
  if (chosen && AI_CHARACTERS[chosen]) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return interaction.reply({ content: '⛔ Cần quyền **Manage Server** để đổi Nhân Vật AI cho server!', flags: MessageFlags.Ephemeral });
    }
    const ch = AI_CHARACTERS[chosen];
    geminiChat.saveSettings(gid, { persona: ch.persona });
    return interaction.reply({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.success,
        section: 'GZW AI Characters',
        title: `🎭 Đã Chuyển Nhân Vật AI → ${ch.name}`,
        description: `${ch.desc}\n\n*Nhân vật mới sẽ áp dụng ngay từ tin nhắn tiếp theo!*`,
        footerText: 'Bản quyền thuộc về HQMT • GZW Team'
      })],
      flags: MessageFlags.Ephemeral
    });
  }

  const list = Object.entries(AI_CHARACTERS)
    .map(([id, c]) => `• **${c.name}** (\`${id}\`)\n  > ${c.desc}`).join('\n');
  return interaction.reply({
    embeds: [gzwEmbed(client, {
      color: GZW_COLORS.primary,
      section: `${interaction.guild.name} • GZW AI Characters`,
      title: '🎭 Danh Sách Nhân Vật AI Cho Server',
      description: `${list}\n\n*Quản trị viên chọn tùy chọn \`nhan-vat\` trong lệnh \`/setup ai characters\` để kích hoạt ngay!*`,
      footerText: 'Bản quyền thuộc về HQMT • GZW Team'
    })]
  });
}

async function handleBotMaker(interaction, client) {
  const idea = interaction.options.getString('y-tuong', true).trim();
  const kind = interaction.options.getString('loai') || 'embed';
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const templates = {
    embed: [
      `### 🎨 Bản Thiết Kế Embed Tự Động Cho: "${idea}"`,
      '```json',
      JSON.stringify({
        title: `✦ ${idea.slice(0, 60)} ✦`,
        description: `Thông báo chính thức từ **${interaction.guild.name}**!\n> Hãy bấm các nút bên dưới hoặc xem hướng dẫn chi tiết.`,
        color: '#8b5cf6',
        footer: 'Bản quyền thuộc về HQMT • GZW Team'
      }, null, 2),
      '```',
      '👉 **Áp dụng ngay trong GZW Bot:** dùng `/setup embed create` để lưu & `/setup embed send` để gửi!'
    ].join('\n'),
    autoresponder: [
      `### ⚡ Kịch Bản Auto-Responder Cho: "${idea}"`,
      `• **Từ khóa kích hoạt:** \`${idea.toLowerCase().split(/\s+/).slice(0, 3).join(' ')}\``,
      `• **Phản hồi đề xuất:** \`Chào {user}! Chào mừng bạn tới {server} — {membercount} thành viên đang chờ bạn!\``,
      '👉 **Áp dụng ngay:** dùng `/setup autoresponder add`!'
    ].join('\n'),
    command: [
      `### 🤖 Kiến Trúc Tính Năng Bot AI Cho: "${idea}"`,
      `1. **Mục tiêu:** ${idea}`,
      '2. **Luồng tương tác:** Slash Command → kiểm tra quyền & cooldown → truy vấn SQLite → trả Embed kèm Buttons tương tác.',
      '3. **Gợi ý tích hợp trong GZW:** Dùng `/setup tag add`, `/setup button create` hoặc `/reactionrole create` để triển khai tức thì không cần code!'
    ].join('\n')
  };

  return interaction.editReply({
    embeds: [gzwEmbed(client, {
      color: GZW_COLORS.primary,
      section: 'GZW AI Bot-Maker Studio',
      title: '🛠️ Trợ Lý Thiết Kế Tự Động Hóa Server',
      description: templates[kind] || templates.embed,
      footerText: 'Bản quyền thuộc về HQMT • GZW Team'
    })]
  });
}

module.exports = {
  runCrocodile,
  runTurboTac,
  runChanceDice,
  runGuessNumber,
  handleGuessNumberMessage,
  runQuestionArena,
  runTriviaRank,
  handleTimezoneSubcommand,
  handleTimezoneMessage,
  handleEmojiProSubcommand,
  handleWarningsPro,
  handleWhois,
  handleAiCharacters,
  handleBotMaker
};
