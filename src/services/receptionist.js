'use strict';

const db = require('../database/db');
const { GZW_COLORS, gzwEmbed } = require('./theme');

const DEFAULT_RECEPTIONIST_ROLE_ID = '1539505224304037999';
const WELCOME_GATE_CHANNEL_IDS = new Set(['1539496643026747452', '1539497707834572800']);
const RECENT_JOIN_TTL_MS = 15 * 60_000; // 1 mem mới có hiệu lực wlc trong 15 phút kể từ lúc vào

// Nhận diện nhanh các mẫu câu / autoresponder chào mem mới của Lễ Tân (wlc, welcome, chào mem, chào mừng...)
const WELCOME_PATTERN = /(?:^|\s)(?:wlc|wc|welcome|ch[aà]o\s*(?:m[ừu]ng|mem|b[ạa]n\s*m[ớo]i|m[ọo]i\s*ng[ườu][ờo]i|m[ớo]i)|wb|welc)(?:[\s!.,~❤️✨🐺🎉]|$)/i;

const msgCooldown = new Map();
const recentJoinsByGuild = new Map(); // guildId -> Array<{ userId, joinedAt, welcomedBy: Set<string> }>
let lastResetDateKey = null;
let dailyResetTimer = null;

setInterval(() => {
  const now = Date.now();
  for (const [k, t] of msgCooldown) if (now - t > 30_000) msgCooldown.delete(k);
  for (const [gid, list] of recentJoinsByGuild) {
    const alive = list.filter((x) => now - x.joinedAt <= RECENT_JOIN_TTL_MS);
    if (alive.length) recentJoinsByGuild.set(gid, alive);
    else recentJoinsByGuild.delete(gid);
  }
}, 2 * 60_000).unref();

/**
 * Ghi nhận thành viên mới vừa vào server (chỉ gọi sau khi qua Anti-Nuke & không phải bot).
 * 1 mem mới = tối đa 1 lần tính wlc cho mỗi Lễ Tân trong cửa sổ 15 phút.
 */
function registerNewMemberJoin(member) {
  if (!member?.guild || !member.user || member.user.bot) return false;
  const gid = member.guild.id;
  const now = Date.now();
  const list = (recentJoinsByGuild.get(gid) || []).filter((x) => now - x.joinedAt <= RECENT_JOIN_TTL_MS && x.userId !== member.id);
  list.push({ userId: member.id, joinedAt: now, welcomedBy: new Set() });
  // Giữ tối đa 50 mem mới gần nhất/server để tiết kiệm RAM
  if (list.length > 50) list.splice(0, list.length - 50);
  recentJoinsByGuild.set(gid, list);
  return true;
}

/**
 * Khớp 1 lượt wlc của Lễ Tân với đúng 1 thành viên mới vừa vào server (chưa được Lễ Tân này chào).
 * Nếu KHÔNG có mem mới vào (hoặc Lễ Tân này đã chào hết mem mới rồi) -> trả về null (KHÔNG TÍNH!).
 */
function consumeEligibleNewMemberForWelcome(guildId, receptionistId, mentionedUserIds = []) {
  const now = Date.now();
  const list = (recentJoinsByGuild.get(guildId) || []).filter((x) => now - x.joinedAt <= RECENT_JOIN_TTL_MS);
  if (!list.length) {
    recentJoinsByGuild.delete(guildId);
    return null;
  }
  recentJoinsByGuild.set(guildId, list);

  // Ưu tiên mem mới được tag/reply trực tiếp trước
  if (mentionedUserIds.length) {
    const mentionedSet = new Set(mentionedUserIds);
    for (let i = list.length - 1; i >= 0; i--) {
      const entry = list[i];
      if (mentionedSet.has(entry.userId) && entry.userId !== receptionistId && !entry.welcomedBy.has(receptionistId)) {
        entry.welcomedBy.add(receptionistId);
        return entry.userId;
      }
    }
  }

  // Nếu không tag cụ thể -> khớp với mem mới nhất vừa vào mà Lễ Tân này chưa chào
  for (let i = list.length - 1; i >= 0; i--) {
    const entry = list[i];
    if (entry.userId !== receptionistId && !entry.welcomedBy.has(receptionistId)) {
      entry.welcomedBy.add(receptionistId);
      return entry.userId;
    }
  }

  return null;
}

/**
 * Trả về Unix timestamp (giây) của mốc 23:59:00 hôm nay theo giờ Việt Nam (UTC+7).
 */
function getTodayResetTimestampSec(now = Date.now()) {
  const vnNow = new Date(now + 7 * 3_600_000);
  const resetUtcMs = Date.UTC(
    vnNow.getUTCFullYear(),
    vnNow.getUTCMonth(),
    vnNow.getUTCDate(),
    23 - 7, // 23:59 UTC+7 = 16:59 UTC
    59,
    0,
    0
  );
  return Math.floor(resetUtcMs / 1000);
}

/**
 * Bộ lịch tự động chốt & reset chu kỳ task Lễ Tân vào 23:59 hằng ngày (UTC+7), bắt đầu chu kỳ mới lúc 00:00.
 */
function startDailyResetScheduler() {
  if (dailyResetTimer) clearInterval(dailyResetTimer);
  dailyResetTimer = setInterval(() => {
    const now = Date.now();
    const vn = new Date(now + 7 * 3_600_000);
    const hh = vn.getUTCHours();
    const mm = vn.getUTCMinutes();
    const todayKey = getVnDateKey(now);

    // Đúng 23:59 giờ VN -> chốt ngày & dọn toàn bộ bộ đệm để 00:00 bắt đầu sạch hoàn toàn
    if (hh === 23 && mm === 59 && lastResetDateKey !== todayKey) {
      lastResetDateKey = todayKey;
      recentJoinsByGuild.clear();
      msgCooldown.clear();
      console.log(`🔄 [Ban Lễ Tân] Đã chốt & reset chu kỳ task ngày ${todayKey} lúc 23:59 (bắt đầu chu kỳ mới lúc 00:00).`);
    }
  }, 30_000);
  if (typeof dailyResetTimer.unref === 'function') dailyResetTimer.unref();
}

function getVnDateKey(ts = Date.now()) {
  const d = new Date(ts + 7 * 3_600_000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getDateKeysBack(days = 7) {
  const n = Math.max(1, Math.min(90, Math.floor(Number(days) || 7)));
  const now = Date.now();
  const keys = [];
  for (let i = 0; i < n; i++) {
    keys.push(getVnDateKey(now - i * 86_400_000));
  }
  return keys;
}

function getPeriodKeyForTask(period, ts = Date.now()) {
  if (period === 'once') return 'once';
  const d = new Date(ts + 7 * 3_600_000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  if (period === 'month') return `${y}-${m}`;
  if (period === 'week') {
    const startOfYear = Date.UTC(y, 0, 1);
    const dayOfYear = Math.floor((Date.UTC(y, d.getUTCMonth(), d.getUTCDate()) - startOfYear) / 86_400_000);
    const week = Math.floor(dayOfYear / 7) + 1;
    return `${y}-W${String(week).padStart(2, '0')}`;
  }
  return `${y}-${m}-${day}`;
}

function periodToDays(period) {
  if (period === 'week') return 7;
  if (period === 'month') return 30;
  if (period === 'once') return 90;
  return 1;
}

function periodLabelVi(period) {
  return { day: 'Hằng ngày', week: 'Hằng tuần', month: 'Hằng tháng', once: 'Một lần' }[period] || 'Hằng ngày';
}

function taskTypeLabelVi(taskType) {
  return {
    chat: '💬 Chat tự động',
    wlc: '👋 Chào mem (wlc)',
    reply: '🤝 Hỗ trợ (reply)',
    manual: '📌 Thủ công'
  }[taskType] || '📌 Thủ công';
}

/**
 * Tự động khởi tạo 3 task chuẩn cho Ban Lễ Tân nếu server chưa có task nào.
 */
function ensureDefaultTasks(guildId) {
  const cnt = db.prepare('SELECT COUNT(*) AS cnt FROM receptionist_tasks WHERE guildId = ? AND active = 1').get(guildId)?.cnt || 0;
  if (cnt > 0) return;
  const s = getSettings(guildId);
  const now = Date.now();
  const ins = db.prepare(`
    INSERT INTO receptionist_tasks (guildId, title, taskType, targetCount, period, active, createdBy, createdAt)
    VALUES (?, ?, ?, ?, ?, 1, 'system', ?)
  `);
  ins.run(guildId, 'Chat tạo không khí trong server', 'chat', Number(s.minDailyMessages) || 15, 'day', now);
  ins.run(guildId, 'Chào đón thành viên mới (gõ wlc / chào mem)', 'wlc', Number(s.minDailyWelcomes) || 3, 'day', now);
  ins.run(guildId, 'Reply hướng dẫn & hỗ trợ thành viên', 'reply', 5, 'day', now);
}

function listReceptionistTasks(guildId) {
  ensureDefaultTasks(guildId);
  return db.prepare('SELECT * FROM receptionist_tasks WHERE guildId = ? AND active = 1 ORDER BY id ASC').all(guildId);
}

function addReceptionistTask(guildId, { title, taskType = 'manual', targetCount = 1, period = 'day', createdBy = '0' }) {
  ensureDefaultTasks(guildId);
  const safeType = ['chat', 'wlc', 'reply', 'manual'].includes(taskType) ? taskType : 'manual';
  const safePeriod = ['day', 'week', 'month', 'once'].includes(period) ? period : 'day';
  const safeTarget = safeType === 'manual' ? 1 : Math.max(1, Math.min(5000, Math.floor(Number(targetCount) || 1)));
  const info = db.prepare(`
    INSERT INTO receptionist_tasks (guildId, title, taskType, targetCount, period, active, createdBy, createdAt)
    VALUES (?, ?, ?, ?, ?, 1, ?, ?)
  `).run(guildId, String(title || 'Nhiệm vụ Lễ Tân').trim().slice(0, 140), safeType, safeTarget, safePeriod, String(createdBy), Date.now());
  return db.prepare('SELECT * FROM receptionist_tasks WHERE id = ?').get(info.lastInsertRowid);
}

function removeReceptionistTask(guildId, taskId) {
  const res = db.prepare('UPDATE receptionist_tasks SET active = 0 WHERE guildId = ? AND id = ? AND active = 1').run(guildId, Number(taskId));
  return res.changes > 0;
}

function markManualTaskDone(guildId, taskId, userId) {
  const task = db.prepare('SELECT * FROM receptionist_tasks WHERE guildId = ? AND id = ? AND active = 1').get(guildId, Number(taskId));
  if (!task) return { ok: false, reason: 'not_found' };
  const pKey = getPeriodKeyForTask(task.period);
  db.prepare(`
    INSERT OR REPLACE INTO receptionist_task_completions (guildId, taskId, userId, periodKey, completedAt)
    VALUES (?, ?, ?, ?, ?)
  `).run(guildId, task.id, userId, pKey, Date.now());
  return { ok: true, task, periodKey: pKey };
}

/**
 * Kiểm tra tiến độ tất cả task chung cho 1 Lễ Tân cụ thể.
 */
function getMemberTasksProgress(guildId, userId) {
  const tasks = listReceptionistTasks(guildId);
  const cacheByDays = new Map();
  const getStats = (days) => {
    if (!cacheByDays.has(days)) cacheByDays.set(days, evaluateReceptionist(guildId, userId, days));
    return cacheByDays.get(days);
  };

  let completedCount = 0;
  const items = tasks.map((t) => {
    const pKey = getPeriodKeyForTask(t.period);
    const manualDone = Boolean(
      db.prepare('SELECT 1 FROM receptionist_task_completions WHERE guildId = ? AND taskId = ? AND userId = ? AND periodKey = ?')
        .get(guildId, t.id, userId, pKey)
    );

    let current = 0;
    const target = Math.max(1, Number(t.targetCount) || 1);
    if (t.taskType === 'manual') {
      current = manualDone ? 1 : 0;
    } else {
      const st = getStats(periodToDays(t.period));
      if (t.taskType === 'chat') current = st.messages;
      else if (t.taskType === 'wlc') current = st.welcomes;
      else if (t.taskType === 'reply') current = st.replies;
    }

    const done = manualDone || current >= target;
    if (done) completedCount += 1;
    const pct = done ? 100 : Math.min(99, Math.round((current / target) * 100));
    return { ...t, current, target, done, pct };
  });

  const overallPct = items.length ? Math.round((completedCount / items.length) * 100) : 100;
  return { userId, total: items.length, completedCount, overallPct, items };
}

/**
 * Lấy danh sách tiến độ task của TỪNG Lễ Tân trong server.
 */
async function getAllReceptionistsProgress(guild) {
  const { roleId, settings, results } = await evaluateAllReceptionists(guild, 7);
  const tasks = listReceptionistTasks(guild.id);
  const memberProgress = results.map((r) => {
    const prog = getMemberTasksProgress(guild.id, r.userId);
    return {
      ...r,
      taskCompleted: prog.completedCount,
      taskTotal: prog.total,
      taskPct: prog.overallPct,
      tasks: prog.items
    };
  });
  memberProgress.sort((a, b) => b.taskPct - a.taskPct || b.score - a.score);
  return { roleId, settings, tasks, memberProgress };
}

function getSettings(guildId) {
  const row = db.prepare('SELECT * FROM receptionist_settings WHERE guildId = ?').get(guildId);
  if (row) return row;
  return {
    guildId,
    roleId: DEFAULT_RECEPTIONIST_ROLE_ID,
    welcomeChannelId: null,
    minDailyMessages: 15,
    minDailyWelcomes: 3,
    updatedAt: 0
  };
}

function saveSettings(guildId, patch) {
  const cur = getSettings(guildId);
  const next = { ...cur, ...patch, guildId, updatedAt: Date.now() };
  db.prepare(`
    INSERT INTO receptionist_settings (guildId, roleId, welcomeChannelId, minDailyMessages, minDailyWelcomes, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(guildId) DO UPDATE SET
      roleId = excluded.roleId,
      welcomeChannelId = excluded.welcomeChannelId,
      minDailyMessages = excluded.minDailyMessages,
      minDailyWelcomes = excluded.minDailyWelcomes,
      updatedAt = excluded.updatedAt
  `).run(
    next.guildId,
    next.roleId || DEFAULT_RECEPTIONIST_ROLE_ID,
    next.welcomeChannelId || null,
    Math.max(1, Math.min(500, Number(next.minDailyMessages) || 15)),
    Math.max(1, Math.min(100, Number(next.minDailyWelcomes) || 3)),
    next.updatedAt
  );
  return next;
}

function addReceptionistRecord(guildId, userId, addedBy, note = '') {
  db.prepare(`
    INSERT INTO receptionist_roster (guildId, userId, addedBy, joinedAt, note, active)
    VALUES (?, ?, ?, ?, ?, 1)
    ON CONFLICT(guildId, userId) DO UPDATE SET
      addedBy = excluded.addedBy,
      joinedAt = excluded.joinedAt,
      note = excluded.note,
      active = 1
  `).run(guildId, userId, String(addedBy || '0'), Date.now(), String(note || '').slice(0, 200));
}

function removeReceptionistRecord(guildId, userId) {
  db.prepare('UPDATE receptionist_roster SET active = 0 WHERE guildId = ? AND userId = ?').run(guildId, userId);
}

function getActiveRosterMap(guildId) {
  const rows = db.prepare('SELECT * FROM receptionist_roster WHERE guildId = ? AND active = 1').all(guildId);
  return new Map(rows.map((r) => [r.userId, r]));
}

function isReceptionistMember(guildId, member) {
  if (!member || member.user?.bot) return false;
  const s = getSettings(guildId);
  if (member.roles?.cache?.has(s.roleId || DEFAULT_RECEPTIONIST_ROLE_ID)) return true;
  const row = db.prepare('SELECT active FROM receptionist_roster WHERE guildId = ? AND userId = ?').get(guildId, member.id);
  return Boolean(row?.active);
}

/**
 * Tự động theo dõi công việc hàng ngày của Lễ Tân khi nhắn tin:
 * - Chat tạo không khí (giãn cách chống spam 2s)
 * - Chào thành viên mới (nhận diện autoresponder wlc / welcome / chào mem mới, giãn cách 5s)
 * - Tương tác & hỗ trợ (reply tin nhắn thành viên khác)
 */
function recordReceptionistMessage(message) {
  if (!message?.guild || !message.member || message.author?.bot || message.system) return false;
  const guildId = message.guildId;
  if (!isReceptionistMember(guildId, message.member)) return false;

  const content = String(message.content || '').trim();
  if (content.length < 2 && !message.attachments?.size) return false;

  const now = Date.now();
  const key = `${guildId}:${message.author.id}`;
  const isChatCounted = now - (msgCooldown.get(key) || 0) >= 2_000;
  if (isChatCounted) msgCooldown.set(key, now);

  let isWelcome = false;
  const looksLikeWelcome = WELCOME_PATTERN.test(content)
    || (WELCOME_GATE_CHANNEL_IDS.has(message.channelId) && /ch[aà]o|hi|hello|hé\s*l[ôo]|h[íi]/i.test(content));

  // Chống spam wlc: CHỈ tính +1 wlc khi có thành viên mới vừa vào server trong 15 phút gần nhất (1 mem mới = tối đa 1 lần wlc/Lễ Tân)
  if (looksLikeWelcome) {
    const mentionedIds = [...(message.mentions?.users?.keys?.() || [])];
    const matchedNewMemberId = consumeEligibleNewMemberForWelcome(guildId, message.author.id, mentionedIds);
    if (matchedNewMemberId) {
      isWelcome = true;
    }
  }

  const isReply = Boolean(message.reference?.messageId && isChatCounted);
  if (!isChatCounted && !isWelcome) return false;

  const dateKey = getVnDateKey(now);
  db.prepare(`
    INSERT INTO receptionist_activity (guildId, userId, dateKey, messages, welcomes, replies, lastActiveAt)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(guildId, userId, dateKey) DO UPDATE SET
      messages = messages + excluded.messages,
      welcomes = welcomes + excluded.welcomes,
      replies = replies + excluded.replies,
      lastActiveAt = excluded.lastActiveAt
  `).run(
    guildId,
    message.author.id,
    dateKey,
    isChatCounted ? 1 : 0,
    isWelcome ? 1 : 0,
    isReply ? 1 : 0,
    now
  );

  // Tự động đồng bộ vào roster nếu đang đeo role Lễ Tân nhưng chưa từng add bằng lệnh
  db.prepare(`
    INSERT OR IGNORE INTO receptionist_roster (guildId, userId, addedBy, joinedAt, note, active)
    VALUES (?, ?, 'auto-role', ?, '', 1)
  `).run(guildId, message.author.id, now);

  return true;
}

/**
 * Tính thống kê & điểm đánh giá KPI (0–100) của 1 Lễ Tân trong N ngày gần nhất.
 */
function evaluateReceptionist(guildId, userId, days = 7) {
  const s = getSettings(guildId);
  const dateKeys = getDateKeysBack(days);
  const placeholders = dateKeys.map(() => '?').join(',');
  const rows = db.prepare(`
    SELECT * FROM receptionist_activity
    WHERE guildId = ? AND userId = ? AND dateKey IN (${placeholders})
  `).all(guildId, userId, ...dateKeys);

  let messages = 0;
  let welcomes = 0;
  let replies = 0;
  let activeDays = 0;
  let lastActiveAt = 0;

  for (const r of rows) {
    messages += Number(r.messages) || 0;
    welcomes += Number(r.welcomes) || 0;
    replies += Number(r.replies) || 0;
    if ((Number(r.messages) || 0) > 0 || (Number(r.welcomes) || 0) > 0) activeDays += 1;
    if ((Number(r.lastActiveAt) || 0) > lastActiveAt) lastActiveAt = Number(r.lastActiveAt);
  }

  const targetMsgs = Math.max(1, (Number(s.minDailyMessages) || 15) * days);
  const targetWlcs = Math.max(1, (Number(s.minDailyWelcomes) || 3) * days);
  const targetReplies = Math.max(1, Math.round(targetMsgs * 0.25));

  const msgScore = Math.min(40, (messages / targetMsgs) * 40);
  const wlcScore = Math.min(35, (welcomes / targetWlcs) * 35);
  const repScore = Math.min(15, (replies / targetReplies) * 15);
  const dayScore = Math.min(10, (activeDays / Math.max(1, days)) * 10);
  const score = Math.round(msgScore + wlcScore + repScore + dayScore);

  let grade = 'D';
  let gradeLabel = '🔴 D — Cần Nhắc Nhở';
  if (score >= 90) { grade = 'S'; gradeLabel = '🏆 S — Xuất Sắc'; }
  else if (score >= 75) { grade = 'A'; gradeLabel = '⭐ A — Tốt'; }
  else if (score >= 55) { grade = 'B'; gradeLabel = '✅ B — Đạt Yêu Cầu'; }
  else if (score >= 30) { grade = 'C'; gradeLabel = '⚠️ C — Cần Cải Thiện'; }

  return {
    userId,
    days,
    messages,
    welcomes,
    replies,
    activeDays,
    lastActiveAt,
    targetMsgs,
    targetWlcs,
    score,
    grade,
    gradeLabel
  };
}

/**
 * Thu thập toàn bộ Lễ Tân hiện tại (đang mang role 1539505224304037999 + trong roster) và đánh giá KPI.
 */
async function evaluateAllReceptionists(guild, days = 7) {
  const s = getSettings(guild.id);
  const roleId = s.roleId || DEFAULT_RECEPTIONIST_ROLE_ID;
  await guild.members.fetch().catch(() => {});

  const role = guild.roles.cache.get(roleId);
  const rosterMap = getActiveRosterMap(guild.id);
  const idSet = new Set([...rosterMap.keys()]);
  if (role) {
    for (const m of role.members.values()) {
      if (!m.user.bot) idSet.add(m.id);
    }
  }

  const results = [];
  for (const uid of idSet) {
    const evalData = evaluateReceptionist(guild.id, uid, days);
    const meta = rosterMap.get(uid);
    results.push({
      ...evalData,
      joinedAt: meta?.joinedAt || null,
      note: meta?.note || ''
    });
  }

  results.sort((a, b) => b.score - a.score || b.welcomes - a.welcomes || b.messages - a.messages);
  return { roleId, settings: s, results };
}

function buildWelcomeReceptionistEmbed(client, guild, targetUser, addedByUser, roleId, note = '') {
  return gzwEmbed(client, {
    color: GZW_COLORS.gold,
    section: `${guild.name} • Ban Lễ Tân GZW`,
    title: '💐 CHÀO ĐÓN LỄ TÂN MỚI GIA NHẬP ĐỘI NGŨ!',
    thumbnail: targetUser.displayAvatarURL({ size: 256 }),
    description: [
      `🎉 Nhiệt liệt chào đón <@${targetUser.id}> đã chính thức trở thành thành viên của **Ban Lễ Tân (<@&${roleId}>)** tại **${guild.name}**!`,
      '┄・✦────────── ⇌ •• ⇌ ──────────・✦・┄',
      '📋 **Nhiệm vụ chính của Lễ Tân GZW:**',
      '• 👋 **Chào đón thành viên mới:** Dùng từ khoá `wlc` / câu chào thân thiện ngay khi có mem mới vào server.',
      '• 💬 **Giữ lửa không khí:** Tích cực trò chuyện, bắt chuyện và khuấy động các kênh chat cộng đồng.',
      '• 🤝 **Hướng dẫn & hỗ trợ:** Reply giải đáp thắc mắc cơ bản cho thành viên mới về nội quy, nhận role và các kênh.',
      note ? `\n📝 **Ghi chú từ Quản trị:** *${note}*` : null,
      '',
      '📊 *Hệ thống GZW tự động ghi nhận hoạt động & chấm điểm KPI công việc hằng ngày. Dùng `/staff letan stats` để xem tiến độ của bạn!*'
    ].filter(Boolean).join('\n'),
    fields: [
      { name: '👤 Lễ Tân Mới', value: `<@${targetUser.id}>`, inline: true },
      { name: '🎖️ Vai Trò', value: `<@&${roleId}>`, inline: true },
      { name: '🛡️ Bổ Nhiệm Bởi', value: `<@${addedByUser.id}>`, inline: true }
    ],
    footer: `Chúc bạn đồng hành vui vẻ cùng đội ngũ GZW • HQMT • GZW Team`
  });
}

module.exports = {
  DEFAULT_RECEPTIONIST_ROLE_ID,
  RECENT_JOIN_TTL_MS,
  registerNewMemberJoin,
  consumeEligibleNewMemberForWelcome,
  getTodayResetTimestampSec,
  startDailyResetScheduler,
  getSettings,
  saveSettings,
  addReceptionistRecord,
  removeReceptionistRecord,
  isReceptionistMember,
  recordReceptionistMessage,
  evaluateReceptionist,
  evaluateAllReceptionists,
  buildWelcomeReceptionistEmbed,
  periodLabelVi,
  taskTypeLabelVi,
  listReceptionistTasks,
  addReceptionistTask,
  removeReceptionistTask,
  markManualTaskDone,
  getMemberTasksProgress,
  getAllReceptionistsProgress
};
