const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

process.env.GZW_DB_PATH = ':memory:';

const db = require('../src/database/db');
const eco = require('../src/database/economy');
const petCommand = require('../src/commands/core/pet');
const { zodiacPets, sinPets, legacyPets } = require('../src/services/petCatalog');
const { FEED_COOLDOWN_MS, PLAY_COOLDOWN_MS, getAssetPath } = require('../src/services/pets');

const assetDirectory = path.join(__dirname, '..', 'assets', 'pets');

function assertAnimatedGif(asset) {
  const buffer = fs.readFileSync(asset);
  assert.equal(buffer.subarray(0, 6).toString(), 'GIF89a');
  let frames = 0;
  for (let index = 0; index < buffer.length - 2; index += 1) {
    if (buffer[index] === 0x21 && buffer[index + 1] === 0xf9 && buffer[index + 2] === 0x04) frames += 1;
  }
  assert.equal(frames, 4, `${path.basename(asset)} has four animation frames`);
}

function makeInteraction({ userId, subcommand, strings = {} }) {
  const replies = [];
  return {
    replies,
    interaction: {
      guildId: 'pet-test-guild',
      user: { id: userId },
      options: {
        getSubcommand: () => subcommand,
        getString: (name) => strings[name] ?? null
      },
      async reply(payload) { replies.push(payload); }
    }
  };
}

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

test('pet adoption, care decay, feed cooldown, play and Fusion are simulated', async () => {
  const guildId = 'pet-test-guild';
  const userId = 'pet-player';
  const adopt = makeInteraction({
    userId, subcommand: 'adopt', strings: { loai: 'aries', ten: 'Ignis' }
  });
  await petCommand.execute(adopt.interaction);
  assert.match(adopt.replies[0].content, /Bạch Dương/);
  let pet = db.prepare('SELECT * FROM pets WHERE guildId = ? AND userId = ?').get(guildId, userId);
  assert.equal(pet.species, 'aries');
  assert.equal(pet.name, 'Ignis');

  const oldTick = Date.now() - 3 * 60 * 60 * 1000;
  db.prepare('UPDATE pets SET hunger = 40, happiness = 80, lastTickAt = ? WHERE guildId = ? AND userId = ?')
    .run(oldTick, guildId, userId);
  const status = makeInteraction({ userId, subcommand: 'status' });
  await petCommand.execute(status.interaction);
  pet = db.prepare('SELECT * FROM pets WHERE guildId = ? AND userId = ?').get(guildId, userId);
  assert.equal(pet.hunger, 28);
  assert.equal(pet.happiness, 74);
  assert.equal(status.replies[0].files[0].name, 'pet.gif');

  const feed = makeInteraction({ userId, subcommand: 'feed' });
  await petCommand.execute(feed.interaction);
  pet = db.prepare('SELECT * FROM pets WHERE guildId = ? AND userId = ?').get(guildId, userId);
  assert.equal(pet.hunger, 63);
  assert.equal(pet.happiness, 79);
  const feedAt = pet.lastFedAt;

  const feedAgain = makeInteraction({ userId, subcommand: 'feed' });
  await petCommand.execute(feedAgain.interaction);
  assert.match(feedAgain.replies[0].content, /cho ăn trước/);
  assert.equal(db.prepare('SELECT lastFedAt FROM pets WHERE guildId = ? AND userId = ?').get(guildId, userId).lastFedAt, feedAt);
  assert.equal(FEED_COOLDOWN_MS, 4 * 60 * 60 * 1000);

  eco.addCoins(guildId, userId, 100, 'test', 'pet play funds');
  const play = makeInteraction({ userId, subcommand: 'play' });
  await petCommand.execute(play.interaction);
  pet = db.prepare('SELECT * FROM pets WHERE guildId = ? AND userId = ?').get(guildId, userId);
  assert.equal(pet.xp, 25);
  const playAgain = makeInteraction({ userId, subcommand: 'play' });
  await petCommand.execute(playAgain.interaction);
  assert.match(playAgain.replies[0].content, /chơi trước/);
  assert.equal(eco.getWallet(guildId, userId).balance, 80);
  assert.equal(PLAY_COOLDOWN_MS, 30 * 60 * 1000);

  db.prepare('UPDATE pets SET level = 5 WHERE guildId = ? AND userId = ?').run(guildId, userId);
  const bond = makeInteraction({ userId, subcommand: 'sin', strings: { 'linh-thu': 'wrath' } });
  await petCommand.execute(bond.interaction);
  assert.equal(db.prepare('SELECT sinSpecies FROM pets WHERE guildId = ? AND userId = ?').get(guildId, userId).sinSpecies, 'wrath');

  const fuse = makeInteraction({ userId, subcommand: 'fuse' });
  await petCommand.execute(fuse.interaction);
  pet = db.prepare('SELECT * FROM pets WHERE guildId = ? AND userId = ?').get(guildId, userId);
  assert.equal(pet.fused, 1);
  assert.match(getAssetPath(pet), /aries__wrath\.gif$/);
  assert.equal(fuse.replies[0].files[0].attachment, getAssetPath(pet));

  const unfuse = makeInteraction({ userId, subcommand: 'unfuse' });
  await petCommand.execute(unfuse.interaction);
  pet = db.prepare('SELECT * FROM pets WHERE guildId = ? AND userId = ?').get(guildId, userId);
  assert.equal(pet.fused, 0);
  assert.equal(pet.sinSpecies, 'wrath');
});

test('legacy pets evolve without losing their level, XP or name', async () => {
  const guildId = 'pet-test-guild';
  const userId = 'legacy-player';
  const now = Date.now();
  db.prepare(`INSERT INTO pets
    (guildId, userId, species, name, level, xp, hunger, happiness, lastTickAt, createdAt)
    VALUES (?, ?, 'wolf', 'Old Friend', 7, 42, 75, 66, ?, ?)`)
    .run(guildId, userId, now, now);

  const evolve = makeInteraction({ userId, subcommand: 'evolve', strings: { cung: 'pisces' } });
  await petCommand.execute(evolve.interaction);
  const pet = db.prepare('SELECT * FROM pets WHERE guildId = ? AND userId = ?').get(guildId, userId);
  assert.equal(pet.species, 'pisces');
  assert.equal(pet.name, 'Old Friend');
  assert.equal(pet.level, 7);
  assert.equal(pet.xp, 42);
  assert.equal(pet.hunger, 75);
});
