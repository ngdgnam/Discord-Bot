'use strict';

require('./monitor/safeStdio').installSafeStdio();

/**
 * Supervisor: chạy bot như một tiến trình con và giữ cho nó luôn sống.
 *  - Tiến trình chết (lỗi, OOM-kill, bị kill...) -> chạy lại với thời gian chờ tăng dần, báo webhook kèm nguyên nhân.
 *  - Tiến trình TREO (vòng lặp sự kiện bị kẹt, không còn gửi heartbeat) -> kill rồi chạy lại.
 *  - Bot tự thoát mã 0 mà supervisor không hề nhận lệnh tắt (ví dụ chỉ tiến trình con bị SIGTERM) -> vẫn chạy lại.
 *  - Lỗi cấu hình (mã 78: sai token, thiếu intents) -> không chạy lại vô hạn, chờ người sửa.
 */

const { spawn } = require('child_process');
const path = require('path');
const env = require('./config/env');
const notifier = require('./monitor/webhookNotifier');

const EXIT_CONFIG = 78;
const log = (msg) => console.log(`[supervisor] ${msg}`);

// SUPERVISOR_ENTRY chỉ dùng cho test tự động (thay file bot thật bằng một tiến trình giả).
const ENTRY = process.env.SUPERVISOR_ENTRY || path.join(__dirname, 'index.js');
const HANG_MS = env.HANG_TIMEOUT_SECONDS * 1000;
const SHUTDOWN_GRACE_MS = env.SHUTDOWN_GRACE_SECONDS * 1000;

let restarts = 0;
let stopping = false;
let child = null;
let hangTimer = null;
const crashTimes = [];

function delayFor() {
  const now = Date.now();
  while (crashTimes.length && now - crashTimes[0] > 2 * 60_000) crashTimes.shift();
  if (crashTimes.length >= 5) return 60_000; // chết liên tục: chờ lâu hơn
  return Math.min(30_000, 2000 * 2 ** Math.max(0, crashTimes.length - 1));
}

function describeLast(info) {
  if (!info) return 'chưa nhận được nhịp tim nào (chết ngay lúc khởi động)';
  const ago = Math.round((Date.now() - info.receivedAt) / 1000);
  return `RAM ${info.rssMB} MB · độ trễ vòng lặp ${info.lagMs} ms · ${info.ready ? 'đã kết nối Discord' : 'chưa kết nối Discord'} (${ago} giây trước)`;
}

function run() {
  const startedAt = Date.now();
  const state = { lastBeat: startedAt, last: null, killedForHang: false };

  // Kênh thứ 4 là IPC để bot gửi heartbeat; 3 kênh đầu giữ nguyên log ra console.
  child = spawn(process.execPath, [ENTRY], {
    stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
    env: { ...process.env, SUPERVISOR_RESTARTS: String(restarts) }
  });
  const me = child;

  me.on('error', (err) => log(`Không chạy được bot: ${err.message}`));
  me.on('message', (msg) => {
    if (!msg || msg.type !== 'heartbeat') return;
    state.lastBeat = Date.now();
    state.last = { ...msg, receivedAt: state.lastBeat };
  });

  // Canh nhịp tim: không có heartbeat quá HANG_MS thì coi là treo.
  clearInterval(hangTimer);
  hangTimer = setInterval(() => {
    if (stopping || child !== me || state.killedForHang) return;
    const silent = Date.now() - state.lastBeat;
    if (silent <= HANG_MS) return;

    state.killedForHang = true;
    const silentSec = Math.round(silent / 1000);
    log(`Bot không phản hồi ${silentSec} giây (nghi bị treo). Đang kill để chạy lại. Lần cuối: ${describeLast(state.last)}.`);
    notifier.notify({
      level: 'error',
      title: '🧊 Bot bị treo, supervisor đang buộc khởi động lại',
      description: `Không nhận được nhịp tim trong **${silentSec} giây** (ngưỡng ${env.HANG_TIMEOUT_SECONDS} giây). Vòng lặp sự kiện của bot có thể đang bị kẹt.\nLần cuối còn phản hồi: ${describeLast(state.last)}.`,
      dedupeMs: 0,
      ping: true
    });
    // Vòng lặp bị kẹt thì handler SIGTERM không chạy được, nên sau vài giây phải SIGKILL.
    try { me.kill('SIGTERM'); } catch { /* đã chết */ }
    setTimeout(() => { try { me.kill('SIGKILL'); } catch { /* đã chết */ } }, 5000).unref();
  }, Math.max(1000, Math.min(15_000, Math.floor(HANG_MS / 3))));
  hangTimer.unref();

  me.on('exit', async (code, signal) => {
    if (child === me) child = null;
    clearInterval(hangTimer);

    // Ctrl+C / kill gửi tín hiệu cho cả supervisor lẫn bot gần như cùng lúc: chờ một chút để chắc chắn
    // supervisor đã ghi nhận lệnh tắt trước khi coi việc bot thoát mã 0 là "ngoài ý muốn".
    if (code === 0 && !stopping) await new Promise((resolve) => setTimeout(resolve, 300));

    if (stopping) {
      log('Bot đã dừng, supervisor dừng theo.');
      await notifier.flush(3000);
      process.exit(code ?? 0);
    }
    if (code === EXIT_CONFIG) {
      log('Bot dừng do lỗi cấu hình. Sửa xong rồi chạy lại, supervisor không tự khởi động lại.');
      await notifier.flush(3000);
      process.exit(EXIT_CONFIG);
    }

    if (Date.now() - startedAt > 5 * 60_000) crashTimes.length = 0; // chạy ổn định đủ lâu thì coi như hết chuỗi lỗi
    crashTimes.push(Date.now());
    const wait = delayFor();
    restarts++;

    const reason = state.killedForHang
      ? 'bị treo (không phản hồi), đã bị supervisor kill'
      : signal ? `tín hiệu ${signal}` : `mã thoát ${code}`;
    const ranFor = Math.round((Date.now() - startedAt) / 1000);
    const hint = state.killedForHang
      ? 'Vòng lặp sự kiện bị kẹt quá lâu. Nếu lặp lại, kiểm tra tác vụ đồng bộ nặng (backup DB lớn, vòng lặp vô hạn).'
      : signal === 'SIGKILL'
        ? `Bị tắt cưỡng bức, thường do **hết RAM (OOM)** hoặc nền tảng hosting dừng tiến trình. Lần cuối còn phản hồi: ${describeLast(state.last)}.`
        : code === 0
          ? 'Bot tự thoát (mã 0) mà không có lệnh tắt từ supervisor, thường do chỉ tiến trình con bị gửi tín hiệu dừng. Supervisor bật lại để bot không bị offline.'
          : code === 1
            ? 'Bot tự thoát để khởi động lại sạch (lỗi nghiêm trọng, mất kết nối không phục hồi hoặc vượt ngưỡng RAM). Chi tiết ở các tin báo ngay trước đó.'
            : 'Xem log của bot để biết chi tiết.';
    log(`Bot dừng bất thường (${reason}). Chạy lại sau ${Math.round(wait / 1000)} giây (lần ${restarts}).`);
    notifier.notify({
      level: 'error',
      title: '💀 Tiến trình bot đã dừng bất thường',
      description: `Nguyên nhân: **${reason}**.\n${hint}\nSupervisor sẽ chạy lại sau **${Math.round(wait / 1000)} giây**.`,
      fields: [
        { name: 'Đã chạy được', value: ranFor >= 120 ? `${Math.round(ranFor / 60)} phút` : `${ranFor} giây`, inline: true },
        { name: 'Lần khởi động lại', value: String(restarts), inline: true },
        { name: 'Sập liên tiếp (2 phút)', value: String(crashTimes.length), inline: true },
        { name: 'Thời điểm sập', value: `<t:${Math.floor(Date.now() / 1000)}:T>`, inline: true }
      ],
      dedupeMs: 0,
      ping: true
    });
    setTimeout(run, wait);
  });
}

function stop(signal) {
  if (stopping) return;
  stopping = true;
  log(`Nhận ${signal}, đang tắt bot…`);
  if (!child) return process.exit(0);
  // Cho bot đủ thời gian tắt gọn (backup lần cuối + đóng DB), rồi mới SIGKILL.
  child.kill(signal);
  const target = child;
  setTimeout(() => { try { target.kill('SIGKILL'); } catch { /* đã chết */ } }, SHUTDOWN_GRACE_MS).unref();
}
process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));

if (!env.DISCORD_TOKEN) {
  console.error('❌ Thiếu biến môi trường DISCORD_TOKEN. Hãy đặt biến này ở nơi chạy bot (Secrets/Variables), xem README.');
  process.exit(EXIT_CONFIG);
}

log('Supervisor đã bật.');
run();
