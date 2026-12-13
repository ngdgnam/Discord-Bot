'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.GZW_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-afk-')), 'bot.sqlite');
process.env.ERROR_WEBHOOK_URL = '';
process.env.BACKUP_WEBHOOK_URL = '';

const afk = require('../src/services/afk');
const emb = (p, i = 0) => p.embeds[i].toJSON();
const fieldOf = (e, name) => (e.fields || []).find((f) => f.name.includes(name))?.value;
const cmd = require('../src/commands/core/afk');

let seq = 0;
function fakeMessage({ guildId = 'g1', authorId = 'author', authorName = 'Tác Giả', channelId = 'c1', mentions = [] } = {}) {
  const replies = [];
  return {
    replies,
    id: `m${++seq}`,
    guild: { id: guildId },
    author: { id: authorId, bot: false, username: authorName, globalName: null },
    member: { displayName: authorName },
    channel: { id: channelId },
    client: {},
    mentions: {
      users: new Map(mentions.map((u) => [u.id, { bot: false, globalName: null, username: u.id, ...u }])),
      members: new Map(mentions.map((u) => [u.id, { displayName: u.name || u.id }]))
    },
    reply: async (p) => { replies.push(p); }
  };
}

test('/afk là lệnh đơn với 3 tuỳ chọn: ly-do, toan-cuc, im-lang (không có subcommand)', () => {
  const j = cmd.data.toJSON();
  assert.deepEqual(j.options.map((o) => o.name), ['ly-do', 'toan-cuc', 'im-lang']);
  assert.deepEqual(j.options.map((o) => o.type), [3, 5, 5]);
  assert.ok(j.options.every((o) => !o.required));
});

test('execute: silent -> ephemeral; không silent -> công khai; global lưu đúng kiểu', async () => {
  const mk = (opts) => {
    let out;
    return {
      guildId: 'gx', client: {}, user: { id: 'ux', username: 'ux', globalName: null }, member: { displayName: 'Ux' },
      options: { getString: () => opts.reason ?? null, getBoolean: (n) => opts[n] ?? null },
      reply: async (p) => { out = p; },
      get out() { return out; }
    };
  };
  const a = mk({ reason: 'ngủ', 'im-lang': true });
  await cmd.execute(a);
  assert.ok(a.out.flags, 'silent phải ephemeral');
  assert.equal(afk.getAfk('gx', 'ux').global, false);
  assert.equal(afk.getAfk('gx', 'ux').message, 'ngủ');

  const b = mk({ 'toan-cuc': true });
  await cmd.execute(b);
  assert.equal(b.out.flags, undefined, 'không silent -> công khai');
  assert.equal(afk.getAfk('other-guild', 'ux').global, true, 'AFK toàn cục có hiệu lực ở server khác');
  assert.match(fieldOf(emb(b.out), 'Phạm vi'), /Toàn bộ server/);
  assert.equal(emb(a.out).title, '🪧 Đã bật chế độ AFK');
  assert.equal(fieldOf(emb(a.out), 'Lý do'), 'ngủ');
  afk.clearAfk('gx', 'ux');
});

test('formatAway: định dạng tiếng Việt', () => {
  assert.equal(afk.formatAway(58 * 60_000 + 41_000), '58 phút và 41 giây');
  assert.equal(afk.formatAway(5_000), '5 giây');
  assert.equal(afk.formatAway(0), '1 giây');
  assert.equal(afk.formatAway(86400_000 * 2 + 3600_000 * 3 + 5_000), '2 ngày, 3 giờ và 5 giây');
  assert.equal(afk.formatAway(3600_000), '1 giờ');
});

test('Ping người đang AFK -> reply "Hiện tại X đang AFK (thời gian): lý do", không ping ai', async () => {
  afk.setAfk('g1', 'victim', 'ngủ', false);
  const msg = fakeMessage({ channelId: 'c-a', mentions: [{ id: 'victim', name: 'hqmt_' }] });
  await afk.handleMessage(msg);
  assert.equal(msg.replies.length, 1);
  const e = emb(msg.replies[0]);
  assert.equal(e.title, '💤 hqmt\\_ đang AFK');
  assert.match(e.description, /ngủ/);
  assert.match(fieldOf(e, 'Từ lúc'), /^<t:\d+:R>$/);
  assert.deepEqual(msg.replies[0].allowedMentions, { parse: [], repliedUser: false });
});

test('Ping khi không có lý do -> không có phần ": lý do"', async () => {
  afk.setAfk('g1', 'noreason', null, false);
  const msg = fakeMessage({ channelId: 'c-b', mentions: [{ id: 'noreason' }] });
  await afk.handleMessage(msg);
  assert.match(emb(msg.replies[0]).description, /Không nêu lý do/);
});

test('Quay lại: reply chào mừng + số ping + embed "Các ping đã nhận" có link tin nhắn; AFK bị gỡ', async () => {
  afk.setAfk('g1', 'back', 'bận', false);
  const p1 = fakeMessage({ authorId: 'u9', authorName: 'nguyendangnam_17', channelId: 'c-staff', mentions: [{ id: 'back' }] });
  await afk.handleMessage(p1);
  const p2 = fakeMessage({ authorId: 'u8', authorName: 'bạn B', channelId: 'c-chat', mentions: [{ id: 'back' }] });
  await afk.handleMessage(p2);

  const ret = fakeMessage({ authorId: 'back', authorName: 'hqmt', channelId: 'c-ret' });
  await afk.handleMessage(ret);
  assert.equal(ret.replies.length, 1);
  const r = ret.replies[0];
  assert.equal(emb(r).title, '👋 Chào mừng trở lại, hqmt!');
  assert.match(emb(r).description, /Bạn đã AFK trong \*\*.+\*\* và nhận được \*\*2 ping\*\*\./);
  assert.equal(r.embeds.length, 2);
  const pe = emb(r, 1);
  assert.equal(pe.title, '📨 Các ping đã nhận');
  assert.ok(pe.description.includes('nguyendangnam\\_17'));
  assert.ok(pe.description.includes('<#c-staff>'));
  assert.ok(pe.description.includes(`https://discord.com/channels/g1/c-staff/${p1.id}`));
  assert.ok(pe.description.includes('<#c-chat>'));
  assert.equal(afk.getAfk('g1', 'back'), null);
  assert.equal(afk._getPings('back').length, 0, 'ping đã được dọn');

  // Nhắn lại lần nữa không còn chào mừng
  const again = fakeMessage({ authorId: 'back', channelId: 'c-ret2' });
  await afk.handleMessage(again);
  assert.equal(again.replies.length, 0);
});

test('Quay lại khi 0 ping: chỉ có lời chào, không có embed', async () => {
  afk.setAfk('g1', 'quiet', null, false);
  const m = fakeMessage({ authorId: 'quiet', channelId: 'c-q' });
  await afk.handleMessage(m);
  assert.match(emb(m.replies[0]).description, /nhận được \*\*0 ping\*\*/);
  assert.equal(m.replies[0].embeds.length, 1, 'không có embed ping khi 0 ping');
});

test('AFK toàn cục: ping/quay lại hoạt động ở mọi server', async () => {
  afk.setAfk('g1', 'globe', 'đi xa', true);
  const ping = fakeMessage({ guildId: 'g-xyz', channelId: 'c-g', mentions: [{ id: 'globe' }] });
  await afk.handleMessage(ping);
  assert.equal(ping.replies.length, 1);
  const back = fakeMessage({ guildId: 'g-abc', authorId: 'globe', channelId: 'c-g2' });
  await afk.handleMessage(back);
  assert.match(emb(back.replies[0]).description, /nhận được \*\*1 ping\*\*/);
  assert.equal(afk.getAfk('g1', 'globe'), null);
  assert.equal(afk.getAfk('g-xyz', 'globe'), null);
});

test('Chống spam reply (10s/kênh) nhưng vẫn ghi lại mọi ping', async () => {
  afk.setAfk('g1', 'spamme', 'x', false);
  const a = fakeMessage({ authorId: 's1', channelId: 'c-spam', mentions: [{ id: 'spamme' }] });
  const b = fakeMessage({ authorId: 's2', channelId: 'c-spam', mentions: [{ id: 'spamme' }] });
  await afk.handleMessage(a);
  await afk.handleMessage(b);
  assert.equal(a.replies.length, 1);
  assert.equal(b.replies.length, 0);
  assert.equal(afk._getPings('spamme').length, 2);
});

test('Bỏ qua: tự ping, ping bot, người không AFK, server khác (AFK theo server)', async () => {
  afk.setAfk('g1', 'self', 'a', false);
  afk.setAfk('g1', 'botu', 'a', false);
  afk.setAfk('g1', 'local', 'a', false);

  const selfPing = fakeMessage({ authorId: 'self', channelId: 'c-s1', mentions: [{ id: 'self' }] });
  await afk.handleMessage(selfPing);
  assert.equal(selfPing.replies.length, 1, 'chỉ có lời chào quay lại');
  assert.match(emb(selfPing.replies[0]).title, /Chào mừng/);

  const botPing = fakeMessage({ channelId: 'c-s2', mentions: [{ id: 'botu', bot: true }] });
  await afk.handleMessage(botPing);
  assert.equal(botPing.replies.length, 0);

  const normal = fakeMessage({ channelId: 'c-s3', mentions: [{ id: 'nobody' }] });
  await afk.handleMessage(normal);
  assert.equal(normal.replies.length, 0);

  const otherGuild = fakeMessage({ guildId: 'g2', channelId: 'c-s4', mentions: [{ id: 'local' }] });
  await afk.handleMessage(otherGuild);
  assert.equal(otherGuild.replies.length, 0, 'AFK theo server không hiệu lực ở server khác');
});

test('Lý do/tên không thể dùng để ping @everyone hay mention người khác', () => {
  const s = afk.esc('@everyone <@123> @here');
  assert.ok(!/@everyone/.test(s) && !/<@123>/.test(s) && !/@here/.test(s));
});
