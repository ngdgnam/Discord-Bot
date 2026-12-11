const { EmbedBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const db = require('../database/db');
const gw = require('../services/giveaways');

/** Nút tham gia giveaway (gw_join_<id>) và nút nhận role (rr_<roleId>). */
module.exports = {
  name: 'interactionCreate',
  async execute(interaction, client) {
    if ((!interaction.isButton() && !interaction.isStringSelectMenu() && !interaction.isModalSubmit()) || !interaction.guild) return;
    const id = interaction.customId;

    if (id.startsWith('dating:')) {
      try {
        return await require('../commands/community/social').handleButton(interaction, client);
      } catch (err) {
        const code = Number(err?.code ?? err?.rawError?.code);
        if (code === 40060 || code === 10062) return;
        console.error('⚠️  Lỗi xử lý Tinder interaction:', err);
        if (!interaction.replied && !interaction.deferred) {
          return interaction.reply({ content: '❌ Không thể xử lý thao tác Tinder lúc này. Hãy thử lại!', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        return;
      }
    }

    if (id.startsWith('gw_join_')) {
      const gid = Number(id.slice(8));
      const g = db.prepare('SELECT * FROM giveaways WHERE id = ? AND guildId = ?').get(gid, interaction.guild.id);
      if (!g || g.status !== 'RUNNING' || g.endsAt <= Date.now()) {
        return interaction.reply({ content: '⏹️ Giveaway này đã kết thúc.', flags: MessageFlags.Ephemeral });
      }
      if (interaction.user.id === g.hostId) return interaction.reply({ content: '❌ Người tổ chức không thể tham gia giveaway của chính mình.', flags: MessageFlags.Ephemeral });
      const res = db.prepare('INSERT OR IGNORE INTO giveaway_entries (giveawayId, userId) VALUES (?, ?)').run(gid, interaction.user.id);
      if (!res.changes) {
        db.prepare('DELETE FROM giveaway_entries WHERE giveawayId = ? AND userId = ?').run(gid, interaction.user.id);
        await interaction.reply({ content: '↩️ Bạn đã rút khỏi giveaway.', flags: MessageFlags.Ephemeral });
      } else {
        await interaction.reply({ content: '🎉 Bạn đã tham gia giveaway! Tin nhắn xác nhận đã được gửi vào DM của bạn. Bấm lại để rút.', flags: MessageFlags.Ephemeral });
        const dmEmbed = new EmbedBuilder()
          .setColor(0x7c3aed)
          .setTitle('🎉 Xác Nhận Tham Gia Giveaway')
          .setDescription([
            `Bạn đã đăng ký tham gia giveaway tại **${interaction.guild.name}**!`,
            '',
            `🎁 **Phần thưởng:** ${g.prize}`,
            `👤 **Tổ chức bởi:** <@${g.hostId}>`,
            `⏰ **Kết thúc:** <t:${Math.floor(g.endsAt / 1000)}:R> (<t:${Math.floor(g.endsAt / 1000)}:F>)`,
            interaction.message?.url ? `🔗 **[Xem bài đăng Giveaway](${interaction.message.url})**` : ''
          ].filter(Boolean).join('\n'))
          .setThumbnail(interaction.guild.iconURL({ size: 256 }) || undefined)
          .setFooter({ text: `Giveaway ID #${g.id} • Chúc bạn may mắn!` })
          .setTimestamp();
        interaction.user.send({ embeds: [dmEmbed] }).catch(() => {});
      }
      return interaction.message.edit(gw.buildMessage(g, false, { client, guild: interaction.guild })).catch(() => {});
    }

    if (id.startsWith('rr_')) {
      const roleId = id.slice(3);
      const row = db.prepare('SELECT 1 FROM reaction_roles WHERE messageId = ? AND roleId = ?').get(interaction.message.id, roleId);
      const role = interaction.guild.roles.cache.get(roleId);
      if (!row || !role) return interaction.reply({ content: '❌ Role này không còn khả dụng.', flags: MessageFlags.Ephemeral });
      // Kiểm tra lại lúc bấm: role có thể đã được cấp thêm quyền nguy hiểm sau khi tạo bảng
      const me = interaction.guild.members.me;
      if (role.managed || role.position >= me.roles.highest.position
        || role.permissions.has(PermissionFlagsBits.Administrator) || role.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return interaction.reply({ content: '❌ Role này hiện không được phép tự nhận.', flags: MessageFlags.Ephemeral });
      }
      const has = interaction.member.roles.cache.has(roleId);
      await (has ? interaction.member.roles.remove(role, 'reaction role') : interaction.member.roles.add(role, 'reaction role'))
        .then(() => interaction.reply({ content: has ? `➖ Đã bỏ role **${role.name}**.` : `➕ Đã nhận role **${role.name}**.`, flags: MessageFlags.Ephemeral }))
        .catch(() => interaction.reply({ content: '❌ Bot không đủ quyền để đổi role này.', flags: MessageFlags.Ephemeral }));
    }
  }
};
