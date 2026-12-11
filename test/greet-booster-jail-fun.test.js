'use strict';

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.GZW_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-v213-')), 'bot.sqlite');
process.env.ERROR_WEBHOOK_URL = '';
process.env.BACKUP_WEBHOOK_URL = '';

const memberGreet = require('../src/services/memberGreet');
const boosterFlow = require('../src/services/boosterFlow');
const boosterAdminCmd = require('../src/commands/core/booster-admin');
const setupCmd = require('../src/commands/community/setup');
const modCmd = require('../src/commands/management/mod');
const arcadeCmd = require('../src/commands/core/arcade');
const socialCmd = require('../src/commands/community/social');
const jail = require('../src/services/jail');
const snipe = require('../src/services/snipe');

test('Welcome & Bye gate channel IDs are configured separately from 1539497707834572800', () => {
  assert.equal(memberGreet.WELCOME_GATE_CHANNEL_ID, '1539496643026747452');
  assert.equal(memberGreet.BYE_GATE_CHANNEL_ID, '1578030905803677737');
  assert.notEqual(memberGreet.WELCOME_GATE_CHANNEL_ID, '1539497707834572800');

  const fakeMember = {
    id: '123456',
    displayName: 'TestUser',
    joinedTimestamp: Date.now() - 86_400_000,
    user: { tag: 'TestUser#0001', bot: false, displayAvatarURL: () => null },
    displayAvatarURL: () => null,
    guild: {
      id: '999',
      name: 'GZW Kosmos',
      memberCount: 250,
      iconURL: () => null,
      client: { user: { username: 'GZW Bot', displayAvatarURL: () => null } }
    }
  };
  const welcomePayload = memberGreet.buildWelcomeGatePayload(fakeMember);
  assert.equal(welcomePayload.embeds.length, 1);
  assert.ok(welcomePayload.content.includes('<@123456>'));

  const byePayload = memberGreet.buildByeGatePayload(fakeMember);
  assert.equal(byePayload.embeds.length, 1);
});

test('Booster thanks uses role 1564237131109498981, ticket 1563624855067435098, and owner-only /booster-admin test', () => {
  assert.equal(boosterFlow.BOOSTER_ROLE_ID, '1564237131109498981');
  assert.equal(boosterFlow.BOOSTER_TICKET_CHANNEL_ID, '1563624855067435098');
  assert.equal(boosterAdminCmd.ALLOWED_BOOSTER_TEST_USER_ID, '1015763488938938388');

  const json = boosterAdminCmd.data.toJSON();
  assert.ok(json.options.some((o) => o.name === 'test'));
});

test('Jail, Entertainment, and Utility subcommands are integrated cleanly into existing commands', () => {
  const setupNames = setupCmd.data.toJSON().options.map((o) => o.name);
  assert.ok(setupNames.includes('jail'));

  const modNames = modCmd.data.toJSON().options.map((o) => o.name);
  for (const name of ['jail', 'unjail', 'laudon']) assert.ok(modNames.includes(name));

  const arcadeNames = arcadeCmd.data.toJSON().options.map((o) => o.name);
  for (const name of ['color', 'spin', 'random', 'math', 'count']) assert.ok(arcadeNames.includes(name));

  const socialNames = socialCmd.data.toJSON().options.map((o) => o.name);
  for (const name of ['snipe', 'nick', 'rdrole']) assert.ok(socialNames.includes(name));
});

test('jail DB settings and snipe cache work accurately', () => {
  const saved = jail.saveJailSettings('g1', 'ch-jail', 'role-jail');
  assert.equal(saved.channelId, 'ch-jail');
  assert.equal(saved.roleId, 'role-jail');

  snipe.recordDelete({
    guild: { id: 'g1' },
    channelId: 'ch-1',
    content: 'tin nhan bi xoa',
    author: { id: 'u1', tag: 'Minh#0001', bot: false, displayAvatarURL: () => null },
    attachments: { first: () => null }
  });
  const latest = snipe.getLatest('ch-1');
  assert.equal(latest.type, 'delete');
  assert.equal(latest.content, 'tin nhan bi xoa');
});
