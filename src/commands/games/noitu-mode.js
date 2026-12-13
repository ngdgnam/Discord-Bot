'use strict';

const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const game = require('../../games/noitu/engine');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

module.exports = {
  group: 'Nối Từ',
  cooldown: 5,
  data: new SlashCommandBuilder()
    .setName('noitu-mode')
    .setDescription('Đổi chế độ, độ khó hoặc quản lý kho từ điển đóng góp Nối Từ')
    .setDMPermission(false)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption((option) => option.setName('mode').setDescription('Chế độ mới').addChoices(
      { name: '🤖 Chơi với Bot', value: 'bot' },
      { name: '⚔️ PvP — người chơi nối với nhau', value: 'pvp' }
    ))
    .addStringOption((option) => option.setName('do-kho').setDescription('Độ khó Bot (Dễ / Thường / Khó)').addChoices(
      { name: '🌱 Dễ', value: 'easy' },
      { name: '⚖️ Thường', value: 'normal' },
      { name: '🔥 Khó', value: 'hard' }
    ))
    .addStringOption((option) => option.setName('them-tu').setDescription('Thêm 1 cụm từ 2 tiếng mới vào từ điển (lưu bền vững ngoài src/)').setMaxLength(50))
    .addStringOption((option) => option.setName('xoa-tu').setDescription('Xoá 1 cụm từ đã tự thêm khỏi từ điển đóng góp').setMaxLength(50))
    .addStringOption((option) => option.setName('kiem-tra-tu').setDescription('Kiểm tra 1 cụm từ 2 tiếng có trong từ điển không').setMaxLength(50)),

  async execute(interaction, client) {
    if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild)) {
      return interaction.reply({ content: '❌ Bạn cần quyền **Quản lý máy chủ** để dùng lệnh này.', flags: MessageFlags.Ephemeral });
    }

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
            ? `✅ Cụm từ **\`${res.phrase}\`** **CÓ** trong từ điển${res.isCustom ? ' *(từ đóng góp)*' : ''}!\n> 🔗 Số nhánh có thể nối tiếp: **\`${res.nextCount}\`** từ.`
            : `❌ Cụm từ **\`${res.phrase || chkWord}\`** chưa có trong từ điển. ${res.reason || 'Bạn có thể thêm bằng `/noitu-mode them-tu:...`'}`
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    if (addWord) {
      const res = game.addCustomWord(addWord);
      if (!res.ok) {
        return interaction.reply({
          content: res.error === 'EXISTS'
            ? `ℹ️ Từ **\`${res.phrase}\`** đã có sẵn trong từ điển rồi!`
            : '❌ Từ nối phải gồm đúng **2 tiếng tiếng Việt** (ví dụ: `học sinh`).',
          flags: MessageFlags.Ephemeral
        });
      }
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'GZW Nối Từ • Đóng Góp Từ Điển',
          description: `✅ Đã bổ sung cụm từ **\`${res.phrase}\`** vào kho từ điển bền vững (\`data/noitu-custom-words.json\`)!\n> 📚 Tổng kho từ hiện tại: **\`${res.total.toLocaleString('vi-VN')}\`** từ.`
        })]
      });
    }

    if (delWord) {
      const res = game.removeCustomWord(delWord);
      if (!res.ok) {
        return interaction.reply({ content: `❌ Không tìm thấy **\`${res.phrase}\`** trong danh sách từ tự thêm.`, flags: MessageFlags.Ephemeral });
      }
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.warning,
          section: 'GZW Nối Từ • Xoá Từ Đóng Góp',
          description: `🗑️ Đã xoá **\`${res.phrase}\`** khỏi kho từ đóng góp.`
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    const ch = game.getChannel(interaction.channelId);
    if (!ch) {
      return interaction.reply({ content: 'ℹ️ Kênh này chưa bật Nối Từ. Dùng `/noitu-add` trước nhé.', flags: MessageFlags.Ephemeral });
    }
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
