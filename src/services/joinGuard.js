'use strict';

const db = require('../database/db');
const { GZW_COLORS, gzwEmbed } = require('./theme');

const AUTO_JOIN_ROLE_IDS = [
  '1578482146736341002',
  '1578481153571295342',
  '1539645099468914707'
];

const ANTINUKE_ALERT_CHANNEL_ID = '1562827078099796028';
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

function formatAgeVi(ms) {
  const totalHours = Math.max(0, Math.floor(ms / 3_600_000));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days > 0) return `${days} ngày ${hours} giờ`;
  const mins = Math.max(1, Math.floor(ms / 60_000));
  return hours > 0 ? `${hours} giờ` : `${mins} phút`;
}

/**
 * Quét tài khoản mới tham gia dưới 7 ngày:
 * - Lần 1..3: DM thông báo + Auto Kick
 * - Quá 3 lần (> 3): DM thông báo + Auto Ban
 * - Gửi cảnh báo chi tiết vào kênh 1562827078099796028
 * Trả về true nếu thành viên đã bị chặn (kick/ban), false nếu hợp lệ.
 */
async function checkYoungAccountAntiNuke(member) {
  if (!member?.guild || !member.user || member.user.bot) return false;
  const createdTs = member.user.createdTimestamp;
  if (!createdTs) return false;

  const ageMs = Date.now() - createdTs;
  if (ageMs >= MIN_ACCOUNT_AGE_MS) return false;

  const guild = member.guild;
  const client = guild.client;
  const attempts = recordYoungJoinAttempt(guild.id, member.id);
  const shouldBan = attempts > MAX_YOUNG_JOIN_ATTEMPTS;
  const actionLabel = shouldBan ? 'AUTO BAN' : 'AUTO KICK';
  const ageText = formatAgeVi(ageMs);
  const eligibleAtSec = Math.floor((createdTs + MIN_ACCOUNT_AGE_MS) / 1000);

  // 1. Gửi DM trước khi kick/ban để Discord cho phép gửi tin nhắn riêng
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
  const dmSent = await member.user.send({ embeds: [dmEmbed] }).then(() => true).catch(() => false);

  // 2. Thực thi Kick hoặc Ban
  let actionResult = 'Thành công';
  try {
    if (shouldBan) {
      if (member.bannable) {
        await member.ban({ reason: `GZW Anti-Nuke: tài khoản < ${MIN_ACCOUNT_AGE_DAYS} ngày (${ageText}), join quá ${MAX_YOUNG_JOIN_ATTEMPTS} lần (lần ${attempts})` });
      } else {
        actionResult = 'Thiếu quyền Ban';
      }
    } else if (member.kickable) {
      await member.kick(`GZW Anti-Nuke: tài khoản < ${MIN_ACCOUNT_AGE_DAYS} ngày (${ageText}), lần ${attempts}/${MAX_YOUNG_JOIN_ATTEMPTS}`);
    } else {
      actionResult = 'Thiếu quyền Kick';
    }
  } catch (err) {
    actionResult = `Lỗi: ${err.message}`;
  }

  // 3. Gửi thông báo vào kênh 1562827078099796028
  const alertCh = guild.channels.cache.get(ANTINUKE_ALERT_CHANNEL_ID)
    || await guild.channels.fetch(ANTINUKE_ALERT_CHANNEL_ID).catch(() => null);
  if (alertCh && alertCh.isTextBased()) {
    const alertEmbed = gzwEmbed(client, {
      color: shouldBan ? GZW_COLORS.danger : GZW_COLORS.warning,
      section: 'GZW Anti-Nuke • Quét Tài Khoản Mới',
      title: shouldBan
        ? '🔨 AUTO BAN — Tài khoản dưới 7 ngày join quá 3 lần!'
        : '🚨 AUTO KICK — Tài khoản dưới 7 ngày tuổi',
      thumbnail: member.user.displayAvatarURL?.({ size: 256 }),
      fields: [
        { name: '👤 Tài khoản', value: `<@${member.id}> (\`${member.user.tag}\` · \`${member.id}\`)`, inline: false },
        { name: '⏳ Tuổi tài khoản', value: `\`${ageText}\` (tạo <t:${Math.floor(createdTs / 1000)}:R>)`, inline: true },
        { name: '🔁 Số lần join', value: `\`${attempts}\` lần`, inline: true },
        { name: '⚡ Xử lý', value: `**${actionLabel}** (${actionResult})`, inline: true },
        { name: '✉️ Gửi DM', value: dmSent ? '✅ Đã gửi' : '⚠️ Đóng DM', inline: true }
      ]
    });
    await alertCh.send({ embeds: [alertEmbed], allowedMentions: { parse: [] } }).catch(() => {});
  }

  return true;
}

/**
 * Tự động gắn 3 role mặc định cho thành viên mới hợp lệ.
 */
async function assignAutoRoles(member) {
  if (!member?.guild || member.user?.bot) return 0;
  const toAdd = [];
  for (const roleId of AUTO_JOIN_ROLE_IDS) {
    const role = member.guild.roles.cache.get(roleId)
      || await member.guild.roles.fetch(roleId).catch(() => null);
    if (role && role.editable && !member.roles.cache.has(roleId)) {
      toAdd.push(roleId);
    }
  }
  if (!toAdd.length) return 0;
  await member.roles.add(toAdd, 'GZW Auto Role: cấp role mặc định cho thành viên mới').catch(() => {});
  return toAdd.length;
}

module.exports = {
  AUTO_JOIN_ROLE_IDS,
  ANTINUKE_ALERT_CHANNEL_ID,
  MIN_ACCOUNT_AGE_DAYS,
  MAX_YOUNG_JOIN_ATTEMPTS,
  recordYoungJoinAttempt,
  checkYoungAccountAntiNuke,
  assignAutoRoles
};
