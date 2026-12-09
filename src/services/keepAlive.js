'use strict';

/**
 * Giữ tiến trình sống liên tục 24/7 trên hosting Plesk / Phusion Passenger:
 * - Hosting shared thường đặt passenger_pool_idle_time rất ngắn (~60 giây).
 * - Bot tự ping /health?_t=<ts> mỗi 25 giây để Passenger luôn thấy app đang phục vụ,
 *   KHÔNG bị tắt tiến trình lúc rảnh -> giữ bot online liên tục, giữ mạch nhạc và giữ nguyên hạn mức phiên Discord!
 * - Nếu chưa đặt KEEPALIVE_URL: tự học URL công khai từ request đầu tiên và LƯU LẠI vào SQLite (backup_state)
 *   để các lần khởi động sau tự bật keep-alive ngay lập tức mà không cần chờ người mở web.
 */

const crypto = require('crypto');
const env = require('../config/env');

const log = (msg) => process.stderr.write(`[keepalive] ${msg}\n`);
const INSTANCE_ID = crypto.randomBytes(8).toString('hex');
const INSTANCE_HEADER = 'x-bot-instance';
const LEARNED_URL_KEY = 'keepalive_learned_url';

let timer = null;
let fails = 0;
let activeUrl = null;
const tried = new Set();
let verifying = false;

const inPassenger = () => Boolean(
  process.env.IN_PASSENGER
  || process.env.LSNODE_SOCKET
  || typeof global.PhusionPassenger !== 'undefined'
  || Object.keys(process.env).some((k) => k.startsWith('PASSENGER_'))
);

function readSavedUrl() {
  try {
    return require('../database/meta').local.get(LEARNED_URL_KEY, '') || '';
  } catch {
    return '';
  }
}

function saveLearnedUrl(baseUrl) {
  try {
    require('../database/meta').local.set(LEARNED_URL_KEY, baseUrl);
  } catch { /* bỏ qua */ }
}

async function ping(url) {
  try {
    const bustUrl = `${url}${url.includes('?') ? '&' : '?'}_t=${Date.now()}`;
    const res = await fetch(bustUrl, {
      signal: AbortSignal.timeout(12_000),
      headers: { 'User-Agent': 'gzw-keepalive', 'Cache-Control': 'no-cache' }
    });
    if (res.body && res.body.cancel) res.body.cancel().catch(() => {});
    if (fails >= 3) log('Đã ping lại được.');
    fails = 0;
  } catch (err) {
    fails++;
    if (fails === 4) {
      const reason = err.name === 'TimeoutError' ? 'quá thời gian' : err.message;
      log(`Không ping được ${url}: ${reason}. Kiểm tra KEEPALIVE_URL.`);
      try {
        require('../monitor/webhookNotifier').notify({
          level: 'warn',
          title: '⚠️ KeepAlive không tự ping được web',
          description: `Không gọi được \`${url}\` (${reason}). Hosting Plesk có thể chặn tự gọi domain nội bộ — hãy dùng thêm UptimeRobot ping \`${url}\` mỗi 1 phút để giữ app luôn Running.`,
          key: 'keepaliveFail',
          dedupeMs: 30 * 60_000
        });
      } catch { /* bỏ qua */ }
    }
  }
}

function buildHealthUrl(rawInput) {
  const cleaned = String(rawInput || '')
    .trim()
    .replace(/^["'`\s]+|["'`\s]+$/g, '')
    .replace(/\/+$/, '');
  if (!cleaned) return null;
  const withScheme = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
  try {
    const parsed = new URL(withScheme);
    if (!['http:', 'https:'].includes(parsed.protocol)) return null;
    const basePath = parsed.pathname.replace(/\/health\/?$/i, '').replace(/\/+$/, '');
    return `${parsed.origin}${basePath}/health`;
  } catch {
    return null;
  }
}

function getIntervalMs() {
  const sec = Number(env.KEEPALIVE_INTERVAL_SECONDS) || 25;
  return Math.max(15_000, Math.min(300_000, sec * 1000));
}

function schedule(base, source) {
  const url = buildHealthUrl(base) || `${base.replace(/\/+$/, '')}/health`;
  activeUrl = url;
  const intervalMs = getIntervalMs();
  timer = setInterval(() => ping(url), intervalMs);
  timer.unref();
  setTimeout(() => ping(url), 10_000).unref();
  log(`Bật (${source}), ping ${url} mỗi ${Math.round(intervalMs / 1000)} giây.`);
}

function start() {
  if (timer) return true;

  if (env.KEEPALIVE_URL) {
    const healthUrl = buildHealthUrl(env.KEEPALIVE_URL);
    if (healthUrl) {
      schedule(healthUrl, 'KEEPALIVE_URL');
      return true;
    }
    log('KEEPALIVE_URL không hợp lệ, thử dùng URL đã học.');
  }

  if (env.KEEPALIVE_AUTO && inPassenger()) {
    const saved = readSavedUrl();
    const healthUrl = saved ? buildHealthUrl(saved) : null;
    if (healthUrl) {
      schedule(healthUrl, 'URL đã lưu');
      return true;
    }
    log('Chưa đặt KEEPALIVE_URL: sẽ tự học URL công khai từ request đầu tiên qua Passenger.');
  }
  return false;
}

const LOCAL_HOST = /^(localhost|127\.|\[?::1\]?|0\.0\.0\.0|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i;
const VALID_HOST = /^[a-z0-9.-]+(:\d{1,5})?$/i;

/** Rút ra origin công khai từ request (qua nginx/Passenger). Trả về null nếu không hợp lệ hoặc là địa chỉ nội bộ. */
function originFromRequest(req) {
  const first = (v) => String(v || '').split(',')[0].trim();
  const host = (first(req.headers['x-forwarded-host']) || first(req.headers.host)).toLowerCase();
  if (!host || !VALID_HOST.test(host) || LOCAL_HOST.test(host)) return null;
  let proto = first(req.headers['x-forwarded-proto']).toLowerCase();
  if (proto !== 'http' && proto !== 'https') proto = req.socket && req.socket.encrypted ? 'https' : 'http';
  return `${proto}://${host}`;
}

/** Gọi từ web trạng thái cho mỗi request: học URL công khai khi chưa có KEEPALIVE_URL. */
function learnFromRequest(req) {
  if (timer || verifying || !env.KEEPALIVE_AUTO || !inPassenger()) return;
  if (String(req.headers['user-agent'] || '') === 'gzw-keepalive') return;
  const origin = originFromRequest(req);
  if (!origin || tried.has(origin) || tried.size >= 10) return;
  tried.add(origin);
  verifying = true;
  const candidates = origin.startsWith('http://') ? [origin.replace('http://', 'https://'), origin] : [origin];
  (async () => {
    for (const base of candidates) {
      try {
        const res = await fetch(`${base}/health?_t=${Date.now()}`, {
          signal: AbortSignal.timeout(10_000),
          headers: { 'User-Agent': 'gzw-keepalive', 'Cache-Control': 'no-cache' },
          redirect: 'follow'
        });
        if (res.body && res.body.cancel) res.body.cancel().catch(() => {});
        // Xác minh có header X-Bot-Instance (đúng server GZW, kể cả khi worker khác trả lời)
        if (res.ok && res.headers.get(INSTANCE_HEADER)) {
          saveLearnedUrl(base);
          if (!timer) schedule(base, 'tự học từ request');
          return;
        }
      } catch { /* thử ứng viên tiếp theo */ }
    }
    setTimeout(() => tried.delete(origin), 5 * 60_000).unref();
  })().finally(() => { verifying = false; });
}

function getPublicUrl() {
  if (activeUrl) return activeUrl.replace(/\/health$/i, '');
  const saved = readSavedUrl();
  if (saved) return saved.replace(/\/+$/, '');
  if (env.KEEPALIVE_URL) {
    const u = buildHealthUrl(env.KEEPALIVE_URL);
    if (u) return u.replace(/\/health$/i, '');
  }
  return '';
}

const status = () => ({ active: Boolean(timer), url: activeUrl, intervalSec: Math.round(getIntervalMs() / 1000) });

module.exports = { start, learnFromRequest, originFromRequest, status, getPublicUrl, buildHealthUrl, INSTANCE_ID, INSTANCE_HEADER };
