'use strict';

const {
  ChannelType,
  PermissionFlagsBits,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  OverwriteType
} = require('discord.js');
const db = require('../database/db');
const { GZW_COLORS, gzwEmbed } = require('./theme');

const DASHBOARD_URL = 'https://gzw.hqmt.io.vn';

const TOGGLE_FEATURES = {
  rename:            { label: 'Đổi tên phòng',           emoji: '✏️', desc: 'Cho phép chủ phòng đổi tên kênh voice tạm thời' },
  limit:             { label: 'Giới hạn thành viên',     emoji: '👥', desc: 'Cho phép đặt giới hạn số người trong phòng (0–99)' },
  lock:              { label: 'Khoá / Mở khoá phòng',    emoji: '🔒', desc: 'Cho phép khoá hoặc mở khoá quyền vào phòng' },
  hide:              { label: 'Ẩn / Hiện phòng',         emoji: '👁️', desc: 'Cho phép ẩn hoặc hiện kênh đối với @everyone' },
  permit:            { label: 'Cho phép thành viên',     emoji: '✅', desc: 'Cho phép cấp quyền riêng cho thành viên/role vào phòng' },
  reject:            { label: 'Chặn thành viên',         emoji: '🚫', desc: 'Cho phép chặn & ngắt kết nối thành viên khỏi phòng' },
  invite:            { label: 'Mời thành viên',          emoji: '✉️', desc: 'Cho phép gửi lời mời kèm link vào phòng qua DM/kênh' },
  kick:              { label: 'Đuổi khỏi phòng',         emoji: '👢', desc: 'Cho phép ngắt kết nối thành viên đang ở trong phòng' },
  lfm:               { label: 'Tìm đồng đội (LFM)',      emoji: '📢', desc: 'Cho phép đăng bảng tìm người vào phòng voice' },
  bitrate:           { label: 'Chất lượng Bitrate',      emoji: '🎧', desc: 'Cho phép điều chỉnh chất lượng âm thanh (kbps)' },
  region:            { label: 'Vùng máy chủ RTC',        emoji: '🌍', desc: 'Cho phép đổi máy chủ vùng âm thanh (Auto, SG, JP...)' },
  claim:             { label: 'Nhận quyền chủ phòng',    emoji: '👑', desc: 'Cho phép thành viên nhận quyền khi chủ phòng rời đi' },
  transfer:          { label: 'Chuyển chủ phòng',        emoji: '🔄', desc: 'Cho phép chủ phòng chuyển quyền cho người khác' },
  notifier:          { label: 'Thông báo Vào / Ra',      emoji: '🔔', desc: 'Cho phép bật tin nhắn thông báo khi có người vào/rời phòng' },
  welcome_interface: { label: 'Thẻ điều khiển trong phòng', emoji: '🎛️', desc: 'Tự gửi bảng điều khiển GZW ngay trong chat kênh voice vừa tạo' },
  delete:            { label: 'Xoá phòng thủ công',      emoji: '🗑️', desc: 'Cho phép chủ phòng xoá phòng ngay lập tức' }
};

const RTC_REGIONS = [
  { label: 'Tự động (Auto)', value: 'auto', emoji: '🌐', desc: 'Discord tự chọn máy chủ gần nhất' },
  { label: 'Singapore', value: 'singapore', emoji: '🇸🇬', desc: 'Độ trễ thấp nhất cho Việt Nam' },
  { label: 'Hong Kong', value: 'hongkong', emoji: '🇭🇰', desc: 'Khu vực Đông Á' },
  { label: 'Japan', value: 'japan', emoji: '🇯🇵', desc: 'Khu vực Nhật Bản' },
  { label: 'India', value: 'india', emoji: '🇮🇳', desc: 'Khu vực Nam Á' },
  { label: 'Sydney', value: 'sydney', emoji: '🇦🇺', desc: 'Khu vực Châu Đại Dương' },
  { label: 'US West', value: 'us-west', emoji: '🇺🇸', desc: 'Khu vực Tây Mỹ' },
  { label: 'Rotterdam', value: 'rotterdam', emoji: '🇪🇺', desc: 'Khu vực Châu Âu' }
];

const HUB_MODE_LABELS = {
  default:    'Mặc định (theo tên người tạo)',
  predefined: 'Danh sách tên định sẵn',
  sequence:   'Đánh số tuần tự (#1, #2...)',
  clone:      'Nhân bản từ kênh mẫu'
};

const DEFAULT_NAME_TEMPLATE = '🔊 Phòng của {user}';
const DEFAULT_SEQUENCE_TEMPLATE = '🔊 Phòng #{num}';
const DEFAULT_BITRATE = 64000;
const DEFAULT_JOIN_MESSAGE = '🟢 {user} đã tham gia phòng **{channel}** *(hiện có {count} người)*.';
const DEFAULT_LEAVE_MESSAGE = '🔴 {user} đã rời khỏi phòng **{channel}** *(còn lại {count} người)*.';

const creatingLocks = new Set();
const pendingDeleteTimers = new Map();

function safeJsonParse(raw, fallback) {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function defaultToggles() {
  const map = {};
  for (const key of Object.keys(TOGGLE_FEATURES)) map[key] = true;
  return map;
}

function getGuildSettings(guildId) {
  const row = db.prepare('SELECT * FROM temp_voice_settings WHERE guildId = ?').get(guildId);
  if (!row) {
    return {
      guildId,
      defaultRoleId: null,
      defaultBitrate: DEFAULT_BITRATE,
      defaultUserLimit: 0,
      defaultTextEnabled: false,
      defaultTextCategoryId: null,
      interfaceChannelId: null,
      interfaceMessageId: null,
      toggles: defaultToggles(),
      updatedAt: 0
    };
  }
  const parsedToggles = safeJsonParse(row.togglesJson, {});
  const toggles = { ...defaultToggles() };
  for (const key of Object.keys(TOGGLE_FEATURES)) {
    if (typeof parsedToggles[key] === 'boolean') toggles[key] = parsedToggles[key];
  }
  return {
    guildId: row.guildId,
    defaultRoleId: row.defaultRoleId || null,
    defaultBitrate: Number(row.defaultBitrate) || DEFAULT_BITRATE,
    defaultUserLimit: Number(row.defaultUserLimit) || 0,
    defaultTextEnabled: Boolean(row.defaultTextEnabled),
    defaultTextCategoryId: row.defaultTextCategoryId || null,
    interfaceChannelId: row.interfaceChannelId || null,
    interfaceMessageId: row.interfaceMessageId || null,
    toggles,
    updatedAt: Number(row.updatedAt) || 0
  };
}

function saveGuildSettings(guildId, patch = {}) {
  const cur = getGuildSettings(guildId);
  const next = {
    defaultRoleId: patch.defaultRoleId !== undefined ? patch.defaultRoleId : cur.defaultRoleId,
    defaultBitrate: patch.defaultBitrate !== undefined ? patch.defaultBitrate : cur.defaultBitrate,
    defaultUserLimit: patch.defaultUserLimit !== undefined ? patch.defaultUserLimit : cur.defaultUserLimit,
    defaultTextEnabled: patch.defaultTextEnabled !== undefined ? Boolean(patch.defaultTextEnabled) : cur.defaultTextEnabled,
    defaultTextCategoryId: patch.defaultTextCategoryId !== undefined ? patch.defaultTextCategoryId : cur.defaultTextCategoryId,
    interfaceChannelId: patch.interfaceChannelId !== undefined ? patch.interfaceChannelId : cur.interfaceChannelId,
    interfaceMessageId: patch.interfaceMessageId !== undefined ? patch.interfaceMessageId : cur.interfaceMessageId,
    toggles: patch.toggles !== undefined ? { ...defaultToggles(), ...patch.toggles } : cur.toggles
  };
  const now = Date.now();
  db.prepare(`
    INSERT INTO temp_voice_settings (
      guildId, defaultRoleId, defaultBitrate, defaultUserLimit,
      defaultTextEnabled, defaultTextCategoryId, interfaceChannelId, interfaceMessageId,
      togglesJson, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (guildId) DO UPDATE SET
      defaultRoleId = excluded.defaultRoleId,
      defaultBitrate = excluded.defaultBitrate,
      defaultUserLimit = excluded.defaultUserLimit,
      defaultTextEnabled = excluded.defaultTextEnabled,
      defaultTextCategoryId = excluded.defaultTextCategoryId,
      interfaceChannelId = excluded.interfaceChannelId,
      interfaceMessageId = excluded.interfaceMessageId,
      togglesJson = excluded.togglesJson,
      updatedAt = excluded.updatedAt
  `).run(
    guildId,
    next.defaultRoleId,
    next.defaultBitrate,
    next.defaultUserLimit,
    next.defaultTextEnabled ? 1 : 0,
    next.defaultTextCategoryId,
    next.interfaceChannelId,
    next.interfaceMessageId,
    JSON.stringify(next.toggles),
    now
  );
  return getGuildSettings(guildId);
}

function isFeatureEnabled(guildId, featureKey) {
  if (!TOGGLE_FEATURES[featureKey]) return true;
  const settings = getGuildSettings(guildId);
  return settings.toggles[featureKey] !== false;
}

function setFeatureToggle(guildId, featureKey, enabled) {
  if (!TOGGLE_FEATURES[featureKey]) return null;
  const settings = getGuildSettings(guildId);
  settings.toggles[featureKey] = Boolean(enabled);
  return saveGuildSettings(guildId, { toggles: settings.toggles });
}

// ==================== USER PROFILES (PRESETS) ====================

function mapProfileRow(row) {
  if (!row) return null;
  return {
    guildId: row.guildId,
    userId: row.userId,
    roomName: row.roomName || null,
    userLimit: row.userLimit !== null && row.userLimit !== undefined ? Number(row.userLimit) : null,
    bitrate: row.bitrate !== null && row.bitrate !== undefined ? Number(row.bitrate) : null,
    rtcRegion: row.rtcRegion || null,
    isLocked: Boolean(row.isLocked),
    isHidden: Boolean(row.isHidden),
    notifierEnabled: Boolean(row.notifierEnabled),
    joinMessage: row.joinMessage || null,
    leaveMessage: row.leaveMessage || null,
    updatedAt: Number(row.updatedAt) || 0
  };
}

function getUserProfile(guildId, userId) {
  return mapProfileRow(
    db.prepare('SELECT * FROM temp_voice_profiles WHERE guildId = ? AND userId = ?').get(guildId, userId)
  );
}

function saveUserProfile(guildId, userId, patch = {}) {
  const cur = getUserProfile(guildId, userId) || {
    roomName: null,
    userLimit: null,
    bitrate: null,
    rtcRegion: null,
    isLocked: false,
    isHidden: false,
    notifierEnabled: false,
    joinMessage: null,
    leaveMessage: null
  };
  const next = {
    roomName: patch.roomName !== undefined ? (patch.roomName ? String(patch.roomName).trim().slice(0, 100) : null) : cur.roomName,
    userLimit: patch.userLimit !== undefined ? (patch.userLimit === null ? null : Math.max(0, Math.min(99, Number(patch.userLimit) || 0))) : cur.userLimit,
    bitrate: patch.bitrate !== undefined ? (patch.bitrate === null ? null : Math.max(8000, Math.min(384000, Number(patch.bitrate) || DEFAULT_BITRATE))) : cur.bitrate,
    rtcRegion: patch.rtcRegion !== undefined ? (patch.rtcRegion && patch.rtcRegion !== 'auto' ? String(patch.rtcRegion).trim() : null) : cur.rtcRegion,
    isLocked: patch.isLocked !== undefined ? Boolean(patch.isLocked) : cur.isLocked,
    isHidden: patch.isHidden !== undefined ? Boolean(patch.isHidden) : cur.isHidden,
    notifierEnabled: patch.notifierEnabled !== undefined ? Boolean(patch.notifierEnabled) : cur.notifierEnabled,
    joinMessage: patch.joinMessage !== undefined ? (patch.joinMessage ? String(patch.joinMessage).trim().slice(0, 250) : null) : cur.joinMessage,
    leaveMessage: patch.leaveMessage !== undefined ? (patch.leaveMessage ? String(patch.leaveMessage).trim().slice(0, 250) : null) : cur.leaveMessage
  };
  const now = Date.now();
  db.prepare(`
    INSERT INTO temp_voice_profiles (
      guildId, userId, roomName, userLimit, bitrate, rtcRegion,
      isLocked, isHidden, notifierEnabled, joinMessage, leaveMessage, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (guildId, userId) DO UPDATE SET
      roomName = excluded.roomName,
      userLimit = excluded.userLimit,
      bitrate = excluded.bitrate,
      rtcRegion = excluded.rtcRegion,
      isLocked = excluded.isLocked,
      isHidden = excluded.isHidden,
      notifierEnabled = excluded.notifierEnabled,
      joinMessage = excluded.joinMessage,
      leaveMessage = excluded.leaveMessage,
      updatedAt = excluded.updatedAt
  `).run(
    guildId,
    userId,
    next.roomName,
    next.userLimit,
    next.bitrate,
    next.rtcRegion,
    next.isLocked ? 1 : 0,
    next.isHidden ? 1 : 0,
    next.notifierEnabled ? 1 : 0,
    next.joinMessage,
    next.leaveMessage,
    now
  );
  return getUserProfile(guildId, userId);
}

function resetUserProfile(guildId, userId) {
  return db.prepare('DELETE FROM temp_voice_profiles WHERE guildId = ? AND userId = ?').run(guildId, userId).changes > 0;
}

async function applyProfileToChannel(guild, channel, record, profile) {
  if (!guild || !channel || !record || !profile) return [];
  const applied = [];

  if (profile.roomName && profile.roomName !== channel.name) {
    await channel.setName(profile.roomName.slice(0, 100), 'GZW TempVoice: tải hồ sơ cá nhân').catch(() => {});
    applied.push(`Tên: **${profile.roomName}**`);
  }
  if (profile.userLimit !== null && profile.userLimit !== channel.userLimit) {
    await channel.setUserLimit(profile.userLimit, 'GZW TempVoice: tải hồ sơ cá nhân').catch(() => {});
    applied.push(`Giới hạn: \`${profile.userLimit === 0 ? 'Không giới hạn' : profile.userLimit}\``);
  }
  if (profile.bitrate !== null) {
    const bps = clampBitrate(guild, profile.bitrate);
    if (bps !== channel.bitrate) {
      await channel.setBitrate(bps, 'GZW TempVoice: tải hồ sơ cá nhân').catch(() => {});
      applied.push(`Bitrate: \`${Math.round(bps / 1000)} kbps\``);
    }
  }
  if (profile.rtcRegion !== (channel.rtcRegion || null)) {
    await channel.setRTCRegion(profile.rtcRegion || null, 'GZW TempVoice: tải hồ sơ cá nhân').catch(() => {});
    applied.push(`Vùng RTC: \`${profile.rtcRegion || 'auto'}\``);
  }

  const owPatch = {};
  if (profile.isLocked !== record.isLocked) {
    owPatch.Connect = profile.isLocked ? false : null;
    record.isLocked = profile.isLocked;
    applied.push(profile.isLocked ? '🔒 Khoá phòng' : '🔓 Mở khoá');
  }
  if (profile.isHidden !== record.isHidden) {
    owPatch.ViewChannel = profile.isHidden ? false : null;
    record.isHidden = profile.isHidden;
    applied.push(profile.isHidden ? '🙈 Ẩn phòng' : '👁️ Hiện phòng');
  }
  if (Object.keys(owPatch).length) {
    await channel.permissionOverwrites.edit(guild.id, owPatch).catch(() => {});
  }

  record.notifierEnabled = profile.notifierEnabled;
  record.joinMessage = profile.joinMessage;
  record.leaveMessage = profile.leaveMessage;
  saveTempChannel(record);

  if (profile.notifierEnabled) applied.push('🔔 Thông báo Vào/Ra: Bật');
  return applied;
}

// ==================== HUBS & TEMP CHANNELS ====================

function mapHubRow(row) {
  if (!row) return null;
  return {
    channelId: row.channelId,
    guildId: row.guildId,
    categoryId: row.categoryId || null,
    mode: row.mode || 'default',
    nameTemplate: row.nameTemplate || DEFAULT_NAME_TEMPLATE,
    predefinedNames: safeJsonParse(row.predefinedNamesJson, []),
    cloneChannelId: row.cloneChannelId || null,
    userLimit: Number(row.userLimit) || 0,
    bitrate: Number(row.bitrate) || DEFAULT_BITRATE,
    roleId: row.roleId || null,
    textEnabled: Boolean(row.textEnabled),
    textCategoryId: row.textCategoryId || null,
    createdAt: Number(row.createdAt) || 0,
    updatedAt: Number(row.updatedAt) || 0
  };
}

function getHub(channelId) {
  return mapHubRow(db.prepare('SELECT * FROM temp_voice_hubs WHERE channelId = ?').get(channelId));
}

function listHubs(guildId) {
  return db.prepare('SELECT * FROM temp_voice_hubs WHERE guildId = ? ORDER BY createdAt ASC').all(guildId).map(mapHubRow);
}

function upsertHub({
  channelId,
  guildId,
  categoryId = null,
  mode = 'default',
  nameTemplate = DEFAULT_NAME_TEMPLATE,
  predefinedNames = [],
  cloneChannelId = null,
  userLimit = 0,
  bitrate = DEFAULT_BITRATE,
  roleId = null,
  textEnabled = false,
  textCategoryId = null
}) {
  const now = Date.now();
  const cleanNames = Array.isArray(predefinedNames)
    ? predefinedNames.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 50)
    : [];
  db.prepare(`
    INSERT INTO temp_voice_hubs (
      channelId, guildId, categoryId, mode, nameTemplate, predefinedNamesJson,
      cloneChannelId, userLimit, bitrate, roleId, textEnabled, textCategoryId,
      createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (channelId) DO UPDATE SET
      categoryId = excluded.categoryId,
      mode = excluded.mode,
      nameTemplate = excluded.nameTemplate,
      predefinedNamesJson = excluded.predefinedNamesJson,
      cloneChannelId = excluded.cloneChannelId,
      userLimit = excluded.userLimit,
      bitrate = excluded.bitrate,
      roleId = excluded.roleId,
      textEnabled = excluded.textEnabled,
      textCategoryId = excluded.textCategoryId,
      updatedAt = excluded.updatedAt
  `).run(
    channelId,
    guildId,
    categoryId,
    mode,
    String(nameTemplate || DEFAULT_NAME_TEMPLATE).slice(0, 100),
    JSON.stringify(cleanNames),
    cloneChannelId,
    Math.max(0, Math.min(99, Number(userLimit) || 0)),
    Math.max(8000, Math.min(384000, Number(bitrate) || DEFAULT_BITRATE)),
    roleId,
    textEnabled ? 1 : 0,
    textCategoryId,
    now,
    now
  );
  return getHub(channelId);
}

function updateHub(channelId, patch = {}) {
  const cur = getHub(channelId);
  if (!cur) return null;
  return upsertHub({
    ...cur,
    ...patch,
    channelId: cur.channelId,
    guildId: cur.guildId
  });
}

function deleteHub(channelId) {
  return db.prepare('DELETE FROM temp_voice_hubs WHERE channelId = ?').run(channelId).changes > 0;
}

function mapTempChannelRow(row) {
  if (!row) return null;
  return {
    channelId: row.channelId,
    guildId: row.guildId,
    hubChannelId: row.hubChannelId,
    ownerId: row.ownerId,
    textChannelId: row.textChannelId || null,
    seqNumber: row.seqNumber !== null && row.seqNumber !== undefined ? Number(row.seqNumber) : null,
    isLocked: Boolean(row.isLocked),
    isHidden: Boolean(row.isHidden),
    permitted: safeJsonParse(row.permittedJson, []),
    rejected: safeJsonParse(row.rejectedJson, []),
    notifierEnabled: Boolean(row.notifierEnabled),
    joinMessage: row.joinMessage || null,
    leaveMessage: row.leaveMessage || null,
    createdAt: Number(row.createdAt) || 0,
    updatedAt: Number(row.updatedAt) || 0
  };
}

function getTempChannel(channelId) {
  return mapTempChannelRow(db.prepare('SELECT * FROM temp_voice_channels WHERE channelId = ?').get(channelId));
}

function listTempChannels(guildId, hubChannelId = null) {
  const rows = hubChannelId
    ? db.prepare('SELECT * FROM temp_voice_channels WHERE guildId = ? AND hubChannelId = ? ORDER BY createdAt ASC').all(guildId, hubChannelId)
    : db.prepare('SELECT * FROM temp_voice_channels WHERE guildId = ? ORDER BY createdAt ASC').all(guildId);
  return rows.map(mapTempChannelRow);
}

function saveTempChannel(record) {
  const now = Date.now();
  db.prepare(`
    INSERT INTO temp_voice_channels (
      channelId, guildId, hubChannelId, ownerId, textChannelId, seqNumber,
      isLocked, isHidden, permittedJson, rejectedJson,
      notifierEnabled, joinMessage, leaveMessage, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (channelId) DO UPDATE SET
      ownerId = excluded.ownerId,
      textChannelId = excluded.textChannelId,
      seqNumber = excluded.seqNumber,
      isLocked = excluded.isLocked,
      isHidden = excluded.isHidden,
      permittedJson = excluded.permittedJson,
      rejectedJson = excluded.rejectedJson,
      notifierEnabled = excluded.notifierEnabled,
      joinMessage = excluded.joinMessage,
      leaveMessage = excluded.leaveMessage,
      updatedAt = excluded.updatedAt
  `).run(
    record.channelId,
    record.guildId,
    record.hubChannelId,
    record.ownerId,
    record.textChannelId || null,
    record.seqNumber !== undefined ? record.seqNumber : null,
    record.isLocked ? 1 : 0,
    record.isHidden ? 1 : 0,
    JSON.stringify(Array.isArray(record.permitted) ? record.permitted : []),
    JSON.stringify(Array.isArray(record.rejected) ? record.rejected : []),
    record.notifierEnabled ? 1 : 0,
    record.joinMessage || null,
    record.leaveMessage || null,
    record.createdAt || now,
    now
  );
  return getTempChannel(record.channelId);
}

function deleteTempChannelRecord(channelId) {
  return db.prepare('DELETE FROM temp_voice_channels WHERE channelId = ?').run(channelId).changes > 0;
}

function resetGuildVoice(guildId, scope = 'settings') {
  const result = { settingsReset: false, togglesReset: false, hubsRemoved: 0 };
  if (scope === 'settings' || scope === 'all') {
    const cur = getGuildSettings(guildId);
    saveGuildSettings(guildId, {
      defaultRoleId: null,
      defaultBitrate: DEFAULT_BITRATE,
      defaultUserLimit: 0,
      defaultTextEnabled: false,
      defaultTextCategoryId: null,
      toggles: scope === 'all' ? defaultToggles() : cur.toggles
    });
    db.prepare(`
      UPDATE temp_voice_hubs
      SET roleId = NULL, bitrate = ?, userLimit = 0, textEnabled = 0, textCategoryId = NULL, updatedAt = ?
      WHERE guildId = ?
    `).run(DEFAULT_BITRATE, Date.now(), guildId);
    result.settingsReset = true;
    if (scope === 'all') result.togglesReset = true;
  }
  if (scope === 'toggles') {
    saveGuildSettings(guildId, { toggles: defaultToggles() });
    result.togglesReset = true;
  }
  if (scope === 'hubs' || scope === 'all') {
    result.hubsRemoved = db.prepare('DELETE FROM temp_voice_hubs WHERE guildId = ?').run(guildId).changes;
  }
  return result;
}

function clampBitrate(guild, desiredBitrate) {
  const maxBitrate = Number(guild?.maximumBitrate) || 96000;
  const val = Number(desiredBitrate) || DEFAULT_BITRATE;
  return Math.max(8000, Math.min(maxBitrate, val));
}

function pickNextSequenceNumber(guildId, hubChannelId) {
  const existing = listTempChannels(guildId, hubChannelId);
  const used = new Set(existing.map((c) => c.seqNumber).filter((n) => Number.isInteger(n) && n > 0));
  let n = 1;
  while (used.has(n)) n += 1;
  return n;
}

function formatChannelName(template, { displayName, username, seqNumber, count }) {
  const safeDisplay = String(displayName || username || 'Member').trim().slice(0, 40);
  const safeUser = String(username || safeDisplay).trim().slice(0, 40);
  let out = String(template || DEFAULT_NAME_TEMPLATE)
    .replace(/\{user\}/gi, safeDisplay)
    .replace(/\{username\}/gi, safeUser)
    .replace(/\{num\}/gi, String(seqNumber || count || 1))
    .replace(/\{count\}/gi, String(count || seqNumber || 1));
  out = out.trim();
  if (!out) out = `🔊 Phòng của ${safeDisplay}`;
  return out.slice(0, 100);
}

function computeTempChannelName(guild, hub, member) {
  const existing = listTempChannels(guild.id, hub.channelId);
  const count = existing.length + 1;
  const displayName = member?.displayName || member?.user?.globalName || member?.user?.username || 'Member';
  const username = member?.user?.username || displayName;

  if (hub.mode === 'sequence') {
    const seqNumber = pickNextSequenceNumber(guild.id, hub.channelId);
    const tpl = hub.nameTemplate && hub.nameTemplate.includes('{num}')
      ? hub.nameTemplate
      : `${hub.nameTemplate || '🔊 Phòng'} #{num}`;
    return {
      name: formatChannelName(tpl, { displayName, username, seqNumber, count }),
      seqNumber
    };
  }

  if (hub.mode === 'predefined' && Array.isArray(hub.predefinedNames) && hub.predefinedNames.length > 0) {
    const activeNames = new Set(
      existing
        .map((r) => guild.channels?.cache?.get(r.channelId)?.name?.toLowerCase())
        .filter(Boolean)
    );
    const free = hub.predefinedNames.find((n) => !activeNames.has(n.toLowerCase()));
    if (free) {
      return {
        name: formatChannelName(free, { displayName, username, seqNumber: count, count }),
        seqNumber: null
      };
    }
    const base = hub.predefinedNames[(count - 1) % hub.predefinedNames.length];
    return {
      name: formatChannelName(`${base} #${count}`, { displayName, username, seqNumber: count, count }),
      seqNumber: count
    };
  }

  if (hub.mode === 'clone' && hub.cloneChannelId) {
    const templateCh = guild.channels?.cache?.get(hub.cloneChannelId);
    if (templateCh) {
      const seqNumber = pickNextSequenceNumber(guild.id, hub.channelId);
      const baseName = hub.nameTemplate && hub.nameTemplate !== DEFAULT_NAME_TEMPLATE
        ? hub.nameTemplate
        : `${templateCh.name} #{num}`;
      return {
        name: formatChannelName(baseName, { displayName, username, seqNumber, count }),
        seqNumber
      };
    }
  }

  return {
    name: formatChannelName(hub.nameTemplate || DEFAULT_NAME_TEMPLATE, { displayName, username, seqNumber: count, count }),
    seqNumber: null
  };
}

function formatNotifierMessage(template, { member, channel }) {
  const count = channel?.members ? channel.members.filter((m) => !m.user.bot).size : 0;
  const userMention = member?.id ? `<@${member.id}>` : 'Thành viên';
  const username = member?.displayName || member?.user?.username || 'Member';
  const chName = channel?.name || 'Phòng Voice';
  return String(template || '')
    .replace(/\{user\}/gi, userMention)
    .replace(/\{username\}/gi, username)
    .replace(/\{channel\}/gi, chName)
    .replace(/\{count\}/gi, String(count));
}

async function sendNotifierMessage(guild, record, member, type) {
  if (!guild || !record || !record.notifierEnabled || !member || member.user?.bot) return;
  if (!isFeatureEnabled(guild.id, 'notifier')) return;
  try {
    const vc = guild.channels.cache.get(record.channelId)
      || await guild.channels.fetch(record.channelId).catch(() => null);
    if (!vc) return;
    const tpl = type === 'join'
      ? (record.joinMessage || DEFAULT_JOIN_MESSAGE)
      : (record.leaveMessage || DEFAULT_LEAVE_MESSAGE);
    const text = formatNotifierMessage(tpl, { member, channel: vc });
    if (!text) return;

    const targetCh = record.textChannelId
      ? (guild.channels.cache.get(record.textChannelId) || vc)
      : vc;
    if (typeof targetCh.send === 'function') {
      await targetCh.send({ content: text, allowedMentions: { parse: [] } }).catch(() => {});
    }
  } catch { /* bỏ qua nếu không gửi được */ }
}

async function applyTempRole(member, roleId, add) {
  if (!member || !roleId || member.user?.bot) return;
  try {
    const role = member.guild.roles.cache.get(roleId) || await member.guild.roles.fetch(roleId).catch(() => null);
    if (!role || !role.editable) return;
    if (add && !member.roles.cache.has(roleId)) {
      await member.roles.add(roleId, 'GZW TempVoice: vào phòng voice tạm thời').catch(() => {});
    } else if (!add && member.roles.cache.has(roleId)) {
      await member.roles.remove(roleId, 'GZW TempVoice: rời phòng voice tạm thời').catch(() => {});
    }
  } catch { /* bỏ qua nếu thiếu quyền */ }
}

async function syncCompanionTextAccess(guild, textChannelId, memberId, allow) {
  if (!guild || !textChannelId || !memberId) return;
  try {
    const ch = guild.channels.cache.get(textChannelId) || await guild.channels.fetch(textChannelId).catch(() => null);
    if (!ch || !ch.permissionOverwrites) return;
    if (allow) {
      await ch.permissionOverwrites.edit(memberId, {
        ViewChannel: true,
        SendMessages: true,
        ReadMessageHistory: true
      }).catch(() => {});
    } else {
      await ch.permissionOverwrites.delete(memberId).catch(() => {});
    }
  } catch { /* bỏ qua */ }
}

async function destroyTempChannel(guild, record, reason = 'GZW TempVoice: phòng trống') {
  if (!record) return false;
  deleteTempChannelRecord(record.channelId);

  const pending = pendingDeleteTimers.get(record.channelId);
  if (pending) {
    clearTimeout(pending);
    pendingDeleteTimers.delete(record.channelId);
  }

  if (guild) {
    const vc = guild.channels.cache.get(record.channelId)
      || await guild.channels.fetch(record.channelId).catch(() => null);
    if (vc) {
      await vc.delete(reason).catch(() => {});
    }
    if (record.textChannelId) {
      const tc = guild.channels.cache.get(record.textChannelId)
        || await guild.channels.fetch(record.textChannelId).catch(() => null);
      if (tc) {
        await tc.delete(reason).catch(() => {});
      }
    }
  }
  return true;
}

async function createTempVoiceForMember(member, hub) {
  const guild = member.guild;
  const lockKey = `${guild.id}:${member.id}`;
  if (creatingLocks.has(lockKey)) return null;
  creatingLocks.add(lockKey);

  try {
    const settings = getGuildSettings(guild.id);
    const userProfile = getUserProfile(guild.id, member.id);
    const hubCh = guild.channels.cache.get(hub.channelId)
      || await guild.channels.fetch(hub.channelId).catch(() => null);
    const parentId = hub.categoryId || hubCh?.parentId || null;

    const { name, seqNumber } = computeTempChannelName(guild, hub, member);

    let bitrate = clampBitrate(guild, hub.bitrate || settings.defaultBitrate);
    let userLimit = hub.userLimit > 0 ? hub.userLimit : settings.defaultUserLimit;
    const permissionOverwrites = [];

    if (hub.mode === 'clone' && hub.cloneChannelId) {
      const templateCh = guild.channels.cache.get(hub.cloneChannelId)
        || await guild.channels.fetch(hub.cloneChannelId).catch(() => null);
      if (templateCh && templateCh.type === ChannelType.GuildVoice) {
        bitrate = clampBitrate(guild, templateCh.bitrate || bitrate);
        if (userLimit === 0 && templateCh.userLimit > 0) userLimit = templateCh.userLimit;
        for (const ow of templateCh.permissionOverwrites.cache.values()) {
          permissionOverwrites.push({
            id: ow.id,
            type: ow.type,
            allow: ow.allow.bitfield,
            deny: ow.deny.bitfield
          });
        }
      }
    }

    const meId = guild.members.me?.id || guild.client?.user?.id;
    const ensureOverwrite = (id, type, allowList) => {
      const idx = permissionOverwrites.findIndex((o) => o.id === id);
      if (idx >= 0) permissionOverwrites.splice(idx, 1);
      permissionOverwrites.push({ id, type, allow: allowList });
    };

    if (meId) {
      ensureOverwrite(meId, OverwriteType.Member, [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.Connect,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.EmbedLinks,
        PermissionFlagsBits.ManageChannels,
        PermissionFlagsBits.MoveMembers,
        PermissionFlagsBits.ManageRoles
      ]);
    }
    ensureOverwrite(member.id, OverwriteType.Member, [
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.Connect,
      PermissionFlagsBits.Speak,
      PermissionFlagsBits.Stream,
      PermissionFlagsBits.UseVAD,
      PermissionFlagsBits.SendMessages
    ]);

    const createdVoice = await guild.channels.create({
      name,
      type: ChannelType.GuildVoice,
      parent: parentId || undefined,
      bitrate,
      userLimit: Math.max(0, Math.min(99, Number(userLimit) || 0)),
      permissionOverwrites,
      reason: `GZW TempVoice: tạo phòng cho ${member.user.tag}`
    });

    let moved = false;
    try {
      await member.voice.setChannel(createdVoice, 'GZW TempVoice: chuyển vào phòng vừa tạo');
      moved = true;
    } catch {
      moved = false;
    }

    if (!moved && createdVoice.members.filter((m) => !m.user.bot).size === 0) {
      await createdVoice.delete('GZW TempVoice: người tạo đã rời trước khi chuyển').catch(() => {});
      return null;
    }

    let textChannelId = null;
    const textEnabled = hub.textEnabled || settings.defaultTextEnabled;
    if (textEnabled) {
      const textParent = hub.textCategoryId || settings.defaultTextCategoryId || parentId || undefined;
      const textOverwrites = [
        { id: guild.id, type: OverwriteType.Role, deny: [PermissionFlagsBits.ViewChannel] },
        {
          id: member.id,
          type: OverwriteType.Member,
          allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory]
        }
      ];
      if (meId) {
        textOverwrites.push({
          id: meId,
          type: OverwriteType.Member,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.EmbedLinks,
            PermissionFlagsBits.ManageChannels
          ]
        });
      }
      const textName = `💬-${member.user.username}`.toLowerCase().replace(/[^a-z0-9\-_]/g, '-').slice(0, 90) || 'voice-chat';
      const createdText = await guild.channels.create({
        name: textName,
        type: ChannelType.GuildText,
        parent: textParent,
        permissionOverwrites: textOverwrites,
        reason: `GZW TempVoice: kênh chat riêng cho ${createdVoice.name}`
      }).catch(() => null);

      if (createdText) {
        textChannelId = createdText.id;
      }
    }

    const record = saveTempChannel({
      channelId: createdVoice.id,
      guildId: guild.id,
      hubChannelId: hub.channelId,
      ownerId: member.id,
      textChannelId,
      seqNumber,
      isLocked: false,
      isHidden: false,
      permitted: [],
      rejected: [],
      notifierEnabled: Boolean(userProfile?.notifierEnabled),
      joinMessage: userProfile?.joinMessage || null,
      leaveMessage: userProfile?.leaveMessage || null,
      createdAt: Date.now()
    });

    // Tự động gửi Thẻ Chào Mừng & Bảng Điều Khiển GZW trực tiếp vào Voice Text Chat (và kênh chat riêng nếu có)
    if (isFeatureEnabled(guild.id, 'welcome_interface')) {
      const welcomePayload = buildInVoiceWelcomePayload(guild.client, guild, createdVoice, record);
      if (typeof createdVoice.send === 'function') {
        await createdVoice.send(welcomePayload).catch(() => {});
      }
      if (textChannelId) {
        const tc = guild.channels.cache.get(textChannelId);
        if (tc && typeof tc.send === 'function') {
          await tc.send(welcomePayload).catch(() => {});
        }
      }
    }

    const roleId = hub.roleId || settings.defaultRoleId;
    if (roleId) {
      await applyTempRole(member, roleId, true);
    }

    return record;
  } catch (err) {
    console.error('⚠️ [TempVoice] Lỗi tạo phòng tạm:', err?.message || err);
    return null;
  } finally {
    creatingLocks.delete(lockKey);
  }
}

function scheduleEmptyCheck(guild, channelId) {
  if (pendingDeleteTimers.has(channelId)) return;
  const timer = setTimeout(async () => {
    pendingDeleteTimers.delete(channelId);
    const record = getTempChannel(channelId);
    if (!record) return;
    const ch = guild.channels.cache.get(channelId)
      || await guild.channels.fetch(channelId).catch(() => null);
    if (!ch) {
      await destroyTempChannel(guild, record, 'GZW TempVoice: kênh không còn tồn tại');
      return;
    }
    const humanCount = ch.members.filter((m) => !m.user.bot).size;
    if (humanCount === 0) {
      await destroyTempChannel(guild, record, 'GZW TempVoice: phòng trống tự động xoá');
    }
  }, 1500);
  if (typeof timer.unref === 'function') timer.unref();
  pendingDeleteTimers.set(channelId, timer);
}

async function handleVoiceStateUpdate(oldState, newState) {
  const member = newState?.member || oldState?.member;
  const guild = newState?.guild || oldState?.guild;
  if (!guild || !member || member.user?.bot) return;

  const oldChannelId = oldState?.channelId || null;
  const newChannelId = newState?.channelId || null;
  if (oldChannelId === newChannelId) return;

  const settings = getGuildSettings(guild.id);

  // 1. Rời khỏi phòng voice tạm thời
  let oldRoleId = null;
  if (oldChannelId) {
    const oldTemp = getTempChannel(oldChannelId);
    if (oldTemp) {
      const oldHub = getHub(oldTemp.hubChannelId);
      oldRoleId = oldHub?.roleId || settings.defaultRoleId || null;
      if (oldTemp.textChannelId && member.id !== oldTemp.ownerId) {
        await syncCompanionTextAccess(guild, oldTemp.textChannelId, member.id, false);
      }
      const oldCh = oldState.channel || guild.channels.cache.get(oldChannelId);
      const remainingHumans = oldCh ? oldCh.members.filter((m) => !m.user.bot).size : 0;
      if (remainingHumans === 0) {
        scheduleEmptyCheck(guild, oldChannelId);
      } else if (oldTemp.notifierEnabled) {
        await sendNotifierMessage(guild, oldTemp, member, 'leave');
      }
    }
  }

  // 2. Vào kênh mới
  let newRoleId = null;
  if (newChannelId) {
    const hub = getHub(newChannelId);
    if (hub) {
      const created = await createTempVoiceForMember(member, hub);
      if (created) {
        newRoleId = hub.roleId || settings.defaultRoleId || null;
      }
    } else {
      const newTemp = getTempChannel(newChannelId);
      if (newTemp) {
        const pending = pendingDeleteTimers.get(newChannelId);
        if (pending) {
          clearTimeout(pending);
          pendingDeleteTimers.delete(newChannelId);
        }
        const newHub = getHub(newTemp.hubChannelId);
        newRoleId = newHub?.roleId || settings.defaultRoleId || null;
        if (newTemp.textChannelId) {
          await syncCompanionTextAccess(guild, newTemp.textChannelId, member.id, true);
        }
        if (newRoleId) {
          await applyTempRole(member, newRoleId, true);
        }
        if (newTemp.notifierEnabled && member.id !== newTemp.ownerId) {
          await sendNotifierMessage(guild, newTemp, member, 'join');
        }
      }
    }
  }

  // 3. Gỡ role tạm nếu rời phòng tạm và không chuyển sang phòng dùng cùng role
  if (oldRoleId && oldRoleId !== newRoleId) {
    await applyTempRole(member, oldRoleId, false);
  }
}

async function cleanupStaleTempVoices(client) {
  if (!client?.guilds?.cache) return 0;
  let cleaned = 0;
  const allRows = db.prepare('SELECT * FROM temp_voice_channels').all().map(mapTempChannelRow);
  for (const record of allRows) {
    const guild = client.guilds.cache.get(record.guildId);
    if (!guild) continue;
    const ch = guild.channels.cache.get(record.channelId)
      || await guild.channels.fetch(record.channelId).catch(() => null);
    if (!ch) {
      await destroyTempChannel(guild, record, 'GZW TempVoice: dọn dữ liệu kênh đã mất khi khởi động');
      cleaned += 1;
      continue;
    }
    const humanCount = ch.members.filter((m) => !m.user.bot).size;
    if (humanCount === 0) {
      await destroyTempChannel(guild, record, 'GZW TempVoice: dọn phòng trống khi khởi động');
      cleaned += 1;
    }
  }
  return cleaned;
}

async function runTroubleshoot(guild) {
  const checks = [];
  const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
  const settings = getGuildSettings(guild.id);
  const hubs = listHubs(guild.id);
  const tempChannels = listTempChannels(guild.id);

  const requiredPerms = [
    { flag: PermissionFlagsBits.ManageChannels, name: 'Manage Channels (Tạo/Sửa/Xoá kênh)' },
    { flag: PermissionFlagsBits.MoveMembers, name: 'Move Members (Chuyển/Đuổi thành viên)' },
    { flag: PermissionFlagsBits.ManageRoles, name: 'Manage Roles (Phân quyền kênh & Role tạm)' },
    { flag: PermissionFlagsBits.ViewChannel, name: 'View Channel (Xem kênh)' },
    { flag: PermissionFlagsBits.Connect, name: 'Connect (Kết nối voice)' },
    { flag: PermissionFlagsBits.SendMessages, name: 'Send Messages (Gửi thẻ điều khiển trong voice)' },
    { flag: PermissionFlagsBits.EmbedLinks, name: 'Embed Links (Hiển thị giao diện GZW)' }
  ];

  const missingPerms = [];
  if (me) {
    for (const p of requiredPerms) {
      if (!me.permissions.has(p.flag)) missingPerms.push(p.name);
    }
  }
  if (!me) {
    checks.push({ status: 'error', title: 'Trạng thái Bot', detail: 'Không tải được thông tin thành viên bot trong server.' });
  } else if (missingPerms.length === 0) {
    checks.push({ status: 'ok', title: 'Quyền hạn Bot', detail: 'Đầy đủ 7/7 quyền cần thiết cho hệ thống TempVoice.' });
  } else {
    checks.push({ status: 'error', title: 'Thiếu quyền hạn Bot', detail: missingPerms.map((x) => `• ${x}`).join('\n') });
  }

  if (hubs.length === 0) {
    checks.push({
      status: 'warn',
      title: 'Kênh tạo phòng (Hub)',
      detail: 'Chưa có kênh Hub nào. Dùng `/voice setup default` để tạo ngay!'
    });
  } else {
    let validHubs = 0;
    let removedDeadHubs = 0;
    for (const hub of hubs) {
      const ch = guild.channels.cache.get(hub.channelId)
        || await guild.channels.fetch(hub.channelId).catch(() => null);
      if (!ch) {
        deleteHub(hub.channelId);
        removedDeadHubs += 1;
      } else {
        validHubs += 1;
      }
    }
    if (removedDeadHubs > 0) {
      checks.push({
        status: 'warn',
        title: 'Kênh Hub',
        detail: `Còn **${validHubs}** Hub hoạt động (đã tự dọn **${removedDeadHubs}** Hub bị xoá thủ công).`
      });
    } else {
      checks.push({
        status: 'ok',
        title: 'Kênh Hub',
        detail: `Có **${validHubs}** kênh Hub đang hoạt động bình thường.`
      });
    }
  }

  if (settings.defaultRoleId) {
    const role = guild.roles.cache.get(settings.defaultRoleId)
      || await guild.roles.fetch(settings.defaultRoleId).catch(() => null);
    if (!role) {
      checks.push({ status: 'warn', title: 'Role tạm thời', detail: 'Role đã cấu hình không còn tồn tại. Hãy đặt lại bằng `/voice set role`.' });
    } else if (!role.editable) {
      checks.push({ status: 'error', title: 'Thứ bậc Role tạm', detail: `Bot không thể gắn/gỡ <@&${role.id}> vì role này cao hơn hoặc bằng role cao nhất của Bot.` });
    } else {
      checks.push({ status: 'ok', title: 'Role tạm thời', detail: `Đang hoạt động tốt với <@&${role.id}>.` });
    }
  } else {
    checks.push({ status: 'ok', title: 'Role tạm thời', detail: 'Không bật (tuỳ chọn).' });
  }

  const maxKbps = Math.round((guild.maximumBitrate || 96000) / 1000);
  const cfgKbps = Math.round(settings.defaultBitrate / 1000);
  if (cfgKbps > maxKbps) {
    checks.push({
      status: 'warn',
      title: 'Bitrate mặc định',
      detail: `Đang đặt \`${cfgKbps} kbps\`, vượt giới hạn server (\`${maxKbps} kbps\`). Bot sẽ tự giới hạn ở \`${maxKbps} kbps\`.`
    });
  } else {
    checks.push({ status: 'ok', title: 'Bitrate mặc định', detail: `\`${cfgKbps} kbps\` (giới hạn server: \`${maxKbps} kbps\`).` });
  }

  let staleCleaned = 0;
  for (const tc of tempChannels) {
    const ch = guild.channels.cache.get(tc.channelId)
      || await guild.channels.fetch(tc.channelId).catch(() => null);
    if (!ch || ch.members.filter((m) => !m.user.bot).size === 0) {
      await destroyTempChannel(guild, tc, 'GZW TempVoice troubleshoot cleanup');
      staleCleaned += 1;
    }
  }
  const activeAfter = listTempChannels(guild.id).length;
  checks.push({
    status: 'ok',
    title: 'Phòng Voice tạm thời',
    detail: `Đang hoạt động: **${activeAfter}** phòng${staleCleaned ? ` (đã dọn **${staleCleaned}** phòng rỗng/lỗi)` : ''}.`
  });

  if (settings.interfaceChannelId) {
    const ich = guild.channels.cache.get(settings.interfaceChannelId)
      || await guild.channels.fetch(settings.interfaceChannelId).catch(() => null);
    if (!ich) {
      checks.push({ status: 'warn', title: 'Bảng điều khiển Interface', detail: 'Kênh chứa bảng điều khiển đã bị xoá. Dùng `/voice interface` để gửi lại.' });
    } else {
      checks.push({ status: 'ok', title: 'Bảng điều khiển Interface', detail: `Đã gắn tại <#${ich.id}>.` });
    }
  } else {
    checks.push({ status: 'warn', title: 'Bảng điều khiển Interface', detail: 'Chưa gửi bảng điều khiển cố định. Dùng `/voice interface` để gửi (thẻ trong phòng vẫn tự động hoạt động).' });
  }

  return checks;
}

// ==================== GZW UI BUILDERS ====================

/**
 * Thẻ Chào Mừng & Bảng Điều Khiển GZW tự động gửi ngay trong Voice Text Chat khi vừa tạo phòng
 * (phong cách GZW Obsidian-Purple với 2 dropdown Channel Settings / Channel Permissions + Load/Save Settings + Dashboard).
 */
function buildInVoiceWelcomePayload(client, guild, voiceChannel, record) {
  const channelId = voiceChannel.id;
  const embed = gzwEmbed(client, {
    color: GZW_COLORS.primary,
    section: 'TempVoice • Không Gian Phòng Riêng',
    title: '⚙️ Chào mừng đến với phòng Voice GZW của bạn',
    thumbnail: true,
    description: [
      `👑 **Chủ phòng:** <@${record.ownerId}> · 🔊 **Phòng:** <#${channelId}>`,
      '',
      'Điều khiển nhanh phòng của bạn ngay tại đây:',
      '• Dùng 2 menu **Cài đặt phòng** & **Quyền phòng** bên dưới để chỉnh trực tiếp',
      '• Hoặc gõ lệnh nhanh `/voice name`, `/voice limit`, `/voice lock`, `/voice invite`, `/voice lfm`...',
      '• Quản trị viên có thể tắt thẻ chào này bằng `/voice toggle set` (`welcome_interface`)',
      '',
      '💾 Bấm **Lưu cài đặt** để lưu cấu hình phòng hiện tại làm hồ sơ cá nhân, và bấm **Tải cài đặt** ở những lần tạo phòng sau để áp dụng chỉ trong 1 chạm!'
    ].join('\n'),
    footer: 'GZW TempVoice • Toàn bộ tính năng mở khoá miễn phí 100%'
  });

  const settingsMenu = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`voice:vc:settings:${channelId}`)
      .setPlaceholder('⚙️ Cài đặt phòng (Channel Settings)...')
      .addOptions([
        { label: 'Đổi tên phòng', value: 'rename', emoji: '✏️', description: 'Đặt tên mới cho phòng voice của bạn' },
        { label: 'Đặt giới hạn thành viên', value: 'limit', emoji: '👥', description: 'Giới hạn số lượng người tối đa (0–99)' },
        { label: 'Chỉnh chất lượng Bitrate', value: 'bitrate', emoji: '🎧', description: 'Đổi chất lượng âm thanh (kbps)' },
        { label: 'Đổi vùng máy chủ RTC', value: 'region', emoji: '🌍', description: 'Chọn máy chủ gần nhất (Singapore, Japan...)' },
        { label: 'Đăng tin Tìm đồng đội (LFM)', value: 'lfm', emoji: '📢', description: 'Gửi bảng mời mọi người tham gia phòng' },
        { label: 'Xem thông tin phòng', value: 'info', emoji: '📋', description: 'Xem chi tiết cấu hình & trạng thái phòng' },
        { label: 'Xoá phòng ngay', value: 'delete', emoji: '🗑️', description: 'Đóng và xoá phòng voice tạm thời lập tức' }
      ])
  );

  const permsMenu = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`voice:vc:perms:${channelId}`)
      .setPlaceholder('🛡️ Quyền phòng & Thành viên (Channel Permissions)...')
      .addOptions([
        { label: 'Khoá phòng (Lock)', value: 'lock_on', emoji: '🔒', description: 'Ngăn người lạ tự động vào phòng' },
        { label: 'Mở khoá phòng (Unlock)', value: 'lock_off', emoji: '🔓', description: 'Cho phép mọi người vào phòng bình thường' },
        { label: 'Ẩn phòng (Hide)', value: 'hide_on', emoji: '🙈', description: 'Ẩn phòng khỏi danh sách của @everyone' },
        { label: 'Hiện phòng (Unhide)', value: 'hide_off', emoji: '👁️', description: 'Hiển thị phòng công khai trở lại' },
        { label: 'Cho phép thành viên (Permit)', value: 'permit', emoji: '✅', description: 'Cấp quyền xem & vào phòng cho thành viên chỉ định' },
        { label: 'Chặn thành viên (Reject)', value: 'reject', emoji: '🚫', description: 'Chặn và ngắt kết nối thành viên khỏi phòng' },
        { label: 'Mời thành viên (Invite)', value: 'invite', emoji: '✉️', description: 'Tự cấp quyền & gửi lời mời kèm link vào phòng' },
        { label: 'Đuổi khỏi phòng (Kick)', value: 'kick', emoji: '👢', description: 'Ngắt kết nối thành viên đang ở trong phòng' },
        { label: 'Nhận quyền chủ phòng (Claim)', value: 'claim', emoji: '👑', description: 'Nhận quyền chủ phòng nếu chủ cũ đã rời đi' },
        { label: 'Chuyển chủ phòng (Transfer)', value: 'transfer', emoji: '🔄', description: 'Chuyển quyền sở hữu phòng cho người khác' }
      ])
  );

  const buttonsRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`voice:vc:load_preset:${channelId}`)
      .setLabel('Tải cài đặt')
      .setEmoji('⚙️')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`voice:vc:save_preset:${channelId}`)
      .setLabel('Lưu cài đặt')
      .setEmoji('💾')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`voice:vc:notifier:${channelId}`)
      .setLabel(record.notifierEnabled ? 'Vào/Ra: BẬT' : 'Vào/Ra: TẮT')
      .setEmoji('🔔')
      .setStyle(record.notifierEnabled ? ButtonStyle.Success : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setLabel('Dashboard')
      .setEmoji('🌐')
      .setStyle(ButtonStyle.Link)
      .setURL(DASHBOARD_URL)
  );

  return { embeds: [embed], components: [settingsMenu, permsMenu, buttonsRow] };
}

function buildLfmPayload(client, guild, voiceChannel, record, hostMember, messageText, inviteUrl) {
  const humanCount = voiceChannel.members.filter((m) => !m.user.bot).size;
  const slotsText = voiceChannel.userLimit > 0 ? `${humanCount} / ${voiceChannel.userLimit}` : `${humanCount} / ∞`;
  const bitrateKbps = Math.round((voiceChannel.bitrate || DEFAULT_BITRATE) / 1000);
  const regionText = voiceChannel.rtcRegion || 'Auto';
  const hostAvatar = hostMember?.displayAvatarURL?.({ size: 256 }) || undefined;

  const embed = gzwEmbed(client, {
    color: GZW_COLORS.primary,
    section: 'TempVoice • Tìm Đồng Đội (LFM)',
    title: `📢 Đang tìm thành viên vào phòng: ${voiceChannel.name}`,
    thumbnail: hostAvatar || true,
    description: [
      messageText ? `> 💬 *"${messageText}"*` : '> 🎮 Phòng đang mở cửa chào đón thành viên mới — bấm nút bên dưới để vào ngay!',
      '',
      `👑 **Chủ phòng:** <@${record.ownerId}>`,
      `🔊 **Kênh Voice:** <#${voiceChannel.id}>`,
      `👥 **Chỗ trống:** \`${slotsText}\` · 🎧 \`${bitrateKbps} kbps\` · 🌍 \`${regionText}\``
    ].join('\n'),
    footer: 'GZW TempVoice LFM • Bấm nút bên dưới để tham gia phòng ngay'
  });

  const components = [];
  if (inviteUrl) {
    components.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setLabel('Tham gia phòng Voice')
          .setEmoji('🔊')
          .setStyle(ButtonStyle.Link)
          .setURL(inviteUrl)
      )
    );
  }
  return { embeds: [embed], components };
}

function buildGetStartedEmbed(client, guild) {
  const hubs = guild ? listHubs(guild.id) : [];
  const activeRooms = guild ? listTempChannels(guild.id) : [];
  const settings = guild ? getGuildSettings(guild.id) : null;

  const statusLine = guild
    ? `> 📡 **Trạng thái máy chủ:** \`${hubs.length}\` Hub · \`${activeRooms.length}\` phòng đang mở · Bitrate \`${Math.round((settings?.defaultBitrate || DEFAULT_BITRATE) / 1000)} kbps\``
    : null;

  return gzwEmbed(client, {
    color: GZW_COLORS.primary,
    section: 'TempVoice • Bắt Đầu Nhanh',
    title: '🎙️ Hệ Thống Phòng Voice Tạm Thời — GZW TempVoice',
    thumbnail: true,
    description: [
      statusLine,
      statusLine ? '' : null,
      '**🛠️ Quản trị — Tạo kênh Hub (`/voice setup`):**',
      '`/voice setup default` · `/voice setup predefined` · `/voice setup sequence` · `/voice setup clone`',
      '',
      '**⚙️ Quản trị — Cài đặt & Bảng điều khiển:**',
      '`/voice set channel` · `/voice set role` · `/voice set bitrate` · `/voice set text`',
      '`/voice toggle list` · `/voice toggle set` · `/voice reset` · `/voice interface` · `/voice troubleshoot`',
      '',
      '**🎛️ Thành viên — Điều khiển phòng trực tiếp (`/voice`):**',
      '`/voice name` — Đổi tên phòng · `/voice limit` — Đặt giới hạn người',
      '`/voice lock` / `/voice unlock` — Khoá & mở khoá phòng',
      '`/voice hide` / `/voice unhide` — Ẩn & hiện phòng khỏi @everyone',
      '`/voice permit` / `/voice reject` — Cấp quyền hoặc chặn thành viên/role',
      '`/voice invite` — Mời thành viên vào phòng · `/voice kick` — Đuổi khỏi phòng',
      '`/voice claim` / `/voice transfer` — Nhận hoặc chuyển quyền chủ phòng',
      '`/voice lfm` — Đăng tin tìm đồng đội · `/voice bitrate` · `/voice region`',
      '',
      '**💾 Hồ sơ cá nhân & Thông báo Vào/Ra:**',
      '`/voice profile save|load|view|reset` — Lưu & tải cấu hình phòng cá nhân 1 chạm',
      '`/voice notifier messages|toggle` — Tuỳ chỉnh & bật/tắt thông báo người vào/rời phòng',
      '',
      '✨ *Mỗi khi tạo phòng, bot tự gửi **Thẻ điều khiển GZW** ngay trong chat kênh Voice để bạn thao tác cực nhanh!*'
    ].filter((line) => line !== null).join('\n'),
    footer: 'GZW TempVoice • 25 chức năng gom gọn trong 1 lệnh /voice duy nhất'
  });
}

function buildInterfacePayload(client, guildId) {
  const settings = getGuildSettings(guildId);
  const t = settings.toggles;
  const mark = (key) => (t[key] === false ? ' *(tắt)*' : '');

  const embed = gzwEmbed(client, {
    color: GZW_COLORS.primary,
    section: 'TempVoice • Bảng Điều Khiển',
    title: '🎛️ Bảng Điều Khiển Phòng Voice Tạm Thời',
    thumbnail: true,
    description: [
      'Tham gia kênh **Hub Tạo Phòng** để bot tự động mở phòng voice riêng cho bạn.',
      'Sau khi ở trong phòng, hãy bấm các nút bên dưới (hoặc dùng trực tiếp `/voice ...`):',
      '',
      '**🛠️ Quản lý phòng**',
      `> ✏️ **Đổi tên**${mark('rename')} · 👥 **Giới hạn**${mark('limit')} · 🔒 **Khoá/Mở**${mark('lock')} · 👁️ **Ẩn/Hiện**${mark('hide')} · 🎧 **Bitrate**${mark('bitrate')}`,
      '',
      '**👥 Thành viên & Quyền sở hữu**',
      `> ✅ **Cho phép**${mark('permit')} · 🚫 **Chặn**${mark('reject')} · 👢 **Đuổi**${mark('kick')} · 👑 **Nhận phòng**${mark('claim')} · 🔄 **Chuyển chủ**${mark('transfer')}`,
      '',
      '**⚙️ Tiện ích & Nâng cao**',
      `> ✉️ **Mời**${mark('invite')} · 📢 **Tìm người (LFM)**${mark('lfm')} · 🌍 **Vùng RTC**${mark('region')} · 📋 **Thông tin** · 🗑️ **Xoá phòng**${mark('delete')}`
    ].join('\n'),
    footer: 'GZW TempVoice • Mọi nút bấm bền bỉ 24/7 kể cả sau khi bot khởi động lại'
  });

  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('voice:ui:rename').setLabel('Đổi tên').setEmoji('✏️').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('voice:ui:limit').setLabel('Giới hạn').setEmoji('👥').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('voice:ui:lock').setLabel('Khoá / Mở').setEmoji('🔒').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('voice:ui:hide').setLabel('Ẩn / Hiện').setEmoji('👁️').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('voice:ui:bitrate').setLabel('Bitrate').setEmoji('🎧').setStyle(ButtonStyle.Secondary)
  );

  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('voice:ui:permit').setLabel('Cho phép').setEmoji('✅').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('voice:ui:reject').setLabel('Chặn').setEmoji('🚫').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('voice:ui:kick').setLabel('Đuổi').setEmoji('👢').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('voice:ui:claim').setLabel('Nhận phòng').setEmoji('👑').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('voice:ui:transfer').setLabel('Chuyển chủ').setEmoji('🔄').setStyle(ButtonStyle.Secondary)
  );

  const row3 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('voice:ui:invite').setLabel('Mời').setEmoji('✉️').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('voice:ui:lfm').setLabel('Tìm người').setEmoji('📢').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('voice:ui:region').setLabel('Vùng RTC').setEmoji('🌍').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('voice:ui:info').setLabel('Thông tin').setEmoji('📋').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('voice:ui:delete').setLabel('Xoá phòng').setEmoji('🗑️').setStyle(ButtonStyle.Danger)
  );

  return { embeds: [embed], components: [row1, row2, row3] };
}

function buildToggleListEmbed(client, guildId) {
  const settings = getGuildSettings(guildId);
  const lines = Object.entries(TOGGLE_FEATURES).map(([key, meta]) => {
    const on = settings.toggles[key] !== false;
    const badge = on ? '🟢 **BẬT**' : '🔴 **TẮT**';
    return `${meta.emoji} \`${key}\` — **${meta.label}** · ${badge}\n└ *${meta.desc}*`;
  });

  return gzwEmbed(client, {
    color: GZW_COLORS.secondary,
    section: 'TempVoice • Tính Năng Bật / Tắt',
    title: '🎚️ Danh Sách Tính Năng Điều Khiển Phòng Voice',
    description: lines.join('\n'),
    footer: 'Dùng /voice toggle set <tính-năng> <bật/tắt> để thay đổi'
  });
}

function buildRoomInfoEmbed(client, guild, voiceChannel, record) {
  const humanCount = voiceChannel.members.filter((m) => !m.user.bot).size;
  const limitText = voiceChannel.userLimit > 0 ? `${humanCount}/${voiceChannel.userLimit}` : `${humanCount} / ∞`;
  const bitrateKbps = Math.round((voiceChannel.bitrate || DEFAULT_BITRATE) / 1000);
  const regionText = voiceChannel.rtcRegion || 'auto (Tự động)';
  const createdTs = Math.floor((record.createdAt || Date.now()) / 1000);

  return gzwEmbed(client, {
    color: GZW_COLORS.info,
    section: 'TempVoice • Thông Tin Phòng',
    title: `🔊 ${voiceChannel.name}`,
    fields: [
      { name: '👑 Chủ phòng', value: `<@${record.ownerId}>`, inline: true },
      { name: '👥 Thành viên', value: `\`${limitText}\``, inline: true },
      { name: '🎧 Bitrate', value: `\`${bitrateKbps} kbps\``, inline: true },
      { name: '🔒 Trạng thái khoá', value: record.isLocked ? '🔒 Đang khoá' : '🔓 Đang mở', inline: true },
      { name: '👁️ Hiển thị', value: record.isHidden ? '🙈 Đang ẩn' : '👁️ Công khai', inline: true },
      { name: '🌍 Vùng RTC', value: `\`${regionText}\``, inline: true },
      { name: '🔔 Thông báo Vào/Ra', value: record.notifierEnabled ? '🟢 Đang bật' : '🔴 Đang tắt', inline: true },
      {
        name: '💬 Kênh chat riêng',
        value: record.textChannelId ? `<#${record.textChannelId}>` : '`Chat tích hợp trong Voice`',
        inline: true
      },
      { name: '🕒 Tạo lúc', value: `<t:${createdTs}:R>`, inline: true },
      {
        name: '✅ Đã cấp quyền / 🚫 Đã chặn',
        value: `Cho phép: **${record.permitted.length}** · Chặn: **${record.rejected.length}**`,
        inline: false
      }
    ],
    footer: 'GZW TempVoice • Thông tin cập nhật thời gian thực'
  });
}

module.exports = {
  DASHBOARD_URL,
  TOGGLE_FEATURES,
  RTC_REGIONS,
  HUB_MODE_LABELS,
  DEFAULT_NAME_TEMPLATE,
  DEFAULT_SEQUENCE_TEMPLATE,
  DEFAULT_BITRATE,
  DEFAULT_JOIN_MESSAGE,
  DEFAULT_LEAVE_MESSAGE,
  defaultToggles,
  getGuildSettings,
  saveGuildSettings,
  isFeatureEnabled,
  setFeatureToggle,
  getUserProfile,
  saveUserProfile,
  resetUserProfile,
  applyProfileToChannel,
  getHub,
  listHubs,
  upsertHub,
  updateHub,
  deleteHub,
  getTempChannel,
  listTempChannels,
  saveTempChannel,
  deleteTempChannelRecord,
  resetGuildVoice,
  clampBitrate,
  pickNextSequenceNumber,
  formatChannelName,
  computeTempChannelName,
  formatNotifierMessage,
  sendNotifierMessage,
  createTempVoiceForMember,
  destroyTempChannel,
  handleVoiceStateUpdate,
  cleanupStaleTempVoices,
  runTroubleshoot,
  buildInVoiceWelcomePayload,
  buildLfmPayload,
  buildGetStartedEmbed,
  buildInterfacePayload,
  buildToggleListEmbed,
  buildRoomInfoEmbed
};
