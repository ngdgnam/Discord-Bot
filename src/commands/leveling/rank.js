'use strict';

const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const db = require('../../database/db');
const eco = require('../../database/economy');
const gzw = require('../../config/core');
const { currentPeriodKey, voicePeriodLeaderboard } = require('../../database/activity');
const { getUser, xpForNextLevel, getRank } = require('../../database/levels');
const ak = require('../../services/arcaneKoya');
const { isSuper } = require('../../services/superAdmin');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

function progressBar(cur, max, len = 14) {
  const ratio = max > 0 ? Math.max(0, Math.min(1, cur / max)) : 0;
  const filled = Math.round(ratio * len);
  return `${'█'.repeat(filled)}${'░'.repeat(Math.max(0, len - filled))} \`${Math.round(ratio * 100)}%\``;
}

function isXpAdmin(interaction) {
  if (isSuper(interaction.user.id)) return true;
  if (interaction.guild?.ownerId === interaction.user.id) return true;
  return Boolean(
    interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
    || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)
  );
}

module.exports = {
  group: 'Leveling',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('rank')
    .setDescription('Hệ thống Cấp Độ, Thẻ Rank Card, Bảng Xếp Hạng & Quản Trị XP GZW')
    .setDMPermission(false)
    .addSubcommand((s) => s.setName('view').setDescription('Xem cấp độ, XP & Rank Card cá nhân của bạn hoặc thành viên')
      .addUserOption((opt) => opt.setName('user').setDescription('Thành viên muốn xem')))
    .addSubcommand((s) => s.setName('card').setDescription('Tuỳ chỉnh màu sắc, khẩu hiệu (bio) & ảnh nền cho Rank Card của bạn')
      .addStringOption((o) => o.setName('mau').setDescription('Mã màu HEX (vd: #A78BFA, #FF6B9D)').setMaxLength(16))
      .addStringOption((o) => o.setName('bio').setDescription('Khẩu hiệu hiển thị trên thẻ (nhập "off" để xoá)').setMaxLength(140))
      .addStringOption((o) => o.setName('banner').setDescription('Link ảnh nền thẻ Rank (nhập "off" để gỡ)').setMaxLength(400)))
    .addSubcommand((s) => s.setName('xp-add').setDescription('(Quản trị) Cộng thêm XP cho một thành viên')
      .addUserOption((o) => o.setName('user').setDescription('Thành viên').setRequired(true))
      .addIntegerOption((o) => o.setName('so-xp').setDescription('Số XP cộng thêm').setRequired(true).setMinValue(1).setMaxValue(1000000)))
    .addSubcommand((s) => s.setName('xp-remove').setDescription('(Quản trị) Trừ bớt XP của một thành viên')
      .addUserOption((o) => o.setName('user').setDescription('Thành viên').setRequired(true))
      .addIntegerOption((o) => o.setName('so-xp').setDescription('Số XP muốn trừ').setRequired(true).setMinValue(1).setMaxValue(1000000)))
    .addSubcommand((s) => s.setName('xp-set').setDescription('(Quản trị) Đặt số XP hiện tại của thành viên')
      .addUserOption((o) => o.setName('user').setDescription('Thành viên').setRequired(true))
      .addIntegerOption((o) => o.setName('so-xp').setDescription('Số XP mới').setRequired(true).setMinValue(0).setMaxValue(1000000)))
    .addSubcommand((s) => s.setName('level-set').setDescription('(Quản trị) Đặt cấp độ (Level) trực tiếp cho thành viên')
      .addUserOption((o) => o.setName('user').setDescription('Thành viên').setRequired(true))
      .addIntegerOption((o) => o.setName('cap').setDescription('Cấp độ mới (0 – 1000)').setRequired(true).setMinValue(0).setMaxValue(1000)))
    .addSubcommand((s) => s.setName('reset').setDescription('(Quản trị) Reset XP/Level của một thành viên hoặc toàn bộ server')
      .addStringOption((o) => o.setName('pham-vi').setDescription('Chọn phạm vi reset').setRequired(true).addChoices(
        { name: '👤 Reset 1 thành viên', value: 'member' },
        { name: '🌐 Reset toàn bộ server', value: 'server' }
      ))
      .addUserOption((o) => o.setName('user').setDescription('Thành viên cần reset (khi chọn Reset 1 thành viên)')))
    .addSubcommand((s) => s.setName('top').setDescription('Xem Bảng Xếp Hạng Server (Level, GZW Coin, Chat, Voice)')
      .addStringOption((o) => o.setName('loai').setDescription('Loại bảng xếp hạng (mặc định: Level)').addChoices(
        { name: '⭐ Level', value: 'level' },
        { name: '🪙 GZW Coin', value: 'coin' },
        { name: '💬 Chat', value: 'chat' },
        { name: '🎙️ Voice', value: 'voice' }
      ))
      .addStringOption((o) => o.setName('ky').setDescription('Kỳ thống kê cho Chat/Voice (mặc định: Tổng)').addChoices(
        { name: '🌐 Tổng', value: 'all' },
        { name: '📅 Hôm nay', value: 'day' },
        { name: '🗓️ Tuần này', value: 'week' }
      ))),

  async execute(interaction, client) {
    const gid = interaction.guild.id;
    const sub = interaction.options.getSubcommand(false) || 'view';

    if (sub === 'top') {
      const type = interaction.options.getString('loai') || 'level';
      const period = interaction.options.getString('ky') || 'all';
      const periodLabel = { all: 'Tổng', day: 'Hôm nay', week: 'Tuần này' }[period] || 'Tổng';
      const medals = ['🥇', '🥈', '🥉'];
      let lines = [];

      if (type === 'coin') {
        const rows = eco.topBalances(gid, 10);
        lines = rows.map((r, i) => `${medals[i] || `**${i + 1}.**`} <@${r.userId}> — **${r.balance.toLocaleString('vi-VN')}** ${gzw.currency.emoji}`);
      } else if (type === 'chat') {
        const rows = period === 'all'
          ? db.prepare('SELECT userId, messageCount FROM chat_activity WHERE guildId = ? ORDER BY messageCount DESC LIMIT 10').all(gid)
          : db.prepare('SELECT userId, messageCount FROM chat_activity_periods WHERE guildId = ? AND periodType = ? AND periodKey = ? ORDER BY messageCount DESC LIMIT 10')
            .all(gid, period, currentPeriodKey(period));
        lines = rows.map((r, i) => `${medals[i] || `**${i + 1}.**`} <@${r.userId}> — **${r.messageCount.toLocaleString('vi-VN')}** tin nhắn`);
      } else if (type === 'voice') {
        const now = Date.now();
        const rows = period === 'all'
          ? db.prepare(`SELECT userId, SUM(milliseconds) AS totalMs FROM (
              SELECT userId, totalMs AS milliseconds FROM voice_totals WHERE guildId = ?
              UNION ALL
              SELECT userId, MAX(0, ? - joinedAt) AS milliseconds FROM voice_sessions WHERE guildId = ?
            ) GROUP BY userId ORDER BY totalMs DESC LIMIT 10`).all(gid, now, gid)
          : voicePeriodLeaderboard(gid, period, currentPeriodKey(period), now);
        lines = rows.map((r, i) => `${medals[i] || `**${i + 1}.**`} <@${r.userId}> — **${(r.totalMs / 3600000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} giờ**`);
      } else {
        const rows = db.prepare('SELECT * FROM levels WHERE guildId = ? ORDER BY level DESC, xp DESC LIMIT 10').all(gid);
        lines = rows.map((r, i) => `${medals[i] || `**${i + 1}.**`} <@${r.userId}> — **Level ${r.level}** (\`${r.xp} XP\`)`);
      }

      const titleMap = { level: '⭐ Top 10 Level', coin: '🪙 Top 10 GZW Coin', chat: `💬 Top 10 Chat (${periodLabel})`, voice: `🎙️ Top 10 Voice (${periodLabel})` };
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: 'GZW Leaderboard • Bảng Xếp Hạng',
          title: `${titleMap[type]} — ${interaction.guild.name}`,
          description: lines.length ? lines.join('\n') : '*Chưa có dữ liệu bảng xếp hạng cho mục này.*'
        })],
        allowedMentions: { parse: [] }
      });
    }

    if (sub === 'view') {
      const target = interaction.options.getUser('user') || interaction.user;
      const user = getUser(gid, target.id);
      const rank = getRank(gid, target.id);
      const needed = xpForNextLevel(user.level);
      const card = ak.getRankCard(gid, target.id);
      const colorInt = card.accentColor ? parseInt(card.accentColor.replace('#', ''), 16) : GZW_COLORS.primary;

      const embed = gzwEmbed(client, {
        color: Number.isFinite(colorInt) ? colorInt : GZW_COLORS.primary,
        section: 'GZW Leveling • Rank Card',
        title: `📊 Rank Card — ${target.globalName || target.username}`,
        thumbnail: target.displayAvatarURL({ size: 256 }),
        image: card.bannerUrl && /^https?:\/\//i.test(card.bannerUrl) ? card.bannerUrl : undefined,
        description: [
          card.bio ? `> *“${card.bio}”*\n` : null,
          `📈 **Tiến độ lên cấp ${user.level + 1}:**`,
          progressBar(user.xp, needed)
        ].filter(Boolean).join('\n'),
        fields: [
          { name: '🏆 Xếp hạng', value: `\`#${rank || 1}\``, inline: true },
          { name: '⭐ Cấp độ', value: `\`Level ${user.level}\``, inline: true },
          { name: '✨ Kinh nghiệm', value: `\`${user.xp.toLocaleString('vi-VN')} / ${needed.toLocaleString('vi-VN')} XP\``, inline: true }
        ],
        footer: 'Tuỳ chỉnh thẻ Rank của bạn bằng /rank card'
      });
      return interaction.reply({ embeds: [embed] });
    }

    if (sub === 'card') {
      const mau = interaction.options.getString('mau');
      const bio = interaction.options.getString('bio');
      const banner = interaction.options.getString('banner');
      if (mau && !ak.parseHex(mau)) {
        return interaction.reply({ content: '❌ Mã màu HEX không hợp lệ (ví dụ đúng: `#A78BFA`).', flags: MessageFlags.Ephemeral });
      }
      if (banner && banner !== 'off' && !/^https?:\/\//i.test(banner)) {
        return interaction.reply({ content: '❌ Link ảnh nền phải bắt đầu bằng `http://` hoặc `https://` (hoặc nhập `off` để gỡ).', flags: MessageFlags.Ephemeral });
      }
      const saved = ak.saveRankCard(gid, interaction.user.id, {
        accentColor: mau ?? undefined,
        bio: bio ?? undefined,
        bannerUrl: banner ?? undefined
      });
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: parseInt(saved.accentColor.replace('#', ''), 16) || GZW_COLORS.success,
          section: 'GZW Leveling • Đã Cập Nhật Rank Card',
          description: [
            `✅ Đã lưu cài đặt **Rank Card** của bạn!`,
            `> 🎨 **Màu chủ đạo:** \`${saved.accentColor}\``,
            `> 📝 **Bio:** ${saved.bio ? `*${saved.bio}*` : '`Chưa đặt`'}`,
            `> 🖼️ **Banner:** ${saved.bannerUrl ? `[Đã gắn ảnh](${saved.bannerUrl})` : '`Không có`'}`
          ].join('\n')
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    // Các lệnh quản trị XP
    if (!isXpAdmin(interaction)) {
      return interaction.reply({ content: '❌ Chỉ Quản trị viên (Manage Server) mới được chỉnh sửa XP/Level.', flags: MessageFlags.Ephemeral });
    }

    if (sub === 'xp-add') {
      const target = interaction.options.getUser('user', true);
      const amt = interaction.options.getInteger('so-xp', true);
      const r = ak.addXpAdmin(gid, target.id, amt);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'GZW XP Manager',
          description: `✅ Đã cộng **+${amt.toLocaleString('vi-VN')} XP** cho <@${target.id}> → hiện tại: **Level ${r.level}** (\`${r.xp} XP\`).`
        })]
      });
    }

    if (sub === 'xp-remove') {
      const target = interaction.options.getUser('user', true);
      const amt = interaction.options.getInteger('so-xp', true);
      const r = ak.removeXpAdmin(gid, target.id, amt);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.warning,
          section: 'GZW XP Manager',
          description: `✅ Đã trừ **-${amt.toLocaleString('vi-VN')} XP** của <@${target.id}> → hiện tại: **Level ${r.level}** (\`${r.xp} XP\`).`
        })]
      });
    }

    if (sub === 'xp-set') {
      const target = interaction.options.getUser('user', true);
      const val = interaction.options.getInteger('so-xp', true);
      const r = ak.setXpAdmin(gid, target.id, val);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.info,
          section: 'GZW XP Manager',
          description: `✅ Đã đặt XP của <@${target.id}> → **Level ${r.level}** (\`${r.xp} XP\`).`
        })]
      });
    }

    if (sub === 'level-set') {
      const target = interaction.options.getUser('user', true);
      const lv = interaction.options.getInteger('cap', true);
      const r = ak.setLevelAdmin(gid, target.id, lv);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.info,
          section: 'GZW XP Manager',
          description: `✅ Đã đặt cấp độ của <@${target.id}> thành **Level ${r.level}**!`
        })]
      });
    }

    if (sub === 'reset') {
      const scope = interaction.options.getString('pham-vi', true);
      if (scope === 'member') {
        const target = interaction.options.getUser('user');
        if (!target) return interaction.reply({ content: '⚠️ Vui lòng chọn `user` khi reset 1 thành viên.', flags: MessageFlags.Ephemeral });
        ak.resetMemberXp(gid, target.id);
        return interaction.reply({ content: `🗑️ Đã reset cấp độ & XP của <@${target.id}> về **Level 0 (0 XP)**.` });
      }
      const n = ak.resetServerXp(gid);
      return interaction.reply({ content: `🧹 Đã reset toàn bộ dữ liệu XP/Level của server (**${n}** thành viên).` });
    }
  }
};
