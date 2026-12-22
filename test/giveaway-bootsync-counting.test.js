'use strict';

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.GZW_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-v217-')), 'bot.sqlite');
process.env.ERROR_WEBHOOK_URL = '';
process.env.BACKUP_WEBHOOK_URL = '';

const counting = require('../src/services/counting');
const giveaways = require('../src/services/giveaways');
const bootSync = require('../src/services/bootSync');
const giveawayCmd = require('../src/commands/community/giveaway');

test('counting.syncGuildFromChannel reconciles DB lag after restart (prevents false double-count break)', async () => {
  const G = 'g-sync-1';
  // Giả lập DB bị cũ (đang ở số 7 do user HG đếm)
  counting.saveSettings(G, {
    channelId: 'ch-count',
    currentCount: 7,
    highScore: 7,
    lastUserId: 'user-hg',
    lastMessageId: 'msg-7'
  });

  // Nhưng trên kênh Discord thực tế Vua Hades đã đếm số 8 và bot đã tick ✅
  const fakeMessages = new Map([
    ['msg-8', {
      id: 'msg-8',
      content: '8',
      createdTimestamp: 2000,
      author: { id: 'user-hades', bot: false },
      system: false,
      reactions: { cache: new Map([['✅', { emoji: { name: '✅' }, me: true }]]) }
    }],
    ['msg-7', {
      id: 'msg-7',
      content: '7',
      createdTimestamp: 1000,
      author: { id: 'user-hg', bot: false },
      system: false,
      reactions: { cache: new Map([['✅', { emoji: { name: '✅' }, me: true }]]) }
    }]
  ]);

  const fakeGuild = {
    id: G,
    client: { user: { id: 'bot-1' } },
    channels: {
      cache: new Map([['ch-count', {
        id: 'ch-count',
        isTextBased: () => true,
        messages: { fetch: async () => fakeMessages }
      }]])
    }
  };

  const res = await counting.syncGuildFromChannel(fakeGuild);
  assert.equal(res.synced, true);
  assert.equal(res.count, 8);
  assert.equal(res.lastUserId, 'user-hades');

  const updated = counting.getSettings(G);
  assert.equal(updated.currentCount, 8);
  assert.equal(updated.lastUserId, 'user-hades');
  assert.equal(updated.highScore, 8);
});

test('giveaway GZW UI renders active & ended cards and supports id + message-id', () => {
  const json = giveawayCmd.data.toJSON();
  assert.equal(json.name, 'giveaway');
  const endSub = json.options.find((o) => o.name === 'end');
  assert.ok(endSub.options.some((o) => o.name === 'message-id'));

  const g = {
    id: 1,
    guildId: 'g-1',
    channelId: 'ch-1',
    prize: 'Daily giveaway 300k owo',
    winners: 1,
    hostId: '111',
    endsAt: Date.now() + 60_000,
    winnerIds: JSON.stringify(['222'])
  };
  const fakeClient = { user: { username: 'GZW Bot', displayAvatarURL: () => null }, users: { cache: new Map() } };
  const activePayload = giveaways.buildMessage(g, false, { client: fakeClient, guild: { name: 'GZW Kosmos' } });
  assert.ok(activePayload.content.includes('GIVEAWAY ĐÃ BẮT ĐẦU'));
  assert.equal(activePayload.embeds.length, 1);
  assert.ok(activePayload.embeds[0].data.description.includes('Còn lại:'));
  assert.ok(activePayload.embeds[0].data.description.includes('■'));
  assert.equal(activePayload.components[0].components[0].data.label, 'Tham gia ngay');
  assert.equal(activePayload.components[0].components[1].data.label, 'Người tham gia');

  const endedPayload = giveaways.buildMessage(g, true, { client: fakeClient, guild: { name: 'GZW Kosmos' } });
  assert.ok(endedPayload.content.includes('GIVEAWAY ĐÃ KẾT THÚC'));
  assert.ok(endedPayload.embeds[0].data.description.includes('<@222>'));
  assert.equal(activePayload.components[0].components.length, 2, 'có nút Tham gia ngay + nút Người tham gia');

  // Kiểm tra tự phục hồi Giveaway đang chạy (ví dụ Giveaway #3: 300k OwO) từ tin nhắn cũ trên Discord
  const futureSec = Math.floor((Date.now() + 86400_000) / 1000);
  const recovered = giveaways.recoverGiveawayFromMessage({
    id: 'msg_gw_3',
    guildId: 'g-1',
    channelId: 'ch-gw',
    content: '🎉 **__Giveaway đang diễn ra__** 🎉',
    embeds: [{
      title: '🎁 300k OwO',
      description: `🔮 **Thời gian :** <t:${futureSec}:R> (<t:${futureSec}:f>)\n🔮 **Tổ chức bởi :** <@1015763488938938388>\n🔮 **Số người thắng :** \`1\` người`,
      footer: { text: '1 người thắng | 2 người tham gia • ID #3' }
    }],
    components: [{ components: [{ customId: 'gw_join_9993', disabled: false }] }]
  }, 9993, 'g-1');
  assert.ok(recovered);
  assert.equal(recovered.id, 9993);
  assert.equal(recovered.prize, '300k OwO');
  assert.equal(recovered.hostId, '1015763488938938388');
  assert.equal(recovered.winners, 1);
  assert.equal(recovered.status, 'RUNNING');

  // Kiểm tra tự phục hồi từ giao diện mới (host + số người thắng nằm trong embed.fields)
  const gSnowflake = { ...g, id: 9994, hostId: '1015763488938938388', endsAt: Date.now() + 86400_000 };
  const newPayload = giveaways.buildMessage(gSnowflake, false, { client: fakeClient, guild: { name: 'GZW Kosmos' } });
  const recoveredNew = giveaways.recoverGiveawayFromMessage({
    id: 'msg_gw_4',
    guildId: 'g-1',
    channelId: 'ch-gw',
    content: newPayload.content,
    embeds: [newPayload.embeds[0].data],
    components: newPayload.components
  }, 9994, 'g-1');
  assert.ok(recoveredNew);
  assert.equal(recoveredNew.id, 9994);
  assert.equal(recoveredNew.prize, gSnowflake.prize);
  assert.equal(recoveredNew.hostId, gSnowflake.hostId);
  assert.equal(recoveredNew.winners, gSnowflake.winners);

  // Kiểm tra thiết kế tin thông báo trúng thưởng & DM cho winner
  const winPayload = giveaways.buildWinnerAnnouncementPayload(
    fakeClient,
    { name: 'GZW Kosmos' },
    gSnowflake,
    ['222222222222222222'],
    { messageUrl: 'https://discord.com/channels/1/2/3', totalEntries: 10, isReroll: false }
  );
  assert.ok(winPayload.content.includes('CHÚC MỪNG NGƯỜI CHIẾN THẮNG'));
  assert.equal(winPayload.embeds.length, 1);
  assert.equal(winPayload.embeds[0].data.fields.length, 5);
  assert.equal(winPayload.components.length, 1);

  const dmPayload = giveaways.buildWinnerDmPayload(
    fakeClient,
    { name: 'GZW Kosmos' },
    gSnowflake,
    { messageUrl: 'https://discord.com/channels/1/2/3', totalEntries: 10, isReroll: false }
  );
  assert.equal(dmPayload.embeds.length, 1);
  assert.ok(dmPayload.embeds[0].data.title.includes('Trúng Giveaway'));
  assert.equal(dmPayload.components.length, 1);
});

test('bootSync exports syncAllActiveSystems', () => {
  assert.equal(typeof bootSync.syncAllActiveSystems, 'function');
});
