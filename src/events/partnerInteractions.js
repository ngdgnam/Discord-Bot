'use strict';

const { MessageFlags } = require('discord.js');
const partner = require('../services/partner');
const tickets = require('../services/tickets');
const { getCommerceSettings } = require('../services/commerce');

const isIgnorableRace = (err) => Boolean(err && (err.code === 40060 || err.code === 10062));

module.exports = {
  name: 'interactionCreate',
  async execute(interaction, client) {
    if (!interaction.guildId) return;
    const customId = interaction.customId || '';
    if (!customId.startsWith('partner:')) return;

    try {
      if (interaction.isModalSubmit() && customId === 'partner:modal_apply') {
        const serverName = interaction.fields.getTextInputValue('server_name').trim();
        const representative = interaction.fields.getTextInputValue('representative').trim();
        const serverLink = interaction.fields.getTextInputValue('server_link').trim();
        const memberCount = interaction.fields.getTextInputValue('member_count').trim();
        const note = interaction.fields.getTextInputValue('note')?.trim() || '';

        const req = partner.createRequest(interaction.guildId, interaction.channelId, interaction.user.id, {
          serverName,
          representative,
          serverLink,
          memberCount,
          note
        });

        const embed = partner.buildRequestEmbed(req, client, interaction.guild);
        const row = partner.buildRequestButtons(req.id, false);
        await interaction.reply({ embeds: [embed], components: [row] });
        const msg = await interaction.fetchReply().catch(() => null);
        if (msg?.id) partner.setRequestMessageId(req.id, msg.id);
        return;
      }

      if (interaction.isButton() && (customId.startsWith('partner:approve:') || customId.startsWith('partner:reject:'))) {
        const [, action, rawId] = customId.split(':');
        const settings = getCommerceSettings(interaction.guildId);
        if (!tickets.isStaff(interaction.member, settings)) {
          return interaction.reply({ content: '❌ Chỉ Staff / Quản trị viên mới có quyền duyệt đơn Partner.', flags: MessageFlags.Ephemeral });
        }

        const nextStatus = action === 'approve' ? 'approved' : 'rejected';
        const updated = partner.reviewRequest(rawId, nextStatus, interaction.user.id);
        if (!updated) {
          return interaction.reply({ content: '⚠️ Đơn Partner này đã được xử lý trước đó rồi.', flags: MessageFlags.Ephemeral });
        }

        const embed = partner.buildRequestEmbed(updated, client, interaction.guild);
        const row = partner.buildRequestButtons(updated.id, true);
        await interaction.update({ embeds: [embed], components: [row] });

        const applicant = await client.users.fetch(updated.userId).catch(() => null);
        let dmOk = false;
        let repDmOk = false;
        let roleOk = false;
        if (applicant) {
          const dmEmbed = nextStatus === 'approved'
            ? partner.buildApprovedDmEmbed(updated, client)
            : partner.buildRejectedDmEmbed(updated, client);
          dmOk = await applicant.send({ embeds: [dmEmbed] }).then(() => true).catch(() => false);
        }

        let listedOk = false;
        let welcomedOk = false;
        const { isHomeGuild, resolveOwnGuildChannel } = require('../services/publicGuild');
        const home = isHomeGuild(interaction.guildId);
        if (nextStatus === 'approved') {
          const repNotifyId = home ? partner.GZW_REP_USER_ID : interaction.guild.ownerId;
          if (repNotifyId && repNotifyId !== updated.userId) {
            const repUser = await client.users.fetch(repNotifyId).catch(() => null);
            if (repUser) {
              const repDmEmbed = partner.buildApprovedDmEmbed(updated, client);
              repDmOk = await repUser.send({
                content: `🤝 **Partner mới đã được duyệt tại ${interaction.guild.name}:** **${updated.serverName}** (Đại diện: <@${updated.userId}> · ${updated.serverLink})`,
                embeds: [repDmEmbed]
              }).then(() => true).catch(() => false);
            }
          }

          const promoCh = home ? await resolveOwnGuildChannel(interaction.guild, partner.PARTNER_PROMOTE_CHANNEL_ID) : null;
          if (promoCh?.isTextBased()) {
            const promoPayload = partner.buildPromotePayload(client, interaction.guild, {
              serverName: updated.serverName,
              repUserId: updated.userId,
              repLabel: updated.representative,
              serverLink: updated.serverLink,
              note: updated.note
            });
            listedOk = await promoCh.send(promoPayload).then(() => true).catch(() => false);
          }

          const welcomeCh = home ? await resolveOwnGuildChannel(interaction.guild, partner.PARTNER_WELCOME_CHANNEL_ID) : null;
          if (welcomeCh?.isTextBased()) {
            const wlcPayload = partner.buildWelcomePartnerPayload(client, interaction.guild, updated);
            welcomedOk = await welcomeCh.send(wlcPayload).then(() => true).catch(() => false);
          }

          const member = await interaction.guild.members.fetch(updated.userId).catch(() => null);
          const role = interaction.guild.roles.cache.get(partner.PARTNER_ROLE_ID)
            || await interaction.guild.roles.fetch(partner.PARTNER_ROLE_ID).catch(() => null);
          if (member && role) {
            roleOk = await member.roles.add(role, `Partner #${updated.id} đã được duyệt`).then(() => true).catch(() => false);
          }
        }

        const note = nextStatus === 'approved'
          ? [
              `✅ Đơn Partner **#${updated.id}** (**${updated.serverName}**) đã được **duyệt**!`,
              dmOk ? '• 📩 Đã gửi DM chúc mừng cho người đăng ký.' : '• ⚠️ Không gửi được DM cho người đăng ký.',
              repDmOk ? `• 📩 Đã gửi DM thông báo cho Đại diện GZW (<@${partner.GZW_REP_USER_ID}>).` : '',
              listedOk ? `• 📢 Đã đăng list Partner tại <#${partner.PARTNER_PROMOTE_CHANNEL_ID}>.` : '',
              welcomedOk ? `• 🎊 Đã gửi lời chào mừng Partner mới tại <#${partner.PARTNER_WELCOME_CHANNEL_ID}>.` : '',
              roleOk ? `• 🏷️ Đã cấp role <@&${partner.PARTNER_ROLE_ID}> cho <@${updated.userId}>.` : `• ⚠️ Chưa cấp được role <@&${partner.PARTNER_ROLE_ID}> (kiểm tra quyền Manage Roles / vị trí role của bot).`
            ].filter(Boolean).join('\n')
          : `❌ Đơn Partner **#${updated.id}** (**${updated.serverName}**) đã bị **từ chối**.${dmOk ? ' Đã gửi DM thông báo cho người đăng ký.' : ''}`;

        return interaction.followUp({ content: note, allowedMentions: { parse: [] } }).catch(() => {});
      }
    } catch (err) {
      if (isIgnorableRace(err)) return;
      console.error('[partnerInteractions] Lỗi:', err);
    }
  }
};
