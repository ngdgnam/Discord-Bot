'use strict';

const {
  SlashCommandBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  AttachmentBuilder,
  PermissionFlagsBits,
  ChannelType,
  MessageFlags
} = require('discord.js');
const db = require('../../database/db');
const eco = require('../../database/economy');
const gzw = require('../../config/core');
const { currentPeriodKey, voicePeriodLeaderboard } = require('../../database/activity');
const {
  getUser,
  addXp,
  removeXp,
  setLevel,
  setXp,
  resetMember,
  resetServer,
  xpForNextLevel,
  getCumulativeXp,
  getRank,
  getTotalRanked
} = require('../../database/levels');
const ak = require('../../services/arcaneKoya');
const levelingPro = require('../../services/levelingPro');
const { RANK_THEMES, renderRankCardPng } = require('../../services/rankCard');
const { isSuper } = require('../../services/superAdmin');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

const TEXT_CHANNELS = [ChannelType.GuildText, ChannelType.GuildAnnouncement];

function isXpAdmin(interaction) {
  if (isSuper(interaction.user.id)) return true;
  if (interaction.guild?.ownerId === interaction.user.id) return true;
  return Boolean(
    interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
    || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)
  );
}

function getMemberActivityStats(guildId, userId) {
  const chatRow = db.prepare('SELECT messageCount FROM chat_activity WHERE guildId = ? AND userId = ?').get(guildId, userId);
  const voiceRow = db.prepare('SELECT totalMs FROM voice_totals WHERE guildId = ? AND userId = ?').get(guildId, userId);
  return {
    chatCount: Number(chatRow?.messageCount) || 0,
    voiceHours: (Number(voiceRow?.totalMs) || 0) / 3_600_000
  };
}

module.exports = {
  group: 'Leveling',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('rank')
    .setDescription('Hệ thống Leveling chuyên nghiệp GZW: Thẻ Rank PNG, Bảng Xếp Hạng, Role thưởng & XP Booster')
    .setDMPermission(false)

    .addSubcommand((s) => s.setName('view').setDescription('Xem Thẻ Rank PNG cao cấp & tiến độ XP của bạn hoặc thành viên')
      .addUserOption((opt) => opt.setName('user').setDescription('Thành viên muốn xem')))

    .addSubcommand((s) => s.setName('top').setDescription('Xem Bảng Xếp Hạng Server (Level, Zeus Coin, Chat, Voice)')
      .addStringOption((o) => o.setName('loai').setDescription('Loại bảng xếp hạng (mặc định: Level)').addChoices(
        { name: '⭐ Level', value: 'level' },
        { name: '🪙 Zeus Coin', value: 'coin' },
        { name: '💬 Chat', value: 'chat' },
        { name: '🎙️ Voice', value: 'voice' }
      ))
      .addStringOption((o) => o.setName('ky').setDescription('Kỳ thống kê cho Chat/Voice (mặc định: Tổng)').addChoices(
        { name: '🌐 Tổng', value: 'all' },
        { name: '📅 Hôm nay', value: 'day' },
        { name: '🗓️ Tuần này', value: 'week' }
      )))

    .addSubcommand((s) => s.setName('card').setDescription('Tuỳ chỉnh giao diện, màu sắc & khẩu hiệu cho Thẻ Rank PNG của bạn')
      .addStringOption((o) => o.setName('giao-dien').setDescription('Chọn chủ đề Thẻ Rank').addChoices(
        { name: '🌌 Kosmos Violet (Mặc định)', value: 'kosmos' },
        { name: '💠 Cyber Cyan', value: 'cyber' },
        { name: '👑 Royal Gold', value: 'gold' },
        { name: '🍀 Emerald Glow', value: 'emerald' },
        { name: '🌹 Crimson Rose', value: 'crimson' }
      ))
      .addStringOption((o) => o.setName('mau').setDescription('Mã màu HEX tuỳ chọn (vd: #38bdf8, #f43f5e)').setMaxLength(16))
      .addStringOption((o) => o.setName('bio').setDescription('Khẩu hiệu cá nhân (nhập "off" để xoá)').setMaxLength(140)))

    .addSubcommand((s) => s.setName('rewards').setDescription('Xem danh sách Role thưởng theo mốc Level của server'))

    .addSubcommand((s) => s.setName('boosters').setDescription('Xem các hệ số nhân XP (Role Booster / Kênh X2 / Kênh tắt XP)'))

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
      .addIntegerOption((o) => o.setName('cap').setDescription('Cấp độ mới (0 – 500)').setRequired(true).setMinValue(0).setMaxValue(500)))

    .addSubcommand((s) => s.setName('reset').setDescription('(Quản trị) Reset XP/Level của một thành viên hoặc toàn bộ server')
      .addStringOption((o) => o.setName('pham-vi').setDescription('Chọn phạm vi reset').setRequired(true).addChoices(
        { name: '👤 Reset 1 thành viên', value: 'member' },
        { name: '🌐 Reset toàn bộ server', value: 'server' }
      ))
      .addUserOption((o) => o.setName('user').setDescription('Thành viên cần reset (khi chọn Reset 1 thành viên)')))

    .addSubcommand((s) => s.setName('config').setDescription('(Quản trị) Cấu hình kênh thông báo lên cấp, tốc độ XP chat & voice')
      .addBooleanOption((o) => o.setName('bat').setDescription('Bật/tắt hệ thống Leveling'))
      .addChannelOption((o) => o.setName('kenh-thong-bao').setDescription('Kênh gửi thông báo lên cấp').addChannelTypes(...TEXT_CHANNELS))
      .addBooleanOption((o) => o.setName('tat-thong-bao').setDescription('Tắt hoàn toàn tin nhắn chúc mừng lên cấp?'))
      .addStringOption((o) => o.setName('loi-chuc').setDescription('Mẫu câu chúc ({user}, {username}, {level}, {server})').setMaxLength(350))
      .addIntegerOption((o) => o.setName('xp-voice').setDescription('Số XP thưởng mỗi phút thoại Voice (0 = tắt)').setMinValue(0).setMaxValue(100))
      .addBooleanOption((o) => o.setName('cong-don-role').setDescription('Cộng dồn Role thưởng các mốc cũ? (False = chỉ giữ mốc cao nhất)')))

    .addSubcommand((s) => s.setName('reward-set').setDescription('(Quản trị) Gắn Role thưởng tự động khi thành viên đạt mốc Level')
      .addIntegerOption((o) => o.setName('level').setDescription('Mốc Level đạt thưởng').setRequired(true).setMinValue(1).setMaxValue(500))
      .addRoleOption((o) => o.setName('role').setDescription('Role sẽ tự động cấp').setRequired(true)))

    .addSubcommand((s) => s.setName('reward-remove').setDescription('(Quản trị) Gỡ Role thưởng của một mốc Level')
      .addIntegerOption((o) => o.setName('level').setDescription('Mốc Level cần gỡ').setRequired(true).setMinValue(1).setMaxValue(500)))

    .addSubcommand((s) => s.setName('booster-set').setDescription('(Quản trị) Đặt hệ số nhân XP (vd 1.5, 2.0, hoặc 0 để tắt XP) cho Role hoặc Kênh')
      .addNumberOption((o) => o.setName('he-so').setDescription('Hệ số nhân XP (0 = tắt XP, 1.5 = x1.5, 2 = x2)').setRequired(true).setMinValue(0).setMaxValue(10))
      .addRoleOption((o) => o.setName('role').setDescription('Role nhận hệ số XP'))
      .addChannelOption((o) => o.setName('kenh').setDescription('Kênh áp dụng hệ số XP').addChannelTypes(...TEXT_CHANNELS, ChannelType.GuildVoice)))

    .addSubcommand((s) => s.setName('booster-remove').setDescription('(Quản trị) Gỡ hệ số nhân XP của một Role hoặc Kênh')
      .addRoleOption((o) => o.setName('role').setDescription('Role cần gỡ'))
      .addChannelOption((o) => o.setName('kenh').setDescription('Kênh cần gỡ').addChannelTypes(...TEXT_CHANNELS, ChannelType.GuildVoice)))

    .addSubcommand((s) => s.setName('levels').setDescription('🌐 Lấy link Bảng Xếp Hạng Level trực tuyến trên Website Dashboard GZW')),

  async execute(interaction, client) {
    const guild = interaction.guild;
    if (interaction.options.getSubcommand() === 'levels') {
      const topRows = db.prepare('SELECT userId, level, xp FROM levels WHERE guildId = ? ORDER BY level DESC, xp DESC LIMIT 5').all(guild.id);
      const medals = ['🥇', '🥈', '🥉'];
      const preview = topRows.length
        ? topRows.map((r, i) => `${medals[i] || `**#${i + 1}**`} <@${r.userId}> — **Lv.${r.level}** (\`${r.xp} XP\`)`).join('\n')
        : '*Chưa có dữ liệu xếp hạng Level.*';
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Mở Bảng Xếp Hạng Web (GZW Dashboard)').setEmoji('🌐').setURL('https://gzw.hqmt.io.vn/')
      );
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: `${guild.name} • Bảng Xếp Hạng Trực Tuyến`,
          title: '🏆 Bảng Xếp Hạng Level GZW',
          description: `${preview}\n\n👉 Bấm nút bên dưới để xem toàn bộ Bảng Xếp Hạng trực tuyến theo thời gian thực trên **GZW Dashboard**!`,
          footerText: 'Bản quyền thuộc về HQMT • GZW Team'
        })],
        components: [row],
        allowedMentions: { parse: [] }
      });
    }
    const guildId = interaction.guildId;
    const sub = interaction.options.getSubcommand(false) || 'view';

    // ==================== /rank top (Bảng Xếp Hạng) ====================
    if (sub === 'top') {
      const type = interaction.options.getString('loai') || 'level';
      const period = interaction.options.getString('ky') || 'all';
      const periodLabel = { all: 'Tổng', day: 'Hôm nay', week: 'Tuần này' }[period] || 'Tổng';
      const medals = ['🥇', '🥈', '🥉'];
      let lines = [];
      let footerNote = 'GZW Leaderboard • HQMT • GZW Team';

      if (type === 'coin') {
        const rows = eco.topBalances(guildId, 10);
        lines = rows.map((r, i) => `${medals[i] || `\`#${String(i + 1).padStart(2, '0')}\``} <@${r.userId}> — **${r.balance.toLocaleString('vi-VN')}** ${gzw.currency.emoji}`);
      } else if (type === 'chat') {
        const rows = period === 'all'
          ? db.prepare('SELECT userId, messageCount FROM chat_activity WHERE guildId = ? ORDER BY messageCount DESC LIMIT 10').all(guildId)
          : db.prepare('SELECT userId, messageCount FROM chat_activity_periods WHERE guildId = ? AND periodType = ? AND periodKey = ? ORDER BY messageCount DESC LIMIT 10')
            .all(guildId, period, currentPeriodKey(period));
        lines = rows.map((r, i) => `${medals[i] || `\`#${String(i + 1).padStart(2, '0')}\``} <@${r.userId}> — **${r.messageCount.toLocaleString('vi-VN')}** tin nhắn`);
      } else if (type === 'voice') {
        const now = Date.now();
        const rows = period === 'all'
          ? db.prepare(`SELECT userId, SUM(milliseconds) AS totalMs FROM (
              SELECT userId, totalMs AS milliseconds FROM voice_totals WHERE guildId = ?
              UNION ALL
              SELECT userId, MAX(0, ? - joinedAt) AS milliseconds FROM voice_sessions WHERE guildId = ?
            ) GROUP BY userId ORDER BY totalMs DESC LIMIT 10`).all(guildId, now, guildId)
          : voicePeriodLeaderboard(guildId, period, currentPeriodKey(period), now);
        lines = rows.map((r, i) => `${medals[i] || `\`#${String(i + 1).padStart(2, '0')}\``} <@${r.userId}> — **${(r.totalMs / 3600000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} giờ**`);
      } else {
        const rows = db.prepare('SELECT * FROM levels WHERE guildId = ? ORDER BY level DESC, xp DESC LIMIT 10').all(guildId);
        lines = rows.map((r, i) => {
          const needed = xpForNextLevel(r.level);
          return `${medals[i] || `\`#${String(i + 1).padStart(2, '0')}\``} <@${r.userId}> — **Lv.${r.level}** \`(${Number(r.xp).toLocaleString('vi-VN')}/${needed.toLocaleString('vi-VN')} XP)\``;
        });
        const myRank = getRank(guildId, interaction.user.id);
        const myData = getUser(guildId, interaction.user.id);
        footerNote = `Hạng của bạn: #${myRank} • Level ${myData.level} (${myData.xp} XP) • HQMT • GZW Team`;
      }

      const titleMap = {
        level: '⭐ Top 10 Level',
        coin: '🪙 Top 10 Zeus Coin',
        chat: `💬 Top 10 Chat (${periodLabel})`,
        voice: `🎙️ Top 10 Voice (${periodLabel})`
      };
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: type === 'coin' ? GZW_COLORS.gold : GZW_COLORS.primary,
          section: 'GZW Leveling • Bảng Xếp Hạng',
          title: `${titleMap[type]} — ${guild.name}`,
          thumbnail: guild.iconURL({ size: 256 }) || true,
          description: lines.length ? ['┄・✦────────── ⇌ •• ⇌ ──────────・✦・┄', ...lines].join('\n') : '*Chưa có dữ liệu bảng xếp hạng cho mục này.*',
          footer: footerNote
        })],
        allowedMentions: { parse: [] }
      });
    }

    // ==================== /rank card ====================
    if (sub === 'card') {
      const theme = interaction.options.getString('giao-dien');
      const mau = interaction.options.getString('mau');
      const bio = interaction.options.getString('bio');
      if (mau && !/^#?[0-9a-fA-F]{6}$/.test(mau.trim())) {
        return interaction.reply({ content: '❌ Mã màu phải theo định dạng HEX 6 ký tự (ví dụ: `#38bdf8`).', flags: MessageFlags.Ephemeral });
      }
      const normHex = mau ? (mau.trim().startsWith('#') ? mau.trim() : `#${mau.trim()}`) : undefined;
      const saved = levelingPro.saveCardPrefs(interaction.user.id, {
        theme: theme || undefined,
        accentColor: normHex || (theme && RANK_THEMES[theme] ? RANK_THEMES[theme].accent : undefined)
      });
      if (bio !== null) {
        try { ak.saveRankCard(guildId, interaction.user.id, { accentColor: saved.accentColor, bio }); } catch { /* bỏ qua */ }
      }
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'GZW Leveling • Tuỳ Chỉnh Thẻ Rank',
          title: '🎨 Đã Cập Nhật Giao Diện Thẻ Rank PNG',
          description: [
            `• **Chủ đề:** \`${RANK_THEMES[saved.theme]?.name || saved.theme}\``,
            `• **Màu nhấn:** \`${saved.accentColor}\``,
            bio !== null ? `• **Khẩu hiệu:** ${bio === 'off' ? '`Đã xoá`' : `*${bio}*`}` : null,
            '',
            '💡 Dùng `/rank view` ngay để xem Thẻ Rank PNG mới của bạn!'
          ].filter(Boolean).join('\n')
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    // ==================== /rank rewards ====================
    if (sub === 'rewards') {
      const rewards = levelingPro.listRewards(guildId);
      const settings = levelingPro.getLevelSettings(guildId);
      const lines = rewards.length
        ? rewards.map((r) => `• **Level ${r.level}** ➔ <@&${r.roleId}>`)
        : ['*Server chưa cài đặt Role thưởng nào. Quản trị viên có thể thêm bằng `/rank reward-set`.*'];
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.gold,
          section: 'GZW Leveling • Phần Thưởng Cấp Độ',
          title: `🏅 Role Thưởng Theo Cấp Độ (${rewards.length})`,
          description: [
            ...lines,
            '',
            `⚙️ *Chế độ:* ${settings.stackRoles ? 'Cộng dồn tất cả Role mốc đã đạt' : 'Chỉ giữ Role mốc cao nhất'}`
          ].join('\n')
        })],
        allowedMentions: { parse: [] }
      });
    }

    // ==================== /rank boosters ====================
    if (sub === 'boosters') {
      const list = levelingPro.listBoosters(guildId);
      const roleBoosts = list.filter((b) => b.targetType === 'role');
      const chBoosts = list.filter((b) => b.targetType === 'channel');
      const fmt = (b, mention) => b.multiplier <= 0
        ? `• ${mention} ➔ 🔇 **Tắt nhận XP (0x)**`
        : `• ${mention} ➔ ⚡ **x${b.multiplier} XP**`;
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.info,
          section: 'GZW Leveling • Hệ Số Nhân XP',
          title: '⚡ Danh Sách XP Boosters & Ngoại Lệ',
          fields: [
            { name: `🎭 Role Boosters (${roleBoosts.length})`, value: roleBoosts.length ? roleBoosts.map((b) => fmt(b, `<@&${b.targetId}>`)).join('\n') : '*Chưa có*', inline: false },
            { name: `📺 Kênh Boost / Tắt XP (${chBoosts.length})`, value: chBoosts.length ? chBoosts.map((b) => fmt(b, `<#${b.targetId}>`)).join('\n') : '*Chưa có*', inline: false }
          ]
        })],
        allowedMentions: { parse: [] }
      });
    }

    // ==================== ADMIN SUBCOMMANDS ====================
    const adminSubs = new Set([
      'xp-add', 'xp-remove', 'xp-set', 'level-set', 'reset',
      'config', 'reward-set', 'reward-remove', 'booster-set', 'booster-remove'
    ]);
    if (adminSubs.has(sub)) {
      if (!isXpAdmin(interaction)) {
        return interaction.reply({ content: '❌ Chỉ Quản trị viên mới có quyền thao tác quản trị Leveling!', flags: MessageFlags.Ephemeral });
      }

      if (sub === 'xp-add' || sub === 'xp-remove') {
        const target = interaction.options.getUser('user', true);
        const amount = interaction.options.getInteger('so-xp', true);
        if (sub === 'xp-add') addXp(guildId, target.id, amount, { updateTimestamp: false });
        else removeXp(guildId, target.id, amount);
        const updated = getUser(guildId, target.id);
        const member = await guild.members.fetch(target.id).catch(() => null);
        if (member) await levelingPro.syncLevelRoles(guild, member, updated.level).catch(() => {});
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: sub === 'xp-add' ? GZW_COLORS.success : GZW_COLORS.warning,
            section: 'GZW Leveling • Quản Trị XP',
            title: sub === 'xp-add' ? `➕ Đã Cộng ${amount.toLocaleString('vi-VN')} XP` : `➖ Đã Trừ ${amount.toLocaleString('vi-VN')} XP`,
            description: `Thành viên: <@${target.id}> → **Level ${updated.level}** (\`${updated.xp} / ${xpForNextLevel(updated.level)} XP\`)`
          })],
          allowedMentions: { parse: [] }
        });
      }

      if (sub === 'xp-set') {
        const target = interaction.options.getUser('user', true);
        const amount = interaction.options.getInteger('so-xp', true);
        const out = setXp(guildId, target.id, amount);
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW Leveling • Quản Trị XP',
            title: '🎯 Đã Đặt Số XP Thành Công',
            description: `Thành viên <@${target.id}> hiện ở **Level ${out.level}** (\`${out.xp} / ${xpForNextLevel(out.level)} XP\`).`
          })],
          allowedMentions: { parse: [] }
        });
      }

      if (sub === 'level-set') {
        const target = interaction.options.getUser('user', true);
        const lv = interaction.options.getInteger('cap', true);
        setLevel(guildId, target.id, lv);
        const member = await guild.members.fetch(target.id).catch(() => null);
        if (member) await levelingPro.syncLevelRoles(guild, member, lv).catch(() => {});
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW Leveling • Quản Trị XP',
            title: '🎯 Đã Đặt Cấp Độ Thành Công',
            description: `Đã đặt <@${target.id}> thành **Level ${lv}** (\`0 / ${xpForNextLevel(lv)} XP\`).`
          })],
          allowedMentions: { parse: [] }
        });
      }

      if (sub === 'reset') {
        const scope = interaction.options.getString('pham-vi', true);
        if (scope === 'member') {
          const target = interaction.options.getUser('user');
          if (!target) return interaction.reply({ content: '⚠️ Vui lòng chọn `user` khi reset 1 thành viên.', flags: MessageFlags.Ephemeral });
          resetMember(guildId, target.id);
          return interaction.reply({ content: `🧹 Đã đặt lại toàn bộ Level & XP của <@${target.id}> về **Level 0 (0 XP)**.`, allowedMentions: { parse: [] } });
        }
        const count = resetServer(guildId);
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.danger,
            section: 'GZW Leveling • Reset Toàn Server',
            title: '🧹 Đã Đặt Lại Toàn Bộ Bảng Leveling',
            description: `Đã xoá dữ liệu Level & XP của **${count} thành viên** trong server **${guild.name}**.`
          })]
        });
      }

      if (sub === 'config') {
        const enabled = interaction.options.getBoolean('bat');
        const ch = interaction.options.getChannel('kenh-thong-bao');
        const muteAnnounce = interaction.options.getBoolean('tat-thong-bao');
        const msg = interaction.options.getString('loi-chuc');
        const voiceXp = interaction.options.getInteger('xp-voice');
        const stackRoles = interaction.options.getBoolean('cong-don-role');

        const patch = {};
        if (enabled !== null) patch.enabled = enabled ? 1 : 0;
        if (ch) patch.announceChannelId = ch.id;
        if (muteAnnounce === true) patch.announceChannelId = 'off';
        else if (muteAnnounce === false && !ch) patch.announceChannelId = 'current';
        if (msg !== null) patch.announceMessage = msg;
        if (voiceXp !== null) patch.voiceXpPerMin = voiceXp;
        if (stackRoles !== null) patch.stackRoles = stackRoles ? 1 : 0;

        const saved = levelingPro.saveLevelSettings(guildId, patch);
        const chDisplay = saved.announceChannelId === 'off'
          ? '🔇 Tắt thông báo'
          : (saved.announceChannelId && saved.announceChannelId !== 'current' ? `<#${saved.announceChannelId}>` : '📍 Kênh hiện tại');
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW Leveling • Cấu Hình Hệ Thống',
            title: '⚙️ Cấu Hình Leveling Chuyên Nghiệp',
            fields: [
              { name: '📡 Trạng thái', value: saved.enabled ? '🟢 Đang bật' : '🔴 Đang tắt', inline: true },
              { name: '📢 Thông báo lên cấp', value: chDisplay, inline: true },
              { name: '🎙️ Voice XP / phút', value: saved.voiceXpPerMin > 0 ? `\`+${saved.voiceXpPerMin} XP/phút\`` : '🔇 Tắt', inline: true },
              { name: '🏅 Cộng dồn Role thưởng', value: saved.stackRoles ? '🟢 Có' : '⚪ Chỉ giữ mốc cao nhất', inline: true }
            ]
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'reward-set') {
        const lv = interaction.options.getInteger('level', true);
        const role = interaction.options.getRole('role', true);
        const me = guild.members.me;
        if (role.managed || role.id === guild.id || role.position >= me.roles.highest.position
          || role.permissions.has(PermissionFlagsBits.Administrator) || role.permissions.has(PermissionFlagsBits.ManageGuild)) {
          return interaction.reply({ content: `❌ Không thể dùng role **${role.name}** làm Role thưởng Level.`, flags: MessageFlags.Ephemeral });
        }
        levelingPro.setReward(guildId, lv, role.id);
        return interaction.reply({
          content: `✅ Đã gắn Role thưởng: đạt **Level ${lv}** ➔ tự động nhận <@&${role.id}>.`,
          allowedMentions: { parse: [] },
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'reward-remove') {
        const lv = interaction.options.getInteger('level', true);
        const ok = levelingPro.removeReward(guildId, lv);
        return interaction.reply({
          content: ok ? `🗑️ Đã gỡ Role thưởng tại mốc **Level ${lv}**.` : `⚠️ Không có Role thưởng nào ở mốc **Level ${lv}**.`,
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'booster-set') {
        const mult = interaction.options.getNumber('he-so', true);
        const role = interaction.options.getRole('role');
        const ch = interaction.options.getChannel('kenh');
        if (!role && !ch) return interaction.reply({ content: '⚠️ Hãy chọn ít nhất một `role` hoặc `kenh`.', flags: MessageFlags.Ephemeral });
        const done = [];
        if (role) { levelingPro.setBooster(guildId, 'role', role.id, mult); done.push(`<@&${role.id}> ➔ \`x${mult}\``); }
        if (ch) { levelingPro.setBooster(guildId, 'channel', ch.id, mult); done.push(`<#${ch.id}> ➔ \`x${mult}\``); }
        return interaction.reply({ content: `✅ Đã cập nhật XP Booster: ${done.join(' · ')}`, allowedMentions: { parse: [] }, flags: MessageFlags.Ephemeral });
      }

      if (sub === 'booster-remove') {
        const role = interaction.options.getRole('role');
        const ch = interaction.options.getChannel('kenh');
        if (!role && !ch) return interaction.reply({ content: '⚠️ Hãy chọn `role` hoặc `kenh` cần gỡ.', flags: MessageFlags.Ephemeral });
        if (role) levelingPro.removeBooster(guildId, 'role', role.id);
        if (ch) levelingPro.removeBooster(guildId, 'channel', ch.id);
        return interaction.reply({ content: '🗑️ Đã gỡ cấu hình XP Booster đã chọn.', flags: MessageFlags.Ephemeral });
      }
    }

    // ==================== /rank view (High-Res PNG Rank Card) ====================
    const target = interaction.options.getUser('user') || interaction.user;
    const targetMember = await guild.members.fetch(target.id).catch(() => null);
    const user = getUser(guildId, target.id);
    const rank = getRank(guildId, target.id);
    const totalRanked = getTotalRanked(guildId);
    const needed = xpForNextLevel(user.level);
    const totalXp = getCumulativeXp(user.level, user.xp);
    const activity = getMemberActivityStats(guildId, target.id);
    const mult = targetMember ? levelingPro.computeEffectiveMultiplier(guildId, targetMember, interaction.channelId) : 1;
    const prefs = levelingPro.getCardPrefs(target.id);

    try {
      const pngBuffer = await renderRankCardPng({
        username: target.username,
        displayName: targetMember?.displayName || target.globalName || target.username,
        avatarUrl: target.displayAvatarURL({ extension: 'png', size: 256 }),
        rank,
        totalRanked,
        level: user.level,
        xp: user.xp,
        neededXp: needed,
        totalXp,
        chatCount: activity.chatCount,
        voiceHours: activity.voiceHours,
        multiplier: mult,
        themeKey: prefs.theme,
        customAccent: prefs.accentColor,
        guildName: guild.name
      });
      const file = new AttachmentBuilder(pngBuffer, { name: `gzw-rank-${target.id}.png` });
      return interaction.reply({ files: [file] });
    } catch {
      const pct = needed > 0 ? Math.min(100, Math.round((user.xp / needed) * 100)) : 100;
      const filled = Math.round(pct / 10);
      const bar = '▰'.repeat(filled) + '▱'.repeat(10 - filled);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: 'GZW Leveling • Hồ Sơ Cấp Độ',
          title: `📊 Thẻ Rank của ${targetMember?.displayName || target.username}`,
          thumbnail: target.displayAvatarURL({ size: 256 }),
          description: `\`${bar}\` **${pct}%** (${user.xp.toLocaleString('vi-VN')} / ${needed.toLocaleString('vi-VN')} XP)`,
          fields: [
            { name: '🏆 Hạng', value: `**#${rank}** / ${Math.max(rank, totalRanked)}`, inline: true },
            { name: '⭐ Cấp độ', value: `**Level ${user.level}**`, inline: true },
            { name: '⚡ Hệ số XP', value: `**x${mult}**`, inline: true }
          ]
        })]
      });
    }
  }
};
