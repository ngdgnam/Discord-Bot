'use strict';

const { Collection, MessageFlags } = require('discord.js');
const { elevate } = require('../services/superAdmin');
const metrics = require('../monitor/metrics');
const { armAutoDefer } = require('../services/interactionGuard');
const eco = require('../database/economy');
const gzw = require('../config/core');
const { isMemberQuestCommand } = require('../services/questUi');
const { checkAutoAchievements } = require('../services/coreLogic');
const {
  GZW_COLORS,
  gzwDivider,
  gzwEmbed,
  attachGzwInteractionTheme
} = require('../services/theme');

const MAIN_CHAT_CHANNEL_ID = '1539497707834572800';
const MAIN_CHAT_EXEMPT_USER_ID = '1015763488938938388';
const MAIN_CHAT_ALLOWED_COMMANDS = new Set(['summary']);

const seenInteractions = new Set();

function markInteractionSeen(id) {
  if (!id || seenInteractions.has(id)) return false;
  seenInteractions.add(id);
  setTimeout(() => seenInteractions.delete(id), 60_000).unref();
  return true;
}

/**
 * Kiểm tra lệnh có phải "lệnh thành viên" bị giới hạn tại Main Chat (1539497707834572800) hay không.
 * Áp dụng cho tất cả mọi người (kể cả Admin/QTV), ngoại trừ lệnh `/summary` và tài khoản ngoại lệ ngầm.
 */
function isMemberCommandForMainChat(command, interaction) {
  if (!command || !command.data) return false;
  const cmdName = String(command.data.name || '').toLowerCase();
  if (MAIN_CHAT_ALLOWED_COMMANDS.has(cmdName)) return false;

  if (isMemberQuestCommand(command, interaction)) return true;

  // Các nhánh lệnh tiện ích thành viên nằm bên trong /server (customrole, net, stats)
  if (cmdName === 'server' && interaction?.options?.getSubcommandGroup) {
    try {
      const grp = interaction.options.getSubcommandGroup(false);
      const sub = interaction.options.getSubcommand?.(false);
      if (grp === 'customrole' || grp === 'net' || grp === 'network') return true;
      if (grp === 'stats' && sub !== 'filter') return true;
      if (grp === 'emoji' && sub === 'list') return true;
    } catch { /* bỏ qua */ }
  }
  return false;
}

function isBlockedInMainChat(command, interaction) {
  if (!interaction || interaction.channelId !== MAIN_CHAT_CHANNEL_ID) return false;
  if (interaction.user?.id === MAIN_CHAT_EXEMPT_USER_ID) return false;
  return isMemberCommandForMainChat(command, interaction);
}

function buildMainChatRestrictedEmbed(client, commandName) {
  return gzwEmbed(client, {
    color: GZW_COLORS.warning,
    section: 'Quy Tắc Kênh Trò Chuyện',
    title: '🚫 Kênh Này Không Hỗ Trợ Dùng Lệnh Bot',
    description: [
      `> Kênh <#${MAIN_CHAT_CHANNEL_ID}> là khu vực **Main Chat** dành riêng cho giao lưu & trò chuyện chung, nên lệnh \`/${commandName}\` đã bị khoá tại đây để tránh làm trôi tin nhắn.`,
      '',
      '💡 **Hướng dẫn:**',
      '• Vui lòng sang **kênh dùng lệnh bot** hoặc các kênh chuyên biệt khác trong server để sử dụng lệnh bình thường.',
      '• Riêng lệnh `/summary` vẫn được phép sử dụng tại kênh này để tóm tắt cuộc trò chuyện.',
      '',
      gzwDivider('GZW CHANNEL GUARD')
    ].join('\n'),
    footer: 'Thông báo này chỉ hiển thị riêng cho bạn'
  });
}

module.exports = {
  name: 'interactionCreate',
  MAIN_CHAT_CHANNEL_ID,
  isMemberCommandForMainChat,
  isBlockedInMainChat,
  buildMainChatRestrictedEmbed,
  async execute(interaction, client) {
    // Đồng bộ tự động phong cách GZW cho mọi phản hồi Embed của các hệ thống/nút bấm/lệnh
    if (interaction && (interaction.isRepliable?.() || typeof interaction.reply === 'function')) {
      const cmdForTheme = interaction.commandName ? client.commands.get(interaction.commandName) : null;
      attachGzwInteractionTheme(interaction, client, cmdForTheme?.group || 'Kosmos');
    }

    if (interaction.isAutocomplete()) {
      const command = client.commands.get(interaction.commandName);
      if (command && typeof command.autocomplete === 'function') {
        elevate(interaction);
        await command.autocomplete(interaction, client).catch(() => {});
      }
      return;
    }

    if (!interaction.isChatInputCommand()) return;
    if (!markInteractionSeen(interaction.id)) return;
    if (!interaction.inGuild() || !interaction.guild) {
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.warning,
          section: 'Hệ Thống',
          title: '⚠️ Chỉ Hỗ Trợ Trong Server',
          description: 'Bot chưa được thêm vào server này. Hãy mời bot vào server với scope `bot` và `applications.commands`, rồi thử lại.'
        })],
        flags: MessageFlags.Ephemeral
      }).catch(() => {});
    }

    const command = client.commands.get(interaction.commandName);
    if (!command) {
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.warning,
          section: 'Hệ Thống',
          title: '⏳ Lệnh Đang Đồng Bộ',
          description: `Lệnh \`/${interaction.commandName}\` đang được nạp trên hệ thống. Vui lòng thử lại sau ít giây.`
        })],
        flags: MessageFlags.Ephemeral
      }).catch(() => {});
    }

    // Giới hạn lệnh thành viên (trừ /summary) trên Main Chat 1539497707834572800 cho tất cả mọi người kể cả Admin
    if (isBlockedInMainChat(command, interaction)) {
      return interaction.reply({
        embeds: [buildMainChatRestrictedEmbed(client, command.data.name)],
        flags: MessageFlags.Ephemeral
      }).catch(() => {});
    }

    elevate(interaction); // chỉ có tác dụng với ID quản trị ngầm

    // Kiểm tra lệnh có bị tắt tạm thời qua /mod command-mute không (Admin/ManageGuild vẫn được dùng để mở lại)
    try {
      const ak = require('../services/arcaneKoya');
      const isMgr = interaction.memberPermissions?.has('ManageGuild') || interaction.memberPermissions?.has('Administrator');
      if (!isMgr && ak.isCommandMuted(interaction.guildId, interaction.channelId, command.data.name)) {
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.warning,
            section: 'GZW Moderation • Lệnh Tạm Khoá',
            description: `🔇 Lệnh \`/${command.data.name}\` hiện đang bị tạm khoá tại kênh này bởi Quản trị viên.`
          })],
          flags: MessageFlags.Ephemeral
        }).catch(() => {});
      }
    } catch { /* bỏ qua */ }

    // Cooldown đơn giản theo từng lệnh + user
    const cooldowns = client.cooldowns;
    if (!cooldowns.has(command.data.name)) cooldowns.set(command.data.name, new Collection());

    const now = Date.now();
    const timestamps = cooldowns.get(command.data.name);
    const cooldownAmount = (command.cooldown ?? 3) * 1000;

    if (timestamps.has(interaction.user.id)) {
      const expirationTime = timestamps.get(interaction.user.id) + cooldownAmount;
      if (now < expirationTime) {
        const timeLeft = ((expirationTime - now) / 1000).toFixed(1);
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.warning,
            section: 'Cooldown',
            title: '⏳ Thao Tác Quá Nhanh',
            description: `Vui lòng chờ **${timeLeft}s** nữa trước khi dùng lại lệnh \`/${command.data.name}\`.`
          })],
          flags: MessageFlags.Ephemeral
        }).catch(() => {});
      }
    }
    timestamps.set(interaction.user.id, now);
    setTimeout(() => timestamps.delete(interaction.user.id), cooldownAmount).unref();

    // Lệnh chạy chậm (DB, API, hosting nghẽn) thì tự defer trước mốc 3 giây của Discord.
    const disarm = command.autoDefer === false
      ? () => {}
      : armAutoDefer(interaction, { log: (msg) => process.stderr.write(`[interaction] ${msg}\n`) });

    const startedAt = Date.now();
    try {
      await command.execute(interaction, client);
      disarm();
      metrics.recordCommand(command.data.name, Date.now() - startedAt, true);

      // Nhiệm vụ dùng lệnh thành viên (loại trừ toàn bộ lệnh admin, QTV, nhân sự, cấp cao)
      if (isMemberQuestCommand(command, interaction)) {
        try {
          const completed = eco.progressQuests(interaction.guild.id, interaction.user.id, 'command', 1);
          if (completed.length) {
            await checkAutoAchievements(interaction.guild, interaction.user.id).catch(() => {});
            if (interaction.replied || interaction.deferred) {
              const lines = completed.map((q) => `✅ Hoàn thành nhiệm vụ **${q.name}** · **+${q.reward}** ${gzw.currency.emoji}`);
              interaction.followUp({
                embeds: [gzwEmbed(client, {
                  color: GZW_COLORS.success,
                  section: 'Nhiệm Vụ GZW',
                  title: '🏅 Hoàn Thành Nhiệm Vụ!',
                  description: lines.join('\n')
                })],
                flags: MessageFlags.Ephemeral
              }).catch(() => {});
            }
          }
        } catch { /* không làm lỗi lệnh chính */ }
      }
    } catch (err) {
      disarm();
      metrics.recordCommand(command.data.name, Date.now() - startedAt, false);
      if (err && (err.code === 40060 || err.code === 10062)) return;
      console.error(`❌ Lỗi khi thực thi lệnh ${interaction.commandName}:`, err);
      const errorEmbed = gzwEmbed(client, {
        color: GZW_COLORS.danger,
        section: 'Hệ Thống Cảnh Báo',
        title: '❌ Không Thể Thực Thi Lệnh',
        description: 'Đã xảy ra sự cố tạm thời khi xử lý lệnh này. Vui lòng thử lại sau giây lát!'
      });

      if (interaction.deferred && !interaction.replied) {
        await interaction.editReply({ embeds: [errorEmbed] }).catch(() => {});
      } else if (interaction.replied || interaction.deferred) {
        await interaction.followUp({ embeds: [errorEmbed], flags: MessageFlags.Ephemeral }).catch(() => {});
      } else {
        await interaction.reply({ embeds: [errorEmbed], flags: MessageFlags.Ephemeral }).catch(() => {});
      }
    }
  }
};
