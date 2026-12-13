'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.GZW_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-bday-')), 'bot.sqlite');
process.env.ERROR_WEBHOOK_URL = '';
process.env.BACKUP_WEBHOOK_URL = '';

const db = require('../src/database/db');
const gzw = require('../src/config/core');
const bd = require('../src/services/birthdays');
const cmd = require('../src/commands/community/birthday');

const OWNER = '1015763488938938388';
const FIXED = '153949770783457280';
const EPH = 64; // MessageFlags.Ephemeral

const user = (id, name = id) => ({ id, username: name, globalName: null, bot: false, displayAvatarURL: () => 'https://cdn.example/a.png' });

function fakeInteraction({ userId = 'u1', sub, opts = {}, targetUser = null, guildId = 'g1', channels = {}, channel = null } = {}) {
  let out;
  return {
    channel,
    guild: { id: guildId, channels: { cache: new Map(), fetch: async () => null }, members: { fetch: async () => null } },
    user: user(userId),
    client: { user: { username: 'GZW', displayAvatarURL: () => undefined }, channels: { cache: new Map(Object.entries(channels)), fetch: async () => null } },
    options: {
      getSubcommand: () => sub,
      getInteger: (n) => opts[n] ?? null,
      getString: (n) => opts[n] ?? null,
      getUser: () => targetUser,
      getMember: () => (targetUser ? { displayName: `Tên ${targetUser.id}` } : null)
    },
    reply: async (p) => { out = p; },
    get out() { return out; }
  };
}

const emb = (p) => p.embeds[0].toJSON();

test('Kênh chúc mừng cố định là 153949770783457280', () => {
  assert.equal(gzw.community.birthdayChannelId, FIXED);
});

test('isValidDayMonth & daysUntil (múi giờ UTC+7, 29/2 năm không nhuận -> 28/2)', () => {
  assert.equal(bd.isValidDayMonth(29, 2), true);
  assert.equal(bd.isValidDayMonth(30, 2), false);
  assert.equal(bd.isValidDayMonth(31, 4), false);
  assert.equal(bd.isValidDayMonth(1, 13), false);

  const at = Date.UTC(2026, 11, 12, 17, 0, 0); // 13/12/2026 00:00 giờ VN
  assert.equal(bd.daysUntil(13, 12, at), 0);
  assert.equal(bd.daysUntil(14, 12, at), 1);
  assert.equal(bd.daysUntil(12, 12, at), 364);
  const feb28 = Date.UTC(2027, 1, 27, 17, 0, 0); // 28/2/2027 00:00 giờ VN (không nhuận)
  assert.equal(bd.daysUntil(29, 2, feb28), 0);
});

test('buildBirthdayMessage: ping đúng người, embed GZW', () => {
  const m = bd.buildBirthdayMessage({ user: { username: 'GZW' } }, user('u7', 'An'), 'An');
  assert.equal(m.content, '🎂 <@u7>');
  assert.deepEqual(m.allowedMentions, { users: ['u7'] });
  const e = m.embeds[0].toJSON();
  assert.equal(e.title, '🎂 Chúc Mừng Sinh Nhật!');
  assert.ok(e.description.includes('<@u7>'));
});

function fakeClient({ fixedChannel, fetchImpl }) {
  const sent = [];
  const fallback = { name: 'sinh-nhat', isTextBased: () => true, send: async (p) => { sent.push({ via: 'fallback', p }); return { id: 'msg' }; } };
  const guild = {
    id: 'g1',
    channels: { cache: { find: (fn) => (fn(fallback) ? fallback : undefined) } },
    systemChannel: null,
    members: { fetch: fetchImpl }
  };
  const channels = new Map();
  if (fixedChannel) channels.set(FIXED, { id: FIXED, guildId: fixedChannel.guildId, isTextBased: () => true, send: async (p) => { sent.push({ via: 'fixed', p }); return { id: 'msg' }; } });
  return {
    sent,
    user: { username: 'GZW', displayAvatarURL: () => undefined },
    guilds: { cache: new Map([['g1', guild]]) },
    channels: { cache: channels, fetch: async () => null }
  };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function todayVN() {
  const n = bd.localNow();
  return { day: n.getUTCDate(), month: n.getUTCMonth() + 1, year: n.getUTCFullYear() };
}

test('Scheduler: chúc đúng ngày vào kênh cố định, chỉ 1 lần/năm', async () => {
  const { day, month, year } = todayVN();
  db.prepare('DELETE FROM birthdays').run();
  bd.setBirthday('g1', 'uA', day, month);
  const member = { user: user('uA'), displayName: 'Bạn A' };
  const client = fakeClient({ fixedChannel: { guildId: 'g1' }, fetchImpl: async () => member });

  const t1 = bd.startBirthdayScheduler(client); await wait(100); clearInterval(t1);
  assert.equal(client.sent.length, 1);
  assert.equal(client.sent[0].via, 'fixed');
  assert.equal(client.sent[0].p.content, '🎂 <@uA>');
  assert.equal(bd.getBirthday('g1', 'uA').lastAnnouncedYear, year);

  const t2 = bd.startBirthdayScheduler(client); await wait(100); clearInterval(t2);
  assert.equal(client.sent.length, 1, 'không chúc lần 2 trong cùng năm');
});

test('Scheduler: kênh cố định thuộc server khác -> dùng kênh sinh-nhat của server đó', async () => {
  const { day, month } = todayVN();
  db.prepare('DELETE FROM birthdays').run();
  bd.setBirthday('g1', 'uB', day, month);
  const client = fakeClient({ fixedChannel: { guildId: 'OTHER' }, fetchImpl: async () => ({ user: user('uB'), displayName: 'B' }) });
  const t = bd.startBirthdayScheduler(client); await wait(100); clearInterval(t);
  assert.equal(client.sent.length, 1);
  assert.equal(client.sent[0].via, 'fallback');
});

test('Scheduler: lỗi mạng khi fetch member KHÔNG xoá sinh nhật; Unknown Member (10007) thì xoá', async () => {
  const { day, month } = todayVN();
  db.prepare('DELETE FROM birthdays').run();
  bd.setBirthday('g1', 'uC', day, month);
  const netErr = fakeClient({ fixedChannel: { guildId: 'g1' }, fetchImpl: async () => { throw Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' }); } });
  let t = bd.startBirthdayScheduler(netErr); await wait(100); clearInterval(t);
  assert.ok(bd.getBirthday('g1', 'uC'), 'vẫn còn dữ liệu');
  assert.equal(netErr.sent.length, 0);

  const gone = fakeClient({ fixedChannel: { guildId: 'g1' }, fetchImpl: async () => { throw Object.assign(new Error('Unknown Member'), { code: 10007 }); } });
  t = bd.startBirthdayScheduler(gone); await wait(100); clearInterval(t);
  assert.equal(bd.getBirthday('g1', 'uC'), null);
});

test('Scheduler: gửi thất bại thì chưa đánh dấu đã chúc (lần quét sau thử lại)', async () => {
  const { day, month } = todayVN();
  db.prepare('DELETE FROM birthdays').run();
  bd.setBirthday('g1', 'uD', day, month);
  const client = fakeClient({ fixedChannel: { guildId: 'g1' }, fetchImpl: async () => ({ user: user('uD'), displayName: 'D' }) });
  client.channels.cache.get(FIXED).send = async () => { throw new Error('Missing Permissions'); };
  const t = bd.startBirthdayScheduler(client); await wait(100); clearInterval(t);
  assert.equal(bd.getBirthday('g1', 'uD').lastAnnouncedYear, 0);
});

test('/birthday set/view/remove/upcoming dùng embed và phản hồi ẩn', async () => {
  db.prepare('DELETE FROM birthdays').run();
  let i = fakeInteraction({ userId: 'u1', sub: 'set', opts: { ngay: 30, thang: 2 } });
  await cmd.execute(i);
  assert.equal(emb(i.out).title, '❌ Ngày không hợp lệ');

  i = fakeInteraction({ userId: 'u1', sub: 'set', opts: { ngay: 15, thang: 8 } });
  await cmd.execute(i);
  assert.equal(emb(i.out).title, '🎂 Đã lưu sinh nhật của bạn');
  assert.equal(i.out.flags, EPH);
  assert.equal(bd.getBirthday('g1', 'u1').day, 15);

  i = fakeInteraction({ userId: 'u1', sub: 'view', targetUser: null });
  await cmd.execute(i);
  assert.equal(emb(i.out).fields[0].value, '**15/08**');

  i = fakeInteraction({ userId: 'u1', sub: 'upcoming' });
  await cmd.execute(i);
  assert.ok(emb(i.out).description.includes('<@u1>'));

  i = fakeInteraction({ userId: 'u1', sub: 'remove' });
  await cmd.execute(i);
  assert.equal(emb(i.out).title, '✅ Đã xoá ngày sinh');
});

test('/birthday hqmt: người khác bị từ chối, không đổi dữ liệu', async () => {
  db.prepare('DELETE FROM birthdays').run();
  const i = fakeInteraction({ userId: 'intruder', sub: 'hqmt', opts: { 'hanh-dong': 'cai-dat', ngay: 1, thang: 1 }, targetUser: user('victim') });
  await cmd.execute(i);
  assert.equal(emb(i.out).title, '⛔ Không có quyền');
  assert.equal(i.out.flags, EPH);
  assert.equal(bd.getBirthday('g1', 'victim'), null);
});

test('/birthday hqmt (chủ bot): cài đặt giúp, xem thử, chúc mừng chay, xoá — luôn ẩn', async () => {
  db.prepare('DELETE FROM birthdays').run();
  const target = user('uT', 'Tí');

  let i = fakeInteraction({ userId: OWNER, sub: 'hqmt', opts: { 'hanh-dong': 'cai-dat' }, targetUser: target });
  await cmd.execute(i);
  assert.equal(emb(i.out).title, '❌ Thiếu ngày hoặc tháng');

  i = fakeInteraction({ userId: OWNER, sub: 'hqmt', opts: { 'hanh-dong': 'cai-dat', ngay: 9, thang: 10 }, targetUser: target });
  await cmd.execute(i);
  assert.equal(emb(i.out).title, '🛠️ Đã cài đặt sinh nhật giúp');
  assert.equal(i.out.flags, EPH);
  assert.equal(bd.getBirthday('g1', 'uT').month, 10);

  const fixedSent = [];
  const fixedChannel = { id: FIXED, guildId: 'g1', isTextBased: () => true, send: async (p) => { fixedSent.push(p); return { id: 'msg_fixed' }; } };
  const hereSent = [];
  const hereChannel = { id: 'ch_current_999', guildId: 'g1', isTextBased: () => true, send: async (p) => { hereSent.push(p); return { id: 'msg_here' }; } };

  i = fakeInteraction({ userId: OWNER, sub: 'hqmt', opts: { 'hanh-dong': 'xem-thu' }, targetUser: target, channel: hereChannel, channels: { [FIXED]: fixedChannel } });
  await cmd.execute(i);
  assert.equal(hereSent.length, 0, 'xem thử không gửi vào kênh');
  assert.equal(fixedSent.length, 0, 'xem thử không gửi vào kênh cố định');
  assert.equal(i.out.flags, EPH);
  assert.deepEqual(i.out.allowedMentions, { parse: [] });
  assert.equal(emb(i.out).title, '🎂 Chúc Mừng Sinh Nhật!');

  i = fakeInteraction({ userId: OWNER, sub: 'hqmt', opts: { 'hanh-dong': 'chuc-mung' }, targetUser: target, channel: hereChannel, channels: { [FIXED]: fixedChannel } });
  await cmd.execute(i);
  assert.equal(hereSent.length, 1, 'chúc mừng chay gửi ngay tại kênh gõ lệnh');
  assert.equal(fixedSent.length, 0, 'không gửi vào kênh sinh nhật cố định nữa');
  assert.equal(hereSent[0].content, '🎂 <@uT>');
  assert.equal(bd.getBirthday('g1', 'uT').lastAnnouncedYear, 0, 'chúc chay không đánh dấu đã chúc năm nay');
  assert.equal(i.out.flags, EPH);

  i = fakeInteraction({ userId: OWNER, sub: 'hqmt', opts: { 'hanh-dong': 'xoa' }, targetUser: target });
  await cmd.execute(i);
  assert.equal(bd.getBirthday('g1', 'uT'), null);
});

test('/birthday hqmt: từ chối khi đích là bot', async () => {
  const i = fakeInteraction({ userId: OWNER, sub: 'hqmt', opts: { 'hanh-dong': 'chuc-mung' }, targetUser: { ...user('botx'), bot: true } });
  await cmd.execute(i);
  assert.equal(emb(i.out).title, '❌ Không áp dụng cho bot');
});

test('Định nghĩa lệnh: có view và hqmt, hqmt có đủ option', () => {
  const j = cmd.data.toJSON();
  assert.deepEqual(j.options.map((o) => o.name), ['set', 'view', 'remove', 'upcoming', 'hqmt']);
  const h = j.options.find((o) => o.name === 'hqmt');
  assert.deepEqual(h.options.map((o) => o.name), ['hanh-dong', 'user', 'ngay', 'thang']);
  assert.deepEqual(h.options[0].choices.map((c) => c.value), ['xem-thu', 'chuc-mung', 'cai-dat', 'xoa']);
});
