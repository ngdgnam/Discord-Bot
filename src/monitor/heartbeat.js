'use strict';

/**
 * Nhịp tim giữa bot (tiến trình con) và supervisor (tiến trình cha) qua kênh IPC.
 *
 * - Bot gửi {type:'heartbeat'} mỗi HEARTBEAT_MS. Nếu vòng lặp sự kiện của bot bị treo (vòng lặp vô hạn,
 *   tác vụ đồng bộ quá nặng, deadlock...) thì nhịp tim ngừng, supervisor phát hiện và kill rồi chạy lại.
 *   Trước đây supervisor chỉ biết khi tiến trình CHẾT, không biết khi nó TREO.
 * - Nếu supervisor chết đột ngột (kênh IPC đóng) mà bot vẫn chạy, bot tự tắt gọn để khi hosting bật lại
 *   supervisor mới thì không bị chạy trùng 2 bản bot cùng một token.
 *
 * Không có kênh IPC (npm run dev, AUTO_SUPERVISE=false, chạy dưới PM2/Docker không qua supervisor) thì không làm gì.
 */

const { monitorEventLoopDelay } = require('perf_hooks');
const { gatewayStatus } = require('./healthState');

const HEARTBEAT_MS = 10_000;
let timer = null;
let histogram = null;

const canSend = () => typeof process.send === 'function' && process.connected;

function start(client) {
  if (timer || !canSend()) return false;

  try {
    histogram = monitorEventLoopDelay({ resolution: 20 });
    histogram.enable();
  } catch { histogram = null; }

  const beat = () => {
    if (!canSend()) return;
    let lagMs = 0;
    if (histogram) {
      // max là độ trễ vòng lặp lớn nhất kể từ nhịp trước (nanogiây -> mili giây)
      lagMs = Math.round(histogram.max / 1e6);
      histogram.reset();
    }
    try {
      process.send({
        type: 'heartbeat',
        at: Date.now(),
        rssMB: Math.round(process.memoryUsage().rss / 1048576),
        lagMs: Number.isFinite(lagMs) ? lagMs : 0,
        ready: gatewayStatus(client).ok
      });
    } catch { /* kênh vừa đóng: sự kiện 'disconnect' sẽ xử lý */ }
  };

  beat();
  timer = setInterval(beat, HEARTBEAT_MS);
  timer.unref();

  // Supervisor đã mất: tắt gọn qua đường SIGTERM sẵn có (backup lần cuối, đóng DB, đăng xuất Discord).
  process.once('disconnect', () => {
    process.stderr.write('[monitor] Mất liên lạc với supervisor, bot tự tắt để tránh chạy trùng.\n');
    try { process.kill(process.pid, 'SIGTERM'); } catch { process.exit(1); }
    // Phòng khi handler SIGTERM không được cài hoặc bị kẹt.
    setTimeout(() => process.exit(1), 25_000).unref();
  });

  return true;
}

module.exports = { start, HEARTBEAT_MS };
