'use strict';

const db = require('../database/db');
const eco = require('../database/economy');
const tarotData = require('./tarotData');

const SEEK_COOLDOWN_MS = 60_000;
const SEEK_COST = 40;
const TRANSFER_LOCK_MS = 24 * 60 * 60_000;
const POST_LOSS_PROTECT_MS = 12 * 60 * 60_000;

const LOAD_BY_COUNT = [0, 20, 45, 75, 100, 130];

const RESONANCE_PAIRS = [
  { ids: [19, 18], name: 'Nhật Nguyệt', bonus: '+20% Sức mạnh hồi phục & ánh sáng' },
  { ids: [4, 3], name: 'Đế Hậu', bonus: '+20% Phòng thủ & Thống trị' },
  { ids: [15, 6], name: 'Khế Ước', bonus: '+25% Sát thương nhưng +10% Tải nền' },
  { ids: [13, 21], name: 'Luân Hồi', bonus: '+20% Chuyển hóa & Tái sinh' },
  { ids: [16, 17], name: 'Tái Thiết', bonus: '+20% Đột phá & Hy vọng' },
  { ids: [1, 2], name: 'Bí Thuật', bonus: '+25% Trí tuệ & Tiên tri' }
];

const seekCooldowns = new Map();

function tarotIdFromIndex(idx) {
  return `ARCANA_${String(idx).padStart(3, '0')}`;
}

function getCardMeta(cardIndex) {
  return tarotData.TAROT_DECK[cardIndex] || tarotData.TAROT_DECK[0];
}

function ensureDeckInitialized(guildId) {
  const count = db.prepare('SELECT COUNT(*) AS c FROM arcana_cards WHERE guildId = ?').get(guildId)?.c || 0;
  if (count >= 78) return;
  const insert = db.prepare(`
    INSERT OR IGNORE INTO arcana_cards (guildId, tarotId, cardIndex, ownerId, attunementStatus, activationStatus, lockUntil, obtainedAt, updatedAt)
    VALUES (?, ?, ?, '', 'unclaimed', 0, 0, 0, 0)
  `);
  const tx = db.transaction(() => {
    for (let i = 0; i < tarotData.TAROT_DECK.length; i++) {
      insert.run(guildId, tarotIdFromIndex(i), i);
    }
  });
  tx();
}

function ensureProfile(guildId, userId) {
  let row = db.prepare('SELECT * FROM arcana_profiles WHERE guildId = ? AND userId = ?').get(guildId, userId);
  if (!row) {
    const now = Date.now();
    db.prepare(`
      INSERT INTO arcana_profiles (guildId, userId, maxSlots, capacity, corruption, lastDecayAt, protectedUntil, updatedAt)
      VALUES (?, ?, 1, 100, 0, ?, 0, ?)
    `).run(guildId, userId, now, now);
    row = db.prepare('SELECT * FROM arcana_profiles WHERE guildId = ? AND userId = ?').get(guildId, userId);
  }
  return row;
}

function getCorruptionTier(pct) {
  if (pct <= 20) return { label: 'Ổn định', emoji: '🟢', desc: 'Không có tác dụng phụ đáng kể.' };
  if (pct <= 40) return { label: 'Nhiễu loạn', emoji: '🟡', desc: 'Xuất hiện ảo ảnh và tiếng vọng.' };
  if (pct <= 60) return { label: 'Đồng hóa', emoji: '🟠', desc: 'Ảnh hưởng bản ngã và kỹ năng.' };
  if (pct <= 80) return { label: 'Xung đột', emoji: '🔴', desc: 'Kỹ năng bất ổn, nguy cơ phản phệ.' };
  if (pct < 100) return { label: 'Tha hóa', emoji: '🟣', desc: 'Phong ấn một phần quyền năng.' };
  return { label: 'Sụp đổ', emoji: '💀', desc: 'Quá tải! Cần thanh tẩy để tiếp tục kích hoạt Tarot.' };
}

function getActiveResonances(activeIndices) {
  const set = new Set(activeIndices);
  return RESONANCE_PAIRS.filter((p) => set.has(p.ids[0]) && set.has(p.ids[1]));
}

function computeUserLoad(guildId, userId) {
  ensureDeckInitialized(guildId);
  const profile = ensureProfile(guildId, userId);
  const owned = db.prepare('SELECT * FROM arcana_cards WHERE guildId = ? AND ownerId = ? ORDER BY cardIndex ASC').all(guildId, userId);
  const attuned = owned.filter((c) => c.attunementStatus === 'attuned');
  const active = owned.filter((c) => c.activationStatus === 1);
  const baseLoad = LOAD_BY_COUNT[Math.min(active.length, LOAD_BY_COUNT.length - 1)] || (active.length * 30);
  const resonances = getActiveResonances(active.map((a) => a.cardIndex));
  const totalCorruption = Math.min(130, Math.max(0, baseLoad + profile.corruption));
  return {
    profile,
    owned,
    attuned,
    active,
    baseLoad,
    totalCorruption,
    tier: getCorruptionTier(totalCorruption),
    resonances
  };
}

function seekArcana(guildId, userId) {
  ensureDeckInitialized(guildId);
  ensureProfile(guildId, userId);

  const now = Date.now();
  const key = `${guildId}:${userId}`;
  const last = seekCooldowns.get(key) || 0;
  if (now - last < SEEK_COOLDOWN_MS) {
    return { error: 'COOLDOWN', waitSec: Math.ceil((SEEK_COOLDOWN_MS - (now - last)) / 1000) };
  }

  const bal = eco.getWallet(guildId, userId).balance;
  if (bal < SEEK_COST) return { error: 'NOT_ENOUGH_COINS', cost: SEEK_COST, bal };

  eco.spendCoins(guildId, userId, SEEK_COST, 'arcana', 'Truy tìm The Lost Arcana');
  seekCooldowns.set(key, now);

  const unclaimed = db.prepare("SELECT * FROM arcana_cards WHERE guildId = ? AND ownerId = ''").all(guildId);
  if (!unclaimed.length) {
    return { error: 'ALL_CLAIMED' };
  }

  // Tỉ lệ tìm thấy bản gốc: 28% (Major Arcana hiếm hơn Minor Arcana)
  if (Math.random() > 0.28) {
    const dustReward = 15 + Math.floor(Math.random() * 15);
    eco.addCoins(guildId, userId, dustReward, 'Bụi Arcana khi tìm kiếm');
    return { ok: true, found: false, dustReward };
  }

  const minorPool = unclaimed.filter((c) => c.cardIndex >= 22);
  const majorPool = unclaimed.filter((c) => c.cardIndex < 22);
  const pickMajor = majorPool.length > 0 && (minorPool.length === 0 || Math.random() < 0.22);
  const pool = pickMajor ? majorPool : minorPool;
  const picked = pool[Math.floor(Math.random() * pool.length)];

  const tx = db.transaction(() => {
    const res = db.prepare(`
      UPDATE arcana_cards
      SET ownerId = ?, attunementStatus = 'owned', activationStatus = 0, lockUntil = ?, obtainedAt = ?, updatedAt = ?
      WHERE guildId = ? AND tarotId = ? AND ownerId = ''
    `).run(userId, now + TRANSFER_LOCK_MS, now, now, guildId, picked.tarotId);
    if (res.changes === 0) return false;
    db.prepare(`
      INSERT INTO arcana_transfers (guildId, tarotId, fromUserId, toUserId, method, reason, createdAt)
      VALUES (?, ?, '', ?, 'discover', 'Khám phá tại Phế Tích Arcana', ?)
    `).run(guildId, picked.tarotId, userId, now);
    return true;
  });

  if (!tx()) return { ok: true, found: false, dustReward: 20 };

  return {
    ok: true,
    found: true,
    card: picked,
    meta: getCardMeta(picked.cardIndex)
  };
}

function attuneCard(guildId, userId, tarotId) {
  ensureDeckInitialized(guildId);
  const state = computeUserLoad(guildId, userId);
  const card = db.prepare('SELECT * FROM arcana_cards WHERE guildId = ? AND tarotId = ?').get(guildId, tarotId);
  if (!card || card.ownerId !== userId) return { error: 'NOT_OWNER' };
  if (card.attunementStatus === 'attuned') return { error: 'ALREADY_ATTUNED' };
  if (state.attuned.length >= state.profile.maxSlots) {
    return { error: 'MAX_SLOTS', maxSlots: state.profile.maxSlots };
  }
  db.prepare("UPDATE arcana_cards SET attunementStatus = 'attuned', updatedAt = ? WHERE guildId = ? AND tarotId = ?")
    .run(Date.now(), guildId, tarotId);
  return { ok: true, meta: getCardMeta(card.cardIndex) };
}

function activateCard(guildId, userId, tarotId) {
  ensureDeckInitialized(guildId);
  const state = computeUserLoad(guildId, userId);
  if (state.totalCorruption >= 100) return { error: 'COLLAPSED' };

  const card = db.prepare('SELECT * FROM arcana_cards WHERE guildId = ? AND tarotId = ?').get(guildId, tarotId);
  if (!card || card.ownerId !== userId) return { error: 'NOT_OWNER' };
  if (card.attunementStatus !== 'attuned') return { error: 'NOT_ATTUNED' };
  if (card.activationStatus === 1) return { error: 'ALREADY_ACTIVE' };

  db.prepare('UPDATE arcana_cards SET activationStatus = 1, updatedAt = ? WHERE guildId = ? AND tarotId = ?')
    .run(Date.now(), guildId, tarotId);
  const next = computeUserLoad(guildId, userId);
  return { ok: true, meta: getCardMeta(card.cardIndex), state: next };
}

function deactivateCard(guildId, userId, tarotId) {
  const card = db.prepare('SELECT * FROM arcana_cards WHERE guildId = ? AND tarotId = ?').get(guildId, tarotId);
  if (!card || card.ownerId !== userId) return { error: 'NOT_OWNER' };
  db.prepare('UPDATE arcana_cards SET activationStatus = 0, updatedAt = ? WHERE guildId = ? AND tarotId = ?')
    .run(Date.now(), guildId, tarotId);
  return { ok: true, meta: getCardMeta(card.cardIndex) };
}

function upgradeCapacity(guildId, userId) {
  const profile = ensureProfile(guildId, userId);
  if (profile.maxSlots >= 5) return { error: 'MAX_CAPACITY' };
  const cost = profile.maxSlots * 350;
  const bal = eco.getWallet(guildId, userId).balance;
  if (bal < cost) return { error: 'NOT_ENOUGH_COINS', cost, bal };
  eco.spendCoins(guildId, userId, cost, 'arcana', 'Mở rộng Arcana Capacity');
  db.prepare('UPDATE arcana_profiles SET maxSlots = maxSlots + 1, capacity = capacity + 25, updatedAt = ? WHERE guildId = ? AND userId = ?')
    .run(Date.now(), guildId, userId);
  return { ok: true, cost, maxSlots: profile.maxSlots + 1 };
}

function stabilizeArcana(guildId, userId) {
  const profile = ensureProfile(guildId, userId);
  const cost = 80;
  const bal = eco.getWallet(guildId, userId).balance;
  if (bal < cost) return { error: 'NOT_ENOUGH_COINS', cost, bal };
  eco.spendCoins(guildId, userId, cost, 'arcana', 'Ổn định Arcana Corruption');
  const nextCor = Math.max(0, profile.corruption - 30);
  db.prepare('UPDATE arcana_profiles SET corruption = ?, updatedAt = ? WHERE guildId = ? AND userId = ?')
    .run(nextCor, Date.now(), guildId, userId);
  return { ok: true, cost, corruption: nextCor };
}

function transferCard(guildId, fromUserId, toUserId, tarotId, method = 'transfer', reason = 'Chuyển nhượng hợp lệ') {
  if (fromUserId === toUserId) return { error: 'SELF_TRANSFER' };
  ensureDeckInitialized(guildId);
  ensureProfile(guildId, toUserId);
  const now = Date.now();
  const card = db.prepare('SELECT * FROM arcana_cards WHERE guildId = ? AND tarotId = ?').get(guildId, tarotId);
  if (!card || card.ownerId !== fromUserId) return { error: 'NOT_OWNER' };
  if (method === 'transfer' && card.lockUntil > now) {
    return { error: 'LOCKED', waitHours: Math.ceil((card.lockUntil - now) / 3_600_000) };
  }

  const tx = db.transaction(() => {
    const res = db.prepare(`
      UPDATE arcana_cards
      SET ownerId = ?, attunementStatus = 'owned', activationStatus = 0, lockUntil = ?, updatedAt = ?
      WHERE guildId = ? AND tarotId = ? AND ownerId = ?
    `).run(toUserId, now + TRANSFER_LOCK_MS, now, guildId, tarotId, fromUserId);
    if (res.changes === 0) return false;
    db.prepare(`
      INSERT INTO arcana_transfers (guildId, tarotId, fromUserId, toUserId, method, reason, createdAt)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(guildId, tarotId, fromUserId, toUserId, method, reason, now);
    return true;
  });

  if (!tx()) return { error: 'TRANSFER_FAILED' };
  return { ok: true, meta: getCardMeta(card.cardIndex) };
}

function duelForCard(guildId, challengerId, targetId, tarotId) {
  if (challengerId === targetId) return { error: 'SELF_DUEL' };
  ensureDeckInitialized(guildId);
  const targetProf = ensureProfile(guildId, targetId);
  const now = Date.now();
  if (targetProf.protectedUntil > now) {
    return { error: 'TARGET_PROTECTED', waitHours: Math.ceil((targetProf.protectedUntil - now) / 3_600_000) };
  }
  const card = db.prepare('SELECT * FROM arcana_cards WHERE guildId = ? AND tarotId = ?').get(guildId, tarotId);
  if (!card || card.ownerId !== targetId) return { error: 'TARGET_NOT_OWNER' };

  const loadA = computeUserLoad(guildId, challengerId);
  const loadB = computeUserLoad(guildId, targetId);
  const powerA = 100 + loadA.active.length * 25 + loadA.resonances.length * 20 + Math.floor(Math.random() * 45);
  const powerB = 100 + loadB.active.length * 25 + loadB.resonances.length * 20 + Math.floor(Math.random() * 45);

  const challengerWon = powerA > powerB;
  if (challengerWon) {
    transferCard(guildId, targetId, challengerId, tarotId, 'duel', 'Chiến thắng Tarot Duel');
    db.prepare('UPDATE arcana_profiles SET protectedUntil = ?, updatedAt = ? WHERE guildId = ? AND userId = ?')
      .run(now + POST_LOSS_PROTECT_MS, now, guildId, targetId);
  }
  return {
    ok: true,
    challengerWon,
    powerA,
    powerB,
    meta: getCardMeta(card.cardIndex)
  };
}

function getDeckOverview(guildId) {
  ensureDeckInitialized(guildId);
  const rows = db.prepare('SELECT * FROM arcana_cards WHERE guildId = ? ORDER BY cardIndex ASC').all(guildId);
  const claimed = rows.filter((r) => r.ownerId !== '');
  return { total: rows.length, claimedCount: claimed.length, unclaimedCount: rows.length - claimed.length, claimed };
}

function getTransferHistory(guildId, limit = 15) {
  return db.prepare('SELECT * FROM arcana_transfers WHERE guildId = ? ORDER BY id DESC LIMIT ?').all(guildId, limit);
}

module.exports = {
  SEEK_COST,
  RESONANCE_PAIRS,
  tarotIdFromIndex,
  getCardMeta,
  ensureDeckInitialized,
  computeUserLoad,
  seekArcana,
  attuneCard,
  activateCard,
  deactivateCard,
  upgradeCapacity,
  stabilizeArcana,
  transferCard,
  duelForCard,
  getDeckOverview,
  getTransferHistory
};
