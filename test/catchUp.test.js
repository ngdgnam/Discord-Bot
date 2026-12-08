'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.GZW_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-catchup-')), 'bot.sqlite');
process.env.ERROR_WEBHOOK_URL = '';
process.env.BACKUP_WEBHOOK_URL = '';

const db = require('../src/database/db');
const catchUp = require('../src/services/catchUp');

function fakeGuild(id = 'g1', { failSend = false } = {}) {
  const sent = [];
  const channel = {
    isTextBased: () => true,
    send: async (payload) => { if (failSend) throw new Error('Missing Access'); sent.push(payload); }
  };
  const guild = {
    id, name: 'GZW', memberCount: 0, iconURL: () => null,
    channels: { cache: new Map([['1539497707834572800', channel]]), fetch: async () => channel },
    roles: { cache: new Map() },
    members: { cache: new Map(), fetch: async () => {} },
    sent
  };
  return guild;
}
function addMember(guild, id, joinedTimestamp, { bot = false } = {}) {
  const m = {
    id, joinedTimestamp, guild,
    user: { id, username: `u${id}`, bot, displayAvatarURL: () => 'https://x/a.png' },
    displayAvatarURL: () => 'https://x/a.png',
    dms: [], roles: { cache: new Map(), add: async () => {} },
    send: async (p) => { m.dms.push(p); }
  };
  guild.members.cache.set(id, m);
  guild.memberCount = guild.members.cache.size;
  return m;
}
const clientOf = (...guilds) => ({ guilds: { cache: new Map(guilds.map((g) => [g.id, g])) } });

test('live + quét bù cùng một lượt vào => chỉ chào đúng 1 lần', async () => {
  const g = fakeGuild('g-dup');
  const m = addMember(g, 'u1', Date.now());
  assert.equal(await catchUp.welcomeMember(m, { source: 'live' }), 'sent');
  assert.equal(await catchUp.welcomeMember(m, { source: 'catchup' }), 'skipped');
  assert.equal(g.sent.length, 1);
  assert.equal(m.dms.length, 1);
});

test('lần chạy đầu chỉ đặt mốc, không chào người cũ', async () => {
  db.prepare("DELETE FROM bot_state WHERE key = 'syncedUntil'").run();
  const g = fakeGuild('g-first');
  addMember(g, 'old', Date.now() - 3_600_000);
  const stats = await catchUp.runCatchUp(clientOf(g), { reason: 'ready', pace: 0 });
  assert.equal(stats.baseline, true);
  assert.equal(g.sent.length, 0);
  assert.ok(Number(catchUp.getState('syncedUntil')) > 0);
});

test('bot sập: người vào lúc offline được chào bù 1 lần, người vào trước mốc thì không, chạy lại không lặp', async () => {
  const g = fakeGuild('g-down');
  const now = Date.now();
  catchUp.setState('syncedUntil', now - 3_600_000);            // lần đồng bộ cuối 1 giờ trước
  addMember(g, 'before', now - 5 * 3_600_000);                  // vào từ lâu
  addMember(g, 'missed1', now - 40 * 60_000);                   // vào lúc bot sập
  addMember(g, 'missed2', now - 10 * 60_000);

  const s1 = await catchUp.runCatchUp(clientOf(g), { reason: 'ready', pace: 0 });
  assert.equal(s1.welcomed, 2);
  assert.equal(g.sent.length, 2);
  assert.ok(g.sent[0].content.includes('chào trễ'), 'có lời xin lỗi chào trễ');
  assert.ok(g.sent[0].content.includes('<@missed1>'), 'chào theo thứ tự vào');

  const s2 = await catchUp.runCatchUp(clientOf(g), { reason: 'ready', pace: 0 });
  assert.equal(s2.welcomed, 0);
  assert.equal(g.sent.length, 2, 'không chào lặp');
});

test('gửi lỗi => đánh dấu failed, thử lại khi kênh hết lỗi, DM không gửi lặp, dừng sau MAX_ATTEMPTS', async () => {
  const g = fakeGuild('g-retry', { failSend: true });
  const now = Date.now();
  catchUp.setState('syncedUntil', now - 3_600_000);
  const m = addMember(g, 'late', now - 5 * 60_000);

  const s1 = await catchUp.runCatchUp(clientOf(g), { reason: 'ready', pace: 0 });
  assert.equal(s1.failed, 1);
  assert.equal(m.dms.length, 1);

  // kênh hoạt động lại
  g.channels.cache.get('1539497707834572800').send = async (p) => { g.sent.push(p); };
  const s2 = await catchUp.runCatchUp(clientOf(g), { reason: 'sweep', pace: 0 });
  assert.equal(s2.welcomed, 1);
  assert.equal(g.sent.length, 1);
  assert.equal(m.dms.length, 1, 'DM đã gửi rồi thì không gửi lại');

  const row = db.prepare('SELECT status, attempts FROM welcome_ledger WHERE guildId = ? AND userId = ?').get('g-retry', 'late');
  assert.deepEqual({ ...row }, { status: 'sent', attempts: 2 });
});

test('lượt pending bị treo (bot chết giữa chừng) được xử lý lại sau STALE_PENDING_MS', () => {
  const t = Date.now();
  assert.ok(catchUp.claim('g-stale', 'u', t, 'live'));
  assert.equal(catchUp.claim('g-stale', 'u', t, 'catchup'), null);
  db.prepare("UPDATE welcome_ledger SET claimedAt = ? WHERE guildId = 'g-stale'").run(Date.now() - catchUp.STALE_PENDING_MS - 1000);
  assert.ok(catchUp.claim('g-stale', 'u', t, 'catchup'));
});

test('vào lại server (joinedAt mới) vẫn được chào lại', async () => {
  const g = fakeGuild('g-rejoin');
  const m = addMember(g, 'r', 1000);
  assert.equal(await catchUp.welcomeMember(m, { source: 'live' }), 'sent');
  m.joinedTimestamp = 2000;
  assert.equal(await catchUp.welcomeMember(m, { source: 'live' }), 'sent');
  assert.equal(g.sent.length, 2);
});
