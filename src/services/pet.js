'use strict';

const {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder
} = require('discord.js');
const db = require('../database/db');
const eco = require('../database/economy');
const core = require('../config/core');
const data = require('./petData');
const { renderPetCard } = require('./petArt');

const GACHA_COST = 120;
const WALK_COOLDOWN_MS = 10 * 60_000;
const TRAIN_COOLDOWN_MS = 5 * 60_000;
const BATTLE_COOLDOWN_MS = 3 * 60_000;

const clamp = (v, min = 0, max = 100) => Math.max(min, Math.min(max, Math.round(v)));

function computeBaseStats(speciesObj, rarityId, shiny = 0) {
  const rar = data.getRarity(rarityId || speciesObj.rarity);
  const mult = rar.mult * (shiny ? 1.15 : 1.0);
  return {
    atk: Math.round(speciesObj.atk * mult),
    def: Math.round(speciesObj.def * mult),
    spd: Math.round(speciesObj.spd * mult)
  };
}

function getRawPet(guildId, userId) {
  return db.prepare('SELECT * FROM pets WHERE guildId = ? AND userId = ?').get(guildId, userId) || null;
}

/** Đồng bộ suy giảm nhẹ theo thời gian thực (Tamagotchi decay) và bảo đảm tương thích pet cũ. */
function getActivePet(guildId, userId) {
  const pet = getRawPet(guildId, userId);
  if (!pet) return null;

  // Đảm bảo pet cũ có dòng tương ứng trong pet_collection
  if (!pet.collectionId) {
    const sp = data.getSpecies(pet.species);
    const info = db.prepare(`
      INSERT INTO pet_collection (
        guildId, userId, species, name, rarity, shiny, stage, level, xp, atk, def, spd, bond, wins, losses, isActive, createdAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(
      guildId, userId, pet.species, pet.name, pet.rarity || sp.rarity, pet.shiny || 0,
      pet.stage || 1, pet.level || 1, pet.xp || 0, pet.atk || sp.atk, pet.def || sp.def, pet.spd || sp.spd,
      pet.bond || 10, pet.wins || 0, pet.losses || 0, pet.createdAt || Date.now()
    );
    db.prepare('UPDATE pets SET collectionId = ?, rarity = ? WHERE guildId = ? AND userId = ?')
      .run(info.lastInsertRowid, pet.rarity || sp.rarity, guildId, userId);
    pet.collectionId = info.lastInsertRowid;
    pet.rarity = pet.rarity || sp.rarity;
  }

  const now = Date.now();
  const elapsedHours = Math.max(0, (now - (pet.lastTickAt || now)) / 3_600_000);
  if (elapsedHours >= 0.5) {
    const hungerLoss = Math.floor(elapsedHours * 3.5);
    const happyLoss = Math.floor(elapsedHours * 2.5);
    const hygieneLoss = Math.floor(elapsedHours * 2.0);
    const energyGain = Math.floor(elapsedHours * 4.0);
    const nextHunger = clamp(pet.hunger - hungerLoss, 10, 100);
    const nextHappy = clamp(pet.happiness - happyLoss, 10, 100);
    const nextHygiene = clamp((pet.hygiene ?? 100) - hygieneLoss, 10, 100);
    const nextEnergy = clamp((pet.energy ?? 100) + energyGain, 0, 100);
    const healthDelta = (nextHunger < 25 || nextHygiene < 25) ? -Math.floor(elapsedHours * 2) : Math.floor(elapsedHours * 2);
    const nextHealth = clamp((pet.health ?? 100) + healthDelta, 20, 100);

    db.prepare(`
      UPDATE pets
      SET hunger = ?, happiness = ?, energy = ?, hygiene = ?, health = ?, lastTickAt = ?
      WHERE guildId = ? AND userId = ?
    `).run(nextHunger, nextHappy, nextEnergy, nextHygiene, nextHealth, now, guildId, userId);
    return getRawPet(guildId, userId);
  }
  return pet;
}

function syncActiveToCollection(pet) {
  if (!pet?.collectionId) return;
  db.prepare(`
    UPDATE pet_collection
    SET name = ?, stage = ?, level = ?, xp = ?, atk = ?, def = ?, spd = ?, bond = ?, wins = ?, losses = ?, isActive = 1
    WHERE id = ?
  `).run(
    pet.name, pet.stage || 1, pet.level || 1, pet.xp || 0,
    pet.atk || 12, pet.def || 10, pet.spd || 10, pet.bond || 0,
    pet.wins || 0, pet.losses || 0, pet.collectionId
  );
}

function grantPetXp(guildId, userId, xpGain) {
  const pet = getRawPet(guildId, userId);
  if (!pet || xpGain <= 0) return { pet, leveledUp: 0 };
  let xp = (pet.xp || 0) + Math.round(xpGain);
  let level = pet.level || 1;
  let leveledUp = 0;
  let atk = pet.atk || 12;
  let def = pet.def || 10;
  let spd = pet.spd || 10;

  while (xp >= level * 100) {
    xp -= level * 100;
    level += 1;
    leveledUp += 1;
    atk += 2;
    def += 2;
    spd += 1;
  }

  db.prepare('UPDATE pets SET level = ?, xp = ?, atk = ?, def = ?, spd = ?, lastTickAt = ? WHERE guildId = ? AND userId = ?')
    .run(level, xp, atk, def, spd, Date.now(), guildId, userId);
  const updated = getRawPet(guildId, userId);
  syncActiveToCollection(updated);
  return { pet: updated, leveledUp };
}

function adoptStarter(guildId, userId, speciesId, name) {
  const existing = getRawPet(guildId, userId);
  if (existing) return { error: 'ALREADY_HAS_PET', pet: existing };

  const sp = data.getSpecies(speciesId);
  const cleanName = String(name || sp.name).trim().slice(0, 30) || sp.name;
  const shiny = Math.random() < 0.03 ? 1 : 0;
  const stats = computeBaseStats(sp, sp.rarity, shiny);
  const now = Date.now();

  const pet = db.transaction(() => {
    const colInfo = db.prepare(`
      INSERT INTO pet_collection (
        guildId, userId, species, name, rarity, shiny, stage, level, xp, atk, def, spd, bond, wins, losses, isActive, createdAt
      ) VALUES (?, ?, ?, ?, ?, ?, 1, 1, 0, ?, ?, ?, 15, 0, 0, 1, ?)
    `).run(guildId, userId, sp.id, cleanName, sp.rarity, shiny, stats.atk, stats.def, stats.spd, now);

    db.prepare(`
      INSERT INTO pets (
        guildId, userId, species, name, level, xp, hunger, happiness, energy, hygiene, health, bond,
        rarity, shiny, stage, atk, def, spd, wins, losses, kicks, collectionId, lastTickAt, createdAt
      ) VALUES (?, ?, ?, ?, 1, 0, 100, 100, 100, 100, 100, 15, ?, ?, 1, ?, ?, ?, 0, 0, 0, ?, ?, ?)
    `).run(guildId, userId, sp.id, cleanName, sp.rarity, shiny, stats.atk, stats.def, stats.spd, colInfo.lastInsertRowid, now, now);

    return getRawPet(guildId, userId);
  })();

  return { ok: true, pet, species: sp, shiny: Boolean(shiny) };
}

function summonPetGacha(guildId, userId, customName = null) {
  const spent = eco.spendCoins(guildId, userId, GACHA_COST, 'pet_gacha', 'Ấp trứng Gacha Pet');
  if (!spent.ok) return { error: 'NO_COINS', cost: GACHA_COST, balance: spent.balance };

  const { species: sp, shiny } = data.rollGachaSpecies();
  const name = (customName && String(customName).trim().slice(0, 30)) || sp.name;
  const stats = computeBaseStats(sp, sp.rarity, shiny);
  const now = Date.now();
  const hasActive = Boolean(getRawPet(guildId, userId));

  const created = db.transaction(() => {
    const colInfo = db.prepare(`
      INSERT INTO pet_collection (
        guildId, userId, species, name, rarity, shiny, stage, level, xp, atk, def, spd, bond, wins, losses, isActive, createdAt
      ) VALUES (?, ?, ?, ?, ?, ?, 1, 1, 0, ?, ?, ?, 15, 0, 0, ?, ?)
    `).run(guildId, userId, sp.id, name, sp.rarity, shiny, stats.atk, stats.def, stats.spd, hasActive ? 0 : 1, now);

    if (!hasActive) {
      db.prepare(`
        INSERT INTO pets (
          guildId, userId, species, name, level, xp, hunger, happiness, energy, hygiene, health, bond,
          rarity, shiny, stage, atk, def, spd, wins, losses, kicks, collectionId, lastTickAt, createdAt
        ) VALUES (?, ?, ?, ?, 1, 0, 100, 100, 100, 100, 100, 15, ?, ?, 1, ?, ?, ?, 0, 0, 0, ?, ?, ?)
      `).run(guildId, userId, sp.id, name, sp.rarity, shiny, stats.atk, stats.def, stats.spd, colInfo.lastInsertRowid, now, now);
    }

    return db.prepare('SELECT * FROM pet_collection WHERE id = ?').get(colInfo.lastInsertRowid);
  })();

  return { ok: true, entry: created, species: sp, shiny: Boolean(shiny), balance: spent.balance, setActive: !hasActive };
}

function getPetCollection(guildId, userId) {
  const active = getActivePet(guildId, userId);
  if (active) syncActiveToCollection(active);
  return db.prepare(`
    SELECT * FROM pet_collection
    WHERE guildId = ? AND userId = ?
    ORDER BY isActive DESC, level DESC, id ASC
  `).all(guildId, userId);
}

function switchActivePet(guildId, userId, collectionId) {
  const target = db.prepare('SELECT * FROM pet_collection WHERE id = ? AND guildId = ? AND userId = ?')
    .get(collectionId, guildId, userId);
  if (!target) return { error: 'NOT_FOUND' };

  const cur = getActivePet(guildId, userId);
  const now = Date.now();
  db.transaction(() => {
    if (cur) syncActiveToCollection(cur);
    db.prepare('UPDATE pet_collection SET isActive = 0 WHERE guildId = ? AND userId = ?').run(guildId, userId);
    db.prepare('UPDATE pet_collection SET isActive = 1 WHERE id = ?').run(target.id);
    if (cur) {
      db.prepare(`
        UPDATE pets
        SET species = ?, name = ?, rarity = ?, shiny = ?, stage = ?, level = ?, xp = ?,
            atk = ?, def = ?, spd = ?, bond = ?, wins = ?, losses = ?, collectionId = ?, lastTickAt = ?
        WHERE guildId = ? AND userId = ?
      `).run(
        target.species, target.name, target.rarity, target.shiny, target.stage, target.level, target.xp,
        target.atk, target.def, target.spd, target.bond, target.wins, target.losses, target.id, now, guildId, userId
      );
    } else {
      db.prepare(`
        INSERT INTO pets (
          guildId, userId, species, name, level, xp, hunger, happiness, energy, hygiene, health, bond,
          rarity, shiny, stage, atk, def, spd, wins, losses, kicks, collectionId, lastTickAt, createdAt
        ) VALUES (?, ?, ?, ?, ?, ?, 100, 100, 100, 100, 100, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
      `).run(
        guildId, userId, target.species, target.name, target.level, target.xp, target.bond,
        target.rarity, target.shiny, target.stage, target.atk, target.def, target.spd, target.wins, target.losses,
        target.id, now, target.createdAt || now
      );
    }
  })();

  return { ok: true, pet: getRawPet(guildId, userId) };
}

function renamePet(guildId, userId, newName) {
  const pet = getActivePet(guildId, userId);
  if (!pet) return { error: 'NO_PET' };
  const clean = String(newName || '').trim().slice(0, 30);
  if (!clean) return { error: 'INVALID_NAME' };
  db.prepare('UPDATE pets SET name = ?, lastTickAt = ? WHERE guildId = ? AND userId = ?').run(clean, Date.now(), guildId, userId);
  const updated = getRawPet(guildId, userId);
  syncActiveToCollection(updated);
  return { ok: true, pet: updated };
}

/* ============ Pet Shop & Inventory ============ */

function getPetBag(guildId, userId) {
  return db.prepare('SELECT itemId, qty FROM pet_items WHERE guildId = ? AND userId = ? AND qty > 0').all(guildId, userId)
    .map((r) => ({ ...r, item: data.getShopItem(r.itemId) }))
    .filter((r) => r.item);
}

function addPetItem(guildId, userId, itemId, qty = 1) {
  db.prepare(`
    INSERT INTO pet_items (guildId, userId, itemId, qty, updatedAt)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(guildId, userId, itemId) DO UPDATE SET qty = qty + excluded.qty, updatedAt = excluded.updatedAt
  `).run(guildId, userId, itemId, qty, Date.now());
}

function consumePetItem(guildId, userId, itemId, qty = 1) {
  const row = db.prepare('SELECT qty FROM pet_items WHERE guildId = ? AND userId = ? AND itemId = ?').get(guildId, userId, itemId);
  if (!row || row.qty < qty) return false;
  db.prepare('UPDATE pet_items SET qty = qty - ?, updatedAt = ? WHERE guildId = ? AND userId = ? AND itemId = ?')
    .run(qty, Date.now(), guildId, userId, itemId);
  return true;
}

function buyPetItem(guildId, userId, itemId, qty = 1) {
  const item = data.getShopItem(itemId);
  if (!item) return { error: 'NOT_FOUND' };
  const count = Math.max(1, Math.min(20, Math.round(Number(qty) || 1)));
  const total = item.price * count;
  const spent = eco.spendCoins(guildId, userId, total, 'pet_shop', `Mua ${item.name} x${count}`);
  if (!spent.ok) return { error: 'NO_COINS', total, balance: spent.balance };
  addPetItem(guildId, userId, item.id, count);
  return { ok: true, item, count, total, balance: spent.balance };
}

/* ============ Care, Play, Kick, Walk, Train, Evolve ============ */

function feedPet(guildId, userId, itemId = null) {
  const pet = getActivePet(guildId, userId);
  if (!pet) return { error: 'NO_PET' };

  let usedItem = null;
  if (itemId) {
    usedItem = data.getShopItem(itemId);
    if (!usedItem || usedItem.special) return { error: 'INVALID_ITEM' };
    if (!consumePetItem(guildId, userId, usedItem.id, 1)) return { error: 'NO_ITEM', item: usedItem };
  }

  const dHunger = usedItem?.hunger ?? 25;
  const dHappy = usedItem?.happiness ?? 6;
  const dEnergy = usedItem?.energy ?? 5;
  const dHygiene = usedItem?.hygiene ?? 0;
  const dHealth = usedItem?.health ?? 4;
  const dBond = usedItem?.bond ?? 2;
  const dXp = usedItem?.xp ?? 10;

  db.prepare(`
    UPDATE pets
    SET hunger = MIN(100, hunger + ?),
        happiness = MIN(100, happiness + ?),
        energy = MIN(100, energy + ?),
        hygiene = MIN(100, hygiene + ?),
        health = MIN(100, health + ?),
        bond = bond + ?,
        lastTickAt = ?
    WHERE guildId = ? AND userId = ?
  `).run(dHunger, dHappy, dEnergy, dHygiene, dHealth, dBond, Date.now(), guildId, userId);

  const { pet: updated, leveledUp } = grantPetXp(guildId, userId, dXp);
  const msg = usedItem
    ? `${usedItem.emoji} Cho **${updated.name}** dùng **${usedItem.name}**! (+${dXp} XP · +${dBond} Bond${leveledUp ? ` · 🎉 LÊN CẤP ${updated.level}!` : ''})`
    : `🍖 Đã cho **${updated.name}** ăn bữa ngon lành! (+${dHunger} No · +${dXp} XP${leveledUp ? ` · 🎉 LÊN CẤP ${updated.level}!` : ''})`;
  return { ok: true, pet: updated, leveledUp, message: msg };
}

function playWithPet(guildId, userId) {
  const pet = getActivePet(guildId, userId);
  if (!pet) return { error: 'NO_PET' };
  if ((pet.energy ?? 100) < 15) return { error: 'TIRED', pet };
  if (pet.hunger < 15) return { error: 'HUNGRY', pet };

  const xpGain = 24 + Math.floor(Math.random() * 14);
  const bondGain = 3;
  db.prepare(`
    UPDATE pets
    SET happiness = MIN(100, happiness + 18),
        hunger = MAX(0, hunger - 10),
        energy = MAX(0, energy - 15),
        hygiene = MAX(0, hygiene - 8),
        bond = bond + ?,
        lastTickAt = ?
    WHERE guildId = ? AND userId = ?
  `).run(bondGain, Date.now(), guildId, userId);

  const { pet: updated, leveledUp } = grantPetXp(guildId, userId, xpGain);
  return {
    ok: true,
    pet: updated,
    leveledUp,
    message: `🎾 Bạn chơi ném bóng cực vui cùng **${updated.name}**! (+${xpGain} XP · +18 Hạnh phúc · +${bondGain} Bond${leveledUp ? ` · 🎉 LÊN CẤP ${updated.level}!` : ''})`
  };
}

function cleanPet(guildId, userId) {
  const pet = getActivePet(guildId, userId);
  if (!pet) return { error: 'NO_PET' };
  db.prepare(`
    UPDATE pets
    SET hygiene = 100, happiness = MIN(100, happiness + 10), health = MIN(100, health + 10), bond = bond + 2, lastTickAt = ?
    WHERE guildId = ? AND userId = ?
  `).run(Date.now(), guildId, userId);
  const { pet: updated } = grantPetXp(guildId, userId, 8);
  return { ok: true, pet: updated, message: `🛁 Đã tắm rửa thơm tho cho **${updated.name}**! (Vệ sinh 100/100 · +10 Sức khoẻ)` };
}

function sleepPet(guildId, userId) {
  const pet = getActivePet(guildId, userId);
  if (!pet) return { error: 'NO_PET' };
  db.prepare(`
    UPDATE pets
    SET energy = 100, health = MIN(100, health + 25), happiness = MIN(100, happiness + 5), lastTickAt = ?
    WHERE guildId = ? AND userId = ?
  `).run(Date.now(), guildId, userId);
  const updated = getRawPet(guildId, userId);
  syncActiveToCollection(updated);
  return { ok: true, pet: updated, message: `😴 **${updated.name}** đánh một giấc ngon lành! (Năng lượng 100/100 · +25 Sức khoẻ)` };
}

function petAffection(guildId, userId) {
  const pet = getActivePet(guildId, userId);
  if (!pet) return { error: 'NO_PET' };
  db.prepare(`
    UPDATE pets
    SET happiness = MIN(100, happiness + 12), bond = bond + 4, lastTickAt = ?
    WHERE guildId = ? AND userId = ?
  `).run(Date.now(), guildId, userId);
  const { pet: updated, leveledUp } = grantPetXp(guildId, userId, 6);
  return {
    ok: true,
    pet: updated,
    message: `🐾 Bạn vuốt ve **${updated.name}** dịu dàng! Nó kêu gừ gừ cực thích thú (+12 Hạnh phúc · +4 Bond${leveledUp ? ` · 🎉 LÊN CẤP ${updated.level}!` : ''})`
  };
}

function kickPetChaos(guildId, userId) {
  const pet = getActivePet(guildId, userId);
  if (!pet) return { error: 'NO_PET' };
  const outcome = data.KICK_OUTCOMES[Math.floor(Math.random() * data.KICK_OUTCOMES.length)];
  const now = Date.now();
  let coinText = '';
  if (outcome.coinDelta > 0) {
    eco.addCoins(guildId, userId, outcome.coinDelta, 'pet_kick', 'Pet nhặt được coin');
  } else if (outcome.coinDelta < 0) {
    eco.spendCoins(guildId, userId, Math.abs(outcome.coinDelta), 'pet_kick', 'Bị pet cào lại');
  }

  db.prepare(`
    UPDATE pets
    SET happiness = MAX(0, MIN(100, happiness + ?)),
        bond = MAX(0, bond + ?),
        kicks = kicks + 1,
        lastTickAt = ?
    WHERE guildId = ? AND userId = ?
  `).run(outcome.happiness || 0, outcome.bond || 0, now, guildId, userId);

  const { pet: updated } = grantPetXp(guildId, userId, outcome.xp || 0);
  const text = outcome.text
    .replace('{loss}', String(Math.abs(outcome.coinDelta || 0)))
    .replace('{gain}', String(outcome.coinDelta || 0))
    .replace('{xp}', String(outcome.xp || 0));
  return {
    ok: true,
    pet: updated,
    message: `🥾 Bạn thử chọc ghẹo **${updated.name}** — nó ${text}${coinText} _(Tổng lượt chọc: ${updated.kicks})_`
  };
}

function walkPet(guildId, userId) {
  const pet = getActivePet(guildId, userId);
  if (!pet) return { error: 'NO_PET' };
  const now = Date.now();
  const waitMs = (pet.lastWalkAt || 0) + WALK_COOLDOWN_MS - now;
  if (waitMs > 0) return { error: 'COOLDOWN', waitMin: Math.ceil(waitMs / 60_000), pet };
  if ((pet.energy ?? 100) < 20) return { error: 'TIRED', pet };

  const coins = 20 + Math.floor(Math.random() * 26);
  const xpGain = 35 + Math.floor(Math.random() * 20);
  eco.addCoins(guildId, userId, coins, 'pet_walk', `Dắt ${pet.name} đi dạo`);

  let lootNote = '';
  if (Math.random() < 0.35) {
    const giftPool = ['salmon', 'soap_spa', 'magic_cookie'];
    const foundId = giftPool[Math.floor(Math.random() * giftPool.length)];
    const item = data.getShopItem(foundId);
    if (item) {
      addPetItem(guildId, userId, item.id, 1);
      lootNote = ` và nhặt được **1× ${item.emoji} ${item.name}**!`;
    }
  }

  db.prepare(`
    UPDATE pets
    SET energy = MAX(0, energy - 20), hunger = MAX(0, hunger - 12), hygiene = MAX(0, hygiene - 12),
        happiness = MIN(100, happiness + 15), bond = bond + 5, lastWalkAt = ?, lastTickAt = ?
    WHERE guildId = ? AND userId = ?
  `).run(now, now, guildId, userId);

  const { pet: updated, leveledUp } = grantPetXp(guildId, userId, xpGain);
  return {
    ok: true,
    pet: updated,
    coins,
    xpGain,
    message: `🚶 Bạn dắt **${updated.name}** đi dạo công viên! Nhặt được **+${coins}** ${core.currency.emoji}, **+${xpGain} XP**${lootNote}${leveledUp ? ` 🎉 **LÊN CẤP ${updated.level}!**` : ''}`
  };
}

function trainPet(guildId, userId) {
  const pet = getActivePet(guildId, userId);
  if (!pet) return { error: 'NO_PET' };
  const now = Date.now();
  const waitMs = (pet.lastTrainAt || 0) + TRAIN_COOLDOWN_MS - now;
  if (waitMs > 0) return { error: 'COOLDOWN', waitMin: Math.ceil(waitMs / 60_000), pet };
  if ((pet.energy ?? 100) < 25) return { error: 'TIRED', pet };

  const statPick = ['atk', 'def', 'spd'][Math.floor(Math.random() * 3)];
  const statLabel = statPick === 'atk' ? 'ATK ⚔️' : statPick === 'def' ? 'DEF 🛡️' : 'SPD ⚡';
  const boost = 2 + Math.floor(Math.random() * 2);
  const xpGain = 40;

  db.prepare(`
    UPDATE pets
    SET ${statPick} = ${statPick} + ?, energy = MAX(0, energy - 25), hunger = MAX(0, hunger - 15),
        hygiene = MAX(0, hygiene - 15), bond = bond + 3, lastTrainAt = ?, lastTickAt = ?
    WHERE guildId = ? AND userId = ?
  `).run(boost, now, now, guildId, userId);

  const { pet: updated, leveledUp } = grantPetXp(guildId, userId, xpGain);
  return {
    ok: true,
    pet: updated,
    message: `🏋️ **${updated.name}** hoàn thành bài tập khắc nghiệt! **+${boost} ${statLabel}** · **+${xpGain} XP**${leveledUp ? ` · 🎉 LÊN CẤP ${updated.level}!` : ''}`
  };
}

function evolvePet(guildId, userId) {
  const pet = getActivePet(guildId, userId);
  if (!pet) return { error: 'NO_PET' };
  const curStage = pet.stage || 1;
  if (curStage >= 3) return { error: 'MAX_STAGE', pet };

  const needLevel = curStage === 1 ? 10 : 25;
  const hasStone = consumePetItem(guildId, userId, 'evo_stone', 1);
  if ((pet.level || 1) < needLevel && !hasStone) {
    return { error: 'NEED_LEVEL_OR_STONE', needLevel, pet };
  }

  const nextStage = curStage + 1;
  const bonus = hasStone ? 10 : 6;
  db.prepare(`
    UPDATE pets
    SET stage = ?, atk = atk + ?, def = def + ?, spd = spd + ?, health = 100, happiness = 100, bond = bond + 15, lastTickAt = ?
    WHERE guildId = ? AND userId = ?
  `).run(nextStage, bonus, bonus, Math.round(bonus * 0.8), Date.now(), guildId, userId);

  const updated = getRawPet(guildId, userId);
  syncActiveToCollection(updated);
  const sp = data.getSpecies(updated.species);
  return {
    ok: true,
    pet: updated,
    usedStone: hasStone,
    newStageName: sp.stages[nextStage - 1] || sp.name,
    message: `✨ **TIẾN HOÁ THÀNH CÔNG!** **${updated.name}** tiến hoá lên **Bậc ${nextStage} — ${sp.stages[nextStage - 1]}**! (+${bonus} ATK/DEF${hasStone ? ' nhờ 💎 Đá Tiến Hoá' : ''})`
  };
}

function awakenPet(guildId, userId) {
  const pet = getActivePet(guildId, userId);
  if (!pet) return { error: 'NO_PET' };
  if ((pet.stage || 1) < 3) return { error: 'NEED_STAGE_3', pet };

  const col = db.prepare('SELECT awakened, transcended FROM pet_collection WHERE id = ?').get(pet.collectionId) || { awakened: 0, transcended: 0 };
  if (!col.awakened) {
    const hasCrystal = consumePetItem(guildId, userId, 'awaken_crystal', 1);
    if (!hasCrystal && (pet.level || 1) < 35) {
      return { error: 'NEED_AWAKEN_CRYSTAL', needLevel: 35, pet };
    }
    const boost = 18;
    db.prepare('UPDATE pets SET atk = atk + ?, def = def + ?, spd = spd + ?, bond = bond + 25, health = 100, happiness = 100 WHERE guildId = ? AND userId = ?')
      .run(boost, boost, Math.round(boost * 0.8), guildId, userId);
    db.prepare('UPDATE pet_collection SET awakened = 1 WHERE id = ?').run(pet.collectionId);
    const updated = getRawPet(guildId, userId);
    syncActiveToCollection(updated);
    return {
      ok: true,
      mode: 'awaken',
      pet: updated,
      message: `🔮 **THỨC TỈNH THÀNH CÔNG!** **${updated.name}** đã khai mở hình thái **Thức Tỉnh (Awakened)**! (+${boost} ATK/DEF, +${Math.round(boost * 0.8)} SPD)`
    };
  }

  if (!col.transcended) {
    const hasSeal = consumePetItem(guildId, userId, 'transcend_seal', 1);
    if (!hasSeal) return { error: 'NEED_TRANSCEND_SEAL', pet };
    const boost = 32;
    db.prepare('UPDATE pets SET atk = atk + ?, def = def + ?, spd = spd + ?, bond = bond + 40, health = 100, happiness = 100 WHERE guildId = ? AND userId = ?')
      .run(boost, boost, Math.round(boost * 0.85), guildId, userId);
    db.prepare('UPDATE pet_collection SET transcended = 1 WHERE id = ?').run(pet.collectionId);
    const updated = getRawPet(guildId, userId);
    syncActiveToCollection(updated);
    return {
      ok: true,
      mode: 'transcend',
      pet: updated,
      message: `🌌 **SIÊU VIỆT HÓA THÀNH CÔNG!** **${updated.name}** đã bước vào cảnh giới **Transcendent**! (+${boost} ATK/DEF, +${Math.round(boost * 0.85)} SPD)`
    };
  }

  return { error: 'MAX_TRANSCENDED', pet };
}

function setPetTeamSlot(guildId, userId, collectionId, slot) {
  if (slot < 1 || slot > 3) return { error: 'INVALID_SLOT' };
  const row = db.prepare('SELECT * FROM pet_collection WHERE id = ? AND guildId = ? AND userId = ?').get(collectionId, guildId, userId);
  if (!row) return { error: 'NOT_FOUND' };
  db.prepare('UPDATE pet_collection SET teamSlot = 0 WHERE guildId = ? AND userId = ? AND teamSlot = ?').run(guildId, userId, slot);
  db.prepare('UPDATE pet_collection SET teamSlot = ? WHERE id = ?').run(slot, collectionId);
  return { ok: true, pet: row, slot };
}

function getPetTeam(guildId, userId) {
  return db.prepare('SELECT * FROM pet_collection WHERE guildId = ? AND userId = ? AND teamSlot BETWEEN 1 AND 3 ORDER BY teamSlot ASC').all(guildId, userId);
}

/* ============ Pet Battle (PvE & PvP) ============ */

function runCombatSimulation(fighterA, fighterB) {
  let hpA = 80 + fighterA.level * 12 + fighterA.def * 2;
  let hpB = 80 + fighterB.level * 12 + fighterB.def * 2;
  const maxHpA = hpA;
  const maxHpB = hpB;
  const elA = data.getElement(fighterA.element);
  const elB = data.getElement(fighterB.element);
  const beats = (el, targetId) => (Array.isArray(el.beats) ? el.beats.includes(targetId) : el.beats === targetId);
  const multA = beats(elA, elB.id) ? 1.25 : 1.0;
  const multB = beats(elB, elA.id) ? 1.25 : 1.0;

  const log = [];
  let turn = 1;
  let aFirst = fighterA.spd >= fighterB.spd;

  while (hpA > 0 && hpB > 0 && turn <= 10) {
    const order = aFirst ? ['A', 'B'] : ['B', 'A'];
    for (const side of order) {
      if (hpA <= 0 || hpB <= 0) break;
      const att = side === 'A' ? fighterA : fighterB;
      const def = side === 'A' ? fighterB : fighterA;
      const mult = side === 'A' ? multA : multB;
      const crit = Math.random() < 0.16;
      const base = Math.max(6, Math.round((att.atk * 1.35 - def.def * 0.45) * mult * (0.9 + Math.random() * 0.25)));
      const dmg = crit ? Math.round(base * 1.5) : base;
      if (side === 'A') hpB = Math.max(0, hpB - dmg);
      else hpA = Math.max(0, hpA - dmg);
      if (log.length < 6) {
        log.push(`• Lượt ${turn}: ${att.emoji} **${att.name}** gây **${dmg}** ST${crit ? ' 💥CHÍ MẠNG' : ''}${mult > 1 ? ' ✨Khắc hệ' : ''} → ${def.name} còn ${side === 'A' ? hpB : hpA} HP`);
      }
    }
    aFirst = !aFirst;
    turn++;
  }
  const winner = hpA >= hpB ? 'A' : 'B';
  return { winner, hpA, hpB, maxHpA, maxHpB, log };
}

function battlePve(guildId, userId) {
  const pet = getActivePet(guildId, userId);
  if (!pet) return { error: 'NO_PET' };
  const now = Date.now();
  const waitMs = (pet.lastBattleAt || 0) + BATTLE_COOLDOWN_MS - now;
  if (waitMs > 0) return { error: 'COOLDOWN', waitSec: Math.ceil(waitMs / 1000), pet };
  if ((pet.energy ?? 100) < 20) return { error: 'TIRED', pet };
  if ((pet.health ?? 100) < 25) return { error: 'LOW_HP', pet };

  const sp = data.getSpecies(pet.species);
  const candidates = data.WILD_MONSTERS.filter((m) => (pet.level || 1) >= m.minLv);
  const foe = candidates[Math.floor(Math.random() * candidates.length)] || data.WILD_MONSTERS[0];
  const lv = pet.level || 1;

  const fighterA = { name: pet.name, emoji: sp.emoji, element: sp.element, level: lv, atk: pet.atk || sp.atk, def: pet.def || sp.def, spd: pet.spd || sp.spd };
  const fighterB = {
    name: foe.name, emoji: foe.emoji, element: foe.element, level: lv,
    atk: Math.round((10 + lv * 2) * foe.power),
    def: Math.round((8 + lv * 1.8) * foe.power),
    spd: Math.round((10 + lv * 1.4) * foe.power)
  };

  const sim = runCombatSimulation(fighterA, fighterB);
  const won = sim.winner === 'A';
  const [cMin, cMax] = foe.coinReward;
  const coins = won ? cMin + Math.floor(Math.random() * (cMax - cMin + 1)) : 6;
  const xpGain = won ? foe.xpReward : Math.round(foe.xpReward * 0.35);
  eco.addCoins(guildId, userId, coins, 'pet_battle', `${won ? 'Thắng' : 'Thua'} ${foe.name}`);

  db.prepare(`
    UPDATE pets
    SET energy = MAX(0, energy - 20), health = MAX(10, health - ?),
        wins = wins + ?, losses = losses + ?, bond = bond + ?, lastBattleAt = ?, lastTickAt = ?
    WHERE guildId = ? AND userId = ?
  `).run(won ? 8 : 22, won ? 1 : 0, won ? 0 : 1, won ? 4 : 1, now, now, guildId, userId);

  const { pet: updated, leveledUp } = grantPetXp(guildId, userId, xpGain);
  return {
    ok: true,
    won,
    foe,
    coins,
    xpGain,
    leveledUp,
    pet: updated,
    sim
  };
}

function battlePvp(guildId, userAId, userBId) {
  const petA = getActivePet(guildId, userAId);
  const petB = getActivePet(guildId, userBId);
  if (!petA || !petB) return { error: 'MISSING_PET' };
  const spA = data.getSpecies(petA.species);
  const spB = data.getSpecies(petB.species);

  const fA = { name: petA.name, emoji: spA.emoji, element: spA.element, level: petA.level || 1, atk: petA.atk || spA.atk, def: petA.def || spA.def, spd: petA.spd || spA.spd };
  const fB = { name: petB.name, emoji: spB.emoji, element: spB.element, level: petB.level || 1, atk: petB.atk || spB.atk, def: petB.def || spB.def, spd: petB.spd || spB.spd };
  const sim = runCombatSimulation(fA, fB);
  const winnerUserId = sim.winner === 'A' ? userAId : userBId;
  const loserUserId = sim.winner === 'A' ? userBId : userAId;

  const reward = 40;
  eco.addCoins(guildId, winnerUserId, reward, 'pet_pvp', 'Thắng đấu trường Pet PvP');
  db.prepare('UPDATE pets SET wins = wins + 1, bond = bond + 5, energy = MAX(0, energy - 15) WHERE guildId = ? AND userId = ?').run(guildId, winnerUserId);
  db.prepare('UPDATE pets SET losses = losses + 1, bond = bond + 2, energy = MAX(0, energy - 15) WHERE guildId = ? AND userId = ?').run(guildId, loserUserId);

  const winPetRes = grantPetXp(guildId, winnerUserId, 50);
  const losePetRes = grantPetXp(guildId, loserUserId, 18);

  return {
    ok: true,
    winnerUserId,
    loserUserId,
    winnerPet: winPetRes.pet,
    loserPet: losePetRes.pet,
    reward,
    sim
  };
}

function getPetDex(guildId, userId) {
  const ownedRows = db.prepare('SELECT species, MAX(shiny) AS hasShiny, MAX(level) AS maxLv, COUNT(*) AS cnt FROM pet_collection WHERE guildId = ? AND userId = ? GROUP BY species')
    .all(guildId, userId);
  const map = new Map(ownedRows.map((r) => [r.species, r]));
  const total = data.PET_SPECIES.length;
  const unlocked = map.size;
  return { total, unlocked, entries: data.PET_SPECIES.map((sp) => ({ species: sp, owned: map.get(sp.id) || null })) };
}

function getPetLeaderboard(guildId, limit = 10) {
  return db.prepare(`
    SELECT userId, name, species, rarity, shiny, stage, level, wins, losses, bond
    FROM pets
    WHERE guildId = ?
    ORDER BY level DESC, wins DESC, bond DESC
    LIMIT ?
  `).all(guildId, limit);
}

function buildPetDashboardPayload(guildId, userId, user, bannerText = null) {
  const pet = getActivePet(guildId, userId);
  if (!pet) return null;
  const sp = data.getSpecies(pet.species);
  const rar = data.getRarity(pet.rarity || sp.rarity);
  const el = data.getElement(sp.element);
  const stageName = sp.stages[Math.max(0, Math.min(2, (pet.stage || 1) - 1))] || sp.name;

  const png = renderPetCard({ pet, ownerName: user?.globalName || user?.username || 'Trainer' });
  const files = png ? [new AttachmentBuilder(png, { name: 'pet-card.png' })] : [];

  const embed = new EmbedBuilder()
    .setColor(pet.shiny ? 0xfacc15 : rar.color)
    .setTitle(`${sp.emoji} ${pet.name}${pet.shiny ? ' ✨ SHINY' : ''} • LV.${pet.level}`)
    .setDescription([
      bannerText,
      `**${stageName}** (${rar.emoji} ${rar.label} · Hệ ${el.emoji} ${el.name})`,
      `⚔️ ATK \`${pet.atk}\` · 🛡️ DEF \`${pet.def}\` · ⚡ SPD \`${pet.spd}\` · 💞 Bond \`${pet.bond}\` · 🏆 \`${pet.wins}W/${pet.losses}L\``
    ].filter(Boolean).join('\n'))
    .setFooter({ text: 'Bấm các nút bên dưới để chăm sóc, đi dạo, đánh quái hoặc tiến hoá Pet!' });

  if (png) embed.setImage('attachment://pet-card.png');

  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`pet:act:feed:${userId}`).setLabel('Cho ăn').setEmoji('🍖').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`pet:act:play:${userId}`).setLabel('Chơi').setEmoji('🎾').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`pet:act:clean:${userId}`).setLabel('Tắm').setEmoji('🛁').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`pet:act:sleep:${userId}`).setLabel('Ngủ').setEmoji('😴').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`pet:act:pet:${userId}`).setLabel('Vuốt ve').setEmoji('🐾').setStyle(ButtonStyle.Secondary)
  );
  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`pet:act:walk:${userId}`).setLabel('Đi dạo').setEmoji('🚶').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`pet:act:train:${userId}`).setLabel('Luyện tập').setEmoji('🏋️').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`pet:act:battle:${userId}`).setLabel('Đánh quái').setEmoji('⚔️').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`pet:act:kick:${userId}`).setLabel('Chọc vui').setEmoji('🥾').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`pet:act:evolve:${userId}`).setLabel('Tiến hoá').setEmoji('✨').setStyle(ButtonStyle.Primary)
  );

  return { embeds: [embed], files, components: [row1, row2] };
}

module.exports = {
  GACHA_COST,
  getActivePet,
  adoptStarter,
  summonPetGacha,
  getPetCollection,
  switchActivePet,
  renamePet,
  getPetBag,
  addPetItem,
  buyPetItem,
  feedPet,
  playWithPet,
  cleanPet,
  sleepPet,
  petAffection,
  kickPetChaos,
  walkPet,
  trainPet,
  evolvePet,
  awakenPet,
  setPetTeamSlot,
  getPetTeam,
  battlePve,
  battlePvp,
  getPetDex,
  getPetLeaderboard,
  buildPetDashboardPayload
};
