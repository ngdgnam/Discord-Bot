const { EmbedBuilder } = require('discord.js');
const db = require('../database/db');
const config = require('../config/config');
const { sendByeGate, BYE_GATE_CHANNEL_ID } = require('../services/memberGreet');

function renderBye(template, member) {
  const values = {
    mention: `<@${member.id}>`,
    user: member.user.username,
    tag: member.user.tag,
    server: member.guild.name,
    count: String(member.guild.memberCount),
    id: member.id
  };
  return String(template || '').replace(/\{(mention|user|tag|server|count|id)\}/g, (_, k) => values[k]);
}

function createByePayload(member, settings = {}) {
  const avatar = member.user?.displayAvatarURL?.({ extension: 'png', size: 256 }) || undefined;
  const guildIcon = member.guild?.iconURL?.({ size: 128 }) || undefined;
  const desc = settings?.byeMessage
    ? renderBye(settings.byeMessage, member).slice(0, 3800)
    : `👋 **${member.user.tag}** vừa rời khỏi **${member.guild.name}**.\n> Còn lại **${member.guild.memberCount}** thành viên. Hẹn gặp lại!`;

  const embed = new EmbedBuilder()
    .setColor(config.colors.danger ?? 0xef4444)
    .setAuthor({ name: `${member.guild.name} • Tạm biệt`, iconURL: guildIcon })
    .setDescription(desc)
    .setThumbnail(avatar)
    .setFooter({ text: `ID: ${member.id}` })
    .setTimestamp();

  return { embeds: [embed] };
}

module.exports = {
  name: 'guildMemberRemove',
  createByePayload,
  async execute(member) {
    try { require('../database/management').logMember(member.guild.id, member.id, 'leave'); } catch {}
    // Gửi thẻ tạm biệt phong cách GZW tại kênh 1578030905803677737
    await sendByeGate(member).catch(() => {});

    const settings = db.prepare('SELECT byeChannelId, byeMessage, welcomeChannelId FROM guild_settings WHERE guildId = ?').get(member.guild.id);
    const targetId = settings?.byeChannelId || settings?.welcomeChannelId;
    if (!targetId || targetId === 'off' || targetId === BYE_GATE_CHANNEL_ID) return;
    const channel = member.guild.channels.cache.get(targetId)
      || await member.guild.channels.fetch(targetId).catch(() => null);
    if (!channel?.isTextBased()) return;

    channel.send(createByePayload(member, settings)).catch(() => {});
  }
};
