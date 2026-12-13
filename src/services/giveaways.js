'use strict';

const crypto = require('crypto');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const db = require('../database/db');
const { GZW_COLORS, gzwDivider, gzwEmbed } = require('./theme');

const entryCount = (id) => db.prepare('SELECT COUNT(*) AS n FROM giveaway_entries WHERE giveawayId = ?').get(id)?.n || 0;

function triggerGiveawayBackup() {
  try {
    require('../monitor/backup').triggerBackupSoon('giveaway');
  } catch { /* bỏ qua khi chạy test độc lập */ }
}

function resolveHostMeta(client, guild, hostId) {
  const member = guild?.members?.cache?.get(hostId);
  if (member) {
    return {
      avatar: member.displayAvatarURL?.({ size: 256 }) || member.user?.displayAvatarURL?.({ size: 256 }) || undefined
    };
  }
  const user = client?.users?.cache?.get(hostId);
  return {
    avatar: user?.displayAvatarURL?.({ size: 256 }) || undefined
  };
}

function calcWinRateText(winnersCount, participantsCount) {
  if (!participantsCount || participantsCount <= 0) return '100%';
  const pct = Math.min(100, (Number(winnersCount || 1) / participantsCount) * 100);
  return `${pct >= 10 ? pct.toFixed(1).replace(/\.0$/, '') : pct.toFixed(2)}%`;
}

function buildMessage(g, ended = false, { client = null, guild = null } = {}) {
  const n = entryCount(g.id);
  const winners = g.winnerIds ? JSON.parse(g.winnerIds) : [];
  const endsSec = Math.floor(Number(g.endsAt || Date.now()) / 1000);
  const hostMeta = resolveHostMeta(client, guild, g.hostId);
  const guildLabel = guild?.name || 'Kosmos';

  const lines = ended
    ? [
        '> 🏆 *Sự kiện đã khép lại — xin chúc mừng những thành viên may mắn nhất!*',
        '',
        `⏱️ **Trạng thái:** \`Đã kết thúc\` (<t:${endsSec}:f>)`,
        `👑 **Nhà tài trợ:** <@${g.hostId}>`,
        `🎉 **Người chiến thắng:** ${winners.length ? winners.map((w) => `<@${w}>`).join(', ') : '*Không có người tham gia hợp lệ*'}`,
        `🎟️ **Tổng ghi danh:** \`${n}\` thành viên`,
        '',
        gzwDivider('GZW GIVEAWAY HUB')
      ]
    : [
        '> ✨ *Ấn nút **Tham Gia Ngay** bên dưới để nhận vé dự thưởng — xác nhận sẽ được gửi thẳng về DM của bạn!*',
        '',
        `⏳ **Mở thưởng:** <t:${endsSec}:R> (<t:${endsSec}:f>)`,
        `👑 **Nhà tài trợ:** <@${g.hostId}>`,
        `🏆 **Cơ cấu giải:** \`${g.winners}\` người chiến thắng`,
        `🎟️ **Đã ghi danh:** \`${n}\` thành viên *(Tỉ lệ trúng: \`${calcWinRateText(g.winners, n)}\`)*`,
        '',
        gzwDivider('GZW GIVEAWAY HUB')
      ];

  const embed = gzwEmbed(client, {
    color: ended ? (winners.length ? GZW_COLORS.success : GZW_COLORS.night) : GZW_COLORS.primary,
    section: `${guildLabel} • Sự Kiện Giveaway`,
    title: `🎁 ${g.prize}`,
    thumbnail: hostMeta.avatar || guild?.iconURL?.({ size: 256 }) || true,
    description: lines.join('\n'),
    footer: ended
      ? `Mã sự kiện #${g.id} • Đã kết thúc • ${n} người tham gia`
      : `Mã sự kiện #${g.id} • ${g.winners} giải thưởng • ${n} người tham gia`
  });

  // Giữ nguyên customId gw_join_<id> để tương thích 100% với mọi Giveaway đang chạy sẵn trên Discord
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`gw_join_${g.id}`)
      .setLabel(ended ? `Đã Kết Thúc (${n})` : `Tham Gia Ngay (${n})`)
      .setEmoji('🎉')
      .setStyle(ended ? ButtonStyle.Secondary : ButtonStyle.Primary)
      .setDisabled(ended),
    new ButtonBuilder()
      .setCustomId(`gw_list_${g.id}`)
      .setLabel(`Danh Sách (${n})`)
      .setEmoji('👥')
      .setStyle(ButtonStyle.Secondary)
  );

  return {
    content: ended
      ? '✦ 🪽 **__Giveaway đã kết thúc__** 🪽 ✦'
      : '✦ 🎉 **__Giveaway đang diễn ra__** 🎉 ✦',
    embeds: [embed],
    components: [row]
  };
}

function buildJoinDmPayload(client, guild, g, { messageUrl = null, totalEntries = 1 } = {}) {
  const endsSec = Math.floor(Number(g.endsAt || Date.now()) / 1000);
  const guildName = guild?.name || 'GZW Kosmos';

  const embed = gzwEmbed(client, {
    color: GZW_COLORS.primary,
    section: `${guildName} • Vé Xác Nhận Giveaway`,
    title: '🎟️ Ghi Danh Giveaway Thành Công!',
    thumbnail: guild?.iconURL?.({ size: 256 }) || true,
    description: [
      `> 🎉 Chúc mừng! Hệ thống **${guildName}** đã ghi nhận vé tham gia của bạn. Khi đến giờ mở thưởng, bot sẽ tự động quay số và tag bạn nếu trúng giải!`,
      '',
      gzwDivider('THÔNG TIN VÉ DỰ THƯỞNG')
    ].join('\n'),
    fields: [
      { name: '🎁 Phần thưởng', value: `**${g.prize}**`, inline: false },
      { name: '👑 Nhà tài trợ', value: `<@${g.hostId}>`, inline: true },
      { name: '🏆 Số giải', value: `\`${g.winners}\` người thắng`, inline: true },
      { name: '📊 Tỉ lệ hiện tại', value: `\`${calcWinRateText(g.winners, totalEntries)}\` (\`${totalEntries}\` người)`, inline: true },
      { name: '⏳ Thời điểm mở thưởng', value: `<t:${endsSec}:R> (<t:${endsSec}:F>)`, inline: false }
    ],
    footer: `Giveaway ID #${g.id} • Chúc bạn thật nhiều may mắn!`
  });

  const components = [];
  if (messageUrl) {
    components.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setLabel('Đi tới bài đăng Giveaway')
          .setEmoji('🔗')
          .setStyle(ButtonStyle.Link)
          .setURL(messageUrl)
      )
    );
  }

  return { embeds: [embed], components };
}

/**
 * Tự phục hồi bản ghi Giveaway từ chính tin nhắn Embed trên Discord nếu chẳng may DB bị thiếu
 * (đảm bảo 100% Giveaway đang chạy không bao giờ bị mất khi thành viên bấm nút tham gia).
 */
function recoverGiveawayFromMessage(message, giveawayId, guildId) {
  if (!message || !giveawayId || !guildId) return null;
  const content = String(message.content || '');
  if (/đã kết thúc|đã bị huỷ/i.test(content)) return null;

  const emb = message.embeds?.[0];
  if (!emb) return null;

  const rawTitle = String(emb.title || '').replace(/^🎁\s*/, '').trim();
  const desc = String(emb.description || '');
  const tsMatch = /<t:(\d{9,12}):[A-Za-z]>/.exec(desc);
  const hostMatch = /<@!?(\d{17,22})>/.exec(desc);
  const winMatch = /`(\d+)`\s*(?:người|giải)/i.exec(desc);

  if (!rawTitle || !tsMatch || !hostMatch) return null;
  const endsAt = Number(tsMatch[1]) * 1000;
  if (!Number.isFinite(endsAt) || endsAt <= Date.now()) return null;

  const hostId = hostMatch[1];
  const winners = Math.max(1, Number(winMatch?.[1]) || 1);

  db.prepare(`
    INSERT OR IGNORE INTO giveaways (id, guildId, channelId, messageId, prize, winners, hostId, endsAt, status, createdAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'RUNNING', ?)
  `).run(giveawayId, guildId, message.channelId, message.id, rawTitle, winners, hostId, endsAt, message.createdTimestamp || Date.now());

  triggerGiveawayBackup();
  return db.prepare('SELECT * FROM giveaways WHERE id = ? AND guildId = ?').get(giveawayId, guildId) || null;
}

/** Bốc thăm ngẫu nhiên bằng crypto để không thể đoán trước. */
function pickWinners(userIds, count) {
  const pool = [...userIds];
  const out = [];
  while (out.length < count && pool.length) {
    out.push(pool.splice(crypto.randomInt(pool.length), 1)[0]);
  }
  return out;
}

async function refreshMessage(client, g, ended) {
  const guild = client?.guilds?.cache?.get(g.guildId) || null;
  const ch = await client.channels.fetch(g.channelId).catch(() => null);
  const msg = ch && g.messageId ? await ch.messages.fetch(g.messageId).catch(() => null) : null;
  if (msg) await msg.edit(buildMessage(g, ended, { client, guild })).catch(() => {});
  return { ch, msg };
}

/** Kết thúc giveaway (idempotent: chỉ chạy được khi còn RUNNING). */
async function endGiveaway(client, id) {
  const claimed = db.prepare("UPDATE giveaways SET status = 'ENDED' WHERE id = ? AND status = 'RUNNING'").run(id).changes;
  if (!claimed) return null;
  const g = db.prepare('SELECT * FROM giveaways WHERE id = ?').get(id);
  const entrants = db.prepare('SELECT userId FROM giveaway_entries WHERE giveawayId = ?').all(id).map((r) => r.userId);
  const winners = pickWinners(entrants, g.winners);
  db.prepare('UPDATE giveaways SET winnerIds = ? WHERE id = ?').run(JSON.stringify(winners), id);
  g.winnerIds = JSON.stringify(winners);
  triggerGiveawayBackup();

  const { ch, msg } = await refreshMessage(client, g, true);
  if (ch) {
    const guild = client?.guilds?.cache?.get(g.guildId) || null;
    const mentionUsers = [...new Set([...winners, g.hostId])];
    const winText = winners.length
      ? `» 🎉 Chúc mừng ${winners.map((w) => `<@${w}>`).join(', ')} đã chiến thắng Giveaway **__${g.prize}__** do <@${g.hostId}> tổ chức! «`
      : `😢 Giveaway **__${g.prize}__** (tổ chức bởi <@${g.hostId}>) đã kết thúc mà chưa có thành viên tham gia.`;

    const winEmbed = winners.length
      ? gzwEmbed(client, {
          color: GZW_COLORS.gold,
          section: `${guild?.name || 'Kosmos'} • Kết Quả Giveaway`,
          title: `🏆 Vinh Danh Người Chiến Thắng — #${g.id}`,
          description: [
            `🎁 **Phần thưởng:** **${g.prize}**`,
            `🎉 **Người trúng giải:** ${winners.map((w) => `<@${w}>`).join(', ')}`,
            `👑 **Nhà tài trợ:** <@${g.hostId}>`,
            '',
            '> 💡 *Người chiến thắng vui lòng liên hệ trực tiếp nhà tài trợ hoặc mở Ticket hỗ trợ để nhận giải nhé!*'
          ].join('\n')
        })
      : null;

    const sendPayload = {
      content: winText,
      ...(winEmbed ? { embeds: [winEmbed] } : {}),
      allowedMentions: { users: mentionUsers, repliedUser: false }
    };

    if (msg && typeof msg.reply === 'function') {
      await msg.reply(sendPayload).catch(async () => {
        await ch.send({ ...sendPayload, allowedMentions: { users: mentionUsers } }).catch(() => {});
      });
    } else {
      await ch.send({ ...sendPayload, allowedMentions: { users: mentionUsers } }).catch(() => {});
    }
  }
  return { g, winners };
}

/** Đồng bộ ngay khi bot restart: chốt mọi giveaway quá hạn & làm mới giao diện các giveaway đang chạy (không mất dữ liệu). */
async function syncOnBoot(client) {
  if (!client) return { settled: 0, refreshed: 0 };
  const now = Date.now();
  const running = db.prepare("SELECT * FROM giveaways WHERE status = 'RUNNING'").all();
  let settled = 0;
  let refreshed = 0;

  for (const g of running) {
    if (Number(g.endsAt) <= now) {
      const res = await endGiveaway(client, g.id).catch(() => null);
      if (res) settled += 1;
    } else {
      await refreshMessage(client, g, false).catch(() => {});
      refreshed += 1;
    }
  }
  return { settled, refreshed };
}

let schedulerInterval = null;

/** Quét giveaway đến hạn (chịu được việc bot tắt/khởi động lại, không phụ thuộc setTimeout dài). */
function startScheduler(client) {
  if (schedulerInterval) return schedulerInterval;
  const tick = () => {
    const due = db.prepare("SELECT id FROM giveaways WHERE status = 'RUNNING' AND endsAt <= ?").all(Date.now());
    for (const { id } of due) endGiveaway(client, id).catch((e) => console.error('⚠️  endGiveaway:', e));
  };
  tick();
  schedulerInterval = setInterval(tick, 15_000);
  if (typeof schedulerInterval.unref === 'function') schedulerInterval.unref();
  return schedulerInterval;
}

module.exports = {
  buildMessage,
  buildJoinDmPayload,
  calcWinRateText,
  recoverGiveawayFromMessage,
  triggerGiveawayBackup,
  endGiveaway,
  pickWinners,
  startScheduler,
  syncOnBoot,
  entryCount,
  refreshMessage
};
