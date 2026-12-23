'use strict';

const {
  SlashCommandBuilder,
  AttachmentBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  PermissionFlagsBits,
  StringSelectMenuBuilder,
  MessageFlags
} = require('discord.js');
const love = require('../../services/love');
const family = require('../../services/gzwFamily');
const { renderLoveCheckBanner, renderMarriageCard, renderLoveActionBanner } = require('../../services/loveArt');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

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
  } else if (activeTab === 'home') {
    const actionOptions = Object.entries(love.INTERACT_ACTIONS).slice(0, 25).map(([key, act]) => ({
      label: `${act.label} (+${act.gain} điểm)`.slice(0, 100),
      value: key,
      emoji: act.emoji,
      description: `${act.badge} • Tạo thẻ GZW hoặc GIF tương ứng`.slice(0, 100)
    }));
    components.push(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`love:quick_menu:${marriage.id}`)
          .setPlaceholder('💌 Chọn nhanh 1 trong 20 hành động yêu thương...')
          .addOptions(actionOptions)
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

async function buildLoveActionPayload(client, guild, {
  actionKey = 'hug',
  actorId,
  targetId,
  preferGif = false,
  marriage = null,
  intimacyGain = 0
} = {}) {
  const act = love.INTERACT_ACTIONS[actionKey] || love.INTERACT_ACTIONS.hug;
  const [actorMeta, targetMeta] = await Promise.all([
    resolveUserMeta(client, guild, actorId),
    resolveUserMeta(client, guild, targetId)
  ]);

  let gifInfo = null;
  if (preferGif) {
    gifInfo = await love.fetchLoveActionGif(actionKey);
  }

  const rank = marriage ? love.getCoupleRank(marriage.intimacy) : null;
  const gainBadge = intimacyGain > 0 && marriage
    ? `+${intimacyGain} ĐIỂM (${marriage.intimacy})`
    : 'GZW AFFECTION ACTION';

  const png = !gifInfo
    ? await renderLoveActionBanner({
        actionKey,
        actionLabel: act.label,
        badge: act.badge || 'GZW LOVE',
        actorName: actorMeta.displayName,
        targetName: targetMeta.displayName,
        actorAvatar: actorMeta.avatar,
        targetAvatar: targetMeta.avatar,
        gainText: gainBadge,
        subtitle: marriage ? 'GZW • COUPLE INTERACTION' : 'GZW • AFFECTION ACTION'
      })
    : null;

  const lines = [
    `<@${actorId}> ${act.text} <@${targetId}>!`
  ];
  if (intimacyGain > 0 && marriage && rank) {
    lines.push('', `💜 **Điểm thân mật:** \`+${intimacyGain}\` → **\`${marriage.intimacy}\`** (${rank.emoji} **${rank.name}**)`);
  }
  if (gifInfo?.animeName) {
    lines.push(`*Nguồn GIF: ${gifInfo.animeName}*`);
  }

  const embed = gzwEmbed(client, {
    color: marriage ? 0xec4899 : 0xa855f7,
    section: marriage ? 'Sanctuary • Tương Tác Cặp Đôi' : 'Love • Hành Động Yêu Thương',
    title: `${act.emoji} ${act.label}`,
    description: lines.join('\n')
  });

  const files = [];
  if (gifInfo?.url) {
    embed.setImage(gifInfo.url);
  } else if (png) {
    files.push(new AttachmentBuilder(png, { name: `gzw-love-${actionKey}.png` }));
    embed.setImage(`attachment://gzw-love-${actionKey}.png`);
  }

  const rowButtons = [
    new ButtonBuilder()
      .setCustomId(`love:action_gif:${actionKey}:${actorId}:${targetId}`)
      .setLabel(gifInfo ? 'Đổi GIF khác' : 'Xem GIF động')
      .setEmoji('🎬')
      .setStyle(ButtonStyle.Secondary)
  ];
  if (gifInfo) {
    rowButtons.push(
      new ButtonBuilder()
        .setCustomId(`love:action_card:${actionKey}:${actorId}:${targetId}`)
        .setLabel('Xem thẻ GZW')
        .setEmoji('🎨')
        .setStyle(ButtonStyle.Secondary)
    );
  }
  rowButtons.push(
    new ButtonBuilder()
      .setCustomId(`love:action_back:${actionKey}:${actorId}:${targetId}`)
      .setLabel('Đáp lại yêu thương')
      .setEmoji('💜')
      .setStyle(ButtonStyle.Primary)
  );
  const row = new ActionRowBuilder().addComponents(...rowButtons);

  return {
    embeds: [embed],
    files,
    components: [row],
    allowedMentions: { users: [targetId] }
  };
}

module.exports = {
  group: 'Cộng đồng',
  cooldown: 4,
  resolveUserMeta,
  buildMarriagePayload,
  buildLoveActionPayload,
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
        .setDescription('20 hành động yêu thương (ôm, hôn, đút ăn, chọc má, gửi thư tình...) kèm ảnh GZW / GIF động')
        .addStringOption((opt) =>
          opt
            .setName('hanh_dong')
            .setDescription('Chọn hành động tình cảm')
            .setRequired(true)
            .addChoices(
              ...Object.entries(love.INTERACT_ACTIONS).slice(0, 25).map(([value, act]) => ({
                name: `${act.emoji} ${act.label} (+${act.gain} điểm)`,
                value
              }))
            )
        )
        .addUserOption((opt) =>
          opt.setName('nguoi').setDescription('Người nhận hành động (bỏ trống = tự gửi nửa kia đã kết đôi)')
        )
        .addStringOption((opt) =>
          opt
            .setName('kieu_anh')
            .setDescription('Chọn kiểu hiển thị ảnh GZW độc quyền hoặc GIF động')
            .addChoices(
              { name: '🎨 Thẻ GZW Độc Quyền (có avatar 2 người)', value: 'banner' },
              { name: '🎬 Ảnh GIF động tương ứng', value: 'gif' }
            )
        )
    )
    .addSubcommand((sub) =>
      sub.setName('divorce').setDescription('Kết thúc hôn nhân và đóng Mái Ấm GZW hiện tại')
    )
    .addSubcommand((sub) =>
      sub.setName('top').setDescription('Bảng xếp hạng các cặp đôi có điểm thân mật cao nhất server')
    )
    .addSubcommandGroup((grp) =>
      grp
        .setName('family')
        .setDescription('Hệ thống Gia Phả GZW: nhận con nuôi, cây gia phả, quan hệ, tuỳ biến & hành động xã hội')
        .addSubcommand((sub) =>
          sub.setName('adopt').setDescription('Gửi lời mời nhận nuôi một thành viên làm con trong gia phả GZW')
            .addUserOption((o) => o.setName('nguoi').setDescription('Thành viên bạn muốn nhận nuôi').setRequired(true)))
        .addSubcommand((sub) =>
          sub.setName('children').setDescription('Xem danh sách con nuôi của bạn hoặc thành viên khác')
            .addUserOption((o) => o.setName('nguoi').setDescription('Thành viên cần xem (bỏ trống = bạn)')))
        .addSubcommand((sub) =>
          sub.setName('partners').setDescription('Xem danh sách bạn đời / đối tác của bạn hoặc thành viên khác')
            .addUserOption((o) => o.setName('nguoi').setDescription('Thành viên cần xem (bỏ trống = bạn)')))
        .addSubcommand((sub) =>
          sub.setName('relationship').setDescription('Kiểm tra mối quan hệ gia phả giữa hai thành viên')
            .addUserOption((o) => o.setName('nguoi').setDescription('Thành viên cần tra cứu').setRequired(true))
            .addUserOption((o) => o.setName('nguoi_thu_hai').setDescription('Người thứ hai (bỏ trống = bạn)')))
        .addSubcommand((sub) =>
          sub.setName('fulltree').setDescription('Xem toàn bộ Cây Gia Phả GZW (kèm ảnh PNG sắc nét & họ hàng thông gia)')
            .addUserOption((o) => o.setName('nguoi').setDescription('Thành viên cần xem cây gia phả (bỏ trống = bạn)')))
        .addSubcommand((sub) =>
          sub.setName('customize-tree').setDescription('Tuỳ chỉnh giao diện, chủ đề màu sắc & khẩu hiệu cho Cây Gia Phả của bạn')
            .addStringOption((o) => o.setName('chu-de').setDescription('Chọn chủ đề cây gia phả').addChoices(
              { name: '🌌 Obsidian Kosmos', value: 'obsidian' },
              { name: '🌸 Hoa Anh Đào', value: 'sakura' },
              { name: '👑 Hoàng Kim GZW', value: 'royal' },
              { name: '🌿 Rừng Ngọc Bích', value: 'emerald' },
              { name: '🔥 Huyết Nguyệt', value: 'crimson' }
            ))
            .addStringOption((o) => o.setName('khau-hieu').setDescription('Khẩu hiệu gia tộc hiển thị trên ảnh cây gia phả').setMaxLength(80)))
        .addSubcommand((sub) =>
          sub.setName('disown').setDescription('Từ mặt một người con nuôi khỏi gia phả')
            .addUserOption((o) => o.setName('con').setDescription('Người con muốn gỡ khỏi gia phả').setRequired(true)))
        .addSubcommand((sub) =>
          sub.setName('disownall').setDescription('Từ mặt toàn bộ con nuôi của bạn cùng lúc'))
        .addSubcommand((sub) =>
          sub.setName('runaway').setDescription('Bỏ nhà ra đi — rời khỏi cha/mẹ nuôi hiện tại'))
        .addSubcommand((sub) =>
          sub.setName('abandon').setDescription('Rời bỏ toàn bộ quan hệ gia phả của bạn cùng lúc'))
        .addSubcommand((sub) =>
          sub.setName('action').setDescription('Hành động tương tác vui (ôm, hôn, cắn, đấm, tát, chọc kiếm) kèm GIF')
            .addStringOption((o) => o.setName('kieu').setDescription('Chọn hành động').setRequired(true).addChoices(
              { name: '🤗 Ôm (Hug)', value: 'hug' },
              { name: '💋 Hôn (Kiss)', value: 'kiss' },
              { name: '😈 Cắn nhẹ (Bite)', value: 'bite' },
              { name: '👊 Đấm (Punch)', value: 'punch' },
              { name: '👋 Tát (Slap)', value: 'slap' },
              { name: '🗡️ Chọc kiếm (Stab)', value: 'stab' }
            ))
            .addUserOption((o) => o.setName('nguoi').setDescription('Thành viên nhận hành động').setRequired(true)))
        .addSubcommand((sub) =>
          sub.setName('settings').setDescription('Cài đặt Gia Phả GZW cho server (Quản trị)')
            .addBooleanOption((o) => o.setName('gia-pha-rieng-server').setDescription('Bật gia phả riêng từng server? (mặc định: Bật)'))
            .addBooleanOption((o) => o.setName('bat-gif').setDescription('Bật hiển thị ảnh GIF cho hành động tương tác?')))
    ),

  async execute(interaction, client) {
    const group = interaction.options.getSubcommandGroup(false);
    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guildId;
    const userId = interaction.user.id;

    // ==================== /love family ... (GZW Gia Phả) ====================
    if (group === 'family') {
      if (sub === 'adopt') {
        const target = interaction.options.getUser('nguoi', true);
        if (target.bot || target.id === userId) {
          return interaction.reply({ content: '❌ Không thể nhận nuôi chính mình hoặc bot!', flags: MessageFlags.Ephemeral });
        }
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`gzwfam:accept:${userId}:${target.id}`).setLabel('Đồng ý làm con nuôi').setEmoji('✅').setStyle(ButtonStyle.Success),
          new ButtonBuilder().setCustomId(`gzwfam:decline:${userId}:${target.id}`).setLabel('Từ chối').setEmoji('❌').setStyle(ButtonStyle.Danger)
        );
        const msg = await interaction.reply({
          content: `<@${target.id}>`,
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.primary,
            section: 'GZW Gia Phả • Lời Mời Nhận Nuôi',
            title: '🏡 Lời Mời Gia Nhập Gia Phả GZW',
            description: `<@${userId}> muốn nhận nuôi <@${target.id}> làm con trong **Gia Phả GZW**!\n\n⏳ *Hãy bấm nút bên dưới trong **60 giây** để phản hồi.*`,
            footer: 'Bản quyền thuộc về HQMT • GZW Team'
          })],
          components: [row],
          fetchReply: true
        });
        const collector = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 60000 });
        collector.on('collect', async (btn) => {
          if (btn.user.id !== target.id) {
            return btn.reply({ content: '🚫 Chỉ người được mời mới có thể bấm nút này!', flags: MessageFlags.Ephemeral }).catch(() => {});
          }
          collector.stop('answered');
          if (btn.customId.startsWith('gzwfam:decline:')) {
            return btn.update({
              embeds: [gzwEmbed(client, {
                color: GZW_COLORS.danger,
                section: 'GZW Gia Phả',
                title: '❌ Đã Từ Chối Lời Mời',
                description: `<@${target.id}> đã từ chối lời mời nhận nuôi từ <@${userId}>.`
              })],
              components: []
            }).catch(() => {});
          }
          const res = family.adoptChild(guildId, userId, target.id);
          if (!res.ok) {
            const errMap = {
              ALREADY_ADOPTED: 'Hai bạn đã có quan hệ cha/mẹ – con nuôi rồi!',
              IS_PARENT: 'Người này đang là cha/mẹ nuôi của bạn!',
              MAX_CHILDREN: 'Bạn đã đạt giới hạn tối đa 12 người con nuôi!',
              MAX_PARENTS: 'Thành viên này đã có đủ 2 cha/mẹ nuôi rồi!'
            };
            return btn.update({ content: `⚠️ ${errMap[res.error] || 'Không thể nhận nuôi lúc này.'}`, embeds: [], components: [] }).catch(() => {});
          }
          return btn.update({
            embeds: [gzwEmbed(client, {
              color: GZW_COLORS.success,
              section: 'GZW Gia Phả • Chúc Mừng!',
              title: '🎉 Nhận Con Nuôi Thành Công!',
              description: `<@${userId}> đã chính thức nhận nuôi <@${target.id}> vào **Gia Phả GZW**!\n👉 Dùng \`/love family fulltree\` để chiêm ngưỡng cây gia phả mới của bạn.`,
              footer: 'Bản quyền thuộc về HQMT • GZW Team'
            })],
            components: []
          }).catch(() => {});
        });
        collector.on('end', (_, reason) => {
          if (reason !== 'answered') {
            msg.edit({ components: [] }).catch(() => {});
          }
        });
        return;
      }

      if (sub === 'children') {
        const target = interaction.options.getUser('nguoi') || interaction.user;
        const kids = family.getChildren(guildId, target.id);
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.info,
            section: 'GZW Gia Phả • Danh Sách Con Nuôi',
            title: `🧒 Con Nuôi Của ${target.username} (${kids.length})`,
            description: kids.length ? kids.map((id, i) => `**${i + 1}.** <@${id}>`).join('\n') : '_Chưa có người con nuôi nào. Dùng `/love family adopt` để nhận nuôi!_',
            footer: 'Bản quyền thuộc về HQMT • GZW Team'
          })]
        });
      }

      if (sub === 'partners') {
        const target = interaction.options.getUser('nguoi') || interaction.user;
        const partners = family.getPartners(guildId, target.id);
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: 0xec4899,
            section: 'GZW Gia Phả • Bạn Đời',
            title: `💍 Bạn Đời Của ${target.username}`,
            description: partners.length ? partners.map((id) => `• 💍 <@${id}>`).join('\n') : '_Hiện đang độc thân. Dùng `/love marry` để cầu hôn!_',
            footer: 'Bản quyền thuộc về HQMT • GZW Team'
          })]
        });
      }

      if (sub === 'relationship') {
        const u1 = interaction.options.getUser('nguoi', true);
        const u2 = interaction.options.getUser('nguoi_thu_hai') || interaction.user;
        const rel = family.getRelationship(guildId, u2.id, u1.id);
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.primary,
            section: 'GZW Gia Phả • Tra Cứu Quan Hệ',
            title: '🔗 Mối Quan Hệ Gia Phả GZW',
            description: `• **Thành viên:** <@${u2.id}> ↔️ <@${u1.id}>\n• **Quan hệ:** **${rel.label}**`,
            footer: 'Bản quyền thuộc về HQMT • GZW Team'
          })]
        });
      }

      if (sub === 'customize-tree') {
        const theme = interaction.options.getString('chu-de');
        const motto = interaction.options.getString('khau-hieu');
        const st = family.setTreeStyle(guildId, userId, { theme, motto });
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW Gia Phả • Tuỳ Biến Cây Gia Phả',
            title: '🎨 Đã Cập Nhật Giao Diện Cây Gia Phả!',
            description: `• **Chủ đề:** **${st.themeMeta.name}**\n• **Khẩu hiệu:** *${st.motto}*\n\n👉 Dùng \`/love family fulltree\` để xem thành quả ngay!`,
            footer: 'Bản quyền thuộc về HQMT • GZW Team'
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'fulltree') {
        const target = interaction.options.getUser('nguoi') || interaction.user;
        await interaction.deferReply();
        const snap = family.getFullFamilySnapshot(guildId, target.id);
        const style = family.getTreeStyle(guildId, target.id);

        const resolveNames = async (ids) => Promise.all(
          ids.slice(0, 6).map(async (id) => (await resolveUserMeta(client, interaction.guild, id)).displayName)
        );
        const [rootMeta, pNames, partnerNames, sibNames, childNames] = await Promise.all([
          resolveUserMeta(client, interaction.guild, target.id),
          resolveNames(snap.parents),
          resolveNames(snap.partners),
          resolveNames(snap.siblings),
          resolveNames(snap.children)
        ]);

        const png = family.renderFamilyTreePng({
          rootName: rootMeta.displayName,
          style,
          parentsNames: pNames,
          partnerNames,
          siblingNames: sibNames,
          childNames
        });

        const fmt = (ids) => (ids.length ? ids.map((id) => `<@${id}>`).join(', ') : '_Chưa có_');
        const embed = gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: 'GZW Gia Phả • Toàn Cảnh Cây Gia Phả',
          title: `🌳 Cây Gia Phả Của ${rootMeta.displayName}`,
          description: [
            `✨ *${style.motto}*`,
            '',
            `• **👨‍👩‍👧 Cha / Mẹ:** ${fmt(snap.parents)}`,
            `• **💍 Bạn đời:** ${fmt(snap.partners)}`,
            `• **🤝 Anh / Chị / Em:** ${fmt(snap.siblings)}`,
            `• **🧒 Con nuôi (${snap.children.length}):** ${fmt(snap.children)}`,
            `• **👶 Cháu:** ${fmt(snap.grandChildren)}`,
            `• **🏡 Họ hàng thông gia:** ${fmt(snap.nonBloodRelatives)}`
          ].join('\n'),
          footer: `Chủ đề: ${style.themeMeta.name} • Bản quyền thuộc về HQMT • GZW Team`
        });
        const files = [];
        if (png) {
          files.push(new AttachmentBuilder(png, { name: `gzw-family-${target.id}.png` }));
          embed.setImage(`attachment://gzw-family-${target.id}.png`);
        }
        return interaction.editReply({ embeds: [embed], files });
      }

      if (sub === 'disown') {
        const kid = interaction.options.getUser('con', true);
        const ok = family.disownChild(guildId, userId, kid.id);
        return interaction.reply({
          content: ok ? `💔 Bạn đã gỡ <@${kid.id}> khỏi danh sách con nuôi trong Gia Phả GZW.` : `ℹ️ <@${kid.id}> không nằm trong danh sách con nuôi của bạn.`,
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'disownall') {
        const cnt = family.disownAllChildren(guildId, userId);
        return interaction.reply({
          content: cnt > 0 ? `💔 Đã từ mặt toàn bộ **${cnt}** người con nuôi khỏi gia phả của bạn.` : 'ℹ️ Bạn hiện chưa có con nuôi nào.',
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'runaway') {
        const cnt = family.runawayFromParents(guildId, userId);
        return interaction.reply({
          content: cnt > 0 ? `🏃 Bạn đã bỏ nhà ra đi khỏi **${cnt}** cha/mẹ nuôi!` : 'ℹ️ Bạn hiện chưa có cha/mẹ nuôi nào để bỏ nhà ra đi.',
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'abandon') {
        const cnt = family.abandonFamily(guildId, userId);
        return interaction.reply({
          content: cnt > 0 ? `🚪 Bạn đã rời bỏ toàn bộ **${cnt}** mối quan hệ trong Gia Phả GZW.` : 'ℹ️ Bạn hiện chưa có mối quan hệ gia phả nào.',
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'action') {
        const type = interaction.options.getString('kieu', true);
        const target = interaction.options.getUser('nguoi', true);
        const act = family.FAMILY_ACTIONS[type] || family.FAMILY_ACTIONS.hug;
        const cfg = family.getGuildSettings(guildId);
        const embed = gzwEmbed(client, {
          color: act.color,
          section: 'GZW Tương Tác Xã Hội',
          title: `${act.emoji} ${act.label}!`,
          description: `<@${userId}> ${act.text} <@${target.id}>!`,
          footer: 'Bản quyền thuộc về HQMT • GZW Team'
        });
        if (cfg.simulationGifs && act.gif) embed.setImage(act.gif);
        return interaction.reply({ embeds: [embed], allowedMentions: { users: [target.id] } });
      }

      if (sub === 'settings') {
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
          return interaction.reply({ content: '🚫 Chỉ Quản trị viên (`ManageGuild`) mới chỉnh được cài đặt Gia Phả!', flags: MessageFlags.Ephemeral });
        }
        const guildSpecificFamilies = interaction.options.getBoolean('gia-pha-rieng-server');
        const simulationGifs = interaction.options.getBoolean('bat-gif');
        const next = family.updateGuildSettings(guildId, {
          guildSpecificFamilies: guildSpecificFamilies ?? undefined,
          simulationGifs: simulationGifs ?? undefined
        });
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW Gia Phả • Cài Đặt Server',
            title: '⚙️ Đã Cập Nhật Cấu Hình Gia Phả GZW',
            description: [
              `• **Gia phả riêng theo server:** ${next.guildSpecificFamilies ? '✅ Bật' : '🌐 Dùng chung toàn hệ thống'}`,
              `• **Hiển thị GIF tương tác:** ${next.simulationGifs ? '✅ Bật' : '❌ Tắt'}`
            ].join('\n'),
            footer: 'Bản quyền thuộc về HQMT • GZW Team'
          })],
          flags: MessageFlags.Ephemeral
        });
      }
    }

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

    // 7. /love interact — 20 hành động yêu thương kèm thẻ GZW độc quyền / GIF động
    if (sub === 'interact') {
      const actionKey = interaction.options.getString('hanh_dong', true);
      const pickedUser = interaction.options.getUser('nguoi');
      const preferGif = interaction.options.getString('kieu_anh') === 'gif';
      const existingMarriage = love.getMarriageByUser(guildId, userId);
      try { require('../../database/economy').progressQuests(guildId, userId, 'play', 1); } catch { /* bỏ qua */ }

      // Nếu không chọn người cụ thể hoặc chọn đúng nửa kia -> tính tương tác cặp đôi (+điểm thân mật)
      const partnerId = existingMarriage
        ? (existingMarriage.userA === userId ? existingMarriage.userB : existingMarriage.userA)
        : null;

      if (!pickedUser || (partnerId && pickedUser.id === partnerId)) {
        if (!existingMarriage) {
          return interaction.reply({
            content: '💜 Bạn chưa kết đôi nên hãy chọn thêm tùy chọn `nguoi:@ai_do` để gửi hành động yêu thương, hoặc dùng `/love marry` để kết đôi trước nhé!',
            flags: MessageFlags.Ephemeral
          });
        }
        const res = love.interactWithPartner(guildId, userId, actionKey);
        if (!res.ok && res.error === 'COOLDOWN') {
          // Vẫn cho thể hiện tình cảm kèm ảnh/GIF, chỉ nhắc đang hồi điểm thân mật!
          await interaction.deferReply();
          const payload = await buildLoveActionPayload(client, interaction.guild, {
            actionKey,
            actorId: userId,
            targetId: partnerId,
            preferGif,
            marriage: existingMarriage,
            intimacyGain: 0
          });
          payload.content = `⏳ *Điểm thân mật đang hồi (cộng tiếp <t:${Math.floor(res.nextAt / 1000)}:R>), nhưng tình cảm vẫn gửi trọn vẹn!*`;
          return interaction.editReply(payload);
        }
        if (!res.ok) {
          return interaction.reply({ content: '❌ Không thể tương tác lúc này.', flags: MessageFlags.Ephemeral });
        }
        await interaction.deferReply();
        const payload = await buildLoveActionPayload(client, interaction.guild, {
          actionKey,
          actorId: userId,
          targetId: res.partnerId,
          preferGif,
          marriage: res.marriage,
          intimacyGain: res.action.gain
        });
        return interaction.editReply(payload);
      }

      if (pickedUser.id === userId) {
        return interaction.reply({ content: '💜 Hãy chọn một người bạn hoặc nửa kia khác để gửi hành động yêu thương nhé!', flags: MessageFlags.Ephemeral });
      }
      if (pickedUser.bot) {
        return interaction.reply({ content: '🤖 Bot ngại lắm, hãy gửi yêu thương tới thành viên thật trong server nhé!', flags: MessageFlags.Ephemeral });
      }

      await interaction.deferReply();
      const payload = await buildLoveActionPayload(client, interaction.guild, {
        actionKey,
        actorId: userId,
        targetId: pickedUser.id,
        preferGif,
        marriage: null,
        intimacyGain: 0
      });
      return interaction.editReply(payload);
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
