'use strict';

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const test = require('node:test');
const assert = require('node:assert/strict');
const { AuditLogEvent } = require('discord.js');

process.env.GZW_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-audit-')), 'bot.sqlite');
process.env.ERROR_WEBHOOK_URL = '';
process.env.BACKUP_WEBHOOK_URL = '';

const serverLogs = require('../src/services/serverLogs');

test('serverLogs: buildAuditEntryEmbed formats emoji updates and bot executors', () => {
  const fakeClient = { user: { username: 'GZW', displayAvatarURL: () => null } };
  const entry = {
    id: '999888777',
    action: AuditLogEvent.EmojiUpdate,
    executor: { id: '123456', tag: 'OtherBot#0001', username: 'OtherBot', bot: true, displayAvatarURL: () => null },
    target: { id: '654321', name: 'gzw_LustDcvng' },
    changes: [{ key: 'name', old: 'old_name', new: 'gzw_LustDcvng' }],
    reason: 'Đồng bộ emoji'
  };

  const embed = serverLogs.buildAuditEntryEmbed(fakeClient, entry);
  assert.equal(embed.data.title, '✏️ Cập nhật Emoji');
  const fields = embed.data.fields;
  assert.ok(fields.some((f) => f.name === 'Người thực hiện' && f.value.includes('🤖')));
  assert.ok(fields.some((f) => f.name === 'Đối tượng' && f.value.includes('gzw_LustDcvng')));
  assert.ok(fields.some((f) => f.name === 'Thay đổi (Audit Log)' && f.value.includes('old_name') && f.value.includes('gzw_LustDcvng')));
  assert.ok(fields.some((f) => f.name === 'Lý do' && f.value.includes('Đồng bộ emoji')));
});

test('serverLogs: deduplicates rich gateway events while keeping non-covered Audit Log actions', () => {
  assert.equal(serverLogs.DEDUPED_AUDIT_ACTIONS.has(AuditLogEvent.ChannelUpdate), true);
  assert.equal(serverLogs.DEDUPED_AUDIT_ACTIONS.has(AuditLogEvent.RoleUpdate), true);
  assert.equal(serverLogs.DEDUPED_AUDIT_ACTIONS.has(AuditLogEvent.MemberRoleUpdate), true);

  assert.equal(serverLogs.DEDUPED_AUDIT_ACTIONS.has(AuditLogEvent.EmojiUpdate), false);
  assert.equal(serverLogs.DEDUPED_AUDIT_ACTIONS.has(AuditLogEvent.StickerCreate), false);
  assert.equal(serverLogs.DEDUPED_AUDIT_ACTIONS.has(AuditLogEvent.WebhookCreate), false);
  assert.equal(serverLogs.DEDUPED_AUDIT_ACTIONS.has(AuditLogEvent.MessageBulkDelete), false);
  assert.equal(serverLogs.DEDUPED_AUDIT_ACTIONS.has(AuditLogEvent.BotAdd), false);
});

test('serverLogs: syncMissedAuditLogs backfills entries occurred while offline and avoids duplicates', async () => {
  const G = 'g-offline-1';
  serverLogs.setLastAuditId(G, '1000');

  const sentPayloads = [];
  const fakeLogChannel = {
    id: serverLogs.SERVER_LOG_CHANNEL_ID,
    isTextBased: () => true,
    send: async (payload) => { sentPayloads.push(payload); return {}; }
  };

  const fakeEntries = new Map([
    ['1002', {
      id: '1002',
      action: AuditLogEvent.EmojiUpdate,
      createdTimestamp: Date.now() - 2000,
      executor: { id: '222', tag: 'Admin#0001', username: 'Admin', bot: false, displayAvatarURL: () => null },
      target: { id: '333', name: 'gzw_boost' },
      changes: [{ key: 'name', old: 'old', new: 'gzw_boost' }]
    }],
    ['1001', {
      id: '1001',
      action: AuditLogEvent.ChannelCreate,
      createdTimestamp: Date.now() - 5000,
      executor: { id: '111', tag: 'OtherBot#0001', username: 'OtherBot', bot: true, displayAvatarURL: () => null },
      target: { id: '444', name: 'new-room' },
      changes: []
    }],
    ['999', {
      id: '999',
      action: AuditLogEvent.RoleCreate,
      createdTimestamp: Date.now() - 9000,
      executor: { id: '111', tag: 'OtherBot#0001', username: 'OtherBot', bot: true, displayAvatarURL: () => null },
      target: { id: '555', name: 'old-role' },
      changes: []
    }]
  ]);

  const fakeClient = {
    user: { username: 'GZW', displayAvatarURL: () => null },
    guilds: {
      cache: new Map([[G, {
        id: G,
        client: { user: { username: 'GZW', displayAvatarURL: () => null } },
        channels: { cache: new Map([[serverLogs.SERVER_LOG_CHANNEL_ID, fakeLogChannel]]) },
        fetchAuditLogs: async () => ({ entries: fakeEntries })
      }]])
    }
  };

  const firstRun = await serverLogs.syncMissedAuditLogs(fakeClient, { delayMs: 0 });
  assert.equal(firstRun.entriesBackfilled, 2);
  assert.equal(sentPayloads.length, 2);
  // Gửi đúng thứ tự cũ -> mới (1001 trước, 1002 sau) và có nhãn bù offline
  assert.ok(sentPayloads[0].embeds[0].data.footer.text.includes('1001'));
  assert.ok(sentPayloads[0].embeds[0].data.footer.text.includes('cập nhật bù'));
  assert.ok(sentPayloads[1].embeds[0].data.footer.text.includes('1002'));
  assert.equal(serverLogs.getLastAuditId(G), '1002');

  // Chạy lại không gửi trùng
  const secondRun = await serverLogs.syncMissedAuditLogs(fakeClient, { delayMs: 0 });
  assert.equal(secondRun.entriesBackfilled, 0);
  assert.equal(sentPayloads.length, 2);
});
