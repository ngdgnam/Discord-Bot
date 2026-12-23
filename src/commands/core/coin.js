'use strict';

const {
  SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits, MessageFlags,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType
} = require('discord.js');
const safety = require('../../database/safety');
const tr = require('../../database/transfers');
const eco = require('../../database/economy');
const loot = require('../../services/lootium');
const donation = require('../../services/donation');
const nm = require('../../services/nekoMaySystems');
const { isSuper } = require('../../services/superAdmin');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');
const gzw = require('../../config/core');

const WISH_COOLDOWN_MS = 24 * 60 * 60_000;
const wishCooldowns = new Map();
const WISH_BLESSINGS = [
  '🌠 Một ngôi sao băng vừa lướt qua bầu trời GZW và lắng nghe điều ước của bạn!',
  '🌙 Ánh trăng dịu dàng chiếu xuống, gửi tặng bạn một chút may mắn nho nhỏ.',
  '✨ Bầu trời đêm rực sáng — điều ước của bạn đã chạm tới vũ trụ GZW!',
  '💫 Cơn gió đêm mang theo lời chúc bình an và một túi lộc nhỏ cho bạn.',
  '🌟 Ngôi sao may mắn nhấp nháy hai lần — hôm nay sẽ là một ngày tuyệt vời!'
];

const COIN_ADMIN_OWNER_ID = '1015763488938938388';

function isEcoAdmin(interaction) {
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
    .setName('coin')
    .setDescription('Kinh tế GZW: Work, Rob, Redeem Code, Xổ số, Giao dịch, Top giàu & Hạn mức')
    .setDMPermission(false)
    .addSubcommand((s) => s.setName('limits').setDescription('Xem hạn mức tặng vật phẩm hôm nay'))
    .addSubcommand((s) => s.setName('pause').setDescription('Tự tạm dừng game và tặng vật phẩm (không huỷ sớm được)')
      .addIntegerOption((o) => o.setName('thoi-gian').setDescription('Thời gian tạm dừng').setRequired(true)
        .addChoices(...gzw.selfPauseChoices.map((c) => ({ name: c.name, value: c.hours })))))
    .addSubcommand((s) => s.setName('work').setDescription('Làm việc kiếm GZW Coin (mỗi 30 phút)'))
    .addSubcommand((s) => s.setName('rob').setDescription('Thử cướp GZW Coin từ thành viên khác (cẩn thận bị phạt!)')
      .addUserOption((o) => o.setName('user').setDescription('Mục tiêu muốn cướp').setRequired(true)))
    .addSubcommand((s) => s.setName('redeem').setDescription('Nhập mã quà tặng (Redeem Code) nhận Coin / Vật phẩm')
      .addStringOption((o) => o.setName('code').setDescription('Mã quà tặng').setRequired(true).setMaxLength(32)))
    .addSubcommand((s) => s.setName('top').setDescription('Xem bảng xếp hạng Top 10 đại gia GZW Coin trong server'))
    .addSubcommand((s) => s.setName('lottery').setDescription('Mua vé Xổ Số GZW (100 Coin/vé), xem quỹ thưởng hoặc quay số')
      .addIntegerOption((o) => o.setName('ve').setDescription('Số vé muốn mua (1–50, bỏ trống để xem quỹ thưởng)').setMinValue(1).setMaxValue(50))
      .addBooleanOption((o) => o.setName('quay-so').setDescription('(Admin) Quay số tìm người trúng giải ngay?')))
    .addSubcommand((s) => s.setName('exchange').setDescription('Quy đổi giữa GZW Coin và Zeus (THE VEIL)')
      .addStringOption((o) => o.setName('chieu').setDescription('Chọn hướng quy đổi').setRequired(true).addChoices(
        { name: '🪙 100 GZW Coin → 1 💎 Zeus', value: 'coin_to_stone' },
        { name: '💎 1 Zeus → 80 🪙 GZW Coin', value: 'stone_to_coin' }
      ))
      .addIntegerOption((o) => o.setName('so-luong').setDescription('Số lượng Zeus quy đổi (1–1000)').setRequired(true).setMinValue(1).setMaxValue(1000)))
    .addSubcommand((s) => s.setName('reset-economy').setDescription('(Quản trị) Reset toàn bộ ví Coin, túi Custom Items và giao dịch của server')
      .addBooleanOption((o) => o.setName('xac-nhan').setDescription('Chọn True để xác nhận reset toàn bộ kinh tế server').setRequired(true)))
    .addSubcommand((s) => s.setName('drop').setDescription('Thả túi GZW Coin vào kênh cho người nhanh tay nhất nhặt')
      .addIntegerOption((o) => o.setName('so-luong').setDescription('Số GZW Coin muốn thả (10 - 500,000)').setRequired(true).setMinValue(10).setMaxValue(500000)))
    .addSubcommand((s) => s.setName('lixi').setDescription('Khởi động sự kiện Phong Bao Lì Xì Đỏ trong 1 phút cho nhiều người cùng giật lộc!')
      .addIntegerOption((o) => o.setName('tong-coin').setDescription('Tổng số GZW Coin bỏ vào phong bao (50 – 1.000.000)').setRequired(true).setMinValue(50).setMaxValue(1000000))
      .addIntegerOption((o) => o.setName('so-bao').setDescription('Số lượng phong bao lì xì (2 – 25 bao, mặc định: 5)').setMinValue(2).setMaxValue(25))
      .addStringOption((o) => o.setName('loi-chuc').setDescription('Lời chúc may mắn trên phong bao lì xì').setMaxLength(120)))
    .addSubcommand((s) => s.setName('wish').setDescription('Ước nguyện dưới bầu trời đêm nhận lộc GZW Coin mỗi ngày'))
    .addSubcommand((s) => s.setName('history').setDescription('Xem 10 giao dịch GZW Coin gần nhất của bạn'))
    .addSubcommand((s) => s.setName('admin').setDescription('(Chủ sở hữu GZW) Cộng hoặc trừ GZW Coin không giới hạn cho thành viên (có ghi sổ)')
      .addStringOption((o) => o.setName('hanh-dong').setDescription('Cộng hay trừ').setRequired(true)
        .addChoices({ name: '➕ Cộng coin', value: 'give' }, { name: '➖ Trừ coin', value: 'take' }))
      .addUserOption((o) => o.setName('user').setDescription('Thành viên').setRequired(true))
      .addIntegerOption((o) => o.setName('so-luong').setDescription('Số coin (không giới hạn)').setRequired(true).setMinValue(1))
      .addStringOption((o) => o.setName('ly-do').setDescription('Lý do (tuỳ chọn, được ghi vào sổ)').setMaxLength(100)))

    // /coin code <create|edit|delete|list>
    .addSubcommandGroup((g) => g
      .setName('code')
      .setDescription('(Quản trị) Tạo, chỉnh sửa, xoá và xem danh sách Redeem Code')
      .addSubcommand((s) => s.setName('create').setDescription('Tạo Redeem Code mới')
        .addStringOption((o) => o.setName('code').setDescription('Mã code (vd: GZW2026)').setRequired(true).setMaxLength(32))
        .addIntegerOption((o) => o.setName('coins').setDescription('Số GZW Coin thưởng').setRequired(true).setMinValue(0).setMaxValue(1000000))
        .addIntegerOption((o) => o.setName('max-uses').setDescription('Giới hạn lượt nhập (0 = không giới hạn)').setMinValue(0).setMaxValue(100000))
        .addStringOption((o) => o.setName('item').setDescription('Tên Custom Item thưởng kèm (tuỳ chọn)').setMaxLength(60)))
      .addSubcommand((s) => s.setName('edit').setDescription('Chỉnh sửa thưởng / lượt dùng của Redeem Code')
        .addStringOption((o) => o.setName('code').setDescription('Mã code cần sửa').setRequired(true).setMaxLength(32))
        .addIntegerOption((o) => o.setName('coins').setDescription('Số GZW Coin thưởng mới').setMinValue(0).setMaxValue(1000000))
        .addIntegerOption((o) => o.setName('max-uses').setDescription('Giới hạn lượt nhập mới (0 = không giới hạn)').setMinValue(0).setMaxValue(100000)))
      .addSubcommand((s) => s.setName('delete').setDescription('Xoá vĩnh viễn một Redeem Code')
        .addStringOption((o) => o.setName('code').setDescription('Mã code cần xoá').setRequired(true).setMaxLength(32)))
      .addSubcommand((s) => s.setName('list').setDescription('Xem danh sách toàn bộ Redeem Code của server')))

    // /coin trade <create|accept|cancel>
    .addSubcommandGroup((g) => g
      .setName('trade')
      .setDescription('Giao dịch GZW Coin & Custom Item an toàn 2 chiều với thành viên khác')
      .addSubcommand((s) => s.setName('create').setDescription('Tạo đề nghị giao dịch với thành viên khác')
        .addUserOption((o) => o.setName('user').setDescription('Người muốn giao dịch cùng').setRequired(true))
        .addIntegerOption((o) => o.setName('offer-coins').setDescription('Số Coin bạn đưa ra').setMinValue(0).setMaxValue(1000000))
        .addIntegerOption((o) => o.setName('request-coins').setDescription('Số Coin bạn yêu cầu nhận lại').setMinValue(0).setMaxValue(1000000))
        .addStringOption((o) => o.setName('offer-item').setDescription('Tên Custom Item bạn đưa ra (tuỳ chọn)').setMaxLength(60))
        .addIntegerOption((o) => o.setName('offer-qty').setDescription('Số lượng vật phẩm đưa ra (mặc định 1)').setMinValue(1).setMaxValue(100)))
      .addSubcommand((s) => s.setName('accept').setDescription('Chấp nhận một đề nghị giao dịch theo ID')
        .addIntegerOption((o) => o.setName('id').setDescription('ID giao dịch').setRequired(true).setMinValue(1)))
      .addSubcommand((s) => s.setName('cancel').setDescription('Huỷ một đề nghị giao dịch đang chờ')
        .addIntegerOption((o) => o.setName('id').setDescription('ID giao dịch').setRequired(true).setMinValue(1))))

    // /coin donation <add|subtract|reward-add|reward-remove|userstats|serverstats>
    .addSubcommandGroup((g) => g
      .setName('donation')
      .setDescription('Hệ thống theo dõi Donate & tự động trao Role thưởng theo mốc')
      .addSubcommand((s) => s.setName('add').setDescription('(Quản trị) Cộng điểm/tiền donate cho thành viên & tự trao Role thưởng')
        .addUserOption((o) => o.setName('user').setDescription('Nhà tài trợ').setRequired(true))
        .addIntegerOption((o) => o.setName('so-tien').setDescription('Số tiền / điểm donate cộng thêm').setRequired(true).setMinValue(1).setMaxValue(100000000))
        .addStringOption((o) => o.setName('ghi-chu').setDescription('Ghi chú (tuỳ chọn)').setMaxLength(150)))
      .addSubcommand((s) => s.setName('subtract').setDescription('(Quản trị) Trừ điểm/tiền donate của thành viên')
        .addUserOption((o) => o.setName('user').setDescription('Thành viên').setRequired(true))
        .addIntegerOption((o) => o.setName('so-tien').setDescription('Số tiền / điểm muốn trừ').setRequired(true).setMinValue(1).setMaxValue(100000000)))
      .addSubcommand((s) => s.setName('reward-add').setDescription('(Quản trị) Thiết lập mốc donate tự động trao Role thưởng')
        .addIntegerOption((o) => o.setName('moc').setDescription('Mốc tổng donate cần đạt').setRequired(true).setMinValue(1).setMaxValue(100000000))
        .addRoleOption((o) => o.setName('role').setDescription('Vai trò thưởng khi đạt mốc').setRequired(true)))
      .addSubcommand((s) => s.setName('reward-remove').setDescription('(Quản trị) Xoá một mốc thưởng Role donate')
        .addIntegerOption((o) => o.setName('moc').setDescription('Mốc cần xoá').setRequired(true).setMinValue(1)))
      .addSubcommand((s) => s.setName('userstats').setDescription('Xem thống kê donate & mốc thưởng của bạn hoặc thành viên')
        .addUserOption((o) => o.setName('user').setDescription('Thành viên cần xem (bỏ trống = chính bạn)')))
      .addSubcommand((s) => s.setName('serverstats').setDescription('Xem tổng donate toàn server & Top 10 nhà tài trợ'))),

  async execute(interaction, client) {
    const gid = interaction.guild.id;
    const uid = interaction.user.id;
    const group = interaction.options.getSubcommandGroup(false);
    const sub = interaction.options.getSubcommand();

    // ==================== /coin donation ... ====================
    if (group === 'donation') {
      if (sub === 'userstats') {
        const target = interaction.options.getUser('user') || interaction.user;
        const st = donation.getUserStats(gid, target.id);
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.primary,
            section: 'GZW Donation • Hồ Sơ Nhà Tài Trợ',
            title: `💖 Thống Kê Donate — ${target.username}`,
            thumbnail: target.displayAvatarURL({ size: 256 }),
            fields: [
              { name: '💰 Tổng Donate', value: `**\`${st.totalAmount.toLocaleString('vi-VN')}\`**`, inline: true },
              { name: '🏅 Xếp hạng', value: st.rank ? `\`#${st.rank}\`` : '`Chưa có`', inline: true },
              { name: '🧾 Số lần ủng hộ', value: `\`${st.donationCount}\` lần`, inline: true },
              {
                name: '🎁 Mốc thưởng tiếp theo',
                value: st.nextReward
                  ? `<@&${st.nextReward.roleId}> — cần thêm **\`${(st.nextReward.threshold - st.totalAmount).toLocaleString('vi-VN')}\`** (mốc \`${st.nextReward.threshold.toLocaleString('vi-VN')}\`)`
                  : (st.unlockedRewards.length ? '👑 Đã mở khoá toàn bộ mốc thưởng!' : '*Server chưa cài mốc thưởng.*'),
                inline: false
              }
            ]
          })],
          allowedMentions: { parse: [] }
        });
      }

      if (sub === 'serverstats') {
        const srv = donation.getServerStats(gid, 10);
        const medals = ['🥇', '🥈', '🥉'];
        const topLines = srv.top.length
          ? srv.top.map((r, i) => `${medals[i] || `\`#${i + 1}\``} <@${r.userId}> — **${r.totalAmount.toLocaleString('vi-VN')}** *(${r.donationCount} lần)*`).join('\n')
          : '*Chưa có lượt donate nào được ghi nhận.*';
        const rewardLines = srv.rewards.length
          ? srv.rewards.map((r) => `• Mốc **\`${r.threshold.toLocaleString('vi-VN')}\`** → <@&${r.roleId}>`).join('\n')
          : '*Chưa thiết lập mốc thưởng Role.*';
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.primary,
            section: 'GZW Donation • Bảng Vinh Danh',
            title: `💎 Thống Kê Donate — ${interaction.guild.name}`,
            fields: [
              { name: '💰 Tổng Quỹ Server', value: `**\`${srv.totalAmount.toLocaleString('vi-VN')}\`**`, inline: true },
              { name: '👥 Nhà Tài Trợ', value: `\`${srv.donorCount}\` thành viên`, inline: true },
              { name: '🧾 Tổng Lượt', value: `\`${srv.totalCount}\` lượt`, inline: true },
              { name: '🏆 Top 10 Nhà Tài Trợ', value: topLines, inline: false },
              { name: '🎁 Các Mốc Thưởng Role', value: rewardLines, inline: false }
            ]
          })],
          allowedMentions: { parse: [] }
        });
      }

      if (!isEcoAdmin(interaction)) {
        return interaction.reply({ content: '❌ Chỉ Quản trị viên mới được cộng/trừ donate hoặc cài mốc thưởng.', flags: MessageFlags.Ephemeral });
      }

      if (sub === 'add') {
        const target = interaction.options.getUser('user', true);
        const amount = interaction.options.getInteger('so-tien', true);
        const note = interaction.options.getString('ghi-chu') || '';
        const res = donation.addDonation(gid, target.id, amount);

        // Tự động cấp Role thưởng cho các mốc vừa mở khoá
        const grantedRoles = [];
        if (res.newlyUnlocked.length) {
          const member = await interaction.guild.members.fetch(target.id).catch(() => null);
          if (member) {
            for (const rw of res.newlyUnlocked) {
              const role = interaction.guild.roles.cache.get(rw.roleId);
              if (role && role.editable && !member.roles.cache.has(role.id)) {
                await member.roles.add(role, `GZW Donation đạt mốc ${rw.threshold}`).catch(() => {});
                grantedRoles.push(`<@&${role.id}>`);
              }
            }
          }
        }

        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW Donation • Ghi Nhận Ủng Hộ',
            title: `💖 Cảm Ơn ${target.username} Đã Ủng Hộ Server!`,
            description: [
              `> ➕ **Cộng thêm:** **+${res.added.toLocaleString('vi-VN')}**`,
              `> 💰 **Tổng tích luỹ:** **\`${res.stats.totalAmount.toLocaleString('vi-VN')}\`** (Hạng \`#${res.stats.rank || 1}\`)`,
              note ? `> 📝 **Ghi chú:** ${note}` : null,
              grantedRoles.length ? `> 🎉 **Tự động trao Role thưởng:** ${grantedRoles.join(' ')}` : null
            ].filter(Boolean).join('\n')
          })]
        });
      }

      if (sub === 'subtract') {
        const target = interaction.options.getUser('user', true);
        const amount = interaction.options.getInteger('so-tien', true);
        const res = donation.subtractDonation(gid, target.id, amount);
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.warning,
            section: 'GZW Donation • Điều Chỉnh',
            description: `✅ Đã trừ **${res.subtracted.toLocaleString('vi-VN')}** khỏi <@${target.id}>. Tổng hiện tại: **\`${res.stats.totalAmount.toLocaleString('vi-VN')}\`**.`
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'reward-add') {
        const moc = interaction.options.getInteger('moc', true);
        const role = interaction.options.getRole('role', true);
        donation.addReward(gid, moc, role.id, uid);
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW Donation • Mốc Thưởng Role',
            description: `✅ Đã cài đặt mốc donate **\`${moc.toLocaleString('vi-VN')}\`** → tự động trao <@&${role.id}>!`
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'reward-remove') {
        const moc = interaction.options.getInteger('moc', true);
        const ok = donation.removeReward(gid, moc);
        return interaction.reply({
          content: ok ? `🗑️ Đã xoá mốc thưởng \`${moc.toLocaleString('vi-VN')}\`.` : `❌ Không tìm thấy mốc thưởng \`${moc.toLocaleString('vi-VN')}\`.`,
          flags: MessageFlags.Ephemeral
        });
      }
    }

    // ==================== /coin code ... ====================
    if (group === 'code') {
      if (!isEcoAdmin(interaction)) {
        return interaction.reply({ content: '❌ Bạn cần quyền **Quản lý máy chủ** để quản lý Redeem Code.', flags: MessageFlags.Ephemeral });
      }
      if (sub === 'create') {
        const codeStr = interaction.options.getString('code', true);
        const coins = interaction.options.getInteger('coins', true);
        const maxUses = interaction.options.getInteger('max-uses') ?? 0;
        const itemName = interaction.options.getString('item');
        let itemId = null;
        if (itemName) {
          const item = loot.getItemByName(gid, itemName);
          if (!item) return interaction.reply({ content: `❌ Không tìm thấy Custom Item \`${itemName}\`.`, flags: MessageFlags.Ephemeral });
          itemId = item.id;
        }
        const res = loot.createCode(gid, { code: codeStr, coins, itemId, maxUses, createdBy: uid });
        if (!res.ok) {
          return interaction.reply({
            content: res.error === 'EXISTS' ? '⚠️ Mã code này đã tồn tại!' : '❌ Mã code không hợp lệ.',
            flags: MessageFlags.Ephemeral
          });
        }
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW Economy • Redeem Code',
            title: `🎟️ Đã tạo Code \`${res.code.code}\``,
            fields: [
              { name: 'Thưởng Coin', value: `\`${coins.toLocaleString('vi-VN')}\` ${gzw.currency.emoji}`, inline: true },
              { name: 'Giới hạn lượt', value: maxUses > 0 ? `\`${maxUses}\` lượt` : '`Không giới hạn`', inline: true },
              { name: 'Vật phẩm kèm', value: itemName ? `\`${itemName}\`` : '`Không có`', inline: true }
            ]
          })],
          flags: MessageFlags.Ephemeral
        });
      }
      if (sub === 'edit') {
        const codeStr = interaction.options.getString('code', true);
        const coins = interaction.options.getInteger('coins');
        const maxUses = interaction.options.getInteger('max-uses');
        const updated = loot.editCode(gid, codeStr, { coins, maxUses });
        if (!updated) return interaction.reply({ content: `❌ Không tìm thấy code \`${codeStr}\`.`, flags: MessageFlags.Ephemeral });
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW Economy • Sửa Code',
            description: `✅ Đã cập nhật code \`${updated.code}\`: Thưởng **\`${updated.coins}\`** ${gzw.currency.emoji} · Giới hạn **\`${updated.maxUses || '∞'}\`** lượt.`
          })],
          flags: MessageFlags.Ephemeral
        });
      }
      if (sub === 'delete') {
        const codeStr = interaction.options.getString('code', true);
        const ok = loot.deleteCode(gid, codeStr);
        return interaction.reply({
          content: ok ? `🗑️ Đã xoá vĩnh viễn code \`${codeStr.toUpperCase()}\`.` : `❌ Không tìm thấy code \`${codeStr}\`.`,
          flags: MessageFlags.Ephemeral
        });
      }
      if (sub === 'list') {
        const rows = loot.listCodes(gid);
        const lines = rows.length
          ? rows.map((r) => `• \`${r.code}\` — **${r.coins.toLocaleString('vi-VN')}** ${gzw.currency.emoji} · Đã dùng: \`${r.usedCount}/${r.maxUses || '∞'}\``)
          : ['*Chưa có Redeem Code nào. Dùng `/coin code create` để tạo.*'];
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.primary,
            section: 'GZW Economy • Danh Sách Code',
            title: `🎟️ Redeem Codes (${rows.length})`,
            description: lines.join('\n')
          })],
          flags: MessageFlags.Ephemeral
        });
      }
    }

    // ==================== /coin trade ... ====================
    if (group === 'trade') {
      if (sub === 'create') {
        const target = interaction.options.getUser('user', true);
        if (target.bot) return interaction.reply({ content: '❌ Không thể giao dịch với bot.', flags: MessageFlags.Ephemeral });
        const offerCoins = interaction.options.getInteger('offer-coins') ?? 0;
        const requestCoins = interaction.options.getInteger('request-coins') ?? 0;
        const itemName = interaction.options.getString('offer-item');
        const offerQty = interaction.options.getInteger('offer-qty') ?? 1;
        let offerItem = null;
        if (itemName) {
          offerItem = loot.getItemByName(gid, itemName);
          if (!offerItem) return interaction.reply({ content: `❌ Không tìm thấy vật phẩm \`${itemName}\`.`, flags: MessageFlags.Ephemeral });
        }
        if (offerCoins === 0 && requestCoins === 0 && !offerItem) {
          return interaction.reply({ content: '⚠️ Cần nhập ít nhất một món Coin hoặc Vật phẩm để giao dịch.', flags: MessageFlags.Ephemeral });
        }
        const res = loot.createTrade(gid, {
          fromUserId: uid,
          toUserId: target.id,
          offerCoins,
          requestCoins,
          offerItemId: offerItem?.id || null,
          offerItemQty: offerItem ? offerQty : 0
        });
        if (!res.ok) return interaction.reply({ content: '❌ Không thể tự giao dịch với chính mình.', flags: MessageFlags.Ephemeral });
        return interaction.reply({
          content: `<@${target.id}>`,
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.info,
            section: 'GZW Trade • Đề Nghị Giao Dịch',
            title: `🤝 Giao Dịch #${res.trade.id}`,
            description: [
              `• **Từ:** <@${uid}> → **Gửi tới:** <@${target.id}>`,
              `• **Bên gửi đưa ra:** ${offerCoins ? `**${offerCoins.toLocaleString('vi-VN')}** ${gzw.currency.emoji}` : ''}${offerCoins && offerItem ? ' + ' : ''}${offerItem ? `${offerItem.emoji} **${offerItem.name}** x${offerQty}` : (!offerCoins ? '`Không`' : '')}`,
              `• **Yêu cầu nhận lại:** ${requestCoins ? `**${requestCoins.toLocaleString('vi-VN')}** ${gzw.currency.emoji}` : '`Tặng miễn phí`'}`,
              '',
              `👉 <@${target.id}> dùng \`/coin trade accept id:${res.trade.id}\` để đồng ý hoặc \`/coin trade cancel id:${res.trade.id}\` để huỷ!`
            ].join('\n')
          })],
          allowedMentions: { users: [target.id] }
        });
      }
      if (sub === 'accept') {
        const id = interaction.options.getInteger('id', true);
        const res = loot.acceptTrade(gid, id, uid);
        if (!res.ok) {
          const map = {
            NOT_FOUND: '❌ Không tìm thấy giao dịch đang chờ này.',
            NOT_RECIPIENT: '❌ Chỉ người nhận đề nghị mới có thể bấm chấp nhận.',
            SENDER_NO_COINS: '❌ Người gửi không còn đủ GZW Coin.',
            RECEIVER_NO_COINS: '❌ Bạn không đủ GZW Coin để thanh toán.',
            SENDER_NO_ITEM: '❌ Người gửi không còn đủ vật phẩm trong kho.'
          };
          return interaction.reply({ content: map[res.error] || '❌ Giao dịch thất bại.', flags: MessageFlags.Ephemeral });
        }
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW Trade • Thành Công',
            description: `✅ Giao dịch **#${id}** giữa <@${res.trade.fromUserId}> và <@${res.trade.toUserId}> đã hoàn tất!`
          })]
        });
      }
      if (sub === 'cancel') {
        const id = interaction.options.getInteger('id', true);
        const res = loot.cancelTrade(gid, id, uid);
        return interaction.reply({
          content: res.ok ? `🗑️ Đã huỷ giao dịch **#${id}**.` : '❌ Không thể huỷ giao dịch này.',
          flags: MessageFlags.Ephemeral
        });
      }
    }

    // ==================== /coin work | rob | redeem | top | lottery ====================
    if (sub === 'work') {
      const res = loot.doWork(gid, uid);
      if (!res.ok) {
        return interaction.reply({
          content: `⏳ Bạn vừa làm việc xong! Nghỉ ngơi và quay lại <t:${Math.floor(res.nextAt / 1000)}:R>.`,
          flags: MessageFlags.Ephemeral
        });
      }
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'GZW Economy • Làm Việc',
          title: '💼 Hoàn Thành Công Việc!',
          description: `${res.job}\n\n> 💰 **Tiền công:** **+${res.earned.toLocaleString('vi-VN')}** ${gzw.currency.emoji}\n> 🏦 **Số dư hiện tại:** \`${res.balance.toLocaleString('vi-VN')}\` ${gzw.currency.emoji}`
        })]
      });
    }

    if (sub === 'exchange') {
      const direction = interaction.options.getString('chieu', true);
      const amount = interaction.options.getInteger('so-luong', true);
      const res = loot.exchangeCurrency(gid, uid, direction, amount);
      if (!res.ok) {
        const msgs = {
          NO_VEIL_CHAR: '🕯️ Bạn chưa có nhân vật THE VEIL. Dùng `/veil start` để tạo nhân vật trước khi đổi Zeus!',
          NOT_ENOUGH_COINS: `❌ Không đủ GZW Coin! Cần **${res.need?.toLocaleString('vi-VN')}** ${gzw.currency.emoji} (hiện có \`${res.balance?.toLocaleString('vi-VN')}\`).`,
          NOT_ENOUGH_STONES: `❌ Không đủ Zeus! Cần **${res.need}** 💎 (hiện có \`${res.spiritStones}\`).`
        };
        return interaction.reply({ content: msgs[res.error] || '❌ Không thể quy đổi.', flags: MessageFlags.Ephemeral });
      }
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'GZW Economy • Quy Đổi Tiền Tệ',
          title: '💱 Quy Đổi Thành Công!',
          description: [
            `• **GZW Coin:** ${res.coinsDelta >= 0 ? `+**${res.coinsDelta.toLocaleString('vi-VN')}**` : `**${res.coinsDelta.toLocaleString('vi-VN')}**`} ${gzw.currency.emoji} (còn \`${res.balance.toLocaleString('vi-VN')}\`)`,
            `• **Zeus:** ${res.stonesDelta >= 0 ? `+**${res.stonesDelta}**` : `**${res.stonesDelta}**`} 💎 (còn \`${res.spiritStones}\`)`
          ].join('\n')
        })]
      });
    }

    if (sub === 'reset-economy') {
      if (!isEcoAdmin(interaction)) {
        return interaction.reply({ content: '❌ Cần quyền Quản trị máy chủ.', flags: MessageFlags.Ephemeral });
      }
      if (!interaction.options.getBoolean('xac-nhan', true)) {
        return interaction.reply({ content: '⚠️ Vui lòng chọn `xac-nhan: True` để xác nhận reset toàn bộ kinh tế server.', flags: MessageFlags.Ephemeral });
      }
      const res = loot.resetGuildEconomy(gid);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.danger,
          section: 'GZW Economy • Reset Server',
          title: '🔄 Đã Reset Toàn Bộ Kinh Tế Server',
          description: `• **Ví đã xoá:** \`${res.wallets}\`\n• **Túi Custom Items đã xoá:** \`${res.bags}\`\n• **Giao dịch đã xoá:** \`${res.trades}\``
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    if (sub === 'rob') {
      const target = interaction.options.getUser('user', true);
      if (target.bot) return interaction.reply({ content: '❌ Không thể cướp của bot.', flags: MessageFlags.Ephemeral });
      const res = loot.doRob(gid, uid, target.id);
      if (!res.ok) {
        const msgs = {
          SELF: '⚠️ Bạn không thể tự cướp chính mình.',
          COOLDOWN: `⏳ Cảnh sát GZW đang tuần tra! Thử lại <t:${Math.floor((res.nextAt || 0) / 1000)}:R>.`,
          TARGET_POOR: `🛡️ <@${target.id}> hiện đang quá ít coin (\`${res.targetBalance}\`), được bảo vệ chống cướp!`,
          ACTOR_POOR: '⚠️ Bạn cần có ít nhất `100` GZW Coin trong ví làm tiền bảo lãnh nếu bị bắt.'
        };
        return interaction.reply({ content: msgs[res.error] || '❌ Không thể thực hiện.', flags: MessageFlags.Ephemeral });
      }
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: res.success ? GZW_COLORS.success : GZW_COLORS.danger,
          section: 'GZW Economy • Phi Vụ Cướp',
          title: res.success ? '🥷 Phi Vụ Thành Công!' : '🚓 Bị Cảnh Sát GZW Tóm Gọn!',
          description: res.success
            ? `💰 Bạn đã cuỗm thành công **+${res.amount.toLocaleString('vi-VN')}** ${gzw.currency.emoji} từ <@${target.id}>!\n> 🏦 Số dư mới: \`${res.balance.toLocaleString('vi-VN')}\``
            : `💸 Bạn bị bắt quả tang khi định cướp <@${target.id}> và bị phạt **-${res.amount.toLocaleString('vi-VN')}** ${gzw.currency.emoji}!\n> 🏦 Số dư còn: \`${res.balance.toLocaleString('vi-VN')}\``
        })]
      });
    }

    if (sub === 'redeem') {
      const codeStr = interaction.options.getString('code', true);
      const res = loot.redeemCode(gid, uid, codeStr);
      if (!res.ok) {
        const msgs = {
          NOT_FOUND: `❌ Mã \`${codeStr}\` không tồn tại.`,
          EXHAUSTED: `⚠️ Mã \`${codeStr.toUpperCase()}\` đã hết lượt sử dụng.`,
          ALREADY_CLAIMED: `ℹ️ Bạn đã nhập mã \`${codeStr.toUpperCase()}\` trước đó rồi!`
        };
        return interaction.reply({ content: msgs[res.error] || '❌ Không thể nhập mã.', flags: MessageFlags.Ephemeral });
      }
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'GZW Economy • Nhập Code Thành Công',
          title: `🎁 Đã nhận quà từ mã \`${res.code}\`!`,
          description: [
            res.coins > 0 ? `• **GZW Coin:** +**${res.coins.toLocaleString('vi-VN')}** ${gzw.currency.emoji}` : null,
            res.item ? `• **Vật phẩm:** ${res.item.emoji} **${res.item.name}** (\`${res.item.rarity}\`)` : null,
            `• **Số dư hiện tại:** \`${res.balance.toLocaleString('vi-VN')}\` ${gzw.currency.emoji}`
          ].filter(Boolean).join('\n')
        })]
      });
    }

    if (sub === 'top') {
      const rows = loot.getTopBalances(gid, 10);
      const medals = ['🥇', '🥈', '🥉'];
      const lines = rows.length
        ? rows.map((r, i) => `${medals[i] || `\`#${i + 1}\``} <@${r.userId}> — **${Number(r.balance).toLocaleString('vi-VN')}** ${gzw.currency.emoji}`)
        : ['*Chưa có dữ liệu ví coin nào.*'];
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: 'GZW Economy • Bảng Xếp Hạng',
          title: `💰 Top 10 Đại Gia — ${interaction.guild.name}`,
          description: lines.join('\n')
        })]
      });
    }

    if (sub === 'lottery') {
      const doDraw = interaction.options.getBoolean('quay-so') ?? false;
      const tickets = interaction.options.getInteger('ve');

      if (doDraw) {
        if (!isEcoAdmin(interaction)) {
          return interaction.reply({ content: '❌ Chỉ Quản trị viên mới có thể quay số trúng thưởng.', flags: MessageFlags.Ephemeral });
        }
        const drawn = loot.drawLottery(gid);
        if (!drawn.ok) return interaction.reply({ content: 'ℹ️ Kỳ xổ số hiện tại chưa có ai mua vé.', flags: MessageFlags.Ephemeral });
        return interaction.reply({
          content: `<@${drawn.winnerId}>`,
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW Lottery • Công Bố Kết Quả!',
            title: `🎊 CHÚC MỪNG NGƯỜI TRÚNG XỔ SỐ KỲ #${drawn.roundId}!`,
            description: `🏆 Người trúng giải: <@${drawn.winnerId}>\n💰 Giải thưởng độc đắc: **+${drawn.prize.toLocaleString('vi-VN')}** ${gzw.currency.emoji} *(từ \`${drawn.totalTickets}\` vé)*!`
          })],
          allowedMentions: { users: [drawn.winnerId] }
        });
      }

      if (tickets) {
        const res = loot.buyLotteryTickets(gid, uid, tickets);
        if (!res.ok) {
          return interaction.reply({
            content: `❌ Cần **${res.cost.toLocaleString('vi-VN')}** ${gzw.currency.emoji} để mua ${tickets} vé (bạn còn \`${res.balance.toLocaleString('vi-VN')}\`).`,
            flags: MessageFlags.Ephemeral
          });
        }
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW Lottery • Mua Vé Thành Công',
            description: `🎟️ Bạn vừa mua **${res.bought} vé** Xổ Số GZW (\`-${res.cost.toLocaleString('vi-VN')}\` ${gzw.currency.emoji})!\n> 💰 **Quỹ thưởng kỳ #${res.roundId}:** **${res.pot.toLocaleString('vi-VN')}** ${gzw.currency.emoji} (\`${res.totalTickets}\` vé đã bán)`
          })]
        });
      }

      const stats = loot.getLotteryStats(gid);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: 'GZW Lottery • Xổ Số Server',
          title: `🎟️ Xổ Số GZW — Kỳ #${stats.roundId}`,
          description: [
            `💰 **Quỹ thưởng hiện tại:** **${stats.pot.toLocaleString('vi-VN')}** ${gzw.currency.emoji}`,
            `🎫 **Tổng số vé đã bán:** \`${stats.totalTickets}\` vé (\`${loot.LOTTERY_TICKET_PRICE}\` Coin/vé)`,
            `👥 **Số người tham gia:** \`${stats.entries.length}\` thành viên`,
            '',
            '👉 Dùng `/coin lottery ve:<số-lượng>` để mua vé tham gia!'
          ].join('\n')
        })]
      });
    }

    // ==================== /coin drop & /coin wish (GZW Economy) ====================
    if (sub === 'drop') {
      const amount = interaction.options.getInteger('so-luong', true);
      const wallet = eco.getWallet(gid, uid);
      if (wallet.balance < amount) {
        return interaction.reply({
          content: `❌ Bạn chỉ còn **\`${wallet.balance.toLocaleString('vi-VN')}\`** ${gzw.currency.emoji}, không đủ để thả **\`${amount.toLocaleString('vi-VN')}\`**!`,
          flags: MessageFlags.Ephemeral
        });
      }

      const dropId = `drop_${Date.now()}_${uid}`;
      eco.spendCoins(gid, uid, amount, 'coin_drop', `Thả túi ${amount} coin`, dropId);

      const grabBtn = new ButtonBuilder()
        .setCustomId(`coindrop:${dropId}`)
        .setLabel(`Nhặt ${amount.toLocaleString('vi-VN')} Coin!`)
        .setEmoji('💰')
        .setStyle(ButtonStyle.Success);

      const dropEmbed = gzwEmbed(client, {
        color: GZW_COLORS.primary,
        section: 'GZW Economy • Thả Túi Coin',
        title: `🎁 ${interaction.user.username} vừa thả một túi GZW Coin!`,
        description: [
          `> 💰 **Giá trị:** **\`${amount.toLocaleString('vi-VN')}\`** ${gzw.currency.emoji}`,
          `> ⚡ Bấm nút bên dưới nhanh nhất để nhặt trọn túi tiền!`,
          `> ⏳ Hết hạn sau **60 giây** (nếu không ai nhặt sẽ tự hoàn lại).`
        ].join('\n')
      });

      const msg = await interaction.reply({
        embeds: [dropEmbed],
        components: [new ActionRowBuilder().addComponents(grabBtn)],
        fetchReply: true
      });

      let claimed = false;
      const collector = msg.createMessageComponentCollector({
        componentType: ComponentType.Button,
        time: 60_000
      });

      collector.on('collect', async (btnInt) => {
        if (claimed) {
          return btnInt.reply({ content: '⌛ Túi Coin này đã có người nhặt mất rồi!', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        if (btnInt.user.id === uid) {
          return btnInt.reply({ content: '😅 Bạn không thể tự nhặt túi Coin do chính mình thả!', flags: MessageFlags.Ephemeral }).catch(() => {});
        }
        claimed = true;
        eco.addCoins(gid, btnInt.user.id, amount, 'coin_drop_claim', `Nhặt túi coin từ ${uid}`, `${dropId}:claim`);
        const newBal = eco.getWallet(gid, btnInt.user.id).balance;

        const disabledRow = new ActionRowBuilder().addComponents(
          ButtonBuilder.from(grabBtn).setDisabled(true).setLabel(`Đã được ${btnInt.user.username} nhặt!`).setStyle(ButtonStyle.Secondary)
        );
        const claimedEmbed = gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'GZW Economy • Đã Nhặt Túi Coin',
          title: `🎉 ${btnInt.user.username} nhanh tay nhất!`,
          description: [
            `> 🏆 <@${btnInt.user.id}> đã nhặt trọn **\`${amount.toLocaleString('vi-VN')}\`** ${gzw.currency.emoji} từ túi của <@${uid}>!`,
            `> 💳 Số dư hiện tại: **\`${newBal.toLocaleString('vi-VN')}\`** ${gzw.currency.emoji}`
          ].join('\n')
        });

        await btnInt.update({ embeds: [claimedEmbed], components: [disabledRow] }).catch(() => {});
        collector.stop('claimed');
      });

      collector.on('end', async (_collected, reason) => {
        if (claimed || reason === 'claimed') return;
        eco.addCoins(gid, uid, amount, 'coin_drop_refund', 'Hoàn lại túi coin hết hạn', `${dropId}:refund`);
        const expiredRow = new ActionRowBuilder().addComponents(
          ButtonBuilder.from(grabBtn).setDisabled(true).setLabel('Đã hết hạn').setStyle(ButtonStyle.Secondary)
        );
        const expiredEmbed = gzwEmbed(client, {
          color: GZW_COLORS.warning,
          section: 'GZW Economy • Túi Coin Hết Hạn',
          description: `⌛ Không ai nhặt túi **\`${amount.toLocaleString('vi-VN')}\`** ${gzw.currency.emoji} trong 60 giây — đã hoàn lại vào ví của <@${uid}>.`
        });
        await msg.edit({ embeds: [expiredEmbed], components: [expiredRow] }).catch(() => {});
      });
      return;
    }

    if (sub === 'lixi') {
      const totalCoins = interaction.options.getInteger('tong-coin', true);
      const count = interaction.options.getInteger('so-bao') ?? 5;
      const wish = (interaction.options.getString('loi-chuc') || 'Chúc cả nhà GZW phát tài phát lộc, vạn sự như ý!').trim();
      if (totalCoins < count) {
        return interaction.reply({ content: '❌ Tổng Coin phải lớn hơn hoặc bằng số lượng phong bao!', flags: MessageFlags.Ephemeral });
      }
      const wallet = eco.getWallet(gid, uid);
      if (wallet.balance < totalCoins) {
        return interaction.reply({
          content: `❌ Bạn chỉ còn **\`${wallet.balance.toLocaleString('vi-VN')}\`** ${gzw.currency.emoji}, không đủ phát lì xì **\`${totalCoins.toLocaleString('vi-VN')}\`**!`,
          flags: MessageFlags.Ephemeral
        });
      }

      const lixiId = `lixi_${Date.now()}_${uid}`;
      eco.spendCoins(gid, uid, totalCoins, 'lixi_create', `Phát ${count} bao lì xì (${totalCoins} coin)`, lixiId);
      const packets = nm.splitLuckyEnvelopes(totalCoins, count);
      const winners = []; // { userId, username, amount }
      const claimedUsers = new Set();
      const endsSec = Math.floor((Date.now() + 60_000) / 1000);

      const makeRow = (disabled = false) => new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`lixi:${lixiId}`)
          .setLabel(disabled ? `Đã kết thúc (${winners.length}/${count} bao)` : `Giật Lì Xì Ngay! (Còn ${packets.length}/${count} bao)`)
          .setEmoji('🧧')
          .setStyle(disabled ? ButtonStyle.Secondary : ButtonStyle.Danger)
          .setDisabled(disabled)
      );

      const buildLixiEmbed = (ended = false) => {
        const king = winners.length ? [...winners].sort((a, b) => b.amount - a.amount)[0] : null;
        const listLines = winners.map((w) =>
          `🧧 <@${w.userId}> nhận được **+${w.amount.toLocaleString('vi-VN')}** ${gzw.currency.emoji}${ended && king && king.userId === w.userId ? ' 👑 **Vua Lì Xì!**' : ''}`
        );
        return gzwEmbed(client, {
          color: ended ? GZW_COLORS.gold : GZW_COLORS.festive,
          section: 'Sự Kiện Lì Xì Đỏ • 1 Phút Giật Lộc',
          title: ended ? `🎊 Đã Tổng Kết Lì Xì Của ${interaction.user.username}!` : `🧧 ${interaction.user.username} Vừa Phát ${count} Phong Bao Lì Xì!`,
          description: [
            `> 💬 *“${wish}”*`,
            '',
            `💰 **Tổng quỹ lộc:** **\`${totalCoins.toLocaleString('vi-VN')}\`** ${gzw.currency.emoji} · 📦 **Số lượng:** \`${winners.length}/${count}\` bao đã mở`,
            ended ? '⏱️ **Trạng thái:** `Đã khép lại`' : `⏳ **Đóng sau:** <t:${endsSec}:R> *(chỉ diễn ra trong 1 phút!)*`,
            listLines.length ? `\n**Danh sách nhận lộc:**\n${listLines.join('\n')}` : '\n*Ấn nút 🧧 bên dưới nhanh tay để mở phong bao may mắn đầu tiên!*'
          ].join('\n')
        });
      };

      const msg = await interaction.reply({
        embeds: [buildLixiEmbed(false)],
        components: [makeRow(false)],
        fetchReply: true
      });

      const collector = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 60_000 });
      collector.on('collect', async (btn) => {
        if (claimedUsers.has(btn.user.id)) {
          return btn.reply({ content: '🧧 Mỗi người chỉ được nhận **1 phong bao** trong đợt lì xì này thôi nhé!', flags: MessageFlags.Ephemeral });
        }
        if (!packets.length) {
          return btn.reply({ content: '⌛ Phong bao cuối cùng vừa bị giật mất rồi!', flags: MessageFlags.Ephemeral });
        }
        const amt = packets.pop();
        claimedUsers.add(btn.user.id);
        winners.push({ userId: btn.user.id, username: btn.user.username, amount: amt });
        eco.addCoins(gid, btn.user.id, amt, 'lixi_claim', `Nhận lì xì từ ${interaction.user.username}`, `${lixiId}:${btn.user.id}`);

        const finished = packets.length === 0;
        await btn.update({ embeds: [buildLixiEmbed(finished)], components: [makeRow(finished)] }).catch(() => {});
        await btn.followUp({
          content: `🧧 Chúc mừng! Bạn mở phong bao nhận được **+${amt.toLocaleString('vi-VN')}** ${gzw.currency.emoji}!`,
          flags: MessageFlags.Ephemeral
        }).catch(() => {});
        if (finished) collector.stop('empty');
      });

      collector.on('end', async (_c, reason) => {
        if (reason === 'empty') return;
        const leftover = packets.reduce((s, x) => s + x, 0);
        if (leftover > 0) {
          eco.addCoins(gid, uid, leftover, 'lixi_refund', 'Hoàn lại phong bao lì xì chưa có người nhận', `${lixiId}:refund`);
        }
        await msg.edit({ embeds: [buildLixiEmbed(true)], components: [makeRow(true)] }).catch(() => {});
      });
      return;
    }

    if (sub === 'wish') {
      const key = `${gid}:${uid}`;
      const now = Date.now();
      const last = wishCooldowns.get(key) || 0;
      if (now - last < WISH_COOLDOWN_MS) {
        const nextTs = Math.floor((last + WISH_COOLDOWN_MS) / 1000);
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.warning,
            section: 'GZW Economy • Ước Nguyện',
            description: `🌙 Bạn đã gửi điều ước hôm nay rồi! Hãy quay lại dưới bầu trời sao vào <t:${nextTs}:R>.`
          })],
          flags: MessageFlags.Ephemeral
        });
      }
      wishCooldowns.set(key, now);
      const reward = 50 + Math.floor(Math.random() * 251); // 50 - 300 GZW Coin
      eco.addCoins(gid, uid, reward, 'wish', 'Ước nguyện mỗi ngày', `wish:${now}:${uid}`);
      const balance = eco.getWallet(gid, uid).balance;
      const blessing = WISH_BLESSINGS[Math.floor(Math.random() * WISH_BLESSINGS.length)];
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: 'GZW Economy • Ước Nguyện Đêm Sao',
          title: '🌠 Điều Ước Đã Được Gửi Đi!',
          description: [
            blessing,
            '',
            `> 💰 **Lộc trời ban:** **+${reward.toLocaleString('vi-VN')}** ${gzw.currency.emoji}`,
            `> 💳 **Số dư hiện tại:** **\`${balance.toLocaleString('vi-VN')}\`** ${gzw.currency.emoji}`
          ].join('\n')
        })]
      });
    }

    if (sub === 'history') {
      const rows = eco.getLedger(gid, uid, 10);
      if (!rows.length) return interaction.reply({ content: 'Bạn chưa có giao dịch coin nào.', flags: MessageFlags.Ephemeral });
      const lines = rows.map((r) => {
        const sign = r.amount > 0 ? '＋' : '－';
        const ts = Math.floor(r.createdAt / 1000);
        return `${sign} **${Math.abs(r.amount).toLocaleString('vi-VN')}** · \`${r.source}\`${r.reason && r.source !== 'admin' ? ` (${r.reason})` : ''} · <t:${ts}:R>`;
      });
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: 'GZW Economy • Lịch Sử Coin',
          title: '🧾 10 Giao Dịch Gần Nhất',
          description: lines.join('\n'),
          footer: `Số dư hiện tại: ${eco.getWallet(gid, uid).balance.toLocaleString('vi-VN')} coin`
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    if (sub === 'admin') {
      if (uid !== COIN_ADMIN_OWNER_ID) {
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.danger,
            section: 'GZW Economy • Quyền Truy Cập Bị Từ Chối',
            title: '⛔ Lệnh Dành Riêng Cho Chủ Sở Hữu Tối Cao',
            description: 'Lệnh `/coin admin` chỉ duy nhất Chủ sở hữu GZW được phép sử dụng.'
          })],
          flags: MessageFlags.Ephemeral
        });
      }
      const action = interaction.options.getString('hanh-dong', true);
      const user = interaction.options.getUser('user', true);
      const amount = interaction.options.getInteger('so-luong', true);
      const rawReason = interaction.options.getString('ly-do') || 'Điều chỉnh bởi Chủ sở hữu GZW';
      if (user.bot) return interaction.reply({ content: '❌ Không áp dụng cho bot.', flags: MessageFlags.Ephemeral });
      const reason = `${rawReason} (bởi ${uid})`;
      const res = action === 'give'
        ? eco.addCoins(gid, user.id, amount, 'admin', reason)
        : eco.spendCoins(gid, user.id, amount, 'admin', reason);
      if (!res.ok) return interaction.reply({ content: `❌ ${user.username} chỉ có \`${res.balance.toLocaleString('vi-VN')}\` ${gzw.currency.emoji}, không đủ để trừ.`, flags: MessageFlags.Ephemeral });
      safety.audit(gid, uid, `coin.${action}`, user.id, `${amount} · ${rawReason}`);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: action === 'give' ? GZW_COLORS.success : GZW_COLORS.warning,
          section: 'GZW Economy • Quản Trị Coin (Không Giới Hạn)',
          description: `${action === 'give' ? '➕ Đã cộng' : '➖ Đã trừ'} **${amount.toLocaleString('vi-VN')}** ${gzw.currency.emoji} ${action === 'give' ? 'cho' : 'của'} <@${user.id}>\n> 💳 Số dư mới: **\`${res.balance.toLocaleString('vi-VN')}\`** ${gzw.currency.emoji}`
        })],
        allowedMentions: { parse: [] }
      });
    }

    // ==================== Lệnh /coin cũ (limits, pause) ====================
    if (sub === 'limits') {
      const t = tr.sentToday(gid, uid);
      const e = new EmbedBuilder().setColor(gzw.brandColor).setTitle('📊 Hạn mức tặng vật phẩm hôm nay')
        .setDescription([
          `Lượt tặng đã dùng: **${t.n}/${gzw.transfer.dailyTxCap}**`,
          `Yêu cầu cấp chat tối thiểu: ${gzw.transfer.minSenderLevel}`
        ].join('\n'));
      return interaction.reply({ embeds: [e], flags: MessageFlags.Ephemeral });
    }

    if (sub === 'pause') {
      const hours = interaction.options.getInteger('thoi-gian');
      if (!gzw.selfPauseChoices.some((c) => c.hours === hours)) return interaction.reply({ content: '❌ Lựa chọn không hợp lệ.', flags: MessageFlags.Ephemeral });
      const until = safety.setSelfPause(gid, uid, hours);
      return interaction.reply({
        content: `🌙 Bạn đã tạm dừng game, /hunt và tặng vật phẩm đến <t:${Math.floor(until / 1000)}:f>. Không thể huỷ sớm — nhờ quản trị nếu có việc gấp.`,
        flags: MessageFlags.Ephemeral
      });
    }
  }
};
