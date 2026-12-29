'use strict';

const {
  SlashCommandBuilder,
  AttachmentBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  PermissionFlagsBits,
  ChannelType,
  MessageFlags
} = require('discord.js');
const eco = require('../../database/economy');
const gzw = require('../../config/core');
const counting = require('../../services/counting');
const loot = require('../../services/lootium');
const nm = require('../../services/nekoMaySystems');
const ak = require('../../services/arcaneKoya');
const expUi = require('../../services/gzwGamesExpansionUi');
const casinoVisuals = require('../../services/gzwCasinoVisuals');
const gzwMines = require('../../services/gzwMines');
const casinoSuite = require('../../services/gzwCasinoSuite');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');
const { isSuper } = require('../../services/superAdmin');

let arcadeRoundSeq = 500;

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
    .addSubcommand((sub) => sub.setName('bau-cua').setDescription('Chơi Bầu Cua 3 xúc xắc linh vật (chơi vui miễn phí hoặc đặt cược GZW Coin!)')
      .addStringOption((option) => option.setName('linh-vat').setDescription('Linh vật bạn chọn').setRequired(true).addChoices(...symbols))
      .addIntegerOption((option) => option.setName('cuoc').setDescription('Số GZW Coin muốn cược (10 – 1.000.000.000, bỏ trống = chơi vui)').setMinValue(10).setMaxValue(1000000000)))
    .addSubcommand((sub) => sub.setName('taixiu').setDescription('Chơi Tài Xỉu 3 xúc xắc (Tài, Xỉu, Chẵn, Lẻ, Bộ Ba Bão x15) kèm cầu 12 phiên')
      .addStringOption((o) => o.setName('cua').setDescription('Chọn cửa đặt').setRequired(true).addChoices(
        { name: '🔴 Tài (11 – 17) • x1.95', value: 'tai' },
        { name: '🔵 Xỉu (4 – 10) • x1.95', value: 'xiu' },
        { name: '⚡ Chẵn • x1.95', value: 'chan' },
        { name: '🔥 Lẻ • x1.95', value: 'le' },
        { name: '👑 Bão (Bộ Ba Đồng Nhất) • x15', value: 'bao' }
      ))
      .addIntegerOption((o) => o.setName('cuoc').setDescription('Số GZW Coin cược (0 = lắc vui không cược, tối đa 1.000.000.000)').setMinValue(0).setMaxValue(1000000000)))
    .addSubcommand((sub) => sub.setName('mine').setDescription('Sòng Dò Mìn GZW Pro (24 ô hoặc 3x3) — lật Kim cương 💎 nhân thưởng & Cash Out bất cứ lúc nào!')
      .addIntegerOption((option) => option.setName('cuoc').setDescription('Số GZW Coin cược (10 – 1.000.000.000, mặc định 100)').setMinValue(10).setMaxValue(1000000000))
      .addIntegerOption((option) => option.setName('min').setDescription('Số quả mìn (1 – 23 với bàn 24 ô, hoặc 1 – 8 với bàn 3x3; mặc định 3)').setMinValue(1).setMaxValue(23))
      .addStringOption((option) => option.setName('che-do').setDescription('Kích thước bàn chơi').addChoices(
        { name: '💣 Sòng Lớn 24 Ô (5x5 + nút Dừng)', value: '24' },
        { name: '⚡ Sòng Nhanh 3x3 (9 Ô + Cash Out)', value: '9' }
      )))
    .addSubcommand((sub) => sub.setName('tower').setDescription('Leo tháp, chọn tầng để tiếp tục'))
    .addSubcommand((sub) => sub.setName('horse').setDescription('Trường Đua Hoàng Kim GZW — 6 chiến mã ảnh PNG trực tiếp, cược Coin & đua chung!')
      .addIntegerOption((option) => option.setName('ngua').setDescription('Chọn chiến mã của bạn (1–6)').setRequired(true).addChoices(
        { name: '🐎 #1 Bạch Phong (x5.5)', value: 1 },
        { name: '🔥 #2 Hỏa Vũ (x4.2)', value: 2 },
        { name: '⚡ #3 Kim Lôi (x5.8)', value: 3 },
        { name: '🌑 #4 Hắc Ảnh (x5.2)', value: 4 },
        { name: '🌊 #5 Thanh Vân (x5.6)', value: 5 },
        { name: '💜 #6 Tử Điện (x6.1)', value: 6 }
      ))
      .addIntegerOption((option) => option.setName('cuoc').setDescription('Số GZW Coin cược (0 = chơi vui thắng +80 Coin, tối đa 1.000.000.000)').setMinValue(0).setMaxValue(1000000000)))
    .addSubcommand((sub) => sub.setName('boss').setDescription('Đánh boss ngẫu nhiên nhận thưởng'))
    .addSubcommand((sub) => sub.setName('color').setDescription('Cược chọn màu logo GZW (Có màu / Không màu)')
      .addStringOption((o) => o.setName('chon').setDescription('Chọn Có màu (yes) hoặc Không màu (no)').setRequired(true).addChoices(
        { name: '🌈 Có màu (Yes)', value: 'yes' },
        { name: '⬛ Không có màu (No)', value: 'no' }
      ))
      .addIntegerOption((o) => o.setName('cuoc').setDescription('Số GZW Coin cược (10 – 1.000.000.000)').setRequired(true).setMinValue(10).setMaxValue(1000000000)))
    .addSubcommand((sub) => sub.setName('spin').setDescription('Spin Slots — Quay máy ghép 3 biểu tượng giống nhau nhận GZW Coin')
      .addIntegerOption((o) => o.setName('cuoc').setDescription('Số GZW Coin cược (10 – 1.000.000.000)').setRequired(true).setMinValue(10).setMaxValue(1000000000)))
    .addSubcommand((sub) => sub.setName('random').setDescription('Chọn số ngẫu nhiên trong phạm vi chỉ định')
      .addIntegerOption((o) => o.setName('max').setDescription('Số lớn nhất (mặc định từ 1 tới max)').setRequired(true).setMinValue(1).setMaxValue(1000000))
      .addIntegerOption((o) => o.setName('min').setDescription('Số nhỏ nhất (mặc định: 1)').setMinValue(0).setMaxValue(999999)))
    .addSubcommand((sub) => sub.setName('math').setDescription('Tính toán nhanh biểu thức toán học')
      .addStringOption((o) => o.setName('bieu-thuc').setDescription('Biểu thức cần tính (vd: (12+8)*3, sqrt(144), 2^10)').setRequired(true).setMaxLength(100)))
    .addSubcommand((sub) => sub.setName('coinflip').setDescription('Tung đồng xu cược GZW Coin solo hoặc thách đấu thành viên khác')
      .addStringOption((o) => o.setName('mat').setDescription('Chọn mặt đồng xu').setRequired(true).addChoices(
        { name: '🪙 Ngửa (Heads)', value: 'heads' },
        { name: '🦅 Sấp (Tails)', value: 'tails' }
      ))
      .addIntegerOption((o) => o.setName('cuoc').setDescription('Số GZW Coin cược (10 – 1.000.000.000)').setRequired(true).setMinValue(10).setMaxValue(1000000000))
      .addUserOption((o) => o.setName('doi-thu').setDescription('Thách đấu 1v1 với người chơi khác (bỏ trống = solo nhà cái)')))
    .addSubcommand((sub) => sub.setName('dungeon').setDescription('Thám hiểm Hầm Ngục GZW — đi càng sâu thưởng càng lớn, tham sẽ mất trắng!')
      .addIntegerOption((o) => o.setName('cuoc').setDescription('Số GZW Coin đầu tư (20 – 1.000.000.000)').setRequired(true).setMinValue(20).setMaxValue(1000000000)))
    .addSubcommand((sub) => sub.setName('cactpot').setDescription('Mini Cactpot 3x3 — lật 3 ô bí mật rồi chọn 1 hàng trúng thưởng tới x10!')
      .addIntegerOption((o) => o.setName('cuoc').setDescription('Số GZW Coin cược (20 – 1.000.000.000)').setRequired(true).setMinValue(20).setMaxValue(1000000000)))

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
        .setDescription('Xem luật chơi, Điểm hồi sinh & toàn bộ lệnh Đếm Số GZW')))

    // ===== GZW CASINO HOÀNG GIA (/arcade casino ...) =====
    .addSubcommandGroup((group) => group
      .setName('casino')
      .setDescription('Sòng Bạc Hoàng Gia GZW: Jackpot, Baccarat, Rồng Hổ, Roulette, Xóc Đĩa, 3 Cây, Crash, Hi-Lo')
      .addSubcommand((sub) => sub.setName('bet').setDescription('Quay máy Casino Jackpot cược GZW Coin (20 – 1.000.000.000)')
        .addIntegerOption((o) => o.setName('cuoc').setDescription('Số GZW Coin muốn đặt cược (tối đa 1 tỷ)').setRequired(true).setMinValue(20).setMaxValue(1000000000)))
      .addSubcommand((sub) => sub.setName('baccarat').setDescription('Chơi Baccarat (Bài Cào 9 Nút) — chọn cửa Player / Banker / Tie x9')
        .addStringOption((o) => o.setName('cua').setDescription('Chọn cửa cược').setRequired(true).addChoices(
          { name: '🔵 Player (Con) • x2.0', value: 'player' },
          { name: '🔴 Banker (Cái) • x1.95', value: 'banker' },
          { name: '🟢 Tie (Hoà) • x9.0', value: 'tie' }
        ))
        .addIntegerOption((o) => o.setName('cuoc').setDescription('Số GZW Coin cược (10 – 1.000.000.000)').setRequired(true).setMinValue(10).setMaxValue(1000000000)))
      .addSubcommand((sub) => sub.setName('rongho').setDescription('Chơi Rồng Hổ (Dragon Tiger) — rút 1 lá quyết định thắng thua tức thì!')
        .addStringOption((o) => o.setName('cua').setDescription('Chọn cửa cược').setRequired(true).addChoices(
          { name: '🐉 Rồng (Dragon) • x2.0', value: 'dragon' },
          { name: '🐯 Hổ (Tiger) • x2.0', value: 'tiger' },
          { name: '⚖️ Hoà (Tie) • x9.0', value: 'tie' }
        ))
        .addIntegerOption((o) => o.setName('cuoc').setDescription('Số GZW Coin cược (10 – 1.000.000.000)').setRequired(true).setMinValue(10).setMaxValue(1000000000)))
      .addSubcommand((sub) => sub.setName('roulette').setDescription('Quay Roulette Hoàng Gia (0–36) — cược màu, chẵn/lẻ, nhóm số hoặc số chính xác x36!')
        .addIntegerOption((o) => o.setName('cuoc').setDescription('Số GZW Coin cược (10 – 1.000.000.000)').setRequired(true).setMinValue(10).setMaxValue(1000000000))
        .addStringOption((o) => o.setName('cua').setDescription('Chọn cửa cược (bỏ trống nếu đặt số chính xác)').addChoices(
          { name: '🔴 Đỏ • x2', value: 'red' },
          { name: '⚫ Đen • x2', value: 'black' },
          { name: '⚡ Chẵn • x2', value: 'even' },
          { name: '🔥 Lẻ • x2', value: 'odd' },
          { name: '1️⃣ Nhóm 1–12 • x3', value: 'dozen1' },
          { name: '2️⃣ Nhóm 13–24 • x3', value: 'dozen2' },
          { name: '3️⃣ Nhóm 25–36 • x3', value: 'dozen3' },
          { name: '🟢 Số 0 Xanh • x36', value: 'zero' }
        ))
        .addIntegerOption((o) => o.setName('so').setDescription('Hoặc đoán 1 con số chính xác (0 – 36) ăn x36').setMinValue(0).setMaxValue(36)))
      .addSubcommand((sub) => sub.setName('xocdia').setDescription('Xóc Đĩa 4 quân vị truyền thống — Chẵn/Lẻ, 3 Đỏ/3 Trắng, Tứ Tử x14!')
        .addStringOption((o) => o.setName('cua').setDescription('Chọn cửa đặt').setRequired(true).addChoices(
          { name: '⚡ Chẵn • x1.95', value: 'chan' },
          { name: '🔥 Lẻ • x1.95', value: 'le' },
          { name: '🔴 4 Đỏ (Tứ Tử Đỏ) • x14', value: '4do' },
          { name: '⚪ 4 Trắng (Tứ Tử Trắng) • x14', value: '4trang' },
          { name: '🎯 3 Đỏ 1 Trắng • x3.8', value: '3do' },
          { name: '🎯 3 Trắng 1 Đỏ • x3.8', value: '3trang' }
        ))
        .addIntegerOption((o) => o.setName('cuoc').setDescription('Số GZW Coin cược (10 – 1.000.000.000)').setRequired(true).setMinValue(10).setMaxValue(1000000000)))
      .addSubcommand((sub) => sub.setName('bacay').setDescription('Chơi Bài 3 Cây so điểm với Nhà Cái GZW (10 nút x2.5, Sáp x5!)')
        .addIntegerOption((o) => o.setName('cuoc').setDescription('Số GZW Coin cược (10 – 1.000.000.000)').setRequired(true).setMinValue(10).setMaxValue(1000000000)))
      .addSubcommand((sub) => sub.setName('crash').setDescription('Crash Tên Lửa — chọn mức nhân chốt lời (x1.1 – x50) trước khi nổ!')
        .addIntegerOption((o) => o.setName('cuoc').setDescription('Số GZW Coin cược (10 – 1.000.000.000)').setRequired(true).setMinValue(10).setMaxValue(1000000000))
        .addNumberOption((o) => o.setName('muc-chot').setDescription('Hệ số muốn chốt lời (vd: 1.5, 2.0, 5.0, tối đa 50)').setRequired(true).setMinValue(1.1).setMaxValue(50)))
      .addSubcommand((sub) => sub.setName('hilo').setDescription('Cao Thấp (Hi-Lo Bài Tây) — đoán lá tiếp theo cao hơn, thấp hơn hay bằng nhau!')
        .addStringOption((o) => o.setName('doan').setDescription('Dự đoán lá bài tiếp theo').setRequired(true).addChoices(
          { name: '📈 Cao Hơn • x1.95', value: 'high' },
          { name: '📉 Thấp Hơn • x1.95', value: 'low' },
          { name: '⚡ Bằng Nhau • x11', value: 'equal' }
        ))
        .addIntegerOption((o) => o.setName('cuoc').setDescription('Số GZW Coin cược (10 – 1.000.000.000)').setRequired(true).setMinValue(10).setMaxValue(1000000000)))
      .addSubcommand((sub) => sub.setName('jackpot').setDescription('Xem quỹ hũ Jackpot hiện tại và người nổ hũ gần nhất'))
      .addSubcommand((sub) => sub.setName('stats').setDescription('Xem thống kê lịch sử cược Casino của bạn hoặc thành viên')
        .addUserOption((o) => o.setName('user').setDescription('Thành viên cần xem (bỏ trống = chính bạn)')))
      .addSubcommand((sub) => sub.setName('mines-panel').setDescription('Đăng bảng Sòng Dò Mìn (24 Ô) Tự Động 24/7 ngay tại kênh (Quản trị)'))),

  async execute(interaction, client) {
    const guildId = interaction.guildId;
    const userId = interaction.user.id;
    const group = interaction.options.getSubcommandGroup(false);
    const sub = interaction.options.getSubcommand();

    // ==================== /arcade casino ... ====================
    if (group === 'casino') {
      if (sub === 'baccarat') {
        const res = casinoSuite.playBaccarat(client, guildId, userId, interaction.options.getString('cua', true), interaction.options.getInteger('cuoc', true));
        return res.ok ? interaction.reply({ embeds: [res.embed] }) : interaction.reply({ content: res.error, flags: MessageFlags.Ephemeral });
      }
      if (sub === 'rongho') {
        const res = casinoSuite.playRongHo(client, guildId, userId, interaction.options.getString('cua', true), interaction.options.getInteger('cuoc', true));
        return res.ok ? interaction.reply({ embeds: [res.embed] }) : interaction.reply({ content: res.error, flags: MessageFlags.Ephemeral });
      }
      if (sub === 'roulette') {
        const res = casinoSuite.playRoulette(client, guildId, userId, interaction.options.getString('cua') || 'red', interaction.options.getInteger('so'), interaction.options.getInteger('cuoc', true));
        return res.ok ? interaction.reply({ embeds: [res.embed] }) : interaction.reply({ content: res.error, flags: MessageFlags.Ephemeral });
      }
      if (sub === 'xocdia') {
        const res = casinoSuite.playXocDia(client, guildId, userId, interaction.options.getString('cua', true), interaction.options.getInteger('cuoc', true));
        return res.ok ? interaction.reply({ embeds: [res.embed] }) : interaction.reply({ content: res.error, flags: MessageFlags.Ephemeral });
      }
      if (sub === 'bacay') {
        const res = casinoSuite.playBaCay(client, guildId, userId, interaction.options.getInteger('cuoc', true));
        return res.ok ? interaction.reply({ embeds: [res.embed] }) : interaction.reply({ content: res.error, flags: MessageFlags.Ephemeral });
      }
      if (sub === 'crash') {
        const res = casinoSuite.playCrash(client, guildId, userId, interaction.options.getNumber('muc-chot', true), interaction.options.getInteger('cuoc', true));
        return res.ok ? interaction.reply({ embeds: [res.embed] }) : interaction.reply({ content: res.error, flags: MessageFlags.Ephemeral });
      }
      if (sub === 'hilo') {
        const res = casinoSuite.playHiLo(client, guildId, userId, interaction.options.getString('doan', true), interaction.options.getInteger('cuoc', true));
        return res.ok ? interaction.reply({ embeds: [res.embed] }) : interaction.reply({ content: res.error, flags: MessageFlags.Ephemeral });
      }

      if (sub === 'mines-panel') {
        if (!isCountAdmin(interaction)) {
          return interaction.reply({ content: '🚫 Chỉ Quản trị viên mới có thể đăng Sòng Dò Mìn Tự Động 24/7!', flags: MessageFlags.Ephemeral });
        }
        return interaction.reply(gzwMines.buildAutoMinesPanelPayload(client));
      }

      if (sub === 'jackpot') {
        const jp = ak.getJackpot(guildId);
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.primary,
            section: 'GZW Casino • Quỹ Nổ Hũ Jackpot',
            title: '🎰 QUỸ JACKPOT LUỸ TIẾN GZW',
            description: [
              `💰 **Quỹ hũ hiện tại:** **\`${jp.pool.toLocaleString('vi-VN')}\`** ${gzw.currency.emoji}`,
              jp.lastWinnerId
                ? `👑 **Người nổ hũ gần nhất:** <@${jp.lastWinnerId}> — **+${jp.lastWonAmount.toLocaleString('vi-VN')}** ${gzw.currency.emoji} (<t:${Math.floor(jp.lastWonAt / 1000)}:R>)`
                : '✨ *Chưa có ai nổ hũ! Quay trúng `7️⃣ 7️⃣ 7️⃣` để ôm trọn quỹ thưởng!*',
              '',
              '👉 Dùng `/arcade casino bet cuoc:<số-coin>` để thử vận may!'
            ].join('\n')
          })]
        });
      }

      if (sub === 'stats') {
        const target = interaction.options.getUser('user') || interaction.user;
        const st = ak.getCasinoStats(guildId, target.id);
        const winRate = st.bets > 0 ? Math.round((st.wins / st.bets) * 100) : 0;
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.info,
            section: 'GZW Casino • Thống Kê Cá Nhân',
            title: `🎰 Hồ Sơ Casino — ${target.username}`,
            thumbnail: target.displayAvatarURL({ size: 256 }),
            fields: [
              { name: '🎲 Tổng lượt quay', value: `\`${st.bets}\``, inline: true },
              { name: '🏆 Số lượt thắng', value: `\`${st.wins}\` (\`${winRate}%\`)`, inline: true },
              { name: '💸 Tổng cược', value: `\`${st.totalWagered.toLocaleString('vi-VN')}\` ${gzw.currency.emoji}`, inline: true },
              { name: '💰 Tổng thắng', value: `\`${st.totalWon.toLocaleString('vi-VN')}\` ${gzw.currency.emoji}`, inline: true }
            ]
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      const bet = interaction.options.getInteger('cuoc', true);
      const res = ak.playCasinoBet(guildId, userId, bet);
      if (!res.ok) {
        return interaction.reply({
          content: `❌ Bạn chỉ còn **\`${res.balance.toLocaleString('vi-VN')}\`** ${gzw.currency.emoji}, không đủ để cược **\`${res.bet.toLocaleString('vi-VN')}\`**!`,
          flags: MessageFlags.Ephemeral
        });
      }
      const line = `**[ ${res.reels.join('  |  ')} ]**`;
      const outcomeText = res.outcome === 'jackpot'
        ? `💥 **NỔ HŨ JACKPOT 7️⃣7️⃣7️⃣!!** Bạn ôm trọn **+${res.payout.toLocaleString('vi-VN')}** ${gzw.currency.emoji} *(gồm hũ \`${res.jackpotWon.toLocaleString('vi-VN')}\`)*!`
        : res.outcome === 'triple'
          ? `🎉 **TRÚNG BỘ BA!** Bạn nhận **+${res.payout.toLocaleString('vi-VN')}** ${gzw.currency.emoji}!`
          : res.outcome === 'pair'
            ? `✨ **TRÚNG ĐÔI!** Bạn nhận **+${res.payout.toLocaleString('vi-VN')}** ${gzw.currency.emoji}!`
            : `💨 Trượt rồi! Mất **-${res.bet.toLocaleString('vi-VN')}** ${gzw.currency.emoji} *(15% đã góp vào quỹ Jackpot)*.`;

      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: res.payout > 0 ? GZW_COLORS.success : GZW_COLORS.danger,
          section: 'GZW Casino • Kết Quả Quay',
          title: res.outcome === 'jackpot' ? '👑 JACKPOT NỔ HŨ!!' : '🎰 Máy Quay GZW Casino',
          description: [
            `# ${line}`,
            '',
            outcomeText,
            `> 💳 **Số dư:** **\`${res.balance.toLocaleString('vi-VN')}\`** ${gzw.currency.emoji} · 🏆 **Quỹ Jackpot:** **\`${res.pool.toLocaleString('vi-VN')}\`** ${gzw.currency.emoji}`
          ].join('\n')
        })]
      });
    }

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

    // ==================== /arcade coinflip | dungeon | cactpot (GZW Arcade) ====================
    if (sub === 'coinflip') {
      const pick = interaction.options.getString('mat', true);
      const bet = interaction.options.getInteger('cuoc', true);
      const opponent = interaction.options.getUser('doi-thu');
      const label = (v) => (v === 'heads' ? '🪙 Ngửa (Heads)' : '🦅 Sấp (Tails)');

      const myWallet = eco.getWallet(guildId, userId);
      if (myWallet.balance < bet) {
        return interaction.reply({ content: `❌ Bạn chỉ có \`${myWallet.balance.toLocaleString('vi-VN')}\` ${gzw.currency.emoji}, không đủ cược **${bet}**!`, flags: MessageFlags.Ephemeral });
      }

      // Solo vs Nhà cái
      if (!opponent || opponent.bot || opponent.id === userId) {
        const result = Math.random() < 0.5 ? 'heads' : 'tails';
        const win = pick === result;
        const refId = `arcade:cf:${Date.now()}:${userId}`;
        if (win) eco.addCoins(guildId, userId, bet, 'arcade', 'coinflip-win', refId);
        else eco.spendCoins(guildId, userId, bet, 'arcade', 'coinflip-loss', refId);
        eco.progressQuests(guildId, userId, 'play', 1);
        const after = eco.getWallet(guildId, userId);
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: win ? GZW_COLORS.success : GZW_COLORS.danger,
            section: 'GZW Arcade • Coinflip',
            title: win ? '🪙 Tung Đồng Xu — THẮNG!' : '🪙 Tung Đồng Xu — THUA!',
            description: `• **Bạn chọn:** ${label(pick)}\n• **Kết quả:** ${label(result)}\n• **Biến động:** ${win ? `✅ **+${bet.toLocaleString('vi-VN')}**` : `❌ **-${bet.toLocaleString('vi-VN')}**`} ${gzw.currency.emoji}\n• **Số dư:** \`${after.balance.toLocaleString('vi-VN')}\``
          })]
        });
      }

      // PvP Challenge
      const oppWallet = eco.getWallet(guildId, opponent.id);
      if (oppWallet.balance < bet) {
        return interaction.reply({ content: `⚠️ <@${opponent.id}> hiện không đủ **${bet.toLocaleString('vi-VN')}** ${gzw.currency.emoji} để nhận kèo!`, flags: MessageFlags.Ephemeral });
      }
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('cf_accept').setLabel('Chấp nhận kèo').setEmoji('🪙').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId('cf_decline').setLabel('Từ chối').setStyle(ButtonStyle.Secondary)
      );
      await interaction.reply({
        content: `<@${opponent.id}>`,
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: 'GZW Arcade • Thách Đấu Coinflip',
          title: '🪙 Kèo Coinflip 1v1!',
          description: `<@${userId}> thách đấu <@${opponent.id}> với mức cược **${bet.toLocaleString('vi-VN')}** ${gzw.currency.emoji}!\n• <@${userId}> chọn: ${label(pick)}\n• <@${opponent.id}> sẽ cầm mặt còn lại. Bấm nút trong 30 giây!`
        })],
        components: [row],
        allowedMentions: { users: [opponent.id] }
      });
      const msg = await interaction.fetchReply();
      const collector = msg.createMessageComponentCollector({ componentType: ComponentType.Button, filter: (b) => b.user.id === opponent.id, time: 30_000, max: 1 });
      collector.on('collect', async (btn) => {
        if (btn.customId === 'cf_decline') {
          return btn.update({ embeds: [gzwEmbed(client, { color: GZW_COLORS.warning, section: 'GZW Coinflip', description: `❌ <@${opponent.id}> đã từ chối kèo Coinflip.` })], components: [] });
        }
        if (eco.getWallet(guildId, userId).balance < bet || eco.getWallet(guildId, opponent.id).balance < bet) {
          return btn.update({ content: '⚠️ Một trong hai người không còn đủ Coin để chốt kèo.', components: [] });
        }
        const result = Math.random() < 0.5 ? 'heads' : 'tails';
        const winnerId = result === pick ? userId : opponent.id;
        const loserId = winnerId === userId ? opponent.id : userId;
        const ts = Date.now();
        eco.spendCoins(guildId, loserId, bet, 'arcade', 'coinflip-pvp-loss', `cfpvp:l:${ts}:${loserId}`);
        eco.addCoins(guildId, winnerId, bet, 'arcade', 'coinflip-pvp-win', `cfpvp:w:${ts}:${winnerId}`);
        return btn.update({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW Arcade • Kết Quả Coinflip 1v1',
            title: `🏆 <@${winnerId}> Chiến Thắng!`,
            description: `• **Đồng xu ra:** ${label(result)}\n• **Người thắng:** <@${winnerId}> (**+${bet.toLocaleString('vi-VN')}** ${gzw.currency.emoji})\n• **Người thua:** <@${loserId}> (**-${bet.toLocaleString('vi-VN')}** ${gzw.currency.emoji})`
          })],
          components: []
        });
      });
      collector.on('end', (c) => {
        if (c.size === 0) interaction.editReply({ content: '⌛ Kèo Coinflip đã hết hạn (30s).', components: [] }).catch(() => {});
      });
      return;
    }

    if (sub === 'dungeon') {
      const bet = interaction.options.getInteger('cuoc', true);
      const spent = eco.spendCoins(guildId, userId, bet, 'dungeon', 'Vào Hầm Ngục GZW');
      if (!spent.ok) {
        return interaction.reply({ content: `❌ Bạn chỉ có \`${spent.balance.toLocaleString('vi-VN')}\` ${gzw.currency.emoji}, không đủ vào Hầm Ngục!`, flags: MessageFlags.Ephemeral });
      }
      eco.progressQuests(guildId, userId, 'play', 1);

      const mults = [1.0, 1.3, 1.7, 2.3, 3.2, 5.0];
      const trapChances = [0, 0.22, 0.28, 0.35, 0.42, 0.5];
      let floor = 0;

      const buildDungeon = (ended = false, note = '') => {
        const currentLoot = Math.round(bet * mults[floor]);
        const embed = gzwEmbed(client, {
          color: ended ? (note.includes('Bẫy') ? GZW_COLORS.danger : GZW_COLORS.success) : GZW_COLORS.primary,
          section: 'GZW Dungeon • Hầm Ngục Kho Báu',
          title: `🏰 Hầm Ngục GZW — Tầng ${floor}/5`,
          description: [
            note || 'Bạn đang đứng trước cánh cửa Hầm Ngục. Đi càng sâu kho báu nhân càng lớn, nhưng tham lam gặp bẫy sẽ mất trắng!',
            '',
            `> 💰 **Kho báu hiện tại:** **${currentLoot.toLocaleString('vi-VN')}** ${gzw.currency.emoji} (\`x${mults[floor]}\`)`,
            floor < 5 && !ended ? `> ⚠️ **Rủi ro tầng ${floor + 1}:** \`${Math.round(trapChances[floor + 1] * 100)}%\` gặp bẫy · Thưởng tiếp: \`x${mults[floor + 1]}\`` : null
          ].filter(Boolean).join('\n')
        });
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('dng_next').setLabel(floor < 5 ? `Tiến vào Tầng ${floor + 1}` : 'Đã đến đáy').setEmoji('⚔️').setStyle(ButtonStyle.Primary).setDisabled(ended || floor >= 5),
          new ButtonBuilder().setCustomId('dng_cashout').setLabel(`Rút lui (+${currentLoot} Coin)`).setEmoji('🏃').setStyle(ButtonStyle.Success).setDisabled(ended || floor === 0)
        );
        return { embeds: [embed], components: ended ? [] : [row] };
      };

      await interaction.reply(buildDungeon(false));
      const msg = await interaction.fetchReply();
      const collector = msg.createMessageComponentCollector({ componentType: ComponentType.Button, filter: (b) => b.user.id === userId, time: 60_000 });
      let finished = false;

      collector.on('collect', async (btn) => {
        if (finished) return;
        if (btn.customId === 'dng_cashout') {
          finished = true;
          collector.stop('cashout');
          const payout = Math.round(bet * mults[floor]);
          eco.addCoins(guildId, userId, payout, 'dungeon', `Rút lui tầng ${floor}`, `dng:${Date.now()}:${userId}`);
          return btn.update(buildDungeon(true, `🏃 Bạn rút lui an toàn từ **Tầng ${floor}** và mang về **+${payout.toLocaleString('vi-VN')}** ${gzw.currency.emoji}!`));
        }

        floor += 1;
        if (Math.random() < trapChances[floor]) {
          finished = true;
          collector.stop('trap');
          return btn.update(buildDungeon(true, `💀 **Bẫy Hầm Ngục kích hoạt ở Tầng ${floor}!** Quái vật đã cướp sạch **${bet.toLocaleString('vi-VN')}** ${gzw.currency.emoji} của bạn!`));
        }

        if (floor >= 5) {
          finished = true;
          collector.stop('clear');
          const payout = Math.round(bet * mults[5]);
          eco.addCoins(guildId, userId, payout, 'dungeon', 'Chinh phục Tầng 5', `dng:${Date.now()}:${userId}`);
          return btn.update(buildDungeon(true, `👑 **CHINH PHỤC ĐỈNH HẦM NGỤC TẦNG 5!** Bạn ôm trọn kho báu **+${payout.toLocaleString('vi-VN')}** ${gzw.currency.emoji} (\`x5.0\`)!`));
        }
        return btn.update(buildDungeon(false, `✨ Bạn vượt qua **Tầng ${floor}** an toàn và tìm thấy rương kho báu!`));
      });

      collector.on('end', (_, reason) => {
        if (!finished && reason === 'time') {
          if (floor > 0) {
            const payout = Math.round(bet * mults[floor]);
            eco.addCoins(guildId, userId, payout, 'dungeon', `Tự rút tầng ${floor}`, `dng:to:${Date.now()}:${userId}`);
            interaction.editReply(buildDungeon(true, `⌛ Hết thời gian — tự động rút lui mang về **+${payout.toLocaleString('vi-VN')}** ${gzw.currency.emoji}!`)).catch(() => {});
          } else {
            eco.addCoins(guildId, userId, bet, 'dungeon', 'Hoàn tiền hết giờ', `dng:ref:${Date.now()}:${userId}`);
            interaction.editReply(buildDungeon(true, '⌛ Hết thời gian, đã hoàn tiền cược.')).catch(() => {});
          }
        }
      });
      return;
    }

    if (sub === 'cactpot') {
      const bet = interaction.options.getInteger('cuoc', true);
      const spent = eco.spendCoins(guildId, userId, bet, 'cactpot', 'Chơi Mini Cactpot');
      if (!spent.ok) {
        return interaction.reply({ content: `❌ Bạn chỉ có \`${spent.balance.toLocaleString('vi-VN')}\` ${gzw.currency.emoji}, không đủ cược Cactpot!`, flags: MessageFlags.Ephemeral });
      }
      eco.progressQuests(guildId, userId, 'play', 1);

      const board = loot.generateCactpotBoard();
      const revealed = new Set([Math.floor(Math.random() * 9)]); // Mở sẵn 1 ô
      const maxReveals = 4; // Tổng 4 ô được mở (1 mở sẵn + 3 người chơi chọn)
      const LINES = {
        r1: { label: 'Hàng 1', idx: [0, 1, 2] },
        r2: { label: 'Hàng 2', idx: [3, 4, 5] },
        r3: { label: 'Hàng 3', idx: [6, 7, 8] },
        c1: { label: 'Cột 1', idx: [0, 3, 6] },
        c2: { label: 'Cột 2', idx: [1, 4, 7] },
        c3: { label: 'Cột 3', idx: [2, 5, 8] },
        d1: { label: 'Chéo ↘', idx: [0, 4, 8] },
        d2: { label: 'Chéo ↙', idx: [2, 4, 6] }
      };

      const renderCactpot = (phase = 'reveal', chosenLine = null) => {
        const showAll = phase === 'done';
        const rows = [];
        for (let r = 0; r < 3; r++) {
          const row = new ActionRowBuilder();
          for (let c = 0; c < 3; c++) {
            const idx = r * 3 + c;
            const isOpen = showAll || revealed.has(idx);
            const inChosen = chosenLine && LINES[chosenLine].idx.includes(idx);
            row.addComponents(
              new ButtonBuilder()
                .setCustomId(`cp_cell_${idx}`)
                .setLabel(isOpen ? String(board[idx]) : '?')
                .setStyle(inChosen ? ButtonStyle.Success : (isOpen ? ButtonStyle.Primary : ButtonStyle.Secondary))
                .setDisabled(showAll || phase === 'pick_line' || isOpen)
            );
          }
          rows.push(row);
        }

        if (phase === 'pick_line') {
          rows.push(
            new ActionRowBuilder().addComponents(
              new ButtonBuilder().setCustomId('cp_line_r1').setLabel('Hàng 1').setStyle(ButtonStyle.Success),
              new ButtonBuilder().setCustomId('cp_line_r2').setLabel('Hàng 2').setStyle(ButtonStyle.Success),
              new ButtonBuilder().setCustomId('cp_line_r3').setLabel('Hàng 3').setStyle(ButtonStyle.Success),
              new ButtonBuilder().setCustomId('cp_line_d1').setLabel('Chéo ↘').setStyle(ButtonStyle.Primary)
            ),
            new ActionRowBuilder().addComponents(
              new ButtonBuilder().setCustomId('cp_line_c1').setLabel('Cột 1').setStyle(ButtonStyle.Success),
              new ButtonBuilder().setCustomId('cp_line_c2').setLabel('Cột 2').setStyle(ButtonStyle.Success),
              new ButtonBuilder().setCustomId('cp_line_c3').setLabel('Cột 3').setStyle(ButtonStyle.Success),
              new ButtonBuilder().setCustomId('cp_line_d2').setLabel('Chéo ↙').setStyle(ButtonStyle.Primary)
            )
          );
        }

        let desc;
        if (phase === 'reveal') {
          desc = `Lật thêm **${maxReveals - revealed.size} ô** bí mật (1–9), sau đó chọn 1 hàng/cột/chéo!\n> 🏆 Tổng = **6** → **x10 Jackpot** · Tổng = **24** → **x5** · Tổng = **8 / 23** → **x3**`;
        } else if (phase === 'pick_line') {
          desc = '🎯 Đã lật đủ 4 ô! Hãy chọn **1 Hàng / Cột / Đường chéo** để tính tổng và nhận thưởng!';
        } else {
          const line = LINES[chosenLine];
          const sum = line.idx.reduce((s, idx) => s + board[idx], 0);
          const mult = loot.CACTPOT_PAYOUT_MULT[sum] || 1;
          const payout = Math.round(bet * mult);
          desc = `🎯 Bạn chọn **${line.label}** (${line.idx.map((i) => board[i]).join(' + ')}) = **\`${sum}\`**!\n> 💰 Hệ số: **\`x${mult}\`** → Nhận **+${payout.toLocaleString('vi-VN')}** ${gzw.currency.emoji}!`;
        }

        return {
          embeds: [gzwEmbed(client, {
            color: showAll ? GZW_COLORS.success : GZW_COLORS.primary,
            section: 'GZW Arcade • Mini Cactpot 3x3',
            title: '🌵 Mini Cactpot GZW',
            description: desc
          })],
          components: rows
        };
      };

      await interaction.reply(renderCactpot('reveal'));
      const msg = await interaction.fetchReply();
      const collector = msg.createMessageComponentCollector({ componentType: ComponentType.Button, filter: (b) => b.user.id === userId, time: 60_000 });
      let done = false;

      collector.on('collect', async (btn) => {
        if (done) return;
        if (btn.customId.startsWith('cp_cell_')) {
          const idx = Number(btn.customId.split('_')[2]);
          revealed.add(idx);
          const nextPhase = revealed.size >= maxReveals ? 'pick_line' : 'reveal';
          return btn.update(renderCactpot(nextPhase));
        }
        if (btn.customId.startsWith('cp_line_')) {
          done = true;
          collector.stop('picked');
          const key = btn.customId.replace('cp_line_', '');
          const sum = LINES[key].idx.reduce((s, idx) => s + board[idx], 0);
          const mult = loot.CACTPOT_PAYOUT_MULT[sum] || 1;
          const payout = Math.round(bet * mult);
          eco.addCoins(guildId, userId, payout, 'cactpot', `Cactpot sum=${sum} x${mult}`, `cp:${Date.now()}:${userId}`);
          return btn.update(renderCactpot('done', key));
        }
      });

      collector.on('end', () => {
        if (!done) {
          eco.addCoins(guildId, userId, bet, 'cactpot', 'Hoàn tiền hết giờ', `cp:ref:${Date.now()}:${userId}`);
          interaction.editReply({ content: '⌛ Hết thời gian chơi Cactpot — đã hoàn tiền cược.', components: [] }).catch(() => {});
        }
      });
      return;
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

    // ==================== /arcade taixiu ====================
    if (sub === 'taixiu') {
      const choice = interaction.options.getString('cua', true);
      const bet = interaction.options.getInteger('cuoc') ?? 0;
      const walletBefore = eco.getWallet(guildId, userId);
      if (bet > 0 && walletBefore.balance < bet) {
        return interaction.reply({
          content: `❌ Bạn chỉ có \`${walletBefore.balance.toLocaleString('vi-VN')}\` ${gzw.currency.emoji}, không đủ cược **${bet.toLocaleString('vi-VN')}**!`,
          flags: MessageFlags.Ephemeral
        });
      }

      const res = nm.rollTaiXiu(guildId, choice);
      const refId = `arcade:taixiu:${Date.now()}:${userId}`;
      let net = 0;
      if (bet > 0) {
        if (res.won) {
          net = Math.round(bet * (res.multiplier - 1));
          eco.addCoins(guildId, userId, net, 'arcade', 'taixiu-win', refId);
        } else {
          net = -bet;
          eco.spendCoins(guildId, userId, bet, 'arcade', 'taixiu-loss', refId);
        }
      }
      eco.progressQuests(guildId, userId, 'play', 1);
      const after = eco.getWallet(guildId, userId);

      const choiceNames = { tai: '🔴 Tài', xiu: '🔵 Xỉu', chan: '⚡ Chẵn', le: '🔥 Lẻ', bao: '👑 Bão (Bộ Ba)' };
      arcadeRoundSeq += 1;
      const txPng = casinoVisuals.renderTaiXiuResultPng({
        dice: res.dice || [1, 1, 1],
        total: res.sum,
        sideLabel: res.sideLabel,
        parityLabel: res.parityLabel,
        roundNumber: arcadeRoundSeq
      });
      const txEmbed = gzwEmbed(client, {
        color: res.won ? GZW_COLORS.success : (bet === 0 ? GZW_COLORS.info : GZW_COLORS.danger),
        section: `Sòng Lớn GZW • Tài Xỉu #${arcadeRoundSeq}`,
        title: `🎲 Kết Quả Tài Xỉu #${arcadeRoundSeq}: ${res.sum} Điểm (${res.sideLabel} • ${res.parityLabel})`,
        description: [
          `🎯 **Cửa bạn chọn:** **${choiceNames[choice]}** — ${res.won ? `🎉 **THẮNG LỚN (x${res.multiplier})!**` : '💨 **Chưa may mắn rồi!**'}`,
          bet > 0
            ? `💰 **Biến động:** ${net >= 0 ? `✅ **+${net.toLocaleString('vi-VN')}**` : `❌ **${net.toLocaleString('vi-VN')}**`} ${gzw.currency.emoji} · Số dư: \`${after.balance.toLocaleString('vi-VN')}\` ${gzw.currency.emoji}`
            : '🎮 *Chế độ lắc vui miễn phí (nhập `cuoc` nếu muốn đặt GZW Coin)*',
          '',
          `📊 **Cầu 12 phiên gần nhất:** ${res.historyBridge}`
        ].join('\n'),
        footer: 'Bản quyền thuộc về HQMT • GZW Team'
      });
      const txFiles = [];
      if (txPng) {
        txFiles.push(new AttachmentBuilder(txPng, { name: `gzw-taixiu-${arcadeRoundSeq}.png` }));
        txEmbed.setImage(`attachment://gzw-taixiu-${arcadeRoundSeq}.png`);
      }
      return interaction.reply({ embeds: [txEmbed], files: txFiles });
    }

    // ==================== /arcade Bầu Cua 3 xúc xắc PNG ====================
    if (sub === 'bau-cua') {
      const pick = interaction.options.getString('linh-vat');
      const bet = interaction.options.getInteger('cuoc') || 0;
      const chosen = symbols.find((item) => item.value === pick);
      if (bet > 0) {
        const w = eco.getWallet(guildId, userId);
        if (w.balance < bet) {
          return interaction.reply({ content: `❌ Không đủ **${bet.toLocaleString('vi-VN')}** ${gzw.currency.emoji} để đặt Bầu Cua!`, flags: MessageFlags.Ephemeral });
        }
      }

      const rolled = [
        symbols[Math.floor(Math.random() * symbols.length)],
        symbols[Math.floor(Math.random() * symbols.length)],
        symbols[Math.floor(Math.random() * symbols.length)]
      ];
      const hits = rolled.filter((s) => s.value === pick).length;
      const refId = `arcade:baucua:${Date.now()}:${userId}`;
      let net = 0;
      if (bet > 0) {
        net = hits > 0 ? bet * hits : -bet;
        if (net > 0) eco.addCoins(guildId, userId, net, 'arcade', `baucua-x${hits}`, refId);
        else eco.spendCoins(guildId, userId, bet, 'arcade', 'baucua-loss', refId);
      } else if (hits > 0) {
        net = 40 * hits;
        eco.addCoins(guildId, userId, net, 'arcade', `baucua-free-x${hits}`, refId);
      }
      eco.progressQuests(guildId, userId, 'play', 1);
      const after = eco.getWallet(guildId, userId);

      arcadeRoundSeq += 1;
      const bcPng = casinoVisuals.renderBauCuaResultPng({ rolled, roundNumber: arcadeRoundSeq });
      const bcEmbed = gzwEmbed(client, {
        color: hits > 0 ? GZW_COLORS.success : (bet === 0 ? GZW_COLORS.info : GZW_COLORS.danger),
        section: `Hội Xuân GZW • Bầu Cua #${arcadeRoundSeq}`,
        title: `🎲 KẾT QUẢ BẦU CUA #${arcadeRoundSeq}: ${rolled.map((r) => `${r.emoji} ${r.name}`).join(' · ')}`,
        description: [
          `🎯 Bạn đặt: ${chosen.emoji} **${chosen.name}** ${bet > 0 ? `(${bet.toLocaleString('vi-VN')} ${gzw.currency.emoji})` : '*(chơi vui miễn phí)*'}`,
          hits > 0
            ? `🎉 Xuất hiện **x${hits} ${chosen.name}** → Thắng **+${net.toLocaleString('vi-VN')}** ${gzw.currency.emoji}!`
            : (bet > 0 ? `💨 Không có ${chosen.name} nào → Mất **-${bet.toLocaleString('vi-VN')}** ${gzw.currency.emoji}.` : `💨 Chưa trúng ${chosen.name}, chúc may mắn lượt sau!`),
          `🏦 **Số dư hiện tại:** \`${after.balance.toLocaleString('vi-VN')}\` ${gzw.currency.emoji}`
        ].join('\n'),
        footer: 'Bản quyền thuộc về HQMT • GZW Team'
      });
      const bcFiles = [];
      if (bcPng) {
        bcFiles.push(new AttachmentBuilder(bcPng, { name: `gzw-baucua-${arcadeRoundSeq}.png` }));
        bcEmbed.setImage(`attachment://gzw-baucua-${arcadeRoundSeq}.png`);
      }
      return interaction.reply({ embeds: [bcEmbed], files: bcFiles });
    }

    if (sub === 'mine') {
      const bet = interaction.options.getInteger('cuoc') ?? 100;
      const mode = interaction.options.getString('che-do') || '24';
      const minesCount = interaction.options.getInteger('min') ?? 3;
      return gzwMines.startMinesGame(interaction, client, { bet, mines: minesCount, mode });
    }

    let title;
    let description;
    let reward = 0;

    if (sub === 'tower') {
      title = '🗼 Leo tháp';
      const height = 1 + Math.floor(Math.random() * 8);
      const survived = Math.random() > 0.35;
      reward = survived ? 20 * height : 10;
      description = survived
        ? `Bạn leo được **${height}/8 tầng** và giữ vững đến đỉnh nhánh!`
        : `Bạn leo được **${height}/8 tầng** rồi rơi ở tầng kế tiếp. Đừng bỏ cuộc!`;
    } else if (sub === 'horse') {
      return expUi.runHorseRacePro(interaction, client);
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
