'use strict';

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle
} = require('discord.js');
const db = require('../database/db');
const { GZW_COLORS, gzwEmbed } = require('./theme');

const PARTNER_PROMOTE_CHANNEL_ID = '1564296029434810379';
const PARTNER_WELCOME_CHANNEL_ID = '1580595378078617610';
const PARTNER_ROLE_ID = '1564296298935361671';
const GZW_REP_USER_ID = '1544897068802248792';
const GZW_INVITE_URL = 'https://discord.gg/gzwkosmos';

function createRequest(guildId, channelId, userId, { representative, serverLink, serverName, memberCount = '', note = '' }) {
  const now = Date.now();
  const info = db.prepare(`
    INSERT INTO partner_requests (
      guildId, channelId, userId, representative, serverLink, serverName, memberCount, note, status, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
  `).run(
    guildId,
    channelId || '',
    userId,
    String(representative || '').trim().slice(0, 120),
    String(serverLink || '').trim().slice(0, 250),
    String(serverName || '').trim().slice(0, 120),
    String(memberCount || '').trim().slice(0, 30),
    String(note || '').trim().slice(0, 800),
    now,
    now
  );
  return getRequest(info.lastInsertRowid);
}

function getRequest(id) {
  return db.prepare('SELECT * FROM partner_requests WHERE id = ?').get(Number(id)) || null;
}

function setRequestMessageId(id, messageId) {
  db.prepare('UPDATE partner_requests SET messageId = ?, updatedAt = ? WHERE id = ?').run(messageId, Date.now(), Number(id));
}

function listApprovedRequests(guildId, limit = 25) {
  return db.prepare("SELECT * FROM partner_requests WHERE guildId = ? AND status = 'approved' ORDER BY id DESC LIMIT ?")
    .all(guildId, limit);
}

function resetPartners(guildId) {
  const deleted = db.prepare('DELETE FROM partner_requests WHERE guildId = ?').run(guildId).changes;
  const remaining = db.prepare('SELECT COUNT(*) AS c FROM partner_requests').get()?.c || 0;
  if (remaining === 0) {
    db.prepare("DELETE FROM sqlite_sequence WHERE name = 'partner_requests'").run();
  }
  return { deleted, resetCounter: remaining === 0 };
}

function buildPartnerModal() {
  return new ModalBuilder()
    .setCustomId('partner:modal_apply')
    .setTitle('🤝 Đơn Đăng Ký Partner • GZW')
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('server_name')
          .setLabel('Tên Server')
          .setPlaceholder('Nhập tên server của bạn')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(100)
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('representative')
          .setLabel('Đại diện server')
          .setPlaceholder('Tên hoặc @tag người đại diện')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(100)
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('server_link')
          .setLabel('Link Server')
          .setPlaceholder('https://discord.gg/...')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(200)
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('member_count')
          .setLabel('Số lượng thành viên')
          .setPlaceholder('vd: 500')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(30)
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('note')
          .setLabel('Mô tả / Nội dung muốn hợp tác (tuỳ chọn)')
          .setPlaceholder('Giới thiệu ngắn về cộng đồng của bạn...')
          .setStyle(TextInputStyle.Paragraph)
          .setRequired(false)
          .setMaxLength(600)
      )
    );
}

function buildRequestEmbed(req, client, guild) {
  const isApproved = req.status === 'approved';
  const isRejected = req.status === 'rejected';
  const color = isApproved ? 0x22c55e : isRejected ? 0xef4444 : (GZW_COLORS.primary || 0x8b5cf6);
  const statusText = isApproved
    ? `✅ **Đã duyệt** · 🛡️ Đại diện GZW: <@${GZW_REP_USER_ID}>`
    : isRejected
      ? '❌ **Không duyệt**'
      : '⏳ **Đang chờ Staff duyệt**';

  return gzwEmbed(client, {
    color,
    section: `${guild?.name || 'GZW Kosmos'} • Partner System`,
    title: `✦ ĐƠN ĐĂNG KÝ PARTNER #${req.id} ✦`,
    thumbnail: true,
    description: [
      `> ${statusText}`,
      '',
      '✦ ──────── • **Hồ Sơ Đối Tác** • ──────── ✦'
    ].join('\n'),
    fields: [
      { name: '🏛️ Tên Server', value: `**${req.serverName}**`, inline: true },
      { name: '👥 Thành viên', value: `\`${req.memberCount || 'Chưa rõ'}\``, inline: true },
      { name: '👤 Đại diện', value: `<@${req.userId}> (${req.representative})`, inline: true },
      { name: '🔗 Link Server', value: req.serverLink, inline: false },
      ...(req.note ? [{ name: '📝 Mô tả / Hợp tác', value: `> ${req.note}`, inline: false }] : [])
    ],
    footer: `Partner #${req.id} • GZW Kosmos`
  });
}

function buildRequestButtons(reqId, disabled = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`partner:approve:${reqId}`)
      .setLabel('Duyệt Partner')
      .setEmoji('✅')
      .setStyle(ButtonStyle.Success)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId(`partner:reject:${reqId}`)
      .setLabel('Không duyệt')
      .setEmoji('❌')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(disabled)
  );
}

function buildApprovedDmEmbed(req, client) {
  return gzwEmbed(client, {
    color: 0x22c55e,
    section: 'GZW Kosmos • Partner Chính Thức',
    title: '🤝 Chúc Mừng! Partner Của Bạn Đã Được Duyệt',
    thumbnail: true,
    description: [
      `Chào mừng **${req.serverName}** chính thức trở thành đối tác của **GZW Kosmos**! ✨`,
      '',
      '୨ ───── • 🌌 **Thông Tin Hợp Tác** 🌌 • ───── ୧'
    ].join('\n'),
    fields: [
      { name: '🏛️ Tên Server', value: `**${req.serverName}**`, inline: true },
      { name: '👤 Đại diện Server bạn', value: `<@${req.userId}> (${req.representative})`, inline: true },
      { name: '🛡️ Đại diện GZW', value: `<@${GZW_REP_USER_ID}>`, inline: true },
      { name: '🔗 Link Server GZW', value: GZW_INVITE_URL, inline: false }
    ],
    footer: `Partner ID #${req.id} • Hân hạnh đồng hành cùng bạn!`
  });
}

function buildRejectedDmEmbed(req, client) {
  return gzwEmbed(client, {
    color: 0xef4444,
    section: 'GZW Kosmos • Phản Hồi Partner',
    title: '🕯️ Thông Báo Kết Quả Đăng Ký Partner',
    thumbnail: true,
    description: [
      `Cảm ơn bạn đã dành thời gian quan tâm và gửi lời mời hợp tác cùng **GZW Kosmos**.`,
      '',
      `Sau khi xem xét kỹ lưỡng, đội ngũ quản trị rất tiếc phải thông báo đơn hợp tác cho server **${req.serverName}** hiện **chưa phù hợp với tiêu chí Partner trong đợt này**.`,
      '',
      'Chúng mình luôn trân trọng thiện chí kết nối từ bạn — chúc cộng đồng của bạn ngày càng lớn mạnh, sôi nổi và hẹn có dịp đồng hành cùng nhau trong tương lai! 💜'
    ].join('\n'),
    footer: `Partner ID #${req.id} • GZW Kosmos`
  });
}

function buildPromotePayload(client, guild, { serverName, repUserId, repLabel, serverLink, note }) {
  const repMention = repUserId ? `<@${repUserId}>` : (repLabel || 'Đang cập nhật');
  const embed = gzwEmbed(client, {
    color: GZW_COLORS.primary || 0x8b5cf6,
    section: `${guild?.name || 'GZW Kosmos'} • Partner Network`,
    title: `🤝 ${serverName}`,
    thumbnail: true,
    description: [
      note ? `> ${note}\n` : '',
      '୨ ───── • 🌌 **GZW Partner Showcase** 🌌 • ───── ୧'
    ].filter(Boolean).join('\n'),
    fields: [
      { name: '🏛️ Tên Server', value: `**${serverName}**`, inline: true },
      { name: '👤 Đại diện đối tác', value: repMention, inline: true },
      { name: '🛡️ Đại diện GZW', value: `<@${GZW_REP_USER_ID}>`, inline: true },
      { name: '🔗 Link Tham Gia', value: serverLink, inline: false }
    ],
    footer: 'GZW Kosmos • Đối tác cộng đồng chính thức'
  });

  return {
    content: repUserId ? `🤝 **GZW Partner** • Đại diện: <@${repUserId}>` : '🤝 **GZW Partner**',
    embeds: [embed],
    allowedMentions: {
      users: repUserId ? [repUserId] : [],
      parse: []
    }
  };
}

function buildWelcomePartnerPayload(client, guild, req) {
  const embed = gzwEmbed(client, {
    color: 0xec4899,
    section: `${guild?.name || 'GZW Kosmos'} • Chào Mừng Partner Mới`,
    title: `🎉 Chào Mừng Partner Mới: ${req.serverName}!`,
    thumbnail: true,
    description: [
      `✨ Nhiệt liệt chào mừng <@${req.userId}> cùng cộng đồng **${req.serverName}** đã chính thức bắt tay hợp tác cùng **GZW Kosmos**!`,
      '',
      `> Chúc hai cộng đồng ngày càng phát triển rực rỡ, gắn kết bền lâu và có thật nhiều hoạt động bùng nổ cùng nhau! 💜`,
      '',
      `🛡️ **Đại diện GZW:** <@${GZW_REP_USER_ID}>`,
      `📌 **Danh sách & link tham gia:** <#${PARTNER_PROMOTE_CHANNEL_ID}>`
    ].join('\n'),
    footer: `Partner ID #${req.id} • GZW Kosmos`
  });

  return {
    content: `🎊 **Chào mừng Partner mới** <@${req.userId}> — **${req.serverName}**!`,
    embeds: [embed],
    allowedMentions: {
      users: [req.userId],
      parse: []
    }
  };
}

function reviewRequest(id, status, staffId) {
  const now = Date.now();
  const changed = db.prepare("UPDATE partner_requests SET status = ?, staffId = ?, updatedAt = ? WHERE id = ? AND status = 'pending'")
    .run(status, staffId, now, Number(id)).changes;
  if (!changed) return null;
  return getRequest(id);
}

module.exports = {
  PARTNER_PROMOTE_CHANNEL_ID,
  PARTNER_WELCOME_CHANNEL_ID,
  PARTNER_ROLE_ID,
  GZW_REP_USER_ID,
  GZW_INVITE_URL,
  createRequest,
  getRequest,
  setRequestMessageId,
  listApprovedRequests,
  resetPartners,
  buildPartnerModal,
  buildRequestEmbed,
  buildRequestButtons,
  buildApprovedDmEmbed,
  buildRejectedDmEmbed,
  buildPromotePayload,
  buildWelcomePartnerPayload,
  reviewRequest
};
