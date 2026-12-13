'use strict';

/**
 * Điều phối tập trung cho Discord Gateway Opcode 8 (guild.members.fetch() toàn server).
 * Ngăn chặn xung đột khi nhiều hệ thống (bootSync/serverStats, catchUp, ...) cùng gọi fetch()
 * lúc bot vừa khởi động dẫn tới lỗi: "Request with opcode 8 was rate limited. Retry after X seconds."
 */

const inFlight = new Map();         // guildId -> Promise
const lastFetchedAt = new Map();    // guildId -> timestamp
const rateLimitedUntil = new Map(); // guildId -> timestamp

const DEFAULT_MIN_INTERVAL_MS = 90_000;

function parseRetryAfterMs(err) {
  if (!err) return 0;
  const fromData = Number(err?.data?.retry_after);
  if (Number.isFinite(fromData) && fromData > 0) return Math.ceil(fromData * 1000);
  const m = /Retry after\s+(\d+(?:\.\d+)?)\s+seconds/i.exec(String(err.message || ''));
  if (m) return Math.ceil(Number(m[1]) * 1000);
  return 0;
}

async function fetchGuildMembersSafe(guild, { force = false, minIntervalMs = DEFAULT_MIN_INTERVAL_MS, time = 60_000 } = {}) {
  if (!guild?.id || typeof guild.members?.fetch !== 'function') {
    return { ok: false, cached: true, retryMs: 0 };
  }

  const gid = guild.id;
  const now = Date.now();
  const cachedCount = guild.members.cache?.size || 0;
  const expectedCount = Number(guild.memberCount) || 0;

  // Nếu đang có 1 yêu cầu Opcode 8 chạy cho guild này -> dùng chung luôn!
  if (inFlight.has(gid)) {
    return inFlight.get(gid);
  }

  // Nếu đang trong thời gian chờ rate-limit Opcode 8 của Discord -> dùng cache tạm và trả về thời gian chờ còn lại
  const blockedUntil = rateLimitedUntil.get(gid) || 0;
  if (blockedUntil > now) {
    return { ok: false, rateLimited: true, cached: true, retryMs: blockedUntil - now };
  }

  // Nếu cache đã đủ 100% thành viên hoặc vừa mới fetch gần đây -> không cần gọi Opcode 8 lại
  const lastAt = lastFetchedAt.get(gid) || 0;
  if (!force && ((expectedCount > 0 && cachedCount >= expectedCount) || (lastAt > 0 && now - lastAt < minIntervalMs))) {
    return { ok: true, cached: true, retryMs: 0 };
  }

  const task = (async () => {
    try {
      await guild.members.fetch({ time });
      lastFetchedAt.set(gid, Date.now());
      rateLimitedUntil.delete(gid);
      return { ok: true, cached: false, retryMs: 0 };
    } catch (err) {
      const retryMs = parseRetryAfterMs(err);
      if (retryMs > 0) {
        rateLimitedUntil.set(gid, Date.now() + retryMs + 250);
        return { ok: false, rateLimited: true, cached: true, retryMs: retryMs + 250, error: err };
      }
      return { ok: false, rateLimited: false, cached: true, retryMs: 0, error: err };
    } finally {
      inFlight.delete(gid);
    }
  })();

  inFlight.set(gid, task);
  return task;
}

module.exports = { fetchGuildMembersSafe, parseRetryAfterMs };
