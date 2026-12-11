'use strict';

const {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  AttachmentBuilder,
  ChannelType,
  PermissionFlagsBits,
  MessageFlags
} = require('discord.js');
const perm = require('../../services/perm');
const { audit } = require('../../database/safety');
const { runChecks, format } = require('../../services/serverCheck');
const serverStats = require('../../services/serverStats');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');
const mg = require('../../config/management');
const gzw = require('../../config/core');

const roleOpts = (s, n = 5) => {
  for (let i = 1; i <= n; i++) {
    s.addRoleOption((o) => o.setName(`role${i}`).setDescription(`Role ${i}`).setRequired(i === 1));
  }
  return s;
};

const COUNTER_CHOICES = Object.entries(serverStats.COUNTER_TYPES).map(([value, meta]) => ({
  name: `${meta.emoji} ${meta.label}`,
  value
}));

const GOAL_CHOICES = Object.entries(serverStats.GOAL_TYPES).map(([value, meta]) => ({
  name: meta.label,
  value
}));

module.exports = {
  group: 'GZW Management',
  cooldown: 5,
  data: new SlashCommandBuilder()
    .setName('server')
    .setDescription('Quản lý cấu trúc server, ServerStats đếm mem/bot/mục tiêu & cấu hình bot')
    .setDMPermission(false)

    // Lệnh quản trị server có sẵn
    .addSubcommand((s) => s.setName('check').setDescription('Kiểm tra cấu hình quan trọng của bot'))
    .addSubcommand((s) => s.setName('overview').setDescription('Danh sách danh mục, kênh và vai trò'))
    .addSubcommand((s) => roleOpts(s.setName('rolemenu').setDescription('Gửi role menu (game/sở thích/thông báo) vào kênh này')
      .addStringOption((o) => o.setName('tieu-de').setDescription('Tiêu đề menu').setRequired(true).setMaxLength(80))))

    // Tiện ích thông tin ServerStats (members export & roleinfo)
    .addSubcommand((s) => s.setName('members').setDescription('Xuất danh sách thành viên server ra file .txt'))
    .addSubcommand((s) => s.setName('roleinfo').setDescription('Xem thông tin chi tiết về một vai trò trong server')
      .addRoleOption((o) => o.setName('role').setDescription('Vai trò muốn xem').setRequired(true)))

    // ===== HỆ THỐNG ĐẾM THÔNG SỐ SERVER (/server counter ...) =====
    .addSubcommandGroup((g) => g
      .setName('counter')
      .setDescription('Tạo & quản lý kênh đếm mem, bot, boost, ngày & thông số server (ServerStats)')
      .addSubcommand((s) => s
        .setName('setup')
        .setDescription('Thiết lập nhanh bộ ServerStats chuẩn GZW (Ngày + Tổng mem + Thành viên + Bots)'))
      .addSubcommand((s) => s
        .setName('create')
        .setDescription('Tạo thêm 1 kênh đếm thông số tuỳ chọn')
        .addStringOption((o) => o
          .setName('type')
          .setDescription('Loại thông số muốn đếm')
          .setRequired(true)
          .addChoices(...COUNTER_CHOICES))
        .addStringOption((o) => o
          .setName('template')
          .setDescription('Mẫu tên kênh (hỗ trợ {count}, {date}, {role})')
          .setMaxLength(90))
        .addRoleOption((o) => o
          .setName('role')
          .setDescription('Vai trò cần đếm (chỉ dùng khi type = Theo vai trò riêng)'))
        .addChannelOption((o) => o
          .setName('category')
          .setDescription('Danh mục đặt kênh đếm (tuỳ chọn)')
          .addChannelTypes(ChannelType.GuildCategory))
        .addChannelOption((o) => o
          .setName('channel')
          .setDescription('Gắn vào kênh có sẵn thay vì tạo kênh mới (tuỳ chọn)')
          .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildCategory, ChannelType.GuildText)))
      .addSubcommand((s) => s
        .setName('change')
        .setDescription('Đổi mẫu tên hoặc chuyển bộ đếm sang kênh khác')
        .addChannelOption((o) => o
          .setName('channel')
          .setDescription('Kênh đếm hiện tại')
          .setRequired(true)
          .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildCategory, ChannelType.GuildText))
        .addChannelOption((o) => o
          .setName('new-channel')
          .setDescription('Chuyển sang kênh mới (tuỳ chọn)')
          .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildCategory, ChannelType.GuildText))
        .addStringOption((o) => o
          .setName('template')
          .setDescription('Mẫu tên mới (hỗ trợ {count}, {date}, {role})')
          .setMaxLength(90)))
      .addSubcommand((s) => s
        .setName('delete')
        .setDescription('Xoá 1 kênh đếm khỏi hệ thống ServerStats')
        .addChannelOption((o) => o
          .setName('channel')
          .setDescription('Kênh đếm cần xoá')
          .setRequired(true)
          .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildCategory, ChannelType.GuildText))
        .addBooleanOption((o) => o
          .setName('delete-channel')
          .setDescription('Xoá luôn kênh trên Discord? (mặc định: Có)')))
      .addSubcommand((s) => s
        .setName('list')
        .setDescription('Xem danh sách toàn bộ kênh đếm ServerStats đang hoạt động'))
      .addSubcommand((s) => s
        .setName('update')
        .setDescription('Ép cập nhật ngay toàn bộ số liệu ServerStats & mục tiêu'))
      .addSubcommand((s) => s
        .setName('reset')
        .setDescription('Xoá toàn bộ cấu hình ServerStats & mục tiêu của server')
        .addBooleanOption((o) => o
          .setName('delete-channels')
          .setDescription('Xoá luôn các kênh đếm trên Discord? (mặc định: Không)'))))

    // ===== HỆ THỐNG MỤC TIÊU SERVER (/server goal ...) =====
    .addSubcommandGroup((g) => g
      .setName('goal')
      .setDescription('Tạo & theo dõi mục tiêu thành viên / boost của server')
      .addSubcommand((s) => s
        .setName('create')
        .setDescription('Tạo mục tiêu mới kèm kênh đếm tiến độ & thông báo khi đạt mốc')
        .addStringOption((o) => o
          .setName('type')
          .setDescription('Loại mục tiêu')
          .setRequired(true)
          .addChoices(...GOAL_CHOICES))
        .addIntegerOption((o) => o
          .setName('target')
          .setDescription('Con số mục tiêu (vd: 500, 1000)')
          .setRequired(true)
          .setMinValue(1)
          .setMaxValue(1000000))
        .addChannelOption((o) => o
          .setName('announce-channel')
          .setDescription('Kênh gửi chúc mừng khi đạt mục tiêu (tuỳ chọn)')
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
        .addChannelOption((o) => o
          .setName('category')
          .setDescription('Danh mục đặt kênh hiển thị mục tiêu (tuỳ chọn)')
          .addChannelTypes(ChannelType.GuildCategory))
        .addStringOption((o) => o
          .setName('template')
          .setDescription('Mẫu tên kênh mục tiêu (hỗ trợ {current}, {target}, {percent})')
          .setMaxLength(90)))
      .addSubcommand((s) => s
        .setName('list')
        .setDescription('Xem danh sách các mục tiêu đang theo dõi'))
      .addSubcommand((s) => s
        .setName('delete')
        .setDescription('Xoá một mục tiêu theo ID')
        .addIntegerOption((o) => o
          .setName('id')
          .setDescription('ID mục tiêu cần xoá (xem bằng /server goal list)')
          .setRequired(true)
          .setMinValue(1))
        .addBooleanOption((o) => o
          .setName('delete-channel')
          .setDescription('Xoá luôn kênh hiển thị mục tiêu? (mặc định: Có)')))),

  async execute(interaction, client) {
    const guild = interaction.guild;
    const group = interaction.options.getSubcommandGroup(false);
    const sub = interaction.options.getSubcommand();

    // /server roleinfo: mọi thành viên đều xem được
    if (!group && sub === 'roleinfo') {
      const role = interaction.options.getRole('role', true);
      const createdTs = Math.floor((role.createdTimestamp || Date.now()) / 1000);
      const embed = gzwEmbed(client, {
        color: role.color || GZW_COLORS.primary,
        section: 'GZW ServerStats • Thông Tin Vai Trò',
        title: `🏷️ ${role.name}`,
        fields: [
          { name: '🆔 ID', value: `\`${role.id}\``, inline: true },
          { name: '🎨 Màu sắc', value: `\`${role.hexColor}\``, inline: true },
          { name: '👥 Thành viên', value: `\`${role.members?.size ?? 0}\``, inline: true },
          { name: '📍 Vị trí', value: `\`#${role.position}\``, inline: true },
          { name: '📌 Tách riêng (Hoist)', value: role.hoist ? 'Có' : 'Không', inline: true },
          { name: '🔔 Cho phép Mention', value: role.mentionable ? 'Có' : 'Không', inline: true },
          { name: '📅 Tạo lúc', value: `<t:${createdTs}:D> (<t:${createdTs}:R>)`, inline: false }
        ]
      });
      return interaction.reply({ embeds: [embed] });
    }

    // Các lệnh còn lại yêu cầu quyền admin
    const err = perm.require(interaction, 'admin');
    if (err) return interaction.reply({ content: err, flags: MessageFlags.Ephemeral });

    // ==================== /server members (xuất danh sách mem .txt) ====================
    if (!group && sub === 'members') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const fetched = await guild.members.fetch().catch(() => guild.members.cache);
      const list = [...fetched.values()].sort((a, b) => (a.joinedTimestamp || 0) - (b.joinedTimestamp || 0));
      const humans = list.filter((m) => !m.user.bot);
      const bots = list.filter((m) => m.user.bot);
      const lines = [
        `=== DANH SÁCH THÀNH VIÊN: ${guild.name} (${guild.id}) ===`,
        `Tổng: ${list.length} | Thành viên: ${humans.length} | Bots: ${bots.length}`,
        `Xuất lúc: ${new Date().toISOString()}`,
        '',
        ...list.map((m, i) => `${i + 1}. ${m.user.tag} (${m.id}) [${m.user.bot ? 'BOT' : 'USER'}]`)
      ];
      const file = new AttachmentBuilder(Buffer.from(lines.join('\n'), 'utf8'), { name: `members-${guild.id}.txt` });
      return interaction.editReply({
        content: `📄 Đã xuất **${list.length}** thành viên (**${humans.length}** người · **${bots.length}** bots).`,
        files: [file]
      });
    }

    // ==================== /server counter ... ====================
    if (group === 'counter') {
      const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
      if (['setup', 'create', 'change', 'delete', 'update', 'reset'].includes(sub) && !me?.permissions.has(PermissionFlagsBits.ManageChannels)) {
        return interaction.reply({
          content: '❌ Bot cần quyền **Manage Channels (Quản lý kênh)** để quản lý ServerStats.',
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'setup') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const { category, channels, metrics } = await serverStats.setupDefaultCounters(guild);
        const embed = gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'GZW ServerStats • Thiết Lập Hoàn Tất',
          title: '📊 Đã tạo bộ kênh thống kê ServerStats GZW!',
          description: [
            `📁 **Danh mục Ngày (tự cập nhật mỗi ngày):** \`${category.name}\``,
            `🌍 **Tổng thành viên:** \`${metrics.total}\``,
            `👥 **Thành viên (người):** \`${metrics.members}\``,
            `🤖 **Bots:** \`${metrics.bots}\``,
            '',
            `✨ Đã tạo **${channels.length}** kênh. Bot sẽ tự động cập nhật số liệu định kỳ (tối ưu chống giới hạn Discord)!`,
            '💡 Dùng `/server counter create` để thêm kênh Boosts, Voice, Role... hoặc `/server goal create` để tạo mục tiêu!'
          ].join('\n')
        });
        return interaction.editReply({ embeds: [embed] });
      }

      if (sub === 'create') {
        const type = interaction.options.getString('type', true);
        const tplOpt = interaction.options.getString('template');
        const roleOpt = interaction.options.getRole('role');
        const catOpt = interaction.options.getChannel('category');
        const existingCh = interaction.options.getChannel('channel');

        if (type === 'role' && !roleOpt) {
          return interaction.reply({
            content: '⚠️ Khi chọn loại **Theo vai trò riêng**, bạn cần chọn thêm tuỳ chọn `role`.',
            flags: MessageFlags.Ephemeral
          });
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const meta = serverStats.COUNTER_TYPES[type];
        const template = tplOpt || meta.defaultTpl;
        const metrics = await serverStats.computeMetrics(guild, { fetchMembers: true });
        const desiredName = serverStats.formatCounterName({ type, template, roleId: roleOpt?.id || null }, metrics, guild);

        let targetCh = existingCh;
        if (targetCh) {
          await targetCh.setName(desiredName, 'GZW ServerStats: gắn bộ đếm').catch(() => {});
        } else {
          const chType = type === 'date' ? ChannelType.GuildCategory : ChannelType.GuildVoice;
          targetCh = await serverStats.createLockedStatChannel(guild, {
            name: desiredName,
            type: chType,
            parentId: chType === ChannelType.GuildVoice ? (catOpt?.id || null) : null
          });
        }

        serverStats.upsertCounter({
          channelId: targetCh.id,
          guildId: guild.id,
          type,
          template,
          roleId: roleOpt?.id || null
        });

        const embed = gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'GZW ServerStats • Tạo Bộ Đếm',
          description: `✅ Đã tạo bộ đếm **${meta.emoji} ${meta.label}** tại <#${targetCh.id}> (\`${desiredName}\`)!`
        });
        return interaction.editReply({ embeds: [embed] });
      }

      if (sub === 'change') {
        const curCh = interaction.options.getChannel('channel', true);
        const newCh = interaction.options.getChannel('new-channel');
        const newTpl = interaction.options.getString('template');
        const existing = serverStats.getCounter(curCh.id);
        if (!existing || existing.guildId !== guild.id) {
          return interaction.reply({ content: `❌ <#${curCh.id}> không phải là kênh đếm ServerStats.`, flags: MessageFlags.Ephemeral });
        }
        if (!newCh && !newTpl) {
          return interaction.reply({ content: '⚠️ Vui lòng chọn `new-channel` hoặc nhập `template` mới.', flags: MessageFlags.Ephemeral });
        }

        const nextChannelId = newCh ? newCh.id : existing.channelId;
        const nextTemplate = newTpl || existing.template;
        if (newCh && newCh.id !== existing.channelId) {
          serverStats.deleteCounter(existing.channelId);
        }
        serverStats.upsertCounter({
          channelId: nextChannelId,
          guildId: guild.id,
          type: existing.type,
          template: nextTemplate,
          roleId: existing.roleId
        });
        await serverStats.updateGuildStats(guild, { force: true });
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW ServerStats • Cập Nhật Bộ Đếm',
            description: `✅ Đã cập nhật bộ đếm sang <#${nextChannelId}> với mẫu \`${nextTemplate}\`!`
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'delete') {
        const ch = interaction.options.getChannel('channel', true);
        const shouldDelCh = interaction.options.getBoolean('delete-channel') ?? true;
        const removed = serverStats.deleteCounter(ch.id);
        if (!removed) {
          return interaction.reply({ content: `ℹ️ <#${ch.id}> không nằm trong danh sách bộ đếm ServerStats.`, flags: MessageFlags.Ephemeral });
        }
        if (shouldDelCh) await ch.delete('GZW ServerStats: xoá kênh đếm').catch(() => {});
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.warning,
            section: 'GZW ServerStats • Xoá Bộ Đếm',
            description: `🗑️ Đã gỡ bộ đếm \`${ch.name}\`${shouldDelCh ? ' và xoá kênh trên Discord' : ''}.`
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'list') {
        const counters = serverStats.listCounters(guild.id);
        const lines = counters.length
          ? counters.map((c, i) => {
              const meta = serverStats.COUNTER_TYPES[c.type] || { emoji: '📊', label: c.type };
              return `${i + 1}. ${meta.emoji} **${meta.label}** — <#${c.channelId}> · Mẫu: \`${c.template}\``;
            })
          : ['*Chưa có bộ đếm nào. Dùng `/server counter setup` để tạo nhanh 1 chạm!*'];
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.primary,
            section: 'GZW ServerStats • Danh Sách Bộ Đếm',
            title: `📊 Bộ Đếm ServerStats (${counters.length})`,
            description: lines.join('\n')
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'update') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const res = await serverStats.updateGuildStats(guild, { force: true });
        return interaction.editReply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW ServerStats • Đã Làm Mới',
            description: `🔄 Đã làm mới số liệu ServerStats!\n• Kênh đã đổi tên: **\`${res.updated}\`**\n• Kênh mồ côi đã dọn: **\`${res.removed}\`**\n• Mục tiêu vừa đạt: **\`${res.goalsReached}\`**`
          })]
        });
      }

      if (sub === 'reset') {
        const delChannels = interaction.options.getBoolean('delete-channels') ?? false;
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const { counters, goals } = serverStats.resetGuildStats(guild.id);
        if (delChannels) {
          for (const c of counters) {
            const ch = guild.channels.cache.get(c.channelId);
            if (ch) await ch.delete('GZW ServerStats reset').catch(() => {});
          }
          for (const g of goals) {
            if (g.channelId) {
              const ch = guild.channels.cache.get(g.channelId);
              if (ch) await ch.delete('GZW ServerStats reset').catch(() => {});
            }
          }
        }
        return interaction.editReply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.warning,
            section: 'GZW ServerStats • Đặt Lại',
            description: `♻️ Đã đặt lại **${counters.length}** bộ đếm và **${goals.length}** mục tiêu${delChannels ? ' (đã xoá kênh trên Discord)' : ''}.`
          })]
        });
      }
    }

    // ==================== /server goal ... ====================
    if (group === 'goal') {
      if (sub === 'create') {
        const type = interaction.options.getString('type', true);
        const target = interaction.options.getInteger('target', true);
        const annCh = interaction.options.getChannel('announce-channel');
        const catOpt = interaction.options.getChannel('category');
        const tplOpt = interaction.options.getString('template');

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const meta = serverStats.GOAL_TYPES[type];
        const template = tplOpt || meta.defaultTpl;
        const metrics = await serverStats.computeMetrics(guild, { fetchMembers: true });
        const current = Number(metrics[type]) || 0;
        const chName = serverStats.formatGoalName({ target, template }, current);

        const goalCh = await serverStats.createLockedStatChannel(guild, {
          name: chName,
          type: ChannelType.GuildVoice,
          parentId: catOpt?.id || null
        }).catch(() => null);

        const record = serverStats.createGoalRecord({
          guildId: guild.id,
          type,
          target,
          channelId: goalCh?.id || null,
          announceChannelId: annCh?.id || null,
          template
        });

        return interaction.editReply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW ServerStats • Tạo Mục Tiêu',
            title: `🎯 Đã tạo Mục Tiêu #${record.id}`,
            fields: [
              { name: 'Loại', value: meta.label, inline: true },
              { name: 'Tiến độ', value: `\`${current}/${target}\``, inline: true },
              { name: 'Kênh hiển thị', value: goalCh ? `<#${goalCh.id}>` : '`Không tạo kênh`', inline: true },
              { name: 'Kênh chúc mừng', value: annCh ? `<#${annCh.id}>` : '`Không bật`', inline: true }
            ]
          })]
        });
      }

      if (sub === 'list') {
        const goals = serverStats.listGoals(guild.id);
        const metrics = await serverStats.computeMetrics(guild, { fetchMembers: false });
        const lines = goals.length
          ? goals.map((g) => {
              const cur = Number(metrics[g.type]) || 0;
              const pct = Math.min(100, Math.floor((cur / Math.max(1, g.target)) * 100));
              const meta = serverStats.GOAL_TYPES[g.type] || { label: g.type };
              return `**#${g.id}** ${g.reached ? '✅' : '🎯'} **${meta.label}** — \`${cur}/${g.target}\` (\`${pct}%\`)${g.channelId ? ` · <#${g.channelId}>` : ''}`;
            })
          : ['*Chưa có mục tiêu nào. Dùng `/server goal create` để tạo!*'];
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.primary,
            section: 'GZW ServerStats • Danh Sách Mục Tiêu',
            title: `🎯 Mục Tiêu Server (${goals.length})`,
            description: lines.join('\n')
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'delete') {
        const id = interaction.options.getInteger('id', true);
        const delCh = interaction.options.getBoolean('delete-channel') ?? true;
        const removed = serverStats.deleteGoalRecord(guild.id, id);
        if (!removed) {
          return interaction.reply({ content: `❌ Không tìm thấy mục tiêu #${id}.`, flags: MessageFlags.Ephemeral });
        }
        if (delCh && removed.channelId) {
          const ch = guild.channels.cache.get(removed.channelId);
          if (ch) await ch.delete('GZW ServerStats: xoá mục tiêu').catch(() => {});
        }
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.warning,
            section: 'GZW ServerStats • Xoá Mục Tiêu',
            description: `🗑️ Đã xoá mục tiêu **#${id}**${delCh && removed.channelId ? ' và kênh hiển thị' : ''}.`
          })],
          flags: MessageFlags.Ephemeral
        });
      }
    }

    // ==================== Lệnh /server cũ (check, overview, rolemenu) ====================
    if (sub === 'check') {
      const list = runChecks(guild);
      const worst = list.some((x) => x.level === 'error') ? 0xed4245 : list.some((x) => x.level === 'warn') ? 0xfee75c : 0x57f287;
      return interaction.reply({ embeds: [new EmbedBuilder().setColor(worst).setTitle('🛡️ Kiểm tra cấu hình').setDescription(format(list))], flags: MessageFlags.Ephemeral });
    }

    if (sub === 'overview') {
      await guild.channels.fetch().catch(() => {});
      const cats = guild.channels.cache.filter((c) => c.type === ChannelType.GuildCategory).sort((a, b) => a.position - b.position);
      const lines = [];
      for (const [, cat] of cats) {
        const kids = guild.channels.cache.filter((c) => c.parentId === cat.id).sort((a, b) => a.position - b.position);
        lines.push(`**${cat.name}** (${kids.size})\n${kids.map((c) => `└ ${c.type === ChannelType.GuildVoice ? '🔊' : '#'}${c.name}`).join('\n')}`);
      }
      const loose = guild.channels.cache.filter((c) => !c.parentId && c.type !== ChannelType.GuildCategory);
      if (loose.size) lines.push(`**(không danh mục)**\n${loose.map((c) => `└ #${c.name}`).join('\n')}`);
      const roles = guild.roles.cache.filter((r) => r.id !== guild.id).sort((a, b) => b.position - a.position).map((r) => r.name);
      const e = new EmbedBuilder().setColor(gzw.brandColor).setTitle(`🗺️ ${guild.name}`)
        .setDescription(lines.join('\n\n').slice(0, 3800) || '—')
        .addFields({ name: `Vai trò (${roles.length})`, value: roles.join(' · ').slice(0, 1000) || '—' });
      return interaction.reply({ embeds: [e], flags: MessageFlags.Ephemeral });
    }

    if (sub === 'rolemenu') {
      const roles = [1, 2, 3, 4, 5].map((i) => interaction.options.getRole(`role${i}`)).filter(Boolean);
      const unique = [...new Map(roles.map((r) => [r.id, r])).values()];
      const botTop = guild.members.me.roles.highest.position;
      const actorTop = interaction.member.roles.highest.position;
      const isOwner = guild.ownerId === interaction.user.id || require('../../services/superAdmin').isSuper(interaction.user.id);
      const bad = [];
      for (const r of unique) {
        if (r.id === guild.id || r.managed) bad.push(`${r.name} (role hệ thống/bot)`);
        else if (r.position >= botTop) bad.push(`${r.name} (cao hơn bot)`);
        else if (!isOwner && r.position >= actorTop) bad.push(`${r.name} (cao hơn bạn)`);
        else if (mg.dangerousPerms.some((p) => r.permissions.has(PermissionFlagsBits[p]))) bad.push(`${r.name} (có quyền quản trị/kiểm duyệt)`);
        else if (mg.staffRoles[r.name] || r.name === gzw.booster.perkRoleName || gzw.achievements.some((a) => a.role === r.name)) bad.push(`${r.name} (role nhân sự/booster/thành tích)`);
      }
      if (bad.length) return interaction.reply({ content: `❌ Không đưa vào role menu được:\n${bad.map((b) => `• ${b}`).join('\n')}`, flags: MessageFlags.Ephemeral });

      const menu = new StringSelectMenuBuilder().setCustomId('rolemenu').setPlaceholder('Chọn role để bật/tắt')
        .setMinValues(1).setMaxValues(unique.length).addOptions(unique.map((r) => ({ label: r.name.slice(0, 100), value: r.id })));
      const e = new EmbedBuilder().setColor(gzw.brandColor).setTitle(interaction.options.getString('tieu-de'))
        .setDescription(`Chọn role để **bật/tắt**:\n${unique.map((r) => `• ${r.name}`).join('\n')}`);
      await interaction.channel.send({ embeds: [e], components: [new ActionRowBuilder().addComponents(menu)] });
      audit(guild.id, interaction.user.id, 'rolemenu.create', interaction.channel.id, unique.map((r) => r.name).join(', '));
      return interaction.reply({ content: '✅ Đã gửi role menu.', flags: MessageFlags.Ephemeral });
    }
  }
};
