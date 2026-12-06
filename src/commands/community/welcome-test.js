const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const db = require('../../database/db');
const { WELCOME_OWNER_ID, dispatchWelcome } = require('../../services/welcome');

module.exports = {
  group: 'Cộng đồng',
  cooldown: 5,
  data: new SlashCommandBuilder()
    .setName('welcome-test')
    .setDescription('Chạy thử gửi Auto Welcome ra kênh & DM thật (chỉ chủ sở hữu)')
    .setDMPermission(false)
    .addUserOption((opt) =>
      opt.setName('thanh-vien').setDescription('Chọn thành viên giả lập mới vào (bỏ trống = chính bạn)')
    ),

  async execute(interaction) {
    if (interaction.user.id !== WELCOME_OWNER_ID) {
      return interaction.reply({
        content: '⛔ Lệnh này chỉ dành riêng cho chủ sở hữu được chỉ định (`1015763488938938388`). Bạn không có quyền chạy thử!',
        flags: MessageFlags.Ephemeral
      });
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const pickedUser = interaction.options.getUser('thanh-vien');
    const targetMember = pickedUser
      ? await interaction.guild.members.fetch(pickedUser.id).catch(() => null)
      : interaction.member;

    if (!targetMember) {
      return interaction.editReply('❌ Không tìm thấy thành viên này trong server.');
    }

    const settings = db.prepare('SELECT welcomeChannelId, welcomeMessage, welcomeTitle FROM guild_settings WHERE guildId = ?')
      .get(interaction.guildId) || {};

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
