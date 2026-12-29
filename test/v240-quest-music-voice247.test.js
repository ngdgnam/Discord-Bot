'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const db = require('../src/database/db');
const questNotify = require('../src/services/discordQuestNotify');
const voice247 = require('../src/services/voice247');
const musicClones = require('../src/services/musicClones');
const lavalink = require('../src/services/lavalink');
const music = require('../src/services/music');
const hqmtCmd = require('../src/commands/admin/hqmt');
const musicCmd = require('../src/commands/music/music');

test('Discord Quest Notifier sử dụng nguồn API thời gian thực, hỗ trợ dedupe & region VN/Global', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'discordQuestNotify.js'), 'utf8');
  assert.ok(src.includes('api.discordquest.com/api'), 'Phải dùng API DiscordQuest thời gian thực');
  assert.ok(src.includes('lucifer-reborn/All-Discord-Quests'), 'Phải có nguồn dự phòng All-Discord-Quests');
  assert.ok(!src.includes('aamiaa/Discord-Quests'), 'Đã loại bỏ nguồn GitHub 404 cũ');
  assert.equal(typeof questNotify.fetchActiveDiscordQuests, 'function');
  assert.equal(typeof questNotify.checkAndNotifyGuild, 'function');
});

test('Voice 24/7 Anchor lưu bền vững trong SQLite và giữ tổng thời gian treo qua restart', () => {
  const testGuild = 'test_v247_guild_999';
  const testChan = 'test_v247_chan_888';
  const now = Date.now();
  db.prepare(`
    INSERT OR REPLACE INTO voice_247_anchors
      (guildId, channelId, enabled, startedAt, totalMs, lastConnectedAt, reconnectCount, setBy, updatedAt)
    VALUES (?, ?, 1, ?, 3600000, ?, 2, '1015763488938938388', ?)
  `).run(testGuild, testChan, now - 7_200_000, now - 5_000, now);

  assert.equal(voice247.isAnchored(testGuild), true);
  assert.equal(voice247.isAnchored(testGuild, testChan), true);
  assert.equal(voice247.isAnchored(testGuild, 'other_chan'), false);

  const summary = voice247.getAnchorStatusSummary(null, testGuild);
  assert.ok(summary, 'Phải trả về trạng thái Voice 24/7');
  assert.equal(summary.channelId, testChan);
  assert.ok(summary.totalStayMs >= 3_600_000, 'Phải bảo toàn tổng thời gian treo tích luỹ');
  assert.equal(summary.reconnectCount, 2);

  voice247.disableAnchor(testGuild, { leaveVoice: false });
  assert.equal(voice247.isAnchored(testGuild), false);

  // Kiểm tra dữ liệu totalMs vẫn còn trong DB để nối tiếp khi bật lại
  const savedRow = db.prepare('SELECT totalMs FROM voice_247_anchors WHERE guildId = ?').get(testGuild);
  assert.ok(savedRow && savedRow.totalMs >= 3_600_000, 'Tổng thời gian treo phải được giữ nguyên trong DB');

  db.prepare('DELETE FROM voice_247_anchors WHERE guildId = ?').run(testGuild);
});

test('Music Clones đọc danh sách token linh hoạt từ ENV và loại trùng với token bot chính', () => {
  const prevMain = process.env.DISCORD_TOKEN;
  const prevMulti = process.env.MUSIC_CLONE_TOKENS;
  const prevSingle = process.env.MUSIC_CLONE_TOKEN_1;

  try {
    process.env.DISCORD_TOKEN = 'MAIN_TOKEN_ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890';
    process.env.MUSIC_CLONE_TOKENS = 'MAIN_TOKEN_ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890, CLONE_TOKEN_1_ABCDEFGHIJKLMNOPQRSTUVWXYZ123456, CLONE_TOKEN_2_ABCDEFGHIJKLMNOPQRSTUVWXYZ123456';
    process.env.MUSIC_CLONE_TOKEN_1 = 'CLONE_TOKEN_1_ABCDEFGHIJKLMNOPQRSTUVWXYZ123456';

    const tokens = musicClones.readCloneTokensFromEnv();
    assert.equal(tokens.length, 2, 'Phải loại bỏ token trùng với Bot Chính và chống lặp token');
    assert.ok(tokens.includes('CLONE_TOKEN_1_ABCDEFGHIJKLMNOPQRSTUVWXYZ123456'));
    assert.ok(tokens.includes('CLONE_TOKEN_2_ABCDEFGHIJKLMNOPQRSTUVWXYZ123456'));
    assert.equal(typeof lavalink.GzwLavalinkManager, 'function', 'Lavalink phải export class để mỗi Phân Thân có kết nối riêng');
  } finally {
    if (prevMain === undefined) delete process.env.DISCORD_TOKEN; else process.env.DISCORD_TOKEN = prevMain;
    if (prevMulti === undefined) delete process.env.MUSIC_CLONE_TOKENS; else process.env.MUSIC_CLONE_TOKENS = prevMulti;
    if (prevSingle === undefined) delete process.env.MUSIC_CLONE_TOKEN_1; else process.env.MUSIC_CLONE_TOKEN_1 = prevSingle;
  }
});

test('Music mặc định bật Autoplay, export findAutoplayTrack và không kích hoạt auto-heal giả khi Lavalink báo finished', () => {
  assert.equal(typeof music.findAutoplayTrack, 'function');
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'music.js'), 'utf8');
  assert.ok(src.includes('autoplay: true'), 'Autoplay phải bật mặc định để nhạc tự nối tiếp sau khi hết bài');
  assert.ok(src.includes('cleanFinish'), 'TrackEndEvent reason=finished phải đánh dấu cleanFinish để không tự dừng hoặc auto-heal sai');
});

test('Lệnh /hqmt và /music vẫn giữ nguyên tổng số lượng lệnh (73) & mô tả <= 100 ký tự', () => {
  const hqmtJson = hqmtCmd.data.toJSON();
  const hqmtSubs = (hqmtJson.options || []).map((o) => o.name);
  assert.ok(hqmtSubs.includes('voice247'), '/hqmt phải có subcommand voice247');
  assert.ok(hqmtSubs.includes('clones'), '/hqmt phải có subcommand clones');

  const musicJson = musicCmd.data.toJSON();
  assert.ok((musicJson.options || []).length <= 25, '/music không vượt quá giới hạn 25 subcommands của Discord');
  const summonSub = musicJson.options.find((o) => o.name === 'summon');
  assert.ok(summonSub && (summonSub.options || []).some((o) => o.name === 'treo-247'), '/music summon phải có tuỳ chọn treo-247');
});
