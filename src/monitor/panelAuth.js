'use strict';

const crypto = require('crypto');
const env = require('../config/env');

const SESSION_TTL_MS = 4 * 60 * 60 * 1000; // 4 giờ
const MAX_SESSIONS = 100;
const sessions = new Map(); // token -> { userId, username, avatar, guildIds: Set<string>, isSuperAdmin: boolean, createdAt, expiresAt }

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function pruneExpired() {
  const now = Date.now();
  for (const [k, v] of sessions) {
    if (now > v.expiresAt) sessions.delete(k);
  }
  while (sessions.size > MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
}

/**
 * Tạo phiên đăng nhập web ngắn hạn (4 giờ) từ lệnh /dashboard trên Discord.
 */
function createSession({ userId, username, avatar = null, guildIds = [], isSuperAdmin = false }) {
  pruneExpired();
  const token = `gzw_${crypto.randomBytes(24).toString('hex')}`;
  const now = Date.now();
  const record = {
    userId: String(userId),
    username: String(username || 'Admin'),
    avatar: avatar || null,
    guildIds: new Set(guildIds.map(String)),
    isSuperAdmin: Boolean(isSuperAdmin),
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS
  };
  sessions.set(token, record);
  return { token, expiresAt: record.expiresAt };
}

function revokeSession(token) {
  if (!token) return false;
  return sessions.delete(String(token));
}

function extractToken(req) {
  const header = String(req.headers.authorization || '');
  if (header.startsWith('Bearer ')) return header.slice(7).trim();
  const alt = String(req.headers['x-dashboard-token'] || req.headers['x-panel-session'] || '').trim();
  return alt;
}

/**
 * Trả về thông tin quản trị nếu request có DASHBOARD_TOKEN hoặc phiên /dashboard hợp lệ.
 * Trả về null nếu chỉ là khách công khai.
 */
function resolveAdmin(req) {
  const supplied = extractToken(req);
  if (!supplied) return null;

  if (env.DASHBOARD_TOKEN && safeEqual(supplied, env.DASHBOARD_TOKEN)) {
    return {
      mode: 'token',
      userId: '1015763488938938388',
      username: 'Quản trị hệ thống',
      avatar: null,
      isSuperAdmin: true,
      guildIds: null // null = toàn quyền mọi server
    };
  }

  const sess = sessions.get(supplied);
  if (!sess) return null;
  if (Date.now() > sess.expiresAt) {
    sessions.delete(supplied);
    return null;
  }
  return {
    mode: 'session',
    userId: sess.userId,
    username: sess.username,
    avatar: sess.avatar,
    isSuperAdmin: sess.isSuperAdmin,
    guildIds: sess.guildIds,
    expiresAt: sess.expiresAt
  };
}

function canManageGuild(admin, guildId) {
  if (!admin) return false;
  if (admin.isSuperAdmin || admin.guildIds === null) return true;
  return admin.guildIds.has(String(guildId));
}

function getPanelBaseUrl() {
  try {
    const keepAlive = require('../services/keepAlive');
    const url = typeof keepAlive.getPublicUrl === 'function' ? keepAlive.getPublicUrl() : '';
    if (url) return url.replace(/\/+$/, '');
  } catch { /* bỏ qua */ }
  if (env.KEEPALIVE_URL) {
    try {
      const u = new URL(env.KEEPALIVE_URL);
      return `${u.protocol}//${u.host}`;
    } catch { /* bỏ qua */ }
  }
  return 'https://gzw.hqmt.io.vn';
}

module.exports = {
  SESSION_TTL_MS,
  createSession,
  revokeSession,
  extractToken,
  resolveAdmin,
  canManageGuild,
  getPanelBaseUrl
};
