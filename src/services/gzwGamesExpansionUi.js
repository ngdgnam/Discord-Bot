'use strict';

/**
 * Giao diện tương tác GZW Games Expansion & Horse Race Pro
 * Bản quyền thuộc về HQMT • GZW Team
 */

const {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ComponentType,
  MessageFlags
} = require('discord.js');
const eco = require('../database/economy');
const gzw = require('../config/core');
const { GZW_COLORS, gzwEmbed } = require('./theme');
const exp = require('./gzwGamesExpansion');
const casinoVisuals = require('./gzwCasinoVisuals');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ==================== 1. GZW HORSE RACE PRO (/arcade horse) ====================

async function runHorseRacePro(interaction, client) {
  const guildId = interaction.guildId;
  const hostId = interaction.user.id;
  const hostPick = interaction.options.getInteger('ngua', true);
  const bet = interaction.options.getInteger('cuoc') ?? 0;

  if (bet > 0) {
    const wallet = eco.getWallet(guildId, hostId);
    if (wallet.balance < bet) {
      return interaction.reply({
        content: `❌ Bạn chỉ còn **\`${wallet.balance.toLocaleString('vi-VN')}\`** ${gzw.currency.emoji}, không đủ để cược **\`${bet.toLocaleString('vi-VN')}\`**!`,
        flags: MessageFlags.Ephemeral
      });
    }
    eco.spendCoins(guildId, hostId, bet, 'horse_bet', `Cược Đua Ngựa #${hostPick}`, `hr:bet:${Date.now()}:${hostId}`);
  }

  // Bản đồ người cược trong cuộc đua: userId -> { horseId, bet }
  const bets = new Map([[hostId, { horseId: hostPick, bet }]]);
  const buildHorseButtons = () => [
    new ActionRowBuilder().addComponents(
      exp.RACE_HORSES.slice(0, 3).map((h) => new ButtonBuilder()
        .setCustomId(`gzwhr:${h.id}`)
        .setLabel(`Ngựa ${h.id} • ${h.name}`)
        .setEmoji('🐎')
        .setStyle(h.id === hostPick ? ButtonStyle.Success : ButtonStyle.Primary))
    ),
    new ActionRowBuilder().addComponents(
      exp.RACE_HORSES.slice(3, 6).map((h) => new ButtonBuilder()
        .setCustomId(`gzwhr:${h.id}`)
        .setLabel(`Ngựa ${h.id} • ${h.name}`)
        .setEmoji('🐎')
        .setStyle(h.id === hostPick ? ButtonStyle.Success : ButtonStyle.Primary))
    )
  ];

  const oddsLine = exp.RACE_HORSES.map((h) => `🐎 ${h.id}: **x${h.odds.toFixed(2)}**`).join(' · ');
  const initPos = exp.RACE_HORSES.map(() => 0);

  const buildRaceFrame = (tickNum, positions, statusText, extraDesc, color = GZW_COLORS.primary) => {
    const png = casinoVisuals.renderHorseRaceTrackPng({
      tick: tickNum,
      horses: exp.RACE_HORSES,
      positions,
      maxPos: exp.TRACK_LENGTH,
      statusText
    });
    const files = [];
    const embed = gzwEmbed(client, {
      color,
      section: `GZW Trường Đua Hoàng Kim • ${statusText}`,
      title: `🐎 TRƯỜNG ĐUA HOÀNG KIM • ${exp.RACE_HORSES.length} NGỰA`,
      description: extraDesc,
      footer: 'Hệ số chốt khi xác nhận vé • Bản quyền thuộc về HQMT • GZW Team'
    });
    if (png) {
      files.push(new AttachmentBuilder(png, { name: `gzw-horse-${tickNum}.png` }));
      embed.setImage(`attachment://gzw-horse-${tickNum}.png`);
    }
    return { embeds: [embed], files };
  };

  const buildLobbyPayload = () => {
    const totalPool = [...bets.values()].reduce((s, b) => s + b.bet, 0);
    const desc = [
      `🎯 **Mức cược:** ${bet > 0 ? `**\`${bet.toLocaleString('vi-VN')}\`** ${gzw.currency.emoji}/vé` : '`Chơi vui miễn phí (Thắng +80 Coin)`'} · **Tổng cược:** \`${totalPool.toLocaleString('vi-VN')}\` ${gzw.currency.emoji} (\`${bets.size}\` vé)`,
      `👥 **Người tham gia:** ${[...bets.entries()].map(([u, b]) => `<@${u}> (#${b.horseId})`).join(', ')}`,
      '',
      `**Hệ số trả gồm vốn hiện tại:**`,
      oddsLine,
      '',
      '⏳ *Thành viên khác bấm nút chọn ngựa bên dưới trong **10 giây** để cùng vào kèo!*'
    ].join('\n');
    return { ...buildRaceFrame(0, initPos, 'Mở cược 10 giây', desc, GZW_COLORS.primary), components: buildHorseButtons() };
  };

  await interaction.reply(buildLobbyPayload());
  const msg = await interaction.fetchReply();

  const collector = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 10000 });
  collector.on('collect', async (btn) => {
    const pickedId = Number(btn.customId.split(':')[1]);
    if (bets.has(btn.user.id)) {
      return btn.reply({ content: `ℹ️ Bạn đã chọn Ngựa **#${bets.get(btn.user.id).horseId}** rồi!`, flags: MessageFlags.Ephemeral }).catch(() => {});
    }
    if (bet > 0) {
      const w = eco.getWallet(guildId, btn.user.id);
      if (w.balance < bet) {
        return btn.reply({ content: `❌ Bạn cần **\`${bet.toLocaleString('vi-VN')}\`** ${gzw.currency.emoji} để vào kèo phòng này!`, flags: MessageFlags.Ephemeral }).catch(() => {});
      }
      eco.spendCoins(guildId, btn.user.id, bet, 'horse_bet', `Cược Đua Ngựa #${pickedId}`, `hr:bet:${Date.now()}:${btn.user.id}`);
    }
    bets.set(btn.user.id, { horseId: pickedId, bet });
    await btn.update(buildLobbyPayload()).catch(() => {});
  });

  await new Promise((resolve) => collector.on('end', resolve));

  // Chạy mô phỏng đường đua trực tiếp bằng ảnh PNG!
  let positions = exp.RACE_HORSES.map(() => 0);
  let winnerIdx = -1;
  let tick = 0;

  while (winnerIdx === -1 && tick < 10) {
    tick++;
    positions = exp.stepHorses(positions);
    const maxPos = Math.max(...positions);
    if (maxPos >= exp.TRACK_LENGTH) {
      const leaders = positions.map((p, i) => (p === maxPos ? i : -1)).filter((i) => i >= 0);
      winnerIdx = leaders[Math.floor(Math.random() * leaders.length)];
    }

    const frame = buildRaceFrame(
      tick,
      positions,
      'Đua trực tiếp',
      [
        `🔥 **Các chiến mã đang bứt tốc trên Trường Đua Hoàng Kim!**`,
        oddsLine
      ].join('\n'),
      GZW_COLORS.info
    );
    await msg.edit({ ...frame, components: [] }).catch(() => {});

    if (winnerIdx === -1) await sleep(1200);
  }

  if (winnerIdx === -1) {
    const maxPos = Math.max(...positions);
    winnerIdx = positions.indexOf(maxPos);
  }

  const winnerHorse = exp.RACE_HORSES[winnerIdx];
  const resultLines = [];

  for (const [uid, info] of bets.entries()) {
    const won = info.horseId === winnerHorse.id;
    const payout = won ? (info.bet > 0 ? Math.round(info.bet * winnerHorse.odds) : 80) : 0;
    if (payout > 0) {
      eco.addCoins(guildId, uid, payout, 'horse_win', `Thắng Đua Ngựa #${winnerHorse.id}`, `hr:win:${Date.now()}:${uid}`);
    }
    exp.recordHorseRace(guildId, uid, { won, bet: info.bet, payout });
    eco.progressQuests(guildId, uid, 'play', 1);
    resultLines.push(won
      ? `🏆 <@${uid}> (Ngựa #${info.horseId}) — **+${payout.toLocaleString('vi-VN')}** ${gzw.currency.emoji}!`
      : `💨 <@${uid}> (Ngựa #${info.horseId}) — ${info.bet > 0 ? `-${info.bet.toLocaleString('vi-VN')} ${gzw.currency.emoji}` : 'chưa về nhất'}`);
  }

  const finalFrame = buildRaceFrame(
    tick,
    positions,
    `Ngựa #${winnerHorse.id} ${winnerHorse.name} về nhất!`,
    [
      `🏆 **QUÁN QUÂN:** **#${winnerHorse.id} ${winnerHorse.name.toUpperCase()}** (\`x${winnerHorse.odds.toFixed(2)}\`)`,
      '',
      '**📊 Kết Quả Trả Thưởng:**',
      ...resultLines
    ].join('\n'),
    GZW_COLORS.success
  );
  await msg.edit({ ...finalFrame, components: [] }).catch(() => {});
}

// ==================== 2. CONNECT 4 (/games connect4) ====================

async function runConnect4(interaction, client) {
  const p1 = interaction.user;
  const opp = interaction.options.getUser('doi-thu');
  const vsBot = !opp || opp.bot || opp.id === p1.id;
  const p2 = vsBot ? client.user : opp;
  const guildId = interaction.guildId;

  const board = exp.createC4Board();
  let turn = 1; // 1 = p1 (🔴), 2 = p2 (🟡)
  let finished = false;

  const buildRows = (disabled = false) => {
    const mk = (c) => new ButtonBuilder()
      .setCustomId(`c4:${c}`)
      .setLabel(String(c + 1))
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled || board[0][c] !== 0);
    return [
      new ActionRowBuilder().addComponents([0, 1, 2, 3].map(mk)),
      new ActionRowBuilder().addComponents([4, 5, 6].map(mk))
    ];
  };

  const buildEmbed = (statusText, color = GZW_COLORS.primary) => gzwEmbed(client, {
    color,
    section: 'GZW Games • Connect 4 (Cờ Thả 4)',
    title: `🔴 ${p1.username}  vs  🟡 ${vsBot ? 'GZW AI' : p2.username}`,
    description: `${exp.renderC4Board(board)}\n\n> ${statusText}`,
    footer: 'Bản quyền thuộc về HQMT • GZW Team • Thắng nhận +70 GZW Coin'
  });

  await interaction.reply({
    embeds: [buildEmbed(`Tới lượt 🔴 <@${p1.id}> — chọn cột \`1–7\` để thả đĩa!`)],
    components: buildRows(false)
  });
  const msg = await interaction.fetchReply();

  const collector = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 180_000 });

  collector.on('collect', async (btn) => {
    if (finished) return;
    const expectedId = turn === 1 ? p1.id : p2.id;
    if (btn.user.id !== expectedId) {
      return btn.reply({ content: `⏳ Hiện đang là lượt của <@${expectedId}>!`, flags: MessageFlags.Ephemeral }).catch(() => {});
    }

    const col = Number(btn.customId.split(':')[1]);
    if (exp.dropC4Disc(board, col, turn) === -1) {
      return btn.reply({ content: '⚠️ Cột này đã đầy!', flags: MessageFlags.Ephemeral }).catch(() => {});
    }

    let winner = exp.checkC4Winner(board);
    if (!winner && vsBot) {
      const botCol = exp.chooseC4BotCol(board);
      if (botCol >= 0) exp.dropC4Disc(board, botCol, 2);
      winner = exp.checkC4Winner(board);
    } else if (!winner) {
      turn = turn === 1 ? 2 : 1;
    }

    if (winner !== 0) {
      finished = true;
      collector.stop('done');
      if (winner === -1) {
        exp.recordGameResult(guildId, p1.id, 'connect4', false, 0);
        if (!vsBot) exp.recordGameResult(guildId, p2.id, 'connect4', false, 0);
        return btn.update({ embeds: [buildEmbed('🤝 **HOÀ NHAU!** Bàn cờ đã kín chỗ.', GZW_COLORS.warning)], components: buildRows(true) }).catch(() => {});
      }
      const winUser = winner === 1 ? p1 : p2;
      if (winner === 1 || !vsBot) {
        exp.recordGameResult(guildId, winUser.id, 'connect4', true, 70);
      }
      if (winner === 2 && vsBot) exp.recordGameResult(guildId, p1.id, 'connect4', false, 0);
      if (!vsBot) exp.recordGameResult(guildId, winner === 1 ? p2.id : p1.id, 'connect4', false, 0);
      const rewardNote = (winner === 2 && vsBot) ? '' : ` (+70 ${gzw.currency.emoji})`;
      return btn.update({
        embeds: [buildEmbed(`🏆 ${winner === 1 ? '🔴' : '🟡'} **${winUser.username}** đã nối đủ 4 ô và chiến thắng${rewardNote}!`, GZW_COLORS.success)],
        components: buildRows(true)
      }).catch(() => {});
    }

    const nextUser = turn === 1 ? p1 : p2;
    return btn.update({
      embeds: [buildEmbed(`Tới lượt ${turn === 1 ? '🔴' : '🟡'} <@${nextUser.id}>!`)],
      components: buildRows(false)
    }).catch(() => {});
  });

  collector.on('end', (_c, reason) => {
    if (!finished && reason === 'time') {
      msg.edit({ embeds: [buildEmbed('⌛ Hết thời gian chờ ván Connect 4.', GZW_COLORS.warning)], components: buildRows(true) }).catch(() => {});
    }
  });
}

// ==================== 3. TIC-TAC-TOE (/games tictactoe) ====================

async function runTicTacToe(interaction, client) {
  const p1 = interaction.user;
  const opp = interaction.options.getUser('doi-thu');
  const vsBot = !opp || opp.bot || opp.id === p1.id;
  const p2 = vsBot ? client.user : opp;
  const guildId = interaction.guildId;

  const board = Array(9).fill(0);
  let turn = 1;
  let finished = false;

  const buildRows = (disabled = false) => [0, 1, 2].map((r) => new ActionRowBuilder().addComponents(
    [0, 1, 2].map((c) => {
      const idx = r * 3 + c;
      const v = board[idx];
      return new ButtonBuilder()
        .setCustomId(`ttt:${idx}`)
        .setLabel(v === 1 ? 'X' : v === 2 ? 'O' : '·')
        .setStyle(v === 1 ? ButtonStyle.Danger : v === 2 ? ButtonStyle.Primary : ButtonStyle.Secondary)
        .setDisabled(disabled || v !== 0);
    })
  ));

  const buildEmbed = (statusText, color = GZW_COLORS.primary) => gzwEmbed(client, {
    color,
    section: 'GZW Games • Tic-Tac-Toe 3×3',
    title: `❌ ${p1.username}  vs  ⭕ ${vsBot ? 'GZW AI' : p2.username}`,
    description: `> ${statusText}`,
    footer: 'Bản quyền thuộc về HQMT • GZW Team • Thắng nhận +50 GZW Coin'
  });

  await interaction.reply({
    embeds: [buildEmbed(`Tới lượt ❌ <@${p1.id}> — bấm ô trống để đánh!`)],
    components: buildRows(false)
  });
  const msg = await interaction.fetchReply();

  const collector = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 120_000 });
  collector.on('collect', async (btn) => {
    if (finished) return;
    const expectedId = turn === 1 ? p1.id : p2.id;
    if (btn.user.id !== expectedId) {
      return btn.reply({ content: `⏳ Đang là lượt của <@${expectedId}>!`, flags: MessageFlags.Ephemeral }).catch(() => {});
    }
    const idx = Number(btn.customId.split(':')[1]);
    if (board[idx] !== 0) return;
    board[idx] = turn;

    let winner = exp.checkTttWinner(board);
    if (!winner && vsBot) {
      const botIdx = exp.chooseTttBotMove(board);
      if (botIdx >= 0) board[botIdx] = 2;
      winner = exp.checkTttWinner(board);
    } else if (!winner) {
      turn = turn === 1 ? 2 : 1;
    }

    if (winner !== 0) {
      finished = true;
      collector.stop('done');
      if (winner === -1) {
        return btn.update({ embeds: [buildEmbed('🤝 **HOÀ NHAU!** Hai bên ngang tài ngang sức.', GZW_COLORS.warning)], components: buildRows(true) }).catch(() => {});
      }
      const winUser = winner === 1 ? p1 : p2;
      if (winner === 1 || !vsBot) exp.recordGameResult(guildId, winUser.id, 'tictactoe', true, 50);
      const rewardNote = (winner === 2 && vsBot) ? '' : ` (+50 ${gzw.currency.emoji})`;
      return btn.update({
        embeds: [buildEmbed(`🏆 ${winner === 1 ? '❌' : '⭕'} **${winUser.username}** giành chiến thắng${rewardNote}!`, GZW_COLORS.success)],
        components: buildRows(true)
      }).catch(() => {});
    }

    const nextUser = turn === 1 ? p1 : p2;
    return btn.update({ embeds: [buildEmbed(`Tới lượt ${turn === 1 ? '❌' : '⭕'} <@${nextUser.id}>!`)], components: buildRows(false) }).catch(() => {});
  });

  collector.on('end', (_c, reason) => {
    if (!finished && reason === 'time') {
      msg.edit({ embeds: [buildEmbed('⌛ Hết thời gian chờ ván Tic-Tac-Toe.', GZW_COLORS.warning)], components: buildRows(true) }).catch(() => {});
    }
  });
}

// ==================== 4. GZW WORDLE (/games wordle) ====================

async function runWordle(interaction, client) {
  const lang = interaction.options.getString('ngon-ngu') || 'en';
  const uid = interaction.user.id;
  const guildId = interaction.guildId;
  const secret = exp.pickWordleSecret(lang);
  const guesses = [];
  let finished = false;

  const renderBoard = () => {
    const rows = guesses.map((g) => `${g.tiles}  \`${g.guess.split('').join(' ')}\``);
    while (rows.length < 6) rows.push('⬜⬜⬜⬜⬜  `_ _ _ _ _`');
    return rows.join('\n');
  };

  const buildRow = (disabled = false) => new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`wordle_guess_${interaction.id}`).setLabel(`Đoán từ (${guesses.length}/6)`).setEmoji('✏️').setStyle(ButtonStyle.Primary).setDisabled(disabled),
    new ButtonBuilder().setCustomId(`wordle_giveup_${interaction.id}`).setLabel('Bỏ cuộc').setEmoji('🏳️').setStyle(ButtonStyle.Secondary).setDisabled(disabled)
  );

  const buildEmbed = (note, color = GZW_COLORS.primary) => gzwEmbed(client, {
    color,
    section: `GZW Wordle • ${lang === 'vi' ? 'Tiếng Việt (không dấu)' : 'English'}`,
    title: '🟩🟨⬛ GZW WORDLE — ĐOÁN TỪ 5 CHỮ CÁI',
    description: [
      renderBoard(),
      '',
      `> ${note}`,
      '*🟩 Đúng chữ & vị trí · 🟨 Có chữ nhưng sai vị trí · ⬛ Không có*'
    ].join('\n'),
    footer: 'Bản quyền thuộc về HQMT • GZW Team • Đoán đúng nhận +100 GZW Coin'
  });

  await interaction.reply({
    embeds: [buildEmbed('Bấm nút **Đoán từ** để nhập từ gồm 5 chữ cái!')],
    components: [buildRow(false)]
  });
  const msg = await interaction.fetchReply();

  const collector = msg.createMessageComponentCollector({ componentType: ComponentType.Button, filter: (i) => i.user.id === uid, time: 180_000 });

  collector.on('collect', async (btn) => {
    if (finished) return;
    if (btn.customId.startsWith('wordle_giveup_')) {
      finished = true;
      collector.stop('giveup');
      exp.recordGameResult(guildId, uid, 'wordle', false, 0);
      return btn.update({ embeds: [buildEmbed(`🏳️ Bạn đã bỏ cuộc! Đáp án là **\`${secret}\`**.`, GZW_COLORS.warning)], components: [buildRow(true)] }).catch(() => {});
    }

    const modalId = `wordle_m_${Date.now()}`;
    const modal = new ModalBuilder().setCustomId(modalId).setTitle('✏️ Nhập Từ Đoán Wordle (5 chữ)');
    modal.addComponents(new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId('word_input')
        .setLabel('Nhập từ gồm đúng 5 chữ cái (A-Z)')
        .setStyle(TextInputStyle.Short)
        .setMinLength(5)
        .setMaxLength(5)
        .setRequired(true)
        .setPlaceholder(lang === 'vi' ? 'VD: TRANG' : 'VD: MAGIC')
    ));
    await btn.showModal(modal).catch(() => {});

    const submitted = await btn.awaitModalSubmit({ time: 45_000, filter: (m) => m.customId === modalId && m.user.id === uid }).catch(() => null);
    if (!submitted || finished) return;

    const raw = submitted.fields.getTextInputValue('word_input');
    const ev = exp.evaluateWordleGuess(secret, raw);
    if (!ev.ok) {
      return submitted.reply({ content: `❌ ${ev.error}`, flags: MessageFlags.Ephemeral }).catch(() => {});
    }

    guesses.push(ev);
    if (ev.won) {
      finished = true;
      collector.stop('won');
      const st = exp.recordGameResult(guildId, uid, 'wordle', true, 100);
      return submitted.update({
        embeds: [buildEmbed(`🎉 **XUẤT SẮC!** Bạn đoán đúng **\`${secret}\`** sau **${guesses.length}/6** lượt (+100 ${gzw.currency.emoji} · Chuỗi: \`${st.currentStreak}\`)!`, GZW_COLORS.success)],
        components: [buildRow(true)]
      }).catch(() => {});
    }

    if (guesses.length >= 6) {
      finished = true;
      collector.stop('lose');
      exp.recordGameResult(guildId, uid, 'wordle', false, 0);
      return submitted.update({
        embeds: [buildEmbed(`💥 Hết lượt! Đáp án đúng là **\`${secret}\`**.`, GZW_COLORS.danger)],
        components: [buildRow(true)]
      }).catch(() => {});
    }

    return submitted.update({
      embeds: [buildEmbed(`Còn **${6 - guesses.length}** lượt đoán — tiếp tục nào!`)],
      components: [buildRow(false)]
    }).catch(() => {});
  });

  collector.on('end', (_c, reason) => {
    if (!finished && reason === 'time') {
      msg.edit({ embeds: [buildEmbed(`⌛ Hết thời gian! Đáp án là **\`${secret}\`**.`, GZW_COLORS.warning)], components: [buildRow(true)] }).catch(() => {});
    }
  });
}

// ==================== 5. GZW TRIVIA ARENA (/games trivia) ====================

async function runTrivia(interaction, client) {
  const cat = interaction.options.getString('chu-de') || 'all';
  const diff = interaction.options.getString('do-kho') || 'all';
  const uid = interaction.user.id;
  const guildId = interaction.guildId;
  const q = exp.pickTriviaQuestion(cat, diff);
  const letters = ['A', 'B', 'C', 'D'];
  const diffLabel = { easy: '🌱 Dễ', normal: '⚖️ Thường', hard: '🔥 Khó' }[q.diff] || '⚖️ Thường';

  const makeRow = (disabled = false) => new ActionRowBuilder().addComponents(
    letters.map((L, i) => new ButtonBuilder().setCustomId(`triv:${i}`).setLabel(L).setStyle(ButtonStyle.Primary).setDisabled(disabled))
  );

  const qBody = `**${q.q}**\n\n${q.opts.map((o, i) => `**${letters[i]}.** ${o}`).join('\n')}`;
  await interaction.reply({
    embeds: [gzwEmbed(client, {
      color: GZW_COLORS.primary,
      section: `GZW Trivia Arena • ${diffLabel}`,
      title: '🧠 Đấu Trường Kiến Thức GZW',
      description: `${qBody}\n\n> ⏳ **20 giây** · 💰 Thưởng: **+${q.reward}** ${gzw.currency.emoji}`,
      footer: 'Bản quyền thuộc về HQMT • GZW Team'
    })],
    components: [makeRow(false)]
  });
  const msg = await interaction.fetchReply();

  const collector = msg.createMessageComponentCollector({ componentType: ComponentType.Button, filter: (i) => i.user.id === uid, time: 20_000, max: 1 });
  collector.on('collect', async (btn) => {
    const pick = Number(btn.customId.split(':')[1]);
    const won = pick === q.ans;
    const st = exp.recordGameResult(guildId, uid, 'trivia', won, won ? q.reward : 0);
    return btn.update({
      embeds: [gzwEmbed(client, {
        color: won ? GZW_COLORS.success : GZW_COLORS.danger,
        section: `GZW Trivia Arena • ${won ? 'Chính Xác!' : 'Chưa Đúng'}`,
        title: '🧠 Kết Quả Câu Hỏi',
        description: [
          qBody,
          '',
          won
            ? `✅ **CHÍNH XÁC!** Bạn nhận **+${q.reward}** ${gzw.currency.emoji} · 🔥 Chuỗi đúng: **\`${st.currentStreak}\`** (Kỷ lục: \`${st.bestStreak}\`)`
            : `❌ Tiếc quá! Đáp án đúng là **${letters[q.ans]}. ${q.opts[q.ans]}**.`
        ].join('\n'),
        footer: 'Bản quyền thuộc về HQMT • GZW Team'
      })],
      components: [makeRow(true)]
    }).catch(() => {});
  });

  collector.on('end', (collected) => {
    if (collected.size === 0) {
      msg.edit({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.warning,
          section: 'GZW Trivia Arena • Hết Giờ',
          description: `${qBody}\n\n⌛ Hết giờ! Đáp án đúng là **${letters[q.ans]}. ${q.opts[q.ans]}**.`
        })],
        components: [makeRow(true)]
      }).catch(() => {});
    }
  });
}

module.exports = {
  runHorseRacePro,
  runConnect4,
  runTicTacToe,
  runWordle,
  runTrivia
};
