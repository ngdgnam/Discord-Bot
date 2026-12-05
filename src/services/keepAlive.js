'use strict';

/**
 * Giữ tiến trình sống trên hosting kiểu Passenger (Plesk, cPanel...): các hosting này tắt tiến trình khi không có
 * request nào trong vài phút (passenger_pool_idle_time, mặc định 300 giây), kéo theo bot Discord offline và lệnh
 * slash báo "The application did not respond" cho tới khi có người mở web / restart app.
 *
 * Bot tự gọi /health qua URL công khai của chính mình mỗi KEEPALIVE_INTERVAL_MINUTES phút để hosting coi như
 * vẫn có người truy cập.
 *  - Đặt KEEPALIVE_URL (ví dụ https://gzw.hqmt.io.vn) để chỉ định URL.
 *  - Không đặt: khi chạy trong Passenger, bot TỰ HỌC URL từ request đầu tiên đi qua Passenger (Passenger chỉ bật app
 *    khi có request, nên luôn có ít nhất 1 request). URL học được chỉ được dùng sau khi xác minh: gọi thử /health
 *    và kiểm tra header X-Bot-Instance trùng với mã của chính tiến trình này (chống Host header giả).
 *    Tắt tự học bằng KEEPALIVE_AUTO=false.
 */

const crypto = require('crypto');
const env = require('../config/env');

const log = (msg) => process.stderr.write(`[keepalive] ${msg}\n`);
const INSTANCE_ID = crypto.randomBytes(8).toString('hex');
const INSTANCE_HEADER = 'x-bot-instance';

let timer = null;
let fails = 0;
let activeUrl = null;
const tried = new Set();
let verifying = false;

const inPassenger = () => Boolean(process.env.IN_PASSENGER || Object.keys(process.env).some((k) => k.startsWith('PASSENGER_')));

async function ping(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000), headers: { 'User-Agent': 'gzw-keepalive' } });
    if (res.body && res.body.cancel) res.body.cancel().catch(() => {});
    if (fails >= 3) log('Đã ping lại được.');
    fails = 0;
  } catch (err) {
    fails++;
    if (fails === 3) {
      const reason = err.name === 'TimeoutError' ? 'quá thời gian' : err.message;
      log(`Không ping được ${url}: ${reason}. Kiểm tra KEEPALIVE_URL.`);
      try {
        require('../monitor/webhookNotifier').notify({
          level: 'warn',
          title: '⚠️ KeepAlive không tự ping được web',
          description: `Không gọi được \`${url}\` (${reason}). Hosting Plesk có thể chặn tự gọi domain nội bộ — hãy dùng thêm UptimeRobot ping \`${url}\` mỗi 5 phút để giữ app luôn Running.`,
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

function schedule(base, source) {
  const url = buildHealthUrl(base) || `${base.replace(/\/+$/, '')}/health`;
  activeUrl = url;
  timer = setInterval(() => ping(url), env.KEEPALIVE_INTERVAL_MINUTES * 60_000);
  timer.unref();
  setTimeout(() => ping(url), 15_000).unref();
  log(`Bật (${source}), ping ${url} mỗi ${env.KEEPALIVE_INTERVAL_MINUTES} phút.`);
}

function start() {
  if (timer) return true;
  if (!env.KEEPALIVE_URL) {
    if (env.KEEPALIVE_AUTO && inPassenger()) log('Chưa đặt KEEPALIVE_URL: sẽ tự học URL công khai từ request đầu tiên qua Passenger.');
    return false;
  }
  const healthUrl = buildHealthUrl(env.KEEPALIVE_URL);
  if (!healthUrl) {
    log('KEEPALIVE_URL không hợp lệ, bỏ qua.');
    return false;
  }
  schedule(healthUrl, 'KEEPALIVE_URL');
  return true;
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
  // Thử https trước (nginx của Plesk thường chuyển http -> https).
  const candidates = origin.startsWith('http://') ? [origin.replace('http://', 'https://'), origin] : [origin];
  (async () => {
    for (const base of candidates) {
      try {
        const res = await fetch(`${base}/health`, { signal: AbortSignal.timeout(10_000), headers: { 'User-Agent': 'gzw-keepalive' }, redirect: 'manual' });
        if (res.body && res.body.cancel) res.body.cancel().catch(() => {});
        if (res.headers.get(INSTANCE_HEADER) === INSTANCE_ID) {
          if (!timer) schedule(base, 'tự học từ request');
          return;
        }
      } catch { /* thử ứng viên tiếp theo */ }
    }
    // Không xác minh được (mạng chập chờn...): cho phép thử lại origin này sau 5 phút.
    setTimeout(() => tried.delete(origin), 5 * 60_000).unref();
  })().finally(() => { verifying = false; });
}

const status = () => ({ active: Boolean(timer), url: activeUrl });

module.exports = { start, learnFromRequest, originFromRequest, status, buildHealthUrl, INSTANCE_ID, INSTANCE_HEADER };
