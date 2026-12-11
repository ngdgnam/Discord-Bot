const { EmbedBuilder } = require('discord.js');
const db = require('../database/db');
const config = require('../config/config');
const safety = require('../database/safety');
const { StrikeCounter } = require('./guardRules');

const ALERT_CHANNEL_ID = '1562827078099796028';
const SERVER_LOG_CHANNEL_ID = '1562827148149133313';
const strikes = new StrikeCounter(config.automod.strikeWindowMs);
const LABEL = {
  mention: 'Tag quá nhiều người',
  spam: 'Spam tin nhắn',
  word: 'Từ cấm',
  invite: 'Link mời server khác',
  everyone: 'Ping @everyone / @here trái phép'
};
const ICON = {
  mention: '📢',
  spam: '⚡',
  word: '🚫',
  invite: '🔗',
  everyone: '📣'
};

function logChannel(guild) {
  const fixed = guild.channels.cache.get(SERVER_LOG_CHANNEL_ID);
  if (fixed && fixed.isTextBased()) return fixed;
  const row = db.prepare('SELECT logChannelId FROM guild_settings WHERE guildId = ?').get(guild.id);
  const ch = row?.logChannelId && guild.channels.cache.get(row.logChannelId);
  return ch && ch.isTextBased() ? ch : null;
}

function alertChannel(guild) {
  const ch = guild.channels.cache.get(ALERT_CHANNEL_ID);
  return ch && ch.isTextBased() ? ch : null;
}

const sendLog = (guild, embed) => {
  const logCh = logChannel(guild);
  const alertCh = alertChannel(guild);
  if (logCh) logCh.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => {});
  if (alertCh && alertCh.id !== logCh?.id) {
    alertCh.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => {});
  }
};

/**
 * Xử lý một vi phạm automod: xoá tin, nhắc đẹp tại kênh, gửi cảnh báo DM + kênh log,
 * đủ số lần trong cửa sổ thời gian thì ghi cảnh cáo + timeout tạm thời.
 */
async function violation(message, kind) {
  const { guild, author } = message;
  const rawContent = String(message.content || '').trim();
  const snippet = rawContent
    ? rawContent.replace(/`/g, 'ˋ').slice(0, 350) + (rawContent.length > 350 ? '...' : '')
    : '(Không có nội dung văn bản)';

  await message.delete().catch(() => {});

  const count = strikes.add(`${guild.id}:${author.id}`);
  const maxStrikes = config.automod.strikesBeforeTimeout;
  const reasonLabel = LABEL[kind] || kind;
  const reasonIcon = ICON[kind] || '⚠️';

  // 1. Nhắc nhở gọn đẹp ngay tại kênh (tự xoá sau 6 giây)
  const channelEmbed = new EmbedBuilder()
    .setColor(0xf59e0b)
    .setAuthor({
      name: `GZW Guard • ${reasonLabel}`,
      iconURL: author.displayAvatarURL?.()
    })
    .setDescription(
      `${reasonIcon} ${author}, tin nhắn của bạn đã bị gỡ tự động.\n` +
      `> **Lý do:** ${reasonLabel} • **Cảnh báo:** \`${count}/${maxStrikes}\``
    )
    .setFooter({ text: 'Chi tiết đã được gửi qua DM • Tin nhắn này tự xoá sau 6s' });

  const note = await message.channel.send({ embeds: [channelEmbed] }).catch(() => null);
  if (note) setTimeout(() => note.delete().catch(() => {}), 6000);

  // 2. Gửi cảnh báo trực tiếp vào DM người gửi
  const dmEmbed = new EmbedBuilder()
    .setColor(0xef4444)
    .setTitle(`🛡️ Cảnh báo từ ${guild.name}`)
    .setDescription(
      `Tin nhắn của bạn tại kênh **#${message.channel.name}** đã bị hệ thống **GZW Guard** tự động gỡ bỏ.`
    )
    .addFields(
      { name: `${reasonIcon} Lý do vi phạm`, value: `**${reasonLabel}**`, inline: true },
      { name: '📊 Mức cảnh báo', value: `**${count}/${maxStrikes}** lần`, inline: true },
      {
        name: '📝 Nội dung đã gỡ',
        value: `\`\`\`\n${snippet}\n\`\`\``,
        inline: false
      }
    )
    .setFooter({
      text: count >= maxStrikes
        ? `Bạn đã đạt giới hạn vi phạm và bị timeout ${config.automod.timeoutMinutes} phút.`
        : `Lưu ý: Đạt ${maxStrikes} lần vi phạm sẽ bị timeout ${config.automod.timeoutMinutes} phút.`
    })
    .setTimestamp();

  await author.send({ embeds: [dmEmbed] }).catch(() => {});

  // 3. Gửi log về kênh cảnh báo 1562827078099796028 (+ logChannel nếu có)
  const logEmbed = new EmbedBuilder()
    .setColor(config.colors.warning ?? 0xf59e0b)
    .setAuthor({
      name: `${author.tag || author.username} (${author.id})`,
      iconURL: author.displayAvatarURL?.()
    })
    .setTitle(`🛡️ Automod • ${reasonIcon} ${reasonLabel}`)
    .addFields(
      { name: '👤 Thành viên', value: `${author} (\`${author.id}\`)`, inline: true },
      { name: '💬 Kênh', value: `${message.channel}`, inline: true },
      { name: '📊 Vi phạm', value: `**${count}/${maxStrikes}**`, inline: true },
      { name: '📝 Nội dung bị gỡ', value: `\`\`\`\n${snippet}\n\`\`\``, inline: false }
    )
    .setTimestamp();

  sendLog(guild, logEmbed);

  if (count >= maxStrikes) {
    strikes.reset(`${guild.id}:${author.id}`);
    const ms = config.automod.timeoutMinutes * 60000;
    const ok = await message.member?.timeout(ms, `Automod: ${reasonLabel} lặp lại`).then(() => true).catch(() => false);
    db.prepare('INSERT INTO warnings (guildId, userId, moderatorId, reason, createdAt) VALUES (?, ?, ?, ?, ?)')
      .run(guild.id, author.id, message.client.user.id, `Automod: ${reasonLabel} lặp lại`, Date.now());
    safety.audit(guild.id, message.client.user.id, 'automod.timeout', author.id, `${reasonLabel} · ${config.automod.timeoutMinutes} phút · ${ok ? 'đã timeout' : 'không timeout được'}`);
    sendLog(guild, new EmbedBuilder().setColor(config.colors.error ?? 0xef4444).setTitle('⏳ Automod đã timeout thành viên')
      .setDescription(`${author} bị timeout ${config.automod.timeoutMinutes} phút${ok ? '' : ' (bot thiếu quyền hoặc thành viên có quyền cao hơn)'}.`).setTimestamp());
  }
}

module.exports = { ALERT_CHANNEL_ID, logChannel, alertChannel, sendLog, violation };
