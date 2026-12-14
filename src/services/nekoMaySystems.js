'use strict';

/**
 * Hệ thống Tiện Ích, Trò Chơi Dân Gian, Bói Bài Tây & Tương Tác Cộng Đồng GZW
 * Bản quyền: HQMT • GZW Team
 */

const crypto = require('crypto');
const { spawn } = require('child_process');
const db = require('../database/db');
const eco = require('../database/economy');
const gzw = require('../config/core');
const { GZW_COLORS, gzwDivider, gzwEmbed } = require('./theme');

let ffmpegPath = process.env.FFMPEG_PATH || 'ffmpeg';
try {
  const ff = require('ffmpeg-static');
  if (ff && !process.env.FFMPEG_PATH) ffmpegPath = ff;
} catch { /* fallback hệ thống */ }

db.exec(`
  CREATE TABLE IF NOT EXISTS pending_online_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    fromUserId TEXT NOT NULL,
    toUserId TEXT NOT NULL,
    content TEXT NOT NULL,
    createdAt INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_online_notes_target ON pending_online_notes (guildId, toUserId);

  CREATE TABLE IF NOT EXISTS daily_greeting_schedules (
    guildId TEXT PRIMARY KEY,
    channelId TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    lastMorningKey TEXT NOT NULL DEFAULT '',
    lastNightKey TEXT NOT NULL DEFAULT '',
    updatedAt INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS noitu_word_proposals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guildId TEXT NOT NULL,
    phrase TEXT NOT NULL,
    proposedBy TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    reviewedBy TEXT,
    createdAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS noitu_review_channels (
    guildId TEXT PRIMARY KEY,
    channelId TEXT NOT NULL,
    updatedAt INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS bot_wardrobe (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL, -- avatar | banner
    imageUrl TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT '',
    addedBy TEXT NOT NULL,
    createdAt INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS boivui_daily (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    dayKey TEXT NOT NULL,
    fortuneIdx INTEGER NOT NULL,
    luckyNum INTEGER NOT NULL,
    claimedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId, dayKey)
  );
`);

function triggerBackup(tag = 'gzw_systems') {
  try {
    require('../monitor/backup').triggerBackupSoon(tag);
  } catch { /* bỏ qua khi chạy test */ }
}

function vnDayKey(ts = Date.now()) {
  const d = new Date(ts + 7 * 3600_000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

/* ============================================================================
 * 1. XOÁ NỀN ẢNH (/avatar rmbg) — Hỗ trợ REMOVE_BG_API_KEY + FFmpeg Smart Cutout
 * ============================================================================ */

function runFfmpegBuffer(args, inputBuf, timeoutMs = 15_000) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    const outChunks = [];
    const errChunks = [];
    const timer = setTimeout(() => {
      try { proc.kill('SIGKILL'); } catch { /* bỏ qua */ }
      reject(new Error('FFmpeg xử lý quá thời gian'));
    }, timeoutMs);

    proc.stdout.on('data', (c) => outChunks.push(c));
    proc.stderr.on('data', (c) => errChunks.push(c));
    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0 && outChunks.length) {
        resolve(Buffer.concat(outChunks));
      } else {
        reject(new Error(Buffer.concat(errChunks).toString('utf8').slice(-240) || `FFmpeg exited ${code}`));
      }
    });

    proc.stdin.on('error', () => {});
    proc.stdin.end(inputBuf);
  });
}

async function detectCornerBgHex(imageBuf) {
  try {
    // Thu về lưới 2x2 pixel ở 4 góc ảnh để nhận diện màu phông nền chủ đạo
    const raw = await runFfmpegBuffer([
      '-hide_banner', '-loglevel', 'error',
      '-i', 'pipe:0',
      '-vf', 'scale=2:2:flags=neighbor',
      '-frames:v', '1',
      '-f', 'rawvideo',
      '-pix_fmt', 'rgb24',
      'pipe:1'
    ], imageBuf, 8000);

    if (raw.length >= 12) {
      const corners = [];
      for (let i = 0; i < 12; i += 3) {
        corners.push([raw[i], raw[i + 1], raw[i + 2]]);
      }
      // Chọn cặp góc gần màu nhau nhất làm màu nền chuẩn
      let best = corners[0];
      let bestScore = Infinity;
      for (let i = 0; i < corners.length; i++) {
        let distSum = 0;
        for (let j = 0; j < corners.length; j++) {
          if (i === j) continue;
          distSum += Math.abs(corners[i][0] - corners[j][0])
            + Math.abs(corners[i][1] - corners[j][1])
            + Math.abs(corners[i][2] - corners[j][2]);
        }
        if (distSum < bestScore) {
          bestScore = distSum;
          best = corners[i];
        }
      }
      const hex = best.map((v) => v.toString(16).padStart(2, '0')).join('');
      return `0x${hex}`;
    }
  } catch { /* mặc định trắng */ }
  return '0xffffff';
}

async function removeImageBackground(imageUrl) {
  const res = await fetch(imageUrl, { signal: AbortSignal.timeout(12_000) });
  if (!res.ok) throw new Error(`Không tải được ảnh nguồn (HTTP ${res.status})`);
  const arrBuf = await res.arrayBuffer();
  const inputBuf = Buffer.from(arrBuf);
  if (inputBuf.length > 10 * 1024 * 1024) {
    throw new Error('Dung lượng ảnh vượt quá giới hạn 10MB.');
  }

  const apiKey = String(process.env.REMOVE_BG_API_KEY || '').trim();
  if (apiKey) {
    try {
      const form = new FormData();
      form.append('size', 'auto');
      form.append('image_file', new Blob([inputBuf]), 'input.png');
      const apiRes = await fetch('https://api.remove.bg/v1.0/removebg', {
        method: 'POST',
        headers: { 'X-Api-Key': apiKey },
        body: form,
        signal: AbortSignal.timeout(20_000)
      });
      if (apiRes.ok) {
        const outBuf = Buffer.from(await apiRes.arrayBuffer());
        return { ok: true, buffer: outBuf, engine: 'Remove.bg Studio AI', bgColorHex: '#transparent' };
      }
    } catch { /* chuyển sang bộ tách nền nội bộ GZW */ }
  }

  const bgHex = await detectCornerBgHex(inputBuf);
  const outPng = await runFfmpegBuffer([
    '-hide_banner', '-loglevel', 'error',
    '-i', 'pipe:0',
    '-vf', `format=rgba,colorkey=${bgHex}:0.18:0.08`,
    '-frames:v', '1',
    '-f', 'image2pipe',
    '-vcodec', 'png',
    'pipe:1'
  ], inputBuf, 15_000);

  return {
    ok: true,
    buffer: outPng,
    engine: 'GZW Smart Chroma Cutout',
    bgColorHex: `#${bgHex.slice(2).toUpperCase()}`
  };
}

/* ============================================================================
 * 2. SOI AVATAR & CHECK-VAR (/avatar soi & /avatar check-var)
 * ============================================================================ */

const AVATAR_AURAS = [
  { style: '✨ Thần Thái Quý Tộc Kosmos', vibe: 'Ánh nhìn cuốn hút, toát ra khí chất người dẫn đầu khiến ai lướt qua cũng phải dừng lại 3 giây.', color: 'Tím Tinh Vân (Cosmic Violet)' },
  { style: '🌸 Năng Lượng Chữa Lành & Dễ Mến', vibe: 'Avatar mang cảm giác ấm áp, thân thiện, cực kỳ dễ bắt chuyện và luôn tạo thiện cảm đầu tiên.', color: 'Hồng Anh Đào (Sakura Rose)' },
  { style: '❄️ Lạnh Lùng Bí Ẩn (Cool Aesthetic)', vibe: 'Phong cách tối giản nhưng cực nghệ, bề ngoài trầm tính nhưng bên trong cực kỳ sâu sắc.', color: 'Xanh Băng Giá (Cyber Cyan)' },
  { style: '🔥 Cá Tính Bùng Nổ & Năng Động', vibe: 'Tràn đầy sức sống, hài hước và luôn là tâm điểm khuấy động bầu không khí trong kênh chat!', color: 'Đỏ Hổ Phách (Solar Crimson)' },
  { style: '🌙 Nghệ Sĩ Mộng Mơ Đêm Khuya', vibe: 'Đậm chất Anime / Art lãng mạn, hợp thức khuya nghe nhạc và tâm sự chuyện nhân sinh.', color: 'Chàm Ánh Trăng (Moonlight Indigo)' }
];

function analyzeAvatarSoi(user, member = null) {
  const avUrl = (member || user).displayAvatarURL({ size: 1024 });
  const isAnimated = avUrl.includes('/a_') || avUrl.endsWith('.gif');
  const hasGuildAv = Boolean(member?.avatar && member.avatar !== user.avatar);
  const seed = [...String(user.id + (user.avatar || '0'))].reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) % 100_000, 7);
  const aura = AVATAR_AURAS[seed % AVATAR_AURAS.length];
  const score = 84 + (seed % 17); // 84..100
  return {
    avUrl,
    isAnimated,
    hasGuildAv,
    aura,
    score,
    formatLabel: isAnimated ? '🎞️ GIF Động (Nitro Aesthetic)' : '🖼️ Ảnh Tĩnh Độ Phân Giải Cao (1024px)'
  };
}

/* ============================================================================
 * 3. TÀI XỈU 3 XÚC XẮC & LỊCH SỬ CẦU (/arcade taixiu)
 * ============================================================================ */

const DICE_FACES = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
const taixiuHistoryByGuild = new Map();

function rollTaiXiu(guildId, choice) {
  const d1 = crypto.randomInt(1, 7);
  const d2 = crypto.randomInt(1, 7);
  const d3 = crypto.randomInt(1, 7);
  const sum = d1 + d2 + d3;
  const isTriple = d1 === d2 && d2 === d3;
  const side = isTriple ? 'bao' : (sum >= 11 ? 'tai' : 'xiu');
  const parity = isTriple ? 'bao' : (sum % 2 === 0 ? 'chan' : 'le');

  let multiplier = 0;
  if (choice === 'bao' && isTriple) multiplier = 15;
  else if (choice === 'tai' && side === 'tai') multiplier = 1.95;
  else if (choice === 'xiu' && side === 'xiu') multiplier = 1.95;
  else if (choice === 'chan' && parity === 'chan') multiplier = 1.95;
  else if (choice === 'le' && parity === 'le') multiplier = 1.95;

  const hist = taixiuHistoryByGuild.get(guildId) || [];
  hist.push(isTriple ? '👑' : (sum >= 11 ? '🔴' : '🔵'));
  if (hist.length > 12) hist.shift();
  taixiuHistoryByGuild.set(guildId, hist);

  return {
    dice: [d1, d2, d3],
    diceIcons: `${DICE_FACES[d1]} ${DICE_FACES[d2]} ${DICE_FACES[d3]}`,
    sum,
    isTriple,
    sideLabel: isTriple ? `👑 BÃO (${d1}-${d2}-${d3})` : (sum >= 11 ? '🔴 TÀI' : '🔵 XỈU'),
    parityLabel: sum % 2 === 0 ? 'Chẵn' : 'Lẻ',
    won: multiplier > 0,
    multiplier,
    historyBridge: hist.join(' ')
  };
}

/* ============================================================================
 * 4. SỰ KIỆN PHONG BAO LÌ XÌ 1 PHÚT (/coin lixi)
 * ============================================================================ */

function splitLuckyEnvelopes(totalCoins, count) {
  const packets = [];
  let remaining = totalCoins;
  let remCount = count;
  while (remCount > 1) {
    const maxAllowed = Math.max(1, Math.floor((remaining / remCount) * 2));
    const amt = Math.max(1, Math.min(remaining - (remCount - 1), crypto.randomInt(1, maxAllowed + 1)));
    packets.push(amt);
    remaining -= amt;
    remCount -= 1;
  }
  packets.push(Math.max(1, remaining));
  // Trộn ngẫu nhiên thứ tự phong bao
  for (let i = packets.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [packets[i], packets[j]] = [packets[j], packets[i]];
  }
  return packets;
}

/* ============================================================================
 * 5. BÓI BÀI TÂY 32/52 LÁ, BÓI HỢP DUYÊN & BÓI VUI (/tarot boibaitay|boihop|boivui)
 * ============================================================================ */

const SUIT_META = {
  hearts:   { symbol: '♥️', name: 'Cơ',    domain: 'Tình cảm, gia đạo & niềm vui tinh thần', good: true },
  diamonds: { symbol: '♦️', name: 'Rô',    domain: 'Tiền tài, công việc, cơ hội & di chuyển', good: true },
  clubs:    { symbol: '♣️', name: 'Chuồn', domain: 'Bạn bè, quý nhân phù trợ & tin tức mới', good: true },
  spades:   { symbol: '♠️', name: 'Bích',  domain: 'Thử thách, trăn trở & bài học trưởng thành', good: false }
};

const RANK_MEANINGS = {
  A:  { label: 'Át (A)',  meaning: 'Khởi đầu mới mẻ, tin báo quan trọng hoặc bước ngoặt lớn sắp gõ cửa.' },
  K:  { label: 'Già (K)', meaning: 'Người có uy tín/trưởng thành che chở, sự vững vàng và quyết đoán.' },
  Q:  { label: 'Đầm (Q)', meaning: 'Sự tinh tế, trực giác nhạy bén hoặc bóng dáng một người giàu tình cảm.' },
  J:  { label: 'Bồi (J)', meaning: 'Năng lượng trẻ trung, lời mời bất ngờ hoặc suy nghĩ đang ấp ủ.' },
  '10': { label: '10',   meaning: 'Sự viên mãn, kết quả trọn vẹn và may mắn lan toả.' },
  '9':  { label: '9',    meaning: 'Ước nguyện cá nhân tiến gần hiện thực, sự kiên trì bắt đầu hái quả.' },
  '8':  { label: '8',    meaning: 'Cuộc gặp gỡ, trò chuyện hoặc buổi hẹn mang lại thông tin thú vị.' },
  '7':  { label: '7',    meaning: 'Điều bất ngờ nho nhỏ, cần giữ tâm thế bình tĩnh để đón nhận.' },
  '6':  { label: '6',    meaning: 'Hành trình dịch chuyển, thay đổi thói quen theo hướng tích cực.' },
  '5':  { label: '5',    meaning: 'Biến động cảm xúc ngắn hạn — tránh vội vàng quyết định lúc nóng vội.' },
  '4':  { label: '4',    meaning: 'Nền tảng ổn định, thích hợp củng cố kế hoạch sẵn có.' },
  '3':  { label: '3',    meaning: 'Sự phân vân giữa nhiều hướng đi — hãy lắng nghe điều bạn thực sự cần.' },
  '2':  { label: '2',    meaning: 'Sự kết nối đôi lứa, hợp tác 1-1 hoặc lời nhắn từ phương xa.' }
};

function drawBoiBaiTay(deckSize = 32) {
  const ranks = deckSize === 52
    ? ['A', 'K', 'Q', 'J', '10', '9', '8', '7', '6', '5', '4', '3', '2']
    : ['A', 'K', 'Q', 'J', '10', '9', '8', '7'];
  const deck = [];
  for (const [suitKey, sm] of Object.entries(SUIT_META)) {
    for (const r of ranks) {
      deck.push({ suitKey, suit: sm, rank: r, rankMeta: RANK_MEANINGS[r] });
    }
  }
  const positions = ['Quá khứ / Căn nguyên', 'Hiện tại', 'Kết quả sắp tới'];
  const picked = [];
  for (let i = 0; i < 3; i++) {
    const idx = crypto.randomInt(deck.length);
    const card = deck.splice(idx, 1)[0];
    picked.push({ ...card, position: positions[i] });
  }
  const redCount = picked.filter((c) => c.suitKey === 'hearts' || c.suitKey === 'diamonds').length;
  const spadeCount = picked.filter((c) => c.suitKey === 'spades').length;

  let verdict = '🌟 **Quẻ Thượng Cát** — Vận khí hanh thông, tin vui về tình cảm và công việc đều rộng mở!';
  if (spadeCount === 3) {
    verdict = '🌧️ **Quẻ Thử Thách** — Ba lá Bích nhắc bạn chậm lại một nhịp, giữ bình tĩnh và tránh quyết định vội vàng.';
  } else if (redCount >= 2) {
    verdict = '✨ **Quẻ Cát Tường** — Sắc Đỏ chiếm ưu thế, báo hiệu thuận lợi, có người thương mến hoặc lộc bất ngờ!';
  } else {
    verdict = '🌤️ **Quẻ Bình Hoà** — Mọi việc tiến triển ổn định, chỉ cần chủ động nắm bắt cơ hội trước mắt.';
  }

  return { deckSize, picked, verdict };
}

function makeBar(pct) {
  const filled = Math.round((pct / 100) * 10);
  return `\`${'█'.repeat(filled)}${'░'.repeat(10 - filled)}\` **${pct}%**`;
}

function computeBoiHop(userA, userB) {
  const pairKey = [userA.id, userB.id].sort().join(':') + ':' + vnDayKey();
  const hash = crypto.createHash('sha256').update(pairKey).digest();
  const heart = 45 + (hash[0] % 56);
  const talk = 45 + (hash[1] % 56);
  const sync = 45 + (hash[2] % 56);
  const future = 45 + (hash[3] % 56);
  const total = Math.round((heart + talk + sync + future) / 4);

  let comment = '💞 Hai bạn sinh ra như hai mảnh ghép vũ trụ — nói chuyện hợp gu mà im lặng cạnh nhau cũng thấy bình yên!';
  if (total < 62) comment = '🌱 Hai cá tính trái dấu bù trừ cho nhau — càng chịu khó tâm sự sẽ càng khám phá ra nhiều điểm thú vị!';
  else if (total < 78) comment = '✨ Tần số khá ăn ý! Chỉ cần một người chủ động bắt chuyện là kèo đi chơi/chơi game chốt cái rụp!';
  else if (total < 90) comment = '🔥 Độ hợp cực cao! Song kiếm hợp bích từ voice chat tới leo rank đều mượt như nhung!';

  return {
    total,
    heartBar: makeBar(heart),
    talkBar: makeBar(talk),
    syncBar: makeBar(sync),
    futureBar: makeBar(future),
    comment
  };
}

const BOIVUI_FORTUNES = [
  { rank: '🌟 ĐẠI CÁT', color: 'Tím Thạch Anh', hour: '19:00 – 21:00', tip: 'Hôm nay trực giác cực nhạy, làm việc gì cũng thuận buồm xuôi gió!' },
  { rank: '✨ THƯỢNG CÁT', color: 'Xanh Ngọc Lục Bảo', hour: '09:00 – 11:00', tip: 'Sắp có một tin nhắn hoặc lời rủ rê vui vẻ khiến bạn mỉm cười cả ngày.' },
  { rank: '🍀 CÁT LỘC', color: 'Vàng Ánh Kim', hour: '14:00 – 16:00', tip: 'Tài vận nho nhỏ đang gõ cửa — rất hợp tự thưởng cho mình một món ngon!' },
  { rank: '🌸 BÌNH AN', color: 'Hồng Phấn', hour: '20:00 – 22:00', tip: 'Tâm thế nhẹ nhàng, gác lại âu lo và tận hưởng bản nhạc yêu thích nhé.' },
  { rank: '🌤️ KHỞI SẮC', color: 'Xanh Dương Nhạt', hour: '15:00 – 17:00', tip: 'Một việc bạn đang chờ đợi sắp có tín hiệu chuyển biến tích cực!' }
];

function drawBoiVui(guildId, userId) {
  const dayKey = vnDayKey();
  const existing = db.prepare('SELECT * FROM boivui_daily WHERE guildId = ? AND userId = ? AND dayKey = ?')
    .get(guildId, userId, dayKey);
  if (existing) {
    return {
      alreadyClaimed: true,
      rewardCoins: 0,
      luckyNum: existing.luckyNum,
      fortune: BOIVUI_FORTUNES[existing.fortuneIdx % BOIVUI_FORTUNES.length]
    };
  }
  const fortuneIdx = crypto.randomInt(BOIVUI_FORTUNES.length);
  const luckyNum = crypto.randomInt(10, 100);
  const rewardCoins = 20 + crypto.randomInt(26);
  db.prepare('INSERT INTO boivui_daily (guildId, userId, dayKey, fortuneIdx, luckyNum, claimedAt) VALUES (?, ?, ?, ?, ?, ?)')
    .run(guildId, userId, dayKey, fortuneIdx, luckyNum, Date.now());
  eco.addCoins(guildId, userId, rewardCoins, 'boivui', `Lộc quẻ vui ngày ${dayKey}`);
  return {
    alreadyClaimed: false,
    rewardCoins,
    luckyNum,
    fortune: BOIVUI_FORTUNES[fortuneIdx]
  };
}

/* ============================================================================
 * 6. ĂN GÌ, LÀM THƠ, GIF CẢM XÚC, TÂM THƯ, LỜI NHẮN CHỜ & LỊCH CHÚC NGÀY
 * ============================================================================ */

const FOOD_MENU = {
  sang: [
    { name: '🍜 Phở Bò Tái Nạm Nước Trong', note: 'Nóng hổi, thơm mùi quế hồi đánh thức năng lượng buổi sáng!' },
    { name: '🥖 Bánh Mì Ốp La Pate Giòn Rụm', note: 'Nhanh gọn, đủ chất kèm thêm ly cà phê sữa đá là hết nước chấm.' },
    { name: '🍲 Bún Bò Huế Giò Heo Cay Nhẹ', note: 'Đậm đà chuẩn vị, ăn xong tỉnh táo cả buổi sáng!' },
    { name: '🍚 Xôi Xéo Hành Phi Ruốc Thịt', note: 'Dẻo thơm chắc bụng, trụ vững tới trưa không lo đói.' },
    { name: '🥟 Bánh Cuốn Nóng Chả Quế', note: 'Thanh nhẹ, mềm mịn chấm nước mắm chua ngọt cực cuốn.' }
  ],
  trua: [
    { name: '🍛 Cơm Tấm Sườn Bì Chả Trứng Ốp', note: 'Đỉnh cao bữa trưa Việt Nam — mỡ hành thơm nức mũi!' },
    { name: '🍜 Bún Chả Hà Nội Thịt Nướng Than Hoa', note: 'Chả nướng xém cạnh ăn kèm đu đủ giòn chua ngọt chống ngán.' },
    { name: '🍲 Lẩu Thái Chua Cay / Mì Cay Hải Sản', note: 'Kích thích vị giác, xua tan cơn buồn ngủ buổi trưa.' },
    { name: '🍗 Cơm Gà Xối Mỡ Da Giòn', note: 'Da gà giòn rụm kèm cơm chiên đỏ nóng hổi.' },
    { name: '🥗 Bún Thịt Nướng Chả Giò Rau Sống', note: 'Tươi mát, cân bằng dinh dưỡng cho buổi chiều làm việc hiệu quả.' }
  ],
  toi: [
    { name: '🥩 Thịt Nướng BBQ Hàn Quốc Cuộn Kim Chi', note: 'Xèo xèo thơm phức, tự thưởng sau một ngày dài vất vả!' },
    { name: '🍲 Lẩu Bò Nhúng Dấm / Lẩu Nấm Thanh Đạm', note: 'Ấm bụng buổi tối, vừa ăn vừa tám chuyện cực chill.' },
    { name: '🍕 Pizza Phô Mai Kéo Sợi & Mì Ý Sốt Kem', note: 'Đổi gió phong cách Âu béo ngậy hấp dẫn.' },
    { name: '🍣 Set Sushi & Sashimi Cá Hồi Tươi', note: 'Nhẹ bụng, tinh tế và cực kỳ sang chảnh.' },
    { name: '🥘 Cháo Sườn Sụn Quẩy Giòn Nóng Hổi', note: 'Ấm áp, dễ tiêu hoá cho buổi tối thư thái.' }
  ],
  vat: [
    { name: '🧋 Trà Sữa Trân Châu Đường Đen Kem Cheese', note: 'Bơm ngay 200% đường và hormone hạnh phúc!' },
    { name: '🥙 Bánh Tráng Trộn Xoài Bò Khô Trứng Cút', note: 'Chua cay mặn ngọt nhâm nhi lúc hóng drama server.' },
    { name: '🍢 Cá Viên Chiên Nước Mắm Tỏi Ớt', note: 'Thơm lừng đẫm sốt kèm đồ chua giòn tan.' },
    { name: '🍮 Chè Khúc Bạch Hạnh Nhân Nhãn Lồng', note: 'Mát lạnh thanh ngọt giải nhiệt cực đỉnh.' },
    { name: '🍗 Gà Rán Sốt Phô Mai Tuyết / Cay Hàn Quốc', note: 'Giòn tan vừa ăn vừa leo rank cùng đồng đội.' }
  ]
};

function pickAnGi(meal = 'all') {
  const pool = FOOD_MENU[meal] || [...FOOD_MENU.sang, ...FOOD_MENU.trua, ...FOOD_MENU.toi, ...FOOD_MENU.vat];
  return pool[crypto.randomInt(pool.length)];
}

const POEMS = {
  tinhyeu: [
    'Giữa ngàn vì sao sáng trên trời,\nÁnh mắt người thương vẫn rạng ngời.\nGió khẽ mang lời thương gửi lại,\nMong cùng chung bước suốt đời thôi.',
    'Trăng nghiêng đầu ngõ gió đùa mây,\nMột chút tương tư gửi chốn này.\nChẳng ước cao sang nơi phố thị,\nChỉ cần tay nắm chặt bàn tay.'
  ],
  thathinh: [
    'Trà sữa phải có trân châu,\nCòn em chẳng biết đi đâu tìm người.\nVô tình bắt gặp nụ cười,\nTim rơi một nhịp — đền người được không?',
    'Dự báo thời tiết nói rằng,\nHôm nay trời đẹp, nắng vàng dịu êm.\nNhưng mà vẫn thiếu một điều:\nThiếu tin nhắn nhỏ mỗi chiều từ anh!'
  ],
  chualanh: [
    'Mệt rồi thì nghỉ một chút thôi,\nMây trôi rồi cũng đến chân trời.\nNgày mai nắng mới bừng hiên cửa,\nBình yên lại nở giữa tim người.',
    'Đừng buồn vì những chuyện đã qua,\nMỗi vết thương rồi sẽ nở hoa.\nHít sâu một nhịp nhìn mây trắng,\nDịu dàng ôm lấy chính tâm ta.'
  ],
  mayman: [
    'Sáng ra mở cửa đón bình minh,\nVạn sự hanh thông đến với mình.\nTài lộc gõ vang lời chúc tốt,\nMỉm cười rạng rỡ suốt hành trình!'
  ]
};

function composePoem(topic = 'chualanh') {
  const list = POEMS[topic] || [...POEMS.tinhyeu, ...POEMS.thathinh, ...POEMS.chualanh, ...POEMS.mayman];
  return list[crypto.randomInt(list.length)];
}

const CUTE_GIFS = {
  hug: {
    label: 'Ôm Ấm Áp 🤗',
    action: (a, b) => (b ? `${a} gửi tới ${b} một cái ôm thật chặt!` : `${a} gửi một cái ôm ấm áp tới mọi người!`),
    urls: [
      'https://media.tenor.com/kCZjTqCKiggAAAAC/hug.gif',
      'https://media.tenor.com/J7eGDvGeP9IAAAAC/enage-kiss-anime-hug.gif'
    ]
  },
  pat: {
    label: 'Xoa Đầu Dịu Dàng 🌸',
    action: (a, b) => (b ? `${a} nhẹ nhàng xoa đầu ${b} — ngoan nào!` : `${a} tự thưởng một cái xoa đầu khích lệ!`),
    urls: [
      'https://media.tenor.com/E6fMkQRZBdIAAAAC/kanna-kamui-pat.gif',
      'https://media.tenor.com/wLqFGYigJuIAAAAC/mai-sakurajima.gif'
    ]
  },
  cheer: {
    label: 'Cụng Ly Chúc Mừng 🎉',
    action: (a, b) => (b ? `${a} nâng ly ăn mừng cùng ${b}!` : `${a} tung hoa ăn mừng rực rỡ!`),
    urls: [
      'https://media.tenor.com/2roX3uxz_68AAAAC/cat-space.gif',
      'https://media.tenor.com/t7rftXtub88AAAAC/anime-cheer.gif'
    ]
  },
  heart: {
    label: 'Bắn Tim Yêu Thương 💖',
    action: (a, b) => (b ? `${a} bắn ngàn trái tim tới ${b}!` : `${a} thả tim ngập tràn kênh chat!`),
    urls: [
      'https://media.tenor.com/2kR9n6Z6n6sAAAAC/anime-heart.gif',
      'https://media.tenor.com/4g2p0E5L4HAAAAAC/love-heart.gif'
    ]
  },
  sleep: {
    label: 'Chúc Ngủ Ngon 🌙',
    action: (a, b) => (b ? `${a} chúc ${b} ngủ thật ngon và mơ đẹp nhé!` : `${a} vẫy tay chúc cả nhà ngủ ngon!`),
    urls: [
      'https://media.tenor.com/7W8gQ2V1Z3MAAAAC/anime-sleep.gif'
    ]
  }
};

function pickCuteGif(category = 'hug') {
  const meta = CUTE_GIFS[category] || CUTE_GIFS.hug;
  const url = meta.urls[crypto.randomInt(meta.urls.length)];
  return { ...meta, url };
}

/* ==================== Lời Nhắn Chờ Khi Online (loinhan) ==================== */

function queueOnlineNote(guildId, fromUserId, toUserId, content) {
  const count = db.prepare('SELECT COUNT(*) AS c FROM pending_online_notes WHERE guildId = ? AND fromUserId = ? AND toUserId = ?')
    .get(guildId, fromUserId, toUserId)?.c || 0;
  if (count >= 5) return { ok: false, error: 'LIMIT_REACHED' };
  db.prepare('INSERT INTO pending_online_notes (guildId, fromUserId, toUserId, content, createdAt) VALUES (?, ?, ?, ?, ?)')
    .run(guildId, fromUserId, toUserId, String(content).trim().slice(0, 500), Date.now());
  triggerBackup('online_notes');
  return { ok: true };
}

function popOnlineNotesForUser(guildId, userId) {
  const rows = db.prepare('SELECT * FROM pending_online_notes WHERE guildId = ? AND toUserId = ? ORDER BY createdAt ASC LIMIT 5')
    .all(guildId, userId);
  if (rows.length) {
    db.prepare('DELETE FROM pending_online_notes WHERE guildId = ? AND toUserId = ?').run(guildId, userId);
    triggerBackup('online_notes');
  }
  return rows;
}

async function handleOnlineNotesOnMessage(message) {
  if (!message?.guild || message.author?.bot) return;
  const notes = popOnlineNotesForUser(message.guild.id, message.author.id);
  if (!notes.length) return;

  const lines = notes.map((n) => `💌 Từ <@${n.fromUserId}> (<t:${Math.floor(n.createdAt / 1000)}:R>):\n> *“${n.content}”*`);
  const embed = gzwEmbed(message.client, {
    color: GZW_COLORS.primary,
    section: 'Hộp Thư Nhắn Gửi Khi Online',
    title: `📬 Bạn Có ${notes.length} Lời Nhắn Chờ!`,
    description: lines.join('\n\n')
  });

  await message.reply({
    content: `<@${message.author.id}>`,
    embeds: [embed],
    allowedMentions: { users: [message.author.id], repliedUser: true }
  }).catch(() => {});
}

function forgetUserPersonalData(guildId, userId) {
  let cleared = 0;
  cleared += db.prepare('DELETE FROM pending_online_notes WHERE guildId = ? AND (fromUserId = ? OR toUserId = ?)').run(guildId, userId, userId).changes;
  try { cleared += db.prepare('DELETE FROM dating_profiles WHERE guildId = ? AND userId = ?').run(guildId, userId).changes; } catch { /* bỏ qua */ }
  try { cleared += db.prepare('DELETE FROM birthdays WHERE guildId = ? AND userId = ?').run(guildId, userId).changes; } catch { /* bỏ qua */ }
  try { cleared += db.prepare('DELETE FROM afk_users WHERE userId = ?').run(userId).changes; } catch { /* bỏ qua */ }
  triggerBackup('privacy_forget');
  return cleared;
}

/* ==================== Lịch Chúc Ngày Tự Động (07:00 & 22:30 VN) ==================== */

function setDailyGreetingSchedule(guildId, channelId, enabled = true) {
  db.prepare(`
    INSERT INTO daily_greeting_schedules (guildId, channelId, enabled, updatedAt)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(guildId) DO UPDATE SET channelId = excluded.channelId, enabled = excluded.enabled, updatedAt = excluded.updatedAt
  `).run(guildId, channelId, enabled ? 1 : 0, Date.now());
  triggerBackup('greeting_schedule');
}

let greetingTimer = null;
function startDailyGreetingScheduler(client) {
  if (greetingTimer) return greetingTimer;
  const tick = async () => {
    const vn = new Date(Date.now() + 7 * 3600_000);
    const h = vn.getUTCHours();
    const m = vn.getUTCMinutes();
    const dayKey = vnDayKey();
    const isMorning = h === 7 && m < 30;
    const isNight = h === 22 && m >= 30;
    if (!isMorning && !isNight) return;

    const rows = db.prepare('SELECT * FROM daily_greeting_schedules WHERE enabled = 1').all();
    for (const r of rows) {
      if (isMorning && r.lastMorningKey === dayKey) continue;
      if (isNight && r.lastNightKey === dayKey) continue;
      const ch = await client.channels?.fetch?.(r.channelId).catch(() => null);
      if (!ch?.isTextBased?.()) continue;

      const embed = isMorning
        ? gzwEmbed(client, {
            color: GZW_COLORS.gold,
            section: 'Nhịp Sống Cộng Đồng • Chào Ngày Mới',
            title: '☀️ Chào Buổi Sáng Tốt Lành Cả Nhà GZW!',
            description: [
              '> *Chúc mọi người một ngày mới tràn đầy năng lượng, học tập & làm việc thật suôn sẻ và gặp nhiều may mắn nhé!*',
              '',
              `🍜 **Gợi ý bữa sáng:** ${pickAnGi('sang').name}`,
              '🔮 Đừng quên ghé `/tarot boivui` hoặc `/daily` để nhận lộc đầu ngày!'
            ].join('\n')
          })
        : gzwEmbed(client, {
            color: GZW_COLORS.secondary,
            section: 'Nhịp Sống Cộng Đồng • Chúc Ngủ Ngon',
            title: '🌙 Khuya Rồi — Chúc Cả Nhà GZW Ngủ Thật Ngon!',
            description: [
              '> *Gác lại mọi âu lo của ngày hôm nay để nghỉ ngơi thật sâu nhé. Hẹn gặp lại mọi người vào sáng mai rực rỡ hơn!*',
              '',
              `✨ *“${composePoem('chualanh').replace(/\n/g, ' / ')}”*`
            ].join('\n')
          });

      const ok = await ch.send({ embeds: [embed] }).then(() => true).catch(() => false);
      if (ok) {
        const col = isMorning ? 'lastMorningKey' : 'lastNightKey';
        db.prepare(`UPDATE daily_greeting_schedules SET ${col} = ? WHERE guildId = ?`).run(dayKey, r.guildId);
      }
    }
  };
  greetingTimer = setInterval(() => tick().catch(() => {}), 10 * 60_000);
  if (typeof greetingTimer.unref === 'function') greetingTimer.unref();
  return greetingTimer;
}

/* ==================== Góp Từ Mới Nối Từ (/them-tu & /report từ điển) ==================== */

function setNoituReviewChannel(guildId, channelId) {
  db.prepare(`
    INSERT INTO noitu_review_channels (guildId, channelId, updatedAt)
    VALUES (?, ?, ?)
    ON CONFLICT(guildId) DO UPDATE SET channelId = excluded.channelId, updatedAt = excluded.updatedAt
  `).run(guildId, channelId, Date.now());
  triggerBackup('noitu_review');
}

function getNoituReviewChannel(guildId) {
  return db.prepare('SELECT channelId FROM noitu_review_channels WHERE guildId = ?').get(guildId)?.channelId || null;
}

function createNoituProposal(guildId, phrase, userId) {
  const info = db.prepare('INSERT INTO noitu_word_proposals (guildId, phrase, proposedBy, status, createdAt) VALUES (?, ?, ?, \'pending\', ?)')
    .run(guildId, phrase, userId, Date.now());
  return Number(info.lastInsertRowid);
}

function getNoituProposal(id) {
  return db.prepare('SELECT * FROM noitu_word_proposals WHERE id = ?').get(id) || null;
}

function resolveNoituProposal(id, status, reviewerId) {
  db.prepare('UPDATE noitu_word_proposals SET status = ?, reviewedBy = ? WHERE id = ?').run(status, reviewerId, id);
}

/* ==================== Tủ Đồ Bot & Bong Bóng Ghi Chú (/server bot) ==================== */

const BOT_STATUS_THOUGHTS = [
  '🌌 Đang canh gác bình yên cho vũ trụ GZW 24/7 ✨',
  '🧋 Đang nhâm nhi trà sữa và hóng chuyện cùng anh em...',
  '🎵 Bật /music play là có nhạc chill ngay tức khắc!',
  '🔮 Hôm nay bạn đã rút quẻ /tarot boivui chưa nè?',
  '🐺 HQMT • GZW Team — Luôn đồng hành cùng cộng đồng!'
];

function addWardrobeImage(kind, imageUrl, label, addedBy) {
  const info = db.prepare('INSERT INTO bot_wardrobe (kind, imageUrl, label, addedBy, createdAt) VALUES (?, ?, ?, ?, ?)')
    .run(kind, imageUrl, String(label || '').slice(0, 60), addedBy, Date.now());
  triggerBackup('bot_wardrobe');
  return Number(info.lastInsertRowid);
}

function listWardrobe(kind = null) {
  if (kind) return db.prepare('SELECT * FROM bot_wardrobe WHERE kind = ? ORDER BY id DESC').all(kind);
  return db.prepare('SELECT * FROM bot_wardrobe ORDER BY id DESC').all();
}

function removeWardrobeImage(id) {
  const ok = db.prepare('DELETE FROM bot_wardrobe WHERE id = ?').run(id).changes > 0;
  if (ok) triggerBackup('bot_wardrobe');
  return ok;
}

function pickRandomBotThought() {
  return BOT_STATUS_THOUGHTS[crypto.randomInt(BOT_STATUS_THOUGHTS.length)];
}

module.exports = {
  removeImageBackground,
  analyzeAvatarSoi,
  rollTaiXiu,
  splitLuckyEnvelopes,
  drawBoiBaiTay,
  computeBoiHop,
  drawBoiVui,
  pickAnGi,
  composePoem,
  pickCuteGif,
  CUTE_GIFS,
  queueOnlineNote,
  popOnlineNotesForUser,
  handleOnlineNotesOnMessage,
  forgetUserPersonalData,
  setDailyGreetingSchedule,
  startDailyGreetingScheduler,
  setNoituReviewChannel,
  getNoituReviewChannel,
  createNoituProposal,
  getNoituProposal,
  resolveNoituProposal,
  addWardrobeImage,
  listWardrobe,
  removeWardrobeImage,
  pickRandomBotThought
};
