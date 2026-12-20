'use strict';

const { SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { getUser, addXp, removeXp, xpForNextLevel, getRank } = require('../../database/levels');
const { isSuper } = require('../../services/superAdmin');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');
const config = require('../../config/config');

function isXpAdmin(interaction) {
  if (isSuper(interaction.user.id)) return true;
  if (interaction.guild?.ownerId === interaction.user.id) return true;
  return Boolean(
    interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
    || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)
  );
}

module.exports = {
  group: 'Leveling',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('rank')
    .setDescription('Xem cấp độ & XP thành viên, hoặc cộng/trừ XP (Admin)')
    .setDMPermission(false)
    .addSubcommand((s) => s.setName('view').setDescription('Xem cấp độ & XP của bạn hoặc người khác')
      .addUserOption((opt) => opt.setName('user').setDescription('Thành viên muốn xem')))
    .addSubcommand((s) => s.setName('xp-add').setDescription('(Quản trị) Cộng XP cho một thành viên')
      .addUserOption((opt) => opt.setName('user').setDescription('Thành viên nhận XP').setRequired(true))
      .addIntegerOption((opt) => opt.setName('so-xp').setDescription('Số XP cần cộng').setRequired(true).setMinValue(1).setMaxValue(100000)))
    .addSubcommand((s) => s.setName('xp-remove').setDescription('(Quản trị) Trừ XP của một thành viên')
      .addUserOption((opt) => opt.setName('user').setDescription('Thành viên bị trừ XP').setRequired(true))
      .addIntegerOption((opt) => opt.setName('so-xp').setDescription('Số XP cần trừ').setRequired(true).setMinValue(1).setMaxValue(100000))),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();

    if (sub === 'xp-add' || sub === 'xp-remove') {
      if (!isXpAdmin(interaction)) {
        return interaction.reply({ content: '❌ Chỉ Quản trị viên mới có quyền cộng/trừ XP!', flags: MessageFlags.Ephemeral });
      }
      const target = interaction.options.getUser('user', true);
      const amount = interaction.options.getInteger('so-xp', true);

      if (sub === 'xp-add') {
        addXp(interaction.guild.id, target.id, amount);
      } else {
        removeXp(interaction.guild.id, target.id, amount);
      }

      const updated = getUser(interaction.guild.id, target.id);
      const needed = xpForNextLevel(updated.level);
      return interaction.reply({
        embeds: [gzwEmbed(interaction.client, {
          color: sub === 'xp-add' ? GZW_COLORS.success : GZW_COLORS.warning,
          section: 'GZW Leveling • Quản Trị XP',
          title: sub === 'xp-add' ? `➕ Đã Cộng ${amount.toLocaleString('vi-VN')} XP` : `➖ Đã Trừ ${amount.toLocaleString('vi-VN')} XP`,
          description: `Thành viên: <@${target.id}> → **Level ${updated.level}** (\`${updated.xp} / ${needed} XP\`)`
        })],
        allowedMentions: { parse: [] }
      });
    }

    const target = interaction.options.getUser('user') || interaction.user;
    const user = getUser(interaction.guild.id, target.id);
    const rank = getRank(interaction.guild.id, target.id);
    const needed = xpForNextLevel(user.level);

    const embed = new EmbedBuilder()
      .setColor(config.colors.primary)
      .setTitle(`📊 Rank của ${target.username}`)
      .setThumbnail(target.displayAvatarURL())
      .addFields(
        { name: 'Hạng', value: `#${rank}`, inline: true },
        { name: 'Cấp độ', value: `${user.level}`, inline: true },
        { name: 'XP', value: `${user.xp} / ${needed}`, inline: true }
      );

    await interaction.reply({ embeds: [embed] });
  }
};
