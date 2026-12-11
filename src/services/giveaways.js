'use strict';

const crypto = require('crypto');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const db = require('../database/db');
const { GZW_COLORS, gzwEmbed } = require('./theme');

const entryCount = (id) => db.prepare('SELECT COUNT(*) AS n FROM giveaway_entries WHERE giveawayId = ?').get(id)?.n || 0;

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

function buildMessage(g, ended = false, { client = null, guild = null } = {}) {
  const n = entryCount(g.id);
  const winners = g.winnerIds ? JSON.parse(g.winnerIds) : [];
  const endsSec = Math.floor(Number(g.endsAt || Date.now()) / 1000);
  const hostMeta = resolveHostMeta(client, guild, g.hostId);

  const lines = ended
    ? [
        '🔮 **Thời gian :** `Đã kết thúc`',
        `🔮 **Tổ chức bởi :** <@${g.hostId}>`,
        `🔮 **Người chiến thắng :** ${winners.length ? winners.map((w) => `<@${w}>`).join(', ') : '*Không có người tham gia hợp lệ*'}`,
        '',
        '୨ ───── • ✨ GZW Giveaway ✨ • ───── ୧'
      ]
    : [
        `🔮 **Thời gian :** <t:${endsSec}:R> (<t:${endsSec}:f>)`,
        `🔮 **Tổ chức bởi :** <@${g.hostId}>`,
        `🔮 **Số người thắng :** \`${g.winners}\` người`,
        `🔮 **Đã tham gia :** \`${n}\` thành viên`,
        '',
        '୨ ───── • 🎉 Bấm nút bên dưới để tham gia! 🎉 • ───── ୧'
      ];

  const embed = gzwEmbed(client, {
    color: ended ? (winners.length ? 0x22c55e : GZW_COLORS.secondary) : GZW_COLORS.primary,
    section: guild?.name || 'GZW Community • Giveaway',
    title: `🎁 ${g.prize}`,
    thumbnail: hostMeta.avatar || true,
    description: lines.join('\n'),
    footer: ended
      ? `${g.winners} người thắng | Đã kết thúc • ID #${g.id}`
      : `${g.winners} người thắng | ${n} người tham gia • ID #${g.id}`
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`gw_join_${g.id}`)
      .setLabel(ended ? `Đã kết thúc (${n})` : `Tham gia (${n})`)
      .setEmoji('🎉')
      .setStyle(ended ? ButtonStyle.Secondary : ButtonStyle.Primary)
      .setDisabled(ended)
  );

  return {
    content: ended ? '🪽 **__Giveaway đã kết thúc__** 🪽' : '🎉 **__Giveaway đang diễn ra__** 🎉',
    embeds: [embed],
    components: [row]
  };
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

  const { ch, msg } = await refreshMessage(client, g, true);
  if (ch) {
    const mentionUsers = [...new Set([...winners, g.hostId])];
    const winText = winners.length
      ? `» Chúc mừng, ${winners.map((w) => `<@${w}>`).join(', ')} đã thắng giveaway **__${g.prize}__** tổ chức bởi <@${g.hostId}> «`
      : `😢 Giveaway **__${g.prize}__** (tổ chức bởi <@${g.hostId}>) kết thúc mà không có ai tham gia.`;

    if (msg && typeof msg.reply === 'function') {
      await msg.reply({ content: winText, allowedMentions: { users: mentionUsers, repliedUser: false } }).catch(async () => {
        await ch.send({ content: winText, allowedMentions: { users: mentionUsers } }).catch(() => {});
      });
    } else {
      await ch.send({ content: winText, allowedMentions: { users: mentionUsers } }).catch(() => {});
    }
  }
  return { g, winners };
}

/** Đồng bộ ngay khi bot restart: chốt mọi giveaway quá hạn & làm mới các giveaway đang chạy. */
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
  endGiveaway,
  pickWinners,
  startScheduler,
  syncOnBoot,
  entryCount,
  refreshMessage
};
