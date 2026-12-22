'use strict';

const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

module.exports = {
  group: 'Quản trị',
  cooldown: 5,
  data: new SlashCommandBuilder()
    .setName('clear')
    .setDescription('Xoá hàng loạt tin nhắn trong kênh (hỗ trợ lọc theo nội dung, bot, embed & user)')
    .addIntegerOption((opt) => opt
      .setName('amount')
      .setDescription('Số lượng tin nhắn cần xoá (1-100)')
      .setRequired(true)
      .setMinValue(1)
      .setMaxValue(100))
    .addStringOption((opt) => opt
      .setName('contains')
      .setDescription('Chỉ xoá các tin nhắn có chứa từ khoá này (không phân biệt hoa/thường)')
      .setMaxLength(150))
    .addBooleanOption((opt) => opt
      .setName('bots')
      .setDescription('Chỉ xoá tin nhắn do Bot gửi?'))
    .addBooleanOption((opt) => opt
      .setName('embeds')
      .setDescription('Chỉ xoá tin nhắn có chứa Embed?'))
    .addUserOption((opt) => opt
      .setName('user')
      .setDescription('Chỉ xoá tin nhắn của thành viên này'))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .setDMPermission(false),

  async execute(interaction, client) {
    const amount = interaction.options.getInteger('amount', true);
    const contains = (interaction.options.getString('contains') || '').trim();
    const botsOnly = interaction.options.getBoolean('bots') ?? false;
    const embedsOnly = interaction.options.getBoolean('embeds') ?? false;
    const user = interaction.options.getUser('user');

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const hasFilter = Boolean(contains || botsOnly || embedsOnly || user);
    const fetchLimit = hasFilter ? 100 : amount;
    const fetched = await interaction.channel.messages.fetch({ limit: fetchLimit }).catch(() => null);
    if (!fetched) {
      return interaction.editReply('❌ Không thể đọc lịch sử tin nhắn trong kênh này.');
    }

    const needle = contains.toLowerCase();
    const fourteenDaysAgo = Date.now() - 14 * 24 * 60 * 60_000;

    const matched = [];
    for (const msg of fetched.values()) {
      if (msg.createdTimestamp <= fourteenDaysAgo) continue;
      if (user && msg.author?.id !== user.id) continue;
      if (botsOnly && !msg.author?.bot) continue;
      if (embedsOnly && (!msg.embeds || msg.embeds.length === 0)) continue;
      if (needle) {
        const text = (msg.content || '').toLowerCase();
        const embedText = (msg.embeds || [])
          .map((e) => `${e.title || ''} ${e.description || ''}`.toLowerCase())
          .join(' ');
        if (!text.includes(needle) && !embedText.includes(needle)) continue;
      }
      matched.push(msg);
      if (matched.length >= amount) break;
    }

    if (!matched.length) {
      return interaction.editReply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.warning,
          section: 'GZW Moderation • Clear / Purge',
          description: 'ℹ️ Không tìm thấy tin nhắn nào (dưới 14 ngày) khớp với bộ lọc bạn chọn.'
        })]
      });
    }

    const deleted = await interaction.channel.bulkDelete(matched, true).catch(() => null);
    if (!deleted) {
      return interaction.editReply('❌ Không thể xoá tin nhắn (kiểm tra quyền **Manage Messages** của bot hoặc tin nhắn cũ hơn 14 ngày).');
    }

    const filterTags = [];
    if (user) filterTags.push(`👤 <@${user.id}>`);
    if (botsOnly) filterTags.push('🤖 Chỉ Bot');
    if (embedsOnly) filterTags.push('🎴 Chỉ Embed');
    if (contains) filterTags.push(`🔎 Chứa \`${contains}\``);

    return interaction.editReply({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.success,
        section: 'GZW Moderation • Clear / Purge',
        description: [
          `🧹 Đã xoá thành công **\`${deleted.size}\` tin nhắn** tại <#${interaction.channelId}>!`,
          filterTags.length ? `> 🎯 **Bộ lọc:** ${filterTags.join(' · ')}` : null
        ].filter(Boolean).join('\n')
      })]
    });
  }
};
