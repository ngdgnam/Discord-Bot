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

test('Sự kiện Giáng Sinh /christmas: Advent + Điểm danh bù 01/12-hôm nay, Cây Thông PNG, Thiệp PNG, Ném Tuyết, Secret Santa & Gacha', () => {
  // Giả lập thời điểm 13/12/2026 giờ VN: chỉ mới mở ngày 13, còn khuyết 01..12
  const dec13Vn = Date.UTC(2026, 11, 13, 4, 0, 0); // 11:00 UTC+7 ngày 13/12/2026
  const adv13 = xmas.claimAdventDay(GID, U1, 13, dec13Vn);
  assert.equal(adv13.ok, true);
  assert.equal(xmas.claimAdventDay(GID, U1, 13, dec13Vn).error, 'ALREADY_CLAIMED');

  const stBefore = xmas.getAdventState(GID, U1, dec13Vn);
  assert.equal(stBefore.missingDays.length, 12, 'khuyết 12 ngày từ 01/12 -> 12/12');

  const catchUp = xmas.claimAllAdventDays(GID, U1, dec13Vn);
  assert.equal(catchUp.ok, true);
  assert.equal(catchUp.claimedDays.length, 12);
  assert.deepEqual(catchUp.claimedDays, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.equal(catchUp.claimedCount, 13);
  assert.equal(xmas.claimAllAdventDays(GID, U1, dec13Vn).error, 'NOTHING_TO_CLAIM');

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
  assert.ok(latest.version.startsWith('v2.'));
  assert.equal(latest.author, 'HQMT • GZW Team');
  const payload = announcer.buildUpdatePayload(null, latest);
  assert.ok(payload.content.includes('1580871264720125952'));
  assert.equal(payload.embeds.length, 1);
});

test('GZW Theme Sync, Main Chat 1539497707834572800 Guard, Christmas Fixed Panel & Giveaway Self-Healing', () => {
  const { EmbedBuilder } = require('discord.js');
  const theme = require('../src/services/theme');
  const interactionHandler = require('../src/events/interactionCreate');
  const giveaways = require('../src/services/giveaways');
  const christmasCmd = require('../src/commands/fun/christmas');
  const summaryCmd = require('../src/commands/utility/summary');
  const clearCmd = require('../src/commands/admin/clear');

  // 1) GZW Theme: chống lặp "GZW • GZW ..." và tự động chuẩn hoá Embed thô
  assert.equal(theme.formatGzwAuthorName('GZW', 'GZW Kosmos'), 'GZW • Kosmos');
  assert.equal(theme.formatGzwAuthorName('GZW', 'GZW • Advent Calendar'), 'GZW • Advent Calendar');
  const rawStyled = theme.styleEmbedAsGzw(
    { user: { username: 'GZW', displayAvatarURL: () => 'https://cdn.example/bot.png' } },
    new EmbedBuilder().setTitle('Test Raw Embed'),
    { section: 'Tiện ích' }
  ).toJSON();
  assert.equal(rawStyled.color, theme.GZW_COLORS.primary);
  assert.equal(rawStyled.author.name, 'GZW • Tiện ích');
  assert.ok(rawStyled.footer.text.includes('GZW'));

  // 2) Main Chat 1539497707834572800 Guard: chặn cả member lẫn Admin (trừ /summary & ID 1015763488938938388), không lộ ID
  const mainCh = '1539497707834572800';
  const otherCh = '1599999999999999999';
  assert.equal(interactionHandler.isBlockedInMainChat(christmasCmd, { channelId: mainCh, user: { id: 'admin_999' } }), true);
  assert.equal(interactionHandler.isBlockedInMainChat(summaryCmd, { channelId: mainCh, user: { id: 'member_111' } }), false);
  assert.equal(interactionHandler.isBlockedInMainChat(clearCmd, { channelId: mainCh, user: { id: 'admin_999' } }), false);
  assert.equal(interactionHandler.isBlockedInMainChat(christmasCmd, { channelId: mainCh, user: { id: '1015763488938938388' } }), false);
  assert.equal(interactionHandler.isBlockedInMainChat(christmasCmd, { channelId: otherCh, user: { id: 'member_111' } }), false);

  const blockedEmbedJson = JSON.stringify(interactionHandler.buildMainChatRestrictedEmbed(null, 'christmas').toJSON());
  assert.equal(blockedEmbedJson.includes('1015763488938938388'), false, 'tuyệt đối không lộ ID ngoại lệ');

  // 3) Christmas Fixed Channel Panel (/christmas panel)
  xmas.savePanel(GID, 'ch_xmas_panel', 'msg_xmas_panel');
  assert.equal(xmas.getPanel(GID).channelId, 'ch_xmas_panel');
  const panelPayload = xmas.buildFixedPanelPayload(null, { id: GID, name: 'GZW Kosmos' });
  assert.equal(panelPayload.embeds.length, 1);
  assert.equal(panelPayload.components[0].components.length, 4);
  assert.equal(xmas.removePanel(GID), true);

  // 4) Giveaway Redesign + Self-Healing từ tin nhắn đang chạy (ví dụ ID #3 300k OwO)
  const gwTestId = 100000 + Math.floor(Math.random() * 900000);
  const futureSec = Math.floor((Date.now() + 86_400_000) / 1000);
  const recovered = giveaways.recoverGiveawayFromMessage({
    id: 'msg_gw_333',
    channelId: 'ch_gw_1',
    content: '🎉 **__Giveaway đang diễn ra__** 🎉',
    createdTimestamp: Date.now(),
    embeds: [{
      title: '🎁 300k OwO',
      description: `🔮 **Thời gian :** <t:${futureSec}:R>\n🔮 **Tổ chức bởi :** <@1015763488938938388>\n🔮 **Số người thắng :** \`1\` người`
    }]
  }, gwTestId, GID);
  assert.ok(recovered);
  assert.equal(recovered.prize, '300k OwO');
  assert.equal(recovered.winners, 1);

  const gwMsg = giveaways.buildMessage(recovered, false, { guild: { name: 'GZW Kosmos' } });
  assert.equal(gwMsg.components[0].components[0].data.custom_id, `gw_join_${gwTestId}`, 'giữ nguyên customId gw_join_<id>');
  const dmCard = giveaways.buildJoinDmPayload(null, { name: 'GZW Kosmos' }, recovered, {
    messageUrl: 'https://discord.com/channels/1/2/3',
    totalEntries: 2
  });
  assert.equal(dmCard.embeds.length, 1);
  assert.equal(dmCard.components.length, 1);
});

test('v2.27.0: Bản quyền HQMT • GZW Team, chống treo Dashboard & toàn bộ hệ thống mới (Tài Xỉu, Lì Xì, Bói Bài Tây, Lời Nhắn Chờ, Góp Từ, Tủ Đồ)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const nm = require('../src/services/nekoMaySystems');

  // 1) Bản quyền HQMT • GZW Team & Dashboard chống treo Cloudflare Rocket Loader
  const root = path.join(__dirname, '..');
  assert.ok(fs.readFileSync(path.join(root, 'LICENSE'), 'utf8').includes('HQMT • GZW Team'));
  assert.equal(require('../package.json').author, 'HQMT • GZW Team');
  const html = fs.readFileSync(path.join(root, 'src', 'monitor', 'public', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'src', 'monitor', 'public', 'styles.css'), 'utf8');
  assert.ok(html.includes('HQMT • GZW Team') || html.includes('HQMT - GZW Team'));
  assert.ok(html.includes('data-cfasync="false"'), 'ngăn Cloudflare Rocket Loader chặn app.js');
  assert.ok(css.includes('gzwLoaderFailsafe'), 'có CSS failsafe tự tắt loader');

  // 2) Tài Xỉu & Lì Xì
  const tx = nm.rollTaiXiu(GID, 'tai');
  assert.equal(tx.dice.length, 3);
  assert.ok(tx.sum >= 3 && tx.sum <= 18);
  const envPackets = nm.splitLuckyEnvelopes(1000, 5);
  assert.equal(envPackets.length, 5);
  assert.equal(envPackets.reduce((a, b) => a + b, 0), 1000);

  // 3) Bói Bài Tây, Bói Hợp, Bói Vui
  const bbt = nm.drawBoiBaiTay(32);
  assert.equal(bbt.picked.length, 3);
  const bh = nm.computeBoiHop({ id: '111' }, { id: '222' });
  assert.ok(bh.total >= 45 && bh.total <= 100);
  const bv = nm.drawBoiVui(GID, U1);
  assert.equal(bv.alreadyClaimed, false);
  assert.equal(nm.drawBoiVui(GID, U1).alreadyClaimed, true);

  // 4) Ăn Gì, Thơ, GIF, Lời nhắn chờ khi online, Quên đi, Góp từ Nối Từ, Tủ đồ Bot
  assert.ok(nm.pickAnGi('trua').name);
  assert.ok(nm.composePoem('thathinh').length > 10);
  assert.ok(nm.pickCuteGif('hug').url.startsWith('https://'));

  assert.equal(nm.queueOnlineNote(GID, U1, U2, 'Online nhớ vào voice nhé!').ok, true);
  const popped = nm.popOnlineNotesForUser(GID, U2);
  assert.equal(popped.length, 1);
  assert.equal(nm.popOnlineNotesForUser(GID, U2).length, 0);

  const propId = nm.createNoituProposal(GID, 'ánh trăng', U1);
  assert.ok(nm.getNoituProposal(propId));
  nm.resolveNoituProposal(propId, 'approved', U2);
  assert.equal(nm.getNoituProposal(propId).status, 'approved');

  const wId = nm.addWardrobeImage('avatar', 'https://cdn.example/av.png', 'Noel', U1);
  assert.ok(nm.listWardrobe('avatar').some((x) => x.id === wId));
  assert.equal(nm.removeWardrobeImage(wId), true);
  assert.equal(typeof nm.forgetUserPersonalData(GID, U1), 'number');
});

test('Christmas v3.0 upgrade: Snow Boss Raid, Naughty-Nice, Sleigh Race & Wish Wall', () => {
  const G = `g-xmas-v3-${Date.now()}`;
  const P1 = 'u-x1';
  const P2 = 'u-x2';

  // 1) Snow Boss Co-op Raid
  const boss = xmas.ensureBoss(G);
  assert.equal(boss.tier, 1);
  assert.equal(boss.hp, 350);
  const atk = xmas.attackBoss(G, P1, 'snowball');
  assert.equal(atk.ok, true);
  assert.ok(atk.dmg >= 15);
  assert.ok(atk.boss.hp < 350);
  const buff = xmas.attackBoss(G, P2, 'buff');
  assert.equal(buff.ok, true);
  assert.equal(buff.boss.buffActive, 1);

  // 2) Naughty or Nice
  const nn = xmas.evaluateNaughtyNice(G, P1);
  assert.ok(nn.niceScore >= 5 && nn.niceScore <= 100);
  assert.ok(nn.verdict.length > 10);

  // 3) Reindeer Sleigh Race
  const race = xmas.runSleighRace(G, P1, 'rudolph', 0);
  assert.equal(race.ok, true);
  assert.equal(race.tracks.length, 4);

  // 4) Wish Wall + Blessing
  const wRes = xmas.createWish(G, P1, 'Chúc cả server GZW Giáng Sinh vui vẻ!');
  assert.equal(wRes.ok, true);
  const selfBless = xmas.blessWish(G, wRes.wish.id, P1);
  assert.equal(selfBless.ok, false);
  const bRes = xmas.blessWish(G, wRes.wish.id, P2);
  assert.equal(bRes.ok, true);
  assert.equal(bRes.wish.blessCount, 1);
});
