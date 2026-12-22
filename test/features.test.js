'use strict';

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { Writable } = require('node:stream');
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.GZW_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-feat-')), 'bot.sqlite');
process.env.ERROR_WEBHOOK_URL = '';
process.env.BACKUP_WEBHOOK_URL = '';

const { guardStream } = require('../src/monitor/safeStdio');
const { acquireInstanceLock } = require('../src/monitor/instanceLock');
const { buildHealthUrl } = require('../src/services/keepAlive');
const exp = require('../src/services/explore');
const social = require('../src/services/social');
const db = require('../src/database/db');
const { state, gatewayStatus } = require('../src/monitor/healthState');
const { parseTimeStart, summarizeMessages } = require('../src/services/chatSummary');
const {
  parseVndAmount,
  parseVoucherAmount,
  formatVnd,
  createReceipt,
  getReceiptByOrderId,
  updateReceipt,
  listReceipts,
  searchOrderIds,
  getOrderLogs,
  getStoreStats,
  getStoreSettings,
  saveStoreSettings,
  buildReceiptEmbed,
  buildReceiptComponents,
  buildStoreDashboardPayload,
  buildOrderManagePayload,
  buildStoreStatsEmbed
} = require('../src/services/receipts');

test('safeStdio chặn lỗi write EPIPE không làm sập tiến trình', () => {
  const broken = new Writable({
    write(_chunk, _enc, cb) {
      const err = new Error('write EPIPE');
      err.code = 'EPIPE';
      cb(err);
    }
  });
  guardStream(broken);
  assert.doesNotThrow(() => broken.write('hello'));
  assert.doesNotThrow(() => broken.write('world'));
});

test('gatewayStatus phát hiện shard không Ready hoặc zombie heartbeat dù client.isReady() là true', () => {
  const now = Date.now();
  const prevFirst = state.firstReadyAt;
  const prevLast = state.lastReadyAt;
  const prevAck = state.lastHeartbeatAckAt;
  try {
    state.firstReadyAt = now - 600_000;
    state.lastReadyAt = now - 600_000;
    state.lastHeartbeatAckAt = now - 10_000;

    const healthyClient = {
      isReady: () => true,
      ws: {
        destroyed: false,
        shards: new Map([[0, { id: 0, status: 0, lastPingTimestamp: now - 10_000 }]])
      }
    };
    assert.equal(gatewayStatus(healthyClient).ok, true);

    const reconnectingClient = {
      isReady: () => true,
      ws: {
        destroyed: false,
        shards: new Map([[0, { id: 0, status: 1, lastPingTimestamp: now - 10_000 }]])
      }
    };
    assert.equal(gatewayStatus(reconnectingClient).ok, false);

    state.lastHeartbeatAckAt = now - 250_000;
    const zombieClient = {
      isReady: () => true,
      ws: {
        destroyed: false,
        shards: new Map([[0, { id: 0, status: 0, lastPingTimestamp: now - 250_000 }]])
      }
    };
    const gw = gatewayStatus(zombieClient);
    assert.equal(gw.ok, false);
    assert.match(gw.reason, /mất nhịp tim Gateway/);
  } finally {
    state.firstReadyAt = prevFirst;
    state.lastReadyAt = prevLast;
    state.lastHeartbeatAckAt = prevAck;
  }
});

test('parseTimeStart phân tích đúng thời gian tương đối, giờ trong ngày và ngày/giờ UTC+7', () => {
  // 2026-12-04 21:24:00+07:00 => 14:24:00Z
  const nowMs = Date.UTC(2026, 11, 4, 14, 24, 0);

  const r1 = parseTimeStart('30m', nowMs);
  assert.equal(r1.timestamp, nowMs - 30 * 60_000);

  const r2 = parseTimeStart('1h30m', nowMs);
  assert.equal(r2.timestamp, nowMs - 90 * 60_000);

  const r3 = parseTimeStart('19:30', nowMs);
  assert.equal(r3.timestamp, Date.UTC(2026, 11, 4, 12, 30, 0));

  // 23:00 > 21:24 => tự hiểu là 23:00 hôm qua
  const r4 = parseTimeStart('23:00', nowMs);
  assert.equal(r4.timestamp, Date.UTC(2026, 11, 3, 16, 0, 0));

  const r5 = parseTimeStart('04/12 18:00', nowMs);
  assert.equal(r5.timestamp, Date.UTC(2026, 11, 4, 11, 0, 0));

  const bad = parseTimeStart('99:99', nowMs);
  assert.ok(bad.error);
});

test('summarizeMessages tóm tắt chính xác số tin, người nói và ý chính', () => {
  const now = Date.now();
  const msgs = [
    { id: '1', author: { id: 'u1', username: 'Nam', bot: false }, content: 'Tối nay mọi người chốt kèo update bot lúc 21h nhé?', createdTimestamp: now - 60_000 },
    { id: '2', author: { id: 'u2', username: 'Linh', bot: false }, content: 'Ok chốt 21h nha, nhớ backup database trước khi deploy.', createdTimestamp: now - 40_000 },
    { id: '3', author: { id: 'u1', username: 'Nam', bot: false }, content: 'Đã test xong rồi, update rất mượt.', createdTimestamp: now - 20_000 },
    { id: '4', author: { id: 'b1', username: 'Bot', bot: true }, content: 'Log bot', createdTimestamp: now - 10_000 }
  ];
  const res = summarizeMessages(msgs, {
    guildId: 'g1',
    channelId: 'c1',
    channelName: 'chung',
    fromMs: now - 120_000,
    toMs: now
  });
  assert.equal(res.humanMessages, 3);
  assert.equal(res.botMessages, 1);
  assert.equal(res.participantCount, 2);
  assert.match(res.speakersText, /<@u1>/);
  assert.match(res.highlightsText, /update/i);
});

test('receipts tạo mã đơn tăng dần, voucher x1000, update/list/stats/log và dựng embed hợp lệ', () => {
  assert.equal(parseVndAmount('150.000đ'), 150000);
  assert.equal(parseVndAmount('20k'), 20000);
  assert.equal(parseVoucherAmount('1'), 1000);
  assert.equal(parseVoucherAmount('2'), 2000);
  assert.equal(parseVoucherAmount('20'), 20000);
  assert.equal(parseVoucherAmount('20.000'), 20000);
  assert.equal(parseVoucherAmount('20.000đ'), 20000);
  assert.equal(parseVoucherAmount('20k'), 20000);
  assert.equal(parseVoucherAmount('0'), 0);
  assert.equal(formatVnd(130000), '130.000đ');
  assert.equal(formatVnd(-20000), '-20.000đ');

  const savedCfg = saveStoreSettings('g1', { storeName: 'NOVA STORE', receiptChannelId: 'c1', feedbackChannelId: 'fb1' });
  assert.equal(savedCfg.storeName, 'NOVA STORE');
  assert.equal(getStoreSettings('g1').feedbackChannelId, 'fb1');

  const fixedNow = Date.UTC(2026, 11, 4, 14, 24, 0); // 2026-12-04 21:24 UTC+7
  const r1 = createReceipt({
    guildId: 'g1',
    customerId: 'u1',
    customerTag: 'Nam',
    sellerId: 's1',
    sellerTag: 'Admin',
    channelId: 'c1',
    items: [{ name: 'Premium', qty: 1, price: 150000 }],
    voucher: parseVoucherAmount('20'),
    paymentStatus: 'PENDING',
    orderStatus: 'PROCESSING',
    nowMs: fixedNow
  });
  assert.equal(r1.orderId, 'NV-20261204-0001');
  assert.equal(r1.subtotal, 150000);
  assert.equal(r1.voucher, 20000);
  assert.equal(r1.total, 130000);

  const upd = updateReceipt('g1', 'nv-20261204-0001', {
    paymentStatus: 'PAID',
    orderStatus: 'COMPLETED',
    voucher: parseVoucherAmount('10')
  }, { id: 's1', tag: 'Admin' }, fixedNow + 5000);
  assert.equal(upd.receipt.total, 140000);
  assert.equal(upd.receipt.paymentStatus, 'PAID');
  assert.equal(upd.receipt.orderStatus, 'COMPLETED');

  const fetched = getReceiptByOrderId('g1', 'NV-20261204-0001');
  assert.equal(fetched.total, 140000);

  const logs = getOrderLogs('g1', 'NV-20261204-0001');
  assert.equal(logs.length, 2);
  assert.equal(logs[0].action, 'UPDATED');
  assert.equal(logs[1].action, 'CREATED');

  const r2 = createReceipt({
    guildId: 'g1',
    storeName: 'TEST222',
    customerId: 'u2',
    customerTag: 'Linh',
    sellerId: 's1',
    sellerTag: 'Admin',
    channelId: 'c1',
    items: [{ name: 'VIP', qty: 2, price: 100000 }],
    voucher: 0,
    nowMs: fixedNow
  });
  assert.equal(r2.orderId, 'NV-20261204-0002');
  assert.equal(r2.total, 200000);

  assert.equal(listReceipts('g1').totalCount, 2);
  assert.equal(searchOrderIds('g1', '0002').length, 1);
  assert.equal(searchOrderIds('g1', 'test222').length, 1);
  assert.equal(searchOrderIds('g1', 'Premium').length, 1);

  const dash = buildStoreDashboardPayload('g1', { page: 1 });
  assert.ok(dash.embeds.length === 1 && dash.components.length === 2);
  const mgr = buildOrderManagePayload('g1', r2);
  assert.ok(mgr.embeds.length === 1 && mgr.components.length === 2);
  assert.ok(buildStoreStatsEmbed('g1', 'all').toJSON().fields.length >= 6);

  const st = getStoreStats('g1');
  assert.equal(st.totalOrders, 2);
  assert.equal(st.paidCount, 2);
  assert.equal(st.paidRevenue, 340000);

  const embed = buildReceiptEmbed(upd.receipt).toJSON();
  assert.match(embed.title, /NV-20261204-0001/);
  assert.match(embed.description, /NOVA STORE/);
  assert.match(embed.description, /140\.000đ/);
  const rows = buildReceiptComponents(upd.receipt, { includeRepost: true });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].components.length, 2);
});

test('không còn file nào trong src/ dùng ephemeral deprecated hoặc thiếu import MessageFlags', () => {
  const srcDir = path.join(__dirname, '..', 'src');
  const deprecated = [];
  const missingImport = [];
  (function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.js')) {
        const code = fs.readFileSync(full, 'utf8');
        if (/ephemeral\s*:/.test(code)) deprecated.push(path.relative(srcDir, full));
        if (/\bMessageFlags\b/.test(code)) {
          const hasImport = /\{[^}]*\bMessageFlags\b[^}]*\}\s*=\s*require\(\s*['"]discord\.js['"]\s*\)/.test(code);
          if (!hasImport) missingImport.push(path.relative(srcDir, full));
        }
      }
    }
  })(srcDir);
  assert.deepEqual(deprecated, []);
  assert.deepEqual(missingImport, []);
});

test('instanceLock ghi và giải phóng file lock an toàn', async () => {
  const lockPath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-lock-')), 'bot.lock');
  const lock = await acquireInstanceLock(lockPath);
  assert.ok(fs.existsSync(lockPath));
  const data = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  assert.equal(data.pid, process.pid);
  lock.release();
  assert.equal(fs.existsSync(lockPath), false);
});

test('keepAlive.buildHealthUrl chuẩn hoá mọi dạng KEEPALIVE_URL', () => {
  assert.equal(buildHealthUrl('https://gzw.hqmt.io.vn'), 'https://gzw.hqmt.io.vn/health');
  assert.equal(buildHealthUrl('https://gzw.hqmt.io.vn/health/'), 'https://gzw.hqmt.io.vn/health');
  assert.equal(buildHealthUrl('gzw.hqmt.io.vn'), 'https://gzw.hqmt.io.vn/health');
  assert.equal(buildHealthUrl(' "https://gzw.hqmt.io.vn/" '), 'https://gzw.hqmt.io.vn/health');
});

test('explore tạo chuyến thám hiểm, giải quyết sự kiện, bán cổ vật và đánh World Boss', () => {
  const st = exp.startExpedition('g_exp', 'u_exp', 'mist_forest');
  assert.ok(st.encounter && st.biome.id === 'mist_forest');

  const payload = exp.buildEncounterPayload(st.encounter, st.biome, st.profile);
  assert.equal(payload.embeds.length, 1);
  assert.equal(payload.components.length, 1);

  const res = exp.resolveEncounter('g_exp', 'u_exp', st.encounter.id, 0);
  assert.equal(res.embeds.length, 1);

  // Cooldown chặn gọi liên tiếp ngay lập tức
  const cd = exp.startExpedition('g_exp', 'u_exp');
  assert.equal(cd.error, 'COOLDOWN');

  // Triệu hồi và đánh World Boss
  const boss = exp.getActiveBoss('g_exp') || exp.maybeSpawnBoss('g_exp', 'mist_forest', 'u_exp');
  assert.ok(boss && boss.currentHp === boss.maxHp);
  const hit = exp.attackBoss('g_exp', 'u_exp');
  assert.ok(!hit.error && hit.dealt > 0);
  assert.ok(exp.buildBossPayload('g_exp').embeds.length === 1);
});

test('đã xoá hoàn toàn hệ thống ticket cũ', () => {
  assert.equal(fs.existsSync(path.join(__dirname, '..', 'src', 'commands', 'utility', 'ticket.js')), false);
  assert.equal(fs.existsSync(path.join(__dirname, '..', 'src', 'events', 'ticketInteractions.js')), false);
});

test('tinder nâng cấp lọc theo giới tính/ưu tiên, tính % hợp gu và reset pass', () => {
  const p1 = social.upsertDatingProfile('g_soc', 'u_m1', {
    age: 22,
    bio: 'Thích chơi game và nghe nhạc lo-fi mỗi tối.',
    lookingFor: 'dating',
    gender: 'male',
    preference: 'female',
    interests: 'Game, Nhạc, Cà phê',
    nickname: 'Minh'
  });
  const p2 = social.upsertDatingProfile('g_soc', 'u_f1', {
    age: 21,
    bio: 'Mê cà phê sữa đá và phim hành động.',
    lookingFor: 'dating',
    gender: 'female',
    preference: 'male',
    interests: 'Cà phê, Phim, Nhạc',
    nickname: 'Lan'
  });
  assert.equal(p1.nickname, 'Minh');
  const compat = social.computeCompatibility(p1, p2);
  assert.ok(compat >= 80 && compat <= 99);

  const matchCandidate = social.nextProfile('g_soc', 'u_m1');
  assert.equal(matchCandidate?.userId, 'u_f1');

  db.prepare("INSERT INTO dating_swipes (guildId, fromUserId, toUserId, action, isSuper, createdAt) VALUES (?, ?, ?, 'pass', 0, ?)")
    .run('g_soc', 'u_m1', 'u_f1', Date.now());
  assert.equal(social.nextProfile('g_soc', 'u_m1'), undefined);
  assert.equal(social.resetPasses('g_soc', 'u_m1'), 1);
  assert.equal(social.nextProfile('g_soc', 'u_m1')?.userId, 'u_f1');
});

test('confession đánh số, thả đồng cảm và thống kê hoạt động chuẩn', () => {
  const id = db.prepare(`
    INSERT INTO confessions (guildId, seq, topic, content, authorTag, channelId, createdAt)
    VALUES ('g_soc', 1, 'love', 'Thích một bạn cùng lớp từ lâu rồi.', NULL, 'c_cfs', ?)
  `).run(Date.now()).lastInsertRowid;

  const t1 = social.toggleConfessionLike(id, 'u_l1');
  assert.equal(t1.liked, true);
  assert.equal(t1.confession.likesCount, 1);

  const t2 = social.toggleConfessionLike(id, 'u_l1');
  assert.equal(t2.liked, false);
  assert.equal(t2.confession.likesCount, 0);

  const st = social.getConfessionStats('g_soc');
  assert.equal(st.total, 1);
  assert.equal(st.top.seq, 1);
});

test('minigames Caro, Blackjack, Hangman, Memory, Fishing và Truth or Dare hoạt động chuẩn', () => {
  const mg = require('../src/services/minigames');
  const eco = require('../src/database/economy');

  // 1. Caro PvP & AI
  const caro = mg.startCaro('g_mg', 'u_x', 'u_o');
  assert.equal(mg.playCaroMove(caro.id, 'u_o', 0).error, 'NOT_YOUR_TURN');
  assert.ok(mg.playCaroMove(caro.id, 'u_x', 0).payload);
  assert.ok(mg.playCaroMove(caro.id, 'u_o', 3).payload);
  mg.playCaroMove(caro.id, 'u_x', 1);
  mg.playCaroMove(caro.id, 'u_o', 4);
  mg.playCaroMove(caro.id, 'u_x', 2); // X wins top row 0-1-2
  assert.equal(caro.finished, true);
  assert.deepEqual(caro.winLine, [0, 1, 2]);

  const caroAi = mg.startCaro('g_mg', 'u_x', null);
  mg.playCaroMove(caroAi.id, 'u_x', 4);
  assert.equal(caroAi.board.filter((v) => v === 'O').length >= 1 || caroAi.finished, true);

  // 2. Blackjack
  const bjNoCoin = mg.startBlackjack('g_mg', 'u_poor', 100);
  assert.equal(bjNoCoin.error, 'NO_COINS');
  eco.addCoins('g_mg', 'u_bj', 200, 'test', 'seed');
  const bjStart = mg.startBlackjack('g_mg', 'u_bj', 50);
  assert.ok(bjStart.session);
  if (!bjStart.session.finished) {
    const standRes = mg.playBlackjackAction(bjStart.session.id, 'u_bj', 'stand');
    assert.ok(standRes.payload);
    assert.equal(bjStart.session.finished, true);
  }

  // 3. Hangman
  const hm = mg.startHangman('g_mg', 'u_hm');
  assert.equal(mg.playHangmanGuess(hm.id, 'other', 'A').error, 'NOT_OWNER');
  const firstLetter = hm.word.replace(/\s/g, '')[0];
  assert.ok(mg.playHangmanGuess(hm.id, 'u_hm', firstLetter).payload);
  const fullWin = mg.playHangmanGuess(hm.id, 'u_hm', hm.word);
  assert.ok(fullWin.payload);
  assert.equal(hm.won, true);

  const hmGiveUp = mg.startHangman('g_mg', 'u_hm2');
  const gu = mg.giveUpHangman(hmGiveUp.id, 'u_hm2');
  assert.ok(gu.payload);
  assert.equal(hmGiveUp.finished, true);
  assert.equal(hmGiveUp.won, false);

  // 4. Memory 4x4
  const mem = mg.startMemory('g_mg', 'u_mem');
  assert.equal(mem.cards.length, 16);
  const pairIdx1 = 0;
  const pairIdx2 = mem.cards.findIndex((c, idx) => idx !== 0 && c === mem.cards[0]);
  mg.playMemoryFlip(mem.id, 'u_mem', pairIdx1);
  mg.playMemoryFlip(mem.id, 'u_mem', pairIdx2);
  assert.equal(mem.matched[pairIdx1], true);
  assert.equal(mem.matched[pairIdx2], true);

  // 5. Fishing & Bag & Sell
  let bag = [];
  for (let i = 0; i < 15 && bag.length === 0; i++) {
    const fs = mg.startFishing('g_mg', 'u_fish');
    mg.resolveFishing(fs.id, 'u_fish', fs.best);
    bag = mg.getFishBag('g_mg', 'u_fish');
  }
  assert.ok(bag.length >= 1);
  const bagUi = mg.renderFishBag('g_mg', 'u_fish', 'Tester');
  assert.equal(bagUi.components.length, 1);
  const sold = mg.sellAllFish('g_mg', 'u_fish');
  assert.equal(sold.ok, true);
  assert.ok(sold.coins > 0);
  assert.equal(mg.sellAllFish('g_mg', 'u_fish').ok, false);

  // 6. Truth or Dare
  const tod = mg.buildTruthOrDare('truth');
  assert.equal(tod.embeds.length, 1);
  assert.equal(tod.components[0].components.length, 3);
});

test('tinder hỗ trợ Components V2, tối đa 3 ảnh (8 MB), nút chuyển ảnh chỉ hiện khi > 1 ảnh và danh sách public', async () => {
  const { MessageFlags } = require('discord.js');
  assert.equal(social.MAX_DATING_PHOTOS, 3);
  assert.equal(social.MAX_PHOTO_BYTES, 8 * 1024 * 1024);

  const prof = social.upsertDatingProfile('g_photo', 'u_p1', {
    age: 21,
    bio: 'Thích đi cafe và chơi TFT cuối tuần.',
    lookingFor: 'dating',
    gender: 'female',
    preference: 'all',
    interests: 'TFT, Cà phê',
    location: 'Hà Nội',
    nickname: 'Emmi'
  });
  assert.equal(prof.location, 'Hà Nội');
  assert.ok(prof.profileNo >= 1);

  // Invalid URL rejected
  assert.equal(social.addDatingPhoto('g_photo', 'u_p1', { url: 'not-a-url' }).error, 'INVALID_IMAGE');

  // Add 1st photo: 1 photo card should NOT show prev/next photo switcher buttons
  const r1 = social.addDatingPhoto('g_photo', 'u_p1', {
    imageData: Buffer.from('fake-png-bytes'),
    mimeType: 'image/png',
    fileName: 'selfie.png',
    caption: 'Ảnh 1'
  });
  assert.equal(r1.ok, true);
  assert.equal(r1.count, 1);

  const fakeUser = { id: 'u_p1', username: 'emmi', displayAvatarURL: () => 'https://example.com/avatar.png' };
  const singleCard = social.profileCardPayload(prof, fakeUser, { photoIdx: 0, mode: 'browse' });
  const singleJson = JSON.stringify(singleCard.components[0].toJSON());
  assert.ok(!singleJson.includes('dating:photo:prev:'));
  assert.ok(!singleJson.includes('dating:photo:next:'));

  // Add 2nd and 3rd photo; 4th must hit LIMIT
  for (let i = 2; i <= 3; i++) {
    const r = social.addDatingPhoto('g_photo', 'u_p1', { url: `https://example.com/p${i}.jpg` });
    assert.equal(r.ok, true);
    assert.equal(r.count, i);
  }
  assert.equal(social.addDatingPhoto('g_photo', 'u_p1', { url: 'https://example.com/p4.jpg' }).error, 'LIMIT');

  const slide0 = social.profileCardPayload(prof, fakeUser, { photoIdx: 0, mode: 'browse' });
  assert.equal(slide0.flags, MessageFlags.IsComponentsV2);
  assert.equal(slide0.files.length, 1);
  const v2Json0 = slide0.components[0].toJSON();
  assert.equal(v2Json0.type, 17); // ContainerBuilder
  assert.ok(JSON.stringify(v2Json0).includes('Hà Nội'));
  assert.ok(JSON.stringify(v2Json0).includes('1 / 3'));
  assert.ok(JSON.stringify(v2Json0).includes('dating:photo:next:u_p1:0'));

  const slide1 = social.profileCardPayload(prof, fakeUser, { photoIdx: 1, mode: 'browse' });
  assert.equal(slide1.files.length, 0);
  const v2Json1 = slide1.components[0].toJSON();
  assert.ok(JSON.stringify(v2Json1).includes('https://example.com/p2.jpg'));
  assert.ok(JSON.stringify(v2Json1).includes('2 / 3'));

  // Self preview has Publish button initially
  const selfView = social.profileCardPayload(prof, fakeUser, { photoIdx: 0, mode: 'self', bannerText: 'Xem trước' });
  assert.equal(selfView.components.length, 2); // banner TextDisplay + Container
  assert.ok(JSON.stringify(selfView.components[1].toJSON()).includes('dating:selfphoto:publish'));

  // Directory before publish: viewer gets Publish button, ready list shows u_p1
  assert.equal(social.listProfilesForPublic('g_photo', 'ready').length, 1);
  assert.equal(social.listProfilesForPublic('g_photo', 'published').length, 0);
  const dirBefore = JSON.stringify(social.buildPublicDirectoryPayload('g_photo', 'u_p1', 'ready').components[0].toJSON());
  assert.ok(dirBefore.includes('dating:selfphoto:publish'));

  // Publish profile via mock guild channel
  const sentMsgs = [];
  const mockChannel = {
    id: 'ch_pub',
    isTextBased: () => true,
    messages: { fetch: async () => null, delete: async () => {} },
    send: async (p) => { sentMsgs.push(p); return { id: 'msg_pub_1' }; }
  };
  const mockGuild = { id: 'g_photo', channels: { fetch: async () => mockChannel } };
  const pubRes = await social.publishDatingProfile(mockGuild, fakeUser, { fallbackChannel: mockChannel });
  assert.equal(pubRes.ok, true);
  assert.equal(sentMsgs.length, 1);

  // After publish: ready list is empty, published list has u_p1, viewer's publish button is skipped ("nếu có rồi thì bỏ qua")
  assert.equal(social.listProfilesForPublic('g_photo', 'ready').length, 0);
  assert.equal(social.listProfilesForPublic('g_photo', 'published').length, 1);
  const dirAfter = JSON.stringify(social.buildPublicDirectoryPayload('g_photo', 'u_p1', 'published').components[0].toJSON());
  assert.ok(!dirAfter.includes('dating:selfphoto:publish'));
  assert.ok(dirAfter.includes('dating:viewpub'));

  assert.equal(social.deleteDatingPhotoByIndex('g_photo', 'u_p1', 2), 1);
  assert.equal(social.getDatingPhotos('g_photo', 'u_p1').length, 2);

  social.eraseProfile('g_photo', 'u_p1');
  assert.equal(social.getDatingPhotos('g_photo', 'u_p1').length, 0);
});

test('tinder chặn tạo trùng tài khoản (1 user = 1 hồ sơ) và trùng biệt danh', () => {
  const c1 = social.createDatingProfile('g_uniq', 'u_1', {
    age: 20,
    bio: 'Xin chào mọi người trong server.',
    lookingFor: 'both',
    nickname: 'BabyFox'
  });
  assert.equal(c1.ok, true);

  // Cùng 1 tài khoản tạo lần 2 bị chặn
  const c1Dup = social.createDatingProfile('g_uniq', 'u_1', {
    age: 22,
    bio: 'Muốn tạo tài khoản thứ hai.',
    lookingFor: 'dating'
  });
  assert.equal(c1Dup.error, 'ALREADY_EXISTS');
  assert.equal(c1Dup.profile.profileNo, c1.profile.profileNo);

  // Tài khoản khác đặt trùng biệt danh (không phân biệt hoa thường) bị chặn
  const c2DupNick = social.createDatingProfile('g_uniq', 'u_2', {
    age: 21,
    bio: 'Thích cafe sáng cuối tuần.',
    lookingFor: 'dating',
    nickname: 'babyfox'
  });
  assert.equal(c2DupNick.error, 'DUPLICATE_NICKNAME');

  // Chỉnh sửa chính hồ sơ của mình hoạt động bình thường và giữ nguyên 1 hồ sơ
  const ed = social.updateDatingProfile('g_uniq', 'u_1', { location: 'Đà Nẵng' });
  assert.equal(ed.ok, true);
  assert.equal(ed.profile.location, 'Đà Nẵng');
  assert.equal(ed.profile.profileNo, c1.profile.profileNo);
});

test('werewolf (Ma Sói) chia vai từ 4 người, giữ lịch sử bảo vệ qua đêm và xử lý force/skip chuẩn', () => {
  const ww = require('../src/services/werewolf');
  assert.equal(ww.MIN_PLAYERS, 4);
  const roles4 = ww.assignRoles(4);
  assert.equal(roles4.length, 4);
  assert.equal(roles4.filter((r) => r === 'wolf').length, 1);
  assert.ok(roles4.includes('seer') && roles4.includes('guard') && roles4.includes('villager'));

  const now = Date.now();
  const gid = db.prepare(`
    INSERT INTO werewolf_games (guildId, channelId, hostId, phase, status, round, createdAt, startedAt, updatedAt)
    VALUES ('g_ww', 'c_ww', 'u1', 'night', 'active', 1, ?, ?, ?)
  `).run(now, now, now).lastInsertRowid;

  const insPlayer = db.prepare('INSERT INTO werewolf_players (gameId, userId, role, alive, joinedAt) VALUES (?, ?, ?, 1, ?)');
  insPlayer.run(gid, 'u1', 'wolf', now);
  insPlayer.run(gid, 'u2', 'seer', now);
  insPlayer.run(gid, 'u3', 'guard', now);
  insPlayer.run(gid, 'u4', 'villager', now);

  const insAct = db.prepare('INSERT INTO werewolf_actions (gameId, round, phase, userId, action, targetId, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)');
  insAct.run(gid, 1, 'night', 'u1', 'kill', 'u4', now);
  insAct.run(gid, 1, 'night', 'u2', 'inspect', 'u1', now);
  insAct.run(gid, 1, 'night', 'u3', 'protect', 'u4', now);

  // Guard protected u4 -> nobody eliminated, advances to Day 1, and Night 1 action history stays for Guard next-night check
  const nightRes = ww.tryResolve(gid);
  assert.ok(nightRes);
  assert.equal(nightRes.eliminated, null);
  assert.equal(nightRes.game.phase, 'day');
  assert.equal(nightRes.game.round, 1);
  const kept = db.prepare("SELECT targetId FROM werewolf_actions WHERE gameId = ? AND round = 1 AND phase = 'night' AND userId = 'u3'").get(gid);
  assert.equal(kept?.targetId, 'u4');

  // Force resolve Day 1 with skip vote -> moves cleanly to Night 2
  insAct.run(gid, 1, 'day', 'u2', 'vote', 'skip', now);
  const dayRes = ww.tryResolve(gid, { force: true });
  assert.ok(dayRes);
  assert.equal(dayRes.eliminated, null);
  assert.equal(dayRes.game.phase, 'night');
  assert.equal(dayRes.game.round, 2);

  const active = ww.getActiveGameInChannel('g_ww', 'c_ww');
  assert.equal(active?.id, gid);
  assert.ok(ww.buildStatusSummary(active).data.title.includes(`#${gid}`));
  assert.ok(ww.buildSetupPanel().components[0].components.length >= 2);
});

test('werewolf 2.0 hỗ trợ Phù Thủy, Thợ Săn bắn kéo, kênh riêng và render đầy đủ ảnh PNG sinh động', async () => {
  const ww = require('../src/services/werewolf');
  const wwArt = require('../src/services/werewolfArt');

  const roles6 = ww.assignRoles(6);
  assert.equal(roles6.length, 6);
  for (const r of ['wolf', 'seer', 'guard', 'witch', 'hunter', 'villager']) {
    assert.ok(roles6.includes(r), `Thiếu vai trò ${r} khi đủ 6 người`);
  }

  const now = Date.now();
  const gid = db.prepare(`
    INSERT INTO werewolf_games (guildId, channelId, gameChannelId, hostId, phase, status, round, createdAt, startedAt, updatedAt)
    VALUES ('g_ww2', 'c_lobby', 'c_private_room', 'u1', 'night', 'active', 1, ?, ?, ?)
  `).run(now, now, now).lastInsertRowid;

  // Tìm game hoạt động từ cả kênh lobby lẫn kênh phòng riêng
  assert.equal(ww.getActiveGameInChannel('g_ww2', 'c_private_room')?.id, gid);

  const insP = db.prepare('INSERT INTO werewolf_players (gameId, userId, role, alive, hunterTargetId, joinedAt) VALUES (?, ?, ?, 1, ?, ?)');
  insP.run(gid, 'u1', 'wolf', null, now);
  insP.run(gid, 'u2', 'seer', null, now);
  insP.run(gid, 'u3', 'guard', null, now);
  insP.run(gid, 'u4', 'witch', null, now);
  insP.run(gid, 'u5', 'hunter', 'u1', now); // Thợ Săn ghim sẵn vào Ma Sói u1
  insP.run(gid, 'u6', 'villager', null, now);

  const insAct = db.prepare('INSERT INTO werewolf_actions (gameId, round, phase, userId, action, targetId, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)');
  insAct.run(gid, 1, 'night', 'u1', 'kill', 'u5', now);   // Sói cắn Thợ Săn u5
  insAct.run(gid, 1, 'night', 'u2', 'inspect', 'u1', now);
  insAct.run(gid, 1, 'night', 'u3', 'protect', 'u6', now);
  insAct.run(gid, 1, 'night', 'u4', 'skip', 'skip', now); // Phù Thủy không cứu

  // Sói giết Thợ Săn u5 -> Thợ Săn kéo theo Sói u1 -> Dân Làng thắng ngay lập tức!
  const res = ww.tryResolve(gid);
  assert.ok(res);
  assert.equal(res.deaths.length, 2);
  assert.equal(res.winner, 'Dân Làng');

  // Kiểm tra render ảnh PNG sinh động
  const pngs = await Promise.all([
    wwArt.renderLobbyBanner({ gameId: gid, hostName: 'HostA', playerCount: 6, playerNames: ['A', 'B', 'C', 'D', 'E', 'F'] }),
    wwArt.renderPhaseBanner({ phase: 'night', round: 1, gameId: gid, aliveCount: 6, deadCount: 0 }),
    wwArt.renderPhaseBanner({ phase: 'day', round: 1, gameId: gid, aliveCount: 5, deadCount: 1 }),
    wwArt.renderRoleCard({ role: 'witch', username: 'WitchPlayer', avatarUrl: null, round: 1, alive: true }),
    wwArt.renderEliminationCard({ username: 'HunterPlayer', avatarUrl: null, role: 'hunter', causeText: 'Bị Ma Sói cắn', round: 1, phase: 'night' }),
    wwArt.renderVictoryBanner({ gameId: gid, winSide: 'Dân Làng', totalPlayers: 6, survivorsCount: 4 })
  ]);
  for (const buf of pngs) {
    assert.ok(Buffer.isBuffer(buf) && buf.length > 3000);
    assert.equal(buf.subarray(0, 4).toString('hex'), '89504e47');
  }
});

test('tinder my-profile chứa đủ nút chỉnh sửa/công khai/tạm ẩn/xoá và chặn xem public nếu chưa công khai', async () => {
  const priv = social.upsertDatingProfile('g_priv', 'u_priv', {
    age: 22,
    bio: 'Hồ sơ riêng tư chưa công khai.',
    lookingFor: 'both',
    nickname: 'SecretUser'
  });
  const fakeUser = { id: 'u_priv', username: 'secret', displayAvatarURL: () => 'https://example.com/a.png' };
  const selfCard = social.profileCardPayload(priv, fakeUser, { mode: 'self' });
  const selfStr = JSON.stringify(selfCard.components[0].toJSON());
  for (const id of ['dating:selfphoto:edit', 'dating:selfphoto:publish', 'dating:selfphoto:toggle', 'dating:likes_btn', 'dating:matches_btn', 'dating:selfphoto:erase_confirm']) {
    assert.ok(selfStr.includes(id), `Thiếu nút ${id}`);
  }

  // Chưa công khai thì public view từ chối hiển thị
  const mockInteraction = { guildId: 'g_priv', user: { id: 'u_other' } };
  const mockClient = { users: { fetch: async () => fakeUser } };
  const blockedPub = await social.photoSlidePayload(mockInteraction, mockClient, 'u_priv', 0, 'public');
  assert.ok(JSON.stringify(blockedPub.components[0].toJSON()).includes('không còn khả dụng'));
});

test('auto welcome dựng embed kênh, ping role Lễ Tân, lấy avatar member, cập nhật tên server và DM chuẩn', () => {
  const welcome = require('../src/services/welcome');
  assert.equal(welcome.DEFAULT_WELCOME_CHANNEL_ID, '1539497707834572800');
  assert.equal(welcome.DEFAULT_WELCOME_ROLE_ID, '1539505224304037999');
  assert.equal(welcome.DEFAULT_RULES_CHANNEL_ID, '1539496701558128680');

  const fakeMember = {
    id: '998877665544332211',
    user: { id: '998877665544332211', username: 'Newbie', displayAvatarURL: () => 'https://example.com/user-avt.png' },
    displayAvatarURL: () => 'https://example.com/user-avt.png',
    guild: { name: 'GZW Community', memberCount: 540, iconURL: () => 'https://example.com/srv-icon.png' }
  };

  const pub = welcome.createWelcomePayload(fakeMember);
  assert.ok(pub.content.includes('<@&1539505224304037999>'));
  assert.ok(pub.content.includes('GZW Community'));
  assert.deepEqual(pub.allowedMentions.roles, ['1539505224304037999']);
  assert.equal(pub.embeds[0].data.thumbnail.url, 'https://example.com/user-avt.png');
  assert.ok(pub.embeds[0].data.title.includes('GZW Community'));
  assert.ok(pub.embeds[0].data.footer.text.includes('Thành viên #540'));

  const preview = welcome.createWelcomePayload(fakeMember, {}, { disablePing: true });
  assert.deepEqual(preview.allowedMentions, { parse: [] });

  const dm = welcome.createWelcomeDmPayload(fakeMember, { bannerBuffer: Buffer.from('png') });
  assert.ok(dm.content.includes('GZW Community'));
  assert.ok(dm.content.includes('https://discord.gg/ZmSHyCZPYt'));
  assert.ok(dm.embeds[0].data.description.includes('<#1539496701558128680>'));
  assert.ok(dm.embeds[0].data.description.includes('<#1568875830552166560>'));
  assert.ok(dm.embeds[0].data.description.includes('<id:customize>'));
  assert.equal(dm.embeds[0].data.image.url, 'attachment://welcome-banner.png');
  assert.equal(dm.files.length, 1);
  assert.equal(dm.embeds[0].data.thumbnail.url, 'https://example.com/user-avt.png');
  assert.equal(welcome.DEFAULT_SHOP_ROLE_CHANNEL_ID, '1568875830552166560');
  assert.equal(welcome.SERVER_INVITE_URL, 'https://discord.gg/ZmSHyCZPYt');
  assert.equal(welcome.WELCOME_OWNER_ID, '1015763488938938388');
});

test('welcomeBanner render ra ảnh PNG hợp lệ màu tím-hồng-đen chứa username và tên server', async () => {
  const { renderWelcomeBanner } = require('../src/services/welcomeBanner');
  const png = await renderWelcomeBanner({
    username: 'TesterVIP',
    serverName: 'GZW Community',
    memberCount: 777,
    avatarUrl: null
  });
  assert.ok(Buffer.isBuffer(png) && png.length > 5000);
  // PNG magic header
  assert.equal(png.subarray(0, 4).toString('hex'), '89504e47');
});

test('/hqmt (welcome-view & welcome-test) chỉ cho phép chủ sở hữu 1015763488938938388 chạy', async () => {
  const hqmtCmd = require('../src/commands/admin/hqmt');

  const replies = [];
  const otherView = {
    user: { id: '111111111111111111', tag: 'Other#0001' },
    channelId: '1',
    guild: null,
    options: { getSubcommand: () => 'welcome-view' },
    reply: async (p) => { replies.push(p); }
  };
  const otherTest = {
    user: { id: '111111111111111111', tag: 'Other#0001' },
    channelId: '1',
    guild: null,
    options: { getSubcommand: () => 'welcome-test' },
    reply: async (p) => { replies.push(p); }
  };

  await hqmtCmd.execute(otherView, null);
  await hqmtCmd.execute(otherTest, null);
  assert.equal(replies.length, 2);
  assert.ok(replies[0].embeds?.[0]?.data?.title?.includes('KHÔNG CÓ QUYỀN'));
  assert.ok(replies[1].embeds?.[0]?.data?.title?.includes('KHÔNG CÓ QUYỀN'));
});

test('help gửi công khai ra kênh, chia danh mục bằng menu và có link lệnh bấm chạy được </cmd:id>', async () => {
  const helpCmd = require('../src/commands/utility/help');
  const fakeClient = {
    user: { username: 'GZW', displayAvatarURL: () => 'https://example.com/bot.png' },
    commands: new Map([
      ['caro', { group: 'Minigame', data: { name: 'caro', description: 'Chơi Caro 3x3' } }],
      ['tinder', { group: 'Cộng đồng', data: { name: 'tinder', description: 'Ghép đôi 18+' } }]
    ]),
    application: {
      commands: {
        cache: new Map([
          ['c1', { name: 'caro', id: '111222333' }],
          ['c2', { name: 'tinder', id: '444555666' }]
        ])
      }
    }
  };

  let sentPayload = null;
  await helpCmd.execute({
    guild: null,
    options: { getString: () => null },
    reply: async (p) => { sentPayload = p; }
  }, fakeClient);

  assert.ok(sentPayload);
  assert.equal(sentPayload.flags, undefined); // Công khai ra kênh, không Ephemeral
  assert.equal(sentPayload.components.length, 3); // Select Menu + Quick Buttons + Server Link Button
  assert.ok(JSON.stringify(sentPayload.embeds[0].toJSON()).includes('</caro:111222333>'));

  const catPayload = helpCmd.buildHelpPayload(fakeClient, null, 'Minigame');
  assert.ok(JSON.stringify(catPayload.embeds[0].toJSON()).includes('</caro:111222333>'));
});

test('autoRecovery nhận diện lỗi hết phiên Discord (session limit), lưu cooldown qua restart và chống spam cảnh báo', () => {
  const ar = require('../src/monitor/autoRecovery');
  const nowMs = Date.parse('2026-12-08T02:00:00.000Z');
  const err = new Error('Not enough sessions remaining to spawn 1 shards; only 0 remaining; resets at 2026-12-08T04:36:09.818Z');

  const parsed = ar.parseSessionLimitError(err, nowMs);
  assert.ok(parsed && parsed.isSessionLimit);
  assert.equal(parsed.rawResetAt, Date.parse('2026-12-08T04:36:09.818Z'));
  assert.ok(parsed.resetAt > parsed.rawResetAt);

  // Lỗi bình thường không bị nhầm là session limit
  assert.equal(ar.parseSessionLimitError(new Error('getaddrinfo ENOTFOUND discord.com'), nowMs), null);

  // Lưu cooldown theo token hash: cùng token vẫn chờ, đổi token mới thì đăng nhập ngay lập tức
  const futureReset = Date.now() + 600_000;
  ar.saveSessionCooldown('token-old-123', futureReset);
  assert.equal(ar.readSessionCooldown('token-old-123'), futureReset);
  assert.equal(ar.readSessionCooldown('token-new-456'), 0);

  // Chỉ cảnh báo 1 lần duy nhất cho mỗi đợt reset (chống spam qua nhiều lần restart)
  assert.equal(ar.shouldAlertSessionLimit('token-old-123', futureReset), true);
  assert.equal(ar.shouldAlertSessionLimit('token-old-123', futureReset), false);

  ar.clearSessionCooldown();
  assert.equal(ar.readSessionCooldown('token-old-123'), 0);
});

test('confession & tinder hỗ trợ cấu hình độc lập (fix lỗi setup), chế độ duyệt và thống kê', () => {
  const gId = `g_soc_setup_${Date.now()}`;
  const s1 = social.saveSocialSettings(gId, { confessionChannelId: 'ch_cfs_only' });
  assert.equal(s1.confessionChannelId, 'ch_cfs_only');
  assert.equal(s1.tinderChannelId, null);

  const s2 = social.saveSocialSettings(gId, { tinderChannelId: 'ch_tinder_only', confessionApproval: true, confessionReviewChannelId: 'ch_rev' });
  assert.equal(s2.confessionChannelId, 'ch_cfs_only');
  assert.equal(s2.tinderChannelId, 'ch_tinder_only');
  assert.equal(s2.confessionApproval, true);
  assert.equal(s2.confessionReviewChannelId, 'ch_rev');

  const cfsCmd = require('../src/commands/community/confession');
  const tinderCmd = require('../src/commands/community/tinder');
  assert.ok(cfsCmd.data.toJSON().options.some((o) => o.name === 'setup'));
  assert.ok(cfsCmd.data.toJSON().options.some((o) => o.name === 'random'));
  assert.ok(tinderCmd.data.toJSON().options.some((o) => o.name === 'setup'));
  assert.ok(tinderCmd.data.toJSON().options.some((o) => o.name === 'stats'));
});

test('tarot đủ 78 lá Rider-Waite, rút hàng ngày, Yes/No, nhật ký và render ảnh PNG trải bài', () => {
  const tarot = require('../src/services/tarot');
  const { renderTarotSpread } = require('../src/services/tarotArt');

  assert.equal(tarot.TAROT_DECK.length, 78);
  assert.equal(tarot.TAROT_DECK.filter((c) => c.arcana === 'major').length, 22);
  assert.equal(tarot.TAROT_DECK.filter((c) => c.arcana === 'minor').length, 56);
  assert.ok(tarot.searchCards('Mặt Trời').length >= 1);

  const gId = `g_tarot_${Date.now()}`;
  const d1 = tarot.drawDailyTarot(gId, 'u_tarot');
  assert.equal(d1.isNew, true);
  assert.equal(d1.rewardCoins, tarot.DAILY_TAROT_REWARD);

  const d2 = tarot.drawDailyTarot(gId, 'u_tarot');
  assert.equal(d2.isNew, false);
  assert.equal(d2.draw.card.id, d1.draw.card.id);

  const draws3 = tarot.drawCards(3, { allowReversed: true }).map((d, i) => ({ ...d, positionLabel: tarot.SPREADS.three.positions[i] }));
  const rid = tarot.saveReading(gId, 'u_tarot', { spread: 'three', question: 'Tuần này thế nào?', draws: draws3 });
  assert.ok(tarot.getReadingById(rid)?.draws.length === 3);
  assert.ok(tarot.getUserTarotStats(gId, 'u_tarot').totalReadings >= 2);

  const png = renderTarotSpread({ title: 'TEST SPREAD', draws: draws3 });
  assert.ok(Buffer.isBuffer(png) && png.length > 4000);
  assert.equal(png.subarray(0, 4).toString('hex'), '89504e47');
});

test('pet RPG đầy đủ chức năng: adopt, care, kick, walk, shop, evolve, gacha, PvE/PvP battle, Dex và PNG card', () => {
  const petSvc = require('../src/services/pet');
  const eco = require('../src/database/economy');
  const { renderPetCard } = require('../src/services/petArt');

  const gId = `g_pet_${Date.now()}`;
  eco.addCoins(gId, 'u_p1', 1000, 'test', 'seed');
  eco.addCoins(gId, 'u_p2', 500, 'test', 'seed');

  const a1 = petSvc.adoptStarter(gId, 'u_p1', 'wolf', 'Fenrir');
  assert.equal(a1.ok, true);
  assert.equal(petSvc.adoptStarter(gId, 'u_p1', 'cat', 'Dup').error, 'ALREADY_HAS_PET');
  petSvc.adoptStarter(gId, 'u_p2', 'dragon', 'Ignis');

  assert.equal(petSvc.feedPet(gId, 'u_p1').ok, true);
  assert.equal(petSvc.playWithPet(gId, 'u_p1').ok, true);
  assert.equal(petSvc.cleanPet(gId, 'u_p1').ok, true);
  assert.equal(petSvc.sleepPet(gId, 'u_p1').ok, true);
  assert.equal(petSvc.petAffection(gId, 'u_p1').ok, true);
  assert.equal(petSvc.kickPetChaos(gId, 'u_p1').ok, true);
  assert.equal(petSvc.walkPet(gId, 'u_p1').ok, true);
  assert.equal(petSvc.trainPet(gId, 'u_p1').ok, true);

  // Mua Đá Tiến Hoá & tiến hoá lên Bậc 2
  assert.equal(petSvc.buyPetItem(gId, 'u_p1', 'evo_stone', 1).ok, true);
  const evo = petSvc.evolvePet(gId, 'u_p1');
  assert.equal(evo.ok, true);
  assert.equal(evo.pet.stage, 2);

  // Gacha Pet mới & đổi Pet đồng hành
  const gacha = petSvc.summonPetGacha(gId, 'u_p1', 'Lucky');
  assert.equal(gacha.ok, true);
  assert.equal(petSvc.getPetCollection(gId, 'u_p1').length, 2);
  assert.equal(petSvc.switchActivePet(gId, 'u_p1', gacha.entry.id).ok, true);
  assert.equal(petSvc.getPetDex(gId, 'u_p1').unlocked >= 1, true);

  // Đánh quái PvE & PvP
  assert.equal(petSvc.battlePve(gId, 'u_p1').ok, true);
  assert.equal(petSvc.battlePvp(gId, 'u_p1', 'u_p2').ok, true);
  assert.ok(petSvc.getPetLeaderboard(gId, 5).length === 2);

  const activePet = petSvc.getActivePet(gId, 'u_p1');
  const cardPng = renderPetCard({ pet: activePet, ownerName: 'Tester' });
  assert.ok(Buffer.isBuffer(cardPng) && cardPng.length > 4000);
  assert.equal(cardPng.subarray(0, 4).toString('hex'), '89504e47');
});

test('loadEvents tự nâng maxListeners để nạp >10 interactionCreate không phát MaxListenersExceededWarning', () => {
  const { EventEmitter } = require('node:events');
  const loadEvents = require('../src/handlers/loadEvents');
  const mockClient = new EventEmitter();
  loadEvents(mockClient);
  const icCount = mockClient.listenerCount('interactionCreate');
  assert.ok(icCount >= 11, `Cần >= 11 interactionCreate listener, nhận ${icCount}`);
  assert.ok(mockClient.getMaxListeners() >= icCount + 10);
});

test('updateAnnouncer dựng banner PNG, lọc nội dung sạch, gửi đúng kênh 1579683145006055474 và không gửi trùng', async () => {
  const upd = require('../src/services/updateAnnouncer');
  const { renderUpdateBanner } = require('../src/services/updateArt');
  const { meta } = require('../src/database/meta');

  assert.equal(upd.DEFAULT_UPDATE_CHANNEL_ID, '1579683145006055474');
  assert.equal(upd.getUpdateChannelId(), '1579683145006055474');

  // Lọc sạch dấu vết kỹ thuật / AI / đường dẫn nội bộ
  const cleaned = upd.sanitizePublicLine('feat(store): Add Claude AI helper in src/services/foo.js (abc1234)');
  assert.ok(!/claude|src\/services|abc1234/i.test(cleaned));

  // Gom commit tự động thành release notes gọn gàng, bỏ qua commit nội bộ
  const autoRel = upd.buildReleaseFromCommits([
    'Merge branch main into Updated-HQMT',
    'test: add unit test [skip-announce]',
    'Add new mini game rewards',
    'Fix crash when opening store panel'
  ]);
  assert.ok(autoRel);
  assert.equal(autoRel.added.length, 1);
  assert.equal(autoRel.fixed.length, 1);

  // Render PNG banner sắc nét
  const latest = upd.getLatestRelease();
  assert.ok(latest && latest.id);
  const png = renderUpdateBanner({
    version: latest.version,
    title: latest.title,
    type: latest.type,
    date: latest.date,
    addedCount: latest.added.length,
    improvedCount: latest.improved.length,
    fixedCount: latest.fixed.length
  });
  assert.ok(Buffer.isBuffer(png) && png.length > 4000);
  assert.equal(png.subarray(0, 4).toString('hex'), '89504e47');

  // Kiểm tra gửi tự động chỉ gửi đúng 1 lần vào kênh 1579683145006055474
  meta.set(upd.META_KEYS.LAST_RELEASE_ID, '');
  const sent = [];
  const mockChannel = {
    id: '1579683145006055474',
    type: 0,
    isTextBased: () => true,
    send: async (payload) => {
      sent.push(payload);
      return { id: 'msg_1', url: 'https://discord.com/channels/1/1579683145006055474/msg_1' };
    }
  };
  const mockClient = {
    user: { username: 'GZW', displayAvatarURL: () => 'https://example.com/a.png' },
    channels: {
      cache: new Map([['1579683145006055474', mockChannel]]),
      fetch: async (id) => (id === '1579683145006055474' ? mockChannel : null)
    }
  };

  const first = await upd.checkAndAnnounceUpdate(mockClient);
  assert.equal(first.status, 'announced_release');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].embeds.length, 1);
  assert.equal(sent[0].files.length, 1);

  const second = await upd.checkAndAnnounceUpdate(mockClient);
  assert.equal(second.status, 'up_to_date');
  assert.equal(sent.length, 1);
});

test('statusServer cung cấp đầy đủ tài nguyên dashboard (.htaccess, styles.css, title-effect.js, app.js) và snapshot liveStats/changelog', () => {
  const statusServer = require('../src/monitor/statusServer');
  const rootDir = path.join(__dirname, '..');

  for (const rel of ['index.html', 'styles.css', 'app.js', 'title-effect.js', '.htaccess', 'src/monitor/public/index.html', 'src/monitor/public/styles.css', 'src/monitor/public/app.js', 'src/monitor/public/title-effect.js']) {
    assert.ok(fs.existsSync(path.join(rootDir, rel)), `Thiếu file dashboard: ${rel}`);
  }

  const fakeClient = {
    user: { id: '123456789012345678', tag: 'GZW#0001', username: 'GZW', displayAvatarURL: () => 'https://example.com/a.png' },
    isReady: () => true,
    ws: { destroyed: false, ping: 42, shards: new Map([[0, { id: 0, status: 0, lastPingTimestamp: Date.now() }]]) },
    guilds: { cache: new Map([['g1', { memberCount: 150, channels: { cache: new Map([['c1', {}]]) }, roles: { cache: new Map([['r1', {}]]) } }]]) },
    commands: new Map([
      ['ping', { group: 'Tiện ích', cooldown: 3, data: { toJSON: () => ({ name: 'ping', description: 'Kiểm tra độ trễ', options: [] }) } }]
    ])
  };

  const snap = statusServer.snapshot(fakeClient, false);
  assert.equal(snap.guilds, 1);
  assert.equal(snap.members, 150);
  assert.equal(snap.commands, 1);
  assert.equal(snap.commandCatalog[0].permission, 'Mọi người');
  assert.ok(Array.isArray(snap.changelog) && snap.changelog.length >= 1);
  assert.ok(snap.liveStats && typeof snap.liveStats.werewolfGames === 'number');
  assert.match(snap.bot.inviteUrl, /discord\.com\/oauth2\/authorize/);
});

test('updateAnnouncer gắn credit chuyên nghiệp <@1015763488938938388> và panelAuth/panelApi quản lý online bảo mật', async () => {
  const upd = require('../src/services/updateAnnouncer');
  const panelAuth = require('../src/monitor/panelAuth');
  const panelApi = require('../src/monitor/panelApi');
  const { EventEmitter } = require('node:events');

  const rootDir = path.join(__dirname, '..');
  assert.ok(fs.existsSync(path.join(rootDir, 'panel.js')));
  assert.ok(fs.existsSync(path.join(rootDir, 'src/monitor/public/panel.js')));
  assert.ok(fs.existsSync(path.join(rootDir, 'update-logs.md')));

  // Kiểm tra credit ping 1015763488938938388 trong payload cập nhật
  const payload = upd.buildUpdatePayload(null, upd.getLatestRelease());
  assert.match(payload.content, /<@1015763488938938388>/);
  assert.ok(payload.allowedMentions.users.includes('1015763488938938388'));

  // Kiểm tra phiên /dashboard và phân quyền server
  const sess = panelAuth.createSession({ userId: '1015763488938938388', username: 'Owner', guildIds: ['111111111111111111'], isSuperAdmin: false });
  assert.ok(sess.token.startsWith('gzw_'));
  const resolved = panelAuth.resolveAdmin({ headers: { authorization: `Bearer ${sess.token}` } });
  assert.equal(resolved.userId, '1015763488938938388');
  assert.equal(panelAuth.canManageGuild(resolved, '111111111111111111'), true);
  assert.equal(panelAuth.canManageGuild(resolved, '222222222222222222'), false);

  // Kiểm tra endpoint /api/manage/me chặn khi không có auth và trả 200 khi có phiên hợp lệ
  const responses = [];
  const captureSend = (_req, _res, code, obj) => responses.push({ code, obj });
  const fakeClient = {
    user: { id: '999999999999999999', setPresence: () => {} },
    guilds: { cache: new Map([['111111111111111111', { id: '111111111111111111', name: 'GZW Test', memberCount: 42, channels: { cache: new Map() }, roles: { cache: new Map() } }]]) }
  };

  await panelApi.handleManageRequest({ method: 'GET', headers: {} }, {}, '/api/manage/me', fakeClient, captureSend);
  assert.equal(responses[0].code, 401);

  await panelApi.handleManageRequest({ method: 'GET', headers: { authorization: `Bearer ${sess.token}` } }, {}, '/api/manage/me', fakeClient, captureSend);
  assert.equal(responses[1].code, 200);
  assert.equal(responses[1].obj.guilds.length, 1);

  // Kiểm tra POST /api/manage/bot/presence
  const postReq = new EventEmitter();
  postReq.method = 'POST';
  postReq.headers = { authorization: `Bearer ${sess.token}` };
  const p = panelApi.handleManageRequest(postReq, {}, '/api/manage/bot/presence', fakeClient, captureSend);
  postReq.emit('data', Buffer.from(JSON.stringify({ status: 'online', activityType: 'watching', activityText: 'GZW Live' })));
  postReq.emit('end');
  await p;
  assert.equal(responses[2].code, 200);
  assert.equal(fakeClient.__customPresenceOverride, true);

  panelAuth.revokeSession(sess.token);
  assert.equal(panelAuth.resolveAdmin({ headers: { authorization: `Bearer ${sess.token}` } }), null);
});

test('instanceLock Standby không giết Leader cùng phiên bản và autoRecovery giới hạn tần suất login bảo vệ 1000 phiên/ngày', async () => {
  const instanceLock = require('../src/monitor/instanceLock');
  const ar = require('../src/monitor/autoRecovery');

  // Giả lập Leader đang sống (dùng chính PID hiện tại ghi vào lock với PID giả không thể kill là process.ppid hoặc kiểm tra cùng codeVersion)
  const tmpLock = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-standby-')), 'bot.lock');
  const ver = 'abc123def456';
  const leader = await instanceLock.acquireInstanceLock(tmpLock, { standbyIfSameCode: true, codeVersion: ver });
  assert.equal(leader.isLeader, true);
  assert.equal(leader.role, 'leader');

  // Giả lập tiến trình Node Leader khác đang sống cùng codeVersion -> worker mới phải vào Standby và KHÔNG giết Leader
  const { spawn } = require('node:child_process');
  const dummyLeader = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 15000)'], { stdio: 'ignore' });
  try {
    fs.writeFileSync(tmpLock, JSON.stringify({ pid: dummyLeader.pid, startedAt: Date.now(), codeVersion: ver }));
    const standby = await instanceLock.acquireInstanceLock(tmpLock, { standbyIfSameCode: true, codeVersion: ver });
    assert.equal(standby.isLeader, false);
    assert.equal(standby.role, 'standby');
    assert.equal(instanceLock.isPidAlive(dummyLeader.pid), true);
  } finally {
    try { dummyLeader.kill('SIGKILL'); } catch { /* bỏ qua */ }
    fs.rmSync(tmpLock, { force: true });
  }

  // Kiểm tra bộ giới hạn login thông minh: giãn mềm tối đa 90s khi còn nhiều phiên, siết chặt khi hạn mức thật <= 100
  ar.clearLoginBudget();
  const base = Date.now();
  assert.equal(ar.checkLoginRateBudget('tok-A', base, { remainingQuota: 900 }).allowed, true);
  ar.recordLoginAttempt('tok-A', base);
  const tooSoon = ar.checkLoginRateBudget('tok-A', base + 3_000, { remainingQuota: 900 });
  assert.equal(tooSoon.allowed, false);
  assert.equal(tooSoon.reason, 'min_gap');

  for (let i = 1; i < ar.MAX_LOGINS_PER_HOUR; i++) {
    ar.recordLoginAttempt('tok-A', base + i * 15_000);
  }
  const softCapped = ar.checkLoginRateBudget('tok-A', base + ar.MAX_LOGINS_PER_HOUR * 15_000, { remainingQuota: 900 });
  assert.equal(softCapped.allowed, false);
  assert.equal(softCapped.reason, 'hourly_cap');
  assert.ok(softCapped.waitMs <= 90_000, `Giãn mềm phải <= 90s khi còn nhiều phiên, nhận ${softCapped.waitMs}`);

  const lowQuotaCapped = ar.checkLoginRateBudget('tok-A', base + ar.MAX_LOGINS_PER_HOUR * 15_000, { remainingQuota: 50 });
  assert.equal(lowQuotaCapped.allowed, false);
  assert.equal(lowQuotaCapped.reason, 'low_quota_cap');

  // Đổi sang token mới -> reset hạn mức ngay lập tức
  assert.equal(ar.checkLoginRateBudget('tok-B-new', base + 1000).allowed, true);
  ar.clearLoginBudget();
});

test('hệ thống /love: độ hợp nhau % cố định đối xứng, kết hôn đầy đủ tính năng và render 2 bộ banner PNG chuẩn', async () => {
  const love = require('../src/services/love');
  const { renderLoveCheckBanner, renderMarriageCard } = require('../src/services/loveArt');

  const gId = `g_love_${Date.now()}`;
  const u1 = '100000000000000001';
  const u2 = '100000000000000002';

  // % hợp nhau phải CỐ ĐỊNH 100% và ĐỐI XỨNG (A,B) == (B,A) qua mọi lần kiểm tra
  const c1 = love.computeLoveCompatibility(gId, u1, u2);
  const c2 = love.computeLoveCompatibility(gId, u2, u1);
  const c3 = love.computeLoveCompatibility(gId, u1, u2);
  assert.equal(c1.percent, c2.percent);
  assert.equal(c1.percent, c3.percent);
  assert.ok(c1.percent >= 0 && c1.percent <= 100);
  assert.equal(love.computeLoveCompatibility(gId, u1, u1).percent, 100);

  // Vòng đời cầu hôn -> kết hôn -> bio -> ảnh -> ghi chú -> tương tác -> bảng xếp hạng -> ly hôn
  const prop = love.createProposal(gId, u1, u2, 'Về chung một nhà nhé!');
  assert.equal(prop.ok, true);
  assert.equal(love.acceptProposal(prop.proposal.id, u1).error, 'NOT_TARGET');
  const acc = love.acceptProposal(prop.proposal.id, u2);
  assert.equal(acc.ok, true);
  const mId = acc.marriage.id;

  assert.equal(love.updateCoupleBio(gId, u1, 'Mãi bên nhau bạn nhé 💖').ok, true);
  assert.equal(love.addCouplePhoto(gId, u1, 'https://example.com/couple.png', 'Kỷ niệm đầu tiên').ok, true);
  assert.equal(love.addCoupleNote(gId, u2, 'Cảm ơn vì luôn ở bên cạnh').ok, true);

  const inter = love.interactWithPartner(gId, u1, 'flower');
  assert.equal(inter.ok, true);
  assert.equal(inter.marriage.intimacy, 25); // 5 (photo) + 5 (note) + 15 (flower)
  assert.equal(love.interactWithPartner(gId, u2, 'hug').error, 'COOLDOWN');
  assert.equal(love.getTopCouples(gId, 5).length, 1);

  // Kiểm tra thời hạn chờ cầu hôn (72 giờ) và độ hợp nhau có đủ badge/chỉ số phụ
  assert.ok(love.PROPOSAL_TTL_MS >= 72 * 3600_000, 'Thời hạn cầu hôn phải >= 72 giờ');
  assert.ok(c1.badge && c1.mind >= 35 && c1.heart >= 35 && c1.destiny >= 35);

  // Render PNG banner Love Check (GZW Soul Sync Đen-Tím-Xanh-Hồng) & Marriage Card (cả 3 tab)
  const checkPng = await renderLoveCheckBanner({
    user1Name: 'Minh',
    user2Name: 'Linh',
    percent: c1.percent,
    mind: c1.mind,
    heart: c1.heart,
    destiny: c1.destiny,
    badge: c1.badge,
    headline: c1.headline
  });
  assert.ok(Buffer.isBuffer(checkPng) && checkPng.length > 4000);
  assert.equal(checkPng.subarray(0, 4).toString('hex'), '89504e47');

  for (const tab of ['home', 'gallery', 'notes']) {
    const cardPng = await renderMarriageCard({
      activeTab: tab,
      partnerA: { displayName: 'Minh', username: 'minh_gzw' },
      partnerB: { displayName: 'Linh', username: 'linh_gzw' },
      marriedDateText: '09/12/2026',
      marriedDays: 10,
      intimacy: 25,
      compatPercent: c1.percent,
      bio: 'Mãi bên nhau bạn nhé',
      notes: [{ authorName: 'Linh', dateText: '09/12/2026', content: 'Cảm ơn vì luôn ở bên cạnh' }]
    });
    assert.ok(Buffer.isBuffer(cardPng) && cardPng.length > 4000, `Banner tab ${tab} phải hợp lệ`);
    assert.equal(cardPng.subarray(0, 4).toString('hex'), '89504e47');
  }

  assert.equal(love.divorceMarriage(mId, u1).ok, true);
  assert.equal(love.getMarriageByUser(gId, u1), null);

  // Kiểm tra nút Đồng ý kết đôi vẫn bấm được qua fallback customId kể cả khi bot sập/restart mất bản ghi proposal
  const recovered = love.acceptProposal(99999999, u2, {
    guildId: gId,
    fromUserId: u1,
    toUserId: u2,
    createdAt: Date.now()
  });
  assert.equal(recovered.ok, true);
  assert.equal(recovered.recovered, true);

  // Kiểm tra gửi DM chúc mừng kết đôi cho CẢ HAI (A và B)
  const { sendWeddingCongratDms } = require('../src/events/loveInteractions');
  const dmSentTo = [];
  const fakeUserObj = (uid) => ({
    id: uid,
    username: `u_${uid.slice(-2)}`,
    displayAvatarURL: () => null,
    send: async (p) => { dmSentTo.push({ uid, embeds: p.embeds.length, files: p.files.length }); }
  });
  const dmClient = {
    user: { username: 'GZW', displayAvatarURL: () => null },
    users: {
      cache: new Map([[u1, fakeUserObj(u1)], [u2, fakeUserObj(u2)]]),
      fetch: async (uid) => fakeUserObj(uid)
    }
  };
  const dmRes = await sendWeddingCongratDms(dmClient, { name: 'GZW Test', members: { cache: new Map(), fetch: async () => null } }, recovered.marriage, checkPng);
  assert.equal(dmRes.sent, 2);
  assert.equal(dmSentTo.length, 2);
  assert.equal(dmSentTo[0].files, 1);

  assert.equal(love.divorceMarriage(recovered.marriage.id, u2).ok, true);
});

test('hệ thống /love action mở rộng 20 hành động yêu thương & render PNG tương ứng', async () => {
  const love = require('../src/services/love');
  const { renderLoveActionBanner } = require('../src/services/loveArt');
  const loveCmd = require('../src/commands/community/love');

  const keys = Object.keys(love.INTERACT_ACTIONS);
  assert.ok(keys.length >= 20);
  const interactSub = loveCmd.data.toJSON().options.find((o) => o.name === 'interact');
  const actOpt = interactSub.options.find((o) => o.name === 'hanh_dong');
  assert.ok(actOpt.choices.length >= 20 && actOpt.choices.length <= 25);

  for (const key of ['hug', 'kiss', 'peck', 'feed', 'poke', 'tickle', 'blush', 'wink', 'sleep', 'loveletter']) {
    const act = love.INTERACT_ACTIONS[key];
    assert.ok(act && act.gifKey);
    const png = await renderLoveActionBanner({
      actionKey: key,
      actionLabel: act.label,
      badge: act.badge,
      actorName: 'Minh',
      targetName: 'Linh',
      gainText: `+${act.gain} ĐIỂM`
    });
    assert.ok(Buffer.isBuffer(png) && png.length > 3000, `Banner action ${key} phải hợp lệ`);
    assert.equal(png.subarray(0, 4).toString('hex'), '89504e47');
  }
});

test('hệ thống /quest thống nhất: ngày/tuần/tháng/năm/cột mốc, không đổi khi restart, đếm lệnh thành viên & tự hồi phục', () => {
  const eco = require('../src/database/economy');
  const questUi = require('../src/services/questUi');
  const questCmd = require('../src/commands/core/quest');

  // Đã gộp vào 1 lệnh /quest duy nhất (xoá /quests cũ)
  assert.equal(fs.existsSync(path.join(__dirname, '..', 'src', 'commands', 'core', 'quests.js')), false);
  const qJson = questCmd.data.toJSON();
  assert.equal(qJson.name, 'quest');
  assert.deepEqual(qJson.options.map((o) => o.name), ['view', 'stats', 'top', 'sync', 'guide']);

  // Period keys cố định theo giờ VN UTC+7 qua mọi lần restart
  const t = Date.UTC(2026, 11, 9, 10, 0, 0); // 17:00 VN 09/12/2026
  assert.equal(eco.periodKey('monthly', t), 202612);
  assert.equal(eco.periodKey('yearly', t), 2026);
  assert.equal(eco.periodKey('lifetime', t), 0);
  assert.equal(eco.periodKey('daily', t), eco.periodKey('daily', t + 60_000));

  // Lọc lệnh thành viên vs lệnh admin/QTV/cấp cao
  assert.equal(questUi.isMemberQuestCommand(require('../src/commands/community/love'), null), true);
  assert.equal(questUi.isMemberQuestCommand(require('../src/commands/utility/ping'), null), true);
  assert.equal(questUi.isMemberQuestCommand(require('../src/commands/management/report'), null), true);
  assert.equal(questUi.isMemberQuestCommand(require('../src/commands/admin/hqmt'), null), false);
  assert.equal(questUi.isMemberQuestCommand(require('../src/commands/admin/antinuke'), null), false);
  assert.equal(questUi.isMemberQuestCommand(require('../src/commands/management/mod'), null), false);
  assert.equal(questUi.isMemberQuestCommand(require('../src/commands/tournament/core-admin'), null), false);
  assert.equal(questUi.isMemberQuestCommand(require('../src/commands/admin/clear'), null), false);
  assert.equal(questUi.isMemberQuestCommand(require('../src/commands/community/tinder'), { options: { getSubcommand: () => 'setup' } }), false);
  assert.equal(questUi.isMemberQuestCommand(require('../src/commands/community/tinder'), { options: { getSubcommand: () => 'discover' } }), true);
  assert.equal(questUi.isMemberQuestCommand(require('../src/commands/community/store'), { options: { getSubcommand: () => 'create' } }), false);
  assert.equal(questUi.isMemberQuestCommand(require('../src/commands/community/store'), { options: { getSubcommand: () => 'open' } }), true);

  // Tiến độ quest + hoàn thành d_cmd + cascade lt_first + không trả thưởng trùng
  const gId = `g_q_${Date.now()}`;
  const uId = 'u_quest_1';
  for (let i = 0; i < 5; i++) eco.progressQuests(gId, uId, 'command', 1, t);
  const st = eco.getQuestStatus(gId, uId, t);
  const dCmd = st.find((q) => q.id === 'd_cmd');
  const ltFirst = st.find((q) => q.id === 'lt_first');
  assert.equal(dCmd.completed, true);
  assert.equal(ltFirst.completed, true);
  const balAfter = eco.getWallet(gId, uId).balance;
  assert.equal(balAfter, dCmd.reward + ltFirst.reward);

  // Tự hồi phục quest voice_min sau restart từ voice_activity_periods
  const local = new Date(t + 7 * 3600000);
  const dayStr = `${local.getUTCFullYear()}-${String(local.getUTCMonth() + 1).padStart(2, '0')}-${String(local.getUTCDate()).padStart(2, '0')}`;
  db.prepare("INSERT INTO voice_activity_periods (guildId, userId, periodType, periodKey, totalMs) VALUES (?, ?, 'day', ?, ?)")
    .run(gId, uId, dayStr, 16 * 60_000);
  const bootRec = eco.recoverQuestsOnBoot(t);
  assert.ok(bootRec.recoveredQuests >= 1);
  const stAfterRec = eco.getQuestStatus(gId, uId, t);
  assert.equal(stAfterRec.find((q) => q.id === 'd_voice').completed, true);
});
