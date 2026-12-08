const config = require('../config/config');
const { welcomeMember } = require('../services/catchUp');

module.exports = {
  name: 'guildMemberAdd',
  async execute(member) {
    try { require('../database/management').logMember(member.guild.id, member.id, 'join'); } catch {}
    if (!config.welcome.enabled) return;

    // Đi qua sổ cái chào mừng: mỗi lượt vào chỉ chào 1 lần (live / quét bù / thử lại dùng chung).
    await welcomeMember(member, { source: 'live' });
  }
};
