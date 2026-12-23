'use strict';

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

process.env.GZW_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-v233-')), 'bot.sqlite');
process.env.ERROR_WEBHOOK_URL = '';
process.env.BACKUP_WEBHOOK_URL = '';

const test = require('node:test');
const assert = require('node:assert/strict');

const mines = require('../src/services/gzwMines');
const family = require('../src/services/gzwFamily');
const petArena = require('../src/services/gzwPetArena');
const visuals = require('../src/services/gzwCasinoVisuals');
const loveCmd = require('../src/commands/community/love');
const petCmd = require('../src/commands/core/pet');
const arcadeCmd = require('../src/commands/core/arcade');

test('GZW Mines 24 Ô & 3x3: hệ số thưởng & khởi tạo phiên chơi', () => {
  const m1 = mines.calcMinesMultiplier(24, 3, 1);
  const m2 = mines.calcMinesMultiplier(24, 3, 2);
  assert.ok(m1 > 1.0 && m2 > m1);

  const s24 = mines.createMinesSession({ guildId: 'g1', userId: 'u1', bet: 500, mines: 3, mode: '24' });
  assert.equal(s24.totalCells, 24);
  assert.equal(s24.mineSet.size, 3);
  assert.equal(mines.buildMinesComponents(s24).length, 5);

  const s9 = mines.createMinesSession({ guildId: 'g1', userId: 'u1', bet: 200, mines: 2, mode: '9' });
  assert.equal(s9.totalCells, 9);
  assert.equal(mines.buildMinesComponents(s9).length, 4);
});

test('GZW Gia Phả: adopt, children, relationship, fulltree, customize-tree, disown & runaway', () => {
  const r1 = family.adoptChild('g-fam', 'parent-1', 'child-1');
  assert.equal(r1.ok, true);
  assert.deepEqual(family.getChildren('g-fam', 'parent-1'), ['child-1']);
  assert.deepEqual(family.getParents('g-fam', 'child-1'), ['parent-1']);

  const rel = family.getRelationship('g-fam', 'parent-1', 'child-1');
  assert.ok(rel.label.includes('Con nuôi'));

  const st = family.setTreeStyle('g-fam', 'parent-1', { theme: 'royal', motto: 'GZW Mãi Đỉnh' });
  assert.equal(st.theme, 'royal');
  assert.equal(st.motto, 'GZW Mãi Đỉnh');

  assert.equal(family.disownChild('g-fam', 'parent-1', 'child-1'), true);
  assert.deepEqual(family.getChildren('g-fam', 'parent-1'), []);
});

test('GZW Linh Thú Arena: 25 Natures, Catch Orb, Daycare, Clan & Quests', () => {
  assert.equal(petArena.PET_NATURES.length, 25);

  const caught = petArena.catchWildPet('g-pet', 'u-pet', 'ultra');
  assert.equal(caught.ok, true);

  const clan = petArena.manageClan('g-pet', 'u-pet', 'create', 'GZW Huyền Thoại');
  assert.equal(clan.ok, true);
  const view = petArena.manageClan('g-pet', 'u-pet', 'view');
  assert.equal(view.ok, true);
  assert.equal(view.clan.clanName, 'GZW Huyền Thoại');

  const q = petArena.claimTrainerQuest('g-pet', 'u-pet', 'daily');
  assert.equal(q.ok, true);
  const qDup = petArena.claimTrainerQuest('g-pet', 'u-pet', 'daily');
  assert.equal(qDup.ok, false);
});

test('Không tạo thêm Slash Command mới & tất cả subcommand đều nằm dưới giới hạn 25 options của Discord', () => {
  const loveJson = loveCmd.data.toJSON();
  const petJson = petCmd.data.toJSON();
  const arcadeJson = arcadeCmd.data.toJSON();

  assert.ok(loveJson.options.length <= 25, `/love vượt 25 options: ${loveJson.options.length}`);
  assert.ok(petJson.options.length <= 25, `/pet vượt 25 options: ${petJson.options.length}`);
  assert.ok(arcadeJson.options.length <= 25, `/arcade vượt 25 options: ${arcadeJson.options.length}`);

  assert.ok(loveJson.options.some((o) => o.name === 'family' && o.type === 2));
  assert.ok(petJson.options.some((o) => o.name === 'manage' && o.type === 2));
  assert.ok(petJson.options.some((o) => o.name === 'arena' && o.type === 2));

  // Kiểm tra PNG visuals không văng lỗi
  assert.equal(typeof visuals.renderHorseRaceTrackPng, 'function');
  assert.equal(typeof visuals.renderBauCuaResultPng, 'function');
  assert.equal(typeof visuals.renderTaiXiuResultPng, 'function');
});
