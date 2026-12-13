'use strict';

/**
 * Hệ thống Party Board & Card Games GZW (tích hợp vào /games):
 * 1. baigaugau (Bài Gâu Gâu - UNO)
 * 2. meochan (Mèo Chan - Đừng làm Đại Ca quạu quá 10)
 * 3. chocameo (Chợ Cá Mèo - Úp cá & Ôm sạp)
 * 4. bangmeo (Băng Mèo Phố - Co-op đánh Trùm Khu Phố)
 * 5. tienlen (Tiến Lên Miền Nam)
 * 6. maubinh (Mậu Binh 13 lá 3 chi)
 * 7. xigau (Xì Gâu / Xì Dách bàn 2-8 người)
 * 8. cotyphu (Cờ Tỷ Phú du lịch Việt Nam)
 * 9. bxh (Bảng xếp hạng Party Games & Ma Sói)
 */

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  MessageFlags
} = require('discord.js');
const db = require('../database/db');
const eco = require('../database/economy');
const { GZW_COLORS, gzwEmbed } = require('./theme');
const gzw = require('../config/core');

const shuffle = (arr) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

function recordPartyResult(guildId, userId, game, won, pointsDelta = 10, coinReward = 40) {
  if (!userId || String(userId).startsWith('bot_')) return;
  const now = Date.now();
  db.prepare(`
    INSERT INTO party_game_stats (guildId, userId, game, wins, played, points, updatedAt)
    VALUES (?, ?, ?, ?, 1, ?, ?)
    ON CONFLICT(guildId, userId, game) DO UPDATE SET
      wins = wins + excluded.wins,
      played = played + 1,
      points = points + excluded.points,
      updatedAt = excluded.updatedAt
  `).run(guildId, userId, game, won ? 1 : 0, won ? pointsDelta : 2, now);

  if (won && coinReward > 0) {
    eco.addCoins(guildId, userId, coinReward, 'party_game', `Thắng ${game}`);
  }
}

function getPartyLeaderboard(guildId, gameFilter = null, limit = 10) {
  if (gameFilter && gameFilter !== 'all') {
    return db.prepare(`
      SELECT userId, wins, played, points
      FROM party_game_stats
      WHERE guildId = ? AND game = ?
      ORDER BY points DESC, wins DESC
      LIMIT ?
    `).all(guildId, gameFilter, limit);
  }
  return db.prepare(`
    SELECT userId, SUM(wins) AS wins, SUM(played) AS played, SUM(points) AS points
    FROM party_game_stats
    WHERE guildId = ?
    GROUP BY userId
    ORDER BY points DESC, wins DESC
    LIMIT ?
  `).all(guildId, limit);
}

/* ==================== Sảnh Chờ Đa Người Chơi Dùng Chung ==================== */
async function openLobby(interaction, client, { title, subtitle, minPlayers = 2, maxPlayers = 4, allowBotFill = true }, onStart) {
  const hostId = interaction.user.id;
  const players = [hostId];

  const renderLobby = (closed = false, note = '') => {
    const embed = gzwEmbed(client, {
      color: GZW_COLORS.primary,
      section: `${interaction.guild.name} • GZW Party Table`,
      title,
      description: [
        subtitle,
        '',
        `👥 **Người chơi (${players.length}/${maxPlayers}):**`,
        players.map((id, i) => `**${i + 1}.** ${id.startsWith('bot_') ? '🤖 **Bot Gâu GZW**' : `<@${id}>`}`).join('\n'),
        note ? `\n${note}` : ''
      ].filter(Boolean).join('\n'),
      footer: `Chủ bàn: ${interaction.user.username} • Tối thiểu ${minPlayers} người${allowBotFill ? ' (chủ bàn bấm Bắt đầu sớm sẽ thêm Bot đấu cùng)' : ''}`
    });
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('pg_join').setLabel('Tham gia / Rời').setEmoji('🪑').setStyle(ButtonStyle.Primary).setDisabled(closed),
      new ButtonBuilder().setCustomId('pg_start').setLabel('Bắt đầu ngay').setEmoji('▶️').setStyle(ButtonStyle.Success).setDisabled(closed),
      new ButtonBuilder().setCustomId('pg_cancel').setLabel('Huỷ bàn').setEmoji('✖️').setStyle(ButtonStyle.Secondary).setDisabled(closed)
    );
    return { embeds: [embed], components: closed ? [] : [row] };
  };

  await interaction.reply(renderLobby(false));
  const msg = await interaction.fetchReply();
  const collector = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 90_000 });

  collector.on('collect', async (btn) => {
    if (btn.customId === 'pg_cancel') {
      if (btn.user.id !== hostId) return btn.reply({ content: '❌ Chỉ chủ bàn mới có thể huỷ.', flags: MessageFlags.Ephemeral });
      collector.stop('cancelled');
      return btn.update(renderLobby(true, '⛔ *Bàn chơi đã đóng.*'));
    }
    if (btn.customId === 'pg_join') {
      if (btn.user.id === hostId) return btn.reply({ content: '👑 Bạn là chủ bàn rồi! Bấm **Bắt đầu ngay** khi sẵn sàng.', flags: MessageFlags.Ephemeral });
      const idx = players.indexOf(btn.user.id);
      if (idx >= 0) {
        players.splice(idx, 1);
      } else {
        if (players.length >= maxPlayers) return btn.reply({ content: '⚠️ Bàn đã đầy!', flags: MessageFlags.Ephemeral });
        players.push(btn.user.id);
      }
      return btn.update(renderLobby(false));
    }
    if (btn.customId === 'pg_start') {
      if (btn.user.id !== hostId) return btn.reply({ content: '❌ Chỉ chủ bàn mới được bấm Bắt đầu.', flags: MessageFlags.Ephemeral });
      if (players.length < minPlayers) {
        if (allowBotFill) {
          while (players.length < minPlayers) players.push(`bot_${players.length}`);
        } else {
          return btn.reply({ content: `⚠️ Cần ít nhất **${minPlayers} người** tham gia!`, flags: MessageFlags.Ephemeral });
        }
      }
      collector.stop('started');
      await btn.deferUpdate();
      return onStart(msg, players);
    }
  });

  collector.on('end', (_, reason) => {
    if (reason !== 'started' && reason !== 'cancelled') {
      msg.edit(renderLobby(true, '⌛ *Hết thời gian chờ mở bàn.*')).catch(() => {});
    }
  });
}

const pName = (id) => (String(id).startsWith('bot_') ? '🤖 Bot Gâu' : `<@${id}>`);

/* ==================== 1. BÀI GÂU GÂU (UNO GZW) ==================== */
async function runBaiGauGau(interaction, client) {
  return openLobby(interaction, client, {
    title: '🐶 Bàn Bài Gâu Gâu (UNO GZW)',
    subtitle: 'Đánh bài trùng **Màu** hoặc trùng **Số** — ai đánh hết bài trên tay trước sẽ thắng **+60 GZW Coin**!',
    minPlayers: 2, maxPlayers: 4, allowBotFill: true
  }, async (msg, players) => {
    const colors = [
      { id: 'R', emoji: '🔴' },
      { id: 'B', emoji: '🔵' },
      { id: 'G', emoji: '🟢' },
      { id: 'Y', emoji: '🟡' }
    ];
    const makeCard = () => {
      const c = colors[Math.floor(Math.random() * colors.length)];
      const n = Math.floor(Math.random() * 9) + 1;
      return { color: c.id, emoji: c.emoji, num: n, label: `${c.emoji}${n}` };
    };

    const hands = new Map(players.map((p) => [p, Array.from({ length: 4 }, makeCard)]));
    let topCard = makeCard();
    let turnIdx = 0;
    let lastLog = `Lá đầu bàn: **${topCard.label}**`;

    const stepBots = () => {
      let guard = 0;
      while (String(players[turnIdx]).startsWith('bot_') && guard++ < 8) {
        const botId = players[turnIdx];
        const hand = hands.get(botId);
        const playableIdx = hand.findIndex((c) => c.color === topCard.color || c.num === topCard.num);
        if (playableIdx >= 0) {
          topCard = hand.splice(playableIdx, 1)[0];
          lastLog = `🤖 Bot Gâu đánh **${topCard.label}** (còn ${hand.length} lá)`;
          if (hand.length === 0) return botId;
        } else {
          hand.push(makeCard());
          lastLog = `🤖 Bot Gâu bốc 1 lá (còn ${hand.length} lá)`;
        }
        turnIdx = (turnIdx + 1) % players.length;
      }
      return null;
    };

    const renderBoard = (winnerId = null) => {
      const curId = players[turnIdx];
      const curHand = hands.get(curId) || [];
      const embed = gzwEmbed(client, {
        color: winnerId ? GZW_COLORS.success : GZW_COLORS.primary,
        section: 'GZW Party • Bài Gâu Gâu',
        title: winnerId ? `🏆 ${winnerId.startsWith('bot_') ? 'Bot Gâu' : 'Người Chiến Thắng'} Hết Bài!` : `🐶 Lá Giữa Bàn: ${topCard.label}`,
        description: [
          `📢 ${lastLog}`,
          '',
          players.map((p, i) => `${i === turnIdx && !winnerId ? '👉 ' : '• '}${pName(p)}: **${hands.get(p).length}** lá`).join('\n'),
          winnerId ? `\n🎉 Người thắng: ${pName(winnerId)} (**+60** ${gzw.currency.emoji})` : `\n🎯 Lượt của ${pName(curId)} — bấm **Xem & Đánh Bài**!`
        ].join('\n')
      });
      if (winnerId) return { embeds: [embed], components: [] };
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('bgg_hand').setLabel('Xem & Đánh Bài Trên Tay').setEmoji('🃏').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('bgg_draw').setLabel('Bốc 1 Lá & Qua Lượt').setEmoji('➕').setStyle(ButtonStyle.Secondary)
      );
      return { embeds: [embed], components: [row], curHand };
    };

    await msg.edit(renderBoard());
    const col = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 180_000 });
    col.on('collect', async (btn) => {
      const curId = players[turnIdx];
      if (btn.user.id !== curId) {
        const myHand = hands.get(btn.user.id);
        return btn.reply({
          content: myHand ? `🃏 Bài của bạn: ${myHand.map((c) => c.label).join('  ')} (Chưa tới lượt bạn)` : '👀 Bạn là khán giả.',
          flags: MessageFlags.Ephemeral
        });
      }
      const hand = hands.get(curId);
      if (btn.customId === 'bgg_draw') {
        const drawn = makeCard();
        hand.push(drawn);
        lastLog = `${pName(curId)} bốc 1 lá (còn ${hand.length} lá)`;
        turnIdx = (turnIdx + 1) % players.length;
        const botWin = stepBots();
        if (botWin) {
          col.stop('ended');
          for (const p of players) recordPartyResult(interaction.guildId, p, 'baigaugau', p === botWin, 15, 60);
          return btn.update(renderBoard(botWin));
        }
        return btn.update(renderBoard());
      }
      if (btn.customId === 'bgg_hand') {
        const cardBtns = hand.slice(0, 5).map((c, idx) => {
          const ok = c.color === topCard.color || c.num === topCard.num;
          return new ButtonBuilder()
            .setCustomId(`bgg_play_${idx}`)
            .setLabel(`${c.num}`)
            .setEmoji(c.emoji)
            .setStyle(ok ? ButtonStyle.Success : ButtonStyle.Secondary)
            .setDisabled(!ok);
        });
        await btn.reply({
          content: `🃏 **Bài của bạn** (Lá trên bàn: **${topCard.label}** — chọn lá xanh để đánh):`,
          components: [new ActionRowBuilder().addComponents(cardBtns)],
          flags: MessageFlags.Ephemeral
        });
        const epMsg = await btn.fetchReply();
        const subCol = epMsg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 25_000, max: 1 });
        subCol.on('collect', async (cBtn) => {
          if (players[turnIdx] !== curId) return cBtn.update({ content: '⚠️ Lượt đã qua.', components: [] });
          const pickIdx = Number(cBtn.customId.split('_')[2]);
          const picked = hand[pickIdx];
          if (!picked || (picked.color !== topCard.color && picked.num !== topCard.num)) {
            return cBtn.update({ content: '❌ Lá này không hợp lệ.', components: [] });
          }
          topCard = hand.splice(pickIdx, 1)[0];
          lastLog = `${pName(curId)} đánh **${topCard.label}** (còn ${hand.length} lá)`;
          await cBtn.update({ content: `✅ Đã đánh **${topCard.label}**!`, components: [] });

          if (hand.length === 0) {
            col.stop('ended');
            for (const p of players) recordPartyResult(interaction.guildId, p, 'baigaugau', p === curId, 15, 60);
            return msg.edit(renderBoard(curId));
          }
          turnIdx = (turnIdx + 1) % players.length;
          const botWin = stepBots();
          if (botWin) {
            col.stop('ended');
            for (const p of players) recordPartyResult(interaction.guildId, p, 'baigaugau', p === botWin, 15, 60);
            return msg.edit(renderBoard(botWin));
          }
          return msg.edit(renderBoard());
        });
      }
    });
  });
}

/* ==================== 2. MÈO CHAN (ĐỪNG LÀM ĐẠI CA QUẠU QUÁ 10) ==================== */
async function runMeoChan(interaction, client) {
  return openLobby(interaction, client, {
    title: '🐱 Bàn Mèo Chan — Đừng Làm Đại Ca Quạu Quá 10!',
    subtitle: 'Mỗi lượt chọn lá cộng/hạ độ quạu của Đại Ca Mèo. Ai làm độ quạu **vượt quá 10** sẽ bị cào loại khỏi bàn!',
    minPlayers: 2, maxPlayers: 5, allowBotFill: true
  }, async (msg, players) => {
    let anger = 0;
    let alive = [...players];
    let turnIdx = 0;
    let log = '😾 Đại Ca Mèo đang lim dim ngủ (Độ quạu: **0/10**)';

    const stepBots = () => {
      let guard = 0;
      while (alive.length > 1 && String(alive[turnIdx]).startsWith('bot_') && guard++ < 8) {
        const botId = alive[turnIdx];
        const move = anger >= 8 ? -1 : (Math.floor(Math.random() * 3) + 1);
        anger = Math.max(0, anger + move);
        if (anger > 10) {
          log = `💥 🤖 Bot Gâu chọc Đại Ca Mèo lên **${anger}/10** và bị cào văng khỏi bàn!`;
          alive.splice(turnIdx, 1);
          anger = 4;
          if (turnIdx >= alive.length) turnIdx = 0;
        } else {
          log = `🤖 Bot Gâu đánh lá **${move >= 0 ? `+${move}` : move}** → Độ quạu: **${anger}/10**`;
          turnIdx = (turnIdx + 1) % alive.length;
        }
      }
    };

    const render = () => {
      const winner = alive.length === 1 ? alive[0] : null;
      const bar = '🟥'.repeat(Math.min(10, anger)) + '⬜'.repeat(Math.max(0, 10 - anger));
      const embed = gzwEmbed(client, {
        color: winner ? GZW_COLORS.success : (anger >= 8 ? GZW_COLORS.danger : GZW_COLORS.warning),
        section: 'GZW Party • Mèo Chan',
        title: winner ? '🏆 Trụ Vững Trước Đại Ca Mèo!' : `😾 Độ Quạu Đại Ca Mèo: ${anger}/10`,
        description: [
          bar,
          `📢 ${log}`,
          '',
          winner
            ? `🎉 Người chiến thắng: ${pName(winner)} (**+55** ${gzw.currency.emoji})!`
            : `🎯 Lượt của ${pName(alive[turnIdx])} · Còn trụ lại: ${alive.map(pName).join(', ')}`
        ].join('\n')
      });
      if (winner) return { embeds: [embed], components: [] };
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('mc_1').setLabel('Chọc nhẹ (+1..+2)').setEmoji('🐾').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('mc_3').setLabel('Giật râu (+2..+4)').setEmoji('😼').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId('mc_calm').setLabel('Đút pate (-2, 40% trượt)').setEmoji('🐟').setStyle(ButtonStyle.Success)
      );
      return { embeds: [embed], components: [row] };
    };

    await msg.edit(render());
    const col = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 180_000 });
    col.on('collect', async (btn) => {
      const curId = alive[turnIdx];
      if (btn.user.id !== curId) return btn.reply({ content: '⏳ Chưa tới lượt của bạn!', flags: MessageFlags.Ephemeral });

      let delta = 1;
      if (btn.customId === 'mc_1') delta = 1 + Math.floor(Math.random() * 2);
      else if (btn.customId === 'mc_3') delta = 2 + Math.floor(Math.random() * 3);
      else delta = Math.random() < 0.6 ? -2 : 2;

      anger = Math.max(0, anger + delta);
      if (anger > 10) {
        log = `💥 ${pName(curId)} làm Đại Ca quạu **${anger}/10** — BỊ CÀO LOẠI! (Độ quạu hạ về 4)`;
        alive.splice(turnIdx, 1);
        anger = 4;
        if (turnIdx >= alive.length) turnIdx = 0;
      } else {
        log = `${pName(curId)} ra chiêu (**${delta >= 0 ? `+${delta}` : delta}**) → Độ quạu: **${anger}/10**`;
        turnIdx = (turnIdx + 1) % alive.length;
      }

      stepBots();
      if (alive.length === 1) {
        col.stop('ended');
        for (const p of players) recordPartyResult(interaction.guildId, p, 'meochan', p === alive[0], 14, 55);
      }
      return btn.update(render());
    });
  });
}

/* ==================== 3. CHỢ CÁ MÈO ==================== */
async function runChoCaMeo(interaction, client) {
  return openLobby(interaction, client, {
    title: '🐟 Phiên Chợ Cá Mèo',
    subtitle: 'Cùng úp lá vào sạp (Cá Tươi **+3đ** hoặc Xương Cá **-2đ**). Ai bấm **Ôm Sạp** hoặc khi sạp đầy 5 lá sẽ gom hết — sau 3 hiệp ai cao điểm nhất thắng!',
    minPlayers: 2, maxPlayers: 5, allowBotFill: true
  }, async (msg, players) => {
    const scores = new Map(players.map((p) => [p, 0]));
    let pile = [];
    let round = 1;
    let turnIdx = 0;
    let log = 'Hiệp 1 bắt đầu! Hãy úp lá hoặc ôm sạp.';

    const takePile = (uid) => {
      let sum = 0;
      let fish = 0, bones = 0;
      for (const card of pile) {
        sum += card;
        if (card > 0) fish++; else bones++;
      }
      scores.set(uid, (scores.get(uid) || 0) + sum);
      log = `🧺 ${pName(uid)} **ôm cả sạp** (${fish} 🐟, ${bones} 🦴 → **${sum >= 0 ? `+${sum}` : sum}đ**)!`;
      pile = [];
      round += 1;
    };

    const stepBots = () => {
      while (round <= 3 && String(players[turnIdx]).startsWith('bot_')) {
        const b = players[turnIdx];
        if (pile.length >= 3 && Math.random() < 0.5) {
          takePile(b);
        } else {
          pile.push(Math.random() < 0.65 ? 3 : -2);
          log = `🤖 Bot Gâu úp 1 lá vào sạp (Sạp đang có **${pile.length}/5** lá).`;
          if (pile.length >= 5) takePile(b);
        }
        turnIdx = (turnIdx + 1) % players.length;
      }
    };

    const render = () => {
      const done = round > 3;
      const sorted = [...scores.entries()].sort((a, b) => b[1] - a[1]);
      const winner = done ? sorted[0][0] : null;
      const embed = gzwEmbed(client, {
        color: done ? GZW_COLORS.success : GZW_COLORS.info,
        section: 'GZW Party • Chợ Cá Mèo',
        title: done ? '🏆 Phiên Chợ Khép Lại!' : `🐟 Hiệp ${round}/3 — Sạp Cá: ${'🎴'.repeat(pile.length)}${'⬜'.repeat(5 - pile.length)} (${pile.length}/5)`,
        description: [
          `📢 ${log}`,
          '',
          sorted.map(([p, sc], i) => `**#${i + 1}** ${pName(p)}: **${sc} điểm**`).join('\n'),
          done ? `\n🎉 Quán quân Chợ Cá: ${pName(winner)} (**+55** ${gzw.currency.emoji})!` : `\n🎯 Lượt của ${pName(players[turnIdx])}`
        ].join('\n')
      });
      if (done) return { embeds: [embed], components: [] };
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('ccm_fish').setLabel('Úp Cá Tươi (+3đ)').setEmoji('🐟').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('ccm_bone').setLabel('Úp Xương Cá (-2đ bẫy)').setEmoji('🦴').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId('ccm_take').setLabel(`Ôm Sạp (${pile.length} lá)`).setEmoji('🧺').setStyle(ButtonStyle.Success).setDisabled(pile.length === 0)
      );
      return { embeds: [embed], components: [row] };
    };

    await msg.edit(render());
    const col = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 180_000 });
    col.on('collect', async (btn) => {
      const curId = players[turnIdx];
      if (btn.user.id !== curId) return btn.reply({ content: '⏳ Chưa tới lượt của bạn!', flags: MessageFlags.Ephemeral });

      if (btn.customId === 'ccm_take') {
        takePile(curId);
      } else {
        pile.push(btn.customId === 'ccm_fish' ? 3 : -2);
        log = `${pName(curId)} bí mật úp 1 lá vào sạp (**${pile.length}/5** lá).`;
        if (pile.length >= 5) takePile(curId);
      }
      turnIdx = (turnIdx + 1) % players.length;
      stepBots();

      if (round > 3) {
        col.stop('ended');
        const winner = [...scores.entries()].sort((a, b) => b[1] - a[1])[0][0];
        for (const p of players) recordPartyResult(interaction.guildId, p, 'chocameo', p === winner, 14, 55);
      }
      return btn.update(render());
    });
  });
}

/* ==================== 4. BĂNG MÈO PHỐ (CO-OP BOSS 2-6 NGƯỜI) ==================== */
async function runBangMeo(interaction, client) {
  return openLobby(interaction, client, {
    title: '🐾 Băng Mèo Phố — Đánh Trùm Khu Phố!',
    subtitle: '2–6 người hợp sức xây Băng Mèo đánh bại **Chó Bull Đầu Gấu**! Cả đội thắng nhận mỗi người **+65 GZW Coin**!',
    minPlayers: 2, maxPlayers: 6, allowBotFill: true
  }, async (msg, players) => {
    let bossHp = players.length * 95;
    const bossMax = bossHp;
    let teamHp = players.length * 70;
    const teamMax = teamHp;
    let log = '🐕 **Chó Bull Đầu Gấu** gầm gừ xuất hiện chặn đầu hẻm!';

    const render = (state = 'ongoing') => {
      const embed = gzwEmbed(client, {
        color: state === 'won' ? GZW_COLORS.success : state === 'lost' ? GZW_COLORS.danger : GZW_COLORS.primary,
        section: 'GZW Co-op Raid • Băng Mèo Phố',
        title: state === 'won' ? '🏆 Băng Mèo Làm Chủ Khu Phố!' : state === 'lost' ? '💥 Băng Mèo Tan Rã...' : '🐾 Trận Chiến Hẻm Đêm',
        description: [
          `📢 ${log}`,
          '',
          `🐕 **Trùm Chó Bull:** \`${Math.max(0, bossHp)}/${bossMax} HP\``,
          `🐱 **Sinh lực Băng Mèo:** \`${Math.max(0, teamHp)}/${teamMax} HP\``,
          state === 'won' ? `\n🎉 Toàn đội nhận **+65** ${gzw.currency.emoji}!` : ''
        ].join('\n')
      });
      if (state !== 'ongoing') return { embeds: [embed], components: [] };
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('bm_claw').setLabel('Liên Hoàn Cào').setEmoji('🗡️').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId('bm_snipe').setLabel('Súng Cao Su Tỉa').setEmoji('🎯').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('bm_heal').setLabel('Chia Sữa Hồi Máu').setEmoji('🥛').setStyle(ButtonStyle.Success)
      );
      return { embeds: [embed], components: [row] };
    };

    await msg.edit(render());
    const col = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 150_000 });
    col.on('collect', async (btn) => {
      if (!players.includes(btn.user.id)) return btn.reply({ content: '👀 Bạn không có trong băng mèo này!', flags: MessageFlags.Ephemeral });

      if (btn.customId === 'bm_heal') {
        const heal = 24 + Math.floor(Math.random() * 14);
        teamHp = Math.min(teamMax, teamHp + heal);
        log = `🥛 <@${btn.user.id}> phát sữa tươi hồi **+${heal} HP** cho cả băng!`;
      } else {
        const dmg = btn.customId === 'bm_claw' ? (26 + Math.floor(Math.random() * 18)) : (18 + (Math.random() < 0.45 ? 32 : 8));
        bossHp = Math.max(0, bossHp - dmg);
        log = `🐾 <@${btn.user.id}> tung đòn gây **${dmg} ST** lên Trùm Khu Phố!`;
      }

      if (bossHp <= 0) {
        col.stop('ended');
        for (const p of players) recordPartyResult(interaction.guildId, p, 'bangmeo', true, 16, 65);
        return btn.update(render('won'));
      }

      const bossDmg = 15 + Math.floor(Math.random() * 16);
      teamHp = Math.max(0, teamHp - bossDmg);
      log += `\n🐕 Trùm phản công gây **-${bossDmg} HP**!`;

      if (teamHp <= 0) {
        col.stop('ended');
        for (const p of players) recordPartyResult(interaction.guildId, p, 'bangmeo', false, 2, 0);
        return btn.update(render('lost'));
      }
      return btn.update(render('ongoing'));
    });
  });
}

/* ==================== 5. TIẾN LÊN & 6. MẬU BINH & 7. XÌ GÂU ==================== */
const SUITS = ['♠️', '♣️', '♦️', '♥️'];
const RANKS_TL = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];

function buildStandardDeck() {
  const deck = [];
  for (let r = 0; r < RANKS_TL.length; r++) {
    for (let s = 0; s < SUITS.length; s++) {
      deck.push({ rankIdx: r, suitIdx: s, power: r * 4 + s, label: `${RANKS_TL[r]}${SUITS[s]}` });
    }
  }
  return shuffle(deck);
}

async function runTienLen(interaction, client) {
  return openLobby(interaction, client, {
    title: '🃏 Bàn Tiến Lên GZW (2–4 Người)',
    subtitle: 'Đánh lá cao chặt lá thấp (3♠️ nhỏ nhất → 2♥️ lớn nhất) hoặc bỏ lượt để reset vòng. Hết bài trước thắng **+65 GZW Coin**!',
    minPlayers: 2, maxPlayers: 4, allowBotFill: true
  }, async (msg, players) => {
    const deck = buildStandardDeck();
    const hands = new Map(players.map((p, i) => [p, deck.slice(i * 5, (i + 1) * 5).sort((a, b) => a.power - b.power)]));
    let tableCard = null;
    let lastHolder = null;
    let turnIdx = 0;
    let log = 'Bàn mới mở — người đầu tiên được đánh tự do!';

    const stepBots = () => {
      let guard = 0;
      while (String(players[turnIdx]).startsWith('bot_') && guard++ < 8) {
        const b = players[turnIdx];
        if (lastHolder === b) tableCard = null;
        const hand = hands.get(b);
        const idx = tableCard ? hand.findIndex((c) => c.power > tableCard.power) : 0;
        if (idx >= 0) {
          tableCard = hand.splice(idx, 1)[0];
          lastHolder = b;
          log = `🤖 Bot Gâu đánh **${tableCard.label}** (còn ${hand.length} lá)`;
          if (hand.length === 0) return b;
        } else {
          log = '🤖 Bot Gâu bỏ lượt.';
        }
        turnIdx = (turnIdx + 1) % players.length;
      }
      return null;
    };

    const render = (winner = null) => {
      const curId = players[turnIdx];
      if (!winner && lastHolder === curId) tableCard = null;
      const embed = gzwEmbed(client, {
        color: winner ? GZW_COLORS.success : GZW_COLORS.primary,
        section: 'GZW Card Club • Tiến Lên Miền Nam',
        title: winner ? '🏆 Về Nhất Tiến Lên!' : `🃏 Lá Trên Bàn: ${tableCard ? tableCard.label : 'Đánh tự do'}`,
        description: [
          `📢 ${log}`,
          '',
          players.map((p, i) => `${i === turnIdx && !winner ? '👉 ' : '• '}${pName(p)}: **${hands.get(p).length}** lá`).join('\n'),
          winner ? `\n🎉 Người về nhất: ${pName(winner)} (**+65** ${gzw.currency.emoji})!` : `\n🎯 Lượt của ${pName(curId)}`
        ].join('\n')
      });
      if (winner) return { embeds: [embed], components: [] };
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('tl_hand').setLabel('Chọn Bài Đánh').setEmoji('🃏').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('tl_pass').setLabel('Bỏ Lượt').setEmoji('⏭️').setStyle(ButtonStyle.Secondary).setDisabled(!tableCard)
      );
      return { embeds: [embed], components: [row] };
    };

    await msg.edit(render());
    const col = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 180_000 });
    col.on('collect', async (btn) => {
      const curId = players[turnIdx];
      if (btn.user.id !== curId) {
        const h = hands.get(btn.user.id);
        return btn.reply({ content: h ? `🃏 Bài của bạn: ${h.map((c) => c.label).join('  ')}` : '👀 Bạn là khán giả.', flags: MessageFlags.Ephemeral });
      }
      if (lastHolder === curId) tableCard = null;
      const hand = hands.get(curId);

      if (btn.customId === 'tl_pass') {
        log = `${pName(curId)} bỏ lượt.`;
        turnIdx = (turnIdx + 1) % players.length;
        const bw = stepBots();
        if (bw) {
          col.stop('ended');
          for (const p of players) recordPartyResult(interaction.guildId, p, 'tienlen', p === bw, 16, 65);
          return btn.update(render(bw));
        }
        return btn.update(render());
      }

      const btns = hand.slice(0, 5).map((c, idx) => {
        const ok = !tableCard || c.power > tableCard.power;
        return new ButtonBuilder().setCustomId(`tl_p_${idx}`).setLabel(c.label).setStyle(ok ? ButtonStyle.Success : ButtonStyle.Secondary).setDisabled(!ok);
      });
      await btn.reply({ content: '🃏 Chọn lá bài muốn đánh:', components: [new ActionRowBuilder().addComponents(btns)], flags: MessageFlags.Ephemeral });
      const ep = await btn.fetchReply();
      const sub = ep.createMessageComponentCollector({ componentType: ComponentType.Button, time: 25_000, max: 1 });
      sub.on('collect', async (cBtn) => {
        if (players[turnIdx] !== curId) return cBtn.update({ content: '⚠️ Đã qua lượt.', components: [] });
        const idx = Number(cBtn.customId.split('_')[2]);
        const card = hand[idx];
        if (!card || (tableCard && card.power <= tableCard.power)) return cBtn.update({ content: '❌ Không chặt được lá trên bàn.', components: [] });
        tableCard = hand.splice(idx, 1)[0];
        lastHolder = curId;
        log = `${pName(curId)} chặt **${tableCard.label}** (còn ${hand.length} lá)!`;
        await cBtn.update({ content: `✅ Đã đánh **${tableCard.label}**!`, components: [] });
        if (hand.length === 0) {
          col.stop('ended');
          for (const p of players) recordPartyResult(interaction.guildId, p, 'tienlen', p === curId, 16, 65);
          return msg.edit(render(curId));
        }
        turnIdx = (turnIdx + 1) % players.length;
        const bw = stepBots();
        if (bw) {
          col.stop('ended');
          for (const p of players) recordPartyResult(interaction.guildId, p, 'tienlen', p === bw, 16, 65);
          return msg.edit(render(bw));
        }
        return msg.edit(render());
      });
    });
  });
}

function evalMauBinh13(cards) {
  const sorted = [...cards].sort((a, b) => b.power - a.power);
  const chi3 = sorted.slice(0, 5);
  const chi2 = sorted.slice(5, 10);
  const chi1 = sorted.slice(10, 13);
  const scoreChi = (arr) => {
    const counts = new Map();
    for (const c of arr) counts.set(c.rankIdx, (counts.get(c.rankIdx) || 0) + 1);
    const vals = [...counts.values()].sort((a, b) => b - a);
    const topPower = arr[0]?.power || 0;
    if (vals[0] === 4) return { name: 'Tứ Quý', pts: 700 + topPower };
    if (vals[0] === 3 && vals[1] === 2) return { name: 'Cù Lũ', pts: 550 + topPower };
    if (vals[0] === 3) return { name: 'Sám Cô', pts: 380 + topPower };
    if (vals[0] === 2 && vals[1] === 2) return { name: 'Thú (2 Đôi)', pts: 260 + topPower };
    if (vals[0] === 2) return { name: 'Đôi', pts: 150 + topPower };
    return { name: 'Mậu Thầu', pts: topPower };
  };
  return {
    chi1: { cards: chi1, ...scoreChi(chi1) },
    chi2: { cards: chi2, ...scoreChi(chi2) },
    chi3: { cards: chi3, ...scoreChi(chi3) },
    totalPts: scoreChi(chi1).pts + scoreChi(chi2).pts + scoreChi(chi3).pts
  };
}

async function runMauBinh(interaction, client) {
  return openLobby(interaction, client, {
    title: '🀄 Bàn Mậu Binh GZW (13 Lá — 3 Chi)',
    subtitle: 'Chia 13 lá tự động xếp tối ưu 3 chi (Chi Đầu 3 lá, Chi Giữa 5 lá, Chi Cuối 5 lá) và so chi trực tiếp 2–4 người!',
    minPlayers: 2, maxPlayers: 4, allowBotFill: true
  }, async (msg, players) => {
    const deck = buildStandardDeck();
    const results = players.map((p, idx) => {
      const hand = deck.slice(idx * 13, (idx + 1) * 13);
      return { player: p, ...evalMauBinh13(hand) };
    }).sort((a, b) => b.totalPts - a.totalPts);

    const winner = results[0].player;
    for (const p of players) recordPartyResult(interaction.guildId, p, 'maubinh', p === winner, 16, 65);

    const embed = gzwEmbed(client, {
      color: GZW_COLORS.success,
      section: 'GZW Card Club • So Chi Mậu Binh',
      title: '🀄 Kết Quả Xếp 13 Lá Mậu Binh',
      description: [
        ...results.map((r, i) => [
          `**#${i + 1}** ${pName(r.player)} — **${r.totalPts} điểm**`,
          `> • Chi Cuối (${r.chi3.name}): ${r.chi3.cards.map((c) => c.label).join(' ')}`,
          `> • Chi Giữa (${r.chi2.name}): ${r.chi2.cards.map((c) => c.label).join(' ')}`,
          `> • Chi Đầu (${r.chi1.name}): ${r.chi1.cards.map((c) => c.label).join(' ')}`
        ].join('\n')),
        '',
        `🏆 Thắng chung cuộc: ${pName(winner)} (**+65** ${gzw.currency.emoji})!`
      ].join('\n')
    });
    return msg.edit({ embeds: [embed], components: [] });
  });
}

async function runXiGau(interaction, client) {
  return openLobby(interaction, client, {
    title: '🂡 Bàn Xì Gâu (Xì Dách Nhiều Người 2–8 Người)',
    subtitle: 'Mỗi người rút bài tiến sát **21 điểm** (hỗ trợ Ngũ Linh & Xì Dách), không quắc quá 21!',
    minPlayers: 2, maxPlayers: 8, allowBotFill: true
  }, async (msg, players) => {
    const vals = [
      { l: 'A', v: 11 }, { l: '2', v: 2 }, { l: '3', v: 3 }, { l: '4', v: 4 },
      { l: '5', v: 5 }, { l: '6', v: 6 }, { l: '7', v: 7 }, { l: '8', v: 8 },
      { l: '9', v: 9 }, { l: '10', v: 10 }, { l: 'J', v: 10 }, { l: 'Q', v: 10 }, { l: 'K', v: 10 }
    ];
    const draw = () => {
      const r = vals[Math.floor(Math.random() * vals.length)];
      const s = SUITS[Math.floor(Math.random() * 4)];
      return { label: `${r.l}${s}`, v: r.v };
    };
    const calcPts = (cards) => {
      let sum = cards.reduce((s, c) => s + c.v, 0);
      let aces = cards.filter((c) => c.v === 11).length;
      while (sum > 21 && aces > 0) { sum -= 10; aces -= 1; }
      return sum;
    };

    const hands = new Map(players.map((p) => [p, [draw(), draw()]]));
    const stood = new Set();
    for (const p of players) {
      if (String(p).startsWith('bot_')) {
        while (calcPts(hands.get(p)) < 17) hands.get(p).push(draw());
        stood.add(p);
      }
    }

    const render = (done = false) => {
      let winner = null;
      if (done) {
        const ranked = players.map((p) => {
          const pts = calcPts(hands.get(p));
          return { p, pts, score: pts > 21 ? -1 : pts };
        }).sort((a, b) => b.score - a.score);
        winner = ranked[0].p;
      }
      const embed = gzwEmbed(client, {
        color: done ? GZW_COLORS.success : GZW_COLORS.primary,
        section: 'GZW Card Club • Xì Gâu',
        title: done ? '🏆 Ngửa Bài Xì Gâu!' : '🂡 Bàn Xì Gâu Đang Rút Bài',
        description: [
          ...players.map((p) => {
            const c = hands.get(p);
            const pts = calcPts(c);
            return done
              ? `• ${pName(p)}: ${c.map((x) => x.label).join(' ')} → **${pts > 21 ? `${pts} (Quắc 💥)` : `${pts} điểm`}**`
              : `• ${pName(p)}: **${c.length}** lá — ${stood.has(p) ? '✅ Đã dằn' : '⏳ Đang xét bài'}`;
          }),
          done ? `\n🎉 Người chiến thắng: ${pName(winner)} (**+60** ${gzw.currency.emoji})!` : '\n👉 Bấm **Xem & Rút Thêm** hoặc **Dằn Bài**!'
        ].join('\n')
      });
      if (done) return { embeds: [embed], components: [], winner };
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('xg_hit').setLabel('Xem & Rút Thêm 1 Lá').setEmoji('➕').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('xg_stand').setLabel('Dằn Bài (Chốt)').setEmoji('🛑').setStyle(ButtonStyle.Success)
      );
      return { embeds: [embed], components: [row] };
    };

    if (stood.size === players.length) {
      const fin = render(true);
      return msg.edit({ embeds: fin.embeds, components: [] });
    }
    await msg.edit(render(false));
    const col = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 120_000 });
    col.on('collect', async (btn) => {
      if (!players.includes(btn.user.id)) return btn.reply({ content: '👀 Bạn không ở trong bàn này.', flags: MessageFlags.Ephemeral });
      const hand = hands.get(btn.user.id);
      if (stood.has(btn.user.id)) {
        return btn.reply({ content: `🛑 Bạn đã dằn bài: ${hand.map((c) => c.label).join(' ')} (**${calcPts(hand)}đ**).`, flags: MessageFlags.Ephemeral });
      }
      if (btn.customId === 'xg_hit') {
        const card = draw();
        hand.push(card);
        const pts = calcPts(hand);
        if (pts >= 21 || hand.length >= 5) stood.add(btn.user.id);
        await btn.reply({ content: `🃏 Bài của bạn: ${hand.map((c) => c.label).join(' ')} (**${pts}đ**)${pts > 21 ? ' — Quắc rồi!' : ''}`, flags: MessageFlags.Ephemeral });
      } else {
        stood.add(btn.user.id);
        await btn.reply({ content: `🛑 Đã dằn ở **${calcPts(hand)}đ** (${hand.map((c) => c.label).join(' ')}).`, flags: MessageFlags.Ephemeral });
      }
      if (stood.size >= players.length) {
        col.stop('ended');
        const fin = render(true);
        for (const p of players) recordPartyResult(interaction.guildId, p, 'xigau', p === fin.winner, 15, 60);
        return msg.edit({ embeds: fin.embeds, components: [] });
      }
      return msg.edit(render(false));
    });
  });
}

/* ==================== 8. CỜ TỶ PHÚ VIỆT NAM ==================== */
const VN_CITIES = [
  { name: 'Khởi Hành', price: 0, rent: 0 },
  { name: 'Hà Nội', price: 180, rent: 75 },
  { name: 'Hạ Long', price: 150, rent: 60 },
  { name: 'Khí Vận GZW', price: 0, rent: 0 },
  { name: 'Huế', price: 140, rent: 55 },
  { name: 'Đà Nẵng', price: 200, rent: 85 },
  { name: 'Hội An', price: 160, rent: 65 },
  { name: 'Đà Lạt', price: 190, rent: 80 },
  { name: 'Nha Trang', price: 170, rent: 70 },
  { name: 'Sài Gòn', price: 240, rent: 105 },
  { name: 'Cần Thơ', price: 150, rent: 60 },
  { name: 'Phú Quốc', price: 220, rent: 95 }
];

async function runCoTyPhu(interaction, client) {
  return openLobby(interaction, client, {
    title: '🎲 Bàn Cờ Tỷ Phú GZW — Du Lịch Việt Nam',
    subtitle: 'Tung xúc xắc du lịch 12 điểm đến Việt Nam, mua đất xây Resort & thu phí! Sau **6 vòng** ai tổng tài sản cao nhất thắng **+80 GZW Coin**!',
    minPlayers: 2, maxPlayers: 4, allowBotFill: true
  }, async (msg, players) => {
    const cash = new Map(players.map((p) => [p, 600]));
    const pos = new Map(players.map((p) => [p, 0]));
    const owners = new Map(); // tileIdx -> playerId
    let turnIdx = 0;
    let totalTurns = 0;
    const maxTurns = players.length * 6;
    let log = '✈️ Chuyến bay Tỷ Phú GZW cất cánh tại **Khởi Hành**!';

    const playTurn = (uid, autoBuy = true) => {
      const dice = Math.floor(Math.random() * 6) + 1;
      const prev = pos.get(uid);
      const next = (prev + dice) % VN_CITIES.length;
      pos.set(uid, next);
      if (next < prev) cash.set(uid, cash.get(uid) + 100);
      const tile = VN_CITIES[next];
      let text = `🎲 ${pName(uid)} tung **${dice}** nút → đến **${tile.name}**`;

      if (tile.name === 'Khí Vận GZW') {
        const bonus = Math.random() < 0.65 ? 90 : -50;
        cash.set(uid, Math.max(0, cash.get(uid) + bonus));
        text += ` (${bonus > 0 ? `nhặt lộc +${bonus}$` : `đóng thuế ${bonus}$`})`;
      } else if (tile.price > 0) {
        const owner = owners.get(next);
        if (!owner && autoBuy && cash.get(uid) >= tile.price) {
          cash.set(uid, cash.get(uid) - tile.price);
          owners.set(next, uid);
          text += ` — 🏨 Mua luôn Resort (**-${tile.price}$**)!`;
        } else if (owner && owner !== uid) {
          const pay = Math.min(cash.get(uid), tile.rent);
          cash.set(uid, cash.get(uid) - pay);
          cash.set(owner, cash.get(owner) + pay);
          text += ` — 💸 Trả **${pay}$** phí nghỉ dưỡng cho ${pName(owner)}!`;
        }
      }
      totalTurns += 1;
      turnIdx = (turnIdx + 1) % players.length;
      return text;
    };

    const netWorth = (uid) => {
      let w = cash.get(uid) || 0;
      for (const [idx, owner] of owners.entries()) {
        if (owner === uid) w += VN_CITIES[idx].price;
      }
      return w;
    };

    const render = () => {
      const done = totalTurns >= maxTurns;
      const ranked = [...players].sort((a, b) => netWorth(b) - netWorth(a));
      const winner = done ? ranked[0] : null;
      const embed = gzwEmbed(client, {
        color: done ? GZW_COLORS.success : GZW_COLORS.primary,
        section: 'GZW Board Game • Cờ Tỷ Phú Việt Nam',
        title: done ? '🏆 Tân Tỷ Phú Bất Động Sản GZW!' : `🎲 Lượt ${Math.min(totalTurns + 1, maxTurns)}/${maxTurns}`,
        description: [
          `📢 ${log}`,
          '',
          ...ranked.map((p, i) => {
            const lands = [...owners.entries()].filter(([, o]) => o === p).map(([idx]) => VN_CITIES[idx].name);
            return `**#${i + 1}** ${pName(p)} — 💵 \`${cash.get(p)}$\` (Tổng TS: **${netWorth(p)}$**) · 📍 *${VN_CITIES[pos.get(p)].name}*${lands.length ? `\n> 🏨 Sở hữu: ${lands.join(', ')}` : ''}`;
          }),
          done ? `\n🎉 Tỷ Phú Chiến Thắng: ${pName(winner)} (**+80** ${gzw.currency.emoji})!` : `\n🎯 Lượt của ${pName(players[turnIdx])}`
        ].join('\n')
      });
      if (done) return { embeds: [embed], components: [], winner };
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('ctp_roll_buy').setLabel('Tung Xúc Xắc & Mua Đất').setEmoji('🎲').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId('ctp_roll_skip').setLabel('Tung Xúc Xắc (Giữ Tiền)').setEmoji('💼').setStyle(ButtonStyle.Secondary)
      );
      return { embeds: [embed], components: [row] };
    };

    await msg.edit(render());
    const col = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 210_000 });
    col.on('collect', async (btn) => {
      const curId = players[turnIdx];
      if (btn.user.id !== curId) return btn.reply({ content: '⏳ Chưa tới lượt tung xúc xắc của bạn!', flags: MessageFlags.Ephemeral });

      const logs = [playTurn(curId, btn.customId === 'ctp_roll_buy')];
      while (totalTurns < maxTurns && String(players[turnIdx]).startsWith('bot_')) {
        logs.push(playTurn(players[turnIdx], true));
      }
      log = logs.join('\n');

      const out = render();
      if (out.winner) {
        col.stop('ended');
        for (const p of players) recordPartyResult(interaction.guildId, p, 'cotyphu', p === out.winner, 20, 80);
      }
      return btn.update({ embeds: out.embeds, components: out.components });
    });
  });
}

module.exports = {
  recordPartyResult,
  getPartyLeaderboard,
  runBaiGauGau,
  runMeoChan,
  runChoCaMeo,
  runBangMeo,
  runTienLen,
  runMauBinh,
  runXiGau,
  runCoTyPhu
};
