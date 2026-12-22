'use strict';

const { SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const db = require('../../database/db');
const gzw = require('../../config/core');
const safety = require('../../database/safety');

const STATUS = { OPEN: '🟡 Đang xem xét', APPROVED: '🟢 Được chấp nhận', DENIED: '🔴 Bị từ chối' };

function suggestionEmbed(s, author) {
  return new EmbedBuilder().setColor(s.status === 'APPROVED' ? 0x57f287 : s.status === 'DENIED' ? 0xed4245 : gzw.brandColor)
    .setTitle(`💡 Gợi ý #${s.id}`)
    .setDescription(s.content)
    .addFields({ name: 'Trạng thái', value: STATUS[s.status] + (s.note ? `\n${s.note}` : '') })
    .setFooter({ text: `Gửi bởi ${author}` });
}

module.exports = {
  group: 'Cộng đồng',
  cooldown: 5,
  suggestionEmbed,
  data: new SlashCommandBuilder()
    .setName('suggest')
    .setDescription('Gửi gợi ý cho server hoặc duyệt/từ chối gợi ý (Quản trị)')
    .setDMPermission(false)
    .addSubcommand((s) => s.setName('send').setDescription('Gửi một gợi ý mới cho server')
      .addStringOption((o) => o.setName('noi-dung').setDescription('Nội dung gợi ý').setRequired(true).setMinLength(10).setMaxLength(1000)))
    .addSubcommand((s) => s.setName('review').setDescription('(Quản trị) Duyệt hoặc từ chối một gợi ý theo ID')
      .addIntegerOption((o) => o.setName('id').setDescription('ID gợi ý').setRequired(true).setMinValue(1))
      .addStringOption((o) => o.setName('quyet-dinh').setDescription('Quyết định').setRequired(true)
        .addChoices({ name: '✅ Chấp nhận', value: 'APPROVED' }, { name: '❌ Từ chối', value: 'DENIED' }))
      .addStringOption((o) => o.setName('ghi-chu').setDescription('Lý do / ghi chú').setMaxLength(300))),

  async execute(interaction, client) {
    const gid = interaction.guild.id;
    const sub = interaction.options.getSubcommand(false) || 'send';

    if (sub === 'review') {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        return interaction.reply({ content: '❌ Chỉ Quản trị viên (Manage Server) mới được duyệt gợi ý.', flags: MessageFlags.Ephemeral });
      }
      const s = db.prepare('SELECT * FROM suggestions WHERE id = ? AND guildId = ?').get(interaction.options.getInteger('id', true), gid);
      if (!s) return interaction.reply({ content: '❌ Không tìm thấy gợi ý.', flags: MessageFlags.Ephemeral });
      const status = interaction.options.getString('quyet-dinh', true);
      const note = interaction.options.getString('ghi-chu');
      db.prepare('UPDATE suggestions SET status = ?, decidedBy = ?, note = ? WHERE id = ?').run(status, interaction.user.id, note, s.id);
      safety.audit(gid, interaction.user.id, `suggestion.${status.toLowerCase()}`, String(s.id), note);

      const ch = s.channelId && await client.channels.fetch(s.channelId).catch(() => null);
      const msg = ch && await ch.messages.fetch(s.messageId).catch(() => null);
      const author = await client.users.fetch(s.userId).then((u) => u.username).catch(() => s.userId);
      await msg?.edit({ embeds: [suggestionEmbed({ ...s, status, note }, author)] }).catch(() => {});
      return interaction.reply({ content: `✅ Đã cập nhật gợi ý #${s.id}: ${status === 'APPROVED' ? 'chấp nhận' : 'từ chối'}.`, flags: MessageFlags.Ephemeral });
    }

    const channel = interaction.guild.channels.cache.find((c) => c.name === gzw.community.suggestionChannelName && c.isTextBased()) || interaction.channel;
    const info = db.prepare('INSERT INTO suggestions (guildId, userId, content, createdAt) VALUES (?, ?, ?, ?)')
      .run(gid, interaction.user.id, interaction.options.getString('noi-dung', true), Date.now());
    const s = db.prepare('SELECT * FROM suggestions WHERE id = ?').get(info.lastInsertRowid);
    const msg = await channel.send({ embeds: [suggestionEmbed(s, interaction.user.username)], allowedMentions: { parse: [] } });
    await msg.react('👍').catch(() => {});
    await msg.react('👎').catch(() => {});
    db.prepare('UPDATE suggestions SET channelId = ?, messageId = ? WHERE id = ?').run(channel.id, msg.id, s.id);
    return interaction.reply({ content: `✅ Đã gửi gợi ý **#${s.id}** tới ${channel}.`, flags: MessageFlags.Ephemeral });
  }
};
