'use strict';

/**
 * Lõi Ticket GZW dùng chung cho mọi hệ thống (Store, Partner, Hỗ trợ):
 * tạo kênh, thẻ ticket, quyền staff, đóng ticket, log + transcript và DM xác nhận.
 */

const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  AttachmentBuilder,
  ChannelType,
  PermissionsBitField,
  PermissionFlagsBits
} = require('discord.js');
const { PING_ROLE_IDS, LOG_CHANNEL_ID, COLORS, TICKET_TYPES, typeKeyOf } = require('../config/tickets');
const commerce = require('./commerce');
const { fetchChannelMessages, buildTranscriptHtml, MAX_MESSAGES } = require('./ticketTranscript');

const ts = (ms, style = 'f') => `<t:${Math.floor((ms || Date.now()) / 1000)}:${style}>`;
const cut = (text, max = 1024) => {
  const s = String(text ?? '');
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

/* ---------- Form ---------- */

function buildTicketModal(typeKey, category = '') {
  const type = TICKET_TYPES[typeKey];
  return new ModalBuilder()
    .setCustomId(`store:modal_open:${typeKey}:${category}`)
    .setTitle(type.modalTitle.slice(0, 45))
    .addComponents(type.fields.map((f) => {
      const input = new TextInputBuilder()
        .setCustomId(f.id)
        .setLabel(f.label)
        .setStyle(f.paragraph ? TextInputStyle.Paragraph : TextInputStyle.Short)
        .setRequired(Boolean(f.required))
        .setMaxLength(f.max);
      if (f.placeholder) input.setPlaceholder(f.placeholder);
      return new ActionRowBuilder().addComponents(input);
    }));
}

function readTicketForm(typeKey, fields) {
  return TICKET_TYPES[typeKey].fields.map((f) => ({
    id: f.id,
    label: f.label,
    value: String(fields.getTextInputValue(f.id) || '').trim()
  }));
}

/** Câu trả lời đã lưu của ticket; ticket cũ (chưa có formJson) thì lấy từ đơn hàng. */
function formOf(ticket, order) {
  const saved = commerce.safeParseJson(ticket?.formJson, null);
  if (Array.isArray(saved)) return saved;
  return [
    { id: 'name', label: 'Khách hàng', value: order?.customerName || '' },
    { id: 'contact', label: 'Liên hệ', value: order?.customerEmail || '' },
    { id: 'note', label: 'Ghi chú', value: order?.customerNote || '' }
  ];
}

const formValue = (form, id) => form.find((f) => f.id === id)?.value || '';

/* ---------- Quyền ---------- */

function staffRoleIds(guild, settings) {
  let extra = [];
  try {
    const db = require('../database/db');
    const row = db.prepare('SELECT supportRoleIdsJson, adminRoleIdsJson FROM ticket_pro_config WHERE guildId = ?').get(guild.id);
    if (row) {
      extra = [
        ...commerce.safeParseJson(row.supportRoleIdsJson, []),
        ...commerce.safeParseJson(row.adminRoleIdsJson, [])
      ];
    }
  } catch { /* bỏ qua */ }
  const ids = [...PING_ROLE_IDS, settings?.staffRoleId, ...extra].filter(Boolean);
  return [...new Set(ids)].filter((id) => guild.roles.cache.has(id));
}

function isStaff(member, settings) {
  if (!member) return false;
  if (member.permissions?.has(PermissionFlagsBits.ManageGuild)) return true;
  return [...PING_ROLE_IDS, settings?.staffRoleId].some((id) => id && member.roles?.cache?.has(id));
}

/** Đóng/mở/xoá: Administrator, staff đang nhận, hoặc staff bất kỳ khi chưa ai nhận. Chủ ticket được tự đóng. */
function canManageTicket(member, userId, ticket, settings, { allowOpener = false } = {}) {
  if (allowOpener && ticket.userId === userId) return { ok: true };
  if (member?.permissions?.has(PermissionFlagsBits.Administrator)) return { ok: true };
  if (!isStaff(member, settings)) return { ok: false, message: '❌ Chỉ Staff / Quản trị mới được thao tác nút này.' };
  if (ticket.claimedBy && ticket.claimedBy !== userId) {
    return { ok: false, message: `🔒 Ticket này đang do <@${ticket.claimedBy}> phụ trách.` };
  }
  return { ok: true };
}

/* ---------- Kênh & thẻ ticket ---------- */

async function resolveTicketParentId(guild, typeKey, settings) {
  const preferredId = TICKET_TYPES[typeKey]?.categoryId;
  if (preferredId) {
    const ch = guild.channels.cache.get(preferredId)
      || await guild.channels.fetch(preferredId).catch(() => null);
    if (ch && ch.type === ChannelType.GuildCategory) return ch.id;
  }
  return settings?.ticketCategoryId || undefined;
}

async function createTicketChannel(guild, user, typeKey, orderNo, settings) {
  const P = PermissionsBitField.Flags;
  const chat = [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles, P.EmbedLinks];
  const parent = await resolveTicketParentId(guild, typeKey, settings);
  return guild.channels.create({
    name: `${TICKET_TYPES[typeKey].channelPrefix}-${orderNo.toLowerCase()}`.slice(0, 90),
    type: ChannelType.GuildText,
    parent,
    permissionOverwrites: [
      { id: guild.roles.everyone.id, deny: [P.ViewChannel] },
      { id: user.id, allow: chat },
      { id: guild.members.me.id, allow: [...chat, P.ManageChannels] },
      ...staffRoleIds(guild, settings).map((id) => ({ id, allow: chat }))
    ]
  });
}

function buildTicketCardRow(orderId, { claimedBy = null, closed = false } = {}) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`store:ticket_close:${orderId}`).setLabel('Đóng').setEmoji('🔒')
      .setStyle(ButtonStyle.Danger).setDisabled(closed),
    new ButtonBuilder().setCustomId(`store:ticket_reason:${orderId}`).setLabel('Đóng với lý do').setEmoji('📝')
      .setStyle(ButtonStyle.Danger).setDisabled(closed),
    claimedBy
      ? new ButtonBuilder().setCustomId(`store:unclaim:${orderId}`).setLabel('Nhường ticket').setEmoji('🔄')
        .setStyle(ButtonStyle.Secondary).setDisabled(closed)
      : new ButtonBuilder().setCustomId(`store:claim:${orderId}`).setLabel('Nhận').setEmoji('🙋')
        .setStyle(ButtonStyle.Success).setDisabled(closed)
  );
}

function buildTicketCard(order, ticket) {
  const type = TICKET_TYPES[typeKeyOf(ticket.type)];
  const answers = formOf(ticket, order)
    .filter((f) => f.value)
    .map((f) => ({ name: f.label, value: cut(f.value) }));
  const embed = new EmbedBuilder()
    .setColor(type.color)
    .setTitle('✦ GZW SUPPORT ✦')
    .setDescription(`Chào mừng cậu đến với ticket **${type.emoji} ${type.title}**!\n${type.greeting}`)
    .addFields(
      { name: '👤 Người mở', value: `<@${ticket.userId}>`, inline: true },
      { name: '🔖 Mã ticket', value: `\`${order.orderNo}\``, inline: true },
      { name: '🙋 Phụ trách', value: ticket.claimedBy ? `<@${ticket.claimedBy}>` : '`Chưa có`', inline: true },
      ...answers
    )
    .setFooter({ text: 'GZW • Vui lòng không spam ticket' })
    .setTimestamp(ticket.createdAt || Date.now());
  return {
    embeds: [embed],
    components: [buildTicketCardRow(order.id, { claimedBy: ticket.claimedBy, closed: ticket.status !== 'OPEN' })]
  };
}

/** Cập nhật lại thẻ ticket trong kênh (sau khi nhận / nhường / đóng / mở lại). */
async function refreshTicketCard(channel, ticket) {
  if (!ticket?.panelMessageId) return;
  const order = commerce.getOrderById(ticket.orderId);
  const message = await channel.messages.fetch(ticket.panelMessageId).catch(() => null);
  if (message && order) await message.edit(buildTicketCard(order, ticket)).catch(() => {});
}

/** Tạo kênh ticket, lưu form, ping staff + người mở và ghi log mở ticket. */
async function openTicket({ client, guild, user, typeKey, dbType = typeKey, form, settings, order }) {
  const channel = await createTicketChannel(guild, user, typeKey, order.orderNo, settings);
  commerce.attachTicket({ guildId: guild.id, channelId: channel.id, orderId: order.id, userId: user.id, type: dbType });
  let ticket = commerce.updateTicket(channel.id, { formJson: JSON.stringify(form) });

  const roles = PING_ROLE_IDS.filter((id) => guild.roles.cache.has(id));
  let onCallIds = [];
  try {
    const db = require('../database/db');
    onCallIds = db.prepare('SELECT userId FROM ticket_oncall WHERE guildId = ? AND active = 1').all(guild.id).map((r) => r.userId);
    for (const sid of onCallIds) {
      await channel.permissionOverwrites.edit(sid, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true }).catch(() => {});
    }
  } catch { /* bỏ qua */ }
  const mentionUsers = [...new Set([user.id, ...onCallIds])];
  const card = await channel.send({
    content: [...roles.map((id) => `<@&${id}>`), ...mentionUsers.map((id) => `<@${id}>`)].join(' '),
    allowedMentions: { roles, users: mentionUsers },
    ...buildTicketCard(order, ticket)
  });
  ticket = commerce.updateTicket(channel.id, { panelMessageId: card.id });

  if (typeKey === 'partner') {
    await channel.send({
      content: `📌 <@${user.id}>, vui lòng sử dụng lệnh **/partner apply** ngay tại kênh này để điền đơn đăng ký Partner nhé!`,
      allowedMentions: { users: [user.id] }
    }).catch(() => {});
  }

  const type = TICKET_TYPES[typeKey];
  await sendTicketLog(client, guild.id, {
    embeds: [new EmbedBuilder()
      .setColor(type.color)
      .setTitle(`🎫 Ticket Mở • ${order.orderNo}`)
      .addFields(
        { name: 'Loại', value: `${type.emoji} ${type.title}`, inline: true },
        { name: 'Người mở', value: `<@${user.id}>`, inline: true },
        { name: 'Kênh', value: `<#${channel.id}>`, inline: true }
      )
      .setTimestamp()]
  });
  return { channel, ticket };
}

/* ---------- Log, transcript, DM ---------- */

/** 'sent' | 'none' (server này không có kênh log) | 'failed' (có kênh nhưng gửi lỗi). */
async function sendTicketLog(client, guildId, payload) {
  const fallbackId = commerce.getCommerceSettings(guildId).adminLogChannelId;
  let found = false;
  for (const id of [LOG_CHANNEL_ID, fallbackId].filter(Boolean)) {
    const channel = await client.channels.fetch(id).catch(() => null);
    // Không bao giờ gửi transcript sang kênh của server khác.
    if (!channel?.isTextBased() || channel.guildId !== guildId) continue;
    found = true;
    try {
      await channel.send({ ...payload, allowedMentions: { parse: [] } });
      return 'sent';
    } catch (err) {
      console.error(`[ticket-log] Không gửi được log vào kênh ${id}: ${err.message}`);
    }
  }
  return found || fallbackId ? 'failed' : 'none';
}

async function buildTranscript(channel, ticket, order) {
  const messages = await fetchChannelMessages(channel);
  const type = TICKET_TYPES[typeKeyOf(ticket.type)];
  const nameOf = (id) => {
    if (!id) return 'Không có';
    const user = channel.guild.members.cache.get(id)?.user || messages.find((m) => m.author?.id === id)?.author;
    return user ? `${user.username} (${id})` : id;
  };
  const html = buildTranscriptHtml({
    title: `${type.title} • ${order.orderNo}`,
    info: [
      ['Server', channel.guild.name],
      ['Kênh', `#${channel.name}`],
      ['Người mở', nameOf(ticket.userId)],
      ['Staff phụ trách', nameOf(ticket.claimedBy)],
      ['Người đóng', nameOf(ticket.closedBy)],
      ['Lý do', ticket.closeReason || 'Không có'],
      ['Số tin nhắn', `${messages.length}${messages.length >= MAX_MESSAGES ? ' (đã đạt giới hạn)' : ''}`]
    ],
    messages
  });
  return { messages, buffer: Buffer.from(html, 'utf8'), fileName: `transcript-${order.orderNo}.html` };
}

function buildClosedFields(ticket, order, guildName) {
  const type = TICKET_TYPES[typeKeyOf(ticket.type)];
  return [
    { name: 'Loại ticket', value: `${type.emoji} ${type.title}`, inline: true },
    { name: 'Mã ticket', value: `\`${order.orderNo}\``, inline: true },
    { name: 'Server', value: guildName, inline: true },
    { name: 'Người mở', value: `<@${ticket.userId}>`, inline: true },
    { name: 'Staff phụ trách', value: ticket.claimedBy ? `<@${ticket.claimedBy}>` : '`Không có`', inline: true },
    { name: 'Người đóng', value: ticket.closedBy ? `<@${ticket.closedBy}>` : '`Không rõ`', inline: true },
    { name: 'Mở lúc', value: ts(ticket.createdAt), inline: true },
    { name: 'Đóng lúc', value: ts(ticket.closedAt), inline: true },
    { name: 'Lý do', value: cut(ticket.closeReason || 'Không có') }
  ];
}

/** Gửi log đầy đủ + transcript. Trả về { status, transcript }. */
async function logClosedTicket(client, channel, ticket) {
  const order = commerce.getOrderById(ticket.orderId);
  let transcript = null;
  try {
    transcript = await buildTranscript(channel, ticket, order);
  } catch (err) {
    console.error(`[ticket-log] Không đọc được đoạn chat #${channel.name}: ${err.message}`);
  }

  const counts = new Map();
  for (const m of transcript?.messages || []) {
    if (!m.author?.bot) counts.set(m.author.id, (counts.get(m.author.id) || 0) + 1);
  }
  const participants = [...counts].map(([id, n]) => `<@${id}> (${n})`).join(', ') || 'Không có';
  const answers = formOf(ticket, order).filter((f) => f.value).map((f) => `**${f.label}:** ${f.value}`).join('\n');
  const snapshot = commerce.safeParseJson(order.planSnapshotJson, {});

  const embed = new EmbedBuilder()
    .setColor(COLORS.pink)
    .setTitle(`📕 Ticket Đóng • ${order.orderNo}`)
    .addFields(
      ...buildClosedFields(ticket, order, channel.guild.name),
      { name: 'Thành viên đã chat (số tin)', value: cut(participants) },
      { name: 'Nội dung form', value: cut(answers || 'Không có') },
      ...(snapshot.name
        ? [{ name: 'Đơn hàng', value: `${snapshot.name} • ${commerce.formatVnd(order.amountVnd)} • \`${order.status}\`` }]
        : [])
    )
    .setFooter({ text: transcript ? `#${channel.name} • Transcript đính kèm` : `#${channel.name} • Không đọc được đoạn chat` })
    .setTimestamp();

  const status = await sendTicketLog(client, ticket.guildId, {
    embeds: [embed],
    files: transcript ? [new AttachmentBuilder(transcript.buffer, { name: transcript.fileName })] : []
  });
  // Chỉ coi là đã lưu khi đoạn chat thật sự nằm trong log.
  const saved = status === 'sent' && Boolean(transcript);
  if (saved) commerce.updateTicket(ticket.channelId, { logged: 1 });
  return { status: status === 'sent' && !transcript ? 'failed' : status, transcript };
}

/** DM xác nhận cho người mở và staff đã nhận. Trả về danh sách ID không DM được. */
async function sendCloseDms(client, channel, ticket, transcript) {
  const order = commerce.getOrderById(ticket.orderId);
  const failed = [];
  for (const userId of new Set([ticket.userId, ticket.claimedBy].filter(Boolean))) {
    const embed = new EmbedBuilder()
      .setColor(COLORS.purple)
      .setTitle('✦ Ticket Đã Đóng ✦')
      .setDescription(userId === ticket.userId
        ? 'Ticket của cậu đã được đóng. Cảm ơn cậu đã liên hệ **GZW**!'
        : 'Ticket cậu phụ trách đã được đóng.')
      .addFields(buildClosedFields(ticket, order, channel.guild.name))
      .setFooter({ text: transcript ? 'Tải file đính kèm để xem lại đoạn chat' : 'GZW Support' })
      .setTimestamp();
    try {
      const user = await client.users.fetch(userId);
      await user.send({
        embeds: [embed],
        files: transcript ? [new AttachmentBuilder(transcript.buffer, { name: transcript.fileName })] : []
      });
    } catch {
      failed.push(userId);
    }
  }
  return failed;
}

/* ---------- Đóng ticket ---------- */

/** Đóng một lần duy nhất (bấm trùng trả về ok:false). */
async function closeTicket(client, channel, { closedBy, reason = '' }) {
  const ticket = commerce.markTicketClosed(channel.id, closedBy, reason);
  if (!ticket) return { ok: false };
  const settings = commerce.getCommerceSettings(ticket.guildId);

  const opener = await channel.guild.members.fetch(ticket.userId).catch(() => null);
  if (!isStaff(opener, settings)) {
    await channel.permissionOverwrites.edit(ticket.userId, { ViewChannel: false, SendMessages: false }).catch(() => {});
  }
  await refreshTicketCard(channel, ticket);

  await channel.send({
    embeds: [new EmbedBuilder()
      .setColor(COLORS.pink)
      .setTitle('🔒 Ticket Đã Đóng')
      .setDescription(`Đóng bởi <@${closedBy}>.\n**Lý do:** ${cut(reason || 'Không có', 500)}`)],
    components: [commerce.buildTicketControlsRow(ticket.orderId, true)],
    allowedMentions: { parse: [] }
  }).catch(() => {});

  const { status, transcript } = await logClosedTicket(client, channel, ticket);
  const dmFailed = await sendCloseDms(client, channel, ticket, transcript);
  return { ok: true, logStatus: status, dmFailed };
}

module.exports = {
  buildTicketModal,
  readTicketForm,
  formOf,
  formValue,
  isStaff,
  staffRoleIds,
  canManageTicket,
  createTicketChannel,
  buildTicketCard,
  buildTicketCardRow,
  refreshTicketCard,
  openTicket,
  sendTicketLog,
  logClosedTicket,
  closeTicket
};
