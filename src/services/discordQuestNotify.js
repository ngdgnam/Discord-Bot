'use strict';

const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const db = require('../database/db');
const { GZW_COLORS, gzwEmbed } = require('./theme');

const CHECK_INTERVAL_MS = 15 * 60_000; // Quét tự động mỗi 15 phút
const QUEST_HOME_URL = 'https://discord.com/quest-home';

// Danh sách nguồn feed Discord Quests công khai (tự động fallback nếu 1 nguồn tạm gián đoạn)
const QUEST_FEED_URLS = [
  'https://raw.githubusercontent.com/aamiaa/Discord-Quests/main/quests.json',
  'https://raw.githubusercontent.com/aamiaa/Discord-Quests/master/quests.json',
  'https://cdn.jsdelivr.net/gh/aamiaa/Discord-Quests@main/quests.json'
];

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

function isQuestSent(guildId, questId) {
  return Boolean(
    db.prepare('SELECT 1 FROM discord_quest_notify_sent WHERE guildId = ? AND questId = ?').get(guildId, String(questId))
  );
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
  const mins = targetSeconds ? Math.max(1, Math.round(targetSeconds / 60)) : null;
  const map = {
    WATCH_VIDEO: mins ? `Xem video quảng bá (${mins} phút)` : 'Xem video quảng bá trên Discord',
    WATCH_VIDEO_ON_MOBILE: mins ? `Xem video trên điện thoại (${mins} phút)` : 'Xem video trên Discord Mobile',
    PLAY_ON_DESKTOP: mins ? `Chơi game trên PC (${mins} phút)` : 'Chơi game trên PC',
    PLAY_ON_XBOX: mins ? `Chơi game trên Xbox (${mins} phút)` : 'Chơi game trên Xbox',
    PLAY_ON_PLAYSTATION: mins ? `Chơi game trên PlayStation (${mins} phút)` : 'Chơi game trên PlayStation',
    STREAM_ON_DESKTOP: mins ? `Stream game trong Voice (${mins} phút)` : 'Stream game cho bạn bè xem',
    PLAY_ACTIVITY: mins ? `Chơi Discord Activity (${mins} phút)` : 'Chơi Discord Activity',
    ACHIEVEMENT_IN_ACTIVITY: 'Hoàn thành mốc thành tích trong Activity',
    ACHIEVEMENT_IN_GAME: 'Hoàn thành mục tiêu trong game'
  };
  return map[taskName] || (mins ? `Hoàn thành nhiệm vụ (${mins} phút)` : 'Xem chi tiết trong Discord Quests');
}

function buildAssetUrl(questId, assetHash) {
  if (!assetHash || typeof assetHash !== 'string') return null;
  if (/^https?:\/\//i.test(assetHash)) return assetHash;
  const clean = assetHash.replace(/^\/+/, '');
  return `https://cdn.discordapp.com/quests/${questId}/${clean}`;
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
      if (r?.messages?.name_with_article) return r.messages.name_with_article;
      if (r?.messages?.name) return r.messages.name;
      if (r?.orb_quantity) return `${Number(r.orb_quantity).toLocaleString('vi-VN')} Discord Orbs`;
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

/**
 * Tải danh sách Discord Quests đang hoạt động (cache 5 phút tránh gọi lặp quá nhanh).
 */
async function fetchActiveDiscordQuests({ force = false } = {}) {
  const now = Date.now();
  if (!force && cachedQuests.length && now - lastFeedFetchAt < 5 * 60_000) {
    return cachedQuests.filter((q) => !q.expiresAt || q.expiresAt > now);
  }

  for (const url of QUEST_FEED_URLS) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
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
      const normalized = rawList
        .map(normalizeQuestEntry)
        .filter((q) => q && (!q.expiresAt || q.expiresAt > now));

      normalized.sort((a, b) => (b.startsAt || 0) - (a.startsAt || 0));
      if (normalized.length) {
        cachedQuests = normalized;
        lastFeedFetchAt = now;
        return normalized;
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
 * Quét & đẩy các Discord Quest mới cho 1 server (hoặc tất cả server đã bật).
 */
async function checkAndNotifyGuild(client, guildId, { forceFeed = false, maxPerRun = 3 } = {}) {
  const settings = getSettings(guildId);
  if (!settings.enabled || !settings.channelId) return { sent: 0, totalActive: 0 };

  const guild = client.guilds.cache.get(guildId);
  if (!guild) return { sent: 0, totalActive: 0 };

  const channel = guild.channels.cache.get(settings.channelId)
    || await guild.channels.fetch(settings.channelId).catch(() => null);
  if (!channel || !channel.isTextBased()) return { sent: 0, totalActive: 0 };

  const active = await fetchActiveDiscordQuests({ force: forceFeed });
  saveSettings(guildId, { lastCheckedAt: Date.now() });

  const unseen = active.filter((q) => !isQuestSent(guildId, q.id));
  const toSend = unseen.slice(0, maxPerRun);
  let sent = 0;

  for (const quest of toSend) {
    const ok = await channel.send(buildQuestNotificationPayload(client, guild, quest, { roleId: settings.roleId }))
      .then(() => true)
      .catch(() => false);
    if (ok) {
      markQuestSent(guildId, quest.id, quest.title);
      sent += 1;
    }
  }

  return { sent, totalActive: active.length, unseenCount: unseen.length };
}

async function runCheckAllGuilds(client) {
  const rows = db.prepare('SELECT guildId FROM discord_quest_notify_settings WHERE enabled = 1 AND channelId IS NOT NULL').all();
  if (!rows.length) return;
  await fetchActiveDiscordQuests({ force: true }).catch(() => {});
  for (const r of rows) {
    await checkAndNotifyGuild(client, r.guildId, { forceFeed: false, maxPerRun: 3 }).catch(() => {});
  }
}

function startScheduler(client) {
  if (schedulerTimer) clearInterval(schedulerTimer);
  // Quét lần đầu sau 25 giây khi bot ổn định, sau đó lặp mỗi 15 phút
  setTimeout(() => runCheckAllGuilds(client).catch(() => {}), 25_000).unref();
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
