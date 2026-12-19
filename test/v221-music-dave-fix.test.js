'use strict';

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

process.env.GZW_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-v221-')), 'bot.sqlite');
process.env.ERROR_WEBHOOK_URL = '';
process.env.BACKUP_WEBHOOK_URL = '';

const test = require('node:test');
const assert = require('node:assert/strict');

const pkg = require('../package.json');
const music = require('../src/services/music');
const musicCmd = require('../src/commands/music/music');

test('package.json: có @snazzah/davey cho Discord Voice DAVE E2EE 2026', () => {
  assert.ok(pkg.dependencies['@snazzah/davey'], 'phải có @snazzah/davey trong dependencies');
});

test('music service: parseTimeToSeconds, buildProgressBar, AUDIO_FILTERS & getDiagnostics', () => {
  assert.equal(music.parseTimeToSeconds('90'), 90);
  assert.equal(music.parseTimeToSeconds('1:30'), 90);
  assert.equal(music.parseTimeToSeconds('01:02:03'), 3723);
  assert.equal(music.parseTimeToSeconds('abc'), null);

  const bar = music.buildProgressBar(60, 120, 10);
  assert.ok(bar.includes('🔘'));
  assert.ok(bar.includes('1:00'));
  assert.ok(bar.includes('2:00'));

  assert.ok(music.AUDIO_FILTERS.bassboost.af);
  assert.ok(music.AUDIO_FILTERS.nightcore.af);
  assert.ok(music.AUDIO_FILTERS['8d'].af);

  const diag = music.getDiagnostics('g-test');
  assert.equal(typeof diag.daveyInstalled, 'boolean');
  assert.equal(typeof diag.ffmpegAvailable, 'boolean');
  assert.equal(diag.connectionStatus, 'none');

  // Kiểm tra fix PYI TMPDIR + multi-client + SoundCloud fallback
  assert.ok(music.YTDLP_PLAYER_CLIENTS.includes('tv'));
  assert.ok(music.YTDLP_PLAYER_CLIENTS.includes('mweb'));
  const ytEnv = music.buildYtDlpEnv();
  assert.ok(ytEnv.TMPDIR && ytEnv.TMPDIR.includes('ytdlp'));
  assert.equal(ytEnv.TMPDIR, ytEnv.TEMP);
  assert.equal(ytEnv.TMPDIR, ytEnv.TMP);
  assert.equal(
    music.buildSoundCloudQuery({ title: 'Sóng Gió (Official MV) [4K]', author: 'Jack' }),
    'scsearch1:Sóng Gió Jack'
  );
  assert.equal(
    music.buildSoundCloudQuery({ title: 'Em Của Ngày Hôm Qua', author: 'YouTube' }),
    'scsearch1:Em Của Ngày Hôm Qua'
  );
  assert.equal(typeof music.runMusicSelfCheck, 'function');
  const args = music.buildYtDlpBaseArgs('tv');
  if (diag.ffmpegPath && diag.ffmpegPath !== 'ffmpeg') {
    assert.ok(args.includes('--ffmpeg-location'));
    assert.ok(ytEnv.PATH && ytEnv.PATH.includes(path.dirname(diag.ffmpegPath)));
  }
});

test('music command: có đủ /music seek, filter, doctor và <= 25 options', () => {
  const json = musicCmd.data.toJSON();
  assert.ok(json.options.length <= 25);
  const names = json.options.map((o) => o.name);
  assert.ok(names.includes('seek'));
  assert.ok(names.includes('filter'));
  assert.ok(names.includes('doctor'));
});

test('voiceInteractions: mọi TextInput setLabel đều <= 45 ký tự', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'events', 'voiceInteractions.js'), 'utf8');
  const matches = [...src.matchAll(/\.setLabel\(['"]([^'"]+)['"]\)/g)];
  assert.ok(matches.length > 0);
  for (const m of matches) {
    assert.ok(m[1].length <= 45, `Label quá 45 ký tự (${m[1].length}): ${m[1]}`);
  }
});
