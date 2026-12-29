'use strict';

const fs = require('fs');
const path = require('path');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const db = require('../../database/db');
const eco = require('../../database/economy');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');
const gzw = require('../../config/core');

const WIN_REWARD_COINS = 50;
const DIFFICULTY_META = {
  easy: { label: 'Dễ 🌱', desc: 'Bot chọn từ quen thuộc, dễ nối tiếp' },
  normal: { label: 'Thường ⚖️', desc: 'Bot chọn từ cân bằng ngẫu nhiên' },
  hard: { label: 'Khó 🔥', desc: 'Bot ưu tiên từ hiếm & gài bẫy đường cụt' }
};

function normalizeVietnamese(input) {
  let value = String(input || '').toLocaleLowerCase('vi-VN').normalize('NFC').trim();
  const rules = [
    [/o[àáảãạ](?=$|[^\p{L}])/gu, (match) => ({ 'oà': 'òa', 'oá': 'óa', 'oả': 'ỏa', 'oã': 'õa', 'oạ': 'ọa' }[match])],
    [/u[ýỳỷỹỵ](?=$|[^\p{L}])/gu, (match, offset, text) => {
      if (text[offset - 1] === 'q') return match;
      return ({ 'uý': 'úy', 'uỳ': 'ùy', 'uỷ': 'ủy', 'uỹ': 'ũy', 'uỵ': 'ụy' }[match] || match);
    }],
    [/hoà(?=$|[^\p{L}])/gu, () => 'hòa'],
    [/toà(?=$|[^\p{L}])/gu, () => 'tòa']
  ];

  for (const [pattern, replace] of rules) value = value.replace(pattern, replace);
  return value.replace(/[^\p{L}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}

// File từ điển đóng góp nằm NGOÀI src/ (trong data/) -> update/xoá src/ không bao giờ mất từ đã thêm!
function getCustomWordsFilePath() {
  const dbDir = db.filePath ? path.dirname(db.filePath) : path.join(process.cwd(), 'data');
  return path.join(dbDir, 'noitu-custom-words.json');
}

const rawPairs = JSON.parse(fs.readFileSync(path.join(__dirname, 'assets', 'wordPairs.json'), 'utf8'));
const wordPairs = new Map();
for (const [first, seconds] of Object.entries(rawPairs)) {
  const key = normalizeVietnamese(first);
  const values = wordPairs.get(key) || new Set();
  for (const second of seconds) values.add(normalizeVietnamese(second));
  wordPairs.set(key, values);
}

const phrases = new Set();
for (const [first, seconds] of wordPairs) {
  for (const second of seconds) phrases.add(`${first} ${second}`);
}

const customWordsSet = new Set();

function addPhraseToMemory(phrase) {
  const parts = phrase.split(' ');
  if (parts.length !== 2) return false;
  const [first, second] = parts;
  const values = wordPairs.get(first) || new Set();
  values.add(second);
  wordPairs.set(first, values);
  phrases.add(`${first} ${second}`);
  return true;
}

function triggerEarlyBackup() {
  try {
    const backup = require('../../monitor/backup');
    if (typeof backup.scheduleEarlyBackup === 'function') backup.scheduleEarlyBackup();
  } catch { /* bỏ qua */ }
}

function loadCustomWords() {
  let added = 0;
  // 1. Nạp từ bảng SQLite noitu_custom_words (được backup/restore tự động qua Discord Webhook!)
  try {
    const rows = db.prepare('SELECT phrase FROM noitu_custom_words').all();
    for (const r of rows) {
      const norm = normalizeVietnamese(r.phrase);
      if (norm.split(' ').length === 2) {
        customWordsSet.add(norm);
        if (!phrases.has(norm)) {
          addPhraseToMemory(norm);
          added++;
        }
      }
    }
  } catch { /* bỏ qua */ }

  // 2. Nạp thêm từ file JSON dự phòng (nếu có) và đồng bộ ngược vào SQLite
  try {
    const file = getCustomWordsFilePath();
    if (fs.existsSync(file)) {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      const list = Array.isArray(raw) ? raw : (Array.isArray(raw?.words) ? raw.words : []);
      const ins = db.prepare('INSERT OR IGNORE INTO noitu_custom_words (phrase, createdAt) VALUES (?, ?)');
      for (const item of list) {
        const norm = normalizeVietnamese(item);
        if (norm.split(' ').length === 2) {
          customWordsSet.add(norm);
          ins.run(norm, Date.now());
          if (!phrases.has(norm)) {
            addPhraseToMemory(norm);
            added++;
          }
        }
      }
    }
  } catch { /* bỏ qua */ }
  return added;
}

function reloadCustomWordsFromDb() {
  const added = loadCustomWords();
  phraseList = [...phrases];
  if (customWordsSet.size > 0) saveCustomWords();
  return { added, customTotal: customWordsSet.size };
}

function saveCustomWords() {
  try {
    const file = getCustomWordsFilePath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, updatedAt: Date.now(), words: [...customWordsSet].sort() }, null, 2), 'utf8');
    fs.renameSync(tmp, file);
  } catch (err) {
    console.error('⚠️ [noitu] Không ghi được noitu-custom-words.json:', err?.message || err);
  }
}

loadCustomWords();
let phraseList = [...phrases];

function getDictionarySize() {
  return { total: phrases.size, custom: customWordsSet.size };
}

function checkWord(input) {
  const phrase = normalizeVietnamese(input);
  const parts = phrase.split(' ');
  if (parts.length !== 2) return { valid: false, phrase, reason: 'Từ nối phải gồm đúng 2 tiếng.' };
  const exists = phrases.has(phrase);
  const nextCount = exists ? (wordPairs.get(parts[1])?.size || 0) : 0;
  return { valid: exists, phrase, isCustom: customWordsSet.has(phrase), nextCount };
}

function addCustomWord(input) {
  const phrase = normalizeVietnamese(input);
  const parts = phrase.split(' ');
  if (parts.length !== 2) return { ok: false, error: 'INVALID_FORMAT' };
  if (phrases.has(phrase)) return { ok: false, error: 'EXISTS', phrase };
  addPhraseToMemory(phrase);
  customWordsSet.add(phrase);
  phraseList.push(phrase);
  try { db.prepare('INSERT OR IGNORE INTO noitu_custom_words (phrase, createdAt) VALUES (?, ?)').run(phrase, Date.now()); } catch { /* bỏ qua */ }
  saveCustomWords();
  triggerEarlyBackup();
  return { ok: true, phrase, total: phrases.size };
}

function removeCustomWord(input) {
  const phrase = normalizeVietnamese(input);
  if (!customWordsSet.has(phrase)) return { ok: false, error: 'NOT_CUSTOM', phrase };
  customWordsSet.delete(phrase);
  phrases.delete(phrase);
  const [first, second] = phrase.split(' ');
  wordPairs.get(first)?.delete(second);
  phraseList = [...phrases];
  try { db.prepare('DELETE FROM noitu_custom_words WHERE phrase = ? COLLATE NOCASE').run(phrase); } catch { /* bỏ qua */ }
  saveCustomWords();
  triggerEarlyBackup();
  return { ok: true, phrase, total: phrases.size };
}

function listCustomWords() {
  return [...customWordsSet].sort();
}

function getDifficultyLabel(diff) {
  return (DIFFICULTY_META[diff] || DIFFICULTY_META.normal).label;
}

function getChannel(channelId) {
  return db.prepare('SELECT * FROM noitu_channels WHERE channelId = ?').get(channelId) || null;
}

function saveChannel(channel) {
  db.prepare(`INSERT INTO noitu_channels (channelId, guildId, mode, difficulty, roundCount, word, history, lastPlayerId, updatedAt)
    VALUES (@channelId, @guildId, @mode, @difficulty, @roundCount, @word, @history, @lastPlayerId, @updatedAt)
    ON CONFLICT(channelId) DO UPDATE SET guildId = excluded.guildId, mode = excluded.mode,
      difficulty = excluded.difficulty, roundCount = excluded.roundCount,
      word = excluded.word, history = excluded.history, lastPlayerId = excluded.lastPlayerId,
      updatedAt = excluded.updatedAt`).run({
    difficulty: 'normal',
    roundCount: 0,
    ...channel,
    history: typeof channel.history === 'string' ? channel.history : JSON.stringify(channel.history || []),
    updatedAt: Date.now()
  });
}

function addChannel(channelId, guildId, mode = 'bot', difficulty = 'normal') {
  const safeDiff = DIFFICULTY_META[difficulty] ? difficulty : 'normal';
  saveChannel({ channelId, guildId, mode, difficulty: safeDiff, roundCount: 0, word: null, history: [], lastPlayerId: null });
  triggerEarlyBackup();
}

function removeChannel(channelId) {
  const ok = db.prepare('DELETE FROM noitu_channels WHERE channelId = ?').run(channelId).changes > 0;
  if (ok) triggerEarlyBackup();
  return ok;
}

function setMode(channelId, mode, difficulty = null) {
  const channel = getChannel(channelId);
  if (!channel) return false;
  channel.mode = mode;
  if (difficulty && DIFFICULTY_META[difficulty]) channel.difficulty = difficulty;
  channel.word = null;
  channel.history = [];
  channel.lastPlayerId = null;
  saveChannel(channel);
  triggerEarlyBackup();
  return true;
}

function nextWords(lastSyllable, history) {
  const used = new Set(history);
  return [...(wordPairs.get(lastSyllable) || [])]
    .map((second) => `${lastSyllable} ${second}`)
    .filter((phrase) => !used.has(phrase));
}

function chooseBotWord(lastSyllable, history, difficulty = 'normal') {
  const candidates = nextWords(lastSyllable, history);
  if (!candidates.length) return null;

  const scored = candidates.map((phrase) => {
    const nextCount = nextWords(phrase.split(' ')[1], [...history, phrase]).length;
    return { phrase, nextCount };
  });

  if (difficulty === 'easy') {
    const playable = scored.filter((c) => c.nextCount > 0).sort((a, b) => b.nextCount - a.nextCount);
    if (!playable.length) return null;
    const pool = playable.slice(0, Math.min(8, playable.length));
    return pool[Math.floor(Math.random() * pool.length)].phrase;
  }

  if (difficulty === 'hard') {
    // Ưu tiên từ ít nhánh nối tiếp (1-3 nhánh) hoặc thỉnh thoảng gài từ cụt nếu đã chơi >= 6 lượt
    const trap = scored.filter((c) => c.nextCount === 0);
    if (history.length >= 6 && trap.length && Math.random() < 0.35) {
      return trap[Math.floor(Math.random() * trap.length)].phrase;
    }
    const tight = scored.filter((c) => c.nextCount > 0).sort((a, b) => a.nextCount - b.nextCount);
    if (tight.length) {
      const pool = tight.slice(0, Math.min(5, tight.length));
      return pool[Math.floor(Math.random() * pool.length)].phrase;
    }
    return scored[Math.floor(Math.random() * scored.length)].phrase;
  }

  // normal: chọn ngẫu nhiên từ còn đường nối tiếp
  const playable = scored.filter((c) => c.nextCount > 0);
  if (!playable.length) return null;
  return playable[Math.floor(Math.random() * playable.length)].phrase;
}

function startGame(channelId) {
  const channel = getChannel(channelId);
  if (!channel) return null;
  let word = null;
  for (let attempt = 0; attempt < 120; attempt++) {
    const candidate = phraseList[Math.floor(Math.random() * phraseList.length)];
    const nextCnt = nextWords(candidate.split(' ')[1], [candidate]).length;
    if (nextCnt >= 3) {
      word = candidate;
      break;
    }
  }
  if (!word) return null;
  channel.word = word;
  channel.history = [word];
  channel.lastPlayerId = null;
  channel.roundCount = (Number(channel.roundCount) || 0) + 1;
  saveChannel(channel);
  return { word, roundCount: channel.roundCount, mode: channel.mode, difficulty: channel.difficulty || 'normal' };
}

function recordMove(guildId, userId) {
  db.prepare(`INSERT INTO noitu_stats (guildId, userId, totalWords, currentStreak, bestStreak, wins)
    VALUES (?, ?, 1, 1, 1, 0)
    ON CONFLICT(guildId, userId) DO UPDATE SET
      totalWords = totalWords + 1,
      currentStreak = currentStreak + 1,
      bestStreak = MAX(bestStreak, currentStreak + 1)`)
    .run(guildId, userId);
}

function resetStreak(guildId, userId) {
  db.prepare('UPDATE noitu_stats SET currentStreak = 0 WHERE guildId = ? AND userId = ?').run(guildId, userId);
}

function recordWin(guildId, userId) {
  db.prepare(`INSERT INTO noitu_stats (guildId, userId, totalWords, currentStreak, bestStreak, wins)
    VALUES (?, ?, 0, 0, 0, 1)
    ON CONFLICT(guildId, userId) DO UPDATE SET wins = wins + 1`)
    .run(guildId, userId);
  try {
    eco.addCoins(guildId, userId, WIN_REWARD_COINS, 'noitu_win', 'Thắng ván Nối Từ GZW', `noitu:win:${Date.now()}:${userId}`);
  } catch { /* bỏ qua nếu ví chưa khởi tạo */ }
}

function processMove(channelId, userId, input) {
  const channel = getChannel(channelId);
  if (!channel) return { type: 'ignored' };

  const rawText = String(input || '').trim();
  // Cho phép chat bình thường trong kênh nối từ bằng // hoặc ! hoặc ?
  if (!rawText || rawText.startsWith('//') || rawText.startsWith('!') || rawText.startsWith('?') || rawText.startsWith('(')) {
    return { type: 'ignored' };
  }

  if (!channel.word) return { type: 'error', message: 'Chưa có ván nối từ nào đang chạy. Bấm nút **Ván Mới** hoặc dùng `/noitu new` để bắt đầu!' };

  const phrase = normalizeVietnamese(rawText);
  const parts = phrase.split(' ');
  if (parts.length !== 2) {
    return { type: 'error', message: 'Từ nối cần đúng **2 tiếng** (ví dụ: `chân trời`). *Mẹo: thêm `//` đầu câu để trò chuyện mà không bị chấm.*' };
  }

  // Kiểm tra danh sách từ cấm (blacklist) của server
  const blocked = db.prepare('SELECT 1 FROM noitu_blacklist WHERE guildId = ? AND word = ?').get(channel.guildId, phrase);
  if (blocked) {
    return { type: 'error', message: `🚫 Từ **${phrase}** nằm trong danh sách cấm của server! Hãy chọn từ khác.` };
  }

  const expectedFirst = channel.word.split(' ').at(-1);
  if (parts[0] !== expectedFirst) {
    resetStreak(channel.guildId, userId);
    return { type: 'error', message: `Từ tiếp theo phải bắt đầu bằng tiếng **${expectedFirst}** (bạn vừa nhập \`${phrase}\`).` };
  }

  if (!phrases.has(phrase)) {
    resetStreak(channel.guildId, userId);
    return { type: 'error', message: `Không tìm thấy **${phrase}** trong từ điển (${phrases.size.toLocaleString('vi-VN')} từ). Admin có thể bổ sung bằng \`/noitu mode\`.` };
  }

  const history = JSON.parse(channel.history || '[]');
  if (history.includes(phrase)) {
    resetStreak(channel.guildId, userId);
    return { type: 'error', message: `Từ **${phrase}** đã được sử dụng trong ván này rồi!` };
  }

  if (channel.mode === 'pvp' && channel.lastPlayerId === userId) {
    return { type: 'error', message: 'Bạn vừa nối lượt trước rồi — hãy đợi thành viên khác nối tiếp nhé!' };
  }

  history.push(phrase);
  channel.word = phrase;
  channel.lastPlayerId = userId;
  recordMove(channel.guildId, userId);

  if (channel.mode === 'bot') {
    const botWord = chooseBotWord(parts[1], history, channel.difficulty || 'normal');
    if (!botWord) {
      channel.word = null;
      channel.history = [];
      channel.lastPlayerId = null;
      saveChannel(channel);
      recordWin(channel.guildId, userId);
      return {
        type: 'win',
        phrase,
        turns: history.length,
        reward: WIN_REWARD_COINS,
        reason: 'Bot đã bí từ!'
      };
    }

    history.push(botWord);
    channel.word = botWord;
    channel.lastPlayerId = null;

    // Kiểm tra xem Bot có vừa đánh từ cụt khiến người chơi hết đường nối không
    const playerOptions = nextWords(botWord.split(' ')[1], history);
    if (!playerOptions.length) {
      channel.word = null;
      channel.history = [];
      saveChannel(channel);
      return {
        type: 'bot_win',
        phrase,
        botWord,
        turns: history.length
      };
    }

    saveChannel({ ...channel, history });
    return {
      type: 'bot',
      phrase,
      botWord,
      nextSyllable: botWord.split(' ')[1],
      turns: history.length
    };
  }

  // PvP mode
  if (!nextWords(parts[1], history).length) {
    channel.word = null;
    channel.history = [];
    channel.lastPlayerId = null;
    saveChannel(channel);
    recordWin(channel.guildId, userId);
    return {
      type: 'win',
      phrase,
      turns: history.length,
      reward: WIN_REWARD_COINS,
      reason: `Không còn từ nào bắt đầu bằng **${parts[1]}** để nối tiếp!`
    };
  }

  saveChannel({ ...channel, history });
  return {
    type: 'pvp',
    phrase,
    nextSyllable: parts[1],
    turns: history.length
  };
}

function getHints(channelId, count = 3) {
  const channel = getChannel(channelId);
  if (!channel?.word) return [];
  const history = JSON.parse(channel.history || '[]');
  const pool = nextWords(channel.word.split(' ').at(-1), history);
  // Xáo trộn nhẹ để mỗi lần gợi ý đa dạng hơn
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}

function getStats(guildId, userId) {
  return db.prepare('SELECT totalWords, currentStreak, bestStreak, wins FROM noitu_stats WHERE guildId = ? AND userId = ?').get(guildId, userId)
    || { totalWords: 0, currentStreak: 0, bestStreak: 0, wins: 0 };
}

function getLeaderboard(guildId, limit = 10) {
  return db.prepare('SELECT userId, totalWords, bestStreak, wins FROM noitu_stats WHERE guildId = ? ORDER BY wins DESC, bestStreak DESC, totalWords DESC LIMIT ?')
    .all(guildId, limit);
}

function buildActionRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('noitu:new').setLabel('Ván Mới').setEmoji('🔄').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('noitu:hint').setLabel('Gợi Ý').setEmoji('💡').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('noitu:lb').setLabel('Bảng Xếp Hạng').setEmoji('🏆').setStyle(ButtonStyle.Success)
  );
}

function buildModePickerRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('noitu:mode:bot:easy').setLabel('Bot • Dễ').setEmoji('🌱').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('noitu:mode:bot:normal').setLabel('Bot • Thường').setEmoji('🤖').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('noitu:mode:bot:hard').setLabel('Bot • Khó').setEmoji('🔥').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('noitu:mode:pvp:normal').setLabel('Đấu PvP').setEmoji('⚔️').setStyle(ButtonStyle.Secondary)
  );
}

function buildStartEmbed(client, started) {
  const modeText = started.mode === 'bot'
    ? `🤖 Chơi với Bot (${getDifficultyLabel(started.difficulty)})`
    : '⚔️ Đấu PvP (Người vs Người)';
  const firstSyllable = started.word.split(' ').at(-1);
  return gzwEmbed(client, {
    color: GZW_COLORS.primary,
    section: `GZW Nối Từ • Ván #${started.roundCount}`,
    title: `🎮 Ván Nối Từ Mới Đã Bắt Đầu!`,
    description: [
      `> 🔤 **Từ mở màn:** **\`${started.word}\`**`,
      `> 👉 Hãy nối tiếp bằng 1 từ **2 tiếng** bắt đầu bằng **\`${firstSyllable}\`**!`,
      `> 🎯 **Chế độ:** ${modeText} · 🏆 Thưởng thắng: **+${WIN_REWARD_COINS}** ${gzw.currency.emoji}`,
      '',
      '*Mẹo: Gõ `//` ở đầu câu nếu muốn trò chuyện mà không bị bot chấm điểm.*'
    ].join('\n')
  });
}

module.exports = {
  WIN_REWARD_COINS,
  DIFFICULTY_META,
  addChannel,
  removeChannel,
  getChannel,
  setMode,
  startGame,
  processMove,
  getHints,
  getStats,
  getLeaderboard,
  normalizeVietnamese,
  getCustomWordsFilePath,
  reloadCustomWordsFromDb,
  getDictionarySize,
  checkWord,
  addCustomWord,
  removeCustomWord,
  listCustomWords,
  getDifficultyLabel,
  buildActionRow,
  buildModePickerRow,
  buildStartEmbed
};
