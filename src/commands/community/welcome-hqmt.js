'use strict';

const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const db = require('../../database/db');
const {
  DEFAULT_WELCOME_CHANNEL_ID,
  DEFAULT_WELCOME_ROLE_ID,
  DEFAULT_RULES_CHANNEL_ID,
  DEFAULT_SHOP_ROLE_CHANNEL_ID,
  SERVER_INVITE_URL,
  WELCOME_OWNER_ID,
  generateMemberBanner,
  createWelcomePayload,
  createWelcomeDmPayload,
  dispatchWelcome
} = require('../../services/welcome');

module.exports = {
  group: 'Cộng đồng',
  cooldown: 5,
  data: new SlashCommandBuilder()
    .setName('welcome-hqmt')
    .setDescription('Xem trước hoặc chạy thử Auto Welcome (chỉ chủ sở hữu)')
    .setDMPermission(false)
    .addSubcommand((sub) => sub
      .setName('view')
      .setDescription('Xem trước giao diện Auto Welcome, Banner & DM chào mừng'))
    .addSubcommand((sub) => sub
      .setName('test')
      .setDescription('Chạy thử gửi Auto Welcome ra kênh & DM thật')
      .addUserOption((opt) => opt
        .setName('thanh-vien')
        .setDescription('Chọn thành viên giả lập mới vào (bỏ trống = chính bạn)'))),

  async execute(interaction) {
    if (interaction.user.id !== WELCOME_OWNER_ID) {
      const botAvatar = interaction.client?.user?.displayAvatarURL?.({ size: 256 }) || undefined;
      const deniedEmbed = new EmbedBuilder()
        .setColor(0xef4444)
        .setAuthor({ name: 'GZW Security • Quyền Truy Cập Bị Từ Chối', iconURL: botAvatar })
        .setTitle('🔒 Không Có Quyền Sử Dụng Lệnh')
        .setDescription(
          '> Lệnh `/welcome-hqmt` chỉ dành riêng cho **Chủ sở hữu hệ thống**.\n' +
          `> 👤 **Chủ sở hữu:** <@${WELCOME_OWNER_ID}>`
        )
        .setFooter({ text: 'GZW Community • Hệ thống bảo mật lệnh', iconURL: botAvatar })
        .setTimestamp();
      return interaction.reply({
        embeds: [deniedEmbed],
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] }
      });
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const sub = interaction.options.getSubcommand();
    const settings = db.prepare('SELECT welcomeChannelId, welcomeMessage, welcomeTitle FROM guild_settings WHERE guildId = ?')
      .get(interaction.guildId) || {};

    if (sub === 'view') {
      const bannerBuffer = await generateMemberBanner(interaction.member);
      const targetChannelId = settings.welcomeChannelId || DEFAULT_WELCOME_CHANNEL_ID;
      const channelPreview = createWelcomePayload(interaction.member, settings, { disablePing: true, bannerBuffer });
      const dmPreview = createWelcomeDmPayload(interaction.member, { bannerBuffer });

      const infoEmbed = new EmbedBuilder()
        .setColor(0x22c55e)
        .setTitle(`📋 Thông Tin Auto Welcome • ${interaction.guild.name}`)
        .setDescription([
          `• **Kênh chào mừng:** <#${targetChannelId}>`,
          `• **Role được ping:** <@&${DEFAULT_WELCOME_ROLE_ID}>`,
          `• **Kênh luật:** <#${DEFAULT_RULES_CHANNEL_ID}>`,
          `• **Shop Role:** <#${DEFAULT_SHOP_ROLE_CHANNEL_ID}>`,
          '• **Chọn role:** <id:customize>',
          `• **Link DM:** ${SERVER_INVITE_URL}`,
          '• **Chế độ:** Chỉ xem (tự động gửi ở kênh & DM khi có thành viên mới)'
        ].join('\n'));

      return interaction.editReply({
        content: `${channelPreview.content}\n*(Xem trước — không ping thật ở lệnh này)*`,
        embeds: [infoEmbed, ...channelPreview.embeds, ...dmPreview.embeds],
        files: channelPreview.files,
        allowedMentions: { parse: [] }
      });
    }

    const pickedUser = interaction.options.getUser('thanh-vien');
    const targetMember = pickedUser
      ? await interaction.guild.members.fetch(pickedUser.id).catch(() => null)
      : interaction.member;

    if (!targetMember) {
      return interaction.editReply('❌ Không tìm thấy thành viên này trong server.');
    }

    const res = await dispatchWelcome(targetMember, settings);
    return interaction.editReply([
      `🧪 **Kết quả chạy thử Auto Welcome cho <@${targetMember.id}>:**`,
      res.channelSent
        ? `• Kênh chào mừng (<#${res.channelId}>): ✅ Đã gửi thành công (có ping role Lễ Tân)`
        : `• Kênh chào mừng (<#${res.channelId}>): ❌ Thất bại (${res.channelError || 'thiếu quyền'})`,
      res.dmSent
        ? '• Tin nhắn DM: ✅ Đã gửi thành công'
        : '• Tin nhắn DM: ⚠️ Không gửi được (người nhận đã tắt DM hoặc là bot)'
    ].join('\n'));
  }
};
