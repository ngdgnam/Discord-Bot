'use strict';

const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const partner = require('../../services/partner');
const perm = require('../../services/perm');

module.exports = {
  group: 'Cộng đồng',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('partner')
    .setDescription('Hệ thống Partner GZW: điền đơn đăng ký hợp tác & quảng bá đối tác')
    .setDMPermission(false)
    .addSubcommand((sub) => sub
      .setName('apply')
      .setDescription('Mở form đăng ký Partner (gửi vào kênh ticket để Staff duyệt)'))
    .addSubcommand((sub) => sub
      .setName('list')
      .setDescription('Quảng bá server Partner lên kênh đối tác (Chỉ Admin)')
      .addUserOption((o) => o.setName('dai-dien').setDescription('Người đại diện server đối tác').setRequired(true))
      .addStringOption((o) => o.setName('link-server').setDescription('Link mời server đối tác (https://discord.gg/...)').setRequired(true).setMaxLength(200))
      .addStringOption((o) => o.setName('ten-server').setDescription('Tên server đối tác').setRequired(true).setMaxLength(100))
      .addStringOption((o) => o.setName('mo-ta').setDescription('Giới thiệu ngắn về server đối tác (tuỳ chọn)').setMaxLength(500)))
    .addSubcommand((sub) => sub
      .setName('reset')
      .setDescription('Reset toàn bộ danh sách Partner về 0 và đếm lại từ #1 (Chỉ Admin)')),

  async execute(interaction, client) {
    const sub = interaction.options.getSubcommand();

    if (sub === 'apply') {
      return interaction.showModal(partner.buildPartnerModal());
    }

    if (sub === 'list') {
      const denied = perm.require(interaction, 'admin');
      if (denied) return interaction.reply({ content: denied, flags: MessageFlags.Ephemeral });

      const repUser = interaction.options.getUser('dai-dien', true);
      const serverLink = interaction.options.getString('link-server', true).trim();
      const serverName = interaction.options.getString('ten-server', true).trim();
      const note = interaction.options.getString('mo-ta')?.trim() || '';

      const ch = interaction.guild.channels.cache.get(partner.PARTNER_PROMOTE_CHANNEL_ID)
        || await client.channels.fetch(partner.PARTNER_PROMOTE_CHANNEL_ID).catch(() => null);
      if (!ch || !ch.isTextBased()) {
        return interaction.reply({
          content: `❌ Không tìm thấy kênh quảng bá Partner (\`${partner.PARTNER_PROMOTE_CHANNEL_ID}\`).`,
          flags: MessageFlags.Ephemeral
        });
      }

      const payload = partner.buildPromotePayload(client, interaction.guild, {
        serverName,
        repUserId: repUser.id,
        repLabel: repUser.username,
        serverLink,
        note
      });

      const sent = await ch.send(payload).catch(() => null);
      if (!sent) {
        return interaction.reply({
          content: `❌ Bot không có quyền gửi tin nhắn vào <#${partner.PARTNER_PROMOTE_CHANNEL_ID}>.`,
          flags: MessageFlags.Ephemeral
        });
      }

      return interaction.reply({
        content: `✅ Đã đăng quảng bá Partner **${serverName}** (đại diện <@${repUser.id}>) tại <#${partner.PARTNER_PROMOTE_CHANNEL_ID}>!`,
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] }
      });
    }

    if (sub === 'reset') {
      const denied = perm.require(interaction, 'admin');
      if (denied) return interaction.reply({ content: denied, flags: MessageFlags.Ephemeral });

      const res = partner.resetPartners(interaction.guildId);
      return interaction.reply({
        content: `🔄 Đã reset danh sách Partner về **0** (đã xoá **${res.deleted}** hồ sơ${res.resetCounter ? ', bộ đếm đã quay về `#1`' : ''})!`,
        flags: MessageFlags.Ephemeral
      });
    }
  }
};
