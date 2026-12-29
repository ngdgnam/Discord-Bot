'use strict';

const EventEmitter = require('events');
const WebSocket = require('ws');
const { GatewayDispatchEvents } = require('discord.js');

/**
 * GZW Lavalink v4 Engine (kiểu Lavamusic):
 * - Kết nối trực tiếp tới các node Lavalink v4 từ xa (IP khác hoàn toàn IP VPS -> không bị YouTube chặn IP!).
 * - Hỗ trợ cấu hình node riêng qua .env (LAVALINK_HOST, LAVALINK_PORT, LAVALINK_PASSWORD, LAVALINK_SECURE)
 *   HOẶC tự động xoay vòng qua các node Lavalink v4 công khai có Proxy YouTube / SoundCloud / Spotify.
 * - Không cần cài thêm thư viện ngoài (dùng `ws` có sẵn của discord.js + `fetch` chuẩn Node 22).
 */

const PUBLIC_LAVALINK_V4_NODES = [
  {
    name: 'Jirayu-SSL-Proxy',
    host: 'lavalink.jirayu.net',
    port: 443,
    password: 'youshallnotpass',
    secure: true
  },
  {
    name: 'Serenetia-SSL',
    host: 'lavalinkv4.serenetia.com',
    port: 443,
    password: 'https://seretia.link/discord',
    secure: true
  },
  {
    name: 'Jirayu-Direct',
    host: 'lavalink.jirayu.net',
    port: 13592,
    password: 'youshallnotpass',
    secure: false
  },
  {
    name: 'Serenetia-HTTP',
    host: 'lavalinkv4.serenetia.com',
    port: 80,
    password: 'https://seretia.link/discord',
    secure: false
  },
  {
    name: 'AjieDev-SSL',
    host: 'lava-v4.ajieblogs.eu.org',
    port: 443,
    password: 'https://dsc.gg/ajidevserver',
    secure: true
  },
  {
    name: 'AjieDev-HTTP',
    host: 'lava-v4.ajieblogs.eu.org',
    port: 80,
    password: 'https://dsc.gg/ajidevserver',
    secure: false
  }
];

const LAVALINK_FILTER_PRESETS = {
  off: {},
  bassboost: {
    equalizer: [
      { band: 0, gain: 0.35 },
      { band: 1, gain: 0.28 },
      { band: 2, gain: 0.18 },
      { band: 3, gain: 0.08 }
    ]
  },
  nightcore: {
    timescale: { speed: 1.2, pitch: 1.2, rate: 1.0 }
  },
  '8d': {
    rotation: { rotationHz: 0.15 }
  },
  vaporwave: {
    timescale: { speed: 0.85, pitch: 0.82, rate: 1.0 }
  },
  karaoke: {
    karaoke: { level: 1.0, monoLevel: 1.0, filterBand: 220.0, filterWidth: 100.0 }
  },
  soft: {
    lowPass: { smoothing: 20.0 }
  }
};

function getConfiguredNodes() {
  const nodes = [];
  if (process.env.LAVALINK_HOST) {
    const secure = String(process.env.LAVALINK_SECURE ?? 'true').toLowerCase() !== 'false';
    nodes.push({
      name: process.env.LAVALINK_NAME || 'Custom-Lavalink',
      host: String(process.env.LAVALINK_HOST).trim(),
      port: Number(process.env.LAVALINK_PORT) || (secure ? 443 : 2333),
      password: String(process.env.LAVALINK_PASSWORD || 'youshallnotpass').trim(),
      secure
    });
  }
  return [...nodes, ...PUBLIC_LAVALINK_V4_NODES];
}

class GzwLavalinkManager extends EventEmitter {
  constructor() {
    super();
    this.client = null;
    this.attached = false;
    this.nodes = [];
    this.nodeIndex = 0;
    this.activeNode = null;
    this.ws = null;
    this.sessionId = null;
    this.connecting = false;
    this.reconnectTimer = null;
    this.lastError = null;
    this.voiceStates = new Map();  // guildId -> { sessionId, channelId }
    this.voiceServers = new Map(); // guildId -> { token, endpoint }
    this.voiceWaiters = new Map(); // guildId -> Array<resolve>
    this.playerPositions = new Map(); // guildId -> { positionMs, connected, updatedAt }
  }

  attach(client) {
    if (!client || this.attached) return;
    this.client = client;
    this.attached = true;
    this.nodes = getConfiguredNodes();

    // Lắng nghe trực tiếp gói Voice từ Discord Gateway để chuyển tiếp cho Lavalink v4
    client.ws.on(GatewayDispatchEvents.VoiceStateUpdate, (data) => {
      if (!data || data.user_id !== client.user?.id) return;
      const gid = String(data.guild_id || '');
      if (!gid) return;
      if (!data.channel_id) {
        this.voiceStates.delete(gid);
        return;
      }
      this.voiceStates.set(gid, {
        sessionId: data.session_id,
        channelId: data.channel_id
      });
      this._tryPushVoiceUpdate(gid);
    });

    client.ws.on(GatewayDispatchEvents.VoiceServerUpdate, (data) => {
      if (!data || !data.guild_id) return;
      const gid = String(data.guild_id);
      this.voiceServers.set(gid, {
        token: data.token,
        endpoint: data.endpoint
      });
      this._tryPushVoiceUpdate(gid);
    });

    this.connectNextNode();
  }

  _tryPushVoiceUpdate(guildId) {
    const vs = this.voiceStates.get(guildId);
    const srv = this.voiceServers.get(guildId);
    if (!vs?.sessionId || !vs?.channelId || !srv?.token || !srv?.endpoint) return;

    const waiters = this.voiceWaiters.get(guildId);
    if (waiters?.length) {
      this.voiceWaiters.delete(guildId);
      for (const fn of waiters) {
        try {
          fn({
            sessionId: vs.sessionId,
            channelId: vs.channelId,
            token: srv.token,
            endpoint: srv.endpoint
          });
        } catch { /* bỏ qua */ }
      }
    }

    // Đồng bộ voice state lên Lavalink v4.1+ (kèm channelId bắt buộc cho Discord DAVE E2EE!)
    if (this.isReady() && this.playerPositions.has(guildId)) {
      this.updatePlayer(guildId, {
        voice: {
          token: srv.token,
          endpoint: srv.endpoint,
          sessionId: vs.sessionId,
          channelId: String(vs.channelId)
        }
      }).catch(() => {});
    }
  }

  isReady() {
    return Boolean(
      this.activeNode
      && this.sessionId
      && this.ws
      && this.ws.readyState === WebSocket.OPEN
    );
  }

  getHttpBase(node = this.activeNode) {
    if (!node) return null;
    const proto = node.secure ? 'https' : 'http';
    return `${proto}://${node.host}:${node.port}`;
  }

  getWsUrl(node) {
    const proto = node.secure ? 'wss' : 'ws';
    return `${proto}://${node.host}:${node.port}/v4/websocket`;
  }

  getStatus() {
    const players = [];
    for (const [gid, st] of this.playerPositions.entries()) {
      players.push({ guildId: gid, connected: st.connected, positionMs: st.positionMs, lastWsClose: st.lastWsClose || null });
    }
    return {
      ready: this.isReady(),
      node: this.activeNode ? `${this.activeNode.name} (${this.activeNode.host}:${this.activeNode.port})` : null,
      sessionId: this.sessionId ? `${this.sessionId.slice(0, 8)}...` : null,
      lastError: this.lastError,
      totalNodes: this.nodes.length,
      players
    };
  }

  connectNextNode() {
    if (!this.client?.user?.id || this.connecting) return;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (!this.nodes.length) this.nodes = getConfiguredNodes();

    const node = this.nodes[this.nodeIndex % this.nodes.length];
    this.nodeIndex = (this.nodeIndex + 1) % this.nodes.length;
    this.connecting = true;
    this.sessionId = null;

    if (this.ws) {
      try { this.ws.terminate(); } catch { /* bỏ qua */ }
      this.ws = null;
    }

    const wsUrl = this.getWsUrl(node);
    let settled = false;
    const ws = new WebSocket(wsUrl, {
      headers: {
        Authorization: node.password,
        'User-Id': this.client.user.id,
        'Client-Name': 'GZW-Music/3.0'
      },
      handshakeTimeout: 8_000
    });
    this.ws = ws;

    const failAndRotate = (reason) => {
      if (settled) return;
      settled = true;
      this.connecting = false;
      this.sessionId = null;
      if (this.activeNode === node) this.activeNode = null;
      this.lastError = `${node.name}: ${reason}`;
      try { ws.terminate(); } catch { /* bỏ qua */ }
      // Thử node kế tiếp sau 3 giây (hoặc 15 giây sau khi đã xoay đủ 1 vòng)
      const delay = this.nodeIndex === 0 ? 15_000 : 2_500;
      this.reconnectTimer = setTimeout(() => this.connectNextNode(), delay);
      if (typeof this.reconnectTimer.unref === 'function') this.reconnectTimer.unref();
    };

    const readyTimeout = setTimeout(() => {
      if (!this.sessionId) failAndRotate('Ready timeout (8s)');
    }, 9_000);
    if (typeof readyTimeout.unref === 'function') readyTimeout.unref();

    ws.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }

      if (msg.op === 'ready' && msg.sessionId) {
        clearTimeout(readyTimeout);
        settled = true;
        this.connecting = false;
        this.activeNode = node;
        this.sessionId = msg.sessionId;
        this.lastError = null;
        console.log(`🎵 [GZW Lavalink v4] Đã kết nối thành công node ${node.name} (${node.host}:${node.port})!`);
        return;
      }

      if (msg.op === 'playerUpdate' && msg.guildId && msg.state) {
        this.playerPositions.set(String(msg.guildId), {
          positionMs: Number(msg.state.position) || 0,
          connected: Boolean(msg.state.connected),
          updatedAt: Date.now()
        });
        return;
      }

      if (msg.op === 'event' && msg.guildId) {
        if (msg.type === 'WebSocketClosedEvent') {
          const gid = String(msg.guildId);
          const prev = this.playerPositions.get(gid) || { positionMs: 0, connected: false, updatedAt: Date.now() };
          prev.lastWsClose = `${msg.code}: ${msg.reason || 'closed'}`;
          this.playerPositions.set(gid, prev);
          this.lastError = `Voice WS closed (${msg.code}: ${msg.reason || 'unknown'})`;
          console.warn(`⚠️ [GZW Lavalink v4] Voice WS closed guild=${gid} code=${msg.code} reason=${msg.reason || ''}`);
          // Mã 4017 = Discord yêu cầu DAVE E2EE nhưng node Lavalink này chưa hỗ trợ DAVE -> xoay sang node khác ngay!
          if (Number(msg.code) === 4017) {
            console.warn(`🔄 [GZW Lavalink v4] Node ${this.activeNode?.name} chưa hỗ trợ DAVE (4017) -> tự chuyển node kế tiếp...`);
            try { this.ws?.close(); } catch { /* bỏ qua */ }
          }
        }
        this.emit('lavalinkEvent', msg);
      }
    });

    ws.on('error', (err) => {
      clearTimeout(readyTimeout);
      failAndRotate(err?.message || 'WS error');
    });

    ws.on('close', (code) => {
      clearTimeout(readyTimeout);
      if (!settled) {
        failAndRotate(`WS closed (${code})`);
      } else {
        this.activeNode = null;
        this.sessionId = null;
        this.lastError = `${node.name} ngắt kết nối (${code})`;
        this.reconnectTimer = setTimeout(() => this.connectNextNode(), 3_000);
        if (typeof this.reconnectTimer.unref === 'function') this.reconnectTimer.unref();
      }
    });
  }

  async restRequest(endpoint, { method = 'GET', body = null, timeoutMs = 10_000 } = {}) {
    if (!this.isReady()) throw new Error('Lavalink v4 chưa kết nối');
    const url = `${this.getHttpBase()}${endpoint}`;
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method,
        headers: {
          Authorization: this.activeNode.password,
          ...(body ? { 'Content-Type': 'application/json' } : {})
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal
      });
      clearTimeout(t);
      if (res.status === 204) return null;
      const text = await res.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
      if (!res.ok) {
        throw new Error(data?.message || `Lavalink HTTP ${res.status}`);
      }
      return data;
    } catch (err) {
      clearTimeout(t);
      throw err;
    }
  }

  /**
   * Tìm & nạp bài hát trực tiếp trên node Lavalink từ xa (YouTube / YT Music / SoundCloud / URL).
   * Vì node Lavalink có IP riêng nên KHÔNG bị YouTube chặn IP VPS!
   */
  async loadTrackForGzw(track) {
    if (!this.isReady()) return null;
    const cleanTitle = String(track?.title || '')
      .replace(/\[[^\]]*\]|\([^)]*(official|lyric|lyrics|audio|mv|video|hd|4k)[^)]*\)/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const identifiers = [];
    if (track?.url && /^https?:\/\//i.test(track.url)) identifiers.push(track.url);
    if (cleanTitle) {
      identifiers.push(`ytmsearch:${cleanTitle}`);
      identifiers.push(`scsearch:${cleanTitle}`);
      identifiers.push(`ytsearch:${cleanTitle}`);
    }

    for (const id of identifiers) {
      try {
        const res = await this.restRequest(`/v4/loadtracks?identifier=${encodeURIComponent(id)}`, { timeoutMs: 8_000 });
        if (!res) continue;
        if (res.loadType === 'track' && res.data?.encoded) return res.data;
        if (res.loadType === 'search' && Array.isArray(res.data) && res.data[0]?.encoded) return res.data[0];
        if (res.loadType === 'playlist' && Array.isArray(res.data?.tracks) && res.data.tracks[0]?.encoded) return res.data.tracks[0];
      } catch { /* thử nguồn kế tiếp */ }
    }
    return null;
  }

  /**
   * Đưa bot vào kênh thoại qua Discord Gateway OP 4 và chờ đủ VoiceState + VoiceServer để gửi sang Lavalink v4.
   */
  async joinVoiceViaLavalink(guild, channelId, timeoutMs = 12_000) {
    if (!this.isReady()) throw new Error('Lavalink v4 chưa kết nối');
    const gid = String(guild.id);

    // Xoá cache voiceServer cũ nếu chuyển kênh mới
    const curVs = this.voiceStates.get(gid);
    const curSrv = this.voiceServers.get(gid);
    if (curVs?.channelId === String(channelId) && curVs?.sessionId && curSrv?.token && curSrv?.endpoint) {
      return {
        sessionId: curVs.sessionId,
        channelId: String(channelId),
        token: curSrv.token,
        endpoint: curSrv.endpoint
      };
    }

    const waitPromise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const arr = this.voiceWaiters.get(gid) || [];
        this.voiceWaiters.set(gid, arr.filter((f) => f !== wrapped));
        reject(new Error('Hết thời gian chờ kết nối Voice tới Lavalink (12s)'));
      }, timeoutMs);
      if (typeof timer.unref === 'function') timer.unref();
      const wrapped = (payload) => {
        clearTimeout(timer);
        resolve(payload);
      };
      const arr = this.voiceWaiters.get(gid) || [];
      arr.push(wrapped);
      this.voiceWaiters.set(gid, arr);
    });

    guild.shard.send({
      op: 4,
      d: {
        guild_id: gid,
        channel_id: String(channelId),
        self_mute: false,
        self_deaf: true
      }
    });

    return waitPromise;
  }

  async updatePlayer(guildId, payload, { noReplace = false } = {}) {
    if (!this.isReady()) throw new Error('Lavalink v4 chưa kết nối');
    return this.restRequest(
      `/v4/sessions/${encodeURIComponent(this.sessionId)}/players/${encodeURIComponent(String(guildId))}?noReplace=${noReplace ? 'true' : 'false'}`,
      { method: 'PATCH', body: payload }
    );
  }

  async playOnLavalink(guild, channelId, encodedTrack, { positionMs = 0, volume = 80, paused = false, filterKey = 'off' } = {}) {
    const voicePayload = await this.joinVoiceViaLavalink(guild, channelId);
    this.playerPositions.set(String(guild.id), { positionMs, connected: false, updatedAt: Date.now(), lastWsClose: null });
    const filters = LAVALINK_FILTER_PRESETS[filterKey] || {};
    return this.updatePlayer(guild.id, {
      track: { encoded: encodedTrack },
      position: Math.max(0, Math.floor(positionMs)),
      volume: Math.max(0, Math.min(150, Math.round(volume))),
      paused: Boolean(paused),
      filters,
      voice: {
        token: voicePayload.token,
        endpoint: voicePayload.endpoint,
        sessionId: voicePayload.sessionId,
        channelId: String(voicePayload.channelId || channelId)
      }
    });
  }

  async setPaused(guildId, paused) {
    if (!this.isReady()) return;
    await this.updatePlayer(guildId, { paused: Boolean(paused) }).catch(() => {});
  }

  async setVolume(guildId, volume) {
    if (!this.isReady()) return;
    await this.updatePlayer(guildId, { volume: Math.max(0, Math.min(150, Math.round(volume))) }).catch(() => {});
  }

  async seek(guildId, positionMs) {
    if (!this.isReady()) return;
    await this.updatePlayer(guildId, { position: Math.max(0, Math.floor(positionMs)) }).catch(() => {});
  }

  async setFilter(guildId, filterKey) {
    if (!this.isReady()) return;
    const filters = LAVALINK_FILTER_PRESETS[filterKey] || {};
    await this.updatePlayer(guildId, { filters }).catch(() => {});
  }

  async destroyPlayer(guild, guildId, { keepVoice = false } = {}) {
    const gid = String(guildId || guild?.id || '');
    this.playerPositions.delete(gid);
    if (!keepVoice) {
      this.voiceStates.delete(gid);
      this.voiceServers.delete(gid);
    }
    if (this.isReady()) {
      await this.restRequest(
        `/v4/sessions/${encodeURIComponent(this.sessionId)}/players/${encodeURIComponent(gid)}`,
        { method: 'DELETE' }
      ).catch(() => {});
    }
    if (!keepVoice && guild?.shard) {
      try {
        guild.shard.send({
          op: 4,
          d: { guild_id: gid, channel_id: null, self_mute: false, self_deaf: false }
        });
      } catch { /* bỏ qua */ }
    }
  }

  getPositionSec(guildId) {
    const st = this.playerPositions.get(String(guildId));
    if (!st) return 0;
    return Math.max(0, Math.floor(st.positionMs / 1000));
  }
}

const lavalink = new GzwLavalinkManager();
lavalink.GzwLavalinkManager = GzwLavalinkManager;
module.exports = lavalink;
