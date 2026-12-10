'use strict';

const db = require('../database/db');
const eco = require('../database/economy');
const data = require('../config/veilData');

const STAMINA_REGEN_MS = 3 * 60_000;
const TRAIN_COOLDOWN_MS = 3 * 60_000;
const EXPLORE_COOLDOWN_MS = 25_000;

const clamp = (v, min, max) => Math.max(min, Math.min(max, Math.round(v)));

function getCharacter(guildId, userId) {
  const row = db.prepare('SELECT * FROM veil_characters WHERE guildId = ? AND userId = ?').get(guildId, userId);
  if (!row) return null;

  const now = Date.now();
  const elapsed = Math.max(0, now - (row.lastStaminaAt || now));
  const regen = Math.floor(elapsed / STAMINA_REGEN_MS);
  if (regen > 0 && row.stamina < 100) {
    const nextStamina = clamp(row.stamina + regen, 0, 100);
    db.prepare('UPDATE veil_characters SET stamina = ?, lastStaminaAt = ?, updatedAt = ? WHERE guildId = ? AND userId = ?')
      .run(nextStamina, now, now, guildId, userId);
    row.stamina = nextStamina;
    row.lastStaminaAt = now;
  }
  return row;
}

function createCharacter(guildId, userId, { name, originId, pathId, gender = 'unknown' }) {
  const existing = getCharacter(guildId, userId);
  if (existing) return { error: 'ALREADY_EXISTS', character: existing };

  const cleanName = String(name || '').trim().slice(0, 32) || 'Vô Danh';
  const origin = data.getOrigin(originId);
  const path = data.getPath(pathId);
  const b = origin.bonus || {};
  const now = Date.now();

  const maxHp = 120 + (b.hp || 0);
  const maxSp = 60 + (b.sp || 0);
  const atk = 18 + (b.atk || 0);
  const def = 14 + (b.def || 0);
  const spd = 14 + (b.spd || 0);
  const intel = 12 + (b.intel || 0);
  const wil = 12 + (b.wil || 0);
  const san = clamp(85 + (b.san || 0), 30, 100);
  const cor = clamp(b.cor || 0, 0, 100);
  const ins = 10 + (b.ins || 0);
  const luk = 10 + (b.luk || 0);

  db.prepare(`
    INSERT INTO veil_characters (
      guildId, userId, name, gender, originId, pathId, realm, realmXp,
      hp, maxHp, sp, maxSp, atk, def, spd, intel, wil, san, cor, ins, luk,
      stamina, lastStaminaAt, spiritStones, ancientSeals, currentRegion, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, 1, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 100, ?, 2, 0, 'pham_thanh', ?, ?)
  `).run(
    guildId, userId, cleanName, gender, origin.id, path.id,
    maxHp, maxHp, maxSp, maxSp, atk, def, spd, intel, wil, san, cor, ins, luk,
    now, now, now
  );

  // Ghi nhận mảnh ký ức khởi đầu: Đêm Không Sao
  db.prepare('INSERT OR IGNORE INTO veil_memories (guildId, userId, memoryId, unlockedAt) VALUES (?, ?, ?, ?)')
    .run(guildId, userId, 'mem_01', now);

  // Mở nhiệm vụ chính tuyến chương 1
  db.prepare('INSERT OR IGNORE INTO veil_quests (guildId, userId, questId, step, status, updatedAt) VALUES (?, ?, ?, 1, ?, ?)')
    .run(guildId, userId, data.MAIN_QUEST_CH1.id, 'active', now);

  return { ok: true, character: getCharacter(guildId, userId), origin, path };
}

function getEffectiveStats(guildId, userId, char) {
  const equipped = db.prepare('SELECT * FROM veil_artifacts WHERE guildId = ? AND userId = ? AND equipped = 1').all(guildId, userId);
  let atk = char.atk;
  let def = char.def;
  let spd = char.spd;
  let ins = char.ins;
  for (const row of equipped) {
    const art = data.getArtifact(row.artifactId);
    if (art) {
      atk += art.atk || 0;
      def += art.def || 0;
      spd += art.spd || 0;
      ins += art.ins || 0;
    }
  }
  if (char.factionId === 'dark_night_cult' && char.cor >= 30) {
    atk = Math.round(atk * 1.15);
  }
  return { atk, def, spd, ins, equipped };
}

function trainCultivation(guildId, userId) {
  const char = getCharacter(guildId, userId);
  if (!char) return { error: 'NO_CHAR' };
  const now = Date.now();
  if (now - (char.lastTrainAt || 0) < TRAIN_COOLDOWN_MS) {
    const waitSec = Math.ceil((TRAIN_COOLDOWN_MS - (now - char.lastTrainAt)) / 1000);
    return { error: 'COOLDOWN', waitSec };
  }
  if (char.stamina < 12) return { error: 'LOW_STAMINA', stamina: char.stamina };

  let xpGain = 35 + Math.floor(Math.random() * 25) + Math.floor(char.intel * 0.6);
  if (char.factionId === 'immortal_hall') xpGain = Math.round(xpGain * 1.15);
  const stoneGain = Math.random() < 0.45 ? 1 : 0;
  const nextHp = clamp(char.hp + Math.round(char.maxHp * 0.25), 1, char.maxHp);
  const nextSp = clamp(char.sp + Math.round(char.maxSp * 0.35), 0, char.maxSp);

  db.prepare(`
    UPDATE veil_characters
    SET realmXp = realmXp + ?, spiritStones = spiritStones + ?, stamina = stamina - 12,
        hp = ?, sp = ?, lastTrainAt = ?, lastStaminaAt = ?, updatedAt = ?
    WHERE guildId = ? AND userId = ?
  `).run(xpGain, stoneGain, nextHp, nextSp, now, now, now, guildId, userId);

  addKnowledge(guildId, userId, 'cultivation', 5);
  return { ok: true, xpGain, stoneGain, character: getCharacter(guildId, userId) };
}

function breakthroughRealm(guildId, userId) {
  const char = getCharacter(guildId, userId);
  if (!char) return { error: 'NO_CHAR' };
  if (char.realm >= 10) return { error: 'MAX_REALM' };

  const nextRealm = data.getRealm(char.realm + 1);
  if (char.realmXp < nextRealm.xpNeed) {
    return { error: 'NEED_XP', needXp: nextRealm.xpNeed, currentXp: char.realmXp, nextRealm };
  }
  if (char.spiritStones < nextRealm.stonesNeed) {
    return { error: 'NEED_STONES', needStones: nextRealm.stonesNeed, currentStones: char.spiritStones, nextRealm };
  }

  const now = Date.now();
  db.prepare(`
    UPDATE veil_characters
    SET realm = realm + 1, realmXp = realmXp - ?, spiritStones = spiritStones - ?,
        maxHp = maxHp + ?, hp = maxHp + ?, maxSp = maxSp + 25, sp = maxSp + 25,
        atk = atk + ?, def = def + ?, spd = spd + 4, intel = intel + 3, wil = wil + 4,
        ins = ins + 3, updatedAt = ?
    WHERE guildId = ? AND userId = ?
  `).run(
    nextRealm.xpNeed, nextRealm.stonesNeed,
    nextRealm.hpBonus, nextRealm.hpBonus,
    nextRealm.atkBonus, nextRealm.defBonus,
    now, guildId, userId
  );

  return { ok: true, nextRealm, character: getCharacter(guildId, userId) };
}

function travelRegion(guildId, userId, regionId) {
  const char = getCharacter(guildId, userId);
  if (!char) return { error: 'NO_CHAR' };
  const region = data.getRegion(regionId);
  if (char.realm < region.minRealm) {
    return { error: 'LOW_REALM', needRealm: data.getRealm(region.minRealm), region };
  }
  db.prepare('UPDATE veil_characters SET currentRegion = ?, updatedAt = ? WHERE guildId = ? AND userId = ?')
    .run(region.id, Date.now(), guildId, userId);
  return { ok: true, region, character: getCharacter(guildId, userId) };
}

function addKnowledge(guildId, userId, category, points) {
  const now = Date.now();
  const row = db.prepare('SELECT * FROM veil_knowledge WHERE guildId = ? AND userId = ? AND category = ?').get(guildId, userId, category);
  if (!row) {
    db.prepare('INSERT INTO veil_knowledge (guildId, userId, category, points, unlockedTopicsJson, updatedAt) VALUES (?, ?, ?, ?, ?, ?)')
      .run(guildId, userId, category, points, '[]', now);
  } else {
    db.prepare('UPDATE veil_knowledge SET points = points + ?, updatedAt = ? WHERE guildId = ? AND userId = ? AND category = ?')
      .run(points, now, guildId, userId, category);
  }
}

function getKnowledgeSummary(guildId, userId) {
  const rows = db.prepare('SELECT * FROM veil_knowledge WHERE guildId = ? AND userId = ?').all(guildId, userId);
  const map = new Map(rows.map((r) => [r.category, r.points]));
  return data.KNOWLEDGE_CATEGORIES.map((c) => ({ ...c, points: map.get(c.id) || 0 }));
}

function recordAnomalyClue(guildId, userId, anomalyId, pctDelta, clueDelta = 1) {
  const now = Date.now();
  const row = db.prepare('SELECT * FROM veil_anomalies WHERE guildId = ? AND userId = ? AND anomalyId = ?')
    .get(guildId, userId, anomalyId);
  if (!row) {
    const pct = clamp(pctDelta, 0, 100);
    db.prepare(`
      INSERT INTO veil_anomalies (guildId, userId, anomalyId, discoveryPct, cluesFound, rulesVerifiedJson, status, sealedCount, updatedAt)
      VALUES (?, ?, ?, ?, ?, '{}', ?, 0, ?)
    `).run(guildId, userId, anomalyId, pct, clueDelta, pct >= 100 ? 'verified' : 'investigating', now);
    return { discoveryPct: pct, cluesFound: clueDelta };
  }
  const nextPct = clamp(row.discoveryPct + pctDelta, 0, 100);
  const nextClues = row.cluesFound + clueDelta;
  const nextStatus = nextPct >= 100 && row.status === 'investigating' ? 'verified' : row.status;
  db.prepare(`
    UPDATE veil_anomalies SET discoveryPct = ?, cluesFound = ?, status = ?, updatedAt = ?
    WHERE guildId = ? AND userId = ? AND anomalyId = ?
  `).run(nextPct, nextClues, nextStatus, now, guildId, userId, anomalyId);
  return { discoveryPct: nextPct, cluesFound: nextClues };
}

function investigateRegion(guildId, userId) {
  const char = getCharacter(guildId, userId);
  if (!char) return { error: 'NO_CHAR' };
  const now = Date.now();
  if (now - (char.lastExploreAt || 0) < EXPLORE_COOLDOWN_MS) {
    const waitSec = Math.ceil((EXPLORE_COOLDOWN_MS - (now - char.lastExploreAt)) / 1000);
    return { error: 'COOLDOWN', waitSec };
  }
  if (char.stamina < 15) return { error: 'LOW_STAMINA', stamina: char.stamina };

  const region = data.getRegion(char.currentRegion);
  const anomalyId = region.anomalies[Math.floor(Math.random() * region.anomalies.length)] || 'AN-001';
  const anomaly = data.getAnomaly(anomalyId);

  let sanLoss = Math.max(2, anomaly.sanDrain - Math.floor(char.wil * 0.25));
  if (char.factionId === 'dawn_church') sanLoss = Math.max(1, Math.floor(sanLoss * 0.7));
  const corGain = Math.random() < 0.45 ? anomaly.corGain : 1;

  let pctGain = 14 + Math.floor(char.ins * 0.5) + Math.floor(Math.random() * 10);
  if (char.factionId === 'anomaly_bureau') pctGain = Math.round(pctGain * 1.15);

  const nextSan = clamp(char.san - sanLoss, 0, 100);
  const nextCor = clamp(char.cor + corGain, 0, 100);
  const coinsGain = 20 + region.danger * 12 + Math.floor(Math.random() * 20);
  const stoneGain = Math.random() < 0.4 ? 1 : 0;

  db.prepare(`
    UPDATE veil_characters
    SET stamina = stamina - 15, san = ?, cor = ?, spiritStones = spiritStones + ?,
        realmXp = realmXp + 18, lastExploreAt = ?, lastStaminaAt = ?, updatedAt = ?
    WHERE guildId = ? AND userId = ?
  `).run(nextSan, nextCor, stoneGain, now, now, now, guildId, userId);

  eco.addCoins(guildId, userId, coinsGain, 'THE VEIL điều tra dị thường');
  const clueRes = recordAnomalyClue(guildId, userId, anomaly.id, pctGain, 1);
  addKnowledge(guildId, userId, 'anomaly_lore', 6);
  addKnowledge(guildId, userId, 'archaeology', 4);

  // Cơ hội nhặt Quỷ Khí hoặc Mảnh Ký Ức
  let foundArtifact = null;
  const artChance = char.factionId === 'heavenly_pavilion' ? 0.16 : 0.10;
  if (Math.random() < artChance) {
    const pool = data.ARTIFACTS.filter((a) => a.tier <= region.danger + 2);
    const picked = pool[Math.floor(Math.random() * pool.length)];
    if (picked) {
      db.prepare('INSERT INTO veil_artifacts (guildId, userId, artifactId, tier, equipped, obtainedAt) VALUES (?, ?, ?, ?, 0, ?)')
        .run(guildId, userId, picked.id, picked.tier, now);
      foundArtifact = picked;
    }
  }

  let foundMemory = null;
  const memChance = char.factionId === 'nameless_society' ? 0.25 : 0.14;
  if (Math.random() < memChance) {
    const ownedIds = new Set(db.prepare('SELECT memoryId FROM veil_memories WHERE guildId = ? AND userId = ?').all(guildId, userId).map((m) => m.memoryId));
    const locked = data.MEMORIES.filter((m) => !ownedIds.has(m.id));
    if (locked.length) {
      const m = locked[Math.floor(Math.random() * locked.length)];
      db.prepare('INSERT OR IGNORE INTO veil_memories (guildId, userId, memoryId, unlockedAt) VALUES (?, ?, ?, ?)')
        .run(guildId, userId, m.id, now);
      foundMemory = m;
    }
  }

  // SAN thấp cảnh báo ảo giác
  const hallucination = nextSan <= 30 ? '⚠️ *Tinh thần (SAN) xuống thấp! Bạn thoáng thấy một dòng chữ lạ lướt qua tầm mắt...*' : null;

  return {
    ok: true,
    region,
    anomaly,
    sanLoss,
    corGain,
    coinsGain,
    stoneGain,
    clueRes,
    foundArtifact,
    foundMemory,
    hallucination,
    character: getCharacter(guildId, userId)
  };
}

function solveRulePuzzle(guildId, userId, anomalyId, optionId) {
  const char = getCharacter(guildId, userId);
  if (!char) return { error: 'NO_CHAR' };
  const anomaly = data.getAnomaly(anomalyId);
  const picked = anomaly.rulePuzzle.options.find((o) => o.id === optionId);
  if (!picked) return { error: 'INVALID_OPTION' };

  const now = Date.now();
  if (picked.correct) {
    const clueRes = recordAnomalyClue(guildId, userId, anomaly.id, 30, 2);
    const nextSan = clamp(char.san + 6, 0, 100);
    db.prepare('UPDATE veil_characters SET san = ?, spiritStones = spiritStones + 2, realmXp = realmXp + 35, updatedAt = ? WHERE guildId = ? AND userId = ?')
      .run(nextSan, now, guildId, userId);
    addKnowledge(guildId, userId, 'anomaly_lore', 12);
    return { ok: true, correct: true, anomaly, clueRes, explanation: anomaly.rulePuzzle.explanation };
  }

  const nextSan = clamp(char.san - 12, 0, 100);
  const nextCor = clamp(char.cor + 5, 0, 100);
  db.prepare('UPDATE veil_characters SET san = ?, cor = ?, updatedAt = ? WHERE guildId = ? AND userId = ?')
    .run(nextSan, nextCor, now, guildId, userId);
  return { ok: true, correct: false, anomaly, explanation: anomaly.rulePuzzle.explanation };
}

/* ============ Chiến đấu theo lượt chiến thuật ============ */

function startBattle(guildId, userId, anomalyId = null) {
  const char = getCharacter(guildId, userId);
  if (!char) return { error: 'NO_CHAR' };
  if (char.hp < 15) return { error: 'LOW_HP' };

  const region = data.getRegion(char.currentRegion);
  const targetId = anomalyId || region.anomalies[Math.floor(Math.random() * region.anomalies.length)];
  const anomaly = data.getAnomaly(targetId);

  // Hủy trận cũ đang treo nếu có
  db.prepare("UPDATE veil_battles SET status = 'abandoned' WHERE guildId = ? AND userId = ? AND status = 'active'")
    .run(guildId, userId);

  const state = {
    turn: 1,
    playerHp: char.hp,
    playerMaxHp: char.maxHp,
    playerSp: char.sp,
    playerMaxSp: char.maxSp,
    playerShield: 0,
    enemyHp: anomaly.hp,
    enemyMaxHp: anomaly.hp,
    enemyStunned: false,
    enemyBurn: 0,
    weaknessRevealed: false,
    logs: [`⚔️ Bạn chạm trán **${anomaly.id} · ${anomaly.name}** (${anomaly.grade})!`]
  };

  const info = db.prepare(`
    INSERT INTO veil_battles (guildId, userId, targetType, targetId, stateJson, status, updatedAt)
    VALUES (?, ?, 'anomaly', ?, ?, 'active', ?)
  `).run(guildId, userId, anomaly.id, JSON.stringify(state), Date.now());

  return { ok: true, battleId: info.lastInsertRowid, anomaly, state, character: char };
}

function performBattleAction(guildId, userId, battleId, action) {
  const row = db.prepare('SELECT * FROM veil_battles WHERE id = ? AND guildId = ? AND userId = ?').get(battleId, guildId, userId);
  if (!row || row.status !== 'active') return { error: 'BATTLE_NOT_ACTIVE' };

  const char = getCharacter(guildId, userId);
  const anomaly = data.getAnomaly(row.targetId);
  const path = data.getPath(char.pathId);
  const eff = getEffectiveStats(guildId, userId, char);
  const state = JSON.parse(row.stateJson);

  if (action === 'retreat') {
    db.prepare("UPDATE veil_battles SET status = 'retreated', updatedAt = ? WHERE id = ?").run(Date.now(), battleId);
    db.prepare('UPDATE veil_characters SET hp = ?, sp = ?, updatedAt = ? WHERE guildId = ? AND userId = ?')
      .run(clamp(state.playerHp, 10, char.maxHp), state.playerSp, Date.now(), guildId, userId);
    state.logs.push('🏃 Bạn đã rút lui an toàn khỏi giao tranh.');
    return { ok: true, outcome: 'retreated', anomaly, state };
  }

  let defending = false;
  const K = 40;
  const calcDmg = (atkVal, mult, defVal) => Math.max(5, Math.round((atkVal * mult) / (1 + defVal / K) * (0.92 + Math.random() * 0.16)));

  if (action === 'attack') {
    const mult = state.weaknessRevealed ? 1.25 : 1.0;
    const dmg = calcDmg(eff.atk, mult, anomaly.def);
    state.enemyHp = Math.max(0, state.enemyHp - dmg);
    state.logs.push(`• Lượt ${state.turn}: Bạn tấn công gây **${dmg}** ST${state.weaknessRevealed ? ' (Điểm yếu!)' : ''}.`);
  } else if (action === 'defend') {
    defending = true;
    state.playerSp = clamp(state.playerSp + 10, 0, state.playerMaxSp);
    state.logs.push(`• Lượt ${state.turn}: Bạn vào thế **Phòng Thủ** (+10 SP, giảm 50% sát thương nhận vào).`);
  } else if (action === 'observe') {
    state.weaknessRevealed = true;
    recordAnomalyClue(guildId, userId, anomaly.id, 15, 1);
    state.logs.push(`• Lượt ${state.turn}: Bạn **Quan Sát** quy luật! Điểm yếu lộ rõ (+25% ST & +15% Hồ sơ).`);
  } else if (action === 'skill') {
    const sk = path.skill;
    if (state.playerSp < sk.cost) {
      return { error: 'LOW_SP', needSp: sk.cost, currentSp: state.playerSp };
    }
    state.playerSp -= sk.cost;
    const baseAtk = path.id === 'spirit_seer' ? eff.atk + Math.floor(char.intel * 0.6) : eff.atk;
    const targetDef = sk.effect === 'pierce' ? Math.floor(anomaly.def * 0.65) : anomaly.def;
    const dmg = calcDmg(baseAtk, sk.mult * (state.weaknessRevealed ? 1.2 : 1.0), targetDef);
    state.enemyHp = Math.max(0, state.enemyHp - dmg);
    let extra = '';
    if (sk.effect === 'lifesteal') {
      const heal = Math.max(5, Math.round(dmg * 0.25));
      state.playerHp = clamp(state.playerHp + heal, 1, state.playerMaxHp);
      extra = ` (+${heal} HP)`;
    } else if (sk.effect === 'shield') {
      state.playerShield += Math.round(char.def * 1.5);
      extra = ` (Khiên +${Math.round(char.def * 1.5)})`;
    } else if (sk.effect === 'stun' && Math.random() < 0.55) {
      state.enemyStunned = true;
      extra = ' (Choáng!)';
    } else if (sk.effect === 'burn') {
      state.enemyBurn = 2;
      extra = ' (Thiêu đốt!)';
    } else if (sk.effect === 'curse') {
      db.prepare('UPDATE veil_characters SET cor = MIN(100, cor + 3) WHERE guildId = ? AND userId = ?').run(guildId, userId);
      extra = ' (+3 COR)';
    }
    state.logs.push(`• Lượt ${state.turn}: ${path.emoji} **${sk.name}** gây **${dmg}** ST${extra}!`);
  } else if (action === 'seal') {
    const hpRatio = state.enemyHp / state.enemyMaxHp;
    const sealChance = Math.min(0.9, (1 - hpRatio) * 0.85 + (path.id === 'talisman' ? 0.25 : 0.08) + (state.weaknessRevealed ? 0.15 : 0));
    if (Math.random() < sealChance) {
      state.enemyHp = 0;
      state.logs.push(`• Lượt ${state.turn}: 🧿 **PHONG ẤN THÀNH CÔNG!** Bạn đã khống chế hoàn toàn ${anomaly.name}!`);
      return finalizeBattleWin(guildId, userId, battleId, anomaly, state, char, true);
    }
    state.logs.push(`• Lượt ${state.turn}: 🧿 Phong ấn thất bại! (Tỉ lệ hiện tại: ${Math.round(sealChance * 100)}%)`);
  }

  if (state.enemyBurn > 0 && state.enemyHp > 0) {
    const burnDmg = 14;
    state.enemyHp = Math.max(0, state.enemyHp - burnDmg);
    state.enemyBurn -= 1;
    state.logs.push(`  🔥 Thiêu đốt gây **${burnDmg}** ST.`);
  }

  if (state.enemyHp <= 0) {
    return finalizeBattleWin(guildId, userId, battleId, anomaly, state, char, false);
  }

  // Lượt phản công của Quỷ Dị
  if (state.enemyStunned) {
    state.enemyStunned = false;
    state.logs.push(`  💫 ${anomaly.name} bị choáng, bỏ qua lượt tấn công!`);
  } else {
    let eDmg = calcDmg(anomaly.atk, 1.0, eff.def);
    if (defending) eDmg = Math.max(2, Math.round(eDmg * 0.5));
    if (state.playerShield > 0) {
      const absorbed = Math.min(state.playerShield, eDmg);
      state.playerShield -= absorbed;
      eDmg -= absorbed;
    }
    state.playerHp = Math.max(0, state.playerHp - eDmg);
    state.logs.push(`  👁️ ${anomaly.name} phản công gây **${eDmg}** ST!`);
  }

  if (state.playerHp <= 0) {
    db.prepare("UPDATE veil_battles SET status = 'lost', stateJson = ?, updatedAt = ? WHERE id = ?")
      .run(JSON.stringify(state), Date.now(), battleId);
    // Hồi phục tối thiểu để không mất nhân vật (đúng GDD mục 21)
    db.prepare('UPDATE veil_characters SET hp = ?, san = MAX(10, san - 8), updatedAt = ? WHERE guildId = ? AND userId = ?')
      .run(Math.max(25, Math.round(char.maxHp * 0.3)), Date.now(), guildId, userId);
    state.logs.push('💀 Bạn kiệt sức và bị đẩy khỏi Quỷ Vực! (Nhân vật được hồi phục khẩn cấp tại Phàm Thành.)');
    return { ok: true, outcome: 'lost', anomaly, state };
  }

  state.turn += 1;
  if (state.logs.length > 8) state.logs = state.logs.slice(-8);
  db.prepare('UPDATE veil_battles SET stateJson = ?, updatedAt = ? WHERE id = ?')
    .run(JSON.stringify(state), Date.now(), battleId);

  return { ok: true, outcome: 'ongoing', anomaly, state };
}

function finalizeBattleWin(guildId, userId, battleId, anomaly, state, char, sealed) {
  const now = Date.now();
  db.prepare("UPDATE veil_battles SET status = 'won', stateJson = ?, updatedAt = ? WHERE id = ?")
    .run(JSON.stringify(state), now, battleId);

  const coins = 55 + Math.round(anomaly.hp * 0.18) + (sealed ? 30 : 0);
  const xpGain = 45 + Math.round(anomaly.hp * 0.12);
  const stones = sealed ? 2 : 1;

  db.prepare(`
    UPDATE veil_characters
    SET hp = ?, sp = ?, realmXp = realmXp + ?, spiritStones = spiritStones + ?,
        ancientSeals = ancientSeals + ?, updatedAt = ?
    WHERE guildId = ? AND userId = ?
  `).run(clamp(state.playerHp, 15, char.maxHp), state.playerSp, xpGain, stones, sealed ? 1 : 0, now, guildId, userId);

  if (sealed) {
    db.prepare("UPDATE veil_anomalies SET sealedCount = sealedCount + 1, status = 'sealed', updatedAt = ? WHERE guildId = ? AND userId = ? AND anomalyId = ?")
      .run(now, guildId, userId, anomaly.id);
  }
  recordAnomalyClue(guildId, userId, anomaly.id, 20, 1);
  eco.addCoins(guildId, userId, coins, `THE VEIL chiến thắng ${anomaly.id}`);

  return { ok: true, outcome: 'won', sealed, coins, xpGain, stones, anomaly, state };
}

/* ============ Thanh tẩy, Phe phái, Quỷ Khí, Nhiệm vụ ============ */

function stabilizeCharacter(guildId, userId) {
  const char = getCharacter(guildId, userId);
  if (!char) return { error: 'NO_CHAR' };
  const cost = 60;
  const bal = eco.getWallet(guildId, userId).balance;
  if (bal < cost) return { error: 'NOT_ENOUGH_COINS', cost, bal };

  eco.spendCoins(guildId, userId, cost, 'veil', 'THE VEIL thanh tẩy SAN & COR');
  const nextSan = clamp(char.san + 35, 0, 100);
  const nextCor = clamp(char.cor - 20, 0, 100);
  const nextHp = char.maxHp;
  const nextSp = char.maxSp;
  db.prepare('UPDATE veil_characters SET san = ?, cor = ?, hp = ?, sp = ?, updatedAt = ? WHERE guildId = ? AND userId = ?')
    .run(nextSan, nextCor, nextHp, nextSp, Date.now(), guildId, userId);

  return { ok: true, cost, character: getCharacter(guildId, userId) };
}

function joinFaction(guildId, userId, factionId) {
  const char = getCharacter(guildId, userId);
  if (!char) return { error: 'NO_CHAR' };
  const faction = data.getFaction(factionId);
  if (!faction) return { error: 'INVALID_FACTION' };

  db.prepare('UPDATE veil_characters SET factionId = ?, factionRank = 1, factionRep = factionRep + 10, updatedAt = ? WHERE guildId = ? AND userId = ?')
    .run(faction.id, Date.now(), guildId, userId);
  return { ok: true, faction, character: getCharacter(guildId, userId) };
}

function getArtifacts(guildId, userId) {
  return db.prepare('SELECT * FROM veil_artifacts WHERE guildId = ? AND userId = ? ORDER BY tier DESC, id DESC').all(guildId, userId);
}

function equipArtifact(guildId, userId, rowId) {
  const row = db.prepare('SELECT * FROM veil_artifacts WHERE id = ? AND guildId = ? AND userId = ?').get(rowId, guildId, userId);
  if (!row) return { error: 'NOT_FOUND' };
  const next = row.equipped ? 0 : 1;
  db.prepare('UPDATE veil_artifacts SET equipped = ? WHERE id = ?').run(next, rowId);
  return { ok: true, equipped: Boolean(next), artifact: data.getArtifact(row.artifactId) };
}

function getMemories(guildId, userId) {
  const rows = db.prepare('SELECT * FROM veil_memories WHERE guildId = ? AND userId = ?').all(guildId, userId);
  const owned = new Set(rows.map((r) => r.memoryId));
  return data.MEMORIES.map((m) => ({ ...m, unlocked: owned.has(m.id) }));
}

function getAnomalyRecords(guildId, userId) {
  const rows = db.prepare('SELECT * FROM veil_anomalies WHERE guildId = ? AND userId = ?').all(guildId, userId);
  const map = new Map(rows.map((r) => [r.anomalyId, r]));
  return data.ANOMALIES.map((a) => {
    const rec = map.get(a.id);
    return {
      ...a,
      discoveryPct: rec?.discoveryPct || 0,
      cluesFound: rec?.cluesFound || 0,
      status: rec?.status || 'unknown',
      sealedCount: rec?.sealedCount || 0
    };
  });
}

function completeMainQuestCh1(guildId, userId, endingKey) {
  const char = getCharacter(guildId, userId);
  if (!char) return { error: 'NO_CHAR' };
  const questRow = db.prepare('SELECT * FROM veil_quests WHERE guildId = ? AND userId = ? AND questId = ?')
    .get(guildId, userId, data.MAIN_QUEST_CH1.id);
  if (questRow?.status === 'completed') return { error: 'ALREADY_COMPLETED', endingId: questRow.endingId };

  const ending = data.MAIN_QUEST_CH1.endings[endingKey];
  if (!ending) return { error: 'INVALID_ENDING' };

  const now = Date.now();
  eco.addCoins(guildId, userId, ending.rewardCoins, `THE VEIL Chương 1 (${endingKey})`);
  db.prepare(`
    UPDATE veil_characters
    SET spiritStones = spiritStones + ?, san = MIN(100, MAX(0, san + ?)), cor = MIN(100, MAX(0, cor + ?)),
        factionRep = factionRep + ?, updatedAt = ?
    WHERE guildId = ? AND userId = ?
  `).run(ending.rewardStones || 0, ending.sanDelta || 0, ending.corDelta || 0, ending.repBonus || 0, now, guildId, userId);

  if (ending.knowledgeBonus) addKnowledge(guildId, userId, 'anomaly_lore', ending.knowledgeBonus);
  if (ending.memoryId) {
    db.prepare('INSERT OR IGNORE INTO veil_memories (guildId, userId, memoryId, unlockedAt) VALUES (?, ?, ?, ?)')
      .run(guildId, userId, ending.memoryId, now);
  }

  db.prepare(`
    INSERT INTO veil_quests (guildId, userId, questId, step, endingId, status, updatedAt)
    VALUES (?, ?, ?, 4, ?, 'completed', ?)
    ON CONFLICT(guildId, userId, questId) DO UPDATE SET step = 4, endingId = excluded.endingId, status = 'completed', updatedAt = excluded.updatedAt
  `).run(guildId, userId, data.MAIN_QUEST_CH1.id, endingKey, now);

  return { ok: true, endingKey, ending };
}

function getVeilLeaderboard(guildId, limit = 10) {
  return db.prepare(`
    SELECT userId, name, pathId, realm, realmXp, ancientSeals, san, cor
    FROM veil_characters
    WHERE guildId = ?
    ORDER BY realm DESC, ancientSeals DESC, realmXp DESC
    LIMIT ?
  `).all(guildId, limit);
}

module.exports = {
  getCharacter,
  createCharacter,
  getEffectiveStats,
  trainCultivation,
  breakthroughRealm,
  travelRegion,
  getKnowledgeSummary,
  investigateRegion,
  solveRulePuzzle,
  startBattle,
  performBattleAction,
  stabilizeCharacter,
  joinFaction,
  getArtifacts,
  equipArtifact,
  getMemories,
  getAnomalyRecords,
  completeMainQuestCh1,
  getVeilLeaderboard
};
