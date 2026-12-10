'use strict';

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const dbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-rpg-'));
process.env.GZW_DB_PATH = path.join(dbDir, 'bot.sqlite');

const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../src/database/db');
const eco = require('../src/database/economy');
const petData = require('../src/services/petData');
const petSvc = require('../src/services/pet');
const veilData = require('../src/config/veilData');
const veilSvc = require('../src/services/veil');
const arcanaSvc = require('../src/services/arcana');
const guildSvc = require('../src/services/guild');

const GID = `test_rpg_${Date.now()}`;
const U1 = 'user_rpg_1';
const U2 = 'user_rpg_2';

test.after(() => {
  db.closeSafely();
  fs.rmSync(dbDir, { recursive: true, force: true });
});

test('PetData có đủ 12 Zodiac + 7 Đại Tội + 16 loài gốc (tổng 35 loài)', () => {
  const zodiacs = petData.PET_SPECIES.filter((s) => s.category === 'zodiac');
  const sins = petData.PET_SPECIES.filter((s) => s.category === 'seven_sins');
  assert.equal(zodiacs.length, 12);
  assert.equal(sins.length, 7);
  assert.ok(petData.PET_SPECIES.length >= 35);
});

test('Pet Awaken, Transcend & Đội hình 3 Pet hoạt động chuẩn', () => {
  eco.addCoins(GID, U1, 5000, 'test');
  const adopt = petSvc.adoptStarter(GID, U1, 'dragon', 'HoaLong');
  assert.equal(adopt.ok, true);

  // Nâng lên Stage 3 & thêm Tinh Thể Thức Tỉnh + Ấn Siêu Việt
  db.prepare('UPDATE pets SET stage = 3, level = 40 WHERE guildId = ? AND userId = ?').run(GID, U1);
  petSvc.addPetItem(GID, U1, 'awaken_crystal', 1);
  petSvc.addPetItem(GID, U1, 'transcend_seal', 1);

  const awk = petSvc.awakenPet(GID, U1);
  assert.equal(awk.ok, true);
  assert.equal(awk.mode, 'awaken');

  const trn = petSvc.awakenPet(GID, U1);
  assert.equal(trn.ok, true);
  assert.equal(trn.mode, 'transcend');

  const pet = petSvc.getActivePet(GID, U1);
  const slotRes = petSvc.setPetTeamSlot(GID, U1, pet.collectionId, 1);
  assert.equal(slotRes.ok, true);
  const team = petSvc.getPetTeam(GID, U1);
  assert.equal(team.length, 1);
  assert.equal(team[0].teamSlot, 1);
});

test('THE VEIL: tạo nhân vật, tu luyện, điều tra, giải đố, chiến đấu & chương 1', () => {
  const created = veilSvc.createCharacter(GID, U1, {
    name: 'Lâm Uyên',
    originId: 'scholar',
    pathId: 'spirit_seer',
    gender: 'male'
  });
  assert.equal(created.ok, true);
  assert.equal(created.character.realm, 1);

  const trained = veilSvc.trainCultivation(GID, U1);
  assert.equal(trained.ok, true);
  assert.ok(trained.xpGain > 0);

  const inv = veilSvc.investigateRegion(GID, U1);
  assert.equal(inv.ok, true);
  assert.ok(inv.clueRes.discoveryPct > 0);

  const puzzle = veilSvc.solveRulePuzzle(GID, U1, 'AN-001', 'r1');
  assert.equal(puzzle.ok, true);
  assert.equal(puzzle.correct, true);

  const bat = veilSvc.startBattle(GID, U1, 'AN-001');
  assert.equal(bat.ok, true);
  const act1 = veilSvc.performBattleAction(GID, U1, bat.battleId, 'observe');
  assert.equal(act1.ok, true);
  assert.equal(act1.state.weaknessRevealed, true);

  const fac = veilSvc.joinFaction(GID, U1, 'anomaly_bureau');
  assert.equal(fac.ok, true);

  const q1 = veilSvc.completeMainQuestCh1(GID, U1, 'D');
  assert.equal(q1.ok, true);
  assert.equal(veilData.ANOMALIES.length, 15);
});

test('THE LOST ARCANA: 78 lá độc nhất, liên kết, kích hoạt, cộng hưởng, chuyển nhượng & duel', () => {
  arcanaSvc.ensureDeckInitialized(GID);
  const overview = arcanaSvc.getDeckOverview(GID);
  assert.equal(overview.total, 78);

  // Gán Sun (19) & Moon (18) cho U1 để kiểm tra cộng hưởng Nhật Nguyệt
  const now = Date.now();
  db.prepare("UPDATE arcana_cards SET ownerId = ?, attunementStatus = 'owned', lockUntil = 0 WHERE guildId = ? AND tarotId IN ('ARCANA_019', 'ARCANA_018')")
    .run(U1, GID);

  eco.addCoins(GID, U1, 2000, 'test arcana');
  assert.equal(arcanaSvc.attuneCard(GID, U1, 'ARCANA_019').ok, true);
  assert.equal(arcanaSvc.attuneCard(GID, U1, 'ARCANA_018').error, 'MAX_SLOTS');

  const cap = arcanaSvc.upgradeCapacity(GID, U1);
  assert.equal(cap.ok, true);
  assert.equal(arcanaSvc.attuneCard(GID, U1, 'ARCANA_018').ok, true);
  assert.equal(arcanaSvc.activateCard(GID, U1, 'ARCANA_019').ok, true);
  const act2 = arcanaSvc.activateCard(GID, U1, 'ARCANA_018');
  assert.equal(act2.ok, true);
  assert.equal(act2.state.baseLoad, 45);
  assert.ok(act2.state.resonances.some((r) => r.name === 'Nhật Nguyệt'));

  // Chuyển nhượng & bảo hộ khóa 24h
  const tr = arcanaSvc.transferCard(GID, U1, U2, 'ARCANA_018');
  assert.equal(tr.ok, true);
  const trLocked = arcanaSvc.transferCard(GID, U2, U1, 'ARCANA_018');
  assert.equal(trLocked.error, 'LOCKED');

  // Duel
  const duel = arcanaSvc.duelForCard(GID, U1, U2, 'ARCANA_018');
  assert.equal(duel.ok, true);
  assert.ok(now > 0);
});

test('GUILD RPG: thành lập, gia nhập, đóng góp lên cấp & nâng cấp công trình', () => {
  eco.addCoins(GID, U1, 2000, 'test guild');
  eco.addCoins(GID, U2, 500, 'test guild');

  const g = guildSvc.createGuild(GID, U1, { name: 'Vô Danh Hội', tag: 'VDH', description: 'Tìm kiếm chân lý' });
  assert.equal(g.ok, true);

  const j = guildSvc.joinGuild(GID, U2, 'VDH');
  assert.equal(j.ok, true);

  const don = guildSvc.donateToGuild(GID, U1, 600);
  assert.equal(don.ok, true);
  assert.equal(don.guild.treasuryCoins, 600);

  const upg = guildSvc.upgradeFacility(GID, U1, 'research');
  assert.equal(upg.ok, true);
  assert.equal(upg.newLevel, 2);
});
