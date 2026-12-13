'use strict';

const { ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits, MessageFlags } = require('discord.js');
const db = require('../database/db');
const gw = require('../services/giveaways');
const { GZW_COLORS, gzwEmbed } = require('../services/theme');

/** Nút tham gia giveaway (gw_join_<id>, gw_leave_<id>, gw_list_<id>), Tinder & Reaction Role (rr_<roleId>). */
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
      let g = db.prepare('SELECT * FROM giveaways WHERE id = ? AND guildId = ?').get(gid, interaction.guild.id);
      if (!g) {
        g = gw.recoverGiveawayFromMessage(interaction.message, gid, interaction.guild.id);
      }
      if (!g || g.status !== 'RUNNING' || g.endsAt <= Date.now()) {
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.night,
            section: 'Giveaway',
            title: '⏹️ Sự Kiện Đã Kết Thúc',
            description: 'Giveaway này đã khép lại hoặc hết thời gian ghi danh.'
          })],
          flags: MessageFlags.Ephemeral
        });
      }
      if (interaction.user.id === g.hostId) {
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.warning,
            section: 'Giveaway',
            title: '👑 Bạn Là Nhà Tài Trợ Sự Kiện Này',
            description: 'Người tổ chức không thể tự tham gia Giveaway của chính mình.'
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      const res = db.prepare('INSERT OR IGNORE INTO giveaway_entries (giveawayId, userId) VALUES (?, ?)').run(gid, interaction.user.id);
      const total = gw.entryCount(gid);
      const endsSec = Math.floor(Number(g.endsAt) / 1000);

      const leaveRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`gw_leave_${g.id}`)
          .setLabel('Rút khỏi Giveaway')
          .setEmoji('↩️')
          .setStyle(ButtonStyle.Danger)
      );

      if (!res.changes) {
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.info,
            section: 'Giveaway • Trạng Thái Ghi Danh',
            title: `✅ Bạn Đã Ghi Danh Giveaway #${g.id}`,
            description: [
              `🎁 **Phần thưởng:** **${g.prize}**`,
              `⏳ **Mở thưởng:** <t:${endsSec}:R>`,
              `📊 **Tỉ lệ trúng hiện tại:** \`${gw.calcWinRateText(g.winners, total)}\` (\`${total}\` thành viên)`,
              '',
              '> *Nếu muốn huỷ vé tham gia, hãy bấm nút **Rút khỏi Giveaway** bên dưới.*'
            ].join('\n')
          })],
          components: [leaveRow],
          flags: MessageFlags.Ephemeral
        });
      }

      gw.triggerGiveawayBackup();

      await interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'Giveaway • Ghi Danh Thành Công',
          title: `🎉 Đã Nhận Vé Dự Thưởng — #${g.id}!`,
          description: [
            `🎁 **Phần thưởng:** **${g.prize}**`,
            `👑 **Nhà tài trợ:** <@${g.hostId}>`,
            `⏳ **Mở thưởng:** <t:${endsSec}:R>`,
            `📊 **Tỉ lệ trúng hiện tại:** \`${gw.calcWinRateText(g.winners, total)}\` (\`${total}\` người tham gia)`,
            '',
            '📩 *Vé xác nhận chi tiết đã được gửi vào **DM (Tin nhắn riêng)** của bạn!*'
          ].join('\n')
        })],
        components: [leaveRow],
        flags: MessageFlags.Ephemeral
      });

      const dmPayload = gw.buildJoinDmPayload(client, interaction.guild, g, {
        messageUrl: interaction.message?.url || null,
        totalEntries: total
      });
      interaction.user.send(dmPayload).catch(() => {});

      return interaction.message.edit(gw.buildMessage(g, false, { client, guild: interaction.guild })).catch(() => {});
    }

    if (id.startsWith('gw_leave_')) {
      const gid = Number(id.slice(9));
      const g = db.prepare('SELECT * FROM giveaways WHERE id = ? AND guildId = ?').get(gid, interaction.guild.id);
      if (!g || g.status !== 'RUNNING' || g.endsAt <= Date.now()) {
        return interaction.update({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.night,
            section: 'Giveaway',
            title: '⏹️ Sự Kiện Đã Kết Thúc',
            description: 'Giveaway này đã kết thúc nên không thể thay đổi trạng thái tham gia.'
          })],
          components: []
        });
      }

      const removed = db.prepare('DELETE FROM giveaway_entries WHERE giveawayId = ? AND userId = ?').run(gid, interaction.user.id).changes > 0;
      if (removed) {
        gw.triggerGiveawayBackup();
        gw.refreshMessage(client, g, false).catch(() => {});
      }

      return interaction.update({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.warning,
          section: 'Giveaway • Đã Huỷ Ghi Danh',
          title: `↩️ Đã Rút Khỏi Giveaway #${g.id}`,
          description: removed
            ? `Bạn đã rút vé tham gia khỏi Giveaway **${g.prize}**. Bạn có thể bấm **🎉 Tham Gia Ngay** trên bài đăng bất cứ lúc nào để vào lại.`
            : 'Bạn hiện không còn trong danh sách tham gia Giveaway này.'
        })],
        components: []
      });
    }

    if (id.startsWith('gw_list_')) {
      const gid = Number(id.slice(8));
      let g = db.prepare('SELECT * FROM giveaways WHERE id = ? AND guildId = ?').get(gid, interaction.guild.id);
      if (!g) {
        g = gw.recoverGiveawayFromMessage(interaction.message, gid, interaction.guild.id);
      }
      if (!g) {
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.warning,
            section: 'Giveaway',
            title: 'ℹ️ Không Tìm Thấy Dữ Liệu',
            description: 'Không tìm thấy thông tin của sự kiện Giveaway này.'
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      const rows = db.prepare('SELECT userId FROM giveaway_entries WHERE giveawayId = ?').all(gid);
      const preview = rows.slice(0, 30).map((r, i) => `\`${String(i + 1).padStart(2, '0')}.\` <@${r.userId}>`);
      const extra = rows.length > 30 ? `\n*… và **${rows.length - 30}** thành viên khác.*` : '';
      const joined = rows.some((r) => r.userId === interaction.user.id);

      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: `${interaction.guild.name} • Danh Sách Ghi Danh`,
          title: `👥 Danh Sách Tham Gia Giveaway #${g.id} (${rows.length})`,
          description: [
            `🎁 **Phần thưởng:** **${g.prize}** · 🏆 **Số giải:** \`${g.winners}\``,
            `🎟️ **Trạng thái của bạn:** ${joined ? '✅ **Đã ghi danh**' : '▫️ *Chưa tham gia*'} · 📊 **Tỉ lệ trúng:** \`${gw.calcWinRateText(g.winners, rows.length)}\``,
            '',
            rows.length ? `${preview.join('\n')}${extra}` : '*Chưa có thành viên nào ghi danh — hãy là người đầu tiên!*'
          ].join('\n')
        })],
        allowedMentions: { parse: [] },
        flags: MessageFlags.Ephemeral
      });
    }

    if (id.startsWith('rr_')) {
      const roleId = id.slice(3);
      const row = db.prepare('SELECT 1 FROM reaction_roles WHERE messageId = ? AND roleId = ?').get(interaction.message.id, roleId);
      const role = interaction.guild.roles.cache.get(roleId);
      if (!row || !role) return interaction.reply({ content: '❌ Role này không còn khả dụng.', flags: MessageFlags.Ephemeral });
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
