'use strict';

const { AuditLogEvent } = require('discord.js');
const db = require('../database/db');
const { GZW_COLORS, gzwEmbed } = require('./theme');
const { isHomeGuild, resolveOwnGuildChannel } = require('./publicGuild');

const AUTO_JOIN_ROLE_IDS = [
  '1578482146736341002',
  '1578481153571295342',
  '1539645099468914707'
];

const ANTINUKE_ALERT_CHANNEL_ID = '1562827078099796028';
const ANTINUKE_OWNER_ID = '1015763488938938388';
const MIN_ACCOUNT_AGE_DAYS = 7;
const MIN_ACCOUNT_AGE_MS = MIN_ACCOUNT_AGE_DAYS * 24 * 60 * 60_000;
const MAX_YOUNG_JOIN_ATTEMPTS = 3; // quá 3 lần (> 3) => auto ban

function recordYoungJoinAttempt(guildId, userId) {
  const now = Date.now();
  db.prepare(`
    INSERT INTO antinuke_young_joins (guildId, userId, attempts, lastJoinAt)
    VALUES (?, ?, 1, ?)
    ON CONFLICT (guildId, userId) DO UPDATE SET
      attempts = attempts + 1,
      lastJoinAt = excluded.lastJoinAt
  `).run(guildId, userId, now);
  const row = db.prepare('SELECT attempts FROM antinuke_young_joins WHERE guildId = ? AND userId = ?').get(guildId, userId);
  return Number(row?.attempts) || 1;
}

function isAntiNukeWhitelisted(guildId, userId) {
  if (!guildId || !userId) return false;
  if (userId === ANTINUKE_OWNER_ID) return true;
  try {
    const row = db.prepare('SELECT 1 FROM antinuke_whitelist WHERE guildId = ? AND userId = ?').get(guildId, userId);
    return Boolean(row);
  } catch {
    return false;
  }
}

/**
 * Ngoại lệ Auto-Kick tài khoản mới (< 7 ngày) do Chủ sở hữu /hqmt thiết lập.
 * QUAN TRỌNG: CHỈ áp dụng cho NGƯỜI DÙNG THẬT — KHÔNG BAO GIỜ áp dụng cho BOT!
 */
function isAutoKickExempt(guildId, userId) {
  if (!guildId || !userId) return false;
  try {
    return Boolean(db.prepare('SELECT 1 FROM antinuke_autokick_exempt WHERE guildId = ? AND userId = ?').get(guildId, String(userId)));
  } catch {
    return false;
  }
}

function addAutoKickExempt(guildId, userId, addedBy, note = '') {
  db.prepare(`
    INSERT INTO antinuke_autokick_exempt (guildId, userId, addedBy, note, createdAt)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(guildId, userId) DO UPDATE SET addedBy = excluded.addedBy, note = excluded.note, createdAt = excluded.createdAt
  `).run(guildId, String(userId), String(addedBy || ANTINUKE_OWNER_ID), String(note || '').slice(0, 200), Date.now());
  return true;
}

function removeAutoKickExempt(guildId, userId) {
  return db.prepare('DELETE FROM antinuke_autokick_exempt WHERE guildId = ? AND userId = ?').run(guildId, String(userId)).changes > 0;
}

function listAutoKickExempt(guildId) {
  return db.prepare('SELECT * FROM antinuke_autokick_exempt WHERE guildId = ? ORDER BY createdAt DESC').all(guildId);
}

async function findBotInviter(guild, botId) {
  try {
    const logs = await guild.fetchAuditLogs({ type: AuditLogEvent.BotAdd, limit: 5 });
    const entry = logs.entries.find((e) => e.target?.id === botId && Date.now() - e.createdTimestamp < 30_000);
    return entry?.executor || null;
  } catch {
    return null;
  }
}

function formatAgeVi(ms) {
  const totalHours = Math.max(0, Math.floor(ms / 3_600_000));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days > 0) return `${days} ngày ${hours} giờ`;
  const mins = Math.max(1, Math.floor(ms / 60_000));
  return hours > 0 ? `${hours} giờ` : `${mins} phút`;
}

/**
 * Quét tài khoản mới tham gia dưới 7 ngày (BAO GỒM CẢ BOT):
 * - Bỏ qua: chính GZW Bot, chủ server, hoặc ID đã được thêm vào /antinuke whitelist.
 * - Lần 1..3: DM thông báo (với user thường) + Auto Kick
 * - Quá 3 lần (> 3): DM thông báo + Auto Ban
 * - Nếu là Bot dưới 7 ngày: dò thêm Audit Log xem ai đã mời bot + Kick/Ban ngay lập tức
 * - Gửi cảnh báo chi tiết vào kênh 1562827078099796028
 * Trả về true nếu thành viên/bot đã bị chặn (kick/ban), false nếu hợp lệ.
 */
async function checkYoungAccountAntiNuke(member) {
  if (!member?.guild || !member.user) return false;

  const guild = member.guild;
  const client = guild.client;
  const home = isHomeGuild(guild.id);
  const anSettings = require('./antinuke').getAntiNukeSettings(guild.id);
  // Server công khai bên ngoài chỉ tự kick acc mới khi admin đã bật /antinuke toggle
  if (!home && !anSettings.enabled) return false;

  if (member.id === client?.user?.id || member.id === guild.ownerId) return false;
  if (isAntiNukeWhitelisted(guild.id, member.id)) return false;
  // Ngoại lệ Auto-Kick từ /hqmt: CHỈ áp dụng cho NGƯỜI (không áp dụng cho BOT!)
  if (!member.user.bot && isAutoKickExempt(guild.id, member.id)) return false;

  const createdTs = member.user.createdTimestamp;
  if (!createdTs) return false;

  const ageMs = Date.now() - createdTs;
  if (ageMs >= MIN_ACCOUNT_AGE_MS) return false;

  const isBot = Boolean(member.user.bot);
  const attempts = recordYoungJoinAttempt(guild.id, member.id);
  const shouldBan = attempts > MAX_YOUNG_JOIN_ATTEMPTS;
  const actionLabel = shouldBan ? 'AUTO BAN' : 'AUTO KICK';
  const ageText = formatAgeVi(ageMs);
  const eligibleAtSec = Math.floor((createdTs + MIN_ACCOUNT_AGE_MS) / 1000);

  // Nếu là Bot dưới 7 ngày, kiểm tra Audit Log để biết ai đã mời vào server
  const inviter = isBot ? await findBotInviter(guild, member.id) : null;
  // Nếu chính chủ server (hoặc chủ sở hữu Anti-Nuke) chủ động mời bot và đã whitelist -> đã thoát ở trên;
  // nếu chưa whitelist vẫn tự động kick để chống bot nuke mới tạo.

  // 1. Gửi DM trước khi kick/ban (chỉ áp dụng với tài khoản người dùng; bot không nhận được DM từ bot khác)
  let dmSent = false;
  if (!isBot) {
    const dmEmbed = gzwEmbed(client, {
      color: shouldBan ? GZW_COLORS.danger : GZW_COLORS.warning,
      section: `GZW Anti-Nuke • ${actionLabel}`,
      title: shouldBan
        ? `🔨 Bạn đã bị CẤM (Ban) khỏi ${guild.name}`
        : `🛡️ Bạn tạm thời chưa thể vào ${guild.name}`,
      description: shouldBan
        ? [
            `Tài khoản của bạn được tạo cách đây **${ageText}** (chưa đủ **${MIN_ACCOUNT_AGE_DAYS} ngày**) và đã cố tham gia quá **${MAX_YOUNG_JOIN_ATTEMPTS} lần** (lần thứ **${attempts}**).`,
            'Hệ thống **GZW Anti-Nuke** đã tự động **BAN** tài khoản này để bảo vệ máy chủ khỏi clone/raid.',
            'Nếu đây là nhầm lẫn, vui lòng liên hệ Quản trị viên máy chủ.'
          ].join('\n\n')
        : [
            `Tài khoản của bạn mới được tạo cách đây **${ageText}**. Để chống clone & raid, **${guild.name}** yêu cầu tài khoản tối thiểu **${MIN_ACCOUNT_AGE_DAYS} ngày tuổi**.`,
            `• **Lượt thử:** \`${attempts}/${MAX_YOUNG_JOIN_ATTEMPTS}\` *(quá ${MAX_YOUNG_JOIN_ATTEMPTS} lần hệ thống sẽ tự động BAN)*`,
            `• **Có thể tham gia lại từ:** <t:${eligibleAtSec}:F> (<t:${eligibleAtSec}:R>)`
          ].join('\n')
    });
    dmSent = await member.user.send({ embeds: [dmEmbed] }).then(() => true).catch(() => false);
  }

  // 2. Thực thi Kick hoặc Ban (có fallback gọi trực tiếp guild.members.kick/ban nếu cần)
  let actionResult = 'Thành công';
  const reason = `GZW Anti-Nuke: ${isBot ? 'BOT' : 'tài khoản'} < ${MIN_ACCOUNT_AGE_DAYS} ngày (${ageText}), lần ${attempts}/${MAX_YOUNG_JOIN_ATTEMPTS}`;
  try {
    if (shouldBan) {
      if (member.bannable) {
        await member.ban({ reason });
      } else {
        await guild.members.ban(member.id, { reason }).catch(() => { actionResult = 'Thiếu quyền Ban'; });
      }
    } else if (member.kickable) {
      await member.kick(reason);
    } else {
      await guild.members.kick(member.id, reason).catch(() => { actionResult = 'Thiếu quyền Kick'; });
    }
  } catch (err) {
    actionResult = `Lỗi: ${err.message}`;
  }

  // 3. Gửi thông báo vào kênh log bảo mật của chính server này (tuyệt đối không rò sang server khác)
  const targetAlertId = anSettings.logChannelId || (home ? ANTINUKE_ALERT_CHANNEL_ID : null);
  const alertCh = await resolveOwnGuildChannel(guild, targetAlertId);
  if (alertCh && alertCh.isTextBased()) {
    const fields = [
      {
        name: isBot ? '🤖 Tài khoản BOT' : '👤 Tài khoản',
        value: `<@${member.id}> (\`${member.user.tag || member.user.username}\` · \`${member.id}\`)`,
        inline: false
      },
      { name: '⏳ Tuổi tài khoản', value: `\`${ageText}\` (tạo <t:${Math.floor(createdTs / 1000)}:R>)`, inline: true },
      { name: '🔁 Số lần join', value: `\`${attempts}\` lần`, inline: true },
      { name: '⚡ Xử lý', value: `**${actionLabel}** (${actionResult})`, inline: true },
      { name: '✉️ Gửi DM', value: isBot ? '🤖 Bot (bỏ qua DM)' : (dmSent ? '✅ Đã gửi' : '⚠️ Đóng DM'), inline: true }
    ];
    if (inviter) {
      fields.push({ name: '🕵️ Người mời Bot', value: `<@${inviter.id}> (\`${inviter.tag || inviter.username}\` · \`${inviter.id}\`)`, inline: false });
    }

    const alertEmbed = gzwEmbed(client, {
      color: shouldBan || isBot ? GZW_COLORS.danger : GZW_COLORS.warning,
      section: isBot ? 'GZW Anti-Nuke • Quét Bot Mới' : 'GZW Anti-Nuke • Quét Tài Khoản Mới',
      title: isBot
        ? (shouldBan ? '🔨 AUTO BAN — BOT dưới 7 ngày tuổi tái phạm!' : '🚨 AUTO KICK — BOT mới dưới 7 ngày tuổi')
        : (shouldBan ? '🔨 AUTO BAN — Tài khoản dưới 7 ngày join quá 3 lần!' : '🚨 AUTO KICK — Tài khoản dưới 7 ngày tuổi'),
      thumbnail: member.user.displayAvatarURL?.({ size: 256 }),
      fields
    });
    await alertCh.send({ embeds: [alertEmbed], allowedMentions: { parse: [] } }).catch(() => {});
  }

  return true;
}

/**
 * Tự động gắn 3 role mặc định + các AutoRole tuỳ chỉnh (/setup autorole) cho thành viên mới hợp lệ.
 */
async function assignAutoRoles(member) {
  if (!member?.guild) return 0;
  const isBot = Boolean(member.user?.bot);
  const immediate = new Set();
  const delayed = [];

  if (!isBot && isHomeGuild(member.guild.id)) {
    for (const roleId of AUTO_JOIN_ROLE_IDS) immediate.add(roleId);
  }

  try {
    const ak = require('./arcaneKoya');
    const customRoles = ak.listAutoRoles(member.guild.id);
    for (const r of customRoles) {
      if (r.targetType === 'member' && isBot) continue;
      if (r.targetType === 'bot' && !isBot) continue;
      if ((Number(r.delaySeconds) || 0) > 0) {
        delayed.push({ roleId: r.roleId, delayMs: Number(r.delaySeconds) * 1000 });
      } else {
        immediate.add(r.roleId);
      }
    }
  } catch { /* bỏ qua */ }

  const toAdd = [];
  for (const roleId of immediate) {
    const role = member.guild.roles.cache.get(roleId)
      || await member.guild.roles.fetch(roleId).catch(() => null);
    if (role && role.editable && !member.roles.cache.has(roleId)) {
      toAdd.push(roleId);
    }
  }
  if (toAdd.length) {
    await member.roles.add(toAdd, 'GZW Auto Role: cấp role tự động khi tham gia server').catch(() => {});
  }

  for (const item of delayed) {
    const t = setTimeout(async () => {
      try {
        const fresh = await member.guild.members.fetch(member.id).catch(() => null);
        if (!fresh) return;
        const role = member.guild.roles.cache.get(item.roleId);
        if (role && role.editable && !fresh.roles.cache.has(item.roleId)) {
          await fresh.roles.add(role, 'GZW Auto Role (có độ trễ)').catch(() => {});
        }
      } catch { /* bỏ qua */ }
    }, item.delayMs);
    if (t.unref) t.unref();
  }

  return toAdd.length;
}

module.exports = {
  AUTO_JOIN_ROLE_IDS,
  ANTINUKE_ALERT_CHANNEL_ID,
  MIN_ACCOUNT_AGE_DAYS,
  MAX_YOUNG_JOIN_ATTEMPTS,
  recordYoungJoinAttempt,
  isAntiNukeWhitelisted,
  isAutoKickExempt,
  addAutoKickExempt,
  removeAutoKickExempt,
  listAutoKickExempt,
  checkYoungAccountAntiNuke,
  assignAutoRoles
};
