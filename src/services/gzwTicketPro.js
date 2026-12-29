'use strict';

/**
 * GZW Tickets Pro Suite — Nâng cấp toàn diện hệ thống Ticket
 * Tích hợp vào /staff ticket (không tạo thêm lệnh gốc mới)
 * Bản quyền: HQMT • GZW Team
 */
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionsBitField,
  PermissionFlagsBits,
  MessageFlags
} = require('discord.js');
const db = require('../database/db');
const commerce = require('./commerce');
const tickets = require('./tickets');
const { TICKET_TYPES } = require('../config/tickets');
const { gzwEmbed, GZW_COLORS } = require('./theme');

function getProConfig(guildId) {
  const row = db.prepare('SELECT * FROM ticket_pro_config WHERE guildId = ?').get(guildId);
  if (row) {
    return {
      ...row,
      supportRoleIds: commerce.safeParseJson(row.supportRoleIdsJson, []),
      adminRoleIds: commerce.safeParseJson(row.adminRoleIdsJson, [])
    };
  }
  return { guildId, autoCloseHours: 0, supportRoleIds: [], adminRoleIds: [], updatedAt: 0 };
}

function saveProConfig(guildId, patch) {
  const cur = getProConfig(guildId);
  const next = {
    autoCloseHours: patch.autoCloseHours ?? cur.autoCloseHours,
    supportRoleIds: patch.supportRoleIds ?? cur.supportRoleIds,
    adminRoleIds: patch.adminRoleIds ?? cur.adminRoleIds
  };
  db.prepare(`
    INSERT INTO ticket_pro_config (guildId, autoCloseHours, supportRoleIdsJson, adminRoleIdsJson, updatedAt)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(guildId) DO UPDATE SET
      autoCloseHours = excluded.autoCloseHours,
      supportRoleIdsJson = excluded.supportRoleIdsJson,
      adminRoleIdsJson = excluded.adminRoleIdsJson,
      updatedAt = excluded.updatedAt
  `).run(guildId, next.autoCloseHours, JSON.stringify(next.supportRoleIds), JSON.stringify(next.adminRoleIds), Date.now());
  return getProConfig(guildId);
}

function isBlacklisted(guildId, userId) {
  return db.prepare('SELECT * FROM ticket_blacklist WHERE guildId = ? AND userId = ?').get(guildId, userId) || null;
}

function getOnCallStaffIds(guildId) {
  return db.prepare('SELECT userId FROM ticket_oncall WHERE guildId = ? AND active = 1').all(guildId).map((r) => r.userId);
}

function isTicketStaff(member, guildId) {
  if (!member) return false;
  if (member.permissions?.has(PermissionFlagsBits.Administrator) || member.permissions?.has(PermissionFlagsBits.ManageGuild)) return true;
  const settings = commerce.getCommerceSettings(guildId);
  if (tickets.isStaff(member, settings)) return true;
  const cfg = getProConfig(guildId);
  return [...cfg.supportRoleIds, ...cfg.adminRoleIds].some((rid) => member.roles?.cache?.has(rid));
}

function isTicketAdmin(member, guildId) {
  if (!member) return false;
  if (member.permissions?.has(PermissionFlagsBits.Administrator) || member.permissions?.has(PermissionFlagsBits.ManageGuild)) return true;
  const cfg = getProConfig(guildId);
  return cfg.adminRoleIds.some((rid) => member.roles?.cache?.has(rid));
}

async function handleTicketProSubcommand(interaction, client) {
  const sub = interaction.options.getSubcommand();
  const guild = interaction.guild;
  const gid = guild.id;
  const channel = interaction.channel;
  const actor = interaction.member;
  const uid = interaction.user.id;

  const staffOk = isTicketStaff(actor, gid);
  const adminOk = isTicketAdmin(actor, gid);

  // Publicly usable in ticket: jumptotop, kb browse
  if (sub === 'jumptotop') {
    const msgs = await channel.messages.fetch({ after: '0', limit: 1 }).catch(() => null);
    const first = msgs?.first();
    if (!first) return interaction.reply({ content: '❌ Không tìm thấy tin nhắn đầu tiên của kênh này.', flags: MessageFlags.Ephemeral });
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Nhảy lên đầu Ticket').setEmoji('⬆️').setURL(first.url)
    );
    return interaction.reply({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.primary,
        section: 'GZW Tickets Pro • Jump To Top',
        description: 'Bấm nút bên dưới để cuộn ngay về tin nhắn mở đầu của ticket này!',
        footerText: 'Bản quyền thuộc về HQMT • GZW Team'
      })],
      components: [row],
      flags: MessageFlags.Ephemeral
    });
  }

  // Knowledge Base (browse is open to everyone, add/delete requires staff)
  if (sub === 'kb') {
    const mode = interaction.options.getString('hanh-dong') || 'browse';
    const slug = (interaction.options.getString('ma') || '').trim().toLowerCase().replace(/[^a-z0-9-_]/g, '');
    const title = (interaction.options.getString('tieu-de') || '').trim();
    const content = (interaction.options.getString('noi-dung') || '').trim();

    if (mode === 'browse') {
      if (slug) {
        const art = db.prepare('SELECT * FROM ticket_kb WHERE guildId = ? AND slug = ?').get(gid, slug);
        if (!art) return interaction.reply({ content: `❌ Không tìm thấy bài hướng dẫn \`${slug}\`.`, flags: MessageFlags.Ephemeral });
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.primary,
            section: `GZW Knowledge Base • #${art.slug}`,
            title: `📚 ${art.title}`,
            description: art.content.replace(/\\n/g, '\n'),
            footerText: 'Bản quyền thuộc về HQMT • GZW Team'
          })]
        });
      }
      const list = db.prepare('SELECT slug, title FROM ticket_kb WHERE guildId = ? ORDER BY slug ASC LIMIT 25').all(gid);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: `${guild.name} • Knowledge Base`,
          title: '📚 Kho Kiến Thức & FAQ Hỗ Trợ',
          description: list.length
            ? list.map((a) => `• \`${a.slug}\` — **${a.title}**`).join('\n') + '\n\n*Dùng `/staff ticket kb hanh-dong:Xem bài viết ma:<mã>` để đọc chi tiết!*'
            : '*Chưa có bài Knowledge Base nào. Nhân sự dùng `/staff ticket kb hanh-dong:Thêm/Sửa` để tạo.*',
          footerText: 'Bản quyền thuộc về HQMT • GZW Team'
        })]
      });
    }
    if (!staffOk) return interaction.reply({ content: '⛔ Chỉ Staff Ticket mới được quản lý Knowledge Base.', flags: MessageFlags.Ephemeral });
    if (mode === 'add') {
      if (!slug || !title || !content) return interaction.reply({ content: '❌ Vui lòng nhập đủ `ma`, `tieu-de` và `noi-dung`.', flags: MessageFlags.Ephemeral });
      db.prepare(`
        INSERT INTO ticket_kb (guildId, slug, title, content, createdBy, updatedAt) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(guildId, slug) DO UPDATE SET title = excluded.title, content = excluded.content, updatedAt = excluded.updatedAt
      `).run(gid, slug, title, content, uid, Date.now());
      return interaction.reply({ content: `✅ Đã lưu bài Knowledge Base \`${slug}\` — **${title}**!`, flags: MessageFlags.Ephemeral });
    }
    if (mode === 'delete') {
      if (!slug) return interaction.reply({ content: '❌ Nhập `ma` bài cần xoá.', flags: MessageFlags.Ephemeral });
      const info = db.prepare('DELETE FROM ticket_kb WHERE guildId = ? AND slug = ?').run(gid, slug);
      return interaction.reply({ content: info.changes ? `🗑️ Đã xoá bài \`${slug}\`.` : `❌ Không tìm thấy bài \`${slug}\`.`, flags: MessageFlags.Ephemeral });
    }
  }

  // All remaining commands require Ticket Staff
  if (!staffOk) {
    return interaction.reply({ content: '⛔ Chỉ Staff / Quản trị Ticket mới được dùng tính năng này!', flags: MessageFlags.Ephemeral });
  }

  // ==================== ON-CALL ====================
  if (sub === 'on-call') {
    const existing = db.prepare('SELECT active FROM ticket_oncall WHERE guildId = ? AND userId = ?').get(gid, uid);
    const next = existing?.active ? 0 : 1;
    db.prepare(`
      INSERT INTO ticket_oncall (guildId, userId, active, updatedAt) VALUES (?, ?, ?, ?)
      ON CONFLICT(guildId, userId) DO UPDATE SET active = excluded.active, updatedAt = excluded.updatedAt
    `).run(gid, uid, next, Date.now());
    return interaction.reply({
      embeds: [gzwEmbed(client, {
        color: next ? GZW_COLORS.success : GZW_COLORS.warning,
        section: 'GZW Tickets Pro • On-Call',
        title: next ? '🟢 Đã BẬT Trạng Thái Trực Chiến (On-Call)' : '🔴 Đã TẮT Trạng Thái Trực Chiến',
        description: next
          ? 'Bạn sẽ tự động được thêm quyền & ping vào mọi Ticket mới mở trong server!'
          : 'Bạn sẽ không còn bị tự động ping riêng khi có Ticket mới.',
        footerText: 'Bản quyền thuộc về HQMT • GZW Team'
      })],
      flags: MessageFlags.Ephemeral
    });
  }

  // ==================== BLACKLIST ====================
  if (sub === 'blacklist') {
    if (!adminOk) return interaction.reply({ content: '⛔ Chỉ Quản trị viên Ticket mới được quản lý Blacklist.', flags: MessageFlags.Ephemeral });
    const target = interaction.options.getUser('user', true);
    const reason = interaction.options.getString('ly-do') || 'Vi phạm quy định mở Ticket';
    const cur = isBlacklisted(gid, target.id);
    if (cur) {
      db.prepare('DELETE FROM ticket_blacklist WHERE guildId = ? AND userId = ?').run(gid, target.id);
      return interaction.reply({ content: `✅ Đã gỡ <@${target.id}> khỏi danh sách đen Ticket!`, allowedMentions: { parse: [] }, flags: MessageFlags.Ephemeral });
    }
    db.prepare('INSERT INTO ticket_blacklist (guildId, userId, reason, addedBy, createdAt) VALUES (?, ?, ?, ?, ?)')
      .run(gid, target.id, reason, uid, Date.now());
    return interaction.reply({ content: `🚫 Đã chặn <@${target.id}> mở Ticket. Lý do: **${reason}**`, allowedMentions: { parse: [] }, flags: MessageFlags.Ephemeral });
  }

  // ==================== TAGS (SEND & MANAGE) ====================
  if (sub === 'tag') {
    const name = interaction.options.getString('ten', true).trim().toLowerCase();
    const row = db.prepare('SELECT * FROM ticket_tags WHERE guildId = ? AND name = ?').get(gid, name);
    if (!row) return interaction.reply({ content: `❌ Không tìm thấy mẫu Tag \`${name}\`. Dùng \`/staff ticket managetags hanh-dong:Danh sách\`.`, flags: MessageFlags.Ephemeral });
    return interaction.reply({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.primary,
        section: `GZW Support Snippet • #${row.name}`,
        description: row.content.replace(/\\n/g, '\n'),
        footerText: `Gửi bởi ${interaction.user.username} • HQMT • GZW Team`
      })]
    });
  }

  if (sub === 'managetags') {
    const act = interaction.options.getString('hanh-dong', true);
    const name = (interaction.options.getString('ten') || '').trim().toLowerCase().replace(/[^a-z0-9-_]/g, '');
    const content = (interaction.options.getString('noi-dung') || '').trim();
    if (act === 'list') {
      const rows = db.prepare('SELECT name, content FROM ticket_tags WHERE guildId = ? ORDER BY name ASC LIMIT 30').all(gid);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: 'GZW Tickets Pro • Danh Sách Tags',
          title: `🏷️ Mẫu Trả Lời Nhanh (${rows.length})`,
          description: rows.length
            ? rows.map((r) => `• \`${r.name}\`: ${r.content.slice(0, 70)}${r.content.length > 70 ? '…' : ''}`).join('\n')
            : '*Chưa có Tag nào.*'
        })],
        flags: MessageFlags.Ephemeral
      });
    }
    if (act === 'add') {
      if (!name || !content) return interaction.reply({ content: '❌ Cần nhập đủ `ten` và `noi-dung`.', flags: MessageFlags.Ephemeral });
      db.prepare(`
        INSERT INTO ticket_tags (guildId, name, content, createdBy, updatedAt) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(guildId, name) DO UPDATE SET content = excluded.content, updatedAt = excluded.updatedAt
      `).run(gid, name, content, uid, Date.now());
      return interaction.reply({ content: `✅ Đã lưu mẫu Tag \`${name}\`! Dùng \`/staff ticket tag ten:${name}\` để gửi.`, flags: MessageFlags.Ephemeral });
    }
    if (act === 'delete') {
      if (!name) return interaction.reply({ content: '❌ Nhập `ten` Tag cần xoá.', flags: MessageFlags.Ephemeral });
      const info = db.prepare('DELETE FROM ticket_tags WHERE guildId = ? AND name = ?').run(gid, name);
      return interaction.reply({ content: info.changes ? `🗑️ Đã xoá Tag \`${name}\`.` : `❌ Không thấy Tag \`${name}\`.`, flags: MessageFlags.Ephemeral });
    }
  }

  // ==================== SUPPORT / ADMIN ROLES ====================
  if (sub === 'roles') {
    if (!adminOk) return interaction.reply({ content: '⛔ Chỉ Quản trị viên mới được cấp quyền Support/Admin Ticket.', flags: MessageFlags.Ephemeral });
    const act = interaction.options.getString('hanh-dong', true);
    const role = interaction.options.getRole('role');
    const cfg = getProConfig(gid);
    if (act === 'list') {
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: 'GZW Tickets Pro • Phân Quyền',
          title: '🛡️ Vai Trò Hỗ Trợ & Quản Trị Ticket',
          fields: [
            { name: '🎧 Support Roles', value: cfg.supportRoleIds.length ? cfg.supportRoleIds.map((id) => `<@&${id}>`).join(', ') : '*Mặc định*', inline: false },
            { name: '👑 Admin Roles', value: cfg.adminRoleIds.length ? cfg.adminRoleIds.map((id) => `<@&${id}>`).join(', ') : '*Administrator*', inline: false }
          ]
        })],
        allowedMentions: { parse: [] },
        flags: MessageFlags.Ephemeral
      });
    }
    if (!role) return interaction.reply({ content: '❌ Vui lòng chọn `role`.', flags: MessageFlags.Ephemeral });
    if (act === 'addsupport') {
      const next = [...new Set([...cfg.supportRoleIds, role.id])];
      saveProConfig(gid, { supportRoleIds: next });
      return interaction.reply({ content: `✅ Đã thêm <@&${role.id}> làm **Support Ticket**!`, allowedMentions: { parse: [] }, flags: MessageFlags.Ephemeral });
    }
    if (act === 'addadmin') {
      const next = [...new Set([...cfg.adminRoleIds, role.id])];
      saveProConfig(gid, { adminRoleIds: next });
      return interaction.reply({ content: `✅ Đã thêm <@&${role.id}> làm **Admin Ticket**!`, allowedMentions: { parse: [] }, flags: MessageFlags.Ephemeral });
    }
    if (act === 'remove') {
      saveProConfig(gid, {
        supportRoleIds: cfg.supportRoleIds.filter((x) => x !== role.id),
        adminRoleIds: cfg.adminRoleIds.filter((x) => x !== role.id)
      });
      return interaction.reply({ content: `🗑️ Đã gỡ <@&${role.id}> khỏi danh sách quyền Ticket.`, allowedMentions: { parse: [] }, flags: MessageFlags.Ephemeral });
    }
  }

  // ==================== STATS (SERVER / USER) ====================
  if (sub === 'stats') {
    const target = interaction.options.getUser('user');
    if (target) {
      const opened = db.prepare('SELECT COUNT(*) AS c FROM store_tickets WHERE guildId = ? AND userId = ?').get(gid, target.id)?.c || 0;
      const claimed = db.prepare('SELECT COUNT(*) AS c FROM store_tickets WHERE guildId = ? AND claimedBy = ?').get(gid, target.id)?.c || 0;
      const closed = db.prepare('SELECT COUNT(*) AS c FROM store_tickets WHERE guildId = ? AND closedBy = ?').get(gid, target.id)?.c || 0;
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: 'GZW Tickets Pro • Thống Kê Cá Nhân',
          title: `📊 Thống Kê Ticket — ${target.username}`,
          thumbnail: target.displayAvatarURL({ size: 256 }),
          fields: [
            { name: '🎫 Ticket đã mở', value: `\`${opened}\``, inline: true },
            { name: '🙋 Ticket đã nhận xử lý', value: `\`${claimed}\``, inline: true },
            { name: '🔒 Ticket đã đóng', value: `\`${closed}\``, inline: true }
          ],
          footerText: 'Bản quyền thuộc về HQMT • GZW Team'
        })]
      });
    }
    const total = db.prepare('SELECT COUNT(*) AS c FROM store_tickets WHERE guildId = ?').get(gid)?.c || 0;
    const open = db.prepare("SELECT COUNT(*) AS c FROM store_tickets WHERE guildId = ? AND status = 'OPEN'").get(gid)?.c || 0;
    const closed = total - open;
    const topStaff = db.prepare(`
      SELECT claimedBy, COUNT(*) AS c FROM store_tickets
      WHERE guildId = ? AND claimedBy IS NOT NULL AND claimedBy != ''
      GROUP BY claimedBy ORDER BY c DESC LIMIT 5
    `).all(gid);
    const onCall = getOnCallStaffIds(gid);
    return interaction.reply({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.primary,
        section: `${guild.name} • GZW Tickets Pro`,
        title: '📊 Thống Kê Hệ Thống Ticket Server',
        fields: [
          { name: '🎫 Tổng Ticket', value: `\`${total}\``, inline: true },
          { name: '🟢 Đang mở', value: `\`${open}\``, inline: true },
          { name: '🔒 Đã đóng', value: `\`${closed}\``, inline: true },
          { name: '🏆 Top Staff Xử Lý', value: topStaff.length ? topStaff.map((r, i) => `**#${i + 1}** <@${r.claimedBy}> — \`${r.c}\` ticket`).join('\n') : '*Chưa có*', inline: false },
          { name: '🔔 Staff Đang Trực (On-Call)', value: onCall.length ? onCall.map((id) => `<@${id}>`).join(', ') : '*Chưa có ai bật On-Call*', inline: false }
        ],
        footerText: 'Bản quyền thuộc về HQMT • GZW Team'
      })],
      allowedMentions: { parse: [] }
    });
  }

  // ==================== AUTOCLOSE ====================
  if (sub === 'autoclose') {
    const act = interaction.options.getString('che-do', true);
    if (act === 'configure') {
      if (!adminOk) return interaction.reply({ content: '⛔ Chỉ Admin mới được cấu hình Auto-Close.', flags: MessageFlags.Ephemeral });
      const hours = interaction.options.getInteger('so-gio') ?? 0;
      saveProConfig(gid, { autoCloseHours: hours });
      return interaction.reply({
        content: hours > 0
          ? `⏰ Đã bật **Tự động đóng Ticket** nếu không có tin nhắn mới sau **${hours} giờ**!`
          : '🔕 Đã **TẮT** chế độ tự động đóng Ticket.',
        flags: MessageFlags.Ephemeral
      });
    }
    // exclude current ticket
    const exists = db.prepare('SELECT 1 FROM ticket_autoclose_exclude WHERE channelId = ?').get(channel.id);
    if (exists) {
      db.prepare('DELETE FROM ticket_autoclose_exclude WHERE channelId = ?').run(channel.id);
      return interaction.reply({ content: '✅ Đã gỡ kênh này khỏi danh sách ngoại lệ Auto-Close.', flags: MessageFlags.Ephemeral });
    }
    db.prepare('INSERT INTO ticket_autoclose_exclude (channelId, guildId, excludedBy, createdAt) VALUES (?, ?, ?, ?)')
      .run(channel.id, gid, uid, Date.now());
    return interaction.reply({ content: '🛡️ Đã đưa kênh Ticket này vào **Ngoại lệ Auto-Close** (sẽ không tự động đóng)!', flags: MessageFlags.Ephemeral });
  }

  // Operations inside a live Ticket channel
  const ticket = commerce.getTicketByChannel(channel.id);
  if (!ticket) {
    return interaction.reply({ content: '❌ Lệnh này chỉ dùng bên trong một kênh Ticket đang hoạt động!', flags: MessageFlags.Ephemeral });
  }

  // ==================== ADD / REMOVE USER ====================
  if (sub === 'add' || sub === 'remove') {
    const target = interaction.options.getUser('user', true);
    if (sub === 'add') {
      await channel.permissionOverwrites.edit(target.id, {
        ViewChannel: true,
        SendMessages: true,
        ReadMessageHistory: true,
        AttachFiles: true,
        EmbedLinks: true
      }).catch(() => {});
      return interaction.reply({ content: `➕ Đã thêm <@${target.id}> vào kênh Ticket này!`, allowedMentions: { users: [target.id] } });
    }
    await channel.permissionOverwrites.delete(target.id).catch(() => {});
    return interaction.reply({ content: `➖ Đã gỡ quyền truy cập của <@${target.id}> khỏi Ticket này.`, allowedMentions: { parse: [] } });
  }

  // ==================== RENAME ====================
  if (sub === 'rename') {
    const newName = interaction.options.getString('ten', true).trim().toLowerCase().replace(/[^a-z0-9-_]/g, '-').slice(0, 85);
    if (!newName) return interaction.reply({ content: '❌ Tên kênh không hợp lệ.', flags: MessageFlags.Ephemeral });
    await channel.setName(newName, `Đổi tên bởi ${interaction.user.tag}`).catch(() => {});
    return interaction.reply({ content: `✏️ Đã đổi tên kênh Ticket thành **#${newName}**!` });
  }

  // ==================== TRANSFER ====================
  if (sub === 'transfer') {
    const target = interaction.options.getUser('staff', true);
    const updated = commerce.updateTicket(channel.id, { claimedBy: target.id });
    await channel.permissionOverwrites.edit(target.id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true }).catch(() => {});
    await tickets.refreshTicketCard(channel, updated);
    return interaction.reply({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.info,
        section: 'GZW Tickets Pro • Chuyển Giao',
        description: `🔄 Ticket đã được chuyển giao quyền phụ trách sang <@${target.id}> bởi <@${uid}>!`,
        footerText: 'Bản quyền thuộc về HQMT • GZW Team'
      })],
      allowedMentions: { users: [target.id] }
    });
  }

  // ==================== NOTES (PRIVATE STAFF THREAD) ====================
  if (sub === 'notes') {
    try {
      const thread = await channel.threads.create({
        name: `notes-${channel.name}`.slice(0, 95),
        type: ChannelType.PrivateThread,
        autoArchiveDuration: 1440,
        reason: `Staff notes tạo bởi ${interaction.user.tag}`
      });
      await thread.members.add(uid).catch(() => {});
      if (ticket.claimedBy && ticket.claimedBy !== uid) await thread.members.add(ticket.claimedBy).catch(() => {});
      await thread.send(`🔒 **Khu vực thảo luận nội bộ Staff** cho <#${channel.id}>. Người mở ticket sẽ không thấy luồng này!`);
      return interaction.reply({ content: `📝 Đã tạo luồng ghi chú nội bộ cho Staff: <#${thread.id}>`, flags: MessageFlags.Ephemeral });
    } catch (err) {
      return interaction.reply({ content: `❌ Không tạo được Private Thread (kiểm tra quyền CreatePrivateThreads / Boost level): ${err.message}`, flags: MessageFlags.Ephemeral });
    }
  }

  // ==================== SWITCHPANEL ====================
  if (sub === 'switchpanel') {
    const panelKey = interaction.options.getString('loai', true);
    const typeCfg = TICKET_TYPES[panelKey];
    if (!typeCfg) return interaction.reply({ content: '❌ Loại panel không hợp lệ.', flags: MessageFlags.Ephemeral });
    if (typeCfg.categoryId) {
      await channel.setParent(typeCfg.categoryId, { lockPermissions: false }).catch(() => {});
    }
    const updated = commerce.updateTicket(channel.id, { type: panelKey });
    await tickets.refreshTicketCard(channel, updated);
    return interaction.reply({
      embeds: [gzwEmbed(client, {
        color: typeCfg.color,
        section: 'GZW Tickets Pro • Chuyển Danh Mục',
        description: `🔀 Đã chuyển Ticket này sang mục **${typeCfg.emoji} ${typeCfg.title}**!`,
        footerText: 'Bản quyền thuộc về HQMT • GZW Team'
      })]
    });
  }

  // ==================== CLOSEREQUEST ====================
  if (sub === 'closerequest') {
    const reason = interaction.options.getString('ly-do') || 'Vấn đề đã được hỗ trợ xong';
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`gtp_cr:accept:${ticket.userId}`).setLabel('Xác nhận đóng Ticket').setEmoji('✅').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId(`gtp_cr:deny:${ticket.userId}`).setLabel('Chưa, giữ mở').setEmoji('💬').setStyle(ButtonStyle.Secondary)
    );
    await interaction.reply({
      content: `<@${ticket.userId}>`,
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.warning,
        section: 'GZW Tickets Pro • Yêu Cầu Đóng Ticket',
        title: '🔒 Xác Nhận Đóng Ticket?',
        description: `<@${uid}> đề nghị đóng Ticket này với lý do: **${reason}**.\nNếu vấn đề của bạn đã giải quyết xong, vui lòng bấm **✅ Xác nhận đóng Ticket** bên dưới!`,
        footerText: 'Bản quyền thuộc về HQMT • GZW Team'
      })],
      components: [row],
      allowedMentions: { users: [ticket.userId] }
    });
    const msg = await interaction.fetchReply();
    const col = msg.createMessageComponentCollector({ time: 300_000, max: 1 });
    col.on('collect', async (btn) => {
      if (btn.user.id !== ticket.userId && !isTicketStaff(btn.member, gid)) {
        return btn.reply({ content: '❌ Chỉ người mở Ticket hoặc Staff mới bấm được!', flags: MessageFlags.Ephemeral });
      }
      if (btn.customId.startsWith('gtp_cr:accept:')) {
        await btn.update({ components: [] }).catch(() => {});
        await tickets.closeTicket(client, channel, { closedBy: btn.user.id, reason: `Xác nhận đóng: ${reason}` });
      } else {
        await btn.update({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW Tickets Pro',
            description: `💬 <@${btn.user.id}> yêu cầu giữ Ticket mở để tiếp tục trao đổi.`
          })],
          components: []
        });
      }
    });
    return;
  }

  // ==================== CLOSE ====================
  if (sub === 'close') {
    const reason = interaction.options.getString('ly-do') || 'Đóng bởi nhân sự';
    await interaction.reply({ content: '🔒 Đang đóng Ticket và xuất Transcript...', flags: MessageFlags.Ephemeral });
    const res = await tickets.closeTicket(client, channel, { closedBy: uid, reason });
    if (!res.ok) return interaction.editReply('❌ Ticket này đã đóng rồi!');
    return interaction.editReply('✅ Đã đóng Ticket thành công!');
  }

  // ==================== REOPEN ====================
  if (sub === 'reopen') {
    if (ticket.status === 'OPEN') return interaction.reply({ content: 'ℹ️ Ticket này vẫn đang mở!', flags: MessageFlags.Ephemeral });
    const updated = commerce.updateTicket(channel.id, { status: 'OPEN', closedAt: null, closedBy: null });
    await channel.permissionOverwrites.edit(ticket.userId, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true }).catch(() => {});
    await tickets.refreshTicketCard(channel, updated);
    return interaction.reply({
      content: `<@${ticket.userId}>`,
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.success,
        section: 'GZW Tickets Pro • Mở Lại Ticket',
        description: `🔓 Ticket đã được mở lại bởi <@${uid}>! Mời bạn tiếp tục trao đổi.`,
        footerText: 'Bản quyền thuộc về HQMT • GZW Team'
      })],
      allowedMentions: { users: [ticket.userId] }
    });
  }
}

module.exports = {
  getProConfig,
  isBlacklisted,
  getOnCallStaffIds,
  handleTicketProSubcommand
};
