const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, StringSelectMenuBuilder, PermissionFlagsBits, MessageFlags
} = require('discord.js');
const db = require('../database/db');
const core = require('../config/core');
const eco = require('../database/economy');
const { GZW_COLORS, gzwEmbed } = require('./theme');

const ROLE_NAMES = {
  wolf: '🐺 Ma Sói',
  seer: '🔮 Tiên Tri',
  guard: '🛡️ Bảo Vệ',
  villager: '👨‍🌾 Dân Làng'
};
const MIN_PLAYERS = 4;
const MAX_PLAYERS = 16;
const WIN_REWARD_COINS = 50;

function buildSetupPanel(client = null) {
  const embed = gzwEmbed(client, {
    color: GZW_COLORS.primary,
    section: 'Minigame • Ma Sói',
    title: '🐺 Đấu Trường Ma Sói (Werewolf)',
    thumbnail: true,
    description: [
      '> Bấm **🐺 Tạo lobby** (hoặc dùng `/werewolf play`) để mở ván mới ngay tại kênh!',
      '> • **Không cần mở DM:** Xem vai trò & hành động ban đêm qua nút **🎭 Vai trò & Hành động**.',
      '> • **Chống kẹt lượt:** Host có thể bấm **⏭️ Chốt lượt** nếu có người AFK.'
    ].join('\n'),
    footer: `Từ ${MIN_PLAYERS} đến ${MAX_PLAYERS} người · Phe thắng nhận +${WIN_REWARD_COINS} ${core.currency.name}`
  });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('werewolf:open').setLabel('Tạo lobby').setEmoji('🐺').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('werewolf:rules').setLabel('Luật chơi').setEmoji('📜').setStyle(ButtonStyle.Secondary)
  );
  return { embeds: [embed], components: [row], allowedMentions: { parse: [] } };
}

async function postSetupPanel(guild, channel) {
  const settings = db.prepare('SELECT * FROM werewolf_settings WHERE guildId = ?').get(guild.id);
  const existing = settings?.panelMessageId
    ? await channel.messages.fetch(settings.panelMessageId).catch(() => null)
    : null;
  const message = existing ? await existing.edit(buildSetupPanel()) : await channel.send(buildSetupPanel());
  db.prepare('UPDATE werewolf_settings SET panelMessageId = ?, updatedAt = ? WHERE guildId = ?')
    .run(message.id, Date.now(), guild.id);
  return message;
}

function getSettings(guildId) {
  return db.prepare('SELECT * FROM werewolf_settings WHERE guildId = ?').get(guildId);
}

function getPlayers(gameId) {
  return db.prepare('SELECT * FROM werewolf_players WHERE gameId = ? ORDER BY joinedAt, userId').all(gameId);
}

function getActiveGameInChannel(guildId, channelId) {
  return db.prepare("SELECT * FROM werewolf_games WHERE guildId = ? AND channelId = ? AND status IN ('lobby', 'active') ORDER BY id DESC LIMIT 1")
    .get(guildId, channelId) || null;
}

async function resolvePlayerNames(client, guild, players) {
  const names = new Map();
  await Promise.all(
    players.map(async (p) => {
      let label = null;
      if (guild) {
        const cached = guild.members.cache.get(p.userId);
        const m = cached || await Promise.race([
          guild.members.fetch(p.userId).catch(() => null),
          new Promise((r) => setTimeout(() => r(null), 1200))
        ]);
        if (m) label = m.displayName || m.user?.globalName || m.user?.username;
      }
      if (!label && client) {
        const cachedU = client.users.cache.get(p.userId);
        const u = cachedU || await Promise.race([
          client.users.fetch(p.userId).catch(() => null),
          new Promise((r) => setTimeout(() => r(null), 1000))
        ]);
        if (u) label = u.globalName || u.username;
      }
      names.set(p.userId, (label || `Người chơi ${p.userId.slice(-4)}`).slice(0, 80));
    })
  );
  return names;
}

function lobbyEmbed(game) {
  const players = getPlayers(game.id);
  const list = players.map((p, i) => `${i + 1}. <@${p.userId}>${p.userId === game.hostId ? ' 👑' : ''}`).join('\n');
  return new EmbedBuilder()
    .setColor(0x3977c5)
    .setTitle(`🐺 Ma Sói · Lobby #${game.id}`)
    .setDescription(list || '_Chưa có người chơi_')
    .addFields(
      { name: 'Người chơi', value: `**${players.length}/${MAX_PLAYERS}** (tối thiểu ${MIN_PLAYERS})`, inline: true },
      { name: 'Chủ phòng', value: `<@${game.hostId}>`, inline: true }
    )
    .setFooter({ text: 'Bấm Tham gia để vào • Chủ phòng bấm Bắt đầu khi đủ người' });
}

function lobbyControls(game, disabled = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`werewolf:join:${game.id}`).setLabel('Tham gia').setEmoji('✅').setStyle(ButtonStyle.Success).setDisabled(disabled),
    new ButtonBuilder().setCustomId(`werewolf:leave:${game.id}`).setLabel('Rời lobby').setEmoji('🚪').setStyle(ButtonStyle.Secondary).setDisabled(disabled),
    new ButtonBuilder().setCustomId(`werewolf:start:${game.id}`).setLabel('Bắt đầu').setEmoji('▶️').setStyle(ButtonStyle.Primary).setDisabled(disabled),
    new ButtonBuilder().setCustomId(`werewolf:cancel:${game.id}`).setLabel('Huỷ').setEmoji('✖️').setStyle(ButtonStyle.Danger).setDisabled(disabled)
  );
}

async function updateLobby(client, gameId, disabled = false) {
  const game = db.prepare('SELECT * FROM werewolf_games WHERE id = ?').get(gameId);
  const channel = await client.channels.fetch(game?.channelId).catch(() => null);
  const message = channel?.messages && game?.lobbyMessageId
    ? await channel.messages.fetch(game.lobbyMessageId).catch(() => null)
    : null;
  if (message) await message.edit({ embeds: [lobbyEmbed(game)], components: [lobbyControls(game, disabled)] }).catch(() => {});
}

function shuffle(items) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index--) {
    const swap = Math.floor(Math.random() * (index + 1));
    [result[index], result[swap]] = [result[swap], result[index]];
  }
  return result;
}

function assignRoles(count) {
  const wolfCount = count >= 11 ? 3 : count >= 7 ? 2 : 1;
  const villagers = Math.max(1, count - wolfCount - 2);
  return shuffle([
    ...Array(wolfCount).fill('wolf'),
    'seer',
    'guard',
    ...Array(villagers).fill('villager')
  ]).slice(0, count);
}

function winners(players) {
  const alive = players.filter((player) => player.alive);
  const wolves = alive.filter((player) => player.role === 'wolf').length;
  if (!wolves) return 'Dân Làng';
  if (wolves >= alive.length - wolves) return 'Ma Sói';
  return null;
}

function targetMenu(game, actor, action, players, namesMap = new Map()) {
  const candidates = players.filter((player) => player.alive && (action === 'protect' || player.userId !== actor.userId));
  const options = candidates.slice(0, 24).map((player) => ({
    label: namesMap.get(player.userId) || player.displayName || player.username || `Người chơi ${player.userId.slice(-4)}`,
    description: action === 'vote' ? 'Bỏ phiếu treo cổ người này' : 'Người chơi còn sống',
    value: player.userId
  }));
  if (action === 'vote') {
    options.push({
      label: '⏭️ Bỏ phiếu trống (Không treo ai)',
      description: 'Bỏ qua lượt vote hôm nay',
      value: 'skip'
    });
  }
  const placeholder = action === 'vote'
    ? 'Chọn người để vote treo cổ (hoặc bỏ phiếu trống)'
    : action === 'kill'
      ? 'Ma Sói: chọn mục tiêu cắn đêm nay'
      : action === 'inspect'
        ? 'Tiên Tri: chọn người để soi phe'
        : 'Bảo Vệ: chọn người để bảo vệ đêm nay';
  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`werewolf:action:${game.id}:${game.round}:${game.phase}:${action}`)
      .setPlaceholder(placeholder)
      .addOptions(options)
  );
}

function buildPhaseControls(game) {
  const row = new ActionRowBuilder();
  if (game.phase === 'night') {
    row.addComponents(
      new ButtonBuilder().setCustomId(`werewolf:myaction:${game.id}`).setLabel('Vai trò & Hành động').setEmoji('🎭').setStyle(ButtonStyle.Primary)
    );
  }
  row.addComponents(
    new ButtonBuilder().setCustomId(`werewolf:status:${game.id}`).setLabel('Trạng thái').setEmoji('📊').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`werewolf:force:${game.id}`).setLabel('Chốt lượt (Host)').setEmoji('⏭️').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`werewolf:stop:${game.id}`).setLabel('Huỷ ván').setEmoji('🛑').setStyle(ButtonStyle.Danger)
  );
  return row;
}

async function sendNightBoard(client, game, introText = null) {
  const channel = await client.channels.fetch(game.channelId).catch(() => null);
  if (!channel?.send) return;
  const players = getPlayers(game.id);
  const alive = players.filter((p) => p.alive);
  const dead = players.filter((p) => !p.alive);
  const rolesActing = alive.filter((p) => ['wolf', 'seer', 'guard'].includes(p.role)).length;

  const embed = new EmbedBuilder()
    .setColor(0x1e293b)
    .setTitle(`🌙 Ma Sói · Đêm ${game.round}`)
    .setDescription([
      introText,
      `Cả làng đang ngủ say. Các vai trò đặc biệt (**${rolesActing} người**) hãy bấm **🎭 Vai trò & Hành động** bên dưới (hoặc dùng menu trong DM) để thực hiện kỹ năng!`,
      '',
      `💚 **Còn sống (${alive.length}):** ${alive.map((p) => `<@${p.userId}>`).join(', ')}`,
      dead.length ? `💀 **Đã loại (${dead.length}):** ${dead.map((p) => `<@${p.userId}>`).join(', ')}` : null
    ].filter((x) => x !== null).join('\n'))
    .setFooter({ text: 'Đêm sẽ tự kết thúc khi Ma Sói, Tiên Tri & Bảo Vệ hành động xong' });

  await channel.send({
    embeds: [embed],
    components: [buildPhaseControls({ ...game, phase: 'night' })],
    allowedMentions: { parse: [] }
  });
}

async function sendNightActions(client, game) {
  const channel = await client.channels.fetch(game.channelId).catch(() => null);
  const players = getPlayers(game.id).filter((player) => player.alive);
  const namesMap = await resolvePlayerNames(client, channel?.guild, players);
  const wolves = players.filter((player) => player.role === 'wolf');

  await Promise.allSettled(
    players.map(async (player) => {
      const action = player.role === 'wolf' ? 'kill' : player.role === 'seer' ? 'inspect' : player.role === 'guard' ? 'protect' : null;
      if (!action) return;
      const user = client.users.cache.get(player.userId) || await client.users.fetch(player.userId).catch(() => null);
      if (!user) return;
      const mates = player.role === 'wolf' && wolves.length > 1
        ? ` · Sói cùng phe: ${wolves.filter((w) => w.userId !== player.userId).map((w) => `<@${w.userId}>`).join(', ')}`
        : '';
      await user.send({
        content: `🌙 **Đêm ${game.round}** · Vai trò: **${ROLE_NAMES[player.role]}**${mates}`,
        components: [targetMenu(game, player, action, players, namesMap)],
        allowedMentions: { parse: [] }
      }).catch(() => {});
    })
  );
}

async function sendDayBoard(client, game, introText = null) {
  const channel = await client.channels.fetch(game.channelId).catch(() => null);
  if (!channel?.send) return;
  const players = getPlayers(game.id);
  const alive = players.filter((player) => player.alive);
  const dead = players.filter((player) => !player.alive);
  const namesMap = await resolvePlayerNames(client, channel.guild, alive);

  const embed = new EmbedBuilder()
    .setColor(0xd79b42)
    .setTitle(`☀️ Ma Sói · Ngày ${game.round}`)
    .setDescription([
      introText,
      'Mọi người còn sống hãy thảo luận và chọn người nghi ngờ (hoặc **Bỏ phiếu trống**) ở menu bên dưới.',
      '',
      `💚 **Còn sống (${alive.length}):** ${alive.map((p) => `<@${p.userId}>`).join(', ')}`,
      dead.length ? `💀 **Đã loại (${dead.length}):** ${dead.map((p) => `<@${p.userId}>`).join(', ')}` : null
    ].filter((x) => x !== null).join('\n'))
    .setFooter({ text: 'Kết quả sẽ tự công bố khi tất cả người còn sống đã bỏ phiếu (hoặc Host bấm Chốt lượt)' });

  await channel.send({
    embeds: [embed],
    components: [
      targetMenu({ ...game, phase: 'day' }, { userId: '' }, 'vote', alive, namesMap),
      buildPhaseControls({ ...game, phase: 'day' })
    ],
    allowedMentions: { parse: [] }
  });
}

async function announceRoles(client, gameId, winnerName) {
  const players = getPlayers(gameId);
  const game = db.prepare('SELECT * FROM werewolf_games WHERE id = ?').get(gameId);
  const channel = await client.channels.fetch(game?.channelId).catch(() => null);
  if (!channel?.send) return;

  const winSide = winnerName || winners(players);
  let rewardNote = '';
  try {
    const winningPlayers = players.filter((p) => (winSide === 'Ma Sói' ? p.role === 'wolf' : p.role !== 'wolf'));
    for (const p of winningPlayers) {
      eco.addCoins(game.guildId, p.userId, WIN_REWARD_COINS, 'minigame', `Thắng Ma Sói #${game.id}`);
    }
    if (winningPlayers.length) {
      rewardNote = `\n🪙 Mỗi thành viên phe thắng nhận **+${WIN_REWARD_COINS}** ${core.currency.emoji}!`;
    }
  } catch { /* bỏ qua nếu lỗi economy */ }

  const embed = new EmbedBuilder()
    .setColor(winSide === 'Ma Sói' ? 0xef4444 : 0x22c55e)
    .setTitle(`🏁 Ván Ma Sói #${gameId} Kết Thúc — Phe ${winSide} Chiến Thắng!`)
    .setDescription([
      players.map((p) => `${p.alive ? '💚' : '💀'} <@${p.userId}> — **${ROLE_NAMES[p.role] || p.role}**`).join('\n'),
      rewardNote
    ].filter(Boolean).join('\n'));

  await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
}

function tryResolve(gameId, { force = false } = {}) {
  return db.transaction(() => {
    const game = db.prepare('SELECT * FROM werewolf_games WHERE id = ?').get(gameId);
    if (!game || game.status !== 'active') return null;
    const players = getPlayers(game.id);
    const alive = players.filter((player) => player.alive);
    const required = game.phase === 'night'
      ? alive.filter((player) => ['wolf', 'seer', 'guard'].includes(player.role)).length
      : alive.length;
    const actions = db.prepare('SELECT * FROM werewolf_actions WHERE gameId = ? AND round = ? AND phase = ?')
      .all(game.id, game.round, game.phase);
    if (!force && actions.length < required) return null;

    let eliminated = null;
    const votes = new Map();
    const targetAction = game.phase === 'night' ? 'kill' : 'vote';
    for (const action of actions.filter((item) => item.action === targetAction && item.targetId !== 'skip')) {
      votes.set(action.targetId, (votes.get(action.targetId) || 0) + 1);
    }
    const highest = Math.max(0, ...votes.values());
    const selected = [...votes.entries()].filter(([, count]) => count === highest && highest > 0);
    if (selected.length === 1) {
      const target = players.find((player) => player.userId === selected[0][0]);
      const protectedId = actions.find((item) => item.action === 'protect')?.targetId;
      if (target && (game.phase !== 'night' || target.userId !== protectedId)) eliminated = target;
    }
    if (eliminated) db.prepare('UPDATE werewolf_players SET alive = 0 WHERE gameId = ? AND userId = ?').run(game.id, eliminated.userId);

    const winner = winners(getPlayers(game.id));
    const fromPhase = game.phase;
    const nextPhase = fromPhase === 'night' ? 'day' : 'night';
    const nextRound = fromPhase === 'night' ? game.round : game.round + 1;
    if (winner) {
      db.prepare("UPDATE werewolf_games SET phase = 'finished', status = 'finished', updatedAt = ? WHERE id = ? AND status = 'active'")
        .run(Date.now(), game.id);
      return { game, fromPhase, eliminated, winner };
    }
    db.prepare("UPDATE werewolf_games SET phase = ?, round = ?, updatedAt = ? WHERE id = ? AND status = 'active' AND phase = ? AND round = ?")
      .run(nextPhase, nextRound, Date.now(), game.id, fromPhase, game.round);
    return { game: { ...game, phase: nextPhase, round: nextRound }, fromPhase, eliminated, winner: null };
  })();
}

async function publishResolution(client, result) {
  const channel = await client.channels.fetch(result.game.channelId).catch(() => null);
  if (!channel?.send) return;
  const outcome = result.eliminated
    ? `💀 <@${result.eliminated.userId}> (**${ROLE_NAMES[result.eliminated.role]}**) đã bị loại.`
    : result.fromPhase === 'night'
      ? '🛡️ Đêm qua yên bình, không ai bị loại.'
      : '⚖️ Phiếu hoà hoặc bỏ phiếu trống, không ai bị treo cổ.';

  if (result.winner) {
    await channel.send({
      content: `${result.fromPhase === 'night' ? '☀️ Đêm kết thúc.' : '🌇 Ngày kết thúc.'} ${outcome}`,
      allowedMentions: { parse: [] }
    });
    return announceRoles(client, result.game.id, result.winner);
  }
  if (result.game.phase === 'day') {
    return sendDayBoard(client, result.game, `☀️ **Ngày ${result.game.round} bắt đầu.** ${outcome}`);
  }
  await sendNightBoard(client, result.game, `🌙 **Đêm ${result.game.round} bắt đầu.** ${outcome}`);
  return sendNightActions(client, result.game);
}

async function startLobby(interaction, client, game) {
  if (game.hostId !== interaction.user.id && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    return interaction.reply({ content: 'Chỉ host tạo lobby hoặc quản trị viên mới bắt đầu được.', flags: MessageFlags.Ephemeral });
  }
  const claimed = db.prepare(`UPDATE werewolf_games SET startedAt = ?, updatedAt = ?
    WHERE id = ? AND status = 'lobby' AND startedAt IS NULL`).run(Date.now(), Date.now(), game.id).changes;
  if (!claimed) return interaction.reply({ content: 'Lobby đang bắt đầu hoặc đã đóng.', flags: MessageFlags.Ephemeral });
  const players = getPlayers(game.id);
  if (players.length < MIN_PLAYERS) {
    db.prepare('UPDATE werewolf_games SET startedAt = NULL WHERE id = ?').run(game.id);
    return interaction.reply({ content: `Cần ít nhất **${MIN_PLAYERS}** người (hiện có ${players.length}).`, flags: MessageFlags.Ephemeral });
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const roles = assignRoles(players.length);
  const now = Date.now();
  db.transaction(() => {
    const updateRole = db.prepare('UPDATE werewolf_players SET role = ? WHERE gameId = ? AND userId = ?');
    for (let index = 0; index < players.length; index++) updateRole.run(roles[index], game.id, players[index].userId);
    db.prepare(`UPDATE werewolf_games SET status = 'active', phase = 'night', round = 1, startedAt = ?, updatedAt = ?
      WHERE id = ? AND status = 'lobby'`).run(now, now, game.id);
  })();

  const activeGame = db.prepare('SELECT * FROM werewolf_games WHERE id = ?').get(game.id);
  await updateLobby(client, game.id, true);
  await sendNightBoard(client, activeGame, '🐺 **Ván Ma Sói chính thức bắt đầu!**');
  await sendNightActions(client, activeGame);

  return interaction.editReply('✅ Ván Ma Sói đã bắt đầu! Mọi người hãy bấm nút **🎭 Vai trò & Hành động** ngay tại kênh (hoặc xem DM nếu có mở).');
}

async function createLobbyInChannel(interaction) {
  const settings = getSettings(interaction.guild.id);
  if (settings && interaction.channelId !== settings.channelId) {
    return interaction.reply({ content: `Hãy tạo lobby Ma Sói trong <#${settings.channelId}>.`, flags: MessageFlags.Ephemeral });
  }
  let gameId;
  try {
    gameId = db.prepare(`INSERT INTO werewolf_games (guildId, channelId, hostId, createdAt, updatedAt)
      VALUES (?, ?, ?, ?, ?)`).run(interaction.guild.id, interaction.channelId, interaction.user.id, Date.now(), Date.now()).lastInsertRowid;
  } catch {
    return interaction.reply({
      content: '⚠️ Kênh này đang có một lobby/ván Ma Sói chưa kết thúc! Bạn có thể bấm **Tham gia** ở lobby cũ hoặc nhờ Host/Quản trị dùng `/werewolf end` để đóng ván cũ.',
      flags: MessageFlags.Ephemeral
    });
  }
  db.prepare('INSERT INTO werewolf_players (gameId, userId, role, joinedAt) VALUES (?, ?, ?, ?)').run(gameId, interaction.user.id, 'pending', Date.now());
  const game = db.prepare('SELECT * FROM werewolf_games WHERE id = ?').get(gameId);
  let message;
  try {
    message = await interaction.channel.send({ embeds: [lobbyEmbed(game)], components: [lobbyControls(game)], allowedMentions: { parse: [] } });
  } catch (error) {
    db.prepare("UPDATE werewolf_games SET status = 'cancelled', phase = 'finished', updatedAt = ? WHERE id = ? AND status = 'lobby'")
      .run(Date.now(), gameId);
    console.error('Không thể đăng lobby Ma Sói:', error.message);
    return interaction.reply({ content: '❌ Không thể đăng lobby trong kênh này. Hãy kiểm tra quyền gửi tin và embed của bot.', flags: MessageFlags.Ephemeral });
  }
  db.prepare('UPDATE werewolf_games SET lobbyMessageId = ? WHERE id = ?').run(message.id, gameId);
  return interaction.reply({ content: `✅ Lobby Ma Sói **#${gameId}** đã tạo! Kêu gọi ít nhất **${MIN_PLAYERS} người** bấm **Tham gia** nhé.`, flags: MessageFlags.Ephemeral });
}

async function handlePersonalNightAction(interaction, client, gameId) {
  const game = db.prepare('SELECT * FROM werewolf_games WHERE id = ?').get(gameId);
  if (!game || game.status !== 'active') {
    return interaction.reply({ content: 'ℹ️ Ván Ma Sói này đã kết thúc hoặc bị huỷ.', flags: MessageFlags.Ephemeral });
  }
  const players = getPlayers(gameId);
  const player = players.find((p) => p.userId === interaction.user.id);
  if (!player) {
    return interaction.reply({ content: '👀 Bạn không tham gia ván Ma Sói này.', flags: MessageFlags.Ephemeral });
  }
  const wolves = players.filter((p) => p.alive && p.role === 'wolf');
  const mates = player.role === 'wolf' && wolves.length > 1
    ? `\n🐺 **Sói cùng phe:** ${wolves.filter((w) => w.userId !== player.userId).map((w) => `<@${w.userId}>`).join(', ')}`
    : '';
  const roleHeader = `🎭 **Vai trò bí mật của bạn:** **${ROLE_NAMES[player.role] || player.role}**${mates}\n📌 Trạng thái: ${player.alive ? '💚 Còn sống' : '💀 Đã bị loại'}`;

  if (!player.alive) {
    return interaction.reply({ content: `${roleHeader}\nBạn đã bị loại nên không thể hành động nữa.`, flags: MessageFlags.Ephemeral });
  }
  if (game.phase !== 'night') {
    return interaction.reply({ content: `${roleHeader}\n☀️ Hiện đang là ban ngày — hãy bỏ phiếu trực tiếp ở menu ngoài kênh!`, flags: MessageFlags.Ephemeral });
  }
  const action = player.role === 'wolf' ? 'kill' : player.role === 'seer' ? 'inspect' : player.role === 'guard' ? 'protect' : null;
  if (!action) {
    return interaction.reply({ content: `${roleHeader}\n😴 Bạn là Dân Làng — hãy ngủ ngon chờ trời sáng để suy luận và bỏ phiếu!`, flags: MessageFlags.Ephemeral });
  }

  const namesMap = await resolvePlayerNames(client, interaction.guild, players.filter((p) => p.alive));
  return interaction.reply({
    content: `${roleHeader}\n🌙 **Đêm ${game.round}:** Chọn mục tiêu ở menu bên dưới:`,
    components: [targetMenu(game, player, action, players, namesMap)],
    flags: MessageFlags.Ephemeral,
    allowedMentions: { parse: [] }
  });
}

function buildStatusSummary(game) {
  const players = getPlayers(game.id);
  const alive = players.filter((p) => p.alive);
  const dead = players.filter((p) => !p.alive);
  const actions = db.prepare('SELECT userId FROM werewolf_actions WHERE gameId = ? AND round = ? AND phase = ?')
    .all(game.id, game.round, game.phase);
  const actedSet = new Set(actions.map((a) => a.userId));
  const waiting = game.phase === 'night'
    ? alive.filter((p) => ['wolf', 'seer', 'guard'].includes(p.role) && !actedSet.has(p.userId))
    : alive.filter((p) => !actedSet.has(p.userId));

  return new EmbedBuilder()
    .setColor(game.phase === 'night' ? 0x1e293b : 0xd79b42)
    .setTitle(`📊 Trạng Thái Ma Sói #${game.id} • ${game.status === 'lobby' ? 'Đang chờ trong Lobby' : `${game.phase === 'night' ? '🌙 Đêm' : '☀️ Ngày'} ${game.round}`}`)
    .addFields(
      { name: `Còn sống (${alive.length})`, value: alive.map((p) => `<@${p.userId}>`).join(', ') || 'Không có', inline: false },
      { name: `Đã loại (${dead.length})`, value: dead.map((p) => `<@${p.userId}>`).join(', ') || '_Chưa có_', inline: false },
      ...(game.status === 'active'
        ? [{ name: `Tiến độ lượt (${actedSet.size} đã chọn)`, value: waiting.length ? `⏳ Đang chờ **${waiting.length}** người hoàn thành` : '✅ Đủ lượt, chuẩn bị chuyển pha!', inline: false }]
        : [])
    );
}

async function forceCancelGame(client, game) {
  db.prepare("UPDATE werewolf_games SET status = 'cancelled', phase = 'finished', updatedAt = ? WHERE id = ?").run(Date.now(), game.id);
  await updateLobby(client, game.id, true);
}

async function handleLobbyButton(interaction, client, action, gameId) {
  const game = db.prepare('SELECT * FROM werewolf_games WHERE id = ?').get(gameId);
  if (action === 'myaction') return handlePersonalNightAction(interaction, client, gameId);
  if (action === 'status') {
    if (!game) return interaction.reply({ content: 'Không tìm thấy ván chơi này.', flags: MessageFlags.Ephemeral });
    return interaction.reply({ embeds: [buildStatusSummary(game)], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  }
  if (action === 'force') {
    if (!game || game.status !== 'active') return interaction.reply({ content: 'Ván chơi không ở trạng thái đang diễn ra.', flags: MessageFlags.Ephemeral });
    if (game.hostId !== interaction.user.id && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return interaction.reply({ content: 'Chỉ Host hoặc Quản trị viên mới có thể chốt lượt nhanh.', flags: MessageFlags.Ephemeral });
    }
    const res = tryResolve(gameId, { force: true });
    if (!res) return interaction.reply({ content: 'Không thể chốt lượt lúc này.', flags: MessageFlags.Ephemeral });
    await interaction.reply({ content: '⏭️ Host đã chốt lượt hiện tại!', flags: MessageFlags.Ephemeral });
    return publishResolution(client, res);
  }
  if (action === 'stop') {
    if (!game || !['lobby', 'active'].includes(game.status)) {
      return interaction.reply({ content: 'Ván chơi này đã kết thúc rồi.', flags: MessageFlags.Ephemeral });
    }
    if (game.hostId !== interaction.user.id && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return interaction.reply({ content: 'Chỉ Host hoặc Quản trị viên mới có thể huỷ ván.', flags: MessageFlags.Ephemeral });
    }
    await forceCancelGame(client, game);
    await interaction.channel.send({ content: `🛑 Ván Ma Sói **#${game.id}** đã được <@${interaction.user.id}> huỷ. Có thể tạo ván mới ngay!`, allowedMentions: { parse: [] } }).catch(() => {});
    return interaction.reply({ content: '✅ Đã huỷ ván Ma Sói.', flags: MessageFlags.Ephemeral });
  }

  if (!game || game.status !== 'lobby' || game.guildId !== interaction.guildId || game.channelId !== interaction.channelId) {
    return interaction.reply({ content: 'Lobby này đã đóng hoặc không thuộc kênh hiện tại.', flags: MessageFlags.Ephemeral });
  }
  const player = db.prepare('SELECT 1 FROM werewolf_players WHERE gameId = ? AND userId = ?').get(gameId, interaction.user.id);
  if (action === 'join') {
    if (player) return interaction.reply({ content: 'Bạn đã ở trong lobby rồi.', flags: MessageFlags.Ephemeral });
    const count = db.prepare('SELECT COUNT(*) AS count FROM werewolf_players WHERE gameId = ?').get(gameId).count;
    if (count >= MAX_PLAYERS) return interaction.reply({ content: `Lobby đủ ${MAX_PLAYERS} người rồi.`, flags: MessageFlags.Ephemeral });
    db.prepare('INSERT INTO werewolf_players (gameId, userId, role, joinedAt) VALUES (?, ?, ?, ?)').run(gameId, interaction.user.id, 'pending', Date.now());
    await updateLobby(client, gameId);
    return interaction.reply({ content: `✅ Đã vào lobby #${gameId}.`, flags: MessageFlags.Ephemeral });
  }
  if (action === 'leave') {
    if (!player) return interaction.reply({ content: 'Bạn chưa ở trong lobby này.', flags: MessageFlags.Ephemeral });
    if (game.hostId === interaction.user.id) {
      await forceCancelGame(client, game);
      return interaction.reply({ content: 'Lobby đã huỷ vì chủ phòng rời game.', flags: MessageFlags.Ephemeral });
    }
    db.prepare('DELETE FROM werewolf_players WHERE gameId = ? AND userId = ?').run(gameId, interaction.user.id);
    await updateLobby(client, gameId);
    return interaction.reply({ content: '✅ Đã rời lobby.', flags: MessageFlags.Ephemeral });
  }
  if (action === 'cancel') {
    if (game.hostId !== interaction.user.id && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return interaction.reply({ content: 'Chỉ chủ phòng mới được huỷ lobby.', flags: MessageFlags.Ephemeral });
    }
    await forceCancelGame(client, game);
    return interaction.reply({ content: '✅ Lobby đã được huỷ.', flags: MessageFlags.Ephemeral });
  }
  if (action === 'start') return startLobby(interaction, client, game);
  return interaction.reply({ content: 'Thao tác lobby không hợp lệ.', flags: MessageFlags.Ephemeral });
}

async function handleAction(interaction, client, parts) {
  const [, , gameIdText, roundText, phase, action] = parts;
  const gameId = Number(gameIdText);
  const round = Number(roundText);
  const game = db.prepare('SELECT * FROM werewolf_games WHERE id = ?').get(gameId);
  if (!Number.isInteger(gameId) || !Number.isInteger(round) || !game || game.status !== 'active' || game.phase !== phase || game.round !== round) {
    return interaction.reply({ content: '⏳ Hành động hoặc lượt này đã hết hạn.', flags: interaction.guild ? MessageFlags.Ephemeral : undefined });
  }
  const player = db.prepare('SELECT * FROM werewolf_players WHERE gameId = ? AND userId = ? AND alive = 1').get(gameId, interaction.user.id);
  if (!player) return interaction.reply({ content: '❌ Bạn không phải người chơi còn sống trong ván này.', flags: interaction.guild ? MessageFlags.Ephemeral : undefined });
  const allowed = action === 'vote' ? phase === 'day'
    : phase === 'night' && (action === 'kill' ? player.role === 'wolf' : action === 'inspect' ? player.role === 'seer' : action === 'protect' && player.role === 'guard');
  if (!allowed) return interaction.reply({ content: '❌ Vai trò của bạn không có hành động này.', flags: interaction.guild ? MessageFlags.Ephemeral : undefined });

  const targetId = interaction.values?.[0];
  if (targetId !== 'skip' || action !== 'vote') {
    const target = db.prepare('SELECT * FROM werewolf_players WHERE gameId = ? AND userId = ? AND alive = 1').get(gameId, targetId);
    if (!target || (targetId === interaction.user.id && action !== 'protect')) {
      return interaction.reply({ content: '❌ Mục tiêu không hợp lệ.', flags: interaction.guild ? MessageFlags.Ephemeral : undefined });
    }
    if (action === 'protect' && round > 1) {
      const prior = db.prepare(`SELECT targetId FROM werewolf_actions WHERE gameId = ? AND round = ? AND phase = 'night' AND userId = ? AND action = 'protect'`)
        .get(gameId, round - 1, interaction.user.id);
      if (prior?.targetId === targetId) return interaction.reply({ content: '⚠️ Không thể bảo vệ cùng một người hai đêm liên tiếp.', flags: interaction.guild ? MessageFlags.Ephemeral : undefined });
    }
    db.prepare(`INSERT INTO werewolf_actions (gameId, round, phase, userId, action, targetId, createdAt)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (gameId, round, phase, userId) DO UPDATE SET action = excluded.action, targetId = excluded.targetId, createdAt = excluded.createdAt`)
      .run(gameId, round, phase, interaction.user.id, action, targetId, Date.now());

    if (action === 'inspect') {
      await interaction.reply({
        content: `🔮 Kết quả soi: <@${targetId}> thuộc phe **${target.role === 'wolf' ? '🐺 Ma Sói' : '👨‍🌾 Dân Làng'}**.`,
        flags: interaction.guild ? MessageFlags.Ephemeral : undefined,
        allowedMentions: { parse: [] }
      });
    } else {
      await interaction.reply({ content: '✅ Hành động đã ghi nhận bí mật.', flags: interaction.guild ? MessageFlags.Ephemeral : undefined });
    }
  } else {
    db.prepare(`INSERT INTO werewolf_actions (gameId, round, phase, userId, action, targetId, createdAt)
      VALUES (?, ?, ?, ?, 'vote', 'skip', ?)
      ON CONFLICT (gameId, round, phase, userId) DO UPDATE SET targetId = 'skip', createdAt = excluded.createdAt`)
      .run(gameId, round, phase, interaction.user.id, Date.now());
    await interaction.reply({ content: '⏭️ Bạn đã chọn bỏ phiếu trống cho ngày hôm nay.', flags: interaction.guild ? MessageFlags.Ephemeral : undefined });
  }

  const result = tryResolve(gameId);
  if (result) await publishResolution(client, result);
}

function rulesEmbed() {
  return new EmbedBuilder()
    .setColor(core.brandColor)
    .setTitle('📜 Luật Chơi Ma Sói (Werewolf)')
    .setDescription([
      `• **Số người:** ${MIN_PLAYERS}–${MAX_PLAYERS} người (4–6 người: 1 Sói · 7–10: 2 Sói · 11+: 3 Sói).`,
      '• **Ban đêm (🌙):** Bấm nút **🎭 Vai trò & Hành động** ở kênh (không cần mở DM).',
      '  - 🐺 **Ma Sói:** Chọn 1 người để cắn mỗi đêm.',
      '  - 🔮 **Tiên Tri:** Soi 1 người mỗi đêm xem là phe Sói hay Dân.',
      '  - 🛡️ **Bảo Vệ:** Chọn 1 người để bảo vệ (không bảo vệ cùng người 2 đêm liên tiếp).',
      '  - 👨‍🌾 **Dân Làng:** Ngủ ban đêm, suy luận & bỏ phiếu ban ngày.',
      '• **Ban ngày (☀️):** Thảo luận và chọn treo cổ 1 người (hoặc Bỏ phiếu trống).',
      `• **Phần thưởng:** Phe thắng nhận **+${WIN_REWARD_COINS}** ${core.currency.emoji}/người!`
    ].join('\n'));
}

async function handleInteraction(interaction, client) {
  if (interaction.isButton()) {
    const parts = interaction.customId.split(':');
    if (parts[0] !== 'werewolf') return false;
    if (parts[1] === 'open') return createLobbyInChannel(interaction);
    if (parts[1] === 'rules') return interaction.reply({ embeds: [rulesEmbed()], flags: MessageFlags.Ephemeral });
    return handleLobbyButton(interaction, client, parts[1], Number(parts[2]));
  }
  if (interaction.isStringSelectMenu() && interaction.customId.startsWith('werewolf:action:')) {
    return handleAction(interaction, client, interaction.customId.split(':'));
  }
  return false;
}

module.exports = {
  MIN_PLAYERS,
  MAX_PLAYERS,
  ROLE_NAMES,
  buildSetupPanel,
  postSetupPanel,
  assignRoles,
  tryResolve,
  publishResolution,
  getActiveGameInChannel,
  buildStatusSummary,
  forceCancelGame,
  createLobbyInChannel,
  rulesEmbed,
  handleInteraction
};
