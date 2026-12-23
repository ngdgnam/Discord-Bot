'use strict';

/**
 * GZW Gia Phả & Tương Tác Xã Hội (Family Tree, Adoption, Relationships & Social Actions)
 * Bản quyền thuộc về HQMT • GZW Team
 */

const db = require('../database/db');
const { renderSvgToPng } = require('./gzwCasinoVisuals');

function triggerEarlyBackup() {
  try {
    const backup = require('../monitor/backup');
    if (typeof backup.scheduleEarlyBackup === 'function') backup.scheduleEarlyBackup();
  } catch { /* bỏ qua */ }
}

db.exec(`
  CREATE TABLE IF NOT EXISTS gzw_family_edges (
    guildId TEXT NOT NULL,
    parentId TEXT NOT NULL,
    childId TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, parentId, childId)
  );
  CREATE TABLE IF NOT EXISTS gzw_family_tree_style (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    theme TEXT NOT NULL DEFAULT 'obsidian',
    motto TEXT NOT NULL DEFAULT '',
    updatedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId)
  );
  CREATE TABLE IF NOT EXISTS gzw_family_guild_settings (
    guildId TEXT PRIMARY KEY,
    guildSpecificFamilies INTEGER NOT NULL DEFAULT 1,
    simulationGifs INTEGER NOT NULL DEFAULT 1,
    updatedAt INTEGER NOT NULL
  );
`);

const TREE_THEMES = {
  obsidian: { name: '🌌 Obsidian Kosmos', bg1: '#0b1020', bg2: '#1b1438', accent: '#818cf8', card: '#111827', text: '#f8fafc' },
  sakura: { name: '🌸 Hoa Anh Đào', bg1: '#230d1d', bg2: '#3f1530', accent: '#f472b6', card: '#2c1226', text: '#fdf2f8' },
  royal: { name: '👑 Hoàng Kim GZW', bg1: '#1a1408', bg2: '#33250c', accent: '#fbbf24', card: '#221a0b', text: '#fefce8' },
  emerald: { name: '🌿 Rừng Ngọc Bích', bg1: '#071b16', bg2: '#0f362c', accent: '#34d399', card: '#0b251e', text: '#ecfdf5' },
  crimson: { name: '🔥 Huyết Nguyệt', bg1: '#1f090d', bg2: '#3d1118', accent: '#fb7185', card: '#2a0d12', text: '#fff1f2' }
};

const FAMILY_ACTIONS = {
  hug: { label: 'Ôm', emoji: '🤗', text: 'đã ôm thật chặt', color: 0xf472b6, gif: 'https://media.giphy.com/media/l2QDM9Jnim1YVILXa/giphy.gif' },
  kiss: { label: 'Hôn', emoji: '💋', text: 'đã trao nụ hôn ngọt ngào cho', color: 0xec4899, gif: 'https://media.giphy.com/media/G3va31oEEnIkM/giphy.gif' },
  bite: { label: 'Cắn nhẹ', emoji: '😈', text: 'đã cắn yêu một phát vào', color: 0xa855f7, gif: 'https://media.giphy.com/media/108M7gCS1JSoO4/giphy.gif' },
  punch: { label: 'Đấm', emoji: '👊', text: 'đã tung cú đấm trời giáng vào', color: 0xef4444, gif: 'https://media.giphy.com/media/arbHBoiUWUgmc/giphy.gif' },
  slap: { label: 'Tát', emoji: '👋', text: 'đã tặng một cú tát tỉnh táo cho', color: 0xf97316, gif: 'https://media.giphy.com/media/Gf3AUz3eBNbTW/giphy.gif' },
  stab: { label: 'Chọc kiếm', emoji: '🗡️', text: 'đã chọc kiếm troll cực mạnh vào', color: 0xdc2626, gif: 'https://media.giphy.com/media/3o7TKz2eMXx7dn95FS/giphy.gif' }
};

function getGuildSettings(guildId) {
  const row = db.prepare('SELECT * FROM gzw_family_guild_settings WHERE guildId = ?').get(guildId);
  if (!row) {
    return { guildId, guildSpecificFamilies: true, simulationGifs: true };
  }
  return {
    guildId,
    guildSpecificFamilies: Boolean(row.guildSpecificFamilies),
    simulationGifs: Boolean(row.simulationGifs)
  };
}

function updateGuildSettings(guildId, { guildSpecificFamilies, simulationGifs }) {
  const cur = getGuildSettings(guildId);
  const nextSpec = typeof guildSpecificFamilies === 'boolean' ? guildSpecificFamilies : cur.guildSpecificFamilies;
  const nextGifs = typeof simulationGifs === 'boolean' ? simulationGifs : cur.simulationGifs;
  db.prepare(`
    INSERT INTO gzw_family_guild_settings (guildId, guildSpecificFamilies, simulationGifs, updatedAt)
    VALUES (?, ?, ?, ?)
    ON CONFLICT (guildId) DO UPDATE SET
      guildSpecificFamilies = excluded.guildSpecificFamilies,
      simulationGifs = excluded.simulationGifs,
      updatedAt = excluded.updatedAt
  `).run(guildId, nextSpec ? 1 : 0, nextGifs ? 1 : 0, Date.now());
  triggerEarlyBackup();
  return getGuildSettings(guildId);
}

function scopeKey(guildId) {
  const cfg = getGuildSettings(guildId);
  return cfg.guildSpecificFamilies ? guildId : 'GLOBAL';
}

function getTreeStyle(guildId, userId) {
  const row = db.prepare('SELECT * FROM gzw_family_tree_style WHERE guildId = ? AND userId = ?').get(scopeKey(guildId), userId);
  const themeKey = row && TREE_THEMES[row.theme] ? row.theme : 'obsidian';
  return {
    theme: themeKey,
    themeMeta: TREE_THEMES[themeKey],
    motto: row?.motto || 'Gia tộc đoàn kết — HQMT • GZW Team'
  };
}

function setTreeStyle(guildId, userId, { theme, motto }) {
  const cur = getTreeStyle(guildId, userId);
  const nextTheme = theme && TREE_THEMES[theme] ? theme : cur.theme;
  const nextMotto = typeof motto === 'string' && motto.trim() ? motto.trim().slice(0, 80) : cur.motto;
  db.prepare(`
    INSERT INTO gzw_family_tree_style (guildId, userId, theme, motto, updatedAt)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (guildId, userId) DO UPDATE SET
      theme = excluded.theme,
      motto = excluded.motto,
      updatedAt = excluded.updatedAt
  `).run(scopeKey(guildId), userId, nextTheme, nextMotto, Date.now());
  triggerEarlyBackup();
  return getTreeStyle(guildId, userId);
}

function getParents(guildId, userId) {
  return db.prepare('SELECT parentId FROM gzw_family_edges WHERE guildId = ? AND childId = ? ORDER BY createdAt ASC')
    .all(scopeKey(guildId), userId).map((r) => r.parentId);
}

function getChildren(guildId, userId) {
  return db.prepare('SELECT childId FROM gzw_family_edges WHERE guildId = ? AND parentId = ? ORDER BY createdAt ASC')
    .all(scopeKey(guildId), userId).map((r) => r.childId);
}

function getPartners(guildId, userId) {
  try {
    const love = require('./love');
    const marriage = love.getActiveMarriage(guildId, userId);
    if (!marriage) return [];
    const partnerId = marriage.userA === userId ? marriage.userB : marriage.userA;
    return [partnerId];
  } catch {
    return [];
  }
}

function getSiblings(guildId, userId) {
  const parents = getParents(guildId, userId);
  const sibs = new Set();
  for (const p of parents) {
    for (const c of getChildren(guildId, p)) {
      if (c !== userId) sibs.add(c);
    }
  }
  return [...sibs];
}

function adoptChild(guildId, parentId, childId) {
  if (parentId === childId) return { ok: false, error: 'SELF' };
  const key = scopeKey(guildId);
  const existing = db.prepare('SELECT 1 FROM gzw_family_edges WHERE guildId = ? AND parentId = ? AND childId = ?').get(key, parentId, childId);
  if (existing) return { ok: false, error: 'ALREADY_ADOPTED' };
  const reverse = db.prepare('SELECT 1 FROM gzw_family_edges WHERE guildId = ? AND parentId = ? AND childId = ?').get(key, childId, parentId);
  if (reverse) return { ok: false, error: 'IS_PARENT' };

  const curChildren = getChildren(guildId, parentId);
  if (curChildren.length >= 12) return { ok: false, error: 'MAX_CHILDREN' };
  const curParents = getParents(guildId, childId);
  if (curParents.length >= 2) return { ok: false, error: 'MAX_PARENTS' };

  db.prepare('INSERT INTO gzw_family_edges (guildId, parentId, childId, createdAt) VALUES (?, ?, ?, ?)')
    .run(key, parentId, childId, Date.now());
  triggerEarlyBackup();
  return { ok: true };
}

function disownChild(guildId, parentId, childId) {
  const info = db.prepare('DELETE FROM gzw_family_edges WHERE guildId = ? AND parentId = ? AND childId = ?')
    .run(scopeKey(guildId), parentId, childId);
  if (info.changes > 0) triggerEarlyBackup();
  return info.changes > 0;
}

function disownAllChildren(guildId, parentId) {
  const info = db.prepare('DELETE FROM gzw_family_edges WHERE guildId = ? AND parentId = ?')
    .run(scopeKey(guildId), parentId);
  if (info.changes > 0) triggerEarlyBackup();
  return info.changes;
}

function runawayFromParents(guildId, childId) {
  const info = db.prepare('DELETE FROM gzw_family_edges WHERE guildId = ? AND childId = ?')
    .run(scopeKey(guildId), childId);
  if (info.changes > 0) triggerEarlyBackup();
  return info.changes;
}

function abandonFamily(guildId, userId) {
  const key = scopeKey(guildId);
  const info = db.prepare('DELETE FROM gzw_family_edges WHERE guildId = ? AND (parentId = ? OR childId = ?)')
    .run(key, userId, userId);
  if (info.changes > 0) triggerEarlyBackup();
  return info.changes;
}

function getRelationship(guildId, userA, userB) {
  if (userA === userB) return { label: 'Chính bản thân bạn', distance: 0, path: [] };
  const partnersA = getPartners(guildId, userA);
  if (partnersA.includes(userB)) return { label: '💍 Vợ / Chồng (Mái Ấm GZW)', distance: 1, path: ['partner'] };

  const parentsA = getParents(guildId, userA);
  if (parentsA.includes(userB)) return { label: '👨‍👩‍👧 Cha / Mẹ của bạn', distance: 1, path: ['parent'] };

  const childrenA = getChildren(guildId, userA);
  if (childrenA.includes(userB)) return { label: '🧒 Con nuôi của bạn', distance: 1, path: ['child'] };

  const sibsA = getSiblings(guildId, userA);
  if (sibsA.includes(userB)) return { label: '🤝 Anh / Chị / Em trong nhà', distance: 2, path: ['sibling'] };

  // BFS tìm quan hệ họ hàng trong gia phả (tối đa 5 bậc)
  const visited = new Set([userA]);
  const queue = [{ id: userA, depth: 0 }];
  while (queue.length) {
    const { id, depth } = queue.shift();
    if (depth >= 5) continue;
    const neighbors = [
      ...getParents(guildId, id),
      ...getChildren(guildId, id),
      ...getPartners(guildId, id)
    ];
    for (const nb of neighbors) {
      if (nb === userB) {
        const d = depth + 1;
        return { label: `🌳 Họ hàng trong gia phả (cách ${d} bậc)`, distance: d, path: [] };
      }
      if (!visited.has(nb)) {
        visited.add(nb);
        queue.push({ id: nb, depth: depth + 1 });
      }
    }
  }
  return { label: '✨ Chưa có quan hệ gia phả', distance: -1, path: [] };
}

function getFullFamilySnapshot(guildId, userId) {
  const parents = getParents(guildId, userId);
  const partners = getPartners(guildId, userId);
  const siblings = getSiblings(guildId, userId);
  const children = getChildren(guildId, userId);
  const grandChildren = new Set();
  for (const c of children) {
    for (const gc of getChildren(guildId, c)) {
      if (gc !== userId) grandChildren.add(gc);
    }
  }
  const inLaws = new Set();
  for (const p of partners) {
    for (const par of getParents(guildId, p)) inLaws.add(par);
    for (const ch of getChildren(guildId, p)) {
      if (!children.includes(ch) && ch !== userId) inLaws.add(ch);
    }
  }
  return {
    parents,
    partners,
    siblings,
    children,
    grandChildren: [...grandChildren],
    nonBloodRelatives: [...inLaws]
  };
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function renderFamilyTreePng({ rootName, style, parentsNames, partnerNames, siblingNames, childNames }) {
  const W = 860;
  const H = 480;
  const t = style.themeMeta || TREE_THEMES.obsidian;
  const FONT = 'Segoe UI, DejaVu Sans, Liberation Sans, Arial, sans-serif';

  const drawBox = (x, y, w, h, label, roleTag, highlight = false) => `
    <g transform="translate(${x}, ${y})">
      <rect width="${w}" height="${h}" rx="12" fill="${t.card}" stroke="${highlight ? t.accent : 'rgba(255,255,255,0.2)'}" stroke-width="${highlight ? 2.6 : 1.5}"/>
      <text x="${w / 2}" y="22" text-anchor="middle" font-family="${FONT}" font-size="11" font-weight="700" fill="${t.accent}">${esc(roleTag)}</text>
      <text x="${w / 2}" y="44" text-anchor="middle" font-family="${FONT}" font-size="14" font-weight="800" fill="${t.text}">${esc(String(label).slice(0, 18))}</text>
    </g>
  `;

  const pList = parentsNames.length ? parentsNames.slice(0, 2) : ['Chưa có'];
  const cList = childNames.length ? childNames.slice(0, 4) : ['Chưa có con nuôi'];
  const partnerLabel = partnerNames.length ? partnerNames[0] : 'Độc thân';

  let nodes = '';
  // Parents row (y = 104)
  const pStartX = (W - (pList.length * 200 + (pList.length - 1) * 24)) / 2;
  pList.forEach((name, idx) => {
    const x = pStartX + idx * 224;
    nodes += `<line x1="${x + 100}" y1="164" x2="${W / 2 - 110}" y2="218" stroke="${t.accent}" stroke-width="2" opacity="0.6"/>`;
    nodes += drawBox(x, 104, 200, 60, name, 'CHA / MẸ');
  });

  // Root & Partner row (y = 218)
  nodes += drawBox(W / 2 - 220, 218, 210, 64, rootName, 'TRUNG TÂM GIA PHẢ', true);
  nodes += `<line x1="${W / 2 - 10}" y1="250" x2="${W / 2 + 26}" y2="250" stroke="${t.accent}" stroke-width="3" stroke-dasharray="5 4"/>`;
  nodes += drawBox(W / 2 + 26, 218, 200, 64, partnerLabel, '💍 BẠN ĐỜI');

  // Children row (y = 338)
  const cw = 180;
  const gap = 18;
  const cStartX = (W - (cList.length * cw + (cList.length - 1) * gap)) / 2;
  cList.forEach((name, idx) => {
    const x = cStartX + idx * (cw + gap);
    nodes += `<line x1="${W / 2 - 115}" y1="282" x2="${x + cw / 2}" y2="338" stroke="${t.accent}" stroke-width="2" opacity="0.6"/>`;
    nodes += drawBox(x, 338, cw, 60, name, 'CON NUÔI');
  });

  const sibText = siblingNames.length ? `Anh/Chị/Em: ${siblingNames.slice(0, 4).join(', ')}` : 'Anh/Chị/Em: Chưa có';

  const svg = `
  <svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs>
      <linearGradient id="fbg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${t.bg1}"/>
        <stop offset="100%" stop-color="${t.bg2}"/>
      </linearGradient>
    </defs>
    <rect width="${W}" height="${H}" rx="20" fill="url(#fbg)"/>
    <rect x="14" y="14" width="${W - 28}" height="${H - 28}" rx="15" fill="none" stroke="${t.accent}" stroke-width="2" opacity="0.7"/>
    <text x="${W / 2}" y="52" text-anchor="middle" font-family="${FONT}" font-size="26" font-weight="900" letter-spacing="1.5" fill="${t.text}">🌳 GIA PHẢ GZW — ${esc(rootName.toUpperCase())}</text>
    <text x="${W / 2}" y="76" text-anchor="middle" font-family="${FONT}" font-size="13" font-weight="600" fill="${t.accent}">${esc(style.motto)}</text>
    ${nodes}
    <text x="${W / 2}" y="428" text-anchor="middle" font-family="${FONT}" font-size="13" font-weight="700" fill="${t.text}" opacity="0.85">${esc(sibText)}</text>
    <text x="${W / 2}" y="452" text-anchor="middle" font-family="${FONT}" font-size="11" font-weight="700" fill="${t.accent}" opacity="0.8">GZW FAMILY TREE • BẢN QUYỀN THUỘC VỀ HQMT • GZW TEAM</text>
  </svg>`;

  return renderSvgToPng(svg, W);
}

module.exports = {
  TREE_THEMES,
  FAMILY_ACTIONS,
  getGuildSettings,
  updateGuildSettings,
  getTreeStyle,
  setTreeStyle,
  getParents,
  getChildren,
  getPartners,
  getSiblings,
  adoptChild,
  disownChild,
  disownAllChildren,
  runawayFromParents,
  abandonFamily,
  getRelationship,
  getFullFamilySnapshot,
  renderFamilyTreePng
};
