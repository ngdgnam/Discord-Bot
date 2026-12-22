'use strict';

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.GZW_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-tiko-')), 'bot.sqlite');
process.env.ERROR_WEBHOOK_URL = '';
process.env.BACKUP_WEBHOOK_URL = '';

const db = require('../src/database/db');
const eco = require('../src/database/economy');
const levels = require('../src/database/levels');
const videoDl = require('../src/services/videoDownloader');
const tiko = require('../src/services/tikoSystems');

test('videoDownloader: detects TikTok, YouTube Shorts, Reels, X/Twitter and ignores <wrapped> links', () => {
  assert.deepEqual(videoDl.extractVideoLink('xem clip này https://vt.tiktok.com/ZSGV1dC9H/'), {
    platform: 'tiktok',
    url: 'https://vt.tiktok.com/ZSGV1dC9H/'
  });
  assert.deepEqual(videoDl.extractVideoLink('https://youtube.com/shorts/abc123XYZ?feature=share'), {
    platform: 'youtube',
    url: 'https://youtube.com/shorts/abc123XYZ?feature=share'
  });
  assert.equal(videoDl.extractVideoLink('https://www.instagram.com/reel/Cx12345/')?.platform, 'instagram');
  assert.equal(videoDl.extractVideoLink('https://x.com/user/status/1234567890')?.platform, 'twitter');
  assert.equal(videoDl.extractVideoLink('https://fb.watch/abc123/')?.platform, 'facebook');
  assert.equal(videoDl.extractVideoLink('<https://vt.tiktok.com/ZSGV1dC9H/>'), null);

  const def = videoDl.getSettings('g-vid');
  assert.equal(def.enabled, true);
  const saved = videoDl.saveSettings('g-vid', { enabled: true, disabledChannels: ['ch-1'] });
  assert.deepEqual(saved.disabledChannels, ['ch-1']);

  assert.equal(videoDl.formatCompactCount(81400), '81.4K');
  assert.equal(videoDl.formatCompactCount(1250000), '1.3M');
  const card = videoDl.buildMediaCardPayload({
    platform: 'tiktok',
    url: 'https://vt.tiktok.com/ZSGV1dC9H/',
    files: [],
    fileNames: ['gzw-tiktok.mp4'],
    meta: { author: 'GZW Creator', handle: 'gzw.official', title: 'Clip cực chill', likes: 81400, comments: 262, shares: 17800 }
  });
  const json = card.components[0].toJSON();
  assert.equal(json.type, 17);
  assert.ok(JSON.stringify(json).includes('GZW Creator'));
  assert.ok(JSON.stringify(json).includes('81.4K'));
  assert.ok(JSON.stringify(json).includes('GZW Media Studio'));
});

test('tikoSystems: farm plant/harvest/unlock, fortune cookie, lootbox, aura gift & networth', () => {
  const G = 'g-tiko';
  const U1 = 'u-1';
  const U2 = 'u-2';
  eco.addCoins(G, U1, 5000, 'test.seed');

  const plantRes = tiko.plantCrop(G, U1, 'wheat', 2);
  assert.equal(plantRes.ok, true);
  assert.equal(plantRes.plantedCount, 2);

  // Giả lập cây đã chín để test thu hoạch
  db.prepare('UPDATE gzw_farm_plots SET readyAt = ? WHERE guildId = ? AND userId = ?').run(Date.now() - 1000, G, U1);
  const harvestRes = tiko.harvestFarm(G, U1);
  assert.equal(harvestRes.ok, true);
  assert.equal(harvestRes.harvested.length, 2);
  assert.equal(harvestRes.totalCoins, tiko.CROPS.wheat.reward * 2);

  const unlockRes = tiko.unlockNextPlot(G, U1);
  assert.equal(unlockRes.ok, true);
  assert.equal(unlockRes.unlockedPlots, 4);

  const fortuneRes = tiko.openFortuneCookie(G, U1);
  assert.equal(fortuneRes.ok, true);
  assert.ok(fortuneRes.quote.length > 10);

  const boxRes = tiko.openLootbox(G, U1, { buyIfEmpty: true });
  assert.equal(boxRes.ok, true);
  assert.ok(boxRes.coins >= 200);

  const auraRes = tiko.sendAuraGift(G, U1, U2, 'spark');
  assert.equal(auraRes.ok, true);
  assert.equal(auraRes.receiverAura, tiko.AURA_GIFTS.spark.aura);

  const nw = tiko.computeNetWorth(G, U1);
  assert.ok(nw.total > 0);
  assert.ok(tiko.pickDiscussionTopic().length > 10);
});

test('levels.removeXp deducts XP safely and levels down without going negative', () => {
  levels.addXp('g-xp', 'u-xp', 250);
  const before = levels.getUser('g-xp', 'u-xp');
  assert.ok(before.level >= 1);

  const after = levels.removeXp('g-xp', 'u-xp', 1000);
  assert.equal(after.newLevel, 0);
  assert.equal(after.xp, 0);
});
