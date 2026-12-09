'use strict';

const {
  SlashCommandBuilder,
  AttachmentBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags
} = require('discord.js');
const love = require('../../services/love');
const { renderLoveCheckBanner, renderMarriageCard } = require('../../services/loveArt');
const { gzwEmbed } = require('../../services/theme');

async function resolveUserMeta(client, guild, userId) {
  const member = guild?.members?.cache?.get(userId)
    || await guild?.members?.fetch?.(userId).catch(() => null);
  if (member) {
    return {
      id: userId,
      displayName: member.displayName || member.user.username,
      username: member.user.username,
      avatar: member.displayAvatarURL({ extension: 'png', size: 256 })
    };
  }
  const user = client?.users?.cache?.get(userId)
    || await client?.users?.fetch?.(userId).catch(() => null);
  if (user) {
    return {
      id: userId,
      displayName: user.globalName || user.username,
      username: user.username,
      avatar: user.displayAvatarURL({ extension: 'png', size: 256 })
    };
  }
  return { id: userId, displayName: `User ${userId.slice(-4)}`, username: userId.slice(-6), avatar: null };
}

async function buildMarriagePayload(client, guild, marriage, { activeTab = 'home', photoIdx = 0 } = {}) {
  const [pA, pB] = await Promise.all([
    resolveUserMeta(client, guild, marriage.userA),
    resolveUserMeta(client, guild, marriage.userB)
  ]);

  const compat = love.computeLoveCompatibility(marriage.guildId, marriage.userA, marriage.userB);
  const rank = love.getCoupleRank(marriage.intimacy);
  const days = love.getMarriedDays(marriage);
  const dateText = love.formatDateVn(marriage.marriedAt);

  const photos = love.listCouplePhotos(marriage.id);
  const safeIdx = photos.length ? ((photoIdx % photos.length) + photos.length) % photos.length : 0;
  const activePhoto = photos.length ? photos[safeIdx] : null;

  const rawNotes = love.listCoupleNotes(marriage.id, 6);
  const nameMap = { [pA.id]: pA.displayName, [pB.id]: pB.displayName };
  const notesForCard = rawNotes.map((n) => ({
    authorName: nameMap[n.authorId] || 'Người thương',
    dateText: love.formatDateVn(n.createdAt),
    content: n.content
  }));

  const png = await renderMarriageCard({
    activeTab,
    botName: client?.user?.username || 'GZW',
    botAvatar: client?.user?.displayAvatarURL?.({ extension: 'png', size: 128 }) || null,
    partnerA: pA,
    partnerB: pB,
    marriedDateText: dateText,
    marriedDays: days,
    intimacy: marriage.intimacy,
    compatPercent: compat.percent,
    rankLabel: rank.name,
    bio: marriage.bio || '',
    galleryPhoto: activePhoto
      ? {
          url: activePhoto.url,
          caption: activePhoto.caption || '',
          dateText: love.formatDateVn(activePhoto.createdAt),
          index: safeIdx,
          total: photos.length
        }
      : null,
    notes: notesForCard
  });

  const files = [];
  if (png) {
    files.push(new AttachmentBuilder(png, { name: `gzw-sanctuary-${activeTab}.png` }));
  }

  const navRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`love:tab:home:${marriage.id}:0`)
      .setLabel('Tổng quan')
      .setEmoji('🌌')
      .setStyle(activeTab === 'home' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`love:tab:gallery:${marriage.id}:${safeIdx}`)
      .setLabel(`Kỷ niệm${photos.length ? ` (${photos.length})` : ''}`)
      .setEmoji('🖼️')
      .setStyle(activeTab === 'gallery' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`love:tab:notes:${marriage.id}:0`)
      .setLabel(`Nhật ký${rawNotes.length ? ` (${rawNotes.length})` : ''}`)
      .setEmoji('📝')
      .setStyle(activeTab === 'notes' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`love:quick_interact:${marriage.id}`)
      .setLabel('Tương tác')
      .setEmoji('💜')
      .setStyle(ButtonStyle.Success)
  );

  const components = [navRow];

  if (activeTab === 'gallery' && photos.length > 1) {
    components.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`love:tab:gallery:${marriage.id}:${safeIdx - 1}`)
          .setLabel('Ảnh trước')
          .setEmoji('⬅️')
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId(`love:tab:gallery:${marriage.id}:${safeIdx + 1}`)
          .setLabel('Ảnh kế tiếp')
          .setEmoji('➡️')
          .setStyle(ButtonStyle.Secondary)
      )
    );
  }

  if (files.length) {
    return {
      content: '',
      embeds: [],
      files,
      components
    };
  }

  // Fallback nếu môi trường chưa cài @resvg/resvg-js
  const fallbackEmbed = gzwEmbed(client, {
    color: 0xa855f7,
    section: 'Sanctuary • Mái Ấm GZW',
    title: `💍 ${pA.displayName} ✦ ${pB.displayName}`,
    description: [
      `• **Ngày kết đôi:** \`${dateText}\` (${days} ngày)`,
      `• **Điểm thân mật:** \`${marriage.intimacy}\` (${rank.emoji} ${rank.name})`,
      `• **Độ hợp nhau:** \`${compat.percent}%\``,
      `• **Lời nhắn chung:** ${marriage.bio || '_Chưa đặt nội dung_'}`
    ].join('\n')
  });
  return { content: '', embeds: [fallbackEmbed], files: [], components };
}

module.exports = {
  group: 'Cộng đồng',
  cooldown: 4,
  buildMarriagePayload,
  data: new SlashCommandBuilder()
    .setName('love')
    .setDescription('Đo độ hợp nhau (%) & hệ thống kết đôi GZW Sanctuary độc quyền')
    .setDMPermission(false)
    .addSubcommand((sub) =>
      sub
        .setName('check')
        .setDescription('Kiểm tra độ hợp nhau (%) cố định giữa hai người với thẻ GZW Soul Sync')
        .addUserOption((opt) =>
          opt.setName('nguoi').setDescription('Người bạn muốn kiểm tra độ hợp nhau').setRequired(true)
        )
        .addUserOption((opt) =>
          opt.setName('nguoi_thu_hai').setDescription('Chọn thêm người thứ 2 nếu muốn check cặp đôi khác (tuỳ chọn)')
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('marry')
        .setDescription('Gửi lời cầu hôn để mở không gian Mái Ấm GZW Sanctuary (hiệu lực 72 giờ)')
        .addUserOption((opt) =>
          opt.setName('nguoi').setDescription('Người bạn muốn cầu hôn').setRequired(true)
        )
        .addStringOption((opt) =>
          opt.setName('loi_nhan').setDescription('Lời tỏ tình / lời nhắn cầu hôn (tuỳ chọn)').setMaxLength(200)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('home')
        .setDescription('Mở thẻ Mái Ấm GZW Sanctuary (Tổng quan · Kỷ niệm · Nhật ký)')
        .addUserOption((opt) =>
          opt.setName('nguoi').setDescription('Xem Mái Ấm của thành viên khác (bỏ trống = của bạn)')
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('bio')
        .setDescription('Đặt lời nhắn / slogan chung trên thẻ Mái Ấm GZW')
        .addStringOption((opt) =>
          opt.setName('noi_dung').setDescription('Nội dung lời nhắn hiển thị trên thẻ').setRequired(true).setMaxLength(140)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('photo')
        .setDescription('Lưu ảnh kỷ niệm vào tab Kỷ Niệm của hai bạn')
        .addAttachmentOption((opt) =>
          opt.setName('anh').setDescription('Tải ảnh trực tiếp từ máy')
        )
        .addStringOption((opt) =>
          opt.setName('link').setDescription('Hoặc dán link ảnh trực tiếp (https://...)')
        )
        .addStringOption((opt) =>
          opt.setName('chu_thich').setDescription('Chú thích kỷ niệm cho bức ảnh (tuỳ chọn)').setMaxLength(100)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('note')
        .setDescription('Viết lời nhắn vào Nhật Ký cặp đôi (+5 điểm thân mật)')
        .addStringOption((opt) =>
          opt.setName('noi_dung').setDescription('Nội dung ghi chú gửi nửa kia').setRequired(true).setMaxLength(180)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('interact')
        .setDescription('Tương tác tình cảm với nửa kia để tăng Điểm thân mật')
        .addStringOption((opt) =>
          opt
            .setName('hanh_dong')
            .setDescription('Chọn hành động tình cảm')
            .setRequired(true)
            .addChoices(
              { name: '🫂 Ôm thật chặt (+10 điểm)', value: 'hug' },
              { name: '😘 Hôn má ngọt ngào (+12 điểm)', value: 'kiss' },
              { name: '🤝 Nắm tay đi dạo (+8 điểm)', value: 'hand' },
              { name: '💐 Tặng bó hoa tươi (+15 điểm)', value: 'flower' },
              { name: '🕯️ Hẹn hò lãng mạn (+18 điểm)', value: 'date' }
            )
        )
    )
    .addSubcommand((sub) =>
      sub.setName('divorce').setDescription('Kết thúc hôn nhân và đóng Mái Ấm GZW hiện tại')
    )
    .addSubcommand((sub) =>
      sub.setName('top').setDescription('Bảng xếp hạng các cặp đôi có điểm thân mật cao nhất server')
    ),

  async execute(interaction, client) {
    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guildId;
    const userId = interaction.user.id;

    // 1. /love check — Đo độ hợp nhau % cố định + thẻ GZW Soul Sync (Đen + Tím + Xanh + Hồng)
    if (sub === 'check') {
      const target1 = interaction.options.getUser('nguoi', true);
      const target2 = interaction.options.getUser('nguoi_thu_hai');
      const userA = target2 ? target1 : interaction.user;
      const userB = target2 || target1;

      await interaction.deferReply();
      const compat = love.computeLoveCompatibility(guildId, userA.id, userB.id);
      const [metaA, metaB] = await Promise.all([
        resolveUserMeta(client, interaction.guild, userA.id),
        resolveUserMeta(client, interaction.guild, userB.id)
      ]);

      const png = await renderLoveCheckBanner({
        user1Name: metaA.displayName,
        user2Name: metaB.displayName,
        user1Avatar: metaA.avatar,
        user2Avatar: metaB.avatar,
        percent: compat.percent,
        mind: compat.mind,
        heart: compat.heart,
        destiny: compat.destiny,
        badge: compat.badge,
        headline: compat.headline,
        brand: 'GZW • SOUL SYNC'
      });

      const accentColor = compat.percent >= 78 ? 0xec4899 : compat.percent >= 40 ? 0xa855f7 : 0x38bdf8;
      const embed = gzwEmbed(client, {
        color: accentColor,
        section: 'Soul Sync • Đo Độ Hợp Nhau',
        title: `✦ ${metaA.displayName}  ×  ${metaB.displayName} — ${compat.percent}%`,
        description: [
          `> 🔮 **${compat.badge}** — *${compat.headline}*`,
          `> ${compat.subtitle}`,
          `> 💡 ${compat.advice}`
        ].join('\n')
      });

      const files = [];
      if (png) {
        files.push(new AttachmentBuilder(png, { name: 'gzw-soul-sync.png' }));
        embed.setImage('attachment://gzw-soul-sync.png');
      }

      return interaction.editReply({
        embeds: [embed],
        files,
        allowedMentions: { parse: [] }
      });
    }

    // 2. /love marry — Cầu hôn (hiệu lực 72 giờ, nút bền bỉ kể cả khi bot sập/khởi động lại)
    if (sub === 'marry') {
      const target = interaction.options.getUser('nguoi', true);
      const note = interaction.options.getString('loi_nhan') || '';
      if (target.bot) {
        return interaction.reply({ content: '🤖 Bạn không thể kết đôi với bot đâu nhé!', flags: MessageFlags.Ephemeral });
      }
      const res = love.createProposal(guildId, userId, target.id, note);
      if (!res.ok) {
        const msgMap = {
          SELF: '💜 Tự thương bản thân là tuyệt vời, nhưng bạn không thể tự cầu hôn chính mình được!',
          SENDER_MARRIED: '💍 Bạn đã có Mái Ấm GZW rồi! Dùng `/love home` để xem thẻ của hai bạn nhé.',
          TARGET_MARRIED: `💔 **${target.username}** đã kết đôi với người khác rồi!`,
          PENDING_EXISTS: `⏳ Bạn đã gửi lời cầu hôn tới **${target.username}** rồi, hãy đợi họ phản hồi nhé!`
        };
        return interaction.reply({ content: msgMap[res.error] || '❌ Không thể gửi lời cầu hôn lúc này.', flags: MessageFlags.Ephemeral });
      }

      const compat = love.computeLoveCompatibility(guildId, userId, target.id);
      const createdSec = Math.floor(res.proposal.createdAt / 1000);
      const expiresSec = Math.floor((res.proposal.createdAt + love.PROPOSAL_TTL_MS) / 1000);
      const ttlHours = Math.round(love.PROPOSAL_TTL_MS / 3600_000);
      const senderName = interaction.member?.displayName || interaction.user.username;
      const targetName = target.globalName || target.username;

      const embed = gzwEmbed(client, {
        color: 0xa855f7,
        section: 'Sanctuary • Lời Cầu Hôn',
        title: `💍 ${senderName} gửi lời kết đôi tới ${targetName}`,
        thumbnail: target.displayAvatarURL({ size: 256 }),
        description: [
          `> 🌌 **Chỉ số Soul Sync:** \`${compat.percent}%\` • **${compat.badge}**`,
          note ? `> 💌 *"${note}"*` : '> 💌 *"Cùng mở không gian Mái Ấm GZW Sanctuary và lưu giữ kỷ niệm nhé!"*',
          '',
          `✨ <@${target.id}>, bạn có đồng ý kết đôi cùng <@${userId}> không?`,
          `⏳ Hiệu lực **${ttlHours} giờ** (hết hạn <t:${expiresSec}:R>) · Nút bấm luôn sẵn sàng kể cả khi bot khởi động lại.`
        ].join('\n')
      });

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`love:accept:${res.proposal.id}:${userId}:${target.id}:${createdSec}`)
          .setLabel('Đồng ý kết đôi')
          .setEmoji('💍')
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setCustomId(`love:decline:${res.proposal.id}:${userId}:${target.id}`)
          .setLabel('Từ chối')
          .setEmoji('💔')
          .setStyle(ButtonStyle.Secondary)
      );

      return interaction.reply({
        content: `<@${target.id}>`,
        embeds: [embed],
        components: [row],
        allowedMentions: { users: [target.id] }
      });
    }

    // 3. /love home — Xem thẻ Mái Ấm GZW Sanctuary
    if (sub === 'home') {
      const target = interaction.options.getUser('nguoi') || interaction.user;
      const marriage = love.getMarriageByUser(guildId, target.id);
      if (!marriage) {
        const msg = target.id === userId
          ? '💔 Bạn vẫn đang độc thân! Dùng `/love check` để đo độ hợp nhau và `/love marry @người` để cầu hôn nhé.'
          : `💔 **${target.username}** hiện đang độc thân trong server này.`;
        return interaction.reply({ content: msg, flags: MessageFlags.Ephemeral });
      }
      await interaction.deferReply();
      const payload = await buildMarriagePayload(client, interaction.guild, marriage, { activeTab: 'home', photoIdx: 0 });
      return interaction.editReply(payload);
    }

    // 4. /love bio — Đặt lời nhắn chung
    if (sub === 'bio') {
      const bio = interaction.options.getString('noi_dung', true);
      const res = love.updateCoupleBio(guildId, userId, bio);
      if (!res.ok) {
        return interaction.reply({ content: '💔 Bạn chưa kết đôi nên chưa có Mái Ấm GZW để đặt lời nhắn!', flags: MessageFlags.Ephemeral });
      }
      await interaction.deferReply();
      const payload = await buildMarriagePayload(client, interaction.guild, res.marriage, { activeTab: 'home', photoIdx: 0 });
      return interaction.editReply({ ...payload, content: '✅ Đã cập nhật lời nhắn chung trên thẻ Mái Ấm GZW!' });
    }

    // 5. /love photo — Thêm ảnh vào Kỷ Niệm
    if (sub === 'photo') {
      const att = interaction.options.getAttachment('anh');
      const link = interaction.options.getString('link');
      const caption = interaction.options.getString('chu_thich') || '';
      const url = att?.url || link || '';
      if (!url) {
        return interaction.reply({ content: '⚠️ Hãy đính kèm file ảnh hoặc dán link ảnh hợp lệ (`https://...`).', flags: MessageFlags.Ephemeral });
      }
      const res = love.addCouplePhoto(guildId, userId, url, caption);
      if (!res.ok) {
        const errMap = {
          NOT_MARRIED: '💔 Bạn cần kết đôi (`/love marry`) trước khi thêm ảnh kỷ niệm!',
          INVALID_URL: '❌ Link ảnh không hợp lệ (cần bắt đầu bằng `http://` hoặc `https://`).',
          LIMIT_REACHED: `⚠️ Album Kỷ Niệm đã đạt tối đa **${love.MAX_PHOTOS_PER_MARRIAGE} ảnh**.`
        };
        return interaction.reply({ content: errMap[res.error] || '❌ Không thể thêm ảnh.', flags: MessageFlags.Ephemeral });
      }
      await interaction.deferReply();
      const payload = await buildMarriagePayload(client, interaction.guild, res.marriage, { activeTab: 'gallery', photoIdx: 0 });
      return interaction.editReply({ ...payload, content: '📸 Đã lưu ảnh vào Album Kỷ Niệm (**+5 điểm thân mật**)!' });
    }

    // 6. /love note — Viết nhật ký
    if (sub === 'note') {
      const content = interaction.options.getString('noi_dung', true);
      const res = love.addCoupleNote(guildId, userId, content);
      if (!res.ok) {
        return interaction.reply({ content: '💔 Bạn cần kết đôi (`/love marry`) trước khi viết Nhật Ký!', flags: MessageFlags.Ephemeral });
      }
      await interaction.deferReply();
      const payload = await buildMarriagePayload(client, interaction.guild, res.marriage, { activeTab: 'notes', photoIdx: 0 });
      return interaction.editReply({ ...payload, content: '📝 Đã lưu dòng Nhật Ký mới (**+5 điểm thân mật**)!' });
    }

    // 7. /love interact — Tương tác tăng điểm thân mật
    if (sub === 'interact') {
      const actionKey = interaction.options.getString('hanh_dong', true);
      const res = love.interactWithPartner(guildId, userId, actionKey);
      if (!res.ok) {
        if (res.error === 'NOT_MARRIED') {
          return interaction.reply({ content: '💔 Bạn chưa kết đôi! Dùng `/love marry` trước nhé.', flags: MessageFlags.Ephemeral });
        }
        if (res.error === 'COOLDOWN') {
          return interaction.reply({
            content: `⏳ Hai bạn vừa tương tác rồi! Có thể tương tác tiếp <t:${Math.floor(res.nextAt / 1000)}:R>.`,
            flags: MessageFlags.Ephemeral
          });
        }
        return interaction.reply({ content: '❌ Không thể tương tác lúc này.', flags: MessageFlags.Ephemeral });
      }
      const rank = love.getCoupleRank(res.marriage.intimacy);
      const embed = gzwEmbed(client, {
        color: 0xec4899,
        section: 'Sanctuary • Tương Tác Cặp Đôi',
        title: `${res.action.emoji} ${res.action.label}`,
        description: `<@${userId}> ${res.action.text} <@${res.partnerId}>!\n\n💜 **Điểm thân mật:** \`+${res.action.gain}\` → **\`${res.marriage.intimacy}\`** (${rank.emoji} **${rank.name}**)`
      });
      return interaction.reply({ embeds: [embed], allowedMentions: { users: [res.partnerId] } });
    }

    // 8. /love divorce — Ly hôn (stateless button)
    if (sub === 'divorce') {
      const marriage = love.getMarriageByUser(guildId, userId);
      if (!marriage) {
        return interaction.reply({ content: 'ℹ️ Bạn hiện chưa kết đôi với ai trong server.', flags: MessageFlags.Ephemeral });
      }
      const partnerId = marriage.userA === userId ? marriage.userB : marriage.userA;
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`love:divorce_confirm:${marriage.id}`).setLabel('Xác nhận ly hôn').setEmoji('💔').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId(`love:divorce_cancel:${marriage.id}`).setLabel('Giữ lại Mái Ấm').setEmoji('💜').setStyle(ButtonStyle.Secondary)
      );
      return interaction.reply({
        content: `⚠️ Bạn có chắc muốn kết thúc hôn nhân với <@${partnerId}>? Toàn bộ ảnh kỷ niệm, nhật ký và **${marriage.intimacy} điểm thân mật** của Mái Ấm GZW sẽ bị xoá vĩnh viễn.`,
        components: [row],
        flags: MessageFlags.Ephemeral
      });
    }

    // 9. /love top — Bảng xếp hạng cặp đôi
    if (sub === 'top') {
      const couples = love.getTopCouples(guildId, 10);
      const lines = couples.length
        ? couples.map((c, idx) => {
            const rank = love.getCoupleRank(c.intimacy);
            const days = love.getMarriedDays(c);
            const compat = love.computeLoveCompatibility(guildId, c.userA, c.userB);
            const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `\`${idx + 1}.\``;
            return `${medal} <@${c.userA}> ✦ <@${c.userB}> — **${c.intimacy} điểm** (${rank.emoji} ${rank.name}) · \`${days} ngày\` · \`${compat.percent}%\``;
          }).join('\n')
        : '_Chưa có cặp đôi nào kết đôi trong server. Hãy mở Mái Ấm đầu tiên với `/love marry`!_';

      const embed = gzwEmbed(client, {
        color: 0xa855f7,
        section: 'Sanctuary • Bảng Xếp Hạng',
        title: '👑 Top Cặp Đôi Nổi Bật Nhất GZW',
        description: lines
      });
      return interaction.reply({ embeds: [embed], allowedMentions: { parse: [] } });
    }
  }
};
