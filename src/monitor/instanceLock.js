'use strict';

/**
 * Khoá tiến trình đơn (Leader / Standby) cho Plesk / Phusion Passenger:
 * - Trên Passenger, khi có nhiều request HTTP cùng lúc, Passenger có thể mở thêm tiến trình phụ (Worker #2, #3...).
 * - Nếu tiến trình chính (Leader) đang chạy CÙNG phiên bản code: tiến trình phụ KHÔNG giết Leader và KHÔNG đăng nhập Discord
 *   (chỉ chạy chế độ Standby phục vụ Web Dashboard), chấm dứt hoàn toàn vòng lặp giết nhau làm cháy hạn mức 1.000 phiên/ngày!
 * - Nếu vừa deploy bản code MỚI (khác codeVersion): tiến trình mới mới dừng Leader cũ và tiếp quản kết nối Discord.
 * - Nếu Leader chết bất ngờ: tiến trình Standby tự thăng cấp làm Leader và đăng nhập Discord lại gọn gàng.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT_DIR = path.join(__dirname, '..', '..');
const DEFAULT_LOCK_FILE = path.join(ROOT_DIR, 'data', 'bot.lock');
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

function getCodeVersion() {
  try {
    const headPath = path.join(ROOT_DIR, '.git', 'HEAD');
    const head = fs.readFileSync(headPath, 'utf8').trim();
    if (head.startsWith('ref:')) {
      const refPath = path.join(ROOT_DIR, '.git', head.slice(4).trim());
      if (fs.existsSync(refPath)) {
        return fs.readFileSync(refPath, 'utf8').trim().slice(0, 16);
      }
    }
    if (/^[0-9a-f]{7,40}$/i.test(head)) return head.slice(0, 16);
  } catch { /* fallback sang mtime file */ }

  const hash = crypto.createHash('sha256');
  for (const rel of ['package.json', 'src/index.js', 'src/config/changelog.json']) {
    try {
      const st = fs.statSync(path.join(ROOT_DIR, rel));
      hash.update(`${rel}:${Math.floor(st.mtimeMs)}:${st.size};`);
    } catch { /* bỏ qua */ }
  }
  return hash.digest('hex').slice(0, 16);
}

function writeLeaderLock(lockFile, codeVersion) {
  fs.mkdirSync(path.dirname(lockFile), { recursive: true });
  fs.writeFileSync(lockFile, JSON.stringify({
    pid: process.pid,
    startedAt: Date.now(),
    codeVersion
  }));
  const release = () => {
    try {
      const cur = readLock(lockFile);
      if (cur && cur.pid === process.pid) fs.rmSync(lockFile, { force: true });
    } catch { /* bỏ qua */ }
  };
  process.once('exit', release);
  return { isLeader: true, role: 'leader', leaderPid: process.pid, lockFile, codeVersion, release };
}

async function acquireInstanceLock(lockFile = DEFAULT_LOCK_FILE, { standbyIfSameCode = false, codeVersion = getCodeVersion() } = {}) {
  fs.mkdirSync(path.dirname(lockFile), { recursive: true });
  const prev = readLock(lockFile);

  if (prev && prev.pid !== process.pid && isPidAlive(prev.pid) && isLikelyOurNode(prev.pid)) {
    // Trên Passenger: nếu Leader đang sống và chạy cùng bản code -> giữ nguyên Leader, worker này chạy Standby HTTP-only!
    if (standbyIfSameCode && prev.codeVersion && prev.codeVersion === codeVersion) {
      return {
        isLeader: false,
        role: 'standby',
        leaderPid: prev.pid,
        lockFile,
        codeVersion,
        release: () => {}
      };
    }

    // Bản code mới (sau deploy) hoặc chế độ đơn tiến trình: dừng gọn Leader cũ trước khi tiếp quản.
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

  return writeLeaderLock(lockFile, codeVersion);
}

/**
 * Thử thăng cấp tiến trình Standby lên làm Leader khi Leader cũ đã tắt.
 */
function tryPromoteToLeader(lockFile = DEFAULT_LOCK_FILE, codeVersion = getCodeVersion()) {
  const prev = readLock(lockFile);
  if (prev && prev.pid !== process.pid && isPidAlive(prev.pid) && isLikelyOurNode(prev.pid)) {
    return { promoted: false, leaderPid: prev.pid };
  }
  const lock = writeLeaderLock(lockFile, codeVersion);
  return { promoted: true, lock };
}

module.exports = {
  DEFAULT_LOCK_FILE,
  acquireInstanceLock,
  tryPromoteToLeader,
  isPidAlive,
  readLock,
  getCodeVersion
};
