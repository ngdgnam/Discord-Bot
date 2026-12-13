'use strict';

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

process.env.GZW_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-v218-')), 'bot.sqlite');
process.env.ERROR_WEBHOOK_URL = '';
process.env.BACKUP_WEBHOOK_URL = '';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../src/database/db');
const chatSummary = require('../src/services/chatSummary');
const joinGuard = require('../src/services/joinGuard');
const ar = require('../src/services/autoresponder');

test('chatSummary: giữ nguyên dấu tiếng Việt, lọc từ rác (ben/con/noi) và tạo tóm tắt dễ hiểu', () => {
  const now = Date.now();
  const makeMsg = (id, authorId, username, content, offsetSec = 0) => ({
    id: String(id),
    content,
    createdTimestamp: now + offsetSec * 1000,
    author: { id: authorId, username, globalName: username, bot: false },
    attachments: { size: 0 },
    embeds: [],
    stickers: { size: 0 },
    reactions: { cache: new Map() }
  });

  const msgs = [
    makeMsg(1, 'u1', 'Vua Hades', 'Tối nay mọi người có tổ chức sự kiện giveaway không?', 0),
    makeMsg(2, 'u2', 'Dylan', 'Có chứ, khoảng 8 giờ tối mở sự kiện giveaway cho thành viên mới nha', 20),
    makeMsg(3, 'u1', 'Vua Hades', 'Ok chốt lịch sự kiện giveaway 8 giờ tối, nhớ chuẩn bị phần thưởng coin', 45),
    makeMsg(4, 'u2', 'Dylan', 'ben con noi gio thay biet cai sv', 60),
    makeMsg(5, 'u3', 'HG', 'Để mình cấu hình bot tự động chào mừng và anti nuke trước sự kiện giveaway', 90)
  ];

  const res = chatSummary.summarizeMessages(msgs, { channelName: 'chat-staff' });
  assert.equal(res.totalMessages, 5);
  assert.equal(res.participantCount, 3);
  assert.ok(res.topics.length > 0, 'phải trích xuất được chủ đề có nghĩa');

  // Không được lọt các từ vô nghĩa không dấu như ben, con, noi
  const loweredTopics = res.topics.map((t) => t.toLowerCase());
  for (const junk of ['ben', 'con', 'noi', 'gio', 'thay', 'biet', 'cai']) {
    assert.ok(!loweredTopics.includes(junk), `không được chứa từ rác "${junk}"`);
  }

  // Phải có nội dung diễn biến rõ ràng trong narrativeText
  assert.ok(res.narrativeText.includes('Diễn biến chính'), 'narrativeText phải có mục Diễn biến chính');
  assert.ok(res.narrativeText.toLowerCase().includes('giveaway'), 'narrativeText phải phản ánh nội dung trao đổi');
});

test('joinGuard: cấu hình đúng 3 Auto Role, kênh Anti-Nuke và đếm lượt tham gia < 7 ngày', () => {
  assert.deepEqual(joinGuard.AUTO_JOIN_ROLE_IDS, [
    '1578482146736341002',
    '1578481153571295342',
    '1539645099468914707'
  ]);
  assert.equal(joinGuard.ANTINUKE_ALERT_CHANNEL_ID, '1562827078099796028');
  assert.equal(joinGuard.MIN_ACCOUNT_AGE_DAYS, 7);
  assert.equal(joinGuard.MAX_YOUNG_JOIN_ATTEMPTS, 3);

  const gid = 'g-guard-test';
  const uid = 'u-alt-01';
  assert.equal(joinGuard.recordYoungJoinAttempt(gid, uid), 1);
  assert.equal(joinGuard.recordYoungJoinAttempt(gid, uid), 2);
  assert.equal(joinGuard.recordYoungJoinAttempt(gid, uid), 3);
  assert.equal(joinGuard.recordYoungJoinAttempt(gid, uid), 4);
});

test('autoresponder: CRUD, các chế độ khớp trigger và lưu/khôi phục JSON mirror ngoài src/', () => {
  const gid = 'g-ar-test';

  // Tạo Custom Embed
  const emb = ar.upsertEmbed(gid, {
    name: 'welcome_card',
    title: 'Xin chào {username}',
    description: 'Chào mừng tới {server}',
    color: '#A78BFA',
    createdBy: 'u1'
  });
  assert.equal(emb.ok, true);
  assert.equal(ar.getEmbed(gid, 'welcome_card').title, 'Xin chào {username}');

  // Tạo Button Responder
  const btn = ar.upsertButton(gid, {
    name: 'claim_gift',
    label: 'Nhận quà',
    style: 'Success',
    replyText: 'Chúc mừng {user}!',
    invokerOnly: false,
    createdBy: 'u1'
  });
  assert.equal(btn.ok, true);
  assert.ok(btn.button.id > 0);

  // Tạo Autoresponder gắn Embed + Button
  const added = ar.addAutoresponder(gid, {
    trigger: 'hello gzw',
    replyText: 'Chào {user} tại {server}!',
    matchMode: 'startswith',
    embedName: 'welcome_card',
    buttonId: btn.button.id,
    createdBy: 'u1'
  });
  assert.equal(added.ok, true);

  // Kiểm tra các chế độ khớp
  assert.equal(ar.matchesTrigger('hello gzw mọi người', { trigger: 'hello gzw', matchMode: 'startswith' }), true);
  assert.equal(ar.matchesTrigger('xin chào hello gzw', { trigger: 'hello gzw', matchMode: 'startswith' }), false);
  assert.equal(ar.matchesTrigger('xin chào hello gzw', { trigger: 'hello gzw', matchMode: 'includes' }), true);
  assert.equal(ar.matchesTrigger('hello gzw', { trigger: 'hello gzw', matchMode: 'exact' }), true);
  assert.equal(ar.matchesTrigger('abc 123', { trigger: '^abc\\s+\\d+$', matchMode: 'regex' }), true);

  // Kiểm tra biến động
  const rendered = ar.applyVars('Hi {username} (#{membercount})', {
    user: '<@1>',
    username: 'Tester',
    displayname: 'Tester',
    server: 'GZW',
    membercount: '100',
    channel: '<#2>'
  });
  assert.equal(rendered, 'Hi Tester (#100)');

  // Kiểm tra JSON mirror nằm ngoài src/
  const mirrorPath = ar.getMirrorFilePath();
  assert.ok(!mirrorPath.includes(`${path.sep}src${path.sep}`), 'JSON mirror phải nằm ngoài thư mục src/');
  assert.ok(fs.existsSync(mirrorPath), 'File autoresponders-backup.json phải tồn tại sau khi ghi');

  // Giả lập DB trống sau khi update/cài mới -> khôi phục lại từ JSON mirror
  db.prepare('DELETE FROM autoresponders').run();
  db.prepare('DELETE FROM custom_embeds').run();
  db.prepare('DELETE FROM button_responders').run();
  assert.equal(ar.listAutoresponders(gid).length, 0);

  const restored = ar.restoreFromMirrorIfEmpty();
  assert.ok(restored.restored >= 3);
  assert.equal(ar.listAutoresponders(gid).length, 1);
  assert.equal(ar.listEmbeds(gid).length, 1);
  assert.equal(ar.listButtons(gid).length, 1);
});

test('slash commands: /setup, /coin, /social có đầy đủ subcommands mới và <= 25 options', () => {
  const setupCmd = require('../src/commands/community/setup');
  const coinCmd = require('../src/commands/core/coin');
  const socialCmd = require('../src/commands/community/social');

  const setupJson = setupCmd.data.toJSON();
  const coinJson = coinCmd.data.toJSON();
  const socialJson = socialCmd.data.toJSON();

  assert.ok(setupJson.options.length <= 25);
  assert.ok(coinJson.options.length <= 25);
  assert.ok(socialJson.options.length <= 25);

  const setupNames = setupJson.options.map((o) => o.name);
  assert.ok(setupNames.includes('autoresponder'));
  assert.ok(setupNames.includes('embed'));
  assert.ok(setupNames.includes('button'));

  const coinNames = coinJson.options.map((o) => o.name);
  assert.ok(coinNames.includes('drop'));
  assert.ok(coinNames.includes('wish'));

  const socialNames = socialJson.options.map((o) => o.name);
  assert.ok(socialNames.includes('imagelink'));
});
