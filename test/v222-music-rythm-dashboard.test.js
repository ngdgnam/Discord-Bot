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

  // Thực thi thật app.js trong môi trường trình duyệt giả lập (localStorage trống) để đảm bảo không bao giờ crash TDZ / ReferenceError
  const vm = require('node:vm');
  const appJs = fs.readFileSync(path.join(pubDir, 'app.js'), 'utf8');
  const elements = new Map();
  const getEl = (id) => {
    if (!elements.has(id)) {
      elements.set(id, {
        id,
        textContent: '',
        innerHTML: '',
        hidden: id === 'loginWrap' || id === 'masterCard' || id === 'logoutBtn',
        dataset: {},
        style: {},
        classList: { add() {}, remove() {}, toggle() { return false; }, contains() { return false; } },
        addEventListener() {},
        setAttribute() {},
        replaceChildren(...kids) { this.children = kids; },
        append() {},
        appendChild() {},
        querySelectorAll() { return []; },
        focus() {},
        remove() {}
      });
    }
    return elements.get(id);
  };

  let fetchedStatus = false;
  const fakeWindow = {
    location: { href: 'https://gzw.hqmt.io.vn/' },
    history: { replaceState() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    addEventListener() {},
    dispatchEvent() {},
    scrollTo() {},
    CustomEvent: class { constructor(t) { this.type = t; } },
    AbortController,
    Intl,
    URL,
    fetch: async (url) => {
      if (url === '/api/status') {
        fetchedStatus = true;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            status: 'online',
            version: 'v2.28.1',
            bot: { username: 'GZW', tag: 'GZW#6323', avatar: 'https://cdn.example/a.png', inviteUrl: 'https://discord.gg/gzwkosmos' },
            community: { inviteUrl: 'https://discord.gg/gzwkosmos', channels: 45 },
            ping: 68,
            guilds: 2,
            members: 1250,
            commands: 99,
            commandCatalog: [{ name: 'music', description: 'Music', group: 'Âm nhạc', subcommands: ['play'] }],
            changelog: [{ version: 'v2.28.1', type: 'fix', title: 'Fix Dashboard', date: '16/12/2026', author: 'HQMT • GZW Team' }],
            uptime: { processSec: 3600, connectedSec: 3600, totalOnlineSec: 86400, firstOnlineAt: Date.now(), bootCount: 5 },
            pingHistory: [{ ping: 65 }, { ping: 70 }],
            memory: { rssMB: 180, heapUsedMB: 90 },
            database: { ok: true },
            generatedAt: Date.now()
          })
        };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    },
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {}
  };
  fakeWindow.document = {
    title: 'GZW Dashboard',
    hidden: false,
    body: { dataset: {} },
    documentElement: { scrollTop: 0 },
    getElementById: getEl,
    querySelectorAll: () => [],
    createElement: (tag) => getEl(`created_${tag}_${Math.random()}`),
    createElementNS: (_ns, tag) => getEl(`ns_${tag}_${Math.random()}`),
    createTextNode: (t) => t,
    addEventListener() {}
  };
  fakeWindow.window = fakeWindow;

  vm.runInNewContext(appJs, fakeWindow);
  // Chờ promise load() hoàn tất
  return new Promise((resolve, reject) => {
    setImmediate(() => {
      try {
        assert.equal(fetchedStatus, true, 'app.js phải gọi fetch(/api/status) thành công');
        assert.equal(getEl('statusText').textContent, 'Đang hoạt động bình thường');
        assert.equal(getEl('versionBadge').textContent, 'v2.28.1');
        assert.equal(getEl('heroCommands').textContent, '99');
        assert.equal(getEl('heroPing').textContent, '68 ms');
        resolve();
      } catch (e) {
        reject(e);
      }
    });
  });
});
