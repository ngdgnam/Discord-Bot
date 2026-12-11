'use strict';

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle
} = require('discord.js');
const eco = require('../database/economy');
const gzw = require('../config/core');
const { fmt } = require('./coreUi');
const { GZW_COLORS, gzwEmbed } = require('./theme');

const PERIOD_META = {
  overview: { label: 'Tổng quan', emoji: '📋', desc: 'Tổng hợp toàn bộ nhiệm vụ Ngày · Tuần · Tháng · Năm · Cột mốc' },
  daily:    { label: 'Hằng ngày', emoji: '☀️', desc: 'Làm mới lúc 00:00 mỗi ngày (giờ VN UTC+7)' },
  weekly:   { label: 'Hằng tuần', emoji: '📅', desc: 'Làm mới lúc 00:00 Thứ Hai hằng tuần (giờ VN)' },
  monthly:  { label: 'Hằng tháng', emoji: '🗓️', desc: 'Làm mới lúc 00:00 ngày 01 mỗi tháng (giờ VN)' },
  yearly:   { label: 'Hằng năm', emoji: '🌟', desc: 'Làm mới lúc 00:00 ngày 01/01 hằng năm (giờ VN)' },
  lifetime: { label: 'Cột mốc', emoji: '💎', desc: 'Cột mốc vĩnh viễn — tích luỹ trọn đời, không bao giờ reset' }
};

// Danh sách lệnh thuộc admin, QTV, nhân sự hoặc cấp cao — KHÔNG tính vào nhiệm vụ dùng lệnh thành viên.
const EXCLUDED_QUEST_COMMANDS = new Set([
  // Admin & Security
  'announce', 'antinuke', 'ban', 'changelog', 'clear', 'guard', 'kick', 'nuke',
  'timeout', 'unban', 'warn', 'warnings', 'welcome',
  // Management / QTV / Staff (trừ /report là lệnh thành viên gửi báo cáo)
  'appeal', 'audit-report', 'event', 'member', 'mod', 'server', 'staff',
  // Admin Core & Community & Nối từ
  'achievement-grant', 'booster-admin', 'coin-admin', 'gzw-admin',
  'reactionrole', 'setup', 'suggestion-admin', 'giveaway',
  'welcome-hqmt', 'noitu-add', 'noitu-mode', 'noitu-remove'
]);

const EXCLUDED_SUBCOMMANDS_BY_CMD = {
  tinder: new Set(['setup', 'panel']),
  confession: new Set(['setup', 'panel']),
  voice: new Set(['default', 'predefined', 'sequence', 'clone', 'channel', 'role', 'bitrate', 'text', 'list', 'set', 'reset', 'interface', 'troubleshoot']),
  store: new Set([
    'create', 'manage', 'update', 'orders', 'stats', 'vnd',
    'setup-tiers', 'add-product', 'set-price', 'toggle-plan', 'list-products', 'setup'
  ])
};

/**
 * Kiểm tra một slash command vừa thực thi có phải lệnh thành viên hợp lệ cho nhiệm vụ `command` hay không.
 * Loại trừ toàn bộ lệnh của admin, QTV, nhân sự, quản lý hệ thống và chủ sở hữu cấp cao.
 */
function isMemberQuestCommand(command, interaction) {
  if (!command || !command.data) return false;
  const cmdName = String(command.data.name || '').toLowerCase();
  if (!cmdName) return false;

  if (EXCLUDED_QUEST_COMMANDS.has(cmdName)) return false;

  const group = String(command.group || '');
  if (/quản trị/i.test(group)) return false;
  if (group === 'GZW Management' && cmdName !== 'report') return false;

  const rawDefaultPerm = command.data.default_member_permissions;
  if (rawDefaultPerm !== undefined && rawDefaultPerm !== null && String(rawDefaultPerm) !== '0') {
    return false;
  }

  const subExclude = EXCLUDED_SUBCOMMANDS_BY_CMD[cmdName];
  if (subExclude && interaction?.options?.getSubcommand) {
    try {
      const sub = interaction.options.getSubcommand(false);
      if (sub && subExclude.has(sub)) return false;
    } catch { /* không có subcommand */ }
  }

  return true;
}

function progressBar(progress, target, size = 8) {
  const ratio = target > 0 ? Math.max(0, Math.min(1, progress / target)) : 0;
  const filled = Math.round(ratio * size);
  return `\`${'█'.repeat(filled)}${'░'.repeat(size - filled)}\``;
}

function formatQuestRow(q) {
  const icon = q.completed ? '✅' : (q.icon || '▫️');
  const ratio = q.completed ? `**Hoàn thành**` : `**${fmt(q.progress)}/${fmt(q.target)}**`;
  return `${icon} ${q.name}\n　└ ${progressBar(q.progress, q.target)} ${ratio} · **+${fmt(q.reward)}** ${gzw.currency.emoji}`;
}

function buildQuestNavRows(activeTab, userId) {
  const tabRow1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`quest:tab:overview:${userId}`)
      .setLabel('Tổng quan')
      .setEmoji('📋')
      .setStyle(activeTab === 'overview' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`quest:tab:daily:${userId}`)
      .setLabel('Ngày')
      .setEmoji('☀️')
      .setStyle(activeTab === 'daily' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`quest:tab:weekly:${userId}`)
      .setLabel('Tuần')
      .setEmoji('📅')
      .setStyle(activeTab === 'weekly' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`quest:tab:monthly:${userId}`)
      .setLabel('Tháng')
      .setEmoji('🗓️')
      .setStyle(activeTab === 'monthly' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`quest:tab:yearly:${userId}`)
      .setLabel('Năm')
      .setEmoji('🌟')
      .setStyle(activeTab === 'yearly' ? ButtonStyle.Primary : ButtonStyle.Secondary)
  );

  const tabRow2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`quest:tab:lifetime:${userId}`)
      .setLabel('Cột mốc')
      .setEmoji('💎')
      .setStyle(activeTab === 'lifetime' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`quest:tab:stats:${userId}`)
      .setLabel('Thống kê')
      .setEmoji('📊')
      .setStyle(activeTab === 'stats' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`quest:tab:top:${userId}`)
      .setLabel('Bảng xếp hạng')
      .setEmoji('🏆')
      .setStyle(activeTab === 'top' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`quest:sync:${activeTab}:${userId}`)
      .setLabel('Đồng bộ tiến độ')
      .setEmoji('🔄')
      .setStyle(ButtonStyle.Success)
  );

  return [tabRow1, tabRow2];
}

function buildQuestViewPayload(guildId, userId, client, { period = 'overview', syncNotice = '', userDisplay = null, nowMs = Date.now() } = {}) {
  const stats = eco.getQuestStats(guildId, userId, nowMs);
  const wallet = eco.getWallet(guildId, userId);
  const components = buildQuestNavRows(period, userId);

  if (period === 'stats') {
    const lines = ['daily', 'weekly', 'monthly', 'yearly', 'lifetime'].map((p) => {
      const m = PERIOD_META[p];
      const info = stats.byPeriod[p];
      const resetTxt = info.resetAt ? ` · làm mới <t:${Math.floor(info.resetAt / 1000)}:R>` : ' · vĩnh viễn';
      return `${m.emoji} **${m.label}:** \`${info.completed}/${info.total}\` hoàn thành${resetTxt}`;
    });

    const embed = gzwEmbed(client, {
      color: GZW_COLORS.primary,
      section: 'Quest • Thống Kê Cá Nhân',
      title: `📊 Thống Kê Nhiệm Vụ${userDisplay ? ` — ${userDisplay}` : ''}`,
      description: [
        syncNotice ? `> ${syncNotice}\n` : '',
        `🏅 **Tổng nhiệm vụ đã hoàn thành:** \`${fmt(stats.totalCompleted)}\` nhiệm vụ`,
        `🪙 **Tổng thưởng nhận từ nhiệm vụ:** \`${fmt(stats.totalCoins)}\` ${gzw.currency.emoji}`,
        `🔥 **Chuỗi ngày hoàn thành:** \`${stats.dailyStreak} ngày\``,
        `💰 **Số dư ví hiện tại:** \`${fmt(wallet.balance)}\` ${gzw.currency.emoji}`,
        '',
        '**Tiến độ các kỳ hiện tại:**',
        ...lines
      ].filter(Boolean).join('\n'),
      footer: 'Dữ liệu nhiệm vụ được lưu bền vững & tự đồng bộ khi bot khởi động lại'
    });

    return { embeds: [embed], components };
  }

  if (period === 'top') {
    const top = eco.getQuestLeaderboard(guildId, 10);
    const lines = top.length
      ? top.map((r, i) => {
          const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `\`${i + 1}.\``;
          return `${medal} <@${r.userId}> — **${fmt(r.totalCompleted)}** nhiệm vụ · \`${fmt(r.totalCoins)}\` ${gzw.currency.emoji}${r.dailyStreak > 1 ? ` · 🔥${r.dailyStreak}d` : ''}`;
        }).join('\n')
      : '_Chưa có thành viên nào hoàn thành nhiệm vụ trong server._';

    const embed = gzwEmbed(client, {
      color: 0xf59e0b,
      section: 'Quest • Vinh Danh Chăm Chỉ',
      title: '🏆 Bảng Xếp Hạng Nhiệm Vụ Server',
      description: `${syncNotice ? `> ${syncNotice}\n\n` : ''}${lines}`,
      footer: 'Hoàn thành nhiệm vụ bằng chat, dùng lệnh thành viên, online voice & giải trí!'
    });

    return { embeds: [embed], components, allowedMentions: { parse: [] } };
  }

  if (period === 'guide') {
    const embed = gzwEmbed(client, {
      color: GZW_COLORS.info,
      section: 'Quest • Hướng Dẫn Hệ Thống',
      title: '📖 Hướng Dẫn Hệ Thống Nhiệm Vụ `/quest`',
      description: [
        'Hệ thống nhiệm vụ GZW chia theo **5 chu kỳ cố định (giờ Việt Nam UTC+7)** và **KHÔNG bao giờ bị reset hay đổi quest khi bot restart**:',
        '',
        '• ☀️ **Hằng ngày** (`00:00` mỗi ngày) · 📅 **Hằng tuần** (`00:00` Thứ Hai)',
        '• 🗓️ **Hằng tháng** (`00:00` ngày 01) · 🌟 **Hằng năm** (`00:00` 01/01)',
        '• 💎 **Cột mốc vĩnh viễn** (tích luỹ trọn đời)',
        '',
        '**Các cách làm nhiệm vụ:**',
        '• 💬 **Chat trong server:** trò chuyện tự nhiên (chống spam theo cooldown XP).',
        '• ⚡ **Sử dụng lệnh thành viên:** dùng **bất kỳ lệnh nào** trong hệ thống (`/love`, `/pet`, `/tarot`, `/caro`, `/music`, `/daily`, `/hunt`, `/profile`, `/help`, v.v.) **trừ các lệnh của Admin, QTV, Nhân sự & Chủ sở hữu**.',
        '• 🎙️ **Online Voice:** treo kênh thoại bất kỳ (tự đồng bộ từng phút & tự khôi phục phiên nếu bot restart).',
        '• 🎁 **Điểm danh & Giải trí:** dùng `/daily`, `/hunt`, `/arcade`, `/love interact`.',
        '• 🔄 **Tự hồi phục khi restart:** khi bot khởi động lại, toàn bộ tiến độ voice/daily/meta-quest được tự động kiểm tra & cộng bù ngay lập tức (hoặc bấm `/quest sync`).'
      ].join('\n'),
      footer: 'Thưởng coin được cộng tự động ngay khi nhiệm vụ đạt 100%!'
    });
    return { embeds: [embed], components };
  }

  if (PERIOD_META[period] && period !== 'overview') {
    const meta = PERIOD_META[period];
    const list = stats.statuses.filter((q) => q.period === period);
    const doneCount = list.filter((q) => q.completed).length;
    const resetAt = eco.periodResetAt(period, nowMs);
    const resetLine = resetAt ? `⏳ Làm mới: <t:${Math.floor(resetAt / 1000)}:R>` : '♾️ Không bao giờ reset';

    const embed = gzwEmbed(client, {
      color: doneCount === list.length ? GZW_COLORS.success : GZW_COLORS.primary,
      section: `Quest • ${meta.label}`,
      title: `${meta.emoji} Nhiệm Vụ ${meta.label} (${doneCount}/${list.length})`,
      description: [
        syncNotice ? `> ${syncNotice}` : null,
        `> ${meta.desc} · ${resetLine}`,
        '',
        ...list.map(formatQuestRow)
      ].filter((x) => x !== null).join('\n'),
      footer: `Tổng hoàn thành: ${fmt(stats.totalCompleted)} nhiệm vụ · Tổng thưởng: ${fmt(stats.totalCoins)} coin`
    });
    return { embeds: [embed], components };
  }

  // Default: 'overview'
  const summaryFields = ['daily', 'weekly', 'monthly', 'yearly', 'lifetime'].map((p) => {
    const m = PERIOD_META[p];
    const info = stats.byPeriod[p];
    const resetTxt = info.resetAt ? `<t:${Math.floor(info.resetAt / 1000)}:R>` : 'Vĩnh viễn';
    const nextQ = stats.statuses.find((q) => q.period === p && !q.completed);
    const preview = nextQ
      ? `${nextQ.icon} ${nextQ.name} (**${fmt(nextQ.progress)}/${fmt(nextQ.target)}**)`
      : '🎉 Đã hoàn thành toàn bộ kỳ này!';
    return {
      name: `${m.emoji} ${m.label} — ${info.completed}/${info.total} (${resetTxt})`,
      value: preview,
      inline: false
    };
  });

  const embed = gzwEmbed(client, {
    color: GZW_COLORS.primary,
    section: 'Quest • Trung Tâm Nhiệm Vụ GZW',
    title: `📜 Bảng Nhiệm Vụ${userDisplay ? ` — ${userDisplay}` : ''}`,
    description: [
      syncNotice ? `> ${syncNotice}` : null,
      `🏅 **Đã hoàn thành:** \`${fmt(stats.totalCompleted)}\` nhiệm vụ · 🪙 **Đã nhận:** \`${fmt(stats.totalCoins)}\` coin · 🔥 **Chuỗi:** \`${stats.dailyStreak} ngày\``,
      '💡 Bấm các nút bên dưới để xem chi tiết từng kỳ **Ngày · Tuần · Tháng · Năm · Cột mốc** hoặc đồng bộ tiến độ!'
    ].filter(Boolean).join('\n'),
    fields: summaryFields,
    footer: 'Mọi tiến độ được lưu cứng trên SQLite & tự phục hồi khi bot restart'
  });

  return { embeds: [embed], components };
}

module.exports = {
  PERIOD_META,
  EXCLUDED_QUEST_COMMANDS,
  EXCLUDED_SUBCOMMANDS_BY_CMD,
  isMemberQuestCommand,
  buildQuestNavRows,
  buildQuestViewPayload
};
