'use strict';

const crypto = require('crypto');
const db = require('../database/db');

db.exec(`
  CREATE TABLE IF NOT EXISTS love_marriages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    userA TEXT NOT NULL,
    userB TEXT NOT NULL,
    marriedAt INTEGER NOT NULL,
    intimacy INTEGER NOT NULL DEFAULT 0,
    bio TEXT NOT NULL DEFAULT '',
    lastInteractAt INTEGER NOT NULL DEFAULT 0,
    UNIQUE(guildId, userA),
    UNIQUE(guildId, userB)
  );

  CREATE TABLE IF NOT EXISTS love_proposals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    fromUserId TEXT NOT NULL,
    toUserId TEXT NOT NULL,
    message TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    createdAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS love_photos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    marriageId INTEGER NOT NULL,
    guildId TEXT NOT NULL,
    authorId TEXT NOT NULL,
    url TEXT NOT NULL,
    caption TEXT NOT NULL DEFAULT '',
    createdAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS love_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    marriageId INTEGER NOT NULL,
    guildId TEXT NOT NULL,
    authorId TEXT NOT NULL,
    content TEXT NOT NULL,
    createdAt INTEGER NOT NULL
  );
`);

const MAX_PHOTOS_PER_MARRIAGE = 12;
const MAX_NOTES_PER_MARRIAGE = 30;
const INTERACT_COOLDOWN_MS = 4 * 60 * 60 * 1000;   // 4 tiếng
const PROPOSAL_TTL_MS = 72 * 60 * 60 * 1000;       // 72 giờ (3 ngày) — bền bỉ qua mọi lần restart/sập bot

function notifyBackup(reason = 'love') {
  try {
    const backup = require('../monitor/backup');
    if (backup && typeof backup.triggerBackupSoon === 'function') {
      backup.triggerBackupSoon(reason);
    }
  } catch {
    /* bỏ qua khi chạy test độc lập */
  }
}

const INTERACT_ACTIONS = {
  hug:        { label: 'Ôm thật chặt',              emoji: '🫂', gain: 10, text: 'vừa trao một cái ôm ấm áp cho',                  badge: 'WARM EMBRACE',    gifKey: 'hug' },
  kiss:       { label: 'Hôn má ngọt ngào',          emoji: '😘', gain: 12, text: 'vừa gửi một nụ hôn ngọt ngào tới',               badge: 'SWEET KISS',      gifKey: 'kiss' },
  peck:       { label: 'Hôn trán dịu dàng',         emoji: '💋', gain: 11, text: 'vừa khẽ đặt một nụ hôn dịu dàng lên trán',       badge: 'FOREHEAD PECK',   gifKey: 'peck' },
  cuddle:     { label: 'Ôm ấp vỗ về',               emoji: '🫶', gain: 12, text: 'vừa rúc vào lòng ôm ấp thật dịu dàng bên',       badge: 'COZY CUDDLE',     gifKey: 'cuddle' },
  pat:        { label: 'Xoa đầu cưng chiều',        emoji: '🫳', gain: 9,  text: 'vừa nhẹ nhàng xoa đầu cưng chiều',               badge: 'GENTLE PAT',      gifKey: 'pat' },
  hand:       { label: 'Nắm tay đi dạo',            emoji: '🤝', gain: 8,  text: 'vừa đan tay đi dạo thật tình tứ cùng',           badge: 'HAND IN HAND',    gifKey: 'handhold' },
  feed:       { label: 'Đút đồ ăn ngọt',            emoji: '🍰', gain: 11, text: 'vừa tận tay đút món ngon thật ngọt ngào cho',    badge: 'SWEET TREAT',     gifKey: 'feed' },
  poke:       { label: 'Chọc má đáng yêu',          emoji: '👉', gain: 8,  text: 'vừa chọc nhẹ lên má trêu ghẹo đáng yêu với',     badge: 'CUTE POKE',       gifKey: 'poke' },
  tickle:     { label: 'Cù lét trêu đùa',           emoji: '🤭', gain: 9,  text: 'vừa cù lét làm bật cười rộn rã bên',             badge: 'PLAYFUL TICKLE',  gifKey: 'tickle' },
  blush:      { label: 'Thả thính làm đỏ mặt',      emoji: '😳', gain: 13, text: 'vừa buông lời thả thính cực ngọt khiến đỏ mặt',  badge: 'NEON BLUSH',      gifKey: 'blush' },
  wink:       { label: 'Nháy mắt tình ý',           emoji: '😉', gain: 9,  text: 'vừa nháy mắt gửi tín hiệu tình ý tới',           badge: 'SWEET WINK',      gifKey: 'wink' },
  sleep:      { label: 'Tựa vai ngủ ngon',          emoji: '😴', gain: 12, text: 'vừa khẽ tựa đầu lên vai ngủ yên bình bên',       badge: 'PEACEFUL NAP',    gifKey: 'sleep' },
  flower:     { label: 'Tặng bó hoa tươi',          emoji: '💐', gain: 15, text: 'vừa tặng một bó hoa rực rỡ cho',                 badge: 'NEON BOUQUET',    gifKey: 'smile' },
  date:       { label: 'Hẹn hò lãng mạn',           emoji: '🕯️', gain: 18, text: 'vừa có buổi hẹn hò lãng mạn dưới ánh nến cùng',  badge: 'MIDNIGHT DATE',   gifKey: 'blush' },
  gift:       { label: 'Tặng quà bất ngờ',          emoji: '🎁', gain: 16, text: 'vừa gửi một hộp quà bí mật đầy yêu thương tới',  badge: 'SURPRISE GIFT',   gifKey: 'happy' },
  stargaze:   { label: 'Ngắm sao đêm cùng nhau',    emoji: '🌌', gain: 14, text: 'vừa cùng ngắm bầu trời đầy sao đêm bên',         badge: 'STARGAZING',      gifKey: 'wink' },
  coffee:     { label: 'Đi cà phê chill cùng nhau', emoji: '☕', gain: 11, text: 'vừa rủ đi uống cà phê chill tâm sự cùng',        badge: 'COFFEE CHILL',    gifKey: 'smile' },
  dance:      { label: 'Khiêu vũ dưới ánh neon',    emoji: '💃', gain: 15, text: 'vừa xoay vòng khiêu vũ đầy cuốn hút bên',        badge: 'NEON DANCE',      gifKey: 'dance' },
  loveletter: { label: 'Gửi thư tình bí mật',       emoji: '💌', gain: 17, text: 'vừa nắn nót viết một lá thư tình bí mật gửi',    badge: 'LOVE LETTER',     gifKey: 'blush' },
  promise:    { label: 'Thề nguyện gắn kết',        emoji: '💍', gain: 20, text: 'vừa trao lời hứa gắn kết trọn vẹn dành cho',     badge: 'ETERNAL PROMISE', gifKey: 'handhold' }
};

function pickRandomActionKey() {
  const keys = Object.keys(INTERACT_ACTIONS);
  return keys[crypto.randomInt(keys.length)];
}

/**
 * Lấy ảnh GIF động SFW tương ứng cho hành động love (timeout ngắn, lỗi mạng tự trả null để fallback sang banner GZW).
 */
async function fetchLoveActionGif(actionKey, timeoutMs = 2400) {
  if (typeof fetch !== 'function') return null;
  const act = INTERACT_ACTIONS[actionKey] || INTERACT_ACTIONS.hug;
  const endpoint = act.gifKey || 'hug';
  try {
    const res = await fetch(`https://api.nekos.best/api/v2/${encodeURIComponent(endpoint)}`, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: 'application/json' }
    });
    if (!res.ok) return null;
    const data = await res.json();
    const item = Array.isArray(data?.results) ? data.results[0] : null;
    if (!item?.url || !/^https?:\/\//i.test(item.url)) return null;
    return { url: item.url, animeName: item.anime_name || '' };
  } catch {
    return null;
  }
}

/**
 * Tính % hợp nhau CỐ ĐỊNH 100% (deterministic & symmetric):
 * - (A, B) hay (B, A) check bao nhiêu lần cũng trả về ĐÚNG 1 con số % duy nhất.
 * - Dùng SHA-256 trên cặp ID đã sắp xếp, phân bố đều 0..100%.
 */
function computeLoveCompatibility(guildId, userId1, userId2) {
  const id1 = String(userId1 || '').trim();
  const id2 = String(userId2 || '').trim();
  if (id1 && id1 === id2) {
    return {
      percent: 100,
      mind: 100,
      heart: 100,
      destiny: 100,
      tier: 'self',
      badge: 'SOLO ECLIPSE',
      headline: 'Tự tỏa sáng ở tần số 100%',
      subtitle: 'Yêu thương bản thân luôn là liên kết bền bỉ nhất vũ trụ GZW.',
      advice: 'Hôm nay nhớ tự thưởng cho mình một chút thời gian thật chill nhé!'
    };
  }

  const [a, b] = [id1, id2].sort();
  const digest = crypto
    .createHash('sha256')
    .update(`gzw-love-compat-v1:${String(guildId || 'global')}:${a}:${b}`)
    .digest();

  const raw = digest.readUInt32BE(0);
  const percent = raw % 101; // 0..100 cố định vĩnh viễn cho cặp đôi này
  const mind = 35 + (digest.readUInt16BE(4) % 66);
  const heart = 35 + (digest.readUInt16BE(6) % 66);
  const destiny = 35 + (digest.readUInt16BE(8) % 66);

  let tier;
  let badge;
  let headline;
  let subtitle;
  let advice;

  if (percent >= 92) {
    tier = 'soulmate';
    badge = 'SOULMATE SYNC';
    headline = 'Tần số linh hồn trùng khớp tuyệt đối';
    subtitle = 'Chỉ số hiếm trong hệ thống GZW — hai bạn sinh ra để song hành cùng nhau.';
    advice = 'Khóa kèo ngay bằng `/love marry` để mở không gian Mái Ấm GZW độc quyền!';
  } else if (percent >= 78) {
    tier = 'high';
    badge = 'COSMIC HARMONY';
    headline = 'Cộng hưởng năng lượng cực mạnh';
    subtitle = 'Tâm ý và cảm xúc bắt sóng cực nhanh, rất dễ tiến xa cùng nhau.';
    advice = 'Thử gửi lời cầu hôn bằng `/love marry` xem đối phương có gật đầu không nhé!';
  } else if (percent >= 60) {
    tier = 'good';
    badge = 'NEON SPARK';
    headline = 'Tín hiệu kết nối rất sáng';
    subtitle = 'Nền tảng hòa hợp tốt, càng tương tác nhiều càng dễ bùng lên tia lửa.';
    advice = 'Rủ nhau vào voice nghe nhạc hoặc chơi vài ván game để tăng độ ăn ý!';
  } else if (percent >= 40) {
    tier = 'warm';
    badge = 'ORBIT DRIFT';
    headline = 'Quỹ đạo giao nhau đầy thú vị';
    subtitle = 'Hai cá tính riêng biệt nhưng đủ điểm chạm để tìm hiểu lâu dài.';
    advice = 'Chủ động bắt chuyện thêm chút nữa, nhiều câu chuyện đẹp bắt đầu từ đây.';
  } else if (percent >= 20) {
    tier = 'shy';
    badge = 'POLAR MAGNET';
    headline = 'Hai cực đối lập đầy bí ẩn';
    subtitle = 'Khác biệt rõ nét về nhịp sóng, nhưng chính sự trái dấu lại tạo nên sức hút riêng.';
    advice = 'Đừng vội kết luận — cứ đồng hành một thời gian xem ai là người rung động trước!';
  } else {
    tier = 'friend';
    badge = 'SQUAD ALLY';
    headline = 'Đồng đội ăn ý hơn là người yêu';
    subtitle = 'Tần số thiên về tình bạn chí cốt — kề vai sát cánh vui vẻ không áp lực.';
    advice = 'Giữ vibe chiến hữu gánh team cực cháy là chuẩn bài nhất!';
  }

  return { percent, mind, heart, destiny, tier, badge, headline, subtitle, advice };
}

function getCoupleRank(intimacy) {
  const pts = Math.max(0, Number(intimacy) || 0);
  if (pts >= 1000) return { name: 'Vĩnh Cửu', emoji: '👑' };
  if (pts >= 500) return { name: 'Tri Kỷ Ngân Hà', emoji: '💎' };
  if (pts >= 250) return { name: 'Gắn Kết Sâu Sắc', emoji: '💖' };
  if (pts >= 100) return { name: 'Cộng Hưởng', emoji: '✨' };
  if (pts >= 30) return { name: 'Khởi Sắc', emoji: '🔮' };
  return { name: 'Mới Kết Đôi', emoji: '💍' };
}

function getMarriageByUser(guildId, userId) {
  return db.prepare(`
    SELECT * FROM love_marriages
    WHERE guildId = ? AND (userA = ? OR userB = ?)
    LIMIT 1
  `).get(String(guildId), String(userId), String(userId)) || null;
}

function getMarriageById(marriageId) {
  return db.prepare('SELECT * FROM love_marriages WHERE id = ?').get(Number(marriageId)) || null;
}

function getMarriedDays(marriage, nowMs = Date.now()) {
  if (!marriage?.marriedAt) return 0;
  return Math.max(0, Math.floor((nowMs - Number(marriage.marriedAt)) / 86_400_000));
}

function formatDateVn(ts) {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    }).format(new Date(ts));
  } catch {
    const d = new Date(Number(ts) + 7 * 3600_000);
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
  }
}

function createProposal(guildId, fromUserId, toUserId, message = '') {
  const gId = String(guildId);
  const fromId = String(fromUserId);
  const toId = String(toUserId);

  if (fromId === toId) return { ok: false, error: 'SELF' };
  if (getMarriageByUser(gId, fromId)) return { ok: false, error: 'SENDER_MARRIED' };
  if (getMarriageByUser(gId, toId)) return { ok: false, error: 'TARGET_MARRIED' };

  const now = Date.now();
  // Dọn các lời cầu hôn cũ quá hạn của người này
  db.prepare("UPDATE love_proposals SET status = 'expired' WHERE guildId = ? AND fromUserId = ? AND status = 'pending' AND createdAt < ?")
    .run(gId, fromId, now - PROPOSAL_TTL_MS);

  const dup = db.prepare("SELECT * FROM love_proposals WHERE guildId = ? AND fromUserId = ? AND toUserId = ? AND status = 'pending' LIMIT 1")
    .get(gId, fromId, toId);
  if (dup) return { ok: false, error: 'PENDING_EXISTS', proposal: dup };

  const res = db.prepare(`
    INSERT INTO love_proposals (guildId, fromUserId, toUserId, message, status, createdAt)
    VALUES (?, ?, ?, ?, 'pending', ?)
  `).run(gId, fromId, toId, String(message || '').trim().slice(0, 220), now);

  notifyBackup('love-proposal');
  return {
    ok: true,
    proposal: db.prepare('SELECT * FROM love_proposals WHERE id = ?').get(res.lastInsertRowid)
  };
}

const acceptProposalTx = db.transaction((proposalId, actorUserId, fallback = null) => {
  const actorId = String(actorUserId);
  const prop = Number.isFinite(Number(proposalId))
    ? db.prepare('SELECT * FROM love_proposals WHERE id = ?').get(Number(proposalId))
    : null;

  if (prop) {
    if (prop.status !== 'pending') return { ok: false, error: 'NOT_FOUND' };
    if (actorId !== prop.toUserId) return { ok: false, error: 'NOT_TARGET' };
    if (Date.now() - prop.createdAt > PROPOSAL_TTL_MS) {
      db.prepare("UPDATE love_proposals SET status = 'expired' WHERE id = ?").run(prop.id);
      return { ok: false, error: 'EXPIRED' };
    }
    if (getMarriageByUser(prop.guildId, prop.fromUserId) || getMarriageByUser(prop.guildId, prop.toUserId)) {
      db.prepare("UPDATE love_proposals SET status = 'cancelled' WHERE id = ?").run(prop.id);
      return { ok: false, error: 'ALREADY_MARRIED' };
    }

    const [userA, userB] = [prop.fromUserId, prop.toUserId].sort();
    const now = Date.now();
    const ins = db.prepare(`
      INSERT INTO love_marriages (guildId, userA, userB, marriedAt, intimacy, bio, lastInteractAt)
      VALUES (?, ?, ?, ?, 0, ?, 0)
    `).run(prop.guildId, userA, userB, now, prop.message ? prop.message.slice(0, 120) : '');

    db.prepare("UPDATE love_proposals SET status = 'accepted' WHERE id = ?").run(prop.id);
    db.prepare("UPDATE love_proposals SET status = 'cancelled' WHERE guildId = ? AND status = 'pending' AND (fromUserId IN (?, ?) OR toUserId IN (?, ?))")
      .run(prop.guildId, userA, userB, userA, userB);

    return {
      ok: true,
      marriage: db.prepare('SELECT * FROM love_marriages WHERE id = ?').get(ins.lastInsertRowid)
    };
  }

  // Fallback bền bỉ: nếu bot sập/restart mất bản ghi proposal chưa kịp đồng bộ, vẫn khôi phục được từ customId!
  if (fallback && fallback.guildId && fallback.fromUserId && fallback.toUserId) {
    const gId = String(fallback.guildId);
    const fromId = String(fallback.fromUserId);
    const toId = String(fallback.toUserId);
    const createdAt = Number(fallback.createdAt) || 0;

    if (actorId !== toId) return { ok: false, error: 'NOT_TARGET' };
    if (createdAt && Date.now() - createdAt > PROPOSAL_TTL_MS) {
      return { ok: false, error: 'EXPIRED' };
    }
    if (fromId === toId) return { ok: false, error: 'NOT_FOUND' };
    if (getMarriageByUser(gId, fromId) || getMarriageByUser(gId, toId)) {
      return { ok: false, error: 'ALREADY_MARRIED' };
    }

    const [userA, userB] = [fromId, toId].sort();
    const now = Date.now();
    const ins = db.prepare(`
      INSERT INTO love_marriages (guildId, userA, userB, marriedAt, intimacy, bio, lastInteractAt)
      VALUES (?, ?, ?, ?, 0, '', 0)
    `).run(gId, userA, userB, now);

    db.prepare("UPDATE love_proposals SET status = 'cancelled' WHERE guildId = ? AND status = 'pending' AND (fromUserId IN (?, ?) OR toUserId IN (?, ?))")
      .run(gId, userA, userB, userA, userB);

    return {
      ok: true,
      recovered: true,
      marriage: db.prepare('SELECT * FROM love_marriages WHERE id = ?').get(ins.lastInsertRowid)
    };
  }

  return { ok: false, error: 'NOT_FOUND' };
});

function acceptProposal(proposalId, actorUserId, fallback = null) {
  const res = acceptProposalTx(proposalId, actorUserId, fallback);
  if (res.ok) notifyBackup('love-marry');
  return res;
}

function declineProposal(proposalId, actorUserId, fallback = null) {
  const actorId = String(actorUserId);
  const prop = Number.isFinite(Number(proposalId))
    ? db.prepare('SELECT * FROM love_proposals WHERE id = ?').get(Number(proposalId))
    : null;

  if (prop) {
    if (prop.status !== 'pending') return { ok: false, error: 'NOT_FOUND' };
    if (actorId !== prop.toUserId && actorId !== prop.fromUserId) {
      return { ok: false, error: 'NOT_PARTICIPANT' };
    }
    db.prepare("UPDATE love_proposals SET status = 'declined' WHERE id = ?").run(prop.id);
    notifyBackup('love-decline');
    return { ok: true, proposal: prop };
  }

  if (fallback && fallback.fromUserId && fallback.toUserId) {
    if (actorId !== String(fallback.toUserId) && actorId !== String(fallback.fromUserId)) {
      return { ok: false, error: 'NOT_PARTICIPANT' };
    }
    return { ok: true, recovered: true, proposal: fallback };
  }

  return { ok: false, error: 'NOT_FOUND' };
}

function divorceMarriage(marriageId, actorUserId) {
  const m = getMarriageById(marriageId);
  if (!m) return { ok: false, error: 'NOT_FOUND' };
  if (String(actorUserId) !== m.userA && String(actorUserId) !== m.userB) {
    return { ok: false, error: 'NOT_PARTNER' };
  }
  db.transaction(() => {
    db.prepare('DELETE FROM love_photos WHERE marriageId = ?').run(m.id);
    db.prepare('DELETE FROM love_notes WHERE marriageId = ?').run(m.id);
    db.prepare('DELETE FROM love_marriages WHERE id = ?').run(m.id);
  })();
  notifyBackup('love-divorce');
  return { ok: true, marriage: m };
}

function updateCoupleBio(guildId, userId, bio) {
  const m = getMarriageByUser(guildId, userId);
  if (!m) return { ok: false, error: 'NOT_MARRIED' };
  const clean = String(bio || '').trim().slice(0, 140);
  db.prepare('UPDATE love_marriages SET bio = ? WHERE id = ?').run(clean, m.id);
  notifyBackup('love-bio');
  return { ok: true, marriage: getMarriageById(m.id) };
}

function addCouplePhoto(guildId, userId, url, caption = '') {
  const m = getMarriageByUser(guildId, userId);
  if (!m) return { ok: false, error: 'NOT_MARRIED' };
  const cleanUrl = String(url || '').trim();
  if (!/^https?:\/\/\S+$/i.test(cleanUrl)) return { ok: false, error: 'INVALID_URL' };

  const count = db.prepare('SELECT COUNT(*) AS c FROM love_photos WHERE marriageId = ?').get(m.id).c;
  if (count >= MAX_PHOTOS_PER_MARRIAGE) return { ok: false, error: 'LIMIT_REACHED', max: MAX_PHOTOS_PER_MARRIAGE };

  const res = db.prepare(`
    INSERT INTO love_photos (marriageId, guildId, authorId, url, caption, createdAt)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(m.id, String(guildId), String(userId), cleanUrl, String(caption || '').trim().slice(0, 100), Date.now());

  db.prepare('UPDATE love_marriages SET intimacy = intimacy + 5 WHERE id = ?').run(m.id);
  notifyBackup('love-photo');
  return {
    ok: true,
    photo: db.prepare('SELECT * FROM love_photos WHERE id = ?').get(res.lastInsertRowid),
    marriage: getMarriageById(m.id)
  };
}

function listCouplePhotos(marriageId) {
  return db.prepare('SELECT * FROM love_photos WHERE marriageId = ? ORDER BY id DESC LIMIT ?')
    .all(Number(marriageId), MAX_PHOTOS_PER_MARRIAGE);
}

function addCoupleNote(guildId, userId, content) {
  const m = getMarriageByUser(guildId, userId);
  if (!m) return { ok: false, error: 'NOT_MARRIED' };
  const clean = String(content || '').trim().slice(0, 180);
  if (!clean) return { ok: false, error: 'EMPTY' };

  const res = db.prepare(`
    INSERT INTO love_notes (marriageId, guildId, authorId, content, createdAt)
    VALUES (?, ?, ?, ?, ?)
  `).run(m.id, String(guildId), String(userId), clean, Date.now());

  // Giữ tối đa MAX_NOTES_PER_MARRIAGE ghi chú gần nhất
  db.prepare(`
    DELETE FROM love_notes
    WHERE marriageId = ? AND id NOT IN (
      SELECT id FROM love_notes WHERE marriageId = ? ORDER BY id DESC LIMIT ?
    )
  `).run(m.id, m.id, MAX_NOTES_PER_MARRIAGE);

  db.prepare('UPDATE love_marriages SET intimacy = intimacy + 5 WHERE id = ?').run(m.id);
  notifyBackup('love-note');
  return {
    ok: true,
    note: db.prepare('SELECT * FROM love_notes WHERE id = ?').get(res.lastInsertRowid),
    marriage: getMarriageById(m.id)
  };
}

function listCoupleNotes(marriageId, limit = 8) {
  return db.prepare('SELECT * FROM love_notes WHERE marriageId = ? ORDER BY id DESC LIMIT ?')
    .all(Number(marriageId), limit);
}

function interactWithPartner(guildId, userId, actionKey = 'hug', nowMs = Date.now()) {
  const m = getMarriageByUser(guildId, userId);
  if (!m) return { ok: false, error: 'NOT_MARRIED' };

  const act = INTERACT_ACTIONS[actionKey] || INTERACT_ACTIONS.hug;
  const elapsed = nowMs - (Number(m.lastInteractAt) || 0);
  if (m.lastInteractAt && elapsed < INTERACT_COOLDOWN_MS) {
    return {
      ok: false,
      error: 'COOLDOWN',
      remainingMs: INTERACT_COOLDOWN_MS - elapsed,
      nextAt: Number(m.lastInteractAt) + INTERACT_COOLDOWN_MS
    };
  }

  db.prepare('UPDATE love_marriages SET intimacy = intimacy + ?, lastInteractAt = ? WHERE id = ?')
    .run(act.gain, nowMs, m.id);

  notifyBackup('love-interact');
  const updated = getMarriageById(m.id);
  const partnerId = updated.userA === String(userId) ? updated.userB : updated.userA;
  return { ok: true, action: act, marriage: updated, partnerId };
}

function getTopCouples(guildId, limit = 10) {
  return db.prepare(`
    SELECT * FROM love_marriages
    WHERE guildId = ?
    ORDER BY intimacy DESC, marriedAt ASC
    LIMIT ?
  `).all(String(guildId), limit);
}

module.exports = {
  MAX_PHOTOS_PER_MARRIAGE,
  MAX_NOTES_PER_MARRIAGE,
  INTERACT_COOLDOWN_MS,
  PROPOSAL_TTL_MS,
  INTERACT_ACTIONS,
  pickRandomActionKey,
  fetchLoveActionGif,
  computeLoveCompatibility,
  getCoupleRank,
  getMarriageByUser,
  getMarriageById,
  getMarriedDays,
  formatDateVn,
  createProposal,
  acceptProposal,
  declineProposal,
  divorceMarriage,
  updateCoupleBio,
  addCouplePhoto,
  listCouplePhotos,
  addCoupleNote,
  listCoupleNotes,
  interactWithPartner,
  getTopCouples
};
