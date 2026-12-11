'use strict';

const {
  ActionRowBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  UserSelectMenuBuilder,
  StringSelectMenuBuilder,
  PermissionFlagsBits,
  MessageFlags
} = require('discord.js');
const tempVoice = require('../services/tempVoice');
const { GZW_COLORS, gzwEmbed } = require('../services/theme');
const { isSuper } = require('../services/superAdmin');

function isManagerOrOwner(interaction, record) {
  if (!record) return false;
  if (record.ownerId === interaction.user.id) return true;
  if (isSuper(interaction.user.id)) return true;
  if (interaction.guild?.ownerId === interaction.user.id) return true;
  return Boolean(
    interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
    || interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)
  );
}

function ephemeralEmbed(client, color, description, title = null) {
  return {
    embeds: [gzwEmbed(client, {
      color,
      section: 'TempVoice • Điều Khiển Phòng',
      title,
      description
    })],
    flags: MessageFlags.Ephemeral
  };
}

async function resolveActiveContext(interaction, explicitChannelId = null) {
  const guild = interaction.guild;
  if (!guild) return { error: '❌ Lệnh này chỉ dùng được trong máy chủ.' };

  const member = interaction.member;
  const targetChannelId = explicitChannelId || member?.voice?.channelId || null;
  if (!targetChannelId) {
    return { error: '🎙️ Bạn cần **vào phòng voice tạm thời** của mình trước khi bấm nút điều khiển!' };
  }

  const record = tempVoice.getTempChannel(targetChannelId);
  if (!record || record.guildId !== guild.id) {
    return { error: '⚠️ Kênh voice hiện tại **không phải phòng tạm thời** của GZW TempVoice.' };
  }

  const channel = guild.channels.cache.get(targetChannelId)
    || await guild.channels.fetch(targetChannelId).catch(() => null);
  if (!channel) {
    tempVoice.deleteTempChannelRecord(targetChannelId);
    return { error: '⚠️ Phòng voice này không còn tồn tại.' };
  }

  return { guild, member, channel, record };
}

/**
 * Thực thi 1 hành động điều khiển phòng (dùng chung cho nút trên /voice interface và 2 dropdown trong thẻ Welcome của Voice Text Chat).
 */
async function executeControlAction(interaction, client, action, explicitChannelId = null) {
  const ctx = await resolveActiveContext(interaction, explicitChannelId);
  if (ctx.error) {
    return interaction.reply(ephemeralEmbed(client, GZW_COLORS.warning, ctx.error));
  }
  const { guild, channel, record } = ctx;

  // Thông tin: ai cũng xem được
  if (action === 'info') {
    const embed = tempVoice.buildRoomInfoEmbed(client, guild, channel, record);
    return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  }

  // Kiểm tra Toggle (map lock_on/lock_off -> lock, hide_on/hide_off -> hide)
  const toggleKey = (action === 'lock_on' || action === 'lock_off')
    ? 'lock'
    : (action === 'hide_on' || action === 'hide_off')
      ? 'hide'
      : action;

  if (tempVoice.TOGGLE_FEATURES[toggleKey] && !tempVoice.isFeatureEnabled(guild.id, toggleKey)) {
    const meta = tempVoice.TOGGLE_FEATURES[toggleKey];
    return interaction.reply(
      ephemeralEmbed(client, GZW_COLORS.warning, `🔒 Tính năng **${meta.label}** hiện đang bị Quản trị viên tắt trên máy chủ này.`)
    );
  }

  // Claim: không cần là chủ cũ
  if (action === 'claim') {
    if (record.ownerId === interaction.user.id) {
      return interaction.reply(ephemeralEmbed(client, GZW_COLORS.info, '👑 Bạn đã là chủ phòng của kênh này rồi!'));
    }
    if (channel.members.has(record.ownerId)) {
      return interaction.reply(
        ephemeralEmbed(client, GZW_COLORS.warning, `👑 Chủ phòng hiện tại (<@${record.ownerId}>) vẫn đang ở trong phòng, không thể nhận quyền.`)
      );
    }
    record.ownerId = interaction.user.id;
    tempVoice.saveTempChannel(record);
    await channel.permissionOverwrites.edit(interaction.user.id, {
      ViewChannel: true, Connect: true, Speak: true, Stream: true, UseVAD: true, SendMessages: true
    }).catch(() => {});
    return interaction.reply(
      ephemeralEmbed(client, GZW_COLORS.success, `👑 Bạn đã nhận quyền **Chủ phòng** của <#${channel.id}> thành công!`)
    );
  }

  // LFM: bất kỳ thành viên nào đang trong phòng cũng có thể mở modal đăng LFM
  if (action === 'lfm') {
    if (!channel.members.has(interaction.user.id) && !isManagerOrOwner(interaction, record)) {
      return interaction.reply(ephemeralEmbed(client, GZW_COLORS.warning, '🎙️ Bạn cần ở trong phòng này để đăng tin tìm đồng đội (LFM).'));
    }
    const modal = new ModalBuilder()
      .setCustomId(`voice:modal:lfm:${channel.id}`)
      .setTitle('📢 Đăng Tin Tìm Đồng Đội (LFM)');
    const input = new TextInputBuilder()
      .setCustomId('lfm_message')
      .setLabel('Lời rủ / Tên game (để trống nếu dùng mặc định)')
      .setStyle(TextInputStyle.Paragraph)
      .setRequired(false)
      .setMaxLength(250)
      .setPlaceholder('VD: Thiếu 2 slot Valorant rank Vàng-Bạch Kim, vui vẻ không toxic!');
    modal.addComponents(new ActionRowBuilder().addComponents(input));
    return interaction.showModal(modal);
  }

  // Các nút quản lý khác: yêu cầu là chủ phòng hoặc QTV
  if (!isManagerOrOwner(interaction, record)) {
    return interaction.reply(
      ephemeralEmbed(client, GZW_COLORS.danger, `❌ Chỉ chủ phòng (<@${record.ownerId}>) hoặc Quản trị viên mới có thể thực hiện thao tác này.`)
    );
  }

  if (action === 'rename') {
    const modal = new ModalBuilder()
      .setCustomId(`voice:modal:rename:${channel.id}`)
      .setTitle('✏️ Đổi Tên Phòng Voice');
    const input = new TextInputBuilder()
      .setCustomId('room_name')
      .setLabel('Tên phòng mới (1–100 ký tự)')
      .setStyle(TextInputStyle.Short)
      .setRequired(true)
      .setMinLength(1)
      .setMaxLength(100)
      .setValue(channel.name.slice(0, 100));
    modal.addComponents(new ActionRowBuilder().addComponents(input));
    return interaction.showModal(modal);
  }

  if (action === 'limit') {
    const modal = new ModalBuilder()
      .setCustomId(`voice:modal:limit:${channel.id}`)
      .setTitle('👥 Đặt Giới Hạn Thành Viên');
    const input = new TextInputBuilder()
      .setCustomId('user_limit')
      .setLabel('Số lượng tối đa (0 = không giới hạn, 1–99)')
      .setStyle(TextInputStyle.Short)
      .setRequired(true)
      .setMinLength(1)
      .setMaxLength(2)
      .setValue(String(channel.userLimit || 0));
    modal.addComponents(new ActionRowBuilder().addComponents(input));
    return interaction.showModal(modal);
  }

  if (action === 'lock' || action === 'lock_on' || action === 'lock_off') {
    const nextLocked = action === 'lock' ? !record.isLocked : action === 'lock_on';
    await channel.permissionOverwrites.edit(guild.id, { Connect: nextLocked ? false : null });
    record.isLocked = nextLocked;
    tempVoice.saveTempChannel(record);
    return interaction.reply(
      ephemeralEmbed(
        client,
        nextLocked ? GZW_COLORS.warning : GZW_COLORS.success,
        nextLocked
          ? `🔒 Đã **KHOÁ** phòng <#${channel.id}>. Người ngoài không thể tự vào (trừ người được **Cho phép**).`
          : `🔓 Đã **MỞ KHOÁ** phòng <#${channel.id}>. Mọi người có thể tham gia bình thường.`
      )
    );
  }

  if (action === 'hide' || action === 'hide_on' || action === 'hide_off') {
    const nextHidden = action === 'hide' ? !record.isHidden : action === 'hide_on';
    await channel.permissionOverwrites.edit(guild.id, { ViewChannel: nextHidden ? false : null });
    record.isHidden = nextHidden;
    tempVoice.saveTempChannel(record);
    return interaction.reply(
      ephemeralEmbed(
        client,
        nextHidden ? GZW_COLORS.warning : GZW_COLORS.success,
        nextHidden
          ? `🙈 Đã **ẨN** phòng <#${channel.id}> khỏi \`@everyone\`.`
          : `👁️ Đã **HIỆN** phòng <#${channel.id}> công khai trở lại.`
      )
    );
  }

  if (action === 'bitrate') {
    const maxKbps = Math.round((guild.maximumBitrate || 96000) / 1000);
    const presets = [32, 64, 96, 128, 256, 384].filter((k) => k <= maxKbps);
    if (!presets.includes(maxKbps)) presets.push(maxKbps);
    const curKbps = Math.round((channel.bitrate || 64000) / 1000);

    const menu = new StringSelectMenuBuilder()
      .setCustomId(`voice:sel:bitrate:${channel.id}`)
      .setPlaceholder(`🎧 Chọn chất lượng âm thanh (hiện tại: ${curKbps} kbps)`)
      .addOptions(presets.map((k) => ({
        label: `${k} kbps`,
        value: String(k),
        description: k <= 64 ? 'Tiết kiệm băng thông' : k <= 128 ? 'Chất lượng tiêu chuẩn / cao' : 'Âm thanh siêu nét (Server Boost)',
        default: k === curKbps
      })));

    return interaction.reply({
      ...ephemeralEmbed(client, GZW_COLORS.primary, `🎧 Chọn mức **Bitrate** cho <#${channel.id}> (tối đa server: \`${maxKbps} kbps\`).`),
      components: [new ActionRowBuilder().addComponents(menu)]
    });
  }

  if (action === 'region') {
    const curRegion = channel.rtcRegion || 'auto';
    const menu = new StringSelectMenuBuilder()
      .setCustomId(`voice:sel:region:${channel.id}`)
      .setPlaceholder('🌍 Chọn máy chủ vùng âm thanh RTC...')
      .addOptions(tempVoice.RTC_REGIONS.map((r) => ({
        label: r.label,
        value: r.value,
        emoji: r.emoji,
        description: r.desc,
        default: r.value === curRegion
      })));

    return interaction.reply({
      ...ephemeralEmbed(client, GZW_COLORS.primary, `🌍 Chọn **Vùng máy chủ RTC** cho <#${channel.id}>.`),
      components: [new ActionRowBuilder().addComponents(menu)]
    });
  }

  if (['permit', 'reject', 'invite', 'kick', 'transfer'].includes(action)) {
    const promptMap = {
      permit:   { placeholder: '✅ Chọn thành viên được phép vào phòng...', desc: `✅ Chọn thành viên bạn muốn **cấp quyền xem & vào** <#${channel.id}>.`, max: 5 },
      reject:   { placeholder: '🚫 Chọn thành viên muốn chặn khỏi phòng...', desc: `🚫 Chọn thành viên bạn muốn **chặn & ngắt kết nối** khỏi <#${channel.id}>.`, max: 5 },
      invite:   { placeholder: '✉️ Chọn thành viên muốn mời vào phòng...', desc: `✉️ Chọn thành viên bạn muốn **tự cấp quyền & gửi lời mời** vào <#${channel.id}>.`, max: 5 },
      kick:     { placeholder: '👢 Chọn thành viên muốn đuổi khỏi phòng...', desc: `👢 Chọn thành viên đang ở trong <#${channel.id}> để **đuổi ra ngoài**.`, max: 5 },
      transfer: { placeholder: '🔄 Chọn chủ phòng mới...', desc: `🔄 Chọn 1 thành viên đang ở trong <#${channel.id}> để **chuyển quyền chủ phòng**.`, max: 1 }
    };
    const meta = promptMap[action];
    const menu = new UserSelectMenuBuilder()
      .setCustomId(`voice:sel:${action}:${channel.id}`)
      .setPlaceholder(meta.placeholder)
      .setMinValues(1)
      .setMaxValues(meta.max);

    return interaction.reply({
      ...ephemeralEmbed(client, GZW_COLORS.primary, meta.desc),
      components: [new ActionRowBuilder().addComponents(menu)]
    });
  }

  if (action === 'delete') {
    await interaction.reply(
      ephemeralEmbed(client, GZW_COLORS.danger, `🗑️ Đang xoá phòng **${channel.name}**...`)
    );
    await tempVoice.destroyTempChannel(guild, record, `GZW TempVoice: ${interaction.user.tag} xoá thủ công`);
  }
}

module.exports = {
  name: 'interactionCreate',
  async execute(interaction, client) {
    if (!interaction.customId || !interaction.customId.startsWith('voice:')) return;
    if (!interaction.inGuild() || !interaction.guild) return;

    const parts = interaction.customId.split(':');
    const kind = parts[1]; // ui | vc | modal | sel
    const action = parts[2];

    try {
      // ==================== 1. BUTTONS ON /voice interface ====================
      if (interaction.isButton() && kind === 'ui') {
        return executeControlAction(interaction, client, action, null);
      }

      // ==================== 2. IN-VOICE WELCOME CARD CONTROLS ====================
      if (kind === 'vc') {
        const channelId = parts[3];

        // 2a. Dropdown Channel Settings & Channel Permissions
        if (interaction.isStringSelectMenu() && (action === 'settings' || action === 'perms')) {
          const picked = interaction.values?.[0];
          if (!picked) return;
          return executeControlAction(interaction, client, picked, channelId);
        }

        // 2b. Buttons: load_preset | save_preset | notifier
        if (interaction.isButton()) {
          const ctx = await resolveActiveContext(interaction, channelId);
          if (ctx.error) {
            return interaction.reply(ephemeralEmbed(client, GZW_COLORS.warning, ctx.error));
          }
          const { guild, channel, record } = ctx;
          if (!isManagerOrOwner(interaction, record)) {
            return interaction.reply(
              ephemeralEmbed(client, GZW_COLORS.danger, `❌ Chỉ chủ phòng (<@${record.ownerId}>) hoặc Quản trị viên mới có thể dùng nút này.`)
            );
          }

          if (action === 'save_preset') {
            const saved = tempVoice.saveUserProfile(guild.id, interaction.user.id, {
              roomName: channel.name,
              userLimit: channel.userLimit || 0,
              bitrate: channel.bitrate || tempVoice.DEFAULT_BITRATE,
              rtcRegion: channel.rtcRegion || null,
              isLocked: record.isLocked,
              isHidden: record.isHidden,
              notifierEnabled: record.notifierEnabled,
              joinMessage: record.joinMessage,
              leaveMessage: record.leaveMessage
            });
            return interaction.reply(
              ephemeralEmbed(
                client,
                GZW_COLORS.success,
                `💾 Đã lưu cấu hình phòng **${saved.roomName}** vào hồ sơ cá nhân! Lần sau tạo phòng chỉ cần bấm **⚙️ Tải cài đặt**.`
              )
            );
          }

          if (action === 'load_preset') {
            const prof = tempVoice.getUserProfile(guild.id, interaction.user.id);
            if (!prof) {
              return interaction.reply(
                ephemeralEmbed(client, GZW_COLORS.warning, '⚠️ Bạn chưa lưu hồ sơ nào. Hãy chỉnh phòng theo ý thích rồi bấm **💾 Lưu cài đặt** trước nhé!')
              );
            }
            const applied = await tempVoice.applyProfileToChannel(guild, channel, record, prof);
            return interaction.reply(
              ephemeralEmbed(
                client,
                GZW_COLORS.success,
                applied.length
                  ? `⚙️ Đã áp dụng hồ sơ cá nhân vào <#${channel.id}>:\n${applied.map((x) => `• ${x}`).join('\n')}`
                  : `✅ Phòng <#${channel.id}> đã khớp sẵn với hồ sơ cá nhân của bạn!`
              )
            );
          }

          if (action === 'notifier') {
            if (!tempVoice.isFeatureEnabled(guild.id, 'notifier')) {
              return interaction.reply(
                ephemeralEmbed(client, GZW_COLORS.warning, '🔒 Tính năng **Thông báo Vào / Ra** hiện đang bị Quản trị viên tắt.')
              );
            }
            const nextState = !record.notifierEnabled;
            record.notifierEnabled = nextState;
            tempVoice.saveTempChannel(record);
            tempVoice.saveUserProfile(guild.id, interaction.user.id, { notifierEnabled: nextState });

            // Cập nhật lại nút trên thẻ Welcome
            const refreshed = tempVoice.buildInVoiceWelcomePayload(client, guild, channel, record);
            await interaction.update(refreshed).catch(async () => {
              await interaction.reply(
                ephemeralEmbed(
                  client,
                  nextState ? GZW_COLORS.success : GZW_COLORS.warning,
                  `🔔 Thông báo người vào/rời phòng đã chuyển sang: ${nextState ? '🟢 **BẬT**' : '🔴 **TẮT**'}.`
                )
              );
            });
            return;
          }
        }
        return;
      }

      // ==================== 3. MODALS (rename / limit / lfm) ====================
      if (interaction.isModalSubmit() && kind === 'modal') {
        const channelId = parts[3];
        const ctx = await resolveActiveContext(interaction, channelId);
        if (ctx.error) {
          return interaction.reply(ephemeralEmbed(client, GZW_COLORS.warning, ctx.error));
        }
        const { guild, channel, record } = ctx;

        if (action === 'lfm') {
          const messageText = (interaction.fields.getTextInputValue('lfm_message') || '').trim();
          const invite = await channel.createInvite({ maxAge: 3600, maxUses: 0, reason: `GZW TempVoice LFM bởi ${interaction.user.tag}` }).catch(() => null);
          const inviteUrl = invite?.url || `https://discord.com/channels/${guild.id}/${channel.id}`;
          const payload = tempVoice.buildLfmPayload(client, guild, channel, record, interaction.member, messageText, inviteUrl);
          return interaction.reply(payload);
        }

        if (!isManagerOrOwner(interaction, record)) {
          return interaction.reply(ephemeralEmbed(client, GZW_COLORS.danger, '❌ Bạn không có quyền chỉnh sửa phòng này.'));
        }

        if (action === 'rename') {
          const newName = interaction.fields.getTextInputValue('room_name').trim().slice(0, 100);
          if (!newName) {
            return interaction.reply(ephemeralEmbed(client, GZW_COLORS.warning, '⚠️ Tên phòng không được để trống.'));
          }
          await channel.setName(newName, `GZW TempVoice: ${interaction.user.tag} đổi tên`);
          return interaction.reply(
            ephemeralEmbed(client, GZW_COLORS.success, `✏️ Đã đổi tên phòng thành **${newName}**!`)
          );
        }

        if (action === 'limit') {
          const raw = interaction.fields.getTextInputValue('user_limit').trim();
          const num = Number.parseInt(raw, 10);
          if (!Number.isFinite(num) || num < 0 || num > 99) {
            return interaction.reply(
              ephemeralEmbed(client, GZW_COLORS.warning, '⚠️ Vui lòng nhập số nguyên từ **0** (không giới hạn) đến **99**.')
            );
          }
          await channel.setUserLimit(num, `GZW TempVoice: ${interaction.user.tag} đặt giới hạn`);
          return interaction.reply(
            ephemeralEmbed(
              client,
              GZW_COLORS.success,
              num === 0
                ? `👥 Đã bỏ giới hạn thành viên cho <#${channel.id}> (**Không giới hạn**).`
                : `👥 Đã đặt giới hạn phòng <#${channel.id}> là **${num} thành viên**.`
            )
          );
        }
        return;
      }

      // ==================== 4. SELECT MENUS ====================
      if ((interaction.isStringSelectMenu() || interaction.isUserSelectMenu()) && kind === 'sel') {
        const channelId = parts[3];
        const ctx = await resolveActiveContext(interaction, channelId);
        if (ctx.error) {
          return interaction.update({ ...ephemeralEmbed(client, GZW_COLORS.warning, ctx.error), components: [] });
        }
        const { guild, channel, record } = ctx;
        if (!isManagerOrOwner(interaction, record)) {
          return interaction.update({ ...ephemeralEmbed(client, GZW_COLORS.danger, '❌ Bạn không có quyền chỉnh sửa phòng này.'), components: [] });
        }

        if (action === 'bitrate' && interaction.isStringSelectMenu()) {
          const kbps = Number.parseInt(interaction.values[0], 10);
          const bps = tempVoice.clampBitrate(guild, kbps * 1000);
          await channel.setBitrate(bps, `GZW TempVoice: ${interaction.user.tag} đổi bitrate`);
          return interaction.update({
            embeds: [gzwEmbed(client, {
              color: GZW_COLORS.success,
              section: 'TempVoice • Bitrate',
              description: `🎧 Đã đặt chất lượng âm thanh phòng <#${channel.id}> thành **\`${Math.round(bps / 1000)} kbps\`**.`
            })],
            components: []
          });
        }

        if (action === 'region' && interaction.isStringSelectMenu()) {
          const val = interaction.values[0];
          const rtcRegion = val === 'auto' ? null : val;
          await channel.setRTCRegion(rtcRegion, `GZW TempVoice: ${interaction.user.tag} đổi vùng RTC`);
          const found = tempVoice.RTC_REGIONS.find((r) => r.value === val);
          return interaction.update({
            embeds: [gzwEmbed(client, {
              color: GZW_COLORS.success,
              section: 'TempVoice • Vùng RTC',
              description: `🌍 Đã chuyển máy chủ vùng của <#${channel.id}> sang **${found ? `${found.emoji} ${found.label}` : val}**.`
            })],
            components: []
          });
        }

        if (action === 'permit' && interaction.isUserSelectMenu()) {
          const targetIds = interaction.values.filter((id) => id !== client.user?.id);
          const permitted = new Set(record.permitted);
          const rejected = new Set(record.rejected);
          for (const uid of targetIds) {
            await channel.permissionOverwrites.edit(uid, { ViewChannel: true, Connect: true }).catch(() => {});
            permitted.add(uid);
            rejected.delete(uid);
          }
          record.permitted = [...permitted];
          record.rejected = [...rejected];
          tempVoice.saveTempChannel(record);
          return interaction.update({
            embeds: [gzwEmbed(client, {
              color: GZW_COLORS.success,
              section: 'TempVoice • Cấp Quyền',
              description: `✅ Đã cho phép ${targetIds.map((id) => `<@${id}>`).join(', ')} xem & vào <#${channel.id}>.`
            })],
            components: []
          });
        }

        if (action === 'invite' && interaction.isUserSelectMenu()) {
          const targetIds = interaction.values.filter((id) => id !== client.user?.id);
          const permitted = new Set(record.permitted);
          const invite = await channel.createInvite({ maxAge: 3600, maxUses: 10, reason: `GZW TempVoice invite bởi ${interaction.user.tag}` }).catch(() => null);
          const link = invite?.url || `https://discord.com/channels/${guild.id}/${channel.id}`;

          let dmOk = 0;
          for (const uid of targetIds) {
            await channel.permissionOverwrites.edit(uid, { ViewChannel: true, Connect: true }).catch(() => {});
            permitted.add(uid);
            const u = client.users.cache.get(uid) || await client.users.fetch(uid).catch(() => null);
            if (u && !u.bot) {
              const dmEmbed = gzwEmbed(client, {
                color: GZW_COLORS.primary,
                section: 'TempVoice • Lời Mời Vào Phòng',
                title: `✉️ ${interaction.user.username} mời bạn vào phòng Voice!`,
                description: [
                  `🏠 **Máy chủ:** ${guild.name}`,
                  `🔊 **Phòng:** **${channel.name}** (<#${channel.id}>)`,
                  '',
                  `🔗 **Link tham gia nhanh:** ${link}`
                ].join('\n'),
                footer: 'GZW TempVoice • Bạn đã được tự động cấp quyền vào phòng này'
              });
              const sent = await u.send({ embeds: [dmEmbed] }).then(() => true).catch(() => false);
              if (sent) dmOk += 1;
            }
          }
          record.permitted = [...permitted];
          tempVoice.saveTempChannel(record);

          return interaction.update({
            embeds: [gzwEmbed(client, {
              color: GZW_COLORS.success,
              section: 'TempVoice • Đã Mời Thành Viên',
              description: `✉️ Đã cấp quyền cho ${targetIds.map((id) => `<@${id}>`).join(', ')} và gửi DM thành công **${dmOk}/${targetIds.length}** người.\n🔗 Link phòng: ${link}`
            })],
            components: []
          });
        }

        if (action === 'reject' && interaction.isUserSelectMenu()) {
          const targetIds = interaction.values.filter((id) => id !== record.ownerId && id !== client.user?.id);
          if (targetIds.length === 0) {
            return interaction.update({
              embeds: [gzwEmbed(client, {
                color: GZW_COLORS.warning,
                section: 'TempVoice • Chặn Thành Viên',
                description: '⚠️ Không thể tự chặn chủ phòng hoặc bot.'
              })],
              components: []
            });
          }
          const permitted = new Set(record.permitted);
          const rejected = new Set(record.rejected);
          for (const uid of targetIds) {
            await channel.permissionOverwrites.edit(uid, { Connect: false }).catch(() => {});
            permitted.delete(uid);
            rejected.add(uid);
            const targetMember = channel.members.get(uid);
            if (targetMember) {
              await targetMember.voice.disconnect(`GZW TempVoice: bị chặn bởi ${interaction.user.tag}`).catch(() => {});
            }
          }
          record.permitted = [...permitted];
          record.rejected = [...rejected];
          tempVoice.saveTempChannel(record);
          return interaction.update({
            embeds: [gzwEmbed(client, {
              color: GZW_COLORS.danger,
              section: 'TempVoice • Chặn Thành Viên',
              description: `🚫 Đã chặn ${targetIds.map((id) => `<@${id}>`).join(', ')} khỏi <#${channel.id}>.`
            })],
            components: []
          });
        }

        if (action === 'kick' && interaction.isUserSelectMenu()) {
          const kicked = [];
          for (const uid of interaction.values) {
            if (uid === record.ownerId || uid === client.user?.id) continue;
            const targetMember = channel.members.get(uid);
            if (targetMember) {
              await targetMember.voice.disconnect(`GZW TempVoice: bị đuổi bởi ${interaction.user.tag}`).catch(() => {});
              kicked.push(uid);
            }
          }
          return interaction.update({
            embeds: [gzwEmbed(client, {
              color: kicked.length ? GZW_COLORS.warning : GZW_COLORS.info,
              section: 'TempVoice • Đuổi Thành Viên',
              description: kicked.length
                ? `👢 Đã ngắt kết nối ${kicked.map((id) => `<@${id}>`).join(', ')} khỏi <#${channel.id}>.`
                : 'ℹ️ Không có thành viên hợp lệ nào đang ở trong phòng để đuổi.'
            })],
            components: []
          });
        }

        if (action === 'transfer' && interaction.isUserSelectMenu()) {
          const targetId = interaction.values[0];
          if (targetId === record.ownerId) {
            return interaction.update({
              embeds: [gzwEmbed(client, {
                color: GZW_COLORS.info,
                section: 'TempVoice • Chuyển Chủ Phòng',
                description: 'ℹ️ Người này đã là chủ phòng hiện tại.'
              })],
              components: []
            });
          }
          const targetMember = channel.members.get(targetId);
          if (!targetMember || targetMember.user.bot) {
            return interaction.update({
              embeds: [gzwEmbed(client, {
                color: GZW_COLORS.warning,
                section: 'TempVoice • Chuyển Chủ Phòng',
                description: '⚠️ Chủ phòng mới phải là thành viên thật đang ở trong phòng voice này.'
              })],
              components: []
            });
          }
          record.ownerId = targetId;
          tempVoice.saveTempChannel(record);
          await channel.permissionOverwrites.edit(targetId, {
            ViewChannel: true, Connect: true, Speak: true, Stream: true, UseVAD: true, SendMessages: true
          }).catch(() => {});
          return interaction.update({
            embeds: [gzwEmbed(client, {
              color: GZW_COLORS.success,
              section: 'TempVoice • Chuyển Chủ Phòng',
              description: `🔄 Đã chuyển quyền **Chủ phòng** của <#${channel.id}> cho <@${targetId}>!`
            })],
            components: []
          });
        }
      }
    } catch (err) {
      console.error('⚠️ [TempVoice] Lỗi xử lý tương tác:', err);
      const errPayload = ephemeralEmbed(
        client,
        GZW_COLORS.danger,
        `❌ Không thể hoàn tất thao tác (${err?.message || 'lỗi không xác định'}). Hãy kiểm tra quyền bot bằng \`/voice troubleshoot\`.`
      );
      if (interaction.replied || interaction.deferred) {
        await interaction.followUp(errPayload).catch(() => {});
      } else {
        await interaction.reply(errPayload).catch(() => {});
      }
    }
  }
};
