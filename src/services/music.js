'use strict';

const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags
} = require('discord.js');
const { GZW_COLORS, gzwEmbed } = require('./theme');

let voiceLib = null;
let ytsLib = null;
let ytDlpBinReady = null;
let ytDlpInitPromise = null;

function ensureLibs() {
  if (!process.env.FFMPEG_PATH) {
    try {
      const ffmpegStatic = require('ffmpeg-static');
      if (ffmpegStatic) process.env.FFMPEG_PATH = ffmpegStatic;
    } catch { /* dùng ffmpeg hệ thống nếu có */ }
  }
  if (!voiceLib) voiceLib = require('@discordjs/voice');
  if (!ytsLib) ytsLib = require('yt-search');
  return { voice: voiceLib, yts: ytsLib };
}

function getYtDlpAssetName() {
  if (process.platform === 'win32') return 'yt-dlp.exe';
  if (process.platform === 'darwin') return 'yt-dlp_macos';
  return 'yt-dlp_linux';
}

function getYtDlpBinPath() {
  const binName = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
  return path.join(process.cwd(), 'data', 'bin', binName);
}

async function ensureYtDlpBin() {
  if (ytDlpBinReady && fs.existsSync(ytDlpBinReady)) return ytDlpBinReady;
  if (ytDlpInitPromise) return ytDlpInitPromise;

  ytDlpInitPromise = (async () => {
    const binPath = getYtDlpBinPath();
    if (!fs.existsSync(binPath)) {
      fs.mkdirSync(path.dirname(binPath), { recursive: true });
      const url = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${getYtDlpAssetName()}`;
      const res = await fetch(url, { redirect: 'follow' });
      if (!res.ok) {
        throw new Error(`Không tải được yt-dlp (${res.status} ${res.statusText})`);
      }
      const buf = Buffer.from(await res.arrayBuffer());
      const tmpPath = `${binPath}.tmp`;
      fs.writeFileSync(tmpPath, buf);
      fs.renameSync(tmpPath, binPath);
      if (process.platform !== 'win32') {
        try { fs.chmodSync(binPath, 0o755); } catch { /* bỏ qua */ }
      }
    }
    ytDlpBinReady = binPath;
    return binPath;
  })();

  try {
    return await ytDlpInitPromise;
  } finally {
    ytDlpInitPromise = null;
  }
}

function execYtDlpJson(binPath, url) {
  return new Promise((resolve, reject) => {
    execFile(binPath, [url, '--dump-single-json', '--no-playlist', '--no-warnings'], { maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(stderr || err.message));
      try { resolve(JSON.parse(stdout)); } catch (e) { reject(e); }
    });
  });
}

function killYtDlpProcess(state) {
  if (!state?.ytDlpProcess) return;
  try {
    if (!state.ytDlpProcess.killed) state.ytDlpProcess.kill('SIGKILL');
  } catch { /* bỏ qua */ }
  state.ytDlpProcess = null;
}

function extractYouTubeId(url) {
  const s = String(url || '').trim();
  const patterns = [
    /[?&]v=([a-zA-Z0-9_-]{11})/,
    /youtu\.be\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/(?:shorts|live|embed)\/([a-zA-Z0-9_-]{11})/
  ];
  for (const re of patterns) {
    const m = re.exec(s);
    if (m) return m[1];
  }
  return null;
}

const queues = new Map(); // guildId -> QueueState

function formatDuration(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  if (s === 0) return 'LIVE / 0:00';
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${mins}:${pad(secs)}`;
}

function getQueue(guildId) {
  return queues.get(guildId) || null;
}

function createQueueState(guildId, textChannelId, voiceChannelId) {
  const { voice } = ensureLibs();
  const player = voice.createAudioPlayer({
    behaviors: { noSubscriber: voice.NoSubscriberBehavior.Pause }
  });
  const state = {
    guildId,
    textChannelId,
    voiceChannelId,
    connection: null,
    player,
    resource: null,
    current: null,
    queue: [],
    history: [],
    volume: 80,
    loopMode: 'off', // 'off' | 'track' | 'queue'
    autoplay: false,
    paused: false,
    manualStop: false,
    reconnecting: false,
    ytDlpProcess: null,
    idleTimer: null,
    aloneTimer: null,
    nowPlayingMessageId: null,
    client: null
  };

  player.on(voice.AudioPlayerStatus.Idle, () => {
    handleTrackEnd(state).catch((err) => console.error('⚠️ [music-idle]', err.message));
  });

  player.on('error', (err) => {
    console.error('⚠️ [music-player]', err.message);
    handleTrackEnd(state).catch(() => {});
  });

  queues.set(guildId, state);
  return state;
}

function destroyQueue(guildId) {
  const state = queues.get(guildId);
  if (!state) return false;
  state.manualStop = true;
  if (state.idleTimer) clearTimeout(state.idleTimer);
  if (state.aloneTimer) clearTimeout(state.aloneTimer);
  killYtDlpProcess(state);
  try { state.player.stop(true); } catch { /* bỏ qua */ }
  try { state.connection?.destroy(); } catch { /* bỏ qua */ }
  queues.delete(guildId);
  return true;
}

async function resolveTracks(query, requester) {
  const { yts } = ensureLibs();
  const clean = String(query || '').trim();
  if (!clean) return [];

  const reqId = requester?.id || '0';
  const reqTag = requester?.username || requester?.tag || 'Member';

  // 1) YouTube Playlist URL
  const listMatch = /[?&]list=([a-zA-Z0-9_-]+)/.exec(clean);
  if (listMatch && /youtube\.com|youtu\.be/i.test(clean) && !/[?&]v=/.test(clean)) {
    const res = await yts({ listId: listMatch[1] });
    const videos = Array.isArray(res?.videos) ? res.videos.slice(0, 50) : [];
    return videos.map((v) => ({
      id: v.videoId,
      title: v.title || 'Unknown Track',
      url: `https://www.youtube.com/watch?v=${v.videoId}`,
      durationSec: Number(v.duration?.seconds) || 0,
      durationText: v.duration?.timestamp || formatDuration(v.duration?.seconds),
      thumbnail: v.thumbnail || null,
      author: v.author?.name || 'YouTube',
      requesterId: reqId,
      requesterTag: reqTag
    }));
  }

  // 2) Direct YouTube Video URL
  const videoId = extractYouTubeId(clean);
  if (videoId && /youtube\.com|youtu\.be/i.test(clean)) {
    try {
      const v = await yts({ videoId });
      if (v && v.videoId) {
        const sec = Number(v.seconds) || 0;
        return [{
          id: v.videoId,
          title: v.title || 'Unknown Track',
          url: v.url || `https://www.youtube.com/watch?v=${v.videoId}`,
          durationSec: sec,
          durationText: v.timestamp || formatDuration(sec),
          thumbnail: v.thumbnail || null,
          author: v.author?.name || 'YouTube',
          requesterId: reqId,
          requesterTag: reqTag
        }];
      }
    } catch { /* fallback sang yt-dlp bên dưới */ }

    const binPath = await ensureYtDlpBin();
    const d = await execYtDlpJson(binPath, clean);
    const sec = Number(d.duration) || 0;
    return [{
      id: d.id || videoId,
      title: d.title || 'Unknown Track',
      url: d.webpage_url || `https://www.youtube.com/watch?v=${videoId}`,
      durationSec: sec,
      durationText: formatDuration(sec),
      thumbnail: d.thumbnail || null,
      author: d.uploader || d.channel || 'YouTube',
      requesterId: reqId,
      requesterTag: reqTag
    }];
  }

  // 3) Keyword search
  const search = await yts(clean);
  const first = search?.videos?.[0];
  if (!first) return [];
  return [{
    id: first.videoId,
    title: first.title || 'Unknown Track',
    url: first.url,
    durationSec: Number(first.seconds) || 0,
    durationText: first.timestamp || formatDuration(first.seconds),
    thumbnail: first.thumbnail || null,
    author: first.author?.name || 'YouTube',
    requesterId: reqId,
    requesterTag: reqTag
  }];
}

async function searchTracks(query, limit = 5) {
  const { yts } = ensureLibs();
  const res = await yts(String(query || '').trim());
  return (res?.videos || []).slice(0, limit).map((v) => ({
    id: v.videoId,
    title: v.title || 'Unknown Track',
    url: v.url,
    durationSec: Number(v.seconds) || 0,
    durationText: v.timestamp || formatDuration(v.seconds),
    thumbnail: v.thumbnail || null,
    author: v.author?.name || 'YouTube'
  }));
}

async function playTrack(state, track) {
  const { voice } = ensureLibs();
  const binPath = await ensureYtDlpBin();
  if (state.idleTimer) {
    clearTimeout(state.idleTimer);
    state.idleTimer = null;
  }

  killYtDlpProcess(state);
  state.current = track;
  state.paused = false;

  const proc = spawn(binPath, [
    track.url,
    '-f', 'bestaudio/best',
    '--no-playlist',
    '--quiet',
    '--no-warnings',
    '-o', '-'
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  state.ytDlpProcess = proc;

  let stderrBuf = '';
  proc.stderr.on('data', (chunk) => {
    if (stderrBuf.length < 1024) stderrBuf += chunk.toString();
  });
  proc.on('error', (err) => {
    console.error('⚠️ [music-ytdlp]', err?.message || err);
  });
  proc.on('close', (code) => {
    if (state.ytDlpProcess === proc) state.ytDlpProcess = null;
    if (code && code !== 0 && !proc.killed && stderrBuf.trim()) {
      console.error('⚠️ [music-stream]', stderrBuf.trim().split('\n')[0]);
    }
  });
  proc.stdout.on('close', () => {
    if (!proc.killed) {
      try { proc.kill('SIGKILL'); } catch { /* bỏ qua */ }
    }
  });
  proc.stdout.on('error', (err) => {
    console.error('⚠️ [music-stream]', err?.message || err);
  });

  const resource = voice.createAudioResource(proc.stdout, {
    inputType: voice.StreamType.Arbitrary,
    inlineVolume: true
  });
  resource.volume?.setVolume(Math.max(0, Math.min(1.5, state.volume / 100)));
  state.resource = resource;
  state.player.play(resource);

  if (state.client && state.textChannelId) {
    const ch = await state.client.channels.fetch(state.textChannelId).catch(() => null);
    if (ch?.isTextBased()) {
      const payload = buildNowPlayingPayload(state.guildId, state.client);
      const sent = await ch.send(payload).catch(() => null);
      if (sent) state.nowPlayingMessageId = sent.id;
    }
  }
}

async function handleTrackEnd(state) {
  const finished = state.current;
  if (finished) {
    if (state.loopMode === 'track') {
      return playTrack(state, finished);
    }
    state.history.push(finished);
    if (state.history.length > 30) state.history.shift();
    if (state.loopMode === 'queue') {
      state.queue.push(finished);
    }
  }

  const next = state.queue.shift();
  if (next) {
    return playTrack(state, next);
  }

  // Autoplay: tìm bài liên quan nếu bật
  if (state.autoplay && finished) {
    try {
      const candidates = await searchTracks(`${finished.author} ${finished.title}`, 5);
      const historyIds = new Set(state.history.map((h) => h.id));
      const pick = candidates.find((c) => c.id !== finished.id && !historyIds.has(c.id)) || candidates[1];
      if (pick) {
        return playTrack(state, {
          ...pick,
          requesterId: state.client?.user?.id || '0',
          requesterTag: 'Autoplay'
        });
      }
    } catch { /* bỏ qua */ }
  }

  state.current = null;
  state.resource = null;
  state.idleTimer = setTimeout(() => {
    destroyQueue(state.guildId);
  }, 180_000);
  if (state.idleTimer.unref) state.idleTimer.unref();
}

function attachConnectionHandlers(voice, state, conn, guild) {
  conn.on(voice.VoiceConnectionStatus.Disconnected, async () => {
    if (state.manualStop) return;
    try {
      await Promise.race([
        voice.entersState(conn, voice.VoiceConnectionStatus.Signalling, 5_000),
        voice.entersState(conn, voice.VoiceConnectionStatus.Connecting, 5_000)
      ]);
      return; // Discord tự nối lại hoặc chuyển kênh thành công
    } catch {
      // Nếu vẫn đang phát nhạc và chưa bấm stop, tự động vào lại voice để không bị gián đoạn
      if (state.manualStop || !state.current || state.reconnecting) {
        if (!state.current) destroyQueue(state.guildId);
        return;
      }
      state.reconnecting = true;
      try {
        const rejoined = typeof conn.rejoin === 'function'
          && conn.rejoin({ channelId: state.voiceChannelId, selfDeaf: true, selfMute: false });
        if (!rejoined && guild) {
          const fresh = voice.joinVoiceChannel({
            channelId: state.voiceChannelId,
            guildId: state.guildId,
            adapterCreator: guild.voiceAdapterCreator,
            selfDeaf: true
          });
          fresh.subscribe(state.player);
          attachConnectionHandlers(voice, state, fresh, guild);
          state.connection = fresh;
        }
      } catch { /* bỏ qua, chờ voiceStateUpdate */ } finally {
        state.reconnecting = false;
      }
    }
  });
}

async function connectAndPlay(interaction, tracks) {
  const { voice } = ensureLibs();
  const vc = interaction.member?.voice?.channel;
  if (!vc) {
    return { error: '❌ Bạn cần vào một kênh thoại (Voice Channel) trước khi phát nhạc!' };
  }

  let state = getQueue(interaction.guildId);
  if (!state) {
    state = createQueueState(interaction.guildId, interaction.channelId, vc.id);
  }
  state.manualStop = false;
  state.voiceChannelId = vc.id;
  state.client = interaction.client;
  state.textChannelId = interaction.channelId;

  if (!state.connection || state.connection.state.status === voice.VoiceConnectionStatus.Destroyed) {
    const conn = voice.joinVoiceChannel({
      channelId: vc.id,
      guildId: interaction.guildId,
      adapterCreator: interaction.guild.voiceAdapterCreator,
      selfDeaf: true
    });
    conn.subscribe(state.player);
    attachConnectionHandlers(voice, state, conn, interaction.guild);
    state.connection = conn;
  }

  const wasIdle = !state.current;
  const first = tracks[0];
  const rest = tracks.slice(1);

  if (wasIdle) {
    state.queue.push(...rest);
    try {
      await playTrack(state, first);
    } catch (err) {
      state.current = null;
      state.resource = null;
      throw err;
    }
    return { started: true, track: first, addedCount: tracks.length };
  }

  state.queue.push(...tracks);
  return { started: false, track: first, addedCount: tracks.length, position: state.queue.length - tracks.length + 1 };
}

function buildNowPlayingPayload(guildId, client) {
  const state = getQueue(guildId);
  if (!state || !state.current) {
    const empty = gzwEmbed(client, {
      color: GZW_COLORS.night,
      section: 'Music System • DJ GZW',
      title: '🎵 Hiện không có bài hát nào đang phát',
      description: '> Dùng `/music play <tên bài hoặc link>` để bắt đầu phát nhạc!'
    });
    return { embeds: [empty], components: [] };
  }

  const t = state.current;
  const loopText = state.loopMode === 'track' ? '🔂 Lặp 1 bài' : state.loopMode === 'queue' ? '🔁 Lặp hàng chờ' : '➡️ Tắt';
  const nextTrack = state.queue[0];

  const embed = gzwEmbed(client, {
    color: state.paused ? GZW_COLORS.warning : GZW_COLORS.primary,
    section: 'Music System • Now Playing',
    title: `${state.paused ? '⏸️ Đang tạm dừng' : '🎶 Đang phát'} • ${t.title}`.slice(0, 250),
    thumbnail: t.thumbnail || true,
    description: `> 🔗 **[Mở trên YouTube](${t.url})**\n> 🎤 **Kênh:** \`${t.author}\``,
    fields: [
      { name: '⏱️ Thời lượng', value: `\`${t.durationText}\``, inline: true },
      { name: '🔊 Âm lượng', value: `\`${state.volume}%\``, inline: true },
      { name: '🔁 Lặp', value: `\`${loopText}\``, inline: true },
      { name: '📋 Hàng chờ', value: `\`${state.queue.length} bài\``, inline: true },
      { name: '♾️ Autoplay', value: state.autoplay ? '`🟢 Bật`' : '`⚫ Tắt`', inline: true },
      { name: '👤 Yêu cầu bởi', value: `<@${t.requesterId}>`, inline: true },
      ...(nextTrack ? [{ name: '⏭️ Tiếp theo', value: `**${nextTrack.title}** (\`${nextTrack.durationText}\`)`, inline: false }] : [])
    ],
    footer: 'GZW Music • Chất lượng cao 24/7'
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

function buildQueueEmbed(guildId, client, page = 1) {
  const state = getQueue(guildId);
  if (!state || (!state.current && !state.queue.length)) {
    return gzwEmbed(client, {
      color: GZW_COLORS.night,
      section: 'Music System • Hàng Chờ',
      title: '📜 Hàng chờ đang trống',
      description: '> Dùng `/music play <tên bài hoặc link>` để thêm nhạc!'
    });
  }

  const perPage = 10;
  const totalPages = Math.max(1, Math.ceil(state.queue.length / perPage));
  const curPage = Math.max(1, Math.min(page, totalPages));
  const slice = state.queue.slice((curPage - 1) * perPage, curPage * perPage);

  const lines = slice.length
    ? slice.map((t, i) => {
        const idx = (curPage - 1) * perPage + i + 1;
        return `\`${idx}.\` **[${t.title}](${t.url})** — \`${t.durationText}\` (<@${t.requesterId}>)`;
      }).join('\n')
    : '_Không có bài nào tiếp theo trong hàng chờ._';

  const totalSec = state.queue.reduce((s, t) => s + (t.durationSec || 0), state.current?.durationSec || 0);

  return gzwEmbed(client, {
    color: GZW_COLORS.primary,
    section: 'Music System • Danh Sách Phát',
    title: `📜 Hàng Chờ Nhạc (${state.queue.length} bài chờ)`,
    description: [
      state.current ? `🎶 **Đang phát:** [${state.current.title}](${state.current.url}) (\`${state.current.durationText}\`)` : null,
      '',
      lines
    ].filter((x) => x !== null).join('\n'),
    footer: `Trang ${curPage}/${totalPages} • Tổng thời lượng: ${formatDuration(totalSec)}`
  });
}

function shuffleQueue(guildId) {
  const state = getQueue(guildId);
  if (!state || state.queue.length < 2) return false;
  for (let i = state.queue.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [state.queue[i], state.queue[j]] = [state.queue[j], state.queue[i]];
  }
  return true;
}

function setVolume(guildId, vol) {
  const state = getQueue(guildId);
  if (!state) return null;
  const clamped = Math.max(1, Math.min(150, Math.round(Number(vol) || 80)));
  state.volume = clamped;
  state.resource?.volume?.setVolume(clamped / 100);
  return clamped;
}

function togglePause(guildId) {
  const state = getQueue(guildId);
  if (!state || !state.current) return null;
  if (state.paused) {
    state.player.unpause();
    state.paused = false;
  } else {
    state.player.pause();
    state.paused = true;
  }
  return state.paused;
}

function cycleLoop(guildId, explicitMode = null) {
  const state = getQueue(guildId);
  if (!state) return null;
  if (explicitMode && ['off', 'track', 'queue'].includes(explicitMode)) {
    state.loopMode = explicitMode;
    return state.loopMode;
  }
  const order = ['off', 'track', 'queue'];
  state.loopMode = order[(order.indexOf(state.loopMode) + 1) % order.length];
  return state.loopMode;
}

async function skipTrack(guildId) {
  const state = getQueue(guildId);
  if (!state || !state.current) return null;
  const skipped = state.current;
  if (state.loopMode === 'track') state.loopMode = 'off';
  state.player.stop();
  return skipped;
}

async function previousTrack(guildId) {
  const state = getQueue(guildId);
  if (!state || !state.history.length) return null;
  const prev = state.history.pop();
  if (state.current) state.queue.unshift(state.current);
  await playTrack(state, prev);
  return prev;
}

async function handleMusicButton(interaction) {
  const guildId = interaction.guildId;
  const state = getQueue(guildId);
  if (!state) {
    return interaction.reply({ content: 'ℹ️ Hiện không có trình phát nhạc nào đang chạy.', flags: MessageFlags.Ephemeral });
  }
  const userVc = interaction.member?.voice?.channelId;
  if (!userVc || userVc !== state.voiceChannelId) {
    return interaction.reply({ content: '❌ Bạn cần ở cùng kênh thoại với bot để điều khiển nhạc!', flags: MessageFlags.Ephemeral });
  }

  const cmd = interaction.customId.slice('music:'.length);
  if (cmd === 'queue') {
    return interaction.reply({ embeds: [buildQueueEmbed(guildId, interaction.client, 1)], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  }
  if (cmd === 'pause') {
    togglePause(guildId);
    return interaction.update(buildNowPlayingPayload(guildId, interaction.client));
  }
  if (cmd === 'skip') {
    await skipTrack(guildId);
    return interaction.reply({ content: '⏭️ Đã chuyển sang bài tiếp theo!', flags: MessageFlags.Ephemeral });
  }
  if (cmd === 'prev') {
    const prev = await previousTrack(guildId);
    return interaction.reply({ content: prev ? `⏮️ Đang phát lại: **${prev.title}**` : '⚠️ Không có bài trước đó.', flags: MessageFlags.Ephemeral });
  }
  if (cmd === 'stop') {
    destroyQueue(guildId);
    return interaction.update({ content: '⏹️ Đã dừng nhạc và rời kênh thoại.', embeds: [], components: [] });
  }
  if (cmd === 'loop') {
    cycleLoop(guildId);
    return interaction.update(buildNowPlayingPayload(guildId, interaction.client));
  }
  if (cmd === 'voldown') {
    setVolume(guildId, state.volume - 15);
    return interaction.update(buildNowPlayingPayload(guildId, interaction.client));
  }
  if (cmd === 'volup') {
    setVolume(guildId, state.volume + 15);
    return interaction.update(buildNowPlayingPayload(guildId, interaction.client));
  }
  if (cmd === 'shuffle') {
    shuffleQueue(guildId);
    return interaction.reply({ content: '🔀 Đã trộn ngẫu nhiên hàng chờ!', flags: MessageFlags.Ephemeral });
  }
  if (cmd === 'autoplay') {
    state.autoplay = !state.autoplay;
    return interaction.update(buildNowPlayingPayload(guildId, interaction.client));
  }
}

function handleVoiceStateUpdate(oldState, newState) {
  const guild = newState?.guild || oldState?.guild;
  if (!guild) return;
  const state = getQueue(guild.id);
  if (!state) return;

  const botId = guild.members?.me?.id || state.client?.user?.id;
  if (botId && newState?.id === botId) {
    // Bot bị kéo sang kênh thoại khác -> cập nhật kênh mới và tiếp tục phát
    if (newState.channelId && newState.channelId !== state.voiceChannelId) {
      state.voiceChannelId = newState.channelId;
    } else if (!newState.channelId && !state.manualStop && state.current && !state.reconnecting) {
      // Bot bị disconnect bất ngờ khi vẫn đang phát -> tự vào lại kênh cũ và giữ nguyên bài hát
      const targetVc = guild.channels?.cache?.get(state.voiceChannelId);
      if (targetVc) {
        state.reconnecting = true;
        try {
          const { voice } = ensureLibs();
          try { state.connection?.destroy(); } catch { /* bỏ qua */ }
          const fresh = voice.joinVoiceChannel({
            channelId: state.voiceChannelId,
            guildId: guild.id,
            adapterCreator: guild.voiceAdapterCreator,
            selfDeaf: true
          });
          fresh.subscribe(state.player);
          attachConnectionHandlers(voice, state, fresh, guild);
          state.connection = fresh;
          if (state.paused) state.paused = false;
          state.player.unpause();
        } catch { /* bỏ qua */ } finally {
          state.reconnecting = false;
        }
      }
    }
  }

  const vc = guild.channels.cache.get(state.voiceChannelId);
  if (!vc) return destroyQueue(guild.id);

  const humans = vc.members.filter((m) => !m.user.bot).size;
  if (humans === 0) {
    if (!state.aloneTimer) {
      state.aloneTimer = setTimeout(() => {
        const cur = getQueue(guild.id);
        const curVc = guild.channels.cache.get(cur?.voiceChannelId);
        if (!curVc || curVc.members.filter((m) => !m.user.bot).size === 0) {
          destroyQueue(guild.id);
        }
      }, 45_000);
      if (state.aloneTimer.unref) state.aloneTimer.unref();
    }
  } else if (state.aloneTimer) {
    clearTimeout(state.aloneTimer);
    state.aloneTimer = null;
  }
}

module.exports = {
  formatDuration,
  getQueue,
  createQueueState,
  destroyQueue,
  resolveTracks,
  searchTracks,
  connectAndPlay,
  buildNowPlayingPayload,
  buildQueueEmbed,
  shuffleQueue,
  setVolume,
  togglePause,
  cycleLoop,
  skipTrack,
  previousTrack,
  handleMusicButton,
  handleVoiceStateUpdate
};
