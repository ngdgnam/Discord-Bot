const config = require('../config/config');
const { welcomeMember } = require('../services/catchUp');
const { sendWelcomeGate } = require('../services/memberGreet');

module.exports = {
  name: 'guildMemberAdd',
  async execute(member) {
    try { require('../database/management').logMember(member.guild.id, member.id, 'join'); } catch {}
    // Hệ thống chào mem tại cổng 1539496643026747452 (độc lập với chào tự động 1539497707834572800)
    sendWelcomeGate(member).catch(() => {});
    if (!config.welcome.enabled) return;

    // Đi qua sổ cái chào mừng: mỗi lượt vào chỉ chào 1 lần (live / quét bù / thử lại dùng chung).
    await welcomeMember(member, { source: 'live' });
  }
};
