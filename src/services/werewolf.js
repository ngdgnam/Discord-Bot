'use strict';

const {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  PermissionFlagsBits,
  StringSelectMenuBuilder
} = require('discord.js');
const db = require('../database/db');
const core = require('../config/core');
const eco = require('../database/economy');
const { GZW_COLORS, gzwEmbed } = require('./theme');
const art = require('./werewolfArt');

const ROLE_NAMES = {
  wolf: '🐺 Ma Sói',
  seer: '🔮 Tiên Tri',
  guard: '🛡️ Bảo Vệ',
  witch: '🧪 Phù Thủy',
  hunter: '🎯 Thợ Săn',
  villager: '👨‍🌾 Dân Làng'
};

const ROLE_DESCRIPTIONS = {
  wolf: 'Mỗi đêm chọn 1 người để cắn. Thắng khi số Ma Sói bằng hoặc nhiều hơn số người còn lại.',
  seer: 'Mỗi đêm soi 1 người để biết phe Ma Sói hay Dân Làng (mỗi đêm chỉ soi được 1 lần).',
  guard: 'Mỗi đêm bảo vệ 1 người khỏi bị Ma Sói cắn (không bảo vệ cùng người 2 đêm liên tiếp).',
  witch: 'Có 1 Bình Cứu (cứu nạn nhân bị Sói cắn trong đêm) và 1 Bình Độc (hạ độc 1 người). Mỗi bình dùng 1 lần.',
  hunter: 'Ghim sẵn mục tiêu trong tầm ngắm. Khi bị loại (đêm hoặc ngày), tự động bắn hạ mục tiêu đã ghim!',
  villager: 'Không có kỹ năng ban đêm. Suy luận và bỏ phiếu treo cổ Ma Sói vào ban ngày!'
};

const MIN_PLAYERS = 4;
const MAX_PLAYERS = 16;
const WIN_REWARD_COINS = 50;
const NIGHT_DURATION_MS = 75_000;
const DAY_DURATION_MS = 120_000;
const CHANNEL_DELETE_DELAY_MS = 25_000;

const phaseTimers = new Map();
const deleteTimers = new Map();
const seenInteractions = new Set();

function claimInteraction(id) {
  if (!id || seenInteractions.has(id)) return false;
  seenInteractions.add(id);
  setTimeout(() => seenInteractions.delete(id), 60_000).unref();
  return true;
}

async function safeReply(interaction, payload) {
  try {
    if (interaction.deferred && !interaction.replied) {
      const { flags, ...rest } = payload;
      return await interaction.editReply(rest);
    }
    if (interaction.replied) {
      return await interaction.followUp(payload);
    }
    return await interaction.reply(payload);
  } catch (err) {
    const code = Number(err?.code ?? err?.rawError?.code);
    if (code === 10062 || code === 40060) return null;
    throw err;
  }
}

function clearPhaseTimer(gameId) {
  const t = phaseTimers.get(gameId);
  if (t) {
    clearTimeout(t);
    phaseTimers.delete(gameId);
  }
}

function schedulePhaseTimer(client, game) {
  clearPhaseTimer(game.id);
  const durationMs = game.phase === 'night' ? NIGHT_DURATION_MS : DAY_DURATION_MS;
  const endsAt = Date.now() + durationMs;
  if (!client || game.status !== 'active') return endsAt;
  db.prepare('UPDATE werewolf_games SET phaseEndsAt = ? WHERE id = ?').run(endsAt, game.id);
  game.phaseEndsAt = endsAt;

  const expectedRound = game.round;
  const expectedPhase = game.phase;
  const timer = setTimeout(async () => {
    phaseTimers.delete(game.id);
    try {
      const current = db.prepare('SELECT * FROM werewolf_games WHERE id = ?').get(game.id);
      if (!current || current.status !== 'active' || current.round !== expectedRound || current.phase !== expectedPhase) {
        return;
      }
      const res = tryResolve(game.id, { force: true });
      if (res) await publishResolution(client, res, { timedOut: true });
    } catch (err) {
      console.error(`[werewolf-timer] Lỗi tự chốt lượt game #${game.id}:`, err.message);
    }
  }, durationMs);
  if (timer.unref) timer.unref();
  phaseTimers.set(game.id, timer);
  return endsAt;
}

function buildSetupPanel(client = null) {
  const embed = gzwEmbed(client, {
    color: GZW_COLORS.primary,
    section: 'Minigame • Ma Sói Nâng Cấp',
    title: '🐺 Đấu Trường Ma Sói (Werewolf 2.0)',
    thumbnail: true,
    description: [
      '> Bấm **🐺 Tạo lobby** (hoặc dùng `/werewolf play`) để mở ván mới!',
      '> • **Phòng chơi riêng tư tự động:** Chỉ người tham gia mới xem & chat được, tự xoá khi kết thúc ván.',
      '> • **Hình ảnh sinh động:** Thẻ vai trò riêng, khung cảnh Đêm/Ngày, bảng loại & chiến thắng.',
      '> • **Đa dạng vai trò:** 🐺 Ma Sói, 🔮 Tiên Tri, 🛡️ Bảo Vệ, 🧪 Phù Thủy, 🎯 Thợ Săn & 👨‍🌾 Dân Làng.',
      '> • **Tự động chốt lượt:** Có đồng hồ đếm ngược chống AFK kẹt game.'
    ].join('\n'),
    footer: `Từ ${MIN_PLAYERS} đến ${MAX_PLAYERS} người · Phe thắng nhận +${WIN_REWARD_COINS} ${core.currency.name}`
  });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('werewolf:open').setLabel('Tạo lobby').setEmoji('🐺').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('werewolf:rules').setLabel('Luật chơi & Vai trò').setEmoji('📜').setStyle(ButtonStyle.Secondary)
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
  return db.prepare(`
    SELECT * FROM werewolf_games
    WHERE guildId = ? AND (channelId = ? OR gameChannelId = ?) AND status IN ('lobby', 'active')
    ORDER BY id DESC LIMIT 1
  `).get(guildId, channelId, channelId) || null;
}

function getUserActiveGame(guildId, userId) {
  return db.prepare(`
    SELECT g.* FROM werewolf_games g
    JOIN werewolf_players p ON p.gameId = g.id
    WHERE g.guildId = ? AND p.userId = ? AND g.status IN ('lobby', 'active')
    ORDER BY g.id DESC LIMIT 1
  `).get(guildId, userId) || null;
}

function getPlayChannelId(game) {
  return game?.gameChannelId || game?.channelId;
}

async function resolvePlayerProfiles(client, guild, players) {
  const profiles = new Map();
  await Promise.all(
    players.map(async (p) => {
      let name = null;
      let avatarUrl = null;
      if (guild) {
        const cached = guild.members.cache.get(p.userId);
        const m = cached || await Promise.race([
          guild.members.fetch(p.userId).catch(() => null),
          new Promise((r) => setTimeout(() => r(null), 900))
        ]);
        if (m) {
          name = m.displayName || m.user?.globalName || m.user?.username;
          avatarUrl = m.displayAvatarURL?.({ extension: 'png', size: 256 }) || m.user?.displayAvatarURL?.({ extension: 'png', size: 256 });
        }
      }
      if ((!name || !avatarUrl) && client) {
        const cachedU = client.users.cache.get(p.userId);
        const u = cachedU || await Promise.race([
          client.users.fetch(p.userId).catch(() => null),
          new Promise((r) => setTimeout(() => r(null), 800))
        ]);
        if (u) {
          name = name || u.globalName || u.username;
          avatarUrl = avatarUrl || u.displayAvatarURL?.({ extension: 'png', size: 256 });
        }
      }
      profiles.set(p.userId, {
        name: (name || `Người chơi ${p.userId.slice(-4)}`).slice(0, 80),
        avatarUrl: avatarUrl || null
      });
    })
  );
  return profiles;
}

function namesMapFromProfiles(profiles) {
  const m = new Map();
  for (const [id, info] of profiles.entries()) m.set(id, info.name);
  return m;
}

function roleBreakdownText(count) {
  if (count < MIN_PLAYERS) return `Cần thêm **${MIN_PLAYERS - count}** người nữa để bắt đầu.`;
  const roles = assignRoles(count);
  const counts = {};
  for (const r of roles) counts[r] = (counts[r] || 0) + 1;
  return Object.entries(counts).map(([r, n]) => `${ROLE_NAMES[r]} ×${n}`).join(' · ');
}

function lobbyEmbed(game, { hasBanner = false } = {}) {
  const players = getPlayers(game.id);
  const list = players.map((p, i) => `${i + 1}. <@${p.userId}>${p.userId === game.hostId ? ' 👑' : ''}`).join('\n');
  const embed = new EmbedBuilder()
    .setColor(game.status === 'active' ? 0x22c55e : game.status === 'cancelled' ? 0x6b7280 : 0x6366f1)
    .setTitle(`🐺 Ma Sói · Lobby #${game.id}${game.status === 'active' ? ' (Đang chơi)' : game.status === 'cancelled' ? ' (Đã huỷ)' : ''}`)
    .setDescription(list || '_Chưa có người chơi_')
    .addFields(
      { name: '👥 Người chơi', value: `**${players.length}/${MAX_PLAYERS}** (tối thiểu ${MIN_PLAYERS})`, inline: true },
      { name: '👑 Chủ phòng', value: `<@${game.hostId}>`, inline: true },
      { name: '🎭 Đội hình dự kiến', value: roleBreakdownText(players.length), inline: false }
    )
    .setFooter({ text: 'Bấm Tham gia để vào • Khi bắt đầu bot sẽ tạo kênh riêng chỉ người chơi thấy được' });
  if (game.gameChannelId && game.gameChannelId !== game.channelId && game.status === 'active') {
    embed.addFields({ name: '🚪 Phòng chơi riêng', value: `<#${game.gameChannelId}>`, inline: false });
  }
  if (hasBanner) embed.setImage('attachment://werewolf-lobby.png');
  return embed;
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
  if (!game) return;
  const channel = await client.channels.fetch(game.channelId).catch(() => null);
  const message = channel?.messages && game.lobbyMessageId
    ? await channel.messages.fetch(game.lobbyMessageId).catch(() => null)
    : null;
  if (!message) return;

  const players = getPlayers(gameId);
  const profiles = await resolvePlayerProfiles(client, channel.guild, players);
  const hostName = profiles.get(game.hostId)?.name || 'Host';
  const bannerBuf = await art.renderLobbyBanner({
    gameId: game.id,
    hostName,
    playerCount: players.length,
    maxPlayers: MAX_PLAYERS,
    minPlayers: MIN_PLAYERS,
    playerNames: players.map((p) => profiles.get(p.userId)?.name || p.userId.slice(-4))
  });
  const files = bannerBuf ? [new AttachmentBuilder(bannerBuf, { name: 'werewolf-lobby.png' })] : [];
  await message.edit({
    embeds: [lobbyEmbed(game, { hasBanner: Boolean(bannerBuf) })],
    components: [lobbyControls(game, disabled)],
    files,
    attachments: []
  }).catch(() => {});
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
  const baseRoles = [
    ...Array(wolfCount).fill('wolf'),
    'seer',
    'guard'
  ];
  if (count >= 6) {
    baseRoles.push('witch', 'hunter');
  }
  const villagers = Math.max(0, count - baseRoles.length);
  return shuffle([
    ...baseRoles,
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

function requiredNightActors(alive) {
  return alive.filter((p) => {
    if (p.role === 'wolf' || p.role === 'seer' || p.role === 'guard') return true;
    if (p.role === 'witch' && (!p.witchSaveUsed || !p.witchPoisonUsed)) return true;
    return false;
  });
}

function targetMenu(game, actor, action, players, namesMap = new Map(), opts = {}) {
  const alive = players.filter((player) => player.alive);
  let candidates = alive.filter((player) => {
    if (action === 'protect') return true;
    if (action === 'kill') return player.role !== 'wolf' && player.userId !== actor.userId;
    return player.userId !== actor.userId;
  });

  if (action === 'protect' && opts.lastProtectedId) {
    const filtered = candidates.filter((c) => c.userId !== opts.lastProtectedId);
    if (filtered.length) candidates = filtered;
  }

  const options = candidates.slice(0, 23).map((player) => ({
    label: (namesMap.get(player.userId) || player.displayName || player.username || `Người chơi ${player.userId.slice(-4)}`).slice(0, 100),
    description: action === 'vote'
      ? 'Bỏ phiếu treo cổ người này'
      : action === 'poison'
        ? 'Hạ độc người này đêm nay'
        : action === 'aim'
          ? 'Ghim súng — sẽ bắn hạ nếu bạn bị loại'
          : 'Người chơi còn sống',
    value: player.userId
  }));

  if (action === 'vote') {
    options.push({
      label: '⏭️ Bỏ phiếu trống (Không treo ai)',
      description: 'Bỏ qua lượt vote hôm nay',
      value: 'skip'
    });
  } else if (action === 'poison') {
    options.push({
      label: '⏭️ Không dùng thuốc đêm nay',
      description: 'Giữ nguyên thuốc cho các đêm sau',
      value: 'skip'
    });
  }

  if (!options.length) {
    options.push({ label: '⏭️ Bỏ qua lượt này', description: 'Không có mục tiêu khả dụng', value: 'skip' });
  }

  const placeholder = action === 'vote'
    ? '⚖️ Chọn người bỏ phiếu treo cổ (hoặc Bỏ phiếu trống)...'
    : action === 'kill'
      ? '🐺 Ma Sói: chọn con mồi đêm nay...'
      : action === 'inspect'
        ? '🔮 Tiên Tri: chọn người để soi (chỉ 1 lần/đêm)...'
        : action === 'protect'
          ? '🛡️ Bảo Vệ: chọn người được che chắn đêm nay...'
          : action === 'poison'
            ? '☠️ Phù Thủy: chọn mục tiêu hạ độc (hoặc bỏ qua)...'
            : '🎯 Thợ Săn: chọn mục tiêu ghim súng...';

  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`werewolf:action:${game.id}:${game.round}:${game.phase}:${action}`)
      .setPlaceholder(placeholder)
      .addOptions(options)
  );
}

function buildPhaseControls(game) {
  const row = new ActionRowBuilder();
  row.addComponents(
    new ButtonBuilder()
      .setCustomId(`werewolf:myaction:${game.id}`)
      .setLabel(game.phase === 'night' ? 'Vai trò & Hành động' : 'Xem Thẻ Vai Trò')
      .setEmoji('🎭')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`werewolf:status:${game.id}`).setLabel('Trạng thái').setEmoji('📊').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`werewolf:force:${game.id}`).setLabel('Chốt lượt (Host)').setEmoji('⏭️').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`werewolf:stop:${game.id}`).setLabel('Huỷ ván').setEmoji('🛑').setStyle(ButtonStyle.Danger)
  );
  return row;
}

async function createPrivateGameChannel(guild, lobbyChannel, gameId, players) {
  try {
    const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
    if (!me || !me.permissions.has(PermissionFlagsBits.ManageChannels)) return null;

    const overwrites = [
      { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
      {
        id: me.id,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ManageChannels,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.AttachFiles,
          PermissionFlagsBits.ReadMessageHistory
        ]
      }
    ];
    for (const p of players) {
      overwrites.push({
        id: p.userId,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory
        ]
      });
    }

    const created = await guild.channels.create({
      name: `🐺-ma-soi-${gameId}`,
      type: ChannelType.GuildText,
      parent: lobbyChannel?.parentId || undefined,
      topic: `Phòng chơi Ma Sói #${gameId} — Chỉ người tham gia mới xem và chat được. Tự động xoá sau khi kết thúc.`,
      permissionOverwrites: overwrites
    });
    return created;
  } catch (err) {
    console.error(`[werewolf] Không thể tạo kênh riêng cho ván #${gameId}:`, err.message);
    return null;
  }
}

async function muteDeadPlayersInPrivateChannel(client, game, deadUserIds) {
  if (!deadUserIds.length || !game.gameChannelId || game.gameChannelId === game.channelId) return;
  const ch = await client.channels.fetch(game.gameChannelId).catch(() => null);
  if (!ch?.permissionOverwrites) return;
  for (const uid of deadUserIds) {
    await ch.permissionOverwrites.edit(uid, {
      ViewChannel: true,
      SendMessages: false
    }).catch(() => {});
  }
}

function schedulePrivateChannelDelete(client, game) {
  if (!game?.gameChannelId || game.gameChannelId === game.channelId) return;
  if (deleteTimers.has(game.gameChannelId)) return;
  const chId = game.gameChannelId;
  const timer = setTimeout(async () => {
    deleteTimers.delete(chId);
    try {
      const ch = await client.channels.fetch(chId).catch(() => null);
      if (ch) await ch.delete(`Ma Sói #${game.id} đã kết thúc`).catch(() => {});
    } catch { /* bỏ qua */ }
  }, CHANNEL_DELETE_DELAY_MS);
  if (timer.unref) timer.unref();
  deleteTimers.set(chId, timer);
}

async function sendNightBoard(client, game, introText = null, { headline = null } = {}) {
  const targetChId = getPlayChannelId(game);
  const channel = await client.channels.fetch(targetChId).catch(() => null);
  if (!channel?.send) return;
  const players = getPlayers(game.id);
  const alive = players.filter((p) => p.alive);
  const dead = players.filter((p) => !p.alive);
  const required = requiredNightActors(alive);

  const endsAt = schedulePhaseTimer(client, { ...game, phase: 'night' });
  const deadlineTs = Math.floor(endsAt / 1000);

  const bannerBuf = await art.renderPhaseBanner({
    phase: 'night',
    round: game.round,
    gameId: game.id,
    aliveCount: alive.length,
    deadCount: dead.length,
    headline: headline || 'Cả ngôi làng chìm vào giấc ngủ sâu...',
    subline: `${required.length} vai trò đặc biệt đang hành động bí mật trong màn đêm!`
  });
  const files = bannerBuf ? [new AttachmentBuilder(bannerBuf, { name: 'werewolf-night.png' })] : [];

  const embed = new EmbedBuilder()
    .setColor(0x1e1b4b)
    .setTitle(`🌙 Ma Sói #${game.id} · Đêm ${game.round}`)
    .setDescription([
      introText,
      `Cả làng đang ngủ say. Các vai trò đặc biệt (**${required.length} người**) hãy bấm **🎭 Vai trò & Hành động** bên dưới để nhận thẻ vai trò & thực hiện kỹ năng!`,
      `⏱️ **Tự động chuyển pha:** <t:${deadlineTs}:R>`,
      '',
      `💚 **Còn sống (${alive.length}):** ${alive.map((p) => `<@${p.userId}>`).join(', ')}`,
      dead.length ? `💀 **Đã loại (${dead.length}):** ${dead.map((p) => `<@${p.userId}>`).join(', ')}` : null
    ].filter((x) => x !== null).join('\n'))
    .setFooter({ text: 'Đêm tự kết thúc ngay khi các vai trò hành động xong hoặc hết giờ' });

  if (bannerBuf) embed.setImage('attachment://werewolf-night.png');

  await channel.send({
    embeds: [embed],
    files,
    components: [buildPhaseControls({ ...game, phase: 'night' })],
    allowedMentions: { parse: [] }
  });
}

async function sendDayBoard(client, game, introText = null, { headline = null } = {}) {
  const targetChId = getPlayChannelId(game);
  const channel = await client.channels.fetch(targetChId).catch(() => null);
  if (!channel?.send) return;
  const players = getPlayers(game.id);
  const alive = players.filter((player) => player.alive);
  const dead = players.filter((player) => !player.alive);
  const profiles = await resolvePlayerProfiles(client, channel.guild, alive);
  const namesMap = namesMapFromProfiles(profiles);

  const endsAt = schedulePhaseTimer(client, { ...game, phase: 'day' });
  const deadlineTs = Math.floor(endsAt / 1000);

  const bannerBuf = await art.renderPhaseBanner({
    phase: 'day',
    round: game.round,
    gameId: game.id,
    aliveCount: alive.length,
    deadCount: dead.length,
    headline: headline || 'Bình minh trở lại — ai là Ma Sói ẩn náu?',
    subline: 'Thảo luận tìm ra kẻ đáng ngờ và bỏ phiếu treo cổ ngay bên dưới!'
  });
  const files = bannerBuf ? [new AttachmentBuilder(bannerBuf, { name: 'werewolf-day.png' })] : [];

  const embed = new EmbedBuilder()
    .setColor(0xf59e0b)
    .setTitle(`☀️ Ma Sói #${game.id} · Ngày ${game.round}`)
    .setDescription([
      introText,
      'Mọi người còn sống hãy thảo luận và chọn người nghi ngờ (hoặc **Bỏ phiếu trống**) ở menu bên dưới.',
      `⏱️ **Tự động chốt phiếu:** <t:${deadlineTs}:R>`,
      '',
      `💚 **Còn sống (${alive.length}):** ${alive.map((p) => `<@${p.userId}>`).join(', ')}`,
      dead.length ? `💀 **Đã loại (${dead.length}):** ${dead.map((p) => `<@${p.userId}>`).join(', ')}` : null
    ].filter((x) => x !== null).join('\n'))
    .setFooter({ text: 'Tự công bố khi mọi người còn sống đã bỏ phiếu hoặc hết thời gian' });

  if (bannerBuf) embed.setImage('attachment://werewolf-day.png');

  await channel.send({
    embeds: [embed],
    files,
    components: [
      targetMenu({ ...game, phase: 'day' }, { userId: '' }, 'vote', alive, namesMap),
      buildPhaseControls({ ...game, phase: 'day' })
    ],
    allowedMentions: { parse: [] }
  });
}

async function sendEliminationSpotlights(client, game, deaths, fromPhase) {
  if (!deaths || !deaths.length) return;
  const targetChId = getPlayChannelId(game);
  const channel = await client.channels.fetch(targetChId).catch(() => null);
  if (!channel?.send) return;
  const profiles = await resolvePlayerProfiles(client, channel.guild, deaths.map((d) => d.player));

  for (const d of deaths) {
    const info = profiles.get(d.player.userId) || { name: `Người chơi ${d.player.userId.slice(-4)}`, avatarUrl: null };
    const png = await art.renderEliminationCard({
      username: info.name,
      avatarUrl: info.avatarUrl,
      role: d.player.role,
      causeText: d.causeText,
      round: game.round,
      phase: fromPhase
    });
    const files = png ? [new AttachmentBuilder(png, { name: 'werewolf-death.png' })] : [];
    const embed = new EmbedBuilder()
      .setColor(0xef4444)
      .setTitle(`💀 ${info.name} Đã Bị Loại!`)
      .setDescription(`${d.emoji} <@${d.player.userId}> — **${d.causeText}**\n🎭 Thân phận: **${ROLE_NAMES[d.player.role] || d.player.role}**`);
    if (png) embed.setImage('attachment://werewolf-death.png');
    await channel.send({ embeds: [embed], files, allowedMentions: { parse: [] } }).catch(() => {});
  }
}

async function announceRoles(client, gameId, winnerName) {
  clearPhaseTimer(gameId);
  const players = getPlayers(gameId);
  const game = db.prepare('SELECT * FROM werewolf_games WHERE id = ?').get(gameId);
  if (!game) return;
  const playChannel = await client.channels.fetch(getPlayChannelId(game)).catch(() => null);
  const lobbyChannel = game.gameChannelId && game.gameChannelId !== game.channelId
    ? await client.channels.fetch(game.channelId).catch(() => null)
    : null;

  const winSide = winnerName || winners(players);
  let rewardNote = '';
  try {
    const winningPlayers = players.filter((p) => (winSide === 'Ma Sói' ? p.role === 'wolf' : p.role !== 'wolf'));
    for (const p of winningPlayers) {
      eco.addCoins(game.guildId, p.userId, WIN_REWARD_COINS, 'minigame', `Thắng Ma Sói #${game.id}`, `ww:${game.id}:${p.userId}`);
    }
    if (winningPlayers.length) {
      rewardNote = `\n🪙 Mỗi thành viên phe thắng nhận **+${WIN_REWARD_COINS}** ${core.currency.emoji}!`;
    }
  } catch { /* bỏ qua nếu lỗi economy */ }

  const survivorsCount = players.filter((p) => p.alive).length;
  const winBuf = await art.renderVictoryBanner({
    gameId,
    winSide,
    totalPlayers: players.length,
    survivorsCount,
    rewardCoins: WIN_REWARD_COINS
  });

  const buildPayload = (isPrivateRoom) => {
    const files = winBuf ? [new AttachmentBuilder(winBuf, { name: 'werewolf-victory.png' })] : [];
    const deleteTs = Math.floor((Date.now() + CHANNEL_DELETE_DELAY_MS) / 1000);
    const embed = new EmbedBuilder()
      .setColor(winSide === 'Ma Sói' ? 0xef4444 : 0x22c55e)
      .setTitle(`🏁 Ván Ma Sói #${gameId} Kết Thúc — Phe ${winSide} Chiến Thắng!`)
      .setDescription([
        players.map((p) => `${p.alive ? '💚' : '💀'} <@${p.userId}> — **${ROLE_NAMES[p.role] || p.role}**`).join('\n'),
        rewardNote,
        isPrivateRoom ? `\n🗑️ Kênh riêng này sẽ tự động xoá <t:${deleteTs}:R>.` : null
      ].filter(Boolean).join('\n'));
    if (winBuf) embed.setImage('attachment://werewolf-victory.png');

    const components = isPrivateRoom
      ? [
          new ActionRowBuilder().addComponents(
            new ButtonBuilder()
              .setCustomId(`werewolf:delroom:${gameId}`)
              .setLabel('Xoá phòng ngay')
              .setEmoji('🗑️')
              .setStyle(ButtonStyle.Danger)
          )
        ]
      : [];
    return { embeds: [embed], files, components, allowedMentions: { parse: [] } };
  };

  const isSeparateRoom = Boolean(game.gameChannelId && game.gameChannelId !== game.channelId);
  if (playChannel?.send) {
    await playChannel.send(buildPayload(isSeparateRoom)).catch(() => {});
  }
  if (lobbyChannel?.send) {
    await lobbyChannel.send(buildPayload(false)).catch(() => {});
  }
  if (isSeparateRoom) {
    schedulePrivateChannelDelete(client, game);
  }
}

function tryResolve(gameId, { force = false } = {}) {
  return db.transaction(() => {
    const game = db.prepare('SELECT * FROM werewolf_games WHERE id = ?').get(gameId);
    if (!game || game.status !== 'active') return null;
    const players = getPlayers(game.id);
    const alive = players.filter((player) => player.alive);
    const requiredActors = game.phase === 'night' ? requiredNightActors(alive) : alive;

    const actions = db.prepare('SELECT * FROM werewolf_actions WHERE gameId = ? AND round = ? AND phase = ?')
      .all(game.id, game.round, game.phase);
    const actedIds = new Set(actions.map((a) => a.userId));
    const missingRequired = requiredActors.filter((p) => !actedIds.has(p.userId));
    if (!force && missingRequired.length > 0) return null;

    const deaths = []; // { player, cause, causeText, emoji }
    let savedByGuard = false;
    let savedByWitch = false;
    const newlyDeadSet = new Set();

    const markDead = (target, cause, causeText, emoji) => {
      if (!target || newlyDeadSet.has(target.userId) || !target.alive) return;
      newlyDeadSet.add(target.userId);
      db.prepare('UPDATE werewolf_players SET alive = 0 WHERE gameId = ? AND userId = ?').run(game.id, target.userId);
      deaths.push({ player: target, cause, causeText, emoji });
    };

    if (game.phase === 'night') {
      // 1. Wolf kill tally (tie-break randomly if wolves split votes!)
      const wolfVotes = new Map();
      for (const a of actions.filter((x) => x.action === 'kill' && x.targetId !== 'skip')) {
        wolfVotes.set(a.targetId, (wolfVotes.get(a.targetId) || 0) + 1);
      }
      const maxWolfVotes = Math.max(0, ...wolfVotes.values());
      const topWolfTargets = [...wolfVotes.entries()].filter(([, cnt]) => cnt === maxWolfVotes && maxWolfVotes > 0);
      let wolfTarget = null;
      if (topWolfTargets.length === 1) {
        wolfTarget = alive.find((p) => p.userId === topWolfTargets[0][0]) || null;
      } else if (topWolfTargets.length > 1) {
        const picked = topWolfTargets[Math.floor(Math.random() * topWolfTargets.length)][0];
        wolfTarget = alive.find((p) => p.userId === picked) || null;
      }

      const guardProtectId = actions.find((x) => x.action === 'protect')?.targetId || null;
      const witchSaveAction = actions.find((x) => x.action === 'save');
      const witchPoisonAction = actions.find((x) => x.action === 'poison' && x.targetId !== 'skip');

      if (wolfTarget) {
        if (wolfTarget.userId === guardProtectId) {
          savedByGuard = true;
        } else if (witchSaveAction) {
          savedByWitch = true;
          db.prepare('UPDATE werewolf_players SET witchSaveUsed = 1 WHERE gameId = ? AND userId = ?')
            .run(game.id, witchSaveAction.userId);
        } else {
          markDead(wolfTarget, 'wolf', 'Bị bầy Ma Sói cắn trong đêm tối', '🐺');
        }
      }

      if (witchPoisonAction) {
        const poisonTarget = alive.find((p) => p.userId === witchPoisonAction.targetId);
        if (poisonTarget) {
          db.prepare('UPDATE werewolf_players SET witchPoisonUsed = 1 WHERE gameId = ? AND userId = ?')
            .run(game.id, witchPoisonAction.userId);
          markDead(poisonTarget, 'poison', 'Trúng Bình Độc bí ẩn của Phù Thủy', '☠️');
        }
      }
    } else {
      // Day phase lynch vote
      const votes = new Map();
      for (const a of actions.filter((x) => x.action === 'vote' && x.targetId !== 'skip')) {
        votes.set(a.targetId, (votes.get(a.targetId) || 0) + 1);
      }
      const highest = Math.max(0, ...votes.values());
      const selected = [...votes.entries()].filter(([, count]) => count === highest && highest > 0);
      if (selected.length === 1) {
        const target = alive.find((p) => p.userId === selected[0][0]);
        if (target) markDead(target, 'vote', `Bị cả làng bỏ phiếu treo cổ (${highest} phiếu)`, '⚖️');
      }
    }

    // Hunter revenge shot: if any newly dead player is a Hunter with an alive aimed target!
    for (const d of [...deaths]) {
      if (d.player.role === 'hunter' && d.player.hunterTargetId) {
        const revengeTarget = alive.find((p) => p.userId === d.player.hunterTargetId && !newlyDeadSet.has(p.userId));
        if (revengeTarget) {
          markDead(revengeTarget, 'hunter', `Bị Thợ Săn <@${d.player.userId}> kéo theo bằng phát súng cuối cùng!`, '🎯');
        }
      }
    }

    const eliminated = deaths[0]?.player || null;
    const winner = winners(getPlayers(game.id));
    const fromPhase = game.phase;
    const nextPhase = fromPhase === 'night' ? 'day' : 'night';
    const nextRound = fromPhase === 'night' ? game.round : game.round + 1;

    if (winner) {
      db.prepare("UPDATE werewolf_games SET phase = 'finished', status = 'finished', phaseEndsAt = NULL, updatedAt = ? WHERE id = ? AND status = 'active'")
        .run(Date.now(), game.id);
      return { game, fromPhase, eliminated, deaths, savedByGuard, savedByWitch, winner };
    }
    db.prepare("UPDATE werewolf_games SET phase = ?, round = ?, updatedAt = ? WHERE id = ? AND status = 'active' AND phase = ? AND round = ?")
      .run(nextPhase, nextRound, Date.now(), game.id, fromPhase, game.round);
    return {
      game: { ...game, phase: nextPhase, round: nextRound },
      fromPhase,
      eliminated,
      deaths,
      savedByGuard,
      savedByWitch,
      winner: null
    };
  })();
}

async function publishResolution(client, result, { timedOut = false } = {}) {
  clearPhaseTimer(result.game.id);
  const targetChId = getPlayChannelId(result.game);
  const channel = await client.channels.fetch(targetChId).catch(() => null);
  if (!channel?.send) return;

  const deaths = result.deaths || (result.eliminated ? [{ player: result.eliminated, cause: 'eliminated', causeText: 'Đã bị loại', emoji: '💀' }] : []);
  if (deaths.length) {
    await muteDeadPlayersInPrivateChannel(client, result.game, deaths.map((d) => d.player.userId));
    await sendEliminationSpotlights(client, result.game, deaths, result.fromPhase);
  }

  const timeNote = timedOut ? '⏱️ _Hết thời gian lượt — hệ thống tự chốt._\n' : '';
  const outcome = deaths.length
    ? deaths.map((d) => `${d.emoji} <@${d.player.userId}> (**${ROLE_NAMES[d.player.role] || d.player.role}**) — ${d.causeText}`).join('\n')
    : result.fromPhase === 'night'
      ? (result.savedByWitch || result.savedByGuard
          ? '🛡️ Đêm qua có phép màu bảo vệ — không ai bị loại!'
          : '🌙 Đêm qua yên bình, không ai bị loại.')
      : '⚖️ Phiếu hoà hoặc bỏ phiếu trống, không ai bị treo cổ.';

  const headline = deaths.length
    ? `${deaths.length} người đã ngã xuống sau ${result.fromPhase === 'night' ? 'đêm kinh hoàng' : 'phiên xử ban ngày'}!`
    : result.fromPhase === 'night'
      ? 'Đêm qua bình yên — không có thương vong!'
      : 'Không ai bị treo cổ hôm nay!';

  if (result.winner) {
    await channel.send({
      content: `${timeNote}${result.fromPhase === 'night' ? '☀️ **Đêm kết thúc.**' : '🌇 **Ngày kết thúc.**'}\n${outcome}`,
      allowedMentions: { parse: [] }
    }).catch(() => {});
    return announceRoles(client, result.game.id, result.winner);
  }

  if (result.game.phase === 'day') {
    return sendDayBoard(client, result.game, `${timeNote}☀️ **Ngày ${result.game.round} bắt đầu.**\n${outcome}`, { headline });
  }
  return sendNightBoard(client, result.game, `${timeNote}🌙 **Đêm ${result.game.round} bắt đầu.**\n${outcome}`, { headline });
}

async function startLobby(interaction, client, game) {
  if (game.hostId !== interaction.user.id && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    return safeReply(interaction, { content: '❌ Chỉ chủ phòng (Host) hoặc Quản trị viên mới bắt đầu được.', flags: MessageFlags.Ephemeral });
  }
  const claimed = db.prepare(`UPDATE werewolf_games SET startedAt = ?, updatedAt = ?
    WHERE id = ? AND status = 'lobby' AND startedAt IS NULL`).run(Date.now(), Date.now(), game.id).changes;
  if (!claimed) return safeReply(interaction, { content: '⏳ Lobby đang bắt đầu hoặc đã đóng.', flags: MessageFlags.Ephemeral });

  const players = getPlayers(game.id);
  if (players.length < MIN_PLAYERS) {
    db.prepare('UPDATE werewolf_games SET startedAt = NULL WHERE id = ?').run(game.id);
    return safeReply(interaction, { content: `❌ Cần ít nhất **${MIN_PLAYERS}** người (hiện có ${players.length}).`, flags: MessageFlags.Ephemeral });
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  // Tạo kênh chơi riêng tư (nếu bot có quyền ManageChannels)
  const lobbyChannel = await client.channels.fetch(game.channelId).catch(() => interaction.channel);
  const privateChannel = await createPrivateGameChannel(interaction.guild, lobbyChannel, game.id, players);
  const gameChannelId = privateChannel ? privateChannel.id : game.channelId;

  const roles = assignRoles(players.length);
  const now = Date.now();
  db.transaction(() => {
    const updateRole = db.prepare('UPDATE werewolf_players SET role = ? WHERE gameId = ? AND userId = ?');
    for (let index = 0; index < players.length; index++) {
      updateRole.run(roles[index], game.id, players[index].userId);
    }
    db.prepare(`UPDATE werewolf_games SET status = 'active', phase = 'night', round = 1, gameChannelId = ?, startedAt = ?, updatedAt = ?
      WHERE id = ? AND status = 'lobby'`).run(gameChannelId, now, now, game.id);
  })();

  const activeGame = db.prepare('SELECT * FROM werewolf_games WHERE id = ?').get(game.id);
  await updateLobby(client, game.id, true);

  if (privateChannel) {
    await privateChannel.send({
      content: `🐺 **Chào mừng đến phòng Ma Sói #${game.id}!**\n${players.map((p) => `<@${p.userId}>`).join(' ')}\n> 🔒 Chỉ những người tham gia mới xem và chat được tại đây. Kênh sẽ tự động xoá sau khi ván kết thúc.`,
      allowedMentions: { users: players.map((p) => p.userId) }
    }).catch(() => {});
  }

  await sendNightBoard(client, activeGame, '🐺 **Ván Ma Sói chính thức bắt đầu!** Mọi người hãy bấm **🎭 Vai trò & Hành động** để xem thẻ vai trò bí mật của mình.', {
    headline: 'Ván Ma Sói chính thức khai màn!'
  });

  return safeReply(interaction, {
    content: privateChannel
      ? `✅ Ván Ma Sói **#${game.id}** đã bắt đầu trong phòng riêng <#${privateChannel.id}>!`
      : `✅ Ván Ma Sói **#${game.id}** đã bắt đầu ngay tại kênh này! (Cấp quyền \`Manage Channels\` cho bot để tự tạo kênh riêng tư cho mỗi ván)`,
    flags: MessageFlags.Ephemeral
  });
}

async function createLobbyInChannel(interaction) {
  const settings = getSettings(interaction.guild.id);
  if (settings && interaction.channelId !== settings.channelId) {
    return safeReply(interaction, { content: `Hãy tạo lobby Ma Sói trong <#${settings.channelId}>.`, flags: MessageFlags.Ephemeral });
  }
  const existingUserGame = getUserActiveGame(interaction.guild.id, interaction.user.id);
  if (existingUserGame) {
    return safeReply(interaction, {
      content: `⚠️ Bạn đang tham gia ván Ma Sói **#${existingUserGame.id}** tại <#${getPlayChannelId(existingUserGame)}>. Hãy hoàn thành hoặc rời ván đó trước!`,
      flags: MessageFlags.Ephemeral
    });
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  let gameId;
  try {
    gameId = db.prepare(`INSERT INTO werewolf_games (guildId, channelId, hostId, createdAt, updatedAt)
      VALUES (?, ?, ?, ?, ?)`).run(interaction.guild.id, interaction.channelId, interaction.user.id, Date.now(), Date.now()).lastInsertRowid;
  } catch {
    return safeReply(interaction, {
      content: '⚠️ Kênh này đang có một lobby/ván Ma Sói chưa kết thúc! Bạn có thể bấm **Tham gia** ở lobby cũ hoặc nhờ Host/Quản trị dùng `/werewolf end` để đóng ván cũ.',
      flags: MessageFlags.Ephemeral
    });
  }

  db.prepare('INSERT INTO werewolf_players (gameId, userId, role, joinedAt) VALUES (?, ?, ?, ?)').run(gameId, interaction.user.id, 'pending', Date.now());
  const game = db.prepare('SELECT * FROM werewolf_games WHERE id = ?').get(gameId);
  const hostName = interaction.member?.displayName || interaction.user.globalName || interaction.user.username;

  const bannerBuf = await art.renderLobbyBanner({
    gameId,
    hostName,
    playerCount: 1,
    maxPlayers: MAX_PLAYERS,
    minPlayers: MIN_PLAYERS,
    playerNames: [hostName]
  });
  const files = bannerBuf ? [new AttachmentBuilder(bannerBuf, { name: 'werewolf-lobby.png' })] : [];

  let message;
  try {
    message = await interaction.channel.send({
      embeds: [lobbyEmbed(game, { hasBanner: Boolean(bannerBuf) })],
      components: [lobbyControls(game)],
      files,
      allowedMentions: { parse: [] }
    });
  } catch (error) {
    db.prepare("UPDATE werewolf_games SET status = 'cancelled', phase = 'finished', updatedAt = ? WHERE id = ? AND status = 'lobby'")
      .run(Date.now(), gameId);
    console.error('Không thể đăng lobby Ma Sói:', error.message);
    return safeReply(interaction, { content: '❌ Không thể đăng lobby trong kênh này. Hãy kiểm tra quyền gửi tin, đính kèm ảnh và embed của bot.', flags: MessageFlags.Ephemeral });
  }
  db.prepare('UPDATE werewolf_games SET lobbyMessageId = ? WHERE id = ?').run(message.id, gameId);
  return safeReply(interaction, { content: `✅ Lobby Ma Sói **#${gameId}** đã tạo! Kêu gọi ít nhất **${MIN_PLAYERS} người** bấm **Tham gia** nhé.`, flags: MessageFlags.Ephemeral });
}

async function handlePersonalNightAction(interaction, client, gameId) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const game = db.prepare('SELECT * FROM werewolf_games WHERE id = ?').get(gameId);
  if (!game || game.status !== 'active') {
    return safeReply(interaction, { content: 'ℹ️ Ván Ma Sói này đã kết thúc hoặc bị huỷ.', flags: MessageFlags.Ephemeral });
  }
  const players = getPlayers(gameId);
  const player = players.find((p) => p.userId === interaction.user.id);
  if (!player) {
    return safeReply(interaction, { content: '👀 Bạn không tham gia ván Ma Sói này.', flags: MessageFlags.Ephemeral });
  }

  const alive = players.filter((p) => p.alive);
  const wolves = alive.filter((p) => p.role === 'wolf');
  const mates = player.role === 'wolf' && wolves.length > 1
    ? `Sói cùng phe: ${wolves.filter((w) => w.userId !== player.userId).map((w) => `<@${w.userId}>`).join(', ')}`
    : '';

  const curActions = db.prepare('SELECT * FROM werewolf_actions WHERE gameId = ? AND round = ? AND phase = ?')
    .all(game.id, game.round, game.phase);
  const myCurAction = curActions.find((a) => a.userId === player.userId);

  let extraCardNote = `Đêm/Ngày ${game.round} • Giữ bí mật vai trò này!`;
  let wolfCoordLine = '';
  if (player.role === 'wolf' && game.phase === 'night') {
    const wolfPicks = curActions.filter((a) => a.action === 'kill');
    if (wolfPicks.length) {
      wolfCoordLine = `\n🎯 **Đồng bọn Sói đã chọn:** ${wolfPicks.map((a) => `<@${a.userId}> → <@${a.targetId}>`).join(' · ')}`;
    }
  }
  if (player.role === 'witch') {
    extraCardNote = `Bình Cứu: ${player.witchSaveUsed ? 'Đã dùng' : 'Còn 1'} • Bình Độc: ${player.witchPoisonUsed ? 'Đã dùng' : 'Còn 1'}`;
  } else if (player.role === 'hunter') {
    extraCardNote = player.hunterTargetId ? 'Đã ghim mục tiêu trong tầm ngắm!' : 'Chưa ghim mục tiêu — hãy chọn mục tiêu!';
  }

  const displayName = interaction.member?.displayName || interaction.user.globalName || interaction.user.username;
  const avatarUrl = interaction.member?.displayAvatarURL?.({ extension: 'png', size: 256 }) || interaction.user.displayAvatarURL?.({ extension: 'png', size: 256 });
  const cardBuf = await art.renderRoleCard({
    role: player.role,
    username: displayName,
    avatarUrl,
    round: game.round,
    alive: Boolean(player.alive),
    extraNote: extraCardNote
  });
  const files = cardBuf ? [new AttachmentBuilder(cardBuf, { name: 'werewolf-role.png' })] : [];

  const roleEmbed = new EmbedBuilder()
    .setColor(player.role === 'wolf' ? 0xef4444 : 0x7c3aed)
    .setTitle(`🎭 Thẻ Vai Trò Bí Mật • ${ROLE_NAMES[player.role] || player.role}`)
    .setDescription([
      ROLE_DESCRIPTIONS[player.role] || '',
      mates ? `🐺 **${mates}**` : null,
      wolfCoordLine || null,
      `📌 **Trạng thái:** ${player.alive ? '💚 Còn sống' : '💀 Đã bị loại (chỉ xem được kênh, không thể chat)'}`,
      player.role === 'hunter' && player.hunterTargetId ? `🎯 **Đang ghim mục tiêu:** <@${player.hunterTargetId}>` : null
    ].filter(Boolean).join('\n'));
  if (cardBuf) roleEmbed.setImage('attachment://werewolf-role.png');

  if (!player.alive) {
    return safeReply(interaction, { embeds: [roleEmbed], files, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  }

  const profiles = await resolvePlayerProfiles(client, interaction.guild, alive);
  const namesMap = namesMapFromProfiles(profiles);
  const components = [];

  if (player.role === 'hunter') {
    components.push(targetMenu(game, player, 'aim', players, namesMap));
    return safeReply(interaction, {
      content: game.phase === 'day'
        ? '🎯 Bạn có thể đổi mục tiêu ghim súng bên dưới, và nhớ bỏ phiếu ở kênh chính!'
        : '🌙 **Đêm ' + game.round + ':** Bạn có thể ghim sẵn 1 mục tiêu bên dưới (nếu bạn bị loại, mục tiêu đó sẽ bị bắn hạ cùng bạn!).',
      embeds: [roleEmbed],
      files,
      components,
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] }
    });
  }

  if (game.phase !== 'night') {
    return safeReply(interaction, {
      content: '☀️ Hiện đang là **ban ngày** — hãy thảo luận và bỏ phiếu trực tiếp ở menu ngoài kênh!',
      embeds: [roleEmbed],
      files,
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] }
    });
  }

  if (player.role === 'villager') {
    return safeReply(interaction, {
      content: '😴 Bạn là **Dân Làng** — hãy ngủ ngon chờ trời sáng để suy luận và bỏ phiếu!',
      embeds: [roleEmbed],
      files,
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] }
    });
  }

  if (player.role === 'seer' && myCurAction) {
    return safeReply(interaction, {
      content: `✅ Đêm **${game.round}** bạn đã soi <@${myCurAction.targetId}> rồi (mỗi đêm chỉ được soi 1 người). Hãy chờ trời sáng!`,
      embeds: [roleEmbed],
      files,
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] }
    });
  }

  if (player.role === 'witch') {
    const btnRow = new ActionRowBuilder();
    if (!player.witchSaveUsed) {
      btnRow.addComponents(
        new ButtonBuilder()
          .setCustomId(`werewolf:witchsave:${game.id}:${game.round}`)
          .setLabel('Dùng Bình Cứu đêm nay')
          .setEmoji('💚')
          .setStyle(ButtonStyle.Success)
      );
    }
    btnRow.addComponents(
      new ButtonBuilder()
        .setCustomId(`werewolf:witchskip:${game.id}:${game.round}`)
        .setLabel('Không dùng thuốc đêm nay')
        .setEmoji('⏭️')
        .setStyle(ButtonStyle.Secondary)
    );
    components.push(btnRow);
    if (!player.witchPoisonUsed) {
      components.push(targetMenu(game, player, 'poison', players, namesMap));
    }
    return safeReply(interaction, {
      content: `🌙 **Đêm ${game.round}:** Chọn dùng **Bình Cứu** (cứu nạn nhân Sói cắn), **Bình Độc** (chọn mục tiêu bên dưới) hoặc **Bỏ qua**:`,
      embeds: [roleEmbed],
      files,
      components,
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] }
    });
  }

  const action = player.role === 'wolf' ? 'kill' : player.role === 'seer' ? 'inspect' : 'protect';
  let lastProtectedId = null;
  if (action === 'protect' && game.round > 1) {
    lastProtectedId = db.prepare(`SELECT targetId FROM werewolf_actions WHERE gameId = ? AND round = ? AND phase = 'night' AND userId = ? AND action = 'protect'`)
      .get(game.id, game.round - 1, player.userId)?.targetId || null;
  }

  components.push(targetMenu(game, player, action, players, namesMap, { lastProtectedId }));
  return safeReply(interaction, {
    content: `🌙 **Đêm ${game.round}:** Chọn mục tiêu của bạn ở menu bên dưới${lastProtectedId ? ` (đêm trước bạn đã bảo vệ <@${lastProtectedId}> nên không chọn lại được)` : ''}:`,
    embeds: [roleEmbed],
    files,
    components,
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
  const required = game.phase === 'night' ? requiredNightActors(alive) : alive;
  const waiting = required.filter((p) => !actedSet.has(p.userId));

  const fields = [
    { name: `💚 Còn sống (${alive.length})`, value: alive.map((p) => `<@${p.userId}>`).join(', ') || 'Không có', inline: false },
    { name: `💀 Đã loại (${dead.length})`, value: dead.map((p) => `<@${p.userId}>`).join(', ') || '_Chưa có_', inline: false }
  ];
  if (game.gameChannelId && game.gameChannelId !== game.channelId) {
    fields.push({ name: '🚪 Phòng chơi riêng', value: `<#${game.gameChannelId}>`, inline: true });
  }
  if (game.status === 'active') {
    fields.push({
      name: `⏳ Tiến độ lượt (${required.length - waiting.length}/${required.length})`,
      value: waiting.length
        ? `Đang chờ **${waiting.length}** người hoàn thành${game.phaseEndsAt ? ` · Tự chốt <t:${Math.floor(game.phaseEndsAt / 1000)}:R>` : ''}`
        : '✅ Đủ lượt, chuẩn bị chuyển pha!',
      inline: false
    });
  }

  return new EmbedBuilder()
    .setColor(game.phase === 'night' ? 0x1e1b4b : 0xf59e0b)
    .setTitle(`📊 Trạng Thái Ma Sói #${game.id} • ${game.status === 'lobby' ? 'Đang chờ trong Lobby' : `${game.phase === 'night' ? '🌙 Đêm' : '☀️ Ngày'} ${game.round}`}`)
    .addFields(fields);
}

async function forceCancelGame(client, game, { deletePrivateNow = false } = {}) {
  clearPhaseTimer(game.id);
  db.prepare("UPDATE werewolf_games SET status = 'cancelled', phase = 'finished', phaseEndsAt = NULL, updatedAt = ? WHERE id = ?").run(Date.now(), game.id);
  await updateLobby(client, game.id, true);
  if (game.gameChannelId && game.gameChannelId !== game.channelId) {
    if (deletePrivateNow) {
      const ch = await client.channels.fetch(game.gameChannelId).catch(() => null);
      if (ch) await ch.delete(`Ma Sói #${game.id} bị huỷ`).catch(() => {});
    } else {
      schedulePrivateChannelDelete(client, game);
    }
  }
}

async function cleanupStaleGames(client) {
  const stale = db.prepare("SELECT * FROM werewolf_games WHERE status IN ('lobby', 'active')").all();
  if (!stale.length) return 0;
  const now = Date.now();
  for (const g of stale) {
    db.prepare("UPDATE werewolf_games SET status = 'cancelled', phase = 'finished', phaseEndsAt = NULL, updatedAt = ? WHERE id = ?").run(now, g.id);
    if (g.gameChannelId && g.gameChannelId !== g.channelId) {
      const ch = await client.channels.fetch(g.gameChannelId).catch(() => null);
      if (ch) await ch.delete('Dọn phòng Ma Sói sau khi bot khởi động lại').catch(() => {});
    }
  }
  return stale.length;
}

async function handleWitchButton(interaction, client, mode, gameId, round) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const game = db.prepare('SELECT * FROM werewolf_games WHERE id = ?').get(gameId);
  if (!game || game.status !== 'active' || game.phase !== 'night' || game.round !== round) {
    return safeReply(interaction, { content: '⏳ Lượt đêm này đã kết thúc rồi.', flags: MessageFlags.Ephemeral });
  }
  const player = db.prepare("SELECT * FROM werewolf_players WHERE gameId = ? AND userId = ? AND alive = 1 AND role = 'witch'").get(gameId, interaction.user.id);
  if (!player) {
    return safeReply(interaction, { content: '❌ Bạn không phải Phù Thủy còn sống trong ván này.', flags: MessageFlags.Ephemeral });
  }
  if (mode === 'witchsave') {
    if (player.witchSaveUsed) {
      return safeReply(interaction, { content: '⚠️ Bạn đã dùng Bình Cứu ở đêm trước rồi!', flags: MessageFlags.Ephemeral });
    }
    db.prepare(`INSERT INTO werewolf_actions (gameId, round, phase, userId, action, targetId, createdAt)
      VALUES (?, ?, 'night', ?, 'save', 'victim', ?)
      ON CONFLICT (gameId, round, phase, userId) DO UPDATE SET action = 'save', targetId = 'victim', createdAt = excluded.createdAt`)
      .run(gameId, round, interaction.user.id, Date.now());
    await safeReply(interaction, { content: '💚 Bạn đã kích hoạt **Bình Cứu**! Nếu có ai bị Sói cắn đêm nay, người đó sẽ được hồi sinh.', flags: MessageFlags.Ephemeral });
  } else {
    db.prepare(`INSERT INTO werewolf_actions (gameId, round, phase, userId, action, targetId, createdAt)
      VALUES (?, ?, 'night', ?, 'skip', 'skip', ?)
      ON CONFLICT (gameId, round, phase, userId) DO UPDATE SET action = 'skip', targetId = 'skip', createdAt = excluded.createdAt`)
      .run(gameId, round, interaction.user.id, Date.now());
    await safeReply(interaction, { content: '⏭️ Bạn chọn giữ thuốc cho đêm sau.', flags: MessageFlags.Ephemeral });
  }

  const result = tryResolve(gameId);
  if (result) await publishResolution(client, result);
}

async function handleLobbyButton(interaction, client, action, gameId, extra) {
  const game = db.prepare('SELECT * FROM werewolf_games WHERE id = ?').get(gameId);
  if (action === 'myaction') return handlePersonalNightAction(interaction, client, gameId);
  if (action === 'witchsave' || action === 'witchskip') return handleWitchButton(interaction, client, action, gameId, Number(extra));

  if (action === 'delroom') {
    if (!game) return safeReply(interaction, { content: 'ℹ️ Không tìm thấy ván chơi này.', flags: MessageFlags.Ephemeral });
    if (game.hostId !== interaction.user.id && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return safeReply(interaction, { content: '❌ Chỉ Host hoặc Quản trị viên mới xoá phòng ngay được.', flags: MessageFlags.Ephemeral });
    }
    if (!game.gameChannelId || game.gameChannelId === game.channelId) {
      return safeReply(interaction, { content: 'ℹ️ Ván này không dùng phòng riêng.', flags: MessageFlags.Ephemeral });
    }
    const existingTimer = deleteTimers.get(game.gameChannelId);
    if (existingTimer) { clearTimeout(existingTimer); deleteTimers.delete(game.gameChannelId); }
    await safeReply(interaction, { content: '🗑️ Đang xoá phòng chơi...', flags: MessageFlags.Ephemeral });
    const ch = await client.channels.fetch(game.gameChannelId).catch(() => null);
    if (ch) await ch.delete(`Xoá phòng Ma Sói #${game.id} theo yêu cầu`).catch(() => {});
    return;
  }

  if (action === 'status') {
    if (!game) return safeReply(interaction, { content: 'Không tìm thấy ván chơi này.', flags: MessageFlags.Ephemeral });
    return safeReply(interaction, { embeds: [buildStatusSummary(game)], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  }

  if (action === 'force') {
    if (!game || game.status !== 'active') return safeReply(interaction, { content: 'Ván chơi không ở trạng thái đang diễn ra.', flags: MessageFlags.Ephemeral });
    if (game.hostId !== interaction.user.id && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return safeReply(interaction, { content: 'Chỉ Host hoặc Quản trị viên mới có thể chốt lượt nhanh.', flags: MessageFlags.Ephemeral });
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const res = tryResolve(gameId, { force: true });
    if (!res) return safeReply(interaction, { content: 'Không thể chốt lượt lúc này.', flags: MessageFlags.Ephemeral });
    await safeReply(interaction, { content: '⏭️ Host đã chốt lượt hiện tại!', flags: MessageFlags.Ephemeral });
    return publishResolution(client, res);
  }

  if (action === 'stop') {
    if (!game || !['lobby', 'active'].includes(game.status)) {
      return safeReply(interaction, { content: 'Ván chơi này đã kết thúc rồi.', flags: MessageFlags.Ephemeral });
    }
    if (game.hostId !== interaction.user.id && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return safeReply(interaction, { content: 'Chỉ Host hoặc Quản trị viên mới có thể huỷ ván.', flags: MessageFlags.Ephemeral });
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await forceCancelGame(client, game);
    const hasPrivate = Boolean(game.gameChannelId && game.gameChannelId !== game.channelId);
    const deleteNote = hasPrivate ? ` Phòng riêng sẽ tự xoá sau ${Math.round(CHANNEL_DELETE_DELAY_MS / 1000)} giây.` : '';
    await interaction.channel.send({
      content: `🛑 Ván Ma Sói **#${game.id}** đã được <@${interaction.user.id}> huỷ.${deleteNote}`,
      allowedMentions: { parse: [] }
    }).catch(() => {});
    return safeReply(interaction, { content: '✅ Đã huỷ ván Ma Sói.', flags: MessageFlags.Ephemeral });
  }

  if (!game || game.status !== 'lobby' || game.guildId !== interaction.guildId || game.channelId !== interaction.channelId) {
    return safeReply(interaction, { content: 'Lobby này đã đóng hoặc không thuộc kênh hiện tại.', flags: MessageFlags.Ephemeral });
  }
  const player = db.prepare('SELECT 1 FROM werewolf_players WHERE gameId = ? AND userId = ?').get(gameId, interaction.user.id);
  if (action === 'join') {
    if (player) return safeReply(interaction, { content: 'Bạn đã ở trong lobby rồi.', flags: MessageFlags.Ephemeral });
    const otherGame = getUserActiveGame(interaction.guildId, interaction.user.id);
    if (otherGame && otherGame.id !== gameId) {
      return safeReply(interaction, { content: `⚠️ Bạn đang tham gia ván Ma Sói #${otherGame.id} rồi.`, flags: MessageFlags.Ephemeral });
    }
    const count = db.prepare('SELECT COUNT(*) AS count FROM werewolf_players WHERE gameId = ?').get(gameId).count;
    if (count >= MAX_PLAYERS) return safeReply(interaction, { content: `Lobby đủ ${MAX_PLAYERS} người rồi.`, flags: MessageFlags.Ephemeral });
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    db.prepare('INSERT OR IGNORE INTO werewolf_players (gameId, userId, role, joinedAt) VALUES (?, ?, ?, ?)').run(gameId, interaction.user.id, 'pending', Date.now());
    await updateLobby(client, gameId);
    return safeReply(interaction, { content: `✅ Đã vào lobby #${gameId}!`, flags: MessageFlags.Ephemeral });
  }
  if (action === 'leave') {
    if (!player) return safeReply(interaction, { content: 'Bạn chưa ở trong lobby này.', flags: MessageFlags.Ephemeral });
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    db.prepare('DELETE FROM werewolf_players WHERE gameId = ? AND userId = ?').run(gameId, interaction.user.id);
    const remaining = getPlayers(gameId);
    if (!remaining.length) {
      await forceCancelGame(client, game);
      return safeReply(interaction, { content: '✅ Bạn đã rời và lobby đã đóng vì không còn ai.', flags: MessageFlags.Ephemeral });
    }
    if (game.hostId === interaction.user.id) {
      const nextHost = remaining[0].userId;
      db.prepare('UPDATE werewolf_games SET hostId = ?, updatedAt = ? WHERE id = ?').run(nextHost, Date.now(), gameId);
      await updateLobby(client, gameId);
      await interaction.channel.send({ content: `👑 <@${interaction.user.id}> đã rời lobby. Quyền chủ phòng Ma Sói **#${gameId}** được chuyển cho <@${nextHost}>!`, allowedMentions: { parse: [] } }).catch(() => {});
      return safeReply(interaction, { content: `✅ Đã rời lobby và chuyển quyền Host cho <@${nextHost}>.`, flags: MessageFlags.Ephemeral });
    }
    await updateLobby(client, gameId);
    return safeReply(interaction, { content: '✅ Đã rời lobby.', flags: MessageFlags.Ephemeral });
  }
  if (action === 'cancel') {
    if (game.hostId !== interaction.user.id && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return safeReply(interaction, { content: 'Chỉ chủ phòng mới được huỷ lobby.', flags: MessageFlags.Ephemeral });
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await forceCancelGame(client, game);
    return safeReply(interaction, { content: '✅ Lobby đã được huỷ.', flags: MessageFlags.Ephemeral });
  }
  if (action === 'start') return startLobby(interaction, client, game);
  return safeReply(interaction, { content: 'Thao tác lobby không hợp lệ.', flags: MessageFlags.Ephemeral });
}

async function handleAction(interaction, client, parts) {
  await interaction.deferReply({ flags: interaction.guild ? MessageFlags.Ephemeral : undefined });
  const [, , gameIdText, roundText, phase, action] = parts;
  const gameId = Number(gameIdText);
  const round = Number(roundText);
  const game = db.prepare('SELECT * FROM werewolf_games WHERE id = ?').get(gameId);
  if (!Number.isInteger(gameId) || !Number.isInteger(round) || !game || game.status !== 'active') {
    return safeReply(interaction, { content: '⏳ Ván chơi này đã kết thúc hoặc bị huỷ.', flags: interaction.guild ? MessageFlags.Ephemeral : undefined });
  }

  const player = db.prepare('SELECT * FROM werewolf_players WHERE gameId = ? AND userId = ? AND alive = 1').get(gameId, interaction.user.id);
  if (!player) {
    return safeReply(interaction, { content: '❌ Bạn không phải người chơi còn sống trong ván này.', flags: interaction.guild ? MessageFlags.Ephemeral : undefined });
  }

  // Hunter aim có thể đổi bất kỳ lúc nào trong ván
  if (action === 'aim') {
    if (player.role !== 'hunter') {
      return safeReply(interaction, { content: '❌ Chỉ Thợ Săn mới có thể ghim mục tiêu.', flags: MessageFlags.Ephemeral });
    }
    const targetId = interaction.values?.[0];
    if (targetId === 'skip') {
      db.prepare('UPDATE werewolf_players SET hunterTargetId = NULL WHERE gameId = ? AND userId = ?').run(gameId, interaction.user.id);
      return safeReply(interaction, { content: '🎯 Bạn đã bỏ ghim mục tiêu.', flags: MessageFlags.Ephemeral });
    }
    const target = db.prepare('SELECT * FROM werewolf_players WHERE gameId = ? AND userId = ? AND alive = 1').get(gameId, targetId);
    if (!target || targetId === interaction.user.id) {
      return safeReply(interaction, { content: '❌ Mục tiêu không hợp lệ.', flags: MessageFlags.Ephemeral });
    }
    db.prepare('UPDATE werewolf_players SET hunterTargetId = ? WHERE gameId = ? AND userId = ?').run(targetId, gameId, interaction.user.id);
    return safeReply(interaction, {
      content: `🎯 Đã ghim súng vào <@${targetId}>! Nếu bạn bị loại, bạn sẽ lập tức kéo họ đi cùng.`,
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] }
    });
  }

  if (game.phase !== phase || game.round !== round) {
    return safeReply(interaction, { content: '⏳ Hành động hoặc lượt này đã hết hạn.', flags: interaction.guild ? MessageFlags.Ephemeral : undefined });
  }

  const allowed = action === 'vote' ? phase === 'day'
    : phase === 'night' && (
      (action === 'kill' && player.role === 'wolf')
      || (action === 'inspect' && player.role === 'seer')
      || (action === 'protect' && player.role === 'guard')
      || (action === 'poison' && player.role === 'witch')
    );
  if (!allowed) {
    return safeReply(interaction, { content: '❌ Vai trò của bạn không có hành động này.', flags: interaction.guild ? MessageFlags.Ephemeral : undefined });
  }

  const targetId = interaction.values?.[0];
  if (targetId === 'skip' && (action === 'vote' || action === 'poison')) {
    const dbAction = action === 'vote' ? 'vote' : 'skip';
    db.prepare(`INSERT INTO werewolf_actions (gameId, round, phase, userId, action, targetId, createdAt)
      VALUES (?, ?, ?, ?, ?, 'skip', ?)
      ON CONFLICT (gameId, round, phase, userId) DO UPDATE SET action = excluded.action, targetId = 'skip', createdAt = excluded.createdAt`)
      .run(gameId, round, phase, interaction.user.id, dbAction, Date.now());
    await safeReply(interaction, {
      content: action === 'vote' ? '⏭️ Bạn đã chọn **bỏ phiếu trống** cho ngày hôm nay.' : '⏭️ Bạn chọn không dùng thuốc đêm nay.',
      flags: interaction.guild ? MessageFlags.Ephemeral : undefined
    });
  } else {
    const target = db.prepare('SELECT * FROM werewolf_players WHERE gameId = ? AND userId = ? AND alive = 1').get(gameId, targetId);
    if (!target) {
      return safeReply(interaction, { content: '❌ Mục tiêu không hợp lệ hoặc đã bị loại.', flags: interaction.guild ? MessageFlags.Ephemeral : undefined });
    }
    if (targetId === interaction.user.id && action !== 'protect') {
      return safeReply(interaction, {
        content: action === 'vote' ? '❌ Bạn không thể tự bỏ phiếu treo cổ chính mình!' : '❌ Bạn không thể chọn chính mình làm mục tiêu.',
        flags: interaction.guild ? MessageFlags.Ephemeral : undefined
      });
    }
    if (action === 'kill' && target.role === 'wolf') {
      return safeReply(interaction, { content: '❌ Không thể cắn đồng bọn Ma Sói cùng phe!', flags: MessageFlags.Ephemeral });
    }
    if (action === 'poison' && player.witchPoisonUsed) {
      return safeReply(interaction, { content: '⚠️ Bạn đã dùng Bình Độc trước đó rồi!', flags: MessageFlags.Ephemeral });
    }
    if (action === 'protect' && round > 1) {
      const prior = db.prepare(`SELECT targetId FROM werewolf_actions WHERE gameId = ? AND round = ? AND phase = 'night' AND userId = ? AND action = 'protect'`)
        .get(gameId, round - 1, interaction.user.id);
      if (prior?.targetId === targetId) {
        return safeReply(interaction, { content: '⚠️ Không thể bảo vệ cùng một người hai đêm liên tiếp.', flags: interaction.guild ? MessageFlags.Ephemeral : undefined });
      }
    }
    if (action === 'inspect') {
      const alreadyInspected = db.prepare(`SELECT targetId FROM werewolf_actions WHERE gameId = ? AND round = ? AND phase = 'night' AND userId = ?`)
        .get(gameId, round, interaction.user.id);
      if (alreadyInspected) {
        return safeReply(interaction, {
          content: `⚠️ Đêm ${round} bạn đã soi <@${alreadyInspected.targetId}> rồi — mỗi đêm chỉ được soi 1 người!`,
          flags: MessageFlags.Ephemeral,
          allowedMentions: { parse: [] }
        });
      }
    }

    db.prepare(`INSERT INTO werewolf_actions (gameId, round, phase, userId, action, targetId, createdAt)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (gameId, round, phase, userId) DO UPDATE SET action = excluded.action, targetId = excluded.targetId, createdAt = excluded.createdAt`)
      .run(gameId, round, phase, interaction.user.id, action, targetId, Date.now());

    if (action === 'inspect') {
      await safeReply(interaction, {
        content: `🔮 **Kết quả soi Đêm ${round}:** <@${targetId}> thuộc phe **${target.role === 'wolf' ? '🐺 Ma Sói' : '👨‍🌾 Dân Làng'}**.`,
        flags: interaction.guild ? MessageFlags.Ephemeral : undefined,
        allowedMentions: { parse: [] }
      });
    } else if (action === 'vote') {
      await safeReply(interaction, {
        content: `⚖️ Bạn đã bỏ phiếu treo cổ <@${targetId}>.`,
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] }
      });
    } else if (action === 'poison') {
      await safeReply(interaction, {
        content: `☠️ Bạn đã ném **Bình Độc** vào <@${targetId}>. Hiệu lực sẽ xảy ra khi bình minh lên!`,
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] }
      });
    } else {
      await safeReply(interaction, {
        content: `✅ Đã ghi nhận bí mật mục tiêu <@${targetId}>.`,
        flags: interaction.guild ? MessageFlags.Ephemeral : undefined,
        allowedMentions: { parse: [] }
      });
    }
  }

  const result = tryResolve(gameId);
  if (result) await publishResolution(client, result);
}

function rulesEmbed() {
  return new EmbedBuilder()
    .setColor(core.brandColor)
    .setTitle('📜 Luật Chơi Ma Sói 2.0 (Werewolf)')
    .setDescription([
      `• **Số người:** ${MIN_PLAYERS}–${MAX_PLAYERS} người (4–6: 1 Sói · 7–10: 2 Sói · 11+: 3 Sói; từ 6 người mở khoá thêm Phù Thủy & Thợ Săn).`,
      '• **Phòng chơi riêng:** Khi bắt đầu, bot tự tạo kênh riêng chỉ người chơi mới xem/chat được. Người bị loại chỉ xem (không chat để tránh lộ bài). Hết ván kênh tự xoá!',
      '• **Các vai trò:**',
      '  - 🐺 **Ma Sói:** Cắn 1 người mỗi đêm cùng đồng bọn.',
      '  - 🔮 **Tiên Tri:** Soi 1 người mỗi đêm xem phe Sói hay Dân (1 lần/đêm).',
      '  - 🛡️ **Bảo Vệ:** Bảo vệ 1 người khỏi bị cắn (không lặp lại 2 đêm liên tiếp).',
      '  - 🧪 **Phù Thủy:** 1 Bình Cứu (cứu nạn nhân Sói cắn) + 1 Bình Độc (hạ độc 1 người).',
      '  - 🎯 **Thợ Săn:** Ghim 1 mục tiêu — nếu bị loại sẽ bắn kéo mục tiêu đi cùng.',
      '  - 👨‍🌾 **Dân Làng:** Suy luận & bỏ phiếu treo cổ Ma Sói ban ngày.',
      `• **Đồng hồ tự chốt:** Đêm ${Math.round(NIGHT_DURATION_MS / 1000)}s · Ngày ${Math.round(DAY_DURATION_MS / 1000)}s — chống AFK kẹt game.`,
      `• **Phần thưởng:** Phe thắng nhận **+${WIN_REWARD_COINS}** ${core.currency.emoji}/người!`
    ].join('\n'));
}

async function handleInteraction(interaction, client) {
  if (!claimInteraction(interaction.id)) return true;
  if (interaction.isButton()) {
    const parts = interaction.customId.split(':');
    if (parts[0] !== 'werewolf') return false;
    if (parts[1] === 'open') return createLobbyInChannel(interaction);
    if (parts[1] === 'rules') return safeReply(interaction, { embeds: [rulesEmbed()], flags: MessageFlags.Ephemeral });
    return handleLobbyButton(interaction, client, parts[1], Number(parts[2]), parts[3]);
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
  ROLE_DESCRIPTIONS,
  buildSetupPanel,
  postSetupPanel,
  assignRoles,
  tryResolve,
  publishResolution,
  getActiveGameInChannel,
  buildStatusSummary,
  forceCancelGame,
  cleanupStaleGames,
  createLobbyInChannel,
  rulesEmbed,
  handleInteraction
};
