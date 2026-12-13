'use strict';

const db = require('../database/db');
const gzw = require('../config/core');
const { GZW_COLORS, gzwEmbed } = require('./theme');

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const WISHES = [
  'Chúc bạn tuổi mới thật nhiều sức khoẻ, niềm vui và những điều bất ngờ tuyệt vời! 🌟',
  'Mong mọi dự định của bạn trong năm mới đều thành hiện thực, luôn cười thật tươi nhé! 💜',
  'Chúc bạn một ngày sinh nhật ngập tràn tiếng cười, bánh ngọt và những người thương yêu bên cạnh! 🍰',
  'Tuổi mới rực rỡ hơn, gặp thật nhiều may mắn và mãi là một phần đáng yêu của GZW! ✨',
  'Chúc bạn luôn bình an, hạnh phúc và đạt được mọi điều mình mong muốn! 🎁'
];

const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** Ngày/tháng có tồn tại không (cho phép 29/2). */
function isValidDayMonth(day, month) {
  return Number.isInteger(day) && Number.isInteger(month) && month >= 1 && month <= 12 && day >= 1 && day <= DAYS_IN_MONTH[month - 1];
}

/** "Bây giờ" theo múi giờ bot (UTC+7), trả về đối tượng Date dùng các hàm getUTC*. */
function localNow(at = Date.now()) {
  return new Date(at + gzw.utcOffsetHours * 3600000);
}

/** Số ngày còn lại tới sinh nhật kế tiếp (0 = hôm nay). 29/2 năm không nhuận được tính vào 28/2. */
function daysUntil(day, month, at = Date.now()) {
  const now = localNow(at);
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const occurrence = (y) => Date.UTC(y, month - 1, (month === 2 && day === 29 && !isLeap(y)) ? 28 : day);
  let target = occurrence(now.getUTCFullYear());
  if (target < today) target = occurrence(now.getUTCFullYear() + 1);
  return Math.round((target - today) / 86400000);
}

function setBirthday(guildId, userId, day, month) {
  db.prepare(`INSERT INTO birthdays (guildId, userId, day, month) VALUES (?, ?, ?, ?)
              ON CONFLICT (guildId, userId) DO UPDATE SET day = excluded.day, month = excluded.month, lastAnnouncedYear = 0`)
    .run(guildId, userId, day, month);
}

function removeBirthday(guildId, userId) {
  return db.prepare('DELETE FROM birthdays WHERE guildId = ? AND userId = ?').run(guildId, userId).changes > 0;
}

function getBirthday(guildId, userId) {
  return db.prepare('SELECT * FROM birthdays WHERE guildId = ? AND userId = ?').get(guildId, userId) || null;
}

/** Embed chúc mừng sinh nhật theo phong cách GZW. `content` chứa mention để thực sự ping người được chúc. */
function buildBirthdayMessage(client, user, displayName, { rehearsal = false } = {}) {
  const wish = WISHES[Math.floor(Math.random() * WISHES.length)];
  const embed = gzwEmbed(client, {
    color: GZW_COLORS.primary,
    section: 'Birthday',
    title: '🎂 Chúc Mừng Sinh Nhật!',
    description: `🎉 Hôm nay là ngày đặc biệt của <@${user.id}>!\n\n${wish}\n\n> 🥳 Cả **GZW Community** cùng gửi lời chúc đến **${String(displayName).replace(/([\\*_`~|>])/g, '\\$1')}** nhé!`,
    thumbnail: user.displayAvatarURL?.({ size: 256 }) || false,
    footer: rehearsal ? 'GZW Birthday • Bản xem thử' : 'GZW Birthday • Chúc bạn tuổi mới thật nhiều niềm vui'
  });
  return {
    content: `🎂 <@${user.id}>`,
    embeds: [embed],
    allowedMentions: { users: [user.id] }
  };
}

/** Kênh chúc mừng: ưu tiên kênh ID cố định (nếu thuộc đúng server), rồi tới kênh tên `sinh-nhat`, cuối cùng là kênh hệ thống. */
async function resolveBirthdayChannel(client, guild) {
  const fixed = gzw.community.birthdayChannelId;
  if (fixed) {
    const ch = client.channels.cache.get(fixed) || await client.channels.fetch(fixed).catch(() => null);
    if (ch?.isTextBased?.() && (!guild || ch.guildId === guild.id)) return ch;
  }
  if (!guild) return null;
  return guild.channels.cache.find((c) => c.name === gzw.community.birthdayChannelName && c.isTextBased()) || guild.systemChannel || null;
}

/** Chúc mừng sinh nhật mỗi ngày (UTC+7), mỗi người chỉ một lần/năm. Quét mỗi 30 phút nên bot tắt/mở lại không bỏ sót. */
function startBirthdayScheduler(client) {
  const tick = async () => {
    const now = localNow();
    const [day, month, year] = [now.getUTCDate(), now.getUTCMonth() + 1, now.getUTCFullYear()];
    let rows = db.prepare('SELECT * FROM birthdays WHERE day = ? AND month = ? AND lastAnnouncedYear < ?').all(day, month, year);
    // Sinh nhật 29/2: năm không nhuận thì chúc vào 28/2
    if (month === 2 && day === 28 && !isLeap(year)) {
      rows = rows.concat(db.prepare('SELECT * FROM birthdays WHERE day = 29 AND month = 2 AND lastAnnouncedYear < ?').all(year));
    }

    for (const r of rows) {
      const guild = client.guilds.cache.get(r.guildId);
      if (!guild) continue;

      let member;
      try {
        member = await guild.members.fetch(r.userId);
      } catch (err) {
        // Chỉ xoá khi chắc chắn người đó đã rời server (Unknown Member); lỗi mạng tạm thời thì bỏ qua, thử lại lần quét sau
        if (err?.code === 10007) db.prepare('DELETE FROM birthdays WHERE guildId = ? AND userId = ?').run(r.guildId, r.userId);
        continue;
      }

      const ch = await resolveBirthdayChannel(client, guild);
      if (!ch) continue;
      const sent = await ch.send(buildBirthdayMessage(client, member.user, member.displayName)).catch((e) => {
        console.error('⚠️  birthday send:', e?.message || e);
        return null;
      });
      if (sent) db.prepare('UPDATE birthdays SET lastAnnouncedYear = ? WHERE guildId = ? AND userId = ?').run(year, r.guildId, r.userId);
    }
  };
  tick().catch((e) => console.error('⚠️  birthday tick:', e));
  return setInterval(() => tick().catch((e) => console.error('⚠️  birthday tick:', e)), 30 * 60000);
}

module.exports = {
  DAYS_IN_MONTH,
  WISHES,
  isLeap,
  isValidDayMonth,
  localNow,
  daysUntil,
  setBirthday,
  removeBirthday,
  getBirthday,
  buildBirthdayMessage,
  resolveBirthdayChannel,
  startBirthdayScheduler
};
