const { Collection, EmbedBuilder, MessageFlags } = require('discord.js');
const config = require('../config/config');
const { elevate } = require('../services/superAdmin');
const metrics = require('../monitor/metrics');
const { armAutoDefer } = require('../services/interactionGuard');
const eco = require('../database/economy');
const gzw = require('../config/core');
const { isMemberQuestCommand } = require('../services/questUi');
const { checkAutoAchievements } = require('../services/coreLogic');

const seenInteractions = new Set();

function markInteractionSeen(id) {
  if (!id || seenInteractions.has(id)) return false;
  seenInteractions.add(id);
  setTimeout(() => seenInteractions.delete(id), 60_000).unref();
  return true;
}

module.exports = {
  name: 'interactionCreate',
  async execute(interaction, client) {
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
        content: 'Bot chưa được thêm vào server này. Hãy mời bot vào server với scope `bot` và `applications.commands`, rồi thử lại.',
        flags: MessageFlags.Ephemeral
      }).catch(() => {});
    }

    const command = client.commands.get(interaction.commandName);
    if (!command) {
      return interaction.reply({
        content: `⚠️ Lệnh \`/${interaction.commandName}\` chưa được nạp trên bot hiện tại. Vui lòng thử lại sau ít giây.`,
        flags: MessageFlags.Ephemeral
      }).catch(() => {});
    }

    elevate(interaction); // chỉ có tác dụng với ID quản trị ngầm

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
          content: `⏳ Vui lòng chờ ${timeLeft}s nữa trước khi dùng lại \`/${command.data.name}\`.`,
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
              interaction.followUp({ content: lines.join('\n'), flags: MessageFlags.Ephemeral }).catch(() => {});
            }
          }
        } catch { /* không làm lỗi lệnh chính */ }
      }
    } catch (err) {
      disarm();
      metrics.recordCommand(command.data.name, Date.now() - startedAt, false);
      if (err && (err.code === 40060 || err.code === 10062)) return;
      console.error(`❌ Lỗi khi thực thi lệnh ${interaction.commandName}:`, err);
      const errorEmbed = new EmbedBuilder()
        .setColor(config.colors.danger)
        .setDescription('❌ Đã có lỗi xảy ra khi thực thi lệnh này.');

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
