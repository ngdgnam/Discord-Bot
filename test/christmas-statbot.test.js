'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { fetchGuildMembersSafe, parseRetryAfterMs } = require('../src/services/memberFetch');
const xmas = require('../src/services/christmas');
const statbot = require('../src/services/statbot');
const cPro = require('../src/services/confessionPro');
const party = require('../src/services/partyGames');
const globalChat = require('../src/services/globalChat');
const announcer = require('../src/services/updateAnnouncer');

const GID = `g_xmas_${Date.now()}`;
const U1 = 'u_xmas_1';
const U2 = 'u_xmas_2';

test('memberFetch gộp các lệnh fetch trùng lặp và xử lý êm lỗi Opcode 8 rate limit', async () => {
  assert.equal(parseRetryAfterMs(new Error('Request with opcode 8 was rate limited. Retry after 27.669 seconds.')), 27669);

  let calls = 0;
  const fakeGuild = {
    id: `g_mf_${Date.now()}`,
    memberCount: 100,
    members: {
      cache: new Map(),
      fetch: async () => {
        calls += 1;
        await new Promise((r) => setTimeout(r, 25));
      }
    }
  };
  const [r1, r2] = await Promise.all([
    fetchGuildMembersSafe(fakeGuild, { force: true }),
    fetchGuildMembersSafe(fakeGuild, { force: true })
  ]);
  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true);
  assert.equal(calls, 1, 'chỉ gọi Opcode 8 đúng 1 lần khi chạy song song');

  const rlGuild = {
    id: `g_rl_${Date.now()}`,
    memberCount: 50,
    members: {
      cache: new Map(),
      fetch: async () => { throw new Error('Request with opcode 8 was rate limited. Retry after 12.5 seconds.'); }
    }
  };
  const rlRes = await fetchGuildMembersSafe(rlGuild, { force: true });
  assert.equal(rlRes.ok, false);
  assert.equal(rlRes.rateLimited, true);
  assert.ok(rlRes.retryMs >= 12500);
});

test('Sự kiện Giáng Sinh /christmas: Advent, Cây Thông PNG, Thiệp PNG, Ném Tuyết, Secret Santa & Gacha', () => {
  const adv = xmas.claimAdventDay(GID, U1, 1);
  assert.equal(adv.ok, true);
  assert.equal(xmas.claimAdventDay(GID, U1, 1).error, 'ALREADY_CLAIMED');

  const dec = xmas.decorateTree(GID, U1, 'bauble');
  assert.equal(dec.ok, true);
  const treePng = xmas.renderTreePng(dec.tree, 'GZW Kosmos');
  if (treePng) assert.ok(Buffer.isBuffer(treePng) && treePng.length > 500);

  const cardPng = xmas.renderGreetingCardPng({ fromName: 'HG', toName: 'NgocHan', message: 'Giáng sinh vui vẻ!', candyGift: 15 });
  if (cardPng) assert.ok(Buffer.isBuffer(cardPng) && cardPng.length > 500);

  const sb = xmas.throwSnowball(GID, U1, U2);
  assert.equal(sb.ok, true);

  const gacha = xmas.openStocking(GID, U1);
  assert.equal(gacha.ok, true);

  xmas.joinSecretSanta(GID, U1, 'Thích kẹo gậy');
  xmas.joinSecretSanta(GID, U2, 'Thích tuần lộc');
  const drawn = xmas.drawSecretSantaPairs(GID);
  assert.equal(drawn.ok, true);
  assert.equal(drawn.pairs.length, 2);
});

test('Statbot Analytics: ghi nhận tin nhắn, emoji, privacy, filter & vẽ biểu đồ PNG', () => {
  statbot.recordMessage({
    guild: { id: GID },
    channelId: 'ch_stat_1',
    author: { id: U1, bot: false },
    content: 'Chào mừng Noel <:gzw_star:1580000000000000001>!'
  });

  const ov = statbot.getServerOverview(GID, 7);
  assert.equal(ov.totalMessages, 1);
  assert.equal(statbot.getTopEmojis(GID).length, 1);

  const png = statbot.renderStatsChartPng({
    title: 'GZW Analytics Test',
    subtitle: '7 ngày',
    series: ov.series
  });
  if (png) assert.ok(Buffer.isBuffer(png) && png.length > 500);

  assert.equal(statbot.togglePrivacy(GID, U1), true);
  assert.equal(statbot.isUserPrivate(GID, U1), true);
});

test('Confession Pro, Party Games BXH, Global Chat & Thông báo bù v2.25.0 hoạt động chuẩn', () => {
  cPro.banUser(GID, U2, U1, 'Spam');
  assert.equal(cPro.isBanned(GID, U2), true);
  assert.equal(cPro.unbanUser(GID, U2), true);
  assert.equal(cPro.isBanned(GID, U2), false);

  party.recordPartyResult(GID, U1, 'baigaugau', true, 15, 60);
  const top = party.getPartyLeaderboard(GID);
  assert.equal(top.length, 1);
  assert.equal(top[0].wins, 1);

  const reg = globalChat.registerChannel({ id: GID, name: 'GZW Test' }, 'ch_global', U1, false);
  assert.equal(reg.ok, true);
  assert.equal(reg.status, 'pending');
  const approved = globalChat.decideGuild(GID, true, 'owner_1');
  assert.equal(approved.status, 'approved');

  const latest = announcer.getLatestRelease();
  assert.equal(latest.version, 'v2.25.0');
  const payload = announcer.buildUpdatePayload(null, latest);
  assert.ok(payload.content.includes('1580871264720125952'));
  assert.equal(payload.embeds.length, 1);
});
