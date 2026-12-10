'use strict';

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
process.env.GZW_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-ticket-')), 'bot.sqlite');

const test = require('node:test');
const assert = require('node:assert/strict');
const { Collection } = require('discord.js');
const commerce = require('../src/services/commerce');
const handler = require('../src/events/commerceInteractions');
const { PING_ROLE_IDS, LOG_CHANNEL_ID, TICKET_TYPES } = require('../src/config/tickets');

let seq = 1000;
const nextId = () => String(++seq);
const json = (payload) => JSON.stringify({
  content: payload.content,
  embeds: (payload.embeds || []).map((e) => e.toJSON?.() || e),
  components: (payload.components || []).map((c) => c.toJSON?.() || c)
});

function setup({ logFails = false } = {}) {
  const guildId = `g-${nextId()}`;
  const dms = new Map();
  const logs = [];
  const channels = new Map();
  const guild = {
    id: guildId,
    name: 'GZW Test',
    roles: { everyone: { id: guildId }, cache: new Map(PING_ROLE_IDS.map((id) => [id, { id, name: `role-${id}` }])) },
    channels: {
      cache: channels,
      fetch: async () => null,
      create: async (options) => {
        const messages = new Collection();
        const overwrites = [];
        const channel = {
          id: nextId(), name: options.name, guild, options, overwrites, sent: [], deleted: false,
          permissionOverwrites: {
            edit: async (id, perms) => { overwrites.push([id, perms]); },
            delete: async () => {}
          },
          send: async (payload) => {
            const message = {
              id: nextId(), createdTimestamp: Date.now(), author: { id: 'bot', username: 'GZW', bot: true },
              content: payload.content || '', embeds: (payload.embeds || []).map((e) => e.toJSON()),
              payload, edit: async (next) => { message.payload = next; }
            };
            messages.set(message.id, message);
            channel.sent.push(message);
            return message;
          },
          say: (user, content) => {
            const id = nextId();
            messages.set(id, { id, createdTimestamp: Date.now(), author: user, content, embeds: [] });
          },
          messages: {
            fetch: async (arg) => (typeof arg === 'string' ? messages.get(arg) : new Collection(arg.before ? [] : messages))
          },
          delete: async () => { channel.deleted = true; }
        };
        channels.set(channel.id, channel);
        return channel;
      }
    },
    members: {
      me: { id: 'bot' },
      cache: new Map(),
      fetch: async (id) => member(id)
    }
  };
  const member = (id, roles = []) => ({
    id, permissions: { has: () => false }, roles: { cache: new Set(roles) }, displayName: id
  });
  const logChannel = {
    guildId,
    isTextBased: () => true,
    send: async (payload) => {
      if (logFails) throw new Error('Missing Permissions');
      logs.push(payload);
    }
  };
  const client = {
    channels: { fetch: async (id) => (id === LOG_CHANNEL_ID ? logChannel : null) },
    users: {
      fetch: async (id) => ({ send: async (payload) => { dms.set(id, payload); } })
    }
  };

  const interact = async (customId, userId, { kind = 'button', channel, roles = [], fields = {}, message } = {}) => {
    const out = { replies: [], modal: null };
    const user = { id: userId, username: userId, bot: false };
    const record = async (payload) => { out.replies.push(payload); };
    const interaction = {
      id: nextId(), customId, guildId, guild, user, channel, channelId: channel?.id, message,
      member: member(userId, roles), memberPermissions: { has: () => false },
      replied: false, deferred: false,
      isButton: () => kind === 'button',
      isModalSubmit: () => kind === 'modal',
      isStringSelectMenu: () => kind === 'select',
      fields: { getTextInputValue: (id) => fields[id] || '' },
      showModal: async (modal) => { out.modal = modal.toJSON(); },
      reply: async (p) => { interaction.replied = true; await record(p); },
      deferReply: async () => { interaction.deferred = true; },
      editReply: record,
      update: record
    };
    await handler.execute(interaction, client);
    return out;
  };

  return { guildId, guild, client, dms, logs, channels, interact };
}

const FORMS = {
  buy: { product: 'VPS Pro', service_name: 'gzw-01', note: 'Ubuntu' },
  partner: { representative: '@boss', server_link: 'https://discord.gg/abc', server_name: 'Hội Game Thủ' },
  support: { subject: 'Báo lỗi', detail: 'Lệnh <script> không chạy @everyone' }
};

test('panel có 3 nút và mỗi nút hiện form riêng', async () => {
  const env = setup();
  const panel = commerce.buildStorefrontPayload(env.guildId, null);
  const ids = panel.components[0].toJSON().components.map((c) => c.custom_id);
  assert.deepEqual(ids, ['store:open:buy', 'store:open:partner', 'store:open:support']);

  for (const [key, type] of Object.entries(TICKET_TYPES)) {
    const { modal } = await env.interact(`store:open:${key}`, 'u1');
    assert.deepEqual(modal.components.map((r) => r.components[0].custom_id), type.fields.map((f) => f.id));
  }
  // Nút trên panel cũ vẫn dùng được
  assert.ok((await env.interact('store:contact', 'u1')).modal.custom_id.startsWith('store:modal_open:support'));
  assert.ok((await env.interact('store:buy:VPS', 'u1')).modal.custom_id.startsWith('store:modal_open:buy:VPS'));
});

test('một người mở được cả 3 loại ticket, ticket ghi nội dung form và ping đúng', async () => {
  const env = setup();
  for (const key of Object.keys(TICKET_TYPES)) {
    await env.interact(`store:modal_open:${key}:`, 'opener', { kind: 'modal', fields: FORMS[key] });
  }
  const channels = [...env.channels.values()];
  assert.equal(channels.length, 3);
  const [buy, partner] = channels;

  const card = partner.sent[0].payload;
  assert.equal(card.content, `<@&${PING_ROLE_IDS[0]}> <@&${PING_ROLE_IDS[1]}> <@opener>`);
  assert.deepEqual(card.allowedMentions, { roles: PING_ROLE_IDS, users: ['opener'] });
  for (const value of Object.values(FORMS.partner)) assert.ok(json(card).includes(value));
  for (const roleId of PING_ROLE_IDS) assert.ok(partner.options.permissionOverwrites.some((o) => o.id === roleId));

  assert.ok(json(buy.sent[1].payload).includes('store:plan:'), 'ticket mua hàng có menu chọn gói');
  assert.equal(commerce.listRecentOrders(env.guildId).length, 1, 'partner/hỗ trợ không lẫn vào danh sách đơn mua');
});

test('đóng ticket: log kèm transcript, DM người mở + staff nhận, không đóng trùng', async () => {
  const env = setup();
  await env.interact('store:modal_open:support:', 'opener', { kind: 'modal', fields: FORMS.support });
  const channel = [...env.channels.values()][0];
  const { orderId } = commerce.getTicketByChannel(channel.id);
  const roles = [PING_ROLE_IDS[1]];

  await env.interact(`store:claim:${orderId}`, 'staff', { channel, roles, message: channel.sent[0] });
  assert.equal(commerce.getTicketByChannel(channel.id).claimedBy, 'staff');
  channel.say({ id: 'opener', username: 'opener' }, 'xin chào <b>BQT</b>');

  const denied = await env.interact(`store:ticket_close:${orderId}`, 'other-staff', { channel, roles });
  assert.ok(denied.replies[0].content.includes('phụ trách'));
  const stranger = await env.interact(`store:ticket_close:${orderId}`, 'stranger', { channel });
  assert.ok(stranger.replies[0].content.includes('Chỉ Staff'));

  const asked = await env.interact(`store:ticket_reason:${orderId}`, 'opener', { channel });
  assert.equal(asked.modal.custom_id, `store:modal_close:${orderId}`);

  env.logs.length = 0;
  await env.interact(`store:modal_close:${orderId}`, 'staff', { kind: 'modal', channel, roles, fields: { reason: 'Đã xử lý xong' } });
  const ticket = commerce.getTicketByChannel(channel.id);
  assert.equal(ticket.status, 'CLOSED');
  assert.equal(ticket.logged, 1);

  const log = env.logs.find((l) => l.files?.length);
  const html = log.files[0].attachment.toString('utf8');
  assert.ok(html.includes('xin chào &lt;b&gt;BQT&lt;/b&gt;'), 'transcript có đoạn chat và đã escape HTML');
  assert.ok(!html.includes('<script>'));
  for (const piece of ['<@opener>', '<@staff>', 'Đã xử lý xong']) assert.ok(json(log).includes(piece));
  assert.deepEqual([...env.dms.keys()].sort(), ['opener', 'staff']);
  assert.equal(env.dms.get('opener').files.length, 1);

  const sent = env.logs.length;
  await env.interact(`store:ticket_close:${orderId}`, 'staff', { channel, roles });
  assert.equal(env.logs.length, sent);

  await env.interact(`store:ticket_reopen:${orderId}`, 'staff', { channel, roles });
  assert.equal(commerce.getTicketByChannel(channel.id).status, 'OPEN');
});

test('không xoá kênh khi chưa lưu được transcript', async () => {
  const env = setup({ logFails: true });
  const original = console.error;
  console.error = () => {};
  try {
    await env.interact('store:modal_open:support:', 'opener', { kind: 'modal', fields: FORMS.support });
    const channel = [...env.channels.values()][0];
    const { orderId } = commerce.getTicketByChannel(channel.id);
    const res = await env.interact(`store:ticket_delete:${orderId}`, 'staff', { channel, roles: [PING_ROLE_IDS[0]] });
    assert.ok(res.replies.at(-1).content.includes('chưa xoá'));
    assert.equal(commerce.getTicketByChannel(channel.id).status, 'CLOSED');
  } finally {
    console.error = original;
  }
});
