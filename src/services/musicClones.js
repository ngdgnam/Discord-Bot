'use strict';

/**
 * GZW Multi-Bot Music Clones Engine (Hệ Thống Phân Thân Nghe Nhạc Đa Phòng)
 * - Chạy chung trong 1 tiến trình Node.js duy nhất trên VPS (không cần VPS phụ!).
 * - Khi Bot Chính đang treo Voice 24/7 ở phòng A, nếu user ở phòng B gọi /music play:
 *   -> Bot Chính giữ nguyên phòng A (không mất voice, không đứt chuỗi thời gian!)
 *   -> Phân Thân #1 / #2 / #3 tự động bay vào phòng B phát nhạc qua Lavalink v4!
 * - Cấu hình dễ dàng trong .env:
 *   MUSIC_CLONE_TOKENS=token_clone_1,token_clone_2
 *   hoặc MUSIC_CLONE_TOKEN_1=..., MUSIC_CLONE_TOKEN_2=...
 * Bản quyền thuộc về HQMT • GZW Team
 */
const { Client, GatewayIntentBits, ActivityType, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const lavalinkSingleton = require('./lavalink');

const clones = []; // Array<CloneWorker>
let initialized = false;

function readCloneTokensFromEnv() {
  const raw = [];
  if (process.env.MUSIC_CLONE_TOKENS) {
    raw.push(...String(process.env.MUSIC_CLONE_TOKENS).split(/[\s,;]+/));
  }
  for (let i = 1; i <= 10; i++) {
    const t = process.env[`MUSIC_CLONE_TOKEN_${i}`];
    if (t) raw.push(String(t).trim());
  }
  const mainToken = String(process.env.DISCORD_TOKEN || '').trim();
  return [...new Set(raw.map((s) => s.trim()).filter((s) => s.length > 30 && s !== mainToken))];
}

function createCloneQueue(worker, guildId, textChannelId, voiceChannelId) {
  const state = {
    isClone: true,
    cloneIndex: worker.index,
    cloneTag: worker.client.user?.username || `GZW Music #${worker.index}`,
    guildId: String(guildId),
    textChannelId,
    voiceChannelId: String(voiceChannelId),
    current: null,
    queue: [],
    history: [],
    volume: 80,
    loopMode: 'off',
    autoplay: true,
    filter: 'off',
    paused: false,
    manualStop: false,
    skipRequested: false,
    trackSeekOffsetSec: 0,
    trackStartedAt: 0,
    pausedPositionSec: 0,
    idleTimer: null,
    aloneTimer: null
  };
  worker.queues.set(String(guildId), state);
  return state;
}

function getClonePositionSec(state) {
  if (!state || !state.current) return 0;
  if (state.paused) return Math.max(0, Math.floor(state.pausedPositionSec || 0));
  const elapsed = state.trackStartedAt ? Math.floor((Date.now() - state.trackStartedAt) / 1000) : 0;
  const pos = (state.trackSeekOffsetSec || 0) + Math.max(0, elapsed);
  return state.current.durationSec > 0 ? Math.min(state.current.durationSec, pos) : pos;
}

function buildCloneNowPlayingPayload(worker, guildId, mainClient) {
  const music = require('./music');
  const { gzwEmbed, GZW_COLORS } = require('./theme');
  const state = worker.queues.get(String(guildId));
  if (!state || !state.current) {
    return {
      embeds: [gzwEmbed(mainClient || worker.mainClient, {
        color: GZW_COLORS.night,
        section: `GZW Phân Thân #${worker.index}`,
        title: '🎵 Hiện không có bài hát nào đang phát',
        description: '> Dùng `/music play <tên bài hoặc link>` để bắt đầu phát nhạc!'
      })],
      components: []
    };
  }
  const t = state.current;
  const loopText = state.loopMode === 'track' ? '🔂 Lặp 1 bài' : state.loopMode === 'queue' ? '🔁 Lặp hàng chờ' : '➡️ Tắt';
  const filterMeta = music.AUDIO_FILTERS[state.filter || 'off'] || music.AUDIO_FILTERS.off;
  const posSec = getClonePositionSec(state);
  const nextTrack = state.queue[0];

  const embed = gzwEmbed(mainClient || worker.mainClient, {
    color: state.paused ? GZW_COLORS.warning : GZW_COLORS.primary,
    section: `GZW Phân Thân #${worker.index} • ${worker.client.user?.username || 'Music Clone'}`,
    title: `${state.paused ? '⏸️ Đang tạm dừng' : '🎶 Đang phát'} • ${t.title}`.slice(0, 250),
    thumbnail: t.thumbnail || true,
    description: [
      `> 🔗 **[Mở trên YouTube](${t.url})**`,
      `> 🎙️ **Phòng thoại:** <#${state.voiceChannelId}> • 🎤 **Kênh:** \`${t.author || 'YouTube'}\``,
      `> ${music.buildProgressBar(posSec, t.durationSec)}`
    ].join('\n'),
    fields: [
      { name: '⏱️ Thời lượng', value: `\`${t.durationText || 'LIVE'}\``, inline: true },
      { name: '🔊 Âm lượng', value: `\`${state.volume}%\``, inline: true },
      { name: '🔁 Lặp', value: `\`${loopText}\``, inline: true },
      { name: '🎛️ Hiệu ứng', value: `\`${filterMeta.emoji} ${filterMeta.label}\``, inline: true },
      { name: '📋 Hàng chờ', value: `\`${state.queue.length} bài\``, inline: true },
      { name: '♾️ Autoplay', value: state.autoplay ? '`🟢 Bật`' : '`⚫ Tắt`', inline: true },
      { name: '👤 Yêu cầu bởi', value: t.requesterId && t.requesterId !== '0' ? `<@${t.requesterId}>` : `\`${t.requesterTag || 'Autoplay'}\``, inline: true },
      ...(nextTrack ? [{ name: '⏭️ Tiếp theo', value: `**${nextTrack.title}** (\`${nextTrack.durationText}\`)`, inline: false }] : [])
    ],
    footer: `Phát qua Phân Thân #${worker.index} — Bot Chính giữ nguyên Voice 24/7 • HQMT • GZW Team`
  });

  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('music:prev').setEmoji('⏮️').setStyle(ButtonStyle.Secondary).setDisabled(state.history.length === 0),
    new ButtonBuilder().setCustomId('music:pause').setEmoji(state.paused ? '▶️' : '⏸️').setLabel(state.paused ? 'Tiếp tục' : 'Tạm dừng').setStyle(state.paused ? ButtonStyle.Success : ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('music:skip').setEmoji('⏭️').setLabel('Bỏ qua').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('music:stop').setEmoji('⏹️').setLabel('Dừng').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('music:loop').setEmoji('🔁').setLabel('Lặp').setStyle(state.loopMode === 'off' ? ButtonStyle.Secondary : ButtonStyle.Primary)
  );
  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('music:voldown').setEmoji('🔉').setLabel('-15%').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('music:volup').setEmoji('🔊').setLabel('+15%').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('music:shuffle').setEmoji('🔀').setLabel('Trộn').setStyle(ButtonStyle.Secondary).setDisabled(state.queue.length < 2),
    new ButtonBuilder().setCustomId('music:autoplay').setEmoji('♾️').setLabel('Autoplay').setStyle(state.autoplay ? ButtonStyle.Success : ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('music:queue').setEmoji('📜').setLabel('Hàng chờ').setStyle(ButtonStyle.Secondary)
  );
  return { embeds: [embed], components: [row1, row2] };
}

function buildCloneQueueEmbed(worker, guildId, mainClient, page = 1) {
  const music = require('./music');
  const { gzwEmbed, GZW_COLORS } = require('./theme');
  const state = worker.queues.get(String(guildId));
  if (!state || (!state.current && !state.queue.length)) {
    return gzwEmbed(mainClient || worker.mainClient, {
      color: GZW_COLORS.night,
      section: `GZW Phân Thân #${worker.index} • Hàng Chờ`,
      title: '📜 Hàng chờ đang trống',
      description: '> Dùng `/music play <tên bài hoặc link>` để thêm nhạc!'
    });
  }
  const perPage = 10;
  const totalPages = Math.max(1, Math.ceil(state.queue.length / perPage));
  const curPage = Math.max(1, Math.min(page, totalPages));
  const slice = state.queue.slice((curPage - 1) * perPage, curPage * perPage);
  const lines = slice.length
    ? slice.map((t, i) => `\`${(curPage - 1) * perPage + i + 1}.\` **[${t.title}](${t.url})** — \`${t.durationText}\` (<@${t.requesterId}>)`).join('\n')
    : '_Không có bài nào tiếp theo trong hàng chờ._';
  const totalSec = state.queue.reduce((s, t) => s + (t.durationSec || 0), state.current?.durationSec || 0);
  return gzwEmbed(mainClient || worker.mainClient, {
    color: GZW_COLORS.primary,
    section: `GZW Phân Thân #${worker.index} • Danh Sách Phát`,
    title: `📜 Hàng Chờ Phân Thân #${worker.index} (${state.queue.length} bài chờ)`,
    description: [
      state.current ? `🎶 **Đang phát:** [${state.current.title}](${state.current.url}) (\`${state.current.durationText}\`)` : null,
      '',
      lines
    ].filter((x) => x !== null).join('\n'),
    footer: `Trang ${curPage}/${totalPages} • Tổng: ${music.formatDuration(totalSec)} • HQMT • GZW Team`
  });
}

function togglePauseOnClone(worker, guildId) {
  const state = worker.queues.get(String(guildId));
  if (!state || !state.current) return null;
  if (state.paused) {
    worker.lavalink.setPaused(guildId, false).catch(() => {});
    state.paused = false;
    state.trackStartedAt = Date.now();
  } else {
    state.pausedPositionSec = getClonePositionSec(state);
    worker.lavalink.setPaused(guildId, true).catch(() => {});
    state.paused = true;
  }
  return state.paused;
}

async function skipOnClone(worker, guildId) {
  const state = worker.queues.get(String(guildId));
  if (!state || !state.current) return null;
  const skipped = state.current;
  state.skipRequested = true;
  if (state.loopMode === 'track') state.loopMode = 'off';
  await handleCloneTrackEnd(worker, state);
  return skipped;
}

async function previousOnClone(worker, guildId) {
  const state = worker.queues.get(String(guildId));
  if (!state || !state.history.length) return null;
  const prev = state.history.pop();
  if (state.current) state.queue.unshift(state.current);
  await playTrackOnClone(worker, state, prev);
  return prev;
}

function setVolumeOnClone(worker, guildId, vol) {
  const state = worker.queues.get(String(guildId));
  if (!state) return null;
  const clamped = Math.max(1, Math.min(150, Math.round(Number(vol) || 80)));
  state.volume = clamped;
  worker.lavalink.setVolume(guildId, clamped).catch(() => {});
  return clamped;
}

function cycleLoopOnClone(worker, guildId, explicitMode = null) {
  const state = worker.queues.get(String(guildId));
  if (!state) return null;
  if (explicitMode && ['off', 'track', 'queue'].includes(explicitMode)) {
    state.loopMode = explicitMode;
    return state.loopMode;
  }
  const order = ['off', 'track', 'queue'];
  state.loopMode = order[(order.indexOf(state.loopMode) + 1) % order.length];
  return state.loopMode;
}

function shuffleOnClone(worker, guildId) {
  const state = worker.queues.get(String(guildId));
  if (!state || state.queue.length < 2) return false;
  for (let i = state.queue.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [state.queue[i], state.queue[j]] = [state.queue[j], state.queue[i]];
  }
  return true;
}

async function seekOnClone(worker, guildId, seconds) {
  const state = worker.queues.get(String(guildId));
  if (!state || !state.current) return { ok: false, error: 'Không có bài hát nào đang phát.' };
  const target = Math.max(0, Math.floor(Number(seconds) || 0));
  if (state.current.durationSec > 0 && target >= state.current.durationSec) {
    return { ok: false, error: `Thời gian tua vượt quá độ dài bài hát (\`${state.current.durationText}\`).` };
  }
  await worker.lavalink.seek(guildId, target * 1000);
  state.trackSeekOffsetSec = target;
  state.trackStartedAt = Date.now();
  state.pausedPositionSec = target;
  return { ok: true, positionSec: target, track: state.current };
}

async function setFilterOnClone(worker, guildId, filterKey) {
  const music = require('./music');
  const state = worker.queues.get(String(guildId));
  if (!state || !state.current) return { ok: false, error: 'Không có bài hát nào đang phát.' };
  if (!music.AUDIO_FILTERS[filterKey]) return { ok: false, error: 'Hiệu ứng không hợp lệ.' };
  state.filter = filterKey;
  await worker.lavalink.setFilter(guildId, filterKey);
  return { ok: true, filter: music.AUDIO_FILTERS[filterKey], key: filterKey };
}

async function playTrackOnClone(worker, state, track, { startSec = 0, silent = false } = {}) {
  if (state.idleTimer) {
    clearTimeout(state.idleTimer);
    state.idleTimer = null;
  }
  const guild = worker.client.guilds.cache.get(state.guildId);
  if (!guild) throw new Error(`Phân thân #${worker.index} chưa có mặt trong server này.`);
  if (!worker.lavalink.isReady()) throw new Error(`Phân thân #${worker.index} đang kết nối máy chủ âm thanh Lavalink...`);

  const lvTrack = await worker.lavalink.loadTrackForGzw(track);
  if (!lvTrack?.encoded) throw new Error(`Không tìm thấy luồng âm thanh cho "${track.title}".`);

  state.current = track;
  state.paused = false;
  state.skipRequested = false;
  await worker.lavalink.playOnLavalink(guild, state.voiceChannelId, lvTrack.encoded, {
    positionMs: Math.max(0, Math.floor(startSec)) * 1000,
    volume: state.volume,
    paused: false
  });
  state.trackSeekOffsetSec = Math.max(0, Math.floor(startSec));
  state.trackStartedAt = Date.now();
  state.pausedPositionSec = state.trackSeekOffsetSec;

  if (!silent && worker.mainClient && state.textChannelId) {
    const ch = await worker.mainClient.channels.fetch(state.textChannelId).catch(() => null);
    if (ch?.isTextBased()) {
      await ch.send(buildCloneNowPlayingPayload(worker, state.guildId, worker.mainClient)).catch(() => {});
    }
  }
}

async function handleCloneTrackEnd(worker, state, { fromError = false } = {}) {
  if (state.manualStop) return;
  const finished = state.current;
  const wasSkip = state.skipRequested;
  state.skipRequested = false;

  if (finished) {
    if (state.loopMode === 'track' && !wasSkip && !fromError) {
      return playTrackOnClone(worker, state, finished, { startSec: 0, silent: true }).catch(() => {});
    }
    state.history.push(finished);
    if (state.history.length > 30) state.history.shift();
    if (state.loopMode === 'queue') state.queue.push(finished);
  }

  let attempts = 0;
  while (state.queue.length && attempts < 3) {
    const next = state.queue.shift();
    attempts++;
    try {
      await playTrackOnClone(worker, state, next);
      return;
    } catch { /* bỏ qua bài lỗi, sang bài tiếp */ }
  }

  if (state.autoplay && finished) {
    try {
      const music = require('./music');
      const pick = await music.findAutoplayTrack(finished, state.history, worker.lavalink);
      if (pick) {
        await playTrackOnClone(worker, state, {
          ...pick,
          requesterId: worker.client.user?.id || '0',
          requesterTag: `Autoplay (Phân Thân #${worker.index})`
        });
        return;
      }
    } catch { /* bỏ qua */ }
  }

  state.current = null;
  state.idleTimer = setTimeout(() => {
    stopCloneInGuild(worker, state.guildId).catch(() => {});
  }, 180_000);
  if (state.idleTimer.unref) state.idleTimer.unref();
}

async function stopCloneInGuild(worker, guildId) {
  const gid = String(guildId);
  const state = worker.queues.get(gid);
  if (state) {
    state.manualStop = true;
    if (state.idleTimer) clearTimeout(state.idleTimer);
    if (state.aloneTimer) clearTimeout(state.aloneTimer);
    worker.queues.delete(gid);
  }
  const guild = worker.client.guilds.cache.get(gid);
  await worker.lavalink.destroyPlayer(guild, gid).catch(() => {});
  return true;
}

async function startMusicClones(mainClient) {
  if (initialized) return clones.length;
  initialized = true;
  const tokens = readCloneTokensFromEnv();
  if (!tokens.length) return 0;

  console.log(`🧬 [GZW Phân Thân] Phát hiện ${tokens.length} token Phân Thân Music — đang khởi động...`);
  for (let i = 0; i < tokens.length; i++) {
    const idx = i + 1;
    const token = tokens[i];
    const cloneClient = new Client({
      intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates]
    });
    const lv = new lavalinkSingleton.GzwLavalinkManager();
    const worker = {
      index: idx,
      client: cloneClient,
      mainClient,
      lavalink: lv,
      queues: new Map(), // guildId -> CloneQueueState
      ready: false
    };
    clones.push(worker);

    lv.on('lavalinkEvent', (evt) => {
      const state = worker.queues.get(String(evt.guildId || ''));
      if (!state || state.manualStop) return;
      if (evt.type === 'TrackEndEvent') {
        const reason = String(evt.reason || '').toLowerCase();
        if (reason === 'replaced' || reason === 'stopped') return;
        handleCloneTrackEnd(worker, state, { fromError: reason === 'loadfailed' }).catch(() => {});
      }
    });

    cloneClient.once('clientReady', () => {
      worker.ready = true;
      lv.attach(cloneClient);
      try {
        cloneClient.user.setPresence({
          activities: [{ name: `🎵 Phân Thân GZW #${idx} • /music`, type: ActivityType.Listening }],
          status: 'online'
        });
      } catch { /* bỏ qua */ }
      console.log(`🧬 [GZW Phân Thân #${idx}] Đã online: ${cloneClient.user.tag} (${cloneClient.guilds.cache.size} servers)!`);
    });

    cloneClient.on('voiceStateUpdate', (oldS, newS) => {
      const g = newS?.guild || oldS?.guild;
      if (!g) return;
      const st = worker.queues.get(g.id);
      if (!st || st.manualStop) return;
      const meId = cloneClient.user?.id;
      if (meId && newS?.id === meId && !newS.channelId) {
        stopCloneInGuild(worker, g.id).catch(() => {});
        return;
      }
      let humans = 0;
      for (const vs of g.voiceStates?.cache?.values() || []) {
        if (String(vs.channelId) === String(st.voiceChannelId) && !vs.member?.user?.bot && vs.id !== meId) humans++;
      }
      if (humans === 0) {
        if (!st.aloneTimer) {
          st.aloneTimer = setTimeout(() => {
            const cur = worker.queues.get(g.id);
            if (!cur) return;
            let h = 0;
            for (const vs of g.voiceStates?.cache?.values() || []) {
              if (String(vs.channelId) === String(cur.voiceChannelId) && !vs.member?.user?.bot && vs.id !== meId) h++;
            }
            if (h === 0) stopCloneInGuild(worker, g.id).catch(() => {});
          }, 60_000);
          if (st.aloneTimer.unref) st.aloneTimer.unref();
        }
      } else if (st.aloneTimer) {
        clearTimeout(st.aloneTimer);
        st.aloneTimer = null;
      }
    });

    cloneClient.login(token).catch((err) => {
      console.error(`❌ [GZW Phân Thân #${idx}] Đăng nhập thất bại:`, err?.message || err);
    });
  }
  return tokens.length;
}

/**
 * Tìm Phân Thân đang phục vụ ĐÚNG kênh thoại đó (hoặc rảnh trong server đó).
 */
function findCloneInChannel(guildId, voiceChannelId) {
  const gid = String(guildId);
  const cid = String(voiceChannelId);
  return clones.find((w) => {
    if (!w.ready) return false;
    const st = w.queues.get(gid);
    return st && String(st.voiceChannelId) === cid;
  }) || null;
}

function findAvailableCloneForGuild(guildId, voiceChannelId) {
  const gid = String(guildId);
  const existing = findCloneInChannel(gid, voiceChannelId);
  if (existing) return existing;

  return clones.find((w) => {
    if (!w.ready || !w.lavalink.isReady()) return false;
    if (!w.client.guilds.cache.has(gid)) return false;
    const st = w.queues.get(gid);
    return !st || (!st.current && !st.queue.length);
  }) || null;
}

async function enqueueOnClone(worker, interaction, tracks, { mode = 'append' } = {}) {
  const gid = interaction.guildId;
  const vc = interaction.member?.voice?.channel;
  let state = worker.queues.get(gid);
  if (!state) state = createCloneQueue(worker, gid, interaction.channelId, vc.id);
  state.manualStop = false;
  state.voiceChannelId = vc.id;
  state.textChannelId = interaction.channelId;

  const wasIdle = !state.current;
  const first = tracks[0];
  const rest = tracks.slice(1);

  if (wasIdle || mode === 'playskip') {
    if (mode === 'playskip' && state.current) {
      state.history.push(state.current);
      state.skipRequested = true;
    }
    if (rest.length) {
      if (mode === 'playskip') state.queue.unshift(...rest);
      else state.queue.push(...rest);
    }
    await playTrackOnClone(worker, state, first);
    return {
      started: true,
      track: first,
      addedCount: tracks.length,
      cloneIndex: worker.index,
      cloneName: worker.client.user?.username || `Phân Thân #${worker.index}`
    };
  }

  if (mode === 'playtop') state.queue.unshift(...tracks);
  else state.queue.push(...tracks);
  return {
    started: false,
    track: first,
    addedCount: tracks.length,
    position: mode === 'playtop' ? 1 : state.queue.length - tracks.length + 1,
    cloneIndex: worker.index,
    cloneName: worker.client.user?.username || `Phân Thân #${worker.index}`
  };
}

function getCloneStatuses(guildId = null) {
  return clones.map((w) => {
    const id = w.client.user?.id || null;
    const inGuild = guildId ? w.client.guilds.cache.has(String(guildId)) : false;
    const st = guildId ? w.queues.get(String(guildId)) : null;
    return {
      index: w.index,
      ready: w.ready,
      lavalinkReady: w.lavalink.isReady(),
      id,
      tag: w.client.user?.tag || `Clone #${w.index} (đang kết nối...)`,
      guildCount: w.client.guilds.cache.size,
      inGuild,
      busy: Boolean(st?.current),
      voiceChannelId: st?.voiceChannelId || null,
      currentTitle: st?.current?.title || null,
      inviteUrl: id
        ? `https://discord.com/oauth2/authorize?client_id=${id}&permissions=36700160&scope=bot`
        : null
    };
  });
}

module.exports = {
  startMusicClones,
  readCloneTokensFromEnv,
  findCloneInChannel,
  findAvailableCloneForGuild,
  enqueueOnClone,
  stopCloneInGuild,
  playTrackOnClone,
  handleCloneTrackEnd,
  getClonePositionSec,
  buildCloneNowPlayingPayload,
  buildCloneQueueEmbed,
  togglePauseOnClone,
  skipOnClone,
  previousOnClone,
  setVolumeOnClone,
  cycleLoopOnClone,
  shuffleOnClone,
  seekOnClone,
  setFilterOnClone,
  getCloneStatuses
};
