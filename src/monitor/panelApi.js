'use strict';

const {
  ActivityType,
  ChannelType,
  EmbedBuilder,
  PermissionFlagsBits
} = require('discord.js');
const db = require('../database/db');
const safety = require('../database/safety');
const economy = require('../database/economy');
const management = require('../database/management');
const antinuke = require('../services/antinuke');
const vndTiers = require('../services/vndTiers');
const updateAnnouncer = require('../services/updateAnnouncer');
const { state, addIncident } = require('./healthState');
const panelAuth = require('./panelAuth');

const MAX_BODY_BYTES = 64 * 1024;
const ACTIVITY_MAP = {
  playing: ActivityType.Playing,
  watching: ActivityType.Watching,
  listening: ActivityType.Listening,
  competing: ActivityType.Competing,
  custom: ActivityType.Custom
};
const VALID_STATUSES = new Set(['online', 'idle', 'dnd', 'invisible']);

const MANAGED_MODULES = [
  { id: 'games', label: 'Minigame & Ma Sói', icon: '🎮' },
  { id: 'tarot', label: 'Tarot 78 Lá', icon: '🔮' },
  { id: 'pet', label: 'Nuôi Pet RPG', icon: '🐾' },
  { id: 'economy', label: 'Kinh tế GZW Coin', icon: '🪙' },
  { id: 'explore', label: 'Thám Hiểm & Boss', icon: '🗺️' },
  { id: 'store', label: 'Store & Đơn Hàng VNĐ', icon: '💎' },
  { id: 'social', label: 'Tinder & Confession', icon: '💘' },
  { id: 'tournaments', label: 'Giải Đấu', icon: '🏆' },
  { id: 'transfers', label: 'Chuyển Coin & Quà', icon: '🎁' }
];

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Dữ liệu gửi lên quá lớn (tối đa 64KB).'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error('JSON không hợp lệ.'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function parseColor(input, fallback = 0xa855f7) {
  if (typeof input === 'number' && Number.isFinite(input)) return input;
  const clean = String(input || '').trim().replace(/^#/, '');
  if (/^[0-9a-f]{6}$/i.test(clean)) return parseInt(clean, 16);
  return fallback;
}

function safeSnowflake(val) {
  const s = String(val || '').trim();
  return /^\d{17,22}$/.test(s) ? s : null;
}

function serializeGuildSummary(guild) {
  return {
    id: guild.id,
    name: guild.name,
    icon: typeof guild.iconURL === 'function' ? (guild.iconURL({ size: 128 }) || null) : null,
    memberCount: guild.memberCount || 0,
    channelCount: guild.channels?.cache?.size || 0,
    roleCount: guild.roles?.cache?.size || 0,
    boostLevel: guild.premiumTier || 0,
    boostCount: guild.premiumSubscriptionCount || 0,
    ownerId: guild.ownerId || null
  };
}

function getManagedGuilds(client, admin) {
  const list = [];
  for (const guild of client.guilds.cache.values()) {
    if (panelAuth.canManageGuild(admin, guild.id)) {
      list.push(serializeGuildSummary(guild));
    }
  }
  return list.sort((a, b) => b.memberCount - a.memberCount);
}

function getGuildOverview(client, guild) {
  const channels = [...(guild.channels?.cache?.values() || [])]
    .filter((c) => [ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildVoice, ChannelType.GuildCategory].includes(c.type))
    .map((c) => ({
      id: c.id,
      name: c.name,
      type: c.type,
      isText: c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement,
      isCategory: c.type === ChannelType.GuildCategory,
      position: c.rawPosition ?? 0
    }))
    .sort((a, b) => a.position - b.position);

  const roles = [...(guild.roles?.cache?.values() || [])]
    .filter((r) => r.id !== guild.id)
    .map((r) => ({
      id: r.id,
      name: r.name,
      color: r.hexColor || '#94a3b8',
      position: r.position ?? 0,
      managed: Boolean(r.managed),
      memberCount: r.members?.size || 0
    }))
    .sort((a, b) => b.position - a.position);

  const guildSettings = db.prepare('SELECT * FROM guild_settings WHERE guildId = ?').get(guild.id) || {
    guildId: guild.id, logChannelId: null, welcomeChannelId: null, autoRoleId: null
  };

  let socialSettings = { guildId: guild.id, confessionChannelId: null, confessionReviewChannelId: null, tinderChannelId: null, datingMatchCategoryId: null };
  try {
    const row = db.prepare('SELECT * FROM social_settings WHERE guildId = ?').get(guild.id);
    if (row) socialSettings = row;
  } catch { /* bảng chưa có cột mở rộng */ }

  const anSettings = antinuke.getAntiNukeSettings(guild.id);
  let anLogs = [];
  try {
    anLogs = db.prepare('SELECT * FROM antinuke_logs WHERE guildId = ? ORDER BY id DESC LIMIT 15').all(guild.id);
  } catch { /* bỏ qua */ }

  let honeypotBanned = 0;
  try {
    const hp = db.prepare('SELECT bannedCount FROM honeypot_state WHERE guildId = ?').get(guild.id);
    honeypotBanned = Number(hp?.bannedCount || 0);
  } catch { /* bỏ qua */ }

  const pausedList = safety.listPauses(guild.id);
  const pausedMap = new Map(pausedList.map((p) => [p.module, p]));
  const modules = MANAGED_MODULES.map((m) => ({
    ...m,
    paused: pausedMap.has(m.id),
    pauseReason: pausedMap.get(m.id)?.reason || null
  }));

  let recentCases = [];
  try {
    recentCases = db.prepare('SELECT * FROM mod_cases WHERE guildId = ? ORDER BY id DESC LIMIT 15').all(guild.id);
  } catch { /* bỏ qua */ }

  const recentAudits = safety.recentAudit(guild.id, 20);
  const ecoSummary = safety.economyStats(guild.id, 7);

  let topBuyers = [];
  try {
    topBuyers = vndTiers.getTopVndBuyers(guild.id, 5).map((w) => ({
      userId: w.userId,
      balanceVnd: w.balanceVnd,
      orderCount: w.orderCount || 0,
      tier: vndTiers.getTierForAmount(w.balanceVnd)?.name || 'Thành viên'
    }));
  } catch { /* bỏ qua */ }

  return {
    guild: serializeGuildSummary(guild),
    channels,
    roles,
    settings: {
      guild: guildSettings,
      social: socialSettings,
      updateChannelId: updateAnnouncer.getUpdateChannelId()
    },
    antinuke: {
      settings: anSettings,
      honeypotBanned,
      logs: anLogs
    },
    modules,
    economy: {
      totalSupply: ecoSummary.supply?.total || 0,
      wallets: ecoSummary.supply?.wallets || 0,
      topBuyers
    },
    recentCases,
    recentAudits
  };
}

/**
 * Router chính cho các endpoint /api/manage/*
 * Trả về true nếu đã xử lý request, false nếu pathname không thuộc /api/manage/*.
 */
async function handleManageRequest(req, res, pathname, client, sendJson) {
  if (!pathname.startsWith('/api/manage')) return false;

  const admin = panelAuth.resolveAdmin(req);
  if (!admin) {
    sendJson(req, res, 401, {
      ok: false,
      error: 'unauthorized',
      message: 'Cần đăng nhập bằng mật khẩu quản trị hoặc mở link từ lệnh /dashboard trên Discord.'
    });
    return true;
  }

  try {
    // 1. GET /api/manage/me
    if (req.method === 'GET' && pathname === '/api/manage/me') {
      sendJson(req, res, 200, {
        ok: true,
        admin: {
          mode: admin.mode,
          userId: admin.userId,
          username: admin.username,
          avatar: admin.avatar,
          isSuperAdmin: admin.isSuperAdmin,
          expiresAt: admin.expiresAt || null
        },
        guilds: getManagedGuilds(client, admin),
        botPresence: client.__customPresenceState || null,
        updateChannelId: updateAnnouncer.getUpdateChannelId()
      });
      return true;
    }

    // 2. GET /api/manage/logs
    if (req.method === 'GET' && pathname === '/api/manage/logs') {
      sendJson(req, res, 200, {
        ok: true,
        incidents: state.incidents.slice(-40).reverse()
      });
      return true;
    }

    // 3. POST /api/manage/logout
    if (req.method === 'POST' && pathname === '/api/manage/logout') {
      const tok = panelAuth.extractToken(req);
      panelAuth.revokeSession(tok);
      sendJson(req, res, 200, { ok: true });
      return true;
    }

    // 4. POST /api/manage/bot/presence
    if (req.method === 'POST' && pathname === '/api/manage/bot/presence') {
      const body = await readJsonBody(req);
      const status = VALID_STATUSES.has(body.status) ? body.status : 'dnd';
      const typeKey = String(body.activityType || 'watching').toLowerCase();
      const text = String(body.activityText || '').trim().slice(0, 128);
      const resetAuto = Boolean(body.resetAuto);

      if (!client.user || typeof client.user.setPresence !== 'function') {
        sendJson(req, res, 503, { ok: false, message: 'Bot chưa kết nối Discord.' });
        return true;
      }

      if (resetAuto) {
        client.__customPresenceOverride = false;
        client.__customPresenceState = null;
        addIncident({ level: 'info', type: 'panel', isPublic: false, message: `[Panel] ${admin.username} bật lại xoay vòng trạng thái tự động.` });
        sendJson(req, res, 200, { ok: true, message: 'Đã bật lại chế độ xoay vòng trạng thái tự động.' });
        return true;
      }

      const actType = ACTIVITY_MAP[typeKey] ?? ActivityType.Watching;
      const activity = text
        ? (actType === ActivityType.Custom ? { name: text, state: text, type: actType } : { name: text, type: actType })
        : null;

      client.user.setPresence({ status, activities: activity ? [activity] : [] });
      client.__customPresenceOverride = true;
      client.__customPresenceState = { status, activityType: typeKey, activityText: text };
      addIncident({ level: 'info', type: 'panel', isPublic: false, message: `[Panel] ${admin.username} đổi trạng thái bot -> ${status}${text ? ` (${text})` : ''}` });
      sendJson(req, res, 200, { ok: true, message: 'Đã cập nhật trạng thái bot trực tiếp trên Discord!', presence: client.__customPresenceState });
      return true;
    }

    // 5. POST /api/manage/bot/sync-commands
    if (req.method === 'POST' && pathname === '/api/manage/bot/sync-commands') {
      const commandSync = require('../services/commandSync');
      const result = await commandSync.syncCommands(client, { force: true });
      addIncident({ level: 'info', type: 'panel', isPublic: false, message: `[Panel] ${admin.username} đồng bộ ${result.count || client.commands?.size || 0} slash command.` });
      sendJson(req, res, 200, { ok: true, message: `Đã đồng bộ ${result.count || client.commands?.size || 0} slash command lên Discord!`, result });
      return true;
    }

    // 6. POST /api/manage/bot/reload-commands
    if (req.method === 'POST' && pathname === '/api/manage/bot/reload-commands') {
      const loadCommands = require('../handlers/loadCommands');
      loadCommands(client);
      addIncident({ level: 'info', type: 'panel', isPublic: false, message: `[Panel] ${admin.username} tải lại ${client.commands?.size || 0} module lệnh.` });
      sendJson(req, res, 200, { ok: true, count: client.commands?.size || 0, message: `Đã tải lại ${client.commands?.size || 0} module lệnh thành công!` });
      return true;
    }

    // 7. POST /api/manage/bot/backup-now
    if (req.method === 'POST' && pathname === '/api/manage/bot/backup-now') {
      const backup = require('./backup');
      if (!backup.enabled()) {
        sendJson(req, res, 400, { ok: false, message: 'Chưa cấu hình BACKUP_WEBHOOK_URL / ERROR_WEBHOOK_URL nên không thể sao lưu.' });
        return true;
      }
      const resBackup = await backup.runBackup({ reason: `Thủ công từ Panel (${admin.username})`, force: true });
      if (!resBackup?.ok) {
        sendJson(req, res, 500, { ok: false, message: `Sao lưu thất bại: ${resBackup?.error?.message || resBackup?.skipped || 'không rõ nguyên nhân'}` });
        return true;
      }
      sendJson(req, res, 200, { ok: true, message: `Đã sao lưu thành công (${resBackup.rows} dòng, ${(resBackup.bytes / 1024).toFixed(1)} KB)!`, backup: resBackup });
      return true;
    }

    // 8. POST /api/manage/bot/announce-update
    if (req.method === 'POST' && pathname === '/api/manage/bot/announce-update') {
      const body = await readJsonBody(req);
      const version = String(body.version || '').trim().slice(0, 24);
      const title = String(body.title || '').trim().slice(0, 120);
      const type = ['major', 'feature', 'fix', 'maintenance'].includes(body.type) ? body.type : 'feature';
      const summary = String(body.summary || '').trim().slice(0, 500);
      const added = String(body.added || '').trim();
      const improved = String(body.improved || '').trim();
      const fixed = String(body.fixed || '').trim();
      const note = String(body.note || '').trim().slice(0, 400);
      const ping = ['@here', '@everyone'].includes(body.ping) ? body.ping : '';
      const channelId = safeSnowflake(body.channelId) || updateAnnouncer.getUpdateChannelId();

      if (!version || !title || (!summary && !added && !improved && !fixed)) {
        sendJson(req, res, 400, { ok: false, message: 'Hãy nhập phiên bản, tiêu đề và ít nhất một nội dung cập nhật.' });
        return true;
      }

      const release = {
        id: `panel-${version}-${Date.now()}`,
        version,
        type,
        date: updateAnnouncer.formatVnDate(),
        title,
        summary,
        added,
        improved,
        fixed,
        note,
        author: 'HQMT • GZW Team'
      };

      const pub = await updateAnnouncer.publishUpdate(client, release, { channelId, ping, markAsLatest: false });
      if (!pub.ok) {
        sendJson(req, res, 400, { ok: false, message: `Không gửi được vào kênh ${channelId}. Kiểm tra lại quyền gửi tin của bot.` });
        return true;
      }
      addIncident({ level: 'info', type: 'panel', isPublic: false, message: `[Panel] ${admin.username} đăng cập nhật ${version} vào kênh ${pub.channelId}.` });
      sendJson(req, res, 200, { ok: true, message: `Đã đăng thông báo cập nhật ${version} kèm banner PNG!`, ...pub });
      return true;
    }

    // --- Các route theo từng Guild: /api/manage/guild/:guildId/:action ---
    const match = pathname.match(/^\/api\/manage\/guild\/(\d{17,22})\/([a-z-]+)$/);
    if (!match) {
      sendJson(req, res, 404, { ok: false, error: 'not_found' });
      return true;
    }

    const [, guildId, action] = match;
    if (!panelAuth.canManageGuild(admin, guildId)) {
      sendJson(req, res, 403, { ok: false, message: 'Bạn không có quyền quản trị máy chủ này.' });
      return true;
    }

    const guild = client.guilds.cache.get(guildId);
    if (!guild) {
      sendJson(req, res, 404, { ok: false, message: 'Bot không còn trong máy chủ này.' });
      return true;
    }

    // 9. GET /api/manage/guild/:guildId/overview
    if (req.method === 'GET' && action === 'overview') {
      sendJson(req, res, 200, { ok: true, ...getGuildOverview(client, guild) });
      return true;
    }

    // 10. POST /api/manage/guild/:guildId/settings
    if (req.method === 'POST' && action === 'settings') {
      const body = await readJsonBody(req);
      const logChannelId = safeSnowflake(body.logChannelId);
      const welcomeChannelId = safeSnowflake(body.welcomeChannelId);
      const autoRoleId = safeSnowflake(body.autoRoleId);

      db.prepare(`
        INSERT INTO guild_settings (guildId, logChannelId, welcomeChannelId, autoRoleId)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(guildId) DO UPDATE SET
          logChannelId = excluded.logChannelId,
          welcomeChannelId = excluded.welcomeChannelId,
          autoRoleId = excluded.autoRoleId
      `).run(guild.id, logChannelId, welcomeChannelId, autoRoleId);

      if (body.social && typeof body.social === 'object') {
        const confCh = safeSnowflake(body.social.confessionChannelId);
        const revCh = safeSnowflake(body.social.confessionReviewChannelId);
        const tinderCh = safeSnowflake(body.social.tinderChannelId);
        const matchCat = safeSnowflake(body.social.datingMatchCategoryId);
        try {
          db.prepare(`
            INSERT INTO social_settings (guildId, confessionChannelId, confessionReviewChannelId, tinderChannelId, datingMatchCategoryId)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(guildId) DO UPDATE SET
              confessionChannelId = excluded.confessionChannelId,
              confessionReviewChannelId = excluded.confessionReviewChannelId,
              tinderChannelId = excluded.tinderChannelId,
              datingMatchCategoryId = excluded.datingMatchCategoryId
          `).run(guild.id, confCh, revCh, tinderCh, matchCat);
        } catch {
          db.prepare(`
            INSERT INTO social_settings (guildId, confessionChannelId, tinderChannelId)
            VALUES (?, ?, ?)
            ON CONFLICT(guildId) DO UPDATE SET
              confessionChannelId = excluded.confessionChannelId,
              tinderChannelId = excluded.tinderChannelId
          `).run(guild.id, confCh, tinderCh);
        }
      }

      if (body.updateChannelId && safeSnowflake(body.updateChannelId)) {
        updateAnnouncer.setUpdateChannelId(body.updateChannelId);
      }

      safety.audit(guild.id, admin.userId, 'panel.settings', guild.id, `Cập nhật cấu hình kênh/role qua Web Panel (${admin.username})`);
      sendJson(req, res, 200, { ok: true, message: 'Đã lưu cấu hình máy chủ thành công!' });
      return true;
    }

    // 11. POST /api/manage/guild/:guildId/antinuke
    if (req.method === 'POST' && action === 'antinuke') {
      const body = await readJsonBody(req);
      const clamp = (v, min, max, fb) => {
        const n = Number.parseInt(v, 10);
        return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fb;
      };
      const saved = antinuke.saveAntiNukeSettings(guild.id, {
        enabled: body.enabled ? 1 : 0,
        mode: body.mode === 'report' ? 'report' : 'enforce',
        logChannelId: safeSnowflake(body.logChannelId) || antinuke.DEFAULT_ANTINUKE_LOG_CHANNEL_ID,
        channelDeleteLimit: clamp(body.channelDeleteLimit, 1, 20, 5),
        roleDeleteLimit: clamp(body.roleDeleteLimit, 1, 20, 3),
        banLimit: clamp(body.banLimit, 1, 20, 5),
        kickLimit: clamp(body.kickLimit, 1, 20, 5),
        windowSeconds: clamp(body.windowSeconds, 10, 600, 60),
        dmOwner: body.dmOwner ? 1 : 0
      });
      safety.audit(guild.id, admin.userId, 'panel.antinuke', guild.id, `enabled=${saved.enabled} mode=${saved.mode}`);
      sendJson(req, res, 200, { ok: true, message: 'Đã cập nhật cấu hình Anti-Nuke!', settings: saved });
      return true;
    }

    // 12. POST /api/manage/guild/:guildId/modules
    if (req.method === 'POST' && action === 'modules') {
      const body = await readJsonBody(req);
      const modId = String(body.module || '').trim();
      const allowed = MANAGED_MODULES.some((m) => m.id === modId);
      if (!allowed) {
        sendJson(req, res, 400, { ok: false, message: 'Module không hợp lệ.' });
        return true;
      }
      if (body.paused) {
        safety.pauseModule(guild.id, modId, String(body.reason || 'Tạm dừng từ Web Panel').slice(0, 180), admin.userId);
      } else {
        safety.resumeModule(guild.id, modId, admin.userId);
      }
      sendJson(req, res, 200, { ok: true, message: body.paused ? `Đã tạm dừng module "${modId}".` : `Đã mở lại module "${modId}".` });
      return true;
    }

    // 13. POST /api/manage/guild/:guildId/send
    if (req.method === 'POST' && action === 'send') {
      const body = await readJsonBody(req);
      const chId = safeSnowflake(body.channelId);
      const channel = chId && (guild.channels.cache.get(chId) || await guild.channels.fetch(chId).catch(() => null));
      if (!channel || !channel.isTextBased?.()) {
        sendJson(req, res, 404, { ok: false, message: 'Không tìm thấy kênh văn bản đích.' });
        return true;
      }

      const content = String(body.content || '').trim().slice(0, 1900);
      const useEmbed = Boolean(body.useEmbed);
      const pingRole = safeSnowflake(body.pingRoleId);
      const pingType = ['@here', '@everyone'].includes(body.ping) ? body.ping : '';
      const pingPrefix = [pingType, pingRole ? `<@&${pingRole}>` : ''].filter(Boolean).join(' ');

      const payload = {
        allowedMentions: {
          parse: pingType ? ['everyone', 'roles'] : ['roles'],
          roles: pingRole ? [pingRole] : []
        }
      };

      const finalContent = [pingPrefix, content].filter(Boolean).join('\n');
      if (finalContent) payload.content = finalContent;

      if (useEmbed) {
        const title = String(body.embedTitle || '').trim().slice(0, 256);
        const desc = String(body.embedDescription || '').trim().slice(0, 3800);
        const footer = String(body.embedFooter || '').trim().slice(0, 200);
        const image = String(body.embedImage || '').trim();
        if (!title && !desc) {
          sendJson(req, res, 400, { ok: false, message: 'Embed cần có tiêu đề hoặc nội dung mô tả.' });
          return true;
        }
        const embed = new EmbedBuilder()
          .setColor(parseColor(body.embedColor, 0xa855f7))
          .setTimestamp();
        if (title) embed.setTitle(title);
        if (desc) embed.setDescription(desc);
        if (footer) embed.setFooter({ text: footer });
        if (/^https?:\/\/\S+$/i.test(image)) embed.setImage(image);
        payload.embeds = [embed];
      }

      if (!payload.content && !payload.embeds) {
        sendJson(req, res, 400, { ok: false, message: 'Hãy nhập nội dung tin nhắn hoặc Embed.' });
        return true;
      }

      const sent = await channel.send(payload);
      safety.audit(guild.id, admin.userId, 'panel.send', channel.id, `Gửi tin nhắn từ Web Panel (${admin.username})`);
      sendJson(req, res, 200, { ok: true, message: `Đã gửi tin nhắn vào #${channel.name}!`, messageId: sent.id, url: sent.url });
      return true;
    }

    // 14. GET /api/manage/guild/:guildId/members
    if (req.method === 'GET' && action === 'members') {
      const urlObj = new URL(req.url, 'http://localhost');
      const q = String(urlObj.searchParams.get('q') || '').trim();
      let list = [];

      if (q && /^\d{17,22}$/.test(q)) {
        const one = guild.members.cache.get(q) || await guild.members.fetch(q).catch(() => null);
        if (one) list = [one];
      } else if (q && typeof guild.members.search === 'function') {
        const found = await guild.members.search({ query: q, limit: 20 }).catch(() => null);
        if (found) list = [...found.values()];
      }

      if (!list.length) {
        const lower = q.toLowerCase();
        list = [...guild.members.cache.values()]
          .filter((m) => !lower || m.user.username.toLowerCase().includes(lower) || (m.displayName || '').toLowerCase().includes(lower) || m.id.includes(lower))
          .slice(0, 25);
      }

      const items = list.slice(0, 25).map((m) => {
        const coins = economy.getWallet(guild.id, m.id)?.balance || 0;
        const vndWallet = vndTiers.getVndWallet(guild.id, m.id);
        const warns = management.activeWarnCount(guild.id, m.id);
        return {
          id: m.id,
          username: m.user.username,
          displayName: m.displayName || m.user.username,
          bot: Boolean(m.user.bot),
          avatar: typeof m.displayAvatarURL === 'function' ? m.displayAvatarURL({ size: 128 }) : null,
          joinedAt: m.joinedTimestamp || null,
          timedOutUntil: m.communicationDisabledUntilTimestamp && m.communicationDisabledUntilTimestamp > Date.now()
            ? m.communicationDisabledUntilTimestamp
            : null,
          roles: [...(m.roles?.cache?.values() || [])]
            .filter((r) => r.id !== guild.id)
            .sort((a, b) => b.position - a.position)
            .slice(0, 8)
            .map((r) => ({ id: r.id, name: r.name, color: r.hexColor })),
          warnings: warns,
          coins,
          vnd: vndWallet?.balanceVnd || 0,
          tier: vndTiers.getTierForAmount(vndWallet?.balanceVnd || 0)?.name || 'Chưa có hạng'
        };
      });

      sendJson(req, res, 200, { ok: true, members: items });
      return true;
    }

    // 15. POST /api/manage/guild/:guildId/moderate
    if (req.method === 'POST' && action === 'moderate') {
      const body = await readJsonBody(req);
      const userId = safeSnowflake(body.userId);
      const op = String(body.action || '').trim();
      const reason = String(body.reason || `Thao tác từ Web Panel bởi ${admin.username}`).trim().slice(0, 300);

      if (!userId) {
        sendJson(req, res, 400, { ok: false, message: 'ID thành viên không hợp lệ.' });
        return true;
      }

      const member = guild.members.cache.get(userId) || await guild.members.fetch(userId).catch(() => null);
      const protectedPunish = ['timeout', 'kick', 'ban'].includes(op);
      if (protectedPunish && (userId === guild.ownerId || userId === antinuke.ANTINUKE_OWNER_ID || userId === client.user?.id)) {
        sendJson(req, res, 403, { ok: false, message: 'Không thể áp dụng hình phạt lên chủ server hoặc chính bot.' });
        return true;
      }

      if (op === 'warn') {
        const caseId = management.addCase(guild.id, userId, admin.userId, 'warn', reason);
        db.prepare('INSERT INTO warnings (guildId, userId, moderatorId, reason, createdAt) VALUES (?, ?, ?, ?, ?)')
          .run(guild.id, userId, admin.userId, reason, Date.now());
        safety.audit(guild.id, admin.userId, 'panel.warn', userId, reason);
        sendJson(req, res, 200, { ok: true, message: `Đã cảnh cáo thành viên (Case #${caseId}).` });
        return true;
      }

      if (op === 'timeout') {
        if (!member) { sendJson(req, res, 404, { ok: false, message: 'Không tìm thấy thành viên trong server.' }); return true; }
        const minutes = Math.min(10080, Math.max(1, Number.parseInt(body.minutes, 10) || 10));
        await member.timeout(minutes * 60_000, reason);
        management.addCase(guild.id, userId, admin.userId, 'timeout', reason, minutes * 60_000);
        safety.audit(guild.id, admin.userId, 'panel.timeout', userId, `${minutes} phút — ${reason}`);
        sendJson(req, res, 200, { ok: true, message: `Đã timeout ${member.displayName} trong ${minutes} phút.` });
        return true;
      }

      if (op === 'untimeout') {
        if (!member) { sendJson(req, res, 404, { ok: false, message: 'Không tìm thấy thành viên.' }); return true; }
        await member.timeout(null, reason);
        safety.audit(guild.id, admin.userId, 'panel.untimeout', userId, reason);
        sendJson(req, res, 200, { ok: true, message: `Đã gỡ timeout cho ${member.displayName}.` });
        return true;
      }

      if (op === 'kick') {
        if (!member) { sendJson(req, res, 404, { ok: false, message: 'Không tìm thấy thành viên.' }); return true; }
        await member.kick(reason);
        management.addCase(guild.id, userId, admin.userId, 'kick', reason);
        safety.audit(guild.id, admin.userId, 'panel.kick', userId, reason);
        sendJson(req, res, 200, { ok: true, message: `Đã kick ${member.displayName} khỏi máy chủ.` });
        return true;
      }

      if (op === 'ban') {
        await guild.members.ban(userId, { reason });
        management.addCase(guild.id, userId, admin.userId, 'ban', reason);
        safety.audit(guild.id, admin.userId, 'panel.ban', userId, reason);
        sendJson(req, res, 200, { ok: true, message: `Đã ban tài khoản ${userId}.` });
        return true;
      }

      if (op === 'add_role' || op === 'remove_role') {
        if (!member) { sendJson(req, res, 404, { ok: false, message: 'Không tìm thấy thành viên.' }); return true; }
        const roleId = safeSnowflake(body.roleId);
        const role = roleId && guild.roles.cache.get(roleId);
        if (!role) { sendJson(req, res, 404, { ok: false, message: 'Không tìm thấy role đã chọn.' }); return true; }
        if (op === 'add_role') await member.roles.add(role, reason);
        else await member.roles.remove(role, reason);
        safety.audit(guild.id, admin.userId, `panel.${op}`, userId, `role=${role.name}`);
        sendJson(req, res, 200, { ok: true, message: op === 'add_role' ? `Đã cấp role @${role.name}.` : `Đã gỡ role @${role.name}.` });
        return true;
      }

      if (op === 'adjust_coins') {
        const amount = Number.parseInt(body.amount, 10);
        if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > 10_000_000) {
          sendJson(req, res, 400, { ok: false, message: 'Số lượng Coin không hợp lệ.' });
          return true;
        }
        const r = amount > 0
          ? economy.addCoins(guild.id, userId, amount, 'panel', reason)
          : economy.spendCoins(guild.id, userId, Math.abs(amount), 'panel', reason);
        if (!r.ok) {
          sendJson(req, res, 400, { ok: false, message: 'Số dư Coin hiện tại không đủ để trừ.' });
          return true;
        }
        safety.audit(guild.id, admin.userId, 'panel.coins', userId, `${amount > 0 ? '+' : ''}${amount} Coin (${reason})`);
        sendJson(req, res, 200, { ok: true, balance: r.balance, message: `Đã cập nhật ví Coin (${amount > 0 ? '+' : ''}${amount}) -> số dư mới: ${r.balance}.` });
        return true;
      }

      if (op === 'adjust_vnd') {
        const amount = Number.parseInt(body.amount, 10);
        if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > 500_000_000) {
          sendJson(req, res, 400, { ok: false, message: 'Số tiền VNĐ không hợp lệ.' });
          return true;
        }
        const r = amount > 0
          ? vndTiers.addVnd(guild.id, userId, amount, { actorId: admin.userId, reason, serviceName: 'Web Panel' })
          : vndTiers.deductVnd(guild.id, userId, Math.abs(amount), { actorId: admin.userId, reason });
        if (!r.ok) {
          sendJson(req, res, 400, { ok: false, message: 'Không thể cập nhật số dư VNĐ.' });
          return true;
        }
        let syncedRole = null;
        if (member) {
          const syncRes = await vndTiers.syncBuyerRoles(guild, userId).catch(() => null);
          syncedRole = syncRes?.tier?.name || null;
        }
        safety.audit(guild.id, admin.userId, 'panel.vnd', userId, `${amount > 0 ? '+' : ''}${amount}đ (${reason})`);
        sendJson(req, res, 200, {
          ok: true,
          balanceVnd: r.wallet?.balanceVnd || 0,
          tier: syncedRole,
          message: `Đã cập nhật VNĐ (${amount > 0 ? '+' : ''}${vndTiers.formatVndShort(amount)})${syncedRole ? ` • Hạng: ${syncedRole}` : ''}!`
        });
        return true;
      }

      sendJson(req, res, 400, { ok: false, message: 'Thao tác không được hỗ trợ.' });
      return true;
    }

    sendJson(req, res, 405, { ok: false, error: 'method_not_allowed' });
    return true;
  } catch (err) {
    const code = err.statusCode || 500;
    sendJson(req, res, code, { ok: false, message: err.message || 'Lỗi xử lý yêu cầu.' });
    return true;
  }
}

module.exports = {
  MANAGED_MODULES,
  handleManageRequest,
  getGuildOverview
};
