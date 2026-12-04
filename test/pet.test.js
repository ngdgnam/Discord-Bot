const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.GZW_DB_PATH = ':memory:';

const db = require('../src/database/db');
const eco = require('../src/database/economy');
const petCommand = require('../src/commands/core/pet');
const { zodiacPets, sinPets, legacyPets, getZodiacForBirthday } = require('../src/services/petCatalog');
const {
  FEED_COOLDOWN_MS, PLAY_COOLDOWN_MS, getAssetPath, getPet, listCollection,
  setActivePet, unlockSin
} = require('../src/services/pets');

const assetDirectory = path.join(__dirname, '..', 'assets', 'pets');
const guildId = 'pet-test-guild';

function assertAnimatedGif(asset) {
  const buffer = fs.readFileSync(asset);
  assert.equal(buffer.subarray(0, 6).toString(), 'GIF89a');
  let frames = 0;
  for (let index = 0; index < buffer.length - 2; index += 1) {
    if (buffer[index] === 0x21 && buffer[index + 1] === 0xf9 && buffer[index + 2] === 0x04) frames += 1;
  }
  assert.equal(frames, 4, `${path.basename(asset)} has four animation frames`);
}

function makeInteraction({ userId, subcommand, strings = {}, integers = {} }) {
  const replies = [];
  return {
    replies,
    interaction: {
      guildId,
      user: { id: userId },
      options: {
        getSubcommand: () => subcommand,
        getString: (name) => strings[name] ?? null,
        getInteger: (name) => integers[name] ?? null
      },
      async reply(payload) { replies.push(payload); }
    }
  };
}

async function startPet(userId, day = 1, month = 4, name = 'Ignis') {
  const start = makeInteraction({
    userId, subcommand: 'start', integers: { ngay: day, thang: month }, strings: { ten: name }
  });
  await petCommand.execute(start.interaction);
  return start;
}

test('Zodiac dates resolve correctly at sign boundaries and reject impossible dates', () => {
  assert.equal(getZodiacForBirthday(20, 3).id, 'pisces');
  assert.equal(getZodiacForBirthday(21, 3).id, 'aries');
  assert.equal(getZodiacForBirthday(19, 1).id, 'capricorn');
  assert.equal(getZodiacForBirthday(20, 1).id, 'aquarius');
  assert.equal(getZodiacForBirthday(29, 2).id, 'pisces');
  assert.equal(getZodiacForBirthday(31, 4), null);
  assert.equal(getZodiacForBirthday(1, 13), null);
});

test('pet codex and all zodiac, sin and fusion GIFs are available locally', async () => {
  assert.equal(zodiacPets.length, 12);
  assert.equal(sinPets.length, 7);
  for (const pet of [...zodiacPets, ...sinPets, ...legacyPets]) {
    const asset = path.join(assetDirectory, `${pet.id}.gif`);
    assert.ok(fs.existsSync(asset), `${pet.id} animation exists`);
    assertAnimatedGif(asset);
  }
  for (const zodiac of zodiacPets) {
    for (const sin of sinPets) {
      const asset = path.join(assetDirectory, `${zodiac.id}__${sin.id}.gif`);
      assert.ok(fs.existsSync(asset), `${zodiac.id} × ${sin.id} fusion animation exists`);
      assertAnimatedGif(asset);
    }
  }

  const codex = makeInteraction({ userId: 'pet-codex', subcommand: 'codex' });
  await petCommand.execute(codex.interaction);
  assert.match(codex.replies[0].embeds[0].toJSON().fields[0].value, /Bạch Dương/);
  assert.match(codex.replies[0].embeds[0].toJSON().fields[1].value, /Thịnh Nộ/);
});

test('pet onboarding stores only birthday day/month and prevents invalid or repeated starts', async () => {
  const invalid = await startPet('invalid-birthday', 31, 4);
  assert.match(invalid.replies[0].content, /không hợp lệ/);
  assert.equal(db.prepare('SELECT 1 FROM pet_profiles WHERE userId = ?').get('invalid-birthday'), undefined);

  const start = await startPet('pet-player');
  assert.match(start.replies[0].content, /Bạch Dương/);
  const profile = db.prepare('SELECT * FROM pet_profiles WHERE guildId = ? AND userId = ?').get(guildId, 'pet-player');
  assert.equal(profile.birthDay, 1);
  assert.equal(profile.birthMonth, 4);
  assert.equal(profile.zodiacSpecies, 'aries');
  assert.equal(Object.hasOwn(profile, 'birthYear'), false);

  const again = await startPet('pet-player', 1, 4, 'Duplicate');
  assert.match(again.replies[0].content, /đã bắt đầu/);
  assert.equal(listCollection(guildId, 'pet-player').length, 1);

  const oldTick = Date.now() - 3 * 60 * 60 * 1000;
  const petId = getPet(guildId, 'pet-player').petId;
  db.prepare('UPDATE pet_collection SET hunger = 40, happiness = 80, lastTickAt = ? WHERE petId = ?')
    .run(oldTick, petId);
  const status = makeInteraction({ userId: 'pet-player', subcommand: 'status' });
  await petCommand.execute(status.interaction);
  let pet = getPet(guildId, 'pet-player');
  assert.equal(pet.hunger, 28);
  assert.equal(pet.happiness, 74);
  assert.equal(status.replies[0].files[0].name, 'pet.gif');

  const feed = makeInteraction({ userId: 'pet-player', subcommand: 'feed' });
  await petCommand.execute(feed.interaction);
  pet = getPet(guildId, 'pet-player');
  assert.equal(pet.hunger, 63);
  assert.equal(pet.happiness, 79);
  const feedAt = pet.lastFedAt;

  const feedAgain = makeInteraction({ userId: 'pet-player', subcommand: 'feed' });
  await petCommand.execute(feedAgain.interaction);
  assert.match(feedAgain.replies[0].content, /cho ăn trước/);
  assert.equal(getPet(guildId, 'pet-player').lastFedAt, feedAt);
  assert.equal(FEED_COOLDOWN_MS, 4 * 60 * 60 * 1000);

  eco.addCoins(guildId, 'pet-player', 100, 'test', 'pet play funds');
  const play = makeInteraction({ userId: 'pet-player', subcommand: 'play' });
  await petCommand.execute(play.interaction);
  pet = getPet(guildId, 'pet-player');
  assert.equal(pet.xp, 25);
  const playAgain = makeInteraction({ userId: 'pet-player', subcommand: 'play' });
  await petCommand.execute(playAgain.interaction);
  assert.match(playAgain.replies[0].content, /chơi trước/);
  assert.equal(eco.getWallet(guildId, 'pet-player').balance, 80);
  assert.equal(PLAY_COOLDOWN_MS, 30 * 60 * 1000);
});

test('collection switching is scoped to the owning guild and user', async () => {
  await startPet('collection-player');
  const original = getPet(guildId, 'collection-player');
  const otherPet = db.prepare(`INSERT INTO pet_collection
    (guildId, userId, species, name, lastTickAt, createdAt, isActive)
    VALUES (?, ?, 'taurus', 'Terra', ?, ?, 0)`).run(guildId, 'collection-player', Date.now(), Date.now());
  const secondPetId = Number(otherPet.lastInsertRowid);

  const collection = makeInteraction({ userId: 'collection-player', subcommand: 'collection' });
  await petCommand.execute(collection.interaction);
  assert.match(collection.replies[0].embeds[0].toJSON().description, new RegExp(`#${original.petId}`));
  assert.match(collection.replies[0].embeds[0].toJSON().description, new RegExp(`#${secondPetId}`));

  const switched = makeInteraction({ userId: 'collection-player', subcommand: 'active', integers: { id: secondPetId } });
  await petCommand.execute(switched.interaction);
  assert.equal(getPet(guildId, 'collection-player').petId, secondPetId);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM pet_collection WHERE guildId = ? AND userId = ? AND isActive = 1')
    .get(guildId, 'collection-player').count, 1);

  const foreignSwitch = makeInteraction({ userId: 'someone-else', subcommand: 'active', integers: { id: secondPetId } });
  await petCommand.execute(foreignSwitch.interaction);
  assert.match(foreignSwitch.replies[0].content, /không thuộc bộ sưu tập/);
  assert.equal(getPet(guildId, 'collection-player').petId, secondPetId);
  assert.equal(setActivePet(guildId, 'someone-else', original.petId).ok, false);
});

test('Sin must be unlocked before bonding and Fusion uses the active pet', async () => {
  await startPet('fusion-player');
  const petId = getPet(guildId, 'fusion-player').petId;
  db.prepare('UPDATE pet_collection SET level = 5 WHERE petId = ?').run(petId);

  const lockedBond = makeInteraction({ userId: 'fusion-player', subcommand: 'sin', strings: { 'linh-thu': 'wrath' } });
  await petCommand.execute(lockedBond.interaction);
  assert.match(lockedBond.replies[0].content, /chưa mở khóa/);
  assert.equal(getPet(guildId, 'fusion-player').sinSpecies, null);

  assert.equal(unlockSin(guildId, 'fusion-player', 'wrath', 'test-quest').unlocked, true);
  const bond = makeInteraction({ userId: 'fusion-player', subcommand: 'sin', strings: { 'linh-thu': 'wrath' } });
  await petCommand.execute(bond.interaction);
  assert.equal(getPet(guildId, 'fusion-player').sinSpecies, 'wrath');

  const fuse = makeInteraction({ userId: 'fusion-player', subcommand: 'fuse' });
  await petCommand.execute(fuse.interaction);
  const pet = getPet(guildId, 'fusion-player');
  assert.equal(pet.fused, 1);
  assert.match(getAssetPath(pet), /aries__wrath\.gif$/);
  assert.equal(fuse.replies[0].files[0].attachment, getAssetPath(pet));

  const sins = makeInteraction({ userId: 'fusion-player', subcommand: 'sins' });
  await petCommand.execute(sins.interaction);
  assert.match(sins.replies[0].embeds[0].toJSON().fields[0].value, /✅.*Thịnh Nộ/);
});

test('database startup migrates existing pets into the collection without losing state', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'discord-pet-migration-'));
  const databaseFile = path.join(directory, 'legacy.sqlite');
  const script = `
    const Database = require('better-sqlite3');
    const oldDb = new Database(process.env.GZW_DB_PATH);
    oldDb.exec(\`CREATE TABLE pets (
      guildId TEXT NOT NULL, userId TEXT NOT NULL, species TEXT NOT NULL, name TEXT NOT NULL,
      level INTEGER NOT NULL DEFAULT 1, xp INTEGER NOT NULL DEFAULT 0, hunger INTEGER NOT NULL DEFAULT 100,
      happiness INTEGER NOT NULL DEFAULT 100, lastTickAt INTEGER NOT NULL, createdAt INTEGER NOT NULL,
      sinSpecies TEXT, fused INTEGER NOT NULL DEFAULT 0, lastFedAt INTEGER NOT NULL DEFAULT 0,
      lastPlayedAt INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (guildId, userId)
    )\`);
    oldDb.prepare(\`INSERT INTO pets
      (guildId, userId, species, name, level, xp, hunger, happiness, lastTickAt, createdAt, sinSpecies, fused, lastFedAt, lastPlayedAt)
      VALUES ('g', 'u', 'wolf', 'Old Friend', 7, 42, 75, 66, 1000, 500, NULL, 0, 300, 400)\`).run();
    oldDb.close();
    const newDb = require('./src/database/db');
    const migrated = newDb.prepare('SELECT * FROM pet_collection WHERE guildId = ? AND userId = ?').get('g', 'u');
    console.log(JSON.stringify(migrated));
    newDb.close();
  `;
  try {
    const output = execFileSync(process.execPath, ['-e', script], {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env, GZW_DB_PATH: databaseFile },
      encoding: 'utf8'
    });
    const migrated = JSON.parse(output.trim());
    assert.equal(migrated.species, 'wolf');
    assert.equal(migrated.name, 'Old Friend');
    assert.equal(migrated.level, 7);
    assert.equal(migrated.xp, 42);
    assert.equal(migrated.hunger, 75);
    assert.equal(migrated.happiness, 66);
    assert.equal(migrated.lastFedAt, 300);
    assert.equal(migrated.lastPlayedAt, 400);
    assert.equal(migrated.isActive, 1);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
