'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const publicGuild = require('../src/services/publicGuild');
const commandSync = require('../src/services/commandSync');
const antinuke = require('../src/services/antinuke');
const levelingPro = require('../src/services/levelingPro');
const welcome = require('../src/services/welcome');
const help = require('../src/commands/utility/help');
const hqmt = require('../src/commands/admin/hqmt');
const ping = require('../src/commands/utility/ping');

test('Public Multi-Server: tách riêng lệnh công khai (Global) & lệnh riêng tư (/hqmt)', () => {
  const fakeClient = {
    commands: new Map([
      ['hqmt', hqmt],
      ['ping', ping]
    ])
  };
  const { publicBody, privateBody } = commandSync.splitPublicAndPrivateCommands(fakeClient);
  assert.equal(publicBody.length, 1);
  assert.equal(publicBody[0].name, 'ping');
  assert.equal(privateBody.length, 1);
  assert.equal(privateBody[0].name, 'hqmt');
  assert.equal(publicGuild.isPrivateCommand('hqmt'), true);
  assert.equal(publicGuild.isPrivateCommand('ping'), false);
});

test('Public Multi-Server: server ngoài không bị dính ID kênh/role cứng của Home Guild', () => {
  const externalGuildId = '999888777666555444';
  assert.equal(publicGuild.isHomeGuild(externalGuildId), false);
  assert.equal(publicGuild.isHomeGuild(publicGuild.HOME_GUILD_ID), true);

  // Anti-Nuke trên server ngoài mặc định tắt & không trỏ về kênh log của Home Guild
  const anExt = antinuke.getAntiNukeSettings(externalGuildId);
  assert.equal(anExt.enabled, 0);
  assert.equal(anExt.logChannelId, null);

  // Anti-Nuke trên Home Guild vẫn bật và giữ kênh mặc định
  const anHome = antinuke.getAntiNukeSettings(publicGuild.HOME_GUILD_ID);
  assert.equal(anHome.enabled, 1);

  // Level-up trên server ngoài mặc định thông báo tại kênh hiện tại (không trỏ sang kênh Home Guild)
  const lvExt = levelingPro.getLevelSettings(externalGuildId);
  assert.equal(lvExt.announceChannelId, 'current');

  // Welcome trên server ngoài không chứa ID kênh/role bị lỗi #deleted-channel
  const fakeExtMember = {
    id: '123456789012345678',
    user: { username: 'Tester' },
    guild: {
      id: externalGuildId,
      name: 'External Public Server',
      memberCount: 42,
      roles: { cache: new Map() }
    }
  };
  const wlc = welcome.createWelcomePayload(fakeExtMember, {});
  const wlcText = `${wlc.content}\n${wlc.embeds[0].toJSON().description}`;
  assert.equal(wlcText.includes(welcome.DEFAULT_RULES_CHANNEL_ID), false);
  assert.equal(wlcText.includes(welcome.DEFAULT_SHOP_ROLE_CHANNEL_ID), false);
  assert.equal(wlcText.includes(welcome.DEFAULT_WELCOME_ROLE_ID), false);

  // /help ở server ngoài ẩn nhóm riêng tư /hqmt nhưng hiện đầy đủ nút mời bot
  const fakeHelpClient = {
    commands: new Map([['hqmt', hqmt], ['ping', ping]]),
    user: { id: '111222333444555666', username: 'GZW' },
    application: { commands: { cache: new Map([['ping', { name: 'ping', id: '1' }]]) } }
  };
  const extHelp = help.buildHelpPayload(fakeHelpClient, { id: externalGuildId, commands: { cache: new Map() } }, 'overview', 0, '987654321');
  const extJson = JSON.stringify(extHelp.embeds[0].toJSON());
  assert.equal(extJson.includes('hqmt'), false);
  const compJson = JSON.stringify(extHelp.components.map((r) => r.toJSON()));
  assert.ok(compJson.includes('oauth2/authorize?client_id=111222333444555666'));
});
