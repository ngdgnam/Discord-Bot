'use strict';

const DEFAULT_UTC_OFFSET_HOURS = 7;
const MAX_LOOKBACK_MS = 14 * 86_400_000;

const UNIT_MS = {
  s: 1000,
  giay: 1000,
  m: 60_000,
  p: 60_000,
  phut: 60_000,
  h: 3_600_000,
  g: 3_600_000,
  gio: 3_600_000,
  d: 86_400_000,
  n: 86_400_000,
  ngay: 86_400_000
};

const STOPWORDS = new Set([
  'la', 'va', 'cua', 'co', 'khong', 'ko', 'k', 'kh', 'dc', 'duoc', 'cho', 'nay', 'kia', 'do', 'thi', 'ma',
  'nhung', 'voi', 'trong', 'tu', 'den', 'luc', 'neu', 'khi', 'nen', 'vi', 'de', 'roi', 'nhe', 'nha', 'nhi',
  'a', 'o', 'u', 'uh', 'uhm', 'um', 'uk', 'oi', 'ha', 'gi', 'sao', 'nao', 'dau', 'ai', 'minh', 'ban', 'tui',
  'toi', 'anh', 'em', 'chi', 'ong', 'ba', 'no', 'ho', 'ta', 'chung', 'cac', 'mot', 'hai', 'nhieu', 'may', 'tao',
  'it', 'rat', 'qua', 'lam', 'cung', 'van', 'dang', 'da', 'se', 'bi', 'boi', 've', 'len', 'xuong', 'ra',
  'vao', 'lai', 'di', 'thoi', 'vay', 'the', 'day', 'luon', 'nua', 'chua', 'chu', 'hong', 'hem',
  'ben', 'con', 'noi', 'gio', 'thay', 'biet', 'cai', 'kieu', 'het', 'chuyen', 'nguoi', 'xem', 'thu', 'nhin',
  'nghe', 'vua', 'moi', 'truoc', 'sau', 'phai', 'nhu', 'dung', 'sai', 'hay', 'hon', 'nhat', 'het', 'xong',
  'roi', 'roi', 'kia', 'kia', 'day', 'day', 'nay', 'nay', 'nua', 'qua', 'lam', 'luon', 'thuong', 'binh',
  'ok', 'oke', 'okay', 'haha', 'hihi', 'hehe', 'kkk', 'lol', 'lmao', 'vl', 'vcl', 'bruh', 'bro', 'hi', 'hello',
  'the', 'and', 'for', 'that', 'this', 'with', 'you', 'are', 'was', 'were', 'from', 'have', 'has', 'had',
  'not', 'but', 'what', 'when', 'where', 'which', 'who', 'why', 'how', 'can', 'will', 'just', 'like',
  'http', 'https', 'www', 'com', 'net', 'org', 'discord', 'gg'
]);

const ACTION_KEYWORDS = [
  'chot', 'quyet dinh', 'thong nhat', 'luu y', 'can', 'hen', 'deadline', 'fix', 'loi', 'bug',
  'update', 'cap nhat', 'bao tri', 'su kien', 'event', 'link', 'tai', 'mua', 'ban', 'gia', 'done', 'xong'
];

function stripAccents(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

function toZonedParts(utcMs, offsetHours = DEFAULT_UTC_OFFSET_HOURS) {
  const d = new Date(utcMs + offsetHours * 3_600_000);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    second: d.getUTCSeconds()
  };
}

function fromZonedParts({ year, month, day, hour = 0, minute = 0, second = 0 }, offsetHours = DEFAULT_UTC_OFFSET_HOURS) {
  const utc = Date.UTC(year, month - 1, day, hour, minute, second) - offsetHours * 3_600_000;
  const check = toZonedParts(utc, offsetHours);
  if (check.year !== year || check.month !== month || check.day !== day || check.hour !== hour || check.minute !== minute) {
    return null; // ngày/giờ không tồn tại (vd 31/02)
  }
  return utc;
}

/**
 * Phân tích mốc thời gian bắt đầu do người dùng nhập (theo UTC+7 mặc định).
 * Hỗ trợ:
 * - Khoảng thời gian tương đối: 30m, 2h, 1d, 1h30m, 45 phút, 2 giờ
 * - Giờ trong ngày: 19:30, 20h15, 08:00 (nếu lớn hơn giờ hiện tại thì tự hiểu là hôm qua)
 * - Ngày + giờ: DD/MM HH:MM, DD/MM/YYYY HH:MM, YYYY-MM-DD HH:MM, DD/MM
 * - Từ khoá: hôm nay, hôm qua
 * - Discord timestamp <t:1733320000:f> hoặc unix seconds
 */
function parseTimeStart(input, nowMs = Date.now(), offsetHours = DEFAULT_UTC_OFFSET_HOURS) {
  const raw = String(input || '').trim();
  if (!raw) return { error: 'Vui lòng nhập thời gian bắt đầu.' };

  const normalized = stripAccents(raw).toLowerCase().trim();

  // 1) Discord timestamp hoặc unix epoch (giây)
  const tsMatch = /^(?:<t:)?(\d{10})(?::[a-zA-Z])?>?$/.exec(raw);
  if (tsMatch) {
    const ms = Number(tsMatch[1]) * 1000;
    return validateRange(ms, nowMs);
  }

  // 2) Từ khoá hôm nay / hôm qua
  if (normalized === 'hom nay' || normalized === 'today') {
    const p = toZonedParts(nowMs, offsetHours);
    return validateRange(fromZonedParts({ year: p.year, month: p.month, day: p.day }, offsetHours), nowMs);
  }
  if (normalized === 'hom qua' || normalized === 'yesterday') {
    const p = toZonedParts(nowMs - 86_400_000, offsetHours);
    return validateRange(fromZonedParts({ year: p.year, month: p.month, day: p.day }, offsetHours), nowMs);
  }

  // 3) Khoảng thời gian tương đối (hỗ trợ ghép: 1h30m, 2 gio 15 phut)
  const relCandidate = normalized.replace(/\s+/g, '');
  const relPairRe = /(\d+)(giay|phut|ngay|gio|s|m|p|h|g|d|n)/g;
  let consumed = '';
  let totalMs = 0;
  let m;
  while ((m = relPairRe.exec(relCandidate)) !== null) {
    consumed += m[0];
    totalMs += Number(m[1]) * UNIT_MS[m[2]];
  }
  if (consumed && consumed === relCandidate && totalMs > 0) {
    return validateRange(nowMs - totalMs, nowMs);
  }

  // 4) Chỉ giờ: HH:MM | HH:MM:SS | HHhMM | HHh
  const hmOnly = /^(\d{1,2})(?::(\d{2})(?::(\d{2}))?|h(\d{2})?)$/i.exec(normalized);
  if (hmOnly) {
    const hour = Number(hmOnly[1]);
    const minute = Number(hmOnly[2] ?? hmOnly[4] ?? 0);
    const second = Number(hmOnly[3] ?? 0);
    if (hour > 23 || minute > 59 || second > 59) return { error: 'Giờ không hợp lệ (00:00 – 23:59).' };
    const p = toZonedParts(nowMs, offsetHours);
    let ms = fromZonedParts({ year: p.year, month: p.month, day: p.day, hour, minute, second }, offsetHours);
    if (ms !== null && ms > nowMs) {
      const prev = toZonedParts(nowMs - 86_400_000, offsetHours);
      ms = fromZonedParts({ year: prev.year, month: prev.month, day: prev.day, hour, minute, second }, offsetHours);
    }
    return validateRange(ms, nowMs);
  }

  // 5) Ngày + giờ: YYYY-MM-DD HH:MM(:SS)?
  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[t\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(normalized);
  if (isoMatch) {
    const ms = fromZonedParts({
      year: Number(isoMatch[1]),
      month: Number(isoMatch[2]),
      day: Number(isoMatch[3]),
      hour: Number(isoMatch[4] ?? 0),
      minute: Number(isoMatch[5] ?? 0),
      second: Number(isoMatch[6] ?? 0)
    }, offsetHours);
    return validateRange(ms, nowMs);
  }

  // 6) DD/MM(/YYYY)? + (HH:MM)? hoặc ngược lại HH:MM DD/MM(/YYYY)?
  const pNow = toZonedParts(nowMs, offsetHours);
  let dm = /^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{4}))?(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(normalized);
  if (dm) {
    const day = Number(dm[1]);
    const month = Number(dm[2]);
    const year = Number(dm[3] || pNow.year);
    const hour = Number(dm[4] ?? 0);
    const minute = Number(dm[5] ?? 0);
    const second = Number(dm[6] ?? 0);
    if (hour > 23 || minute > 59 || second > 59) return { error: 'Giờ không hợp lệ.' };
    let ms = fromZonedParts({ year, month, day, hour, minute, second }, offsetHours);
    if (!dm[3] && ms !== null && ms > nowMs) {
      ms = fromZonedParts({ year: year - 1, month, day, hour, minute, second }, offsetHours);
    }
    return validateRange(ms, nowMs);
  }

  dm = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s+(\d{1,2})[/-](\d{1,2})(?:[/-](\d{4}))?$/.exec(normalized);
  if (dm) {
    const hour = Number(dm[1]);
    const minute = Number(dm[2]);
    const second = Number(dm[3] ?? 0);
    const day = Number(dm[4]);
    const month = Number(dm[5]);
    const year = Number(dm[6] || pNow.year);
    if (hour > 23 || minute > 59 || second > 59) return { error: 'Giờ không hợp lệ.' };
    let ms = fromZonedParts({ year, month, day, hour, minute, second }, offsetHours);
    if (!dm[6] && ms !== null && ms > nowMs) {
      ms = fromZonedParts({ year: year - 1, month, day, hour, minute, second }, offsetHours);
    }
    return validateRange(ms, nowMs);
  }

  return {
    error: 'Không nhận dạng được thời gian. Ví dụ hợp lệ: `30m`, `2h`, `1d`, `19:30`, `04/12 18:00`, `hôm nay`.'
  };
}

function validateRange(ms, nowMs) {
  if (ms === null || !Number.isFinite(ms)) return { error: 'Ngày hoặc giờ không hợp lệ.' };
  if (ms >= nowMs) return { error: 'Mốc thời gian bắt đầu phải nằm trong quá khứ (trước thời điểm hiện tại).' };
  if (nowMs - ms > MAX_LOOKBACK_MS) {
    return { error: 'Chỉ hỗ trợ tóm tắt tối đa trong vòng **14 ngày** gần nhất.' };
  }
  return { timestamp: ms };
}

function cleanMessageContent(raw, guild) {
  let text = String(raw || '');
  text = text.replace(/<a?:([a-zA-Z0-9_]+):\d+>/g, ':$1:');
  text = text.replace(/<@!?(\d+)>/g, (_, id) => {
    const member = guild?.members?.cache?.get(id);
    return member ? `@${member.displayName}` : '@member';
  });
  text = text.replace(/<@&(\d+)>/g, (_, id) => {
    const role = guild?.roles?.cache?.get(id);
    return role ? `@${role.name}` : '@role';
  });
  text = text.replace(/<#(\d+)>/g, (_, id) => {
    const ch = guild?.channels?.cache?.get(id);
    return ch ? `#${ch.name}` : '#channel';
  });
  return text.replace(/\s+/g, ' ').trim();
}

const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function formatHHMM(ts, offsetHours = DEFAULT_UTC_OFFSET_HOURS) {
  const p = toZonedParts(ts, offsetHours);
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

/**
 * Trích cụm từ chủ đề giữ nguyên dấu tiếng Việt (ưu tiên cụm 2-3 từ có nghĩa thay vì từ đơn không dấu).
 */
function extractTopics(items, limit = 5) {
  const phraseStats = new Map();

  for (const item of items) {
    const cleaned = item.cleanText
      .replace(/https?:\/\/\S+/g, ' ')
      .replace(/:\w+:/g, ' ')
      .replace(/@\S+/g, ' ')
      .replace(/[^\p{L}\p{N}\s_-]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned) continue;

    const rawWords = cleaned.split(' ').filter((w) => w.length >= 2);
    const normWords = rawWords.map((w) => stripAccents(w).toLowerCase());
    const seen = new Set();

    // Ưu tiên cụm 2 từ (bigram) giữ nguyên dấu tiếng Việt gốc
    for (let i = 0; i < normWords.length - 1; i++) {
      const a = normWords[i];
      const b = normWords[i + 1];
      if (STOPWORDS.has(a) || STOPWORDS.has(b) || /^\d+$/.test(a) || /^\d+$/.test(b)) continue;
      if (a.length < 2 || b.length < 2) continue;
      const key = `${a} ${b}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const display = `${rawWords[i].toLowerCase()} ${rawWords[i + 1].toLowerCase()}`;
      const entry = phraseStats.get(key) || { count: 0, users: new Set(), displayCounts: new Map(), isPhrase: true };
      entry.count += 1;
      entry.users.add(item.authorId);
      entry.displayCounts.set(display, (entry.displayCounts.get(display) || 0) + 1);
      phraseStats.set(key, entry);
    }

    // Từ đơn dài >= 4 ký tự (tránh từ viết tắt vô nghĩa 2-3 ký tự như sv, ben, con, noi)
    for (let i = 0; i < normWords.length; i++) {
      const w = normWords[i];
      if (w.length < 4 || STOPWORDS.has(w) || /^\d+$/.test(w)) continue;
      if (seen.has(w)) continue;
      seen.add(w);

      const display = rawWords[i].toLowerCase();
      const entry = phraseStats.get(w) || { count: 0, users: new Set(), displayCounts: new Map(), isPhrase: false };
      entry.count += 1;
      entry.users.add(item.authorId);
      entry.displayCounts.set(display, (entry.displayCounts.get(display) || 0) + 1);
      phraseStats.set(w, entry);
    }
  }

  const ranked = [...phraseStats.entries()]
    .filter(([, s]) => s.count >= 2)
    .map(([key, s]) => {
      let bestDisplay = key;
      let bestCnt = -1;
      for (const [disp, cnt] of s.displayCounts.entries()) {
        if (cnt > bestCnt) { bestCnt = cnt; bestDisplay = disp; }
      }
      return {
        key,
        display: bestDisplay,
        score: s.count * (1 + 0.4 * s.users.size) * (s.isPhrase ? 2.2 : 1.0)
      };
    })
    .sort((a, b) => b.score - a.score);

  // Loại bỏ từ đơn bị trùng nằm trong cụm 2 từ đã chọn
  const chosen = [];
  for (const cand of ranked) {
    if (chosen.length >= limit) break;
    if (chosen.some((c) => c.key.includes(cand.key) || cand.key.includes(c.key))) continue;
    chosen.push(cand);
  }
  return chosen.map((x) => x.display);
}

/**
 * Gộp các tin nhắn ngắn liên tiếp của cùng 1 người trong vòng 90 giây thành 1 lượt nói hoàn chỉnh
 * giúp bản tóm tắt đọc tự nhiên, dễ hiểu ngữ cảnh hơn hẳn việc cắt từng dòng lẻ.
 */
function mergeAuthorBursts(humanItems) {
  const utterances = [];
  for (const item of humanItems) {
    const prev = utterances[utterances.length - 1];
    const canMerge = prev
      && prev.authorId === item.authorId
      && (item.createdTimestamp - prev.lastTimestamp) <= 90_000
      && prev.cleanText.length > 0
      && item.cleanText.length > 0
      && (prev.cleanText.length + item.cleanText.length) <= 280;

    if (canMerge) {
      prev.cleanText = `${prev.cleanText}. ${item.cleanText}`;
      prev.lastTimestamp = item.createdTimestamp;
      prev.reactionCount += item.reactionCount;
      prev.hasAttachment = prev.hasAttachment || item.hasAttachment;
      prev.hasUrl = prev.hasUrl || item.hasUrl;
      prev.burstCount += 1;
    } else {
      utterances.push({
        ...item,
        lastTimestamp: item.createdTimestamp,
        burstCount: 1
      });
    }
  }
  return utterances;
}

/**
 * Tạo bản tóm tắt có cấu trúc từ danh sách tin nhắn đã lọc trong khoảng [fromMs, toMs].
 */
function summarizeMessages(messages, { guild = null, guildId, channelId, channelName, fromMs, toMs, truncated = false }) {
  const sorted = [...messages].sort((a, b) => a.createdTimestamp - b.createdTimestamp);
  const humanItems = [];
  let botCount = 0;
  const replyTargets = new Map();
  const links = [];
  let attachmentCount = 0;

  for (const m of sorted) {
    if (m.author?.bot) {
      botCount++;
      continue;
    }
    const cleanText = cleanMessageContent(m.content, guild);
    const urls = String(m.content || '').match(/https?:\/\/[^\s<>]+/g) || [];
    for (const u of urls) if (links.length < 5 && !links.includes(u)) links.push(u);
    const attSize = m.attachments?.size ?? (Array.isArray(m.attachments) ? m.attachments.length : 0);
    attachmentCount += attSize;

    const refId = m.reference?.messageId;
    if (refId) replyTargets.set(refId, (replyTargets.get(refId) || 0) + 1);

    const reactionCount = m.reactions?.cache
      ? [...m.reactions.cache.values()].reduce((sum, r) => sum + (r.count || 0), 0)
      : 0;

    const authorName = m.member?.displayName || m.author?.globalName || m.author?.username || 'Thành viên';
    humanItems.push({
      id: m.id,
      authorId: m.author?.id || 'unknown',
      authorName,
      cleanText,
      createdTimestamp: m.createdTimestamp,
      reactionCount,
      hasAttachment: attSize > 0,
      hasUrl: urls.length > 0
    });
  }

  const speakerMap = new Map();
  for (const item of humanItems) {
    const prev = speakerMap.get(item.authorId) || { id: item.authorId, name: item.authorName, count: 0 };
    prev.count++;
    speakerMap.set(item.authorId, prev);
  }
  const topSpeakers = [...speakerMap.values()].sort((a, b) => b.count - a.count).slice(0, 5);

  const utterances = mergeAuthorBursts(humanItems);
  const topics = extractTopics(utterances);
  const normTopics = topics.map((t) => stripAccents(t).toLowerCase());

  // Chấm điểm từng lượt nói đã gộp để trích ý chính rõ ràng theo diễn biến thời gian
  const scored = utterances
    .filter((item) => item.cleanText.length >= 12 || item.hasAttachment || item.hasUrl)
    .map((item) => {
      const norm = stripAccents(item.cleanText).toLowerCase();
      let score = Math.min(4, item.cleanText.length / 45);
      score += item.reactionCount * 2.5;
      score += (replyTargets.get(item.id) || 0) * 3;
      if (item.burstCount > 1) score += 1.2;
      if (item.cleanText.includes('?') && item.cleanText.length >= 12) score += 2.2;
      if (item.hasUrl || item.hasAttachment) score += 1.2;
      for (const kw of ACTION_KEYWORDS) {
        if (norm.includes(kw)) { score += 1.8; break; }
      }
      for (const t of normTopics) {
        if (norm.includes(t)) { score += 1.5; break; }
      }
      return { ...item, score };
    })
    .sort((a, b) => b.score - a.score);

  const picked = [];
  const perUser = new Map();
  for (const item of scored) {
    if (picked.length >= 7) break;
    const used = perUser.get(item.authorId) || 0;
    if (used >= 3 && scored.length > 7) continue;
    perUser.set(item.authorId, used + 1);
    picked.push(item);
  }
  picked.sort((a, b) => a.createdTimestamp - b.createdTimestamp);

  const questions = utterances
    .filter((item) => item.cleanText.includes('?') && item.cleanText.length >= 12)
    .slice(-4);

  const highlightsText = picked.length
    ? picked.map((item) => {
        const body = item.cleanText ? clip(item.cleanText, 130) : '[Gửi tệp đính kèm]';
        const link = guildId && channelId && item.id
          ? ` ([xem](https://discord.com/channels/${guildId}/${channelId}/${item.id}))`
          : '';
        return `• \`${formatHHMM(item.createdTimestamp)}\` **${clip(item.authorName, 22)}**: ${body}${link}`;
      }).join('\n')
    : 'Chưa có tin nhắn nội dung dài nổi bật.';

  const speakersText = topSpeakers.length
    ? topSpeakers.map((s, idx) => {
        const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : '•';
        const pct = Math.round((s.count / Math.max(1, humanItems.length)) * 100);
        return `${medal} <@${s.id}> — **${s.count}** tin (\`${pct}%\`)`;
      }).join('\n')
    : 'Không có';

  const questionsText = questions.length
    ? questions.map((q) => `• \`${formatHHMM(q.createdTimestamp)}\` **${clip(q.authorName, 20)}**: ${clip(q.cleanText, 110)}`).join('\n')
    : null;

  const extras = [];
  if (links.length) extras.push(...links.slice(0, 3).map((u) => `• ${clip(u, 90)}`));
  if (attachmentCount > 0) extras.push(`• 📎 **${attachmentCount}** tệp/ảnh đã được gửi`);

  // Viết đoạn tóm tắt rõ nghĩa: nêu rõ người mở đầu/tham gia, từ khoá có dấu và 2-3 ý chính trực tiếp từ cuộc trò chuyện
  const activityTone = humanItems.length >= 300 ? 'rất sôi nổi' : humanItems.length >= 60 ? 'khá sôi nổi' : 'nhẹ nhàng';
  const leadSpeakers = topSpeakers.slice(0, 2).map((s) => `<@${s.id}>`).join(' và ');
  const topicPhrase = topics.length
    ? `xoay quanh: ${topics.slice(0, 4).map((t) => `**${t}**`).join(', ')}`
    : 'gồm các trao đổi ngắn trong kênh';
  const keyRecap = picked.slice(0, 3).map((p) => {
    const snippet = clip(p.cleanText || '[gửi tệp]', 95);
    return `— **${clip(p.authorName, 18)}** (${formatHHMM(p.createdTimestamp)}): *"${snippet}"*`;
  });

  const narrativeParts = [
    `Cuộc trò chuyện tại **#${channelName || 'kênh'}** diễn ra ${activityTone} (**${humanItems.length}** tin nhắn từ **${speakerMap.size}** người${leadSpeakers ? `, chính là ${leadSpeakers}` : ''}), ${topicPhrase}.`
  ];
  if (keyRecap.length) {
    narrativeParts.push('', '**📌 Diễn biến chính:**', ...keyRecap);
  }
  if (questions.length) {
    narrativeParts.push(`❓ Có **${questions.length}** câu hỏi đang cần chú ý bên dưới.`);
  }
  const narrativeText = narrativeParts.join('\n');

  return {
    channelName,
    fromMs,
    toMs,
    totalMessages: sorted.length,
    humanMessages: humanItems.length,
    botMessages: botCount,
    participantCount: speakerMap.size,
    truncated,
    topics,
    narrativeText: clip(narrativeText, 900),
    speakersText: clip(speakersText, 1000),
    highlightsText: clip(highlightsText, 1000),
    questionsText: questionsText ? clip(questionsText, 1000) : null,
    extrasText: extras.length ? clip(extras.join('\n'), 1000) : null
  };
}

module.exports = {
  parseTimeStart,
  summarizeMessages,
  cleanMessageContent,
  MAX_LOOKBACK_MS
};
