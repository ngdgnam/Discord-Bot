'use strict';

const { AuditLogEvent, PermissionFlagsBits } = require('discord.js');
const db = require('../database/db');
const { GZW_COLORS, gzwEmbed } = require('./theme');
const { isHomeGuild, resolveOwnGuildChannel } = require('./publicGuild');

const ALERT_CHANNEL_ID = '1562827078099796028';
const ANTINUKE_OWNER_ID = '1015763488938938388';

// Theo dõi tần suất gửi tin nhắn của Bot / Webhook / External App (theo guild + nguồn)
const floodTracker = new Map();
const everyoneTracker = new Map();
const alertCooldown = new Map();
const neutralizingLocks = new Set();

const FLOOD_WINDOW_MS = 6_000;
const FLOOD_LIMIT = 5;           // >= 5 tin nhắn / 6 giây từ cùng 1 bot/webhook/app
const EVERYONE_WINDOW_MS = 12_000;
const EVERYONE_MSG_LIMIT = 2;    // >= 2 tin nhắn chứa @everyone/@here trong 12 giây
const EVERYONE_REPEAT_IN_MSG = 2; // hoặc lặp >= 2 lần @everyone/@here ngay trong 1 tin nhắn!
const MASS_MENTION_LIMIT = 8;

setInterval(() => {
  const now = Date.now();
  for (const [k, list] of floodTracker) {
    const alive = list.filter((t) => now - t < FLOOD_WINDOW_MS);
    if (alive.length) floodTracker.set(k, alive);
    else floodTracker.delete(k);
  }
  for (const [k, list] of everyoneTracker) {
    const alive = list.filter((t) => now - t < EVERYONE_WINDOW_MS);
    if (alive.length) everyoneTracker.set(k, alive);
    else everyoneTracker.delete(k);
  }
  for (const [k, ts] of alertCooldown) {
    if (now - ts > 60_000) alertCooldown.delete(k);
  }
}, 2 * 60_000).unref();

function isWhitelisted(guildId, id) {
  if (!guildId || !id) return false;
  if (id === ANTINUKE_OWNER_ID) return true;
  try {
    return Boolean(db.prepare('SELECT 1 FROM antinuke_whitelist WHERE guildId = ? AND userId = ?').get(guildId, id));
  } catch {
    return false;
  }
}

function countEveryonePings(message) {
  const content = String(message.content || '');
  const matches = content.match(/@(?:everyone|here)\b/gi);
  const rawCount = matches ? matches.length : 0;
  return Math.max(rawCount, message.mentions?.everyone ? 1 : 0);
}

function detectBotNukeReason(message) {
  const guildId = message.guildId;
  const sourceKey = `${guildId}:${message.webhookId || message.applicationId || message.author?.id || message.author?.username || 'unknown'}`;
  const now = Date.now();

  // 1. Lặp @everyone / @here nhiều lần trong cùng 1 tin nhắn (dấu hiệu đặc trưng của Nuke Bot / External App)
  const everyoneCount = countEveryonePings(message);
  if (everyoneCount >= EVERYONE_REPEAT_IN_MSG) {
    return {
      code: 'mass_everyone_single',
      label: `Spam @everyone/@here (${everyoneCount} lần trong 1 tin nhắn)`
    };
  }

  // 2. Spam @everyone / @here liên tiếp nhiều tin
  if (everyoneCount >= 1) {
    const evList = (everyoneTracker.get(sourceKey) || []).filter((t) => now - t < EVERYONE_WINDOW_MS);
    evList.push(now);
    everyoneTracker.set(sourceKey, evList);
    if (evList.length >= EVERYONE_MSG_LIMIT) {
      return {
        code: 'mass_everyone_burst',
        label: `Spam @everyone/@here liên tiếp (${evList.length} tin / ${EVERYONE_WINDOW_MS / 1000}s)`
      };
    }
  }

  // 3. Mention hàng loạt user/role trong 1 tin nhắn
  const mentionCount = (message.mentions?.users?.size || 0) + (message.mentions?.roles?.size || 0);
  if (mentionCount >= MASS_MENTION_LIMIT) {
    return {
      code: 'mass_mention',
      label: `Mass-mention ${mentionCount} đối tượng trong 1 tin nhắn`
    };
  }

  // 4. Flood tốc độ cao (>= 5 tin / 6 giây)
  const flList = (floodTracker.get(sourceKey) || []).filter((t) => now - t < FLOOD_WINDOW_MS);
  flList.push(now);
  floodTracker.set(sourceKey, flList);
  if (flList.length >= FLOOD_LIMIT) {
    return {
      code: 'bot_flood',
      label: `Flood tốc độ cao (${flList.length} tin / ${FLOOD_WINDOW_MS / 1000}s)`
    };
  }

  return null;
}

async function purgeChannelNukeMessages(channel, { authorId, authorName, webhookId, applicationId }) {
  let deleted = 0;
  try {
    const recent = await channel.messages.fetch({ limit: 30 }).catch(() => null);
    if (!recent) return 0;
    const cutoff = Date.now() - 45_000;
    const targets = recent.filter((m) => {
      if (m.createdTimestamp < cutoff) return false;
      if (webhookId && m.webhookId === webhookId) return true;
      if (applicationId && m.applicationId === applicationId) return true;
      if (authorId && m.author?.id === authorId) return true;
      if (authorName && m.author?.bot && m.author?.username === authorName) return true;
      return false;
    });
    if (targets.size === 1) {
      await targets.first().delete().then(() => { deleted = 1; }).catch(() => {});
    } else if (targets.size > 1 && typeof channel.bulkDelete === 'function') {
      const res = await channel.bulkDelete(targets, true).catch(() => null);
      deleted = res?.size || 0;
    }
  } catch { /* bỏ qua */ }
  return deleted;
}

async function deleteMatchingWebhooks(guild, channel, { webhookId, authorName }) {
  const removed = [];
  const seenIds = new Set();

  const tryDelete = async (wh) => {
    if (!wh || seenIds.has(wh.id)) return;
    seenIds.add(wh.id);
    const ok = await wh.delete('GZW Anti-Nuke: Tự động xoá Webhook spam/nuke').then(() => true).catch(() => false);
    if (ok) removed.push(`${wh.name} (\`${wh.id}\`)`);
  };

  try {
    if (typeof channel.fetchWebhooks === 'function') {
      const chHooks = await channel.fetchWebhooks().catch(() => null);
      if (chHooks) {
        for (const wh of chHooks.values()) {
          if ((webhookId && wh.id === webhookId) || (authorName && wh.name === authorName)) {
            await tryDelete(wh);
          }
        }
      }
    }
  } catch { /* bỏ qua */ }

  // Dự phòng: nếu webhookId chưa bị xoá ở channel (vd thread/parent), quét thêm guild webhooks
  if (webhookId && !seenIds.has(webhookId)) {
    try {
      const gHooks = await guild.fetchWebhooks().catch(() => null);
      const target = gHooks?.get(webhookId);
      if (target) await tryDelete(target);
    } catch { /* bỏ qua */ }
  }

  return removed;
}

async function lockChannelExternalApps(guild, channel) {
  try {
    const targetCh = channel.isThread?.() ? channel.parent : channel;
    if (!targetCh || !targetCh.permissionOverwrites) return false;
    await targetCh.permissionOverwrites.edit(
      guild.roles.everyone,
      {
        UseExternalApps: false,
        MentionEveryone: false
      },
      { reason: 'GZW Anti-Nuke: Khoá External App & MentionEveryone do phát hiện App/Webhook Nuke' }
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Bộ phòng thủ dự phòng đa tầng cho Bot Nuke / Webhook Spam / External User-Installed App
 * (bao gồm các [APP] không có trong danh sách thành viên, không lấy được ID hoặc không xác định).
 * Trả về true nếu tin nhắn đã bị chặn & xử lý.
 */
async function handleBotOrAppMessage(message, client) {
  if (!message?.guild || message.system) return false;
  const isBotOrWebhook = Boolean(message.author?.bot || message.webhookId || message.applicationId);
  if (!isBotOrWebhook) return false;

  const guild = message.guild;
  const home = isHomeGuild(guild.id);
  const anSettings = require('./antinuke').getAntiNukeSettings(guild.id);
  if (!home && !anSettings.enabled) return false;
  const authorId = message.author?.id || null;

  // Bỏ qua chính GZW Bot và các bot đã được whitelist
  if (authorId && (authorId === client?.user?.id || isWhitelisted(guild.id, authorId))) return false;
  if (message.applicationId && (message.applicationId === client?.user?.id || isWhitelisted(guild.id, message.applicationId))) {
    return false;
  }

  const trigger = detectBotNukeReason(message);
  if (!trigger) return false;

  // Xoá ngay tin nhắn hiện tại trước tiên để giảm sát thương tức thì
  await message.delete().catch(() => {});

  const lockKey = `${guild.id}:${message.webhookId || message.applicationId || authorId || message.author?.username || 'unknown'}`;
  if (neutralizingLocks.has(lockKey)) return true;
  neutralizingLocks.add(lockKey);

  try {
    const actions = [];
    const authorName = message.author?.username || 'Unknown APP';
    const webhookId = message.webhookId || null;
    const applicationId = message.applicationId || null;

    // 1. Quét sạch tin nhắn nuke còn sót trong kênh (45s gần nhất)
    const purged = await purgeChannelNukeMessages(message.channel, {
      authorId,
      authorName,
      webhookId,
      applicationId
    });
    if (purged > 0) actions.push(`🧹 Đã quét sạch **${purged} tin nhắn** nuke trong <#${message.channelId}>`);

    // 2. Xác định nguồn tấn công & vô hiệu hoá tương ứng
    let sourceType = '❓ APP KHÔNG XÁC ĐỊNH';
    let culpritUser = null;

    // 2a. Trường hợp WEBHOOK
    if (webhookId) {
      sourceType = '🪝 WEBHOOK NUKE';
      const deletedHooks = await deleteMatchingWebhooks(guild, message.channel, { webhookId, authorName });
      if (deletedHooks.length) {
        actions.push(`💥 Đã xoá vĩnh viễn Webhook: ${deletedHooks.join(', ')}`);
      } else {
        actions.push(`⚠️ Không thể xoá Webhook \`${webhookId}\` (kiểm tra quyền ManageWebhooks của bot)`);
      }

      // Tra Audit Log xem ai đã tạo webhook
      try {
        const logs = await guild.fetchAuditLogs({ type: AuditLogEvent.WebhookCreate, limit: 6 });
        const entry = logs.entries.find((e) => e.target?.id === webhookId);
        if (entry?.executor) culpritUser = entry.executor;
      } catch { /* bỏ qua */ }
    }

    // 2b. Trường hợp User-Installed External App (có interactionMetadata / interaction nhưng APP không ở trong server!)
    const invoker = message.interactionMetadata?.user || message.interaction?.user || null;
    if (invoker) {
      culpritUser = invoker;
    }

    // 2c. Thử tìm xem bot có phải là thành viên trong server không -> KICK / BAN ngay!
    let guildBotMember = null;
    if (authorId && !webhookId) {
      guildBotMember = guild.members.cache.get(authorId)
        || await guild.members.fetch(authorId).catch(() => null);
    }

    if (guildBotMember) {
      sourceType = '🤖 BOT NUKE TRONG SERVER';
      const reason = `GZW Anti-Nuke: Bot spam/nuke (${trigger.label})`;
      let kicked = false;
      if (guildBotMember.bannable) {
        kicked = await guildBotMember.ban({ reason }).then(() => true).catch(() => false);
        if (kicked) actions.push(`🔨 Đã **BAN** bot nuke <@${authorId}> (\`${authorName}\` · \`${authorId}\`)`);
      }
      if (!kicked && guildBotMember.kickable) {
        kicked = await guildBotMember.kick(reason).then(() => true).catch(() => false);
        if (kicked) actions.push(`👢 Đã **KICK** bot nuke <@${authorId}> (\`${authorName}\` · \`${authorId}\`)`);
      }
      if (!kicked) {
        // Fallback gọi thẳng API kick theo ID
        const fb = await guild.members.kick(authorId, reason).then(() => true).catch(() => false);
        actions.push(fb
          ? `👢 Đã **KICK** bot nuke \`${authorId}\` (fallback)`
          : `⚠️ Không đủ quyền Kick/Ban bot \`${authorName}\` (\`${authorId}\`) — hãy kéo role GZW lên cao hơn!`);
      }
    } else if (!webhookId) {
      // Không có trong guild.members VÀ không phải webhook -> 99% là User-Installed External App hoặc App ẩn danh!
      sourceType = invoker ? '🧩 EXTERNAL APP (User-Installed)' : '❓ APP ẨN DANH / KHÔNG XÁC ĐỊNH';

      // Dự phòng 1: Quét luôn webhook trùng tên trong kênh (phòng trường hợp Discord ẩn webhookId)
      const hiddenHooks = await deleteMatchingWebhooks(guild, message.channel, { webhookId: null, authorName });
      if (hiddenHooks.length) {
        actions.push(`💥 Đã phát hiện & xoá Webhook ẩn trùng tên: ${hiddenHooks.join(', ')}`);
      }

      // Dự phòng 2: Nếu có authorId, thử ban phòng ngừa theo ID (chặn vĩnh viễn không cho mời lại)
      if (authorId && /^\d{15,25}$/.test(authorId)) {
        const preBan = await guild.members.ban(authorId, {
          reason: `GZW Anti-Nuke: Chặn External/Unknown App Nuke (${trigger.label})`
        }).then(() => true).catch(() => false);
        if (preBan) actions.push(`🔨 Đã **BAN theo ID** app \`${authorName}\` (\`${authorId}\`)`);
      }

      // Dự phòng 3: Khoá quyền UseExternalApps & MentionEveryone của @everyone tại kênh bị tấn công
      const locked = await lockChannelExternalApps(guild, message.channel);
      if (locked) {
        actions.push(`🔒 Đã tự động khoá quyền **UseExternalApps** & **MentionEveryone** trên <#${message.channelId}> để cắt đứt nguồn nuke!`);
      }
    }

    // 3. Nếu truy ra được thủ phạm thật (người bấm lệnh External App hoặc người tạo Webhook)
    if (culpritUser && culpritUser.id !== guild.ownerId && !isWhitelisted(guild.id, culpritUser.id)) {
      const culpritMember = guild.members.cache.get(culpritUser.id)
        || await guild.members.fetch(culpritUser.id).catch(() => null);
      if (culpritMember) {
        const culpritReason = `GZW Anti-Nuke: Dùng ${sourceType} spam/nuke tại #${message.channel.name}`;
        if (culpritMember.kickable) {
          const ok = await culpritMember.kick(culpritReason).then(() => true).catch(() => false);
          if (ok) actions.push(`👢 Đã **KICK thủ phạm kích hoạt**: <@${culpritUser.id}> (\`${culpritUser.tag || culpritUser.username}\`)`);
        } else if (culpritMember.moderatable) {
          const ok = await culpritMember.timeout(24 * 60 * 60_000, culpritReason).then(() => true).catch(() => false);
          if (ok) actions.push(`🔇 Đã **TIMEOUT 24h thủ phạm kích hoạt**: <@${culpritUser.id}>`);
        }
      }
    }

    // 4. Gửi báo cáo cảnh báo về kênh log Anti-Nuke của chính server này (giãn cách 15s/nguồn)
    const lastAlert = alertCooldown.get(lockKey) || 0;
    if (Date.now() - lastAlert >= 15_000) {
      alertCooldown.set(lockKey, Date.now());
      const targetAlertId = anSettings.logChannelId || (home ? ALERT_CHANNEL_ID : null);
      const alertCh = await resolveOwnGuildChannel(guild, targetAlertId);
      if (alertCh && alertCh.isTextBased()) {
        const fields = [
          { name: '🎯 Phân loại', value: `**${sourceType}**`, inline: true },
          { name: '📍 Kênh bị tấn công', value: `<#${message.channelId}>`, inline: true },
          { name: '🚨 Lý do phát hiện', value: trigger.label, inline: false },
          {
            name: '🤖 Đối tượng phát tán',
            value: `\`${authorName}\` · ID: \`${authorId || 'Không xác định'}\`${webhookId ? ` · Webhook: \`${webhookId}\`` : ''}${applicationId ? ` · AppID: \`${applicationId}\`` : ''}`,
            inline: false
          }
        ];
        if (culpritUser) {
          fields.push({
            name: '🕵️ Thủ phạm kích hoạt / tạo nguồn',
            value: `<@${culpritUser.id}> (\`${culpritUser.tag || culpritUser.username}\` · \`${culpritUser.id}\`)`,
            inline: false
          });
        }
        fields.push({
          name: '⚡ Biện pháp đã thực thi',
          value: actions.length ? actions.join('\n') : '🧹 Đã xoá tin nhắn vi phạm.',
          inline: false
        });

        const embed = gzwEmbed(client, {
          color: GZW_COLORS.danger,
          section: 'GZW Anti-Nuke • Phòng Thủ Bot/App/Webhook',
          title: '🛡️ ĐÃ CHẶN & VÔ HIỆU HOÁ NGUỒN NUKE!',
          thumbnail: message.author?.displayAvatarURL?.({ size: 256 }) || true,
          fields
        });
        await alertCh.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => {});
      }
    }
  } finally {
    setTimeout(() => neutralizingLocks.delete(lockKey), 5_000).unref();
  }

  return true;
}

module.exports = {
  ALERT_CHANNEL_ID,
  detectBotNukeReason,
  handleBotOrAppMessage
};
