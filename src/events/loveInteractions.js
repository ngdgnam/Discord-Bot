'use strict';

const { MessageFlags } = require('discord.js');
const love = require('../services/love');
const { buildMarriagePayload } = require('../commands/community/love');
const { safeDeferUpdate } = require('../services/interactionGuard');

async function resolveGuild(client, interaction, guildId) {
  if (interaction.guild) return interaction.guild;
  const id = guildId || interaction.guildId;
  if (!id) return null;
  return client.guilds.cache.get(id) || await client.guilds.fetch(id).catch(() => null);
}

module.exports = {
  name: 'interactionCreate',
  async execute(interaction, client) {
    if (!interaction.isButton()) return;
    if (!interaction.customId || !interaction.customId.startsWith('love:')) return;

    const parts = interaction.customId.split(':');
    const action = parts[1];

    // 1. Chấp nhận / Từ chối lời cầu hôn (stateless + SQLite + fallback từ customId -> bấm được kể cả sau khi bot sập/restart)
    if (action === 'accept' || action === 'decline') {
      const proposalId = Number(parts[2]);
      const fallback = (parts[3] && parts[4])
        ? {
            guildId: interaction.guildId,
            fromUserId: parts[3],
            toUserId: parts[4],
            createdAt: parts[5] ? Number(parts[5]) * 1000 : 0
          }
        : null;

      if (action === 'decline') {
        const res = love.declineProposal(proposalId, interaction.user.id, fallback);
        if (!res.ok) {
          const msg = res.error === 'NOT_PARTICIPANT'
            ? '❌ Chỉ người trong cuộc mới có thể thao tác trên lời cầu hôn này.'
            : 'ℹ️ Lời cầu hôn này đã kết thúc hoặc không còn hiệu lực.';
          return interaction.reply({ content: msg, flags: MessageFlags.Ephemeral });
        }
        return interaction.update({
          content: `💔 <@${interaction.user.id}> đã đóng lời cầu hôn.`,
          embeds: [],
          components: []
        });
      }

      const res = love.acceptProposal(proposalId, interaction.user.id, fallback);
      if (!res.ok) {
        const hours = Math.round(love.PROPOSAL_TTL_MS / 3600_000);
        const errMap = {
          NOT_TARGET: '❌ Chỉ người được cầu hôn mới có thể bấm **Đồng ý kết đôi**.',
          EXPIRED: `⏳ Lời cầu hôn đã hết hiệu lực (${hours} giờ). Hãy gửi lại lời mới bằng \`/love marry\` nhé!`,
          ALREADY_MARRIED: '⚠️ Một trong hai bạn đã có Mái Ấm GZW rồi!',
          NOT_FOUND: 'ℹ️ Lời cầu hôn này đã được xử lý hoặc không còn hiệu lực.'
        };
        return interaction.reply({ content: errMap[res.error] || '❌ Không thể xác nhận kết đôi lúc này.', flags: MessageFlags.Ephemeral });
      }

      if (!await safeDeferUpdate(interaction)) return;
      const guild = await resolveGuild(client, interaction, res.marriage.guildId);
      const payload = await buildMarriagePayload(client, guild, res.marriage, { activeTab: 'home', photoIdx: 0 });
      return interaction.editReply({
        ...payload,
        content: `✨ **GZW SANCTUARY UNLOCKED** — <@${res.marriage.userA}> & <@${res.marriage.userB}> chính thức kết đôi! 💍`,
        allowedMentions: { users: [res.marriage.userA, res.marriage.userB] }
      });
    }

    // 2. Chuyển 3 tab (Tổng Quan / Kỷ Niệm / Nhật Ký) & lướt ảnh trực tiếp trên thẻ (stateless -> bền bỉ sau restart)
    if (action === 'tab') {
      const tab = ['home', 'gallery', 'notes'].includes(parts[2]) ? parts[2] : 'home';
      const marriageId = Number(parts[3]);
      const photoIdx = Number.parseInt(parts[4] || '0', 10) || 0;
      const marriage = love.getMarriageById(marriageId);
      if (!marriage) {
        return interaction.reply({ content: '💔 Mái Ấm GZW này không còn tồn tại.', flags: MessageFlags.Ephemeral });
      }
      if (!await safeDeferUpdate(interaction)) return;
      const guild = await resolveGuild(client, interaction, marriage.guildId);
      const payload = await buildMarriagePayload(client, guild, marriage, { activeTab: tab, photoIdx });
      return interaction.editReply(payload);
    }

    // 3. Nút tương tác nhanh ngay trên thẻ (+Điểm thân mật)
    if (action === 'quick_interact') {
      const marriageId = Number(parts[2]);
      const marriage = love.getMarriageById(marriageId);
      if (!marriage) {
        return interaction.reply({ content: '💔 Mái Ấm GZW này không còn tồn tại.', flags: MessageFlags.Ephemeral });
      }
      if (interaction.user.id !== marriage.userA && interaction.user.id !== marriage.userB) {
        return interaction.reply({ content: '💜 Chỉ hai thành viên của Mái Ấm này mới có thể bấm tương tác!', flags: MessageFlags.Ephemeral });
      }
      const res = love.interactWithPartner(marriage.guildId || interaction.guildId, interaction.user.id, 'hug');
      if (!res.ok) {
        if (res.error === 'COOLDOWN') {
          return interaction.reply({
            content: `⏳ Hai bạn vừa tương tác rồi! Có thể tiếp tục <t:${Math.floor(res.nextAt / 1000)}:R>.`,
            flags: MessageFlags.Ephemeral
          });
        }
        return interaction.reply({ content: '❌ Không thể tương tác lúc này.', flags: MessageFlags.Ephemeral });
      }

      if (!await safeDeferUpdate(interaction)) return;
      const guild = await resolveGuild(client, interaction, res.marriage.guildId);
      const payload = await buildMarriagePayload(client, guild, res.marriage, { activeTab: 'home', photoIdx: 0 });
      await interaction.editReply(payload);
      return interaction.followUp({
        content: `💜 <@${interaction.user.id}> ${res.action.text} <@${res.partnerId}>! (**+${res.action.gain} điểm thân mật** → \`${res.marriage.intimacy}\`)`,
        flags: MessageFlags.Ephemeral
      });
    }

    // 4. Xác nhận / Huỷ ly hôn (stateless -> bấm được kể cả sau khi bot khởi động lại)
    if (action === 'divorce_cancel') {
      return interaction.update({ content: '💜 Tuyệt vời! Hai bạn vẫn tiếp tục đồng hành cùng nhau tại GZW.', components: [] });
    }
    if (action === 'divorce_confirm') {
      const marriageId = Number(parts[2]);
      const res = love.divorceMarriage(marriageId, interaction.user.id);
      if (!res.ok) {
        return interaction.reply({ content: 'ℹ️ Hôn nhân này đã kết thúc hoặc bạn không phải thành viên của cặp đôi.', flags: MessageFlags.Ephemeral });
      }
      const partnerId = res.marriage.userA === interaction.user.id ? res.marriage.userB : res.marriage.userA;
      return interaction.update({
        content: `💔 Bạn và <@${partnerId}> đã chính thức kết thúc Mái Ấm GZW.`,
        components: []
      });
    }
  }
};
