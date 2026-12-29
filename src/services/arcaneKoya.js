'use strict';

const db = require('../database/db');
const eco = require('../database/economy');
const { getUser, xpForNextLevel } = require('../database/levels');

function triggerEarlyBackup() {
  try {
    const backup = require('../monitor/backup');
    if (typeof backup.scheduleEarlyBackup === 'function') backup.scheduleEarlyBackup();
  } catch { /* bỏ qua */ }
}

// ==================== 1. ARCANE RANK CARD & XP MANAGER ====================

function parseHex(input) {
  if (!input) return null;
  const clean = String(input).trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return `#${clean.toUpperCase()}`;
}

function getRankCard(guildId, userId) {
  return db.prepare('SELECT * FROM rank_cards WHERE guildId = ? AND userId = ?').get(guildId, userId)
    || { guildId, userId, accentColor: '#A78BFA', bannerUrl: null, bio: null };
}

function saveRankCard(guildId, userId, { accentColor, bannerUrl, bio } = {}) {
  const cur = getRankCard(guildId, userId);
  const nextColor = accentColor !== undefined ? (parseHex(accentColor) || cur.accentColor) : cur.accentColor;
  const nextBanner = bannerUrl !== undefined ? (bannerUrl === 'off' ? null : String(bannerUrl).trim().slice(0, 400)) : cur.bannerUrl;
  const nextBio = bio !== undefined ? (bio === 'off' ? null : String(bio).trim().slice(0, 140)) : cur.bio;
  db.prepare(`
    INSERT INTO rank_cards (guildId, userId, accentColor, bannerUrl, bio, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (guildId, userId) DO UPDATE SET
      accentColor = excluded.accentColor,
      bannerUrl = excluded.bannerUrl,
      bio = excluded.bio,
      updatedAt = excluded.updatedAt
  `).run(guildId, userId, nextColor, nextBanner, nextBio, Date.now());
  triggerEarlyBackup();
  return getRankCard(guildId, userId);
}

function addXpAdmin(guildId, userId, amount) {
  const add = Math.max(1, Math.floor(Number(amount) || 0));
  const cur = getUser(guildId, userId);
  let xp = cur.xp + add;
  let level = cur.level;
  while (xp >= xpForNextLevel(level)) {
    xp -= xpForNextLevel(level);
    level += 1;
  }
  db.prepare('UPDATE levels SET xp = ?, level = ? WHERE guildId = ? AND userId = ?').run(xp, level, guildId, userId);
  triggerEarlyBackup();
  return { xp, level, added: add };
}

function removeXpAdmin(guildId, userId, amount) {
  const sub = Math.max(1, Math.floor(Number(amount) || 0));
  const cur = getUser(guildId, userId);
  let xp = cur.xp - sub;
  let level = cur.level;
  while (xp < 0 && level > 0) {
    level -= 1;
    xp += xpForNextLevel(level);
  }
  if (xp < 0) xp = 0;
  db.prepare('UPDATE levels SET xp = ?, level = ? WHERE guildId = ? AND userId = ?').run(xp, level, guildId, userId);
  triggerEarlyBackup();
  return { xp, level, removed: sub };
}

function setXpAdmin(guildId, userId, xpVal) {
  const cur = getUser(guildId, userId);
  let xp = Math.max(0, Math.floor(Number(xpVal) || 0));
  let level = cur.level;
  while (xp >= xpForNextLevel(level)) {
    xp -= xpForNextLevel(level);
    level += 1;
  }
  db.prepare('UPDATE levels SET xp = ?, level = ? WHERE guildId = ? AND userId = ?').run(xp, level, guildId, userId);
  triggerEarlyBackup();
  return { xp, level };
}

function setLevelAdmin(guildId, userId, levelVal) {
  getUser(guildId, userId);
  const level = Math.max(0, Math.min(1000, Math.floor(Number(levelVal) || 0)));
  db.prepare('UPDATE levels SET level = ?, xp = 0 WHERE guildId = ? AND userId = ?').run(level, guildId, userId);
  triggerEarlyBackup();
  return { xp: 0, level };
}

function resetMemberXp(guildId, userId) {
  getUser(guildId, userId);
  db.prepare('UPDATE levels SET level = 0, xp = 0 WHERE guildId = ? AND userId = ?').run(guildId, userId);
  triggerEarlyBackup();
  return true;
}

function resetServerXp(guildId) {
  const info = db.prepare('DELETE FROM levels WHERE guildId = ?').run(guildId);
  triggerEarlyBackup();
  return info.changes;
}

// ==================== 2. KOYA PERSONAL CHECKLIST ====================

function listChecklist(guildId, userId) {
  return db.prepare('SELECT * FROM user_checklists WHERE guildId = ? AND userId = ? ORDER BY sortOrder ASC, id ASC').all(guildId, userId);
}

function addChecklistItem(guildId, userId, content) {
  const clean = String(content || '').trim().slice(0, 180);
  if (!clean) return { ok: false, error: 'EMPTY' };
  const items = listChecklist(guildId, userId);
  if (items.length >= 25) return { ok: false, error: 'LIMIT' };
  const maxOrder = items.reduce((m, it) => Math.max(m, it.sortOrder || 0), 0);
  const info = db.prepare(`
    INSERT INTO user_checklists (guildId, userId, content, done, sortOrder, createdAt)
    VALUES (?, ?, ?, 0, ?, ?)
  `).run(guildId, userId, clean, maxOrder + 1, Date.now());
  triggerEarlyBackup();
  return { ok: true, id: info.lastInsertRowid, content: clean };
}

function toggleChecklistItem(guildId, userId, indexOneBased) {
  const items = listChecklist(guildId, userId);
  const item = items[indexOneBased - 1];
  if (!item) return null;
  const nextDone = item.done ? 0 : 1;
  db.prepare('UPDATE user_checklists SET done = ? WHERE id = ?').run(nextDone, item.id);
  triggerEarlyBackup();
  return { ...item, done: nextDone };
}

function removeChecklistItem(guildId, userId, indexOneBased) {
  const items = listChecklist(guildId, userId);
  const item = items[indexOneBased - 1];
  if (!item) return null;
  db.prepare('DELETE FROM user_checklists WHERE id = ?').run(item.id);
  triggerEarlyBackup();
  return item;
}

function sortChecklist(guildId, userId, mode = 'pending-first') {
  const items = listChecklist(guildId, userId);
  const sorted = [...items].sort((a, b) => {
    if (mode === 'alpha') return a.content.localeCompare(b.content, 'vi');
    if (a.done !== b.done) return a.done - b.done;
    return a.content.localeCompare(b.content, 'vi');
  });
  const stmt = db.prepare('UPDATE user_checklists SET sortOrder = ? WHERE id = ?');
  db.transaction(() => {
    sorted.forEach((it, idx) => stmt.run(idx + 1, it.id));
  })();
  triggerEarlyBackup();
  return listChecklist(guildId, userId);
}

function resetChecklist(guildId, userId) {
  const info = db.prepare('DELETE FROM user_checklists WHERE guildId = ? AND userId = ?').run(guildId, userId);
  if (info.changes > 0) triggerEarlyBackup();
  return info.changes;
}

// ==================== 3. KOYA COMMAND MUTE ====================

function muteCommand(guildId, channelId, commandName, mutedBy) {
  const cmd = String(commandName || '').trim().toLowerCase().replace(/^\//, '');
  if (!cmd || cmd === 'mod') return { ok: false, error: 'PROTECTED' };
  const scope = channelId || '*';
  db.prepare(`
    INSERT OR REPLACE INTO muted_commands (guildId, channelId, commandName, mutedBy, mutedAt)
    VALUES (?, ?, ?, ?, ?)
  `).run(guildId, scope, cmd, mutedBy, Date.now());
  triggerEarlyBackup();
  return { ok: true, commandName: cmd, channelId: scope };
}

function unmuteCommand(guildId, channelId, commandName) {
  const cmd = String(commandName || '').trim().toLowerCase().replace(/^\//, '');
  const scope = channelId || '*';
  const info = db.prepare('DELETE FROM muted_commands WHERE guildId = ? AND channelId = ? AND commandName = ?').run(guildId, scope, cmd);
  if (info.changes > 0) triggerEarlyBackup();
  return info.changes > 0;
}

function listMutedCommands(guildId) {
  return db.prepare('SELECT * FROM muted_commands WHERE guildId = ? ORDER BY commandName ASC, channelId ASC').all(guildId);
}

function isCommandMuted(guildId, channelId, commandName) {
  if (!guildId || !commandName) return false;
  const cmd = String(commandName).toLowerCase();
  if (cmd === 'mod') return false;
  const row = db.prepare(`
    SELECT 1 FROM muted_commands
    WHERE guildId = ? AND commandName = ? AND (channelId = '*' OR channelId = ?)
    LIMIT 1
  `).get(guildId, cmd, channelId || '');
  return Boolean(row);
}

// ==================== 4. KOYA DYNAMIC AUTOROLE ====================

function addAutoRole(guildId, roleId, { targetType = 'member', delaySeconds = 0, createdBy }) {
  const safeType = ['member', 'bot', 'all'].includes(targetType) ? targetType : 'member';
  const safeDelay = Math.max(0, Math.min(3600, Math.floor(Number(delaySeconds) || 0)));
  db.prepare(`
    INSERT OR REPLACE INTO guild_autoroles (guildId, roleId, targetType, delaySeconds, createdBy, createdAt)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(guildId, roleId, safeType, safeDelay, createdBy, Date.now());
  triggerEarlyBackup();
  return listAutoRoles(guildId);
}

function removeAutoRole(guildId, roleId) {
  const info = db.prepare('DELETE FROM guild_autoroles WHERE guildId = ? AND roleId = ?').run(guildId, roleId);
  if (info.changes > 0) triggerEarlyBackup();
  return info.changes > 0;
}

function listAutoRoles(guildId) {
  return db.prepare('SELECT * FROM guild_autoroles WHERE guildId = ? ORDER BY createdAt ASC').all(guildId);
}

// ==================== 5. KOYA CASINO JACKPOT ====================

const CASINO_REELS = ['🍒', '🍋', '🍇', '🔔', '💎', '7️⃣'];

function getJackpot(guildId) {
  let row = db.prepare('SELECT * FROM casino_jackpots WHERE guildId = ?').get(guildId);
  if (!row) {
    db.prepare('INSERT INTO casino_jackpots (guildId, pool, lastWinnerId, lastWonAmount, lastWonAt) VALUES (?, 5000, NULL, 0, 0)').run(guildId);
    row = { guildId, pool: 5000, lastWinnerId: null, lastWonAmount: 0, lastWonAt: 0 };
  }
  return row;
}

function getCasinoStats(guildId, userId) {
  return db.prepare('SELECT * FROM casino_stats WHERE guildId = ? AND userId = ?').get(guildId, userId)
    || { guildId, userId, bets: 0, wins: 0, totalWagered: 0, totalWon: 0 };
}

function playCasinoBet(guildId, userId, betAmount) {
  const bet = Math.max(20, Math.min(1000000000, Math.floor(Number(betAmount) || 0)));
  const wallet = eco.getWallet(guildId, userId);
  if (wallet.balance < bet) return { ok: false, error: 'FUNDS', balance: wallet.balance, bet };

  const now = Date.now();
  eco.spendCoins(guildId, userId, bet, 'casino_bet', `Cược Casino ${bet}`, `cas:bet:${now}:${userId}`);

  const jp = getJackpot(guildId);
  const contribution = Math.max(5, Math.floor(bet * 0.15));
  let newPool = jp.pool + contribution;

  const reels = [0, 1, 2].map(() => CASINO_REELS[Math.floor(Math.random() * CASINO_REELS.length)]);
  let payout = 0;
  let outcome = 'lose';
  let jackpotWon = 0;

  if (reels[0] === '7️⃣' && reels[1] === '7️⃣' && reels[2] === '7️⃣') {
    outcome = 'jackpot';
    jackpotWon = newPool;
    payout = bet * 10 + jackpotWon;
    newPool = 5000; // reset quỹ thưởng cơ bản
  } else if (reels[0] === reels[1] && reels[1] === reels[2]) {
    outcome = 'triple';
    payout = reels[0] === '💎' ? bet * 8 : bet * 5;
  } else if (reels[0] === reels[1] || reels[1] === reels[2] || reels[0] === reels[2]) {
    outcome = 'pair';
    payout = Math.floor(bet * 1.6);
  }

  if (outcome === 'jackpot') {
    db.prepare('UPDATE casino_jackpots SET pool = ?, lastWinnerId = ?, lastWonAmount = ?, lastWonAt = ? WHERE guildId = ?')
      .run(newPool, userId, jackpotWon, now, guildId);
  } else {
    db.prepare('UPDATE casino_jackpots SET pool = ? WHERE guildId = ?').run(newPool, guildId);
  }

  if (payout > 0) {
    eco.addCoins(guildId, userId, payout, 'casino_win', `Thắng Casino (${outcome})`, `cas:win:${now}:${userId}`);
  }

  db.prepare(`
    INSERT INTO casino_stats (guildId, userId, bets, wins, totalWagered, totalWon)
    VALUES (?, ?, 1, ?, ?, ?)
    ON CONFLICT (guildId, userId) DO UPDATE SET
      bets = bets + 1,
      wins = wins + excluded.wins,
      totalWagered = totalWagered + excluded.totalWagered,
      totalWon = totalWon + excluded.totalWon
  `).run(guildId, userId, payout > 0 ? 1 : 0, bet, payout);

  return {
    ok: true,
    reels,
    outcome,
    bet,
    payout,
    jackpotWon,
    pool: newPool,
    balance: eco.getWallet(guildId, userId).balance
  };
}

// ==================== 6. KOYA ANIMALS, MEMES & COLOR INFO ====================

const ANIMALS = {
  cat: { label: 'Mèo 🐱', api: 'https://api.thecatapi.com/v1/images/search', extract: (d) => d?.[0]?.url },
  dog: { label: 'Chó 🐶', api: 'https://dog.ceo/api/breeds/image/random', extract: (d) => d?.message },
  fox: { label: 'Cáo 🦊', api: 'https://randomfox.ca/floof/', extract: (d) => d?.image },
  duck: { label: 'Vịt 🦆', api: 'https://random-d.uk/api/v2/random', extract: (d) => d?.url },
  panda: { label: 'Gấu trúc 🐼', api: 'https://some-random-api.com/animal/panda', extract: (d) => d?.image },
  red_panda: { label: 'Gấu trúc đỏ 🦊', api: 'https://some-random-api.com/animal/red_panda', extract: (d) => d?.image },
  bird: { label: 'Chim 🐦', api: 'https://some-random-api.com/animal/bird', extract: (d) => d?.image },
  koala: { label: 'Gấu túi Koala 🐨', api: 'https://some-random-api.com/animal/koala', extract: (d) => d?.image },
  raccoon: { label: 'Gấu mèo Raccoon 🦝', api: 'https://some-random-api.com/animal/raccoon', extract: (d) => d?.image },
  kangaroo: { label: 'Kangaroo 🦘', api: 'https://some-random-api.com/animal/kangaroo', extract: (d) => d?.image },
  capybara: { label: 'Capybara 🦫', api: 'https://api.capy.lol/v1/capybara?json=true', extract: (d) => d?.data?.url },
  bear: { label: 'Gấu 🐻', api: 'https://some-random-api.com/animal/fox', extract: (d) => d?.image },
  whale: { label: 'Cá voi 🐳', api: 'https://some-random-api.com/animal/whale', extract: (d) => d?.image },
  bunny: { label: 'Thỏ 🐰', api: 'https://api.bunnies.io/v2/loop/random/?media=gif,png', extract: (d) => d?.media?.poster || d?.media?.gif }
};

async function fetchAnimalImage(key) {
  const meta = ANIMALS[key] || ANIMALS.cat;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(meta.api, { signal: controller.signal, headers: { Accept: 'application/json' } });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const url = meta.extract(data);
    if (!url) throw new Error('Không có URL ảnh');
    return { ok: true, label: meta.label, url, fact: data?.fact || null };
  } catch (err) {
    return { ok: false, label: meta.label, error: err.message };
  }
}

const MEME_TEMPLATES = {
  bob: { label: '🎨 Bob Ross Painting', bg1: '#1e1b4b', bg2: '#312e81', badge: 'BOB ROSS STUDIO', defaultTop: 'Không có bug nào ở đây cả', defaultBottom: 'Chỉ có những tính năng bất ngờ ✨' },
  cheat: { label: '👀 Distracted / Cheat', bg1: '#4c0519', bg2: '#881337', badge: 'DRAMA ALERT', defaultTop: 'Ngoảnh mặt nhìn thứ mới', defaultBottom: 'Bỏ quên deadline phía sau' },
  deepfry: { label: '🔥 Deep Fry 100%', bg1: '#7c2d12', bg2: '#b91c1c', badge: '😂 👌 💯 🔥', defaultTop: 'CHÁY QUÁ TRỜI CHÁY', defaultBottom: 'QUÁ DỮ LUÔN BẠN ƠI' },
  deepregret: { label: '💀 Deep Regret', bg1: '#0f172a', bg2: '#1e293b', badge: 'DEEP REGRET...', defaultTop: 'Khi bạn lỡ tay bấm nhầm', defaultBottom: 'Và nhận ra đã quá muộn...' },
  delete: { label: '🗑️ Delete Forever', bg1: '#18181b', bg2: '#27272a', badge: 'CONFIRM DELETE', defaultTop: 'Bạn có chắc muốn xoá vĩnh viễn?', defaultBottom: '[ CÓ ]   [ CHẮC CHẮN CÓ ]' },
  everywhere: { label: '🌌 Everywhere', bg1: '#1e1b4b', bg2: '#581c87', badge: 'GZW EVERYWHERE', defaultTop: 'NHÌN XUNG QUANH ĐI', defaultBottom: 'TOÀN LÀ DÂN CHƠI GZW' },
  f: { label: '🫡 Press F to Pay Respect', bg1: '#111827', bg2: '#374151', badge: 'PRESS [ F ]', defaultTop: 'PRESS F TO PAY RESPECT', defaultBottom: 'Một phút mặc niệm chân thành 🫡' }
};

function escXml(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function renderMemePng(templateKey, topText, bottomText, authorName = 'GZW') {
  const { Resvg } = require('@resvg/resvg-js');
  const tpl = MEME_TEMPLATES[templateKey] || MEME_TEMPLATES.f;
  const top = escXml((topText || tpl.defaultTop).slice(0, 68));
  const bot = escXml((bottomText || tpl.defaultBottom).slice(0, 68));
  const badge = escXml(tpl.badge);
  const by = escXml(`GZW Meme Studio • ${authorName}`.slice(0, 50));

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450" viewBox="0 0 800 450">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${tpl.bg1}"/>
        <stop offset="100%" stop-color="${tpl.bg2}"/>
      </linearGradient>
    </defs>
    <rect width="800" height="450" rx="24" fill="url(#bg)"/>
    <rect x="20" y="20" width="760" height="410" rx="18" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="2"/>
    <rect x="250" y="38" width="300" height="36" rx="18" fill="rgba(255,255,255,0.12)"/>
    <text x="400" y="62" text-anchor="middle" fill="#FDE68A" font-family="DejaVu Sans, Arial, sans-serif" font-size="16" font-weight="700">${badge}</text>
    <text x="400" y="185" text-anchor="middle" fill="#FFFFFF" font-family="DejaVu Sans, Arial, sans-serif" font-size="34" font-weight="800">${top}</text>
    <line x1="160" y1="225" x2="640" y2="225" stroke="rgba(255,255,255,0.25)" stroke-width="2"/>
    <text x="400" y="295" text-anchor="middle" fill="#F5D0FE" font-family="DejaVu Sans, Arial, sans-serif" font-size="30" font-weight="700">${bot}</text>
    <text x="400" y="405" text-anchor="middle" fill="rgba(255,255,255,0.55)" font-family="DejaVu Sans, Arial, sans-serif" font-size="15">${by}</text>
  </svg>`;

  const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: 800 } });
  return resvg.render().asPng();
}

function analyzeHexColor(input) {
  const hex = parseHex(input);
  if (!hex) return null;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const intVal = (r << 16) + (g << 8) + b;

  // HSL
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
    else if (max === gn) h = ((bn - rn) / d + 2) / 6;
    else h = ((rn - gn) / d + 4) / 6;
  }

  // Complementary color
  const compHex = `#${(255 - r).toString(16).padStart(2, '0')}${(255 - g).toString(16).padStart(2, '0')}${(255 - b).toString(16).padStart(2, '0')}`.toUpperCase();

  let swatchPng = null;
  try {
    const { Resvg } = require('@resvg/resvg-js');
    const textColor = (r * 0.299 + g * 0.587 + b * 0.114) > 150 ? '#111827' : '#FFFFFF';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="160" viewBox="0 0 480 160">
      <rect width="360" height="160" rx="18" fill="${hex}"/>
      <rect x="372" width="108" height="160" rx="18" fill="${compHex}"/>
      <text x="180" y="90" text-anchor="middle" fill="${textColor}" font-family="DejaVu Sans, Arial, sans-serif" font-size="34" font-weight="800">${hex}</text>
      <text x="426" y="88" text-anchor="middle" fill="#FFFFFF" font-family="DejaVu Sans, Arial, sans-serif" font-size="14" font-weight="700">${compHex}</text>
    </svg>`;
    swatchPng = new Resvg(svg, { fitTo: { mode: 'width', value: 480 } }).render().asPng();
  } catch { /* bỏ qua nếu môi trường thiếu resvg */ }

  return {
    hex,
    intVal,
    rgb: `rgb(${r}, ${g}, ${b})`,
    hsl: `hsl(${Math.round(h * 360)}°, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)`,
    complementary: compHex,
    swatchPng
  };
}

module.exports = {
  parseHex,
  getRankCard,
  saveRankCard,
  addXpAdmin,
  removeXpAdmin,
  setXpAdmin,
  setLevelAdmin,
  resetMemberXp,
  resetServerXp,
  listChecklist,
  addChecklistItem,
  toggleChecklistItem,
  removeChecklistItem,
  sortChecklist,
  resetChecklist,
  muteCommand,
  unmuteCommand,
  listMutedCommands,
  isCommandMuted,
  addAutoRole,
  removeAutoRole,
  listAutoRoles,
  getJackpot,
  getCasinoStats,
  playCasinoBet,
  ANIMALS,
  fetchAnimalImage,
  MEME_TEMPLATES,
  renderMemePng,
  analyzeHexColor
};
