'use strict';

/**
 * Hệ thống Quote GZW: reply một tin nhắn rồi tag bot, hoặc dùng /social quote.
 * Trạng thái thẻ lưu trong SQLite (quote_cards) nên nút & menu vẫn dùng được sau khi bot khởi động lại.
 */

const {
  ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, ChannelType,
  MessageFlags, PermissionFlagsBits, StringSelectMenuBuilder
} = require('discord.js');
const db = require('../database/db');
const config = require('../config/config');
const { gzwEmbed } = require('./theme');
const { isSuper } = require('./superAdmin');
const art = require('./quoteArt');

const MAX_TEXT = 300;
const KEEP_MS = 90 * 24 * 60 * 60_000;
const MENTION_COOLDOWN_MS = 5000;

const stmt = {
  insert: db.prepare('INSERT INTO quote_cards (guildId, authorId, quoterId, data, createdAt) VALUES (?, ?, ?, ?, ?)'),
  get: db.prepare('SELECT * FROM quote_cards WHERE id = ?'),
  setMessage: db.prepare('UPDATE quote_cards SET channelId = ?, messageId = ? WHERE id = ?'),
  setData: db.prepare('UPDATE quote_cards SET data = ? WHERE id = ?'),
  remove: db.prepare('DELETE FROM quote_cards WHERE id = ?'),
  prune: db.prepare('DELETE FROM quote_cards WHERE createdAt < ?')
};

function backupSoon() {
  try { require('../monitor/backup').triggerBackupSoon?.('quote'); } catch { /* bỏ qua */ }
}

function createCard({ guildId, authorId, quoterId, data }) {
  stmt.prune.run(Date.now() - KEEP_MS);
  const info = stmt.insert.run(guildId, authorId, quoterId, JSON.stringify(data), Date.now());
  return getCard(Number(info.lastInsertRowid));
}

function getCard(id) {
  const row = stmt.get.get(id);
  return row ? { ...row, data: JSON.parse(row.data) } : null;
}

function removeCard(id) {
  stmt.remove.run(id);
  backupSoon();
}

/** Đổi mention thành tên đọc được, ẩn spoiler, bỏ ký hiệu markdown. Emoji tuỳ chỉnh giữ lại để vẽ thành ảnh. */
function cleanText(content, message) {
  const guild = message?.guild;
  const nameOf = (id) => guild?.members?.cache?.get(id)?.displayName
    || message?.mentions?.users?.get(id)?.globalName
    || message?.mentions?.users?.get(id)?.username
    || guild?.client?.users?.cache?.get(id)?.username
    || 'thành viên';
  let text = String(content || '')
    .replace(/\|\|[\s\S]+?\|\|/g, '▮▮▮')
    .replace(/<@!?(\d+)>/g, (_, id) => `@${nameOf(id)}`)
    .replace(/<@&(\d+)>/g, (_, id) => `@${guild?.roles?.cache?.get(id)?.name || 'role'}`)
    .replace(/<#(\d+)>/g, (_, id) => `#${guild?.channels?.cache?.get(id)?.name || 'kênh'}`)
    .replace(/<\/([\w -]+):\d+>/g, '/$1')
    .replace(/<t:(\d+)(?::[a-zA-Z])?>/g, (_, s) => new Date(Number(s) * 1000).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }))
    .replace(/```(?:\w+\n)?([\s\S]*?)```/g, '$1')
    .replace(/(\*\*\*|\*\*|__|~~|`)([\s\S]+?)\1/g, '$2')
    .replace(/(?<![\w*])\*(?!\s)([^*\n]+?)\*(?![\w*])/g, '$1')
    .replace(/^(?:#{1,3}|-#|>{1,3})\s+/gm, '')
    .replace(/\n{2,}/g, '\n')
    .trim();
  if (text.length > MAX_TEXT) text = `${text.slice(0, MAX_TEXT - 1).toWellFormed().trimEnd()}…`;
  return text;
}

async function authorProfile(guild, user) {
  const member = user.bot ? null : await guild.members.fetch(user.id).catch(() => null);
  const source = member || user;
  return {
    name: member?.displayName || user.globalName || user.username,
    username: user.username,
    avatarUrl: source.displayAvatarURL({ extension: 'png', size: 512, forceStatic: true })
  };
}

function components(card) {
  const style = art.normalizeStyle(card.data.style);
  const button = (action, emoji, label, active = false) => new ButtonBuilder()
    .setCustomId(`quote:${action}:${card.id}`)
    .setEmoji(emoji)
    .setLabel(label)
    .setStyle(active ? ButtonStyle.Primary : ButtonStyle.Secondary);
  const menu = (kind, placeholder, entries) => new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`quote:${kind}:${card.id}`)
      .setPlaceholder(placeholder)
      .addOptions(entries.map(([value, item]) => ({
        value,
        label: `${kind === 'font' ? 'Font: ' : 'Màu: '}${item.label}`,
        ...(item.emoji ? { emoji: item.emoji } : {}),
        default: style[kind] === value
      })))
  );
  return [
    new ActionRowBuilder().addComponents(
      button('invert', '🌗', 'Sáng/Tối', style.invert),
      button('bw', '🎨', style.bw ? 'Ảnh màu' : 'Ảnh B&W', style.bw),
      button('flip', '🔄', 'Đảo bên', style.flip),
      button('bold', '🅱️', 'Đậm', style.bold),
      button('random', '🎲', 'Ngẫu nhiên')
    ),
    menu('font', 'Chọn font chữ', Object.entries(art.FONTS)),
    menu('theme', 'Chọn màu nền', Object.entries(art.THEMES)),
    new ActionRowBuilder().addComponents(
      button('delete', '🗑️', 'Gỡ quote'),
      button('gif', '🖼️', 'Lấy GIF')
    )
  ];
}

/** Dựng toàn bộ tin nhắn (embed GZW + ảnh + nút). Trả về null nếu không vẽ được ảnh. */
async function buildPayload(client, card) {
  const style = art.normalizeStyle(card.data.style);
  const png = await art.renderQuoteCard({ ...card.data, id: card.id, style });
  if (!png) return null;
  const file = `gzw-quote-${card.id}.png`;
  const lines = [`💬 <@${card.quoterId}> đã trích dẫn <@${card.authorId}>`];
  if (card.data.sourceUrl) lines.push(`[Đi tới tin nhắn gốc](${card.data.sourceUrl})`);
  const embed = gzwEmbed(client, {
    section: 'Quote',
    color: parseInt(art.paletteFor(style).accent[1].slice(1), 16),
    description: lines.join(' • '),
    footer: `GZW • Quote #${card.id} • Reply tin nhắn + tag bot để tạo`
  }).setImage(`attachment://${file}`);
  return {
    embeds: [embed],
    files: [new AttachmentBuilder(png, { name: file })],
    components: components(card),
    allowedMentions: { parse: [], repliedUser: false }
  };
}

/**
 * Tạo thẻ rồi gửi bằng hàm send(payload) (reply tin nhắn hoặc editReply của lệnh).
 * Gửi lỗi thì xoá dòng vừa tạo để không rác DB.
 */
async function publish(client, { guildId, quoterId, authorId, data }, send) {
  const card = createCard({ guildId, authorId, quoterId, data });
  try {
    const payload = await buildPayload(client, card);
    if (!payload) throw new Error('NO_RENDERER');
    const sent = await send(payload);
    stmt.setMessage.run(sent.channelId, sent.id, card.id);
    backupSoon();
    return card;
  } catch (err) {
    stmt.remove.run(card.id);
    throw err;
  }
}

async function dataFromMessage(message, style) {
  const text = cleanText(message.content, message);
  if (!text) return null;
  return {
    text,
    ...(await authorProfile(message.guild, message.author)),
    sourceUrl: message.url,
    style: art.normalizeStyle(style)
  };
}

/**
 * Lấy tin nhắn theo link/ID cho lệnh /social quote. Chỉ cho trích từ kênh người dùng đọc được;
 * trích sang kênh khác thì kênh gốc phải công khai, để không lộ nội dung kênh riêng.
 */
async function resolveMessage(interaction, input) {
  const raw = String(input || '').trim();
  const link = raw.match(/channels\/(\d+)\/(\d+)\/(\d+)/);
  if (link && link[1] !== interaction.guildId) return { error: 'Chỉ trích dẫn được tin nhắn trong server này.' };
  const channelId = link ? link[2] : interaction.channelId;
  const messageId = link ? link[3] : raw.match(/^\d{15,22}$/)?.[0];
  if (!messageId) return { error: 'Hãy dán **link tin nhắn** (chuột phải tin nhắn → Sao chép liên kết) hoặc ID tin nhắn.' };

  const channel = await interaction.guild.channels.fetch(channelId).catch(() => null);
  const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
  const need = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory];
  if (!channel?.isTextBased() || !member || !channel.permissionsFor(member)?.has(need)) {
    return { error: 'Bạn hoặc bot không xem được kênh chứa tin nhắn đó.' };
  }
  if (channel.id !== interaction.channelId) {
    const isPublic = channel.type !== ChannelType.PrivateThread
      && channel.permissionsFor(interaction.guild.roles.everyone)?.has(need);
    if (!isPublic || (channel.nsfw && !interaction.channel?.nsfw)) {
      return { error: 'Tin nhắn ở kênh riêng tư/giới hạn độ tuổi chỉ được trích dẫn ngay trong kênh đó.' };
    }
  }
  const message = await channel.messages.fetch(messageId).catch(() => null);
  return message ? { message } : { error: 'Không tìm thấy tin nhắn (đã bị xoá hoặc bot không đọc được).' };
}

// ---- Kích hoạt bằng cách reply một tin nhắn rồi tag bot ----

const mentionCooldown = new Map();

/** "@Bot", "@Bot sakura script"... Trả về style nếu đúng cú pháp, ngược lại null (chỉ là trò chuyện thường). */
function parseTrigger(content, botId, botRoleId = null) {
  const mention = new RegExp(`<@!?${botId}>${botRoleId ? `|<@&${botRoleId}>` : ''}`, 'g');
  if (!mention.test(content)) return null;
  const words = content.replace(mention, ' ').toLowerCase().split(/\s+/).filter(Boolean);
  const style = {};
  for (const word of words) {
    if (Object.hasOwn(art.FONTS, word)) style.font = word;
    else if (Object.hasOwn(art.THEMES, word)) style.theme = word;
    else if (word !== 'quote') return null;
  }
  return style;
}

async function handleMention(message) {
  if (!message.reference?.messageId || !message.content.includes('<@')) return false;
  const me = message.guild.members.me;
  const style = parseTrigger(message.content, message.client.user.id, me?.roles?.botRole?.id);
  if (!style) return false;

  const perms = me && message.channel.permissionsFor(me);
  const sendPerm = message.channel.isThread?.() ? PermissionFlagsBits.SendMessagesInThreads : PermissionFlagsBits.SendMessages;
  if (perms && !perms.has(sendPerm)) return true;

  const now = Date.now();
  if (now - (mentionCooldown.get(message.author.id) || 0) < MENTION_COOLDOWN_MS) return true;
  mentionCooldown.set(message.author.id, now);
  setTimeout(() => mentionCooldown.delete(message.author.id), MENTION_COOLDOWN_MS).unref();

  const say = (content) => message.reply({ content, allowedMentions: { parse: [], repliedUser: false } }).catch(() => {});
  if (perms && !perms.has([PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks])) {
    await say('⚠️ Bot cần quyền **Đính kèm tệp** và **Nhúng liên kết** ở kênh này để tạo quote.');
    return true;
  }

  try {
    const source = await message.fetchReference().catch(() => null);
    const data = source && await dataFromMessage(source, style);
    if (!data) {
      await say('⚠️ Tin nhắn được reply không có chữ để trích dẫn.');
      return true;
    }
    await message.channel.sendTyping().catch(() => {});
    await publish(message.client, {
      guildId: message.guild.id,
      quoterId: message.author.id,
      authorId: source.author.id,
      data
    }, (payload) => message.reply(payload));
  } catch (err) {
    console.error('⚠️ Lỗi tạo quote:', err);
    await say('❌ Chưa tạo được quote, thử lại sau nhé.');
  }
  return true;
}

// ---- Nút & menu trên thẻ ----

const queues = new Map();

/** Xếp hàng theo từng thẻ để bấm liên tục không làm ảnh cũ đè ảnh mới. */
function enqueue(id, task) {
  const next = (queues.get(id) || Promise.resolve()).catch(() => {}).then(task);
  queues.set(id, next);
  next.catch(() => {}).finally(() => { if (queues.get(id) === next) queues.delete(id); });
  return next;
}

const pick = (obj, current) => {
  const keys = Object.keys(obj).filter((k) => k !== current);
  return keys[Math.floor(Math.random() * keys.length)];
};

function applyAction(style, action, value) {
  const next = art.normalizeStyle(style);
  if (['invert', 'bw', 'flip', 'bold'].includes(action)) next[action] = !next[action];
  else if (action === 'font' || action === 'theme') next[action] = value;
  else if (action === 'random') {
    next.font = pick(art.FONTS, next.font);
    next.theme = pick(art.THEMES, next.theme);
    next.invert = false;
  } else return null;
  return art.normalizeStyle(next);
}

const ephemeral = (interaction, content) => interaction.reply({ content, flags: MessageFlags.Ephemeral });

async function handleComponent(interaction) {
  const [, action, rawId] = interaction.customId.split(':');
  const card = getCard(Number(rawId));
  // So cả messageId: nếu DB được tạo lại, số thứ tự cũ có thể trùng với một quote khác.
  if (!card || card.messageId !== interaction.message.id) {
    return ephemeral(interaction, '⌛ Quote này đã quá cũ nên không chỉnh được nữa. Reply tin nhắn rồi tag bot để tạo lại nhé.');
  }

  if (action === 'gif') {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      const png = await art.renderQuoteCard({ ...card.data, id: card.id });
      const gif = await art.pngToGif(png);
      return await interaction.editReply({
        content: 'Bấm ⭐ trên ảnh để lưu vào GIF yêu thích.',
        files: [new AttachmentBuilder(gif, { name: `gzw-quote-${card.id}.gif` })]
      });
    } catch (err) {
      console.error('⚠️ Lỗi tạo GIF quote:', err);
      return interaction.editReply('❌ Hosting chưa tạo được GIF lúc này.');
    }
  }

  const allowed = [card.quoterId, card.authorId].includes(interaction.user.id)
    || interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)
    || isSuper(interaction.user.id);
  if (!allowed) {
    return ephemeral(interaction, '🔒 Chỉ người tạo, người được trích dẫn hoặc quản trị viên mới chỉnh được quote này.');
  }

  if (action === 'delete') {
    removeCard(card.id);
    await interaction.deferUpdate();
    return interaction.deleteReply().catch(() => {});
  }

  await interaction.deferUpdate();
  return enqueue(card.id, async () => {
    const latest = getCard(card.id);
    if (!latest) return;
    const style = applyAction(latest.data.style, action, interaction.values?.[0]);
    if (!style) return;
    const next = { ...latest, data: { ...latest.data, style } };
    const payload = await buildPayload(interaction.client, next);
    if (!payload || !getCard(card.id)) return;
    await interaction.editReply({ ...payload, attachments: [] });
    stmt.setData.run(JSON.stringify(next.data), card.id);
    backupSoon();
  });
}

/** Từ cấm của auto-mod cũng áp dụng cho nội dung tự nhập qua lệnh. */
const hasBannedWord = (text) => config.automod.enabled
  && config.automod.bannedWords.some((w) => text.toLowerCase().includes(w));

module.exports = {
  MAX_TEXT, cleanText, parseTrigger, applyAction, createCard, getCard, removeCard, components,
  buildPayload, publish, dataFromMessage, resolveMessage, authorProfile, hasBannedWord,
  handleMention, handleComponent
};
