'use strict';

const {
  SlashCommandBuilder, ChannelType, PermissionFlagsBits, MessageFlags
} = require('discord.js');
const { parseTimeStart, summarizeMessages } = require('../../services/chatSummary');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

const MAX_FETCH_BATCHES = 15; // tối đa 1.500 tin nhắn mỗi lần tóm tắt

module.exports = {
  group: 'Tiện ích',
  cooldown: 10,
  data: new SlashCommandBuilder()
    .setName('summary')
    .setDescription('Tóm tắt trò chuyện từ thời điểm bạn chọn đến lúc ghi lệnh')
    .setDMPermission(false)
    .addStringOption((opt) => opt
      .setName('thoi-gian')
      .setDescription('Mốc bắt đầu: vd 30m, 2h, 1d, 19:30, 04/12 18:00, hôm nay')
      .setRequired(true))
    .addChannelOption((opt) => opt
      .setName('kenh')
      .setDescription('Kênh cần tóm tắt (bỏ trống = kênh hiện tại)')
      .addChannelTypes(
        ChannelType.GuildText,
        ChannelType.PublicThread,
        ChannelType.PrivateThread,
        ChannelType.GuildAnnouncement,
        ChannelType.GuildVoice
      ))
    .addBooleanOption((opt) => opt
      .setName('rieng-tu')
      .setDescription('Chỉ mình bạn xem bản tóm tắt (mặc định: công khai)')),

  async execute(interaction) {
    const timeRaw = interaction.options.getString('thoi-gian', true);
    const targetChannel = interaction.options.getChannel('kenh') || interaction.channel;
    let isPrivate = interaction.options.getBoolean('rieng-tu') ?? false;

    if (!targetChannel || !targetChannel.isTextBased() || !targetChannel.messages) {
      return interaction.reply({
        content: '❌ Kênh đã chọn không hỗ trợ đọc tin nhắn.',
        flags: MessageFlags.Ephemeral
      });
    }

    const nowMs = interaction.createdTimestamp || Date.now();
    const parsed = parseTimeStart(timeRaw, nowMs);
    if (parsed.error) {
      return interaction.reply({ content: `❌ ${parsed.error}`, flags: MessageFlags.Ephemeral });
    }
    const fromMs = parsed.timestamp;

    const userPerms = targetChannel.permissionsFor(interaction.member);
    if (!userPerms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory])) {
      return interaction.reply({
        content: `❌ Bạn không có quyền xem hoặc đọc lịch sử tin nhắn trong ${targetChannel}.`,
        flags: MessageFlags.Ephemeral
      });
    }

    const me = interaction.guild.members.me || await interaction.guild.members.fetchMe().catch(() => null);
    const botPerms = me && targetChannel.permissionsFor(me);
    if (!botPerms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory])) {
      return interaction.reply({
        content: `❌ Bot thiếu quyền **Xem kênh** hoặc **Đọc lịch sử tin nhắn** trong ${targetChannel}.`,
        flags: MessageFlags.Ephemeral
      });
    }

    // Chống lộ tin nhắn kênh riêng tư nếu người dùng tóm tắt từ một kênh công khai khác
    if (targetChannel.id !== interaction.channelId) {
      const everyoneCanView = targetChannel.permissionsFor(interaction.guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel);
      if (!everyoneCanView) isPrivate = true;
    }

    await interaction.deferReply(isPrivate ? { flags: MessageFlags.Ephemeral } : undefined);

    const collected = [];
    let beforeId;
    let truncated = false;

    for (let batch = 0; batch < MAX_FETCH_BATCHES; batch++) {
      const fetchOpts = { limit: 100 };
      if (beforeId) fetchOpts.before = beforeId;

      const page = await targetChannel.messages.fetch(fetchOpts).catch(() => null);
      if (!page || page.size === 0) break;

      let reachedBoundary = false;
      for (const msg of page.values()) {
        if (msg.createdTimestamp > nowMs) continue;
        if (msg.createdTimestamp < fromMs) {
          reachedBoundary = true;
          continue;
        }
        collected.push(msg);
      }

      if (reachedBoundary || page.size < 100) break;
      beforeId = page.last()?.id;
      if (!beforeId) break;
      if (batch === MAX_FETCH_BATCHES - 1) truncated = true;
    }

    if (collected.length === 0) {
      return interaction.editReply({
        content: `ℹ️ Không tìm thấy tin nhắn nào trong ${targetChannel} từ <t:${Math.floor(fromMs / 1000)}:f> đến <t:${Math.floor(nowMs / 1000)}:T>.`
      });
    }

    const result = summarizeMessages(collected, {
      guild: interaction.guild,
      guildId: interaction.guildId,
      channelId: targetChannel.id,
      channelName: targetChannel.name,
      fromMs,
      toMs: nowMs,
      truncated
    });

    const fromSec = Math.floor(result.fromMs / 1000);
    const toSec = Math.floor(result.toMs / 1000);
    const topicLine = result.topics.length
      ? result.topics.map((t) => `\`${t}\``).join(' · ')
      : '_Chưa đủ từ khoá lặp lại để gom chủ đề_';

    const embed = gzwEmbed(interaction.client, {
      color: GZW_COLORS.primary,
      section: `Tóm Tắt Trò Chuyện • #${result.channelName}`,
      title: `📝 Bản Tin Tóm Tắt • #${result.channelName}`,
      thumbnail: true,
      description: [
        `> **📖 Tóm tắt nhanh:** ${result.narrativeText}`,
        '',
        `🏷️ **Chủ đề nổi bật:** ${topicLine}`
      ].join('\n'),
      fields: [
        { name: '🕒 Khoảng thời gian', value: `<t:${fromSec}:f> → <t:${toSec}:T>`, inline: true },
        {
          name: '📊 Tổng tin nhắn',
          value: `**${result.humanMessages}** tin${result.botMessages ? ` *(+${result.botMessages} bot)*` : ''}${result.truncated ? '\n⚠️ *Giới hạn 1.500 tin*' : ''}`,
          inline: true
        },
        { name: '👥 Thành viên', value: `**${result.participantCount}** người`, inline: true },
        { name: '🏆 Thành viên tích cực', value: result.speakersText, inline: false },
        { name: '💬 Diễn biến & nội dung chính', value: result.highlightsText, inline: false }
      ],
      footer: `Yêu cầu bởi ${interaction.user.username} • Giờ Việt Nam (UTC+7)`
    });

    if (result.questionsText) {
      embed.addFields({ name: '❓ Câu hỏi đáng chú ý', value: result.questionsText, inline: false });
    }
    if (result.extrasText) {
      embed.addFields({ name: '🔗 Liên kết & tệp đính kèm', value: result.extrasText, inline: false });
    }

    return interaction.editReply({ embeds: [embed], allowedMentions: { parse: [] } });
  }
};
