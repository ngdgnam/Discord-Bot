'use strict';

const { SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const safety = require('../../database/safety');
const tr = require('../../database/transfers');
const loot = require('../../services/lootium');
const { isSuper } = require('../../services/superAdmin');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');
const gzw = require('../../config/core');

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
        .addIntegerOption((o) => o.setName('id').setDescription('ID giao dịch').setRequired(true).setMinValue(1)))),

  async execute(interaction, client) {
    const gid = interaction.guild.id;
    const uid = interaction.user.id;
    const group = interaction.options.getSubcommandGroup(false);
    const sub = interaction.options.getSubcommand();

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
