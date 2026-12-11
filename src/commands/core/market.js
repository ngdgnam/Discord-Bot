'use strict';

const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, MessageFlags } = require('discord.js');
const db = require('../../database/db');
const eco = require('../../database/economy');
const loot = require('../../services/lootium');
const { isSuper } = require('../../services/superAdmin');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');
const gzw = require('../../config/core');

const GACHA_PRICE = 500;

function isMarketAdmin(interaction) {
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
    .setName('market')
    .setDescription('Role Shop, Custom Items, Độ hiếm (Rarity), Kho vật phẩm & Gacha GZW')
    .setDMPermission(false)
    .addSubcommand((sub) => sub.setName('roles').setDescription('Xem role đang bán'))
    .addSubcommand((sub) => sub.setName('buy').setDescription('Mua role bằng tiền ảo')
      .addRoleOption((option) => option.setName('role').setDescription('Role muốn mua').setRequired(true)))
    .addSubcommand((sub) => sub.setName('gacha').setDescription(`Quay Gacha Custom Items / Role-Pet với ${GACHA_PRICE} Coin`))
    .addSubcommand((sub) => sub.setName('role-add').setDescription('(Quản trị) Đưa role vào cửa hàng')
      .addRoleOption((option) => option.setName('role').setDescription('Role bán').setRequired(true))
      .addIntegerOption((option) => option.setName('gia').setDescription('Giá tiền ảo').setRequired(true).setMinValue(1).setMaxValue(1000000)))
    .addSubcommand((sub) => sub.setName('role-remove').setDescription('(Quản trị) Gỡ role khỏi cửa hàng')
      .addRoleOption((option) => option.setName('role').setDescription('Role cần gỡ').setRequired(true)))

    // /market rarity <create|edit|delete|list>
    .addSubcommandGroup((g) => g
      .setName('rarity')
      .setDescription('Quản lý độ hiếm (Rarity) & tỷ lệ rơi cho Gacha server')
      .addSubcommand((s) => s.setName('create').setDescription('(Quản trị) Tạo độ hiếm mới')
        .addStringOption((o) => o.setName('name').setDescription('Tên độ hiếm (vd: Mythic, Epic, Rare)').setRequired(true).setMaxLength(40))
        .addNumberOption((o) => o.setName('chance').setDescription('Trọng số / Tỷ lệ rơi (0.1 – 100)').setRequired(true).setMinValue(0.1).setMaxValue(100))
        .addStringOption((o) => o.setName('color').setDescription('Mã màu hex (vd: #f59e0b)').setMaxLength(7)))
      .addSubcommand((s) => s.setName('edit').setDescription('(Quản trị) Chỉnh sửa độ hiếm')
        .addStringOption((o) => o.setName('name').setDescription('Tên độ hiếm cần sửa').setRequired(true).setMaxLength(40))
        .addNumberOption((o) => o.setName('chance').setDescription('Tỷ lệ rơi mới (0.1 – 100)').setRequired(true).setMinValue(0.1).setMaxValue(100))
        .addStringOption((o) => o.setName('color').setDescription('Mã màu hex mới').setMaxLength(7)))
      .addSubcommand((s) => s.setName('delete').setDescription('(Quản trị) Xoá độ hiếm')
        .addStringOption((o) => o.setName('name').setDescription('Tên độ hiếm cần xoá').setRequired(true).setMaxLength(40)))
      .addSubcommand((s) => s.setName('list').setDescription('Xem danh sách độ hiếm của server')))

    // /market item <create|edit|delete|list|details|give|remove|bag|sell>
    .addSubcommandGroup((g) => g
      .setName('item')
      .setDescription('Quản lý & sử dụng Custom Items của server (Gacha, Kho đồ, Bán lấy Coin)')
      .addSubcommand((s) => s.setName('create').setDescription('(Quản trị) Tạo Custom Item mới cho Gacha / Kho đồ')
        .addStringOption((o) => o.setName('name').setDescription('Tên vật phẩm').setRequired(true).setMaxLength(60))
        .addStringOption((o) => o.setName('rarity').setDescription('Độ hiếm (vd: Common, Rare, Epic, Mythic)').setRequired(true).setMaxLength(40))
        .addIntegerOption((o) => o.setName('value').setDescription('Giá trị quy đổi GZW Coin').setRequired(true).setMinValue(1).setMaxValue(1000000))
        .addStringOption((o) => o.setName('emoji').setDescription('Biểu tượng emoji (mặc định 🎁)').setMaxLength(8))
        .addStringOption((o) => o.setName('description').setDescription('Mô tả vật phẩm').setMaxLength(200)))
      .addSubcommand((s) => s.setName('edit').setDescription('(Quản trị) Chỉnh sửa Custom Item')
        .addStringOption((o) => o.setName('name').setDescription('Tên vật phẩm cần sửa').setRequired(true).setMaxLength(60))
        .addStringOption((o) => o.setName('rarity').setDescription('Độ hiếm mới').setMaxLength(40))
        .addIntegerOption((o) => o.setName('value').setDescription('Giá trị Coin mới').setMinValue(1).setMaxValue(1000000))
        .addStringOption((o) => o.setName('description').setDescription('Mô tả mới').setMaxLength(200)))
      .addSubcommand((s) => s.setName('delete').setDescription('(Quản trị) Xoá Custom Item')
        .addStringOption((o) => o.setName('name').setDescription('Tên vật phẩm cần xoá').setRequired(true).setMaxLength(60)))
      .addSubcommand((s) => s.setName('list').setDescription('Xem tất cả Custom Items có trong server'))
      .addSubcommand((s) => s.setName('details').setDescription('Xem thông tin chi tiết một Custom Item')
        .addStringOption((o) => o.setName('name').setDescription('Tên vật phẩm').setRequired(true).setMaxLength(60)))
      .addSubcommand((s) => s.setName('give').setDescription('(Quản trị) Trao Custom Item cho thành viên')
        .addUserOption((o) => o.setName('user').setDescription('Người nhận').setRequired(true))
        .addStringOption((o) => o.setName('name').setDescription('Tên vật phẩm').setRequired(true).setMaxLength(60))
        .addIntegerOption((o) => o.setName('qty').setDescription('Số lượng (mặc định 1)').setMinValue(1).setMaxValue(100)))
      .addSubcommand((s) => s.setName('remove').setDescription('(Quản trị) Thu hồi Custom Item từ thành viên')
        .addUserOption((o) => o.setName('user').setDescription('Thành viên').setRequired(true))
        .addStringOption((o) => o.setName('name').setDescription('Tên vật phẩm').setRequired(true).setMaxLength(60))
        .addIntegerOption((o) => o.setName('qty').setDescription('Số lượng (mặc định 1)').setMinValue(1).setMaxValue(100)))
      .addSubcommand((s) => s.setName('bag').setDescription('Xem kho Custom Items của bạn hoặc người khác')
        .addUserOption((o) => o.setName('user').setDescription('Thành viên muốn xem (bỏ trống = bản thân)')))
      .addSubcommand((s) => s.setName('sell').setDescription('Bán Custom Item trong kho để nhận GZW Coin')
        .addStringOption((o) => o.setName('name').setDescription('Tên vật phẩm muốn bán').setRequired(true).setMaxLength(60))
        .addIntegerOption((o) => o.setName('qty').setDescription('Số lượng muốn bán (mặc định 1)').setMinValue(1).setMaxValue(100)))
      .addSubcommand((s) => s.setName('merge-list').setDescription('Xem tất cả công thức ghép vật phẩm (Item Merge)'))
      .addSubcommand((s) => s.setName('merge').setDescription('Ghép nguyên liệu trong kho thành vật phẩm mới')
        .addStringOption((o) => o.setName('ket-qua').setDescription('Tên vật phẩm kết quả muốn ghép').setRequired(true).setMaxLength(60)))
      .addSubcommand((s) => s.setName('merge-create').setDescription('(Quản trị) Tạo công thức ghép 2 vật phẩm thành vật phẩm mới')
        .addStringOption((o) => o.setName('ket-qua').setDescription('Tên vật phẩm kết quả').setRequired(true).setMaxLength(60))
        .addStringOption((o) => o.setName('nguyen-lieu-1').setDescription('Tên nguyên liệu 1').setRequired(true).setMaxLength(60))
        .addStringOption((o) => o.setName('nguyen-lieu-2').setDescription('Tên nguyên liệu 2').setRequired(true).setMaxLength(60))
        .addIntegerOption((o) => o.setName('sl-1').setDescription('Số lượng nguyên liệu 1 (mặc định 1)').setMinValue(1).setMaxValue(50))
        .addIntegerOption((o) => o.setName('sl-2').setDescription('Số lượng nguyên liệu 2 (mặc định 1)').setMinValue(1).setMaxValue(50))
        .addIntegerOption((o) => o.setName('phi-coin').setDescription('Phí ghép bằng GZW Coin (mặc định 0)').setMinValue(0).setMaxValue(1000000)))),

  async execute(interaction, client) {
    const guildId = interaction.guildId;
    const group = interaction.options.getSubcommandGroup(false);
    const sub = interaction.options.getSubcommand();

    // ==================== /market rarity ... ====================
    if (group === 'rarity') {
      if (sub === 'list') {
        const rows = loot.listRarities(guildId);
        const lines = rows.length
          ? rows.map((r) => `• **${r.name}** — Tỷ lệ/Trọng số: \`${r.chance}%\` · Màu: \`${r.color}\``)
          : ['*Chưa có độ hiếm tuỳ chỉnh nào. Admin dùng `/market rarity create` để tạo.*'];
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.primary,
            section: 'GZW Market • Độ Hiếm (Rarity)',
            title: `✨ Danh Sách Độ Hiếm (${rows.length})`,
            description: lines.join('\n')
          })]
        });
      }
      if (!isMarketAdmin(interaction)) {
        return interaction.reply({ content: '❌ Cần quyền Quản lý máy chủ để chỉnh độ hiếm.', flags: MessageFlags.Ephemeral });
      }
      if (sub === 'create' || sub === 'edit') {
        const saved = loot.upsertRarity(guildId, {
          name: interaction.options.getString('name', true),
          chance: interaction.options.getNumber('chance', true),
          color: interaction.options.getString('color') || '#7c3aed'
        });
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW Market • Độ Hiếm',
            description: `✅ Đã lưu độ hiếm **${saved.name}** (tỷ lệ: \`${saved.chance}%\` · màu: \`${saved.color}\`).`
          })],
          flags: MessageFlags.Ephemeral
        });
      }
      if (sub === 'delete') {
        const name = interaction.options.getString('name', true);
        const ok = loot.deleteRarity(guildId, name);
        return interaction.reply({
          content: ok ? `🗑️ Đã xoá độ hiếm **${name}**.` : `❌ Không tìm thấy độ hiếm **${name}**.`,
          flags: MessageFlags.Ephemeral
        });
      }
    }

    // ==================== /market item ... ====================
    if (group === 'item') {
      if (sub === 'list') {
        const rows = loot.listItems(guildId);
        const lines = rows.length
          ? rows.slice(0, 25).map((i) => `${i.emoji} **${i.name}** (\`${i.rarity}\`) — **${i.value.toLocaleString('vi-VN')}** ${gzw.currency.emoji}`)
          : ['*Chưa có Custom Item nào. Admin dùng `/market item create` để tạo.*'];
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.primary,
            section: 'GZW Market • Custom Items',
            title: `📦 Vật Phẩm Server (${rows.length})`,
            description: lines.join('\n')
          })]
        });
      }
      if (sub === 'details') {
        const item = loot.getItemByName(guildId, interaction.options.getString('name', true));
        if (!item) return interaction.reply({ content: '❌ Không tìm thấy vật phẩm này.', flags: MessageFlags.Ephemeral });
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.info,
            section: 'GZW Market • Chi Tiết Vật Phẩm',
            title: `${item.emoji} ${item.name}`,
            description: item.description || '*Chưa có mô tả.*',
            fields: [
              { name: '✨ Độ hiếm', value: `\`${item.rarity}\``, inline: true },
              { name: '💰 Giá trị', value: `\`${item.value.toLocaleString('vi-VN')}\` ${gzw.currency.emoji}`, inline: true }
            ]
          })]
        });
      }
      if (sub === 'bag') {
        const target = interaction.options.getUser('user') || interaction.user;
        const bag = loot.getUserBag(guildId, target.id);
        const totalVal = bag.reduce((s, x) => s + x.value * x.qty, 0);
        const lines = bag.length
          ? bag.slice(0, 25).map((i) => `${i.emoji} **${i.name}** x\`${i.qty}\` (\`${i.rarity}\`) — \`${(i.value * i.qty).toLocaleString('vi-VN')}\` ${gzw.currency.emoji}`)
          : ['*Kho vật phẩm đang trống. Thử quay `/market gacha`!*'];
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.primary,
            section: 'GZW Market • Kho Vật Phẩm',
            title: `🎒 Kho đồ của ${target.username}`,
            thumbnail: target.displayAvatarURL?.({ size: 256 }),
            description: lines.join('\n'),
            footer: `Tổng giá trị kho: ${totalVal.toLocaleString('vi-VN')} GZW Coin • Dùng /market item sell để bán`
          })]
        });
      }
      if (sub === 'sell') {
        const name = interaction.options.getString('name', true);
        const qty = interaction.options.getInteger('qty') ?? 1;
        const item = loot.getItemByName(guildId, name);
        if (!item) return interaction.reply({ content: `❌ Không tìm thấy vật phẩm \`${name}\`.`, flags: MessageFlags.Ephemeral });
        const removed = loot.removeUserItem(guildId, interaction.user.id, item.id, qty);
        if (!removed) return interaction.reply({ content: `❌ Bạn không có đủ **${qty}** ${item.emoji} **${item.name}** trong kho.`, flags: MessageFlags.Ephemeral });
        const earned = item.value * qty;
        eco.addCoins(guildId, interaction.user.id, earned, 'sell_item', `Bán ${qty}x ${item.name}`, `sell:${item.id}:${Date.now()}:${interaction.user.id}`);
        const bal = eco.getWallet(guildId, interaction.user.id).balance;
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW Market • Bán Vật Phẩm',
            description: `💰 Đã bán **${qty}x ${item.emoji} ${item.name}** thu về **+${earned.toLocaleString('vi-VN')}** ${gzw.currency.emoji}!\n> 🏦 Số dư mới: \`${bal.toLocaleString('vi-VN')}\``
          })]
        });
      }

      // Admin item commands: create, edit, delete, give, remove
      if (!isMarketAdmin(interaction)) {
        return interaction.reply({ content: '❌ Cần quyền Quản lý máy chủ để quản lý Custom Items.', flags: MessageFlags.Ephemeral });
      }
      if (sub === 'create') {
        const res = loot.createItem(guildId, {
          name: interaction.options.getString('name', true),
          rarity: interaction.options.getString('rarity', true),
          value: interaction.options.getInteger('value', true),
          emoji: interaction.options.getString('emoji') || '🎁',
          description: interaction.options.getString('description') || ''
        });
        if (!res.ok) return interaction.reply({ content: '⚠️ Vật phẩm cùng tên đã tồn tại.', flags: MessageFlags.Ephemeral });
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW Market • Tạo Vật Phẩm',
            description: `✅ Đã tạo ${res.item.emoji} **${res.item.name}** (\`${res.item.rarity}\` · **${res.item.value.toLocaleString('vi-VN')}** ${gzw.currency.emoji})!`
          })],
          flags: MessageFlags.Ephemeral
        });
      }
      if (sub === 'edit') {
        const updated = loot.editItem(guildId, interaction.options.getString('name', true), {
          rarity: interaction.options.getString('rarity'),
          value: interaction.options.getInteger('value'),
          description: interaction.options.getString('description')
        });
        if (!updated) return interaction.reply({ content: '❌ Không tìm thấy vật phẩm.', flags: MessageFlags.Ephemeral });
        return interaction.reply({ content: `✅ Đã cập nhật ${updated.emoji} **${updated.name}** (\`${updated.rarity}\` · ${updated.value} Coin).`, flags: MessageFlags.Ephemeral });
      }
      if (sub === 'delete') {
        const ok = loot.deleteItem(guildId, interaction.options.getString('name', true));
        return interaction.reply({ content: ok ? '🗑️ Đã xoá vật phẩm.' : '❌ Không tìm thấy vật phẩm.', flags: MessageFlags.Ephemeral });
      }
      if (sub === 'give' || sub === 'remove') {
        const target = interaction.options.getUser('user', true);
        const item = loot.getItemByName(guildId, interaction.options.getString('name', true));
        const qty = interaction.options.getInteger('qty') ?? 1;
        if (!item) return interaction.reply({ content: '❌ Không tìm thấy vật phẩm.', flags: MessageFlags.Ephemeral });
        if (sub === 'give') {
          loot.addUserItem(guildId, target.id, item.id, qty);
          return interaction.reply({ content: `✅ Đã trao **${qty}x ${item.emoji} ${item.name}** cho <@${target.id}>.`, flags: MessageFlags.Ephemeral });
        }
        const ok = loot.removeUserItem(guildId, target.id, item.id, qty);
        return interaction.reply({
          content: ok ? `✅ Đã thu hồi **${qty}x ${item.emoji} ${item.name}** của <@${target.id}>.` : `❌ <@${target.id}> không có đủ số lượng vật phẩm này.`,
          flags: MessageFlags.Ephemeral
        });
      }
      if (sub === 'merge-list') {
        const list = loot.listMergeRecipes(guildId);
        const lines = list.length
          ? list.slice(0, 20).map((r) =>
              `${r.itemA.emoji} **${r.itemA.name}** x\`${r.qtyA}\` + ${r.itemB.emoji} **${r.itemB.name}** x\`${r.qtyB}\`${r.costCoins ? ` + \`${r.costCoins.toLocaleString('vi-VN')}\` ${gzw.currency.emoji}` : ''} → ${r.result.emoji} **${r.result.name}**`
            )
          : ['*Chưa có công thức ghép vật phẩm nào. Admin dùng `/market item merge-create` để tạo.*'];
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.primary,
            section: 'GZW Market • Ghép Vật Phẩm',
            title: `⚗️ Công Thức Item Merge (${list.length})`,
            description: lines.join('\n')
          })]
        });
      }
      if (sub === 'merge-create') {
        if (!isMarketAdmin(interaction)) {
          return interaction.reply({ content: '❌ Cần quyền Quản lý máy chủ.', flags: MessageFlags.Ephemeral });
        }
        const res = loot.createMergeRecipe(guildId, {
          resultName: interaction.options.getString('ket-qua', true),
          itemAName: interaction.options.getString('nguyen-lieu-1', true),
          itemBName: interaction.options.getString('nguyen-lieu-2', true),
          qtyA: interaction.options.getInteger('sl-1') ?? 1,
          qtyB: interaction.options.getInteger('sl-2') ?? 1,
          costCoins: interaction.options.getInteger('phi-coin') ?? 0
        });
        if (!res.ok) {
          return interaction.reply({
            content: res.error === 'SAME_RESULT'
              ? '❌ Vật phẩm kết quả không được trùng với nguyên liệu.'
              : '❌ Không tìm thấy một trong các vật phẩm đã nhập.',
            flags: MessageFlags.Ephemeral
          });
        }
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW Market • Item Merge',
            title: '⚗️ Đã Tạo Công Thức Ghép Mới',
            description: `${res.itemA.emoji} **${res.itemA.name}** x\`${res.qtyA}\` + ${res.itemB.emoji} **${res.itemB.name}** x\`${res.qtyB}\`${res.costCoins ? ` + \`${res.costCoins.toLocaleString('vi-VN')}\` ${gzw.currency.emoji}` : ''} → ${res.result.emoji} **${res.result.name}**`
          })],
          flags: MessageFlags.Ephemeral
        });
      }
      if (sub === 'merge') {
        const resultName = interaction.options.getString('ket-qua', true);
        let res;
        try {
          res = loot.performMerge(guildId, interaction.user.id, resultName);
        } catch (err) {
          if (err.message === 'INSUFFICIENT_COINS') {
            return interaction.reply({ content: '❌ Bạn không đủ GZW Coin để trả phí ghép!', flags: MessageFlags.Ephemeral });
          }
          throw err;
        }
        if (!res.ok) {
          const msg = res.error === 'MISSING_INGREDIENTS'
            ? `❌ Thiếu nguyên liệu! Cần ${res.itemA.emoji} **${res.itemA.name}** x\`${res.qtyA}\`${res.itemB ? ` và ${res.itemB.emoji} **${res.itemB.name}** x\`${res.qtyB}\`` : ''}.`
            : '❌ Không tìm thấy công thức ghép cho vật phẩm này.';
          return interaction.reply({ content: msg, flags: MessageFlags.Ephemeral });
        }
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW Market • Ghép Thành Công',
            title: `⚗️ Nhận Được ${res.result.emoji} ${res.result.name}!`,
            description: `Bạn đã ghép thành công ${res.itemA.emoji} **${res.itemA.name}** x\`${res.qtyA}\` + ${res.itemB.emoji} **${res.itemB.name}** x\`${res.qtyB}\` thành **1x ${res.result.emoji} ${res.result.name}**!`
          })]
        });
      }
    }

    // ==================== Lệnh /market cũ (role-add, role-remove, roles, buy, gacha) ====================
    if (sub === 'role-add' || sub === 'role-remove') {
      if (!isMarketAdmin(interaction)) {
        return interaction.reply({ content: 'Cần quyền Quản lý máy chủ.', flags: MessageFlags.Ephemeral });
      }
      const role = interaction.options.getRole('role');
      if (sub === 'role-add') {
        const price = interaction.options.getInteger('gia');
        db.prepare(`INSERT INTO role_shop_items (guildId, roleId, price, enabled, createdBy, createdAt)
          VALUES (?, ?, ?, 1, ?, ?) ON CONFLICT(guildId, roleId) DO UPDATE SET price=excluded.price, enabled=1, createdAt=excluded.createdAt`)
          .run(guildId, role.id, price, interaction.user.id, Date.now());
        return interaction.reply({ content: `✅ Đã đưa ${role} vào role shop với giá ${price.toLocaleString('vi-VN')} tiền ảo.`, flags: MessageFlags.Ephemeral });
      }
      db.prepare('DELETE FROM role_shop_items WHERE guildId = ? AND roleId = ?').run(guildId, role.id);
      return interaction.reply({ content: `✅ Đã gỡ ${role} khỏi role shop.`, flags: MessageFlags.Ephemeral });
    }

    if (sub === 'roles') {
      const rows = db.prepare('SELECT * FROM role_shop_items WHERE guildId = ? AND enabled = 1 ORDER BY price').all(guildId);
      const embed = new EmbedBuilder().setColor(gzw.brandColor).setTitle('🎭 Role Shop')
        .setDescription(rows.length
          ? rows.map((row) => `<@&${row.roleId}> — **${row.price.toLocaleString('vi-VN')}** tiền ảo`).join('\n')
          : 'Chưa có role nào đang bán.');
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    if (sub === 'buy') {
      const role = interaction.options.getRole('role');
      if (role.managed || role.permissions.has(PermissionFlagsBits.Administrator) || role.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return interaction.reply({ content: 'Role này không được phép bán trong cửa hàng.', flags: MessageFlags.Ephemeral });
      }
      const item = db.prepare('SELECT * FROM role_shop_items WHERE guildId = ? AND roleId = ? AND enabled = 1').get(guildId, role.id);
      if (!item) return interaction.reply({ content: 'Role này không đang bán.', flags: MessageFlags.Ephemeral });
      if (interaction.member.roles.cache.has(role.id)) return interaction.reply({ content: 'Bạn đã sở hữu role này.', flags: MessageFlags.Ephemeral });
      const spent = eco.spendCoins(guildId, interaction.user.id, item.price, 'role_shop', `Mua role ${role.id}`);
      if (!spent.ok) return interaction.reply({ content: `Không đủ tiền ảo. Cần ${item.price.toLocaleString('vi-VN')}; bạn còn ${spent.balance.toLocaleString('vi-VN')}.`, flags: MessageFlags.Ephemeral });
      await interaction.member.roles.add(role, 'Mua role bằng market').catch(() => null);
      return interaction.reply({ content: `✅ Đã mua ${role}. Số dư còn: **${spent.balance.toLocaleString('vi-VN')}** tiền ảo.`, flags: MessageFlags.Ephemeral });
    }

    // /market gacha: ưu tiên Custom Items của server nếu đã tạo, fallback sang banner role/pet cũ
    const spent = eco.spendCoins(guildId, interaction.user.id, GACHA_PRICE, 'gacha', 'Quay Gacha GZW');
    if (!spent.ok) return interaction.reply({ content: `Gacha cần ${GACHA_PRICE} tiền ảo. Bạn còn ${spent.balance.toLocaleString('vi-VN')}.`, flags: MessageFlags.Ephemeral });

    const customDrop = loot.rollCustomGacha(guildId);
    if (customDrop) {
      loot.addUserItem(guildId, interaction.user.id, customDrop.id, 1);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: 'GZW Gacha • Custom Pull',
          title: `✨ Bạn vừa quay trúng ${customDrop.emoji} ${customDrop.name}!`,
          description: [
            `• **Độ hiếm:** \`${customDrop.rarity}\``,
            `• **Giá trị:** **${customDrop.value.toLocaleString('vi-VN')}** ${gzw.currency.emoji}`,
            customDrop.description ? `• **Mô tả:** *${customDrop.description}*` : null,
            `• **Số dư còn lại:** \`${spent.balance.toLocaleString('vi-VN')}\` ${gzw.currency.emoji}`
          ].filter(Boolean).join('\n'),
          footer: 'Dùng /market item bag để xem kho hoặc /market item sell để bán lấy Coin!'
        })]
      });
    }

    const roles = db.prepare('SELECT * FROM role_shop_items WHERE guildId = ? AND enabled = 1').all(guildId);
    const roll = Math.random();
    let rarity;
    let rewardType;
    let rewardId;

    if (roll < 0.03 && roles.length) {
      rarity = 'SSR'; rewardType = 'role'; rewardId = roles[Math.floor(Math.random() * roles.length)].roleId;
    } else if (roll < 0.18) {
      rarity = 'SR'; rewardType = 'pet_fragment'; rewardId = ['wolf', 'cat', 'dragon', 'tiger'][Math.floor(Math.random() * 4)];
    } else {
      rarity = 'R'; rewardType = 'pet_fragment'; rewardId = ['wolf', 'cat', 'dragon', 'tiger'][Math.floor(Math.random() * 4)];
    }

    db.prepare(`INSERT INTO gacha_pulls (guildId, userId, bannerId, rewardType, rewardId, rarity, createdAt)
      VALUES (?, ?, 'role-pet-banner', ?, ?, ?, ?)`).run(guildId, interaction.user.id, rewardType, rewardId, rarity, Date.now());

    if (rewardType === 'role') {
      const role = interaction.guild.roles.cache.get(rewardId);
      if (role) await interaction.member.roles.add(role, 'Gacha banner').catch(() => null);
      return interaction.reply({ content: `🎉 **${rarity}** — ${role || 'Role'} đã được trao! Số dư còn **${spent.balance.toLocaleString('vi-VN')}** tiền ảo.`, flags: MessageFlags.Ephemeral });
    }
    eco.addCoins(guildId, interaction.user.id, rarity === 'SR' ? 100 : 25, 'gacha', `Thưởng ${rarity} gacha`, `gacha:${Date.now()}:${interaction.user.id}`);
    return interaction.reply({ content: `✨ **${rarity}** — nhận mảnh pet **${rewardId}** và thưởng tiền ảo${rarity === 'SR' ? ' 100' : ' 25'}!`, flags: MessageFlags.Ephemeral });
  }
};
