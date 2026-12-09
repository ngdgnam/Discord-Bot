'use strict';

const fs = require('fs');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');
const upd = require('../src/services/updateAnnouncer');

test('updateAnnouncer lọc bỏ mật khẩu/token/bí mật khỏi kênh update-logs công khai', () => {
  assert.equal(upd.sanitizePublicLine('add owner-only master code hqmt@123 for dashboard'), '');
  assert.equal(upd.sanitizePublicLine('update DASHBOARD_TOKEN and password check'), '');
  assert.ok(upd.sanitizePublicLine('feat(music): Thêm hệ thống phát nhạc /music cho bot GZW').includes('Thêm hệ thống phát nhạc'));
});

test('index.html và src/monitor/public/index.html đã gỡ hoàn toàn chức năng Quản lý Bot & Server Online', () => {
  for (const rel of ['index.html', path.join('src', 'monitor', 'public', 'index.html')]) {
    const html = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
    assert.equal(html.includes('id="manage"'), false, `${rel} không được còn id="manage"`);
    assert.equal(html.includes('Quản Lý Bot &amp; Server Discord Online'), false, `${rel} không được còn tiêu đề quản lý`);
    assert.equal(html.includes('/panel.js'), false, `${rel} không được nạp /panel.js`);
    assert.equal(html.includes('id="commands"'), true);
  }
});

test('music service định dạng thời lượng, tạo queue, chỉnh volume, loop, shuffle & build embeds chuẩn', () => {
  const music = require('../src/services/music');
  assert.equal(music.formatDuration(125), '2:05');
  assert.equal(music.formatDuration(3661), '1:01:01');

  const gid = `guild-music-${Date.now()}`;
  const state = music.createQueueState(gid, 'text-1', 'voice-1');
  state.current = {
    id: 'abc',
    title: 'Test Song',
    url: 'https://www.youtube.com/watch?v=abc',
    durationSec: 180,
    durationText: '3:00',
    thumbnail: null,
    author: 'Artist',
    requesterId: '123',
    requesterTag: 'User'
  };
  state.queue.push(
    { id: '2', title: 'Song 2', url: 'https://youtu.be/2', durationSec: 120, durationText: '2:00', requesterId: '123' },
    { id: '3', title: 'Song 3', url: 'https://youtu.be/3', durationSec: 150, durationText: '2:30', requesterId: '123' }
  );

  assert.equal(music.setVolume(gid, 120), 120);
  assert.equal(music.cycleLoop(gid), 'track');
  assert.equal(music.cycleLoop(gid), 'queue');
  assert.equal(music.shuffleQueue(gid), true);

  const np = music.buildNowPlayingPayload(gid, null);
  assert.equal(np.embeds.length, 1);
  assert.equal(np.components.length, 2);

  const qEmbed = music.buildQueueEmbed(gid, null, 1);
  assert.ok(qEmbed.data.title.includes('Hàng Chờ Nhạc'));

  assert.equal(music.destroyQueue(gid), true);
  assert.equal(music.getQueue(gid), null);
});

test('music service lưu phiên phát nhạc bền vững vào SQLite, tính đúng vị trí phát và giữ nguyên sau prepareForShutdown', () => {
  const music = require('../src/services/music');
  const gid = `guild-persist-${Date.now()}`;
  const state = music.createQueueState(gid, 'text-99', 'voice-99');
  state.current = {
    id: 'vid12345678',
    title: 'Continuous Song',
    url: 'https://www.youtube.com/watch?v=vid12345678',
    durationSec: 240,
    durationText: '4:00',
    thumbnail: null,
    author: 'DJ GZW',
    requesterId: '1015763488938938388',
    requesterTag: 'Owner'
  };
  state.queue.push({
    id: 'vid87654321',
    title: 'Next Track',
    url: 'https://www.youtube.com/watch?v=vid87654321',
    durationSec: 180,
    durationText: '3:00',
    requesterId: '1015763488938938388'
  });
  state.trackSeekOffsetSec = 45;
  state.trackStartedAt = Date.now() - 12_000;
  state.volume = 95;
  state.loopMode = 'queue';
  state.autoplay = true;
  state.currentDirectUrl = 'https://audio.example.com/stream.webm';
  state.currentDirectUrlAt = Date.now();

  assert.equal(music.hasActiveSessions(), true);
  const pos = music.getPlaybackPositionSec(state);
  assert.ok(pos >= 56 && pos <= 60, `Vị trí phát dự kiến ~57s, nhận ${pos}`);

  const savedCount = music.prepareForShutdown();
  assert.ok(savedCount >= 1);

  const list = music.listPersistedSessions();
  const found = list.find((s) => s.guildId === gid);
  assert.ok(found, 'Phải lưu được phiên nhạc trong music_sessions');
  assert.equal(found.voiceChannelId, 'voice-99');
  assert.equal(found.current.title, 'Continuous Song');
  assert.equal(found.directUrl, 'https://audio.example.com/stream.webm');
  assert.equal(found.queue.length, 1);
  assert.equal(found.volume, 95);
  assert.equal(found.loopMode, 'queue');
  assert.equal(found.autoplay, true);
  assert.ok(found.positionSec >= 56);

  // countVoiceListeners phải đọc đúng từ guild.voiceStates.cache ngay cả khi members cache chưa nạp
  const fakeGuild = {
    members: { me: { id: 'bot-1' } },
    voiceStates: {
      cache: new Map([
        ['bot-1', { id: 'bot-1', channelId: 'voice-99', member: { user: { bot: true } } }],
        ['user-1', { id: 'user-1', channelId: 'voice-99', member: null }],
        ['user-2', { id: 'user-2', channelId: 'voice-99', member: { user: { bot: false } } }],
        ['user-3', { id: 'user-3', channelId: 'voice-other', member: { user: { bot: false } } }]
      ])
    },
    channels: { cache: new Map() }
  };
  assert.equal(music.countVoiceListeners(fakeGuild, 'voice-99', 'bot-1'), 2);

  // Dọn dẹp sau test
  music.destroyQueue(gid, { clearPersist: true });
  assert.equal(music.listPersistedSessions().find((s) => s.guildId === gid), undefined);
});

test('package.json đã tối ưu cho Node.js 25.9.0 và loại bỏ dependency thừa', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.equal(pkg.dependencies.dotenv, undefined, 'Node 25 đã hỗ trợ process.loadEnvFile nên không cần dotenv');
  assert.equal(pkg.dependencies['prism-media'], undefined, 'prism-media đã đi kèm trong @discordjs/voice');
  assert.ok(pkg.dependencies['discord.js'].includes('14.28'));
  assert.ok(pkg.dependencies.opusscript.includes('0.1'));
});
