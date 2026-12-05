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
  const boss = exp.maybeSpawnBoss('g_exp', 'mist_forest', 'u_exp');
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
