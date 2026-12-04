'use strict';

/**
 * Smoke test: bắt các lỗi làm bot sập ngay khi khởi động (sai cú pháp, require lỗi, command/event sai cấu trúc,
 * trùng tên lệnh). Chạy trong CI trước khi code được merge/deploy, vì watchdog tự kéo code mới từ GitHub về.
 */

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');

// Dùng DB tạm và tắt webhook để test không đụng dữ liệu thật hay mạng.
process.env.GZW_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-smoke-')), 'bot.sqlite');
process.env.ERROR_WEBHOOK_URL = '';
process.env.BACKUP_WEBHOOK_URL = '';

const test = require('node:test');
const assert = require('node:assert/strict');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const rel = (file) => path.relative(ROOT, file).split(path.sep).join('/');

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

test('mọi file .js đều đúng cú pháp', () => {
  const bad = [];
  for (const dir of ['src', 'scripts', 'test']) {
    for (const file of walk(path.join(ROOT, dir))) {
      try {
        new vm.Script(`(function (exports, require, module, __filename, __dirname) {${fs.readFileSync(file, 'utf8')}\n})`, { filename: file });
      } catch (err) {
        bad.push(`${rel(file)}: ${err.message}`);
      }
    }
  }
  assert.deepEqual(bad, []);
});

test('mọi slash command nạp được, đúng cấu trúc, payload hợp lệ và không trùng tên', () => {
  const errors = [];
  const names = new Map();
  const files = walk(path.join(SRC, 'commands'));
  assert.ok(files.length > 0, 'không tìm thấy command nào');

  for (const file of files) {
    let command;
    try {
      command = require(file);
    } catch (err) {
      errors.push(`${rel(file)}: không nạp được (${err.message})`);
      continue;
    }
    if (!command || !command.data || typeof command.execute !== 'function') {
      errors.push(`${rel(file)}: thiếu "data" hoặc "execute"`);
      continue;
    }
    let json;
    try {
      json = command.data.toJSON(); // SlashCommandBuilder kiểm tra tên/mô tả/độ dài, Discord sẽ từ chối payload sai
    } catch (err) {
      errors.push(`${rel(file)}: payload lệnh không hợp lệ (${err.message})`);
      continue;
    }
    if (names.has(json.name)) errors.push(`${rel(file)}: trùng tên /${json.name} với ${names.get(json.name)}`);
    names.set(json.name, rel(file));
  }
  assert.deepEqual(errors, []);
});

test('mọi event nạp được và đúng cấu trúc', () => {
  const errors = [];
  for (const file of walk(path.join(SRC, 'events'))) {
    let event;
    try {
      event = require(file);
    } catch (err) {
      errors.push(`${rel(file)}: không nạp được (${err.message})`);
      continue;
    }
    if (!event || !event.name || typeof event.execute !== 'function') errors.push(`${rel(file)}: thiếu "name" hoặc "execute"`);
  }
  assert.deepEqual(errors, []);
});

test('các module giám sát nạp được', () => {
  for (const name of ['autoRecovery', 'backup', 'errorReporter', 'heartbeat', 'periodicReport', 'statusServer', 'uptime', 'webhookNotifier']) {
    assert.doesNotThrow(() => require(path.join(SRC, 'monitor', name)), `monitor/${name}`);
  }
});
