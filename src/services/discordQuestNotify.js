'use strict';

const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const db = require('../database/db');
const { GZW_COLORS, gzwEmbed } = require('./theme');

const CHECK_INTERVAL_MS = 10 * 60_000; // Quét tự động mỗi 10 phút để cập nhật Quest mới nhanh nhất
const QUEST_HOME_URL = 'https://discord.com/quest-home';
const ONE_YEAR_MS = 365 * 24 * 60 * 60_000;

// Nguồn API Discord Quests thời gian thực (ưu tiên API công khai cập nhật liên tục, có fallback GitHub)
const DISCORDQUEST_API_BASE = (process.env.QUEST_API_BASE || 'https://api.discordquest.com/api').replace(/\/+$/, '');
const QUEST_FEED_URLS = [
  ...(process.env.QUEST_FEED_URL ? [String(process.env.QUEST_FEED_URL).trim()] : []),
  `${DISCORDQUEST_API_BASE}/quests`,
  'https://raw.githubusercontent.com/lucifer-reborn/All-Discord-Quests/main/quests.json',
  'https://cdn.jsdelivr.net/gh/lucifer-reborn/All-Discord-Quests@main/quests.json'
];
const QUEST_REGIONS_URL = `${DISCORDQUEST_API_BASE}/regions`;

let schedulerTimer = null;
let cachedQuests = [];
let lastFeedFetchAt = 0;

function getSettings(guildId) {
  const row = db.prepare('SELECT * FROM discord_quest_notify_settings WHERE guildId = ?').get(guildId);
  if (row) return row;
  return {
    guildId,
    enabled: 0,
    channelId: null,
    roleId: null,
    lastCheckedAt: 0,
    updatedAt: 0
  };
}

function saveSettings(guildId, patch) {
  const cur = getSettings(guildId);
  const next = {
    ...cur,
    ...patch,
    guildId,
    updatedAt: Date.now()
  };
  db.prepare(`
    INSERT INTO discord_quest_notify_settings (guildId, enabled, channelId, roleId, lastCheckedAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(guildId) DO UPDATE SET
      enabled = excluded.enabled,
      channelId = excluded.channelId,
      roleId = excluded.roleId,
      lastCheckedAt = excluded.lastCheckedAt,
      updatedAt = excluded.updatedAt
  `).run(
    next.guildId,
    next.enabled ? 1 : 0,
    next.channelId || null,
    next.roleId || null,
    next.lastCheckedAt || 0,
    next.updatedAt
  );
  return next;
}

function normalizeTitleKey(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\bquest\b/gi, '')
    .replace(/[^a-z0-9\u00C0-\u024F\u1E00-\u1EFF]+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isQuestSent(guildId, questId, title = '') {
  const byId = db.prepare('SELECT 1 FROM discord_quest_notify_sent WHERE guildId = ? AND questId = ?')
    .get(guildId, String(questId));
  if (byId) return true;

  // Chống gửi trùng các Quest đã gửi trước đó bằng ID backfill (chỉ so nếu gửi trong vòng 21 ngày gần nhất)
  const norm = normalizeTitleKey(title);
  if (norm && norm.length >= 4) {
    const cutoff = Date.now() - 21 * 24 * 60 * 60_000;
    const recent = db.prepare('SELECT title FROM discord_quest_notify_sent WHERE guildId = ? AND sentAt >= ?')
      .all(guildId, cutoff);
    for (const r of recent) {
      if (normalizeTitleKey(r.title) === norm) return true;
    }
  }
  return false;
}

function markQuestSent(guildId, questId, title = '') {
  db.prepare(`
    INSERT OR IGNORE INTO discord_quest_notify_sent (guildId, questId, title, sentAt)
    VALUES (?, ?, ?, ?)
  `).run(guildId, String(questId), String(title || '').slice(0, 140), Date.now());
}

function countSentQuests(guildId) {
  return db.prepare('SELECT COUNT(*) AS cnt FROM discord_quest_notify_sent WHERE guildId = ?').get(guildId)?.cnt || 0;
}

function formatTaskLabel(taskName, targetSeconds) {
  const secs = Number(targetSeconds) || 0;
  const timeLabel = secs >= 60
    ? `${Math.max(1, Math.round(secs / 60))} phút`
    : (secs > 0 ? `${secs} giây` : null);
  const map = {
    WATCH_VIDEO: timeLabel ? `Xem video quảng bá (${timeLabel})` : 'Xem video quảng bá trên Discord',
    WATCH_VIDEO_ON_MOBILE: timeLabel ? `Xem video trên điện thoại (${timeLabel})` : 'Xem video trên Discord Mobile',
    PLAY_ON_DESKTOP: timeLabel ? `Chơi game trên PC (${timeLabel})` : 'Chơi game trên PC',
    PLAY_ON_XBOX: timeLabel ? `Chơi game trên Xbox (${timeLabel})` : 'Chơi game trên Xbox',
    PLAY_ON_PLAYSTATION: timeLabel ? `Chơi game trên PlayStation (${timeLabel})` : 'Chơi game trên PlayStation',
    STREAM_ON_DESKTOP: timeLabel ? `Stream game trong Voice (${timeLabel})` : 'Stream game cho bạn bè xem',
    PLAY_ACTIVITY: timeLabel ? `Chơi Discord Activity (${timeLabel})` : 'Chơi Discord Activity',
    ACHIEVEMENT_IN_ACTIVITY: 'Hoàn thành mốc thành tích trong Activity',
    ACHIEVEMENT_IN_GAME: 'Hoàn thành mục tiêu trong game'
  };
  return map[taskName] || (timeLabel ? `Hoàn thành nhiệm vụ (${timeLabel})` : 'Xem chi tiết trong Discord Quests');
}

function buildAssetUrl(questId, assetHash) {
  if (!assetHash || typeof assetHash !== 'string') return null;
  if (/^https?:\/\//i.test(assetHash)) return assetHash;
  const clean = assetHash.replace(/^\/+/, '');
  // Bỏ qua file .webm/.mp4 vì Embed image chỉ hiển thị ảnh tĩnh/GIF
  if (/\.(webm|mp4)$/i.test(clean)) return null;
  return `https://cdn.discordapp.com/quests/${questId}/${clean}`;
}

function isRegionEligibleForVn(regionEntry) {
  if (!regionEntry || typeof regionEntry !== 'object') return true;
  const inc = Array.isArray(regionEntry.regions?.include) ? regionEntry.regions.include : [];
  const exc = Array.isArray(regionEntry.regions?.exclude) ? regionEntry.regions.exclude : [];
  if (exc.includes('VN')) return false;
  if (regionEntry.is_global || inc.length === 0) return true;
  return inc.includes('VN');
}

/**
 * Chuẩn hoá dữ liệu từ nhiều định dạng Discord Quest JSON khác nhau về cùng 1 cấu trúc thống nhất.
 */
function normalizeQuestEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const cfg = raw.config || raw;
  const id = String(raw.id || cfg.id || '').trim();
  if (!id) return null;

  const messages = cfg.messages || {};
  const app = cfg.application || {};
  const assets = cfg.assets || {};
  const title = messages.quest_name || raw.title || raw.name || app.name || `Discord Quest #${id}`;
  const gameTitle = messages.game_title || app.name || raw.game || 'Discord';
  const publisher = messages.game_publisher || raw.publisher || '';

  const startsAt = Date.parse(cfg.starts_at || raw.starts_at || raw.startsAt || '') || 0;
  const expiresAt = Date.parse(cfg.expires_at || raw.expires_at || raw.expiresAt || '') || 0;

  // Phần thưởng (hỗ trợ cả rewards_config v2 lẫn rewards v1)
  const rewardsList = cfg.rewards_config?.rewards || cfg.rewards || raw.rewards || [];
  let rewardText = raw.reward || '';
  if (!rewardText && Array.isArray(rewardsList) && rewardsList.length) {
    const parts = rewardsList.map((r) => {
      if (r?.orb_quantity) return `${Number(r.orb_quantity).toLocaleString('vi-VN')} Discord Orbs`;
      if (r?.messages?.name_with_article) return r.messages.name_with_article;
      if (r?.messages?.name) return r.messages.name;
      if (r?.name) return r.name;
      return null;
    }).filter(Boolean);
    rewardText = parts.join(' + ');
  }
  if (!rewardText) rewardText = 'Phần thưởng độc quyền từ Discord (Orbs / Avatar Decoration / In-Game Item)';

  // Nhiệm vụ yêu cầu
  const taskCfg = cfg.task_config_v2?.tasks || cfg.task_config?.tasks || raw.tasks || {};
  let taskSummary = raw.task || '';
  if (!taskSummary && taskCfg && typeof taskCfg === 'object') {
    const entries = Object.entries(taskCfg);
    if (entries.length) {
      taskSummary = entries
        .slice(0, 2)
        .map(([k, v]) => formatTaskLabel(k, v?.target))
        .join(' hoặc ');
    }
  }
  if (!taskSummary) taskSummary = 'Mở mục Khám phá → Quests trên Discord để nhận & hoàn thành';

  const bannerUrl = buildAssetUrl(id, assets.hero || assets.quest_bar_hero || raw.bannerUrl || raw.image);
  const iconUrl = buildAssetUrl(id, assets.game_tile || assets.logotype || raw.iconUrl);

  return {
    id,
    title: String(title).slice(0, 200),
    gameTitle: String(gameTitle).slice(0, 120),
    publisher: String(publisher).slice(0, 100),
    rewardText: String(rewardText).slice(0, 240),
    taskSummary: String(taskSummary).slice(0, 240),
    startsAt,
    expiresAt,
    bannerUrl,
    iconUrl,
    questUrl: `https://discord.com/quests/${id}`
  };
}

async function fetchRegionMap() {
  const map = new Map();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    const res = await fetch(QUEST_REGIONS_URL, {
      headers: { 'User-Agent': 'GZW-Discord-Bot/3.0', Accept: 'application/json' },
      signal: controller.signal
    });
    clearTimeout(timer);
    if (!res.ok) return map;
    const json = await res.json();
    const list = Array.isArray(json?.quests) ? json.quests : (Array.isArray(json) ? json : []);
    for (const item of list) {
      if (item && item.id != null) map.set(String(item.id), item);
    }
  } catch { /* bỏ qua nếu không lấy được regions */ }
  return map;
}

/**
 * Tải danh sách Discord Quests đang hoạt động thời gian thực (cache 4 phút tránh gọi lặp quá nhanh).
 */
async function fetchActiveDiscordQuests({ force = false } = {}) {
  const now = Date.now();
  if (!force && cachedQuests.length && now - lastFeedFetchAt < 4 * 60_000) {
    return cachedQuests.filter((q) => !q.expiresAt || q.expiresAt > now);
  }

  const regionMap = await fetchRegionMap();

  for (const url of QUEST_FEED_URLS) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 14_000);
      const res = await fetch(url, {
        headers: { 'User-Agent': 'GZW-Discord-Bot/3.0', Accept: 'application/json' },
        signal: controller.signal
      });
      clearTimeout(timer);
      if (!res.ok) continue;
      const json = await res.json();
      const rawList = Array.isArray(json)
        ? json
        : (Array.isArray(json?.quests) ? json.quests : Object.values(json || {}));

      const filtered = [];
      const seenCampaign = new Set();
      for (const raw of rawList) {
        const q = normalizeQuestEntry(raw);
        if (!q) continue;
        // Bỏ quest đã hết hạn, chưa bắt đầu hoặc quest test nội bộ của Discord (hết hạn > 1 năm như 2030)
        if (!q.expiresAt || q.expiresAt <= now) continue;
        if (q.startsAt && q.startsAt > now) continue;
        if (q.expiresAt - now > ONE_YEAR_MS) continue;
        // Lọc theo vùng Việt Nam / Global (tránh spam bản dịch Ba Lan/Nhật/Tây Ban Nha riêng khu vực khác)
        const reg = regionMap.get(q.id);
        if (reg && !isRegionEligibleForVn(reg)) continue;

        const dedupeKey = `${normalizeTitleKey(q.title)}::${q.rewardText.toLowerCase()}`;
        if (seenCampaign.has(dedupeKey)) continue;
        seenCampaign.add(dedupeKey);
        filtered.push(q);
      }

      filtered.sort((a, b) => (b.startsAt || 0) - (a.startsAt || 0));
      if (filtered.length) {
        cachedQuests = filtered;
        lastFeedFetchAt = now;
        return filtered;
      }
    } catch { /* thử nguồn dự phòng tiếp theo */ }
  }

  return cachedQuests.filter((q) => !q.expiresAt || q.expiresAt > now);
}

function buildQuestNotificationPayload(client, guild, quest, { roleId = null, isTest = false } = {}) {
  const deadlineText = quest.expiresAt
    ? `<t:${Math.floor(quest.expiresAt / 1000)}:F> (<t:${Math.floor(quest.expiresAt / 1000)}:R>)`
    : 'Xem thời hạn trực tiếp trên Discord';

  const embed = gzwEmbed(client, {
    color: 0x5865f2,
    section: isTest ? 'Discord Quest Alert • Bản Thử Nghiệm' : 'Discord Quest Alert • Nhiệm Vụ Mới',
    title: `🎯 ${quest.title}`,
    url: quest.questUrl || QUEST_HOME_URL,
    description: [
      `> ✨ Một **Discord Quest** mới đang mở! Hoàn thành nhanh để nhận thưởng miễn phí trực tiếp từ Discord.`,
      '┄・✦────────── ⇌ •• ⇌ ──────────・✦・┄'
    ].join('\n'),
    fields: [
      { name: '🎮 Trò chơi / Ứng dụng', value: `**${quest.gameTitle}**${quest.publisher ? ` *(${quest.publisher})*` : ''}`, inline: true },
      { name: '🎁 Phần thưởng', value: quest.rewardText, inline: true },
      { name: '📋 Yêu cầu thực hiện', value: quest.taskSummary, inline: false },
      { name: '⏳ Hạn kết thúc', value: deadlineText, inline: false }
    ],
    thumbnail: quest.iconUrl || guild?.iconURL?.({ size: 256 }) || true,
    image: quest.bannerUrl || null,
    footer: `GZW Discord Quest Alert • ${guild?.name || 'GZW Community'} • HQMT • GZW Team`
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel('Mở Discord Quests')
      .setEmoji('🎯')
      .setStyle(ButtonStyle.Link)
      .setURL(quest.questUrl || QUEST_HOME_URL),
    new ButtonBuilder()
      .setLabel('Kho Quests')
      .setEmoji('🧭')
      .setStyle(ButtonStyle.Link)
      .setURL(QUEST_HOME_URL),
    new ButtonBuilder()
      .setCustomId('gzw_qnotify_guide')
      .setLabel('Cách nhận thưởng')
      .setEmoji('💡')
      .setStyle(ButtonStyle.Secondary)
  );

  const content = roleId ? `🔔 <@&${roleId}> có **Discord Quest** mới vừa ra mắt!` : undefined;
  return {
    content,
    embeds: [embed],
    components: [row],
    allowedMentions: roleId ? { roles: [roleId] } : { parse: [] }
  };
}

/**
 * Quét & đẩy các Discord Quest mới cho 1 server (tự động gửi các Quest mới nhất, chống spam).
 */
async function checkAndNotifyGuild(client, guildId, { forceFeed = false, maxPerRun = 10 } = {}) {
  const settings = getSettings(guildId);
  if (!settings.enabled || !settings.channelId) return { sent: 0, totalActive: 0 };

  const guild = client.guilds.cache.get(guildId);
  if (!guild) return { sent: 0, totalActive: 0 };

  const channel = guild.channels.cache.get(settings.channelId)
    || await guild.channels.fetch(settings.channelId).catch(() => null);
  if (!channel || !channel.isTextBased()) return { sent: 0, totalActive: 0 };

  const active = await fetchActiveDiscordQuests({ force: forceFeed });
  saveSettings(guildId, { lastCheckedAt: Date.now() });

  const unseen = active.filter((q) => !isQuestSent(guildId, q.id, q.title));
  const toSend = unseen.slice(0, maxPerRun);
  let sent = 0;

  for (const quest of toSend) {
    const ok = await channel.send(buildQuestNotificationPayload(client, guild, quest, { roleId: settings.roleId }))
      .then(() => true)
      .catch(() => false);
    if (ok) {
      markQuestSent(guildId, quest.id, quest.title);
      sent += 1;
      if (toSend.length > 1) {
        await new Promise((r) => setTimeout(r, 900));
      }
    }
  }

  return { sent, totalActive: active.length, unseenCount: unseen.length };
}

async function runCheckAllGuilds(client) {
  const rows = db.prepare('SELECT guildId FROM discord_quest_notify_settings WHERE enabled = 1 AND channelId IS NOT NULL').all();
  if (!rows.length) return;
  await fetchActiveDiscordQuests({ force: true }).catch(() => {});
  for (const r of rows) {
    await checkAndNotifyGuild(client, r.guildId, { forceFeed: false, maxPerRun: 8 }).catch(() => {});
  }
}

function startScheduler(client) {
  if (schedulerTimer) clearInterval(schedulerTimer);
  // Quét lần đầu sau 20 giây khi bot ổn định, sau đó lặp tự động mỗi 10 phút
  setTimeout(() => runCheckAllGuilds(client).catch(() => {}), 20_000).unref();
  schedulerTimer = setInterval(() => {
    runCheckAllGuilds(client).catch(() => {});
  }, CHECK_INTERVAL_MS);
  if (typeof schedulerTimer.unref === 'function') schedulerTimer.unref();
}

async function handleGuideButton(interaction, client) {
  if (interaction.customId !== 'gzw_qnotify_guide') return false;
  await interaction.reply({
    embeds: [gzwEmbed(client, {
      color: GZW_COLORS.info,
      section: 'GZW Discord Quest Alert',
      title: '💡 Hướng Dẫn Nhận Thưởng Discord Quest',
      description: [
        '**Bước 1:** Bấm nút **🎯 Mở Discord Quests** ngay dưới thông báo (hoặc mở **Khám phá → Quests** trong Discord).',
        '**Bước 2:** Bấm **Accept Quest (Nhận nhiệm vụ)** trước khi xem video hoặc chơi game.',
        '**Bước 3:** Hoàn thành đủ thời lượng yêu cầu (xem video / chơi game / stream voice) rồi bấm **Claim Reward** để nhận **Orbs**, **Avatar Decoration** hoặc quà in-game hoàn toàn miễn phí!'
      ].join('\n\n')
    })],
    flags: 64
  });
  return true;
}

module.exports = {
  QUEST_HOME_URL,
  getSettings,
  saveSettings,
  countSentQuests,
  fetchActiveDiscordQuests,
  buildQuestNotificationPayload,
  checkAndNotifyGuild,
  startScheduler,
  handleGuideButton
};
