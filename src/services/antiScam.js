'use strict';

const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const db = require('../database/db');
const { EXEMPT_ROLE_SET, ANTINUKE_OWNER_ID } = require('./antinuke');
const { GZW_COLORS, gzwEmbed } = require('./theme');
const { isHomeGuild, resolveOwnGuildChannel } = require('./publicGuild');

const TRAP_CHANNEL_ID = '1579526463214846065';
const ALERT_CHANNEL_ID = '1562827078099796028';
const ALERT_PING_USER_ID = '1015763488938938388';

const IMAGE_BURST_WINDOW_MS = 20_000;
const recentImageBursts = new Map(); // `${guildId}:${userId}` -> Array<{ channelId, messageId, at }>
const handledUsers = new Set(); // prevent duplicate ban/alert in burst

function isUserExempt(member, guild) {
  if (!member) return false;
  if (member.user?.bot) return true;
  if (member.id === guild.ownerId || member.id === ANTINUKE_OWNER_ID) return true;
  if (member.permissions?.has(PermissionFlagsBits.Administrator)) return true;
  if (member.permissions?.has(PermissionFlagsBits.ManageGuild)) return true;
  if (member.permissions?.has(PermissionFlagsBits.ManageMessages)) return true;
  if (member.roles?.cache?.some((r) => EXEMPT_ROLE_SET.has(r.id))) return true;
  return false;
}

function getHoneypotState(guildId) {
  return db.prepare('SELECT * FROM honeypot_state WHERE guildId = ?').get(guildId) || {
    guildId,
    channelId: TRAP_CHANNEL_ID,
    panelMessageId: null,
    bannedCount: 0,
    updatedAt: 0
  };
}

function incrementHoneypotCount(guildId) {
  const now = Date.now();
  db.prepare(`
    INSERT INTO honeypot_state (guildId, channelId, bannedCount, updatedAt)
    VALUES (?, ?, 1, ?)
    ON CONFLICT(guildId) DO UPDATE SET bannedCount = bannedCount + 1, updatedAt = excluded.updatedAt
  `).run(guildId, TRAP_CHANNEL_ID, now);
  return getHoneypotState(guildId);
}

function buildTrapPanelEmbed(client, bannedCount) {
  return gzwEmbed(client, {
    color: GZW_COLORS.danger,
    section: 'Security • Hệ Thống Bẫy & Chống Spam Mr.Beast',
    title: '⛔ KHU VỰC CẤM CHAT — BẪY CHỐNG SPAM MR.BEAST',
    thumbnail: true,
    description: [
      '> **CẢNH BÁO:** Kênh này là bẫy tự động kết hợp hệ thống quét **Spam MrBeast / Crypto Casino** toàn server.',
      '> 🚫 **Tuyệt đối không nhắn tin, gửi ảnh hay thả link vào kênh này!**',
      '> 🔨 Mọi tài khoản nhắn vào kênh bẫy hoặc phát tán spam MrBeast ở bất kỳ kênh nào sẽ bị **BAN VĨNH VIỄN** ngay lập tức và báo về ban quản trị.',
      '',
      `📊 **Tổng số tài khoản đã bị xử lý:** \`${bannedCount}\``
    ].join('\n'),
    footer: 'GZW Anti-Spam Trap • Đừng thử nhắn vào đây nếu không muốn bị ban thật!'
  });
}

async function ensureTrapPanel(guild) {
  if (!guild) return null;
  const ch = guild.channels.cache.get(TRAP_CHANNEL_ID) || await guild.channels.fetch(TRAP_CHANNEL_ID).catch(() => null);
  if (!ch || !ch.isTextBased()) return null;

  const state = getHoneypotState(guild.id);
  const embed = buildTrapPanelEmbed(guild.client, state.bannedCount);
  const existing = state.panelMessageId
    ? await ch.messages.fetch(state.panelMessageId).catch(() => null)
    : null;

  const msg = existing
    ? await existing.edit({ embeds: [embed] }).catch(() => null)
    : await ch.send({ embeds: [embed] }).catch(() => null);

  if (msg) {
    db.prepare(`
      INSERT INTO honeypot_state (guildId, channelId, panelMessageId, bannedCount, updatedAt)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(guildId) DO UPDATE SET panelMessageId = excluded.panelMessageId, updatedAt = excluded.updatedAt
    `).run(guild.id, TRAP_CHANNEL_ID, msg.id, state.bannedCount, Date.now());
  }
  return msg;
}

function extractSearchableText(message) {
  const parts = [message.content || ''];
  for (const emb of message.embeds || []) {
    if (emb.title) parts.push(emb.title);
    if (emb.description) parts.push(emb.description);
    if (emb.url) parts.push(emb.url);
    for (const f of emb.fields || []) {
      if (f.name) parts.push(f.name);
      if (f.value) parts.push(f.value);
    }
  }
  for (const att of message.attachments?.values?.() || []) {
    if (att.name) parts.push(att.name);
  }
  return parts.join(' ').toLowerCase().replace(/\s+/g, ' ').trim();
}

const STRONG_SCAM_PHRASES = [
  'cryptocurrency casino',
  'crypto casino',
  'activate code for bonus',
  'withdrawal success',
  'withdrawal successful',
  'tstticket.com',
  'beast games strong vs smart'
];

const PRIMARY_HOOKS = ['mrbeast', 'mr beast', 'vyro', 'rakeback', 'beast games'];
const SECONDARY_HOOKS = [
  'casino', 'promo code', 'bonus', 'withdraw', 'usdc', 'usdt',
  'claim', 'register', '3400', '3700', '3500', '3200'
];

function countImages(message) {
  let count = 0;
  for (const att of message.attachments?.values?.() || []) {
    const ct = String(att.contentType || '').toLowerCase();
    const name = String(att.name || '').toLowerCase();
    if (ct.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(name)) {
      count++;
    }
  }
  return count;
}

/**
 * Kiểm tra kỹ chống spam MrBeast / Crypto Casino để không nhầm ảnh thường:
 * 1) Khớp từ khoá lừa đảo MrBeast/Casino có độ tin cậy cao (nhiều dấu hiệu kết hợp), HOẶC
 * 2) Spam hàng loạt tin nhắn chứa >= 2 ảnh qua >= 2 kênh khác nhau trong 20 giây (hoặc >= 3 lần trong 15 giây).
 */
function detectMrBeastScam(message, now = Date.now()) {
  const text = extractSearchableText(message);

  // Kiểm tra 1: Nội dung chữ / embed / tên file có dấu hiệu scam MrBeast rõ ràng
  if (text) {
    const strongHits = STRONG_SCAM_PHRASES.filter((p) => text.includes(p)).length;
    const primaryHits = PRIMARY_HOOKS.filter((p) => text.includes(p)).length;
    const secondaryHits = SECONDARY_HOOKS.filter((p) => text.includes(p)).length;

    if (strongHits >= 2 || (strongHits >= 1 && (primaryHits >= 1 || secondaryHits >= 1))) {
      return { matched: true, reason: 'Nội dung khớp mẫu lừa đảo MrBeast / Crypto Casino', burstMessages: [] };
    }
    if (primaryHits >= 1 && secondaryHits >= 2) {
      return { matched: true, reason: 'Phát hiện từ khoá giả mạo MrBeast + Crypto/Bonus', burstMessages: [] };
    }
  }

  // Kiểm tra 2: Spam ảnh hàng loạt xuyên nhiều kênh (đặc trưng bot MrBeast gửi 2-4 ảnh collage)
  const imgCount = countImages(message);
  const cleanTextLen = String(message.content || '').replace(/<@!?\d+>/g, '').trim().length;
  if (imgCount >= 2 && cleanTextLen <= 120) {
    const key = `${message.guild.id}:${message.author.id}`;
    const prev = (recentImageBursts.get(key) || []).filter((x) => now - x.at < IMAGE_BURST_WINDOW_MS);
    prev.push({ channelId: message.channel.id, messageId: message.id, at: now });
    recentImageBursts.set(key, prev);

    const distinctChannels = new Set(prev.map((x) => x.channelId));
    if (distinctChannels.size >= 2 || prev.length >= 3) {
      return {
        matched: true,
        reason: `Spam ảnh hàng loạt (${imgCount} ảnh/tin) qua ${distinctChannels.size} kênh trong ${Math.round(IMAGE_BURST_WINDOW_MS / 1000)}s (nghi bot MrBeast)`,
        burstMessages: prev
      };
    }
  }

  return { matched: false, reason: null, burstMessages: [] };
}

async function sendSecurityAlert(guild, { user, channelId, triggerType, reason, previewText, imgCount, banOk }) {
  const home = isHomeGuild(guild.id);
  const logRow = db.prepare('SELECT logChannelId FROM guild_settings WHERE guildId = ?').get(guild.id);
  const targetChId = home ? ALERT_CHANNEL_ID : (logRow?.logChannelId || null);
  const alertCh = await resolveOwnGuildChannel(guild, targetChId);
  if (!alertCh) return;

  const avatar = user.displayAvatarURL?.({ size: 256 }) || undefined;
  const embed = gzwEmbed(guild.client, {
    color: GZW_COLORS.danger,
    section: 'Anti-Spam & Honeypot Trap',
    title: triggerType === 'trap' ? '🪤 DÍNH BẪY CHAT — ĐÃ XỬ LÝ VI PHẠM' : '🚫 CHẶN SPAM MR.BEAST / CRYPTO SCAM',
    thumbnail: avatar,
    description: [
      `> **Đối tượng:** <@${user.id}> (\`${user.tag || user.username}\` • \`${user.id}\`)`,
      `> **Kênh phát hiện:** <#${channelId}>`,
      `> **Lý do:** ${reason}`
    ].join('\n'),
    fields: [
      { name: '🔨 Hình phạt', value: banOk ? '`✅ Đã BAN & Dọn tin nhắn (1 giờ qua)`' : '`⚠️ Không đủ quyền BAN (đã xoá tin)`', inline: true },
      { name: '🖼️ Ảnh đính kèm', value: `\`${imgCount} ảnh\``, inline: true },
      { name: '📝 Nội dung ghi nhận', value: previewText ? `\`\`\`\n${previewText.slice(0, 300)}\n\`\`\`` : '`Không có nội dung chữ`', inline: false }
    ],
    footer: 'GZW Anti-Spam Trap • Bảo vệ cộng đồng 24/7'
  });

  const pingId = home ? ALERT_PING_USER_ID : guild.ownerId;
  await alertCh.send({
    content: pingId ? `<@${pingId}> 🚨 Phát hiện tài khoản vi phạm hệ thống chống spam!` : '🚨 Phát hiện tài khoản vi phạm hệ thống chống spam!',
    embeds: [embed],
    allowedMentions: pingId ? { users: [pingId] } : { parse: [] }
  }).catch(() => {});
}

async function punishAndAlert(message, { triggerType, reason, burstMessages = [] }) {
  const { guild, author, member } = message;
  const lockKey = `${guild.id}:${author.id}`;
  if (handledUsers.has(lockKey)) {
    await message.delete().catch(() => {});
    return true;
  }
  handledUsers.add(lockKey);
  setTimeout(() => handledUsers.delete(lockKey), 15_000).unref();

  const imgCount = countImages(message);
  const previewText = String(message.content || '').trim();

  await message.delete().catch(() => {});
  for (const item of burstMessages) {
    if (item.messageId === message.id) continue;
    const ch = guild.channels.cache.get(item.channelId);
    if (ch?.messages) {
      await ch.messages.delete(item.messageId).catch(() => {});
    }
  }

  const banDmEmbed = gzwEmbed(guild.client, {
    color: GZW_COLORS.danger,
    section: `${guild.name} • Thông Báo Bảo Mật`,
    title: '🚫 Tài Khoản Đã Bị BAN Tự Động',
    thumbnail: guild.iconURL?.({ size: 256 }) || true,
    description: [
      `> Hệ thống bảo vệ của **${guild.name}** đã tự động chặn tài khoản của bạn.`,
      `> 📌 **Lý do:** ${reason}`
    ].join('\n'),
    fields: [
      { name: '🏠 Máy chủ', value: `\`${guild.name}\``, inline: true },
      { name: '🔨 Hình phạt', value: '`Ban vĩnh viễn`', inline: true },
      { name: '📩 Kháng nghị', value: `Nếu đây là nhầm lẫn, hãy liên hệ <@${isHomeGuild(guild.id) ? ALERT_PING_USER_ID : guild.ownerId}>`, inline: false }
    ],
    footer: `${guild.name} • Hệ thống bảo vệ tự động 24/7`
  });

  await author.send({ embeds: [banDmEmbed], allowedMentions: { parse: [] } }).catch(() => {});

  let banOk = false;
  if (!member || member.bannable) {
    banOk = await guild.bans.create(author.id, {
      deleteMessageSeconds: 3600,
      reason: `GZW Anti-Spam: ${reason}`
    }).then(() => true).catch(() => false);
  }

  incrementHoneypotCount(guild.id);
  await ensureTrapPanel(guild).catch(() => {});

  await sendSecurityAlert(guild, {
    user: author,
    channelId: message.channel.id,
    triggerType,
    reason,
    previewText,
    imgCount,
    banOk
  });

  return true;
}

async function handleMessage(message) {
  if (!message?.guild || !message.author || message.author.bot || message.system) return false;
  if (isUserExempt(message.member, message.guild)) return false;

  if (message.channel.id === TRAP_CHANNEL_ID) {
    return punishAndAlert(message, {
      triggerType: 'trap',
      reason: `Cố tình nhắn tin vào kênh bẫy chống spam (<#${TRAP_CHANNEL_ID}>)`
    });
  }

  const scam = detectMrBeastScam(message);
  if (scam.matched) {
    return punishAndAlert(message, {
      triggerType: 'mrbeast',
      reason: scam.reason,
      burstMessages: scam.burstMessages
    });
  }

  return false;
}

module.exports = {
  TRAP_CHANNEL_ID,
  ALERT_CHANNEL_ID,
  ALERT_PING_USER_ID,
  detectMrBeastScam,
  ensureTrapPanel,
  handleMessage,
  getHoneypotState
};
