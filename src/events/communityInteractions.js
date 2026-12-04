const { PermissionFlagsBits } = require('discord.js');
const db = require('../database/db');
const gw = require('../services/giveaways');
const { installInteractionStyle } = require('../services/interactionStyle');

/** Nút tham gia giveaway (gw_join_<id>) và nút nhận role (rr_<roleId>). */
module.exports = {
  name: 'interactionCreate',
  async execute(interaction, client) {
    installInteractionStyle(interaction);
    if (interaction.isModalSubmit() && interaction.customId === 'pet:start:modal') {
      return require('../commands/core/pet').handlePetModal(interaction);
    }
    if (interaction.isButton() && interaction.customId.startsWith('pet:')) {
      return require('../commands/core/pet').handlePetButton(interaction);
    }
    if (interaction.isButton() && interaction.customId.startsWith('hoso:')) {
      const hoso = require('../commands/community/hoso');
      return hoso.handleCardButton(interaction);
    }
    if (interaction.isButton() && interaction.customId.startsWith('tarot:')) {
      const settings = db.prepare('SELECT channelId FROM tarot_settings WHERE guildId = ?').get(interaction.guildId);
      if (!settings?.channelId) return interaction.reply({ content: 'Kênh Tarot chưa được thiết lập.', flags: 64 });
      if (interaction.channelId !== settings.channelId) return interaction.reply({ content: `Hãy dùng panel Tarot trong <#${settings.channelId}>.`, flags: 64 });
      const { drawCards } = require('../services/tarot');
      const core = require('../config/core');
      const { EmbedBuilder } = require('discord.js');
      const count = interaction.customId === 'tarot:three' ? 3 : 1;
      const draws = drawCards(count);
      const positions = count === 3 ? ['Quá khứ', 'Hiện tại', 'Tương lai'] : ['Thông điệp hôm nay'];
      const summary = new EmbedBuilder().setColor(core.brandColor)
        .setTitle(count === 3 ? '🔮 Tarot — Quá khứ · Hiện tại · Tương lai' : '🔮 Tarot — Lá bài dành cho bạn')
        .setDescription('Chọn lá là góc nhìn để suy ngẫm, không thay thế quyết định chuyên môn.')
        .setFooter({ text: 'GZW • Tarot' });
      if (count === 1) {
        const draw = draws[0];
        summary.addFields(
          { name: positions[0], value: `**${draw.name}** — ${draw.reversed ? 'Ngược chiều' : 'Thuận chiều'}` },
          { name: 'Thông điệp', value: draw.meaning }
        ).setThumbnail(draw.imageUrl);
        return interaction.reply({ embeds: [summary], flags: 64 });
      }
      const embeds = draws.map((draw, index) => new EmbedBuilder().setColor(core.brandColor)
        .setTitle(`${positions[index]} · ${draw.name}`)
        .setDescription(`**${draw.reversed ? 'Ngược chiều' : 'Thuận chiều'}**\n${draw.meaning}`)
        .setImage(draw.imageUrl));
      return interaction.reply({ embeds: [summary, ...embeds], flags: 64 });
    }
    if (interaction.isButton() && interaction.customId === 'confession:open') {
      const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder } = require('discord.js');
      const modal = new ModalBuilder().setCustomId(`confession:submit:${interaction.guildId}`).setTitle('Gửi Confession ẩn danh');
      modal.addComponents(new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId('noi-dung').setLabel('Nội dung confession').setStyle(TextInputStyle.Paragraph)
          .setRequired(true).setMinLength(5).setMaxLength(1500).setPlaceholder('Viết điều bạn muốn chia sẻ...')
      ));
      return interaction.showModal(modal);
    }
    if (interaction.isModalSubmit() && interaction.customId.startsWith('confession:')) {
      return require('../commands/community/social').handleModalSubmit(interaction);
    }
    if (interaction.isButton() && interaction.customId.startsWith('confession:report:')) {
      return require('../commands/community/social').handleReport(interaction);
    }
    if (!interaction.isButton() || !interaction.guild) return;
    const id = interaction.customId;

    if (id.startsWith('dating:')) {
      return require('../commands/community/social').handleButton(interaction, client);
    }

    if (id.startsWith('gw_join_')) {
      const gid = Number(id.slice(8));
      const g = db.prepare('SELECT * FROM giveaways WHERE id = ? AND guildId = ?').get(gid, interaction.guild.id);
      if (!g || g.status !== 'RUNNING' || g.endsAt <= Date.now()) {
        return interaction.reply({ content: '⏹️ Giveaway này đã kết thúc.', ephemeral: true });
      }
      if (interaction.user.id === g.hostId) return interaction.reply({ content: '❌ Người tổ chức không thể tham gia giveaway của chính mình.', ephemeral: true });
      const res = db.prepare('INSERT OR IGNORE INTO giveaway_entries (giveawayId, userId) VALUES (?, ?)').run(gid, interaction.user.id);
      if (!res.changes) {
        db.prepare('DELETE FROM giveaway_entries WHERE giveawayId = ? AND userId = ?').run(gid, interaction.user.id);
        await interaction.reply({ content: '↩️ Bạn đã rút khỏi giveaway.', ephemeral: true });
      } else {
        await interaction.reply({ content: '🎉 Bạn đã tham gia giveaway. Bấm lại để rút.', ephemeral: true });
      }
      return interaction.message.edit(gw.buildMessage(g)).catch(() => {});
    }

    if (id.startsWith('rr_')) {
      const roleId = id.slice(3);
      const row = db.prepare('SELECT 1 FROM reaction_roles WHERE messageId = ? AND roleId = ?').get(interaction.message.id, roleId);
      const role = interaction.guild.roles.cache.get(roleId);
      if (!row || !role) return interaction.reply({ content: '❌ Role này không còn khả dụng.', ephemeral: true });
      // Kiểm tra lại lúc bấm: role có thể đã được cấp thêm quyền nguy hiểm sau khi tạo bảng
      const me = interaction.guild.members.me;
      if (role.managed || role.position >= me.roles.highest.position
        || role.permissions.has(PermissionFlagsBits.Administrator) || role.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return interaction.reply({ content: '❌ Role này hiện không được phép tự nhận.', ephemeral: true });
      }
      const has = interaction.member.roles.cache.has(roleId);
      await (has ? interaction.member.roles.remove(role, 'reaction role') : interaction.member.roles.add(role, 'reaction role'))
        .then(() => interaction.reply({ content: has ? `➖ Đã bỏ role **${role.name}**.` : `➕ Đã nhận role **${role.name}**.`, ephemeral: true }))
        .catch(() => interaction.reply({ content: '❌ Bot không đủ quyền để đổi role này.', ephemeral: true }));
    }
  }
};
