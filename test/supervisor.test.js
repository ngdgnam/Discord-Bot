'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn, fork } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SUPERVISOR = path.join(__dirname, '..', 'src', 'supervisor.js');
const FAKE = path.join(__dirname, 'fixtures', 'fake-bot.js');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const cleanEnv = (extra) => ({
  ...process.env,
  DISCORD_TOKEN: 'token-gia-cho-test',
  ERROR_WEBHOOK_URL: '',
  BACKUP_WEBHOOK_URL: '',
  KEEPALIVE_URL: '',
  ...extra
});

function startSupervisor(mode) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-sup-'));
  const marker = path.join(dir, 'starts.txt');
  const proc = spawn(process.execPath, [SUPERVISOR], {
    env: cleanEnv({ SUPERVISOR_ENTRY: FAKE, FAKE_MODE: mode, FAKE_MARKER: marker, HANG_TIMEOUT_SECONDS: '5', SHUTDOWN_GRACE_SECONDS: '5' }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let out = '';
  proc.stdout.on('data', (d) => { out += d; });
  proc.stderr.on('data', (d) => { out += d; });
  const starts = () => (fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8').split('\n').filter(Boolean) : []);
  return { proc, starts, output: () => out };
}

async function waitFor(cond, timeoutMs, stepMs = 200) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (cond()) return true;
    await sleep(stepMs);
  }
  return cond();
}

/** Gửi SIGTERM cho supervisor và chờ nó thoát; trả về mã thoát (null nếu quá hạn). */
async function stopGracefully(proc, timeoutMs = 15_000) {
  if (proc.exitCode !== null) return proc.exitCode;
  const exited = new Promise((resolve) => proc.once('exit', (code) => resolve(code)));
  proc.kill('SIGTERM');
  return Promise.race([exited, sleep(timeoutMs).then(() => null)]);
}

test('supervisor phát hiện bot bị treo (mất heartbeat), kill và chạy lại', { timeout: 60_000 }, async () => {
  const s = startSupervisor('hang-once');
  try {
    assert.ok(await waitFor(() => s.starts().length >= 2, 45_000), `Bot không được chạy lại sau khi bị treo.\n${s.output()}`);
    assert.deepEqual(s.starts().slice(0, 2), ['0', '1'], 'lần chạy lại phải mang SUPERVISOR_RESTARTS=1');
    assert.match(s.output(), /không phản hồi/);
    assert.equal(await stopGracefully(s.proc), 0, `supervisor phải thoát gọn khi nhận SIGTERM.\n${s.output()}`);
  } finally {
    s.proc.kill('SIGKILL');
  }
});

test('bot tự thoát mã 0 mà supervisor không ra lệnh tắt thì vẫn được chạy lại', { timeout: 30_000 }, async () => {
  const s = startSupervisor('exit0');
  try {
    assert.ok(await waitFor(() => s.starts().length >= 2, 20_000), `Bot không được chạy lại sau khi tự thoát mã 0.\n${s.output()}`);
    assert.match(s.output(), /mã thoát 0/);
  } finally {
    s.proc.kill('SIGKILL');
  }
});

test('khi supervisor nhận SIGTERM, bot được tắt gọn và supervisor thoát mã 0 (không chạy lại)', { timeout: 30_000 }, async () => {
  const s = startSupervisor('ok');
  try {
    assert.ok(await waitFor(() => s.starts().length >= 1, 10_000), `Bot không khởi động.\n${s.output()}`);
    await sleep(500);
    assert.equal(await stopGracefully(s.proc), 0, s.output());
    await sleep(500);
    assert.equal(s.starts().length, 1, 'không được chạy lại bot sau lệnh tắt chủ động');
  } finally {
    s.proc.kill('SIGKILL');
  }
});

test('bot tự tắt khi mất liên lạc với supervisor (tránh chạy trùng 2 bản bot)', { timeout: 30_000 }, async () => {
  const child = fork(FAKE, [], { env: cleanEnv({ FAKE_MODE: 'ok' }), silent: true });
  try {
    const beat = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('không nhận được heartbeat ready')), 10_000);
      const onMsg = (msg) => {
        if (msg && msg.type === 'heartbeat' && msg.ready === true) {
          clearTimeout(timer);
          child.off('message', onMsg);
          resolve(msg);
        }
      };
      child.on('message', onMsg);
    });
    assert.equal(beat.type, 'heartbeat');
    assert.equal(beat.ready, true);
    assert.ok(Number.isFinite(beat.rssMB) && beat.rssMB > 0);

    const exited = new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })));
    child.disconnect(); // giả lập supervisor chết
    const res = await Promise.race([exited, sleep(10_000).then(() => null)]);
    assert.ok(res, 'bot vẫn chạy sau khi mất liên lạc với supervisor');
    assert.equal(res.code, 0);
  } finally {
    child.kill('SIGKILL');
  }
});
