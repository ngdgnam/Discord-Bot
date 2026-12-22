'use strict';

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

process.env.GZW_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-v229-')), 'bot.sqlite');
process.env.ERROR_WEBHOOK_URL = '';
process.env.BACKUP_WEBHOOK_URL = '';

const test = require('node:test');
const assert = require('node:assert/strict');

const ak = require('../src/services/arcaneKoya');
const eco = require('../src/database/economy');

test('arcane: Rank Card customization & XP/Level admin CRUD', () => {
  const gid = 'g-ak-1';
  const uid = 'u-ak-1';

  const saved = ak.saveRankCard(gid, uid, { accentColor: '#ff6b9d', bio: 'GZW Pro Player' });
  assert.equal(saved.accentColor, '#FF6B9D');
  assert.equal(saved.bio, 'GZW Pro Player');

  const added = ak.addXpAdmin(gid, uid, 500);
  assert.ok(added.level >= 1);

  const lv = ak.setLevelAdmin(gid, uid, 10);
  assert.equal(lv.level, 10);
  assert.equal(lv.xp, 0);

  ak.removeXpAdmin(gid, uid, 50);
  ak.resetMemberXp(gid, uid);
  const resetCnt = ak.resetServerXp(gid);
  assert.ok(resetCnt >= 1);
});

test('koya: Personal Checklist add/toggle/sort/remove/reset', () => {
  const gid = 'g-cl-1';
  const uid = 'u-cl-1';

  assert.equal(ak.addChecklistItem(gid, uid, 'Đi học').ok, true);
  assert.equal(ak.addChecklistItem(gid, uid, 'Ăn tối').ok, true);
  assert.equal(ak.listChecklist(gid, uid).length, 2);

  const toggled = ak.toggleChecklistItem(gid, uid, 1);
  assert.equal(toggled.done, 1);

  const sorted = ak.sortChecklist(gid, uid, 'pending-first');
  assert.equal(sorted[0].done, 0);

  assert.ok(ak.removeChecklistItem(gid, uid, 1));
  assert.equal(ak.resetChecklist(gid, uid), 1);
});

test('koya: Command Mute, Dynamic AutoRole & Casino Jackpot', () => {
  const gid = 'g-koya-1';
  const ch = 'ch-1';

  assert.equal(ak.muteCommand(gid, ch, 'mod', 'admin').ok, false);
  assert.equal(ak.muteCommand(gid, ch, 'arcade', 'admin').ok, true);
  assert.equal(ak.isCommandMuted(gid, ch, 'arcade'), true);
  assert.equal(ak.isCommandMuted(gid, 'ch-2', 'arcade'), false);
  assert.equal(ak.unmuteCommand(gid, ch, 'arcade'), true);
  assert.equal(ak.isCommandMuted(gid, ch, 'arcade'), false);

  ak.addAutoRole(gid, 'role-999', { targetType: 'member', delaySeconds: 10, createdBy: 'admin' });
  assert.equal(ak.listAutoRoles(gid).length, 1);
  assert.equal(ak.removeAutoRole(gid, 'role-999'), true);

  eco.addCoins(gid, 'u-cas', 1000, 'test', 'seed', 'test:cas:1');
  const bet = ak.playCasinoBet(gid, 'u-cas', 100);
  assert.equal(bet.ok, true);
  assert.equal(bet.reels.length, 3);
  assert.equal(ak.getCasinoStats(gid, 'u-cas').bets, 1);
});

test('koya: Color analysis & Meme PNG generator', () => {
  const col = ak.analyzeHexColor('#a78bfa');
  assert.equal(col.hex, '#A78BFA');
  assert.ok(col.rgb.startsWith('rgb('));
  assert.ok(col.hsl.startsWith('hsl('));
  assert.ok(col.complementary.startsWith('#'));

  const png = ak.renderMemePng('f', 'Test Top', 'Test Bottom', 'Tester');
  assert.ok(Buffer.isBuffer(png) && png.length > 100);
});

test('slash commands: /rank, /mod, /plan, /setup, /arcade, /avatar đều <= 25 options và có đủ subcommand mới', () => {
  const cmds = [
    require('../src/commands/leveling/rank'),
    require('../src/commands/management/mod'),
    require('../src/commands/core/plan'),
    require('../src/commands/community/setup'),
    require('../src/commands/core/arcade'),
    require('../src/commands/fun/avatar')
  ];
  for (const cmd of cmds) {
    const json = cmd.data.toJSON();
    assert.ok((json.options || []).length <= 25, `/${json.name} vượt quá 25 options (${json.options.length})`);
  }

  const rankNames = cmds[0].data.toJSON().options.map((o) => o.name);
  assert.ok(rankNames.includes('card') && rankNames.includes('xp-add') && rankNames.includes('level-set'));

  const modNames = cmds[1].data.toJSON().options.map((o) => o.name);
  assert.ok(modNames.includes('lock') && modNames.includes('slowmode') && modNames.includes('command-mute') && modNames.includes('modstats'));

  const planNames = cmds[2].data.toJSON().options.map((o) => o.name);
  assert.ok(planNames.includes('checklist'));

  const setupNames = cmds[3].data.toJSON().options.map((o) => o.name);
  assert.ok(setupNames.includes('autorole'));

  const arcadeNames = cmds[4].data.toJSON().options.map((o) => o.name);
  assert.ok(arcadeNames.includes('casino'));

  const avatarNames = cmds[5].data.toJSON().options.map((o) => o.name);
  assert.ok(avatarNames.includes('animal') && avatarNames.includes('meme') && avatarNames.includes('color'));

  const clearCmd = require('../src/commands/admin/clear');
  const clearOpts = clearCmd.data.toJSON().options.map((o) => o.name);
  for (const opt of ['amount', 'contains', 'bots', 'embeds', 'user']) {
    assert.ok(clearOpts.includes(opt), `/clear thiếu option ${opt}`);
  }
});
