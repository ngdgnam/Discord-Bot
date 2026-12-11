'use strict';

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.GZW_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-tempvoice-')), 'bot.sqlite');
process.env.ERROR_WEBHOOK_URL = '';
process.env.BACKUP_WEBHOOK_URL = '';

const tempVoice = require('../src/services/tempVoice');
const voiceCmd = require('../src/commands/community/voice');

const GUILD_ID = '999000111222333444';

test('/voice slash command has valid single-command schema (<= 25 options) with full admin & user subcommands', () => {
  const json = voiceCmd.data.toJSON();
  assert.equal(json.name, 'voice');
  assert.ok(json.options.length <= 25, `Vượt giới hạn 25 options của Discord: ${json.options.length}`);

  const topNames = json.options.map((o) => o.name);
  const expectedTop = [
    'setup', 'set', 'toggle', 'reset', 'interface', 'troubleshoot', 'help', 'info',
    'name', 'limit', 'lock', 'unlock', 'hide', 'unhide',
    'permit', 'reject', 'invite', 'kick', 'claim', 'transfer',
    'lfm', 'bitrate', 'region', 'profile', 'notifier'
  ];
  for (const expected of expectedTop) {
    assert.ok(topNames.includes(expected), `Thiếu option cấp 1: ${expected}`);
  }

  const setupOpt = json.options.find((o) => o.name === 'setup');
  assert.deepEqual(setupOpt.options.map((o) => o.name).sort(), ['clone', 'default', 'predefined', 'sequence']);

  const setOpt = json.options.find((o) => o.name === 'set');
  assert.deepEqual(setOpt.options.map((o) => o.name).sort(), ['bitrate', 'channel', 'role', 'text']);

  const toggleOpt = json.options.find((o) => o.name === 'toggle');
  assert.deepEqual(toggleOpt.options.map((o) => o.name).sort(), ['list', 'set']);

  const profileOpt = json.options.find((o) => o.name === 'profile');
  assert.deepEqual(profileOpt.options.map((o) => o.name).sort(), ['load', 'reset', 'save', 'view']);

  const notifierOpt = json.options.find((o) => o.name === 'notifier');
  assert.deepEqual(notifierOpt.options.map((o) => o.name).sort(), ['messages', 'toggle']);
});

test('guild settings, toggles, user profiles, notifier formatting, and reset work end-to-end', () => {
  const initial = tempVoice.getGuildSettings(GUILD_ID);
  assert.equal(initial.defaultBitrate, 64000);
  assert.equal(initial.defaultTextEnabled, false);
  assert.equal(tempVoice.isFeatureEnabled(GUILD_ID, 'rename'), true);
  assert.equal(tempVoice.isFeatureEnabled(GUILD_ID, 'welcome_interface'), true);

  tempVoice.saveGuildSettings(GUILD_ID, {
    defaultRoleId: '555111',
    defaultBitrate: 128000,
    defaultTextEnabled: true
  });
  const updated = tempVoice.getGuildSettings(GUILD_ID);
  assert.equal(updated.defaultRoleId, '555111');
  assert.equal(updated.defaultBitrate, 128000);
  assert.equal(updated.defaultTextEnabled, true);

  tempVoice.setFeatureToggle(GUILD_ID, 'rename', false);
  assert.equal(tempVoice.isFeatureEnabled(GUILD_ID, 'rename'), false);
  assert.equal(tempVoice.isFeatureEnabled(GUILD_ID, 'lock'), true);

  // User profile CRUD
  const savedProfile = tempVoice.saveUserProfile(GUILD_ID, 'user-42', {
    roomName: '🔥 Squad GZW',
    userLimit: 5,
    bitrate: 96000,
    rtcRegion: 'singapore',
    isLocked: true,
    notifierEnabled: true,
    joinMessage: 'Chào {user} vào {channel}!'
  });
  assert.equal(savedProfile.roomName, '🔥 Squad GZW');
  assert.equal(savedProfile.userLimit, 5);
  assert.equal(savedProfile.isLocked, true);
  assert.equal(savedProfile.notifierEnabled, true);

  const formatted = tempVoice.formatNotifierMessage(savedProfile.joinMessage, {
    member: { id: '123', displayName: 'Minh', user: { username: 'minh' } },
    channel: { name: '🔥 Squad GZW', members: new Map() }
  });
  assert.equal(formatted, 'Chào <@123> vào 🔥 Squad GZW!');

  assert.equal(tempVoice.resetUserProfile(GUILD_ID, 'user-42'), true);
  assert.equal(tempVoice.getUserProfile(GUILD_ID, 'user-42'), null);

  tempVoice.resetGuildVoice(GUILD_ID, 'toggles');
  assert.equal(tempVoice.isFeatureEnabled(GUILD_ID, 'rename'), true);

  tempVoice.resetGuildVoice(GUILD_ID, 'settings');
  const afterReset = tempVoice.getGuildSettings(GUILD_ID);
  assert.equal(afterReset.defaultRoleId, null);
  assert.equal(afterReset.defaultBitrate, 64000);
  assert.equal(afterReset.defaultTextEnabled, false);
});

test('hub modes (default, predefined, sequence, clone) compute accurate channel names', () => {
  const fakeGuild = {
    id: GUILD_ID,
    maximumBitrate: 128000,
    channels: {
      cache: new Map([
        ['tpl-1', { id: 'tpl-1', name: 'VIP Squad' }],
        ['room-1', { id: 'room-1', name: 'Phòng Chill' }]
      ])
    }
  };
  const fakeMember = {
    id: 'user-1',
    displayName: 'Minh',
    user: { username: 'minh_gzw', bot: false }
  };

  const hDefault = tempVoice.upsertHub({
    channelId: 'hub-default',
    guildId: GUILD_ID,
    mode: 'default',
    nameTemplate: '🔊 Phòng của {user}'
  });
  assert.equal(tempVoice.computeTempChannelName(fakeGuild, hDefault, fakeMember).name, '🔊 Phòng của Minh');

  const hPre = tempVoice.upsertHub({
    channelId: 'hub-pre',
    guildId: GUILD_ID,
    mode: 'predefined',
    predefinedNames: ['Phòng Chill', 'Phòng Game']
  });
  tempVoice.saveTempChannel({
    channelId: 'room-1',
    guildId: GUILD_ID,
    hubChannelId: 'hub-pre',
    ownerId: 'user-99'
  });
  assert.equal(tempVoice.computeTempChannelName(fakeGuild, hPre, fakeMember).name, 'Phòng Game');

  const hSeq = tempVoice.upsertHub({
    channelId: 'hub-seq',
    guildId: GUILD_ID,
    mode: 'sequence',
    nameTemplate: '🎙️ Squad #{num}'
  });
  tempVoice.saveTempChannel({ channelId: 'seq-room-1', guildId: GUILD_ID, hubChannelId: 'hub-seq', ownerId: 'user-1', seqNumber: 1 });
  tempVoice.saveTempChannel({ channelId: 'seq-room-3', guildId: GUILD_ID, hubChannelId: 'hub-seq', ownerId: 'user-2', seqNumber: 3 });
  const nSeq = tempVoice.computeTempChannelName(fakeGuild, hSeq, fakeMember);
  assert.equal(nSeq.seqNumber, 2);
  assert.equal(nSeq.name, '🎙️ Squad #2');

  const hClone = tempVoice.upsertHub({
    channelId: 'hub-clone',
    guildId: GUILD_ID,
    mode: 'clone',
    cloneChannelId: 'tpl-1'
  });
  assert.equal(tempVoice.computeTempChannelName(fakeGuild, hClone, fakeMember).name, 'VIP Squad #1');
});

test('GZW UI payloads (Interface, In-Voice Welcome Card, LFM, Guide, Toggles) build cleanly', () => {
  const fakeClient = { user: { username: 'GZW Bot', displayAvatarURL: () => null } };
  const fakeVoice = {
    id: 'vc-100',
    name: '🔊 Phòng của Minh',
    userLimit: 5,
    bitrate: 96000,
    rtcRegion: 'singapore',
    members: { filter: () => ({ size: 2 }) }
  };
  const fakeRecord = {
    channelId: 'vc-100',
    ownerId: 'user-1',
    notifierEnabled: false,
    permitted: [],
    rejected: []
  };

  const iface = tempVoice.buildInterfacePayload(fakeClient, GUILD_ID);
  assert.equal(iface.embeds.length, 1);
  assert.equal(iface.components.length, 3);

  const welcome = tempVoice.buildInVoiceWelcomePayload(fakeClient, { id: GUILD_ID }, fakeVoice, fakeRecord);
  assert.equal(welcome.embeds.length, 1);
  assert.equal(welcome.components.length, 3);

  const lfm = tempVoice.buildLfmPayload(fakeClient, { id: GUILD_ID }, fakeVoice, fakeRecord, null, 'Thiếu 2 slot', 'https://discord.gg/test');
  assert.equal(lfm.embeds.length, 1);
  assert.equal(lfm.components.length, 1);

  const guide = tempVoice.buildGetStartedEmbed(fakeClient, null);
  assert.ok(guide.data.title.includes('GZW TempVoice'));

  const toggles = tempVoice.buildToggleListEmbed(fakeClient, GUILD_ID);
  assert.ok(toggles.data.description.includes('welcome_interface'));
});
