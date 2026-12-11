'use strict';

const db = require('../database/db');
const { GZW_COLORS, gzwEmbed } = require('./theme');

const MAX_USER_SAVES = 3.0;
const MAX_GUILD_SAVES = 5.0;
const CLAIM_COOLDOWN_MS = 12 * 60 * 60_000; // 12 giờ nhận +0.5 điểm hồi sinh miễn phí
const CLAIM_AMOUNT = 0.5;
const DONATE_COST = 1.0;
const DONATE_GUILD_GAIN = 0.2;
const TRANSFER_AMOUNT = 1.0;
const TRANSFER_FEE = 0.5;

// Cache channelId -> guildId để messageCreate bỏ qua tức thì các kênh không phải kênh đếm số
const countingChannelCache = new Map();
let cacheLoaded = false;

function ensureCache() {
  if (cacheLoaded) return;
  cacheLoaded = true;
  try {
    const rows = db.prepare('SELECT guildId, channelId FROM counting_settings WHERE channelId IS NOT NULL').all();
    for (const r of rows) {
      if (r.channelId) countingChannelCache.set(r.channelId, r.guildId);
    }
  } catch { /* bỏ qua */ }
}

function round1(n) {
  return Math.round((Number(n) || 0) * 10) / 10;
}

// ==================== SAFE MATH EXPRESSION EVALUATOR (NO eval/Function) ====================

function tokenizeMath(input) {
  const s = String(input || '').trim();
  if (!s || s.length > 120) return null;
  const tokens = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) { i += 1; continue; }
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      let dots = 0;
      while (i < s.length && /[0-9.]/.test(s[i])) {
        if (s[i] === '.') dots += 1;
        if (dots > 1) return null;
        numStr += s[i];
        i += 1;
      }
      const val = Number(numStr);
      if (!Number.isFinite(val)) return null;
      tokens.push({ type: 'num', value: val });
      continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      let id = '';
      while (i < s.length && /[a-zA-Z]/.test(s[i])) { id += s[i]; i += 1; }
      const lower = id.toLowerCase();
      if (lower === 'pi') tokens.push({ type: 'num', value: Math.PI });
      else if (lower === 'e') tokens.push({ type: 'num', value: Math.E });
      else if (['sqrt', 'abs', 'floor', 'ceil', 'round'].includes(lower)) {
        tokens.push({ type: 'fn', value: lower });
      } else {
        return null;
      }
      continue;
    }
    if ('+-*/%^()'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i += 1;
      continue;
    }
    // Ký tự x / × / ÷ hỗ trợ viết toán thân thiện
    if (ch === '×') { tokens.push({ type: 'op', value: '*' }); i += 1; continue; }
    if (ch === '÷') { tokens.push({ type: 'op', value: '/' }); i += 1; continue; }
    return null;
  }
  return tokens.length ? tokens : null;
}

function evaluateMath(input) {
  const tokens = tokenizeMath(input);
  if (!tokens) return null;
  let pos = 0;
  let depth = 0;

  const peek = () => tokens[pos] || null;
  const consume = () => tokens[pos++] || null;

  function parseExpr() {
    let left = parseTerm();
    if (left === null) return null;
    while (peek()?.type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const right = parseTerm();
      if (right === null) return null;
      left = op === '+' ? left + right : left - right;
    }
    return Number.isFinite(left) ? left : null;
  }

  function parseTerm() {
    let left = parsePower();
    if (left === null) return null;
    while (peek()?.type === 'op' && ['*', '/', '%'].includes(peek().value)) {
      const op = consume().value;
      const right = parsePower();
      if (right === null) return null;
      if ((op === '/' || op === '%') && right === 0) return null;
      if (op === '*') left *= right;
      else if (op === '/') left /= right;
      else left %= right;
    }
    return Number.isFinite(left) ? left : null;
  }

  function parsePower() {
    const base = parseUnary();
    if (base === null) return null;
    if (peek()?.type === 'op' && peek().value === '^') {
      consume();
      const exp = parsePower();
      if (exp === null || Math.abs(exp) > 100) return null;
      const res = Math.pow(base, exp);
      return Number.isFinite(res) ? res : null;
    }
    return base;
  }

  function parseUnary() {
    if (peek()?.type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const val = parseUnary();
      if (val === null) return null;
      return op === '-' ? -val : val;
    }
    return parsePrimary();
  }

  function parsePrimary() {
    const tok = peek();
    if (!tok) return null;
    if (tok.type === 'num') {
      consume();
      return tok.value;
    }
    if (tok.type === 'fn') {
      const fn = consume().value;
      if (peek()?.type !== 'op' || peek().value !== '(') return null;
      consume();
      depth += 1;
      if (depth > 20) return null;
      const arg = parseExpr();
      depth -= 1;
      if (arg === null || peek()?.type !== 'op' || peek().value !== ')') return null;
      consume();
      if (fn === 'sqrt') return arg >= 0 ? Math.sqrt(arg) : null;
      if (fn === 'abs') return Math.abs(arg);
      if (fn === 'floor') return Math.floor(arg);
      if (fn === 'ceil') return Math.ceil(arg);
      if (fn === 'round') return Math.round(arg);
      return null;
    }
    if (tok.type === 'op' && tok.value === '(') {
      consume();
      depth += 1;
      if (depth > 20) return null;
      const val = parseExpr();
      depth -= 1;
      if (val === null || peek()?.type !== 'op' || peek().value !== ')') return null;
      consume();
      return val;
    }
    return null;
  }

  const result = parseExpr();
  if (result === null || pos !== tokens.length || !Number.isFinite(result)) return null;
  return result;
}

/**
 * Phân tích tin nhắn đếm số:
 * - Nếu là số nguyên thuần (vd: "1", "42") -> trả về số đó.
 * - Nếu mathsEnabled = true và là biểu thức toán học hợp lệ cho ra số nguyên (vd: "24-12", "100-98") -> trả về số nguyên đó.
 * - Các câu chat thường (":))", "hello") -> trả về null (bỏ qua).
 */
function parseCountInput(content, mathsEnabled = true) {
  const raw = String(content || '').trim();
  if (!raw || raw.length > 100) return null;

  // Số nguyên thuần
  if (/^\d+$/.test(raw)) {
    const n = Number(raw);
    return Number.isSafeInteger(n) ? n : null;
  }

  if (!mathsEnabled) return null;
  // Phải chứa ít nhất 1 chữ số để tránh "e" hoặc "pi" đơn lẻ bị coi là đếm số
  if (!/\d/.test(raw)) return null;

  const val = evaluateMath(raw);
  if (val === null || !Number.isFinite(val)) return null;
  const rounded = Math.round(val);
  if (Math.abs(val - rounded) > 1e-9) return null;
  if (!Number.isSafeInteger(rounded) || rounded < 0) return null;
  return rounded;
}

// ==================== DB CRUD ====================

function getSettings(guildId) {
  const row = db.prepare('SELECT * FROM counting_settings WHERE guildId = ?').get(guildId);
  if (!row) {
    return {
      guildId,
      channelId: null,
      currentCount: 0,
      highScore: 0,
      highScoreAt: 0,
      totalCounts: 0,
      lastUserId: null,
      lastMessageId: null,
      guildSaves: 0,
      mathsEnabled: true,
      oneByOne: true,
      resetOnFail: true,
      failRoleId: null,
      failRoleMinutes: 0,
      updatedAt: 0
    };
  }
  return {
    guildId: row.guildId,
    channelId: row.channelId || null,
    currentCount: Number(row.currentCount) || 0,
    highScore: Number(row.highScore) || 0,
    highScoreAt: Number(row.highScoreAt) || 0,
    totalCounts: Number(row.totalCounts) || 0,
    lastUserId: row.lastUserId || null,
    lastMessageId: row.lastMessageId || null,
    guildSaves: round1(row.guildSaves),
    mathsEnabled: Boolean(row.mathsEnabled),
    oneByOne: Boolean(row.oneByOne),
    resetOnFail: Boolean(row.resetOnFail),
    failRoleId: row.failRoleId || null,
    failRoleMinutes: Number(row.failRoleMinutes) || 0,
    updatedAt: Number(row.updatedAt) || 0
  };
}

function saveSettings(guildId, patch = {}) {
  ensureCache();
  const cur = getSettings(guildId);
  const next = {
    channelId: patch.channelId !== undefined ? patch.channelId : cur.channelId,
    currentCount: patch.currentCount !== undefined ? Number(patch.currentCount) || 0 : cur.currentCount,
    highScore: patch.highScore !== undefined ? Number(patch.highScore) || 0 : cur.highScore,
    highScoreAt: patch.highScoreAt !== undefined ? Number(patch.highScoreAt) || 0 : cur.highScoreAt,
    totalCounts: patch.totalCounts !== undefined ? Number(patch.totalCounts) || 0 : cur.totalCounts,
    lastUserId: patch.lastUserId !== undefined ? patch.lastUserId : cur.lastUserId,
    lastMessageId: patch.lastMessageId !== undefined ? patch.lastMessageId : cur.lastMessageId,
    guildSaves: patch.guildSaves !== undefined ? Math.max(0, Math.min(MAX_GUILD_SAVES, round1(patch.guildSaves))) : cur.guildSaves,
    mathsEnabled: patch.mathsEnabled !== undefined ? Boolean(patch.mathsEnabled) : cur.mathsEnabled,
    oneByOne: patch.oneByOne !== undefined ? Boolean(patch.oneByOne) : cur.oneByOne,
    resetOnFail: patch.resetOnFail !== undefined ? Boolean(patch.resetOnFail) : cur.resetOnFail,
    failRoleId: patch.failRoleId !== undefined ? patch.failRoleId : cur.failRoleId,
    failRoleMinutes: patch.failRoleMinutes !== undefined ? Math.max(0, Math.min(10080, Number(patch.failRoleMinutes) || 0)) : cur.failRoleMinutes
  };

  if (cur.channelId && cur.channelId !== next.channelId) {
    countingChannelCache.delete(cur.channelId);
  }
  if (next.channelId) {
    countingChannelCache.set(next.channelId, guildId);
  }

  db.prepare(`
    INSERT INTO counting_settings (
      guildId, channelId, currentCount, highScore, highScoreAt, totalCounts,
      lastUserId, lastMessageId, guildSaves, mathsEnabled, oneByOne, resetOnFail,
      failRoleId, failRoleMinutes, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (guildId) DO UPDATE SET
      channelId = excluded.channelId,
      currentCount = excluded.currentCount,
      highScore = excluded.highScore,
      highScoreAt = excluded.highScoreAt,
      totalCounts = excluded.totalCounts,
      lastUserId = excluded.lastUserId,
      lastMessageId = excluded.lastMessageId,
      guildSaves = excluded.guildSaves,
      mathsEnabled = excluded.mathsEnabled,
      oneByOne = excluded.oneByOne,
      resetOnFail = excluded.resetOnFail,
      failRoleId = excluded.failRoleId,
      failRoleMinutes = excluded.failRoleMinutes,
      updatedAt = excluded.updatedAt
  `).run(
    guildId,
    next.channelId,
    next.currentCount,
    next.highScore,
    next.highScoreAt,
    next.totalCounts,
    next.lastUserId,
    next.lastMessageId,
    next.guildSaves,
    next.mathsEnabled ? 1 : 0,
    next.oneByOne ? 1 : 0,
    next.resetOnFail ? 1 : 0,
    next.failRoleId,
    next.failRoleMinutes,
    Date.now()
  );

  return getSettings(guildId);
}

function getUserStats(guildId, userId) {
  const row = db.prepare('SELECT * FROM counting_users WHERE guildId = ? AND userId = ?').get(guildId, userId);
  if (!row) {
    return {
      guildId,
      userId,
      correctCounts: 0,
      wrongCounts: 0,
      saves: 0,
      lastClaimAt: 0,
      bestCount: 0,
      updatedAt: 0
    };
  }
  return {
    guildId: row.guildId,
    userId: row.userId,
    correctCounts: Number(row.correctCounts) || 0,
    wrongCounts: Number(row.wrongCounts) || 0,
    saves: round1(row.saves),
    lastClaimAt: Number(row.lastClaimAt) || 0,
    bestCount: Number(row.bestCount) || 0,
    updatedAt: Number(row.updatedAt) || 0
  };
}

function saveUserStats(guildId, userId, patch = {}) {
  const cur = getUserStats(guildId, userId);
  const next = {
    correctCounts: patch.correctCounts !== undefined ? Number(patch.correctCounts) || 0 : cur.correctCounts,
    wrongCounts: patch.wrongCounts !== undefined ? Number(patch.wrongCounts) || 0 : cur.wrongCounts,
    saves: patch.saves !== undefined ? Math.max(0, Math.min(MAX_USER_SAVES, round1(patch.saves))) : cur.saves,
    lastClaimAt: patch.lastClaimAt !== undefined ? Number(patch.lastClaimAt) || 0 : cur.lastClaimAt,
    bestCount: patch.bestCount !== undefined ? Number(patch.bestCount) || 0 : cur.bestCount
  };
  db.prepare(`
    INSERT INTO counting_users (guildId, userId, correctCounts, wrongCounts, saves, lastClaimAt, bestCount, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (guildId, userId) DO UPDATE SET
      correctCounts = excluded.correctCounts,
      wrongCounts = excluded.wrongCounts,
      saves = excluded.saves,
      lastClaimAt = excluded.lastClaimAt,
      bestCount = excluded.bestCount,
      updatedAt = excluded.updatedAt
  `).run(
    guildId,
    userId,
    next.correctCounts,
    next.wrongCounts,
    next.saves,
    next.lastClaimAt,
    next.bestCount,
    Date.now()
  );
  return getUserStats(guildId, userId);
}

function claimDailySave(guildId, userId) {
  const now = Date.now();
  const cur = getUserStats(guildId, userId);
  if (cur.saves >= MAX_USER_SAVES) {
    return { ok: false, error: 'MAX_SAVES', saves: cur.saves };
  }
  if (now - cur.lastClaimAt < CLAIM_COOLDOWN_MS) {
    return { ok: false, error: 'COOLDOWN', nextAt: cur.lastClaimAt + CLAIM_COOLDOWN_MS, saves: cur.saves };
  }
  const updated = saveUserStats(guildId, userId, {
    saves: Math.min(MAX_USER_SAVES, round1(cur.saves + CLAIM_AMOUNT)),
    lastClaimAt: now
  });
  return { ok: true, gained: CLAIM_AMOUNT, saves: updated.saves };
}

function donateSave(guildId, userId) {
  const user = getUserStats(guildId, userId);
  const settings = getSettings(guildId);
  if (user.saves < DONATE_COST) {
    return { ok: false, error: 'NOT_ENOUGH_SAVES', saves: user.saves };
  }
  if (settings.guildSaves >= MAX_GUILD_SAVES) {
    return { ok: false, error: 'GUILD_MAX_SAVES', guildSaves: settings.guildSaves };
  }
  const updatedUser = saveUserStats(guildId, userId, { saves: round1(user.saves - DONATE_COST) });
  const updatedGuild = saveSettings(guildId, { guildSaves: round1(settings.guildSaves + DONATE_GUILD_GAIN) });
  return { ok: true, userSaves: updatedUser.saves, guildSaves: updatedGuild.guildSaves, gained: DONATE_GUILD_GAIN };
}

function transferSave(guildId, fromUserId, toUserId) {
  if (fromUserId === toUserId) return { ok: false, error: 'SELF' };
  const sender = getUserStats(guildId, fromUserId);
  const receiver = getUserStats(guildId, toUserId);
  const totalCost = round1(TRANSFER_AMOUNT + TRANSFER_FEE);
  if (sender.saves < totalCost) {
    return { ok: false, error: 'NOT_ENOUGH_SAVES', required: totalCost, saves: sender.saves };
  }
  if (receiver.saves >= MAX_USER_SAVES) {
    return { ok: false, error: 'TARGET_MAX_SAVES', targetSaves: receiver.saves };
  }
  const newSender = saveUserStats(guildId, fromUserId, { saves: round1(sender.saves - totalCost) });
  const newReceiver = saveUserStats(guildId, toUserId, { saves: Math.min(MAX_USER_SAVES, round1(receiver.saves + TRANSFER_AMOUNT)) });
  return { ok: true, senderSaves: newSender.saves, receiverSaves: newReceiver.saves, cost: totalCost };
}

function getServerLeaderboard(guildId, limit = 10) {
  return db.prepare(`
    SELECT * FROM counting_users
    WHERE guildId = ? AND (correctCounts > 0 OR wrongCounts > 0)
    ORDER BY correctCounts DESC, wrongCounts ASC
    LIMIT ?
  `).all(guildId, limit);
}

function getSavesLeaderboard(guildId, limit = 10) {
  return db.prepare(`
    SELECT * FROM counting_users
    WHERE guildId = ? AND saves > 0
    ORDER BY saves DESC, correctCounts DESC
    LIMIT ?
  `).all(guildId, limit);
}

function getHighScoresLeaderboard(limit = 10) {
  return db.prepare(`
    SELECT guildId, currentCount, highScore, totalCounts, guildSaves
    FROM counting_settings
    WHERE highScore > 0
    ORDER BY highScore DESC, currentCount DESC
    LIMIT ?
  `).all(limit);
}

// ==================== MESSAGE HANDLER ====================

async function assignFailRole(member, roleId, durationMinutes) {
  if (!member || !roleId) return;
  try {
    const role = member.guild.roles.cache.get(roleId) || await member.guild.roles.fetch(roleId).catch(() => null);
    if (!role || !role.editable) return;
    await member.roles.add(roleId, 'GZW Counting: làm hỏng chuỗi đếm số').catch(() => {});
    if (durationMinutes > 0) {
      const timer = setTimeout(() => {
        member.roles.remove(roleId, 'GZW Counting: hết thời gian Fail Role').catch(() => {});
      }, durationMinutes * 60_000);
      if (typeof timer.unref === 'function') timer.unref();
    }
  } catch { /* bỏ qua */ }
}

const VALID_COUNT_EMOJIS = new Set(['✅', '💯', '🔥', '🏆']);

function triggerEarlyBackup() {
  try {
    const backup = require('../monitor/backup');
    if (typeof backup.scheduleEarlyBackup === 'function') backup.scheduleEarlyBackup();
  } catch { /* bỏ qua */ }
}

/**
 * Đồng bộ trạng thái Counting từ lịch sử tin nhắn thật trong kênh Discord.
 * Giải quyết triệt để lỗi lệch DB khi bot restart hoặc khôi phục từ bản backup cũ hơn vài phút.
 */
async function syncGuildFromChannel(guild, { beforeMessageId = null } = {}) {
  if (!guild) return { synced: false };
  const settings = getSettings(guild.id);
  if (!settings.channelId) return { synced: false };

  const ch = guild.channels.cache.get(settings.channelId)
    || await guild.channels.fetch(settings.channelId).catch(() => null);
  if (!ch || !ch.isTextBased()) return { synced: false };

  const fetchOpts = { limit: 25 };
  if (beforeMessageId) fetchOpts.before = beforeMessageId;
  const messages = await ch.messages.fetch(fetchOpts).catch(() => null);
  if (!messages || messages.size === 0) return { synced: false };

  const botId = guild.client?.user?.id;
  // Duyệt từ tin mới nhất lùi về cũ hơn để tìm tin đếm hợp lệ gần nhất đã được bot xác nhận (✅/💯/🔥/🏆)
  // hoặc tin phá chuỗi (❌) gần nhất
  const sorted = [...messages.values()].sort((a, b) => b.createdTimestamp - a.createdTimestamp);
  for (const msg of sorted) {
    if (msg.author?.bot || msg.system) continue;
    const val = parseCountInput(msg.content, settings.mathsEnabled);
    if (val === null) continue;

    // Kiểm tra reaction của chính bot
    let botMarkedFail = false;
    let botMarkedValid = false;
    for (const r of msg.reactions.cache.values()) {
      const name = r.emoji?.name;
      if (name === '❌' && (r.me || (botId && r.users?.cache?.has(botId)))) {
        botMarkedFail = true;
        break;
      }
      if (VALID_COUNT_EMOJIS.has(name) && (r.me || (botId && r.users?.cache?.has(botId)))) {
        botMarkedValid = true;
      }
    }

    if (botMarkedFail) {
      // Tin gần nhất bị phá chuỗi -> nếu DB vẫn giữ chuỗi cũ thì reset về 0 cho khớp kênh
      if (settings.resetOnFail && settings.currentCount !== 0 && settings.lastMessageId !== msg.id) {
        saveSettings(guild.id, { currentCount: 0, lastUserId: null, lastMessageId: msg.id });
        return { synced: true, count: 0, lastUserId: null };
      }
      return { synced: false };
    }

    if (botMarkedValid) {
      if (settings.currentCount !== val || settings.lastUserId !== msg.author.id || settings.lastMessageId !== msg.id) {
        saveSettings(guild.id, {
          currentCount: val,
          highScore: Math.max(settings.highScore, val),
          lastUserId: msg.author.id,
          lastMessageId: msg.id
        });
        return { synced: true, count: val, lastUserId: msg.author.id };
      }
      return { synced: false };
    }
  }
  return { synced: false };
}

async function syncOnBoot(client) {
  if (!client?.guilds?.cache) return 0;
  ensureCache();
  let synced = 0;
  const rows = db.prepare('SELECT guildId FROM counting_settings WHERE channelId IS NOT NULL').all();
  for (const row of rows) {
    const guild = client.guilds.cache.get(row.guildId);
    if (!guild) continue;
    const res = await syncGuildFromChannel(guild).catch(() => ({ synced: false }));
    if (res.synced) synced += 1;
  }
  return synced;
}

async function handleMessage(message) {
  if (!message || !message.guild || message.author?.bot || message.system) return false;
  ensureCache();
  if (!countingChannelCache.has(message.channelId)) return false;

  const guildId = message.guild.id;
  let settings = getSettings(guildId);
  if (!settings.channelId || settings.channelId !== message.channelId) {
    countingChannelCache.delete(message.channelId);
    return false;
  }

  const parsed = parseCountInput(message.content, settings.mathsEnabled);
  if (parsed === null) return false;

  const userId = message.author.id;
  const userStats = getUserStats(guildId, userId);
  let expected = settings.currentCount + 1;

  // Trước khi báo lỗi (đếm 2 lần liền hoặc sai số), tự đồng bộ lại với kênh thật 1 lần để chống lệch DB sau restart!
  const wouldFail = (settings.oneByOne && settings.lastUserId === userId && settings.currentCount > 0)
    || (parsed !== expected);
  if (wouldFail) {
    const resync = await syncGuildFromChannel(message.guild, { beforeMessageId: message.id }).catch(() => ({ synced: false }));
    if (resync.synced) {
      settings = getSettings(guildId);
      expected = settings.currentCount + 1;
    }
  }

  // Kiểm tra lỗi: đếm 2 lần liên tiếp hoặc sai số
  let failReason = null;
  if (settings.oneByOne && settings.lastUserId === userId && settings.currentCount > 0) {
    failReason = 'Một người không thể đếm 2 số liên tiếp!';
  } else if (parsed !== expected) {
    failReason = `Đếm sai số (số đúng là **${expected}**).`;
  }

  if (failReason) {
    // Nếu đang ở chuỗi > 0, thử dùng Điểm hồi sinh (cá nhân trước -> quỹ server sau)
    if (settings.currentCount > 0) {
      if (userStats.saves >= 1.0) {
        const nextUser = saveUserStats(guildId, userId, {
          saves: round1(userStats.saves - 1.0),
          wrongCounts: userStats.wrongCounts + 1
        });
        await message.react('⚠️').catch(() => {});
        const saveEmbed = gzwEmbed(message.client, {
          color: GZW_COLORS.warning,
          section: 'GZW Counting • Điểm Hồi Sinh',
          description: [
            `⚠️ <@${userId}> đã mắc lỗi (${failReason}) nhưng **1 Điểm hồi sinh cá nhân** đã cứu chuỗi thành công!`,
            `> 🔥 **Chuỗi hiện tại vẫn giữ ở số \`${settings.currentCount}\`** · Số tiếp theo là **\`${expected}\`**`,
            `> 💎 Điểm hồi sinh cá nhân còn lại: **\`${nextUser.saves}/${MAX_USER_SAVES}\`**`
          ].join('\n')
        });
        await message.reply({ embeds: [saveEmbed], allowedMentions: { repliedUser: true } }).catch(() => {});
        return true;
      }

      if (settings.guildSaves >= 1.0) {
        saveUserStats(guildId, userId, { wrongCounts: userStats.wrongCounts + 1 });
        const nextGuild = saveSettings(guildId, { guildSaves: round1(settings.guildSaves - 1.0) });
        await message.react('🛡️').catch(() => {});
        const guildSaveEmbed = gzwEmbed(message.client, {
          color: GZW_COLORS.info,
          section: 'GZW Counting • Hồi Sinh Server',
          description: [
            `🛡️ <@${userId}> đã mắc lỗi (${failReason}) nhưng **1 Điểm hồi sinh của Server** đã cứu chuỗi thành công!`,
            `> 🔥 **Chuỗi hiện tại vẫn giữ ở số \`${settings.currentCount}\`** · Số tiếp theo là **\`${expected}\`**`,
            `> 🏛️ Điểm hồi sinh Server còn lại: **\`${nextGuild.guildSaves}/${MAX_GUILD_SAVES}\`**`
          ].join('\n')
        });
        await message.reply({ embeds: [guildSaveEmbed], allowedMentions: { repliedUser: true } }).catch(() => {});
        return true;
      }
    }

    // Không có điểm hồi sinh -> phá chuỗi!
    await message.react('❌').catch(() => {});
    saveUserStats(guildId, userId, { wrongCounts: userStats.wrongCounts + 1 });

    if (settings.resetOnFail) {
      const brokenAt = settings.currentCount;
      saveSettings(guildId, {
        currentCount: 0,
        lastUserId: null,
        lastMessageId: null
      });
      if (settings.failRoleId) {
        assignFailRole(message.member, settings.failRoleId, settings.failRoleMinutes).catch(() => {});
      }
      const failEmbed = gzwEmbed(message.client, {
        color: GZW_COLORS.danger,
        section: 'GZW Counting • Phá Chuỗi!',
        description: [
          `💥 <@${userId}> **ĐÃ PHÁ CHUỖI Ở SỐ ${brokenAt}!!** Số tiếp theo là **1**. ${failReason}`,
          '',
          `> 🏆 Kỷ lục cao nhất server: **\`${settings.highScore}\`**`,
          '> 💡 Dùng `/arcade count claim` để nhận **Điểm hồi sinh** miễn phí mỗi 12 giờ, tránh mất chuỗi lần sau!'
        ].join('\n')
      });
      await message.reply({ embeds: [failEmbed], allowedMentions: { repliedUser: true } }).catch(() => {});
    } else {
      await message.reply({
        content: `❌ ${failReason} Số tiếp theo vẫn là **${expected}** *(chế độ không reset chuỗi)*.`,
        allowedMentions: { repliedUser: true }
      }).catch(() => {});
    }
    return true;
  }

  // Đếm đúng!
  const newCount = expected;
  const isNewRecord = newCount > settings.highScore;
  saveSettings(guildId, {
    currentCount: newCount,
    highScore: isNewRecord ? newCount : settings.highScore,
    highScoreAt: isNewRecord ? Date.now() : settings.highScoreAt,
    totalCounts: settings.totalCounts + 1,
    lastUserId: userId,
    lastMessageId: message.id
  });
  saveUserStats(guildId, userId, {
    correctCounts: userStats.correctCounts + 1,
    bestCount: Math.max(userStats.bestCount, newCount)
  });

  const reactEmoji = newCount === 100
    ? '💯'
    : newCount % 500 === 0
      ? '🔥'
      : isNewRecord && newCount >= 10
        ? '🏆'
        : '✅';
  await message.react(reactEmoji).catch(() => {});
  triggerEarlyBackup();

  // Chúc mừng các cột mốc tròn 100
  if (newCount > 0 && newCount % 100 === 0) {
    const milestoneEmbed = gzwEmbed(message.client, {
      color: GZW_COLORS.success,
      section: 'GZW Counting • Cột Mốc Mới!',
      title: `🎉 Chúc mừng server đạt mốc ${newCount.toLocaleString('vi-VN')}!`,
      description: `Người chạm mốc: <@${userId}> · Kỷ lục hiện tại: **\`${Math.max(newCount, settings.highScore)}\`** 🔥`
    });
    await message.channel.send({ embeds: [milestoneEmbed] }).catch(() => {});
  }

  return true;
}

// ==================== GZW UI BUILDERS ====================

function buildHelpEmbed(client) {
  return gzwEmbed(client, {
    color: GZW_COLORS.primary,
    section: 'GZW Counting • Hướng Dẫn Đếm Số',
    title: '🔢 Hệ Thống Đếm Số GZW Counting',
    thumbnail: true,
    description: [
      '**📋 Luật chơi:**',
      '• Bắt đầu từ **1** và tăng dần từng số một trong kênh đếm số.',
      '• Một người **không thể đếm 2 số liên tiếp** (cần đồng đội đếm xen kẽ).',
      '• Hỗ trợ **biểu thức toán học** (vd: `100-98`, `24-12`, `(3+2)*4`, `sqrt(81)`).',
      '• Nếu đếm sai mà có **Điểm hồi sinh**, hệ thống tự cứu chuỗi không bị reset về 1!',
      '',
      '**💎 Điểm hồi sinh (Saves):**',
      '• `/arcade count claim` — Nhận miễn phí **+0.5** Điểm hồi sinh mỗi 12 giờ (tối đa `3.0`).',
      '• `/arcade count donate` — Ủng hộ `1.0` điểm cá nhân → cộng **`+0.2`** vào quỹ Server (tối đa `5.0`).',
      '• `/arcade count transfer @user` — Tặng `1.0` điểm cho bạn bè (phí `0.5`).',
      '',
      '**📊 Thống kê & Công cụ:**',
      '• `/arcade count server` — Thông tin chuỗi hiện tại, kỷ lục & quỹ hồi sinh server.',
      '• `/arcade count user [@user]` — Xem số lần đếm đúng/sai, tỷ lệ chính xác & điểm hồi sinh.',
      '• `/arcade count top` — Bảng xếp hạng Top người đếm, Top kỷ lục & Top hồi sinh.',
      '• `/arcade count calc <biểu-thức>` — Tính nhanh biểu thức toán học.',
      '',
      '**⚙️ Lệnh Quản trị (Manage Server):**',
      '• `/arcade count setup` — Chọn kênh đếm số, bật/tắt toán học, đặt Fail Role (+ thời hạn) & luật đếm.',
      '• `/arcade count reset` — Đặt lại chuỗi về 0 hoặc tắt kênh đếm số.'
    ].join('\n'),
    footer: 'GZW Counting • Tích hợp gọn trong /arcade count'
  });
}

function buildServerStatsEmbed(client, guild) {
  const s = getSettings(guild.id);
  const recordTime = s.highScoreAt ? `<t:${Math.floor(s.highScoreAt / 1000)}:R>` : '`Chưa có`';
  return gzwEmbed(client, {
    color: GZW_COLORS.primary,
    section: 'GZW Counting • Thống Kê Máy Chủ',
    title: `🔢 Đếm Số — ${guild.name}`,
    thumbnail: true,
    fields: [
      { name: '📢 Kênh đếm số', value: s.channelId ? `<#${s.channelId}>` : '`Chưa thiết lập`', inline: true },
      { name: '🔥 Chuỗi hiện tại', value: `\`${s.currentCount.toLocaleString('vi-VN')}\` *(tiếp: \`${s.currentCount + 1}\`)*`, inline: true },
      { name: '🏆 Kỷ lục cao nhất', value: `\`${s.highScore.toLocaleString('vi-VN')}\` (${recordTime})`, inline: true },
      { name: '📈 Tổng số lượt đếm', value: `\`${s.totalCounts.toLocaleString('vi-VN')}\``, inline: true },
      { name: '🛡️ Điểm hồi sinh Server', value: `\`${s.guildSaves} / ${MAX_GUILD_SAVES}\``, inline: true },
      { name: '👤 Người đếm gần nhất', value: s.lastUserId ? `<@${s.lastUserId}>` : '`Chưa có`', inline: true },
      { name: '🧮 Biểu thức toán học', value: s.mathsEnabled ? '🟢 Đang bật' : '🔴 Đang tắt', inline: true },
      { name: '🔁 Chặn đếm 2 lần liền', value: s.oneByOne ? '🟢 Đang bật' : '🔴 Đang tắt', inline: true },
      { name: '🎭 Fail Role', value: s.failRoleId ? `<@&${s.failRoleId}>${s.failRoleMinutes ? ` (${s.failRoleMinutes} phút)` : ''}` : '`Không bật`', inline: true }
    ]
  });
}

function buildUserStatsEmbed(client, guild, targetUser) {
  const u = getUserStats(guild.id, targetUser.id);
  const total = u.correctCounts + u.wrongCounts;
  const accuracy = total > 0 ? ((u.correctCounts / total) * 100).toFixed(1) : '100.0';
  return gzwEmbed(client, {
    color: GZW_COLORS.info,
    section: 'GZW Counting • Hồ Sơ Thành Viên',
    title: `📊 Thống kê đếm số — ${targetUser.username}`,
    thumbnail: targetUser.displayAvatarURL?.({ size: 256 }),
    fields: [
      { name: '✅ Đếm đúng', value: `\`${u.correctCounts.toLocaleString('vi-VN')}\``, inline: true },
      { name: '❌ Đếm sai', value: `\`${u.wrongCounts.toLocaleString('vi-VN')}\``, inline: true },
      { name: '🎯 Độ chính xác', value: `\`${accuracy}%\``, inline: true },
      { name: '💎 Điểm hồi sinh', value: `\`${u.saves} / ${MAX_USER_SAVES}\``, inline: true },
      { name: '🏔️ Số cao nhất từng đếm', value: `\`${u.bestCount.toLocaleString('vi-VN')}\``, inline: true }
    ]
  });
}

module.exports = {
  MAX_USER_SAVES,
  MAX_GUILD_SAVES,
  CLAIM_COOLDOWN_MS,
  CLAIM_AMOUNT,
  DONATE_COST,
  DONATE_GUILD_GAIN,
  TRANSFER_AMOUNT,
  TRANSFER_FEE,
  evaluateMath,
  parseCountInput,
  getSettings,
  saveSettings,
  getUserStats,
  saveUserStats,
  claimDailySave,
  donateSave,
  transferSave,
  getServerLeaderboard,
  getSavesLeaderboard,
  getHighScoresLeaderboard,
  syncGuildFromChannel,
  syncOnBoot,
  handleMessage,
  buildHelpEmbed,
  buildServerStatsEmbed,
  buildUserStatsEmbed
};
