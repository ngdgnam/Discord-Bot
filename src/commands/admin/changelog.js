'use strict';

const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  MessageFlags
} = require('discord.js');
const {
  getUpdateChannelId,
  setUpdateChannelId,
  getLatestRelease,
  loadChangelog,
  getHistory,
  formatVnDate,
  buildUpdatePayload,
  publishUpdate
} = require('../../services/updateAnnouncer');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

module.exports = {
  group: 'Quản trị',
  cooldown: 5,
  data: new SlashCommandBuilder()
    .setName('changelog')
    .setDescription('Quản lý & đăng thông báo cập nhật hệ thống GZW')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((sub) =>
      sub
        .setName('post')
        .setDescription('Đăng một thông báo cập nhật mới đẹp mắt lên kênh cập nhật')
        .addStringOption((opt) =>
          opt.setName('version').setDescription('Phiên bản (vd: v2.4.1)').setRequired(true).setMaxLength(20)
        )
        .addStringOption((opt) =>
          opt.setName('title').setDescription('Tiêu đề ngắn gọn cho bản cập nhật').setRequired(true).setMaxLength(100)
        )
        .addStringOption((opt) =>
          opt
            .setName('type')
            .setDescription('Loại bản cập nhật')
            .addChoices(
              { name: '🌌 Bản cập nhật lớn (Major)', value: 'major' },
              { name: '✨ Tính năng mới (Feature)', value: 'feature' },
              { name: '🛠️ Bản vá & sửa lỗi (Fix)', value: 'fix' },
              { name: '⚙️ Tối ưu hệ thống (Maintenance)', value: 'maintenance' }
            )
        )
        .addStringOption((opt) =>
          opt.setName('summary').setDescription('Lời mở đầu ngắn gọn (tuỳ chọn)').setMaxLength(400)
        )
        .addStringOption((opt) =>
          opt.setName('added').setDescription('Tính năng mới (ngăn cách nhiều ý bằng dấu ;)').setMaxLength(900)
        )
        .addStringOption((opt) =>
          opt.setName('improved').setDescription('Cải thiện & tối ưu (ngăn cách bằng dấu ;)').setMaxLength(900)
        )
        .addStringOption((opt) =>
          opt.setName('fixed').setDescription('Lỗi đã sửa (ngăn cách bằng dấu ;)').setMaxLength(900)
        )
        .addStringOption((opt) =>
          opt.setName('note').setDescription('Ghi chú cuối bài (tuỳ chọn)').setMaxLength(350)
        )
        .addStringOption((opt) =>
          opt
            .setName('ping')
            .setDescription('Tag thông báo kèm theo')
            .addChoices(
              { name: 'Không ping', value: 'none' },
              { name: '@here', value: '@here' },
              { name: '@everyone', value: '@everyone' }
            )
        )
        .addRoleOption((opt) =>
          opt.setName('ping_role').setDescription('Hoặc ping một role cụ thể (tuỳ chọn)')
        )
        .addChannelOption((opt) =>
          opt
            .setName('channel')
            .setDescription('Gửi tới kênh khác (bỏ trống để gửi về kênh cập nhật mặc định)')
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('latest')
        .setDescription('Xem trước hoặc gửi lại bản cập nhật mới nhất')
        .addBooleanOption((opt) =>
          opt.setName('publish').setDescription('Chọn True để đẩy thẳng ra kênh thông báo cập nhật')
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('channel')
        .setDescription('Xem hoặc đổi kênh nhận thông báo cập nhật tự động')
        .addChannelOption((opt) =>
          opt
            .setName('target')
            .setDescription('Kênh mới để nhận thông báo cập nhật (bỏ trống để xem kênh hiện tại)')
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
        )
    )
    .addSubcommand((sub) =>
      sub.setName('history').setDescription('Xem lịch sử các bản cập nhật gần đây')
    ),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();

    if (sub === 'channel') {
      const target = interaction.options.getChannel('target');
      if (!target) {
        const curId = getUpdateChannelId();
        return interaction.reply({
          content: `📢 Kênh thông báo cập nhật hiện tại: <#${curId}> (\`${curId}\`).`,
          flags: MessageFlags.Ephemeral
        });
      }
      setUpdateChannelId(target.id);
      return interaction.reply({
        content: `✅ Đã đổi kênh thông báo cập nhật sang ${target} (\`${target.id}\`).`,
        flags: MessageFlags.Ephemeral
      });
    }

    if (sub === 'history') {
      const history = getHistory();
      const catalog = loadChangelog();
      const merged = history.length ? history : catalog;
      const lines = merged.slice(0, 10).map((item, idx) =>
        `\`${idx + 1}.\` **${item.version || item.id}** — ${item.title} *(${item.date || '—'})*`
      );
      const embed = gzwEmbed(interaction.client, {
        color: GZW_COLORS.primary,
        section: 'Lịch sử cập nhật',
        title: '📋 Các phiên bản GZW gần đây',
        description: lines.length ? lines.join('\n') : 'Chưa có bản cập nhật nào được ghi nhận.',
        footer: `Kênh nhận tin: #${getUpdateChannelId()}`
      });
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    if (sub === 'latest') {
      const latest = getLatestRelease();
      if (!latest) {
        return interaction.reply({
          content: '⚠️ Chưa có bản cập nhật nào trong danh sách phát hành.',
          flags: MessageFlags.Ephemeral
        });
      }
      const shouldPublish = interaction.options.getBoolean('publish') === true;
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      if (!shouldPublish) {
        const preview = buildUpdatePayload(interaction.client, latest);
        return interaction.editReply({
          content: `👀 **Bản xem trước (${latest.version})** — kênh mặc định: <#${getUpdateChannelId()}>`,
          ...preview
        });
      }

      const res = await publishUpdate(interaction.client, latest, { markAsLatest: true });
      if (!res.ok) {
        return interaction.editReply(`❌ Không gửi được vào kênh \`${res.channelId}\`. Hãy kiểm tra lại quyền gửi tin nhắn & gửi ảnh của bot.`);
      }
      return interaction.editReply(`✅ Đã đăng thông báo **${latest.version}** tại <#${res.channelId}>: ${res.messageUrl}`);
    }

    if (sub === 'post') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const version = interaction.options.getString('version', true).trim();
      const title = interaction.options.getString('title', true).trim();
      const type = interaction.options.getString('type') || 'feature';
      const summary = interaction.options.getString('summary') || '';
      const added = interaction.options.getString('added') || '';
      const improved = interaction.options.getString('improved') || '';
      const fixed = interaction.options.getString('fixed') || '';
      const note = interaction.options.getString('note') || '';
      const rawPing = interaction.options.getString('ping') || 'none';
      const pingOpt = rawPing === 'none' ? '' : rawPing;
      const pingRole = interaction.options.getRole('ping_role');
      const targetChannel = interaction.options.getChannel('channel');

      if (!added && !improved && !fixed && !summary) {
        return interaction.editReply('⚠️ Hãy nhập ít nhất một nội dung (`summary`, `added`, `improved` hoặc `fixed`).');
      }

      const ping = [pingOpt, pingRole ? `<@&${pingRole.id}>` : ''].filter(Boolean).join(' ');
      const release = {
        id: `manual-${version}-${Date.now()}`,
        version,
        type,
        date: formatVnDate(),
        title,
        summary,
        added,
        improved,
        fixed,
        note,
        author: interaction.member?.displayName || interaction.user.username || 'HQMT • GZW Team'
      };

      const res = await publishUpdate(interaction.client, release, {
        channelId: targetChannel?.id || null,
        ping,
        markAsLatest: false
      });

      if (!res.ok) {
        return interaction.editReply(`❌ Không tìm thấy hoặc không có quyền gửi vào kênh \`${res.channelId}\`.`);
      }

      return interaction.editReply(`✅ Đã đăng thông báo cập nhật **${version}** tại <#${res.channelId}>!\n🔗 ${res.messageUrl}`);
    }
  }
};
