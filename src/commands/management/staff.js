const { SlashCommandBuilder, EmbedBuilder, ChannelType, MessageFlags } = require('discord.js');
const mgdb = require('../../database/management');
const { audit } = require('../../database/safety');
const perm = require('../../services/perm');
const mg = require('../../config/management');
const receptionist = require('../../services/receptionist');
const ticketPro = require('../../services/gzwTicketPro');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

const roleChoices = Object.keys(mg.staffRoles).map((n) => ({ name: n, value: n }));
const parseDue = (s) => {
  if (!s) return null;
  const m = /^(\d{1,3})([hd])$/i.exec(s.trim());
  return m ? Date.now() + Number(m[1]) * (m[2].toLowerCase() === 'h' ? 3600000 : 86400000) : undefined;
};

module.exports = {
  group: 'GZW Management',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('staff')
    .setDescription('Quản lý nhân sự: danh sách, phân vai, nhiệm vụ, thống kê')
    .setDMPermission(false)
    .addSubcommand((s) => s.setName('list').setDescription('Danh sách nhân sự theo vai trò'))
    .addSubcommand((s) => s.setName('assign').setDescription('(Admin) cấp/gỡ vai trò nhân sự')
      .addUserOption((o) => o.setName('user').setDescription('Thành viên').setRequired(true))
      .addStringOption((o) => o.setName('vai-tro').setDescription('Vai trò').setRequired(true).addChoices(...roleChoices))
      .addStringOption((o) => o.setName('hanh-dong').setDescription('Cấp hay gỡ').setRequired(true).addChoices({ name: 'Cấp', value: 'add' }, { name: 'Gỡ', value: 'remove' }))
      .addStringOption((o) => o.setName('ly-do').setDescription('Lý do (bắt buộc)').setRequired(true).setMaxLength(200)))
    .addSubcommand((s) => s.setName('task-add').setDescription('(Admin) giao nhiệm vụ cho nhân sự')
      .addUserOption((o) => o.setName('user').setDescription('Nhân sự').setRequired(true))
      .addStringOption((o) => o.setName('noi-dung').setDescription('Nhiệm vụ').setRequired(true).setMaxLength(200))
      .addStringOption((o) => o.setName('han').setDescription('Hạn, ví dụ 12h hoặc 3d (tuỳ chọn)').setMaxLength(6)))
    .addSubcommand((s) => s.setName('task-list').setDescription('Xem nhiệm vụ đang mở')
      .addUserOption((o) => o.setName('user').setDescription('Nhân sự (mặc định: bạn)')))
    .addSubcommand((s) => s.setName('task-done').setDescription('Đánh dấu hoàn thành nhiệm vụ')
      .addIntegerOption((o) => o.setName('id').setDescription('Số nhiệm vụ').setRequired(true).setMinValue(1)))
    .addSubcommand((s) => s.setName('stats').setDescription('Thống kê công việc 30 ngày')
      .addUserOption((o) => o.setName('user').setDescription('Nhân sự (mặc định: bạn)')))
    .addSubcommand((s) => s.setName('reports').setDescription('Hàng chờ báo cáo thành viên (nhân sự mod)'))
    .addSubcommandGroup((g) => g
      .setName('letan')
      .setDescription('Quản lý Ban Lễ Tân: bổ nhiệm, chào đón, thống kê hoạt động (chat/wlc) & đánh giá KPI')
      .addSubcommand((s) => s.setName('add').setDescription('(Admin) Thêm Lễ Tân mới, tự cấp role & gửi thiệp chào đón')
        .addUserOption((o) => o.setName('user').setDescription('Thành viên được bổ nhiệm làm Lễ Tân').setRequired(true))
        .addChannelOption((o) => o.setName('kenh-chao').setDescription('Kênh gửi thiệp chào đón (bỏ trống = kênh cấu hình hoặc kênh hiện tại)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
        .addStringOption((o) => o.setName('ghi-chu').setDescription('Ghi chú / lời nhắn chào đón (tuỳ chọn)').setMaxLength(200)))
      .addSubcommand((s) => s.setName('remove').setDescription('(Admin) Gỡ vai trò Lễ Tân khỏi thành viên')
        .addUserOption((o) => o.setName('user').setDescription('Lễ Tân cần gỡ').setRequired(true))
        .addStringOption((o) => o.setName('ly-do').setDescription('Lý do (tuỳ chọn)').setMaxLength(200)))
      .addSubcommand((s) => s.setName('list').setDescription('Xem danh sách toàn bộ Ban Lễ Tân hiện tại & trạng thái hoạt động hôm nay'))
      .addSubcommand((s) => s.setName('stats').setDescription('Xem thống kê công việc (chat, chào mem wlc, hỗ trợ) & điểm KPI của Lễ Tân')
        .addUserOption((o) => o.setName('user').setDescription('Lễ Tân cần xem (mặc định: bạn)'))
        .addIntegerOption((o) => o.setName('so-ngay').setDescription('Chu kỳ thống kê (mặc định: 7 ngày)').addChoices(
          { name: '📅 Hôm nay (1 ngày)', value: 1 },
          { name: '🗓️ Tuần này (7 ngày)', value: 7 },
          { name: '📆 Tháng này (30 ngày)', value: 30 }
        )))
      .addSubcommand((s) => s.setName('evaluate').setDescription('Bảng đánh giá & xếp loại công việc KPI (S/A/B/C/D) toàn đội ngũ Lễ Tân')
        .addIntegerOption((o) => o.setName('so-ngay').setDescription('Chu kỳ đánh giá (mặc định: 7 ngày)').addChoices(
          { name: '📅 Hôm nay (1 ngày)', value: 1 },
          { name: '🗓️ Tuần này (7 ngày)', value: 7 },
          { name: '📆 Tháng này (30 ngày)', value: 30 }
        )))
      .addSubcommand((s) => s.setName('config').setDescription('(Admin) Cấu hình kênh chào đón Lễ Tân & chỉ tiêu KPI mỗi ngày')
        .addChannelOption((o) => o.setName('kenh-chao').setDescription('Kênh mặc định gửi thiệp chào đón Lễ Tân mới').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
        .addRoleOption((o) => o.setName('role').setDescription('Role Lễ Tân (mặc định: 1539505224304037999)'))
        .addIntegerOption((o) => o.setName('kpi-chat').setDescription('Chỉ tiêu số tin nhắn/ngày (mặc định: 15)').setMinValue(1).setMaxValue(300))
        .addIntegerOption((o) => o.setName('kpi-wlc').setDescription('Chỉ tiêu số lượt chào mem mới/ngày (mặc định: 3)').setMinValue(1).setMaxValue(100)))
      .addSubcommand((s) => s.setName('tasks').setDescription('(Riêng tư) Xem tất cả task chung dành cho toàn bộ Ban Lễ Tân'))
      .addSubcommand((s) => s.setName('progress').setDescription('(Riêng tư) Check tiến độ hoàn thành task của từng Lễ Tân')
        .addUserOption((o) => o.setName('user').setDescription('Chọn 1 Lễ Tân để xem chi tiết từng task (bỏ trống = xem tất cả)')))
      .addSubcommand((s) => s.setName('task-add').setDescription('(Admin) Thêm task mới áp dụng chung cho tất cả Lễ Tân')
        .addStringOption((o) => o.setName('ten-task').setDescription('Nội dung nhiệm vụ Lễ Tân').setRequired(true).setMaxLength(140))
        .addStringOption((o) => o.setName('loai').setDescription('Cách đo tiến độ (mặc định: Thủ công)').addChoices(
          { name: '💬 Tự động theo số tin Chat', value: 'chat' },
          { name: '👋 Tự động theo lượt Chào mem (wlc)', value: 'wlc' },
          { name: '🤝 Tự động theo lượt Reply hỗ trợ', value: 'reply' },
          { name: '📌 Thủ công (tự đánh dấu hoàn thành)', value: 'manual' }
        ))
        .addIntegerOption((o) => o.setName('muc-tieu').setDescription('Số lượng mục tiêu (vd: 20 tin chat / 5 lượt wlc)').setMinValue(1).setMaxValue(5000))
        .addStringOption((o) => o.setName('chu-ky').setDescription('Chu kỳ làm mới task (mặc định: Hằng ngày)').addChoices(
          { name: '📅 Hằng ngày', value: 'day' },
          { name: '🗓️ Hằng tuần', value: 'week' },
          { name: '📆 Hằng tháng', value: 'month' },
          { name: '🎯 Một lần', value: 'once' }
        )))
      .addSubcommand((s) => s.setName('task-remove').setDescription('(Admin) Xoá một task chung của Ban Lễ Tân')
        .addIntegerOption((o) => o.setName('id').setDescription('ID của task cần xoá (xem bằng /staff letan tasks)').setRequired(true).setMinValue(1)))
      .addSubcommand((s) => s.setName('task-done').setDescription('(Riêng tư) Đánh dấu hoàn thành một task Lễ Tân')
        .addIntegerOption((o) => o.setName('id').setDescription('ID của task cần đánh dấu xong').setRequired(true).setMinValue(1))
        .addUserOption((o) => o.setName('user').setDescription('(Admin) Đánh dấu hoàn thành cho Lễ Tân cụ thể'))))
    .addSubcommandGroup((g) => g
      .setName('ticket')
      .setDescription('🎫 Bộ công cụ Tickets Pro: add/remove, rename, transfer, notes, on-call, tags, KB, stats')
      .addSubcommand((s) => s.setName('add').setDescription('Thêm một thành viên vào kênh Ticket hiện tại')
        .addUserOption((o) => o.setName('user').setDescription('Thành viên cần thêm').setRequired(true)))
      .addSubcommand((s) => s.setName('remove').setDescription('Gỡ một thành viên khỏi kênh Ticket hiện tại')
        .addUserOption((o) => o.setName('user').setDescription('Thành viên cần gỡ').setRequired(true)))
      .addSubcommand((s) => s.setName('rename').setDescription('Đổi tên kênh Ticket hiện tại')
        .addStringOption((o) => o.setName('ten').setDescription('Tên mới cho kênh ticket').setRequired(true).setMaxLength(80)))
      .addSubcommand((s) => s.setName('closerequest').setDescription('Gửi nút yêu cầu người mở Ticket xác nhận đóng Ticket')
        .addStringOption((o) => o.setName('ly-do').setDescription('Lý do đề nghị đóng').setMaxLength(200)))
      .addSubcommand((s) => s.setName('close').setDescription('Đóng kênh Ticket hiện tại ngay & xuất Transcript')
        .addStringOption((o) => o.setName('ly-do').setDescription('Lý do đóng ticket').setMaxLength(200)))
      .addSubcommand((s) => s.setName('reopen').setDescription('Mở lại kênh Ticket đã đóng gần đây'))
      .addSubcommand((s) => s.setName('transfer').setDescription('Chuyển giao quyền phụ trách Ticket sang Staff khác')
        .addUserOption((o) => o.setName('staff').setDescription('Nhân sự nhận Ticket').setRequired(true)))
      .addSubcommand((s) => s.setName('notes').setDescription('Tạo luồng (Private Thread) thảo luận nội bộ giữa Staff trong Ticket'))
      .addSubcommand((s) => s.setName('on-call').setDescription('Bật/Tắt trạng thái Trực Chiến (tự được thêm & ping ở mọi Ticket mới)'))
      .addSubcommand((s) => s.setName('blacklist').setDescription('(Admin) Chặn hoặc gỡ chặn một thành viên mở Ticket')
        .addUserOption((o) => o.setName('user').setDescription('Thành viên').setRequired(true))
        .addStringOption((o) => o.setName('ly-do').setDescription('Lý do chặn').setMaxLength(200)))
      .addSubcommand((s) => s.setName('switchpanel').setDescription('Chuyển Ticket hiện tại sang danh mục / folder khác')
        .addStringOption((o) => o.setName('loai').setDescription('Loại Ticket đích').setRequired(true).addChoices(
          { name: '💬 Hỗ Trợ Chung', value: 'support' },
          { name: '🤝 Đăng Ký Partner', value: 'partner' },
          { name: '🛒 Mua Hàng / Store', value: 'buy' }
        )))
      .addSubcommand((s) => s.setName('jumptotop').setDescription('Tạo nút nhảy ngay lên tin nhắn đầu tiên của Ticket'))
      .addSubcommand((s) => s.setName('autoclose').setDescription('Cấu hình tự động đóng Ticket ít hoạt động hoặc loại trừ Ticket hiện tại')
        .addStringOption((o) => o.setName('che-do').setDescription('Thao tác').setRequired(true).addChoices(
          { name: '⚙️ Cấu hình số giờ tự đóng (0 = tắt)', value: 'configure' },
          { name: '🛡️ Bật/Tắt ngoại lệ tự đóng cho Ticket này', value: 'exclude' }
        ))
        .addIntegerOption((o) => o.setName('so-gio').setDescription('Số giờ không hoạt động (0–168)').setMinValue(0).setMaxValue(168)))
      .addSubcommand((s) => s.setName('tag').setDescription('Gửi nhanh một mẫu câu trả lời (Ticket Tag) vào kênh hiện tại')
        .addStringOption((o) => o.setName('ten').setDescription('Tên Tag').setRequired(true).setMaxLength(40)))
      .addSubcommand((s) => s.setName('managetags').setDescription('Thêm, xoá hoặc xem danh sách mẫu câu trả lời Ticket Tags')
        .addStringOption((o) => o.setName('hanh-dong').setDescription('Thao tác').setRequired(true).addChoices(
          { name: '➕ Thêm / Sửa Tag', value: 'add' },
          { name: '🗑️ Xoá Tag', value: 'delete' },
          { name: '📋 Xem tất cả Tags', value: 'list' }
        ))
        .addStringOption((o) => o.setName('ten').setDescription('Tên Tag').setMaxLength(40))
        .addStringOption((o) => o.setName('noi-dung').setDescription('Nội dung mẫu trả lời (dùng \\n để xuống dòng)').setMaxLength(1500)))
      .addSubcommand((s) => s.setName('kb').setDescription('Kho Kiến Thức & FAQ Ticket (xem, thêm hoặc xoá bài hướng dẫn)')
        .addStringOption((o) => o.setName('hanh-dong').setDescription('Thao tác').addChoices(
          { name: '📚 Duyệt / Xem bài viết', value: 'browse' },
          { name: '➕ Thêm / Sửa bài viết (Staff)', value: 'add' },
          { name: '🗑️ Xoá bài viết (Staff)', value: 'delete' }
        ))
        .addStringOption((o) => o.setName('ma').setDescription('Mã bài viết (vd: nap-tien, luat-partner)').setMaxLength(40))
        .addStringOption((o) => o.setName('tieu-de').setDescription('Tiêu đề bài viết').setMaxLength(120))
        .addStringOption((o) => o.setName('noi-dung').setDescription('Nội dung hướng dẫn').setMaxLength(1800)))
      .addSubcommand((s) => s.setName('stats').setDescription('Xem thống kê Ticket toàn server hoặc thành tích xử lý của 1 thành viên')
        .addUserOption((o) => o.setName('user').setDescription('Bỏ trống = thống kê toàn server')))
      .addSubcommand((s) => s.setName('roles').setDescription('(Admin) Cấp hoặc gỡ vai trò Support / Admin cho hệ thống Ticket')
        .addStringOption((o) => o.setName('hanh-dong').setDescription('Thao tác').setRequired(true).addChoices(
          { name: '🎧 Thêm Role Support', value: 'addsupport' },
          { name: '👑 Thêm Role Admin Ticket', value: 'addadmin' },
          { name: '🗑️ Gỡ Role khỏi Ticket', value: 'remove' },
          { name: '📋 Xem danh sách quyền Ticket', value: 'list' }
        ))
        .addRoleOption((o) => o.setName('role').setDescription('Vai trò cần thêm / gỡ')))),

  async execute(interaction, client) {
    const guild = interaction.guild, gid = guild.id, actor = interaction.member;
    const group = interaction.options.getSubcommandGroup(false);
    const sub = interaction.options.getSubcommand();
    const e = new EmbedBuilder().setColor(0x8b5cf6);

    if (group === 'ticket') {
      return ticketPro.handleTicketProSubcommand(interaction, client);
    }

    // ==================== /staff letan ====================
    if (group === 'letan') {
      const settings = receptionist.getSettings(gid);
      const roleId = settings.roleId || receptionist.DEFAULT_RECEPTIONIST_ROLE_ID;

      if (sub === 'add') {
        const err = perm.require(interaction, 'admin');
        if (err) return interaction.reply({ content: err, flags: MessageFlags.Ephemeral });

        const targetUser = interaction.options.getUser('user', true);
        if (targetUser.bot) return interaction.reply({ content: '❌ Không thể bổ nhiệm Bot làm Lễ Tân.', flags: MessageFlags.Ephemeral });
        const targetMember = await guild.members.fetch(targetUser.id).catch(() => null);
        if (!targetMember) return interaction.reply({ content: '❌ Không tìm thấy thành viên trong server.', flags: MessageFlags.Ephemeral });

        const note = interaction.options.getString('ghi-chu') || '';
        const role = guild.roles.cache.get(roleId) || await guild.roles.fetch(roleId).catch(() => null);
        if (role && !targetMember.roles.cache.has(role.id)) {
          const ok = await targetMember.roles.add(role, `Bổ nhiệm Lễ Tân bởi ${interaction.user.tag}`).then(() => true).catch(() => false);
          if (!ok) {
            return interaction.reply({ content: `❌ Bot không đủ quyền cấp role <@&${roleId}>. Hãy đặt role của bot cao hơn role Lễ Tân.`, allowedMentions: { parse: [] }, flags: MessageFlags.Ephemeral });
          }
        }

        receptionist.addReceptionistRecord(gid, targetUser.id, interaction.user.id, note);
        audit(gid, interaction.user.id, 'letan.add', targetUser.id, note || 'Bổ nhiệm Lễ Tân');

        const chosenCh = interaction.options.getChannel('kenh-chao')
          || (settings.welcomeChannelId ? (guild.channels.cache.get(settings.welcomeChannelId) || await guild.channels.fetch(settings.welcomeChannelId).catch(() => null)) : null)
          || interaction.channel;

        const welcomeEmbed = receptionist.buildWelcomeReceptionistEmbed(client, guild, targetUser, interaction.user, roleId, note);
        await chosenCh.send({
          content: `🎉 Chào mừng Lễ Tân mới <@${targetUser.id}> gia nhập <@&${roleId}>!`,
          embeds: [welcomeEmbed],
          allowedMentions: { users: [targetUser.id], roles: [] }
        }).catch(() => {});

        return interaction.reply({
          content: `✅ Đã bổ nhiệm <@${targetUser.id}> vào **Ban Lễ Tân** (<@&${roleId}>) và gửi thiệp chào đón tại ${chosenCh}!`,
          allowedMentions: { parse: [] },
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'remove') {
        const err = perm.require(interaction, 'admin');
        if (err) return interaction.reply({ content: err, flags: MessageFlags.Ephemeral });

        const targetUser = interaction.options.getUser('user', true);
        const reason = interaction.options.getString('ly-do') || 'Hoàn thành nhiệm kỳ';
        const targetMember = await guild.members.fetch(targetUser.id).catch(() => null);
        if (targetMember && targetMember.roles.cache.has(roleId)) {
          await targetMember.roles.remove(roleId, `Gỡ Lễ Tân: ${reason} (${interaction.user.tag})`).catch(() => {});
        }
        receptionist.removeReceptionistRecord(gid, targetUser.id);
        audit(gid, interaction.user.id, 'letan.remove', targetUser.id, reason);

        return interaction.reply({
          content: `✅ Đã gỡ <@${targetUser.id}> khỏi **Ban Lễ Tân** (<@&${roleId}>). Lý do: *${reason}*`,
          allowedMentions: { parse: [] },
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'list') {
        const data = await receptionist.evaluateAllReceptionists(guild, 1);
        if (!data.results.length) {
          return interaction.reply({
            embeds: [gzwEmbed(client, {
              color: GZW_COLORS.info,
              section: 'GZW Ban Lễ Tân',
              title: '💐 Danh Sách Ban Lễ Tân (0)',
              description: `Chưa có thành viên nào mang role <@&${roleId}>. Quản trị viên có thể thêm bằng \`/staff letan add\`.`
            })],
            allowedMentions: { parse: [] }
          });
        }
        const lines = data.results.map((r, i) => {
          const statusDot = r.messages > 0 || r.welcomes > 0 ? '🟢' : '⚪';
          return `${statusDot} **${i + 1}.** <@${r.userId}> — Hôm nay: \`${r.messages} chat\` • \`${r.welcomes} wlc\` • \`${r.replies} hỗ trợ\``;
        });
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.primary,
            section: 'GZW Ban Lễ Tân • Danh Sách',
            title: `💐 Đội Ngũ Lễ Tân Hiện Tại (${data.results.length})`,
            description: [
              `🎖️ **Vai trò:** <@&${roleId}> · 🎯 **Chỉ tiêu/ngày:** \`${settings.minDailyMessages} chat\` & \`${settings.minDailyWelcomes} wlc\``,
              '┄・✦────────── ⇌ •• ⇌ ──────────・✦・┄',
              ...lines
            ].join('\n'),
            footer: 'Dùng /staff letan evaluate để chấm điểm KPI toàn đội ngũ • HQMT • GZW Team'
          })],
          allowedMentions: { parse: [] }
        });
      }

      if (sub === 'stats') {
        const targetUser = interaction.options.getUser('user') || interaction.user;
        const days = interaction.options.getInteger('so-ngay') || 7;
        const r = receptionist.evaluateReceptionist(gid, targetUser.id, days);
        const pctBar = (cur, max) => {
          const ratio = max > 0 ? Math.min(1, cur / max) : 1;
          const filled = Math.round(ratio * 10);
          return `${'▰'.repeat(filled)}${'▱'.repeat(10 - filled)} \`${Math.round(ratio * 100)}%\``;
        };
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: r.score >= 75 ? GZW_COLORS.success : (r.score >= 55 ? GZW_COLORS.info : GZW_COLORS.warning),
            section: `GZW Ban Lễ Tân • Thống Kê ${days} Ngày`,
            title: `📊 Hồ Sơ Hoạt Động — ${targetUser.globalName || targetUser.username}`,
            thumbnail: targetUser.displayAvatarURL({ size: 256 }),
            description: [
              `🏅 **Đánh giá KPI:** **${r.gradeLabel}** (\`${r.score}/100 điểm\`)`,
              '┄・✦────────── ⇌ •• ⇌ ──────────・✦・┄',
              `💬 **Chat tạo không khí:** \`${r.messages}/${r.targetMsgs}\` — ${pctBar(r.messages, r.targetMsgs)}`,
              `👋 **Chào mem mới (wlc):** \`${r.welcomes}/${r.targetWlcs}\` — ${pctBar(r.welcomes, r.targetWlcs)}`,
              `🤝 **Hỗ trợ / Reply:** \`${r.replies}\` lượt`,
              `📅 **Chuyên cần:** \`${r.activeDays}/${days}\` ngày hoạt động`,
              r.lastActiveAt ? `🕒 **Hoạt động gần nhất:** <t:${Math.floor(r.lastActiveAt / 1000)}:R>` : '🕒 **Hoạt động gần nhất:** *Chưa ghi nhận*'
            ].join('\n')
          })],
          allowedMentions: { parse: [] }
        });
      }

      if (sub === 'evaluate') {
        const days = interaction.options.getInteger('so-ngay') || 7;
        const data = await receptionist.evaluateAllReceptionists(guild, days);
        if (!data.results.length) {
          return interaction.reply({ content: '📉 Chưa có Lễ Tân nào trong danh sách để đánh giá.', flags: MessageFlags.Ephemeral });
        }
        const medals = ['🥇', '🥈', '🥉'];
        const lines = data.results.map((r, i) => {
          const rankIcon = medals[i] || `\`#${String(i + 1).padStart(2, '0')}\``;
          return `${rankIcon} <@${r.userId}> — **${r.score}/100** (${r.gradeLabel})\n> 💬 \`${r.messages}\` chat • 👋 \`${r.welcomes}\` wlc • 🤝 \`${r.replies}\` reply • 📅 \`${r.activeDays}/${days} ngày\``;
        });

        const top = data.results[0];
        const lowCount = data.results.filter((x) => x.score < 55).length;
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.gold,
            section: `GZW Ban Lễ Tân • Đánh Giá KPI ${days} Ngày`,
            title: `🏆 Bảng Đánh Giá Công Việc Lễ Tân (${days} Ngày Qua)`,
            thumbnail: guild.iconURL({ size: 256 }) || true,
            description: [
              `🌟 **Lễ Tân nổi bật:** <@${top.userId}> (**${top.score}/100** · ${top.gradeLabel})`,
              `📊 **Tổng nhân sự:** \`${data.results.length}\` • **Cần cải thiện (<55đ):** \`${lowCount}\``,
              '┄・✦────────── ⇌ •• ⇌ ──────────・✦・┄',
              ...lines.slice(0, 15)
            ].join('\n'),
            footer: `Chỉ tiêu: ${data.settings.minDailyMessages} chat & ${data.settings.minDailyWelcomes} wlc/ngày • HQMT • GZW Team`
          })],
          allowedMentions: { parse: [] }
        });
      }

      if (sub === 'config') {
        const err = perm.require(interaction, 'admin');
        if (err) return interaction.reply({ content: err, flags: MessageFlags.Ephemeral });

        const ch = interaction.options.getChannel('kenh-chao');
        const role = interaction.options.getRole('role');
        const kpiChat = interaction.options.getInteger('kpi-chat');
        const kpiWlc = interaction.options.getInteger('kpi-wlc');

        const patch = {};
        if (ch) patch.welcomeChannelId = ch.id;
        if (role) patch.roleId = role.id;
        if (kpiChat !== null) patch.minDailyMessages = kpiChat;
        if (kpiWlc !== null) patch.minDailyWelcomes = kpiWlc;

        const saved = receptionist.saveSettings(gid, patch);
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW Ban Lễ Tân • Cấu Hình KPI',
            title: '⚙️ Đã Cập Nhật Cấu Hình Ban Lễ Tân',
            fields: [
              { name: '🎖️ Role Lễ Tân', value: `<@&${saved.roleId}>`, inline: true },
              { name: '💐 Kênh chào Lễ Tân', value: saved.welcomeChannelId ? `<#${saved.welcomeChannelId}>` : '`Kênh gõ lệnh`', inline: true },
              { name: '💬 KPI Chat / ngày', value: `\`${saved.minDailyMessages}\` tin`, inline: true },
              { name: '👋 KPI Chào mem / ngày', value: `\`${saved.minDailyWelcomes}\` lượt`, inline: true }
            ]
          })],
          allowedMentions: { parse: [] },
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'tasks') {
        const { tasks, memberProgress } = await receptionist.getAllReceptionistsProgress(guild);
        const totalStaff = memberProgress.length;
        const lines = tasks.map((t) => {
          const doneBy = memberProgress.filter((m) => m.tasks.some((x) => x.id === t.id && x.done)).length;
          const targetTxt = t.taskType === 'manual' ? 'Đánh dấu hoàn thành' : `Mục tiêu: **${t.targetCount}**`;
          return `**#${t.id}** · **${t.title}**\n> ${receptionist.taskTypeLabelVi(t.taskType)} • 🕒 \`${receptionist.periodLabelVi(t.period)}\` • 🎯 ${targetTxt} • 👥 Xong: \`${doneBy}/${totalStaff}\``;
        });

        const resetSec = receptionist.getTodayResetTimestampSec();
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.primary,
            section: 'GZW Ban Lễ Tân • Danh Sách Nhiệm Vụ Chung',
            title: `📋 Tất Cả Task Dành Cho Ban Lễ Tân (${tasks.length})`,
            description: [
              `🎖️ Áp dụng cho toàn bộ thành viên thuộc <@&${roleId}> (${totalStaff} nhân sự).`,
              `🔄 **Reset task hằng ngày:** \`00:00 → 23:59\` (chốt ngày <t:${resetSec}:R>) · 🛡️ *Chống spam: 1 mem mới vào = tối đa 1 lần tính \`wlc\`*`,
              '┄・✦────────── ⇌ •• ⇌ ──────────・✦・┄',
              ...lines,
              '',
              '💡 *Dùng `/staff letan progress` để kiểm tra tiến độ từng Lễ Tân hoặc `/staff letan task-done` để đánh dấu task thủ công.*'
            ].join('\n'),
            footer: 'Hiển thị riêng tư (chỉ mình bạn thấy) • HQMT • GZW Team'
          })],
          allowedMentions: { parse: [] },
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'progress') {
        const targetUser = interaction.options.getUser('user');
        const makeBar = (pct) => {
          const filled = Math.round((Math.max(0, Math.min(100, pct)) / 100) * 10);
          return `${'▰'.repeat(filled)}${'▱'.repeat(10 - filled)} \`${pct}%\``;
        };

        if (targetUser) {
          const prog = receptionist.getMemberTasksProgress(gid, targetUser.id);
          const kpi = receptionist.evaluateReceptionist(gid, targetUser.id, 7);
          const lines = prog.items.map((t) => {
            const icon = t.done ? '✅' : '🔄';
            const countTxt = t.taskType === 'manual'
              ? (t.done ? '`Đã hoàn thành`' : '`Chưa đánh dấu`')
              : `\`${t.current}/${t.target}\``;
            return `${icon} **#${t.id} ${t.title}** *(${receptionist.periodLabelVi(t.period)})*\n> ${makeBar(t.pct)} · ${countTxt}`;
          });

          return interaction.reply({
            embeds: [gzwEmbed(client, {
              color: prog.overallPct >= 80 ? GZW_COLORS.success : (prog.overallPct >= 40 ? GZW_COLORS.info : GZW_COLORS.warning),
              section: 'GZW Ban Lễ Tân • Tiến Độ Cá Nhân',
              title: `📌 Tiến Độ Task — ${targetUser.globalName || targetUser.username}`,
              thumbnail: targetUser.displayAvatarURL({ size: 256 }),
              description: [
                `🎯 **Hoàn thành:** \`${prog.completedCount}/${prog.total} task\` (${makeBar(prog.overallPct)})`,
                `🏅 **KPI 7 ngày:** **${kpi.gradeLabel}** (\`${kpi.score}/100 điểm\`)`,
                '┄・✦────────── ⇌ •• ⇌ ──────────・✦・┄',
                ...lines
              ].join('\n'),
              footer: 'Hiển thị riêng tư (chỉ mình bạn thấy) • HQMT • GZW Team'
            })],
            allowedMentions: { parse: [] },
            flags: MessageFlags.Ephemeral
          });
        }

        const { tasks, memberProgress } = await receptionist.getAllReceptionistsProgress(guild);
        if (!memberProgress.length) {
          return interaction.reply({ content: '📉 Chưa có Lễ Tân nào để kiểm tra tiến độ.', flags: MessageFlags.Ephemeral });
        }
        const lines = memberProgress.slice(0, 15).map((m, i) => {
          const badge = m.taskPct === 100 ? '✅' : (m.taskPct >= 50 ? '🔄' : '⚠️');
          return `${badge} **${i + 1}.** <@${m.userId}> — \`${m.taskCompleted}/${m.taskTotal} task\` (${makeBar(m.taskPct)})\n> 🏅 KPI 7d: **${m.score}/100** (${m.grade}) • 💬 \`${m.messages}\` chat • 👋 \`${m.welcomes}\` wlc • 🤝 \`${m.replies}\` reply`;
        });

        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.gold,
            section: 'GZW Ban Lễ Tân • Check Tiến Độ Toàn Đội',
            title: `📊 Tiến Độ Công Việc Từng Lễ Tân (${memberProgress.length} nhân sự · ${tasks.length} task)`,
            description: [
              '┄・✦────────── ⇌ •• ⇌ ──────────・✦・┄',
              ...lines,
              '',
              '💡 *Chọn thêm `user:@LễTân` trong `/staff letan progress` để soi chi tiết từng task của người đó.*'
            ].join('\n'),
            footer: 'Hiển thị riêng tư (chỉ mình bạn thấy) • HQMT • GZW Team'
          })],
          allowedMentions: { parse: [] },
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'task-add') {
        const err = perm.require(interaction, 'admin');
        if (err) return interaction.reply({ content: err, flags: MessageFlags.Ephemeral });

        const title = interaction.options.getString('ten-task', true);
        const taskType = interaction.options.getString('loai') || 'manual';
        const targetCount = interaction.options.getInteger('muc-tieu') || 1;
        const period = interaction.options.getString('chu-ky') || 'day';

        const created = receptionist.addReceptionistTask(gid, {
          title,
          taskType,
          targetCount,
          period,
          createdBy: interaction.user.id
        });
        audit(gid, interaction.user.id, 'letan.task.add', String(created.id), created.title);

        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW Ban Lễ Tân • Thêm Task Chung',
            title: `✅ Đã Tạo Task Lễ Tân #${created.id}`,
            description: [
              `• **Nhiệm vụ:** ${created.title}`,
              `• **Loại đo:** ${receptionist.taskTypeLabelVi(created.taskType)}`,
              `• **Mục tiêu:** \`${created.targetCount}\` · **Chu kỳ:** \`${receptionist.periodLabelVi(created.period)}\``
            ].join('\n')
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'task-remove') {
        const err = perm.require(interaction, 'admin');
        if (err) return interaction.reply({ content: err, flags: MessageFlags.Ephemeral });

        const id = interaction.options.getInteger('id', true);
        const ok = receptionist.removeReceptionistTask(gid, id);
        return interaction.reply({
          content: ok ? `🗑️ Đã xoá task Lễ Tân **#${id}**.` : `⚠️ Không tìm thấy task Lễ Tân **#${id}** đang mở.`,
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'task-done') {
        const id = interaction.options.getInteger('id', true);
        const targetUser = interaction.options.getUser('user');
        if (targetUser && targetUser.id !== interaction.user.id && !perm.has(actor, 'admin')) {
          return interaction.reply({ content: '❌ Chỉ Quản trị viên mới được đánh dấu hoàn thành giúp Lễ Tân khác.', flags: MessageFlags.Ephemeral });
        }
        const uid = targetUser ? targetUser.id : interaction.user.id;
        const res = receptionist.markManualTaskDone(gid, id, uid);
        if (!res.ok) {
          return interaction.reply({ content: `⚠️ Không tìm thấy task Lễ Tân **#${id}**.`, flags: MessageFlags.Ephemeral });
        }
        return interaction.reply({
          content: `✅ Đã đánh dấu hoàn thành task **#${res.task.id} — ${res.task.title}** cho <@${uid}>!`,
          allowedMentions: { parse: [] },
          flags: MessageFlags.Ephemeral
        });
      }
    }

    if (sub === 'list') {
      await guild.members.fetch().catch(() => {});
      const lines = Object.keys(mg.staffRoles).sort((a, b) => mg.staffRoles[b].rank - mg.staffRoles[a].rank).map((name) => {
        const role = guild.roles.cache.find((r) => r.name === name);
        const ms = role ? [...role.members.values()].map((m) => m.toString()).join(' ') : '*(chưa tạo role)*';
        return `**${name}** — ${ms || '—'}`;
      });
      return interaction.reply({ embeds: [e.setTitle('🐺 Đội ngũ GZW').setDescription(lines.join('\n'))], allowedMentions: { parse: [] } });
    }

    if (sub === 'assign') {
      const err = perm.require(interaction, 'admin');
      if (err) return interaction.reply({ content: err, flags: MessageFlags.Ephemeral });
      const user = interaction.options.getUser('user'), roleName = interaction.options.getString('vai-tro');
      const action = interaction.options.getString('hanh-dong'), reason = interaction.options.getString('ly-do');
      const target = await guild.members.fetch(user.id).catch(() => null);
      if (!target || user.bot) return interaction.reply({ content: '❌ Không áp dụng được cho đối tượng này.', flags: MessageFlags.Ephemeral });
      if (user.id === interaction.user.id) return interaction.reply({ content: '❌ Không thể tự thay đổi vai trò nhân sự của chính mình.', flags: MessageFlags.Ephemeral });
      const isOwner = guild.ownerId === interaction.user.id || require('../../services/superAdmin').isSuper(interaction.user.id);
      const actorRank = perm.rankOf(actor);
      if (!isOwner && (mg.staffRoles[roleName].rank >= actorRank || perm.rankOf(target) >= actorRank)) {
        return interaction.reply({ content: '❌ Bạn chỉ được cấp/gỡ vai trò thấp hơn cấp bậc của mình, cho người thấp hơn mình.', flags: MessageFlags.Ephemeral });
      }
      const role = guild.roles.cache.find((r) => r.name === roleName);
      if (!role) return interaction.reply({ content: `❌ Server chưa có role **${roleName}**.`, flags: MessageFlags.Ephemeral });
      try {
        if (action === 'add') await target.roles.add(role, `${reason} (bởi ${interaction.user.tag})`); else await target.roles.remove(role, `${reason} (bởi ${interaction.user.tag})`);
      } catch { return interaction.reply({ content: '❌ Bot không đủ quyền quản lý role này (đặt role bot cao hơn role nhân sự).', flags: MessageFlags.Ephemeral }); }
      audit(gid, interaction.user.id, `staff.${action}`, user.id, `${roleName} — ${reason}`);
      return interaction.reply({ content: `✅ Đã ${action === 'add' ? 'cấp' : 'gỡ'} **${roleName}** ${action === 'add' ? 'cho' : 'của'} ${user}.`, allowedMentions: { parse: [] }, flags: MessageFlags.Ephemeral });
    }

    if (sub === 'task-add') {
      const err = perm.require(interaction, 'admin');
      if (err) return interaction.reply({ content: err, flags: MessageFlags.Ephemeral });
      const user = interaction.options.getUser('user');
      const due = parseDue(interaction.options.getString('han'));
      if (due === undefined) return interaction.reply({ content: '❌ Hạn không hợp lệ (ví dụ `12h`, `3d`).', flags: MessageFlags.Ephemeral });
      const id = mgdb.addTask(gid, user.id, interaction.user.id, interaction.options.getString('noi-dung'), due);
      return interaction.reply({ content: `📌 Đã giao nhiệm vụ **#${id}** cho ${user}${due ? ` · hạn <t:${Math.floor(due / 1000)}:R>` : ''}.`, allowedMentions: { users: [user.id] } });
    }
    if (sub === 'task-list') {
      const user = interaction.options.getUser('user') || interaction.user;
      const tasks = mgdb.listTasks(gid, user.id);
      return interaction.reply({ embeds: [e.setTitle(`📌 Nhiệm vụ của ${user.username}`).setDescription(tasks.length
        ? tasks.map((t) => `**#${t.id}** ${t.title}${t.dueAt ? ` · hạn <t:${Math.floor(t.dueAt / 1000)}:R>` : ''}`).join('\n') : 'Không có nhiệm vụ đang mở.')], flags: MessageFlags.Ephemeral });
    }
    if (sub === 'task-done') {
      const r = mgdb.completeTask(gid, interaction.options.getInteger('id'), interaction.user.id, perm.has(actor, 'admin'));
      return interaction.reply({ content: r.ok ? `✅ Đã hoàn thành nhiệm vụ #${r.task.id}.` : r.reason === 'forbidden' ? '❌ Đây không phải nhiệm vụ của bạn.' : '❌ Không tìm thấy nhiệm vụ đang mở.', flags: MessageFlags.Ephemeral });
    }
    if (sub === 'stats') {
      const user = interaction.options.getUser('user') || interaction.user;
      if (user.id !== interaction.user.id && !perm.has(actor, 'admin') && !perm.has(actor, 'audit')) return interaction.reply({ content: '❌ Chỉ xem được thống kê của chính bạn.', flags: MessageFlags.Ephemeral });
      const s = mgdb.staffStats(gid, user.id);
      return interaction.reply({ embeds: [e.setTitle(`📊 Công việc 30 ngày — ${user.username}`).addFields(
        { name: 'Case kiểm duyệt', value: String(s.cases), inline: true }, { name: 'Báo cáo đã xử lý', value: String(s.reports), inline: true },
        { name: 'Kháng nghị đã duyệt', value: String(s.appeals), inline: true },
        { name: 'Nhiệm vụ xong / đang mở', value: `${s.tasksDone} / ${s.tasksOpen}`, inline: true })], flags: MessageFlags.Ephemeral });
    }
    if (sub === 'reports') {
      const err = perm.require(interaction, 'mod');
      if (err) return interaction.reply({ content: err, flags: MessageFlags.Ephemeral });
      const rows = require('../../database/db').prepare("SELECT * FROM reports WHERE guildId = ? AND status IN ('open','claimed') ORDER BY id LIMIT 15").all(gid);
      return interaction.reply({ embeds: [e.setTitle('🚨 Báo cáo đang mở').setDescription(rows.length
        ? rows.map((r) => `**#${r.id}** [${r.status}] <@${r.targetId}> — ${r.reason.slice(0, 80)}`).join('\n') : 'Không có.')], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    }
  }
};
