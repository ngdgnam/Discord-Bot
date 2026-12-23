'use strict';

/**
 * GZW Linh Thú Arena — Hệ thống Box, Team Preset, Bắt Linh Thú (GZW Orb),
 * Daycare, Boss Raid Co-op, Hội Huấn Luyện (Clan), Tính Cách (25 Natures),
 * Vật Phẩm Cầm Tay (Held Items), Khoá Linh Thú, Nhiệm Vụ & GZW Pass.
 * Bản quyền thuộc về HQMT • GZW Team
 */

const db = require('../database/db');
const eco = require('../database/economy');
const petData = require('./petData');

function triggerEarlyBackup() {
  try {
    const backup = require('../monitor/backup');
    if (typeof backup.scheduleEarlyBackup === 'function') backup.scheduleEarlyBackup();
  } catch { /* bỏ qua */ }
}

db.exec(`
  CREATE TABLE IF NOT EXISTS gzw_pet_trainer (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    bagCap INTEGER NOT NULL DEFAULT 30,
    boxCap INTEGER NOT NULL DEFAULT 30,
    rentCap INTEGER NOT NULL DEFAULT 3,
    orbsNormal INTEGER NOT NULL DEFAULT 5,
    orbsSuper INTEGER NOT NULL DEFAULT 2,
    orbsUltra INTEGER NOT NULL DEFAULT 1,
    passTier TEXT NOT NULL DEFAULT 'Lite',
    passXp INTEGER NOT NULL DEFAULT 0,
    referrals INTEGER NOT NULL DEFAULT 0,
    tourTeamJson TEXT NOT NULL DEFAULT '[]',
    PRIMARY KEY (guildId, userId)
  );
  CREATE TABLE IF NOT EXISTS gzw_pet_meta (
    petId INTEGER PRIMARY KEY,
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    locked INTEGER NOT NULL DEFAULT 0,
    heldItem TEXT NOT NULL DEFAULT '',
    boxNo INTEGER NOT NULL DEFAULT 1,
    nature TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS gzw_pet_presets (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    presetName TEXT NOT NULL,
    petIdsJson TEXT NOT NULL,
    updatedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId, presetName)
  );
  CREATE TABLE IF NOT EXISTS gzw_pet_daycare (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    pet1Id INTEGER NOT NULL,
    pet2Id INTEGER,
    startedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId)
  );
  CREATE TABLE IF NOT EXISTS gzw_pet_clans (
    guildId TEXT NOT NULL,
    clanName TEXT NOT NULL,
    leaderId TEXT NOT NULL,
    level INTEGER NOT NULL DEFAULT 1,
    wins INTEGER NOT NULL DEFAULT 0,
    createdAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, clanName)
  );
  CREATE TABLE IF NOT EXISTS gzw_pet_clan_members (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    clanName TEXT NOT NULL,
    joinedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId)
  );
  CREATE TABLE IF NOT EXISTS gzw_pet_quest_claims (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    questKey TEXT NOT NULL,
    periodKey TEXT NOT NULL,
    claimedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId, questKey, periodKey)
  );
`);

const PET_NATURES = [
  { id: 'kien-cuong', name: 'Kiên Cường', up: 'ATK', down: 'SPD' },
  { id: 'nhanh-nhen', name: 'Nhanh Nhẹn', up: 'SPD', down: 'DEF' },
  { id: 'ban-linh', name: 'Bản Lĩnh', up: 'DEF', down: 'SPD' },
  { id: 'diem-tinh', name: 'Điềm Tĩnh', up: 'DEF', down: 'ATK' },
  { id: 'hoang-da', name: 'Hoang Dã', up: 'ATK', down: 'DEF' },
  { id: 'than-toc', name: 'Thần Tốc', up: 'SPD', down: 'ATK' },
  { id: 'can-bang', name: 'Cân Bằng', up: '—', down: '—' },
  { id: 'quyet-doan', name: 'Quyết Đoán', up: 'ATK', down: 'DEF' },
  { id: 'vung-chai', name: 'Vững Chãi', up: 'DEF', down: 'ATK' },
  { id: 'linh-hoat', name: 'Linh Hoạt', up: 'SPD', down: 'DEF' },
  { id: 'cuong-bao', name: 'Cuồng Bạo', up: 'ATK', down: 'SPD' },
  { id: 'tram-on', name: 'Trầm Ổn', up: 'DEF', down: 'SPD' },
  { id: 'tinh-anh', name: 'Tinh Anh', up: 'SPD', down: 'ATK' },
  { id: 'hien-hoa', name: 'Hiền Hoà', up: '—', down: '—' },
  { id: 'ki-cuong', name: 'Kỷ Cương', up: 'DEF', down: 'SPD' },
  { id: 'dung-manh', name: 'Dũng Mãnh', up: 'ATK', down: 'DEF' },
  { id: 'kheo-leo', name: 'Khéo Léo', up: 'SPD', down: 'ATK' },
  { id: 'bui-bui', name: 'Nhút Nhát', up: 'SPD', down: 'ATK' },
  { id: 'hao-hiep', name: 'Hào Hiệp', up: 'ATK', down: 'SPD' },
  { id: 'nghiem-tuc', name: 'Nghiêm Túc', up: '—', down: '—' },
  { id: 'tinh-nghich', name: 'Tinh Nghịch', up: 'SPD', down: 'DEF' },
  { id: 'ki-vong', name: 'Kỳ Vọng', up: 'ATK', down: 'DEF' },
  { id: 'ben-bi', name: 'Bền Bỉ', up: 'DEF', down: 'ATK' },
  { id: 'tu-do', name: 'Tự Do', up: '—', down: '—' },
  { id: 'ba-vuong', name: 'Bá Vương', up: 'ATK', down: 'SPD' }
];

const HELD_ITEMS = [
  { id: 'ngoc-cong', name: '⚔️ Ngọc Cuồng Công (+15% ATK)', price: 250 },
  { id: 'khien-long', name: '🛡️ Khiên Long Lân (+15% DEF)', price: 250 },
  { id: 'canh-phong', name: '⚡ Cánh Phong Thần (+15% SPD)', price: 250 },
  { id: 'bua-may-man', name: '🍀 Bùa May Mắn (+20% Coin)', price: 320 }
];

const RAID_BOSSES = [
  { name: 'Thần Long Hắc Ám', emoji: '🐉', hp: 1800, rewardCoin: 320 },
  { name: 'Phượng Hoàng Bất Tử', emoji: '🦅', hp: 1500, rewardCoin: 280 },
  { name: 'Băng Hoàng Tối Cổ', emoji: '❄️', hp: 2000, rewardCoin: 360 },
  { name: 'Hắc Lôi Sư Vương', emoji: '⚡', hp: 1650, rewardCoin: 300 }
];

function getTrainerProfile(guildId, userId) {
  let row = db.prepare('SELECT * FROM gzw_pet_trainer WHERE guildId = ? AND userId = ?').get(guildId, userId);
  if (!row) {
    db.prepare('INSERT INTO gzw_pet_trainer (guildId, userId) VALUES (?, ?)').run(guildId, userId);
    row = db.prepare('SELECT * FROM gzw_pet_trainer WHERE guildId = ? AND userId = ?').get(guildId, userId);
  }
  return row;
}

function getPetMeta(petId, guildId, userId) {
  let row = db.prepare('SELECT * FROM gzw_pet_meta WHERE petId = ?').get(petId);
  if (!row) {
    const nature = PET_NATURES[petId % PET_NATURES.length].name;
    db.prepare('INSERT INTO gzw_pet_meta (petId, guildId, userId, locked, heldItem, boxNo, nature) VALUES (?, ?, ?, 0, "", 1, ?)')
      .run(petId, guildId, userId, nature);
    row = db.prepare('SELECT * FROM gzw_pet_meta WHERE petId = ?').get(petId);
  }
  return row;
}

function listUserPets(guildId, userId) {
  return db.prepare('SELECT * FROM pet_collection WHERE guildId = ? AND userId = ? ORDER BY isActive DESC, level DESC, id ASC')
    .all(guildId, userId);
}

function getTeamPetIds(guildId, userId) {
  const rows = db.prepare('SELECT * FROM pet_collection WHERE guildId = ? AND userId = ? ORDER BY isActive DESC, level DESC, id ASC LIMIT 3')
    .all(guildId, userId);
  return rows.map((r) => r.id);
}

function expandCapacity(guildId, userId, type) {
  const prices = { bag: 350, box: 400, rent: 500, orb: 200 };
  const cost = prices[type];
  if (!cost) return { ok: false, error: 'INVALID_TYPE' };
  const w = eco.getWallet(guildId, userId);
  if (w.balance < cost) return { ok: false, error: 'NO_COINS', cost, balance: w.balance };

  getTrainerProfile(guildId, userId);
  eco.spendCoins(guildId, userId, cost, 'pet_expand', `Mở rộng ${type}`, `petexp:${type}:${Date.now()}:${userId}`);

  if (type === 'bag') {
    db.prepare('UPDATE gzw_pet_trainer SET bagCap = bagCap + 10, passXp = passXp + 20 WHERE guildId = ? AND userId = ?').run(guildId, userId);
  } else if (type === 'box') {
    db.prepare('UPDATE gzw_pet_trainer SET boxCap = boxCap + 15, passXp = passXp + 20 WHERE guildId = ? AND userId = ?').run(guildId, userId);
  } else if (type === 'rent') {
    db.prepare('UPDATE gzw_pet_trainer SET rentCap = rentCap + 2, passXp = passXp + 20 WHERE guildId = ? AND userId = ?').run(guildId, userId);
  } else if (type === 'orb') {
    db.prepare('UPDATE gzw_pet_trainer SET orbsNormal = orbsNormal + 3, orbsSuper = orbsSuper + 1, passXp = passXp + 15 WHERE guildId = ? AND userId = ?').run(guildId, userId);
  }
  triggerEarlyBackup();
  return { ok: true, cost, profile: getTrainerProfile(guildId, userId), balance: eco.getWallet(guildId, userId).balance };
}

function togglePetLock(guildId, userId, petId) {
  const pet = db.prepare('SELECT * FROM pet_collection WHERE id = ? AND guildId = ? AND userId = ?').get(petId, guildId, userId);
  if (!pet) return { ok: false, error: 'NOT_FOUND' };
  const meta = getPetMeta(petId, guildId, userId);
  const next = meta.locked ? 0 : 1;
  db.prepare('UPDATE gzw_pet_meta SET locked = ? WHERE petId = ?').run(next, petId);
  triggerEarlyBackup();
  return { ok: true, pet, locked: Boolean(next) };
}

function giveOrTakeHeldItem(guildId, userId, { scope, petId, itemName }) {
  const pets = listUserPets(guildId, userId);
  if (!pets.length) return { ok: false, error: 'NO_PETS' };
  const teamIds = new Set(getTeamPetIds(guildId, userId));

  if (scope === 'equip') {
    const target = pets.find((p) => p.id === petId);
    if (!target) return { ok: false, error: 'NOT_FOUND' };
    getPetMeta(target.id, guildId, userId);
    db.prepare('UPDATE gzw_pet_meta SET heldItem = ? WHERE petId = ?').run(itemName || '⚔️ Ngọc Cuồng Công (+15% ATK)', target.id);
    triggerEarlyBackup();
    return { ok: true, action: 'equip', count: 1, pet: target, items: [itemName || '⚔️ Ngọc Cuồng Công (+15% ATK)'] };
  }

  let targets = [];
  if (scope === 'team-all') targets = pets.filter((p) => teamIds.has(p.id));
  else if (scope === 'box-all') targets = pets.filter((p) => !teamIds.has(p.id));
  else if (scope === 'team-pet') targets = pets.filter((p) => p.id === petId && teamIds.has(p.id));
  else if (scope === 'box-pet') targets = pets.filter((p) => p.id === petId && !teamIds.has(p.id));

  const taken = [];
  for (const p of targets) {
    const m = getPetMeta(p.id, guildId, userId);
    if (m.heldItem) {
      taken.push(`#${p.id} ${p.name}: ${m.heldItem}`);
      db.prepare('UPDATE gzw_pet_meta SET heldItem = "" WHERE petId = ?').run(p.id);
    }
  }
  if (taken.length) triggerEarlyBackup();
  return { ok: true, action: 'take', count: taken.length, items: taken };
}

function savePreset(guildId, userId, presetName) {
  const clean = String(presetName || '').trim().slice(0, 24);
  if (!clean) return { ok: false, error: 'INVALID_NAME' };
  const teamIds = getTeamPetIds(guildId, userId);
  if (!teamIds.length) return { ok: false, error: 'NO_TEAM' };
  db.prepare(`
    INSERT INTO gzw_pet_presets (guildId, userId, presetName, petIdsJson, updatedAt)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (guildId, userId, presetName) DO UPDATE SET petIdsJson = excluded.petIdsJson, updatedAt = excluded.updatedAt
  `).run(guildId, userId, clean, JSON.stringify(teamIds), Date.now());
  triggerEarlyBackup();
  return { ok: true, presetName: clean, teamIds };
}

function listPresets(guildId, userId) {
  return db.prepare('SELECT * FROM gzw_pet_presets WHERE guildId = ? AND userId = ? ORDER BY updatedAt DESC').all(guildId, userId);
}

function loadPreset(guildId, userId, presetName) {
  const row = db.prepare('SELECT * FROM gzw_pet_presets WHERE guildId = ? AND userId = ? AND LOWER(presetName) = LOWER(?)').get(guildId, userId, presetName);
  if (!row) return { ok: false, error: 'NOT_FOUND' };
  const ids = JSON.parse(row.petIdsJson || '[]');
  if (ids.length) {
    db.prepare('UPDATE pet_collection SET isActive = 0 WHERE guildId = ? AND userId = ?').run(guildId, userId);
    db.prepare('UPDATE pet_collection SET isActive = 1 WHERE id = ? AND guildId = ? AND userId = ?').run(ids[0], guildId, userId);
    triggerEarlyBackup();
  }
  return { ok: true, presetName: row.presetName, ids };
}

function catchWildPet(guildId, userId, orbType = 'normal') {
  const prof = getTrainerProfile(guildId, userId);
  const colMap = { normal: 'orbsNormal', super: 'orbsSuper', ultra: 'orbsUltra' };
  const rateMap = { normal: 0.55, super: 0.78, ultra: 0.96 };
  const col = colMap[orbType] || 'orbsNormal';
  if ((prof[col] || 0) <= 0) {
    return { ok: false, error: 'NO_ORBS', orbType };
  }

  db.prepare(`UPDATE gzw_pet_trainer SET ${col} = ${col} - 1, passXp = passXp + 25 WHERE guildId = ? AND userId = ?`).run(guildId, userId);
  const sp = petData.PET_SPECIES[Math.floor(Math.random() * petData.PET_SPECIES.length)];
  const caught = Math.random() < (rateMap[orbType] || 0.55);
  if (!caught) {
    triggerEarlyBackup();
    return { ok: true, caught: false, species: sp, orbType };
  }

  const shiny = Math.random() < 0.08 ? 1 : 0;
  const rar = petData.getRarity(sp.rarity);
  const mult = rar.mult * (shiny ? 1.15 : 1);
  const info = db.prepare(`
    INSERT INTO pet_collection (guildId, userId, species, name, rarity, shiny, stage, level, xp, atk, def, spd, bond, wins, losses, isActive, createdAt)
    VALUES (?, ?, ?, ?, ?, ?, 1, 1, 0, ?, ?, ?, 15, 0, 0, 0, ?)
  `).run(
    guildId, userId, sp.id, sp.name, sp.rarity, shiny,
    Math.round(sp.atk * mult), Math.round(sp.def * mult), Math.round(sp.spd * mult),
    Date.now()
  );
  const newId = Number(info.lastInsertRowid);
  const meta = getPetMeta(newId, guildId, userId);
  triggerEarlyBackup();
  return { ok: true, caught: true, petId: newId, species: sp, shiny: Boolean(shiny), nature: meta.nature, orbType };
}

function depositDaycare(guildId, userId, pet1Id, pet2Id = null) {
  const existing = db.prepare('SELECT * FROM gzw_pet_daycare WHERE guildId = ? AND userId = ?').get(guildId, userId);
  if (existing) return { ok: false, error: 'BUSY', daycare: existing };
  const p1 = db.prepare('SELECT * FROM pet_collection WHERE id = ? AND guildId = ? AND userId = ?').get(pet1Id, guildId, userId);
  if (!p1) return { ok: false, error: 'NOT_FOUND' };
  let p2 = null;
  if (pet2Id && pet2Id !== pet1Id) {
    p2 = db.prepare('SELECT * FROM pet_collection WHERE id = ? AND guildId = ? AND userId = ?').get(pet2Id, guildId, userId);
  }
  db.prepare('INSERT INTO gzw_pet_daycare (guildId, userId, pet1Id, pet2Id, startedAt) VALUES (?, ?, ?, ?, ?)')
    .run(guildId, userId, p1.id, p2 ? p2.id : null, Date.now());
  triggerEarlyBackup();
  return { ok: true, p1, p2 };
}

function collectDaycare(guildId, userId) {
  const row = db.prepare('SELECT * FROM gzw_pet_daycare WHERE guildId = ? AND userId = ?').get(guildId, userId);
  if (!row) return { ok: false, error: 'EMPTY' };
  const elapsedMin = Math.max(1, Math.floor((Date.now() - row.startedAt) / 60_000));
  const xpGain = Math.min(500, elapsedMin * 8);
  const lvGain = Math.floor(xpGain / 80);
  const coinBonus = row.pet2Id ? Math.min(250, elapsedMin * 4) : 0;

  for (const pid of [row.pet1Id, row.pet2Id].filter(Boolean)) {
    db.prepare('UPDATE pet_collection SET xp = xp + ?, level = level + ?, atk = atk + ?, def = def + ? WHERE id = ?')
      .run(xpGain, lvGain, lvGain * 2, lvGain * 2, pid);
  }
  if (coinBonus > 0) {
    eco.addCoins(guildId, userId, coinBonus, 'pet_daycare', 'Thưởng Daycare Linh Thú', `daycare:${Date.now()}:${userId}`);
  }
  db.prepare('DELETE FROM gzw_pet_daycare WHERE guildId = ? AND userId = ?').run(guildId, userId);
  triggerEarlyBackup();
  return { ok: true, elapsedMin, xpGain, lvGain, coinBonus, pet1Id: row.pet1Id, pet2Id: row.pet2Id };
}

function getDaycare(guildId, userId) {
  return db.prepare('SELECT * FROM gzw_pet_daycare WHERE guildId = ? AND userId = ?').get(guildId, userId) || null;
}

function manageClan(guildId, userId, action, clanNameInput) {
  const membership = db.prepare('SELECT * FROM gzw_pet_clan_members WHERE guildId = ? AND userId = ?').get(guildId, userId);

  if (action === 'create') {
    if (membership) return { ok: false, error: 'ALREADY_IN_CLAN', clanName: membership.clanName };
    const clean = String(clanNameInput || '').trim().slice(0, 24);
    if (!clean) return { ok: false, error: 'NEED_NAME' };
    const exists = db.prepare('SELECT 1 FROM gzw_pet_clans WHERE guildId = ? AND LOWER(clanName) = LOWER(?)').get(guildId, clean);
    if (exists) return { ok: false, error: 'EXISTS' };
    db.prepare('INSERT INTO gzw_pet_clans (guildId, clanName, leaderId, level, wins, createdAt) VALUES (?, ?, ?, 1, 0, ?)')
      .run(guildId, clean, userId, Date.now());
    db.prepare('INSERT INTO gzw_pet_clan_members (guildId, userId, clanName, joinedAt) VALUES (?, ?, ?, ?)')
      .run(guildId, userId, clean, Date.now());
    triggerEarlyBackup();
    return { ok: true, action: 'create', clanName: clean };
  }

  if (action === 'join') {
    if (membership) return { ok: false, error: 'ALREADY_IN_CLAN', clanName: membership.clanName };
    const clean = String(clanNameInput || '').trim();
    const clan = db.prepare('SELECT * FROM gzw_pet_clans WHERE guildId = ? AND LOWER(clanName) = LOWER(?)').get(guildId, clean);
    if (!clan) return { ok: false, error: 'NOT_FOUND' };
    db.prepare('INSERT INTO gzw_pet_clan_members (guildId, userId, clanName, joinedAt) VALUES (?, ?, ?, ?)')
      .run(guildId, userId, clan.clanName, Date.now());
    triggerEarlyBackup();
    return { ok: true, action: 'join', clanName: clan.clanName };
  }

  if (action === 'battle') {
    if (!membership) return { ok: false, error: 'NO_CLAN' };
    const won = Math.random() < 0.72;
    const reward = won ? 140 : 35;
    eco.addCoins(guildId, userId, reward, 'pet_clan_battle', `Chiến đấu Hội ${membership.clanName}`, `clanbat:${Date.now()}:${userId}`);
    if (won) {
      db.prepare('UPDATE gzw_pet_clans SET wins = wins + 1, level = 1 + ((wins + 1) / 5) WHERE guildId = ? AND clanName = ?')
        .run(guildId, membership.clanName);
    }
    triggerEarlyBackup();
    return { ok: true, action: 'battle', clanName: membership.clanName, won, reward };
  }

  // view
  if (!membership) return { ok: false, error: 'NO_CLAN' };
  const clan = db.prepare('SELECT * FROM gzw_pet_clans WHERE guildId = ? AND clanName = ?').get(guildId, membership.clanName);
  const members = db.prepare('SELECT userId FROM gzw_pet_clan_members WHERE guildId = ? AND clanName = ?').all(guildId, membership.clanName).map((r) => r.userId);
  return { ok: true, action: 'view', clan, members };
}

function claimTrainerQuest(guildId, userId, tier = 'daily') {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const week = Math.ceil(now.getUTCDate() / 7);

  const cfg = {
    daily: { period: `${y}-${m}-${d}`, coin: 120, orb: 1, xp: 30, label: 'Nhiệm vụ Ngày' },
    weekly: { period: `${y}-${m}-W${week}`, coin: 420, orb: 3, xp: 90, label: 'Nhiệm vụ Tuần' },
    monthly: { period: `${y}-${m}`, coin: 1200, orb: 8, xp: 250, label: 'Nhiệm vụ Tháng' }
  }[tier] || { period: `${y}-${m}-${d}`, coin: 120, orb: 1, xp: 30, label: 'Nhiệm vụ Ngày' };

  const exists = db.prepare('SELECT 1 FROM gzw_pet_quest_claims WHERE guildId = ? AND userId = ? AND questKey = ? AND periodKey = ?')
    .get(guildId, userId, tier, cfg.period);
  if (exists) return { ok: false, error: 'ALREADY_CLAIMED', label: cfg.label };

  getTrainerProfile(guildId, userId);
  db.prepare('INSERT INTO gzw_pet_quest_claims (guildId, userId, questKey, periodKey, claimedAt) VALUES (?, ?, ?, ?, ?)')
    .run(guildId, userId, tier, cfg.period, Date.now());
  db.prepare('UPDATE gzw_pet_trainer SET orbsNormal = orbsNormal + ?, passXp = passXp + ? WHERE guildId = ? AND userId = ?')
    .run(cfg.orb, cfg.xp, guildId, userId);
  eco.addCoins(guildId, userId, cfg.coin, 'pet_quest', cfg.label, `petq:${tier}:${cfg.period}:${userId}`);
  triggerEarlyBackup();
  return { ok: true, ...cfg };
}

function setTourTeam(guildId, userId) {
  const ids = getTeamPetIds(guildId, userId);
  if (!ids.length) return { ok: false, error: 'NO_TEAM' };
  getTrainerProfile(guildId, userId);
  db.prepare('UPDATE gzw_pet_trainer SET tourTeamJson = ? WHERE guildId = ? AND userId = ?')
    .run(JSON.stringify(ids), guildId, userId);
  triggerEarlyBackup();
  return { ok: true, ids };
}

module.exports = {
  PET_NATURES,
  HELD_ITEMS,
  RAID_BOSSES,
  getTrainerProfile,
  getPetMeta,
  listUserPets,
  getTeamPetIds,
  expandCapacity,
  togglePetLock,
  giveOrTakeHeldItem,
  savePreset,
  listPresets,
  loadPreset,
  catchWildPet,
  depositDaycare,
  collectDaycare,
  getDaycare,
  manageClan,
  claimTrainerQuest,
  setTourTeam
};
