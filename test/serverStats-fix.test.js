'use strict';

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.GZW_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-sstats-')), 'bot.sqlite');
process.env.ERROR_WEBHOOK_URL = '';
process.env.BACKUP_WEBHOOK_URL = '';

const interactionGuard = require('../src/services/interactionGuard');
const serverStats = require('../src/services/serverStats');
const serverCmd = require('../src/commands/management/server');

test('interactionGuard exports safeDeferUpdate and safeDeferReply', async () => {
  assert.equal(typeof interactionGuard.safeDeferUpdate, 'function');
  assert.equal(typeof interactionGuard.safeDeferReply, 'function');

  let called = false;
  const ok = await interactionGuard.safeDeferUpdate({
    deferred: false,
    replied: false,
    async deferUpdate() { called = true; }
  });
  assert.equal(ok, true);
  assert.equal(called, true);

  // Handles expired interaction gracefully without throwing
  const fail = await interactionGuard.safeDeferUpdate({
    deferred: false,
    replied: false,
    async deferUpdate() { const e = new Error('Unknown interaction'); e.code = 10062; throw e; }
  });
  assert.equal(fail, false);
});

test('/server integrates counter, goal, members, and roleinfo cleanly', () => {
  const json = serverCmd.data.toJSON();
  assert.equal(json.name, 'server');
  const topNames = json.options.map((o) => o.name);
  for (const name of ['check', 'overview', 'rolemenu', 'members', 'roleinfo', 'counter', 'goal']) {
    assert.ok(topNames.includes(name), `Thiếu option ${name}`);
  }

  const counterGroup = json.options.find((o) => o.name === 'counter');
  assert.deepEqual(
    counterGroup.options.map((o) => o.name).sort(),
    ['change', 'create', 'delete', 'list', 'reset', 'setup', 'update']
  );

  const goalGroup = json.options.find((o) => o.name === 'goal');
  assert.deepEqual(
    goalGroup.options.map((o) => o.name).sort(),
    ['create', 'delete', 'list']
  );
});

test('serverStats counter & goal formatting and persistence work accurately', () => {
  const metrics = { total: 454, members: 428, bots: 26, boosts: 24, date: '11/12/2026' };

  const c1 = serverStats.upsertCounter({
    channelId: 'ch-total',
    guildId: 'g-1',
    type: 'total',
    template: '🌍 Tổng thành viên: {count}'
  });
  assert.equal(serverStats.formatCounterName(c1, metrics, null), '🌍 Tổng thành viên: 454');

  const cDate = serverStats.upsertCounter({
    channelId: 'ch-date',
    guildId: 'g-1',
    type: 'date',
    template: '୨ ──── ・ {date} ・ ──── ୧'
  });
  assert.equal(serverStats.formatCounterName(cDate, metrics, null), '୨ ──── ・ 11/12/2026 ・ ──── ୧');

  const g = serverStats.createGoalRecord({
    guildId: 'g-1',
    type: 'total',
    target: 500,
    channelId: 'ch-goal',
    template: '🎯 Mục tiêu: {current}/{target}'
  });
  assert.equal(serverStats.formatGoalName(g, 454), '🎯 Mục tiêu: 454/500');
  assert.equal(serverStats.listCounters('g-1').length, 2);
  assert.equal(serverStats.listGoals('g-1').length, 1);
});
