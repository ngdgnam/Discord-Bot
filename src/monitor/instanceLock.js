'use strict';

/**
 * Khoá tiến trình đơn (single-instance lock) cho Plesk/Passenger:
 * Khi tiến trình bot mới khởi động (sau deploy hoặc restart), nếu tiến trình bot cũ vẫn còn sót
 * (chưa kịp tắt hoặc bị kẹt từ bản code cũ), tự động dừng tiến trình cũ trước khi đăng nhập Discord.
 * Nhờ vậy không bao giờ có 2 bản bot chạy song song gây lỗi 40060 / giữ code cũ.
 */

const fs = require('fs');
const path = require('path');

const DEFAULT_LOCK_FILE = path.join(__dirname, '..', '..', 'data', 'bot.lock');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err && err.code === 'EPERM';
  }
}

function isLikelyOurNode(pid) {
  if (process.platform !== 'linux') return true;
  try {
    const cmd = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').replace(/\0/g, ' ');
    return /node|lsnode/i.test(cmd);
  } catch {
    return true;
  }
}

function readLock(lockFile) {
  try {
    const data = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
    return data && Number.isInteger(data.pid) ? data : null;
  } catch {
    return null;
  }
}

async function acquireInstanceLock(lockFile = DEFAULT_LOCK_FILE) {
  fs.mkdirSync(path.dirname(lockFile), { recursive: true });
  const prev = readLock(lockFile);

  if (prev && prev.pid !== process.pid && isPidAlive(prev.pid) && isLikelyOurNode(prev.pid)) {
    try { process.kill(prev.pid, 'SIGTERM'); } catch { /* bỏ qua */ }
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline && isPidAlive(prev.pid)) {
      await sleep(150);
    }
    if (isPidAlive(prev.pid)) {
      try { process.kill(prev.pid, 'SIGKILL'); } catch { /* bỏ qua */ }
      await sleep(250);
    }
  }

  fs.writeFileSync(lockFile, JSON.stringify({ pid: process.pid, startedAt: Date.now() }));
  const release = () => {
    try {
      const cur = readLock(lockFile);
      if (cur && cur.pid === process.pid) fs.rmSync(lockFile, { force: true });
    } catch { /* bỏ qua */ }
  };
  process.once('exit', release);
  return { lockFile, release };
}

module.exports = { acquireInstanceLock, isPidAlive };
