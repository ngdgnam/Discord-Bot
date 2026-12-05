'use strict';

const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const db = require('../database/db');
const eco = require('../database/economy');
const gzw = require('../config/core');
const {
  RARITIES,
  BIOMES,
  RELICS,
  RIDDLES,
  WORLD_BOSSES,
  CODEX_MILESTONES,
  xpNeededForLevel,
  COOLDOWN_SECONDS,
  MAP_COST
} = require('../config/explore');

const randInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const fmt = (n) => Number(n || 0).toLocaleString('vi-VN');

const biomeById = (id) => BIOMES.find((b) => b.id === id) || BIOMES[0];
const relicById = (id) => RELICS.find((r) => r.id === id) || null;

function ensureProfile(guildId, userId) {
  db.prepare(`
    INSERT OR IGNORE INTO explore_profiles (guildId, userId, createdAt)
    VALUES (?, ?, ?)
  `).run(guildId, userId, Date.now());
  return db.prepare('SELECT * FROM explore_profiles WHERE guildId = ? AND userId = ?').get(guildId, userId);
}

function getCodexIds(guildId, userId) {
  return new Set(
    db.prepare('SELECT relicId FROM explore_codex WHERE guildId = ? AND userId = ?')
      .all(guildId, userId)
      .map((r) => r.relicId)
  );
}

function getBag(guildId, userId) {
  return db.prepare(`
    SELECT relicId, qty, firstFoundAt
    FROM explore_bag
    WHERE guildId = ? AND userId = ? AND qty > 0
    ORDER BY firstFoundAt DESC
  `).all(guildId, userId).map((row) => ({ ...row, relic: relicById(row.relicId) })).filter((x) => x.relic);
}

function pickRelicForBiome(biomeId, { luckBoost = false, minRarity = null } = {}) {
  const pool = RELICS.filter((r) => r.biomeId === biomeId);
  const order = ['common', 'rare', 'epic', 'mythic'];
  const minIdx = minRarity ? Math.max(0, order.indexOf(minRarity)) : 0;
  const eligible = pool.filter((r) => order.indexOf(r.rarity) >= minIdx);
  const candidates = eligible.length ? eligible : pool;

  const weights = candidates.map((r) => {
    let w = RARITIES[r.rarity].weight;
    if (luckBoost && r.rarity !== 'common') w *= 2.2;
    return w;
  });
  const total = weights.reduce((a, b) => a + b, 0);
  let roll = Math.random() * total;
  for (let i = 0; i < candidates.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return candidates[i];
  }
  return candidates[0];
}

function grantLoot(guildId, userId, { coins = 0, xp = 0, relic = null, fragments = 0, luckDelta = 0, consumeLuck = false, reason = 'Thám hiểm' }) {
  return db.transaction(() => {
    const p = ensureProfile(guildId, userId);
    let level = p.level;
    let curXp = p.xp + Math.max(0, Math.round(xp));
    let leveledUp = false;
    while (curXp >= xpNeededForLevel(level)) {
      curXp -= xpNeededForLevel(level);
      level++;
      leveledUp = true;
    }

    const nextFragments = Math.max(0, p.mapFragments + fragments);
    const nextLuck = Math.max(0, p.luckCharges - (consumeLuck ? 1 : 0) + luckDelta);

    db.prepare(`
      UPDATE explore_profiles
      SET level = ?, xp = ?, mapFragments = ?, luckCharges = ?
      WHERE guildId = ? AND userId = ?
    `).run(level, curXp, nextFragments, nextLuck, guildId, userId);

    let newDiscovery = false;
    let milestoneReached = null;
    let totalCoins = Math.max(0, Math.round(coins));

    if (relic) {
      const now = Date.now();
      db.prepare(`
        INSERT INTO explore_bag (guildId, userId, relicId, qty, firstFoundAt)
        VALUES (?, ?, ?, 1, ?)
        ON CONFLICT (guildId, userId, relicId) DO UPDATE SET qty = qty + 1
      `).run(guildId, userId, relic.id, now);

      const ins = db.prepare(`
        INSERT OR IGNORE INTO explore_codex (guildId, userId, relicId, biomeId, discoveredAt)
        VALUES (?, ?, ?, ?, ?)
      `).run(guildId, userId, relic.id, relic.biomeId, now);
      newDiscovery = ins.changes > 0;

      if (newDiscovery) {
        const count = db.prepare('SELECT COUNT(*) AS n FROM explore_codex WHERE guildId = ? AND userId = ?').get(guildId, userId).n;
        const hit = CODEX_MILESTONES.find((m) => m.count === count);
        if (hit) {
          milestoneReached = hit;
          totalCoins += hit.reward;
        }
      }
    }

    if (totalCoins > 0) {
      eco.addCoins(guildId, userId, totalCoins, 'explore', reason);
    }

    const updated = db.prepare('SELECT * FROM explore_profiles WHERE guildId = ? AND userId = ?').get(guildId, userId);
    return { profile: updated, leveledUp, newDiscovery, milestoneReached, totalCoins };
  })();
}

function getActiveBoss(guildId) {
  return db.prepare("SELECT * FROM explore_bosses WHERE guildId = ? AND status = 'ACTIVE' ORDER BY id DESC LIMIT 1").get(guildId) || null;
}

function maybeSpawnBoss(guildId, biomeId, userId) {
  if (getActiveBoss(guildId)) return null;
  const tpl = WORLD_BOSSES.find((b) => b.biomeId === biomeId) || WORLD_BOSSES[0];
  const now = Date.now();
  const id = db.prepare(`
    INSERT INTO explore_bosses (guildId, bossId, name, emoji, biomeId, maxHp, currentHp, rewardPool, status, spawnedBy, createdAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)
  `).run(guildId, tpl.id, tpl.name, tpl.emoji, tpl.biomeId, tpl.maxHp, tpl.maxHp, tpl.rewardPool, userId, now).lastInsertRowid;
  return db.prepare('SELECT * FROM explore_bosses WHERE id = ?').get(id);
}

function startExpedition(guildId, userId, requestedBiomeId = null) {
  const profile = ensureProfile(guildId, userId);
  const now = Date.now();
  const elapsedSec = Math.floor((now - (profile.lastExploreAt || 0)) / 1000);
  if (profile.lastExploreAt && elapsedSec < COOLDOWN_SECONDS) {
    return { error: 'COOLDOWN', waitSec: COOLDOWN_SECONDS - elapsedSec };
  }

  const unlocked = BIOMES.filter((b) => b.minLevel <= profile.level);
  let biome = requestedBiomeId ? biomeById(requestedBiomeId) : unlocked[unlocked.length - 1];
  if (biome.minLevel > profile.level) {
    return { error: 'LOCKED', biome, level: profile.level };
  }

  // Đóng các encounter cũ chưa giải quyết của user
  db.prepare("UPDATE explore_encounters SET status = 'EXPIRED', resolvedAt = ? WHERE guildId = ? AND userId = ? AND status = 'OPEN'")
    .run(now, guildId, userId);

  db.prepare('UPDATE explore_profiles SET trips = trips + 1, lastExploreAt = ? WHERE guildId = ? AND userId = ?')
    .run(now, guildId, userId);

  const kinds = ['chest', 'riddle', 'guardian', 'merchant', 'shrine'];
  const kind = pick(kinds);
  const payload = { biomeId: biome.id };
  if (kind === 'riddle') {
    const riddleIdx = randInt(0, RIDDLES.length - 1);
    payload.riddleIdx = riddleIdx;
  }

  const encId = db.prepare(`
    INSERT INTO explore_encounters (guildId, userId, biomeId, kind, payloadJson, status, createdAt)
    VALUES (?, ?, ?, ?, ?, 'OPEN', ?)
  `).run(guildId, userId, biome.id, kind, JSON.stringify(payload), now).lastInsertRowid;

  const spawnedBoss = Math.random() < 0.12 ? maybeSpawnBoss(guildId, biome.id, userId) : null;
  const encounter = db.prepare('SELECT * FROM explore_encounters WHERE id = ?').get(encId);
  return { encounter, biome, profile: ensureProfile(guildId, userId), spawnedBoss };
}

function buildEncounterPayload(encounter, biome, profile, spawnedBoss = null) {
  const payload = JSON.parse(encounter.payloadJson || '{}');
  const luckNote = profile.luckCharges > 0 ? ` · 🍀 Bùa may mắn: **${profile.luckCharges}**` : '';
  const embed = new EmbedBuilder()
    .setColor(biome.color)
    .setAuthor({ name: `${biome.emoji} Thám Hiểm: ${biome.name} (Lv.${profile.level})` })
    .setFooter({ text: `Chuyến đi #${profile.trips} • Chọn hướng xử lý trong 3 phút` });

  if (spawnedBoss) {
    embed.addFields({
      name: '🚨 BÁO ĐỘNG WORLD BOSS!',
      value: `${spawnedBoss.emoji} **${spawnedBoss.name}** vừa xuất hiện! Dùng \`/explore boss\` để cả server cùng tiêu diệt!`,
      inline: false
    });
  }

  let row;
  if (encounter.kind === 'chest') {
    embed.setTitle('🎁 Phát hiện Rương Cổ Bí Ẩn')
      .setDescription(`Giữa ${biome.name}, bạn bắt gặp một chiếc rương phủ đầy cổ ngữ và dấu vết bẫy cơ học.${luckNote}`);
    row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`exp:act:${encounter.id}:0`).setLabel('Mở cẩn thận').setEmoji('🔓').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId(`exp:act:${encounter.id}:1`).setLabel('Phá khoá liều').setEmoji('💥').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId(`exp:act:${encounter.id}:2`).setLabel('Lục quanh khu vực').setEmoji('🗺️').setStyle(ButtonStyle.Secondary)
    );
  } else if (encounter.kind === 'riddle') {
    const riddle = RIDDLES[payload.riddleIdx] || RIDDLES[0];
    embed.setTitle('🧩 Tượng Cổ Thử Thách')
      .setDescription(`Bức tượng đá cổ chặn lối vào kho báu và cất tiếng hỏi:\n\n> **${riddle.q}**${luckNote}`);
    row = new ActionRowBuilder().addComponents(
      riddle.options.map((opt, idx) =>
        new ButtonBuilder().setCustomId(`exp:act:${encounter.id}:${idx}`).setLabel(opt).setStyle(ButtonStyle.Primary)
      )
    );
  } else if (encounter.kind === 'guardian') {
    embed.setTitle('⚔️ Thủ Vệ Canh Kho Báu')
      .setDescription(`Một sinh vật cổ đại canh giữ kho báu vừa phát hiện ra bạn!${luckNote}`);
    row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`exp:act:${encounter.id}:0`).setLabel('Chiến đấu').setEmoji('⚔️').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId(`exp:act:${encounter.id}:1`).setLabel('Tung mồi dụ').setEmoji('🍖').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId(`exp:act:${encounter.id}:2`).setLabel('Rút lui an toàn').setEmoji('🏃').setStyle(ButtonStyle.Secondary)
    );
  } else if (encounter.kind === 'merchant') {
    embed.setTitle('🧙 Thương Nhân Lang Thang')
      .setDescription(`Một thương nhân kỳ bí mang theo cổ vật hiếm và bùa may mắn.${luckNote}`);
    row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`exp:act:${encounter.id}:0`).setLabel('Mua Bùa May Mắn (60 🪙)').setEmoji('🍀').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`exp:act:${encounter.id}:1`).setLabel('Mở Rương Bí Ẩn (120 🪙)').setEmoji('🎁').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId(`exp:act:${encounter.id}:2`).setLabel('Hỏi thăm đường đi').setEmoji('👋').setStyle(ButtonStyle.Secondary)
    );
  } else {
    embed.setTitle('⛩️ Đền Thờ Cổ Phát Sáng')
      .setDescription(`Ánh sáng kỳ lạ toả ra từ bệ đá cổ xưa giữa ${biome.name}.${luckNote}`);
    row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`exp:act:${encounter.id}:0`).setLabel('Cầu nguyện nhận phúc').setEmoji('🙏').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId(`exp:act:${encounter.id}:1`).setLabel('Khắc sao chép bản đồ').setEmoji('🗺️').setStyle(ButtonStyle.Success)
    );
  }

  return { embeds: [embed], components: [row] };
}

function resolveEncounter(guildId, userId, encounterId, choiceIdx) {
  const enc = db.prepare('SELECT * FROM explore_encounters WHERE id = ? AND guildId = ?').get(encounterId, guildId);
  if (!enc) return { error: 'NOT_FOUND' };
  if (enc.userId !== userId) return { error: 'NOT_OWNER', ownerId: enc.userId };
  if (enc.status !== 'OPEN') return { error: 'ALREADY_RESOLVED' };

  const claimed = db.prepare("UPDATE explore_encounters SET status = 'RESOLVED', resolvedAt = ? WHERE id = ? AND status = 'OPEN'")
    .run(Date.now(), enc.id).changes;
  if (!claimed) return { error: 'ALREADY_RESOLVED' };

  const biome = biomeById(enc.biomeId);
  const profile = ensureProfile(guildId, userId);
  const payload = JSON.parse(enc.payloadJson || '{}');
  const luckBoost = profile.luckCharges > 0;
  const baseCoins = randInt(biome.coinRange[0], biome.coinRange[1]);
  const baseXp = randInt(biome.xpRange[0], biome.xpRange[1]);

  let title = '';
  let story = '';
  let coins = 0;
  let xp = baseXp;
  let relic = null;
  let fragments = 0;
  let luckDelta = 0;
  let consumeLuck = false;

  if (enc.kind === 'chest') {
    if (choiceIdx === 0) {
      const success = Math.random() < Math.min(0.9, 0.58 + profile.level * 0.02 + (luckBoost ? 0.15 : 0));
      if (success) {
        coins = Math.round(baseCoins * 1.25);
        relic = pickRelicForBiome(biome.id, { luckBoost });
        consumeLuck = luckBoost;
        fragments = Math.random() < 0.4 ? 1 : 0;
        title = '🔓 Mở rương thành công!';
        story = 'Bạn khéo léo vô hiệu hoá bẫy và thu toàn bộ kho báu bên trong.';
      } else {
        coins = Math.round(baseCoins * 0.4);
        xp = Math.round(baseXp * 0.8);
        title = '💨 Bẫy khói kích hoạt!';
        story = 'Rương đóng sập lại, bạn chỉ kịp nhặt được một ít tiền rơi vãi.';
      }
    } else if (choiceIdx === 1) {
      const jackpot = Math.random() < (luckBoost ? 0.58 : 0.42);
      if (jackpot) {
        coins = Math.round(baseCoins * 1.9);
        relic = pickRelicForBiome(biome.id, { luckBoost: true, minRarity: 'rare' });
        consumeLuck = luckBoost;
        title = '💥 ĐẬP TAN KHOÁ — TRÚNG ĐẬM!';
        story = 'Cú đánh uy lực phá vỡ lớp phong ấn, để lộ kho báu giá trị cao!';
      } else {
        coins = 10;
        xp = Math.round(baseXp * 0.6);
        title = '💥 Bẫy nổ tung!';
        story = 'Ổ khoá phát nổ làm văng mất kho báu, bạn rút ra với ít kinh nghiệm.';
      }
    } else {
      coins = Math.round(baseCoins * 0.65);
      fragments = 1;
      title = '🗺️ Tìm thấy dấu tích quanh rương';
      story = 'Bạn không chạm vào rương bẫy mà tìm thấy một mảnh bản đồ cổ gần đó!';
    }
  } else if (enc.kind === 'riddle') {
    const riddle = RIDDLES[payload.riddleIdx] || RIDDLES[0];
    if (choiceIdx === riddle.answer) {
      coins = Math.round(baseCoins * 1.5);
      xp = Math.round(baseXp * 1.4);
      relic = pickRelicForBiome(biome.id, { luckBoost, minRarity: 'rare' });
      consumeLuck = luckBoost;
      fragments = Math.random() < 0.5 ? 1 : 0;
      title = '✨ Đáp án chính xác!';
      story = 'Tượng cổ sáng rực rồi mở ra mật thất cất giấu bảo vật!';
    } else {
      coins = Math.round(baseCoins * 0.25);
      xp = Math.round(baseXp * 0.7);
      title = '🗿 Tượng đá im lặng...';
      story = `Đáp án đúng là **${riddle.options[riddle.answer]}**. Bạn vẫn nhận được ít kinh nghiệm.`;
    }
  } else if (enc.kind === 'guardian') {
    if (choiceIdx === 0) {
      const win = Math.random() < Math.min(0.88, 0.52 + profile.level * 0.025 + (luckBoost ? 0.15 : 0));
      if (win) {
        coins = Math.round(baseCoins * 1.6);
        xp = Math.round(baseXp * 1.5);
        relic = pickRelicForBiome(biome.id, { luckBoost });
        consumeLuck = luckBoost;
        title = '⚔️ Đánh bại Thủ Vệ!';
        story = 'Sau trận chiến kịch tính, bạn hạ gục thủ vệ và thu giữ bảo vật!';
      } else {
        coins = Math.round(baseCoins * 0.3);
        xp = Math.round(baseXp * 0.9);
        title = '🩹 Chạm trán bất lợi';
        story = 'Thủ vệ quá mạnh, bạn rút lui kịp thời và học thêm kinh nghiệm chiến đấu.';
      }
    } else if (choiceIdx === 1) {
      coins = baseCoins;
      fragments = Math.random() < 0.65 ? 1 : 0;
      if (Math.random() < 0.45) {
        relic = pickRelicForBiome(biome.id, { luckBoost });
        consumeLuck = luckBoost;
      }
      title = '🍖 Đánh lạc hướng thành công!';
      story = 'Thủ vệ đuổi theo mồi nhử, để bạn rảnh tay lục tìm chiến lợi phẩm.';
    } else {
      coins = Math.round(baseCoins * 0.45);
      xp = Math.round(baseXp * 0.8);
      title = '🏃 Rút lui khôn ngoan';
      story = 'Bạn tránh đối đầu trực diện và thu nhặt ít tài nguyên trên đường về.';
    }
  } else if (enc.kind === 'merchant') {
    if (choiceIdx === 0) {
      const spent = eco.spendCoins(guildId, userId, 60, 'explore', 'Mua Bùa May Mắn');
      if (!spent.ok) {
        title = '💸 Không đủ 60 🪙!';
        story = `Ví hiện có **${fmt(spent.balance)}** ${gzw.currency.emoji}. Thương nhân mỉm cười rời đi.`;
      } else {
        luckDelta = 2;
        xp = baseXp;
        title = '🍀 Đã mua Bùa May Mắn (+2 lượt)!';
        story = '2 chuyến thám hiểm tiếp theo của bạn được tăng gấp đôi cơ hội gặp cổ vật hiếm!';
      }
    } else if (choiceIdx === 1) {
      const spent = eco.spendCoins(guildId, userId, 120, 'explore', 'Mua Rương Bí Ẩn');
      if (!spent.ok) {
        title = '💸 Không đủ 120 🪙!';
        story = `Ví hiện có **${fmt(spent.balance)}** ${gzw.currency.emoji}. Thương nhân hẹn gặp lại lần sau.`;
      } else {
        relic = pickRelicForBiome(biome.id, { luckBoost: true, minRarity: 'rare' });
        fragments = 1;
        xp = Math.round(baseXp * 1.2);
        title = '🎁 Mở Rương Bí Ẩn của Thương Nhân!';
        story = 'Thương nhân trao cho bạn chiếc rương niêm phong lấp lánh!';
      }
    } else {
      coins = Math.round(baseCoins * 0.6);
      xp = Math.round(baseXp * 1.1);
      title = '👋 Trò chuyện cùng Thương Nhân';
      story = 'Ông ta chia sẻ vài kinh nghiệm sinh tồn và tặng bạn chút lộ phí.';
    }
  } else {
    if (choiceIdx === 0) {
      luckDelta = 1;
      xp = Math.round(baseXp * 1.3);
      coins = Math.round(baseCoins * 0.5);
      title = '🙏 Nhận phúc lành Đền Cổ!';
      story = 'Bạn nhận được **+1 Bùa May Mắn** và nguồn năng lượng thám hiểm dồi dào.';
    } else {
      fragments = 1;
      coins = Math.round(baseCoins * 0.7);
      title = '🗺️ Sao chép bản đồ đá thành công!';
      story = 'Bạn ghi lại được **+1 Mảnh Bản Đồ Kho Báu** từ phiến đá cổ.';
    }
  }

  const res = grantLoot(guildId, userId, {
    coins,
    xp,
    relic,
    fragments,
    luckDelta,
    consumeLuck,
    reason: `Thám hiểm ${biome.name}`
  });

  const embed = new EmbedBuilder()
    .setColor(relic ? RARITIES[relic.rarity].color : biome.color)
    .setAuthor({ name: `${biome.emoji} Kết quả thám hiểm · ${biome.name}` })
    .setTitle(title)
    .setDescription(story);

  const rewardLines = [];
  if (res.totalCoins > 0) rewardLines.push(`💰 **+${fmt(res.totalCoins)}** ${gzw.currency.emoji}`);
  if (xp > 0) rewardLines.push(`✨ **+${xp}** EXP`);
  if (fragments > 0) rewardLines.push(`🗺️ **+${fragments}** Mảnh bản đồ (${res.profile.mapFragments}/${MAP_COST})`);
  if (luckDelta > 0) rewardLines.push(`🍀 **+${luckDelta}** Bùa may mắn (hiện có ${res.profile.luckCharges})`);
  if (relic) {
    const rInfo = RARITIES[relic.rarity];
    rewardLines.push(`${rInfo.emoji} Cổ vật: ${relic.emoji} **${relic.name}** _(${rInfo.label} · trị giá ${fmt(relic.value)} ${gzw.currency.emoji})_${res.newDiscovery ? ' 🆕 **Mở khoá Bách Khoa!**' : ''}`);
  }
  if (res.leveledUp) {
    const newlyUnlocked = BIOMES.filter((b) => b.minLevel === res.profile.level);
    rewardLines.push(`🎉 **LÊN CẤP ${res.profile.level}!**${newlyUnlocked.length ? ` Đã mở khoá vùng mới: ${newlyUnlocked.map((b) => `${b.emoji} **${b.name}**`).join(', ')}!` : ''}`);
  }
  if (res.milestoneReached) {
    rewardLines.push(`🏆 **Cột mốc Bách Khoa (${res.milestoneReached.count}/20):** ${res.milestoneReached.title} (+${fmt(res.milestoneReached.reward)} ${gzw.currency.emoji})!`);
  }

  embed.addFields({ name: '📦 Thu hoạch', value: rewardLines.join('\n') || 'Không có phần thưởng thêm' });
  embed.setFooter({ text: `Lv.${res.profile.level} (${res.profile.xp}/${xpNeededForLevel(res.profile.level)} EXP) • Mảnh bản đồ: ${res.profile.mapFragments}/${MAP_COST}` });

  return { embeds: [embed], components: [] };
}

function sellAllRelics(guildId, userId) {
  return db.transaction(() => {
    const bag = getBag(guildId, userId);
    if (!bag.length) return { ok: false, reason: 'EMPTY' };
    let totalCount = 0;
    let totalCoins = 0;
    for (const item of bag) {
      totalCount += item.qty;
      totalCoins += item.qty * item.relic.value;
    }
    db.prepare('DELETE FROM explore_bag WHERE guildId = ? AND userId = ?').run(guildId, userId);
    eco.addCoins(guildId, userId, totalCoins, 'explore', `Bán ${totalCount} cổ vật`);
    return { ok: true, totalCount, totalCoins };
  })();
}

function craftTreasureMap(guildId, userId) {
  const p = ensureProfile(guildId, userId);
  if (p.mapFragments < MAP_COST) {
    return { ok: false, need: MAP_COST, have: p.mapFragments };
  }
  const unlocked = BIOMES.filter((b) => b.minLevel <= p.level);
  const biome = unlocked[unlocked.length - 1];
  const relic = pickRelicForBiome(biome.id, { luckBoost: true, minRarity: Math.random() < 0.35 ? 'mythic' : 'epic' });
  const coins = randInt(biome.coinRange[1] * 2, biome.coinRange[1] * 3);
  const xp = randInt(90, 150);

  const res = grantLoot(guildId, userId, {
    coins,
    xp,
    relic,
    fragments: -MAP_COST,
    reason: `Giải mã Kho Báu ${biome.name}`
  });
  return { ok: true, biome, relic, coins, xp, ...res };
}

function attackBoss(guildId, userId) {
  const boss = getActiveBoss(guildId);
  if (!boss) return { error: 'NO_BOSS' };
  const profile = ensureProfile(guildId, userId);
  const now = Date.now();
  const prevHit = db.prepare('SELECT * FROM explore_boss_hits WHERE bossRecordId = ? AND userId = ?').get(boss.id, userId);
  if (prevHit && now - prevHit.lastHitAt < 15_000) {
    return { error: 'COOLDOWN', waitSec: Math.ceil((15_000 - (now - prevHit.lastHitAt)) / 1000) };
  }

  const crit = Math.random() < (0.2 + (profile.luckCharges > 0 ? 0.15 : 0));
  const rawDmg = randInt(40, 80) + profile.level * 10;
  const dmg = Math.min(boss.currentHp, Math.round(rawDmg * (crit ? 1.8 : 1)));

  return db.transaction(() => {
    const freshBoss = db.prepare("SELECT * FROM explore_bosses WHERE id = ? AND status = 'ACTIVE'").get(boss.id);
    if (!freshBoss) return { error: 'NO_BOSS' };
    const dealt = Math.min(freshBoss.currentHp, dmg);
    const nextHp = freshBoss.currentHp - dealt;

    db.prepare(`
      INSERT INTO explore_boss_hits (bossRecordId, guildId, userId, damage, hits, lastHitAt)
      VALUES (?, ?, ?, ?, 1, ?)
      ON CONFLICT (bossRecordId, userId) DO UPDATE SET
        damage = damage + excluded.damage,
        hits = hits + 1,
        lastHitAt = excluded.lastHitAt
    `).run(boss.id, guildId, userId, dealt, now);

    db.prepare('UPDATE explore_profiles SET bossDamageTotal = bossDamageTotal + ? WHERE guildId = ? AND userId = ?')
      .run(dealt, guildId, userId);

    if (nextHp > 0) {
      db.prepare('UPDATE explore_bosses SET currentHp = ? WHERE id = ?').run(nextHp, boss.id);
      return {
        defeated: false,
        crit,
        dealt,
        boss: db.prepare('SELECT * FROM explore_bosses WHERE id = ?').get(boss.id)
      };
    }

    // Boss bị hạ gục -> chia thưởng cho toàn bộ người tham gia
    db.prepare("UPDATE explore_bosses SET currentHp = 0, status = 'DEFEATED', defeatedAt = ? WHERE id = ?")
      .run(now, boss.id);

    const hits = db.prepare('SELECT * FROM explore_boss_hits WHERE bossRecordId = ? ORDER BY damage DESC').all(boss.id);
    const totalDmg = Math.max(1, hits.reduce((s, h) => s + h.damage, 0));
    const payouts = [];
    let mvpRelic = null;

    for (let i = 0; i < hits.length; i++) {
      const h = hits[i];
      let share = Math.max(30, Math.round((h.damage / totalDmg) * freshBoss.rewardPool));
      if (i === 0) share += 150; // MVP
      if (h.userId === userId) share += 100; // Last hit
      const relic = i === 0 ? pickRelicForBiome(freshBoss.biomeId, { luckBoost: true, minRarity: 'epic' }) : null;
      if (relic) mvpRelic = relic;
      grantLoot(guildId, h.userId, {
        coins: share,
        xp: i === 0 ? 120 : 70,
        relic,
        fragments: h.userId === userId ? 1 : 0,
        reason: `Hạ World Boss ${freshBoss.name}`
      });
      payouts.push({ userId: h.userId, damage: h.damage, coins: share, isMvp: i === 0 });
    }

    return {
      defeated: true,
      crit,
      dealt,
      boss: db.prepare('SELECT * FROM explore_bosses WHERE id = ?').get(boss.id),
      payouts,
      mvpRelic
    };
  })();
}

function buildBossPayload(guildId, boss = getActiveBoss(guildId)) {
  if (!boss) {
    const embed = new EmbedBuilder()
      .setColor(0x64748b)
      .setTitle('🐉 World Boss Cộng Đồng')
      .setDescription('Hiện chưa có World Boss nào xuất hiện.\n\n• Boss tự xuất hiện ngẫu nhiên khi thành viên đi `/explore go`.\n• Hoặc người chơi có thể dùng **2 Mảnh Bản Đồ** (hoặc Admin triệu hồi miễn phí) bằng nút bên dưới để gọi Boss ngay!');
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('exp:boss:summon').setLabel('Triệu hồi Boss (2 Mảnh / Admin miễn phí)').setEmoji('🕯️').setStyle(ButtonStyle.Primary)
    );
    return { embeds: [embed], components: [row] };
  }

  const pct = Math.max(0, Math.round((boss.currentHp / boss.maxHp) * 100));
  const bars = Math.round(pct / 10);
  const hpBar = `${'🟥'.repeat(bars)}${'⬛'.repeat(10 - bars)} **${fmt(boss.currentHp)}/${fmt(boss.maxHp)} HP** (${pct}%)`;
  const topHits = db.prepare('SELECT * FROM explore_boss_hits WHERE bossRecordId = ? ORDER BY damage DESC LIMIT 5').all(boss.id);

  const embed = new EmbedBuilder()
    .setColor(0xef4444)
    .setTitle(`${boss.emoji} WORLD BOSS: ${boss.name}`)
    .setDescription([
      `📍 Khu vực: **${biomeById(boss.biomeId).name}**`,
      `❤️ Sinh lực: ${hpBar}`,
      `💰 Quỹ thưởng: **${fmt(boss.rewardPool)}** ${gzw.currency.emoji} _(chia theo sát thương + thưởng MVP & đòn kết liễu)_`
    ].join('\n'))
    .addFields({
      name: '⚔️ Bảng sát thương',
      value: topHits.length
        ? topHits.map((h, i) => `${i + 1}. <@${h.userId}> — **${fmt(h.damage)}** dmg (${h.hits} đòn)`).join('\n')
        : '_Chưa có ai tấn công. Hãy là người nổ phát súng đầu tiên!_'
    })
    .setFooter({ text: 'Cooldown mỗi đòn đánh: 15 giây • Cấp Thám Hiểm càng cao đánh càng mạnh!' });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`exp:boss:hit:${boss.id}`).setLabel('Tấn công Boss').setEmoji('⚔️').setStyle(ButtonStyle.Danger)
  );
  return { embeds: [embed], components: [row] };
}

function topExplorers(guildId, limit = 10) {
  return db.prepare(`
    SELECT p.*, (SELECT COUNT(*) FROM explore_codex c WHERE c.guildId = p.guildId AND c.userId = p.userId) AS codexCount
    FROM explore_profiles p
    WHERE p.guildId = ?
    ORDER BY p.level DESC, p.xp DESC, p.trips DESC
    LIMIT ?
  `).all(guildId, limit);
}

module.exports = {
  BIOMES,
  RELICS,
  RARITIES,
  MAP_COST,
  COOLDOWN_SECONDS,
  xpNeededForLevel,
  biomeById,
  relicById,
  ensureProfile,
  getCodexIds,
  getBag,
  startExpedition,
  buildEncounterPayload,
  resolveEncounter,
  sellAllRelics,
  craftTreasureMap,
  getActiveBoss,
  maybeSpawnBoss,
  attackBoss,
  buildBossPayload,
  topExplorers
};
