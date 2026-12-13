'use strict';

const db = require('../database/db');
const { GZW_COLORS, gzwEmbed } = require('./theme');

const GLOBAL_KEY = 'global';        // guildId đặc biệt cho AFK toàn cục (mọi server bot có mặt)
const MAX_STORED_PINGS = 50;        // số ping lưu tối đa cho mỗi người AFK
const MAX_EMBED_PINGS = 10;         // số ping hiển thị khi quay lại
const NOTICE_COOLDOWN_MS = 10_000;  // chống spam: cùng 1 người AFK chỉ bị báo 1 lần / 10s trong mỗi kênh

const stmtGet = db.prepare('SELECT * FROM afk_states WHERE guildId = ? AND userId = ?');
const stmtDel = db.prepare('DELETE FROM afk_states WHERE guildId = ? AND userId = ?');
const stmtSet = db.prepare(`INSERT INTO afk_states (guildId, userId, message, startedAt) VALUES (?, ?, ?, ?)
  ON CONFLICT(guildId, userId) DO UPDATE SET message=excluded.message, startedAt=excluded.startedAt`);
const stmtAddPing = db.prepare('INSERT INTO afk_pings (userId, fromId, fromName, guildId, channelId, messageId, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)');
const stmtTrimPings = db.prepare('DELETE FROM afk_pings WHERE userId = ? AND id NOT IN (SELECT id FROM afk_pings WHERE userId = ? ORDER BY id DESC LIMIT ?)');
const stmtGetPings = db.prepare('SELECT * FROM afk_pings WHERE userId = ? ORDER BY id ASC');
const stmtDelPings = db.prepare('DELETE FROM afk_pings WHERE userId = ?');

const lastNotice = new Map(); // `${channelId}:${userId}` -> timestamp

setInterval(() => {
  const now = Date.now();
  for (const [key, at] of lastNotice) if (now - at > NOTICE_COOLDOWN_MS) lastNotice.delete(key);
}, 5 * 60_000).unref();

/** Escape markdown để tên/lý do không phá định dạng hay chèn mention. */
function esc(text) {
  return String(text || '')
    .replace(/([\\*_`~|>])/g, '\\$1')
    .replace(/@(everyone|here)/gi, '@​$1')
    .replace(/<@/g, '<​@');
}

function setAfk(guildId, userId, reason, isGlobal = false) {
  const clean = String(reason || '').trim().slice(0, 100) || null;
  const key = isGlobal ? GLOBAL_KEY : guildId;
  // Mỗi lần đặt lại AFK: bắt đầu phiên mới, xoá ping cũ và bỏ bản AFK còn lại của kiểu kia
  stmtDel.run(isGlobal ? guildId : GLOBAL_KEY, userId);
  stmtDel.run(key, userId);
  stmtDelPings.run(userId);
  stmtSet.run(key, userId, clean, Date.now());
  return { message: clean, global: Boolean(isGlobal), startedAt: Date.now() };
}

/** AFK hiệu lực của user trong server: ưu tiên bản của server, sau đó tới bản toàn cục. */
function getAfk(guildId, userId) {
  const local = stmtGet.get(guildId, userId);
  if (local) return { ...local, global: false };
  const glob = stmtGet.get(GLOBAL_KEY, userId);
  return glob ? { ...glob, global: true } : null;
}

function clearAfk(guildId, userId) {
  const a = stmtDel.run(guildId, userId).changes;
  const b = stmtDel.run(GLOBAL_KEY, userId).changes;
  return a + b > 0;
}

/** "58 phút và 41 giây", "1 ngày, 2 giờ và 5 giây"... (bỏ phần bằng 0, tối thiểu 1 giây). */
function formatAway(ms) {
  let s = Math.max(1, Math.floor(ms / 1000));
  const parts = [];
  for (const [unit, size] of [['ngày', 86400], ['giờ', 3600], ['phút', 60], ['giây', 1]]) {
    const n = Math.floor(s / size);
    s -= n * size;
    if (n > 0) parts.push(`${n} ${unit}`);
  }
  if (parts.length === 1) return parts[0];
  return `${parts.slice(0, -1).join(', ')} và ${parts[parts.length - 1]}`;
}

const SCOPE_LABEL = (isGlobal) => (isGlobal ? '🌐 Toàn bộ server' : '🏠 Chỉ server này');

/** Embed xác nhận khi đặt AFK (dùng cho lệnh /afk). */
function buildSetEmbed(client, { name, avatar, row }) {
  return gzwEmbed(client, {
    color: GZW_COLORS.warning,
    section: 'AFK',
    title: '🪧 Đã bật chế độ AFK',
    description: `**${esc(name)}** đang tạm vắng mặt. Ai ping bạn, bot sẽ báo ngay.\n> 💬 Nhắn tin lại bất cứ lúc nào để tự gỡ AFK và xem các ping bạn đã bỏ lỡ.`,
    thumbnail: avatar || false,
    fields: [
      { name: '📝 Lý do', value: row.message ? esc(row.message) : '*Không nêu lý do*', inline: false },
      { name: '📍 Phạm vi', value: SCOPE_LABEL(row.global), inline: true },
      { name: '🕒 Bắt đầu', value: `<t:${Math.floor(row.startedAt / 1000)}:R>`, inline: true }
    ]
  });
}

/** Embed báo cho người ping biết người kia đang AFK. */
function buildMentionEmbed(client, { name, avatar, row }) {
  return gzwEmbed(client, {
    color: GZW_COLORS.warning,
    section: 'AFK',
    title: `💤 ${esc(name)} đang AFK`,
    description: row.message ? `> ${esc(row.message)}` : '> *Không nêu lý do*',
    thumbnail: avatar || false,
    fields: [
      { name: '🕒 Từ lúc', value: `<t:${Math.floor(row.startedAt / 1000)}:R>`, inline: true },
      { name: '📍 Phạm vi', value: SCOPE_LABEL(row.global), inline: true }
    ],
    footer: 'GZW AFK • Họ sẽ thấy tin của bạn khi quay lại'
  });
}

/** Embed chào mừng quay lại + (nếu có) embed danh sách ping đã nhận. */
function buildReturnEmbeds(client, { name, avatar, row, pings }) {
  const embeds = [gzwEmbed(client, {
    color: GZW_COLORS.success,
    section: 'AFK',
    title: `👋 Chào mừng trở lại, ${esc(name)}!`,
    description: `Bạn đã AFK trong **${formatAway(Date.now() - row.startedAt)}** và nhận được **${pings.length} ping**.`,
    thumbnail: avatar || false,
    fields: [
      { name: '📝 Lý do trước đó', value: row.message ? esc(row.message) : '*Không nêu lý do*', inline: true },
      { name: '📍 Phạm vi', value: SCOPE_LABEL(row.global), inline: true }
    ]
  })];

  if (pings.length) {
    const shown = pings.slice(-MAX_EMBED_PINGS);
    const lines = shown.map((p) => `**${esc(p.fromName)}** • <#${p.channelId}> • <t:${Math.floor(p.createdAt / 1000)}:R>\n[↗ Nhảy tới tin nhắn](https://discord.com/channels/${p.guildId}/${p.channelId}/${p.messageId})`);
    embeds.push(gzwEmbed(client, {
      color: GZW_COLORS.info,
      section: 'AFK',
      title: '📨 Các ping đã nhận',
      description: lines.join('\n\n').slice(0, 4000),
      footer: pings.length > shown.length ? `…và ${pings.length - shown.length} ping cũ hơn • GZW AFK` : 'GZW AFK'
    }));
  }
  return embeds;
}

/**
 * Xử lý AFK cho 1 tin nhắn:
 *  1) Chính chủ đang AFK nhắn tin -> gỡ AFK, reply "Chào mừng trở lại" kèm danh sách ping đã nhận
 *  2) Tin nhắn mention người đang AFK -> reply ngay "Hiện tại X đang AFK" và ghi lại ping
 */
async function handleMessage(message) {
  if (!message.guild || message.author?.bot) return;
  const guildId = message.guild.id;

  const own = getAfk(guildId, message.author.id);
  if (own) {
    const pings = stmtGetPings.all(message.author.id);
    clearAfk(guildId, message.author.id);
    stmtDelPings.run(message.author.id);
    const name = message.member?.displayName || message.author.globalName || message.author.username;
    await message.reply({
      embeds: buildReturnEmbeds(message.client, { name, avatar: message.author.displayAvatarURL?.({ size: 256 }), row: own, pings }),
      allowedMentions: { parse: [], repliedUser: false }
    }).catch(() => {});
  }

  const mentioned = message.mentions?.users;
  if (!mentioned || mentioned.size === 0) return;

  const now = Date.now();
  const embeds = [];
  for (const user of mentioned.values()) {
    if (user.bot || user.id === message.author.id) continue;
    const row = getAfk(guildId, user.id);
    if (!row) continue;

    // Luôn ghi lại ping để hiện khi người đó quay lại
    const fromName = message.member?.displayName || message.author.globalName || message.author.username;
    stmtAddPing.run(user.id, message.author.id, fromName, guildId, message.channel.id, message.id, now);
    stmtTrimPings.run(user.id, user.id, MAX_STORED_PINGS);

    const key = `${message.channel.id}:${user.id}`;
    if (now - (lastNotice.get(key) || 0) < NOTICE_COOLDOWN_MS) continue;
    lastNotice.set(key, now);
    const name = message.mentions.members?.get(user.id)?.displayName || user.globalName || user.username;
    embeds.push(buildMentionEmbed(message.client, { name, avatar: user.displayAvatarURL?.({ size: 256 }), row }));
    if (embeds.length >= 5) break;
  }
  if (!embeds.length) return;

  await message.reply({
    embeds,
    allowedMentions: { parse: [], repliedUser: false }
  }).catch(() => {});
}

module.exports = {
  GLOBAL_KEY,
  setAfk,
  getAfk,
  clearAfk,
  formatAway,
  esc,
  buildSetEmbed,
  buildMentionEmbed,
  buildReturnEmbeds,
  handleMessage,
  _lastNotice: lastNotice,
  _getPings: (userId) => stmtGetPings.all(userId)
};
