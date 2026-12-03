const fs = require('node:fs');
const path = require('node:path');
const db = require('../database/db');
const { zodiacById, sinById, petById } = require('./petCatalog');

const HOUR_MS = 60 * 60 * 1000;
const FEED_COOLDOWN_MS = 4 * HOUR_MS;
const PLAY_COOLDOWN_MS = 30 * 60 * 1000;
const PET_ASSET_DIR = path.join(__dirname, '..', '..', 'assets', 'pets');

function getPet(guildId, userId) {
  const pet = db.prepare('SELECT * FROM pets WHERE guildId = ? AND userId = ?').get(guildId, userId);
  return pet ? settlePet(pet) : null;
}

function settlePet(pet, timestamp = Date.now()) {
  const elapsedHours = Math.floor(Math.max(0, timestamp - pet.lastTickAt) / HOUR_MS);
  if (!elapsedHours) return pet;

  const hunger = Math.max(0, pet.hunger - elapsedHours * 4);
  const happiness = Math.max(0, pet.happiness - elapsedHours * (hunger <= 20 ? 4 : 2));
  const lastTickAt = pet.lastTickAt + elapsedHours * HOUR_MS;
  db.prepare(`UPDATE pets SET hunger = ?, happiness = ?, lastTickAt = ?
    WHERE guildId = ? AND userId = ?`)
    .run(hunger, happiness, lastTickAt, pet.guildId, pet.userId);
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
  settlePet,
  speciesFamily
};
