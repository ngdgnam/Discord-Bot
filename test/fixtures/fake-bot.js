'use strict';

/**
 * "Bot giả" dùng cho test supervisor (qua SUPERVISOR_ENTRY): chỉ gửi heartbeat thật rồi cư xử theo FAKE_MODE.
 *   ok         chạy bình thường, gửi heartbeat đều
 *   hang-once  lần chạy đầu bị treo vòng lặp sự kiện sau nhịp tim đầu tiên, các lần sau bình thường
 *   exit0      tự thoát mã 0 sau một lúc (không có lệnh tắt từ supervisor)
 */

const fs = require('fs');
const { start } = require('../../src/monitor/heartbeat');

const restarts = process.env.SUPERVISOR_RESTARTS || '0';
if (process.env.FAKE_MARKER) fs.appendFileSync(process.env.FAKE_MARKER, `${restarts}\n`);

start({ isReady: () => true });
process.on('SIGTERM', () => process.exit(0));

const mode = process.env.FAKE_MODE || 'ok';
if (mode === 'hang-once' && restarts === '0') {
  setTimeout(() => { for (;;) { /* chặn vòng lặp sự kiện giống bot bị treo thật */ } }, 800);
} else if (mode === 'exit0') {
  setTimeout(() => process.exit(0), 300);
} else {
  setInterval(() => {}, 1000);
}
