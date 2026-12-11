'use strict';

const {
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits,
  ChannelType,
  MessageFlags
} = require('discord.js');
const eco = require('../../database/economy');
const gzw = require('../../config/core');
const counting = require('../../services/counting');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');
const { isSuper } = require('../../services/superAdmin');

const symbols = [
  { name: 'Bầu', value: 'bau', emoji: '🎃' },
  { name: 'Cua', value: 'cua', emoji: '🦀' },
  { name: 'Tôm', value: 'tom', emoji: '🦐' },
  { name: 'Cá', value: 'ca', emoji: '🐟' },
  { name: 'Gà', value: 'ga', emoji: '🐓' },
  { name: 'Hươu', value: 'huou', emoji: '🦌' }
];

function isCountAdmin(interaction) {
  if (isSuper(interaction.user.id)) return true;
  if (interaction.guild?.ownerId === interaction.user.id) return true;
  return Boolean(
    interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
    || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)
  );
}

module.exports = {
  group: 'GZW CORE',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('arcade')
    .setDescription('Chơi game giải trí & hệ thống Đếm Số GZW Counting')
    .setDMPermission(false)
    .addSubcommand((sub) => sub.setName('bau-cua').setDescription('Dự đoán 1 trong 6 linh vật')
      .addStringOption((option) => option.setName('linh-vat').setDescription('Linh vật bạn chọn').setRequired(true).addChoices(...symbols)))
    .addSubcommand((sub) => sub.setName('mine').setDescription('Chọn ô an toàn; 1 ô chứa mìn')
      .addIntegerOption((option) => option.setName('o').setDescription('Chọn ô từ 1 đến 9').setRequired(true).setMinValue(1).setMaxValue(9)))
    .addSubcommand((sub) => sub.setName('tower').setDescription('Leo tháp, chọn tầng để tiếp tục'))
    .addSubcommand((sub) => sub.setName('horse').setDescription('Đua ngựa dự đoán con thắng')
      .addIntegerOption((option) => option.setName('ngua').setDescription('Số ngựa').setRequired(true).addChoices({ name: 'Ngựa 1', value: 1 }, { name: 'Ngựa 2', value: 2 }, { name: 'Ngựa 3', value: 3 })))
    .addSubcommand((sub) => sub.setName('boss').setDescription('Đánh boss ngẫu nhiên nhận thưởng'))
    .addSubcommand((sub) => sub.setName('color').setDescription('Cược chọn màu logo GZW (Có màu / Không màu)')
      .addStringOption((o) => o.setName('chon').setDescription('Chọn Có màu (yes) hoặc Không màu (no)').setRequired(true).addChoices(
        { name: '🌈 Có màu (Yes)', value: 'yes' },
        { name: '⬛ Không có màu (No)', value: 'no' }
      ))
      .addIntegerOption((o) => o.setName('cuoc').setDescription('Số GZW Coin cược (10 – 5000)').setRequired(true).setMinValue(10).setMaxValue(5000)))
    .addSubcommand((sub) => sub.setName('spin').setDescription('Spin Slots — Quay máy ghép 3 biểu tượng giống nhau nhận GZW Coin')
      .addIntegerOption((o) => o.setName('cuoc').setDescription('Số GZW Coin cược (10 – 5000)').setRequired(true).setMinValue(10).setMaxValue(5000)))
    .addSubcommand((sub) => sub.setName('random').setDescription('Chọn số ngẫu nhiên trong phạm vi chỉ định')
      .addIntegerOption((o) => o.setName('max').setDescription('Số lớn nhất (mặc định từ 1 tới max)').setRequired(true).setMinValue(1).setMaxValue(1000000))
      .addIntegerOption((o) => o.setName('min').setDescription('Số nhỏ nhất (mặc định: 1)').setMinValue(0).setMaxValue(999999)))
    .addSubcommand((sub) => sub.setName('math').setDescription('Tính toán nhanh biểu thức toán học')
      .addStringOption((o) => o.setName('bieu-thuc').setDescription('Biểu thức cần tính (vd: (12+8)*3, sqrt(144), 2^10)').setRequired(true).setMaxLength(100)))

    // ===== TÍCH HỢP HỆ THỐNG ĐẾM SỐ ĐẦY ĐỦ (/arcade count ...) =====
    .addSubcommandGroup((group) => group
      .setName('count')
      .setDescription('Hệ thống Đếm Số GZW Counting (toán học, điểm hồi sinh, BXH, Fail Role)')
      .addSubcommand((sub) => sub
        .setName('setup')
        .setDescription('Thiết lập kênh đếm số, chế độ toán học & Fail Role (Quản trị)')
        .addChannelOption((o) => o
          .setName('channel')
          .setDescription('Kênh dùng để đếm số (bỏ trống = kênh hiện tại)')
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
        .addBooleanOption((o) => o
          .setName('maths')
          .setDescription('Cho phép đếm bằng biểu thức toán học như 100-98? (mặc định: Bật)'))
        .addRoleOption((o) => o
          .setName('failrole')
          .setDescription('Role gắn cho người làm hỏng chuỗi đếm (tuỳ chọn)'))
        .addIntegerOption((o) => o
          .setName('failrole-minutes')
          .setDescription('Tự gỡ Fail Role sau bao nhiêu phút (0 = không tự gỡ, tối đa 10080)')
          .setMinValue(0)
          .setMaxValue(10080))
        .addBooleanOption((o) => o
          .setName('clear-failrole')
          .setDescription('Tắt Fail Role hiện tại?'))
        .addBooleanOption((o) => o
          .setName('one-by-one')
          .setDescription('Chặn 1 người đếm 2 số liên tiếp? (mặc định: Bật)'))
        .addBooleanOption((o) => o
          .setName('reset-on-fail')
          .setDescription('Reset chuỗi về 1 khi đếm sai? (mặc định: Bật)')))
      .addSubcommand((sub) => sub
        .setName('server')
        .setDescription('Xem thông số đếm số của máy chủ hiện tại'))
      .addSubcommand((sub) => sub
        .setName('user')
        .setDescription('Xem thông số đếm số & điểm hồi sinh của một thành viên')
        .addUserOption((o) => o.setName('target').setDescription('Thành viên muốn xem (bỏ trống = bản thân)')))
      .addSubcommand((sub) => sub
        .setName('top')
        .setDescription('Xem bảng xếp hạng Đếm Số')
        .addStringOption((o) => o
          .setName('type')
          .setDescription('Loại bảng xếp hạng')
          .addChoices(
            { name: 'Top người đếm trong server', value: 'server' },
            { name: 'Top Điểm hồi sinh cá nhân', value: 'saves' },
            { name: 'Top Kỷ lục chuỗi cao nhất', value: 'highscores' }
          )))
      .addSubcommand((sub) => sub
        .setName('claim')
        .setDescription('Nhận miễn phí +0.5 Điểm hồi sinh (mỗi 12 giờ, tối đa 3.0)'))
      .addSubcommand((sub) => sub
        .setName('donate')
        .setDescription('Ủng hộ 1 Điểm hồi sinh cá nhân vào quỹ Server (+0.2 điểm chung)'))
      .addSubcommand((sub) => sub
        .setName('transfer')
        .setDescription('Tặng 1 Điểm hồi sinh cho người khác (phí 0.5 điểm)')
        .addUserOption((o) => o.setName('user').setDescription('Người nhận Điểm hồi sinh').setRequired(true)))
      .addSubcommand((sub) => sub
        .setName('calc')
        .setDescription('Tính nhanh một biểu thức toán học (vd: 100-97, (12+8)*2, sqrt(144))')
        .addStringOption((o) => o.setName('expression').setDescription('Biểu thức cần tính').setRequired(true).setMaxLength(100)))
      .addSubcommand((sub) => sub
        .setName('reset')
        .setDescription('Đặt lại chuỗi đếm về 0 hoặc tắt kênh đếm số (Quản trị)')
        .addBooleanOption((o) => o.setName('disable-channel').setDescription('Tắt hoàn toàn kênh đếm số? (mặc định: chỉ reset chuỗi về 0)')))
      .addSubcommand((sub) => sub
        .setName('help')
        .setDescription('Xem luật chơi, Điểm hồi sinh & toàn bộ lệnh Đếm Số GZW'))),

  async execute(interaction, client) {
    const guildId = interaction.guildId;
    const userId = interaction.user.id;
    const group = interaction.options.getSubcommandGroup(false);
    const sub = interaction.options.getSubcommand();

    // ==================== /arcade count ... ====================
    if (group === 'count') {
      if (sub === 'help') {
        return interaction.reply({ embeds: [counting.buildHelpEmbed(client)] });
      }

      if (sub === 'server') {
        return interaction.reply({ embeds: [counting.buildServerStatsEmbed(client, interaction.guild)] });
      }

      if (sub === 'user') {
        const target = interaction.options.getUser('target') || interaction.user;
        return interaction.reply({ embeds: [counting.buildUserStatsEmbed(client, interaction.guild, target)] });
      }

      if (sub === 'calc') {
        const expr = interaction.options.getString('expression', true);
        const val = counting.evaluateMath(expr);
        if (val === null) {
          return interaction.reply({
            embeds: [gzwEmbed(client, {
              color: GZW_COLORS.danger,
              section: 'GZW Counting • Máy Tính',
              description: `❌ Biểu thức \`${expr}\` không hợp lệ hoặc chia cho 0.`
            })],
            flags: MessageFlags.Ephemeral
          });
        }
        const display = Number.isInteger(val) ? val.toLocaleString('vi-VN') : Number(val.toFixed(6)).toString();
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.info,
            section: 'GZW Counting • Máy Tính',
            description: `🧮 \`${expr}\` = **\`${display}\`**`
          })]
        });
      }

      if (sub === 'claim') {
        const res = counting.claimDailySave(guildId, userId);
        if (!res.ok) {
          if (res.error === 'MAX_SAVES') {
            return interaction.reply({
              embeds: [gzwEmbed(client, {
                color: GZW_COLORS.info,
                section: 'GZW Counting • Điểm Hồi Sinh',
                description: `💎 Bạn đã đạt tối đa **\`${res.saves}/${counting.MAX_USER_SAVES}\`** Điểm hồi sinh cá nhân!\nDùng \`/arcade count donate\` để ủng hộ quỹ Server hoặc \`/arcade count transfer\` để tặng bạn bè.`
              })],
              flags: MessageFlags.Ephemeral
            });
          }
          return interaction.reply({
            embeds: [gzwEmbed(client, {
              color: GZW_COLORS.warning,
              section: 'GZW Counting • Chưa Tới Giờ Nhận',
              description: `⏳ Bạn vừa nhận điểm hồi sinh rồi! Quay lại <t:${Math.floor(res.nextAt / 1000)}:R> để nhận tiếp.\n> 💎 Hiện có: **\`${res.saves}/${counting.MAX_USER_SAVES}\`**`
            })],
            flags: MessageFlags.Ephemeral
          });
        }
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW Counting • Điểm Hồi Sinh',
            description: `✅ Bạn đã nhận **\`+${res.gained}\`** Điểm hồi sinh miễn phí!\n> 💎 Tổng hiện có: **\`${res.saves}/${counting.MAX_USER_SAVES}\`** (tự động cứu chuỗi khi đếm sai nếu có ≥ \`1.0\`).`
          })]
        });
      }

      if (sub === 'donate') {
        const res = counting.donateSave(guildId, userId);
        if (!res.ok) {
          const msg = res.error === 'GUILD_MAX_SAVES'
            ? `🏛️ Quỹ Điểm hồi sinh của Server đã đầy (**\`${res.guildSaves}/${counting.MAX_GUILD_SAVES}\`**).`
            : `⚠️ Bạn cần ít nhất **\`${counting.DONATE_COST}\`** Điểm hồi sinh cá nhân để ủng hộ (hiện có: **\`${res.saves}\`**).`;
          return interaction.reply({
            embeds: [gzwEmbed(client, { color: GZW_COLORS.warning, section: 'GZW Counting • Ủng Hộ', description: msg })],
            flags: MessageFlags.Ephemeral
          });
        }
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW Counting • Ủng Hộ Quỹ Server',
            description: [
              `🛡️ <@${userId}> đã ủng hộ **\`1.0\`** Điểm hồi sinh cá nhân cho Server (**\`+${res.gained}\`** quỹ chung)!`,
              `> 🏛️ Quỹ Server: **\`${res.guildSaves}/${counting.MAX_GUILD_SAVES}\`** · 💎 Cá nhân còn: **\`${res.userSaves}/${counting.MAX_USER_SAVES}\`**`
            ].join('\n')
          })]
        });
      }

      if (sub === 'transfer') {
        const target = interaction.options.getUser('user', true);
        if (target.bot) {
          return interaction.reply({ content: '⚠️ Không thể chuyển điểm hồi sinh cho bot.', flags: MessageFlags.Ephemeral });
        }
        const res = counting.transferSave(guildId, userId, target.id);
        if (!res.ok) {
          const msg = res.error === 'SELF'
            ? '⚠️ Bạn không thể tự chuyển điểm cho chính mình.'
            : res.error === 'TARGET_MAX_SAVES'
              ? `ℹ️ <@${target.id}> đã đầy **\`${res.targetSaves}/${counting.MAX_USER_SAVES}\`** Điểm hồi sinh.`
              : `⚠️ Bạn cần tối thiểu **\`${res.required}\`** Điểm hồi sinh (1.0 tặng + 0.5 phí), hiện có **\`${res.saves}\`**.`;
          return interaction.reply({
            embeds: [gzwEmbed(client, { color: GZW_COLORS.warning, section: 'GZW Counting • Chuyển Điểm', description: msg })],
            flags: MessageFlags.Ephemeral
          });
        }
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW Counting • Chuyển Điểm Hồi Sinh',
            description: [
              `🎁 <@${userId}> đã tặng **\`1.0\`** Điểm hồi sinh cho <@${target.id}> *(phí \`0.5\`)*!`,
              `> 💎 Bạn còn: **\`${res.senderSaves}/${counting.MAX_USER_SAVES}\`** · <@${target.id}> có: **\`${res.receiverSaves}/${counting.MAX_USER_SAVES}\`**`
            ].join('\n')
          })]
        });
      }

      if (sub === 'top') {
        const type = interaction.options.getString('type') || 'server';
        const medals = ['🥇', '🥈', '🥉'];
        if (type === 'highscores') {
          const rows = counting.getHighScoresLeaderboard(10);
          const lines = rows.length
            ? rows.map((r, i) => {
                const g = client.guilds.cache.get(r.guildId);
                const name = g ? g.name : `Server ${r.guildId.slice(-4)}`;
                return `${medals[i] || `\`#${i + 1}\``} **${name}** — Kỷ lục: **\`${r.highScore}\`** · Hiện tại: \`${r.currentCount}\` · Tổng: \`${r.totalCounts}\``;
              })
            : ['*Chưa có dữ liệu kỷ lục nào.*'];
          return interaction.reply({
            embeds: [gzwEmbed(client, {
              color: GZW_COLORS.primary,
              section: 'GZW Counting • Bảng Xếp Hạng',
              title: '🏆 Top 10 Kỷ Lục Chuỗi Đếm Cao Nhất',
              description: lines.join('\n')
            })]
          });
        }

        if (type === 'saves') {
          const rows = counting.getSavesLeaderboard(guildId, 10);
          const lines = rows.length
            ? rows.map((r, i) => `${medals[i] || `\`#${i + 1}\``} <@${r.userId}> — 💎 **\`${r.saves}\`** điểm hồi sinh · ✅ \`${r.correctCounts}\` đúng`)
            : ['*Chưa có thành viên nào sở hữu Điểm hồi sinh.*'];
          return interaction.reply({
            embeds: [gzwEmbed(client, {
              color: GZW_COLORS.secondary,
              section: 'GZW Counting • Bảng Xếp Hạng',
              title: `💎 Top 10 Điểm Hồi Sinh — ${interaction.guild.name}`,
              description: lines.join('\n')
            })]
          });
        }

        const rows = counting.getServerLeaderboard(guildId, 10);
        const lines = rows.length
          ? rows.map((r, i) => {
              const total = r.correctCounts + r.wrongCounts;
              const acc = total > 0 ? ((r.correctCounts / total) * 100).toFixed(1) : '100.0';
              return `${medals[i] || `\`#${i + 1}\``} <@${r.userId}> — ✅ **\`${r.correctCounts}\`** · ❌ \`${r.wrongCounts}\` · 🎯 \`${acc}%\``;
            })
          : ['*Chưa có lượt đếm nào trong server này.*'];
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.primary,
            section: 'GZW Counting • Bảng Xếp Hạng',
            title: `🔢 Top 10 Người Đếm Số — ${interaction.guild.name}`,
            description: lines.join('\n')
          })]
        });
      }

      // Lệnh quản trị Counting: setup, reset
      if (!isCountAdmin(interaction)) {
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.danger,
            section: 'GZW Counting • Thiếu Quyền',
            description: '❌ Bạn cần quyền **Quản lý máy chủ (Manage Server)** hoặc **Quản trị viên** để cấu hình kênh đếm số.'
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'setup') {
        const chOpt = interaction.options.getChannel('channel');
        const maths = interaction.options.getBoolean('maths');
        const failRole = interaction.options.getRole('failrole');
        const failRoleMinutes = interaction.options.getInteger('failrole-minutes');
        const clearFailRole = interaction.options.getBoolean('clear-failrole');
        const oneByOne = interaction.options.getBoolean('one-by-one');
        const resetOnFail = interaction.options.getBoolean('reset-on-fail');

        if (failRole && !failRole.editable) {
          return interaction.reply({
            content: `❌ Bot không thể gắn role <@&${failRole.id}> vì role này cao hơn hoặc bằng role cao nhất của Bot.`,
            flags: MessageFlags.Ephemeral
          });
        }

        const cur = counting.getSettings(guildId);
        const targetChannelId = chOpt ? chOpt.id : (cur.channelId || interaction.channelId);
        const patch = { channelId: targetChannelId };
        if (maths !== null) patch.mathsEnabled = maths;
        if (clearFailRole) {
          patch.failRoleId = null;
          patch.failRoleMinutes = 0;
        } else if (failRole) {
          patch.failRoleId = failRole.id;
        }
        if (failRoleMinutes !== null) patch.failRoleMinutes = failRoleMinutes;
        if (oneByOne !== null) patch.oneByOne = oneByOne;
        if (resetOnFail !== null) patch.resetOnFail = resetOnFail;

        const saved = counting.saveSettings(guildId, patch);
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW Counting • Thiết Lập Thành Công',
            title: '✅ Đã cấu hình Hệ Thống Đếm Số GZW',
            fields: [
              { name: '📢 Kênh đếm số', value: `<#${saved.channelId}>`, inline: true },
              { name: '🔢 Số tiếp theo', value: `\`${saved.currentCount + 1}\``, inline: true },
              { name: '🧮 Biểu thức toán học', value: saved.mathsEnabled ? '🟢 Bật' : '🔴 Tắt', inline: true },
              { name: '🔁 Chặn đếm 2 lần liền', value: saved.oneByOne ? '🟢 Bật' : '🔴 Tắt', inline: true },
              { name: '♻️ Reset khi đếm sai', value: saved.resetOnFail ? '🟢 Bật' : '🔴 Tắt', inline: true },
              { name: '🎭 Fail Role', value: saved.failRoleId ? `<@&${saved.failRoleId}>${saved.failRoleMinutes ? ` (${saved.failRoleMinutes} phút)` : ''}` : '`Không bật`', inline: true }
            ],
            footer: 'Bắt đầu đếm từ số 1 trong kênh ngay thôi!'
          })]
        });
      }

      if (sub === 'reset') {
        const disableChannel = interaction.options.getBoolean('disable-channel') || false;
        counting.saveSettings(guildId, {
          currentCount: 0,
          lastUserId: null,
          lastMessageId: null,
          ...(disableChannel ? { channelId: null } : {})
        });
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.warning,
            section: 'GZW Counting • Đặt Lại',
            description: disableChannel
              ? '♻️ Đã đặt lại chuỗi về **0** và **tắt kênh đếm số** của máy chủ.'
              : '♻️ Đã đặt lại chuỗi đếm hiện tại về **0**. Số tiếp theo trong kênh là **1**!'
          })]
        });
      }
    }

    // ==================== /arcade entertainment mới (color, spin, random, math) ====================
    if (sub === 'random') {
      const max = interaction.options.getInteger('max', true);
      const min = interaction.options.getInteger('min') ?? 1;
      const low = Math.min(min, max);
      const high = Math.max(min, max);
      const picked = low + Math.floor(Math.random() * (high - low + 1));
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: 'GZW Entertainment • Random',
          title: '🎲 Kết Quả Số Ngẫu Nhiên',
          description: `Phạm vi: \`${low.toLocaleString('vi-VN')}\` → \`${high.toLocaleString('vi-VN')}\`\n\n> 🎯 Con số may mắn: **\`${picked.toLocaleString('vi-VN')}\`**`
        })]
      });
    }

    if (sub === 'math') {
      const expr = interaction.options.getString('bieu-thuc', true);
      const val = counting.evaluateMath(expr);
      if (val === null) {
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.danger,
            section: 'GZW Entertainment • Máy Tính',
            description: `❌ Biểu thức \`${expr}\` không hợp lệ hoặc chia cho 0.`
          })],
          flags: MessageFlags.Ephemeral
        });
      }
      const display = Number.isInteger(val) ? val.toLocaleString('vi-VN') : Number(val.toFixed(6)).toString();
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.info,
          section: 'GZW Entertainment • Máy Tính',
          description: `🧮 \`${expr}\` = **\`${display}\`**`
        })]
      });
    }

    if (sub === 'color') {
      const pick = interaction.options.getString('chon', true);
      const bet = interaction.options.getInteger('cuoc', true);
      const wallet = eco.getWallet(guildId, userId);
      if (wallet.balance < bet) {
        return interaction.reply({
          content: `❌ Bạn chỉ có **${wallet.balance.toLocaleString('vi-VN')}** ${gzw.currency.emoji}, không đủ để cược **${bet.toLocaleString('vi-VN')}**!`,
          flags: MessageFlags.Ephemeral
        });
      }
      const result = Math.random() < 0.5 ? 'yes' : 'no';
      const win = pick === result;
      const refId = `arcade:color:${Date.now()}:${userId}`;
      if (win) {
        eco.addCoins(guildId, userId, bet, 'arcade', 'color-win', refId);
      } else {
        eco.spendCoins(guildId, userId, bet, 'arcade', 'color-loss', refId);
      }
      eco.progressQuests(guildId, userId, 'play', 1);
      const after = eco.getWallet(guildId, userId);
      const label = (v) => (v === 'yes' ? '🌈 Có màu (Yes)' : '⬛ Không có màu (No)');
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: win ? GZW_COLORS.success : GZW_COLORS.danger,
          section: 'GZW Entertainment • Cược Màu Logo',
          title: win ? '🎉 Thắng Cược Logo!' : '💔 Trượt Rồi!',
          description: [
            `• **Bạn chọn:** ${label(pick)}`,
            `• **Logo GZW ra:** ${label(result)}`,
            `• **Kết quả:** ${win ? `✅ **+${bet.toLocaleString('vi-VN')}** ${gzw.currency.emoji}` : `❌ **-${bet.toLocaleString('vi-VN')}** ${gzw.currency.emoji}`}`,
            `• **Số dư hiện tại:** \`${after.balance.toLocaleString('vi-VN')}\` ${gzw.currency.emoji}`
          ].join('\n')
        })]
      });
    }

    if (sub === 'spin') {
      const bet = interaction.options.getInteger('cuoc', true);
      const wallet = eco.getWallet(guildId, userId);
      if (wallet.balance < bet) {
        return interaction.reply({
          content: `❌ Bạn chỉ có **${wallet.balance.toLocaleString('vi-VN')}** ${gzw.currency.emoji}, không đủ để quay **${bet.toLocaleString('vi-VN')}**!`,
          flags: MessageFlags.Ephemeral
        });
      }
      const reels = ['🍒', '🍋', '🍇', '🔔', '💎', '🐺'];
      const r1 = reels[Math.floor(Math.random() * reels.length)];
      const r2 = reels[Math.floor(Math.random() * reels.length)];
      const r3 = reels[Math.floor(Math.random() * reels.length)];

      let mult = 0;
      let verdict = 'Chúc bạn may mắn lần sau!';
      if (r1 === r2 && r2 === r3) {
        if (r1 === '🐺') { mult = 10; verdict = '🐺 JACKPOT SÓI GZW (x10)!!'; }
        else if (r1 === '💎') { mult = 5; verdict = '💎 NỔ HŨ KIM CƯƠNG (x5)!!'; }
        else { mult = 3; verdict = '🎉 TRÙNG 3 BIỂU TƯỢNG (x3)!'; }
      } else if (r1 === r2 || r2 === r3 || r1 === r3) {
        mult = 1.5;
        verdict = '✨ Trùng 2 biểu tượng (x1.5)!';
      }

      const refId = `arcade:spin:${Date.now()}:${userId}`;
      const net = mult > 0 ? Math.round(bet * (mult - 1)) : -bet;
      if (net > 0) eco.addCoins(guildId, userId, net, 'arcade', 'spin-win', refId);
      else if (net < 0) eco.spendCoins(guildId, userId, Math.abs(net), 'arcade', 'spin-loss', refId);
      eco.progressQuests(guildId, userId, 'play', 1);
      const after = eco.getWallet(guildId, userId);

      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: net > 0 ? GZW_COLORS.success : GZW_COLORS.danger,
          section: 'GZW Entertainment • Spin Slots',
          title: '🎰 Máy Quay GZW Slots',
          description: [
            `╔═══════════╗\n║  ${r1} │ ${r2} │ ${r3}  ║\n╚═══════════╝`,
            `**${verdict}**`,
            '',
            `• **Biến động:** ${net >= 0 ? `✅ **+${net.toLocaleString('vi-VN')}**` : `❌ **${net.toLocaleString('vi-VN')}**`} ${gzw.currency.emoji}`,
            `• **Số dư hiện tại:** \`${after.balance.toLocaleString('vi-VN')}\` ${gzw.currency.emoji}`
          ].join('\n')
        })]
      });
    }

    // ==================== /arcade minigames cũ ====================
    let title;
    let description;
    let reward = 0;

    if (sub === 'bau-cua') {
      title = '🎲 Bầu cua';
      const pick = interaction.options.getString('linh-vat');
      const chosen = symbols.find((item) => item.value === pick);
      const rolled = symbols[Math.floor(Math.random() * symbols.length)];
      const win = rolled.value === pick;
      if (win) reward = 40;
      description = `Bạn chọn ${chosen.emoji} **${chosen.name}**. Kết quả: ${rolled.emoji} **${rolled.name}**. ${win ? 'Bạn thắng!' : 'Chúc may mắn lần sau.'}`;
    } else if (sub === 'mine') {
      title = '💣 Dò mìn';
      const bomb = Math.floor(Math.random() * 9) + 1;
      const pick = interaction.options.getInteger('o');
      if (pick !== bomb) reward = 35;
      description = `Bot chọn ô **${bomb}** làm mìn. Lượt mò ngẫu nhiên của bạn rơi vào ô **${pick}**. ${pick !== bomb ? 'Tránh mìn thành công!' : 'Đạp phải mìn!'}`;
    } else if (sub === 'tower') {
      title = '🗼 Leo tháp';
      const height = 1 + Math.floor(Math.random() * 8);
      const survived = Math.random() > 0.35;
      reward = survived ? 20 * height : 10;
      description = survived
        ? `Bạn leo được **${height}/8 tầng** và giữ vững đến đỉnh nhánh!`
        : `Bạn leo được **${height}/8 tầng** rồi rơi ở tầng kế tiếp. Đừng bỏ cuộc!`;
    } else if (sub === 'horse') {
      title = '🐎 Đua ngựa';
      const pick = interaction.options.getInteger('ngua');
      const winner = 1 + Math.floor(Math.random() * 3);
      if (pick === winner) reward = 50;
      description = `Bạn chọn Ngựa **${pick}**. Ngựa **${winner}** về nhất. ${pick === winner ? 'Chiến thắng!' : 'Ngựa khác đã bứt tốc trước.'}`;
    } else {
      title = '🐲 Đánh boss';
      const damage = 30 + Math.floor(Math.random() * 71);
      const win = damage >= 75;
      reward = win ? 80 : 15;
      description = `Phe bạn gây **${damage} sát thương** lên Boss. ${win ? 'Boss bị đánh bại!' : 'Boss còn máu; lần sau mạnh hơn nhé.'}`;
    }

    if (reward > 0) {
      eco.addCoins(guildId, userId, reward, 'arcade', sub, `arcade:${sub}:${Date.now()}:${userId}`);
    }
    eco.progressQuests(guildId, userId, 'play', 1);
    const wallet = eco.getWallet(guildId, userId);
    const embed = new EmbedBuilder().setColor(gzw.brandColor).setTitle(title).setDescription(description)
      .addFields({ name: 'Thưởng', value: reward ? `+${reward} tiền ảo` : 'Không có thưởng', inline: true }, { name: 'Số dư', value: `${wallet.balance.toLocaleString('vi-VN')} tiền ảo`, inline: true });
    return interaction.reply({ embeds: [embed] });
  }
};
