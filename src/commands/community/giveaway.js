'use strict';

const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } = require('discord.js');
const db = require('../../database/db');
const gzw = require('../../config/core');
const gw = require('../../services/giveaways');
const safety = require('../../database/safety');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

const UNIT = { s: 1000, m: 60000, h: 3600000, d: 86400000 };
const parseDuration = (txt) => {
  const m = /^(\d+)([smhd])$/i.exec(String(txt || '').trim());
  return m ? Number(m[1]) * UNIT[m[2].toLowerCase()] : null;
};

function findGiveaway(gid, id, messageId) {
  if (id) return db.prepare('SELECT * FROM giveaways WHERE id = ? AND guildId = ?').get(id, gid) || null;
  if (messageId) return db.prepare('SELECT * FROM giveaways WHERE messageId = ? AND guildId = ?').get(String(messageId).trim(), gid) || null;
  return null;
}

module.exports = {
  group: 'Cộng đồng',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('giveaway')
    .setDescription('Hệ thống Giveaway GZW (tạo, kết thúc, reroll, huỷ & danh sách)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((s) => s.setName('start').setDescription('Bắt đầu một Giveaway mới phong cách GZW')
      .addStringOption((o) => o.setName('phan-thuong').setDescription('Phần thưởng Giveaway').setRequired(true).setMaxLength(120))
      .addStringOption((o) => o.setName('thoi-gian').setDescription('Thời lượng (vd: 30s, 10m, 2h, 7d)').setRequired(true))
      .addIntegerOption((o) => o.setName('so-nguoi-thang').setDescription('Số người thắng (mặc định 1)').setMinValue(1).setMaxValue(gzw.community.maxWinners))
      .addChannelOption((o) => o.setName('kenh').setDescription('Kênh đăng Giveaway (bỏ trống = kênh hiện tại)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)))
    .addSubcommand((s) => s.setName('end').setDescription('Kết thúc sớm một Giveaway (theo ID hoặc Message ID)')
      .addIntegerOption((o) => o.setName('id').setDescription('ID Giveaway').setMinValue(1))
      .addStringOption((o) => o.setName('message-id').setDescription('Hoặc nhập Message ID của tin Giveaway')))
    .addSubcommand((s) => s.setName('reroll').setDescription('Bốc thăm lại người thắng mới (theo ID hoặc Message ID)')
      .addIntegerOption((o) => o.setName('id').setDescription('ID Giveaway').setMinValue(1))
      .addStringOption((o) => o.setName('message-id').setDescription('Hoặc nhập Message ID của tin Giveaway')))
    .addSubcommand((s) => s.setName('cancel').setDescription('Huỷ Giveaway đang chạy (theo ID hoặc Message ID)')
      .addIntegerOption((o) => o.setName('id').setDescription('ID Giveaway').setMinValue(1))
      .addStringOption((o) => o.setName('message-id').setDescription('Hoặc nhập Message ID của tin Giveaway')))
    .addSubcommand((s) => s.setName('list').setDescription('Xem danh sách các Giveaway đang chạy trong server')),

  async execute(interaction, client) {
    const gid = interaction.guild.id;
    const sub = interaction.options.getSubcommand();
    const eph = (content) => interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

    if (sub === 'start') {
      const ms = parseDuration(interaction.options.getString('thoi-gian'));
      if (!ms || ms < 10_000 || ms > gzw.community.maxGiveawayDays * 86400000) {
        return eph(`❌ Thời gian không hợp lệ (từ \`10s\` đến \`${gzw.community.maxGiveawayDays}d\`, ví dụ \`30m\`, \`2h\`, \`7d\`).`);
      }
      const targetChannel = interaction.options.getChannel('kenh') || interaction.channel;
      const prize = interaction.options.getString('phan-thuong', true).trim();
      const winners = interaction.options.getInteger('so-nguoi-thang') ?? 1;

      const info = db.prepare('INSERT INTO giveaways (guildId, channelId, prize, winners, hostId, endsAt, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(gid, targetChannel.id, prize, winners, interaction.user.id, Date.now() + ms, Date.now());
      const g = db.prepare('SELECT * FROM giveaways WHERE id = ?').get(info.lastInsertRowid);
      const payload = gw.buildMessage(g, false, { client, guild: interaction.guild });

      let msg;
      if (targetChannel.id === interaction.channelId) {
        await interaction.reply(payload);
        msg = await interaction.fetchReply();
      } else {
        msg = await targetChannel.send(payload);
        await eph(`✅ Đã tạo Giveaway **#${g.id}** (\`${g.prize}\`) tại <#${targetChannel.id}>!`);
      }
      if (msg?.id) {
        db.prepare('UPDATE giveaways SET messageId = ? WHERE id = ?').run(msg.id, g.id);
      }
      gw.triggerGiveawayBackup();
      safety.audit(gid, interaction.user.id, 'giveaway.start', String(g.id), g.prize);
      return;
    }

    if (sub === 'list') {
      const rows = db.prepare("SELECT * FROM giveaways WHERE guildId = ? AND status = 'RUNNING' ORDER BY endsAt LIMIT 15").all(gid);
      if (!rows.length) return eph('ℹ️ Không có Giveaway nào đang chạy trong server.');
      const embed = gzwEmbed(client, {
        color: GZW_COLORS.primary,
        section: 'GZW Giveaway • Đang Diễn Ra',
        title: `🎉 Danh Sách Giveaway (${rows.length})`,
        description: rows.map((r) => `**#${r.id}** · **${r.prize}** · kết thúc <t:${Math.floor(r.endsAt / 1000)}:R> · \`${gw.entryCount(r.id)}\` người tham gia · <#${r.channelId}>`).join('\n')
      });
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    const idOpt = interaction.options.getInteger('id');
    const msgIdOpt = interaction.options.getString('message-id');
    if (!idOpt && !msgIdOpt) return eph('⚠️ Vui lòng cung cấp `id` hoặc `message-id` của Giveaway.');

    const g = findGiveaway(gid, idOpt, msgIdOpt);
    if (!g) return eph('❌ Không tìm thấy Giveaway tương ứng trong server này.');

    if (sub === 'end') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const r = await gw.endGiveaway(client, g.id);
      safety.audit(gid, interaction.user.id, 'giveaway.end', String(g.id), null);
      return interaction.editReply(r ? `✅ Đã kết thúc Giveaway **#${g.id}**.` : '❌ Giveaway này không còn chạy.');
    }

    if (sub === 'cancel') {
      const ok = db.prepare("UPDATE giveaways SET status = 'CANCELLED' WHERE id = ? AND status = 'RUNNING'").run(g.id).changes;
      if (ok) {
        const ch = await client.channels.fetch(g.channelId).catch(() => null);
        const msg = ch && g.messageId ? await ch.messages.fetch(g.messageId).catch(() => null) : null;
        await msg?.edit({ content: '⛔ **__Giveaway đã bị huỷ__**', components: [] }).catch(() => {});
        gw.triggerGiveawayBackup();
        safety.audit(gid, interaction.user.id, 'giveaway.cancel', String(g.id), null);
      }
      return eph(ok ? `✅ Đã huỷ Giveaway **#${g.id}**.` : '❌ Giveaway này không còn chạy.');
    }

    if (sub === 'reroll') {
      if (g.status !== 'ENDED') return eph('❌ Chỉ bốc thăm lại được Giveaway đã kết thúc.');
      const old = g.winnerIds ? JSON.parse(g.winnerIds) : [];
      const pool = db.prepare('SELECT userId FROM giveaway_entries WHERE giveawayId = ?').all(g.id).map((r) => r.userId).filter((u) => !old.includes(u));
      const winners = gw.pickWinners(pool, g.winners);
      if (!winners.length) return eph('❌ Không còn người tham gia nào khác để bốc thăm lại.');
      db.prepare('UPDATE giveaways SET winnerIds = ? WHERE id = ?').run(JSON.stringify(winners), g.id);
      g.winnerIds = JSON.stringify(winners);
      gw.triggerGiveawayBackup();
      const { msg } = await gw.refreshMessage(client, g, true).catch(() => ({ msg: null }));
      const messageUrl = msg?.url || (g.messageId ? `https://discord.com/channels/${gid}/${g.channelId}/${g.messageId}` : null);
      const totalEntries = gw.entryCount(g.id);
      await gw.notifyWinnersByDm(client, interaction.guild, g, winners, {
        messageUrl,
        totalEntries,
        isReroll: true
      }).catch(() => {});
      safety.audit(gid, interaction.user.id, 'giveaway.reroll', String(g.id), winners.join(','));
      return interaction.reply(gw.buildWinnerAnnouncementPayload(client, interaction.guild, g, winners, {
        messageUrl,
        totalEntries,
        isReroll: true
      }));
    }
  }
};
