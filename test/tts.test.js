'use strict';

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.GZW_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-tts-')), 'bot.sqlite');
process.env.ERROR_WEBHOOK_URL = '';
process.env.BACKUP_WEBHOOK_URL = '';

const tts = require('../src/services/tts');
const musicCmd = require('../src/commands/music/music');

test('/music includes integrated tts subcommand group with all 11 subcommands (<= 25 total options)', () => {
  const json = musicCmd.data.toJSON();
  assert.equal(json.name, 'music');
  assert.ok(json.options.length <= 25, `Vượt giới hạn 25 options: ${json.options.length}`);

  const ttsGroup = json.options.find((o) => o.name === 'tts');
  assert.ok(ttsGroup, 'Thiếu subcommand group tts trong /music');
  assert.deepEqual(
    ttsGroup.options.map((o) => o.name).sort(),
    ['clear', 'config', 'debug', 'help', 'join', 'leave', 'my', 'settings', 'setup', 'speak', 'voices']
  );
});

test('tts.cleanTtsText cleans emojis, repeated characters, URLs, and maxLength accurately', () => {
  const settings = { skipEmoji: true, repeatedChars: 3, maxLength: 100 };
  assert.equal(tts.cleanTtsText('Xin chàooooooo 😎 <:gzw:12345> mọi người!', settings), 'Xin chàooo mọi người!');
  assert.equal(tts.cleanTtsText('Xem https://gzw.hqmt.io.vn nhé', settings), 'Xem link nhé');

  const chunks = tts.splitChunks('a '.repeat(120), 175);
  assert.ok(chunks.length >= 2);
  assert.ok(chunks.every((c) => c.length <= 175));
});

test('tts guild settings & user prefs persist in SQLite', () => {
  const saved = tts.saveGuildSettings('g-tts', {
    channelId: 'ch-123',
    autoJoin: true,
    xSaid: true,
    serverVoice: 'ja',
    speakingRate: 1.25,
    maxLength: 300,
    repeatedChars: 3,
    requiredPrefix: '.',
    translateEnabled: true,
    translateLang: 'en'
  });
  assert.equal(saved.channelId, 'ch-123');
  assert.equal(saved.xSaid, true);
  assert.equal(saved.serverVoice, 'ja');
  assert.equal(saved.speakingRate, 1.25);
  assert.equal(saved.requiredPrefix, '.');
  assert.equal(saved.translateEnabled, true);
  assert.equal(saved.translateLang, 'en');

  const u = tts.saveUserPrefs('g-tts', 'u-1', { voice: 'ko', nick: 'Minh GZW', speakingRate: 1.1 });
  assert.equal(u.voice, 'ko');
  assert.equal(u.nick, 'Minh GZW');
  assert.equal(u.speakingRate, 1.1);
});
