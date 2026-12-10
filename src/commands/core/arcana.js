'use strict';

const {
  SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags
} = require('discord.js');
const arcana = require('../../services/arcana');
const tarotData = require('../../services/tarotData');
const core = require('../../config/core');

async function autocompleteOwnedOrClaimed(interaction, onlyOwned) {
  const focused = interaction.options.getFocused(true);
  const q = String(focused.value || '').toLowerCase();
  arcana.ensureDeckInitialized(interaction.guildId);
  const overview = arcana.getDeckOverview(interaction.guildId);
  const list = onlyOwned
    ? overview.claimed.filter((c) => c.ownerId === interaction.user.id)
    : overview.claimed;
  const matches = list
    .map((c) => ({ c, meta: arcana.getCardMeta(c.cardIndex) }))
    .filter(({ c, meta }) =>
      c.tarotId.toLowerCase().includes(q) ||
      meta.en.toLowerCase().includes(q) ||
      meta.vi.toLowerCase().includes(q)
    )
    .slice(0, 25);
  return interaction.respond(
    matches.map(({ c, meta }) => ({
      name: `${c.tarotId} · ${meta.numeral} ${meta.vi} (${meta.en})`.slice(0, 100),
      value: c.tarotId
    }))
  ).catch(() => {});
}

module.exports = {
  group: 'THE LOST ARCANA',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('arcana')
    .setDescription('THE LOST ARCANA: Hệ thống 78 lá Tarot độc nhất toàn server, liên kết, cộng hưởng & tranh đoạt')
    .setDMPermission(false)
    .addSubcommand((sub) => sub
      .setName('seek')
      .setDescription(`Khám phá Phế Tích Arcana để truy tìm bản gốc 78 lá Tarot (${arcana.SEEK_COST} Coin)`))
    .addSubcommand((sub) => sub
      .setName('collection')
      .setDescription('Xem lá Tarot sở hữu, Arcana Load, Quá Tải & Cộng Hưởng')
      .addUserOption((o) => o.setName('nguoi').setDescription('Xem bộ bài của người khác (tuỳ chọn)')))
    .addSubcommand((sub) => sub
      .setName('attune')
      .setDescription('Liên kết (Attune) một lá Tarot bạn sở hữu vào ô sức mạnh')
      .addStringOption((o) => o.setName('la-bai').setDescription('Chọn lá bài').setRequired(true).setAutocomplete(true)))
    .addSubcommand((sub) => sub
      .setName('activate')
      .setDescription('Kích hoạt quyền năng của lá Tarot đã liên kết')
      .addStringOption((o) => o.setName('la-bai').setDescription('Chọn lá bài').setRequired(true).setAutocomplete(true)))
    .addSubcommand((sub) => sub
      .setName('deactivate')
      .setDescription('Tạm tắt kích hoạt lá Tarot để giảm Arcana Load')
      .addStringOption((o) => o.setName('la-bai').setDescription('Chọn lá bài').setRequired(true).setAutocomplete(true)))
    .addSubcommand((sub) => sub.setName('capacity').setDescription('Mở rộng giới hạn ô liên kết Tarot (tối đa 5 ô)'))
    .addSubcommand((sub) => sub.setName('stabilize').setDescription('Thanh tẩy giảm Arcana Corruption (80 Coin)'))
    .addSubcommand((sub) => sub
      .setName('duel')
      .setDescription('Thách đấu tranh đoạt lá Tarot của người chơi khác (cần đối thủ đồng ý)')
      .addUserOption((o) => o.setName('doi-thu').setDescription('Người sở hữu lá bài').setRequired(true))
      .addStringOption((o) => o.setName('la-bai').setDescription('Lá bài muốn tranh đoạt').setRequired(true).setAutocomplete(true)))
    .addSubcommand((sub) => sub
      .setName('transfer')
      .setDescription('Chuyển nhượng lá Tarot của bạn cho người chơi khác')
      .addUserOption((o) => o.setName('nguoi-nhan').setDescription('Người nhận').setRequired(true))
      .addStringOption((o) => o.setName('la-bai').setDescription('Lá bài chuyển nhượng').setRequired(true).setAutocomplete(true)))
    .addSubcommand((sub) => sub.setName('world').setDescription('Xem toàn cảnh 78 lá Tarot trên server & Nhật ký sở hữu')),

  async autocomplete(interaction) {
    const sub = interaction.options.getSubcommand(false);
    const onlyOwned = sub !== 'duel';
    return autocompleteOwnedOrClaimed(interaction, onlyOwned);
  },

  async execute(interaction) {
    const guildId = interaction.guildId;
    const userId = interaction.user.id;
    const sub = interaction.options.getSubcommand();

    if (sub === 'seek') {
      const res = arcana.seekArcana(guildId, userId);
      if (res.error === 'COOLDOWN') return interaction.reply({ content: `⏳ Chờ **${res.waitSec}s** nữa để tiếp tục truy tìm.`, flags: MessageFlags.Ephemeral });
      if (res.error === 'NOT_ENOUGH_COINS') return interaction.reply({ content: `❌ Cần **${res.cost}** ${core.currency.emoji} để thám hiểm Phế Tích Arcana (hiện có ${res.bal}).`, flags: MessageFlags.Ephemeral });
      if (res.error === 'ALL_CLAIMED') return interaction.reply({ content: '🌌 Toàn bộ 78 lá Tarot trên server đều đã có chủ! Hãy dùng `/arcana duel` để tranh đoạt!', flags: MessageFlags.Ephemeral });

      if (!res.found) {
        return interaction.reply({
          content: `🕯️ Bạn đã tìm kiếm khắp Phế Tích Arcana nhưng chưa thấy bản gốc nào. Nhặt được **+${res.dustReward}** ${core.currency.emoji} Bụi Arcana.`
        });
      }

      const embed = new EmbedBuilder()
        .setColor(res.meta.arcana === 'major' ? 0xf59e0b : 0x8b5cf6)
        .setTitle(`🃏 PHÁT HIỆN BẢN GỐC ĐỘC NHẤT: ${res.meta.numeral} · ${res.meta.vi}!`)
        .setDescription([
          `**Mã định danh:** \`${res.card.tarotId}\` · **Tên tiếng Anh:** ${res.meta.en}`,
          `**Phân loại:** ${res.meta.arcana === 'major' ? '🌟 Major Arcana (Ẩn Chính)' : '✨ Minor Arcana (Ẩn Phụ)'} · **Nguyên tố:** ${res.meta.element}`,
          `**Từ khóa:** ${res.meta.kw}`,
          '',
          `> _"${res.meta.up}"_`,
          '',
          'Dùng `/arcana attune` và `/arcana activate` để khai mở quyền năng!'
        ].join('\n'));
      return interaction.reply({ embeds: [embed] });
    }

    if (sub === 'collection') {
      const target = interaction.options.getUser('nguoi') || interaction.user;
      const state = arcana.computeUserLoad(guildId, target.id);
      const embed = new EmbedBuilder()
        .setColor(state.totalCorruption >= 80 ? 0xdc2626 : 0x7c3aed)
        .setTitle(`🃏 Bộ Bài Lost Arcana — ${target.username}`)
        .setDescription([
          `📦 **Sở hữu:** ${state.owned.length} lá · 🔗 **Liên kết:** ${state.attuned.length}/${state.profile.maxSlots} ô · ⚡ **Đang kích hoạt:** ${state.active.length}`,
          `${state.tier.emoji} **Arcana Load:** **${state.totalCorruption}%** — **${state.tier.label}** (_${state.tier.desc}_)`,
          state.resonances.length
            ? `✨ **Cộng hưởng đang bật:** ${state.resonances.map((r) => `**${r.name}** (${r.bonus})`).join(' · ')}`
            : '✨ **Cộng hưởng:** _Chưa kích hoạt cặp cộng hưởng nào_'
        ].join('\n'));

      if (state.owned.length) {
        embed.addFields({
          name: '📜 Danh sách lá bài sở hữu',
          value: state.owned.slice(0, 20).map((c) => {
            const m = arcana.getCardMeta(c.cardIndex);
            const st = c.activationStatus ? '⚡ Kích hoạt' : c.attunementStatus === 'attuned' ? '🔗 Đã liên kết' : '📦 Trong kho';
            return `\`${c.tarotId}\` **${m.numeral} ${m.vi}** (${m.arcana === 'major' ? 'Ẩn Chính' : 'Ẩn Phụ'}) — ${st}`;
          }).join('\n')
        });
      }
      return interaction.reply({ embeds: [embed] });
    }

    if (sub === 'attune') {
      const tarotId = interaction.options.getString('la-bai', true);
      const res = arcana.attuneCard(guildId, userId, tarotId);
      if (res.error === 'NOT_OWNER') return interaction.reply({ content: '❌ Bạn không sở hữu lá bài này.', flags: MessageFlags.Ephemeral });
      if (res.error === 'ALREADY_ATTUNED') return interaction.reply({ content: '🔗 Lá bài này đã được liên kết rồi.', flags: MessageFlags.Ephemeral });
      if (res.error === 'MAX_SLOTS') return interaction.reply({ content: `⚠️ Đã đạt giới hạn **${res.maxSlots} ô liên kết**! Dùng \`/arcana capacity\` để mở rộng.`, flags: MessageFlags.Ephemeral });
      return interaction.reply({ content: `🔗 Đã liên kết thành công **${res.meta.numeral} · ${res.meta.vi}** (\`${tarotId}\`)!` });
    }

    if (sub === 'activate') {
      const tarotId = interaction.options.getString('la-bai', true);
      const res = arcana.activateCard(guildId, userId, tarotId);
      if (res.error === 'COLLAPSED') return interaction.reply({ content: '💀 Arcana Corruption đang ở mức **Sụp Đổ (100%+)**! Hãy dùng `/arcana stabilize` để thanh tẩy.', flags: MessageFlags.Ephemeral });
      if (res.error === 'NOT_OWNER') return interaction.reply({ content: '❌ Bạn không sở hữu lá bài này.', flags: MessageFlags.Ephemeral });
      if (res.error === 'NOT_ATTUNED') return interaction.reply({ content: '⚠️ Cần `/arcana attune` lá bài này trước khi kích hoạt!', flags: MessageFlags.Ephemeral });
      if (res.error === 'ALREADY_ACTIVE') return interaction.reply({ content: '⚡ Lá bài này đang được kích hoạt.', flags: MessageFlags.Ephemeral });
      return interaction.reply({
        content: `⚡ Đã kích hoạt **${res.meta.numeral} · ${res.meta.vi}**! Arcana Load hiện tại: **${res.state.totalCorruption}%** (${res.state.tier.emoji} ${res.state.tier.label}).`
      });
    }

    if (sub === 'deactivate') {
      const tarotId = interaction.options.getString('la-bai', true);
      const res = arcana.deactivateCard(guildId, userId, tarotId);
      if (res.error === 'NOT_OWNER') return interaction.reply({ content: '❌ Bạn không sở hữu lá bài này.', flags: MessageFlags.Ephemeral });
      return interaction.reply({ content: `💤 Đã tắt kích hoạt **${res.meta.numeral} · ${res.meta.vi}** để giảm tải.` });
    }

    if (sub === 'capacity') {
      const res = arcana.upgradeCapacity(guildId, userId);
      if (res.error === 'MAX_CAPACITY') return interaction.reply({ content: '👑 Bạn đã mở khóa tối đa **5 ô liên kết Tarot**!', flags: MessageFlags.Ephemeral });
      if (res.error === 'NOT_ENOUGH_COINS') return interaction.reply({ content: `❌ Cần **${res.cost}** ${core.currency.emoji} để mở ô liên kết tiếp theo (hiện có ${res.bal}).`, flags: MessageFlags.Ephemeral });
      return interaction.reply({ content: `✨ Đã mở rộng **Arcana Capacity** lên **${res.maxSlots} ô liên kết** (-${res.cost} Coin)!` });
    }

    if (sub === 'stabilize') {
      const res = arcana.stabilizeArcana(guildId, userId);
      if (res.error === 'NOT_ENOUGH_COINS') return interaction.reply({ content: `❌ Cần **${res.cost}** ${core.currency.emoji} để ổn định Arcana.`, flags: MessageFlags.Ephemeral });
      return interaction.reply({ content: `🕯️ Đã ổn định Arcana Corruption (-${res.cost} Coin)! Độ quá tải nền giảm còn **${res.corruption}%**.` });
    }

    if (sub === 'transfer') {
      const toUser = interaction.options.getUser('nguoi-nhan', true);
      const tarotId = interaction.options.getString('la-bai', true);
      if (toUser.bot) return interaction.reply({ content: '❌ Không thể chuyển nhượng cho bot.', flags: MessageFlags.Ephemeral });
      const res = arcana.transferCard(guildId, userId, toUser.id, tarotId);
      if (res.error === 'SELF_TRANSFER') return interaction.reply({ content: '❌ Không thể tự chuyển cho chính mình.', flags: MessageFlags.Ephemeral });
      if (res.error === 'NOT_OWNER') return interaction.reply({ content: '❌ Bạn không sở hữu lá bài này.', flags: MessageFlags.Ephemeral });
      if (res.error === 'LOCKED') return interaction.reply({ content: `🔒 Lá bài đang trong thời gian khóa giao dịch (**còn ${res.waitHours} giờ**).`, flags: MessageFlags.Ephemeral });
      return interaction.reply({ content: `📜 Đã chuyển nhượng **${res.meta.numeral} · ${res.meta.vi}** (\`${tarotId}\`) cho <@${toUser.id}>! (Đã ghi vào Sổ Cái & khóa giao dịch 24h)` });
    }

    if (sub === 'duel') {
      const target = interaction.options.getUser('doi-thu', true);
      const tarotId = interaction.options.getString('la-bai', true);
      if (target.id === userId || target.bot) return interaction.reply({ content: '❌ Mục tiêu thách đấu không hợp lệ.', flags: MessageFlags.Ephemeral });
      const overview = arcana.getDeckOverview(guildId);
      const card = overview.claimed.find((c) => c.tarotId === tarotId && c.ownerId === target.id);
      if (!card) return interaction.reply({ content: `❌ <@${target.id}> không sở hữu lá \`${tarotId}\`.`, flags: MessageFlags.Ephemeral });
      const meta = arcana.getCardMeta(card.cardIndex);

      const embed = new EmbedBuilder()
        .setColor(0xdc2626)
        .setTitle('⚔️ Lời Thách Đấu Tranh Đoạt Tarot (Arcana Duel)')
        .setDescription(`<@${userId}> thách đấu <@${target.id}> để tranh đoạt lá bài độc nhất **${meta.numeral} · ${meta.vi}** (\`${tarotId}\`)!`);
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`arcana:duel_accept:${userId}:${target.id}:${tarotId}`).setLabel('Chấp nhận Duel').setEmoji('⚔️').setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId(`arcana:duel_decline:${userId}:${target.id}:${tarotId}`).setLabel('Từ chối').setEmoji('✖️').setStyle(ButtonStyle.Secondary)
      );
      return interaction.reply({ content: `<@${target.id}>`, embeds: [embed], components: [row], allowedMentions: { users: [target.id] } });
    }

    if (sub === 'world') {
      const overview = arcana.getDeckOverview(guildId);
      const history = arcana.getTransferHistory(guildId, 8);
      const embed = new EmbedBuilder()
        .setColor(0x0f172a)
        .setTitle('🌌 Toàn Cảnh 78 Lá The Lost Arcana')
        .setDescription(`Đã có chủ: **${overview.claimedCount}/${overview.total}** lá · Vô chủ: **${overview.unclaimedCount}** lá`)
        .addFields(
          {
            name: '👑 Các lá đã có chủ (mới nhất)',
            value: overview.claimed.length
              ? overview.claimed.slice(0, 15).map((c) => {
                  const m = arcana.getCardMeta(c.cardIndex);
                  return `\`${c.tarotId}\` **${m.numeral} ${m.vi}** → <@${c.ownerId}>`;
                }).join('\n')
              : '_Chưa có lá bài nào được tìm thấy._',
            inline: false
          },
          {
            name: '📜 Sổ Cái Chuyển Nhượng Gần Nhất',
            value: history.length
              ? history.map((h) => `\`${h.tarotId}\` [${h.method}] ${h.fromUserId ? `<@${h.fromUserId}>` : 'Phế Tích'} → <@${h.toUserId}>`).join('\n')
              : '_Chưa có lịch sử giao dịch._',
            inline: false
          }
        );
      return interaction.reply({ embeds: [embed] });
    }
  }
};
