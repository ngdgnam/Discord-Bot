'use strict';

const { SlashCommandBuilder, EmbedBuilder, ChannelType, MessageFlags } = require('discord.js');
const boosters = require('../../database/boosters');
const boosterPerks = require('../../services/boosterPerks');
const boosterFlow = require('../../services/boosterFlow');
const { fmt, coin } = require('../../services/coreUi');
const gzw = require('../../config/core');
const safety = require('../../database/safety');
const perm = require('../../services/perm');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

const ALLOWED_BOOSTER_TEST_USER_ID = '1015763488938938388';

module.exports = {
  group: 'GZW CORE (Quản trị)',
  cooldown: 2,
  ALLOWED_BOOSTER_TEST_USER_ID,
  data: new SlashCommandBuilder()
    .setName('booster-admin')
    .setDescription('Chính sách thưởng Boost, lượt chờ trao thưởng, quyền lợi & test Booster')
    .setDMPermission(false)
    .addSubcommand((s) => s.setName('policy').setDescription('Xem hoặc đặt chính sách thưởng Boost')
      .addIntegerOption((o) => o.setName('coin').setDescription('Số coin thưởng cho MỖI lượt Boost').setMinValue(0).setMaxValue(gzw.booster.maxRewardPerBoost))
      .addBooleanOption((o) => o.setName('bat').setDescription('Bật/tắt thưởng coin cho Boost')))
    .addSubcommand((s) => s.setName('pending').setDescription('Lượt Boost đã ghi nhận nhưng chưa được thưởng coin'))
    .addSubcommand((s) => s.setName('grant').setDescription('Trao thưởng cho lượt Boost đang chờ, theo chính sách hiện hành')
      .addIntegerOption((o) => o.setName('id').setDescription('ID lượt boost').setRequired(true).setMinValue(1)))
    .addSubcommand((s) => s.setName('sync').setDescription('Đồng bộ role/vật phẩm Booster cho các thành viên đang Boost (không cộng coin)'))
    .addSubcommand((s) => s.setName('test').setDescription('Gửi thử thông báo cảm ơn Boost + kiểm tra role Booster (Chỉ Chủ sở hữu)')
      .addUserOption((o) => o.setName('user').setDescription('Thành viên giả lập boost (mặc định: chính bạn)'))
      .addChannelOption((o) => o.setName('channel').setDescription('Kênh gửi thử thiệp cảm ơn (mặc định: kênh hiện tại)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
      .addBooleanOption((o) => o.setName('gan-role').setDescription('Thử gắn role Booster 1564237131109498981? (mặc định: Không)'))),

  async execute(interaction, client) {
    const gid = interaction.guild.id;
    const sub = interaction.options.getSubcommand();
    const eph = (content) => ({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

    // /booster-admin test: KHOÁ CỨNG chỉ ID 1015763488938938388 mới được dùng
    if (sub === 'test') {
      if (interaction.user.id !== ALLOWED_BOOSTER_TEST_USER_ID) {
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.danger,
            section: 'GZW Security • Truy Cập Bị Cấm',
            title: '🚫 BẠN KHÔNG CÓ QUYỀN DÙNG LỆNH BOOSTER TEST',
            description: `⛔ Chỉ duy nhất Chủ sở hữu tối cao (\`ID: ${ALLOWED_BOOSTER_TEST_USER_ID}\`) mới được phép chạy \`/booster-admin test\`.`
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      const targetUser = interaction.options.getUser('user') || interaction.user;
      const targetChannel = interaction.options.getChannel('channel') || interaction.channel;
      const shouldAddRole = interaction.options.getBoolean('gan-role') ?? false;

      let roleNote = 'Không thử gắn role';
      if (shouldAddRole) {
        const ok = await boosterFlow.assignBoosterRole(interaction.guild, targetUser.id);
        roleNote = ok
          ? `✅ Đã gắn role <@&${boosterFlow.BOOSTER_ROLE_ID}> cho <@${targetUser.id}>`
          : `⚠️ Không gắn được role <@&${boosterFlow.BOOSTER_ROLE_ID}> (kiểm tra vị trí role của Bot)`;
      }

      const payload = await boosterFlow.buildBoostThanksPayload(interaction.guild, targetUser.id, { isTest: true });
      await targetChannel.send(payload);

      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'GZW Boost • Test Thành Công',
          description: [
            `✅ Đã gửi thử thiệp cảm ơn Boost cho <@${targetUser.id}> tại <#${targetChannel.id}>!`,
            `• **Kênh Ticket Perks:** <#${boosterFlow.BOOSTER_TICKET_CHANNEL_ID}>`,
            `• **Role Booster:** ${roleNote}`
          ].join('\n')
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    const denied = perm.require(interaction, 'economy');
    if (denied) return interaction.reply({ content: denied, flags: MessageFlags.Ephemeral });

    if (sub === 'policy') {
      const coins = interaction.options.getInteger('coin');
      const on = interaction.options.getBoolean('bat');
      if (coins !== null || on !== null) {
        const r = boosters.setPolicy(gid, interaction.user.id, { coins, enabled: on });
        if (!r.ok) return interaction.reply(eph('❌ Số coin không hợp lệ.'));
        safety.audit(gid, interaction.user.id, 'booster.policy', null, `${r.policy.coins} coin/boost · ${r.policy.enabled ? 'bật' : 'tắt'}`);
      }
      const p = boosters.getPolicy(gid);
      return interaction.reply({
        embeds: [new EmbedBuilder().setColor(gzw.brandColor).setTitle('⚙️ Chính sách thưởng Boost')
          .setDescription(`Trạng thái: **${p.enabled ? 'bật' : 'tắt'}**\nThưởng: **${coin(p.coins)}** cho mỗi lượt Boost đã xác minh\nNguồn: ${p.configured ? 'admin đã đặt' : 'mặc định trong config (chưa đặt)'}`)
          .setFooter({ text: 'Mỗi sự kiện Boost chỉ được thưởng một lần. Coin đã trao không bị thu hồi khi ngừng Boost.' })],
        flags: MessageFlags.Ephemeral
      });
    }

    if (sub === 'pending') {
      const rows = boosters.listPending(gid);
      if (!rows.length) return interaction.reply(eph('Không có lượt Boost nào đang chờ trao thưởng.'));
      const embed = new EmbedBuilder().setColor(gzw.brandColor).setTitle('🔎 Boost chờ trao thưởng')
        .setDescription(rows.map((r) => `**#${r.id}** · <@${r.userId}> · <t:${Math.floor(r.createdAt / 1000)}:d>`).join('\n'));
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    }

    if (sub === 'grant') {
      const res = boosters.grantBoost(gid, interaction.options.getInteger('id'), interaction.user.id);
      if (res.ok) safety.audit(gid, interaction.user.id, 'booster.grant', res.ev.userId, `boost #${res.ev.id} · +${res.coins} coin`);
      return interaction.reply(eph(res.ok
        ? `✅ Đã cộng **${coin(res.coins)}** cho <@${res.ev.userId}>. Số dư: ${coin(res.balance)}.`
        : { notfound: '❌ Không thấy lượt boost.', done: '❌ Lượt này đã được xử lý.', self: '❌ Không thể tự trao thưởng cho lượt boost của chính mình.', policy: '❌ Chính sách thưởng đang tắt hoặc 0 coin. Hãy đặt bằng `/booster-admin policy`.' }[res.reason]));
    }

    // sync: chỉ dựa trên dữ liệu Discord (premiumSince), không tạo thưởng coin
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const members = await interaction.guild.members.fetch().catch(() => null);
    if (!members) return interaction.editReply('❌ Không tải được danh sách thành viên (cần bật SERVER MEMBERS INTENT).');
    let n = 0;
    for (const m of members.values()) {
      if (m.user.bot) continue;
      if (m.premiumSince) {
        await boosterFlow.assignBoosterRole(interaction.guild, m.id).catch(() => {});
        await boosterPerks.grantPerks(interaction.guild, m.id).catch(() => {});
        n++;
      } else if (boosters.getStatus(gid, m.id)?.active) {
        await boosterPerks.revokePerks(interaction.guild, m.id).catch(() => {});
      }
    }
    return interaction.editReply(`✅ Đã đồng bộ role <@&${boosterFlow.BOOSTER_ROLE_ID}> & quyền lợi cho **${fmt(n)}** thành viên đang Boost.`);
  }
};
