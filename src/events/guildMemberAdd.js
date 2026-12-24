'use strict';

const config = require('../config/config');
const { welcomeMember } = require('../services/catchUp');
const { sendWelcomeGate } = require('../services/memberGreet');
const { checkYoungAccountAntiNuke, assignAutoRoles } = require('../services/joinGuard');
const receptionist = require('../services/receptionist');
const statbot = require('../services/statbot');

module.exports = {
  name: 'guildMemberAdd',
  async execute(member) {
    try { require('../database/management').logMember(member.guild.id, member.id, 'join'); } catch {}
    statbot.trackMemberJoinInvite(member).catch(() => {});

    // 1. Quét Anti-Nuke tài khoản dưới 7 ngày (auto kick, >3 lần auto ban + DM + báo kênh 1562827078099796028)
    const blocked = await checkYoungAccountAntiNuke(member).catch(() => false);
    if (blocked) return;

    // 1b. Ghi nhận mem mới hợp lệ để mở cửa sổ tính điểm wlc cho Ban Lễ Tân (1 mem mới = tối đa 1 lần wlc/Lễ Tân)
    try { receptionist.registerNewMemberJoin(member); } catch { /* bỏ qua */ }

    // 2. Auto Role mặc định cho thành viên mới hợp lệ
    assignAutoRoles(member).catch(() => {});

    // 3. Hệ thống chào mem tại cổng 1539496643026747452 (độc lập với chào tự động 1539497707834572800)
    sendWelcomeGate(member).catch(() => {});
    if (!config.welcome.enabled) return;

    // 4. Sổ cái chào mừng tự động (1539497707834572800)
    await welcomeMember(member, { source: 'live' });
  }
};
