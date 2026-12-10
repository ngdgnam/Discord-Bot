'use strict';

const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const guildSvc = require('../../services/guild');
const core = require('../../config/core');

module.exports = {
  group: 'THE VEIL RPG',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('guild')
    .setDescription('Hệ thống Bang Hội RPG: thành lập, gia nhập, kho chung, nâng cấp công trình & bảng xếp hạng')
    .setDMPermission(false)
    .addSubcommand((sub) => sub
      .setName('create')
      .setDescription(`Thành lập Bang Hội mới (${guildSvc.CREATE_COST} Coin)`)
      .addStringOption((o) => o.setName('ten').setDescription('Tên bang hội').setRequired(true).setMinLength(2).setMaxLength(30))
      .addStringOption((o) => o.setName('tag').setDescription('Tag viết tắt (2-6 ký tự A-Z/0-9)').setRequired(true).setMinLength(2).setMaxLength(6))
      .addStringOption((o) => o.setName('mo-ta').setDescription('Tôn chỉ / mô tả bang hội').setMaxLength(140)))
    .addSubcommand((sub) => sub.setName('info').setDescription('Xem thông tin Bang Hội hiện tại của bạn'))
    .addSubcommand((sub) => sub
      .setName('join')
      .setDescription('Gia nhập một Bang Hội theo Tag hoặc Tên')
      .addStringOption((o) => o.setName('bang').setDescription('Tag hoặc tên bang hội').setRequired(true)))
    .addSubcommand((sub) => sub.setName('leave').setDescription('Rời khỏi Bang Hội hiện tại'))
    .addSubcommand((sub) => sub
      .setName('donate')
      .setDescription('Đóng góp Coin vào Kho Chung Bang Hội để tăng cấp & danh vọng')
      .addIntegerOption((o) => o.setName('so-coin').setDescription('Số Coin muốn đóng góp (tối thiểu 10)').setRequired(true).setMinValue(10)))
    .addSubcommand((sub) => sub
      .setName('upgrade')
      .setDescription('Nâng cấp công trình Bang Hội bằng Kho Chung (Chủ hội / Phó hội)')
      .addStringOption((o) => o.setName('cong-trinh').setDescription('Chọn công trình').setRequired(true).addChoices(
        { name: '🔬 Phòng Nghiên Cứu (Tri thức & Hồ sơ Quỷ Dị)', value: 'research' },
        { name: '🏋️ Khu Huấn Luyện (Tu luyện & Pet)', value: 'training' }
      )))
    .addSubcommand((sub) => sub.setName('top').setDescription('Bảng xếp hạng Bang Hội toàn server')),

  async execute(interaction) {
    const guildId = interaction.guildId;
    const userId = interaction.user.id;
    const sub = interaction.options.getSubcommand();

    if (sub === 'create') {
      const name = interaction.options.getString('ten', true);
      const tag = interaction.options.getString('tag', true);
      const description = interaction.options.getString('mo-ta') || '';
      const res = guildSvc.createGuild(guildId, userId, { name, tag, description });
      if (res.error === 'ALREADY_IN_GUILD') return interaction.reply({ content: '❌ Bạn đã ở trong một Bang Hội rồi!', flags: MessageFlags.Ephemeral });
      if (res.error === 'NOT_ENOUGH_COINS') return interaction.reply({ content: `❌ Cần **${res.cost}** ${core.currency.emoji} để lập bang (hiện có ${res.bal}).`, flags: MessageFlags.Ephemeral });
      if (res.error === 'INVALID_INPUT') return interaction.reply({ content: '❌ Tên hoặc Tag bang không hợp lệ (Tag chỉ gồm A-Z, 0-9, 2-6 ký tự).', flags: MessageFlags.Ephemeral });
      if (res.error === 'DUPLICATE') return interaction.reply({ content: '❌ Tên hoặc Tag bang hội đã tồn tại!', flags: MessageFlags.Ephemeral });
      return interaction.reply({ content: `🏰 **THÀNH LẬP BANG HỘI THÀNH CÔNG!** Chào mừng **[${res.guild.tag}] ${res.guild.name}**!` });
    }

    if (sub === 'join') {
      const q = interaction.options.getString('bang', true);
      const res = guildSvc.joinGuild(guildId, userId, q);
      if (res.error === 'ALREADY_IN_GUILD') return interaction.reply({ content: '❌ Bạn đã ở trong một Bang Hội rồi!', flags: MessageFlags.Ephemeral });
      if (res.error === 'NOT_FOUND') return interaction.reply({ content: '❌ Không tìm thấy Bang Hội nào khớp với tên/tag này.', flags: MessageFlags.Ephemeral });
      return interaction.reply({ content: `✅ Bạn đã gia nhập bang **[${res.guild.tag}] ${res.guild.name}** với vai trò **Recruit**!` });
    }

    if (sub === 'leave') {
      const res = guildSvc.leaveGuild(guildId, userId);
      if (res.error === 'NOT_IN_GUILD') return interaction.reply({ content: '❌ Bạn chưa gia nhập Bang Hội nào.', flags: MessageFlags.Ephemeral });
      if (res.error === 'LEADER_CANNOT_LEAVE') return interaction.reply({ content: '❌ Chủ hội không thể rời bang!', flags: MessageFlags.Ephemeral });
      return interaction.reply({ content: `👋 Bạn đã rời khỏi bang **[${res.guild.tag}] ${res.guild.name}**.` });
    }

    if (sub === 'top') {
      const rows = guildSvc.getGuildLeaderboard(guildId, 10);
      const embed = new EmbedBuilder()
        .setColor(0xf59e0b)
        .setTitle('🏆 Bảng Xếp Hạng Bang Hội')
        .setDescription(
          rows.length
            ? rows.map((g, i) => `**#${i + 1}** **[${g.tag}] ${g.name}** — Lv.${g.level} · 👥 ${g.memberCount} thành viên · ⭐ Danh vọng ${g.reputation}`).join('\n')
            : '_Chưa có Bang Hội nào được thành lập. Dùng `/guild create` để mở đường!_'
        );
      return interaction.reply({ embeds: [embed] });
    }

    const cur = guildSvc.getMemberGuild(guildId, userId);
    if (!cur) return interaction.reply({ content: '🏰 Bạn chưa gia nhập Bang Hội nào. Dùng `/guild create` hoặc `/guild join`!', flags: MessageFlags.Ephemeral });

    if (sub === 'info') {
      const members = guildSvc.getGuildMembers(cur.guild.id);
      const embed = new EmbedBuilder()
        .setColor(core.brandColor)
        .setTitle(`${cur.guild.emblem} [${cur.guild.tag}] ${cur.guild.name} — Cấp ${cur.guild.level}`)
        .setDescription(cur.guild.description || '_Chưa có mô tả bang hội._')
        .addFields(
          { name: '👑 Chủ hội', value: `<@${cur.guild.leaderId}>`, inline: true },
          { name: '👥 Thành viên', value: `${members.length} người`, inline: true },
          { name: '💰 Kho chung', value: `${cur.guild.treasuryCoins.toLocaleString('vi-VN')} ${core.currency.emoji}`, inline: true },
          { name: '🔬 Phòng Nghiên Cứu', value: `Cấp ${cur.guild.researchLv}`, inline: true },
          { name: '🏋️ Khu Huấn Luyện', value: `Cấp ${cur.guild.trainingLv}`, inline: true },
          { name: '⭐ Danh vọng', value: `${cur.guild.reputation}`, inline: true }
        )
        .setFooter({ text: `Vai trò của bạn: ${guildSvc.ROLES[cur.member.role]?.label || cur.member.role} · Đóng góp: ${cur.member.contribution} Coin` });
      return interaction.reply({ embeds: [embed] });
    }

    if (sub === 'donate') {
      const amount = interaction.options.getInteger('so-coin', true);
      const res = guildSvc.donateToGuild(guildId, userId, amount);
      if (res.error === 'NOT_ENOUGH_COINS') return interaction.reply({ content: `❌ Bạn chỉ có **${res.bal}** ${core.currency.emoji}.`, flags: MessageFlags.Ephemeral });
      return interaction.reply({
        content: `💰 Bạn đã đóng góp **${res.coins}** ${core.currency.emoji} vào Kho Chung **[${res.guild.tag}]** (+${res.xpGain} EXP Bang)${res.leveledUp ? ` · 🎉 **BANG THĂNG CẤP ${res.guild.level}!**` : ''}`
      });
    }

    if (sub === 'upgrade') {
      const facility = interaction.options.getString('cong-trinh', true);
      const res = guildSvc.upgradeFacility(guildId, userId, facility);
      if (res.error === 'NO_PERMISSION') return interaction.reply({ content: '❌ Chỉ Chủ hội hoặc Phó hội mới có quyền nâng cấp công trình!', flags: MessageFlags.Ephemeral });
      if (res.error === 'LOW_TREASURY') return interaction.reply({ content: `❌ Kho chung cần **${res.cost}** ${core.currency.emoji} (hiện có ${res.current}).`, flags: MessageFlags.Ephemeral });
      const label = facility === 'research' ? '🔬 Phòng Nghiên Cứu' : '🏋️ Khu Huấn Luyện';
      return interaction.reply({ content: `🛠️ Đã nâng cấp **${label}** lên **Cấp ${res.newLevel}** (-${res.cost} Coin từ Kho Chung)!` });
    }
  }
};
