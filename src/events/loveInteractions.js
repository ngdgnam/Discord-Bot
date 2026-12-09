'use strict';

const { AttachmentBuilder, MessageFlags } = require('discord.js');
const love = require('../services/love');
const { resolveUserMeta, buildMarriagePayload, buildLoveActionPayload } = require('../commands/community/love');
const { safeDeferUpdate } = require('../services/interactionGuard');
const { gzwEmbed } = require('../services/theme');

async function resolveGuild(client, interaction, guildId) {
  if (interaction.guild) return interaction.guild;
  const id = guildId || interaction.guildId;
  if (!id) return null;
  return client.guilds.cache.get(id) || await client.guilds.fetch(id).catch(() => null);
}

/**
 * Gửi tin nhắn chúc mừng kết đôi qua DM cho CẢ HAI (A và B) kèm thẻ Mái Ấm GZW Sanctuary.
 * Luôn bọc an toàn nếu một trong hai tắt nhận DM từ server.
 */
async function sendWeddingCongratDms(client, guild, marriage, cardFileBuffer = null) {
  if (!client || !marriage) return { sent: 0 };
  const [metaA, metaB] = await Promise.all([
    resolveUserMeta(client, guild, marriage.userA),
    resolveUserMeta(client, guild, marriage.userB)
  ]);
  const compat = love.computeLoveCompatibility(marriage.guildId, marriage.userA, marriage.userB);
  const dateText = love.formatDateVn(marriage.marriedAt);
  const guildName = guild?.name || 'GZW Community';

  const targets = [
    { userId: marriage.userA, partner: metaB },
    { userId: marriage.userB, partner: metaA }
  ];

  const results = await Promise.allSettled(targets.map(async ({ userId, partner }) => {
    const user = client.users.cache.get(userId) || await client.users.fetch(userId).catch(() => null);
    if (!user) return false;

    const dmEmbed = gzwEmbed(client, {
      color: 0xec4899,
      section: 'Sanctuary • Chúc Mừng Kết Đôi',
      title: `💍 Chúc mừng bạn & ${partner.displayName} chính thức kết đôi!`,
      thumbnail: partner.avatar || undefined,
      description: [
        `✨ Không gian **Mái Ấm GZW Sanctuary** của hai bạn tại **${guildName}** đã chính thức mở khóa!`,
        '',
        `> 🌌 **Soul Sync cố định:** \`${compat.percent}%\` • **${compat.badge}**`,
        `> 📅 **Ngày kết đôi:** \`${dateText}\``,
        marriage.bio ? `> 💌 **Lời nhắn:** *"${marriage.bio}"*` : null,
        '',
        '📌 **Mẹo chăm sóc Mái Ấm của hai bạn:**',
        '• `/love home` — Mở thẻ Mái Ấm (Tổng quan · Kỷ niệm · Nhật ký)',
        `• \`/love interact\` — ${Object.keys(love.INTERACT_ACTIONS).length} hành động yêu thương kèm ảnh GZW / GIF động`,
        '• `/love photo` & `/love note` — Lưu ảnh kỷ niệm và nhật ký (+5 điểm thân mật)',
        '• `/love bio` — Đặt câu slogan chung hiển thị ngay trên thẻ'
      ].filter(Boolean).join('\n'),
      footer: 'Chúc hai bạn luôn gắn kết & thật nhiều kỷ niệm đẹp tại GZW!'
    });

    const files = [];
    if (cardFileBuffer && Buffer.isBuffer(cardFileBuffer)) {
      files.push(new AttachmentBuilder(cardFileBuffer, { name: 'gzw-sanctuary-wedding.png' }));
      dmEmbed.setImage('attachment://gzw-sanctuary-wedding.png');
    }

    await user.send({ embeds: [dmEmbed], files });
    return true;
  }));

  const sent = results.filter((r) => r.status === 'fulfilled' && r.value === true).length;
  return { sent };
}

module.exports = {
  name: 'interactionCreate',
  sendWeddingCongratDms,
  async execute(interaction, client) {
    if (!interaction.customId || !interaction.customId.startsWith('love:')) return;
    const isSelect = interaction.isStringSelectMenu();
    if (!interaction.isButton() && !isSelect) return;

    const parts = interaction.customId.split(':');
    const action = parts[1];

    // 0. Chọn nhanh hành động yêu thương từ menu trên thẻ /love home
    if (isSelect && action === 'quick_menu') {
      const marriageId = Number(parts[2]);
      const marriage = love.getMarriageById(marriageId);
      if (!marriage) {
        return interaction.reply({ content: '💔 Mái Ấm GZW này không còn tồn tại.', flags: MessageFlags.Ephemeral });
      }
      if (interaction.user.id !== marriage.userA && interaction.user.id !== marriage.userB) {
        return interaction.reply({ content: '💜 Chỉ hai thành viên của Mái Ấm này mới có thể gửi tương tác!', flags: MessageFlags.Ephemeral });
      }
      const pickedKey = interaction.values?.[0];
      const actKey = love.INTERACT_ACTIONS[pickedKey] ? pickedKey : 'hug';
      const partnerId = marriage.userA === interaction.user.id ? marriage.userB : marriage.userA;

      await interaction.deferReply();
      const res = love.interactWithPartner(marriage.guildId || interaction.guildId, interaction.user.id, actKey);
      const guild = await resolveGuild(client, interaction, marriage.guildId);
      const payload = await buildLoveActionPayload(client, guild, {
        actionKey: actKey,
        actorId: interaction.user.id,
        targetId: partnerId,
        preferGif: false,
        marriage: res.ok ? res.marriage : marriage,
        intimacyGain: res.ok ? res.action.gain : 0
      });
      if (!res.ok && res.error === 'COOLDOWN') {
        payload.content = `⏳ *Điểm thân mật đang hồi (cộng tiếp <t:${Math.floor(res.nextAt / 1000)}:R>), nhưng tình cảm vẫn gửi trọn vẹn!*`;
      }
      return interaction.editReply(payload);
    }

    if (!interaction.isButton()) return;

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
      const cardBuf = payload.files?.[0]?.attachment || null;

      // Gửi thiệp chúc mừng qua DM cho CẢ HAI (chạy nền nhẹ, không cản phản hồi kênh)
      sendWeddingCongratDms(client, guild, res.marriage, cardBuf).catch(() => {});

      return interaction.editReply({
        ...payload,
        content: `✨ **GZW SANCTUARY UNLOCKED** — <@${res.marriage.userA}> & <@${res.marriage.userB}> chính thức kết đôi! 💍 *(Đã gửi thiệp chúc mừng qua DM cho cả hai)*`,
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

    // 3. Nút tương tác nhanh ngay trên thẻ (chọn ngẫu nhiên 1 trong 12 hành động yêu thương + cập nhật điểm thân mật)
    if (action === 'quick_interact') {
      const marriageId = Number(parts[2]);
      const marriage = love.getMarriageById(marriageId);
      if (!marriage) {
        return interaction.reply({ content: '💔 Mái Ấm GZW này không còn tồn tại.', flags: MessageFlags.Ephemeral });
      }
      if (interaction.user.id !== marriage.userA && interaction.user.id !== marriage.userB) {
        return interaction.reply({ content: '💜 Chỉ hai thành viên của Mái Ấm này mới có thể bấm tương tác!', flags: MessageFlags.Ephemeral });
      }
      const actKey = love.pickRandomActionKey();
      const res = love.interactWithPartner(marriage.guildId || interaction.guildId, interaction.user.id, actKey);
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
        content: `${res.action.emoji} <@${interaction.user.id}> ${res.action.text} <@${res.partnerId}>! (**+${res.action.gain} điểm thân mật** → \`${res.marriage.intimacy}\`)`,
        flags: MessageFlags.Ephemeral
      });
    }

    // 4. Đổi sang GIF động / Thẻ GZW / Đáp lại hành động yêu thương (stateless -> bền bỉ sau restart)
    if (action === 'action_gif' || action === 'action_card' || action === 'action_back') {
      const actKey = love.INTERACT_ACTIONS[parts[2]] ? parts[2] : 'hug';
      const origActorId = parts[3];
      const origTargetId = parts[4];
      if (!origActorId || !origTargetId) {
        return interaction.reply({ content: 'ℹ️ Hành động này không còn dữ liệu.', flags: MessageFlags.Ephemeral });
      }

      if (action === 'action_gif' || action === 'action_card') {
        if (!await safeDeferUpdate(interaction)) return;
        const guild = await resolveGuild(client, interaction, interaction.guildId);
        const marriage = interaction.guildId ? love.getMarriageByUser(interaction.guildId, origActorId) : null;
        const isCouple = marriage && (marriage.userA === origTargetId || marriage.userB === origTargetId);
        const payload = await buildLoveActionPayload(client, guild, {
          actionKey: actKey,
          actorId: origActorId,
          targetId: origTargetId,
          preferGif: action === 'action_gif',
          marriage: isCouple ? marriage : null,
          intimacyGain: 0
        });
        return interaction.editReply(payload);
      }

      // action_back: Người nhận bấm đáp lại ngay bằng thẻ GZW mới!
      const actorId = interaction.user.id;
      const targetId = actorId === origTargetId ? origActorId : origTargetId;
      if (actorId === targetId) {
        return interaction.reply({ content: '💜 Hãy chờ đối phương bấm đáp lại nhé!', flags: MessageFlags.Ephemeral });
      }

      await interaction.deferReply();
      const guild = await resolveGuild(client, interaction, interaction.guildId);
      const marriage = interaction.guildId ? love.getMarriageByUser(interaction.guildId, actorId) : null;
      const isCouple = marriage && (marriage.userA === targetId || marriage.userB === targetId);
      let gain = 0;
      let latestMarriage = isCouple ? marriage : null;
      if (isCouple) {
        const inter = love.interactWithPartner(interaction.guildId, actorId, actKey);
        if (inter.ok) {
          gain = inter.action.gain;
          latestMarriage = inter.marriage;
        }
      }
      const payload = await buildLoveActionPayload(client, guild, {
        actionKey: actKey,
        actorId,
        targetId,
        preferGif: false,
        marriage: latestMarriage,
        intimacyGain: gain
      });
      return interaction.editReply(payload);
    }

    // 5. Xác nhận / Huỷ ly hôn (stateless -> bấm được kể cả sau khi bot khởi động lại)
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
