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
  createWelcomeDmPayload
} = require('../../services/welcome');

module.exports = {
  group: 'Cộng đồng',
  cooldown: 5,
  data: new SlashCommandBuilder()
    .setName('welcome-view')
    .setDescription('Xem trước giao diện Auto Welcome, Banner & DM chào mừng (chỉ chủ sở hữu)')
    .setDMPermission(false),

  async execute(interaction) {
    if (interaction.user.id !== WELCOME_OWNER_ID) {
      return interaction.reply({
        content: '⛔ Lệnh này chỉ dành riêng cho chủ sở hữu được chỉ định (`1015763488938938388`). Bạn không có quyền sử dụng!',
        flags: MessageFlags.Ephemeral
      });
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const settings = db.prepare('SELECT welcomeChannelId, welcomeMessage, welcomeTitle FROM guild_settings WHERE guildId = ?')
      .get(interaction.guildId) || {};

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
};
