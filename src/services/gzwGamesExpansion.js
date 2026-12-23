'use strict';

/**
 * GZW Games Expansion & Horse Race Pro
 * Bản quyền thuộc về HQMT • GZW Team
 */

const db = require('../database/db');
const eco = require('../database/economy');

function triggerEarlyBackup() {
  try {
    const backup = require('../monitor/backup');
    if (typeof backup.scheduleEarlyBackup === 'function') backup.scheduleEarlyBackup();
  } catch { /* bỏ qua */ }
}

// ==================== 1. GZW TRƯỜNG ĐUA HOÀNG KIM (6 NGỰA LIVE) ====================

const RACE_HORSES = [
  { id: 1, name: 'Bạch Phong', emoji: '🐎', odds: 5.5 },
  { id: 2, name: 'Hỏa Vũ', emoji: '🔥', odds: 4.2 },
  { id: 3, name: 'Kim Lôi', emoji: '⚡', odds: 5.8 },
  { id: 4, name: 'Hắc Ảnh', emoji: '🌑', odds: 5.2 },
  { id: 5, name: 'Thanh Vân', emoji: '🌊', odds: 5.6 },
  { id: 6, name: 'Tử Điện', emoji: '💜', odds: 6.1 }
];

const TRACK_LENGTH = 16;

function renderHorseTrack(positions) {
  return RACE_HORSES.map((h, idx) => {
    const pos = Math.max(0, Math.min(TRACK_LENGTH, positions[idx] || 0));
    const ahead = '▬'.repeat(Math.max(0, TRACK_LENGTH - pos));
    const behind = '·'.repeat(pos);
    return `\`#${h.id}\` ${h.emoji} **${h.name.padEnd(10, ' ')}** |🏁${ahead}🏇${behind}| (\`x${h.odds}\`)`;
  }).join('\n');
}

function stepHorses(positions) {
  const next = [...positions];
  for (let i = 0; i < next.length; i++) {
    // Mỗi lượt ngựa tiến 1–4 bước (có xác suất bứt tốc)
    const burst = Math.random() < 0.18 ? 4 : (1 + Math.floor(Math.random() * 3));
    next[i] = Math.min(TRACK_LENGTH, next[i] + burst);
  }
  return next;
}

function recordHorseRace(guildId, userId, { won, bet, payout }) {
  db.prepare(`
    INSERT INTO horse_race_stats (guildId, userId, races, wins, totalBet, totalWon)
    VALUES (?, ?, 1, ?, ?, ?)
    ON CONFLICT (guildId, userId) DO UPDATE SET
      races = races + 1,
      wins = wins + excluded.wins,
      totalBet = totalBet + excluded.totalBet,
      totalWon = totalWon + excluded.totalWon
  `).run(guildId, userId, won ? 1 : 0, Math.max(0, bet || 0), Math.max(0, payout || 0));
  triggerEarlyBackup();
}

function getHorseRaceStats(guildId, userId) {
  return db.prepare('SELECT * FROM horse_race_stats WHERE guildId = ? AND userId = ?').get(guildId, userId)
    || { guildId, userId, races: 0, wins: 0, totalBet: 0, totalWon: 0 };
}

// ==================== 2. GAME STATS HELPER ====================

function recordGameResult(guildId, userId, gameKey, won, rewardCoins = 0) {
  const row = db.prepare('SELECT * FROM game_expansion_stats WHERE guildId = ? AND userId = ? AND gameKey = ?')
    .get(guildId, userId, gameKey) || { played: 0, wins: 0, bestStreak: 0, currentStreak: 0 };
  const nextStreak = won ? (row.currentStreak + 1) : 0;
  const bestStreak = Math.max(row.bestStreak, nextStreak);
  db.prepare(`
    INSERT INTO game_expansion_stats (guildId, userId, gameKey, played, wins, bestStreak, currentStreak)
    VALUES (?, ?, ?, 1, ?, ?, ?)
    ON CONFLICT (guildId, userId, gameKey) DO UPDATE SET
      played = played + 1,
      wins = wins + excluded.wins,
      bestStreak = MAX(bestStreak, excluded.bestStreak),
      currentStreak = excluded.currentStreak
  `).run(guildId, userId, gameKey, won ? 1 : 0, bestStreak, nextStreak);

  if (won && rewardCoins > 0) {
    try {
      eco.addCoins(guildId, userId, rewardCoins, `game_${gameKey}`, `Thắng ${gameKey} GZW`, `gexp:${gameKey}:${Date.now()}:${userId}`);
    } catch { /* bỏ qua */ }
  }
  triggerEarlyBackup();
  return { played: row.played + 1, wins: row.wins + (won ? 1 : 0), currentStreak: nextStreak, bestStreak };
}

// ==================== 3. CONNECT 4 (7x6) ====================

const C4_ROWS = 6;
const C4_COLS = 7;

function createC4Board() {
  return Array.from({ length: C4_ROWS }, () => Array(C4_COLS).fill(0));
}

function dropC4Disc(board, col, player) {
  if (col < 0 || col >= C4_COLS) return -1;
  for (let r = C4_ROWS - 1; r >= 0; r--) {
    if (board[r][col] === 0) {
      board[r][col] = player;
      return r;
    }
  }
  return -1;
}

function checkC4Winner(board) {
  const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
  for (let r = 0; r < C4_ROWS; r++) {
    for (let c = 0; c < C4_COLS; c++) {
      const p = board[r][c];
      if (!p) continue;
      for (const [dr, dc] of dirs) {
        let count = 1;
        for (let step = 1; step < 4; step++) {
          const nr = r + dr * step, nc = c + dc * step;
          if (nr < 0 || nr >= C4_ROWS || nc < 0 || nc >= C4_COLS || board[nr][nc] !== p) break;
          count++;
        }
        if (count === 4) return p;
      }
    }
  }
  return board[0].every((v) => v !== 0) ? -1 : 0; // -1 = hoà
}

function chooseC4BotCol(board) {
  const valid = [];
  for (let c = 0; c < C4_COLS; c++) if (board[0][c] === 0) valid.push(c);
  if (!valid.length) return -1;

  // 1. Kiểm tra thắng ngay cho Bot (player 2)
  for (const c of valid) {
    const copy = board.map((r) => [...r]);
    dropC4Disc(copy, c, 2);
    if (checkC4Winner(copy) === 2) return c;
  }
  // 2. Chặn nước thắng ngay của người chơi (player 1)
  for (const c of valid) {
    const copy = board.map((r) => [...r]);
    dropC4Disc(copy, c, 1);
    if (checkC4Winner(copy) === 1) return c;
  }
  // 3. Ưu tiên cột giữa
  const pref = [3, 2, 4, 1, 5, 0, 6].filter((c) => valid.includes(c));
  return pref[Math.floor(Math.random() * Math.min(3, pref.length))];
}

function renderC4Board(board) {
  const cells = { 0: '⬛', 1: '🔴', 2: '🟡' };
  const rows = board.map((row) => row.map((v) => cells[v]).join(''));
  return [...rows, '1️⃣2️⃣3️⃣4️⃣5️⃣6️⃣7️⃣'].join('\n');
}

// ==================== 4. TIC-TAC-TOE (3x3) ====================

const TTT_LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6]
];

function checkTttWinner(board) {
  for (const [a, b, c] of TTT_LINES) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) return board[a];
  }
  return board.every(Boolean) ? -1 : 0;
}

function chooseTttBotMove(board) {
  const empty = board.map((v, i) => (v === 0 ? i : -1)).filter((i) => i >= 0);
  if (!empty.length) return -1;
  // Thắng ngay
  for (const idx of empty) {
    const c = [...board]; c[idx] = 2;
    if (checkTttWinner(c) === 2) return idx;
  }
  // Chặn người chơi
  for (const idx of empty) {
    const c = [...board]; c[idx] = 1;
    if (checkTttWinner(c) === 1) return idx;
  }
  if (board[4] === 0) return 4;
  return empty[Math.floor(Math.random() * empty.length)];
}

// ==================== 5. GZW WORDLE (5 KÝ TỰ) ====================

const WORDLE_VI = [
  'TRANG', 'HOANG', 'PHONG', 'THANG', 'CHUNG', 'TRONG', 'KHONG', 'NGUOI', 'THUOC', 'DUONG',
  'HUONG', 'VUONG', 'SUONG', 'TUONG', 'NHANH', 'THANH', 'CHANH', 'TRANH', 'KHACH', 'THICH',
  'TRACH', 'SACHH', 'NGAYN', 'CHUOT', 'TRUOC', 'THUAT', 'QUANG', 'GIANG', 'THIEN', 'CHIEN',
  'DIENN', 'NHIEN', 'KIENN', 'TIENN', 'HOAAA', 'MUAAA', 'NANGG', 'GIOOO', 'SAOOO', 'BIENN'
].filter((w) => w.length === 5);

const WORDLE_EN = [
  'APPLE', 'BRAVE', 'CLOUD', 'DREAM', 'FLAME', 'GHOST', 'HEART', 'JOKER', 'LIGHT', 'MAGIC',
  'NIGHT', 'OCEAN', 'PEARL', 'QUEEN', 'RIVER', 'STORM', 'TIGER', 'UNITY', 'VIVID', 'WORLD',
  'CYBER', 'SPARK', 'BLAZE', 'CROWN', 'FROST', 'PIXEL', 'QUEST', 'SOLAR', 'TITAN', 'WOLFZ'
];

function pickWordleSecret(lang = 'en') {
  const list = lang === 'vi' ? WORDLE_VI : WORDLE_EN;
  return list[Math.floor(Math.random() * list.length)];
}

function evaluateWordleGuess(secret, rawGuess) {
  const guess = String(rawGuess || '').trim().toUpperCase().replace(/[^A-Z]/g, '');
  if (guess.length !== 5) return { ok: false, error: 'Từ đoán phải gồm đúng **5 chữ cái không dấu (A–Z)**!' };

  const result = Array(5).fill('⬛');
  const remaining = secret.split('');

  for (let i = 0; i < 5; i++) {
    if (guess[i] === secret[i]) {
      result[i] = '🟩';
      remaining[i] = null;
    }
  }
  for (let i = 0; i < 5; i++) {
    if (result[i] === '🟩') continue;
    const idx = remaining.indexOf(guess[i]);
    if (idx !== -1) {
      result[i] = '🟨';
      remaining[idx] = null;
    }
  }
  return {
    ok: true,
    guess,
    tiles: result.join(''),
    won: guess === secret
  };
}

// ==================== 6. GZW TRIVIA ARENA ====================

const TRIVIA_BANK = [
  { cat: 'tech', diff: 'easy', q: 'Ngôn ngữ lập trình nào chạy trực tiếp trên trình duyệt web?', opts: ['JavaScript', 'C++', 'Rust', 'Swift'], ans: 0 },
  { cat: 'tech', diff: 'normal', q: 'Cổng mạng (Port) mặc định của giao thức HTTPS là gì?', opts: ['80', '443', '22', '3306'], ans: 1 },
  { cat: 'tech', diff: 'hard', q: 'Độ phức tạp thời gian trung bình của thuật toán QuickSort là bao nhiêu?', opts: ['O(n)', 'O(n log n)', 'O(n²)', 'O(log n)'], ans: 1 },
  { cat: 'science', diff: 'easy', q: 'Hành tinh nào được mệnh danh là "Hành tinh Đỏ"?', opts: ['Sao Kim', 'Sao Hỏa', 'Sao Mộc', 'Sao Thổ'], ans: 1 },
  { cat: 'science', diff: 'normal', q: 'Nguyên tố hoá học nào có ký hiệu là Au?', opts: ['Bạc', 'Đồng', 'Vàng', 'Nhôm'], ans: 2 },
  { cat: 'science', diff: 'hard', q: 'Tốc độ ánh sáng trong chân không xấp xỉ bao nhiêu km/giây?', opts: ['150.000 km/s', '300.000 km/s', '450.000 km/s', '1.000.000 km/s'], ans: 1 },
  { cat: 'history', diff: 'easy', q: 'Thủ đô của Việt Nam là thành phố nào?', opts: ['TP. Hồ Chí Minh', 'Đà Nẵng', 'Hà Nội', 'Huế'], ans: 2 },
  { cat: 'history', diff: 'normal', q: 'Vị vua nào đã dời đô từ Hoa Lư về Thăng Long năm 1010?', opts: ['Lý Thái Tổ', 'Trần Hưng Đạo', 'Lê Lợi', 'Đinh Bộ Lĩnh'], ans: 0 },
  { cat: 'history', diff: 'hard', q: 'Kỳ quan cổ đại nào duy nhất vẫn còn tồn tại gần như nguyên vẹn đến ngày nay?', opts: ['Vườn treo Babylon', 'Kim tự tháp Giza', 'Tượng thần Zeus', 'Hải đăng Alexandria'], ans: 1 },
  { cat: 'gaming', diff: 'easy', q: 'Trong Minecraft, cần tối thiểu bao nhiêu khối Hắc Diện Thạch (Obsidian) để dựng khung cổng Địa Ngục (Nether Portal)?', opts: ['8 khối', '10 khối', '14 khối', '16 khối'], ans: 1 },
  { cat: 'gaming', diff: 'normal', q: 'Tựa game nào nổi tiếng với câu nói "The cake is a lie"?', opts: ['Half-Life 2', 'Portal', 'Bioshock', 'Fallout'], ans: 1 },
  { cat: 'gaming', diff: 'hard', q: 'Hãng phát triển dòng game Dark Souls và Elden Ring là ai?', opts: ['Capcom', 'FromSoftware', 'Square Enix', 'Atlus'], ans: 1 },
  { cat: 'general', diff: 'easy', q: 'Một năm nhuận có bao nhiêu ngày?', opts: ['364 ngày', '365 ngày', '366 ngày', '367 ngày'], ans: 2 },
  { cat: 'general', diff: 'normal', q: 'Đại dương nào có diện tích lớn nhất trên Trái Đất?', opts: ['Đại Tây Dương', 'Ấn Độ Dương', 'Thái Bình Dương', 'Bắc Băng Dương'], ans: 2 },
  { cat: 'general', diff: 'hard', q: 'Quốc gia nào có nhiều múi giờ nhất trên thế giới (tính cả lãnh thổ hải ngoại)?', opts: ['Nga', 'Mỹ', 'Pháp', 'Trung Quốc'], ans: 2 }
];

const TRIVIA_REWARDS = { easy: 40, normal: 75, hard: 120 };

function pickTriviaQuestion(cat = 'all', diff = 'all') {
  let pool = TRIVIA_BANK.filter((q) => (cat === 'all' || q.cat === cat) && (diff === 'all' || q.diff === diff));
  if (!pool.length) pool = TRIVIA_BANK;
  const picked = pool[Math.floor(Math.random() * pool.length)];
  return { ...picked, reward: TRIVIA_REWARDS[picked.diff] || 60 };
}

module.exports = {
  RACE_HORSES,
  TRACK_LENGTH,
  renderHorseTrack,
  stepHorses,
  recordHorseRace,
  getHorseRaceStats,
  recordGameResult,
  C4_ROWS,
  C4_COLS,
  createC4Board,
  dropC4Disc,
  checkC4Winner,
  chooseC4BotCol,
  renderC4Board,
  checkTttWinner,
  chooseTttBotMove,
  pickWordleSecret,
  evaluateWordleGuess,
  TRIVIA_BANK,
  pickTriviaQuestion
};
