'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { AuditLogEvent, PermissionFlagsBits, SnowflakeUtil } = require('discord.js');
const antinuke = require('../src/services/antinuke');

function makeSnowflake(timestampMs) {
  return SnowflakeUtil.generate({ timestamp: timestampMs }).toString();
}

test('antinuke mặc định tự bật và thực thi 3 lớp bảo vệ Newtype', () => {
  const gid = `guild-nuke-${Date.now()}`;
  const settings = antinuke.getAntiNukeSettings(gid);
  assert.equal(settings.enabled, 1);
  assert.equal(settings.mode, 'enforce');

  const now = Date.now();
  const oldUserId = makeSnowflake(now - 30 * 86_400_000);
  const newAccountId = makeSnowflake(now - 2 * 86_400_000);
  const botId = makeSnowflake(now - 10_000);

  const policy = new antinuke.AntiNukePolicy({
    selfId: '999999999999999999',
    serverName: 'GZW Community',
    whitelistedIds: []
  });

  const lookup = {
    isBot: (id) => id === botId,
    rolePermissions: (id) => (id === 'admin-role' ? PermissionFlagsBits.Administrator : PermissionFlagsBits.SendMessages),
    joinedAt: (id) => (id === oldUserId ? now - 10 * 86_400_000 : now - 3600_000)
  };

  // 1. Thành viên mới thêm bot -> kickBot
  const botFindings = policy.evaluate({
    action: AuditLogEvent.BotAdd,
    executorId: newAccountId,
    targetId: botId,
    createdTimestamp: now,
    changes: []
  }, lookup);
  assert.equal(botFindings.length, 1);
  assert.equal(botFindings[0].rule, 'new-member-bot');
  assert.equal(botFindings[0].actions[0].type, 'kickBot');

  // 2. Thành viên mới nhận role nguy hiểm -> removeRoles
  const roleFindings = policy.evaluate({
    action: AuditLogEvent.MemberRoleUpdate,
    executorId: oldUserId,
    targetId: newAccountId,
    createdTimestamp: now,
    changes: [{ key: '$add', new: [{ id: 'admin-role', name: 'Admin' }] }]
  }, lookup);
  assert.equal(roleFindings.length, 1);
  assert.equal(roleFindings[0].rule, 'new-member-privileged-role');
  assert.equal(roleFindings[0].actions[0].type, 'removeRoles');

  // 3. Mass channel delete (> 5 lần trong 60s) -> banBot nếu là bot
  let massFindings = [];
  for (let i = 0; i < 6; i++) {
    massFindings = policy.evaluate({
      action: AuditLogEvent.ChannelDelete,
      executorId: botId,
      targetId: `ch-${i}`,
      createdTimestamp: now + i * 100,
      changes: []
    }, lookup);
  }
  assert.equal(massFindings.length, 1);
  assert.equal(massFindings[0].rule, 'mass-action');
  assert.equal(massFindings[0].actions[0].type, 'banBot');
});

test('antinuke whitelist và chỉ chủ sở hữu 1015763488938938388 điều khiển lệnh', async () => {
  const gid = `guild-nuke-wl-${Date.now()}`;
  antinuke.addWhitelist(gid, '123456789012345678', antinuke.ANTINUKE_OWNER_ID, 'Trusted');
  assert.equal(antinuke.getWhitelist(gid).length, 1);
  assert.equal(antinuke.removeWhitelist(gid, '123456789012345678'), true);

  const cmd = require('../src/commands/admin/antinuke');
  const replies = [];
  await cmd.execute({
    user: { id: '111111111111111111' },
    client: { user: { displayAvatarURL: () => null } },
    options: { getSubcommand: () => 'status' },
    reply: async (p) => replies.push(p)
  });
  assert.equal(replies.length, 1);
  assert.ok(replies[0].embeds?.[0]?.data?.title?.includes('Không Có Quyền'));
});

test('ensureAntiNukeEnabledForAllGuilds tự động bật lại nếu server đang tắt hoặc ở chế độ report', () => {
  const gOff = `guild-nuke-off-${Date.now()}`;
  const gOn = `guild-nuke-on-${Date.now()}`;
  antinuke.saveAntiNukeSettings(gOff, { enabled: 0, mode: 'report' });
  antinuke.saveAntiNukeSettings(gOn, { enabled: 1, mode: 'enforce' });

  const fakeClient = {
    guilds: {
      cache: new Map([
        [gOff, { id: gOff, name: 'Server Off' }],
        [gOn, { id: gOn, name: 'Server On' }]
      ])
    }
  };

  const res = antinuke.ensureAntiNukeEnabledForAllGuilds(fakeClient);
  assert.equal(res.totalGuilds, 2);
  assert.equal(res.alreadyEnabledCount, 1);
  assert.equal(res.autoEnabledGuilds.length, 1);
  assert.equal(res.autoEnabledGuilds[0].id, gOff);

  const after = antinuke.getAntiNukeSettings(gOff);
  assert.equal(after.enabled, 1);
  assert.equal(after.mode, 'enforce');
});

test('antinuke phát hiện leo thang quyền RoleUpdate và sao lưu cấu trúc server', () => {
  const now = Date.now();
  const oldUserId = makeSnowflake(now - 30 * 86_400_000);
  const policy = new antinuke.AntiNukePolicy({
    selfId: '999999999999999999',
    serverName: 'GZW Community'
  });

  const findings = policy.evaluate({
    action: AuditLogEvent.RoleUpdate,
    executorId: oldUserId,
    targetId: '555555555555555555',
    createdTimestamp: now,
    changes: [{
      key: 'permissions',
      old: PermissionFlagsBits.SendMessages.toString(),
      new: PermissionFlagsBits.Administrator.toString()
    }]
  }, {
    isBot: () => false,
    rolePermissions: () => PermissionFlagsBits.Administrator,
    joinedAt: () => now - 10 * 86_400_000
  });

  assert.equal(findings.length, 1);
  assert.equal(findings[0].rule, 'permission-escalation');
  assert.equal(findings[0].actions[0].type, 'quarantine');
});

test('antinuke miễn trừ các role đặc biệt (không bị ảnh hưởng bởi anti-nuke)', () => {
  const now = Date.now();
  const exemptUserId = makeSnowflake(now - 3600_000);
  const policy = new antinuke.AntiNukePolicy({
    selfId: '999999999999999999',
    serverName: 'GZW Community'
  });

  const findings = policy.evaluate({
    action: AuditLogEvent.ChannelDelete,
    executorId: exemptUserId,
    targetId: 'ch-1',
    createdTimestamp: now,
    changes: []
  }, {
    isBot: () => false,
    rolePermissions: () => PermissionFlagsBits.Administrator,
    joinedAt: () => now - 1000,
    hasExemptRole: (id) => id === exemptUserId
  });

  assert.equal(findings.length, 0);
  assert.ok(antinuke.EXEMPT_ROLE_SET.has('1539504215368663050'));
  assert.ok(antinuke.EXEMPT_ROLE_SET.has('1539504616184487976'));
  assert.ok(antinuke.EXEMPT_ROLE_SET.has('1539504835186004018'));
  assert.ok(antinuke.EXEMPT_ROLE_SET.has('1568627763064082514'));
});
