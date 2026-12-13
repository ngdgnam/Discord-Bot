'use strict';

/**
 * GZW Statbot Analytics: Thống kê chuyên sâu Tin nhắn, Voice, Kênh, Thành viên, Emoji, Invite,
 * Quyền riêng tư (Privacy), Bộ lọc (Filter) và Render biểu đồ PNG chuẩn GZW Dark-Neon.
 */

let Resvg = null;
try {
  ({ Resvg } = require('@resvg/resvg-js'));
} catch {
  Resvg = null;
}

const db = require('../database/db');

const FONT = 'Segoe UI, DejaVu Sans, Liberation Sans, Arial, sans-serif';
const CUSTOM_EMOJI_RE = /<(a?):([a-zA-Z0-9_]{2,32}):(\d{17,22})>/g;

const activeVoiceMap = new Map(); // `${guildId}:${userId}` -> { channelId, joinedAt }
const inviteSnapshot = new Map(); // guildId -> Map(code -> { uses, inviterId })

function vnDayKey(ts = Date.now()) {
  const vn = new Date(ts + 7 * 3600_000);
  const yyyy = vn.getUTCFullYear();
  const mm = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(vn.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function lastNDayKeys(days = 7, now = Date.now()) {
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    out.push(vnDayKey(now - i * 86_400_000));
  }
  return out;
}

function isFiltered(guildId, kind, targetId) {
  return Boolean(
    db.prepare('SELECT 1 FROM statbot_filters WHERE guildId = ? AND kind = ? AND targetId = ?')
      .get(guildId, kind, String(targetId))
  );
}

function addFilter(guildId, kind, targetId) {
  db.prepare(`
    INSERT OR REPLACE INTO statbot_filters (guildId, kind, targetId, mode, createdAt)
    VALUES (?, ?, ?, 'blacklist', ?)
  `).run(guildId, kind, String(targetId), Date.now());
}

function removeFilter(guildId, kind, targetId) {
  return db.prepare('DELETE FROM statbot_filters WHERE guildId = ? AND kind = ? AND targetId = ?')
    .run(guildId, kind, String(targetId)).changes > 0;
}

function listFilters(guildId) {
  return db.prepare('SELECT * FROM statbot_filters WHERE guildId = ? ORDER BY kind, createdAt DESC').all(guildId);
}

function isUserPrivate(guildId, userId) {
  const row = db.prepare('SELECT isPrivate FROM statbot_privacy WHERE guildId = ? AND userId = ?').get(guildId, userId);
  return Boolean(row?.isPrivate);
}

function togglePrivacy(guildId, userId) {
  const next = isUserPrivate(guildId, userId) ? 0 : 1;
  db.prepare(`
    INSERT INTO statbot_privacy (guildId, userId, isPrivate, updatedAt)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(guildId, userId) DO UPDATE SET isPrivate = excluded.isPrivate, updatedAt = excluded.updatedAt
  `).run(guildId, userId, next, Date.now());
  return Boolean(next);
}

function recordMessage(message) {
  if (!message?.guild || message.author?.bot) return;
  const gid = message.guild.id;
  const cid = message.channelId;
  const uid = message.author.id;
  if (isFiltered(gid, 'channel', cid) || isFiltered(gid, 'member', uid)) return;

  const dk = vnDayKey();
  db.prepare(`
    INSERT INTO statbot_channel_daily (guildId, channelId, dayKey, messages, voiceMinutes)
    VALUES (?, ?, ?, 1, 0)
    ON CONFLICT(guildId, channelId, dayKey) DO UPDATE SET messages = messages + 1
  `).run(gid, cid, dk);

  db.prepare(`
    INSERT INTO statbot_user_daily (guildId, userId, dayKey, messages, voiceMinutes)
    VALUES (?, ?, ?, 1, 0)
    ON CONFLICT(guildId, userId, dayKey) DO UPDATE SET messages = messages + 1
  `).run(gid, uid, dk);

  const text = String(message.content || '');
  let match;
  CUSTOM_EMOJI_RE.lastIndex = 0;
  const now = Date.now();
  while ((match = CUSTOM_EMOJI_RE.exec(text)) !== null) {
    const [, anim, name, id] = match;
    if (isFiltered(gid, 'emoji', id)) continue;
    const display = `<${anim}:${name}:${id}>`;
    db.prepare(`
      INSERT INTO statbot_emoji_usage (guildId, emojiKey, emojiDisplay, usedCount, updatedAt)
      VALUES (?, ?, ?, 1, ?)
      ON CONFLICT(guildId, emojiKey) DO UPDATE SET usedCount = usedCount + 1, emojiDisplay = excluded.emojiDisplay, updatedAt = excluded.updatedAt
    `).run(gid, id, display, now);
  }
}

function flushVoiceSession(guildId, userId, session, now = Date.now()) {
  if (!session) return;
  const mins = Math.floor(Math.max(0, now - session.joinedAt) / 60_000);
  if (mins <= 0) return;
  if (isFiltered(guildId, 'channel', session.channelId) || isFiltered(guildId, 'member', userId)) return;

  const dk = vnDayKey(now);
  db.prepare(`
    INSERT INTO statbot_channel_daily (guildId, channelId, dayKey, messages, voiceMinutes)
    VALUES (?, ?, ?, 0, ?)
    ON CONFLICT(guildId, channelId, dayKey) DO UPDATE SET voiceMinutes = voiceMinutes + excluded.voiceMinutes
  `).run(guildId, session.channelId, dk, mins);

  db.prepare(`
    INSERT INTO statbot_user_daily (guildId, userId, dayKey, messages, voiceMinutes)
    VALUES (?, ?, ?, 0, ?)
    ON CONFLICT(guildId, userId, dayKey) DO UPDATE SET voiceMinutes = voiceMinutes + excluded.voiceMinutes
  `).run(guildId, userId, dk, mins);
}

function onVoiceUpdate(oldState, newState) {
  const guild = newState?.guild || oldState?.guild;
  const member = newState?.member || oldState?.member;
  if (!guild || !member || member.user?.bot) return;

  const key = `${guild.id}:${member.id}`;
  const oldCh = oldState?.channelId || null;
  const newCh = newState?.channelId || null;
  if (oldCh === newCh) return;

  const now = Date.now();
  if (oldCh && activeVoiceMap.has(key)) {
    flushVoiceSession(guild.id, member.id, activeVoiceMap.get(key), now);
    activeVoiceMap.delete(key);
  }
  if (newCh) {
    activeVoiceMap.set(key, { channelId: newCh, joinedAt: now });
  }
}

async function cacheInvites(guild) {
  if (!guild?.invites?.fetch) return;
  try {
    const invites = await guild.invites.fetch();
    const map = new Map();
    for (const inv of invites.values()) {
      map.set(inv.code, { uses: inv.uses || 0, inviterId: inv.inviter?.id || '' });
    }
    inviteSnapshot.set(guild.id, map);
  } catch { /* thiếu quyền ManageGuild thì bỏ qua */ }
}

async function trackMemberJoinInvite(member) {
  const guild = member?.guild;
  if (!guild?.invites?.fetch || member.user?.bot) return;
  try {
    const prev = inviteSnapshot.get(guild.id);
    const current = await guild.invites.fetch();
    let usedInviter = '';
    const nextMap = new Map();
    for (const inv of current.values()) {
      const uses = inv.uses || 0;
      const inviterId = inv.inviter?.id || '';
      nextMap.set(inv.code, { uses, inviterId });
      const oldUses = prev?.get(inv.code)?.uses ?? 0;
      if (prev && uses > oldUses && inviterId) {
        usedInviter = inviterId;
      }
    }
    inviteSnapshot.set(guild.id, nextMap);
    if (usedInviter && !isFiltered(guild.id, 'member', usedInviter)) {
      db.prepare(`
        INSERT INTO statbot_invites (guildId, inviterId, uses, leaves, updatedAt)
        VALUES (?, ?, 1, 0, ?)
        ON CONFLICT(guildId, inviterId) DO UPDATE SET uses = uses + 1, updatedAt = excluded.updatedAt
      `).run(guild.id, usedInviter, Date.now());
    }
  } catch { /* bỏ qua */ }
}

/* ==================== Queries ==================== */
function getServerOverview(guildId, days = 7) {
  const keys = lastNDayKeys(days);
  const startKey = keys[0];
  const dailyRows = db.prepare(`
    SELECT dayKey, SUM(messages) AS msgs, SUM(voiceMinutes) AS voiceMins
    FROM statbot_channel_daily
    WHERE guildId = ? AND dayKey >= ?
    GROUP BY dayKey
  `).all(guildId, startKey);
  const byDay = new Map(dailyRows.map((r) => [r.dayKey, r]));

  const series = keys.map((k) => ({
    label: k.slice(5),
    messages: byDay.get(k)?.msgs || 0,
    voiceMinutes: byDay.get(k)?.voiceMins || 0
  }));

  const topChannels = db.prepare(`
    SELECT channelId, SUM(messages) AS msgs, SUM(voiceMinutes) AS voiceMins
    FROM statbot_channel_daily
    WHERE guildId = ? AND dayKey >= ?
    GROUP BY channelId
    ORDER BY (SUM(messages) + SUM(voiceMinutes) * 2) DESC
    LIMIT 5
  `).all(guildId, startKey);

  const topUsers = db.prepare(`
    SELECT u.userId, SUM(u.messages) AS msgs, SUM(u.voiceMinutes) AS voiceMins
    FROM statbot_user_daily u
    LEFT JOIN statbot_privacy p ON p.guildId = u.guildId AND p.userId = u.userId
    WHERE u.guildId = ? AND u.dayKey >= ? AND COALESCE(p.isPrivate, 0) = 0
    GROUP BY u.userId
    ORDER BY (SUM(u.messages) + SUM(u.voiceMinutes) * 2) DESC
    LIMIT 5
  `).all(guildId, startKey);

  const totalMessages = series.reduce((s, d) => s + d.messages, 0);
  const totalVoiceMins = series.reduce((s, d) => s + d.voiceMinutes, 0);
  return { days, series, totalMessages, totalVoiceMins, topChannels, topUsers };
}

function getUserStats(guildId, userId, days = 7) {
  const keys = lastNDayKeys(days);
  const rows = db.prepare(`
    SELECT dayKey, messages, voiceMinutes
    FROM statbot_user_daily
    WHERE guildId = ? AND userId = ? AND dayKey >= ?
  `).all(guildId, userId, keys[0]);
  const byDay = new Map(rows.map((r) => [r.dayKey, r]));
  const series = keys.map((k) => ({
    label: k.slice(5),
    messages: byDay.get(k)?.messages || 0,
    voiceMinutes: byDay.get(k)?.voiceMinutes || 0
  }));
  const allChat = db.prepare('SELECT messageCount FROM chat_activity WHERE guildId = ? AND userId = ?').get(guildId, userId)?.messageCount || 0;
  const allVoiceMs = db.prepare('SELECT totalMs FROM voice_totals WHERE guildId = ? AND userId = ?').get(guildId, userId)?.totalMs || 0;
  return {
    days,
    series,
    periodMessages: series.reduce((s, d) => s + d.messages, 0),
    periodVoiceMins: series.reduce((s, d) => s + d.voiceMinutes, 0),
    allTimeMessages: Math.max(allChat, series.reduce((s, d) => s + d.messages, 0)),
    allTimeVoiceHours: +(allVoiceMs / 3_600_000).toFixed(1)
  };
}

function getChannelStats(guildId, channelId, days = 7) {
  const keys = lastNDayKeys(days);
  const rows = db.prepare(`
    SELECT dayKey, messages, voiceMinutes
    FROM statbot_channel_daily
    WHERE guildId = ? AND channelId = ? AND dayKey >= ?
  `).all(guildId, channelId, keys[0]);
  const byDay = new Map(rows.map((r) => [r.dayKey, r]));
  const series = keys.map((k) => ({
    label: k.slice(5),
    messages: byDay.get(k)?.messages || 0,
    voiceMinutes: byDay.get(k)?.voiceMinutes || 0
  }));
  return {
    days,
    series,
    totalMessages: series.reduce((s, d) => s + d.messages, 0),
    totalVoiceMins: series.reduce((s, d) => s + d.voiceMinutes, 0)
  };
}

function getTopEmojis(guildId, limit = 10) {
  return db.prepare('SELECT * FROM statbot_emoji_usage WHERE guildId = ? ORDER BY usedCount DESC LIMIT ?').all(guildId, limit);
}

function getTopInvites(guildId, limit = 10) {
  return db.prepare('SELECT * FROM statbot_invites WHERE guildId = ? ORDER BY uses DESC LIMIT ?').all(guildId, limit);
}

/* ==================== SVG -> PNG Chart Renderer ==================== */
function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderStatsChartPng({ title, subtitle, series }) {
  if (!Resvg || !Array.isArray(series) || !series.length) return null;
  const W = 780, H = 350;
  const chartX = 64, chartY = 92, chartW = 670, chartH = 195;
  const maxVal = Math.max(10, ...series.map((d) => Math.max(d.messages || 0, d.voiceMinutes || 0)));
  const slotW = chartW / series.length;
  const barW = Math.min(26, Math.max(10, Math.floor(slotW * 0.32)));

  const bars = series.map((d, idx) => {
    const cx = chartX + idx * slotW + slotW / 2;
    const hMsg = Math.round(((d.messages || 0) / maxVal) * chartH);
    const hVoc = Math.round(((d.voiceMinutes || 0) / maxVal) * chartH);
    const yMsg = chartY + chartH - hMsg;
    const yVoc = chartY + chartH - hVoc;
    return `
      <rect x="${Math.round(cx - barW - 2)}" y="${yMsg}" width="${barW}" height="${Math.max(3, hMsg)}" rx="4" fill="#a855f7" />
      <rect x="${Math.round(cx + 2)}" y="${yVoc}" width="${barW}" height="${Math.max(3, hVoc)}" rx="4" fill="#38bdf8" />
      <text x="${Math.round(cx)}" y="${chartY + chartH + 22}" text-anchor="middle" fill="#94a3b8" font-size="12" font-weight="700" font-family="${FONT}">${esc(d.label)}</text>
    `;
  }).join('');

  const gridLines = [0, 0.5, 1].map((ratio) => {
    const y = Math.round(chartY + chartH * (1 - ratio));
    const val = Math.round(maxVal * ratio);
    return `
      <line x1="${chartX}" y1="${y}" x2="${chartX + chartW}" y2="${y}" stroke="#1e293b" stroke-dasharray="4 4" />
      <text x="${chartX - 10}" y="${y + 4}" text-anchor="end" fill="#64748b" font-size="11.5" font-family="${FONT}">${val}</text>
    `;
  }).join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs>
      <linearGradient id="sbBg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#070815" />
        <stop offset="100%" stop-color="#15102c" />
      </linearGradient>
    </defs>
    <rect width="${W}" height="${H}" rx="20" fill="url(#sbBg)" />
    <rect x="14" y="14" width="${W - 28}" height="${H - 28}" rx="16" fill="#090b1a" fill-opacity="0.7" stroke="#8b5cf6" stroke-opacity="0.5" stroke-width="1.8" />
    <text x="42" y="48" fill="#f8fafc" font-size="21" font-weight="900" font-family="${FONT}">${esc(String(title || 'GZW Analytics').slice(0, 44))}</text>
    <text x="42" y="70" fill="#94a3b8" font-size="13" font-weight="600" font-family="${FONT}">${esc(String(subtitle || '').slice(0, 68))}</text>

    <!-- Legend -->
    <rect x="545" y="34" width="12" height="12" rx="3" fill="#a855f7" />
    <text x="563" y="45" fill="#e2e8f0" font-size="12.5" font-weight="700" font-family="${FONT}">Tin nhắn</text>
    <rect x="638" y="34" width="12" height="12" rx="3" fill="#38bdf8" />
    <text x="656" y="45" fill="#e2e8f0" font-size="12.5" font-weight="700" font-family="${FONT}">Phút Voice</text>

    ${gridLines}
    ${bars}
  </svg>`;

  try {
    return new Resvg(svg, { fitTo: { mode: 'width', value: W }, font: { loadSystemFonts: true } }).render().asPng();
  } catch {
    return null;
  }
}

module.exports = {
  vnDayKey,
  addFilter,
  removeFilter,
  listFilters,
  isUserPrivate,
  togglePrivacy,
  recordMessage,
  onVoiceUpdate,
  cacheInvites,
  trackMemberJoinInvite,
  getServerOverview,
  getUserStats,
  getChannelStats,
  getTopEmojis,
  getTopInvites,
  renderStatsChartPng
};
