'use strict';

const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  MessageFlags
} = require('discord.js');
const db = require('../../database/db');
const safety = require('../../database/safety');
const pickRole = require('../../services/pickRole');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

const TEXT_CHANNELS = [
  ChannelType.GuildText,
  ChannelType.GuildAnnouncement,
  ChannelType.PublicThread,
  ChannelType.PrivateThread
];

const MODE_CHOICES = [
  { name: 'Chọn nhiều role (Multi)', value: 'multi' },
  { name: 'Chỉ chọn 1 role — tự đổi (Single)', value: 'single' }
];

const BTN_STYLE_CHOICES = [
  { name: '🔵 Xanh dương (Primary)', value: 'Primary' },
  { name: '⚪ Xám (Secondary)', value: 'Secondary' },
  { name: '🟢 Xanh lá (Success)', value: 'Success' },
  { name: '🔴 Đỏ (Danger)', value: 'Danger' }
];

async function refreshPostedPanel(client, guild, panel) {
  if (!panel?.channelId || !panel?.messageId) return false;
  try {
    const ch = guild.channels.cache.get(panel.channelId) || await guild.channels.fetch(panel.channelId).catch(() => null);
    if (!ch || !ch.isTextBased()) return false;
    const msg = await ch.messages.fetch(panel.messageId).catch(() => null);
    if (!msg) return false;
    const items = pickRole.getPanelItems(panel.id);
    await msg.edit(pickRole.buildPickRolePayload(client, guild, panel, items));
    return true;
  } catch {
    return false;
  }
}

module.exports = {
  group: 'Cộng đồng (Quản trị)',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('reactionrole')
    .setDescription('Hệ thống Pick Role nút bấm hiện đại (tự setup bảng, thêm role & mẫu Thất Đại Tội)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .setDMPermission(false)

    // 1. Tạo bảng Pick Role tuỳ chỉnh
    .addSubcommand((s) => s
      .setName('create')
      .setDescription('Tạo một bảng Pick Role mới (tự thiết kế theo ý bạn)')
      .addStringOption((o) => o.setName('ma-bang').setDescription('Mã định danh bảng (vd: dai-toi, gioi-tinh, game)').setRequired(true).setMaxLength(40))
      .addStringOption((o) => o.setName('tieu-de').setDescription('Tiêu đề bảng Pick Role').setRequired(true).setMaxLength(120))
      .addStringOption((o) => o.setName('mo-ta').setDescription('Mô tả mở đầu (hỗ trợ \\n để xuống dòng)').setMaxLength(1800))
      .addStringOption((o) => o.setName('che-do').setDescription('Chế độ chọn role (mặc định: Chọn nhiều)').addChoices(...MODE_CHOICES))
      .addStringOption((o) => o.setName('mau').setDescription('Mã màu hex viền Embed (vd: #8b5cf6, #dc2626)').setMaxLength(7))
      .addStringOption((o) => o.setName('footer').setDescription('Dòng chân trang tuỳ chỉnh').setMaxLength(150))
      .addStringOption((o) => o.setName('anh').setDescription('Link ảnh banner lớn (https://...)'))
      .addBooleanOption((o) => o.setName('nut-go-role').setDescription('Hiển thị nút đỏ "❌ Gỡ Role đã chọn"? (mặc định: Có)')))

    // 2. Thêm / sửa Role vào bảng
    .addSubcommand((s) => s
      .setName('add-role')
      .setDescription('Thêm (hoặc cập nhật) 1 nút Role vào bảng Pick Role')
      .addStringOption((o) => o.setName('ma-bang').setDescription('Mã bảng Pick Role').setRequired(true).setAutocomplete(true).setMaxLength(40))
      .addRoleOption((o) => o.setName('role').setDescription('Vai trò muốn thêm').setRequired(true))
      .addStringOption((o) => o.setName('nhan').setDescription('Chữ hiển thị trên nút (mặc định: tên role)').setMaxLength(72))
      .addStringOption((o) => o.setName('emoji').setDescription('Emoji trên nút & danh sách (vd: 🔥 hoặc :WrathPhnn:)').setMaxLength(80))
      .addStringOption((o) => o.setName('mau-nut').setDescription('Màu nút bấm (mặc định: Xanh dương)').addChoices(...BTN_STYLE_CHOICES))
      .addStringOption((o) => o.setName('mo-ta').setDescription('Mô tả ngắn hiện cạnh vai trò trên bảng').setMaxLength(120)))

    // 3. Gỡ 1 Role khỏi bảng
    .addSubcommand((s) => s
      .setName('remove-role')
      .setDescription('Xoá 1 vai trò khỏi bảng Pick Role')
      .addStringOption((o) => o.setName('ma-bang').setDescription('Mã bảng Pick Role').setRequired(true).setAutocomplete(true).setMaxLength(40))
      .addRoleOption((o) => o.setName('role').setDescription('Vai trò cần gỡ').setRequired(true)))

    // 4. Chỉnh sửa thông tin bảng
    .addSubcommand((s) => s
      .setName('edit')
      .setDescription('Chỉnh sửa giao diện/chế độ của bảng Pick Role (tự cập nhật tin đã đăng)')
      .addStringOption((o) => o.setName('ma-bang').setDescription('Mã bảng cần sửa').setRequired(true).setAutocomplete(true).setMaxLength(40))
      .addStringOption((o) => o.setName('tieu-de').setDescription('Tiêu đề mới').setMaxLength(120))
      .addStringOption((o) => o.setName('mo-ta').setDescription('Mô tả mới (hỗ trợ \\n)').setMaxLength(1800))
      .addStringOption((o) => o.setName('che-do').setDescription('Chế độ chọn mới').addChoices(...MODE_CHOICES))
      .addStringOption((o) => o.setName('mau').setDescription('Mã màu hex mới (vd: #dc2626)').setMaxLength(7))
      .addStringOption((o) => o.setName('footer').setDescription('Chân trang mới').setMaxLength(150))
      .addStringOption((o) => o.setName('anh').setDescription('Link ảnh banner mới (nhập "off" để gỡ)'))
      .addBooleanOption((o) => o.setName('nut-go-role').setDescription('Bật/tắt nút đỏ "❌ Gỡ Role đã chọn"')))

    // 5. Đăng bảng Pick Role vào kênh
    .addSubcommand((s) => s
      .setName('send')
      .setDescription('Đăng bảng Pick Role vào kênh chỉ định')
      .addStringOption((o) => o.setName('ma-bang').setDescription('Mã bảng muốn đăng').setRequired(true).setAutocomplete(true).setMaxLength(40))
      .addChannelOption((o) => o.setName('kenh').setDescription('Kênh muốn đăng (bỏ trống = kênh hiện tại)').addChannelTypes(...TEXT_CHANNELS)))

    // 6. Xem danh sách bảng Pick Role
    .addSubcommand((s) => s
      .setName('list')
      .setDescription('Xem danh sách toàn bộ bảng Pick Role đã tạo trong server'))

    // 7. Xoá bảng Pick Role
    .addSubcommand((s) => s
      .setName('delete')
      .setDescription('Xoá vĩnh viễn một bảng Pick Role')
      .addStringOption((o) => o.setName('ma-bang').setDescription('Mã bảng cần xoá').setRequired(true).setAutocomplete(true).setMaxLength(40)))

    // 8. Preset 1 chạm: †・KHẾ ƯỚC TỘI LỖI (Thất Đại Tội)
    .addSubcommand((s) => s
      .setName('sins')
      .setDescription('Đăng nhanh bảng Pick Role mẫu "†・KHẾ ƯỚC TỘI LỖI" (7 Đại Tội chuẩn GZW)')
      .addChannelOption((o) => o.setName('kenh').setDescription('Kênh đăng bảng (bỏ trống = kênh hiện tại)').addChannelTypes(...TEXT_CHANNELS))
      .addStringOption((o) => o.setName('che-do').setDescription('Chế độ chọn (mặc định: Chỉ chọn 1 Đại Tội)').addChoices(...MODE_CHOICES))
      .addBooleanOption((o) => o.setName('tu-tao-role').setDescription('Tự động tạo Role nào còn thiếu trong 7 Đại Tội? (mặc định: Không)')))

    // 9. Tạo nhanh bảng Pick Role 1 lệnh (tối đa 5 role)
    .addSubcommand((s) => s
      .setName('quick')
      .setDescription('Tạo & đăng nhanh 1 bảng Pick Role ngay lập tức (tối đa 5 role)')
      .addStringOption((o) => o.setName('tieu-de').setDescription('Tiêu đề bảng').setRequired(true).setMaxLength(120))
      .addRoleOption((o) => o.setName('role1').setDescription('Role 1').setRequired(true))
      .addRoleOption((o) => o.setName('role2').setDescription('Role 2'))
      .addRoleOption((o) => o.setName('role3').setDescription('Role 3'))
      .addRoleOption((o) => o.setName('role4').setDescription('Role 4'))
      .addRoleOption((o) => o.setName('role5').setDescription('Role 5'))
      .addStringOption((o) => o.setName('che-do').setDescription('Chế độ chọn role').addChoices(...MODE_CHOICES))
      .addBooleanOption((o) => o.setName('nut-go-role').setDescription('Hiển thị nút đỏ gỡ role? (mặc định: Có)'))),

  async autocomplete(interaction) {
    const focused = interaction.options.getFocused(true);
    if (focused.name !== 'ma-bang') return;
    const q = String(focused.value || '').trim().toLowerCase();
    const panels = pickRole.listPanels(interaction.guildId);
    const matched = panels
      .filter((p) => !q || p.panelKey.includes(q) || p.title.toLowerCase().includes(q))
      .slice(0, 25)
      .map((p) => ({
        name: `${p.panelKey} — ${p.title.slice(0, 55)} (${p.itemCount} role)`,
        value: p.panelKey
      }));
    await interaction.respond(matched).catch(() => {});
  },

  async execute(interaction, client) {
    const sub = interaction.options.getSubcommand();
    const guild = interaction.guild;
    const guildId = interaction.guildId;

    // ==================== /reactionrole create ====================
    if (sub === 'create') {
      const rawKey = interaction.options.getString('ma-bang', true);
      const panelKey = pickRole.normalizePanelKey(rawKey);
      if (!panelKey) {
        return interaction.reply({ content: '❌ Mã bảng không hợp lệ (chỉ dùng chữ cái, số, dấu `-` hoặc `_`).', flags: MessageFlags.Ephemeral });
      }
      const title = interaction.options.getString('tieu-de', true);
      const description = interaction.options.getString('mo-ta') || '';
      const mode = interaction.options.getString('che-do') || 'multi';
      const color = interaction.options.getString('mau') || '#8b5cf6';
      const footer = interaction.options.getString('footer') || '';
      const imageUrl = interaction.options.getString('anh') || null;
      const showRemoveBtn = interaction.options.getBoolean('nut-go-role') ?? true;

      const panel = pickRole.upsertPanel(guildId, {
        panelKey,
        title,
        description,
        mode,
        color,
        footer,
        imageUrl: pickRole.isSafeHttpUrl(imageUrl) ? imageUrl : null,
        showRemoveBtn,
        createdBy: interaction.user.id
      });

      safety.audit(guildId, interaction.user.id, 'pickrole.create', panel.panelKey, panel.title);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'Pick Role Studio',
          title: '✅ Đã Tạo Bảng Pick Role Thành Công',
          description: [
            `• **Mã bảng:** \`${panel.panelKey}\``,
            `• **Tiêu đề:** ${panel.title}`,
            `• **Chế độ:** ${panel.mode === 'single' ? 'Chỉ chọn 1 role (tự đổi)' : 'Chọn nhiều role'}`,
            `• **Nút đỏ gỡ role:** ${panel.showRemoveBtn ? '🟢 Bật' : '⚪ Tắt'}`,
            '',
            '📌 **Bước tiếp theo:**',
            `1. Dùng \`/reactionrole add-role ma-bang:${panel.panelKey} role:@Role\` để thêm từng nút vai trò (tối đa ${pickRole.MAX_ROLES_PER_PANEL} role).`,
            `2. Dùng \`/reactionrole send ma-bang:${panel.panelKey}\` để đăng bảng đẹp mắt vào kênh!`
          ].join('\n')
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    // ==================== /reactionrole add-role ====================
    if (sub === 'add-role') {
      const panelKey = interaction.options.getString('ma-bang', true);
      const panel = pickRole.getPanelByKey(guildId, panelKey);
      if (!panel) {
        return interaction.reply({ content: `❌ Không tìm thấy bảng \`${panelKey}\`. Hãy tạo trước bằng \`/reactionrole create\`.`, flags: MessageFlags.Ephemeral });
      }
      const role = interaction.options.getRole('role', true);
      const err = pickRole.validateSelectableRole(guild, interaction.member, role);
      if (err) return interaction.reply({ content: err, flags: MessageFlags.Ephemeral });

      const label = interaction.options.getString('nhan') || role.name;
      const emoji = interaction.options.getString('emoji') || '';
      const style = interaction.options.getString('mau-nut') || 'Primary';
      const description = interaction.options.getString('mo-ta') || '';

      try {
        const items = pickRole.upsertPanelItem(guildId, panel.id, {
          roleId: role.id,
          label,
          emoji,
          style,
          description
        });
        const refreshed = await refreshPostedPanel(client, guild, panel);
        safety.audit(guildId, interaction.user.id, 'pickrole.addRole', panel.panelKey, role.id);

        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'Pick Role Studio',
            title: '✅ Đã Thêm Vai Trò Vào Bảng',
            description: [
              `• **Bảng:** \`${panel.panelKey}\` (${items.length}/${pickRole.MAX_ROLES_PER_PANEL} role)`,
              `• **Vai trò:** <@&${role.id}>`,
              `• **Nhãn nút:** \`${label}\` · **Màu:** \`${style}\``,
              emoji ? `• **Emoji:** ${pickRole.resolveEmojiInput(guild, emoji).display || emoji}` : null,
              refreshed ? '🔄 *Đã tự động cập nhật lại bảng đang hiển thị trên kênh!*' : `💡 Khi thêm đủ role, chạy \`/reactionrole send ma-bang:${panel.panelKey}\` để đăng bảng.`
            ].filter(Boolean).join('\n')
          })],
          allowedMentions: { parse: [] },
          flags: MessageFlags.Ephemeral
        });
      } catch (e) {
        return interaction.reply({ content: `❌ ${e.message}`, flags: MessageFlags.Ephemeral });
      }
    }

    // ==================== /reactionrole remove-role ====================
    if (sub === 'remove-role') {
      const panelKey = interaction.options.getString('ma-bang', true);
      const panel = pickRole.getPanelByKey(guildId, panelKey);
      if (!panel) {
        return interaction.reply({ content: `❌ Không tìm thấy bảng \`${panelKey}\`.`, flags: MessageFlags.Ephemeral });
      }
      const role = interaction.options.getRole('role', true);
      const ok = pickRole.removePanelItem(panel.id, role.id);
      if (!ok) {
        return interaction.reply({ content: `⚠️ Role **${role.name}** không nằm trong bảng \`${panel.panelKey}\`.`, flags: MessageFlags.Ephemeral });
      }
      const refreshed = await refreshPostedPanel(client, guild, panel);
      safety.audit(guildId, interaction.user.id, 'pickrole.removeRole', panel.panelKey, role.id);
      return interaction.reply({
        content: `✅ Đã gỡ **${role.name}** khỏi bảng \`${panel.panelKey}\`.${refreshed ? ' (Đã cập nhật lại tin nhắn trên kênh)' : ''}`,
        flags: MessageFlags.Ephemeral
      });
    }

    // ==================== /reactionrole edit ====================
    if (sub === 'edit') {
      const panelKey = interaction.options.getString('ma-bang', true);
      const existing = pickRole.getPanelByKey(guildId, panelKey);
      if (!existing) {
        return interaction.reply({ content: `❌ Không tìm thấy bảng \`${panelKey}\`.`, flags: MessageFlags.Ephemeral });
      }
      const rawImg = interaction.options.getString('anh');
      const patch = {
        panelKey: existing.panelKey,
        title: interaction.options.getString('tieu-de') ?? existing.title,
        description: interaction.options.getString('mo-ta') ?? existing.description,
        mode: interaction.options.getString('che-do') ?? existing.mode,
        color: interaction.options.getString('mau') ?? existing.color,
        footer: interaction.options.getString('footer') ?? existing.footer,
        showRemoveBtn: interaction.options.getBoolean('nut-go-role') ?? Boolean(existing.showRemoveBtn),
        imageUrl: rawImg === null ? existing.imageUrl : (rawImg.toLowerCase() === 'off' ? null : (pickRole.isSafeHttpUrl(rawImg) ? rawImg : existing.imageUrl))
      };
      const updated = pickRole.upsertPanel(guildId, patch);
      const refreshed = await refreshPostedPanel(client, guild, updated);
      return interaction.reply({
        content: `✅ Đã cập nhật bảng \`${updated.panelKey}\`.${refreshed ? ' 🔄 Tin nhắn trên kênh đã được làm mới tự động!' : ''}`,
        flags: MessageFlags.Ephemeral
      });
    }

    // ==================== /reactionrole send ====================
    if (sub === 'send') {
      const panelKey = interaction.options.getString('ma-bang', true);
      const panel = pickRole.getPanelByKey(guildId, panelKey);
      if (!panel) {
        return interaction.reply({ content: `❌ Không tìm thấy bảng \`${panelKey}\`.`, flags: MessageFlags.Ephemeral });
      }
      const items = pickRole.getPanelItems(panel.id);
      if (!items.length) {
        return interaction.reply({ content: `⚠️ Bảng \`${panel.panelKey}\` chưa có vai trò nào. Hãy dùng \`/reactionrole add-role ma-bang:${panel.panelKey}\` trước.`, flags: MessageFlags.Ephemeral });
      }
      const targetChannel = interaction.options.getChannel('kenh') || interaction.channel;
      const msg = await targetChannel.send(pickRole.buildPickRolePayload(client, guild, panel, items));
      pickRole.setPanelMessage(panel.id, targetChannel.id, msg.id);
      safety.audit(guildId, interaction.user.id, 'pickrole.send', panel.panelKey, `${targetChannel.id}/${msg.id}`);

      return interaction.reply({
        content: `✅ Đã đăng bảng Pick Role **${panel.title}** tại ${targetChannel}!`,
        flags: MessageFlags.Ephemeral
      });
    }

    // ==================== /reactionrole list ====================
    if (sub === 'list') {
      const panels = pickRole.listPanels(guildId);
      if (!panels.length) {
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.info,
            section: 'Pick Role Studio',
            title: '📋 Chưa Có Bảng Pick Role Nào',
            description: 'Dùng `/reactionrole create` để tự thiết kế bảng nhận vai trò, hoặc `/reactionrole sins` để đăng ngay mẫu **Thất Đại Tội**!'
          })],
          flags: MessageFlags.Ephemeral
        });
      }
      const lines = panels.slice(0, 20).map((p, idx) => {
        const modeTxt = p.mode === 'single' ? '1 role' : 'nhiều role';
        const link = p.channelId && p.messageId
          ? `[Xem bảng](https://discord.com/channels/${guildId}/${p.channelId}/${p.messageId})`
          : '*chưa đăng*';
        return `**${idx + 1}.** \`${p.panelKey}\` — **${p.title}** • \`${p.itemCount} role\` • \`${modeTxt}\` • ${link}`;
      });
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: 'Pick Role Studio',
          title: `📋 Danh Sách Bảng Pick Role (${panels.length})`,
          description: lines.join('\n')
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    // ==================== /reactionrole delete ====================
    if (sub === 'delete') {
      const panelKey = interaction.options.getString('ma-bang', true);
      const removed = pickRole.deletePanel(guildId, panelKey);
      if (!removed) {
        return interaction.reply({ content: `❌ Không tìm thấy bảng \`${panelKey}\`.`, flags: MessageFlags.Ephemeral });
      }
      safety.audit(guildId, interaction.user.id, 'pickrole.delete', removed.panelKey, removed.title);
      return interaction.reply({ content: `🗑️ Đã xoá bảng Pick Role \`${removed.panelKey}\` (**${removed.title}**).`, flags: MessageFlags.Ephemeral });
    }

    // ==================== /reactionrole sins (Preset Thất Đại Tội) ====================
    if (sub === 'sins') {
      const targetChannel = interaction.options.getChannel('kenh') || interaction.channel;
      const mode = interaction.options.getString('che-do') || 'single';
      const autoCreate = interaction.options.getBoolean('tu-tao-role') ?? false;

      await guild.roles.fetch().catch(() => {});
      await guild.emojis.fetch().catch(() => {});

      const resolvedEntries = [];
      const missingRoles = [];

      for (const sin of pickRole.SEVEN_SINS_PRESET) {
        let role = pickRole.findMatchingRole(guild, sin.roleName, sin.key);
        if (!role && autoCreate) {
          role = await guild.roles.create({
            name: sin.roleName,
            color: sin.color,
            reason: 'GZW PickRole Thất Đại Tội preset'
          }).catch(() => null);
        }
        if (!role) {
          missingRoles.push(sin.roleName);
          continue;
        }
        const safetyErr = pickRole.validateSelectableRole(guild, interaction.member, role);
        if (safetyErr) {
          return interaction.reply({ content: safetyErr, flags: MessageFlags.Ephemeral });
        }
        const emojiRes = pickRole.resolveEmojiInput(guild, `:${sin.emojiName}:`);
        resolvedEntries.push({
          role,
          label: sin.shortLabel,
          emoji: emojiRes.display || sin.fallbackEmoji,
          style: sin.style,
          description: sin.desc
        });
      }

      if (!resolvedEntries.length) {
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.warning,
            section: 'Khế Ước Tội Lỗi',
            title: '⚠️ Chưa Tìm Thấy Role Thất Đại Tội Trong Server',
            description: [
              'Bot không tìm thấy các role sau trong server:',
              missingRoles.map((n) => `• \`${n}\``).join('\n'),
              '',
              '💡 **Gợi ý:** Chạy lại lệnh với tuỳ chọn **`tu-tao-role: True`** để bot tự động tạo đủ 7 Role đúng màu cho bạn!'
            ].join('\n')
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      const panel = pickRole.upsertPanel(guildId, {
        panelKey: 'that-dai-toi',
        title: '†・KHẾ ƯỚC TỘI LỖI !',
        description: '> *Chọn **Đại Tội** và khẳng định bản ngã của chính mình tại GZW Community.*',
        mode,
        color: '#dc2626',
        footer: `${guild.name} • Bấm nút Đại Tội bên dưới để ký khế ước • HQMT • GZW Team`,
        showRemoveBtn: true,
        removeLabel: 'Gỡ Đại Tội đã chọn',
        createdBy: interaction.user.id
      });

      // Làm mới danh sách 7 role trong preset
      db.prepare('DELETE FROM pickrole_items WHERE panelId = ?').run(panel.id);
      for (const entry of resolvedEntries) {
        pickRole.upsertPanelItem(guildId, panel.id, {
          roleId: entry.role.id,
          label: entry.label,
          emoji: entry.emoji,
          style: entry.style,
          description: entry.description
        });
      }

      const items = pickRole.getPanelItems(panel.id);
      const msg = await targetChannel.send(pickRole.buildPickRolePayload(client, guild, panel, items));
      pickRole.setPanelMessage(panel.id, targetChannel.id, msg.id);
      safety.audit(guildId, interaction.user.id, 'pickrole.sins', panel.panelKey, `${targetChannel.id}/${msg.id}`);

      const warnText = missingRoles.length
        ? `\n⚠️ *Role chưa có trong server (bỏ qua):* ${missingRoles.map((n) => `\`${n}\``).join(', ')}`
        : '';

      return interaction.reply({
        content: `✅ Đã đăng bảng **†・KHẾ ƯỚC TỘI LỖI** (${items.length}/7 Đại Tội) tại ${targetChannel}!${warnText}\n💡 Bạn có thể chỉnh sửa thêm bất kỳ lúc nào qua \`/reactionrole edit ma-bang:that-dai-toi\`.`,
        flags: MessageFlags.Ephemeral
      });
    }

    // ==================== /reactionrole quick ====================
    const roles = [1, 2, 3, 4, 5].map((i) => interaction.options.getRole(`role${i}`)).filter(Boolean);
    const seen = new Set();
    const uniqueRoles = roles.filter((r) => {
      if (seen.has(r.id)) return false;
      seen.add(r.id);
      return true;
    });

    for (const r of uniqueRoles) {
      const err = pickRole.validateSelectableRole(guild, interaction.member, r);
      if (err) return interaction.reply({ content: err, flags: MessageFlags.Ephemeral });
    }

    const title = interaction.options.getString('tieu-de', true);
    const mode = interaction.options.getString('che-do') || 'multi';
    const showRemoveBtn = interaction.options.getBoolean('nut-go-role') ?? true;
    const panelKey = pickRole.normalizePanelKey(`quick-${Date.now().toString(36)}`);

    const panel = pickRole.upsertPanel(guildId, {
      panelKey,
      title,
      mode,
      color: '#8b5cf6',
      showRemoveBtn,
      createdBy: interaction.user.id
    });
    for (const r of uniqueRoles) {
      pickRole.upsertPanelItem(guildId, panel.id, {
        roleId: r.id,
        label: r.name,
        style: 'Primary'
      });
    }

    const items = pickRole.getPanelItems(panel.id);
    const msg = await interaction.channel.send(pickRole.buildPickRolePayload(client, guild, panel, items));
    pickRole.setPanelMessage(panel.id, interaction.channelId, msg.id);
    safety.audit(guildId, interaction.user.id, 'reactionrole.quick', msg.id, uniqueRoles.map((r) => r.id).join(','));

    return interaction.reply({
      content: `✅ Đã tạo & đăng bảng Pick Role **${title}** (mã bảng: \`${panel.panelKey}\`). Bạn có thể thêm role hoặc sửa emoji sau bằng \`/reactionrole add-role\`.`,
      flags: MessageFlags.Ephemeral
    });
  }
};
