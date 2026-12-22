'use strict';

const fs = require('fs');
const path = require('path');
const https = require('https');
const { spawn, execFileSync } = require('child_process');
const env = require('../config/env');

const MIN_BINARY_BYTES = 1024 * 1024; // cloudflared binary luôn lớn hơn 1MB (tránh dùng nhầm file tải lỗi/rỗng)
const DOWNLOAD_TIMEOUT_MS = 60_000;

let child = null;
let stopping = false;
let restartTimer = null;
let retryDelayMs = 3_000;

const status = {
  state: 'disabled', // disabled | starting | connected | reconnecting | error
  protocol: env.CLOUDFLARE_TUNNEL_PROTOCOL || 'http2',
  binary: null,
  connectedAt: null,
  restarts: 0,
  lastError: null
};

function sanitizeToken(rawValue) {
  const cleaned = String(rawValue || '').trim().replace(/^["'`\s]+|["'`\s]+$/g, '');
  if (!cleaned) return '';
  // Token Cloudflare là Base64 chuẩn (chứa +, /, =), KHÔNG dùng \b ở cuối
  const b64 = cleaned.match(/eyJ[A-Za-z0-9+/=_-]{20,}/);
  return b64 ? b64[0] : cleaned;
}

function isValidTunnelTokenFormat(token) {
  if (!token || token.length < 30) return false;
  try {
    const json = JSON.parse(Buffer.from(token, 'base64').toString('utf8'));
    return Boolean(json && typeof json === 'object' && json.t && json.s);
  } catch {
    return false;
  }
}

function resolveToken() {
  let token = '';
  if (env.CLOUDFLARE_TUNNEL_TOKEN) token = sanitizeToken(env.CLOUDFLARE_TUNNEL_TOKEN);

  // Hỗ trợ đặt token trong file data/cloudflared.token (giữ nguyên qua mỗi lần git pull)
  if (!token) {
    const tokenFile = path.join(process.cwd(), 'data', 'cloudflared.token');
    try {
      if (fs.existsSync(tokenFile)) {
        const fromFile = sanitizeToken(fs.readFileSync(tokenFile, 'utf8'));
        if (fromFile) token = fromFile;
      }
    } catch { /* bỏ qua */ }
  }

  // Fallback từ SQLite bot_meta (chỉ lưu/dùng nếu đúng định dạng Base64 JSON Cloudflare hợp lệ)
  try {
    const { meta } = require('../database/meta');
    if (token && isValidTunnelTokenFormat(token)) {
      if (meta.get('cloudflare_tunnel_token') !== token) {
        meta.set('cloudflare_tunnel_token', token);
      }
    } else if (!token) {
      const fromMeta = sanitizeToken(meta.get('cloudflare_tunnel_token'));
      if (fromMeta && isValidTunnelTokenFormat(fromMeta)) token = fromMeta;
    }
  } catch { /* bỏ qua khi chạy test độc lập */ }

  return token;
}

function isValidBinary(filePath) {
  try {
    if (!fs.existsSync(filePath)) return false;
    const st = fs.statSync(filePath);
    if (!st.isFile() || st.size < MIN_BINARY_BYTES) return false;
    if (process.platform !== 'win32') {
      try {
        fs.accessSync(filePath, fs.constants.X_OK);
      } catch {
        fs.chmodSync(filePath, 0o755);
      }
    }
    return true;
  } catch {
    return false;
  }
}

function findInPath(cmd) {
  try {
    const checker = process.platform === 'win32' ? 'where' : 'which';
    const out = execFileSync(checker, [cmd], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    const first = out.split(/\r?\n/)[0];
    return first && isValidBinary(first) ? first : null;
  } catch {
    return null;
  }
}

function downloadFile(url, dest, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 6) return reject(new Error('Quá nhiều chuyển hướng khi tải cloudflared'));
    const req = https.get(url, { headers: { 'User-Agent': 'GZW-Discord-Bot' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return resolve(downloadFile(res.headers.location, dest, redirects + 1));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode} khi tải cloudflared`));
      }
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      const tmp = `${dest}.tmp-${process.pid}`;
      const out = fs.createWriteStream(tmp);
      res.pipe(out);
      out.on('finish', () => {
        out.close(() => {
          try {
            const st = fs.statSync(tmp);
            if (st.size < MIN_BINARY_BYTES) {
              fs.unlinkSync(tmp);
              return reject(new Error(`File tải về quá nhỏ (${st.size} bytes), có thể bị lỗi mạng`));
            }
            fs.renameSync(tmp, dest);
            if (process.platform !== 'win32') fs.chmodSync(dest, 0o755);
            resolve(dest);
          } catch (err) {
            try { fs.unlinkSync(tmp); } catch { /* ignore */ }
            reject(err);
          }
        });
      });
      out.on('error', (err) => {
        try { fs.unlinkSync(tmp); } catch { /* ignore */ }
        reject(err);
      });
    });

    req.setTimeout(DOWNLOAD_TIMEOUT_MS, () => {
      req.destroy(new Error('Hết thời gian chờ tải cloudflared (60s)'));
    });
    req.on('error', reject);
  });
}

async function resolveBinary() {
  const cwd = process.cwd();
  const candidates = process.platform === 'win32'
    ? [
        path.join(cwd, 'bin', 'cloudflared.exe'),
        path.join(cwd, 'cloudflared.exe'),
        path.join(cwd, 'data', 'cloudflared.exe')
      ]
    : [
        path.join(cwd, 'bin', 'cloudflared-linux-amd64'),
        path.join(cwd, 'bin', 'cloudflared'),
        path.join(cwd, 'cloudflared-linux-amd64'),
        path.join(cwd, 'cloudflared'),
        path.join(cwd, 'data', 'cloudflared-linux-amd64'),
        path.join(cwd, 'data', 'cloudflared'),
        '/usr/local/bin/cloudflared',
        '/usr/bin/cloudflared',
        '/tmp/cloudflared'
      ];

  for (const p of candidates) {
    if (isValidBinary(p)) return p;
  }

  const sys = findInPath(process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared');
  if (sys) return sys;

  if (process.platform === 'win32') {
    const url = 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe';
    const target = path.join(cwd, 'data', 'cloudflared.exe');
    console.log('🌐 [tunnel] Chưa có cloudflared.exe — đang tự tải bản windows-amd64 về data/cloudflared.exe...');
    return downloadFile(url, target);
  }

  if (process.platform !== 'linux') return null;

  const arch = process.arch === 'arm64' ? 'arm64' : 'amd64';
  const url = `https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${arch}`;
  const target = path.join(cwd, 'data', 'cloudflared');
  console.log(`🌐 [tunnel] Chưa có binary cloudflared — đang tự tải bản linux-${arch} về data/cloudflared...`);
  try {
    return await downloadFile(url, target);
  } catch (err) {
    const fallback = '/tmp/cloudflared';
    console.warn(`⚠️ [tunnel] Không lưu được vào data/ (${err.message}), thử tải về /tmp/cloudflared...`);
    return downloadFile(url, fallback);
  }
}

function spawnTunnel(binPath, token) {
  if (stopping || child) return;

  const baseProto = ['http2', 'quic', 'auto'].includes(String(env.CLOUDFLARE_TUNNEL_PROTOCOL || '').toLowerCase())
    ? String(env.CLOUDFLARE_TUNNEL_PROTOCOL).toLowerCase()
    : 'http2';
  // Tự xoay sang 'auto' sau 2 lần lỗi liên tiếp để tránh Error 1033 trên mạng/VPS khắt khe
  const protocol = status.restarts >= 2 && status.restarts % 2 === 0 ? 'auto' : baseProto;

  status.protocol = protocol;
  status.binary = binPath;
  status.state = status.restarts > 0 ? 'reconnecting' : 'starting';

  // Dùng --protocol http2 (TCP 443) và --edge-ip-version 4 mặc định để tránh lỗi Error 1033 trên VPS bị chặn UDP 7844/IPv6
  const args = [
    'tunnel',
    '--no-autoupdate',
    '--protocol', protocol,
    '--edge-ip-version', '4',
    'run',
    '--token', token
  ];

  const proc = spawn(binPath, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  });
  child = proc;
  let lastOutputLine = '';

  const onLine = (buf) => {
    const text = buf.toString();
    const firstNonEmpty = text.split(/\r?\n/).map((l) => l.trim()).find(Boolean);
    if (firstNonEmpty) {
      lastOutputLine = firstNonEmpty.replace(token, '[TOKEN]').slice(0, 220);
    }
    if (/Registered tunnel connection/i.test(text)) {
      const wasConnected = status.state === 'connected';
      status.state = 'connected';
      status.connectedAt = Date.now();
      status.lastError = null;
      retryDelayMs = 3_000;
      if (!wasConnected) {
        console.log(`🌐 [tunnel] Cloudflare Tunnel đã kết nối (${env.PUBLIC_URL} -> http://127.0.0.1:${env.PORT}, protocol: ${protocol}).`);
      }
    } else if (/ERR|error|failed|unable to|invalid|not valid|fatal/i.test(text) && !/context canceled/i.test(text)) {
      const clean = text.replace(token, '[TOKEN]').trim().split('\n')[0];
      if (clean) {
        status.lastError = clean.slice(0, 220);
        process.stderr.write(`[tunnel] ${clean}\n`);
      }
    }
  };

  proc.stdout?.on('data', onLine);
  proc.stderr?.on('data', onLine);

  proc.on('exit', (code) => {
    if (child === proc) child = null;
    if (stopping) return;
    status.state = 'reconnecting';
    status.restarts += 1;
    const waitSec = Math.round(retryDelayMs / 1000);
    const reason = lastOutputLine ? ` — ${lastOutputLine}` : '';
    process.stderr.write(`[tunnel] cloudflared thoát (mã ${code})${reason}, tự bật lại sau ${waitSec}s...\n`);
    clearTimeout(restartTimer);
    restartTimer = setTimeout(() => spawnTunnel(binPath, token), retryDelayMs);
    restartTimer.unref?.();
    retryDelayMs = Math.min(30_000, retryDelayMs * 2);
  });

  proc.on('error', (err) => {
    if (child === proc) child = null;
    status.state = 'error';
    status.lastError = err.message;
    process.stderr.write(`[tunnel] Lỗi tiến trình cloudflared: ${err.message}\n`);
  });
}

async function start() {
  if (!env.CLOUDFLARE_TUNNEL_ENABLED) {
    status.state = 'disabled';
    return false;
  }
  const token = resolveToken();
  if (!token) {
    status.state = 'disabled';
    console.log('ℹ️  [tunnel] Cloudflare Tunnel chưa bật (hãy đặt CLOUDFLARE_TUNNEL_TOKEN trong file .env trên VPS).');
    return false;
  }

  stopping = false;
  try {
    const binPath = await resolveBinary();
    if (!binPath) {
      status.state = 'error';
      status.lastError = 'Không tìm thấy binary cloudflared';
      process.stderr.write('[tunnel] Không tìm thấy binary cloudflared trên hệ thống.\n');
      return false;
    }
    console.log(`🌐 [tunnel] Đang khởi động Cloudflare Tunnel (${path.basename(binPath)}, protocol: ${env.CLOUDFLARE_TUNNEL_PROTOCOL || 'http2'})...`);
    spawnTunnel(binPath, token);
    return true;
  } catch (err) {
    status.state = 'error';
    status.lastError = err.message;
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
  if (status.state !== 'disabled') status.state = 'disabled';
}

function getStatus() {
  return { ...status, running: Boolean(child) };
}

process.once('exit', stop);

module.exports = { start, stop, resolveBinary, resolveToken, sanitizeToken, getStatus };
