'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { AttachmentBuilder, ChannelType, EmbedBuilder } = require('discord.js');
const env = require('../config/env');
const { meta } = require('../database/meta');
const { getBotAvatar } = require('./theme');
const { renderUpdateBanner } = require('./updateArt');

const DEFAULT_UPDATE_CHANNEL_ID = '1579683145006055474';
const DEFAULT_UPDATE_PING_ROLE_ID = '1580871264720125952';
const CREDIT_USER_ID = '1015763488938938388';
const CHANGELOG_PATH = path.join(__dirname, '..', 'config', 'changelog.json');
const REPO_ROOT = path.join(__dirname, '..', '..');

const META_KEYS = {
  CHANNEL_ID: 'update_channel_id',
  LAST_RELEASE_ID: 'update_last_release_id',
  LAST_COMMIT: 'update_last_commit',
  HISTORY: 'update_history_json'
};

const TYPE_META = {
  major: { color: 0x7c3aed, badge: 'Bản cập nhật lớn', emoji: '🌌' },
  minor: { color: 0x38bdf8, badge: 'Cập nhật tính năng', emoji: '✨' },
  feature: { color: 0x38bdf8, badge: 'Tính năng mới', emoji: '✨' },
  fix: { color: 0x10b981, badge: 'Bản vá lỗi', emoji: '🛠️' },
  maintenance: { color: 0xf59e0b, badge: 'Tối ưu hệ thống', emoji: '⚙️' }
};

// Không bao giờ để lọt cụm từ kỹ thuật, mật khẩu, token, mã truy cập hoặc đường dẫn nội bộ ra kênh cộng đồng
const AI_OR_INTERNAL_PATTERNS = [
  /\b(claude|chatgpt|openai|gpt-?\d[\w.-]*|gemini|copilot|antigravity|llm|ai-?generated|generated\s+by\s+ai|co-authored-by)\b/gi,
  /\b(src|scripts|test|node_modules)\/[\w./-]+/gi,
  /\[skip-announce\]|\[no-changelog\]/gi,
  /\b\d{17,22}\b/g
];

const SENSITIVE_LINE_RE = /\b(password|mật\s*khẩu|mat\s*khau|mã\s*truy\s*cập|ma\s*truy\s*cap|master\s*code|hqmt@123|secret|token|api[_ ]?key|sepay[_ ]?api[_ ]?key|dashboard[_ ]?token|honeypot|chat\s*bẫy|kênh\s*bẫy|internal|bypass)\b/i;

const NOISE_COMMIT_RE = /^(merge\b|revert\s+"merge|chore(\([^)]*\))?:|ci(\([^)]*\))?:|test(\([^)]*\))?:|docs(\([^)]*\))?:|style(\([^)]*\))?:|bump\s+version)/i;
const SKIP_TAG_RE = /\[(skip-announce|no-changelog|ci skip|skip ci)\]/i;

let announceInFlight = false;

function formatVnDate(date = new Date()) {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    }).format(date);
  } catch {
    const d = new Date(date.getTime() + 7 * 3600_000);
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
  }
}

function getUpdateChannelId() {
  const saved = meta.get(META_KEYS.CHANNEL_ID);
  return saved || env.UPDATE_CHANNEL_ID || DEFAULT_UPDATE_CHANNEL_ID;
}

function setUpdateChannelId(channelId) {
  const clean = String(channelId || '').trim();
  if (!/^\d{17,22}$/.test(clean)) {
    throw new Error('ID kênh không hợp lệ.');
  }
  meta.set(META_KEYS.CHANNEL_ID, clean);
  return clean;
}

function loadChangelog() {
  try {
    const raw = fs.readFileSync(CHANGELOG_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.releases)) return parsed.releases;
  } catch { /* fallback rỗng */ }
  return [];
}

const TYPE_PRIORITY = { major: 5, feature: 4, minor: 3, fix: 2, maintenance: 1 };

function pickDominantType(items) {
  let best = 'feature';
  let bestScore = 0;
  for (const item of items) {
    const t = String(item?.type || 'feature').toLowerCase();
    const score = TYPE_PRIORITY[t] || 0;
    if (score > bestScore) {
      bestScore = score;
      best = t;
    }
  }
  return best;
}

/**
 * Gộp các bản cập nhật cùng ngày thành 1 thông báo duy nhất cho mỗi ngày.
 * Nếu trong 1 ngày có nhiều đợt cập nhật, các đợt sau được ghi nối tiếp vào cùng 1 mục theo thứ tự thời gian.
 */
function groupReleasesByDate(releases) {
  if (!Array.isArray(releases) || !releases.length) return [];

  const buckets = new Map();
  for (const rel of releases) {
    if (!rel || typeof rel !== 'object') continue;
    const rawDate = String(rel.date || '').trim();
    const key = rawDate || String(rel.id || rel.version || `idx-${buckets.size}`);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(rel);
  }

  const grouped = [];
  for (const [dateKey, items] of buckets.entries()) {
    const latest = items[0];
    if (items.length === 1) {
      const single = latest;
      const ver = single.version || single.id || 'Update';
      grouped.push({
        ...single,
        version: ver,
        versionRange: ver,
        updateCount: 1,
        added: Array.isArray(single.added) ? single.added : [],
        improved: Array.isArray(single.improved) ? single.improved : [],
        fixed: Array.isArray(single.fixed) ? single.fixed : [],
        updates: [{
          order: 1,
          id: single.id || ver,
          version: ver,
          type: single.type || 'feature',
          date: single.date || dateKey,
          title: single.title || 'Cập nhật hệ thống GZW',
          summary: single.summary || '',
          added: Array.isArray(single.added) ? single.added : [],
          improved: Array.isArray(single.improved) ? single.improved : [],
          fixed: Array.isArray(single.fixed) ? single.fixed : [],
          note: single.note || '',
          author: single.author || 'HQMT • GZW Team'
        }]
      });
      continue;
    }

    // changelog.json lưu mới nhất trước -> đảo ngược để đợt đầu tiên trong ngày lên trước, đợt sau ghi nối tiếp
    const chronological = [...items].reverse();
    const firstVer = chronological[0].version || chronological[0].id || 'Update';
    const lastVer = latest.version || latest.id || 'Update';
    const versionRange = firstVer !== lastVer ? `${firstVer} → ${lastVer}` : lastVer;
    const dateLabel = latest.date || dateKey;

    const mergedAdded = [];
    const mergedImproved = [];
    const mergedFixed = [];
    const notes = [];
    const updates = [];

    chronological.forEach((rel, idx) => {
      const ver = rel.version || rel.id || `Đợt ${idx + 1}`;
      const prefix = `[${ver}] `;
      const addList = Array.isArray(rel.added) ? rel.added.filter(Boolean) : [];
      const impList = Array.isArray(rel.improved) ? rel.improved.filter(Boolean) : [];
      const fixList = Array.isArray(rel.fixed) ? rel.fixed.filter(Boolean) : [];

      for (const line of addList) mergedAdded.push(`${prefix}${line}`);
      for (const line of impList) mergedImproved.push(`${prefix}${line}`);
      for (const line of fixList) mergedFixed.push(`${prefix}${line}`);

      const noteText = String(rel.note || '').trim();
      if (noteText && !notes.includes(noteText)) notes.push(noteText);

      updates.push({
        order: idx + 1,
        id: rel.id || ver,
        version: ver,
        type: rel.type || 'feature',
        date: rel.date || dateLabel,
        title: rel.title || 'Cập nhật hệ thống GZW',
        summary: rel.summary || '',
        added: addList,
        improved: impList,
        fixed: fixList,
        note: noteText,
        author: rel.author || 'HQMT • GZW Team'
      });
    });

    const summaryLines = updates.map((u) => `• ${u.version}: ${u.title}`);

    grouped.push({
      id: latest.id || `daily-${dateLabel}`,
      version: lastVer,
      versionRange,
      updateCount: updates.length,
      type: pickDominantType(chronological),
      date: dateLabel,
      title: `Cập nhật ngày ${dateLabel} (${updates.length} đợt: ${versionRange})`,
      summary: summaryLines.join('\n'),
      added: mergedAdded,
      improved: mergedImproved,
      fixed: mergedFixed,
      note: notes.join(' • '),
      author: latest.author || 'HQMT • GZW Team',
      updates
    });
  }

  return grouped;
}

function getLatestRelease() {
  const list = loadChangelog();
  return list.length ? list[0] : null;
}

function getHistory() {
  try {
    const raw = meta.get(META_KEYS.HISTORY);
    const arr = raw ? JSON.parse(raw) : [];
    if (Array.isArray(arr)) return arr;
  } catch { /* bỏ qua */ }
  return [];
}

function recordHistory(entry) {
  try {
    const current = getHistory();
    const next = [
      {
        id: entry.id || entry.version || `rel-${Date.now()}`,
        version: entry.version || 'Cập nhật',
        title: entry.title || 'Cập nhật hệ thống',
        type: entry.type || 'feature',
        date: entry.date || formatVnDate(),
        announcedAt: Date.now()
      },
      ...current.filter((x) => x.id !== entry.id)
    ].slice(0, 15);
    meta.set(META_KEYS.HISTORY, JSON.stringify(next));
  } catch { /* không làm gián đoạn việc gửi tin */ }
}

function sanitizePublicLine(text) {
  let s = String(text || '').trim();
  if (!s || SENSITIVE_LINE_RE.test(s)) return '';
  // Gỡ prefix kiểu conventional commits (feat(store): ...)
  s = s.replace(/^(feat|fix|perf|refactor|ui|ux|chore|update|hotfix|patch)(\([^)]*\))?:\s*/i, '');
  // Ẩn mọi chuỗi mật khẩu trong ngoặc kép nếu lỡ có
  s = s.replace(/["'`][^"'`]*@[^"'`]*["'`]/g, '[đã ẩn]');
  for (const re of AI_OR_INTERNAL_PATTERNS) {
    s = s.replace(re, '');
  }
  // Gỡ hash commit 7-40 ký tự trong ngoặc nếu có
  s = s.replace(/\(\s*[0-9a-f]{7,40}\s*\)/gi, '');
  s = s.replace(/\s{2,}/g, ' ').replace(/^[-–—•*:\s]+/, '').trim();
  if (!s) return '';
  s = s.charAt(0).toUpperCase() + s.slice(1);
  return s.length > 180 ? `${s.slice(0, 179)}…` : s;
}

function splitInputList(raw) {
  if (Array.isArray(raw)) {
    return raw.map(sanitizePublicLine).filter(Boolean);
  }
  return String(raw || '')
    .split(/\r?\n|\s*[;|]\s*/)
    .map(sanitizePublicLine)
    .filter(Boolean);
}

function getCurrentGitCommit() {
  try {
    const out = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
    return /^[0-9a-f]{7,40}$/i.test(out) ? out : null;
  } catch {
    return null;
  }
}

function getGitCommitsBetween(fromCommit, toCommit = 'HEAD', limit = 15) {
  if (!fromCommit || !/^[0-9a-f]{7,40}$/i.test(fromCommit)) return [];
  try {
    const out = execFileSync(
      'git',
      ['log', '--no-merges', `--max-count=${limit}`, '--pretty=format:%s', `${fromCommit}..${toCommit}`],
      {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        timeout: 3000,
        stdio: ['ignore', 'pipe', 'ignore']
      }
    );
    return out
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

function buildReleaseFromCommits(subjects, fallbackVersion = null) {
  const added = [];
  const improved = [];
  const fixed = [];
  const seen = new Set();

  for (const rawSubject of subjects || []) {
    if (!rawSubject || SKIP_TAG_RE.test(rawSubject) || NOISE_COMMIT_RE.test(rawSubject)) continue;
    const clean = sanitizePublicLine(rawSubject);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    if (/\b(fix|fixed|bug|hotfix|patch|error|crash|warning|lỗi|sửa|khắc phục|chống treo)\b/i.test(rawSubject)) {
      fixed.push(clean);
    } else if (/\b(add|added|new|implement|create|thêm|mới|tạo|ra mắt)\b/i.test(rawSubject)) {
      added.push(clean);
    } else {
      improved.push(clean);
    }
  }

  if (!added.length && !improved.length && !fixed.length) return null;

  let type = 'maintenance';
  let title = 'Cập nhật & tối ưu hệ thống GZW';
  let summary = 'Team vừa tinh chỉnh lại vài phần trong bot cho gọn gàng và mượt mà hơn. Mọi người dùng tiếp bình thường nhé.';

  if (added.length && (added.length + improved.length + fixed.length) >= 4) {
    type = 'major';
    title = 'Đợt cập nhật tính năng mới cho GZW';
    summary = 'Vừa đẩy thêm loạt nâng cấp mới lên bot. Anh em vào trải nghiệm thử, thấy chỗ nào cấn thì nhắn Staff nhé.';
  } else if (added.length) {
    type = 'feature';
    title = 'Bổ sung tính năng mới cho bot GZW';
    summary = 'Vừa lên thêm tính năng mới cho mọi người dùng thử. Có góp ý gì cứ nhắn cho team để hoàn thiện thêm nhé.';
  } else if (fixed.length && !improved.length) {
    type = 'fix';
    title = 'Bản vá lỗi & ổn định hệ thống';
    summary = 'Vừa xử lý nhanh vài lỗi phát sinh để bot chạy ổn định hơn. Cảm ơn anh em đã báo lỗi kịp thời!';
  }

  const today = formatVnDate();
  const shortDate = today.slice(0, 5);
  return {
    id: `commit-${Date.now()}`,
    version: fallbackVersion || `Patch ${shortDate}`,
    type,
    date: today,
    title,
    summary,
    added: added.slice(0, 8),
    improved: improved.slice(0, 8),
    fixed: fixed.slice(0, 8),
    note: 'Gõ `/help` để xem nhanh danh sách lệnh hiện có.',
    author: 'HQMT • GZW Team'
  };
}

function formatBulletBlock(items) {
  const lines = [];
  let len = 0;
  for (const item of items) {
    const line = `▸ ${item}`;
    if (len + line.length + 1 > 990) break;
    lines.push(line);
    len += line.length + 1;
  }
  return lines.join('\n');
}

/**
 * Dựng payload đẹp mắt (Embed + PNG banner) cho một bản cập nhật.
 */
function buildUpdatePayload(client, release, { ping = '' } = {}) {
  const type = TYPE_META[release.type] ? release.type : 'feature';
  const style = TYPE_META[type];
  const version = String(release.version || 'Cập nhật').trim();
  const title = sanitizePublicLine(release.title || 'Cập nhật hệ thống GZW') || 'Cập nhật hệ thống GZW';
  const summary = release.summary ? String(release.summary).trim() : '';
  const date = release.date || formatVnDate();
  const authorLabel = release.author || 'HQMT • GZW Team';

  const added = splitInputList(release.added);
  const improved = splitInputList(release.improved);
  const fixed = splitInputList(release.fixed);

  const avatar = getBotAvatar(client);
  const embed = new EmbedBuilder()
    .setColor(style.color)
    .setAuthor({
      name: `GZW Community • ${style.badge}`,
      iconURL: avatar
    })
    .setTitle(`${style.emoji} ${version} — ${title}`.slice(0, 256))
    .setFooter({
      text: `${authorLabel} • ${date}`,
      iconURL: avatar
    })
    .setTimestamp();

  if (summary) {
    embed.setDescription(`> ${summary.replace(/\r?\n/g, '\n> ')}`);
  }

  if (added.length) {
    embed.addFields({ name: '🆕 Có gì mới', value: formatBulletBlock(added), inline: false });
  }
  if (improved.length) {
    embed.addFields({ name: '⚙️ Cải thiện & Tối ưu', value: formatBulletBlock(improved), inline: false });
  }
  if (fixed.length) {
    embed.addFields({ name: '🛠️ Đã sửa lỗi', value: formatBulletBlock(fixed), inline: false });
  }
  if (release.note) {
    embed.addFields({ name: '📌 Ghi chú', value: String(release.note).trim().slice(0, 500), inline: false });
  }

  const creditId = release.creditUserId || CREDIT_USER_ID;
  embed.addFields({
    name: '✦ Phát triển & Triển khai',
    value: `<@${creditId}> • **${authorLabel}**`,
    inline: true
  });
  embed.addFields({
    name: '🌐 Bảng điều khiển',
    value: '[gzw.hqmt.io.vn](https://gzw.hqmt.io.vn)',
    inline: true
  });

  const files = [];
  const banner = renderUpdateBanner({
    version,
    title,
    type,
    date,
    addedCount: added.length,
    improvedCount: improved.length,
    fixedCount: fixed.length,
    brand: 'GZW COMMUNITY'
  });

  if (banner) {
    files.push(new AttachmentBuilder(banner, { name: 'gzw-update.png' }));
    embed.setImage('attachment://gzw-update.png');
  }

  const creditLine = `-# ✦ Bản phát hành chính thức • Phụ trách kỹ thuật: <@${creditId}>`;
  const rolePing = `<@&${DEFAULT_UPDATE_PING_ROLE_ID}>`;
  const customPing = ping && String(ping).trim() ? String(ping).trim() : '';
  const pingLine = customPing
    ? (customPing.includes(DEFAULT_UPDATE_PING_ROLE_ID) ? customPing : `${rolePing} ${customPing}`)
    : rolePing;
  const contentParts = [pingLine, creditLine].filter(Boolean);
  const payload = {
    content: contentParts.join('\n'),
    embeds: [embed],
    files,
    allowedMentions: {
      parse: customPing && /@(everyone|here)/.test(customPing) ? ['everyone', 'roles'] : ['roles'],
      users: [creditId]
    }
  };
  return payload;
}

async function resolveUpdateChannel(client, channelIdOverride = null) {
  const channelId = channelIdOverride || getUpdateChannelId();
  if (!client || !channelId) return null;
  const cached = client.channels?.cache?.get(channelId);
  if (cached && cached.isTextBased?.()) return cached;
  try {
    const fetched = await client.channels.fetch(channelId);
    if (fetched && fetched.isTextBased?.()) return fetched;
  } catch { /* bỏ qua */ }
  return null;
}

/**
 * Gửi thông báo cập nhật ra kênh chỉ định (mặc định 1579683145006055474).
 */
async function publishUpdate(client, release, { channelId = null, ping = '', markAsLatest = true } = {}) {
  const channel = await resolveUpdateChannel(client, channelId);
  if (!channel) {
    return { ok: false, error: 'CHANNEL_NOT_FOUND', channelId: channelId || getUpdateChannelId() };
  }

  const payload = buildUpdatePayload(client, release, { ping });
  const message = await channel.send(payload);

  // Nếu là kênh Announcement (News), thử publish luôn cho các server đang follow
  if (channel.type === ChannelType.GuildAnnouncement && typeof message.crosspost === 'function') {
    message.crosspost().catch(() => {});
  }

  if (markAsLatest) {
    if (release.id) meta.set(META_KEYS.LAST_RELEASE_ID, release.id);
    const head = getCurrentGitCommit();
    if (head) meta.set(META_KEYS.LAST_COMMIT, head);
  }
  recordHistory(release);

  return { ok: true, channelId: channel.id, messageId: message.id, messageUrl: message.url };
}

/**
 * Tự kiểm tra khi bot khởi động:
 * 1) Có phiên bản mới trong src/config/changelog.json -> gửi bản cập nhật chuẩn.
 * 2) Chưa có entry mới trong changelog.json nhưng có commit mới được đẩy lên -> gom gọn & báo tự động.
 * Đảm bảo mỗi bản chỉ gửi ĐÚNG 1 LẦN nhờ lưu trạng thái trong SQLite (bot_meta).
 */
async function checkAndAnnounceUpdate(client) {
  if (!env.AUTO_ANNOUNCE_UPDATES) return { status: 'disabled' };
  if (announceInFlight) return { status: 'busy' };
  announceInFlight = true;

  try {
    const latest = getLatestRelease();
    const lastReleaseId = meta.get(META_KEYS.LAST_RELEASE_ID);
    const lastCommit = meta.get(META_KEYS.LAST_COMMIT);
    const headCommit = getCurrentGitCommit();

    // Ưu tiên 1: Có bản phát hành mới trong changelog.json
    if (latest && latest.id && latest.id !== lastReleaseId) {
      const res = await publishUpdate(client, latest, { markAsLatest: true });
      if (res.ok) {
        console.log(`📢 Đã gửi thông báo cập nhật ${latest.version} vào kênh ${res.channelId}.`);
        return { status: 'announced_release', releaseId: latest.id, ...res };
      }
      console.warn(`⚠️ Không tìm thấy kênh báo cập nhật (${res.channelId}) để gửi ${latest.version}.`);
      return { status: 'channel_unavailable', ...res };
    }

    // Ưu tiên 2: Có commit mới so với lần thông báo gần nhất
    if (headCommit && lastCommit && headCommit !== lastCommit) {
      const subjects = getGitCommitsBetween(lastCommit, headCommit, 15);
      const autoRelease = buildReleaseFromCommits(subjects);
      if (!autoRelease) {
        // Chỉ là commit nội bộ/test/docs -> cập nhật mốc commit, không làm phiền kênh
        meta.set(META_KEYS.LAST_COMMIT, headCommit);
        return { status: 'skipped_internal_commits', headCommit };
      }
      const res = await publishUpdate(client, autoRelease, { markAsLatest: false });
      if (res.ok) {
        meta.set(META_KEYS.LAST_COMMIT, headCommit);
        console.log(`📢 Đã tự động báo bản cập nhật mới (${subjects.length} thay đổi) vào kênh ${res.channelId}.`);
        return { status: 'announced_commits', count: subjects.length, ...res };
      }
      return { status: 'channel_unavailable', ...res };
    }

    // Đồng bộ mốc commit lần đầu nếu trước đó chưa ghi
    if (headCommit && !lastCommit) {
      meta.set(META_KEYS.LAST_COMMIT, headCommit);
    }

    return { status: 'up_to_date' };
  } catch (err) {
    console.error('⚠️ Lỗi hệ thống báo cập nhật:', err.message);
    return { status: 'error', error: err.message };
  } finally {
    announceInFlight = false;
  }
}

module.exports = {
  DEFAULT_UPDATE_CHANNEL_ID,
  CREDIT_USER_ID,
  META_KEYS,
  TYPE_META,
  formatVnDate,
  getUpdateChannelId,
  setUpdateChannelId,
  loadChangelog,
  groupReleasesByDate,
  getLatestRelease,
  getHistory,
  sanitizePublicLine,
  splitInputList,
  buildReleaseFromCommits,
  buildUpdatePayload,
  publishUpdate,
  checkAndAnnounceUpdate
};
