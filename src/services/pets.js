const fs = require('node:fs');
const path = require('node:path');
const db = require('../database/db');
const { zodiacById, sinById, petById, getZodiacForBirthday } = require('./petCatalog');

const HOUR_MS = 60 * 60 * 1000;
const FEED_COOLDOWN_MS = 4 * HOUR_MS;
const PLAY_COOLDOWN_MS = 30 * 60 * 1000;
const PET_ASSET_DIR = path.join(__dirname, '..', '..', 'assets', 'pets');

function getPet(guildId, userId) {
  const pet = db.prepare('SELECT * FROM pet_collection WHERE guildId = ? AND userId = ? AND isActive = 1')
    .get(guildId, userId);
  return pet ? settlePet(pet) : null;
}

function getPetProfile(guildId, userId) {
  return db.prepare('SELECT * FROM pet_profiles WHERE guildId = ? AND userId = ?').get(guildId, userId);
}

const startPet = db.transaction((guildId, userId, birthDay, birthMonth, name, timestamp = Date.now()) => {
  if (getPetProfile(guildId, userId)) return { ok: false, reason: 'already_started' };
  const zodiac = getZodiacForBirthday(birthDay, birthMonth);
  if (!zodiac) return { ok: false, reason: 'invalid_birthday' };

  db.prepare(`INSERT INTO pet_profiles (guildId, userId, birthDay, birthMonth, zodiacSpecies, createdAt)
    VALUES (?, ?, ?, ?, ?, ?)`).run(guildId, userId, birthDay, birthMonth, zodiac.id, timestamp);
  db.prepare('UPDATE pet_collection SET isActive = 0 WHERE guildId = ? AND userId = ? AND isActive = 1')
    .run(guildId, userId);

  let pet = db.prepare('SELECT * FROM pet_collection WHERE guildId = ? AND userId = ? AND species = ?')
    .get(guildId, userId, zodiac.id);
  if (pet) {
    db.prepare('UPDATE pet_collection SET isActive = 1 WHERE petId = ?').run(pet.petId);
  } else {
    const result = db.prepare(`INSERT INTO pet_collection
      (guildId, userId, species, name, level, xp, hunger, happiness, lastTickAt, createdAt, isActive)
      VALUES (?, ?, ?, ?, 1, 0, 100, 100, ?, ?, 1)`)
      .run(guildId, userId, zodiac.id, name, timestamp, timestamp);
    pet = db.prepare('SELECT * FROM pet_collection WHERE petId = ?').get(result.lastInsertRowid);
  }
  return { ok: true, profile: getPetProfile(guildId, userId), pet };
});

function listCollection(guildId, userId) {
  return db.prepare(`SELECT * FROM pet_collection
    WHERE guildId = ? AND userId = ? ORDER BY isActive DESC, level DESC, petId ASC`)
    .all(guildId, userId);
}

const setActivePet = db.transaction((guildId, userId, petId) => {
  const pet = db.prepare('SELECT petId FROM pet_collection WHERE guildId = ? AND userId = ? AND petId = ?')
    .get(guildId, userId, petId);
  if (!pet) return { ok: false, reason: 'not_owned' };
  db.prepare('UPDATE pet_collection SET isActive = 0 WHERE guildId = ? AND userId = ? AND isActive = 1')
    .run(guildId, userId);
  db.prepare('UPDATE pet_collection SET isActive = 1 WHERE petId = ?').run(petId);
  return { ok: true };
});

function getUnlockedSins(guildId, userId) {
  return db.prepare('SELECT sinSpecies, source, unlockedAt FROM pet_sin_unlocks WHERE guildId = ? AND userId = ? ORDER BY unlockedAt')
    .all(guildId, userId);
}

const unlockSin = db.transaction((guildId, userId, sinSpecies, source, timestamp = Date.now()) => {
  if (!sinById.has(sinSpecies)) return { ok: false, reason: 'unknown_sin' };
  const result = db.prepare(`INSERT OR IGNORE INTO pet_sin_unlocks
    (guildId, userId, sinSpecies, source, unlockedAt) VALUES (?, ?, ?, ?, ?)`)
    .run(guildId, userId, sinSpecies, source, timestamp);
  return { ok: true, unlocked: result.changes === 1 };
});

function settlePet(pet, timestamp = Date.now()) {
  const elapsedHours = Math.floor(Math.max(0, timestamp - pet.lastTickAt) / HOUR_MS);
  if (!elapsedHours) return pet;

  const hunger = Math.max(0, pet.hunger - elapsedHours * 4);
  const happiness = Math.max(0, pet.happiness - elapsedHours * (hunger <= 20 ? 4 : 2));
  const lastTickAt = pet.lastTickAt + elapsedHours * HOUR_MS;
  db.prepare(`UPDATE pet_collection SET hunger = ?, happiness = ?, lastTickAt = ?
    WHERE petId = ? AND guildId = ? AND userId = ?`)
    .run(hunger, happiness, lastTickAt, pet.petId, pet.guildId, pet.userId);
  return { ...pet, hunger, happiness, lastTickAt };
}

function cooldownRemaining(lastUsedAt, cooldownMs, timestamp = Date.now()) {
  return Math.max(0, lastUsedAt + cooldownMs - timestamp);
}

function getAssetPath(pet) {
  const filename = pet.fused && pet.sinSpecies
    ? `${pet.species}__${pet.sinSpecies}.gif`
    : `${pet.species}.gif`;
  const assetPath = path.join(PET_ASSET_DIR, filename);
  if (fs.existsSync(assetPath)) return assetPath;
  const fallbackPath = path.join(PET_ASSET_DIR, 'aries.gif');
  if (petById.has(pet.species) && fs.existsSync(fallbackPath)) return fallbackPath;
  throw new Error(`Không tìm thấy ảnh pet local: ${assetPath}`);
}

function speciesFamily(species) {
  if (zodiacById.has(species)) return 'zodiac';
  if (sinById.has(species)) return 'sin';
  return 'legacy';
}

module.exports = {
  FEED_COOLDOWN_MS,
  PLAY_COOLDOWN_MS,
  cooldownRemaining,
  getAssetPath,
  getPet,
  getPetProfile,
  getUnlockedSins,
  listCollection,
  setActivePet,
  startPet,
  unlockSin,
  settlePet,
  speciesFamily
};
