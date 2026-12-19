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

function formatRemainingText(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}p`;
  if (m > 0) return `${m}p ${s}s`;
  return `${s}s`;
}

function buildGiveawayProgressBar(createdAt, endsAt, size = 12) {
  const end = Number(endsAt || Date.now());
  const now = Date.now();
  const rawStart = Number(createdAt || 0);
  const start = rawStart > 0 && rawStart < end ? rawStart : end - 86_400_000;
  const total = Math.max(1, end - start);
  const elapsed = Math.max(0, Math.min(total, now - start));
  const ratio = elapsed / total;
  const pct = Math.max(0, Math.min(100, Math.round(ratio * 100)));
  const filled = pct >= 100 ? size : Math.max(now < end ? 1 : 0, Math.round(ratio * size));
  const bar = '■'.repeat(Math.min(size, filled)) + '□'.repeat(Math.max(0, size - filled));
  return { bar, pct };
}

function buildMessage(g, ended = false, { client = null, guild = null } = {}) {
  const n = entryCount(g.id);
  const winners = g.winnerIds ? JSON.parse(g.winnerIds) : [];
  const endsAtMs = Number(g.endsAt || Date.now());
  const endsSec = Math.floor(endsAtMs / 1000);
  const hostMeta = resolveHostMeta(client, guild, g.hostId);
  const guildLabel = guild?.name || 'Kosmos';
  const remainingMs = Math.max(0, endsAtMs - Date.now());
  const { bar, pct } = ended
    ? { bar: '■'.repeat(12), pct: 100 }
    : buildGiveawayProgressBar(g.createdAt, endsAtMs, 12);

  const description = ended
    ? [
        `**⏱️ Trạng thái:** \`Đã kết thúc\` (<t:${endsSec}:f>)`,
        `\`${bar}\` **${pct}%**`,
        '',
        `**👥 Người tham gia:** **${n}**`,
        `**🎉 Người chiến thắng:** ${winners.length ? winners.map((w) => `<@${w}>`).join(', ') : '*Không có người tham gia hợp lệ*'}`
      ].join('\n')
    : [
        `**⏳ Còn lại:** ${formatRemainingText(remainingMs)} (<t:${endsSec}:R>)`,
        `\`${bar}\` **${pct}%**`,
        '',
        `**👥 Người tham gia:** **${n}**`,
        '',
        '❯ **Nhấn nút bên dưới để tham gia!** ❮'
      ].join('\n');

  const embed = gzwEmbed(client, {
    color: ended ? (winners.length ? GZW_COLORS.success : GZW_COLORS.night) : GZW_COLORS.info,
    section: guildLabel,
    title: `🎁 ${g.prize}`,
    thumbnail: hostMeta.avatar || guild?.iconURL?.({ size: 256 }) || true,
    description,
    fields: [
      { name: '🪽 Tổ chức bởi', value: `<@${g.hostId}>`, inline: true },
      { name: '🏆 Số người thắng', value: `**${g.winners}**`, inline: true }
    ],
    footer: ended
      ? `🏅 ${g.winners} người thắng • Đã kết thúc • ID #${g.id}`
      : `🏅 ${g.winners} người thắng • ID #${g.id}`
  });
  if (hostMeta.avatar && embed.data?.footer) {
    embed.setFooter({ text: embed.data.footer.text, iconURL: hostMeta.avatar });
  }

  // Giữ nguyên customId gw_join_<id> và gw_list_<id> để tương thích 100% với mọi Giveaway đang chạy sẵn trên Discord
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`gw_join_${g.id}`)
      .setLabel(ended ? 'Đã kết thúc' : 'Tham gia ngay')
      .setEmoji('🎉')
      .setStyle(ended ? ButtonStyle.Secondary : ButtonStyle.Success)
      .setDisabled(ended),
    new ButtonBuilder()
      .setCustomId(`gw_list_${g.id}`)
      .setLabel('Người tham gia')
      .setEmoji('👥')
      .setStyle(ButtonStyle.Secondary)
  );

  return {
    content: ended
      ? '🪽 🪽 **GIVEAWAY ĐÃ KẾT THÚC** 🪽 🪽'
      : '🪽 🪽 **GIVEAWAY ĐÃ BẮT ĐẦU** 🪽 🪽',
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
  const fieldsText = Array.isArray(emb.fields)
    ? emb.fields.map((f) => `${f?.name || ''}: ${f?.value || ''}`).join('\n')
    : '';
  const combined = `${desc}\n${fieldsText}`;
  const tsMatch = /<t:(\d{9,12}):[A-Za-z]>/.exec(combined);
  const hostMatch = /<@!?(\d{17,22})>/.exec(combined);
  const winMatch = /`(\d+)`\s*(?:người|giải)/i.exec(combined)
    || /Số người thắng:\s*\**`?(\d+)`?\**/i.exec(fieldsText);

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
  buildGiveawayProgressBar,
  formatRemainingText,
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
