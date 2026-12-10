'use strict';

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

process.env.GZW_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-quote-')), 'bot.sqlite');
process.env.ERROR_WEBHOOK_URL = '';
process.env.BACKUP_WEBHOOK_URL = '';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Collection, PermissionsBitField } = require('discord.js');
const quote = require('../src/services/quote');
const art = require('../src/services/quoteArt');
const social = require('../src/commands/community/social');

// Không gọi mạng thật: avatar/emoji tải thất bại thì thẻ dùng chữ cái đầu.
global.fetch = async () => ({ ok: false });

const BOT = '999999999999999999';
const client = { user: { id: BOT, username: 'GZW Bot', displayAvatarURL: () => 'https://example.com/bot.png' } };
const user = (id, name) => ({ id, username: name, globalName: name, bot: false, displayAvatarURL: () => `https://example.com/${id}.png` });
const author = user('111111111111111111', 'dylan');
const quoter = user('222222222222222222', 'hg');
const guild = {
  id: 'g1',
  client,
  members: { cache: new Collection(), fetch: async () => null, me: { roles: { botRole: { id: '555555555555555555' } } } },
  roles: { cache: new Collection() },
  channels: { cache: new Collection() }
};

function component(action, card, who, extra = {}) {
  const log = [];
  return {
    log,
    customId: `quote:${action}:${card.id}`,
    message: { id: card.messageId },
    user: who,
    client,
    memberPermissions: new PermissionsBitField(),
    reply: async (p) => log.push(['reply', p]),
    deferReply: async () => log.push(['deferReply']),
    deferUpdate: async () => log.push(['deferUpdate']),
    editReply: async (p) => log.push(['editReply', p]),
    deleteReply: async () => log.push(['deleteReply']),
    ...extra
  };
}

test('parseTrigger chỉ nhận tag bot kèm từ khoá style', () => {
  assert.deepEqual(quote.parseTrigger(`<@${BOT}>`, BOT), {});
  assert.deepEqual(quote.parseTrigger(`<@!${BOT}> quote sakura script`, BOT), { theme: 'sakura', font: 'script' });
  assert.deepEqual(quote.parseTrigger('<@&555>', BOT, '555'), {});
  assert.equal(quote.parseTrigger(`<@${BOT}> bật nhạc giúp mình`, BOT), null);
  assert.equal(quote.parseTrigger('<@123> quote', BOT), null);
});

test('cleanText ẩn spoiler, đổi mention và cắt nội dung quá dài', () => {
  const out = quote.cleanText('**hi** <@111111111111111111> ||bí mật|| <:pog:123456789012345678>', {
    guild: { ...guild, members: { cache: new Collection([['111111111111111111', { displayName: 'nemuri' }]]) } }
  });
  assert.equal(out, 'hi @nemuri ▮▮▮ <:pog:123456789012345678>');
  assert.equal(quote.cleanText('x'.repeat(900)).length, quote.MAX_TEXT);
});

test('mọi font và màu đều vẽ được; danh sách vừa giới hạn Discord', async () => {
  assert.ok(Object.keys(art.FONTS).length <= 25 && Object.keys(art.THEMES).length <= 25);
  for (const font of Object.keys(art.FONTS)) {
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'src', 'assets', 'fonts', art.FONTS[font].file)), font);
    assert.ok(art.textWidth('Đường về', font, 40) > 40, font);
    const { lines } = art.fitText('Một câu nói khá dài để kiểm tra xuống dòng '.repeat(6), font, 500, 330);
    assert.ok(lines.every((l) => l.width <= 520), font);
  }
  const png = await art.renderQuoteCard({ text: 'Xin chào 😂 \u0001<&>', name: 'A & B', username: 'ab' });
  assert.equal(png.subarray(0, 4).toString('hex'), '89504e47');
});

test('reply + tag bot tạo quote; nút/menu đổi style, chặn người ngoài, gỡ được', async () => {
  const replies = [];
  const source = { content: 'sao k dùng bot cho ticket?', author, guild, url: 'https://discord.com/channels/1/2/3', mentions: { users: new Collection() } };
  const handled = await quote.handleMention({
    content: `<@${BOT}> aurora`,
    reference: { messageId: '3' },
    author: quoter,
    guild,
    client,
    channel: { permissionsFor: () => new PermissionsBitField(PermissionsBitField.All), sendTyping: async () => {} },
    fetchReference: async () => source,
    reply: async (p) => { replies.push(p); return { id: 'm1', channelId: 'c1' }; }
  });
  assert.equal(handled, true);
  assert.equal(replies.length, 1);
  const rows = replies[0].components.map((r) => r.toJSON());
  assert.equal(rows.length, 4);
  assert.equal(replies[0].files.length, 1);

  const id = Number(rows[0].components[0].custom_id.split(':')[2]);
  let card = quote.getCard(id);
  assert.equal(card.data.style.theme, 'aurora');
  assert.equal(card.messageId, 'm1');

  const stranger = component('bold', card, user('333333333333333333', 'x'));
  await quote.handleComponent(stranger);
  assert.equal(stranger.log[0][0], 'reply');
  assert.equal(quote.getCard(id).data.style.bold, false);

  await quote.handleComponent(component('bold', card, quoter));
  await quote.handleComponent(component('font', card, author, { values: ['dela'] }));
  card = quote.getCard(id);
  assert.equal(card.data.style.bold, true);
  assert.equal(card.data.style.font, 'dela');

  const gif = component('gif', card, user('333333333333333333', 'x'));
  await quote.handleComponent(gif);
  const sent = gif.log.at(-1)[1];
  assert.equal(sent.files[0].attachment.subarray(0, 3).toString(), 'GIF');

  const del = component('delete', card, author);
  await quote.handleComponent(del);
  assert.deepEqual(del.log.map((l) => l[0]), ['deferUpdate', 'deleteReply']);
  assert.equal(quote.getCard(id), null);
});

test('/social quote với nội dung tự nhập đứng tên chính người gọi', async () => {
  const out = [];
  const values = { 'noi-dung': 'Ngủ sớm đi', font: 'pacifico' };
  await social.execute({
    guildId: 'g1',
    guild,
    user: quoter,
    options: { getSubcommand: () => 'quote', getString: (n) => values[n] ?? null },
    reply: async (p) => out.push(['reply', p]),
    deferReply: async () => out.push(['defer']),
    editReply: async (p) => { out.push(['edit', p]); return { id: 'm2', channelId: 'c1' }; }
  }, client);
  assert.deepEqual(out.map((o) => o[0]), ['defer', 'edit']);
  const id = Number(out[1][1].components[0].toJSON().components[0].custom_id.split(':')[2]);
  const card = quote.getCard(id);
  assert.equal(card.authorId, quoter.id);
  assert.equal(card.data.style.font, 'pacifico');
});
