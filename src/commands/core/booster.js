'use strict';

const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const boosters = require('../../database/boosters');
const boosterPerks = require('../../services/boosterPerks');
const { coin } = require('../../services/coreUi');
const gzw = require('../../config/core');
const safety = require('../../database/safety');
const perm = require('../../services/perm');

module.exports = {
  group: 'GZW CORE',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('booster')
    .setDescription('Hệ thống Booster GZW: xem trạng thái cá nhân, chính sách thưởng & đồng bộ quyền lợi')
    .setDMPermission(false)
    .addSubcommand((s) => s.setName('status').setDescription('Xem trạng thái Booster và lịch sử thưởng Boost của bạn'))
    .addSubcommand((s) => s.setName('policy').setDescription('(Quản trị) Xem hoặc đặt chính sách thưởng Coin cho mỗi lượt Boost')
      .addIntegerOption((o) => o.setName('coin').setDescription('Số coin thưởng cho MỖI lượt Boost').setMinValue(0).setMaxValue(gzw.booster.maxRewardPerBoost))
      .addBooleanOption((o) => o.setName('bat').setDescription('Bật/tắt thưởng coin cho Boost')))
    .addSubcommand((s) => s.setName('pending').setDescription('(Quản trị) Xem lượt Boost đã ghi nhận nhưng chưa trao thưởng'))
    .addSubcommand((s) => s.setName('grant').setDescription('(Quản trị) Trao thưởng cho lượt Boost đang chờ theo ID')
      .addIntegerOption((o) => o.setName('id').setDescription('ID lượt boost').setRequired(true).setMinValue(1)))
    .addSubcommand((s) => s.setName('sync').setDescription('(Quản trị) Đồng bộ role/vật phẩm Booster cho các thành viên đang Boost')),

  async execute(interaction) {
    const gid = interaction.guild.id;
    const uid = interaction.user.id;
    const sub = interaction.options.getSubcommand(false) || 'status';
    const eph = (content) => ({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

    if (sub === 'status') {
      const rows = boosters.listUser(gid, uid);
      const st = boosters.getStatus(gid, uid);
      if (!rows.length && !st) return interaction.reply(eph('Chưa ghi nhận lượt boost nào của bạn.'));
      const lines = rows.map((r) => `<t:${Math.floor(r.createdAt / 1000)}:d> — ${r.status === 'REWARDED' ? `✅ +${coin(r.coins)}` : '🔎 chờ quản trị viên'}`);
      const perks = [
        gzw.booster.perkRoleName && `Role **${gzw.booster.perkRoleName}**`,
        ...gzw.booster.perkItems.map((i) => `${i.emoji} ${i.name}`)
      ].filter(Boolean).join(' · ');
      const embed = new EmbedBuilder().setColor(gzw.brandColor).setTitle('💜 GZW Booster')
        .setDescription(lines.length ? lines.join('\n') : 'Chưa có lượt thưởng nào.')
        .addFields({ name: 'Quyền lợi theo trạng thái Boost', value: `${st?.active ? '✅ Đang có' : '⏸️ Tạm gỡ (Boost lại để nhận lại)'}: ${perks}` })
        .setFooter({ text: 'Coin đã nhận và huy hiệu Booster Supporter được giữ lại kể cả khi ngừng Boost.' });
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    const denied = perm.require(interaction, 'economy');
    if (denied) return interaction.reply(eph(denied));

    if (sub === 'policy') {
      const coins = interaction.options.getInteger('coin');
      const on = interaction.options.getBoolean('bat');
      if (coins !== null || on !== null) {
        const r = boosters.setPolicy(gid, uid, { coins, enabled: on });
        if (!r.ok) return interaction.reply(eph('❌ Số coin không hợp lệ.'));
        safety.audit(gid, uid, 'booster.policy', null, `${r.policy.coins} coin/boost · ${r.policy.enabled ? 'bật' : 'tắt'}`);
      }
      const p = boosters.getPolicy(gid);
      return interaction.reply({
        embeds: [new EmbedBuilder().setColor(gzw.brandColor).setTitle('⚙️ Chính sách thưởng Boost')
          .setDescription(`Trạng thái: **${p.enabled ? 'bật' : 'tắt'}**\nThưởng: **${coin(p.coins)}** cho mỗi lượt Boost đã xác minh\nNguồn: ${p.configured ? 'admin đã đặt' : 'mặc định trong config'}`)],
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
      const res = boosters.grantBoost(gid, interaction.options.getInteger('id', true), uid);
      if (res.ok) safety.audit(gid, uid, 'booster.grant', res.ev.userId, `boost #${res.ev.id} · +${res.coins} coin`);
      return interaction.reply(eph(res.ok
        ? `✅ Đã cộng **${coin(res.coins)}** cho <@${res.ev.userId}>. Số dư: ${coin(res.balance)}.`
        : { notfound: '❌ Không thấy lượt boost.', done: '❌ Lượt này đã được xử lý.', self: '❌ Không thể tự trao thưởng cho chính mình.', policy: '❌ Chính sách thưởng đang tắt hoặc 0 coin. Đặt bằng `/booster policy`.' }[res.reason]));
    }

    // sync
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      const res = await boosterPerks.syncGuild(interaction.guild);
      return interaction.editReply(`✅ Đã đồng bộ Booster: kích hoạt **${res.activated || 0}**, gỡ **${res.deactivated || 0}**.`);
    } catch (err) {
      return interaction.editReply(`❌ Lỗi đồng bộ Booster: ${err.message}`);
    }
  }
};
