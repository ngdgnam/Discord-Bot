'use strict';

const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const tarot = require('../../services/tarot');
const nm = require('../../services/nekoMaySystems');
const { GZW_COLORS, gzwDivider, gzwEmbed } = require('../../services/theme');
const core = require('../../config/core');

const SPREAD_CHOICES = Object.values(tarot.SPREADS).map((s) => ({
  name: s.name,
  value: s.id
}));

module.exports = {
  group: 'Giải trí',
  cooldown: 4,
  data: new SlashCommandBuilder()
    .setName('tarot')
    .setDescription('Bói bài Tarot 78 lá Rider-Waite: trải bài hàng ngày, tình yêu, sự nghiệp, Yes/No & tra cứu')
    .setDMPermission(false)
    .addSubcommand((sub) => sub
      .setName('daily')
      .setDescription('Rút lá bài Tarot định mệnh hôm nay (+10 GZW Coin mỗi ngày)'))
    .addSubcommand((sub) => sub
      .setName('read')
      .setDescription('Trải bài Tarot theo chủ đề (1 lá, 3 lá, Tình yêu, Sự nghiệp, Ngôi sao 5 lá)')
      .addStringOption((o) => o.setName('kieu-trai').setDescription('Chọn kiểu trải bài').setRequired(true).addChoices(...SPREAD_CHOICES))
      .addStringOption((o) => o.setName('cau-hoi').setDescription('Câu hỏi hoặc điều bạn muốn hỏi vũ trụ (tuỳ chọn)').setMaxLength(180))
      .addBooleanOption((o) => o.setName('la-nguoc').setDescription('Cho phép rút lá bài ngược (Reversed)? (mặc định: Có)')))
    .addSubcommand((sub) => sub
      .setName('yesno')
      .setDescription('Hỏi bài Tarot Có hay Không (Yes/No) cho một câu hỏi cụ thể')
      .addStringOption((o) => o.setName('cau-hoi').setDescription('Câu hỏi Có/Không của bạn').setRequired(true).setMinLength(3).setMaxLength(180)))
    .addSubcommand((sub) => sub
      .setName('card')
      .setDescription('Tra cứu ý nghĩa chi tiết bất kỳ lá nào trong 78 lá Tarot')
      .addStringOption((o) => o.setName('ten-la').setDescription('Nhập tên tiếng Việt hoặc tiếng Anh của lá bài').setRequired(true).setAutocomplete(true)))
    .addSubcommand((sub) => sub
      .setName('history')
      .setDescription('Xem nhật ký các lần trải bài Tarot gần nhất của bạn'))
    .addSubcommand((sub) => sub
      .setName('stats')
      .setDescription('Xem thống kê Tarot của bạn (tổng lượt rút, lá gặp nhiều nhất, tỉ lệ Xuôi/Ngược)'))
    .addSubcommand((sub) => sub
      .setName('boibaitay')
      .setDescription('Bói Bài Tây 32/52 lá truyền thống Việt Nam (luận Quá khứ • Hiện tại • Kết quả)')
      .addIntegerOption((o) => o.setName('bo-bai').setDescription('Chọn bộ bài 32 lá truyền thống hoặc 52 lá đầy đủ').addChoices(
        { name: '🃏 Bộ 32 lá truyền thống (7 → Át)', value: 32 },
        { name: '🎴 Bộ 52 lá đầy đủ (2 → Át)', value: 52 }
      ))
      .addStringOption((o) => o.setName('cau-hoi').setDescription('Điều bạn đang băn khoăn muốn xem quẻ (tuỳ chọn)').setMaxLength(160)))
    .addSubcommand((sub) => sub
      .setName('boihop')
      .setDescription('Bói vui độ hợp nhau giữa hai người kèm chỉ số đồng điệu & lời bình duyên dáng')
      .addUserOption((o) => o.setName('nguoi-kia').setDescription('Người bạn muốn bói độ hợp cùng').setRequired(true))
      .addUserOption((o) => o.setName('nguoi-thu-hai').setDescription('Hoặc chọn người thứ hai (bỏ trống = bói với chính bạn)')))
    .addSubcommand((sub) => sub
      .setName('boivui')
      .setDescription('Rút một quẻ vui nho nhỏ lấy năng lượng may mắn & nhận lộc GZW Coin cho hôm nay')),

  async autocomplete(interaction) {
    const focused = interaction.options.getFocused(true);
    if (focused.name !== 'ten-la') return interaction.respond([]).catch(() => {});
    const matches = tarot.searchCards(focused.value, 25);
    return interaction.respond(
      matches.map((c) => ({
        name: `${c.numeral} · ${c.vi} (${c.en}) — ${c.element}`.slice(0, 100),
        value: String(c.id)
      }))
    ).catch(() => {});
  },

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guildId;
    const userId = interaction.user.id;

    if (sub === 'daily') {
      await interaction.deferReply();
      const res = tarot.drawDailyTarot(guildId, userId);
      const rewardText = res.rewardCoins > 0
        ? `🎁 Thưởng rút bài hôm nay: +${res.rewardCoins} ${core.currency.name}`
        : `Lá bài cố định cho ngày ${res.dayKey} (quay lại vào ngày mai để rút lá mới!)`;
      const payload = tarot.buildReadingPayload({
        readingId: res.readingId || null,
        spreadKey: 'one',
        title: `🌟 Tarot Hôm Nay (${res.dayKey})`,
        draws: [res.draw],
        user: interaction.user,
        deepMode: true,
        extraFooter: rewardText
      });
      return interaction.editReply(payload);
    }

    if (sub === 'read') {
      await interaction.deferReply();
      const spreadKey = interaction.options.getString('kieu-trai', true);
      const question = interaction.options.getString('cau-hoi')?.trim() || null;
      const allowReversed = interaction.options.getBoolean('la-nguoc') ?? true;
      const spread = tarot.SPREADS[spreadKey] || tarot.SPREADS.three;

      const rawDraws = tarot.drawCards(spread.count, { allowReversed });
      const draws = rawDraws.map((d, idx) => ({
        ...d,
        positionLabel: spread.positions[idx] || `Lá ${idx + 1}`
      }));
      const readingId = tarot.saveReading(guildId, userId, { spread: spread.id, question, draws });

      const payload = tarot.buildReadingPayload({
        readingId,
        spreadKey: spread.id,
        title: spread.name,
        question,
        draws,
        user: interaction.user,
        deepMode: spread.count === 1
      });
      return interaction.editReply(payload);
    }

    if (sub === 'yesno') {
      await interaction.deferReply();
      const question = interaction.options.getString('cau-hoi', true).trim();
      const [picked] = tarot.drawCards(1, { allowReversed: true });
      const draw = { ...picked, positionLabel: 'Câu Trả Lời Vũ Trụ' };
      const verdict = tarot.computeYesNoVerdict(picked.card, picked.reversed);
      const readingId = tarot.saveReading(guildId, userId, { spread: 'yesno', question, draws: [draw] });

      const payload = tarot.buildReadingPayload({
        readingId,
        spreadKey: 'one',
        title: '⚖️ Tarot Có Hay Không (Yes / No)',
        question,
        draws: [draw],
        user: interaction.user,
        deepMode: true,
        yesNoVerdict: verdict
      });
      return interaction.editReply(payload);
    }

    if (sub === 'card') {
      const raw = interaction.options.getString('ten-la', true).trim();
      const card = /^\d+$/.test(raw) ? tarot.findCardById(Number(raw)) : tarot.searchCards(raw, 1)[0];
      if (!card) {
        return interaction.reply({ content: `❌ Không tìm thấy lá bài \`${raw}\`. Hãy chọn từ danh sách gợi ý 78 lá bài!`, flags: MessageFlags.Ephemeral });
      }
      await interaction.deferReply();
      return interaction.editReply(tarot.buildCardEncyclopediaPayload(card));
    }

    if (sub === 'history') {
      const rows = tarot.getUserHistory(guildId, userId, 8);
      if (!rows.length) {
        return interaction.reply({ content: '📭 Bạn chưa trải bài Tarot lần nào. Hãy thử `/tarot daily` hoặc `/tarot read` nhé!', flags: MessageFlags.Ephemeral });
      }
      const lines = rows.map((r) => {
        let items = [];
        try { items = JSON.parse(r.cardsJson || '[]'); } catch { items = []; }
        const cardNames = items.map((it) => {
          const c = tarot.findCardById(it.id);
          return c ? `${c.vi}${it.reversed ? ' (Ngược)' : ''}` : `#${it.id}`;
        }).join(' · ');
        const q = r.question ? `\n　└ _"${r.question.slice(0, 80)}"_` : '';
        return `• **${tarot.SPREADS[r.spread]?.name || r.spread}** (<t:${Math.floor(r.createdAt / 1000)}:R>)\n　└ 🃏 ${cardNames}${q}`;
      });
      const embed = new EmbedBuilder()
        .setColor(0x7c3aed)
        .setTitle(`📜 Nhật Ký Tarot Của ${interaction.user.username}`)
        .setDescription(lines.join('\n\n').slice(0, 4000))
        .setTimestamp();
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    if (sub === 'stats') {
      const st = tarot.getUserTarotStats(guildId, userId);
      const topText = st.topCard?.card
        ? `**${st.topCard.card.numeral}. ${st.topCard.card.vi}** (${st.topCard.count} lần)`
        : '_Chưa có dữ liệu_';
      const embed = new EmbedBuilder()
        .setColor(0xa855f7)
        .setAuthor({ name: `${interaction.user.username} • Thống Kê Tarot`, iconURL: interaction.user.displayAvatarURL() })
        .addFields(
          { name: '🔮 Tổng lượt trải bài', value: `**${st.totalReadings}** lần`, inline: true },
          { name: '🃏 Tổng lá đã rút', value: `**${st.totalCards}** lá`, inline: true },
          { name: '✨ Ẩn Chính (Major)', value: `**${st.majorCount}** lá`, inline: true },
          { name: '⬆️ Xuôi / 🔄 Ngược', value: `${st.uprightCount} Xuôi · ${st.reversedCount} Ngược`, inline: true },
          { name: '🌟 Lá bài duyên nhất', value: topText, inline: false }
        )
        .setFooter({ text: 'Dùng /tarot daily mỗi ngày để nhận thông điệp & +10 GZW Coin' });
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    if (sub === 'boibaitay') {
      const deckSize = interaction.options.getInteger('bo-bai') || 32;
      const question = interaction.options.getString('cau-hoi')?.trim() || null;
      const res = nm.drawBoiBaiTay(deckSize);
      const embed = gzwEmbed(interaction.client, {
        color: GZW_COLORS.primary,
        section: `Bói Bài Tây Truyền Thống • Bộ ${res.deckSize} Lá`,
        title: `🃏 Quẻ Bài Tây 3 Lá Của ${interaction.user.username}`,
        description: [
          question ? `> 💭 **Câu hỏi:** *“${question}”*\n` : '',
          ...res.picked.map((c, idx) => [
            `**${idx + 1}. ${c.position}:** ${c.suit.symbol} **${c.rankMeta.label} ${c.suit.name}**`,
            `　└ *${c.suit.domain}:* ${c.rankMeta.meaning}`
          ].join('\n')),
          '',
          gzwDivider('TỔNG LUẬN QUẺ BÀI'),
          res.verdict
        ].filter(Boolean).join('\n')
      });
      return interaction.reply({ embeds: [embed] });
    }

    if (sub === 'boihop') {
      const uTarget = interaction.options.getUser('nguoi-kia', true);
      const uSecond = interaction.options.getUser('nguoi-thu-hai') || interaction.user;
      const res = nm.computeBoiHop(uSecond, uTarget);
      const embed = gzwEmbed(interaction.client, {
        color: GZW_COLORS.rose,
        section: 'Bói Duyên Tương Hợp • Tần Số Vũ Trụ',
        title: `💞 Độ Hợp Nhau: ${uSecond.username} × ${uTarget.username} — ${res.total}%`,
        description: [
          `💖 **Tình cảm:**   ${res.heartBar}`,
          `💬 **Giao tiếp:**  ${res.talkBar}`,
          `⚡ **Độ ăn ý:**    ${res.syncBar}`,
          `🌟 **Tương lai:**  ${res.futureBar}`,
          '',
          `> ${res.comment}`
        ].join('\n')
      });
      return interaction.reply({ embeds: [embed] });
    }

    if (sub === 'boivui') {
      const res = nm.drawBoiVui(guildId, userId);
      const embed = gzwEmbed(interaction.client, {
        color: GZW_COLORS.gold,
        section: 'Quẻ Vui Hằng Ngày • Trạm Năng Lượng GZW',
        title: `🎴 Quẻ Hôm Nay Của ${interaction.user.username}: ${res.fortune.rank}`,
        description: [
          `> ✨ *“${res.fortune.tip}”*`,
          '',
          `🔢 **Con số may mắn:** \`${res.luckyNum}\``,
          `🎨 **Màu sắc hộ mệnh:** **${res.fortune.color}**`,
          `⏰ **Khung giờ đẹp:** \`${res.fortune.hour}\``,
          res.rewardCoins > 0
            ? `🎁 **Lộc đầu ngày:** **+${res.rewardCoins}** ${core.currency.emoji}`
            : '📌 *Bạn đã nhận lộc quẻ vui hôm nay rồi — hẹn sáng mai rút quẻ mới nhé!*'
        ].join('\n')
      });
      return interaction.reply({ embeds: [embed] });
    }
  }
};
