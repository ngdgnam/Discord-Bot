'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const DB_MODULE = path.join(__dirname, '..', 'src', 'database', 'db.js');
const VALID_WEBHOOK = 'https://discord.com/api/webhooks/123456789012345678/abcDEF_ghi-123';

// db.js đọc cấu hình lúc nạp module, nên mỗi kịch bản chạy trong một tiến trình riêng.
function runDb(dbFile, env, script) {
  return spawnSync(process.execPath, ['-e', script], {
    env: { ...process.env, ERROR_WEBHOOK_URL: '', BACKUP_WEBHOOK_URL: '', BACKUP_ENABLED: '', ...env, GZW_DB_PATH: dbFile },
    encoding: 'utf8',
    timeout: 30_000
  });
}

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-db-'));
const GARBAGE = 'đây không phải file SQLite '.repeat(200);

test('DB hỏng + đã bật backup: file cũ được cách ly, tạo DB mới dùng được để nạp lại từ backup', () => {
  const dir = tmpDir();
  const file = path.join(dir, 'bot.sqlite');
  fs.writeFileSync(file, GARBAGE);

  const res = runDb(file, { ERROR_WEBHOOK_URL: VALID_WEBHOOK }, `
    const db = require(${JSON.stringify(DB_MODULE)});
    const tables = db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table'").get().n;
    console.log(JSON.stringify({ quarantined: db.quarantinedFile, tables }));
  `);

  assert.equal(res.status, 0, res.stderr);
  const { quarantined, tables } = JSON.parse(res.stdout.trim().split('\n').pop());
  assert.match(path.basename(quarantined), /^bot\.sqlite\.corrupt-\d+$/);
  assert.equal(fs.readFileSync(quarantined, 'utf8'), GARBAGE, 'file hỏng phải được giữ nguyên để điều tra');
  assert.ok(tables > 10, 'DB mới phải có đủ bảng');
  assert.match(res.stderr, /bị hỏng/);
});

test('DB hỏng nhưng CHƯA bật backup: không đụng vào file, báo lỗi rõ ràng', () => {
  const dir = tmpDir();
  const file = path.join(dir, 'bot.sqlite');
  fs.writeFileSync(file, GARBAGE);

  const res = runDb(file, {}, `require(${JSON.stringify(DB_MODULE)});`);

  assert.notEqual(res.status, 0, 'phải thất bại thay vì xoá dữ liệu của người dùng');
  assert.equal(fs.readFileSync(file, 'utf8'), GARBAGE, 'file DB không được bị sửa/đổi tên');
  assert.deepEqual(fs.readdirSync(dir), ['bot.sqlite']);
  assert.match(res.stderr, /chưa bật backup/);
});

test('DB bình thường: không cách ly gì, closeSafely đóng gọn và gọi lại nhiều lần vẫn an toàn', () => {
  const dir = tmpDir();
  const file = path.join(dir, 'bot.sqlite');

  const res = runDb(file, {}, `
    const db = require(${JSON.stringify(DB_MODULE)});
    db.prepare("INSERT INTO warnings (guildId, userId, moderatorId, reason, createdAt) VALUES ('g','u','m','test',1)").run();
    const pragmas = { sync: db.pragma('synchronous', { simple: true }), journal: db.pragma('journal_mode', { simple: true }) };
    db.closeSafely();
    db.closeSafely();
    console.log(JSON.stringify({ quarantined: db.quarantinedFile, open: db.open, pragmas }));
  `);

  assert.equal(res.status, 0, res.stderr);
  const out = JSON.parse(res.stdout.trim().split('\n').pop());
  assert.equal(out.quarantined, null);
  assert.equal(out.open, false);
  assert.equal(out.pragmas.sync, 1, 'synchronous phải là NORMAL (1)');
  assert.equal(out.pragmas.journal, 'wal');
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.includes('corrupt')), []);

  // Dữ liệu đã ghi phải còn sau khi đóng và mở lại.
  const again = runDb(file, {}, `
    const db = require(${JSON.stringify(DB_MODULE)});
    console.log(db.prepare('SELECT count(*) AS n FROM warnings').get().n);
  `);
  assert.equal(again.status, 0, again.stderr);
  assert.equal(again.stdout.trim().split('\n').pop(), '1');
});
