'use strict';

const fs = require('fs');
const path = require('path');
const https = require('https');
const { spawn, execFileSync } = require('child_process');
const env = require('../config/env');

let child = null;
let stopping = false;
let restartTimer = null;

function isExecutable(filePath) {
  try {
    if (!fs.existsSync(filePath)) return false;
    if (process.platform !== 'win32') fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function findInPath(cmd) {
  try {
    const checker = process.platform === 'win32' ? 'where' : 'which';
    const out = execFileSync(checker, [cmd], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    return out.split(/\r?\n/)[0] || null;
  } catch {
    return null;
  }
}

function downloadFile(url, dest, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 5) return reject(new Error('Quá nhiều chuyển hướng khi tải cloudflared'));
    https.get(url, { headers: { 'User-Agent': 'GZW-Discord-Bot' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return resolve(downloadFile(res.headers.location, dest, redirects + 1));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode} khi tải cloudflared`));
      }
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      const tmp = `${dest}.tmp`;
      const out = fs.createWriteStream(tmp);
      res.pipe(out);
      out.on('finish', () => {
        out.close(() => {
          fs.renameSync(tmp, dest);
          fs.chmodSync(dest, 0o755);
          resolve(dest);
        });
      });
      out.on('error', (err) => {
        try { fs.unlinkSync(tmp); } catch { /* ignore */ }
        reject(err);
      });
    }).on('error', reject);
  });
}

async function resolveBinary() {
  const cwd = process.cwd();
  const candidates = process.platform === 'win32'
    ? [
        path.join(cwd, 'bin', 'cloudflared.exe'),
        path.join(cwd, 'cloudflared.exe')
      ]
    : [
        path.join(cwd, 'bin', 'cloudflared-linux-amd64'),
        path.join(cwd, 'bin', 'cloudflared'),
        path.join(cwd, 'cloudflared-linux-amd64'),
        path.join(cwd, 'cloudflared'),
        path.join(cwd, 'data', 'cloudflared'),
        '/tmp/cloudflared'
      ];

  for (const p of candidates) {
    if (isExecutable(p)) return p;
    if (fs.existsSync(p) && process.platform !== 'win32') {
      try { fs.chmodSync(p, 0o755); return p; } catch { /* ignore */ }
    }
  }

  const sys = findInPath(process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared');
  if (sys) return sys;

  if (process.platform !== 'linux') return null;

  const arch = process.arch === 'arm64' ? 'arm64' : 'amd64';
  const url = `https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${arch}`;
  const target = path.join(cwd, 'data', 'cloudflared');
  console.log(`[tunnel] Đang tải cloudflared (${arch}) cho dashboard...`);
  try {
    return await downloadFile(url, target);
  } catch (err) {
    const fallback = '/tmp/cloudflared';
    console.warn(`[tunnel] Không lưu được vào data/ (${err.message}), thử /tmp/cloudflared...`);
    return downloadFile(url, fallback);
  }
}

function spawnTunnel(binPath, token) {
  if (stopping || child) return;
  const proc = spawn(binPath, ['tunnel', '--no-autoupdate', 'run', '--token', token], {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  });
  child = proc;

  const onLine = (buf) => {
    const text = buf.toString();
    if (/Registered tunnel connection/i.test(text)) {
      console.log('🌐 [tunnel] Cloudflare Tunnel đã kết nối (gzw.hqmt.io.vn -> localhost:' + env.PORT + ').');
    } else if (/ERR|error|failed/i.test(text) && !/context canceled/i.test(text)) {
      const clean = text.replace(token, '[TOKEN]').trim().split('\n')[0];
      if (clean) process.stderr.write(`[tunnel] ${clean}\n`);
    }
  };

  proc.stdout?.on('data', onLine);
  proc.stderr?.on('data', onLine);

  proc.on('exit', (code) => {
    if (child === proc) child = null;
    if (stopping) return;
    process.stderr.write(`[tunnel] cloudflared thoát (mã ${code}), thử bật lại sau 5 giây...\n`);
    clearTimeout(restartTimer);
    restartTimer = setTimeout(() => spawnTunnel(binPath, token), 5000);
    restartTimer.unref?.();
  });

  proc.on('error', (err) => {
    if (child === proc) child = null;
    process.stderr.write(`[tunnel] Lỗi tiến trình cloudflared: ${err.message}\n`);
  });
}

async function start() {
  if (!env.CLOUDFLARE_TUNNEL_ENABLED || !env.CLOUDFLARE_TUNNEL_TOKEN) return false;
  stopping = false;
  try {
    const binPath = await resolveBinary();
    if (!binPath) {
      process.stderr.write('[tunnel] Không tìm thấy binary cloudflared trên hệ thống.\n');
      return false;
    }
    spawnTunnel(binPath, env.CLOUDFLARE_TUNNEL_TOKEN);
    return true;
  } catch (err) {
    process.stderr.write(`[tunnel] Không khởi động được Cloudflare Tunnel: ${err.message}\n`);
    return false;
  }
}

function stop() {
  stopping = true;
  clearTimeout(restartTimer);
  restartTimer = null;
  if (child) {
    try { child.kill('SIGTERM'); } catch { /* ignore */ }
    child = null;
  }
}

process.once('exit', stop);

module.exports = { start, stop, resolveBinary };
