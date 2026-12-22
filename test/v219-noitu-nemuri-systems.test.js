'use strict';

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

process.env.GZW_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-v219-')), 'bot.sqlite');
process.env.ERROR_WEBHOOK_URL = '';
process.env.BACKUP_WEBHOOK_URL = '';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../src/database/db');
const noitu = require('../src/games/noitu/engine');
const customRole = require('../src/services/customRole');
const donation = require('../src/services/donation');
const netTools = require('../src/services/networkTools');
const ar = require('../src/services/autoresponder');

test('noitu: 60k+ từ điển, bỏ qua chat //, custom words lưu ngoài src/ và chế độ khó', () => {
  const dict = noitu.getDictionarySize();
  assert.ok(dict.total > 10000, 'từ điển nối từ phải lớn');

  // Kiểm tra custom words nằm ngoài src/
  const cwPath = noitu.getCustomWordsFilePath();
  assert.ok(!cwPath.includes(`${path.sep}src${path.sep}`), 'noitu-custom-words.json phải nằm ngoài src/');

  const added = noitu.addCustomWord('gzw vũtrụ');
  assert.equal(added.ok, true);
  assert.equal(noitu.checkWord('gzw vũtrụ').valid, true);
  assert.equal(noitu.checkWord('gzw vũtrụ').isCustom, true);
  assert.ok(fs.existsSync(cwPath));

  const removed = noitu.removeCustomWord('gzw vũtrụ');
  assert.equal(removed.ok, true);
  assert.equal(noitu.checkWord('gzw vũtrụ').valid, false);

  // Bắt đầu game & kiểm tra bỏ qua chat bắt đầu bằng //
  noitu.addChannel('ch-nt-1', 'g-nt-1', 'bot', 'hard');
  const started = noitu.startGame('ch-nt-1');
  assert.ok(started && started.word);
  assert.equal(started.difficulty, 'hard');

  const ignored = noitu.processMove('ch-nt-1', 'u1', '// nói chuyện bình thường nè');
  assert.equal(ignored.type, 'ignored');

  const hints = noitu.getHints('ch-nt-1', 3);
  assert.ok(hints.length > 0);
});

test('customRole: parseHexColor & CRUD vai trò riêng', () => {
  assert.equal(customRole.parseHexColor('#a78bfa'), '#A78BFA');
  assert.equal(customRole.parseHexColor('ff00aa'), '#FF00AA');
  assert.equal(customRole.parseHexColor('not-a-color'), null);

  customRole.setCustomRole('g1', 'u1', 'r100', 'admin1');
  assert.equal(customRole.getByUser('g1', 'u1').roleId, 'r100');
  assert.equal(customRole.listByGuild('g1').length, 1);

  const removed = customRole.removeCustomRole('g1', 'u1');
  assert.equal(removed.roleId, 'r100');
  assert.equal(customRole.getByUser('g1', 'u1'), null);
});

test('donation: cộng/trừ donate, mở khoá mốc thưởng Role & thống kê server', () => {
  const gid = 'g-donate-1';
  donation.addReward(gid, 100000, 'role-vip-1', 'admin1');
  donation.addReward(gid, 500000, 'role-vip-2', 'admin1');

  const r1 = donation.addDonation(gid, 'u1', 150000);
  assert.equal(r1.stats.totalAmount, 150000);
  assert.equal(r1.newlyUnlocked.length, 1);
  assert.equal(r1.newlyUnlocked[0].roleId, 'role-vip-1');
  assert.equal(r1.stats.nextReward.threshold, 500000);

  const r2 = donation.subtractDonation(gid, 'u1', 50000);
  assert.equal(r2.stats.totalAmount, 100000);

  const srv = donation.getServerStats(gid);
  assert.equal(srv.totalAmount, 100000);
  assert.equal(srv.donorCount, 1);
  assert.equal(srv.rewards.length, 2);
});

test('networkTools: sanitizeHost & chặn IP nội bộ (SSRF protection)', () => {
  assert.equal(netTools.sanitizeHost('https://gzw.hqmt.io.vn/path'), 'gzw.hqmt.io.vn');
  assert.equal(netTools.sanitizeHost('1.1.1.1:443'), '1.1.1.1');
  assert.equal(netTools.sanitizeHost('bad host!@#'), null);

  assert.equal(netTools.isPrivateOrLocalIp('127.0.0.1'), true);
  assert.equal(netTools.isPrivateOrLocalIp('192.168.1.5'), true);
  assert.equal(netTools.isPrivateOrLocalIp('10.0.0.1'), true);
  assert.equal(netTools.isPrivateOrLocalIp('1.1.1.1'), false);
});

test('server tags: lưu bền vững ngoài src/ & khôi phục từ JSON mirror', () => {
  const gid = 'g-tag-1';
  const res = ar.upsertTag(gid, { name: 'noiquy', content: 'Chào {user} đến với {server}!', createdBy: 'u1' });
  assert.equal(res.ok, true);
  ar.incrementTagUses(gid, 'noiquy');
  assert.equal(ar.getTag(gid, 'noiquy').uses, 1);

  db.prepare('DELETE FROM server_tags').run();
  db.prepare('DELETE FROM autoresponders').run();
  db.prepare('DELETE FROM custom_embeds').run();
  db.prepare('DELETE FROM button_responders').run();

  const restored = ar.restoreFromMirrorIfEmpty();
  assert.ok(restored.restored >= 1);
  assert.equal(ar.getTag(gid, 'noiquy').content, 'Chào {user} đến với {server}!');
});

test('slash commands: /server, /coin, /setup, /noitu, /hqmt, /fun, /userinfo hợp lệ <= 25 options', () => {
  const serverCmd = require('../src/commands/management/server');
  const coinCmd = require('../src/commands/core/coin');
  const setupCmd = require('../src/commands/community/setup');
  const noituCmd = require('../src/commands/games/noitu');
  const hqmtCmd = require('../src/commands/admin/hqmt');
  const funCmd = require('../src/commands/fun/fun');
  const userinfo = require('../src/commands/utility/userinfo');

  for (const cmd of [serverCmd, coinCmd, setupCmd, noituCmd, hqmtCmd, funCmd, userinfo]) {
    const json = cmd.data.toJSON();
    assert.ok((json.options || []).length <= 25, `${json.name} vượt quá 25 options`);
  }

  const serverNames = serverCmd.data.toJSON().options.map((o) => o.name);
  assert.ok(serverNames.includes('customrole'));
  assert.ok(serverNames.includes('role'));
  assert.ok(serverNames.includes('network'));
  assert.ok(serverNames.includes('sync'));

  const backup = require('../src/monitor/backup');
  assert.equal(typeof backup.scheduleEarlyBackup, 'function');
  assert.equal(typeof noitu.reloadCustomWordsFromDb, 'function');

  const coinNames = coinCmd.data.toJSON().options.map((o) => o.name);
  assert.ok(coinNames.includes('donation'));

  const setupNames = setupCmd.data.toJSON().options.map((o) => o.name);
  assert.ok(setupNames.includes('tag'));
});
