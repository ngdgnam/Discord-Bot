'use strict';

const fs = require('fs');
const path = require('path');
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionFlagsBits
} = require('discord.js');
const db = require('../database/db');
const { GZW_COLORS, gzwEmbed } = require('./theme');

const STYLE_MAP = {
  Primary: ButtonStyle.Primary,
  Secondary: ButtonStyle.Secondary,
  Success: ButtonStyle.Success,
  Danger: ButtonStyle.Danger
};

const MAX_ROLES_PER_PANEL = 20;

const SEVEN_SINS_PRESET = [
  {
    key: 'wrath',
    roleName: 'Wrath | Phẫn Nộ',
    shortLabel: 'Wrath | Phẫn Nộ',
    emojiName: 'WrathPhnn',
    fallbackEmoji: '🔥',
    color: 0xef4444,
    style: 'Danger',
    desc: 'Ngọn lửa thịnh nộ không thể dập tắt'
  },
  {
    key: 'lust',
    roleName: 'Lust | Dục Vọng',
    shortLabel: 'Lust | Dục Vọng',
    emojiName: 'gzw_LustDcvng',
    fallbackEmoji: '🌹',
    color: 0xec4899,
    style: 'Primary',
    desc: 'Sức hút mãnh liệt và đam mê bất tận'
  },
  {
    key: 'pride',
    roleName: 'Pride | Kiêu Ngạo',
    shortLabel: 'Pride | Kiêu Ngạo',
    emojiName: 'gzw_PrideKiungo',
    fallbackEmoji: '👑',
    color: 0xfacc15,
    style: 'Primary',
    desc: 'Đỉnh cao ngạo nghễ của kẻ thống trị'
  },
  {
    key: 'greed',
    roleName: 'Greed | Tham Lam',
    shortLabel: 'Greed | Tham Lam',
    emojiName: 'gzw_GreedThamlam',
    fallbackEmoji: '💎',
    color: 0x38bdf8,
    style: 'Primary',
    desc: 'Khát khao chinh phục mọi kho báu'
  },
  {
    key: 'gluttony',
    roleName: 'Gluttony | Phàm Ăn',
    shortLabel: 'Gluttony | Phàm Ăn',
    emojiName: 'gzw_GluttonyPhmn',
    fallbackEmoji: '🍖',
    color: 0xf97316,
    style: 'Secondary',
    desc: 'Tận hưởng trọn vẹn mọi lạc thú thế gian'
  },
  {
    key: 'envy',
    roleName: 'Envy | Đố Kỵ',
    shortLabel: 'Envy | Đố Kỵ',
    emojiName: 'gzw_Envyk',
    fallbackEmoji: '🐍',
    color: 0x10b981,
    style: 'Success',
    desc: 'Ánh nhìn sắc bén ẩn sau màn sương'
  },
  {
    key: 'sloth',
    roleName: 'Sloth | Lười Biếng',
    shortLabel: 'Sloth | Lười Biếng',
    emojiName: 'gzw_SlothLibing',
    fallbackEmoji: '🌙',
    color: 0x06b6d4,
    style: 'Secondary',
    desc: 'Tự tại an nhiên mặc kệ thế sự'
  }
];

function getMirrorPath() {
  const dbDir = db.filePath ? path.dirname(db.filePath) : path.join(process.cwd(), 'data');
  return path.join(dbDir, 'pickrole-backup.json');
}

function triggerEarlyBackup() {
  try {
    const backup = require('../monitor/backup');
    if (typeof backup.scheduleEarlyBackup === 'function') backup.scheduleEarlyBackup();
  } catch { /* bỏ qua */ }
}

function syncJsonMirror() {
  try {
    const file = getMirrorPath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const payload = {
      version: 1,
      savedAt: Date.now(),
      panels: db.prepare('SELECT * FROM pickrole_panels ORDER BY id ASC').all(),
      items: db.prepare('SELECT * FROM pickrole_items ORDER BY panelId ASC, sortOrder ASC, id ASC').all()
    };
    const tmp = `${file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf8');
    fs.renameSync(tmp, file);
  } catch (err) {
    console.error('⚠️ [pickRole] Không ghi được JSON mirror:', err?.message || err);
  }
}

function normalizePanelKey(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

function parseHexColor(hex, fallback = GZW_COLORS.primary) {
  const raw = String(hex || '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(raw)) return parseInt(raw, 16);
  return fallback;
}

function isSafeHttpUrl(url) {
  if (!url) return false;
  try {
    const u = new URL(String(url).trim());
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Chuẩn hoá emoji từ input của user:
 * - Hỗ trợ `<:name:id>` hoặc `<a:name:id>`
 * - Hỗ trợ `:name:` hoặc tên custom emoji trong server -> tự dò guild.emojis.cache
 * - Hỗ trợ Unicode emoji (vd: 🔥, 👑)
 */
function resolveEmojiInput(guild, rawEmoji) {
  const raw = String(rawEmoji || '').trim();
  if (!raw) return { display: '', buttonEmoji: null };

  // Custom emoji đầy đủ <:name:id> hoặc <a:name:id>
  const fullMatch = raw.match(/^<(a?):([a-zA-Z0-9_]+):(\d{15,25})>$/);
  if (fullMatch) {
    return {
      display: raw,
      buttonEmoji: { id: fullMatch[3], name: fullMatch[2], animated: fullMatch[1] === 'a' }
    };
  }

  // Dạng :name: hoặc tên emoji ASCII không dấu cách -> dò trong guild
  const colonMatch = raw.match(/^:?([a-zA-Z0-9_]{2,32}):?$/);
  if (colonMatch && guild?.emojis?.cache) {
    const target = colonMatch[1].toLowerCase();
    const found = guild.emojis.cache.find((e) => String(e.name || '').toLowerCase() === target);
    if (found) {
      return {
        display: found.toString(),
        buttonEmoji: { id: found.id, name: found.name, animated: Boolean(found.animated) }
      };
    }
    // Nếu không tìm thấy trong server thì không gán ASCII text làm button emoji (Discord sẽ báo lỗi)
    return { display: '', buttonEmoji: null };
  }

  // Unicode emoji
  return { display: raw, buttonEmoji: raw };
}

function validateSelectableRole(guild, member, role) {
  if (!role || !guild) return '❌ Không tìm thấy vai trò hợp lệ.';
  const me = guild.members.me;
  if (!me) return '❌ Bot chưa sẵn sàng kiểm tra quyền trong server.';
  if (role.managed || role.id === guild.id) {
    return `❌ Không thể dùng role **${role.name}** (role hệ thống / @everyone).`;
  }
  if (role.position >= me.roles.highest.position) {
    return `❌ Role **${role.name}** cao hơn hoặc bằng role cao nhất của bot. Hãy kéo role của bot lên trên.`;
  }
  if (
    role.permissions.has(PermissionFlagsBits.Administrator)
    || role.permissions.has(PermissionFlagsBits.ManageGuild)
    || role.permissions.has(PermissionFlagsBits.ManageRoles)
  ) {
    return `❌ Không thể thêm role quản trị **${role.name}** vào bảng tự chọn để đảm bảo an toàn.`;
  }
  if (member && guild.ownerId !== member.id) {
    const superAdmin = require('./superAdmin');
    if (!superAdmin.isSuper(member.id) && role.position >= member.roles.highest.position) {
      return `❌ Role **${role.name}** cao hơn hoặc bằng role cao nhất của bạn.`;
    }
  }
  return null;
}

function getPanelByKey(guildId, panelKey) {
  const key = normalizePanelKey(panelKey);
  if (!key) return null;
  return db.prepare('SELECT * FROM pickrole_panels WHERE guildId = ? AND panelKey = ?').get(guildId, key) || null;
}

function getPanelById(panelId) {
  return db.prepare('SELECT * FROM pickrole_panels WHERE id = ?').get(Number(panelId)) || null;
}

function listPanels(guildId) {
  const panels = db.prepare('SELECT * FROM pickrole_panels WHERE guildId = ? ORDER BY updatedAt DESC, id DESC').all(guildId);
  const countStmt = db.prepare('SELECT COUNT(*) AS cnt FROM pickrole_items WHERE panelId = ?');
  return panels.map((p) => ({ ...p, itemCount: countStmt.get(p.id)?.cnt || 0 }));
}

function getPanelItems(panelId) {
  return db.prepare('SELECT * FROM pickrole_items WHERE panelId = ? ORDER BY sortOrder ASC, id ASC').all(Number(panelId));
}

function upsertPanel(guildId, data) {
  const panelKey = normalizePanelKey(data.panelKey);
  if (!panelKey) throw new Error('Mã bảng không hợp lệ.');
  const now = Date.now();
  const existing = getPanelByKey(guildId, panelKey);
  if (existing) {
    db.prepare(`
      UPDATE pickrole_panels
      SET title = ?, description = ?, mode = ?, color = ?, footer = ?,
          imageUrl = ?, thumbnailUrl = ?, showRemoveBtn = ?, removeLabel = ?, updatedAt = ?
      WHERE id = ?
    `).run(
      data.title ?? existing.title,
      data.description ?? existing.description,
      data.mode ?? existing.mode,
      data.color ?? existing.color,
      data.footer ?? existing.footer,
      data.imageUrl !== undefined ? data.imageUrl : existing.imageUrl,
      data.thumbnailUrl !== undefined ? data.thumbnailUrl : existing.thumbnailUrl,
      data.showRemoveBtn !== undefined ? (data.showRemoveBtn ? 1 : 0) : existing.showRemoveBtn,
      data.removeLabel ?? existing.removeLabel,
      now,
      existing.id
    );
    syncJsonMirror();
    triggerEarlyBackup();
    return getPanelById(existing.id);
  }

  const info = db.prepare(`
    INSERT INTO pickrole_panels
      (guildId, panelKey, title, description, mode, color, footer, imageUrl, thumbnailUrl, showRemoveBtn, removeLabel, createdBy, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    guildId,
    panelKey,
    String(data.title || 'Bảng Nhận Vai Trò').slice(0, 120),
    String(data.description || '').slice(0, 1800),
    data.mode === 'single' ? 'single' : 'multi',
    String(data.color || '#8b5cf6').slice(0, 12),
    String(data.footer || '').slice(0, 160),
    data.imageUrl || null,
    data.thumbnailUrl || null,
    data.showRemoveBtn === false ? 0 : 1,
    String(data.removeLabel || 'Gỡ Role đã chọn').slice(0, 70),
    String(data.createdBy || '0'),
    now,
    now
  );
  syncJsonMirror();
  triggerEarlyBackup();
  return getPanelById(info.lastInsertRowid);
}

function upsertPanelItem(guildId, panelId, { roleId, label, emoji = '', style = 'Primary', description = '' }) {
  const existing = db.prepare('SELECT * FROM pickrole_items WHERE panelId = ? AND roleId = ?').get(panelId, roleId);
  const safeStyle = STYLE_MAP[style] ? style : 'Primary';
  const safeLabel = String(label || 'Role').trim().slice(0, 72);
  const safeEmoji = String(emoji || '').trim().slice(0, 80);
  const safeDesc = String(description || '').trim().slice(0, 120);

  if (existing) {
    db.prepare(`
      UPDATE pickrole_items
      SET label = ?, emoji = ?, style = ?, description = ?
      WHERE id = ?
    `).run(safeLabel, safeEmoji, safeStyle, safeDesc, existing.id);
  } else {
    const cnt = db.prepare('SELECT COUNT(*) AS cnt FROM pickrole_items WHERE panelId = ?').get(panelId)?.cnt || 0;
    if (cnt >= MAX_ROLES_PER_PANEL) {
      throw new Error(`Mỗi bảng Pick Role hỗ trợ tối đa ${MAX_ROLES_PER_PANEL} vai trò.`);
    }
    const maxSort = db.prepare('SELECT COALESCE(MAX(sortOrder), -1) AS m FROM pickrole_items WHERE panelId = ?').get(panelId)?.m ?? -1;
    db.prepare(`
      INSERT INTO pickrole_items (guildId, panelId, roleId, label, emoji, style, description, sortOrder)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(guildId, panelId, roleId, safeLabel, safeEmoji, safeStyle, safeDesc, maxSort + 1);
  }
  db.prepare('UPDATE pickrole_panels SET updatedAt = ? WHERE id = ?').run(Date.now(), panelId);
  syncJsonMirror();
  triggerEarlyBackup();
  return getPanelItems(panelId);
}

function removePanelItem(panelId, roleId) {
  const res = db.prepare('DELETE FROM pickrole_items WHERE panelId = ? AND roleId = ?').run(panelId, roleId);
  if (res.changes > 0) {
    db.prepare('UPDATE pickrole_panels SET updatedAt = ? WHERE id = ?').run(Date.now(), panelId);
    syncJsonMirror();
    triggerEarlyBackup();
  }
  return res.changes > 0;
}

function deletePanel(guildId, panelKey) {
  const panel = getPanelByKey(guildId, panelKey);
  if (!panel) return null;
  db.prepare('DELETE FROM pickrole_items WHERE panelId = ?').run(panel.id);
  db.prepare('DELETE FROM pickrole_panels WHERE id = ?').run(panel.id);
  syncJsonMirror();
  triggerEarlyBackup();
  return panel;
}

function setPanelMessage(panelId, channelId, messageId) {
  db.prepare('UPDATE pickrole_panels SET channelId = ?, messageId = ?, updatedAt = ? WHERE id = ?')
    .run(channelId, messageId, Date.now(), panelId);
  syncJsonMirror();
}

/**
 * Xây dựng Embed + Hàng Nút Bấm theo giao diện hiện đại (lấy cảm hứng mẫu Pick Role chuẩn GZW).
 */
function buildPickRolePayload(client, guild, panel, items) {
  const sep = '┄・✦────────── ⇌ •• ⇌ ──────────・✦・┄';
  const modeLabel = panel.mode === 'single'
    ? 'Chọn **1 vai trò duy nhất** (bấm vai trò mới sẽ tự đổi)'
    : 'Chọn **nhiều vai trò** tuỳ thích (bấm lại để gỡ)';

  const roleLines = items.length
    ? items.map((item) => {
      const resolved = resolveEmojiInput(guild, item.emoji);
      const prefix = resolved.display ? `${resolved.display} ` : '✦ ';
      const extra = item.description ? ` — *${item.description}*` : '';
      return `${prefix}<@&${item.roleId}>${extra}`;
    })
    : ['*Chưa có vai trò nào trong bảng. Dùng `/reactionrole add-role` để thêm!*'];

  const introText = panel.description
    ? panel.description.replace(/\\n/g, '\n')
    : 'Chọn vai trò bên dưới để cá nhân hoá hồ sơ và khẳng định dấu ấn của bạn tại server!';

  const stepsBlock = panel.mode === 'single'
    ? [
      '✨ **Cách nhận Role rất đơn giản:**',
      '**1.** Bấm vào nút vai trò bạn muốn bên dưới để nhận ngay lập tức.',
      '**2.** Nếu muốn đổi vai trò khác, chỉ cần bấm nút mới — bot sẽ tự thay thế.',
      panel.showRemoveBtn
        ? `**3.** Bấm nút đỏ **${panel.removeLabel || 'Gỡ Role đã chọn'}** nếu muốn tháo toàn bộ vai trò ở bảng này.`
        : '**3.** Bấm lại đúng nút đang chọn để gỡ vai trò bất kỳ lúc nào.'
    ].join('\n')
    : [
      '✨ **Cách nhận Role rất đơn giản:**',
      '**1.** Bấm vào từng nút vai trò bên dưới để **nhận** hoặc **bỏ** ngay lập tức.',
      '**2.** Bạn có thể chọn cùng lúc nhiều vai trò trong bảng này.',
      panel.showRemoveBtn
        ? `**3.** Bấm nút đỏ **${panel.removeLabel || 'Gỡ Role đã chọn'}** để gỡ nhanh tất cả vai trò thuộc bảng.`
        : ''
    ].filter(Boolean).join('\n');

  const desc = [
    introText,
    sep,
    '📌 **Danh sách vai trò:**',
    ...roleLines,
    '',
    stepsBlock,
    '',
    `⚙️ *Chế độ:* ${modeLabel}`
  ].join('\n');

  const guildIcon = guild?.iconURL?.({ size: 256 }) || true;
  const embed = gzwEmbed(client, {
    color: parseHexColor(panel.color, GZW_COLORS.primary),
    section: `${guild?.name || 'GZW Community'} • Nhận Vai Trò`,
    title: panel.title,
    description: desc.slice(0, 4090),
    thumbnail: isSafeHttpUrl(panel.thumbnailUrl) ? panel.thumbnailUrl : guildIcon,
    image: isSafeHttpUrl(panel.imageUrl) ? panel.imageUrl : null,
    footer: panel.footer || `${guild?.name || 'GZW Community'} • Bấm nút bên dưới để nhận vai trò • HQMT • GZW Team`,
    timestamp: false
  });

  const rows = [];
  const maxRoleRows = panel.showRemoveBtn ? 4 : 5;
  const visibleItems = items.slice(0, maxRoleRows * 5);

  for (let i = 0; i < visibleItems.length; i += 5) {
    const chunk = visibleItems.slice(i, i + 5);
    const row = new ActionRowBuilder();
    for (const item of chunk) {
      const btn = new ButtonBuilder()
        .setCustomId(`pr_t_${panel.id}_${item.roleId}`)
        .setLabel(String(item.label || 'Role').slice(0, 80))
        .setStyle(STYLE_MAP[item.style] || ButtonStyle.Primary);
      const resolved = resolveEmojiInput(guild, item.emoji);
      if (resolved.buttonEmoji) {
        try { btn.setEmoji(resolved.buttonEmoji); } catch { /* bỏ qua emoji lỗi */ }
      }
      row.addComponents(btn);
    }
    rows.push(row);
  }

  if (panel.showRemoveBtn && items.length > 0 && rows.length < 5) {
    rows.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`pr_c_${panel.id}`)
          .setLabel(String(panel.removeLabel || 'Gỡ Role đã chọn').slice(0, 80))
          .setEmoji('❌')
          .setStyle(ButtonStyle.Danger)
      )
    );
  }

  return { embeds: [embed], components: rows, allowedMentions: { parse: [] } };
}

/**
 * Tìm role khớp linh hoạt trong server cho preset Thất Đại Tội.
 */
function findMatchingRole(guild, targetName, key) {
  const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const exact = norm(targetName);
  const byExact = guild.roles.cache.find((r) => norm(r.name) === exact);
  if (byExact) return byExact;
  const keyLower = String(key || '').toLowerCase();
  return guild.roles.cache.find((r) => {
    const n = norm(r.name);
    return n.startsWith(`${keyLower} |`) || n.startsWith(`${keyLower}|`) || n === keyLower;
  }) || null;
}

/**
 * Xử lý khi user bấm nút Pick Role (`pr_t_<panelId>_<roleId>` hoặc `pr_c_<panelId>`).
 */
async function handlePickRoleButton(interaction, client) {
  const id = String(interaction.customId || '');
  if (!id.startsWith('pr_t_') && !id.startsWith('pr_c_')) return false;

  const guild = interaction.guild;
  const member = interaction.member;
  if (!guild || !member) return true;

  // Nút gỡ tất cả role trong bảng
  if (id.startsWith('pr_c_')) {
    const panelId = Number(id.slice(5));
    const panel = getPanelById(panelId);
    if (!panel || panel.guildId !== guild.id) {
      await interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.warning,
          section: 'Nhận Vai Trò',
          title: '⚠️ Bảng Vai Trò Không Còn Tồn Tại',
          description: 'Bảng nhận vai trò này đã bị quản trị viên xoá hoặc thay thế.'
        })],
        flags: 64
      });
      return true;
    }

    const items = getPanelItems(panel.id);
    const heldRoles = items
      .map((it) => guild.roles.cache.get(it.roleId))
      .filter((r) => r && member.roles.cache.has(r.id));

    if (!heldRoles.length) {
      await interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.info,
          section: 'Nhận Vai Trò',
          title: 'ℹ️ Bạn Chưa Giữ Vai Trò Nào',
          description: `Bạn hiện không có vai trò nào thuộc bảng **${panel.title}**.`
        })],
        flags: 64
      });
      return true;
    }

    const removed = [];
    for (const r of heldRoles) {
      const ok = await member.roles.remove(r, `GZW PickRole clear #${panel.panelKey}`).then(() => true).catch(() => false);
      if (ok) removed.push(`<@&${r.id}>`);
    }

    await interaction.reply({
      embeds: [gzwEmbed(client, {
        color: removed.length ? GZW_COLORS.success : GZW_COLORS.danger,
        section: 'Nhận Vai Trò',
        title: removed.length ? '🧹 Đã Gỡ Vai Trò Thành Công' : '❌ Không Thể Gỡ Vai Trò',
        description: removed.length
          ? `Đã tháo ${removed.length} vai trò khỏi hồ sơ của bạn:\n${removed.join(' • ')}`
          : 'Bot không đủ quyền để gỡ vai trò này. Vui lòng báo Quản trị viên.'
      })],
      allowedMentions: { parse: [] },
      flags: 64
    });
    return true;
  }

  // Nút nhận / đổi / gỡ 1 role
  const match = id.match(/^pr_t_(\d+)_(\d+)$/);
  if (!match) return true;
  const panelId = Number(match[1]);
  const roleId = match[2];

  const panel = getPanelById(panelId);
  const items = panel ? getPanelItems(panel.id) : [];
  const item = items.find((it) => it.roleId === roleId);
  const role = guild.roles.cache.get(roleId);

  if (!panel || panel.guildId !== guild.id || !item || !role) {
    await interaction.reply({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.warning,
        section: 'Nhận Vai Trò',
        title: '⚠️ Vai Trò Không Còn Khả Dụng',
        description: 'Vai trò này đã bị gỡ khỏi bảng hoặc không còn tồn tại trên server.'
      })],
      flags: 64
    });
    return true;
  }

  const safetyErr = validateSelectableRole(guild, null, role);
  if (safetyErr) {
    await interaction.reply({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.danger,
        section: 'Nhận Vai Trò',
        title: '🚫 Không Thể Cấp Vai Trò',
        description: safetyErr
      })],
      flags: 64
    });
    return true;
  }

  const hasRole = member.roles.cache.has(roleId);
  if (hasRole) {
    const ok = await member.roles.remove(role, `GZW PickRole remove #${panel.panelKey}`).then(() => true).catch(() => false);
    await interaction.reply({
      embeds: [gzwEmbed(client, {
        color: ok ? GZW_COLORS.info : GZW_COLORS.danger,
        section: 'Nhận Vai Trò',
        title: ok ? '➖ Đã Gỡ Vai Trò' : '❌ Lỗi Gỡ Vai Trò',
        description: ok
          ? `Bạn đã gỡ vai trò <@&${role.id}> khỏi hồ sơ.`
          : 'Bot không đủ quyền để gỡ vai trò này.'
      })],
      allowedMentions: { parse: [] },
      flags: 64
    });
    return true;
  }

  // Chế độ single: tự gỡ các role khác thuộc cùng bảng trước khi cấp role mới
  const swappedOut = [];
  if (panel.mode === 'single') {
    for (const other of items) {
      if (other.roleId === roleId) continue;
      if (member.roles.cache.has(other.roleId)) {
        const otherRole = guild.roles.cache.get(other.roleId);
        if (otherRole) {
          const ok = await member.roles.remove(otherRole, `GZW PickRole swap #${panel.panelKey}`).then(() => true).catch(() => false);
          if (ok) swappedOut.push(`<@&${otherRole.id}>`);
        }
      }
    }
  }

  const addedOk = await member.roles.add(role, `GZW PickRole add #${panel.panelKey}`).then(() => true).catch(() => false);
  const swapNote = swappedOut.length ? `\n🔄 *Đã tự động gỡ vai trò cũ:* ${swappedOut.join(', ')}` : '';
  await interaction.reply({
    embeds: [gzwEmbed(client, {
      color: addedOk ? GZW_COLORS.success : GZW_COLORS.danger,
      section: 'Nhận Vai Trò',
      title: addedOk ? '✅ Nhận Vai Trò Thành Công' : '❌ Không Thể Cấp Vai Trò',
      description: addedOk
        ? `Chúc mừng! Bạn đã nhận vai trò <@&${role.id}>.${swapNote}`
        : 'Bot không đủ quyền để cấp vai trò này. Hãy kiểm tra thứ tự Role của bot.'
    })],
    allowedMentions: { parse: [] },
    flags: 64
  });
  return true;
}

module.exports = {
  STYLE_MAP,
  MAX_ROLES_PER_PANEL,
  SEVEN_SINS_PRESET,
  normalizePanelKey,
  parseHexColor,
  isSafeHttpUrl,
  resolveEmojiInput,
  validateSelectableRole,
  getPanelByKey,
  getPanelById,
  listPanels,
  getPanelItems,
  upsertPanel,
  upsertPanelItem,
  removePanelItem,
  deletePanel,
  setPanelMessage,
  buildPickRolePayload,
  findMatchingRole,
  handlePickRoleButton,
  syncJsonMirror
};
