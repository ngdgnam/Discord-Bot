'use strict';

const fs = require('fs');
const path = require('path');
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const db = require('../database/db');

// File JSON dự phòng nằm NGOÀI thư mục src/ (trong data/) -> xoá & upload lại src/ KHÔNG BAO GIỜ mất dữ liệu!
function getMirrorFilePath() {
  const dbDir = db.filePath ? path.dirname(db.filePath) : path.join(process.cwd(), 'data');
  return path.join(dbDir, 'autoresponders-backup.json');
}

const STYLE_MAP = {
  Primary: ButtonStyle.Primary,
  Secondary: ButtonStyle.Secondary,
  Success: ButtonStyle.Success,
  Danger: ButtonStyle.Danger
};

function triggerEarlyBackup() {
  try {
    const backup = require('../monitor/backup');
    if (typeof backup.scheduleEarlyBackup === 'function') backup.scheduleEarlyBackup();
  } catch { /* bỏ qua */ }
}

/** Ghi đồng bộ toàn bộ Autoresponder, Custom Embed & Button Responder ra file JSON ngoài src/. */
function syncJsonMirror() {
  try {
    const file = getMirrorFilePath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const payload = {
      version: 1,
      savedAt: Date.now(),
      autoresponders: db.prepare('SELECT * FROM autoresponders ORDER BY id ASC').all(),
      custom_embeds: db.prepare('SELECT * FROM custom_embeds ORDER BY guildId, name ASC').all(),
      button_responders: db.prepare('SELECT * FROM button_responders ORDER BY id ASC').all(),
      server_tags: db.prepare('SELECT * FROM server_tags ORDER BY guildId, name ASC').all()
    };
    const tmp = `${file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf8');
    fs.renameSync(tmp, file);
  } catch (err) {
    console.error('⚠️ [autoresponder] Không ghi được JSON mirror:', err?.message || err);
  }
  triggerEarlyBackup();
}

/** Tự khôi phục từ file JSON ngoài src/ nếu bảng SQLite đang trống (vd sau khi tạo lại DB mới). */
function restoreFromMirrorIfEmpty() {
  try {
    const file = getMirrorFilePath();
    if (!fs.existsSync(file)) return { restored: 0 };
    const arCount = db.prepare('SELECT COUNT(*) AS n FROM autoresponders').get()?.n || 0;
    const emCount = db.prepare('SELECT COUNT(*) AS n FROM custom_embeds').get()?.n || 0;
    const btnCount = db.prepare('SELECT COUNT(*) AS n FROM button_responders').get()?.n || 0;
    const tagCount = db.prepare('SELECT COUNT(*) AS n FROM server_tags').get()?.n || 0;
    if (arCount > 0 || emCount > 0 || btnCount > 0 || tagCount > 0) return { restored: 0 };

    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    let restored = 0;

    db.transaction(() => {
      if (Array.isArray(data.custom_embeds)) {
        const stmt = db.prepare(`
          INSERT OR IGNORE INTO custom_embeds
            (guildId, name, title, description, color, authorText, footerText, imageUrl, thumbnailUrl, showTimestamp, createdBy, updatedAt)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const e of data.custom_embeds) {
          restored += stmt.run(
            e.guildId, e.name, e.title || null, e.description || null, e.color || '#7c3aed',
            e.authorText || null, e.footerText || null, e.imageUrl || null, e.thumbnailUrl || null,
            e.showTimestamp ? 1 : 0, e.createdBy || 'restore', e.updatedAt || Date.now()
          ).changes;
        }
      }
      if (Array.isArray(data.button_responders)) {
        const stmt = db.prepare(`
          INSERT OR IGNORE INTO button_responders
            (id, guildId, name, label, emoji, style, replyText, embedName, invokerOnly, requiredRoleId, createdBy, updatedAt)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const b of data.button_responders) {
          restored += stmt.run(
            b.id, b.guildId, b.name, b.label, b.emoji || null, b.style || 'Primary',
            b.replyText || '', b.embedName || null, b.invokerOnly ? 1 : 0,
            b.requiredRoleId || null, b.createdBy || 'restore', b.updatedAt || Date.now()
          ).changes;
        }
      }
      if (Array.isArray(data.autoresponders)) {
        const stmt = db.prepare(`
          INSERT OR IGNORE INTO autoresponders
            (guildId, triggerText, matchMode, replyText, embedName, buttonId, createdBy, createdAt, updatedAt)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const a of data.autoresponders) {
          restored += stmt.run(
            a.guildId, a.triggerText, a.matchMode || 'exact', a.replyText || '',
            a.embedName || null, a.buttonId || null, a.createdBy || 'restore',
            a.createdAt || Date.now(), a.updatedAt || Date.now()
          ).changes;
        }
      }
      if (Array.isArray(data.server_tags)) {
        const stmt = db.prepare(`
          INSERT OR IGNORE INTO server_tags
            (guildId, name, content, embedName, uses, createdBy, updatedAt)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `);
        for (const t of data.server_tags) {
          restored += stmt.run(
            t.guildId, t.name, t.content || '', t.embedName || null,
            Number(t.uses || 0), t.createdBy || 'restore', t.updatedAt || Date.now()
          ).changes;
        }
      }
    })();

    if (restored > 0) {
      console.log(`🔄 [autoresponder] Đã tự khôi phục ${restored} mục từ data/autoresponders-backup.json!`);
    }
    return { restored };
  } catch (err) {
    console.error('⚠️ [autoresponder] Lỗi khôi phục JSON mirror:', err?.message || err);
    return { restored: 0 };
  }
}

// Tự động khôi phục ngay khi module được nạp
restoreFromMirrorIfEmpty();

// ==================== VARIABLES & RENDERING ====================

function applyVars(text, { user, member, guild, channel } = {}) {
  if (!text) return '';
  const displayName = member?.displayName || user?.globalName || user?.username || 'Thành viên';
  return String(text)
    .replace(/\{user\}/gi, user?.id ? `<@${user.id}>` : displayName)
    .replace(/\{username\}/gi, user?.username || displayName)
    .replace(/\{displayname\}/gi, displayName)
    .replace(/\{server\}/gi, guild?.name || 'GZW Community')
    .replace(/\{membercount\}/gi, String(guild?.memberCount || 0))
    .replace(/\{channel\}/gi, channel?.id ? `<#${channel.id}>` : '');
}

function parseColor(hex) {
  const clean = String(hex || '').trim().replace(/^#/, '');
  if (/^[0-9a-f]{6}$/i.test(clean)) return parseInt(clean, 16);
  return 0x7c3aed;
}

function renderCustomEmbed(rec, ctx = {}) {
  if (!rec) return null;
  const embed = new EmbedBuilder().setColor(parseColor(rec.color));
  if (rec.title) embed.setTitle(applyVars(rec.title, ctx).slice(0, 256));
  if (rec.description) embed.setDescription(applyVars(rec.description, ctx).slice(0, 4096));
  if (rec.authorText) embed.setAuthor({ name: applyVars(rec.authorText, ctx).slice(0, 256) });
  if (rec.footerText) embed.setFooter({ text: applyVars(rec.footerText, ctx).slice(0, 2048) });
  if (rec.imageUrl && /^https?:\/\//i.test(rec.imageUrl)) embed.setImage(rec.imageUrl);
  if (rec.thumbnailUrl && /^https?:\/\//i.test(rec.thumbnailUrl)) embed.setThumbnail(rec.thumbnailUrl);
  if (rec.showTimestamp) embed.setTimestamp();
  return embed;
}

function buildButtonComponent(btnRec, invokerId = null) {
  if (!btnRec) return null;
  const customId = btnRec.invokerOnly && invokerId
    ? `btnresp:${btnRec.id}:${invokerId}`
    : `btnresp:${btnRec.id}`;
  const btn = new ButtonBuilder()
    .setCustomId(customId)
    .setLabel(String(btnRec.label || btnRec.name).slice(0, 80))
    .setStyle(STYLE_MAP[btnRec.style] || ButtonStyle.Primary);
  if (btnRec.emoji) {
    try { btn.setEmoji(btnRec.emoji); } catch { /* emoji lỗi thì bỏ qua */ }
  }
  return new ActionRowBuilder().addComponents(btn);
}

// ==================== CRUD: CUSTOM EMBEDS ====================

function getEmbed(guildId, name) {
  return db.prepare('SELECT * FROM custom_embeds WHERE guildId = ? AND name = ? COLLATE NOCASE').get(guildId, String(name || '').trim()) || null;
}

function listEmbeds(guildId) {
  return db.prepare('SELECT * FROM custom_embeds WHERE guildId = ? ORDER BY name ASC').all(guildId);
}

function upsertEmbed(guildId, data) {
  const cur = getEmbed(guildId, data.name);
  const next = {
    name: String(data.name || '').trim().slice(0, 50),
    title: data.title !== undefined ? data.title : (cur?.title || null),
    description: data.description !== undefined ? data.description : (cur?.description || null),
    color: data.color !== undefined ? data.color : (cur?.color || '#7c3aed'),
    authorText: data.authorText !== undefined ? data.authorText : (cur?.authorText || null),
    footerText: data.footerText !== undefined ? data.footerText : (cur?.footerText || null),
    imageUrl: data.imageUrl !== undefined ? data.imageUrl : (cur?.imageUrl || null),
    thumbnailUrl: data.thumbnailUrl !== undefined ? data.thumbnailUrl : (cur?.thumbnailUrl || null),
    showTimestamp: data.showTimestamp !== undefined ? (data.showTimestamp ? 1 : 0) : (cur ? cur.showTimestamp : 1),
    createdBy: data.createdBy || cur?.createdBy || 'admin'
  };
  db.prepare(`
    INSERT INTO custom_embeds
      (guildId, name, title, description, color, authorText, footerText, imageUrl, thumbnailUrl, showTimestamp, createdBy, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (guildId, name COLLATE NOCASE) DO UPDATE SET
      title = excluded.title,
      description = excluded.description,
      color = excluded.color,
      authorText = excluded.authorText,
      footerText = excluded.footerText,
      imageUrl = excluded.imageUrl,
      thumbnailUrl = excluded.thumbnailUrl,
      showTimestamp = excluded.showTimestamp,
      updatedAt = excluded.updatedAt
  `).run(
    guildId, next.name, next.title, next.description, next.color,
    next.authorText, next.footerText, next.imageUrl, next.thumbnailUrl,
    next.showTimestamp, next.createdBy, Date.now()
  );
  syncJsonMirror();
  return getEmbed(guildId, next.name);
}

function deleteEmbed(guildId, name) {
  const ok = db.prepare('DELETE FROM custom_embeds WHERE guildId = ? AND name = ? COLLATE NOCASE').run(guildId, String(name || '').trim()).changes > 0;
  if (ok) syncJsonMirror();
  return ok;
}

// ==================== CRUD: BUTTON RESPONDERS ====================

function getButtonByName(guildId, name) {
  return db.prepare('SELECT * FROM button_responders WHERE guildId = ? AND name = ? COLLATE NOCASE').get(guildId, String(name || '').trim()) || null;
}

function getButtonById(id) {
  return db.prepare('SELECT * FROM button_responders WHERE id = ?').get(Number(id)) || null;
}

function listButtons(guildId) {
  return db.prepare('SELECT * FROM button_responders WHERE guildId = ? ORDER BY id ASC').all(guildId);
}

function upsertButton(guildId, data) {
  const cur = getButtonByName(guildId, data.name);
  const next = {
    name: String(data.name || '').trim().slice(0, 50),
    label: data.label !== undefined ? String(data.label).slice(0, 80) : (cur?.label || data.name),
    emoji: data.emoji !== undefined ? (data.emoji || null) : (cur?.emoji || null),
    style: data.style && STYLE_MAP[data.style] ? data.style : (cur?.style || 'Primary'),
    replyText: data.replyText !== undefined ? String(data.replyText || '') : (cur?.replyText || ''),
    embedName: data.embedName !== undefined ? (data.embedName || null) : (cur?.embedName || null),
    invokerOnly: data.invokerOnly !== undefined ? (data.invokerOnly ? 1 : 0) : (cur ? cur.invokerOnly : 0),
    requiredRoleId: data.requiredRoleId !== undefined ? (data.requiredRoleId || null) : (cur?.requiredRoleId || null),
    createdBy: data.createdBy || cur?.createdBy || 'admin'
  };
  db.prepare(`
    INSERT INTO button_responders
      (guildId, name, label, emoji, style, replyText, embedName, invokerOnly, requiredRoleId, createdBy, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (guildId, name COLLATE NOCASE) DO UPDATE SET
      label = excluded.label,
      emoji = excluded.emoji,
      style = excluded.style,
      replyText = excluded.replyText,
      embedName = excluded.embedName,
      invokerOnly = excluded.invokerOnly,
      requiredRoleId = excluded.requiredRoleId,
      updatedAt = excluded.updatedAt
  `).run(
    guildId, next.name, next.label, next.emoji, next.style,
    next.replyText, next.embedName, next.invokerOnly, next.requiredRoleId,
    next.createdBy, Date.now()
  );
  syncJsonMirror();
  return getButtonByName(guildId, next.name);
}

function deleteButton(guildId, name) {
  const cur = getButtonByName(guildId, name);
  if (!cur) return false;
  db.prepare('DELETE FROM button_responders WHERE id = ?').run(cur.id);
  db.prepare('UPDATE autoresponders SET buttonId = NULL WHERE buttonId = ?').run(cur.id);
  syncJsonMirror();
  return true;
}

// ==================== CRUD: AUTORESPONDERS ====================

function getAutoresponder(guildId, trigger) {
  return db.prepare('SELECT * FROM autoresponders WHERE guildId = ? AND triggerText = ? COLLATE NOCASE').get(guildId, String(trigger || '').trim()) || null;
}

function listAutoresponders(guildId) {
  return db.prepare('SELECT * FROM autoresponders WHERE guildId = ? ORDER BY id ASC').all(guildId);
}

function addAutoresponder(guildId, { trigger, replyText = '', matchMode = 'exact', embedName = null, buttonId = null, createdBy = 'admin' }) {
  const cleanTrigger = String(trigger || '').trim().slice(0, 120);
  if (!cleanTrigger) return { ok: false, error: 'EMPTY_TRIGGER' };
  const mode = ['exact', 'startswith', 'includes', 'regex'].includes(matchMode) ? matchMode : 'exact';
  const now = Date.now();
  db.prepare(`
    INSERT INTO autoresponders (guildId, triggerText, matchMode, replyText, embedName, buttonId, createdBy, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (guildId, triggerText COLLATE NOCASE) DO UPDATE SET
      matchMode = excluded.matchMode,
      replyText = excluded.replyText,
      embedName = excluded.embedName,
      buttonId = excluded.buttonId,
      updatedAt = excluded.updatedAt
  `).run(guildId, cleanTrigger, mode, String(replyText || '').slice(0, 1900), embedName || null, buttonId || null, createdBy, now, now);
  syncJsonMirror();
  return { ok: true, item: getAutoresponder(guildId, cleanTrigger) };
}

function editAutoresponderReply(guildId, trigger, { replyText, embedName, buttonId }) {
  const cur = getAutoresponder(guildId, trigger);
  if (!cur) return null;
  db.prepare('UPDATE autoresponders SET replyText = ?, embedName = ?, buttonId = ?, updatedAt = ? WHERE id = ?')
    .run(
      replyText !== undefined ? String(replyText || '').slice(0, 1900) : cur.replyText,
      embedName !== undefined ? (embedName || null) : cur.embedName,
      buttonId !== undefined ? (buttonId || null) : cur.buttonId,
      Date.now(),
      cur.id
    );
  syncJsonMirror();
  return getAutoresponder(guildId, cur.triggerText);
}

function editAutoresponderMatch(guildId, trigger, matchMode) {
  const cur = getAutoresponder(guildId, trigger);
  if (!cur) return null;
  const mode = ['exact', 'startswith', 'includes', 'regex'].includes(matchMode) ? matchMode : 'exact';
  db.prepare('UPDATE autoresponders SET matchMode = ?, updatedAt = ? WHERE id = ?').run(mode, Date.now(), cur.id);
  syncJsonMirror();
  return getAutoresponder(guildId, cur.triggerText);
}

function removeAutoresponder(guildId, trigger) {
  const ok = db.prepare('DELETE FROM autoresponders WHERE guildId = ? AND triggerText = ? COLLATE NOCASE').run(guildId, String(trigger || '').trim()).changes > 0;
  if (ok) syncJsonMirror();
  return ok;
}

// ==================== MESSAGE MATCHER ====================

function matchesTrigger(content, ar) {
  const text = String(content || '').trim();
  const trig = String(ar.triggerText || '').trim();
  if (!text || !trig) return false;
  const lowText = text.toLowerCase();
  const lowTrig = trig.toLowerCase();

  if (ar.matchMode === 'exact') return lowText === lowTrig;
  if (ar.matchMode === 'startswith') return lowText.startsWith(lowTrig);
  if (ar.matchMode === 'includes') return lowText.includes(lowTrig);
  if (ar.matchMode === 'regex') {
    try {
      const re = new RegExp(trig, 'i');
      return re.test(text);
    } catch {
      return false;
    }
  }
  return false;
}

async function handleMessage(message) {
  if (!message?.guild || message.author?.bot || message.system || !message.content) return false;
  const list = listAutoresponders(message.guild.id);
  if (!list.length) return false;

  const matched = list.find((ar) => matchesTrigger(message.content, ar));
  if (!matched) return false;

  const ctx = {
    user: message.author,
    member: message.member,
    guild: message.guild,
    channel: message.channel
  };
  const payload = { allowedMentions: { repliedUser: false, users: [message.author.id] } };
  if (matched.replyText) payload.content = applyVars(matched.replyText, ctx).slice(0, 2000);
  if (matched.embedName) {
    const embRec = getEmbed(message.guild.id, matched.embedName);
    const built = renderCustomEmbed(embRec, ctx);
    if (built) payload.embeds = [built];
  }
  if (matched.buttonId) {
    const btnRec = getButtonById(matched.buttonId);
    const row = buildButtonComponent(btnRec, message.author.id);
    if (row) payload.components = [row];
  }
  if (!payload.content && !payload.embeds?.length) return false;

  await message.reply(payload).catch(() => {});
  return true;
}

// ==================== SERVER TAGS CRUD (bền vững ngoài src/) ====================

function getTag(guildId, name) {
  const clean = String(name || '').trim().toLowerCase();
  if (!clean) return null;
  return db.prepare('SELECT * FROM server_tags WHERE guildId = ? AND name = ? COLLATE NOCASE').get(guildId, clean) || null;
}

function listTags(guildId) {
  return db.prepare('SELECT * FROM server_tags WHERE guildId = ? ORDER BY uses DESC, name ASC').all(guildId);
}

function upsertTag(guildId, { name, content, embedName = null, createdBy }) {
  const clean = String(name || '').trim().toLowerCase().replace(/\s+/g, '-');
  if (!clean || clean.length > 40) return { ok: false, error: 'INVALID_NAME' };
  const text = String(content || '').trim().slice(0, 1900);
  if (!text && !embedName) return { ok: false, error: 'EMPTY_CONTENT' };
  db.prepare(`
    INSERT INTO server_tags (guildId, name, content, embedName, uses, createdBy, updatedAt)
    VALUES (?, ?, ?, ?, 0, ?, ?)
    ON CONFLICT (guildId, name) DO UPDATE SET
      content = excluded.content,
      embedName = excluded.embedName,
      updatedAt = excluded.updatedAt
  `).run(guildId, clean, text, embedName || null, createdBy, Date.now());
  syncJsonMirror();
  return { ok: true, tag: getTag(guildId, clean) };
}

function deleteTag(guildId, name) {
  const clean = String(name || '').trim().toLowerCase();
  const res = db.prepare('DELETE FROM server_tags WHERE guildId = ? AND name = ? COLLATE NOCASE').run(guildId, clean);
  if (res.changes > 0) syncJsonMirror();
  return res.changes > 0;
}

function incrementTagUses(guildId, name) {
  db.prepare('UPDATE server_tags SET uses = uses + 1 WHERE guildId = ? AND name = ? COLLATE NOCASE').run(guildId, name);
}

module.exports = {
  getMirrorFilePath,
  syncJsonMirror,
  restoreFromMirrorIfEmpty,
  applyVars,
  renderCustomEmbed,
  buildButtonComponent,
  getEmbed,
  listEmbeds,
  upsertEmbed,
  deleteEmbed,
  getButtonByName,
  getButtonById,
  listButtons,
  upsertButton,
  deleteButton,
  getAutoresponder,
  listAutoresponders,
  addAutoresponder,
  editAutoresponderReply,
  editAutoresponderMatch,
  removeAutoresponder,
  matchesTrigger,
  handleMessage,
  getTag,
  listTags,
  upsertTag,
  deleteTag,
  incrementTagUses
};
