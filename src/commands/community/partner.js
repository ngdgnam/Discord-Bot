'use strict';

const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const partner = require('../../services/partner');
const perm = require('../../services/perm');
const { isHomeGuild, resolveOwnGuildChannel } = require('../../services/publicGuild');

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

      const home = isHomeGuild(interaction.guildId);
      const ch = home
        ? await resolveOwnGuildChannel(interaction.guild, partner.PARTNER_PROMOTE_CHANNEL_ID)
        : interaction.channel;
      if (!ch || !ch.isTextBased()) {
        return interaction.reply({
          content: `❌ Không tìm thấy kênh quảng bá Partner trong server này.`,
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

      // Lưu hồ sơ Partner đã duyệt để giữ đúng số thứ tự #ID & dùng cho thiệp chúc mừng / DM
      const createdReq = partner.createRequest(interaction.guildId, interaction.channelId, repUser.id, {
        serverName,
        representative: repUser.username,
        serverLink,
        memberCount: '',
        note
      });
      const approvedReq = partner.reviewRequest(createdReq.id, 'approved', interaction.user.id) || createdReq;

      // 1. Gửi thông báo chúc mừng Partner mới (chỉ trong đúng server này, tuyệt đối không rò sang server khác)
      let welcomedOk = false;
      const welcomeCh = home
        ? await resolveOwnGuildChannel(interaction.guild, partner.PARTNER_WELCOME_CHANNEL_ID)
        : null;
      if (welcomeCh?.isTextBased()) {
        const wlcPayload = partner.buildWelcomePartnerPayload(client, interaction.guild, approvedReq);
        welcomedOk = await welcomeCh.send(wlcPayload).then(() => true).catch(() => false);
      }

      // 2. Gửi DM chúc mừng cho đại diện server đối tác
      const dmEmbed = partner.buildApprovedDmEmbed(approvedReq, client);
      const partnerDmOk = await repUser.send({ embeds: [dmEmbed] }).then(() => true).catch(() => false);

      // 3. Gửi DM thông báo cho Đại diện server (Home Guild = GZW_REP_USER_ID; server ngoài = chủ server ngoài)
      let gzwRepDmOk = false;
      const repNotifyId = home ? partner.GZW_REP_USER_ID : interaction.guild.ownerId;
      if (repNotifyId && repNotifyId !== repUser.id) {
        const gzwRep = await client.users.fetch(repNotifyId).catch(() => null);
        if (gzwRep) {
          gzwRepDmOk = await gzwRep.send({
            content: `🤝 **Partner mới vừa được đăng qua /partner list tại ${interaction.guild.name}:** **${serverName}** (Đại diện đối tác: <@${repUser.id}> · ${serverLink})`,
            embeds: [dmEmbed]
          }).then(() => true).catch(() => false);
        }
      }

      // 4. Tự động cấp role Partner (1564296298935361671) nếu đại diện đối tác đang ở trong server
      let roleOk = false;
      const repMember = await interaction.guild.members.fetch(repUser.id).catch(() => null);
      const partnerRole = interaction.guild.roles.cache.get(partner.PARTNER_ROLE_ID)
        || await interaction.guild.roles.fetch(partner.PARTNER_ROLE_ID).catch(() => null);
      if (repMember && partnerRole) {
        roleOk = await repMember.roles.add(partnerRole, `Partner #${approvedReq.id} (/partner list)`).then(() => true).catch(() => false);
      }

      return interaction.reply({
        content: [
          `✅ Đã đăng quảng bá Partner **#${approvedReq.id} — ${serverName}** (đại diện <@${repUser.id}>) tại <#${partner.PARTNER_PROMOTE_CHANNEL_ID}>!`,
          welcomedOk ? `• 🎊 Đã gửi thông báo chúc mừng Partner mới tại <#${partner.PARTNER_WELCOME_CHANNEL_ID}>.` : `• ⚠️ Không gửi được thông báo chúc mừng vào <#${partner.PARTNER_WELCOME_CHANNEL_ID}>.`,
          partnerDmOk ? `• 📩 Đã gửi DM chúc mừng cho đại diện đối tác (<@${repUser.id}>).` : `• ⚠️ Đại diện đối tác (<@${repUser.id}>) đang đóng DM.`,
          gzwRepDmOk ? `• 📩 Đã gửi DM thông báo cho Đại diện GZW (<@${partner.GZW_REP_USER_ID}>).` : `• ⚠️ Không gửi được DM cho Đại diện GZW (<@${partner.GZW_REP_USER_ID}>).`,
          roleOk ? `• 🏷️ Đã cấp role <@&${partner.PARTNER_ROLE_ID}> cho <@${repUser.id}>.` : ''
        ].filter(Boolean).join('\n'),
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
