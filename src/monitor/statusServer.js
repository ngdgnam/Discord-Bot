'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const env = require('../config/env');
const notifier = require('./webhookNotifier');
const { state, gatewayStatus } = require('./healthState');
const metrics = require('./metrics');
const uptime = require('./uptime');
const periodicReport = require('./periodicReport');
const keepAlive = require('../services/keepAlive');
const panelAuth = require('./panelAuth');
const panelApi = require('./panelApi');

// Trang chính & tài nguyên tìm lần lượt ở thư mục gốc, src/monitor/public/, cwd, public/, httpdocs/
const ROOT_DIR = path.join(__dirname, '..', '..');
const PUBLIC_DIR = path.join(__dirname, 'public');

const assetCandidates = (name, extra = []) => [
  path.join(PUBLIC_DIR, name),
  path.join(process.cwd(), 'src', 'monitor', 'public', name),
  path.join(ROOT_DIR, name),
  path.join(process.cwd(), name),
  ...extra
];

const ROUTES = {
  '/': [assetCandidates('index.html'), 'text/html; charset=utf-8'],
  '/index.html': [assetCandidates('index.html'), 'text/html; charset=utf-8'],
  '/styles.css': [assetCandidates('styles.css'), 'text/css; charset=utf-8'],
  '/app.js': [assetCandidates('app.js'), 'text/javascript; charset=utf-8'],
  '/panel.js': [assetCandidates('panel.js'), 'text/javascript; charset=utf-8'],
  '/dashboard-ui.js': [assetCandidates('dashboard-ui.js'), 'text/javascript; charset=utf-8'],
  '/title-effect.js': [assetCandidates('title-effect.js'), 'text/javascript; charset=utf-8']
};

const SHARD_STATUS = ['Ready', 'Connecting', 'Reconnecting', 'Idle', 'Nearly', 'Disconnected', 'WaitingForGuilds', 'Identifying', 'Resuming'];

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
  'CDN-Cache-Control': 'no-store',
  'Cloudflare-CDN-Cache-Control': 'no-store',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; connect-src 'self' https://cloudflareinsights.com https://*.cloudflareinsights.com; img-src 'self' https: data:; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
};

const log = (msg) => process.stderr.write(`[dashboard] ${msg}\n`);
const fileCache = new Map();
const LEADER_SNAPSHOT_KEY = 'leader_live_snapshot';
const runtimeMode = { standby: false, leaderPid: null };
let activeServer = null;

function setMode({ standby = false, leaderPid = null } = {}) {
  runtimeMode.standby = Boolean(standby);
  runtimeMode.leaderPid = leaderPid || null;
}

function publishLeaderSnapshot(client) {
  if (runtimeMode.standby) return;
  try {
    const { local } = require('../database/meta');
    const snap = snapshot(client, false);
    const compact = {
      pid: process.pid,
      savedAt: Date.now(),
      status: snap.status,
      bot: snap.bot,
      community: snap.community,
      ping: snap.ping,
      uptime: snap.uptime,
      network: snap.network,
      pingHistory: snap.pingHistory,
      lastReport: snap.lastReport,
      backup: snap.backup,
      guilds: snap.guilds,
      members: snap.members,
      commands: snap.commands,
      shards: snap.shards,
      memory: snap.memory,
      node: snap.node,
      database: snap.database,
      recovery: snap.recovery,
      alerts: snap.alerts,
      counters: snap.counters,
      incidents: snap.incidents
    };
    local.set(LEADER_SNAPSHOT_KEY, JSON.stringify(compact));
  } catch { /* bỏ qua nếu DB bận */ }
}

function readLeaderSnapshot() {
  try {
    const { local } = require('../database/meta');
    const { isPidAlive } = require('./instanceLock');
    const raw = local.get(LEADER_SNAPSHOT_KEY, '');
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || !data.savedAt || Date.now() - data.savedAt > 30_000) return null;
    if (data.pid && !isPidAlive(data.pid)) return null;
    return data;
  } catch {
    return null;
  }
}

// Một phần số liệu lỗi thì chỉ phần đó trống, không được làm cả trang không tải được.
const safe = (fn, fallback) => {
  try { return fn(); } catch (err) { log(`Bỏ qua một phần số liệu: ${err.message}`); return fallback; }
};

const FALLBACK_PAGE = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Tình hình bot</title>'
  + '<body style="font-family:system-ui;padding:24px"><h1>Tình hình bot</h1><p>Không tìm thấy giao diện web (index.html). Dữ liệu vẫn có ở <a href="/api/status">/api/status</a> và <a href="/health">/health</a>.</p></body>';

function readPublic(candidates) {
  const list = Array.isArray(candidates) ? candidates : [candidates];
  let lastErr = null;
  for (const file of list) {
    try {
      const stat = fs.statSync(file);
      const cached = fileCache.get(file);
      if (cached && cached.mtimeMs === stat.mtimeMs) return cached.buf;
      const buf = fs.readFileSync(file);
      fileCache.set(file, { buf, mtimeMs: stat.mtimeMs });
      return buf;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('File not found');
}

function send(req, res, code, body, type) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
  res.writeHead(code, { ...SECURITY_HEADERS, 'X-Bot-Instance': keepAlive.INSTANCE_ID, 'Content-Type': type, 'Content-Length': buf.length });
  res.end(req.method === 'HEAD' ? undefined : buf);
}
const sendJson = (req, res, code, obj) => send(req, res, code, JSON.stringify(obj), 'application/json; charset=utf-8');

const hits = new Map();
function limited(key, max, windowMs) {
  const now = Date.now();
  let entry = hits.get(key);
  if (!entry || now > entry.reset) {
    entry = { count: 0, reset: now + windowMs };
    hits.set(key, entry);
  }
  entry.count++;
  return entry.count > max;
}

function clientIp(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || req.socket.remoteAddress || 'unknown';
}

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function authorized(req) {
  if (!env.DASHBOARD_TOKEN) return true;
  return Boolean(panelAuth.resolveAdmin(req));
}

function computeStatus(client) {
  const now = Date.now();
  if (state.sessionResetAt && now < state.sessionResetAt) {
    return 'rate_limited';
  }
  if (gatewayStatus(client).ok) {
    const ping = client.ws.ping;
    return !state.dbOk || ping > env.HIGH_PING_MS ? 'degraded' : 'online';
  }
  if (!state.firstReadyAt) return now - state.startedAt > 5 * 60_000 ? 'offline' : 'starting';
  const downFor = state.lastDisconnectAt ? now - state.lastDisconnectAt : 0;
  return downFor > env.RECOVERY_GRACE_SECONDS * 1000 ? 'offline' : 'reconnecting';
}

function countTableRows(db, table) {
  try {
    const row = db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get();
    return Number(row?.c || 0);
  } catch {
    return 0;
  }
}

let cachedLiveStats = { at: 0, data: null };
function readLiveStats() {
  const now = Date.now();
  if (cachedLiveStats.data && now - cachedLiveStats.at < 30_000) {
    return cachedLiveStats.data;
  }
  const db = require('../database/db');
  const data = {
    membersTracked: countTableRows(db, 'levels'),
    werewolfGames: countTableRows(db, 'werewolf_games'),
    tarotReadings: countTableRows(db, 'tarot_readings'),
    petsAdopted: countTableRows(db, 'pet_collection'),
    storeOrders: countTableRows(db, 'store_receipts') + countTableRows(db, 'commerce_orders'),
    confessions: countTableRows(db, 'confessions'),
    tinderProfiles: countTableRows(db, 'dating_profiles'),
    explorers: countTableRows(db, 'explore_profiles')
  };
  cachedLiveStats = { at: now, data };
  return data;
}

function readChangelogData() {
  const upd = require('../services/updateAnnouncer');
  const rawReleases = upd.loadChangelog();
  const releases = upd.groupReleasesByDate(rawReleases).slice(0, 6);
  const pkgVer = safe(() => require('../../package.json').version, '2.4.0');
  return {
    version: rawReleases[0]?.version || releases[0]?.version || `v${pkgVer}`,
    updateChannelId: upd.getUpdateChannelId(),
    releases
  };
}

let cachedCatalogRef = null;
let cachedCatalogSize = -1;
let cachedCatalog = [];

function getCommandCatalog(client) {
  const cmds = client?.commands;
  if (!cmds) return [];
  if (cmds === cachedCatalogRef && cmds.size === cachedCatalogSize) {
    return cachedCatalog;
  }
  const { isPrivateCommand } = require('../services/publicGuild');
  cachedCatalogRef = cmds;
  cachedCatalogSize = cmds.size;
  cachedCatalog = [...cmds.values()].filter((c) => !isPrivateCommand(c)).map((c) => {
    const json = c.data && typeof c.data.toJSON === 'function' ? c.data.toJSON() : {};
    const subObjs = [];
    if (Array.isArray(json.options)) {
      for (const o of json.options) {
        if (o.type === 1) subObjs.push({ name: o.name, description: o.description || '' });
        else if (o.type === 2 && Array.isArray(o.options)) {
          for (const sub of o.options) {
            if (sub.type === 1) subObjs.push({ name: `${o.name} ${sub.name}`, description: sub.description || '' });
          }
        }
      }
    }
    const hasAdminPerm = Boolean(json.default_member_permissions)
      || /quản trị/i.test(String(c.group || ''));
    return {
      name: json.name || c.data?.name || '',
      description: json.description || c.data?.description || '',
      group: c.group || 'Tiện ích',
      permission: hasAdminPerm ? 'Quản trị' : 'Mọi người',
      cooldown: Number(c.cooldown || 0),
      subcommands: subObjs.map((s) => s.name),
      subcommandDetails: subObjs
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
  return cachedCatalog;
}

function snapshot(client, full) {
  const mem = process.memoryUsage();
  const ready = gatewayStatus(client).ok;
  const ping = ready && client.ws.ping >= 0 ? client.ws.ping : null;
  let members = 0;
  let channels = 0;
  let roles = 0;
  for (const guild of client.guilds.cache.values()) {
    members += guild.memberCount || 0;
    channels += guild.channels?.cache?.size || 0;
    roles += guild.roles?.cache?.size || 0;
  }

  const commandCatalog = getCommandCatalog(client);

  const botId = client.user?.id || env.CLIENT_ID || '';
  const inviteUrl = botId
    ? `https://discord.com/oauth2/authorize?client_id=${botId}&permissions=8&scope=bot%20applications.commands`
    : 'https://discord.gg/ZmSHyCZPYt';

  const changelogInfo = safe(readChangelogData, { version: 'v2.4.0', updateChannelId: '1579683145006055474', releases: [] });

  return {
    status: computeStatus(client),
    version: changelogInfo.version,
    bot: client.user
      ? {
          id: client.user.id,
          tag: client.user.tag,
          username: client.user.username,
          avatar: client.user.displayAvatarURL?.({ size: 256 }) || null,
          inviteUrl
        }
      : { id: botId || null, tag: 'GZW Bot', username: 'GZW Bot', avatar: null, inviteUrl },
    community: {
      name: 'GZW Community',
      inviteUrl: 'https://discord.gg/ZmSHyCZPYt',
      githubUrl: 'https://github.com/HQMTGaming/Discord-bot',
      channels,
      roles
    },
    ping,
    uptime: safe(() => {
      const u = uptime.info(client);
      return {
        processSec: Math.floor(u.processMs / 1000),
        connectedSec: Math.floor(u.connectedMs / 1000),
        totalOnlineSec: Math.floor(u.totalOnlineMs / 1000),
        firstOnlineAt: u.firstOnlineAt,
        bootCount: u.bootCount
      };
    }, { processSec: Math.floor(process.uptime()), connectedSec: 0, totalOnlineSec: 0, firstOnlineAt: Date.now(), bootCount: 1 }),
    network: safe(() => metrics.snapshotLatest(), {}),
    pingHistory: safe(() => metrics.getHistory().slice(-60), []),
    lastReport: safe(() => {
      const r = periodicReport.getLastReport();
      if (!r) return null;
      return {
        at: r.at, windowMin: r.windowMin, level: r.level, errors: r.errors, warnings: r.warnings, disconnects: r.disconnects,
        // Chi tiết lý do chỉ cho người đã đăng nhập (DASHBOARD_TOKEN), trang công khai chỉ thấy số lượng.
        issues: full ? r.issues.slice(0, 5).map(({ level, count, message }) => ({ level, count, message })) : [],
        lastDisconnectReason: full ? r.lastDisconnectReason : null,
        ping: r.ping ? { avg: r.ping.avg, max: r.ping.max } : null
      };
    }, null),
    backup: {
      enabled: state.backup.enabled,
      lastBackupAt: state.backup.lastBackupAt,
      sizeKB: Math.round(state.backup.lastSizeBytes / 102.4) / 10,
      count: state.backup.count,
      failures: state.backup.failures,
      lastRestoreAt: state.backup.lastRestoreAt,
      pendingRestore: state.backup.pendingRestore
    },
    guilds: client.guilds.cache.size,
    members,
    commands: client.commands ? client.commands.size : 0,
    commandCatalog,
    liveStats: safe(readLiveStats, {}),
    changelog: changelogInfo.releases,
    updateChannelId: changelogInfo.updateChannelId,
    shards: [...client.ws.shards.values()].map((s) => ({ id: s.id, status: SHARD_STATUS[s.status] || String(s.status) })),
    memory: { rssMB: Math.round(mem.rss / 1048576), heapUsedMB: Math.round(mem.heapUsed / 1048576) },
    node: process.version,
    database: { ok: state.dbOk },
    recovery: {
      autoFix: env.AUTO_FIX,
      recoveries: state.recoveries,
      attempts: state.recoveryAttempts,
      lastRecoveryAt: state.lastRecoveryAt,
      sessionResetAt: state.sessionResetAt
    },
    alerts: safe(() => ({
      webhookConfigured: notifier.isConfigured(),
      sent: state.webhook.sent,
      failed: state.webhook.failed,
      queued: notifier.stats().queued,
      lastSentAt: state.webhook.lastSentAt,
      failing: Boolean(state.webhook.lastError),
      lastError: full ? state.webhook.lastError : null
    }), { webhookConfigured: false, sent: 0, failed: 0, queued: 0, lastSentAt: null, failing: false, lastError: null }),
    counters: { errors: state.errorCount, warnings: state.warnCount },
    incidents: state.incidents
      .filter((i) => full || i.isPublic)
      .slice(-20)
      .reverse()
      .map(({ ts, level, type, message }) => ({ ts, level, type, message })),
    view: full ? 'full' : 'public',
    tokenRequired: Boolean(env.DASHBOARD_TOKEN),
    generatedAt: Date.now()
  };
}

function start(client, { standby = false, leaderPid = null } = {}) {
  if (!env.DASHBOARD_ENABLED) {
    log('Dashboard đang tắt (DASHBOARD_ENABLED=false).');
    return null;
  }
  setMode({ standby, leaderPid });
  if (activeServer) {
    if (!standby) publishLeaderSnapshot(client);
    return activeServer;
  }

  // Chỉ cần ghi snapshot định kỳ khi chạy đa worker trên Phusion Passenger (để Standby đọc /health & /api/status)
  const inPassenger = Boolean(
    process.env.IN_PASSENGER
    || process.env.LSNODE_SOCKET
    || typeof global.PhusionPassenger !== 'undefined'
    || Object.keys(process.env).some((k) => k.startsWith('PASSENGER_'))
  );
  if (inPassenger && !standby) {
    const snapTimer = setInterval(() => publishLeaderSnapshot(client), 10_000);
    snapTimer.unref();
    setTimeout(() => publishLeaderSnapshot(client), 1500).unref();
  }

  const server = http.createServer(async (req, res) => {
    try {
      const pathname = (req.url || '/').split('?')[0];
      const isManageRoute = pathname.startsWith('/api/manage');
      const isMasterRoute = pathname.startsWith('/api/master');

      if (!isManageRoute && !isMasterRoute && req.method !== 'GET' && req.method !== 'HEAD') {
        res.setHeader('Allow', 'GET, HEAD');
        return sendJson(req, res, 405, { error: 'method_not_allowed' });
      }
      if (isMasterRoute && !['GET', 'POST', 'DELETE'].includes(req.method)) {
        res.setHeader('Allow', 'GET, POST, DELETE');
        return sendJson(req, res, 405, { error: 'method_not_allowed' });
      }
      if (isManageRoute && !['GET', 'HEAD', 'POST'].includes(req.method)) {
        res.setHeader('Allow', 'GET, HEAD, POST');
        return sendJson(req, res, 405, { error: 'method_not_allowed' });
      }

      const ip = clientIp(req);
      try { keepAlive.learnFromRequest(req); } catch { /* keep-alive là phần phụ */ }

      if (isManageRoute) {
        if (limited(`manage:${ip}`, 90, 60_000)) return sendJson(req, res, 429, { ok: false, error: 'too_many_requests', message: 'Gửi quá nhiều yêu cầu, thử lại sau ít giây.' });
        const handled = await panelApi.handleManageRequest(req, res, pathname, client, sendJson);
        if (handled) return;
      }

      if (ROUTES[pathname]) {
        const [candidates, type] = ROUTES[pathname];
        let body;
        try { body = readPublic(candidates); } catch (err) {
          log(`Không đọc được ${pathname}: ${err.message}`);
          return (pathname === '/' || pathname === '/index.html')
            ? send(req, res, 200, FALLBACK_PAGE, 'text/html; charset=utf-8')
            : send(req, res, 404, '', type);
        }
        return send(req, res, 200, body, type);
      }

      if (pathname === '/health') {
        if (runtimeMode.standby) {
          const leader = readLeaderSnapshot();
          if (leader) {
            const st = leader.status || 'online';
            const body = { ok: st !== 'offline', status: st, role: 'standby' };
            if (st === 'rate_limited' && leader.recovery?.sessionResetAt) body.sessionResetAt = leader.recovery.sessionResetAt;
            return sendJson(req, res, st === 'offline' ? 503 : 200, body);
          }
        }
        const status = computeStatus(client);
        const body = { ok: status !== 'offline', status };
        if (status === 'rate_limited' && state.sessionResetAt) body.sessionResetAt = state.sessionResetAt;
        return sendJson(req, res, status === 'offline' ? 503 : 200, body);
      }

      if (pathname === '/api/master/sessions') {
        const admin = panelAuth.resolveAdmin(req);
        if (!admin || !admin.isMaster) {
          return sendJson(req, res, 403, { error: 'owner_only', message: '⛔ Chỉ ID 1015763488938938388 với mã đặc biệt mới được quản lý các mã truy cập.' });
        }
        if (req.method === 'GET') {
          return sendJson(req, res, 200, {
            hasEnvToken: Boolean(env.DASHBOARD_TOKEN),
            sessions: panelAuth.listActiveSessions()
          });
        }
        if (req.method === 'POST') {
          let body = '';
          for await (const chunk of req) {
            body += chunk;
            if (body.length > 4096) break;
          }
          let parsed = {};
          try { parsed = JSON.parse(body || '{}'); } catch { parsed = {}; }
          const label = String(parsed.label || 'Staff Access').trim().slice(0, 40) || 'Staff Access';
          const created = panelAuth.createSession({
            userId: panelAuth.MASTER_OWNER_ID,
            username: label,
            isSuperAdmin: true
          });
          return sendJson(req, res, 201, { label, token: created.token, expiresAt: created.expiresAt });
        }
        if (req.method === 'DELETE') {
          let body = '';
          for await (const chunk of req) {
            body += chunk;
            if (body.length > 4096) break;
          }
          let parsed = {};
          try { parsed = JSON.parse(body || '{}'); } catch { parsed = {}; }
          const ok = panelAuth.revokeSession(parsed.token);
          return sendJson(req, res, 200, { ok });
        }
      }

      if (pathname === '/api/music') {
        if (limited(`music:${ip}`, 120, 60_000)) return sendJson(req, res, 429, { error: 'too_many_requests' });
        try {
          const music = require('../services/music');
          const snap = music.getPublicMusicSnapshot();
          const diag = music.getDiagnostics();
          return sendJson(req, res, 200, {
            ...snap,
            engine: {
              davey: diag.daveyInstalled,
              ffmpeg: diag.ffmpegAvailable,
              ytDlp: diag.ytDlpAvailable,
              opus: diag.opusInstalled
            },
            generatedAt: Date.now()
          });
        } catch (err) {
          return sendJson(req, res, 200, { activeCount: 0, sessions: [], engine: {}, error: err.message, generatedAt: Date.now() });
        }
      }

      if (pathname === '/api/status') {
        if (limited(`api:${ip}`, 120, 60_000)) return sendJson(req, res, 429, { error: 'too_many_requests' });
        const admin = panelAuth.resolveAdmin(req);
        if (panelAuth.isMasterAttempt(req) && !admin) {
          if (limited(`fail:${ip}`, 10, 60_000)) return sendJson(req, res, 429, { error: 'too_many_requests' });
          return sendJson(req, res, 403, {
            error: 'owner_only',
            message: '⛔ Mã truy cập đặc biệt chỉ dành riêng cho Chủ sở hữu (ID: 1015763488938938388)!',
            tokenRequired: true
          });
        }
        if (!authorized(req)) {
          if (limited(`fail:${ip}`, 10, 60_000)) return sendJson(req, res, 429, { error: 'too_many_requests' });
          return sendJson(req, res, 401, { error: 'unauthorized', tokenRequired: true });
        }
        const baseSnap = snapshot(client, Boolean(admin));
        const leader = runtimeMode.standby ? readLeaderSnapshot() : null;
        const data = leader
          ? {
              ...baseSnap,
              ...leader,
              commandCatalog: baseSnap.commandCatalog,
              changelog: baseSnap.changelog,
              liveStats: baseSnap.liveStats,
              version: baseSnap.version,
              updateChannelId: baseSnap.updateChannelId,
              view: admin ? 'full' : 'public',
              tokenRequired: Boolean(env.DASHBOARD_TOKEN),
              generatedAt: Date.now()
            }
          : baseSnap;
        data.canManage = Boolean(admin);
        data.adminUser = admin ? { username: admin.username, mode: admin.mode, isSuperAdmin: admin.isSuperAdmin, isMaster: Boolean(admin.isMaster) } : null;
        return sendJson(req, res, 200, data);
      }

      return sendJson(req, res, 404, { error: 'not_found' });
    } catch (err) {
      log(`Lỗi xử lý request: ${err.message}`);
      try { sendJson(req, res, 500, { error: 'internal_error' }); } catch { /* đã gửi một phần */ }
    }
  });

  server.requestTimeout = 10_000;
  server.headersTimeout = 10_000;

  let retryTimer = null;
  const listen = () => server.listen(env.PORT, env.HOST);
  server.on('error', (err) => {
    if (server.listening) { log(`Lỗi web: ${err.code || err.message}`); return; }
    log(`Không mở được web trên cổng ${env.PORT}: ${err.code || err.message}. Thử lại sau 15 giây (bot vẫn chạy bình thường).`);
    clearTimeout(retryTimer);
    retryTimer = setTimeout(listen, 15_000);
    retryTimer.unref();
  });
  server.on('listening', () => {
    log(`Web trạng thái đang chạy tại cổng ${env.PORT}${env.DASHBOARD_TOKEN ? ' (có mật khẩu)' : ' (công khai, nên đặt DASHBOARD_TOKEN)'}.`);
  });
  listen();

  setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) if (now > entry.reset) hits.delete(key);
  }, 60_000).unref();

  activeServer = server;
  return server;
}

module.exports = { start, snapshot, computeStatus, setMode };
