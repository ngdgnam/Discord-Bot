const { EmbedBuilder } = require('discord.js');
const db = require('../database/db');
const config = require('../config/config');
const { sendByeGate, BYE_GATE_CHANNEL_ID } = require('../services/memberGreet');

module.exports = {
  name: 'guildMemberRemove',
  async execute(member) {
    try { require('../database/management').logMember(member.guild.id, member.id, 'leave'); } catch {}
    // Gửi thẻ tạm biệt phong cách GZW tại kênh 1578030905803677737
    await sendByeGate(member).catch(() => {});

    const settings = db.prepare('SELECT welcomeChannelId FROM guild_settings WHERE guildId = ?').get(member.guild.id);
    if (!settings?.welcomeChannelId || settings.welcomeChannelId === BYE_GATE_CHANNEL_ID) return;
    const channel = member.guild.channels.cache.get(settings.welcomeChannelId);
    if (!channel?.isTextBased()) return;

    const embed = new EmbedBuilder()
      .setColor(config.colors.danger)
      .setDescription(`👋 **${member.user.tag}** đã rời khỏi server.`)
      .setTimestamp();

    channel.send({ embeds: [embed] }).catch(() => {});
  }
};
