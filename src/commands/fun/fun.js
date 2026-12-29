'use strict';

const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');
const rp = require('../../services/gzwRoleplay');

const ANSWERS = [
  'Chắc chắn rồi.', 'Có vẻ ổn đấy.', 'Mọi dấu hiệu đều nói là có.', 'Cứ làm đi, đừng ngần ngại.',
  'Hỏi lại sau nhé, sói chưa nghe rõ.', 'Chưa thể nói trước được.', 'Thử tập trung rồi hỏi lại.',
  'Đừng đặt nhiều hy vọng.', 'Câu trả lời là không.', 'Khá đáng ngờ.', 'Nên cân nhắc lại.'
];

const HOWLS = [
  'Đàn sói mạnh nhờ từng con sói biết giữ nhịp cho cả bầy.',
  'Đêm nay trăng sáng, hợp để bắt đầu việc bạn đã trì hoãn.',
  'Săn mồi không cần vội, cần đúng hướng gió.',
  'Một tiếng tru đủ gọi cả bầy, hãy rủ ai đó cùng chơi.',
  'Sói đơn độc đi nhanh, nhưng cả bầy đi xa.',
  'Hôm nay hãy giúp một thành viên mới; mai họ sẽ giúp lại bạn.',
  'Dấu chân nhỏ hôm nay là con đường lớn ngày mai.'
];

module.exports = {
  group: 'Giải trí',
  cooldown: 2,
  data: new SlashCommandBuilder()
    .setName('fun')
    .setDescription('Tổ hợp giải trí nhanh GZW: Quả cầu 8ball, Chọn giúp, Tung xúc xắc, Tung xu & Tiếng tru')
    .addSubcommand((s) => s.setName('8ball').setDescription('Hỏi quả cầu tiên tri một câu có/không')
      .addStringOption((o) => o.setName('cau-hoi').setDescription('Câu hỏi của bạn').setRequired(true).setMaxLength(200)))
    .addSubcommand((s) => s.setName('choose').setDescription('Để bot chọn giúp một phương án ngẫu nhiên')
      .addStringOption((o) => o.setName('lua-chon').setDescription('Các lựa chọn cách nhau bằng dấu phẩy (vd: pizza, phở, bún)').setRequired(true).setMaxLength(300)))
    .addSubcommand((s) => s.setName('dice').setDescription('Tung xúc xắc ngẫu nhiên')
      .addIntegerOption((o) => o.setName('so-mat').setDescription('Số mặt (mặc định 6)').setMinValue(2).setMaxValue(1000))
      .addIntegerOption((o) => o.setName('so-vien').setDescription('Số viên xúc xắc (mặc định 1)').setMinValue(1).setMaxValue(10)))
    .addSubcommand((s) => s.setName('flip').setDescription('Tung đồng xu vui (Sấp / Ngửa)'))
    .addSubcommand((s) => s.setName('howl').setDescription('Nghe một tiếng tru truyền cảm hứng của bầy sói GZW'))
    .addSubcommandGroup((g) => g
      .setName('rp')
      .setDescription('🎭 29 Hành động Roleplay & Biểu cảm Anime tương tác GZW')
      .addSubcommand((s) => s.setName('love').setDescription('💖 Hành động tình cảm: hug, embrace, pat, pet, boop, ily, feed, bow, blush')
        .addStringOption((o) => o.setName('hanh-dong').setDescription('Chọn hành động').setRequired(true)
          .addChoices(...rp.getChoicesByGroup('love')))
        .addUserOption((o) => o.setName('user').setDescription('Người nhận (bỏ trống = tự tương tác)'))
        .addStringOption((o) => o.setName('loi-nhan').setDescription('Lời nhắn kèm theo (tuỳ chọn)').setMaxLength(150)))
      .addSubcommand((s) => s.setName('playful').setDescription('😜 Hành động vui nhộn: bite, bonk, poke, pout, bully, kidnap, eat, eepy, run')
        .addStringOption((o) => o.setName('hanh-dong').setDescription('Chọn hành động').setRequired(true)
          .addChoices(...rp.getChoicesByGroup('playful')))
        .addUserOption((o) => o.setName('user').setDescription('Người nhận (bỏ trống = tự tương tác)'))
        .addStringOption((o) => o.setName('loi-nhan').setDescription('Lời nhắn kèm theo (tuỳ chọn)').setMaxLength(150)))
      .addSubcommand((s) => s.setName('combat').setDescription('💥 Hành động mạnh mẽ: punch, kick, slap, rage, kill')
        .addStringOption((o) => o.setName('hanh-dong').setDescription('Chọn hành động').setRequired(true)
          .addChoices(...rp.getChoicesByGroup('combat')))
        .addUserOption((o) => o.setName('user').setDescription('Mục tiêu (bỏ trống = tự tương tác)'))
        .addStringOption((o) => o.setName('loi-nhan').setDescription('Lời nhắn kèm theo (tuỳ chọn)').setMaxLength(150)))
      .addSubcommand((s) => s.setName('stats').setDescription('📊 Xem thống kê số lần tương tác Roleplay đã gửi & nhận')
        .addUserOption((o) => o.setName('user').setDescription('Thành viên muốn xem (bỏ trống = bạn)')))),

  async execute(interaction, client) {
    const group = interaction.options.getSubcommandGroup(false);
    if (group === 'rp') return rp.handleRoleplaySubcommand(interaction, client);
    const sub = interaction.options.getSubcommand();

    if (sub === '8ball') {
      const q = interaction.options.getString('cau-hoi', true);
      const a = ANSWERS[Math.floor(Math.random() * ANSWERS.length)];
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: 'GZW Fun • Quả Cầu Tiên Tri',
          title: '🎱 Quả Cầu Tiên Tri GZW',
          fields: [{ name: 'Câu hỏi', value: q }, { name: 'Trả lời', value: a }]
        })],
        allowedMentions: { parse: [] }
      });
    }

    if (sub === 'choose') {
      const opts = interaction.options.getString('lua-chon', true).split(',').map((s) => s.trim()).filter(Boolean);
      if (opts.length < 2) return interaction.reply({ content: '❌ Cho ít nhất 2 lựa chọn, cách nhau bằng dấu phẩy.', flags: MessageFlags.Ephemeral });
      if (opts.length > 20) return interaction.reply({ content: '❌ Tối đa 20 lựa chọn.', flags: MessageFlags.Ephemeral });
      return interaction.reply({ content: `🤔 GZW chọn giúp bạn: **${opts[Math.floor(Math.random() * opts.length)]}**`, allowedMentions: { parse: [] } });
    }

    if (sub === 'dice') {
      const sides = interaction.options.getInteger('so-mat') ?? 6;
      const count = interaction.options.getInteger('so-vien') ?? 1;
      const rolls = Array.from({ length: count }, () => 1 + Math.floor(Math.random() * sides));
      const sum = rolls.reduce((a, b) => a + b, 0);
      return interaction.reply(`🎲 ${interaction.user} tung **${count}d${sides}**: ${rolls.join(' + ')}${count > 1 ? ` = **${sum}**` : ''}`);
    }

    if (sub === 'flip') {
      return interaction.reply(`🪙 ${interaction.user} tung đồng xu: **${Math.random() < 0.5 ? 'Sấp' : 'Ngửa'}**`);
    }

    return interaction.reply({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.primary,
        section: 'GZW Fun • Bầy Sói GZW',
        title: '🐺 Tiếng Tru Của Bầy',
        description: HOWLS[Math.floor(Math.random() * HOWLS.length)]
      })]
    });
  }
};
