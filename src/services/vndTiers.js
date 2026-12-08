'use strict';

const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const db = require('../database/db');

const BUYER_TIERS = [
  { id: 'starlight', rank: 1, name: 'Starlight Buyer', minVnd: 50_000, emoji: '✨', color: 0x38bdf8 },
  { id: 'nova', rank: 2, name: 'Nova Buyer', minVnd: 100_000, emoji: '🌟', color: 0x818cf8 },
  { id: 'nebula', rank: 3, name: 'Nebula Buyer', minVnd: 500_000, emoji: '🌌', color: 0xa855f7 },
  { id: 'supernova', rank: 4, name: 'Supernova Buyer', minVnd: 1_000_000, emoji: '💥', color: 0xec4899 },
  { id: 'galactic', rank: 5, name: 'Galactic Buyer', minVnd: 1_500_000, emoji: '🪐', color: 0xf59e0b },
  { id: 'cosmic', rank: 6, name: 'Cosmic Buyer', minVnd: 2_000_000, emoji: '👑', color: 0xfacc15 }
];

function formatVndCurrency(amount) {
  const n = Math.round(Number(amount) || 0);
  const abs = Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return n < 0 ? `-${abs} vnđ` : `${abs} vnđ`;
}

function formatVndShort(amount) {
  const n = Math.round(Number(amount) || 0);
  const abs = Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return n < 0 ? `-${abs}đ` : `${abs}đ`;
}

function getTierForAmount(amountVnd) {
  const amt = Math.max(0, Number(amountVnd) || 0);
  let matched = null;
  for (const tier of BUYER_TIERS) {
    if (amt >= tier.minVnd) matched = tier;
  }
  return matched;
}

function getNextTier(amountVnd) {
  const amt = Math.max(0, Number(amountVnd) || 0);
  for (const tier of BUYER_TIERS) {
    if (amt < tier.minVnd) return tier;
  }
  return null;
}

function getTierById(tierId) {
  return BUYER_TIERS.find((t) => t.id === tierId) || null;
}

function buildProgressBar(current, target, width = 12) {
  if (!target || target <= 0) return '█'.repeat(width);
  const ratio = Math.max(0, Math.min(1, current / target));
  const filled = Math.round(ratio * width);
  return `${'█'.repeat(filled)}${'░'.repeat(width - filled)} ${Math.floor(ratio * 100)}%`;
}

function ensureVndWallet(guildId, userId) {
  db.prepare(`
    INSERT OR IGNORE INTO vnd_wallets (guildId, userId, balanceVnd, totalSpentVnd, orderCount, updatedAt)
    VALUES (?, ?, 0, 0, 0, ?)
  `).run(guildId, userId, Date.now());
  return db.prepare('SELECT * FROM vnd_wallets WHERE guildId = ? AND userId = ?').get(guildId, userId);
}

function getVndWallet(guildId, userId) {
  return ensureVndWallet(guildId, userId);
}

const addVnd = db.transaction((guildId, userId, amountVnd, opts = {}) => {
  const amt = Math.round(Number(amountVnd) || 0);
  if (!Number.isFinite(amt) || amt <= 0) {
    return { ok: false, error: 'INVALID_AMOUNT', wallet: ensureVndWallet(guildId, userId) };
  }
  const refId = opts.refId ? String(opts.refId).trim() : null;
  if (refId) {
    const dup = db.prepare('SELECT 1 FROM vnd_ledger WHERE guildId = ? AND refId = ?').get(guildId, refId);
    if (dup) {
      return { ok: false, duplicate: true, wallet: ensureVndWallet(guildId, userId) };
    }
  }

  const before = ensureVndWallet(guildId, userId);
  const prevTier = getTierForAmount(before.balanceVnd);
  const nextBalance = before.balanceVnd + amt;
  const nextSpent = before.totalSpentVnd + amt;
  const countInc = opts.countOrder === false ? 0 : 1;
  const nextTier = getTierForAmount(nextBalance);
  const now = Date.now();

  db.prepare(`
    UPDATE vnd_wallets
    SET balanceVnd = ?, totalSpentVnd = ?, orderCount = orderCount + ?, currentTierId = ?, updatedAt = ?
    WHERE guildId = ? AND userId = ?
  `).run(nextBalance, nextSpent, countInc, nextTier?.id || null, now, guildId, userId);

  db.prepare(`
    INSERT INTO vnd_ledger (
      guildId, userId, amountVnd, balanceAfter, source, orderId, serviceName, staffId, staffTag, note, refId, createdAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    guildId,
    userId,
    amt,
    nextBalance,
    opts.source || 'order',
    opts.orderId || null,
    opts.serviceName ? String(opts.serviceName).slice(0, 120) : null,
    opts.staffId || null,
    opts.staffTag || null,
    opts.note ? String(opts.note).slice(0, 300) : null,
    refId,
    now
  );

  const wallet = db.prepare('SELECT * FROM vnd_wallets WHERE guildId = ? AND userId = ?').get(guildId, userId);
  const upgraded = Boolean(nextTier && (!prevTier || nextTier.rank > prevTier.rank));
  return { ok: true, wallet, prevTier, nextTier, upgraded, delta: amt };
});

const deductVnd = db.transaction((guildId, userId, amountVnd, opts = {}) => {
  const amt = Math.round(Number(amountVnd) || 0);
  if (!Number.isFinite(amt) || amt <= 0) {
    return { ok: false, error: 'INVALID_AMOUNT', wallet: ensureVndWallet(guildId, userId) };
  }
  const refId = opts.refId ? String(opts.refId).trim() : null;
  if (refId) {
    const dup = db.prepare('SELECT 1 FROM vnd_ledger WHERE guildId = ? AND refId = ?').get(guildId, refId);
    if (dup) {
      return { ok: false, duplicate: true, wallet: ensureVndWallet(guildId, userId) };
    }
  }

  const before = ensureVndWallet(guildId, userId);
  const nextBalance = Math.max(0, before.balanceVnd - amt);
  const nextSpent = Math.max(0, before.totalSpentVnd - amt);
  const nextTier = getTierForAmount(nextBalance);
  const now = Date.now();

  db.prepare(`
    UPDATE vnd_wallets
    SET balanceVnd = ?, totalSpentVnd = ?, currentTierId = ?, updatedAt = ?
    WHERE guildId = ? AND userId = ?
  `).run(nextBalance, nextSpent, nextTier?.id || null, now, guildId, userId);

  db.prepare(`
    INSERT INTO vnd_ledger (
      guildId, userId, amountVnd, balanceAfter, source, orderId, serviceName, staffId, staffTag, note, refId, createdAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    guildId,
    userId,
    -amt,
    nextBalance,
    opts.source || 'manual_sub',
    opts.orderId || null,
    opts.serviceName ? String(opts.serviceName).slice(0, 120) : null,
    opts.staffId || null,
    opts.staffTag || null,
    opts.note ? String(opts.note).slice(0, 300) : null,
    refId,
    now
  );

  const wallet = db.prepare('SELECT * FROM vnd_wallets WHERE guildId = ? AND userId = ?').get(guildId, userId);
  return { ok: true, wallet, nextTier, delta: -amt };
});

const setVndBalance = db.transaction((guildId, userId, targetAmountVnd, opts = {}) => {
  const target = Math.max(0, Math.round(Number(targetAmountVnd) || 0));
  const before = ensureVndWallet(guildId, userId);
  const delta = target - before.balanceVnd;
  const nextTier = getTierForAmount(target);
  const now = Date.now();

  db.prepare(`
    UPDATE vnd_wallets
    SET balanceVnd = ?, totalSpentVnd = ?, currentTierId = ?, updatedAt = ?
    WHERE guildId = ? AND userId = ?
  `).run(target, target, nextTier?.id || null, now, guildId, userId);

  db.prepare(`
    INSERT INTO vnd_ledger (
      guildId, userId, amountVnd, balanceAfter, source, orderId, serviceName, staffId, staffTag, note, refId, createdAt
    ) VALUES (?, ?, ?, ?, 'manual_set', NULL, ?, ?, ?, ?, NULL, ?)
  `).run(
    guildId,
    userId,
    delta,
    target,
    opts.serviceName ? String(opts.serviceName).slice(0, 120) : 'Điều chỉnh số dư vnđ',
    opts.staffId || null,
    opts.staffTag || null,
    opts.note ? String(opts.note).slice(0, 300) : null,
    now
  );

  const wallet = db.prepare('SELECT * FROM vnd_wallets WHERE guildId = ? AND userId = ?').get(guildId, userId);
  return { ok: true, wallet, nextTier, delta };
});

function getVndLedger(guildId, userId, limit = 15) {
  return db.prepare(`
    SELECT * FROM vnd_ledger
    WHERE guildId = ? AND userId = ?
    ORDER BY createdAt DESC, id DESC
    LIMIT ?
  `).all(guildId, userId, limit);
}

function getTopVndBuyers(guildId, limit = 10) {
  return db.prepare(`
    SELECT * FROM vnd_wallets
    WHERE guildId = ? AND balanceVnd > 0
    ORDER BY balanceVnd DESC, updatedAt ASC
    LIMIT ?
  `).all(guildId, limit);
}

function getTierRolesConfig(guildId) {
  const rows = db.prepare('SELECT tierId, roleId FROM buyer_tier_roles WHERE guildId = ?').all(guildId);
  const map = {};
  for (const r of rows) map[r.tierId] = r.roleId;
  return map;
}

function setTierRole(guildId, tierId, roleId) {
  if (!getTierById(tierId)) throw new Error(`Tier không hợp lệ: ${tierId}`);
  const now = Date.now();
  if (!roleId) {
    db.prepare('DELETE FROM buyer_tier_roles WHERE guildId = ? AND tierId = ?').run(guildId, tierId);
    return;
  }
  db.prepare(`
    INSERT INTO buyer_tier_roles (guildId, tierId, roleId, updatedAt)
    VALUES (?, ?, ?, ?)
    ON CONFLICT (guildId, tierId) DO UPDATE SET roleId = excluded.roleId, updatedAt = excluded.updatedAt
  `).run(guildId, tierId, roleId, now);
}

function resolveTierRoleInGuild(guild, tier, configuredRoleId = null) {
  if (!guild?.roles?.cache) return null;
  if (configuredRoleId) {
    const exact = guild.roles.cache.get(configuredRoleId);
    if (exact) return exact;
  }
  const target = tier.name.toLowerCase();
  const exactName = guild.roles.cache.find((r) => String(r.name || '').trim().toLowerCase() === target);
  if (exactName) return exactName;
  const fuzzy = guild.roles.cache.find((r) => String(r.name || '').toLowerCase().includes(target));
  return fuzzy || null;
}

async function syncBuyerRoles(guild, userId, balanceVnd = null, { stackRoles = null } = {}) {
  const guildId = guild?.id;
  if (!guildId) return { ok: false, reason: 'NO_GUILD', addedRoles: [], removedRoles: [] };

  const wallet = getVndWallet(guildId, userId);
  const amount = balanceVnd !== null ? Math.max(0, Number(balanceVnd) || 0) : wallet.balanceVnd;
  const currentTier = getTierForAmount(amount);

  if (wallet.currentTierId !== (currentTier?.id || null)) {
    db.prepare('UPDATE vnd_wallets SET currentTierId = ?, updatedAt = ? WHERE guildId = ? AND userId = ?')
      .run(currentTier?.id || null, Date.now(), guildId, userId);
  }

  let shouldStack = stackRoles;
  if (shouldStack === null) {
    const cfg = db.prepare('SELECT stackBuyerRoles FROM commerce_settings WHERE guildId = ?').get(guildId);
    shouldStack = Boolean(cfg?.stackBuyerRoles);
  }

  const member = guild.members?.cache?.get(userId) || await guild.members?.fetch?.(userId).catch(() => null);
  if (!member) {
    return { ok: false, reason: 'NO_MEMBER', tier: currentTier, addedRoles: [], removedRoles: [] };
  }

  const me = guild.members?.me || await guild.members?.fetchMe?.().catch(() => null);
  const canManage = Boolean(me?.permissions?.has?.(PermissionFlagsBits.ManageRoles));
  if (!canManage) {
    return { ok: false, reason: 'NO_PERM', tier: currentTier, addedRoles: [], removedRoles: [] };
  }

  const configMap = getTierRolesConfig(guildId);
  const tierRoleMap = new Map();
  for (const t of BUYER_TIERS) {
    const role = resolveTierRoleInGuild(guild, t, configMap[t.id]);
    if (role) tierRoleMap.set(t.id, role);
  }

  const desiredIds = new Set();
  if (shouldStack) {
    for (const t of BUYER_TIERS) {
      if (amount >= t.minVnd && tierRoleMap.has(t.id)) {
        desiredIds.add(tierRoleMap.get(t.id).id);
      }
    }
  } else if (currentTier && tierRoleMap.has(currentTier.id)) {
    desiredIds.add(tierRoleMap.get(currentTier.id).id);
  }

  const myHighestPos = me?.roles?.highest?.position ?? Infinity;
  const addedRoles = [];
  const removedRoles = [];

  for (const [tId, role] of tierRoleMap.entries()) {
    if (role.position >= myHighestPos) continue;
    const hasIt = member.roles?.cache?.has?.(role.id);
    const shouldHave = desiredIds.has(role.id);
    if (shouldHave && !hasIt) {
      const ok = await member.roles.add(role.id, `Tự động cấp role ${getTierById(tId)?.name} (${formatVndCurrency(amount)})`)
        .then(() => true)
        .catch(() => false);
      if (ok) addedRoles.push(role);
    } else if (!shouldHave && hasIt) {
      const ok = await member.roles.remove(role.id, `Cập nhật hạng Buyer (${formatVndCurrency(amount)})`)
        .then(() => true)
        .catch(() => false);
      if (ok) removedRoles.push(role);
    }
  }

  const missingRoleName = currentTier && !tierRoleMap.has(currentTier.id) ? currentTier.name : null;
  return { ok: true, tier: currentTier, addedRoles, removedRoles, missingRoleName };
}

function getCustomerServiceStats(guildId, userId) {
  const wallet = getVndWallet(guildId, userId);
  const currentTier = getTierForAmount(wallet.balanceVnd);
  const nextTier = getNextTier(wallet.balanceVnd);

  const ledger = getVndLedger(guildId, userId, 30);
  const paidOrders = db.prepare(`
    SELECT o.*, p.name AS productName, p.sku AS productSku
    FROM commerce_orders o
    LEFT JOIN commerce_products p ON p.id = o.productId
    WHERE o.guildId = ? AND o.userId = ? AND o.status = 'PAID'
    ORDER BY o.createdAt DESC
    LIMIT 30
  `).all(guildId, userId);

  const receipts = db.prepare(`
    SELECT * FROM store_receipts
    WHERE guildId = ? AND customerId = ? AND paymentStatus = 'PAID' AND orderStatus != 'CANCELLED'
    ORDER BY createdAt DESC
    LIMIT 30
  `).all(guildId, userId);

  // Hợp nhất lịch sử đơn theo mã đơn (tránh trùng giữa commerce_orders, store_receipts và vnd_ledger)
  const historyMap = new Map();

  for (const r of receipts) {
    let items = [];
    try { items = JSON.parse(r.itemsJson || '[]'); } catch { items = []; }
    const serviceName = items.map((i) => `${i.name}${i.qty > 1 ? ` ×${i.qty}` : ''}`).join(', ') || 'Dịch vụ Store';
    historyMap.set(String(r.orderId).toUpperCase(), {
      orderId: r.orderId,
      serviceName,
      amountVnd: r.total,
      staffId: r.claimedBy || r.sellerId || null,
      staffTag: r.claimedByTag || r.sellerTag || null,
      createdAt: r.createdAt,
      source: 'receipt'
    });
  }

  for (const o of paidOrders) {
    const key = String(o.orderNo).toUpperCase();
    let snap = {};
    try { snap = JSON.parse(o.planSnapshotJson || '{}'); } catch { snap = {}; }
    const serviceName = snap.name || o.productName || 'Dịch vụ Store';
    const existing = historyMap.get(key);
    if (existing) {
      if (!existing.staffId && o.claimedBy) {
        existing.staffId = o.claimedBy;
        existing.staffTag = o.claimedByTag;
      }
    } else {
      historyMap.set(key, {
        orderId: o.orderNo,
        serviceName,
        amountVnd: o.amountVnd,
        staffId: o.claimedBy || null,
        staffTag: o.claimedByTag || null,
        createdAt: o.createdAt,
        source: 'order'
      });
    }
  }

  for (const l of ledger) {
    if (l.amountVnd <= 0) continue;
    const key = l.orderId ? String(l.orderId).toUpperCase() : `LEDGER-${l.id}`;
    if (!historyMap.has(key)) {
      historyMap.set(key, {
        orderId: l.orderId || `#${l.id}`,
        serviceName: l.serviceName || 'Dịch vụ / Nạp tích luỹ',
        amountVnd: l.amountVnd,
        staffId: l.staffId || null,
        staffTag: l.staffTag || null,
        createdAt: l.createdAt,
        source: l.source
      });
    }
  }

  const history = [...historyMap.values()].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  // Tổng hợp theo từng dịch vụ đã dùng
  const serviceAgg = new Map();
  for (const h of history) {
    const name = h.serviceName || 'Dịch vụ Store';
    const cur = serviceAgg.get(name) || { name, count: 0, totalVnd: 0 };
    cur.count += 1;
    cur.totalVnd += Number(h.amountVnd) || 0;
    serviceAgg.set(name, cur);
  }
  const services = [...serviceAgg.values()].sort((a, b) => b.totalVnd - a.totalVnd);

  // Tổng hợp các Staff đã từng phục vụ khách hàng này
  const staffMap = new Map();
  for (const h of history) {
    if (!h.staffId) continue;
    const cur = staffMap.get(h.staffId) || { staffId: h.staffId, count: 0 };
    cur.count += 1;
    staffMap.set(h.staffId, cur);
  }
  const staffs = [...staffMap.values()].sort((a, b) => b.count - a.count);

  return {
    wallet,
    currentTier,
    nextTier,
    services,
    staffs,
    history
  };
}

function buildCustomerStatsEmbed(guild, targetUser, guildId) {
  const stats = getCustomerServiceStats(guildId, targetUser.id);
  const { wallet, currentTier, nextTier, services, staffs, history } = stats;
  const configMap = getTierRolesConfig(guildId);
  const currentRole = currentTier && guild ? resolveTierRoleInGuild(guild, currentTier, configMap[currentTier.id]) : null;
  const tierDisplay = currentTier
    ? `${currentTier.emoji} **${currentTier.name}**${currentRole ? ` (<@&${currentRole.id}>)` : ''}`
    : '⚪ **Chưa đạt hạng Buyer** (mốc đầu: `50.000 vnđ`)';

  const progressText = nextTier
    ? `${buildProgressBar(wallet.balanceVnd, nextTier.minVnd)}\nCần thêm **${formatVndCurrency(nextTier.minVnd - wallet.balanceVnd)}** để lên ${nextTier.emoji} **${nextTier.name}** (\`${formatVndShort(nextTier.minVnd)}\`)`
    : '🏆 **Đã đạt hạng VIP cao nhất — Cosmic Buyer!**';

  const serviceLines = services.length
    ? services.slice(0, 8).map((s) => `▸ **${s.name}** — ${s.count} lần · \`${formatVndCurrency(s.totalVnd)}\``).join('\n')
    : '_Chưa sử dụng dịch vụ nào tại Store._';

  const staffLines = staffs.length
    ? staffs.slice(0, 6).map((s) => `<@${s.staffId}> (${s.count} đơn)`).join(' · ')
    : '_Chưa có nhân viên phụ trách._';

  const recentLines = history.length
    ? history.slice(0, 8).map((h) => {
        const staffStr = h.staffId ? ` · Staff: <@${h.staffId}>` : '';
        const dateStr = h.createdAt ? ` · <t:${Math.floor(h.createdAt / 1000)}:d>` : '';
        return `• \`${h.orderId}\` — **${h.serviceName}** (\`${formatVndCurrency(h.amountVnd)}\`)${staffStr}${dateStr}`;
      }).join('\n')
    : '_Chưa có lịch sử đơn hàng._';

  return new EmbedBuilder()
    .setColor(currentTier?.color || 0x7c3aed)
    .setAuthor({
      name: `${targetUser.globalName || targetUser.username} • Thống Kê Khách Hàng`,
      iconURL: targetUser.displayAvatarURL?.({ size: 256 }) || undefined
    })
    .setThumbnail(targetUser.displayAvatarURL?.({ size: 256 }) || null)
    .setTitle('💳 Hồ Sơ Chi Tiêu & Hạng Buyer (VNĐ)')
    .addFields(
      { name: '💵 Số dư tích luỹ (vnđ)', value: `**\`${formatVndCurrency(wallet.balanceVnd)}\`**`, inline: true },
      { name: '🧾 Tổng đơn ghi nhận', value: `**\`${Math.max(wallet.orderCount, history.length)}\`** đơn`, inline: true },
      { name: '👑 Hạng Buyer hiện tại', value: tierDisplay, inline: false },
      { name: '📈 Tiến độ nâng hạng', value: progressText, inline: false },
      { name: '🛍️ Dịch vụ đã sử dụng', value: serviceLines.slice(0, 1020), inline: false },
      { name: '🧑‍💼 Staff phụ trách / nhận đơn', value: staffLines.slice(0, 1020), inline: false },
      { name: '📜 Đơn hàng gần nhất', value: recentLines.slice(0, 1020), inline: false }
    )
    .setFooter({ text: 'Đơn vị tiền tệ dịch vụ: vnđ • Role Buyer được tự động nâng cấp theo mốc chi tiêu' })
    .setTimestamp();
}

function buildBuyerTiersEmbed(guild, guildId) {
  const configMap = getTierRolesConfig(guildId);
  const tierLines = BUYER_TIERS.map((t) => {
    const role = guild ? resolveTierRoleInGuild(guild, t, configMap[t.id]) : null;
    const roleText = role ? `<@&${role.id}>` : `**${t.name}** _(chưa liên kết role)_`;
    return `**${t.rank}.** ${t.emoji} ${roleText} — **\`${formatVndShort(t.minVnd)}\`** (\`${formatVndCurrency(t.minVnd)}\`)`;
  }).join('\n');

  const top = getTopVndBuyers(guildId, 8);
  const topLines = top.length
    ? top.map((w, i) => {
        const tier = getTierForAmount(w.balanceVnd);
        const badge = tier ? `${tier.emoji} ${tier.name}` : 'Thành viên';
        return `${i + 1}. <@${w.userId}> — **\`${formatVndCurrency(w.balanceVnd)}\`** · ${badge}`;
      }).join('\n')
    : '_Chưa có khách hàng nào tích luỹ vnđ._';

  return new EmbedBuilder()
    .setColor(0xa855f7)
    .setTitle('👑 Bảng Xếp Hạng & Mốc Role Buyer (vnđ)')
    .setDescription(
      'Khi sử dụng dịch vụ tại server, số tiền chi tiêu sẽ tự động cộng vào **số dư ảo (vnđ)** và **tự động cấp Role Buyer** tương ứng theo thứ tự bên dưới:\n\n' +
      tierLines
    )
    .addFields({ name: '🏆 Top Khách Hàng VIP', value: topLines, inline: false })
    .setFooter({ text: 'Dùng /store my-stats để xem chi tiết số dư vnđ, dịch vụ & staff phục vụ của bạn' })
    .setTimestamp();
}

module.exports = {
  BUYER_TIERS,
  formatVndCurrency,
  formatVndShort,
  getTierForAmount,
  getNextTier,
  getTierById,
  buildProgressBar,
  ensureVndWallet,
  getVndWallet,
  addVnd,
  deductVnd,
  setVndBalance,
  getVndLedger,
  getTopVndBuyers,
  getTierRolesConfig,
  setTierRole,
  resolveTierRoleInGuild,
  syncBuyerRoles,
  getCustomerServiceStats,
  buildCustomerStatsEmbed,
  buildBuyerTiersEmbed
};
