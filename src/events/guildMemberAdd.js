const config = require('../config/config');
const db = require('../database/db');
const { dispatchWelcome } = require('../services/welcome');

module.exports = {
  name: 'guildMemberAdd',
  async execute(member) {
    try { require('../database/management').logMember(member.guild.id, member.id, 'join'); } catch {}
    if (!config.welcome.enabled) return;

    const settings = db.prepare('SELECT welcomeChannelId, autoRoleId, welcomeMessage, welcomeTitle FROM guild_settings WHERE guildId = ?')
      .get(member.guild.id) || {};

    if (settings.autoRoleId) {
      const role = member.guild.roles.cache.get(settings.autoRoleId);
      if (role) await member.roles.add(role, 'Welcome auto-role').catch(() => {});
    }

    await dispatchWelcome(member, settings);
  }
};
