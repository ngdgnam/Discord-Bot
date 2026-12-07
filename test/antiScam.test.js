'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const antiScam = require('../src/services/antiScam');

function makeAttachments(names) {
  return new Map(names.map((name, i) => [String(i), { name, contentType: 'image/png' }]));
}

test('antiScam không bắt nhầm người dùng gửi ảnh thường hoặc nhắc tên MrBeast bình thường', () => {
  const normalImages = {
    guild: { id: 'g1' },
    channel: { id: 'ch-1' },
    author: { id: 'user-normal-1' },
    id: 'm1',
    content: 'ảnh đi chơi hôm nay nè mọi người',
    embeds: [],
    attachments: makeAttachments(['img1.png', 'img2.png', 'img3.png', 'img4.png'])
  };
  assert.equal(antiScam.detectMrBeastScam(normalImages, 1000).matched, false);

  const normalMention = {
    guild: { id: 'g1' },
    channel: { id: 'ch-1' },
    author: { id: 'user-normal-2' },
    id: 'm2',
    content: 'tối nay xem video mới của MrBeast không ae',
    embeds: [],
    attachments: makeAttachments([])
  };
  assert.equal(antiScam.detectMrBeastScam(normalMention, 2000).matched, false);
});

test('antiScam phát hiện chuẩn scam MrBeast Crypto Casino và spam ảnh xuyên nhiều kênh', () => {
  const scamText = {
    guild: { id: 'g1' },
    channel: { id: 'ch-1' },
    author: { id: 'scammer-1' },
    id: 'm3',
    content: 'MrBeast announced cryptocurrency casino! Activate promo code TAKE for $3400 bonus withdraw!',
    embeds: [],
    attachments: makeAttachments([])
  };
  assert.equal(antiScam.detectMrBeastScam(scamText, 3000).matched, true);

  const burst1 = {
    guild: { id: 'g1' },
    channel: { id: 'ch-a' },
    author: { id: 'scammer-2' },
    id: 'm4',
    content: '',
    embeds: [],
    attachments: makeAttachments(['1.png', '2.png', '3.png', '4.png'])
  };
  const burst2 = {
    guild: { id: 'g1' },
    channel: { id: 'ch-b' },
    author: { id: 'scammer-2' },
    id: 'm5',
    content: '',
    embeds: [],
    attachments: makeAttachments(['1.png', '2.png', '3.png', '4.png'])
  };
  assert.equal(antiScam.detectMrBeastScam(burst1, 10_000).matched, false);
  assert.equal(antiScam.detectMrBeastScam(burst2, 12_000).matched, true);
});

test('kênh chat bẫy 1579526463214846065 tự động ban và gửi thông báo ping 1015763488938938388 vào 1562827078099796028', async () => {
  let deleted = false;
  let bannedId = null;
  const alerts = [];

  const fakeAlertChannel = {
    isTextBased: () => true,
    send: async (p) => { alerts.push(p); return { id: 'alert-1' }; }
  };
  const fakeTrapChannel = {
    id: antiScam.TRAP_CHANNEL_ID,
    isTextBased: () => true,
    messages: { fetch: async () => null },
    send: async () => ({ id: 'panel-1' })
  };

  const fakeGuild = {
    id: 'guild-trap-test',
    name: 'GZW Test',
    ownerId: 'owner-1',
    client: { user: { username: 'GZW', displayAvatarURL: () => null } },
    channels: {
      cache: new Map([
        [antiScam.ALERT_CHANNEL_ID, fakeAlertChannel],
        [antiScam.TRAP_CHANNEL_ID, fakeTrapChannel]
      ]),
      fetch: async (id) => (id === antiScam.ALERT_CHANNEL_ID ? fakeAlertChannel : fakeTrapChannel)
    },
    bans: {
      create: async (uid) => { bannedId = uid; }
    }
  };

  const handled = await antiScam.handleMessage({
    id: 'msg-trap-1',
    guild: fakeGuild,
    channel: fakeTrapChannel,
    system: false,
    content: 'test trap',
    embeds: [],
    attachments: new Map(),
    author: {
      id: 'bad-user-999',
      bot: false,
      username: 'spammer',
      tag: 'spammer#0001',
      displayAvatarURL: () => null,
      send: async () => {}
    },
    member: {
      id: 'bad-user-999',
      bannable: true,
      user: { bot: false },
      permissions: { has: () => false },
      roles: { cache: { some: () => false } }
    },
    delete: async () => { deleted = true; }
  });

  assert.equal(handled, true);
  assert.equal(deleted, true);
  assert.equal(bannedId, 'bad-user-999');
  assert.equal(alerts.length, 1);
  assert.ok(alerts[0].content.includes(`<@${antiScam.ALERT_PING_USER_ID}>`));
});
