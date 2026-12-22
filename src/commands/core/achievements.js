'use strict';

const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const eco = require('../../database/economy');
const { colorFor } = require('../../services/coreUi');
const { awardAchievement } = require('../../services/coreLogic');
const perm = require('../../services/perm');
const gzw = require('../../config/core');
const safety = require('../../database/safety');

module.exports = {
  group: 'GZW CORE',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('achievements')
    .setDescription('Xem thành tích của bạn hoặc trao thành tích cho thành viên (Quản trị)')
    .setDMPermission(false)
    .addSubcommand((s) => s.setName('view').setDescription('Xem danh sách thành tích đã đạt và chưa đạt của bạn'))
    .addSubcommand((s) => s.setName('grant').setDescription('(Quản trị) Trao thành tích cho thành viên (giải đấu, vinh danh...)')
      .addUserOption((o) => o.setName('user').setDescription('Thành viên').setRequired(true))
      .addStringOption((o) => o.setName('thanh-tich').setDescription('Thành tích').setRequired(true)
        .addChoices(...gzw.achievements.map((a) => ({ name: a.name, value: a.id }))))),

  async execute(interaction) {
    const gid = interaction.guild.id;
    const uid = interaction.user.id;
    const sub = interaction.options.getSubcommand(false) || 'view';

    if (sub === 'grant') {
      const denied = perm.require(interaction, 'admin');
      if (denied) return interaction.reply({ content: denied, flags: MessageFlags.Ephemeral });
      const user = interaction.options.getUser('user', true);
      const id = interaction.options.getString('thanh-tich', true);
      if (user.bot) return interaction.reply({ content: '❌ Không áp dụng cho bot.', flags: MessageFlags.Ephemeral });

      const res = await awardAchievement(interaction.guild, user.id, id, uid);
      if (res.granted) safety.audit(gid, uid, 'achievement.grant', user.id, id);
      const roleNote = res.roleAssigned
        ? `Đã gán role **${res.def.role}**.`
        : `Chưa gán role — hãy tạo role tên đúng \`${res.def.role}\` trong server.`;

      const embed = new EmbedBuilder()
        .setColor(gzw.brandColor)
        .setDescription(res.granted
          ? `🏅 ${user} nhận thành tích **${res.def.name}**.\n${roleNote}`
          : `ℹ️ ${user} đã có thành tích **${res.def.name}** từ trước.\n${roleNote}`);
      return interaction.reply({ embeds: [embed], allowedMentions: { users: [user.id] } });
    }

    const earned = new Set(eco.listAchievements(gid, uid).map((a) => a.achievementId));
    const lines = gzw.achievements.map((a) => {
      const how = a.auto ? a.desc : `${a.desc} (do ban tổ chức trao)`;
      return `${earned.has(a.id) ? '🏅' : '🔒'} **${a.name}** — ${how}${a.reward ? ` · thưởng ${a.reward} ${gzw.currency.emoji}` : ''}`;
    });
    const embed = new EmbedBuilder()
      .setColor(colorFor(eco.getWallet(gid, uid)))
      .setTitle(`🏅 Thành tích (${earned.size}/${gzw.achievements.length})`)
      .setDescription(lines.join('\n'))
      .setFooter({ text: 'Thành tích được lưu vĩnh viễn và không thể mua trong shop' });
    return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  }
};
