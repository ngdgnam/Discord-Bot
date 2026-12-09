const db = require('./db');
const core = require('../config/core');

const LOCAL_OFFSET_MS = core.utcOffsetHours * 3600000;

const stmts = {
  addVoicePeriod: db.prepare(`INSERT INTO voice_activity_periods (guildId, userId, periodType, periodKey, totalMs)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (guildId, userId, periodType, periodKey) DO UPDATE SET totalMs = totalMs + excluded.totalMs`),
  addChatTotal: db.prepare(`INSERT INTO chat_activity (guildId, userId, messageCount) VALUES (?, ?, 1)
    ON CONFLICT (guildId, userId) DO UPDATE SET messageCount = messageCount + 1`),
  addChatPeriod: db.prepare(`INSERT INTO chat_activity_periods (guildId, userId, periodType, periodKey, messageCount)
    VALUES (?, ?, ?, ?, 1)
    ON CONFLICT (guildId, userId, periodType, periodKey) DO UPDATE SET messageCount = messageCount + 1`),
  startVoice: db.prepare(`INSERT OR IGNORE INTO voice_sessions (guildId, userId, channelId, joinedAt, lastHeartbeatAt, periodizedAt)
    VALUES (?, ?, ?, ?, ?, ?)`),
  getVoiceSession: db.prepare('SELECT * FROM voice_sessions WHERE guildId = ? AND userId = ?'),
  addVoiceTotal: db.prepare(`INSERT INTO voice_totals (guildId, userId, totalMs) VALUES (?, ?, ?)
    ON CONFLICT (guildId, userId) DO UPDATE SET totalMs = totalMs + excluded.totalMs`),
  delVoiceSession: db.prepare('DELETE FROM voice_sessions WHERE guildId = ? AND userId = ?'),
  updVoiceHeartbeat: db.prepare('UPDATE voice_sessions SET lastHeartbeatAt = ?, periodizedAt = ? WHERE guildId = ? AND userId = ?'),
  allVoiceSessions: db.prepare('SELECT * FROM voice_sessions')
};

function syncVoiceQuestSafe(guildId, userId, nowMs) {
  try {
    require('./economy').syncVoiceQuests(guildId, userId, nowMs);
  } catch { /* bỏ qua nếu đang test độc lập */ }
}

function localPeriodKeys(timestamp) {
  const local = new Date(timestamp + LOCAL_OFFSET_MS);
  const year = local.getUTCFullYear();
  const month = String(local.getUTCMonth() + 1).padStart(2, '0');
  const day = String(local.getUTCDate()).padStart(2, '0');
  const weekdayFromMonday = (local.getUTCDay() + 6) % 7;
  const weekStart = new Date(Date.UTC(year, local.getUTCMonth(), local.getUTCDate() - weekdayFromMonday));
  return {
    day: `${year}-${month}-${day}`,
    week: weekStart.toISOString().slice(0, 10),
    nextDayAt: Date.UTC(year, local.getUTCMonth(), local.getUTCDate() + 1) - LOCAL_OFFSET_MS
  };
}

function splitVoiceDuration(startAt, endAt) {
  const segments = [];
  let cursor = startAt;
  while (cursor < endAt) {
    const periods = localPeriodKeys(cursor);
    const segmentEnd = Math.min(endAt, periods.nextDayAt);
    segments.push({ day: periods.day, week: periods.week, duration: segmentEnd - cursor });
    cursor = segmentEnd;
  }
  return segments;
}

function addVoicePeriods(guildId, userId, startAt, endAt) {
  if (endAt <= startAt) return;
  for (const segment of splitVoiceDuration(startAt, endAt)) {
    stmts.addVoicePeriod.run(guildId, userId, 'day', segment.day, segment.duration);
    stmts.addVoicePeriod.run(guildId, userId, 'week', segment.week, segment.duration);
  }
}

const recordChatTx = db.transaction((guildId, userId, dayKeyStr, weekKeyStr) => {
  stmts.addChatTotal.run(guildId, userId);
  stmts.addChatPeriod.run(guildId, userId, 'day', dayKeyStr);
  stmts.addChatPeriod.run(guildId, userId, 'week', weekKeyStr);
});

function recordChat(guildId, userId) {
  const periods = localPeriodKeys(Date.now());
  recordChatTx(guildId, userId, periods.day, periods.week);
}

function startVoice(guildId, userId, channelId, joinedAt = Date.now()) {
  stmts.startVoice.run(guildId, userId, channelId, joinedAt, joinedAt, joinedAt);
}

function finishVoice(guildId, userId, endedAt = Date.now()) {
  const session = stmts.getVoiceSession.get(guildId, userId);
  if (!session) return 0;
  const elapsed = Math.max(0, endedAt - session.joinedAt);
  db.transaction(() => {
    addVoicePeriods(guildId, userId, session.periodizedAt ?? session.joinedAt, endedAt);
    stmts.addVoiceTotal.run(guildId, userId, elapsed);
    stmts.delVoiceSession.run(guildId, userId);
  })();
  syncVoiceQuestSafe(guildId, userId, endedAt);
  return elapsed;
}

function onVoiceStateUpdate(oldState, newState) {
  const user = newState.member?.user || oldState.member?.user;
  if (!user || user.bot || oldState.channelId === newState.channelId) return;
  const guildId = newState.guild.id;
  const now = Date.now();
  if (oldState.channelId) finishVoice(guildId, user.id, now);
  if (newState.channelId) startVoice(guildId, user.id, newState.channelId, now);
}

function recoverVoiceSessions(client) {
  const now = Date.now();
  const touched = [];
  db.transaction(() => {
    const sessions = stmts.allVoiceSessions.all();
    for (const session of sessions) {
      stmts.addVoiceTotal.run(session.guildId, session.userId, Math.max(0, session.lastHeartbeatAt - session.joinedAt));
      addVoicePeriods(session.guildId, session.userId, session.periodizedAt ?? session.joinedAt, session.lastHeartbeatAt);
      touched.push([session.guildId, session.userId]);
    }
    db.prepare('DELETE FROM voice_sessions').run();

    for (const guild of client.guilds.cache.values()) {
      for (const state of guild.voiceStates.cache.values()) {
        const user = state.member?.user;
        if (state.channelId && user && !user.bot) stmts.startVoice.run(guild.id, user.id, state.channelId, now, now, now);
      }
    }
  })();
  for (const [guildId, userId] of touched) syncVoiceQuestSafe(guildId, userId, now);
}

function startVoiceHeartbeat(client) {
  recoverVoiceSessions(client);
  const timer = setInterval(() => {
    const now = Date.now();
    const sessions = stmts.allVoiceSessions.all();
    if (!sessions.length) return;
    db.transaction(() => {
      for (const session of sessions) {
        addVoicePeriods(session.guildId, session.userId, session.periodizedAt, now);
        stmts.updVoiceHeartbeat.run(now, now, session.guildId, session.userId);
      }
    })();
    for (const session of sessions) {
      syncVoiceQuestSafe(session.guildId, session.userId, now);
    }
  }, 60000);
  timer.unref();
  return timer;
}

function voicePeriodLeaderboard(guildId, periodType, periodKey, now = Date.now()) {
  const totals = new Map(db.prepare(`SELECT userId, totalMs FROM voice_activity_periods
    WHERE guildId = ? AND periodType = ? AND periodKey = ?`).all(guildId, periodType, periodKey)
    .map((row) => [row.userId, row.totalMs]));
  for (const session of db.prepare('SELECT userId, periodizedAt FROM voice_sessions WHERE guildId = ?').all(guildId)) {
    for (const segment of splitVoiceDuration(session.periodizedAt, now)) {
      const key = periodType === 'day' ? segment.day : segment.week;
      if (key === periodKey) totals.set(session.userId, (totals.get(session.userId) || 0) + segment.duration);
    }
  }
  return [...totals.entries()].map(([userId, totalMs]) => ({ userId, totalMs }))
    .sort((left, right) => right.totalMs - left.totalMs).slice(0, 10);
}

function currentPeriodKey(periodType, timestamp = Date.now()) {
  return localPeriodKeys(timestamp)[periodType];
}

module.exports = { recordChat, onVoiceStateUpdate, recoverVoiceSessions, startVoiceHeartbeat, currentPeriodKey, voicePeriodLeaderboard };