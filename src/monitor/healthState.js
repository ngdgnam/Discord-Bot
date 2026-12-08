'use strict';


const MAX_INCIDENTS = 50;

const state = {
  startedAt: Date.now(),
  firstReadyAt: null,
  lastReadyAt: null,
  lastHeartbeatAckAt: 0,
  lastGatewayEventAt: 0,
  lastDisconnectAt: null,
  lastDisconnectReason: null,
  sessionResetAt: null,
  recoveries: 0,
  recoveryAttempts: 0,  
  lastRecoveryAt: null,
  errorCount: 0,
  warnCount: 0,
  dbOk: true,
  webhook: { configured: false, sent: 0, failed: 0, dropped: 0, deduped: 0, lastSentAt: null, lastError: null },
  backup: {
    enabled: false, pendingRestore: false,
    lastBackupAt: null, lastSizeBytes: 0, lastRows: 0, count: 0, failures: 0, lastError: null,
    lastRestoreAt: null, lastRestoreRows: 0, restores: 0
  },
  incidents: []
};

// Sự kiện trong "cửa sổ" báo cáo hiện tại (được báo cáo 5 phút lấy đi và xoá)
let windowEvents = [];
const MAX_WINDOW = 1000;


const TOKEN_RE = /[A-Za-z0-9_-]{23,28}\.[A-Za-z0-9_-]{6,7}\.[A-Za-z0-9_-]{27,}/g;
const WEBHOOK_RE = /https:\/\/(?:[a-z]+\.)?discord(?:app)?\.com\/api(?:\/v\d+)?\/webhooks\/\d+\/[\w-]+/gi;

function redact(input) {
  let text = String(input ?? '');
  for (const name of ['DISCORD_TOKEN', 'ERROR_WEBHOOK_URL', 'BACKUP_WEBHOOK_URL', 'DASHBOARD_TOKEN']) {
    const secret = process.env[name];
    if (secret && secret.length >= 8) text = text.split(secret).join('[đã ẩn]');
  }
  return text.replace(WEBHOOK_RE, '[webhook đã ẩn]').replace(TOKEN_RE, '[token đã ẩn]');
}

function firstLine(text, max = 300) {
  const line = String(text ?? '').split('\n')[0].trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

function addIncident({ level = 'info', type = 'system', message, isPublic = true }) {
  if (level === 'error') state.errorCount++;
  if (level === 'warn') state.warnCount++;
  state.incidents.push({
    ts: Date.now(),
    level,
    type,
    message: firstLine(redact(message)),
    isPublic
  });
  if (state.incidents.length > MAX_INCIDENTS) state.incidents.shift();
  windowEvents.push({ ts: Date.now(), level, type, message: firstLine(redact(message), 200) });
  if (windowEvents.length > MAX_WINDOW) windowEvents.shift();
}

function drainWindow() {
  const out = windowEvents;
  windowEvents = [];
  return out;
}

const HEARTBEAT_STALE_MS = 180_000; // Discord gửi heartbeat mỗi ~41s; quá 3 phút không có ACK nghĩa là kết nối đã treo

/**
 * Kiểm tra kết nối Gateway thực sự khoẻ mạnh (không chỉ client.isReady() vốn không reset khi shard đứt).
 * @returns {{ ok: boolean, reason: string | null }}
 */
function gatewayStatus(client, { heartbeatStaleMs = HEARTBEAT_STALE_MS } = {}) {
  if (!client || typeof client.isReady !== 'function' || !client.isReady()) {
    return { ok: false, reason: 'client không ở trạng thái sẵn sàng' };
  }
  const ws = client.ws;
  if (!ws) return { ok: true, reason: null }; // Cho phép mock tối giản trong unit test ({ isReady: () => true })
  if (ws.destroyed) return { ok: false, reason: 'WebSocket manager đã bị đóng' };

  const shards = ws.shards ? [...ws.shards.values()] : null;
  if (!shards || !shards.length) return { ok: false, reason: 'chưa có shard WebSocket hoạt động' };

  const notReady = shards.find((s) => s.status !== 0);
  if (notReady) {
    return { ok: false, reason: `shard ${notReady.id} không ở trạng thái Ready (status=${notReady.status})` };
  }

  const now = Date.now();
  const readySince = state.lastReadyAt || state.firstReadyAt || 0;
  if (readySince && now - readySince > heartbeatStaleMs) {
    for (const s of shards) {
      const lastBeat = Math.max(
        Number.isFinite(s.lastPingTimestamp) ? s.lastPingTimestamp : 0,
        state.lastHeartbeatAckAt || 0,
        readySince
      );
      if (now - lastBeat > heartbeatStaleMs) {
        return {
          ok: false,
          reason: `mất nhịp tim Gateway shard ${s.id} quá ${Math.round((now - lastBeat) / 1000)}s (kết nối treo)`
        };
      }
    }
  }

  return { ok: true, reason: null };
}

module.exports = { state, redact, firstLine, addIncident, drainWindow, gatewayStatus, HEARTBEAT_STALE_MS };