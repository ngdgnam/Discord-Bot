const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const db = require('../../database/db');
const { postSetupPanel } = require('../../services/werewolf');
const { placeStickyPanel, removeStickyPanels } = require('../../services/stickyPanels');

function canPost(channel, member) {
  if (!channel?.isTextBased()) return false;
  return channel.permissionsFor(member)?.has([
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.EmbedLinks
  ]) === true;
}

module.exports = {
  group: 'Cộng đồng (Quản trị)',
  cooldown: 5,
  data: new SlashCommandBuilder()
    .setName('setup')
    .setDescription('Cấu hình các kênh cộng đồng')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((subcommand) => subcommand.setName('tinder').setDescription('Cấu hình riêng kênh Tinder và ghép đôi')
      .addChannelOption((option) => option.setName('kenh').setDescription('Kênh dùng /social discover và ghép đôi').setRequired(true).addChannelTypes(ChannelType.GuildText)))
    .addSubcommand((subcommand) => subcommand.setName('confession').setDescription('Cấu hình riêng kênh confession')
      .addChannelOption((option) => option.setName('kenh').setDescription('Kênh nhận confession').setRequired(true).addChannelTypes(ChannelType.GuildText))
      .addChannelOption((option) => option.setName('feedback-channel').setDescription('Kênh nhận feedback và báo cáo (tùy chọn)').addChannelTypes(ChannelType.GuildText)))
    .addSubcommand((subcommand) => subcommand.setName('werewolf').setDescription('Đăng bảng tạo game Ma Sói')
      .addChannelOption((option) => option.setName('kenh').setDescription('Kênh bảng Ma Sói').setRequired(true).addChannelTypes(ChannelType.GuildText)))
    .addSubcommand((subcommand) => subcommand.setName('birthday').setDescription('Cấu hình kênh gửi lời chúc sinh nhật')
      .addChannelOption((option) => option.setName('kenh').setDescription('Kênh sinh nhật').setRequired(true).addChannelTypes(ChannelType.GuildText)))
    .addSubcommand((subcommand) => subcommand.setName('boost').setDescription('Cấu hình kênh thông báo Boost/Unboost')
      .addChannelOption((option) => option.setName('kenh').setDescription('Kênh nhận thông báo Boost').setRequired(true).addChannelTypes(ChannelType.GuildText)))
    .addSubcommand((subcommand) => subcommand.setName('tarot').setDescription('Cấu hình kênh Tarot và rút bài')
      .addChannelOption((option) => option.setName('kenh').setDescription('Kênh hiển thị panel Tarot').setRequired(true).addChannelTypes(ChannelType.GuildText)))
    .addSubcommand((subcommand) => subcommand.setName('pet').setDescription('Cấu hình kênh Pet và nhận linh thú')
      .addChannelOption((option) => option.setName('kenh').setDescription('Kênh hiển thị panel Pet').setRequired(true).addChannelTypes(ChannelType.GuildText)))
    .addSubcommand((subcommand) => subcommand.setName('remove').setDescription('Xóa setup và panel khỏi kênh')
      .addStringOption((option) => option.setName('loai').setDescription('Loại setup cần xóa').setRequired(true)
        .addChoices(
          { name: 'Tinder', value: 'tinder' },
          { name: 'Confession', value: 'confession' },
          { name: 'Tarot', value: 'tarot' },
          { name: 'Pet', value: 'pet' },
          { name: 'Ma Sói', value: 'werewolf' },
          { name: 'Sinh nhật', value: 'birthday' },
          { name: 'Boost', value: 'boost' },
          { name: 'Voice', value: 'voice' }
        )))
    .addSubcommand((subcommand) => subcommand.setName('voice').setDescription('Cấu hình thông báo voice và Zoom/meeting')
      .addChannelOption((option) => option.setName('kenh').setDescription('Kênh nhận thông báo').setRequired(true).addChannelTypes(ChannelType.GuildText))
      .addBooleanOption((option) => option.setName('vao').setDescription('Thông báo khi vào voice').setRequired(false))
      .addBooleanOption((option) => option.setName('roi').setDescription('Thông báo khi rời voice').setRequired(false))
      .addBooleanOption((option) => option.setName('chuyen').setDescription('Thông báo khi chuyển phòng').setRequired(false))
      .addBooleanOption((option) => option.setName('video').setDescription('Thông báo khi bật camera').setRequired(false))
      .addBooleanOption((option) => option.setName('live').setDescription('Thông báo khi bật livestream').setRequired(false))),

  async execute(interaction, client) {
    if (!interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild)) {
      return interaction.reply({ content: 'Bạn cần quyền Quản lý máy chủ để dùng lệnh setup.', flags: MessageFlags.Ephemeral });
    }

    const subcommand = interaction.options.getSubcommand();
    if (subcommand === 'remove') {
      const kind = interaction.options.getString('loai');
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await removeStickyPanels(client, interaction.guildId, kind);

      if (kind === 'tinder') {
        db.prepare(`UPDATE social_settings SET tinderChannelId = NULL, tinderPanelMessageId = NULL, updatedAt = ? WHERE guildId = ?`)
          .run(Date.now(), interaction.guildId);
      } else if (kind === 'confession') {
        db.prepare(`UPDATE social_settings SET confessionChannelId = NULL, confessionPanelMessageId = NULL, feedbackChannelId = NULL, updatedAt = ? WHERE guildId = ?`)
          .run(Date.now(), interaction.guildId);
      } else if (kind === 'tarot') {
        db.prepare('DELETE FROM tarot_settings WHERE guildId = ?').run(interaction.guildId);
      } else if (kind === 'pet') {
        db.prepare('DELETE FROM pet_settings WHERE guildId = ?').run(interaction.guildId);
      } else if (kind === 'werewolf') {
        const setting = db.prepare('SELECT channelId, panelMessageId FROM werewolf_settings WHERE guildId = ?').get(interaction.guildId);
        if (setting?.channelId && setting?.panelMessageId) {
          const channel = await client.channels.fetch(setting.channelId).catch(() => null);
          await channel?.messages?.fetch(setting.panelMessageId).then((message) => message.delete().catch(() => {})).catch(() => {});
        }
        db.prepare('DELETE FROM werewolf_settings WHERE guildId = ?').run(interaction.guildId);
      } else if (kind === 'birthday') {
        db.prepare('UPDATE guild_settings SET birthdayChannelId = NULL WHERE guildId = ?').run(interaction.guildId);
      } else if (kind === 'boost') {
        db.prepare('UPDATE guild_settings SET boostChannelId = NULL WHERE guildId = ?').run(interaction.guildId);
      } else if (kind === 'voice') {
        db.prepare('DELETE FROM voice_notify_settings WHERE guildId = ?').run(interaction.guildId);
      }

      const labels = { tinder: 'Tinder', confession: 'Confession', tarot: 'Tarot', pet: 'Pet', werewolf: 'Ma Sói', birthday: 'Sinh nhật', boost: 'Boost', voice: 'Voice' };
      return interaction.editReply({ content: `🗑️ Đã xóa setup **${labels[kind]}** và panel khỏi kênh.` });
    }
    if (subcommand === 'pet') {
      const channel = interaction.options.getChannel('kenh');
      const me = interaction.guild.members.me || await interaction.guild.members.fetchMe().catch(() => null);
      if (!canPost(channel, me) || !channel.permissionsFor(me)?.has(PermissionFlagsBits.AttachFiles)) {
        return interaction.reply({ content: 'Bot cần View Channel, Send Messages, Embed Links và Attach Files trong kênh Pet.', flags: MessageFlags.Ephemeral });
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      db.prepare(`INSERT INTO pet_settings (guildId, channelId, updatedAt)
        VALUES (?, ?, ?)
        ON CONFLICT(guildId) DO UPDATE SET channelId = excluded.channelId, updatedAt = excluded.updatedAt`)
        .run(interaction.guildId, channel.id, Date.now());
      const panel = await placeStickyPanel(channel, interaction.guildId, 'pet');
      if (panel) db.prepare('UPDATE pet_settings SET panelMessageId = ?, updatedAt = ? WHERE guildId = ?')
        .run(panel.id, Date.now(), interaction.guildId);
      const msg = `✅ Đã cấu hình Pet tại ${channel}.${panel ? '' : ' Không đăng được panel; bot có thể thiếu quyền gửi tin nhắn.'}`;
      return interaction.editReply({ content: msg });
    }
    if (subcommand === 'tarot') {
      const channel = interaction.options.getChannel('kenh');
      const me = interaction.guild.members.me || await interaction.guild.members.fetchMe().catch(() => null);
      if (!canPost(channel, me) || !channel.permissionsFor(me)?.has(PermissionFlagsBits.AttachFiles)) {
        return interaction.reply({ content: 'Bot cần View Channel, Send Messages, Embed Links và Attach Files trong kênh Tarot.', flags: MessageFlags.Ephemeral });
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      db.prepare(`INSERT INTO tarot_settings (guildId, channelId, updatedAt)
        VALUES (?, ?, ?)
        ON CONFLICT(guildId) DO UPDATE SET channelId = excluded.channelId, updatedAt = excluded.updatedAt`)
        .run(interaction.guildId, channel.id, Date.now());
      const embed = new EmbedBuilder().setColor(0x8b5cf6)
        .setTitle('🔮 Bàn Tarot Rider-Waite-Smith')
        .setDescription('Rút bài để suy ngẫm như một góc nhìn biểu tượng. Chọn rút một lá hoặc trải ba lá quá khứ - hiện tại - tương lai.')
        .addFields({ name: 'Lưu ý', value: 'Tarot mang tính giải trí; không thay thế quyết định chuyên môn.', inline: false })
        .setFooter({ text: 'GZW • Tarot' });
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('tarot:single').setLabel('Rút một lá').setEmoji('🔮').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('tarot:three').setLabel('Trải ba lá').setEmoji('🃏').setStyle(ButtonStyle.Secondary)
      );
      const panel = await placeStickyPanel(channel, interaction.guildId, 'tarot');
      if (panel) db.prepare('UPDATE tarot_settings SET panelMessageId = ?, updatedAt = ? WHERE guildId = ?')
        .run(panel.id, Date.now(), interaction.guildId);
      return interaction.editReply({ content: `✅ Đã cấu hình Tarot tại ${channel}.${panel ? '' : ' Không đăng được panel; bot có thể thiếu quyền gửi tin nhắn.'}` });
    }
    if (subcommand === 'voice') {
      const channel = interaction.options.getChannel('kenh');
      const me = interaction.guild.members.me || await interaction.guild.members.fetchMe().catch(() => null);
      const permissions = me && channel.permissionsFor(me);
      if (!permissions?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
        return interaction.reply({ content: 'Bot cần View Channel, Send Messages và Embed Links trong kênh thông báo voice.', flags: MessageFlags.Ephemeral });
      }
      const join = interaction.options.getBoolean('vao') ?? true;
      const leave = interaction.options.getBoolean('roi') ?? true;
      const switchChannel = interaction.options.getBoolean('chuyen') ?? true;
      const video = interaction.options.getBoolean('video') ?? true;
      const stream = interaction.options.getBoolean('live') ?? true;
      db.prepare(`INSERT INTO voice_notify_settings
        (guildId, channelId, notifyJoin, notifyLeave, notifySwitch, notifyVideo, notifyStream, updatedAt)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(guildId) DO UPDATE SET channelId = excluded.channelId,
          notifyJoin = excluded.notifyJoin, notifyLeave = excluded.notifyLeave,
          notifySwitch = excluded.notifySwitch, notifyVideo = excluded.notifyVideo,
          notifyStream = excluded.notifyStream, updatedAt = excluded.updatedAt`)
        .run(interaction.guildId, channel.id, join ? 1 : 0, leave ? 1 : 0, switchChannel ? 1 : 0, video ? 1 : 0, stream ? 1 : 0, Date.now());
      return interaction.reply({ content: `✅ Đã cấu hình theo dõi voice tại ${channel}.`, flags: MessageFlags.Ephemeral });
    }
    if (subcommand === 'birthday') {
      const channel = interaction.options.getChannel('kenh');
      const me = interaction.guild.members.me || await interaction.guild.members.fetchMe().catch(() => null);
      const permissions = me && channel.permissionsFor(me);
      if (!permissions?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
        return interaction.reply({ content: 'Bot cần View Channel, Send Messages và Embed Links trong kênh sinh nhật.', flags: MessageFlags.Ephemeral });
      }
      db.prepare(`INSERT INTO guild_settings (guildId, birthdayChannelId)
        VALUES (?, ?)
        ON CONFLICT(guildId) DO UPDATE SET birthdayChannelId = excluded.birthdayChannelId`)
        .run(interaction.guildId, channel.id);
      return interaction.reply({ content: `✅ Đã cấu hình kênh sinh nhật tại ${channel}.`, flags: MessageFlags.Ephemeral });
    }
    if (subcommand === 'boost') {
      const channel = interaction.options.getChannel('kenh');
      const me = interaction.guild.members.me || await interaction.guild.members.fetchMe().catch(() => null);
      if (!me) return interaction.reply({ content: 'Bot chưa tải được thông tin thành viên trong server.', flags: MessageFlags.Ephemeral });
      if (!channel?.isTextBased() || !channel.permissionsFor(me)?.has([
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.EmbedLinks,
        PermissionFlagsBits.AttachFiles
      ])) {
        return interaction.reply({ content: 'Bot cần View Channel, Send Messages, Embed Links và Attach Files trong kênh thông báo Boost.', flags: MessageFlags.Ephemeral });
      }
      db.prepare(`INSERT INTO guild_settings (guildId, boostChannelId)
        VALUES (?, ?)
        ON CONFLICT(guildId) DO UPDATE SET boostChannelId = excluded.boostChannelId`)
        .run(interaction.guildId, channel.id);
      return interaction.reply({ content: `✅ Đã cấu hình thông báo Boost/Unboost tại ${channel}.`, flags: MessageFlags.Ephemeral });
    }
    if (subcommand === 'tinder') {
      const channel = interaction.options.getChannel('kenh');
      const me = interaction.guild.members.me || await interaction.guild.members.fetchMe().catch(() => null);
      if (!canPost(channel, me)) {
        return interaction.reply({ content: 'Bot cần View Channel, Send Messages và Embed Links trong kênh Tinder.', flags: MessageFlags.Ephemeral });
      }
      if (!channel.permissionsFor(me)?.has([
        PermissionFlagsBits.CreatePrivateThreads,
        PermissionFlagsBits.ManageThreads,
        PermissionFlagsBits.SendMessagesInThreads
      ])) {
        return interaction.reply({ content: 'Bot cần Create Private Threads, Manage Threads và Send Messages in Threads trong kênh Tinder.', flags: MessageFlags.Ephemeral });
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      db.prepare(`INSERT INTO social_settings (guildId, tinderChannelId, feedbackChannelId, updatedAt)
        VALUES (?, ?, NULL, ?)
        ON CONFLICT(guildId) DO UPDATE SET tinderChannelId = excluded.tinderChannelId,
          updatedAt = excluded.updatedAt`)
        .run(interaction.guildId, channel.id, Date.now());
      const embed = new EmbedBuilder().setColor(0x8b5cf6)
        .setTitle('💚 Khu ghép đôi và làm quen')
        .setDescription('Tạo hồ sơ bằng `/social profile`, khám phá người phù hợp bằng nút bên dưới và ghép ngẫu nhiên khi cả hai đang tìm kiếm.')
        .addFields({ name: 'Độ tuổi', value: 'Không giới hạn độ tuổi trong hồ sơ.', inline: true })
        .setFooter({ text: 'GZW • Khu cộng đồng an toàn' });
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('dating:discover').setLabel('Khám phá').setEmoji('🔎').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('dating:random').setLabel('Ghép ngẫu nhiên').setEmoji('💚').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId('hoso:open').setLabel('Tạo hồ sơ thẻ').setEmoji('🪪').setStyle(ButtonStyle.Secondary)
      );
      const panel = await placeStickyPanel(channel, interaction.guildId, 'tinder');
      if (panel) db.prepare('UPDATE social_settings SET tinderPanelMessageId = ?, updatedAt = ? WHERE guildId = ?')
        .run(panel.id, Date.now(), interaction.guildId);
      return interaction.editReply({ content: `✅ Đã cấu hình Tinder tại ${channel}.${panel ? '' : ' Không đăng được panel; bot có thể thiếu quyền gửi tin nhắn.'}` });
    }
    if (subcommand === 'confession') {
      const channel = interaction.options.getChannel('kenh');
      const feedbackChannel = interaction.options.getChannel('feedback-channel');
      const me = interaction.guild.members.me || await interaction.guild.members.fetchMe().catch(() => null);
      if (!canPost(channel, me) || (feedbackChannel && !canPost(feedbackChannel, me))) {
        return interaction.reply({ content: 'Bot cần View Channel, Send Messages và Embed Links trong kênh confession và feedback.', flags: MessageFlags.Ephemeral });
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      db.prepare(`INSERT INTO social_settings (guildId, confessionChannelId, feedbackChannelId, updatedAt)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(guildId) DO UPDATE SET confessionChannelId = excluded.confessionChannelId,
          feedbackChannelId = excluded.feedbackChannelId, updatedAt = excluded.updatedAt`)
        .run(interaction.guildId, channel.id, feedbackChannel?.id || null, Date.now());
      const embed = new EmbedBuilder().setColor(0x8b5cf6)
        .setTitle('🕊️ Confession ẩn danh')
        .setDescription('Chia sẻ câu chuyện hoặc suy nghĩ ẩn danh. Nội dung được đăng công khai; bot không lưu tên người gửi trong tin nhắn.')
        .addFields({ name: 'Đang cần báo cáo?', value: 'Dùng nút 🚩 dưới mỗi confession để gửi báo cáo tới kênh quản trị.', inline: false })
        .setFooter({ text: 'GZW • Confession' });
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('confession:open').setLabel('Gửi confession').setEmoji('✍️').setStyle(ButtonStyle.Primary)
      );
      const panel = await placeStickyPanel(channel, interaction.guildId, 'confession');
      if (panel) db.prepare('UPDATE social_settings SET confessionPanelMessageId = ?, updatedAt = ? WHERE guildId = ?')
        .run(panel.id, Date.now(), interaction.guildId);
      return interaction.editReply({ content: `✅ Đã cấu hình confession tại ${channel}${feedbackChannel ? `; feedback/báo cáo tại ${feedbackChannel}` : ''}.${panel ? '' : ' Không đăng được panel; bot có thể thiếu quyền gửi tin nhắn.'}` });
    }
    if (subcommand === 'werewolf') {
      const channel = interaction.options.getChannel('kenh');
      const me = interaction.guild.members.me || await interaction.guild.members.fetchMe().catch(() => null);
      const permissions = me && channel.permissionsFor(me);
      if (!permissions?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
        return interaction.reply({ content: 'Bot cần View Channel, Send Messages và Embed Links trong kênh đã chọn.', flags: MessageFlags.Ephemeral });
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      db.prepare(`INSERT INTO werewolf_settings (guildId, channelId, updatedAt) VALUES (?, ?, ?)
        ON CONFLICT (guildId) DO UPDATE SET channelId = excluded.channelId, updatedAt = excluded.updatedAt`)
        .run(interaction.guildId, channel.id, Date.now());
      await postSetupPanel(interaction.guild, channel);
      await placeStickyPanel(channel, interaction.guildId, 'werewolf');
      return interaction.editReply({ content: `✅ Đã ghim panel Ma Sói ở cuối kênh ${channel}.` });
    }
    if (subcommand !== 'social') return interaction.reply({ content: 'Subcommand không hợp lệ.', flags: MessageFlags.Ephemeral });
    const me = interaction.guild.members.me || await interaction.guild.members.fetchMe().catch(() => null);
    if (!me) return interaction.reply({ content: 'Bot chưa tải được thông tin thành viên trong server.', flags: MessageFlags.Ephemeral });
    const confessionChannel = interaction.options.getChannel('confession-channel');
    const tinderChannel = interaction.options.getChannel('tinder-channel');
    const feedbackChannel = interaction.options.getChannel('feedback-channel');
    if (!canPost(confessionChannel, me) || !canPost(tinderChannel, me) || (feedbackChannel && !canPost(feedbackChannel, me))) {
      return interaction.reply({ content: 'Bot cần View Channel, Send Messages và Embed Links trong các kênh đã chọn.', flags: MessageFlags.Ephemeral });
    }
    const tinderPermissions = tinderChannel.permissionsFor(me);
    if (!tinderPermissions?.has([
      PermissionFlagsBits.CreatePrivateThreads,
      PermissionFlagsBits.ManageThreads,
      PermissionFlagsBits.SendMessagesInThreads
    ])) {
      return interaction.reply({ content: 'Bot cần quyền Create Private Threads, Manage Threads và Send Messages in Threads trong kênh Tinder.', flags: MessageFlags.Ephemeral });
    }
    db.prepare(`INSERT INTO social_settings (guildId, confessionChannelId, tinderChannelId, feedbackChannelId, updatedAt)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(guildId) DO UPDATE SET confessionChannelId = excluded.confessionChannelId,
        tinderChannelId = excluded.tinderChannelId, feedbackChannelId = excluded.feedbackChannelId, updatedAt = excluded.updatedAt`)
      .run(interaction.guildId, confessionChannel.id, tinderChannel.id, feedbackChannel?.id || null, Date.now());
    return interaction.reply({ content: `✅ Confession: ${confessionChannel}\n✅ Khám phá hồ sơ: ${tinderChannel}${feedbackChannel ? `\n✅ Feedback: ${feedbackChannel}` : ''}`, flags: MessageFlags.Ephemeral });
  }
};