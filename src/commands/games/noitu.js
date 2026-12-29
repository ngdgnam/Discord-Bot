'use strict';

const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const db = require('../../database/db');
const game = require('../../games/noitu/engine');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

module.exports = {
  group: 'Nối Từ',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('noitu')
    .setDescription('Hệ thống Nối Từ Tiếng Việt GZW (60.000+ từ): bật/tắt, ván mới, độ khó, gợi ý, từ điển & BXH')
    .setDMPermission(false)
    .addSubcommand((s) => s.setName('add').setDescription('(Quản trị) Bật trò chơi Nối Từ GZW trong kênh hiện tại')
      .addStringOption((o) => o.setName('mode').setDescription('Chế độ chơi (bỏ trống để chọn qua nút)').addChoices(
        { name: '🤖 Chơi với Bot', value: 'bot' },
        { name: '⚔️ PvP — người chơi nối với nhau', value: 'pvp' }
      ))
      .addStringOption((o) => o.setName('do-kho').setDescription('Độ khó Bot (khi chơi với Bot)').addChoices(
        { name: '🌱 Dễ', value: 'easy' },
        { name: '⚖️ Thường (mặc định)', value: 'normal' },
        { name: '🔥 Khó (gài bẫy đường cụt)', value: 'hard' }
      )))
    .addSubcommand((s) => s.setName('remove').setDescription('(Quản trị) Tắt trò chơi Nối Từ trong kênh hiện tại'))
    .addSubcommand((s) => s.setName('new').setDescription('Bắt đầu hoặc reset ván Nối Từ mới trong kênh hiện tại'))
    .addSubcommand((s) => s.setName('hint').setDescription('Gợi ý một vài cụm từ có thể nối tiếp trong ván hiện tại'))
    .addSubcommand((s) => s.setName('stats').setDescription('Xem thống kê Nối Từ (trận thắng, tổng từ, kỷ lục) của bạn hoặc thành viên')
      .addUserOption((o) => o.setName('user').setDescription('Thành viên cần xem')))
    .addSubcommand((s) => s.setName('leaderboard').setDescription('Xem bảng xếp hạng Top 10 cao thủ Nối Từ của server'))
    .addSubcommand((s) => s.setName('mode').setDescription('(Quản trị) Đổi chế độ, độ khó hoặc thêm/xoá/tra cứu kho từ điển Nối Từ')
      .addStringOption((o) => o.setName('mode').setDescription('Chế độ mới').addChoices(
        { name: '🤖 Chơi với Bot', value: 'bot' },
        { name: '⚔️ PvP — người chơi nối với nhau', value: 'pvp' }
      ))
      .addStringOption((o) => o.setName('do-kho').setDescription('Độ khó Bot').addChoices(
        { name: '🌱 Dễ', value: 'easy' },
        { name: '⚖️ Thường', value: 'normal' },
        { name: '🔥 Khó', value: 'hard' }
      ))
      .addStringOption((o) => o.setName('them-tu').setDescription('Thêm cụm từ 2 tiếng vào kho từ điển đóng góp').setMaxLength(50))
      .addStringOption((o) => o.setName('xoa-tu').setDescription('Xoá cụm từ đã tự thêm khỏi kho đóng góp').setMaxLength(50))
      .addStringOption((o) => o.setName('kiem-tra-tu').setDescription('Kiểm tra cụm từ 2 tiếng có trong từ điển không').setMaxLength(50)))
    .addSubcommand((s) => s.setName('blacklist').setDescription('(Quản trị) Chặn, gỡ chặn hoặc xem danh sách từ bị cấm dùng trong Nối Từ')
      .addStringOption((o) => o.setName('hanh-dong').setDescription('Thao tác').setRequired(true).addChoices(
        { name: '🚫 Thêm từ vào danh sách cấm', value: 'add' },
        { name: '✅ Gỡ từ khỏi danh sách cấm', value: 'remove' },
        { name: '📋 Xem danh sách từ bị cấm', value: 'list' }
      ))
      .addStringOption((o) => o.setName('tu').setDescription('Cụm từ cần cấm / gỡ cấm').setMaxLength(50)))
    .addSubcommand((s) => s.setName('reset').setDescription('(Quản trị) Reset sạch ván Nối Từ hiện tại tại kênh này')),

  async execute(interaction, client) {
    const sub = interaction.options.getSubcommand();
    const isAdmin = Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild));

    if (sub === 'blacklist') {
      if (!isAdmin) return interaction.reply({ content: '❌ Chỉ Quản trị viên (`Manage Server`) mới được quản lý Blacklist Nối Từ.', flags: MessageFlags.Ephemeral });
      const act = interaction.options.getString('hanh-dong', true);
      const rawWord = (interaction.options.getString('tu') || '').trim().toLowerCase();
      if (act === 'list') {
        const rows = db.prepare('SELECT word FROM noitu_blacklist WHERE guildId = ? ORDER BY word ASC LIMIT 50').all(interaction.guildId);
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.warning,
            section: 'GZW Nối Từ • Blacklist',
            title: `🚫 Danh Sách Từ Cấm (${rows.length})`,
            description: rows.length ? rows.map((r) => `\`${r.word}\``).join(' · ') : '*Chưa có từ nào bị cấm.*'
          })],
          flags: MessageFlags.Ephemeral
        });
      }
      if (!rawWord) return interaction.reply({ content: '❌ Vui lòng nhập `tu` cần thao tác.', flags: MessageFlags.Ephemeral });
      if (act === 'add') {
        db.prepare('INSERT OR IGNORE INTO noitu_blacklist (guildId, word, addedBy, createdAt) VALUES (?, ?, ?, ?)')
          .run(interaction.guildId, rawWord, interaction.user.id, Date.now());
        return interaction.reply({ content: `🚫 Đã chặn từ **\`${rawWord}\`** khỏi trò chơi Nối Từ server!`, flags: MessageFlags.Ephemeral });
      }
      db.prepare('DELETE FROM noitu_blacklist WHERE guildId = ? AND word = ?').run(interaction.guildId, rawWord);
      return interaction.reply({ content: `✅ Đã gỡ **\`${rawWord}\`** khỏi danh sách cấm Nối Từ.`, flags: MessageFlags.Ephemeral });
    }

    if (sub === 'reset') {
      if (!isAdmin) return interaction.reply({ content: '❌ Chỉ Quản trị viên mới được Reset ván Nối Từ.', flags: MessageFlags.Ephemeral });
      if (!game.getChannel(interaction.channelId)) {
        return interaction.reply({ content: 'ℹ️ Kênh này chưa bật Nối Từ.', flags: MessageFlags.Ephemeral });
      }
      const started = game.startGame(interaction.channelId);
      if (!started) return interaction.reply({ content: '✅ Đã Reset ván Nối Từ!' });
      return interaction.reply({ content: '🔄 **Đã Reset & mở ván Nối Từ mới!**', embeds: [game.buildStartEmbed(client, started)], components: [game.buildActionRow()] });
    }

    if (sub === 'add') {
      if (!isAdmin) return interaction.reply({ content: '❌ Bạn cần quyền **Quản lý máy chủ** để bật Nối Từ.', flags: MessageFlags.Ephemeral });
      const mode = interaction.options.getString('mode');
      const diff = interaction.options.getString('do-kho') || 'normal';
      const dict = game.getDictionarySize();

      if (!mode) {
        game.addChannel(interaction.channelId, interaction.guildId, 'bot', diff);
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.primary,
            section: 'GZW Nối Từ • Thiết Lập Kênh',
            title: '🔗 Đã Bật Nối Từ GZW!',
            description: [
              `📍 **Kênh:** <#${interaction.channelId}>`,
              `📚 **Từ điển:** **\`${dict.total.toLocaleString('vi-VN')}\`** từ tiếng Việt *(gồm \`${dict.custom}\` từ đóng góp)*`,
              '',
              '👉 **Chọn chế độ chơi bằng nút bên dưới** để bot mở màn ngay lập tức!'
            ].join('\n')
          })],
          components: [game.buildModePickerRow()]
        });
      }

      game.addChannel(interaction.channelId, interaction.guildId, mode, diff);
      const started = game.startGame(interaction.channelId);
      if (!started) return interaction.reply({ content: '✅ Đã bật Nối Từ! Dùng `/noitu new` để bắt đầu.' });
      return interaction.reply({ embeds: [game.buildStartEmbed(client, started)], components: [game.buildActionRow()] });
    }

    if (sub === 'remove') {
      if (!isAdmin) return interaction.reply({ content: '❌ Bạn cần quyền **Quản lý máy chủ** để tắt game.', flags: MessageFlags.Ephemeral });
      if (!game.removeChannel(interaction.channelId)) return interaction.reply({ content: 'ℹ️ Kênh này chưa bật Nối Từ.', flags: MessageFlags.Ephemeral });
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.warning,
          section: 'GZW Nối Từ • Đã Tắt',
          description: `✅ Đã tắt trò chơi Nối Từ tại <#${interaction.channelId}>.`
        })]
      });
    }

    if (sub === 'new') {
      if (!game.getChannel(interaction.channelId)) {
        return interaction.reply({ content: 'ℹ️ Kênh này chưa bật Nối Từ. Quản trị viên dùng `/noitu add` để bật.', flags: MessageFlags.Ephemeral });
      }
      const started = game.startGame(interaction.channelId);
      if (!started) return interaction.reply({ content: '❌ Không tìm được từ mở màn phù hợp. Thử lại sau nhé.', flags: MessageFlags.Ephemeral });
      return interaction.reply({ embeds: [game.buildStartEmbed(client, started)], components: [game.buildActionRow()] });
    }

    if (sub === 'hint') {
      const hints = game.getHints(interaction.channelId, 4);
      if (!hints.length) return interaction.reply({ content: 'ℹ️ Kênh chưa có ván Nối Từ nào đang chạy.', flags: MessageFlags.Ephemeral });
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.info,
          section: 'GZW Nối Từ • Gợi Ý',
          description: `💡 Bạn có thể nối tiếp bằng:\n> ${hints.map((w) => `**\`${w}\`**`).join(' · ')}`
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    if (sub === 'stats') {
      const user = interaction.options.getUser('user') || interaction.user;
      const stats = game.getStats(interaction.guildId, user.id);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: 'GZW Nối Từ • Hồ Sơ Cá Nhân',
          title: `🔗 Thống Kê Nối Từ — ${user.username}`,
          thumbnail: user.displayAvatarURL({ size: 256 }),
          fields: [
            { name: '🏆 Trận thắng', value: `\`${stats.wins || 0}\``, inline: true },
            { name: '🔤 Tổng từ đã nối', value: `\`${stats.totalWords}\``, inline: true },
            { name: '🔥 Chuỗi hiện tại', value: `\`${stats.currentStreak}\``, inline: true },
            { name: '👑 Kỷ lục chuỗi', value: `\`${stats.bestStreak}\``, inline: true }
          ]
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    if (sub === 'leaderboard') {
      const rows = game.getLeaderboard(interaction.guildId, 10);
      const medals = ['🥇', '🥈', '🥉'];
      const description = rows.length
        ? rows.map((row, i) => `${medals[i] || `\`#${i + 1}\``} <@${row.userId}> — **${row.wins || 0}** thắng · kỷ lục **${row.bestStreak}** · \`${row.totalWords}\` từ`).join('\n')
        : '*Chưa có dữ liệu. Bắt đầu bằng `/noitu add` và `/noitu new` nhé!*';
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: 'GZW Nối Từ • Bảng Xếp Hạng',
          title: `🏆 Top 10 Cao Thủ Nối Từ — ${interaction.guild.name}`,
          description
        })],
        allowedMentions: { parse: [] }
      });
    }

    // sub === 'mode'
    if (!isAdmin) return interaction.reply({ content: '❌ Bạn cần quyền **Quản lý máy chủ** để dùng lệnh này.', flags: MessageFlags.Ephemeral });
    const addWord = interaction.options.getString('them-tu');
    const delWord = interaction.options.getString('xoa-tu');
    const chkWord = interaction.options.getString('kiem-tra-tu');
    const mode = interaction.options.getString('mode');
    const diff = interaction.options.getString('do-kho');

    if (chkWord) {
      const res = game.checkWord(chkWord);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: res.valid ? GZW_COLORS.success : GZW_COLORS.warning,
          section: 'GZW Nối Từ • Tra Cứu Từ Điển',
          description: res.valid
            ? `✅ Cụm từ **\`${res.phrase}\`** **CÓ** trong từ điển${res.isCustom ? ' *(từ đóng góp)*' : ''}!\n> 🔗 Số nhánh nối tiếp: **\`${res.nextCount}\`** từ.`
            : `❌ Cụm từ **\`${res.phrase || chkWord}\`** chưa có trong từ điển. ${res.reason || 'Thêm bằng `/noitu mode them-tu:...`'}`
        })],
        flags: MessageFlags.Ephemeral
      });
    }
    if (addWord) {
      const res = game.addCustomWord(addWord);
      if (!res.ok) {
        return interaction.reply({
          content: res.error === 'EXISTS' ? `ℹ️ Từ **\`${res.phrase}\`** đã có sẵn!` : '❌ Từ nối phải gồm đúng **2 tiếng tiếng Việt**.',
          flags: MessageFlags.Ephemeral
        });
      }
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'GZW Nối Từ • Đóng Góp Từ Điển',
          description: `✅ Đã bổ sung **\`${res.phrase}\`** vào kho từ điển bền vững!\n> 📚 Tổng kho từ hiện tại: **\`${res.total.toLocaleString('vi-VN')}\`** từ.`
        })]
      });
    }
    if (delWord) {
      const res = game.removeCustomWord(delWord);
      if (!res.ok) return interaction.reply({ content: `❌ Không tìm thấy **\`${res.phrase}\`** trong danh sách từ tự thêm.`, flags: MessageFlags.Ephemeral });
      return interaction.reply({ content: `🗑️ Đã xoá **\`${res.phrase}\`** khỏi kho từ đóng góp.`, flags: MessageFlags.Ephemeral });
    }

    const ch = game.getChannel(interaction.channelId);
    if (!ch) return interaction.reply({ content: 'ℹ️ Kênh này chưa bật Nối Từ. Dùng `/noitu add` trước nhé.', flags: MessageFlags.Ephemeral });
    const targetMode = mode || ch.mode || 'bot';
    const targetDiff = diff || ch.difficulty || 'normal';
    game.setMode(interaction.channelId, targetMode, targetDiff);
    const started = game.startGame(interaction.channelId);
    return interaction.reply({
      embeds: [started
        ? game.buildStartEmbed(client, started)
        : gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW Nối Từ • Đổi Chế Độ',
            description: `✅ Đã chuyển sang chế độ **${targetMode === 'bot' ? `Chơi với Bot (${game.getDifficultyLabel(targetDiff)})` : 'PvP'}**.`
          })],
      components: [game.buildActionRow()]
    });
  }
};
