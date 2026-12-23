'use strict';

const {
  SlashCommandBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  AttachmentBuilder,
  ChannelType,
  ComponentType,
  PermissionFlagsBits,
  MessageFlags
} = require('discord.js');
const xmas = require('../../services/christmas');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');
const gzw = require('../../config/core');

function buildAdventGrid(st) {
  const cells = [];
  for (let d = 1; d <= 25; d++) {
    const label = String(d).padStart(2, '0');
    if (st.claimedSet.has(d)) cells.push(`🎁\`${label}\``);
    else if (d <= st.unlockedMaxDay) cells.push(`✨\`${label}\``);
    else cells.push(`🔒\`${label}\``);
  }
  const rows = [];
  for (let i = 0; i < 25; i += 5) {
    rows.push(cells.slice(i, i + 5).join('  '));
  }
  return rows.join('\n');
}

function buildAdventComponents(st, uid) {
  const canClaimToday = !st.claimedSet.has(st.unlockedMaxDay);
  const missingCount = st.missingDays ? st.missingDays.length : 0;
  const maxLabel = `${String(st.unlockedMaxDay).padStart(2, '0')}/12`;

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`xmas:advent:${st.unlockedMaxDay}:${uid}`)
      .setLabel(canClaimToday ? `Mở Quà Ngày ${st.unlockedMaxDay}` : `Đã mở Ngày ${st.unlockedMaxDay}`)
      .setEmoji('🎁')
      .setStyle(ButtonStyle.Success)
      .setDisabled(!canClaimToday),
    new ButtonBuilder()
      .setCustomId(`xmas:advent_bu:${uid}`)
      .setLabel(missingCount > 0 ? `Điểm Danh Bù 01/12 → ${maxLabel} (${missingCount} ô)` : `Đã nhận đủ 01/12 → ${maxLabel}`)
      .setEmoji(missingCount > 0 ? '✨' : '✅')
      .setStyle(missingCount > 0 ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setDisabled(missingCount === 0)
  );
  return [row];
}

function buildTreePayload(client, guild) {
  const tree = xmas.ensureTree(guild.id);
  const need = xmas.treeNeedForLevel(tree.level);
  const png = xmas.renderTreePng(tree, guild.name);
  const files = png ? [new AttachmentBuilder(png, { name: 'gzw-xmas-tree.png' })] : [];

  const embed = gzwEmbed(client, {
    color: 0x16a34a,
    section: `${guild.name} • Lễ Hội Giáng Sinh GZW`,
    title: `🎄 Cây Thông Cộng Đồng — Cấp ${tree.level}`,
    description: [
      `✨ Tiến độ lên cấp **${tree.level + 1}**: **${tree.points}/${need}** điểm`,
      `🔴 Châu Đỏ: \`${tree.baubles}\` · 🔔 Chuông Vàng: \`${tree.bells}\` · ✨ Đèn Tuyết: \`${tree.lights}\` · 🌟 Sao Bắc Cực: \`${tree.stars}\``,
      '',
      '🍬 *Dùng Kẹo Gậy bấm các nút bên dưới để treo đồ trang trí lên cây thông và nhận GZW Coin!*'
    ].join('\n'),
    footer: 'Mỗi lần cây thông lên cấp, người nâng cấp nhận thưởng nóng +120 GZW Coin!'
  });
  if (png) embed.setImage('attachment://gzw-xmas-tree.png');

  const row = new ActionRowBuilder().addComponents(
    Object.values(xmas.ORNAMENT_TYPES).map((o) =>
      new ButtonBuilder()
        .setCustomId(`xmas:orn:${o.id}`)
        .setLabel(`${o.name} (${o.cost}🍬)`)
        .setEmoji(o.emoji)
        .setStyle(o.id === 'star' ? ButtonStyle.Success : ButtonStyle.Primary)
    )
  );

  return { embeds: [embed], files, components: [row] };
}

function buildBossPayload(client, guild, lastActionText = null) {
  const boss = xmas.ensureBoss(guild.id);
  const dmgMap = JSON.parse(boss.damageMapJson || '{}');
  const topList = Object.entries(dmgMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([uid, dmg], i) => `**#${i + 1}** <@${uid}> — \`${dmg} DMG\``);

  const embed = gzwEmbed(client, {
    color: boss.def.tier === 3 ? 0x38bdf8 : (boss.def.tier === 2 ? 0xdc2626 : 0x22c55e),
    section: `${guild.name} • Đột Kích Boss Giáng Sinh`,
    title: `${boss.def.emoji} ${boss.def.name} (Cấp ${boss.def.tier})`,
    description: [
      xmas.buildBossHpBar(boss.hp, boss.maxHp),
      boss.buffActive ? '🛡️ **Buff Ấm Áp đang bật:** Đòn kế tiếp gây **+25% sát thương**!' : '',
      lastActionText ? `\n> ${lastActionText}` : '',
      '',
      `🎁 **Thưởng khi hạ gục:** +**${boss.def.baseCandy} 🍬** & +**${boss.def.baseCoins}** ${gzw.currency.emoji} cho mọi người tham gia *(MVP nhận thêm +50 🍬 & +300 Coin!)*`
    ].filter(Boolean).join('\n'),
    fields: [
      {
        name: '⚔️ Top Sát Thương Đợt Này',
        value: topList.length ? topList.join('\n') : '*Chưa có ai tấn công — bấm nút bên dưới để khai hoả!*',
        inline: false
      }
    ],
    footer: `Đã tiêu diệt ${boss.defeats} Boss mùa Noel này • Hồi chiêu 8 giây/lượt`
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('xmas:boss:snowball').setLabel('Ném Tuyết Nhanh (Miễn phí)').setEmoji('❄️').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('xmas:boss:fireball').setLabel('Cầu Lửa Gừng (10🍬)').setEmoji('🔥').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('xmas:boss:buff').setLabel('Buff Ấm Áp (+25%)').setEmoji('🛡️').setStyle(ButtonStyle.Success)
  );
  return { embeds: [embed], components: [row], allowedMentions: { parse: [] } };
}

function buildWishPayload(client, guild, wish) {
  const embed = gzwEmbed(client, {
    color: 0xfacc15,
    section: `${guild.name} • Bức Tường Điều Ước Giáng Sinh`,
    title: `🌠 Điều Ước Noel #${wish.id}`,
    description: [
      `> *"${wish.wishText}"*`,
      '',
      `👤 **Người gửi ước:** <@${wish.userId}>`,
      `✨ **Lượt sao chúc phúc:** **${wish.blessCount}** ⭐`
    ].join('\n'),
    footer: 'Bấm nút bên dưới để chúc phúc: +10 🍬 cho người ước & +5 🍬 cho bạn!'
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`xmas:wish:${wish.id}`)
      .setLabel(`Thả Sao Chúc Phúc (${wish.blessCount} ⭐)`)
      .setEmoji('✨')
      .setStyle(ButtonStyle.Success)
  );
  return { embeds: [embed], components: [row], allowedMentions: { users: [wish.userId] } };
}

module.exports = {
  group: 'Sự kiện Giáng Sinh',
  cooldown: 3,
  buildAdventGrid,
  buildAdventComponents,
  buildTreePayload,
  buildBossPayload,
  buildWishPayload,
  data: new SlashCommandBuilder()
    .setName('christmas')
    .setDescription('🎄 Sự kiện Giáng Sinh GZW: Lịch Mùa Vọng 25 ngày, Cây Thông Server, Đố vui, Ném tuyết & Secret Santa')
    .setDMPermission(false)
    .addSubcommand((s) => s.setName('countdown').setDescription('Đếm ngược thời gian tới Đêm Giáng Sinh 24/12 & Ngày Noel 25/12'))
    .addSubcommand((s) => s.setName('advent').setDescription('Lịch Mùa Vọng 25 ngày: mở hộp quà hằng ngày & điểm danh bù từ 01/12 đến hôm nay')
      .addIntegerOption((o) => o.setName('ngay').setDescription('Chọn ô ngày muốn mở (1–25, bỏ trống = xem lịch & mở ngày hôm nay)').setMinValue(1).setMaxValue(25))
      .addBooleanOption((o) => o.setName('diem-danh-bu').setDescription('Nhận bù toàn bộ các ô quà bị khuyết từ 01/12 đến hôm nay')))
    .addSubcommand((s) => s.setName('panel').setDescription('(Admin) Gắn Bảng Lịch Mùa Vọng & Đếm Ngược cố định tại kênh để thành viên bấm nút điểm danh')
      .addChannelOption((o) => o.setName('kenh').setDescription('Kênh muốn gắn bảng cố định (bỏ trống = kênh hiện tại)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
      .addBooleanOption((o) => o.setName('ghim').setDescription('Tự động ghim (pin) bảng lên đầu kênh? (mặc định: Có)'))
      .addBooleanOption((o) => o.setName('go-bo').setDescription('Huỷ gắn bảng Lịch Mùa Vọng cố định hiện tại?')))
    .addSubcommand((s) => s.setName('challenge').setDescription('Thử thách Đố vui & Giải mã Logic Giáng Sinh nhận Kẹo Gậy & Coin'))
    .addSubcommand((s) => s.setName('tree').setDescription('Xem & cùng cả server trang trí Cây Thông Giáng Sinh Cộng Đồng (kèm ảnh PNG)'))
    .addSubcommand((s) => s.setName('snowball').setDescription('Đại chiến Ném Tuyết vào thành viên khác để tích điểm thiện xạ & Kẹo Gậy!')
      .addUserOption((o) => o.setName('muc-tieu').setDescription('Người bạn muốn ném cầu tuyết vào').setRequired(true)))
    .addSubcommand((s) => s.setName('gift').setDescription('Gửi Thiệp Giáng Sinh PNG & tặng Kẹo Gậy Noel cho bạn bè')
      .addUserOption((o) => o.setName('nguoi-nhan').setDescription('Người nhận thiệp').setRequired(true))
      .addStringOption((o) => o.setName('loi-chuc').setDescription('Lời chúc Giáng Sinh của bạn').setRequired(true).setMaxLength(110))
      .addIntegerOption((o) => o.setName('keo-gay').setDescription('Số Kẹo Gậy tặng kèm (mặc định 10)').setMinValue(0).setMaxValue(500))
      .addBooleanOption((o) => o.setName('an-danh').setDescription('Gửi dưới danh nghĩa Ông Già Noel Bí Mật? (mặc định: Không)')))
    .addSubcommand((s) => s.setName('secret-santa').setDescription('Đăng ký vòng quay Ông Già Noel Bí Mật hoặc (Admin) bốc thăm ghép cặp qua DM')
      .addStringOption((o) => o.setName('dieu-uoc').setDescription('Gợi ý món quà / lời chúc bạn mong nhận được').setMaxLength(180))
      .addBooleanOption((o) => o.setName('boc-tham').setDescription('(Chỉ Admin) Chốt danh sách & gửi DM ghép cặp Secret Santa ngay?')))
    .addSubcommand((s) => s.setName('gacha').setDescription(`Mở Tất Quà Giáng Sinh (${xmas.STOCKING_COST} Kẹo Gậy/lượt) săn Tuần Lộc Rudolph & Xe Trượt Ánh Sao`))
    .addSubcommand((s) => s.setName('profile').setDescription('Xem túi Kẹo Gậy, thành tích Ném Tuyết & Bộ sưu tập Giáng Sinh')
      .addUserOption((o) => o.setName('user').setDescription('Thành viên muốn xem (bỏ trống = bạn)')))
    .addSubcommand((s) => s.setName('leaderboard').setDescription('Bảng xếp hạng Tinh Thần Giáng Sinh toàn server'))
    .addSubcommand((s) => s.setName('boss').setDescription('☃️ Đột kích Boss Tuyết / Grinch co-op cùng cả server nhận Kẹo Gậy & Zeus Coin!'))
    .addSubcommand((s) => s.setName('naughty-nice').setDescription('📜 Kiểm tra Sổ Ngoan / Hư của Ông Già Noel cho bạn hoặc bạn bè')
      .addUserOption((o) => o.setName('user').setDescription('Thành viên muốn kiểm tra (bỏ trống = bạn)')))
    .addSubcommand((s) => s.setName('sleigh').setDescription('🦌 Đua Xe Trượt Tuần Lộc! Chọn 1 trong 4 chú tuần lộc (ăn x3.5 Kẹo Gậy)')
      .addStringOption((o) => o.setName('tuan-loc').setDescription('Chọn chú tuần lộc bạn đặt niềm tin').setRequired(true)
        .addChoices(...xmas.REINDEERS.map((r) => ({ name: `${r.emoji} ${r.name}`, value: r.id }))))
      .addIntegerOption((o) => o.setName('cuoc-keo').setDescription('Số Kẹo Gậy cược (0 = chơi vui nhận 15🍬 nếu thắng, tối đa 200🍬)').setMinValue(0).setMaxValue(200)))
    .addSubcommand((s) => s.setName('wishlist').setDescription('🌠 Treo Điều Ước Giáng Sinh lên tường để mọi người thả sao chúc phúc (+Kẹo Gậy)')
      .addStringOption((o) => o.setName('dieu-uoc').setDescription('Điều ước Giáng Sinh của bạn').setRequired(true).setMinLength(4).setMaxLength(220)))
    .addSubcommand((s) => s.setName('noel-event').setDescription('🎅 Xem toàn bộ Sự Kiện Đêm 24/12 & Đại Lễ 25/12 (Buff x2/x3, Quà Noel & Mưa Quà Santa)'))
    .addSubcommand((s) => s.setName('santa-drop').setDescription('(Chủ sở hữu / Admin) Thả ngay Mưa Quà Ông Già Noel hoặc kích hoạt thử sự kiện 24/12 – 25/12')
      .addStringOption((o) => o.setName('che-do').setDescription('Loại đợt quà muốn thả').addChoices(
        { name: '🎁 Mưa Quà Ông Già Noel Bất Ngờ (+250–750 Coin)', value: 'drop' },
        { name: '🕯️ Sự Kiện Đêm Giáng Sinh 24/12 (+1.200 Coin · +80🍬)', value: 'eve' },
        { name: '🎅 Đại Lễ Giáng Sinh 25/12 (+2.500 Coin · +150🍬)', value: 'day' }
      ))),

  async execute(interaction, client) {
    const gid = interaction.guildId;
    const uid = interaction.user.id;
    const sub = interaction.options.getSubcommand();

    if (sub === 'countdown') {
      const cd = xmas.getCountdown();
      const phase = xmas.getNoelPhase();
      const embed = gzwEmbed(client, {
        color: 0xdc2626,
        section: 'GZW Winter Festival • Christmas Countdown',
        title: cd.isChristmas ? '🎅 CHÚC MỪNG GIÁNG SINH AN LÀNH! 🎄' : `🎄 Đếm Ngược Giáng Sinh ${cd.targetYear}`,
        thumbnail: true,
        description: [
          `✨ **Trạng thái hiện tại:** **${phase.label}** ${phase.multiplier > 1 ? `(**🔥 BUFF x${phase.multiplier} ĐANG BẬT!**)` : ''}`,
          cd.isChristmas
            ? '🎉 **Đại Lễ Giáng Sinh đã gõ cửa!** Hãy dùng `/christmas noel-event` để nhận Quà Đêm 24/12 & Đại Quà 25/12 ngay!'
            : `🕯️ **Đêm Giáng Sinh (24/12):** <t:${cd.eveSec}:R> (<t:${cd.eveSec}:F>)\n🎁 **Ngày Giáng Sinh (25/12):** <t:${cd.daySec}:R> (<t:${cd.daySec}:F>)`,
          '',
          '୨ ─── • 🎅 **Tới Ngày Noel Sẽ Có Gì Xảy Ra?** 🎅 • ─── ୧',
          '• **00:00 Đêm 24/12:** Tự động bắn Thiệp Chúc Mừng + **Mưa Quà Đêm Noel** (`+1.200 Coin · +80 🍬`) & bật **BUFF x2**!',
          '• **00:00 Ngày 25/12:** Tự động nổ **Đại Lễ Giáng Sinh** (`+2.500 Coin · +150 🍬 · Huy hiệu Đại Sứ Giáng Sinh GZW`) & bật **BUFF x3**!',
          '• **Bất ngờ trong ngày:** Ông Già Noel thả **Mưa Quà Santa Drop** (`/christmas noel-event` để theo dõi & nhận quà!).'
        ].join('\n'),
        footer: 'Bản quyền thuộc về HQMT • GZW Team'
      });
      return interaction.reply({ embeds: [embed] });
    }

    if (sub === 'noel-event') {
      const phase = xmas.getNoelPhase();
      const cd = xmas.getCountdown();
      const claimedEve = xmas.hasClaimedNoelEvent(gid, uid, 'eve', phase.year);
      const claimedDay = xmas.hasClaimedNoelEvent(gid, uid, 'day', phase.year);
      const eveOpen = phase.phase === 'eve' || phase.phase === 'day';
      const dayOpen = phase.phase === 'day';

      const embed = gzwEmbed(client, {
        color: dayOpen ? 0xdc2626 : (eveOpen ? 0xf59e0b : 0x16a34a),
        section: 'GZW Winter Festival • Sự Kiện Ngày Noel',
        title: '🎅 Lịch Trình Đại Lễ Giáng Sinh 24/12 – 25/12',
        description: [
          `🌟 **Giai đoạn hiện tại:** **${phase.label}**`,
          `🔥 **Hệ số nhân lễ hội:** **x${phase.multiplier}**`,
          '',
          '**🕯️ 1. Đêm Giáng Sinh — 00:00 ngày 24/12 (Giờ VN):**',
          `> • Trạng thái: ${eveOpen ? (claimedEve ? '✅ Đã mở quà' : '🎁 **ĐANG MỞ — Bấm nút bên dưới!**') : `🔒 Mở sau <t:${cd.eveSec}:R>`}`,
          `> • Thưởng: **+1.200** ${gzw.currency.emoji} + **+80 🍬 Kẹo Gậy** + Danh hiệu \`🕯️ Người Giữ Đêm Noel\``,
          '> • Bot tự động gửi thông báo + Mưa Quà vào kênh sự kiện đúng 00:00!',
          '',
          '**🎅 2. Đại Lễ Giáng Sinh — 00:00 ngày 25/12 (Giờ VN):**',
          `> • Trạng thái: ${dayOpen ? (claimedDay ? '✅ Đã mở đại quà' : '🎁 **ĐANG MỞ — Bấm nút bên dưới!**') : `🔒 Mở sau <t:${cd.daySec}:R>`}`,
          `> • Thưởng: **+2.500** ${gzw.currency.emoji} + **+150 🍬 Kẹo Gậy** + Huy hiệu độc quyền \`🎅 Đại Sứ Giáng Sinh GZW\``,
          '> • Bot tự động phát Thiệp Chúc Mừng Noel + Mưa Quà Siêu To cho toàn server!',
          '',
          '**☃️ 3. Các hoạt động xuyên suốt mùa lễ:**',
          '• `/christmas advent` · `/christmas tree` · `/christmas boss` · `/christmas sleigh` · `/christmas wishlist` · `/christmas secret-santa`'
        ].join('\n'),
        footer: 'Bản quyền thuộc về HQMT • GZW Team'
      });

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`xmas:noel_claim:eve:${phase.year}`)
          .setLabel(claimedEve ? 'Đã nhận Quà 24/12' : 'Nhận Quà Đêm 24/12')
          .setEmoji('🕯️')
          .setStyle(ButtonStyle.Primary)
          .setDisabled(!eveOpen || claimedEve),
        new ButtonBuilder()
          .setCustomId(`xmas:noel_claim:day:${phase.year}`)
          .setLabel(claimedDay ? 'Đã nhận Đại Quà 25/12' : 'Nhận Đại Quà 25/12')
          .setEmoji('🎅')
          .setStyle(ButtonStyle.Success)
          .setDisabled(!dayOpen || claimedDay)
      );
      return interaction.reply({ embeds: [embed], components: [row] });
    }

    if (sub === 'santa-drop') {
      const isOwnerOrAdmin = uid === '1015763488938938388'
        || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
      if (!isOwnerOrAdmin) {
        return interaction.reply({ content: '⛔ Chỉ Chủ sở hữu GZW hoặc Quản trị viên mới có thể thả Mưa Quà Ông Già Noel!', flags: MessageFlags.Ephemeral });
      }
      const mode = interaction.options.getString('che-do') || 'drop';
      const eventKey = mode === 'drop' ? `drop_${Date.now().toString(36)}` : mode;
      const payload = xmas.buildNoelDropPayload(client, interaction.guild, { eventKey });
      return interaction.reply(payload);
    }

    if (sub === 'panel') {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.danger,
            section: 'Lễ Hội Giáng Sinh',
            title: '⛔ Không Đủ Quyền Hạn',
            description: 'Chỉ Quản trị viên (`Manage Server`) mới có thể gắn hoặc gỡ Bảng Lịch Mùa Vọng cố định.'
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      const removeOpt = interaction.options.getBoolean('go-bo') ?? false;
      if (removeOpt) {
        const existed = xmas.removePanel(gid);
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: existed ? GZW_COLORS.success : GZW_COLORS.info,
            section: 'Lịch Mùa Vọng Cố Định',
            title: existed ? '✅ Đã Gỡ Bảng Cố Định' : 'ℹ️ Chưa Có Bảng Cố Định',
            description: existed
              ? 'Đã tắt chế độ tự động cập nhật Bảng Lịch Mùa Vọng cố định của server.'
              : 'Server hiện chưa gắn Bảng Lịch Mùa Vọng cố định nào.'
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      const targetChannel = interaction.options.getChannel('kenh') || interaction.channel;
      const shouldPin = interaction.options.getBoolean('ghim') ?? true;
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      const payload = xmas.buildFixedPanelPayload(client, interaction.guild);
      const sent = await targetChannel.send(payload).catch((err) => err);
      if (sent instanceof Error) {
        return interaction.editReply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.danger,
            section: 'Lịch Mùa Vọng Cố Định',
            title: '❌ Không Thể Gửi Bảng Cố Định',
            description: `Bot thiếu quyền gửi tin nhắn tại <#${targetChannel.id}>.\n\`${String(sent.message).slice(0, 180)}\``
          })]
        });
      }

      xmas.savePanel(gid, targetChannel.id, sent.id);
      let pinnedOk = false;
      if (shouldPin && typeof sent.pin === 'function') {
        pinnedOk = await sent.pin('GZW: Ghim Bảng Lịch Mùa Vọng & Đếm Ngược Giáng Sinh cố định').then(() => true).catch(() => false);
      }

      return interaction.editReply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'Lịch Mùa Vọng Cố Định',
          title: '🎄 Đã Gắn Bảng Lịch Mùa Vọng Cố Định!',
          description: [
            `✅ Đã triển khai bảng đếm ngược & điểm danh Mùa Vọng cố định tại <#${targetChannel.id}>${pinnedOk ? ' *(đã ghim lên đầu kênh)*' : ''}.`,
            '',
            '💡 **Gợi ý tối ưu cho kênh:**',
            '• Bạn có thể **tắt quyền Gửi tin nhắn (`Send Messages`)** của `@everyone` trong kênh đó để giữ kênh sạch 100% — thành viên vẫn ấn nút điểm danh & nhận quà bình thường!',
            '• Bảng sẽ **tự động nhảy sang ngày mới lúc `00:00`** và cập nhật trực tiếp số người điểm danh.'
          ].join('\n')
        })]
      });
    }

    if (sub === 'advent') {
      const catchUpOpt = interaction.options.getBoolean('diem-danh-bu') ?? false;
      const dayOpt = interaction.options.getInteger('ngay');

      if (catchUpOpt) {
        const res = xmas.claimAllAdventDays(gid, uid);
        if (!res.ok) {
          return interaction.reply({
            content: `✅ Bạn đã nhận đủ tất cả các ô quà từ **01/12 → ${String(res.unlockedMaxDay).padStart(2, '0')}/12** rồi, không còn ngày nào bị khuyết!`,
            flags: MessageFlags.Ephemeral
          });
        }
        const st = xmas.getAdventState(gid, uid);
        const daysLabel = res.claimedDays.map((d) => String(d).padStart(2, '0')).join(', ');
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: 0x22c55e,
            section: 'GZW Advent Calendar • Điểm Danh Bù Thành Công',
            title: `✨ Đã Điểm Danh Bù ${res.claimedDays.length} Ngày (01/12 → ${String(res.unlockedMaxDay).padStart(2, '0')}/12)!`,
            description: [
              `🗓️ Các ô đã mở bù: **${daysLabel}**`,
              `🎉 Tổng quà nhận bù: **+${res.totalCandy} 🍬 Kẹo Gậy** & **+${res.totalCoins.toLocaleString('vi-VN')}** ${gzw.currency.emoji}!`,
              `📅 Tiến độ Mùa Vọng: **${res.claimedCount}/25** ngày`,
              '',
              buildAdventGrid(st)
            ].join('\n')
          })],
          components: buildAdventComponents(st, uid)
        });
      }

      if (dayOpt) {
        const res = xmas.claimAdventDay(gid, uid, dayOpt);
        if (!res.ok) {
          const msg = res.error === 'LOCKED'
            ? `🔒 Ô ngày **${res.targetDay}/12** chưa mở khoá (hiện mới mở tới ngày **${res.unlockedMaxDay}**).`
            : `🎁 Bạn đã nhận quà ô ngày **${dayOpt}** rồi!`;
          return interaction.reply({ content: msg, flags: MessageFlags.Ephemeral });
        }
        const st = xmas.getAdventState(gid, uid);
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: 0x22c55e,
            section: 'GZW Advent Calendar • Mở Quà Thành Công',
            title: `🎁 Hộp Quà Ngày ${res.dayNum}/25`,
            description: [
              `🎉 Bạn nhận được **+${res.candy} 🍬 Kẹo Gậy** và **+${res.coins.toLocaleString('vi-VN')}** ${gzw.currency.emoji}!`,
              `📅 Tiến độ Mùa Vọng: **${res.claimedCount}/25** ngày`,
              '',
              buildAdventGrid(st)
            ].join('\n')
          })],
          components: buildAdventComponents(st, uid)
        });
      }

      const st = xmas.getAdventState(gid, uid);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: 0xdc2626,
          section: `GZW Advent Calendar ${st.year} • 25 Ngày Mùa Vọng`,
          title: '🗓️ Lịch Mùa Vọng Giáng Sinh (25 Ô Quà)',
          description: [
            `✨ Đã mở: **${st.claimedSet.size}/25** ô · Mở khoá tối đa: **Ngày ${st.unlockedMaxDay}**`
              + (st.missingDays.length > 0 ? ` · Còn khuyết: **${st.missingDays.length}** ô` : ''),
            '`🎁` Đã nhận · `✨` Có thể mở / Điểm danh bù · `🔒` Chưa tới ngày',
            '',
            buildAdventGrid(st)
          ].join('\n'),
          footer: st.missingDays.length > 0
            ? 'Bấm nút Điểm Danh Bù bên dưới để nhận bù trọn vẹn từ 01/12 → hôm nay!'
            : 'Bạn đã điểm danh đầy đủ từ 01/12 đến hôm nay!'
        })],
        components: buildAdventComponents(st, uid)
      });
    }

    if (sub === 'challenge') {
      const ch = xmas.pickChallenge(gid, uid);
      if (!ch.ok) {
        return interaction.reply({ content: `⏳ Chờ **${ch.waitSec}s** nữa để nhận thử thách Giáng Sinh tiếp theo!`, flags: MessageFlags.Ephemeral });
      }
      const letters = ['A', 'B', 'C', 'D'];
      const embed = gzwEmbed(client, {
        color: 0x38bdf8,
        section: 'Winter Festival • Thử Thách Tư Duy & Đố Vui',
        title: '🧩 Thử Thách Giáng Sinh',
        description: [
          `**${ch.question}**`,
          '',
          ...ch.options.map((o, i) => `**${letters[i]}.** ${o.text}`),
          '',
          `🎁 Thưởng: **+${ch.candy} 🍬 Kẹo Gậy** & **+${ch.coins}** ${gzw.currency.emoji} · Thời gian: \`30s\``
        ].join('\n')
      });
      const makeRow = (disabled = false) => new ActionRowBuilder().addComponents(
        letters.map((L, i) =>
          new ButtonBuilder().setCustomId(`xmas_q_${i}`).setLabel(L).setStyle(ButtonStyle.Primary).setDisabled(disabled)
        )
      );
      await interaction.reply({ embeds: [embed], components: [makeRow(false)] });
      const msg = await interaction.fetchReply();
      const collector = msg.createMessageComponentCollector({
        componentType: ComponentType.Button,
        filter: (i) => i.user.id === uid,
        time: 30_000,
        max: 1
      });
      collector.on('collect', async (btn) => {
        const idx = Number(btn.customId.split('_')[2]);
        if (idx === ch.correctIndex) {
          xmas.rewardChallengeWin(gid, uid, ch.candy, ch.coins);
          return btn.update({
            embeds: [gzwEmbed(client, {
              color: 0x22c55e,
              section: 'Winter Festival • Chính Xác!',
              title: '🎉 Giải Mã Thành Công!',
              description: `${ch.question}\n\n✅ Đáp án đúng: **${letters[ch.correctIndex]}. ${ch.options[ch.correctIndex].text}**\n🎁 Nhận **+${ch.candy} 🍬 Kẹo Gậy** & **+${ch.coins}** ${gzw.currency.emoji}!`
            })],
            components: [makeRow(true)]
          });
        }
        return btn.update({
          embeds: [gzwEmbed(client, {
            color: 0xef4444,
            section: 'Winter Festival • Chưa Chính Xác',
            title: '❄️ Trượt Mất Rồi!',
            description: `${ch.question}\n\n❌ Đáp án đúng là: **${letters[ch.correctIndex]}. ${ch.options[ch.correctIndex].text}**`
          })],
          components: [makeRow(true)]
        });
      });
      collector.on('end', (c) => {
        if (c.size === 0) interaction.editReply({ components: [makeRow(true)] }).catch(() => {});
      });
      return;
    }

    if (sub === 'tree') {
      await interaction.deferReply();
      return interaction.editReply(buildTreePayload(client, interaction.guild));
    }

    if (sub === 'snowball') {
      const target = interaction.options.getUser('muc-tieu', true);
      if (target.bot) return interaction.reply({ content: '⛄ Không thể ném tuyết vào người máy được đâu!', flags: MessageFlags.Ephemeral });
      const res = xmas.throwSnowball(gid, uid, target.id);
      if (!res.ok) {
        const msg = res.error === 'SELF' ? '❄️ Tự ném tuyết vào mặt mình lạnh lắm!' : `⏳ Đang vo cầu tuyết mới, chờ **${res.waitSec}s** nữa nhé!`;
        return interaction.reply({ content: msg, flags: MessageFlags.Ephemeral });
      }
      return interaction.reply({
        content: `<@${target.id}>`,
        embeds: [gzwEmbed(client, {
          color: res.hit ? 0x38bdf8 : 0xf59e0b,
          section: 'GZW Winter Arena • Đại Chiến Ném Tuyết',
          title: res.hit ? '❄️ BỘP! Trúng Phóc Giữa Trán!' : '💨 VỤT! Né Đòn Thần Sầu!',
          description: res.hit
            ? `🎯 <@${uid}> ném một quả cầu tuyết siêu to trúng ngay <@${target.id}>! Nhận **+${res.candyReward} 🍬 Kẹo Gậy**!`
            : `🤸 <@${target.id}> lộn nhào né đẹp cú ném của <@${uid}>! (<@${uid}> +${res.candyReward}🍬, <@${target.id}> +4🍬 thưởng phản xạ!)`
        })],
        allowedMentions: { users: [target.id] }
      });
    }

    if (sub === 'gift') {
      const toUser = interaction.options.getUser('nguoi-nhan', true);
      const wish = interaction.options.getString('loi-chuc', true).trim();
      const candy = interaction.options.getInteger('keo-gay') ?? 10;
      const anon = interaction.options.getBoolean('an-danh') ?? false;
      if (toUser.bot) return interaction.reply({ content: '❌ Không thể gửi thiệp cho bot.', flags: MessageFlags.Ephemeral });

      const res = xmas.sendHolidayGift(gid, uid, toUser.id, candy);
      if (!res.ok) {
        const msg = res.error === 'SELF'
          ? '❌ Hãy gửi thiệp cho một người bạn khác nhé!'
          : `❌ Bạn chỉ có \`${res.current}\` 🍬 Kẹo Gậy (cần \`${res.need}\`).`;
        return interaction.reply({ content: msg, flags: MessageFlags.Ephemeral });
      }

      const senderLabel = anon ? '🎅 Ông Già Noel Bí Mật' : interaction.user.username;
      const png = xmas.renderGreetingCardPng({
        fromName: senderLabel,
        toName: toUser.username,
        message: wish,
        candyGift: candy
      });
      const files = png ? [new AttachmentBuilder(png, { name: 'gzw-xmas-card.png' })] : [];
      const embed = gzwEmbed(client, {
        color: 0xdc2626,
        section: 'GZW Winter Post • Thiệp Giáng Sinh',
        title: `💌 Thiệp Giáng Sinh Gửi Tới ${toUser.username}`,
        description: `> *“${wish}”*\n\n🎁 **Quà đính kèm:** +**${candy} 🍬 Kẹo Gậy**\n✍️ **Người gửi:** ${anon ? '*🎅 Ông Già Noel Bí Mật*' : `<@${uid}>`}`
      });
      if (png) embed.setImage('attachment://gzw-xmas-card.png');

      if (anon) {
        await interaction.channel.send({
          content: `🎄 <@${toUser.id}> vừa nhận được một tấm thiệp Giáng Sinh bí mật!`,
          embeds: [embed],
          files,
          allowedMentions: { users: [toUser.id] }
        });
        return interaction.reply({ content: '🎅 Đã gửi thiệp ẩn danh thành công!', flags: MessageFlags.Ephemeral });
      }
      return interaction.reply({
        content: `🎄 <@${toUser.id}>`,
        embeds: [embed],
        files,
        allowedMentions: { users: [toUser.id] }
      });
    }

    if (sub === 'secret-santa') {
      const doDraw = interaction.options.getBoolean('boc-tham') ?? false;
      if (doDraw) {
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
          return interaction.reply({ content: '❌ Chỉ Quản trị viên mới được bấm bốc thăm ghép cặp Secret Santa.', flags: MessageFlags.Ephemeral });
        }
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const drawn = xmas.drawSecretSantaPairs(gid);
        if (!drawn.ok) {
          return interaction.editReply(`⚠️ Cần ít nhất **2 người** đăng ký Secret Santa (hiện mới có \`${drawn.count}\` người).`);
        }
        let dmSent = 0;
        for (const p of drawn.pairs) {
          const u = await client.users.fetch(p.giverId).catch(() => null);
          if (u) {
            const ok = await u.send({
              embeds: [gzwEmbed(client, {
                color: 0xdc2626,
                section: `${interaction.guild.name} • Secret Santa ${drawn.year}`,
                title: '🎅 Nhiệm Vụ Ông Già Noel Bí Mật Của Bạn!',
                description: [
                  `Người nhận quà bí mật của bạn mùa Giáng Sinh này là: <@${p.receiverId}>!`,
                  p.receiverWish ? `📝 **Điều ước của họ:** *“${p.receiverWish}”*` : '📝 **Điều ước:** *(Không ghi chú — hãy tạo bất ngờ cho họ nhé!)*',
                  '',
                  '💡 Dùng lệnh `/christmas gift an-danh:True` trong server để gửi thiệp & quà bí mật cho họ nhé!'
                ].join('\n')
              })]
            }).then(() => true).catch(() => false);
            if (ok) dmSent += 1;
          }
        }
        await interaction.channel.send({
          embeds: [gzwEmbed(client, {
            color: 0x22c55e,
            section: 'GZW Secret Santa • Đã Ghép Cặp!',
            title: `🎅 Vòng Quay Secret Santa (${drawn.pairs.length} thành viên)`,
            description: '✨ Ông Già Noel GZW đã gửi mật thư ghép cặp vào **DM** của từng người tham gia! Hãy kiểm tra tin nhắn riêng nhé!'
          })]
        }).catch(() => {});
        return interaction.editReply(`✅ Đã ghép cặp cho **${drawn.pairs.length}** thành viên (gửi DM thành công: **${dmSent}/${drawn.pairs.length}**).`);
      }

      const wish = interaction.options.getString('dieu-uoc') || '';
      const res = xmas.joinSecretSanta(gid, uid, wish);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: 0xdc2626,
          section: `GZW Secret Santa ${res.year}`,
          title: '🎅 Đã Đăng Ký Secret Santa!',
          description: [
            `✅ <@${uid}> đã ghi tên vào danh sách trao quà bí mật của server!`,
            wish ? `📝 **Điều ước đã lưu:** *“${wish}”*` : '',
            `👥 **Tổng số người đã đăng ký:** \`${res.count}\` thành viên`
          ].filter(Boolean).join('\n')
        })]
      });
    }

    if (sub === 'gacha') {
      const res = xmas.openStocking(gid, uid);
      if (!res.ok) {
        return interaction.reply({
          content: `❌ Cần **${res.need} 🍬 Kẹo Gậy** để mở Tất Quà (bạn hiện có \`${res.current}\` 🍬). Hãy mở \`/christmas advent\` hoặc giải \`/christmas challenge\`!`,
          flags: MessageFlags.Ephemeral
        });
      }
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`xmas:gacha:${uid}`).setLabel(`Mở thêm Tất Quà (${xmas.STOCKING_COST}🍬)`).setEmoji('🧦').setStyle(ButtonStyle.Danger)
      );
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: res.item.rarity === 'Mythic' || res.item.rarity === 'Legendary' ? 0xfacc15 : 0xec4899,
          section: 'GZW Stocking Gacha • Tất Quà Lò Sưởi',
          title: `🧦 Mở Ra: ${res.item.emoji} ${res.item.name}!`,
          description: [
            `✨ **Độ hiếm:** \`${res.item.rarity}\` · Đã sưu tầm: \`x${res.countOwned}\``,
            `🪙 **Thưởng kèm:** +**${res.item.coins.toLocaleString('vi-VN')}** ${gzw.currency.emoji}`,
            `🍬 **Kẹo Gậy còn lại:** \`${res.remainingCandy}\``
          ].join('\n')
        })],
        components: [row]
      });
    }

    if (sub === 'profile') {
      const target = interaction.options.getUser('user') || interaction.user;
      const prof = xmas.ensureProfile(gid, target.id);
      const st = xmas.getAdventState(gid, target.id);
      const col = JSON.parse(prof.collectionJson || '{}');
      const colLines = xmas.STOCKING_POOL
        .filter((i) => col[i.id])
        .map((i) => `${i.emoji} **${i.name}** (\`${i.rarity}\`) ×${col[i.id]}`);

      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: 0xdc2626,
          section: 'GZW Winter Festival • Hồ Sơ Giáng Sinh',
          title: `🎅 Hồ Sơ Noel — ${target.username}`,
          thumbnail: target.displayAvatarURL({ size: 256 }),
          fields: [
            { name: '🍬 Kẹo Gậy', value: `**${prof.candyCanes}**`, inline: true },
            { name: '🗓️ Lịch Mùa Vọng', value: `**${st.claimedSet.size}/25** ô`, inline: true },
            { name: '🎄 Trang trí cây', value: `**${prof.ornamentsContributed}** món`, inline: true },
            { name: '❄️ Ném tuyết trúng', value: `**${prof.snowballHits}** lần (né ${prof.snowballDodges})`, inline: true },
            { name: '🧩 Giải đố Noel', value: `**${prof.challengesSolved}** câu`, inline: true },
            { name: '💌 Thiệp đã gửi', value: `**${prof.giftsSent}** tấm`, inline: true },
            {
              name: '🧦 Bộ sưu tập Tất Quà',
              value: colLines.length ? colLines.join('\n') : '*Chưa mở Tất Quà nào (`/christmas gacha`)*',
              inline: false
            }
          ]
        })]
      });
    }

    if (sub === 'leaderboard') {
      const rows = xmas.getChristmasLeaderboard(gid, 10);
      const medals = ['🥇', '🥈', '🥉'];
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: 0xfacc15,
          section: `${interaction.guild.name} • Bảng Vàng Giáng Sinh`,
          title: '🏆 Top Tinh Thần Giáng Sinh GZW',
          description: rows.length
            ? rows.map((r, i) => `${medals[i] || `**#${i + 1}**`} <@${r.userId}> — **${r.spiritScore} PTS** (🎄 ${r.ornamentsContributed} · ❄️ ${r.snowballHits} · 🧩 ${r.challengesSolved} · 🍬 ${r.candyCanes})`).join('\n')
            : '*Chưa có dữ liệu sự kiện Giáng Sinh.*'
        })],
        allowedMentions: { parse: [] }
      });
    }

    if (sub === 'boss') {
      return interaction.reply(buildBossPayload(client, interaction.guild));
    }

    if (sub === 'naughty-nice') {
      const target = interaction.options.getUser('user') || interaction.user;
      const res = xmas.evaluateNaughtyNice(gid, target.id);
      const filled = Math.round(res.niceScore / 10);
      const meter = `${res.isNice ? '🟩'.repeat(filled) : '🟥'.repeat(filled)}${'⬛'.repeat(10 - filled)}`;
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: res.isNice ? 0x22c55e : 0xdc2626,
          section: 'Sổ Ngoan / Hư Của Ông Già Noel',
          title: res.isNice ? `😇 ${target.username} — DANH SÁCH NGOAN!` : `😈 ${target.username} — DANH SÁCH HƯ!`,
          thumbnail: target.displayAvatarURL({ size: 256 }),
          description: [
            `**Chỉ số Ngoan:** ${meter} **${res.niceScore}/100**`,
            '',
            `> 🎅 *${res.verdict}*`
          ].join('\n'),
          fields: [
            { name: '🎄 Trang trí cây', value: `\`${res.prof.ornamentsContributed}\``, inline: true },
            { name: '💌 Thiệp đã gửi', value: `\`${res.prof.giftsSent}\``, inline: true },
            { name: '❄️ Ném tuyết', value: `\`${res.prof.snowballHits}\``, inline: true }
          ]
        })]
      });
    }

    if (sub === 'sleigh') {
      const pick = interaction.options.getString('tuan-loc', true);
      const bet = interaction.options.getInteger('cuoc-keo') || 0;
      const res = xmas.runSleighRace(gid, uid, pick, bet);
      if (!res.ok) return interaction.reply({ content: `❌ ${res.error}`, flags: MessageFlags.Ephemeral });

      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: res.won ? 0x22c55e : 0xef4444,
          section: 'GZW Winter Festival • Đua Xe Trượt Tuần Lộc',
          title: res.won ? `🏆 ${res.winner.name} Về Đích Số 1 — Bạn Đã Thắng!` : `🦌 ${res.winner.name} Đã Về Đích Trước!`,
          description: [
            res.tracks.join('\n'),
            '',
            res.won
              ? `🎉 Bạn chọn **${res.chosen.emoji} ${res.chosen.name}** và thắng **+${res.payout} 🍬 Kẹo Gậy**!`
              : `❄️ Bạn chọn **${res.chosen.emoji} ${res.chosen.name}**${res.stake > 0 ? ` (-${res.stake} 🍬)` : ''} — hẹn lượt sau phục thù nhé!`,
            `🍬 **Kẹo Gậy hiện có:** \`${res.remainingCandy}\``
          ].join('\n')
        })]
      });
    }

    if (sub === 'wishlist') {
      const wishText = interaction.options.getString('dieu-uoc', true);
      const res = xmas.createWish(gid, uid, wishText);
      if (!res.ok) return interaction.reply({ content: `❌ ${res.error}`, flags: MessageFlags.Ephemeral });
      return interaction.reply(buildWishPayload(client, interaction.guild, res.wish));
    }
  }
};
