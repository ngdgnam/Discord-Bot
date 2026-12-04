'use strict';

/**
 * Kiểm tra sức khoẻ cho Docker HEALTHCHECK, systemd, cron hay giám sát ngoài.
 * Thoát mã 0 nếu bot khoẻ, mã 1 nếu không. Gọi /health của chính web trạng thái (src/monitor/statusServer.js):
 * trả 503 khi bot mất kết nối Discord quá RECOVERY_GRACE_SECONDS, và cũng lỗi khi vòng lặp sự kiện bị treo.
 *
 *   node scripts/healthcheck.js        (hoặc: npm run healthcheck)
 */

const env = require('../src/config/env');

if (!env.DASHBOARD_ENABLED) {
  console.log('Web trạng thái đang tắt (DASHBOARD_ENABLED=false), không có gì để kiểm tra.');
  process.exit(0);
}

// HOST mặc định 0.0.0.0 (nghe mọi địa chỉ) thì kiểm tra qua localhost.
const host = ['', '0.0.0.0', '::'].includes(env.HOST) ? '127.0.0.1' : env.HOST;
const url = `http://${host}:${env.PORT}/health`;

fetch(url, { signal: AbortSignal.timeout(8000) })
  .then(async (res) => {
    const body = await res.text().catch(() => '');
    if (res.ok) {
      console.log(`OK ${body}`);
      process.exit(0);
    }
    console.error(`KHÔNG KHOẺ (HTTP ${res.status}) ${body}`);
    process.exit(1);
  })
  .catch((err) => {
    console.error(`KHÔNG KẾT NỐI ĐƯỢC ${url}: ${err.name === 'TimeoutError' ? 'quá thời gian' : err.message}`);
    process.exit(1);
  });
