'use strict';

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.GZW_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-count-nuke-')), 'bot.sqlite');
process.env.ERROR_WEBHOOK_URL = '';
process.env.BACKUP_WEBHOOK_URL = '';

const counting = require('../src/services/counting');
const serverLogs = require('../src/services/serverLogs');
const hqmtCmd = require('../src/commands/admin/hqmt');
const arcadeCmd = require('../src/commands/core/arcade');

const GUILD_ID = '888000111222333444';

test('serverLogs points strictly to internal log channel 1562827148149133313 (not update-logs)', () => {
  assert.equal(serverLogs.SERVER_LOG_CHANNEL_ID, '1562827148149133313');
  assert.notEqual(serverLogs.SERVER_LOG_CHANNEL_ID, '1579683145006055474');
  assert.equal(typeof serverLogs.attach, 'function');
  assert.equal(typeof serverLogs.sendServerLog, 'function');
});

test('/hqmt nuke command is strictly locked to owner ID 1015763488938938388', () => {
  assert.equal(hqmtCmd.ALLOWED_NUKE_USER_ID, '1015763488938938388');
  const json = hqmtCmd.data.toJSON();
  assert.equal(json.name, 'hqmt');
  assert.ok(json.options.some((o) => o.name === 'nuke'));
});

test('/arcade includes integrated count subcommand group with all 10 counting subcommands', () => {
  const json = arcadeCmd.data.toJSON();
  assert.equal(json.name, 'arcade');
  const countGroup = json.options.find((o) => o.name === 'count');
  assert.ok(countGroup, 'Thiếu subcommand group count trong /arcade');
  assert.deepEqual(
    countGroup.options.map((o) => o.name).sort(),
    ['calc', 'claim', 'donate', 'help', 'reset', 'server', 'setup', 'top', 'transfer', 'user']
  );
});

test('counting math evaluator & input parser handle expressions safely', () => {
  assert.equal(counting.parseCountInput('1', true), 1);
  assert.equal(counting.parseCountInput('24-12', true), 12);
  assert.equal(counting.parseCountInput('100-98', true), 2);
  assert.equal(counting.parseCountInput('100-97', true), 3);
  assert.equal(counting.parseCountInput('33-29', true), 4);
  assert.equal(counting.parseCountInput('(2+3)*4', true), 20);
  assert.equal(counting.parseCountInput('sqrt(144)', true), 12);
  assert.equal(counting.parseCountInput('2^6', true), 64);

  // Regular chat and invalid expressions must return null
  assert.equal(counting.parseCountInput(':))', true), null);
  assert.equal(counting.parseCountInput('hello world', true), null);
  assert.equal(counting.parseCountInput('10/0', true), null);
  assert.equal(counting.parseCountInput('100-98', false), null);
  assert.equal(counting.parseCountInput('5', false), 5);
});

test('counting saves (claim, donate, transfer) persist accurately', () => {
  const claim1 = counting.claimDailySave(GUILD_ID, 'u1');
  assert.equal(claim1.ok, true);
  assert.equal(claim1.saves, 0.5);

  // Cooldown prevents immediate double claim
  const claim2 = counting.claimDailySave(GUILD_ID, 'u1');
  assert.equal(claim2.ok, false);
  assert.equal(claim2.error, 'COOLDOWN');

  // Give u1 2.5 saves to test donate and transfer
  counting.saveUserStats(GUILD_ID, 'u1', { saves: 2.5 });
  const donated = counting.donateSave(GUILD_ID, 'u1');
  assert.equal(donated.ok, true);
  assert.equal(donated.userSaves, 1.5);
  assert.equal(donated.guildSaves, 0.2);

  const transferred = counting.transferSave(GUILD_ID, 'u1', 'u2');
  assert.equal(transferred.ok, true);
  assert.equal(transferred.senderSaves, 0);
  assert.equal(transferred.receiverSaves, 1);
});
