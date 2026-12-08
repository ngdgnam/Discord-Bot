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
