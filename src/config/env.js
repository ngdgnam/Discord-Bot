'use strict';


const fs = require('fs');
const path = require('path');

/**
 * Nạp biến môi trường từ .env bằng API gốc của Node.js 25 (process.loadEnvFile) — không cần gói dotenv.
 * Có fallback tự phân tích nhẹ nếu chạy trên bản Node cũ hơn hoặc gặp ký tự đặc biệt.
 */
function loadLocalEnvFile(filePath = path.join(process.cwd(), '.env')) {
  if (!fs.existsSync(filePath)) return;
  if (typeof process.loadEnvFile === 'function') {
    try {
      process.loadEnvFile(filePath);
      return;
    } catch { /* fallback sang bộ phân tích nhẹ bên dưới */ }
  }
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      const key = line.slice(0, eq).replace(/^export\s+/, '').trim();
      if (!key || process.env[key] !== undefined) continue;
      let val = line.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      process.env[key] = val;
    }
  } catch { /* bỏ qua nếu không đọc được .env */ }
}

loadLocalEnvFile();

// Các biến có thể đọc từ file qua <TÊN>_FILE (kiểu Docker secrets).
const FILE_CAPABLE = [
  'DISCORD_TOKEN', 'CLIENT_ID', 'GUILD_ID', 'CASH_PRIZE_APPROVER_IDS',
  'ERROR_WEBHOOK_URL', 'DASHBOARD_TOKEN', 'BACKUP_WEBHOOK_URL', 'SUPER_ADMIN_IDS',
  'CLOUDFLARE_TUNNEL_TOKEN'
];

for (const name of FILE_CAPABLE) {
  if (process.env[name]) continue;
  const file = process.env[`${name}_FILE`];
  if (!file) continue;
  try {
    process.env[name] = fs.readFileSync(file, 'utf8').trim();
  } catch (err) {
    process.stderr.write(`[env] Không đọc được ${name}_FILE (${file}): ${err.message}\n`);
  }
}

const raw = (name) => {
  const v = process.env[name];
  return v === undefined || v === null ? '' : String(v).trim();
};
const str = (name, def = '') => raw(name) || def;
const int = (name, def, { min = -Infinity, max = Infinity } = {}) => {
  const n = Number.parseInt(raw(name), 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};
const bool = (name, def) => {
  const v = raw(name).toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(v)) return true;
  if (['0', 'false', 'no', 'off'].includes(v)) return false;
  return def;
};
const list = (name) => raw(name).split(',').map((s) => s.trim()).filter(Boolean);

/**
 * Ngưỡng RAM mặc định: 85% giới hạn bộ nhớ của container/cgroup (nếu có), để bot tự khởi động lại GỌN
 * (có backup lần cuối) trước khi hệ điều hành OOM-kill. Không phát hiện được giới hạn thì trả về 0 (tắt).
 */
function autoMemoryLimitMb() {
  try {
    const limit = typeof process.constrainedMemory === 'function' ? Number(process.constrainedMemory()) : 0;
    // Một số bản Node trả về số khổng lồ khi không bị giới hạn: coi >= 1 TiB là "không giới hạn".
    if (Number.isFinite(limit) && limit > 0 && limit < 2 ** 40) return Math.floor((limit / 1048576) * 0.85);
  } catch { /* không đọc được thì tắt */ }
  return 0;
}
// URL webhook hay bị dán thừa dấu nháy, dấu "/" cuối hoặc "?wait=true": gọt bớt để không bị coi là sai định dạng.
const webhookUrl = (name) => raw(name).replace(/^["'`\s]+|["'`\s]+$/g, '').split(/[?#]/)[0].replace(/\/+$/, '');

// Gọt token Cloudflare Tunnel nếu người dùng dán nguyên lệnh "cloudflared(.exe) service install eyJ..." hoặc "--token eyJ..."
// Lưu ý: Token Cloudflare dùng Base64 chuẩn (có thể chứa +, /, =) nên KHÔNG dùng \b ở cuối!
const tunnelToken = (name) => {
  const cleaned = raw(name).replace(/^["'`\s]+|["'`\s]+$/g, '');
  if (!cleaned) return '';
  const match = cleaned.match(/eyJ[A-Za-z0-9+/=_-]{20,}/);
  return match ? match[0] : cleaned;
};

/** Trả về danh sách tên biến bắt buộc còn thiếu. */
function missing(names) {
  return names.filter((n) => !raw(n));
}

module.exports = Object.freeze({
  // --- Bot (bắt buộc: DISCORD_TOKEN; CLIENT_ID cần khi deploy lệnh) ---
  DISCORD_TOKEN: str('DISCORD_TOKEN'),
  CLIENT_ID: str('CLIENT_ID'),
  GUILD_ID: str('GUILD_ID'),
  CASH_PRIZE_APPROVER_IDS: list('CASH_PRIZE_APPROVER_IDS'),

  // --- Thông báo cập nhật bot ---
  UPDATE_CHANNEL_ID: str('UPDATE_CHANNEL_ID', '1579683145006055474'),
  AUTO_ANNOUNCE_UPDATES: bool('AUTO_ANNOUNCE_UPDATES', true),

  // --- Thông báo lỗi qua Discord webhook ---
  ERROR_WEBHOOK_URL: webhookUrl('ERROR_WEBHOOK_URL'),
  ALERT_MENTION_USER_ID: str('ALERT_MENTION_USER_ID'), // ping người này khi có sự cố nghiêm trọng
  CAPTURE_CONSOLE_ERRORS: bool('CAPTURE_CONSOLE_ERRORS', true), // gửi cả console.error của bot lên webhook

    // --- Backup dữ liệu qua webhook (mặc định dùng chung ERROR_WEBHOOK_URL) ---
  BACKUP_ENABLED: bool('BACKUP_ENABLED', true),
  BACKUP_WEBHOOK_URL: webhookUrl('BACKUP_WEBHOOK_URL') || webhookUrl('ERROR_WEBHOOK_URL'),
  BACKUP_INTERVAL_MINUTES: int('BACKUP_INTERVAL_MINUTES', 5, { min: 1, max: 1440 }),
  BACKUP_KEEP: int('BACKUP_KEEP', 24, { min: 2, max: 200 }),   // số bản backup giữ lại trong kênh

  // --- Báo cáo định kỳ qua webhook ---
  REPORT_INTERVAL_MINUTES: int('REPORT_INTERVAL_MINUTES', 5, { min: 1, max: 60 }),

  // --- Tự khắc phục ---
  AUTO_FIX: bool('AUTO_FIX', true),
  AUTO_SUPERVISE: bool('AUTO_SUPERVISE', true),             // chạy dưới supervisor để tự bật lại bot sau khi tiến trình sập
  AUTO_DEPLOY_COMMANDS: bool('AUTO_DEPLOY_COMMANDS', true), // tự đăng ký slash command lên Discord khi danh sách lệnh thay đổi
  RECOVERY_GRACE_SECONDS: int('RECOVERY_GRACE_SECONDS', 120, { min: 20, max: 3600 }), // mất kết nối bao lâu thì chủ động làm mới
  RECOVERY_MAX_ATTEMPTS: int('RECOVERY_MAX_ATTEMPTS', 5, { min: 1, max: 50 }),         // quá số lần này -> thoát để supervisor khởi động lại
  MAX_MEMORY_MB: int('MAX_MEMORY_MB', autoMemoryLimitMb(), { min: 0 }),                // không đặt = tự tính (85% giới hạn RAM của container); 0 = tắt
  HIGH_PING_MS: int('HIGH_PING_MS', 1500, { min: 100 }),
  HANG_TIMEOUT_SECONDS: int('HANG_TIMEOUT_SECONDS', 120, { min: 5, max: 3600 }),        // supervisor: bot không "báo còn sống" quá lâu (treo vòng lặp sự kiện) thì kill và chạy lại
  SHUTDOWN_GRACE_SECONDS: int('SHUTDOWN_GRACE_SECONDS', 20, { min: 5, max: 300 }),      // supervisor: chờ bot tắt gọn (backup lần cuối) tối đa bao lâu trước khi SIGKILL

  // --- Giữ tiến trình sống trên hosting tắt tiến trình khi rảnh (Passenger/Plesk) ---
  KEEPALIVE_URL: str('KEEPALIVE_URL'),
  KEEPALIVE_INTERVAL_SECONDS: int('KEEPALIVE_INTERVAL_SECONDS', 25, { min: 15, max: 300 }),
  KEEPALIVE_INTERVAL_MINUTES: int('KEEPALIVE_INTERVAL_MINUTES', 2, { min: 1, max: 30 }),
  KEEPALIVE_AUTO: bool('KEEPALIVE_AUTO', true), // chạy trong Passenger mà chưa đặt KEEPALIVE_URL: tự học URL công khai từ request

  // --- Web báo tình hình ---
  DASHBOARD_ENABLED: bool('DASHBOARD_ENABLED', true),
  PORT: int('PORT', 3000, { min: 1, max: 65535 }),
  HOST: str('HOST', '0.0.0.0'),
  DASHBOARD_TOKEN: str('DASHBOARD_TOKEN'), // đặt để bắt buộc đăng nhập và xem đầy đủ chi tiết lỗi

  // --- Cloudflare Tunnel (mở dashboard qua tên miền riêng, vd: gzw.hqmt.io.vn) ---
  CLOUDFLARE_TUNNEL_ENABLED: bool('CLOUDFLARE_TUNNEL_ENABLED', true),
  CLOUDFLARE_TUNNEL_TOKEN: tunnelToken('CLOUDFLARE_TUNNEL_TOKEN'),
  CLOUDFLARE_TUNNEL_PROTOCOL: str('CLOUDFLARE_TUNNEL_PROTOCOL', 'http2'),
  PUBLIC_URL: str('PUBLIC_URL', 'https://gzw.hqmt.io.vn'),

    // Danh sách ID quản trị ngầm (không hiển thị ở đâu cả)
  SUPER_ADMIN_IDS: list('SUPER_ADMIN_IDS'),

  missing
});