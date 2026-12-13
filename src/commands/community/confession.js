'use strict';

const {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  PermissionFlagsBits,
  ChannelType,
  MessageFlags
} = require('discord.js');
const social = require('../../services/social');
const cPro = require('../../services/confessionPro');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

const TOPIC_CHOICES = Object.entries(social.CONFESSION_TOPICS).map(([value, meta]) => ({
  name: meta.name,
  value
}));

const TEXT_CHANNELS = [
  ChannelType.GuildText,
  ChannelType.GuildAnnouncement,
  ChannelType.PublicThread,
  ChannelType.PrivateThread
];

module.exports = {
  group: 'Cộng đồng',
  cooldown: 5,
  data: new SlashCommandBuilder()
    .setName('confession')
    .setDescription('Hệ thống Confession Pro GZW: gửi ẩn danh, duyệt bài, poll, DM ẩn danh, báo cáo & tuỳ chỉnh')
    .setDMPermission(false)
    .addSubcommand((sub) => sub
      .setName('setup')
      .setDescription('(Quản trị) Cấu hình kênh Confession, chế độ duyệt bài & tự đăng bảng')
      .addChannelOption((o) => o.setName('kenh').setDescription('Kênh đăng Confession (mặc định: kênh hiện tại)').addChannelTypes(...TEXT_CHANNELS))
      .addChannelOption((o) => o.setName('kenh-duyet').setDescription('Kênh Admin duyệt Confession trước khi đăng (tuỳ chọn)').addChannelTypes(...TEXT_CHANNELS))
      .addBooleanOption((o) => o.setName('che-do-duyet').setDescription('Bật chế độ Admin duyệt trước khi đăng? (mặc định: Tắt)'))
      .addBooleanOption((o) => o.setName('dang-panel').setDescription('Đăng luôn bảng Viết Confession vào kênh? (mặc định: Có)')))
    .addSubcommand((sub) => sub
      .setName('send')
      .setDescription('Gửi một confession tới kênh confession của server')
      .addStringOption((o) => o.setName('noi-dung').setDescription('Nội dung confession').setRequired(true).setMinLength(5).setMaxLength(1500))
      .addStringOption((o) => o.setName('chu-de').setDescription('Chủ đề confession').addChoices(...TOPIC_CHOICES))
      .addBooleanOption((o) => o.setName('an-danh').setDescription('Gửi ẩn danh hoàn toàn? (mặc định: Có)'))
      .addAttachmentOption((o) => o.setName('anh').setDescription('Đính kèm ảnh minh hoạ (tuỳ chọn)')))
    .addSubcommand((sub) => sub
      .setName('reply')
      .setDescription('Trả lời ẩn danh vào một bài confession theo mã số #')
      .addIntegerOption((o) => o.setName('ma-so').setDescription('Số thứ tự confession (vd: 5)').setRequired(true).setMinValue(1))
      .addStringOption((o) => o.setName('noi-dung').setDescription('Nội dung phản hồi ẩn danh').setRequired(true).setMinLength(2).setMaxLength(1500)))
    .addSubcommand((sub) => sub
      .setName('poll')
      .setDescription('Tạo một cuộc bình chọn (Poll) ẩn danh trên kênh Confession')
      .addStringOption((o) => o.setName('cau-hoi').setDescription('Câu hỏi bình chọn').setRequired(true).setMaxLength(200))
      .addStringOption((o) => o.setName('lua-chon-1').setDescription('Lựa chọn 1').setRequired(true).setMaxLength(80))
      .addStringOption((o) => o.setName('lua-chon-2').setDescription('Lựa chọn 2').setRequired(true).setMaxLength(80))
      .addStringOption((o) => o.setName('lua-chon-3').setDescription('Lựa chọn 3 (tuỳ chọn)').setMaxLength(80))
      .addStringOption((o) => o.setName('lua-chon-4').setDescription('Lựa chọn 4 (tuỳ chọn)').setMaxLength(80)))
    .addSubcommand((sub) => sub
      .setName('anonymous-dm')
      .setDescription('Gửi tin nhắn DM ẩn danh lịch sự tới một thành viên trong server')
      .addUserOption((o) => o.setName('nguoi-nhan').setDescription('Thành viên nhận tin nhắn ẩn danh').setRequired(true))
      .addStringOption((o) => o.setName('noi-dung').setDescription('Nội dung tin nhắn ẩn danh').setRequired(true).setMinLength(3).setMaxLength(800)))
    .addSubcommand((sub) => sub
      .setName('report')
      .setDescription('Báo cáo một bài Confession vi phạm cho Quản trị viên')
      .addIntegerOption((o) => o.setName('ma-so').setDescription('Số thứ tự Confession cần báo cáo').setRequired(true).setMinValue(1))
      .addStringOption((o) => o.setName('ly-do').setDescription('Lý do báo cáo').setRequired(true).setMaxLength(300)))
    .addSubcommand((sub) => sub
      .setName('history')
      .setDescription('Xem lịch sử các bài Confession đã đăng trong 30 ngày gần nhất'))
    .addSubcommand((sub) => sub
      .setName('remove-data')
      .setDescription('Xoá toàn bộ dữ liệu tương tác Confession đã lưu của bạn'))
    .addSubcommand((sub) => sub
      .setName('random')
      .setDescription('Đọc ngẫu nhiên một bài confession cũ trong server'))
    .addSubcommand((sub) => sub
      .setName('stats')
      .setDescription('Xem thống kê confession nổi bật của server'))
    .addSubcommand((sub) => sub
      .setName('panel')
      .setDescription('(Quản trị) Đăng bảng gửi confession nhanh & tự lưu kênh confession'))
    .addSubcommand((sub) => sub
      .setName('delete')
      .setDescription('(Quản trị) Xoá một bài Confession theo mã số #')
      .addIntegerOption((o) => o.setName('ma-so').setDescription('Số thứ tự Confession cần xoá').setRequired(true).setMinValue(1)))
    .addSubcommand((sub) => sub
      .setName('ban')
      .setDescription('(Quản trị) Cấm một thành viên gửi Confession hoặc xoá toàn bộ danh sách cấm')
      .addUserOption((o) => o.setName('user').setDescription('Thành viên cần cấm (bỏ trống nếu dùng xoa-danh-sach)'))
      .addStringOption((o) => o.setName('ly-do').setDescription('Lý do cấm').setMaxLength(200))
      .addBooleanOption((o) => o.setName('xoa-danh-sach').setDescription('Xoá sạch toàn bộ danh sách cấm Confession?')))
    .addSubcommand((sub) => sub
      .setName('unban')
      .setDescription('(Quản trị) Gỡ cấm gửi Confession cho một thành viên')
      .addUserOption((o) => o.setName('user').setDescription('Thành viên được gỡ cấm').setRequired(true)))
    .addSubcommand((sub) => sub
      .setName('config')
      .setDescription('(Quản trị) Tuỳ chỉnh tiêu đề MENU gửi, tiêu đề BÀI ĐĂNG (POST), màu Hex & kênh Log')
      .addStringOption((o) => o.setName('menu-title').setDescription('Tiêu đề bảng Menu gửi Confession').setMaxLength(120))
      .addStringOption((o) => o.setName('post-title').setDescription('Tiêu đề bài đăng (dùng {seq} cho số thứ tự, vd: Tâm Sự #{seq})').setMaxLength(120))
      .addStringOption((o) => o.setName('mau-hex').setDescription('Mã màu Hex tuỳ chỉnh (vd: #ec4899)').setMaxLength(7))
      .addChannelOption((o) => o.setName('kenh-log').setDescription('Kênh nhận báo cáo & nhật ký Confession').addChannelTypes(...TEXT_CHANNELS)))
    .addSubcommand((sub) => sub
      .setName('checklogs')
      .setDescription('Kiểm tra trạng thái nhật ký, chế độ duyệt và danh sách cấm Confession'))
    .addSubcommand((sub) => sub
      .setName('reset')
      .setDescription('(Quản trị) Khôi phục giao diện & cài đặt Confession về mặc định GZW')),

  async execute(interaction, client) {
    const sub = interaction.options.getSubcommand();
    const gid = interaction.guildId;
    const uid = interaction.user.id;
    const isAdmin = Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild));
    const replyPrivate = (payload) => interaction.reply(
      typeof payload === 'string'
        ? { content: payload, flags: MessageFlags.Ephemeral }
        : { ...payload, flags: MessageFlags.Ephemeral }
    );

    if (sub === 'setup') {
      if (!isAdmin) return replyPrivate('❌ Bạn cần quyền **Quản lý máy chủ** để cấu hình Confession.');
      const targetChannel = interaction.options.getChannel('kenh') || interaction.channel;
      const reviewChannel = interaction.options.getChannel('kenh-duyet');
      const approvalOpt = interaction.options.getBoolean('che-do-duyet');
      const postPanel = interaction.options.getBoolean('dang-panel') ?? true;

      const me = interaction.guild.members.me || await interaction.guild.members.fetchMe().catch(() => null);
      const hasPerm = (ch) => Boolean(
        me?.permissions?.has(PermissionFlagsBits.Administrator)
        || ch?.permissionsFor?.(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])
      );
      if (!hasPerm(targetChannel)) {
        return replyPrivate(`❌ Bot thiếu quyền **Xem kênh / Gửi tin nhắn / Nhúng liên kết** trong ${targetChannel}.`);
      }
      if (reviewChannel && !hasPerm(reviewChannel)) {
        return replyPrivate(`❌ Bot thiếu quyền **Xem kênh / Gửi tin nhắn / Nhúng liên kết** trong kênh duyệt ${reviewChannel}.`);
      }

      const patch = { confessionChannelId: targetChannel.id };
      if (reviewChannel) {
        patch.confessionReviewChannelId = reviewChannel.id;
        patch.confessionApproval = approvalOpt ?? true;
      } else if (approvalOpt !== null) {
        patch.confessionApproval = approvalOpt;
      }

      const saved = social.saveSocialSettings(gid, patch);
      let panelPosted = false;
      if (postPanel) {
        panelPosted = await targetChannel.send(social.buildConfessionPanelPayload(gid)).then(() => true).catch(() => false);
      }

      return replyPrivate([
        '✅ **Đã cấu hình Confession thành công!**',
        `• 🕊️ **Kênh đăng:** <#${saved.confessionChannelId}>`,
        `• 🛡️ **Chế độ duyệt:** ${saved.confessionApproval ? `🟢 Bật (${saved.confessionReviewChannelId ? `<#${saved.confessionReviewChannelId}>` : 'chưa chọn kênh duyệt'})` : '⚪ Tắt (đăng ngay)'}`,
        panelPosted ? `• 📌 Đã đăng bảng **Viết Confession ẩn danh** tại <#${targetChannel.id}>.` : null
      ].filter(Boolean).join('\n'));
    }

    if (sub === 'send') {
      const content = interaction.options.getString('noi-dung', true).trim();
      const topic = interaction.options.getString('chu-de') || 'general';
      const anonymous = interaction.options.getBoolean('an-danh') ?? true;
      const att = interaction.options.getAttachment('anh');
      const imageUrl = att?.contentType?.startsWith('image/') ? att.url : null;
      if (att && !imageUrl) return replyPrivate('❌ Tệp đính kèm phải là hình ảnh hợp lệ.');

      const res = await social.postConfession(interaction.guild, {
        content, topic, anonymous, authorUser: interaction.user, imageUrl
      });
      if (res.error === 'BANNED') return replyPrivate('🚫 Bạn đang bị hạn chế gửi Confession tại máy chủ này.');
      if (res.error === 'NO_CHANNEL') return replyPrivate('❌ Chưa cấu hình kênh confession. Quản trị viên hãy chạy `/confession setup`.');
      if (res.pending) {
        return replyPrivate(`⏳ **Confession #${res.confession.seq}** đã được gửi vào hàng chờ duyệt của Admin!`);
      }
      return replyPrivate(`✅ Đã đăng **Confession #${res.confession.seq}** tại ${res.channel}!`);
    }

    if (sub === 'reply') {
      if (cPro.isBanned(gid, uid)) return replyPrivate('🚫 Bạn đang bị hạn chế tương tác Confession tại máy chủ này.');
      const seq = interaction.options.getInteger('ma-so', true);
      const content = interaction.options.getString('noi-dung', true).trim();
      const res = await social.postConfessionReply(interaction.guild, seq, content, { bySeq: true });
      if (res.error === 'NOT_FOUND') return replyPrivate(`❌ Không tìm thấy Confession **#${seq}**.`);
      if (res.error === 'MESSAGE_MISSING') return replyPrivate(`❌ Tin nhắn gốc của Confession **#${seq}** đã bị xoá.`);
      return replyPrivate(`✅ Đã gửi phản hồi ẩn danh vào **Confession #${seq}**!`);
    }

    if (sub === 'poll') {
      if (cPro.isBanned(gid, uid)) return replyPrivate('🚫 Bạn đang bị hạn chế gửi Confession tại máy chủ này.');
      const ch = await social.resolveConfessionChannel(interaction.guild);
      if (!ch) return replyPrivate('❌ Chưa cấu hình kênh Confession (`/confession setup`).');
      const q = interaction.options.getString('cau-hoi', true).trim();
      const opts = [
        interaction.options.getString('lua-chon-1', true).trim(),
        interaction.options.getString('lua-chon-2', true).trim(),
        interaction.options.getString('lua-chon-3')?.trim(),
        interaction.options.getString('lua-chon-4')?.trim()
      ].filter(Boolean);
      const votes = opts.map(() => new Set());
      const nums = ['1️⃣', '2️⃣', '3️⃣', '4️⃣'];

      const renderPoll = (closed = false) => {
        const total = votes.reduce((s, set) => s + set.size, 0);
        const lines = opts.map((text, idx) => {
          const count = votes[idx].size;
          const pct = total ? Math.round((count / total) * 100) : 0;
          const bars = '🟪'.repeat(Math.round(pct / 10)) + '⬛'.repeat(10 - Math.round(pct / 10));
          return `${nums[idx]} **${text}** — \`${count}\` phiếu (${pct}%)\n${bars}`;
        });
        const embed = gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: 'GZW Confession • Bình Chọn Ẩn Danh',
          title: `📊 ${q}`,
          description: lines.join('\n\n'),
          footer: `Tổng: ${total} phiếu • Ẩn danh hoàn toàn`
        });
        const row = new ActionRowBuilder().addComponents(
          opts.map((_, idx) =>
            new ButtonBuilder()
              .setCustomId(`cfpoll_${idx}`)
              .setLabel(`Chọn ${idx + 1}`)
              .setEmoji(nums[idx])
              .setStyle(ButtonStyle.Secondary)
              .setDisabled(closed)
          )
        );
        return { embeds: [embed], components: [row] };
      };

      const msg = await ch.send(renderPoll(false));
      const collector = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 24 * 3_600_000 });
      collector.on('collect', async (btn) => {
        const pick = Number(btn.customId.split('_')[1]);
        for (const set of votes) set.delete(btn.user.id);
        votes[pick]?.add(btn.user.id);
        await btn.update(renderPoll(false)).catch(() => {});
      });
      collector.on('end', () => msg.edit(renderPoll(true)).catch(() => {}));
      return replyPrivate(`✅ Đã đăng Poll ẩn danh tại ${ch}!`);
    }

    if (sub === 'anonymous-dm') {
      if (cPro.isBanned(gid, uid)) return replyPrivate('🚫 Bạn đang bị hạn chế dùng tính năng ẩn danh tại máy chủ này.');
      const target = interaction.options.getUser('nguoi-nhan', true);
      const text = interaction.options.getString('noi-dung', true).trim();
      if (target.bot || target.id === uid) return replyPrivate('❌ Người nhận không hợp lệ.');

      const dmId = cPro.recordAnonDm(gid, uid, target.id, text);
      const sent = await target.send({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: `${interaction.guild.name} • Tin Nhắn Ẩn Danh`,
          title: `💌 Bạn nhận được một lời nhắn ẩn danh (#${dmId})`,
          description: `> ${text}\n\n-# Gửi từ một thành viên tại **${interaction.guild.name}**`
        })]
      }).then(() => true).catch(() => false);

      if (!sent) return replyPrivate('❌ Không gửi được DM (người nhận đã tắt tin nhắn riêng từ server).');
      return replyPrivate(`✅ Đã gửi lời nhắn ẩn danh tới **${target.username}**!`);
    }

    if (sub === 'report') {
      const seq = interaction.options.getInteger('ma-so', true);
      const reason = interaction.options.getString('ly-do', true).trim();
      const res = cPro.createReport(gid, seq, uid, reason);
      if (!res.ok) return replyPrivate(`❌ Không tìm thấy Confession **#${seq}**.`);

      const cfg = cPro.getCustomConfig(gid);
      const logChId = cfg.confessionLogChannelId || cfg.confessionReviewChannelId;
      if (logChId) {
        const logCh = interaction.guild.channels.cache.get(logChId) || await interaction.guild.channels.fetch(logChId).catch(() => null);
        if (logCh?.isTextBased()) {
          await logCh.send({
            embeds: [gzwEmbed(client, {
              color: GZW_COLORS.danger,
              section: 'GZW Confession • Báo Cáo Vi Phạm',
              title: `🚨 Báo cáo Confession #${seq}`,
              description: `• **Người báo cáo:** <@${uid}>\n• **Lý do:** ${reason}\n• **Nội dung bài:**\n> ${res.confession.content.slice(0, 500)}`
            })],
            allowedMentions: { parse: [] }
          }).catch(() => {});
        }
      }
      return replyPrivate(`✅ Đã gửi báo cáo Confession **#${seq}** tới Quản trị viên.`);
    }

    if (sub === 'history') {
      const rows = cPro.getRecentHistory(gid, 30, 15);
      return replyPrivate({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.info,
          section: `${interaction.guild.name} • Lịch Sử 30 Ngày`,
          title: `📜 Confession Gần Nhất (${rows.length})`,
          description: rows.length
            ? rows.map((r) => `**#${r.seq}** (<t:${Math.floor(r.createdAt / 1000)}:R>) — ❤️ ${r.likesCount} · 💬 ${r.repliesCount}\n> ${r.content.slice(0, 90)}${r.content.length > 90 ? '…' : ''}`).join('\n')
            : '*Chưa có bài Confession nào trong 30 ngày qua.*'
        })]
      });
    }

    if (sub === 'remove-data') {
      const res = cPro.removeUserStoredData(gid, uid);
      return replyPrivate(`🗑️ Đã xoá dữ liệu tương tác của bạn: \`${res.likes}\` lượt thả tim, \`${res.dms}\` bản ghi DM ẩn danh, \`${res.reports}\` báo cáo.`);
    }

    if (sub === 'delete') {
      if (!isAdmin) return replyPrivate('❌ Cần quyền **Quản lý máy chủ** để xoá Confession.');
      const seq = interaction.options.getInteger('ma-so', true);
      const res = await cPro.deleteConfessionBySeq(interaction.guild, seq);
      if (!res.ok) return replyPrivate(`❌ Không tìm thấy Confession **#${seq}**.`);
      return replyPrivate(`🗑️ Đã xoá **Confession #${seq}** khỏi kênh và cơ sở dữ liệu.`);
    }

    if (sub === 'ban') {
      if (!isAdmin) return replyPrivate('❌ Cần quyền **Quản lý máy chủ**.');
      const clearAll = interaction.options.getBoolean('xoa-danh-sach') ?? false;
      if (clearAll) {
        const n = cPro.clearBans(gid);
        return replyPrivate(`✅ Đã xoá sạch danh sách cấm Confession (\`${n}\` thành viên).`);
      }
      const target = interaction.options.getUser('user');
      if (!target) return replyPrivate('⚠️ Vui lòng chọn `user` cần cấm hoặc bật `xoa-danh-sach: True`.');
      const reason = interaction.options.getString('ly-do') || 'Vi phạm quy định Confession';
      cPro.banUser(gid, target.id, uid, reason);
      return replyPrivate(`🚫 Đã cấm <@${target.id}> gửi Confession. Lý do: *${reason}*`);
    }

    if (sub === 'unban') {
      if (!isAdmin) return replyPrivate('❌ Cần quyền **Quản lý máy chủ**.');
      const target = interaction.options.getUser('user', true);
      const ok = cPro.unbanUser(gid, target.id);
      return replyPrivate(ok ? `✅ Đã gỡ cấm Confession cho <@${target.id}>.` : 'ℹ️ Thành viên này không nằm trong danh sách cấm.');
    }

    if (sub === 'config') {
      if (!isAdmin) return replyPrivate('❌ Cần quyền **Quản lý máy chủ**.');
      const menuTitle = interaction.options.getString('menu-title');
      const postTitle = interaction.options.getString('post-title');
      const colorHex = interaction.options.getString('mau-hex');
      const logCh = interaction.options.getChannel('kenh-log');
      const saved = cPro.saveCustomConfig(gid, {
        menuTitle: menuTitle ?? undefined,
        postTitle: postTitle ?? undefined,
        colorHex: colorHex ?? undefined,
        logChannelId: logCh ? logCh.id : undefined
      });
      return replyPrivate([
        '✅ **Đã cập nhật giao diện & cấu hình Confession!**',
        `• **Tiêu đề Menu:** ${saved.confessionMenuTitle || '*Mặc định*'}`,
        `• **Tiêu đề Bài đăng:** ${saved.confessionPostTitle || '*Mặc định*'}`,
        `• **Màu Hex:** \`${saved.confessionColor || '#8b5cf6'}\``,
        `• **Kênh Log/Report:** ${saved.confessionLogChannelId ? `<#${saved.confessionLogChannelId}>` : '*Chưa đặt*'}`
      ].join('\n'));
    }

    if (sub === 'checklogs') {
      const cfg = cPro.getCustomConfig(gid);
      const bans = cPro.listBans(gid);
      return replyPrivate({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.info,
          section: 'GZW Confession • Trạng Thái Cấu Hình',
          title: '🛡️ Kiểm Tra Nhật Ký & Cài Đặt Confession',
          description: [
            `• **Kênh đăng:** ${cfg.confessionChannelId ? `<#${cfg.confessionChannelId}>` : '*Chưa đặt*'}`,
            `• **Chế độ duyệt bài:** ${cfg.confessionApproval ? `🟢 Bật (${cfg.confessionReviewChannelId ? `<#${cfg.confessionReviewChannelId}>` : 'chưa đặt'})` : '⚪ Tắt'}`,
            `• **Kênh Log/Báo cáo:** ${cfg.confessionLogChannelId ? `<#${cfg.confessionLogChannelId}>` : '*Chưa đặt*'}`,
            `• **Đang bị cấm gửi:** \`${bans.length}\` thành viên`
          ].join('\n')
        })]
      });
    }

    if (sub === 'reset') {
      if (!isAdmin) return replyPrivate('❌ Cần quyền **Quản lý máy chủ**.');
      cPro.resetConfessionConfig(gid);
      return replyPrivate('♻️ Đã khôi phục toàn bộ giao diện & chế độ duyệt Confession về mặc định chuẩn GZW!');
    }

    if (sub === 'random') {
      const row = social.getRandomConfession(gid);
      if (!row) return replyPrivate('📭 Server chưa có bài confession nào để đọc ngẫu nhiên.');
      const embed = social.buildConfessionEmbed(row);
      if (row.imageUrl) embed.setImage(row.imageUrl);
      const link = row.messageId ? `https://discord.com/channels/${gid}/${row.channelId}/${row.messageId}` : null;
      return interaction.reply({
        content: link ? `🎲 Confession ngẫu nhiên — [Đi tới bài gốc](${link})` : '🎲 Confession ngẫu nhiên:',
        embeds: [embed]
      });
    }

    if (sub === 'stats') {
      const st = social.getConfessionStats(gid);
      const topicLines = st.byTopic.length
        ? st.byTopic.map((t) => `${social.CONFESSION_TOPICS[t.topic]?.name || t.topic}: **${t.n}**`).join(' · ')
        : '_Chưa có bài viết_';
      const embed = new EmbedBuilder()
        .setColor(0x8b5cf6)
        .setTitle('🕊️ Thống kê Confession Server')
        .addFields(
          { name: '📝 Tổng số bài', value: `**${st.total}**`, inline: true },
          { name: '❤️ Tổng đồng cảm', value: `**${st.likes}**`, inline: true },
          { name: '💬 Tổng phản hồi', value: `**${st.replies}**`, inline: true },
          { name: '🏷️ Theo chủ đề', value: topicLines, inline: false }
        );
      if (st.top) {
        embed.addFields({
          name: `🔥 Nổi bật nhất: Confession #${st.top.seq} (${st.top.likesCount} ❤️ · ${st.top.repliesCount} 💬)`,
          value: `> ${st.top.content.slice(0, 200)}${st.top.content.length > 200 ? '…' : ''}`,
          inline: false
        });
      }
      return interaction.reply({ embeds: [embed] });
    }

    if (sub === 'panel') {
      if (!isAdmin) return replyPrivate('❌ Bạn cần quyền **Quản lý máy chủ** để đăng bảng confession.');
      const ch = await social.resolveConfessionChannel(interaction.guild);
      const target = ch || interaction.channel;
      if (!ch) social.saveSocialSettings(gid, { confessionChannelId: target.id });
      await target.send(social.buildConfessionPanelPayload(gid));
      return replyPrivate(`✅ Đã đăng bảng viết confession tại ${target}${!ch ? ' (và tự lưu làm kênh Confession mặc định)' : ''}.`);
    }
  }
};
