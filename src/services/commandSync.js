'use strict';

/**
 * Tự động đồng bộ Slash Commands cho chế độ Bot Công Khai (Public Multi-Server):
 * - Toàn bộ lệnh công khai (~72 lệnh) được đăng ký TOÀN CỤC (Global) để MỌI server ngoài mời bot
 *   đều dùng được đầy đủ lệnh mà không bị trùng lệnh.
 * - Các lệnh riêng tư của Chủ sở hữu (/hqmt) CHỈ đăng ký riêng cho Home Guild & server do Chủ Bot
 *   sở hữu, giúp server ngoài luôn gọn sạch và bảo mật tuyệt đối.
 * Bản quyền thuộc về HQMT • GZW Team
 */

const crypto = require('crypto');
const env = require('../config/env');
const { HOME_GUILD_ID, BOT_OWNER_ID, isPrivateCommand } = require('./publicGuild');

const HASH_KEY = 'commandsHashPublicV2';
const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');

let syncedInProcess = false;

function splitPublicAndPrivateCommands(client) {
  const publicBody = [];
  const privateBody = [];
  for (const cmd of client.commands.values()) {
    const json = cmd.data.toJSON();
    if (isPrivateCommand(cmd)) privateBody.push(json);
    else publicBody.push(json);
  }
  return { publicBody, privateBody };
}

function getPrivateTargetGuildIds(client) {
  const ids = new Set();
  if (HOME_GUILD_ID && client.guilds?.cache?.has(HOME_GUILD_ID)) {
    ids.add(HOME_GUILD_ID);
  }
  for (const g of client.guilds?.cache?.values?.() || []) {
    if (g.ownerId === BOT_OWNER_ID) ids.add(g.id);
  }
  if (!ids.size && HOME_GUILD_ID) ids.add(HOME_GUILD_ID);
  return [...ids].sort();
}

async function syncPrivateCommandsForGuild(client, guild) {
  if (!client?.application || !guild) return false;
  if (guild.id !== HOME_GUILD_ID && guild.ownerId !== BOT_OWNER_ID) return false;
  const { privateBody } = splitPublicAndPrivateCommands(client);
  if (!privateBody.length) return false;
  await client.application.commands.set(privateBody, guild.id).catch(() => {});
  return true;
}

async function syncCommands(client, { force = false } = {}) {
  if (!force && !env.AUTO_DEPLOY_COMMANDS) {
    syncedInProcess = true;
    return { status: 'disabled' };
  }

  const { publicBody, privateBody } = splitPublicAndPrivateCommands(client);
  const privateGuildIds = getPrivateTargetGuildIds(client);
  const hash = sha256(JSON.stringify({
    mode: 'public-global-v2',
    publicBody,
    privateBody,
    privateGuildIds
  }));

  const { local } = require('../database/meta');
  if (!force && local.get(HASH_KEY) === hash) {
    syncedInProcess = true;
    console.log(`✅ [commandSync] ${publicBody.length} lệnh công khai (Global) + ${privateBody.length} lệnh riêng tư đã đồng bộ sẵn.`);
    return { status: 'unchanged', count: publicBody.length + privateBody.length };
  }

  if (!client.application) throw new Error('client.application chưa sẵn sàng');
  console.log(`⏳ [commandSync] Đang đồng bộ ${publicBody.length} lệnh công khai (Global) & ${privateBody.length} lệnh riêng tư (${privateGuildIds.length} server chủ)...`);

  // 1) Đăng ký toàn bộ lệnh công khai TOÀN CỤC để mọi server ngoài đều nhận đủ lệnh
  await client.application.commands.set(publicBody);

  // 2) Đăng ký riêng các lệnh riêng tư (/hqmt) cho Home Guild / Server do Chủ Bot sở hữu (không trùng với lệnh Global!)
  for (const gid of privateGuildIds) {
    try {
      await client.application.commands.set(privateBody, gid);
    } catch (err) {
      console.warn(`⚠️ [commandSync] Không đồng bộ được lệnh riêng tư cho guild ${gid}: ${err.message}`);
    }
  }

  local.set(HASH_KEY, hash);
  syncedInProcess = true;
  console.log(`✅ [commandSync] Đã mở Bot Công Khai: ${publicBody.length} lệnh Global cho mọi server + ${privateBody.length} lệnh riêng tư tại ${privateGuildIds.length} server chủ!`);
  return { status: 'synced', count: publicBody.length + privateBody.length };
}

const isSynced = () => syncedInProcess;

module.exports = {
  syncCommands,
  syncPrivateCommandsForGuild,
  splitPublicAndPrivateCommands,
  isSynced
};
