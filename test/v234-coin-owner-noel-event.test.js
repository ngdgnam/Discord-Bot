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
