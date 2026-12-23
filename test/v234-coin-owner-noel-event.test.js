'use strict';

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

process.env.GZW_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-v234-')), 'bot.sqlite');
process.env.ERROR_WEBHOOK_URL = '';
process.env.BACKUP_WEBHOOK_URL = '';

const test = require('node:test');
const assert = require('node:assert/strict');

const coinCmd = require('../src/commands/core/coin');
const xmasCmd = require('../src/commands/fun/christmas');
const xmas = require('../src/services/christmas');

test('/coin admin không có giới hạn max_value và chỉ mở cho chủ sở hữu 1015763488938938388', async () => {
  const json = coinCmd.data.toJSON();
  const adminSub = json.options.find((o) => o.name === 'admin');
  assert.ok(adminSub, 'Phải có subcommand /coin admin');
  const amountOpt = adminSub.options.find((o) => o.name === 'so-luong');
  assert.ok(amountOpt, 'Phải có option so-luong');
  assert.equal(amountOpt.max_value, undefined, 'so-luong phải không bị giới hạn mức tối đa');

  // Thử gọi bằng user khác (kể cả có quyền admin) -> phải bị chặn
  let repliedPayload = null;
  const fakeInteraction = {
    guild: { id: 'g-coin-test' },
    user: { id: '999999999999999999' },
    memberPermissions: { has: () => true },
    options: {
      getSubcommandGroup: () => null,
      getSubcommand: () => 'admin'
    },
    reply: async (p) => { repliedPayload = p; return p; }
  };
  await coinCmd.execute(fakeInteraction, {});
  assert.ok(repliedPayload, 'Phải trả về thông báo từ chối');
});

test('GZW Christmas Eve (24/12) & Christmas Day (25/12): nhận diện giai đoạn & mở quà sự kiện', () => {
  const eveMs = Date.UTC(2026, 11, 24, 5, 0, 0); // 12:00 trưa VN ngày 24/12/2026
  const dayMs = Date.UTC(2026, 11, 25, 5, 0, 0); // 12:00 trưa VN ngày 25/12/2026
  const preMs = Date.UTC(2026, 11, 23, 5, 0, 0); // 12:00 trưa VN ngày 23/12/2026

  assert.equal(xmas.getNoelPhase(preMs).phase, 'pre');
  assert.equal(xmas.getNoelPhase(eveMs).phase, 'eve');
  assert.equal(xmas.getNoelPhase(eveMs).multiplier, 2);
  assert.equal(xmas.getNoelPhase(dayMs).phase, 'day');
  assert.equal(xmas.getNoelPhase(dayMs).multiplier, 3);

  const claim1 = xmas.claimNoelEventGift('g-noel', 'u-noel', 'day', { force: true, year: 2026 });
  assert.equal(claim1.ok, true);
  assert.equal(claim1.coins, 2500);
  assert.equal(claim1.candy, 150);

  const claimDup = xmas.claimNoelEventGift('g-noel', 'u-noel', 'day', { force: true, year: 2026 });
  assert.equal(claimDup.ok, false);
  assert.equal(claimDup.error, 'ALREADY_CLAIMED');

  const xmasJson = xmasCmd.data.toJSON();
  assert.ok(xmasJson.options.some((o) => o.name === 'noel-event'));
  assert.ok(xmasJson.options.some((o) => o.name === 'santa-drop'));
  assert.ok(xmasJson.options.length <= 25);
});
