'use strict';

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

process.env.GZW_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-v222-')), 'bot.sqlite');
process.env.ERROR_WEBHOOK_URL = '';
process.env.BACKUP_WEBHOOK_URL = '';

const test = require('node:test');
const assert = require('node:assert/strict');

const music = require('../src/services/music');
const musicCmd = require('../src/commands/music/music');

test('music Rythm features: toggleLike, listLikedTracks & getPublicMusicSnapshot', () => {
  const track = {
    id: 'dQw4w9WgXcQ',
    title: 'Test Track GZW',
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    author: 'GZW Artist',
    durationSec: 212,
    durationText: '03:32'
  };

  const r1 = music.toggleLike('g1', 'u1', track);
  assert.equal(r1.ok, true);
  assert.equal(r1.liked, true);
  assert.equal(music.listLikedTracks('g1', 'u1').length, 1);

  const r2 = music.toggleLike('g1', 'u1', track);
  assert.equal(r2.ok, true);
  assert.equal(r2.liked, false);
  assert.equal(music.listLikedTracks('g1', 'u1').length, 0);

  const snap = music.getPublicMusicSnapshot();
  assert.equal(typeof snap.activeCount, 'number');
  assert.ok(Array.isArray(snap.sessions));
});

test('/music command: có đủ 7 lệnh Rythm mới và không vượt quá 25 options', () => {
  const json = musicCmd.data.toJSON();
  assert.ok(json.options.length <= 25, `Số options vượt quá 25: ${json.options.length}`);
  const names = json.options.map((o) => o.name);
  for (const required of ['playskip', 'playtop', 'voteskip', 'jump', 'like', 'leavecleanup', 'summon']) {
    assert.ok(names.includes(required), `Thiếu subcommand /music ${required}`);
  }
});

test('web dashboard v2.22.0: có đủ App-Shell mới và giữ nguyên 100% ID cũ', () => {
  const pubDir = path.join(__dirname, '..', 'src', 'monitor', 'public');
  const html = fs.readFileSync(path.join(pubDir, 'index.html'), 'utf8');
  const uiJs = fs.readFileSync(path.join(pubDir, 'dashboard-ui.js'), 'utf8');
  const css = fs.readFileSync(path.join(pubDir, 'styles.css'), 'utf8');

  for (const id of ['appSidebar', 'cmdkModal', 'musicLiveBody', 'botAvatar', 'statusText', 'clock', 'traceSvg', 'cmdSearch', 'changelogList', 'system', 'masterCard']) {
    assert.ok(html.includes(`id="${id}"`), `index.html thiếu id="${id}"`);
  }
  assert.ok(uiJs.includes('/api/music'));
  assert.ok(css.includes('.app-sidebar'));
  assert.ok(css.includes('.music-live-card'));
});
