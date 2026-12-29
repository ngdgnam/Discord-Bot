'use strict';

const {
  SlashCommandBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  AttachmentBuilder,
  ChannelType,
  PermissionFlagsBits,
  MessageFlags
} = require('discord.js');
const music = require('../../services/music');
const tts = require('../../services/tts');
const { isSuper } = require('../../services/superAdmin');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

const TTS_VOICE_CHOICES = tts.SUPPORTED_VOICES.map((v) => ({
  name: `${v.emoji} ${v.label} (${v.code})`,
  value: v.code
}));

const FILTER_CHOICES = Object.entries(music.AUDIO_FILTERS).map(([value, meta]) => ({
  name: `${meta.emoji} ${meta.label}`,
  value
}));

function isTtsAdmin(interaction) {
  if (isSuper(interaction.user.id)) return true;
  if (interaction.guild?.ownerId === interaction.user.id) return true;
  return Boolean(
    interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
    || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)
  );
}

module.exports = {
  group: 'Âm nhạc',
  cooldown: 2,
  data: new SlashCommandBuilder()
    .setName('music')
    .setDescription('Hệ thống phát nhạc chất lượng cao: Play, Queue, Loop, Autoplay, Search & DJ Controls')
    .setDMPermission(false)
    .addSubcommand((sub) => sub
      .setName('play')
      .setDescription('Phát nhạc hoặc thêm vào hàng chờ (tên bài hát, link YouTube hoặc Playlist)')
      .addStringOption((o) => o
        .setName('bai-hat')
        .setDescription('Tên bài hát hoặc URL YouTube / Playlist')
        .setRequired(true)))
    .addSubcommand((sub) => sub
      .setName('search')
      .setDescription('Tìm 5 bài hát phù hợp nhất để chọn phát')
      .addStringOption((o) => o
        .setName('tu-khoa')
        .setDescription('Tên bài hát / ca sĩ muốn tìm')
        .setRequired(true)))
    .addSubcommand((sub) => sub
      .setName('pause')
      .setDescription('Tạm dừng hoặc tiếp tục phát bài hát hiện tại'))
    .addSubcommand((sub) => sub
      .setName('skip')
      .setDescription('Bỏ qua bài đang phát để sang bài tiếp theo'))
    .addSubcommand((sub) => sub
      .setName('previous')
      .setDescription('Phát lại bài hát vừa nghe trước đó'))
    .addSubcommand((sub) => sub
      .setName('stop')
      .setDescription('Dừng phát nhạc, xoá hàng chờ và rời kênh thoại'))
    .addSubcommand((sub) => sub
      .setName('nowplaying')
      .setDescription('Hiển thị bài hát đang phát kèm bảng điều khiển DJ'))
    .addSubcommand((sub) => sub
      .setName('queue')
      .setDescription('Xem danh sách bài hát đang chờ')
      .addIntegerOption((o) => o
        .setName('trang')
        .setDescription('Số trang muốn xem')
        .setMinValue(1)))
    .addSubcommand((sub) => sub
      .setName('volume')
      .setDescription('Điều chỉnh âm lượng trình phát nhạc (1% - 150%)')
      .addIntegerOption((o) => o
        .setName('muc')
        .setDescription('Mức âm lượng (%)')
        .setMinValue(1)
        .setMaxValue(150)
        .setRequired(true)))
    .addSubcommand((sub) => sub
      .setName('loop')
      .setDescription('Chọn chế độ lặp nhạc')
      .addStringOption((o) => o
        .setName('che-do')
        .setDescription('Tắt lặp / Lặp 1 bài / Lặp toàn bộ hàng chờ')
        .setRequired(true)
        .addChoices(
          { name: '➡️ Tắt lặp (Off)', value: 'off' },
          { name: '🔂 Lặp 1 bài (Track)', value: 'track' },
          { name: '🔁 Lặp hàng chờ (Queue)', value: 'queue' }
        )))
    .addSubcommand((sub) => sub
      .setName('shuffle')
      .setDescription('Trộn ngẫu nhiên các bài hát trong hàng chờ'))
    .addSubcommand((sub) => sub
      .setName('autoplay')
      .setDescription('Bật hoặc tắt tự động phát nhạc liên quan khi hết hàng chờ')
      .addBooleanOption((o) => o
        .setName('kich-hoat')
        .setDescription('true = Bật Autoplay | false = Tắt')
        .setRequired(true)))
    .addSubcommand((sub) => sub
      .setName('remove')
      .setDescription('Xoá một bài hát khỏi hàng chờ theo số thứ tự')
      .addIntegerOption((o) => o
        .setName('vi-tri')
        .setDescription('Số thứ tự bài trong /music queue')
        .setMinValue(1)
        .setRequired(true)))
    .addSubcommand((sub) => sub
      .setName('clear')
      .setDescription('Xoá toàn bộ hàng chờ (giữ nguyên bài đang phát)'))
    .addSubcommand((sub) => sub
      .setName('seek')
      .setDescription('Tua bài hát đang phát tới thời điểm cụ thể (vd: 1:30 hoặc 90)')
      .addStringOption((o) => o
        .setName('thoi-gian')
        .setDescription('Thời điểm muốn tua tới (vd: 1:30, 02:15 hoặc 90)')
        .setRequired(true)
        .setMaxLength(16)))
    .addSubcommand((sub) => sub
      .setName('filter')
      .setDescription('Bật/tắt hiệu ứng âm thanh (Bassboost, Nightcore, 8D, Vaporwave, Karaoke...)')
      .addStringOption((o) => o
        .setName('hieu-ung')
        .setDescription('Chọn hiệu ứng âm thanh')
        .setRequired(true)
        .addChoices(...FILTER_CHOICES)))
    .addSubcommand((sub) => sub
      .setName('doctor')
      .setDescription('Kiểm tra chẩn đoán hệ thống âm thanh (DAVE E2EE, FFmpeg, yt-dlp, Voice & luồng phát)'))
    .addSubcommand((sub) => sub
      .setName('playskip')
      .setDescription('Bỏ qua bài hiện tại và phát ngay bài hát bạn yêu cầu')
      .addStringOption((o) => o.setName('bai-hat').setDescription('Tên bài hát hoặc URL YouTube').setRequired(true)))
    .addSubcommand((sub) => sub
      .setName('playtop')
      .setDescription('Chèn bài hát vào vị trí đầu tiên (#1) của hàng chờ')
      .addStringOption((o) => o.setName('bai-hat').setDescription('Tên bài hát hoặc URL YouTube').setRequired(true)))
    .addSubcommand((sub) => sub
      .setName('voteskip')
      .setDescription('Bỏ phiếu bỏ qua bài đang phát (cần >= 50% người trong kênh thoại đồng ý)'))
    .addSubcommand((sub) => sub
      .setName('jump')
      .setDescription('Tua nhanh tới (+giây) hoặc lùi lại (-giây) trong bài đang phát')
      .addIntegerOption((o) => o.setName('giay').setDescription('Số giây muốn tua (dương = tua tới, âm = lùi lại, vd: 30 hoặc -15)').setRequired(true).setMinValue(-3600).setMaxValue(3600)))
    .addSubcommand((sub) => sub
      .setName('like')
      .setDescription('Thích/bỏ thích bài đang phát, xem danh sách yêu thích hoặc phát toàn bộ bài đã thích')
      .addStringOption((o) => o.setName('hanh-dong').setDescription('Hành động (bỏ trống = thích/bỏ thích bài đang phát)').addChoices(
        { name: '❤️ Thích / Bỏ thích bài đang phát', value: 'toggle' },
        { name: '📋 Xem danh sách bài đã thích', value: 'list' },
        { name: '▶️ Phát toàn bộ bài đã thích', value: 'playall' }
      )))
    .addSubcommand((sub) => sub
      .setName('leavecleanup')
      .setDescription('Dọn khỏi hàng chờ tất cả bài hát của những người đã rời kênh thoại'))
    .addSubcommand((sub) => sub
      .setName('summon')
      .setDescription('Gọi bot nhạc vào kênh thoại hiện tại của bạn (hỗ trợ bật Treo Voice 24/7)')
      .addBooleanOption((o) => o
        .setName('treo-247')
        .setDescription('Bật/tắt Treo Voice 24/7 không rời phòng & giữ thời gian treo (Quản trị)')))

    // ===== HỆ THỐNG TEXT-TO-SPEECH GZW (/music tts ...) =====
    .addSubcommandGroup((group) => group
      .setName('tts')
      .setDescription('Hệ thống Text-to-Speech GZW đọc tin nhắn trong kênh Voice (14 ngôn ngữ)')
      .addSubcommand((sub) => sub
        .setName('speak')
        .setDescription('Đọc văn bản trong kênh Voice hoặc gửi file âm thanh .mp3 ngay tại kênh chat')
        .addStringOption((o) => o.setName('noi-dung').setDescription('Nội dung muốn đọc').setRequired(true).setMaxLength(500))
        .addStringOption((o) => o.setName('giong').setDescription('Chọn ngôn ngữ/giọng đọc (bỏ trống = dùng mặc định)').addChoices(...TTS_VOICE_CHOICES))
        .addBooleanOption((o) => o.setName('gui-file').setDescription('Gửi file âm thanh .mp3 vào kênh chat thay vì đọc trong Voice?')))
      .addSubcommand((sub) => sub
        .setName('join')
        .setDescription('Gọi bot vào kênh Voice bạn đang ngồi để sẵn sàng đọc TTS'))
      .addSubcommand((sub) => sub
        .setName('leave')
        .setDescription('Cho bot rời kênh Voice và xoá hàng chờ TTS'))
      .addSubcommand((sub) => sub
        .setName('clear')
        .setDescription('Xoá toàn bộ hàng chờ tin nhắn TTS đang chờ đọc'))
      .addSubcommand((sub) => sub
        .setName('setup')
        .setDescription('Chọn kênh văn bản đọc TTS tự động (Quản trị)')
        .addChannelOption((o) => o
          .setName('kenh')
          .setDescription('Kênh chat đọc TTS (bỏ trống = kênh hiện tại)')
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
        .addBooleanOption((o) => o.setName('tat').setDescription('Tắt kênh đọc TTS tự động?')))
      .addSubcommand((sub) => sub
        .setName('config')
        .setDescription('Tuỳ chỉnh cài đặt hệ thống TTS của Server (Quản trị)')
        .addBooleanOption((o) => o.setName('autojoin').setDescription('Tự động vào Voice khi có tin nhắn trong kênh TTS'))
        .addBooleanOption((o) => o.setName('require-voice').setDescription('Yêu cầu người gửi phải đang ở trong kênh Voice'))
        .addBooleanOption((o) => o.setName('text-in-voice').setDescription('Đọc cả tin nhắn gửi trong khung chat của kênh Voice'))
        .addBooleanOption((o) => o.setName('bot-ignore').setDescription('Bỏ qua tin nhắn từ bot & webhook'))
        .addBooleanOption((o) => o.setName('skip-emoji').setDescription('Bỏ qua emoji khi đọc văn bản'))
        .addBooleanOption((o) => o.setName('xsaid').setDescription('Đọc thêm "<tên> nói:" trước mỗi tin nhắn'))
        .addStringOption((o) => o.setName('server-voice').setDescription('Ngôn ngữ mặc định của Server').addChoices(...TTS_VOICE_CHOICES))
        .addNumberOption((o) => o.setName('speaking-rate').setDescription('Tốc độ đọc mặc định (0.5 – 2.0)').setMinValue(0.5).setMaxValue(2.0))
        .addIntegerOption((o) => o.setName('max-length').setDescription('Độ dài tối đa mỗi tin nhắn TTS (20 – 500 ký tự)').setMinValue(20).setMaxValue(500))
        .addIntegerOption((o) => o.setName('repeated-chars').setDescription('Giới hạn ký tự lặp liên tiếp (0 = tắt)').setMinValue(0).setMaxValue(20))
        .addStringOption((o) => o.setName('prefix').setDescription('Tiền tố bắt buộc để đọc TTS (nhập "off" để tắt)').setMaxLength(10))
        .addRoleOption((o) => o.setName('required-role').setDescription('Chỉ role này mới được dùng TTS'))
        .addBooleanOption((o) => o.setName('clear-role').setDescription('Gỡ giới hạn Role yêu cầu'))
        .addBooleanOption((o) => o.setName('translate').setDescription('Tự động dịch mọi tin nhắn sang 1 ngôn ngữ trước khi đọc'))
        .addStringOption((o) => o.setName('translate-lang').setDescription('Ngôn ngữ đích khi bật dịch tự động').addChoices(...TTS_VOICE_CHOICES)))
      .addSubcommand((sub) => sub
        .setName('my')
        .setDescription('Tuỳ chỉnh giọng đọc, biệt danh & tốc độ TTS cá nhân của bạn')
        .addStringOption((o) => o.setName('voice').setDescription('Ngôn ngữ/giọng đọc riêng của bạn').addChoices(...TTS_VOICE_CHOICES))
        .addStringOption((o) => o.setName('nick').setDescription('Tên sẽ được đọc trong "<tên> nói:" (nhập "off" để xoá)').setMaxLength(40))
        .addNumberOption((o) => o.setName('speaking-rate').setDescription('Tốc độ đọc riêng của bạn (0.5 – 2.0)').setMinValue(0.5).setMaxValue(2.0)))
      .addSubcommand((sub) => sub
        .setName('settings')
        .setDescription('Xem toàn bộ cài đặt TTS hiện tại của Server & cá nhân'))
      .addSubcommand((sub) => sub
        .setName('voices')
        .setDescription('Xem danh sách toàn bộ ngôn ngữ / giọng đọc GZW TTS hỗ trợ'))
      .addSubcommand((sub) => sub
        .setName('debug')
        .setDescription('Xem thông tin chẩn đoán kết nối Voice, hàng chờ TTS & DB'))
      .addSubcommand((sub) => sub
        .setName('help')
        .setDescription('Xem hướng dẫn sử dụng đầy đủ hệ thống GZW TTS'))),

  async execute(interaction, client) {
    const group = interaction.options.getSubcommandGroup(false);
    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guildId;

    // ==================== /music tts ... ====================
    if (group === 'tts') {
      if (sub === 'help') {
        return interaction.reply({ embeds: [tts.buildHelpEmbed(client)] });
      }

      if (sub === 'voices') {
        const lines = tts.SUPPORTED_VOICES.map((v) => `${v.emoji} **${v.label}** — mã: \`${v.code}\``);
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.primary,
            section: 'GZW TTS • Danh Sách Giọng Đọc',
            title: `🗣️ ${tts.SUPPORTED_VOICES.length} Ngôn Ngữ / Giọng Đọc Hỗ Trợ`,
            description: lines.join('\n'),
            footer: 'Dùng /music tts my voice:<mã> để chọn giọng riêng của bạn!'
          })]
        });
      }

      if (sub === 'settings') {
        const s = tts.getGuildSettings(guildId);
        const u = tts.getUserPrefs(guildId, interaction.user.id);
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.info,
            section: 'GZW TTS • Cấu Hình Hiện Tại',
            title: `⚙️ Cài Đặt TTS — ${interaction.guild.name}`,
            fields: [
              { name: '📢 Kênh đọc tự động', value: s.channelId ? `<#${s.channelId}>` : '`Chưa thiết lập`', inline: true },
              { name: '🗣️ Giọng mặc định', value: `\`${s.serverVoice}\` · \`${s.speakingRate}x\``, inline: true },
              { name: '📏 Độ dài / Lặp ký tự', value: `\`${s.maxLength}\` ký tự · lặp \`${s.repeatedChars || 'Tắt'}\``, inline: true },
              { name: '⚡ AutoJoin / RequireVoice', value: `${s.autoJoin ? '🟢' : '🔴'} AutoJoin · ${s.requireVoice ? '🟢' : '🔴'} InVoice`, inline: true },
              { name: '💬 TextInVoice / BotIgnore', value: `${s.textInVoice ? '🟢' : '🔴'} TIV · ${s.botIgnore ? '🟢' : '🔴'} BotIgnore`, inline: true },
              { name: '😀 SkipEmoji / xSaid', value: `${s.skipEmoji ? '🟢' : '🔴'} SkipEmoji · ${s.xSaid ? '🟢' : '🔴'} xSaid`, inline: true },
              { name: '🌐 Dịch tự động', value: s.translateEnabled ? `🟢 Sang \`${s.translateLang}\`` : '🔴 Tắt', inline: true },
              { name: '🏷️ Prefix / Role yêu cầu', value: `\`${s.requiredPrefix || 'Không'}\` · ${s.requiredRoleId ? `<@&${s.requiredRoleId}>` : '`Mọi người`'}`, inline: true },
              { name: '👤 Tuỳ chỉnh cá nhân của bạn', value: `Giọng: \`${u.voice || 'Theo server'}\` · Tên đọc: \`${u.nick || 'Mặc định'}\` · Tốc độ: \`${u.speakingRate ? `${u.speakingRate}x` : 'Theo server'}\``, inline: false }
            ]
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'debug') {
        const info = tts.getDebugInfo(interaction.guild);
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.secondary,
            section: 'GZW TTS • Debug Info',
            title: '🩺 Thông Tin Chẩn Đoán GZW TTS',
            fields: [
              { name: '🔊 Kết nối Voice', value: info.connected ? `🟢 Đang ở <#${info.voiceChannelId}>` : '⚪ Chưa kết nối', inline: true },
              { name: '▶️ Đang đọc / Hàng chờ', value: `${info.playing ? 'Đang phát' : 'Rảnh'} · \`${info.queueLength}\` tin`, inline: true },
              { name: '📊 Tổng lượt đã đọc', value: `\`${info.totalSpoken}\``, inline: true },
              { name: '📢 Kênh TTS đã cài', value: info.ttsChannelId ? `<#${info.ttsChannelId}>` : '`Chưa cài`', inline: true },
              { name: '🗣️ Giọng / Tốc độ', value: `\`${info.serverVoice}\` · \`${info.speakingRate}x\``, inline: true }
            ]
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'my') {
        const voice = interaction.options.getString('voice');
        const nickRaw = interaction.options.getString('nick');
        const rate = interaction.options.getNumber('speaking-rate');
        const patch = {};
        if (voice !== null) patch.voice = voice;
        if (nickRaw !== null) patch.nick = nickRaw.toLowerCase() === 'off' ? null : nickRaw;
        if (rate !== null) patch.speakingRate = rate;

        const saved = Object.keys(patch).length
          ? tts.saveUserPrefs(guildId, interaction.user.id, patch)
          : tts.getUserPrefs(guildId, interaction.user.id);

        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW TTS • Hồ Sơ Giọng Đọc Cá Nhân',
            description: [
              '✅ Đã lưu cài đặt TTS cá nhân của bạn:',
              `• **Giọng / Ngôn ngữ:** \`${saved.voice || 'Theo mặc định server'}\``,
              `• **Tên đọc (xSaid):** \`${saved.nick || 'Tên hiển thị mặc định'}\``,
              `• **Tốc độ đọc:** \`${saved.speakingRate ? `${saved.speakingRate}x` : 'Theo mặc định server'}\``
            ].join('\n')
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'join') {
        const vc = interaction.member?.voice?.channel;
        if (!vc) {
          return interaction.reply({ content: '🎙️ Bạn cần vào một kênh Voice trước để gọi bot vào!', flags: MessageFlags.Ephemeral });
        }
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        try {
          await tts.joinChannel(vc);
          return interaction.editReply({
            embeds: [gzwEmbed(client, {
              color: GZW_COLORS.success,
              section: 'GZW TTS • Kết Nối Voice',
              description: `🔊 Đã vào kênh <#${vc.id}> và sẵn sàng đọc TTS!`
            })]
          });
        } catch (err) {
          return interaction.editReply(`❌ Không thể vào kênh Voice: ${err.message}`);
        }
      }

      if (sub === 'leave') {
        if (music.isPlayingInGuild(guildId)) {
          return interaction.reply({
            content: '🎵 Bot đang phát nhạc trong server này. Hãy dùng `/music stop` nếu muốn bot rời kênh thoại.',
            flags: MessageFlags.Ephemeral
          });
        }
        const left = tts.leaveChannel(guildId);
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: left ? GZW_COLORS.warning : GZW_COLORS.info,
            section: 'GZW TTS • Ngắt Kết Nối',
            description: left ? '👋 Bot đã rời kênh Voice và xoá hàng chờ TTS.' : 'ℹ️ Bot hiện không ở trong kênh Voice nào.'
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'clear') {
        const cleared = tts.clearQueue(guildId);
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.warning,
            section: 'GZW TTS • Xoá Hàng Chờ',
            description: `🧹 Đã xoá **\`${cleared}\`** tin nhắn khỏi hàng chờ TTS.`
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'speak') {
        const rawText = interaction.options.getString('noi-dung', true);
        const voiceOpt = interaction.options.getString('giong');
        const sendFile = interaction.options.getBoolean('gui-file') ?? false;
        const settings = tts.getGuildSettings(guildId);
        const userPrefs = tts.getUserPrefs(guildId, interaction.user.id);

        if (settings.requiredRoleId && !interaction.member?.roles?.cache?.has(settings.requiredRoleId) && !isTtsAdmin(interaction)) {
          return interaction.reply({ content: `❌ Bạn cần vai trò <@&${settings.requiredRoleId}> để sử dụng TTS.`, flags: MessageFlags.Ephemeral });
        }

        let cleaned = tts.cleanTtsText(rawText, settings);
        if (!cleaned) {
          return interaction.reply({ content: '⚠️ Nội dung đọc không hợp lệ hoặc bị trống sau khi lọc.', flags: MessageFlags.Ephemeral });
        }

        let lang = voiceOpt || userPrefs.voice || settings.serverVoice || 'vi';
        const rate = userPrefs.speakingRate || settings.speakingRate || 1.0;

        if (settings.translateEnabled && !voiceOpt) {
          lang = settings.translateLang || 'vi';
          cleaned = await tts.translateText(cleaned, lang);
        }

        if (sendFile) {
          await interaction.deferReply();
          try {
            const mp3 = await tts.fetchTtsMp3Buffer(cleaned, lang);
            const file = new AttachmentBuilder(mp3, { name: `gzw-tts-${lang}.mp3` });
            return interaction.editReply({
              content: `🗣️ **GZW TTS** (\`${lang}\`): *${cleaned.slice(0, 180)}*`,
              files: [file]
            });
          } catch (err) {
            return interaction.editReply(`❌ Không tạo được file TTS: ${err.message}`);
          }
        }

        const vc = interaction.member?.voice?.channel;
        if (!vc) {
          return interaction.reply({
            content: '🎙️ Bạn cần ở trong một kênh Voice để bot đọc trực tiếp (hoặc bật `gui-file: True` để nhận file `.mp3` trong kênh chat).',
            flags: MessageFlags.Ephemeral
          });
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const spokenText = settings.xSaid
          ? `${userPrefs.nick || interaction.member.displayName} ${lang.startsWith('vi') ? 'nói' : 'said'}: ${cleaned}`
          : cleaned;
        const res = await tts.enqueueSpeech(interaction.guild, vc, { text: spokenText, lang, speakingRate: rate });
        if (!res.ok) {
          const errMsg = res.error === 'MUSIC_ACTIVE'
            ? '🎵 Bot đang phát nhạc (`/music`) trong server này. Hãy dừng nhạc trước khi dùng TTS đọc trực tiếp, hoặc bật `gui-file: True`.'
            : '⏳ Hàng chờ TTS đang đầy (tối đa 25 tin). Vui lòng thử lại sau ít giây.';
          return interaction.editReply(errMsg);
        }
        return interaction.editReply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW TTS • Đang Đọc',
            description: `🗣️ Đã thêm vào hàng chờ tại <#${vc.id}> (\`${lang}\` · \`${rate}x\`):\n> ${cleaned}`
          })]
        });
      }

      // Admin subcommands: setup, config
      if (!isTtsAdmin(interaction)) {
        return interaction.reply({ content: '❌ Bạn cần quyền **Quản lý máy chủ** để cấu hình GZW TTS.', flags: MessageFlags.Ephemeral });
      }

      if (sub === 'setup') {
        const disable = interaction.options.getBoolean('tat') ?? false;
        const targetCh = interaction.options.getChannel('kenh') || interaction.channel;
        const saved = tts.saveGuildSettings(guildId, { channelId: disable ? null : targetCh.id });
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: disable ? GZW_COLORS.warning : GZW_COLORS.success,
            section: 'GZW TTS • Thiết Lập Kênh',
            description: disable
              ? '🔇 Đã **tắt** kênh đọc TTS tự động của máy chủ.'
              : `✅ Đã đặt <#${saved.channelId}> làm kênh đọc **GZW TTS tự động**!\nMọi tin nhắn trong kênh này (khi bạn ở trong Voice) sẽ được bot tự động đọc.`
          })]
        });
      }

      if (sub === 'config') {
        const patch = {};
        const boolKeys = [
          ['autojoin', 'autoJoin'],
          ['require-voice', 'requireVoice'],
          ['text-in-voice', 'textInVoice'],
          ['bot-ignore', 'botIgnore'],
          ['skip-emoji', 'skipEmoji'],
          ['xsaid', 'xSaid'],
          ['translate', 'translateEnabled']
        ];
        for (const [opt, field] of boolKeys) {
          const val = interaction.options.getBoolean(opt);
          if (val !== null) patch[field] = val;
        }
        const sv = interaction.options.getString('server-voice');
        if (sv !== null) patch.serverVoice = sv;
        const sr = interaction.options.getNumber('speaking-rate');
        if (sr !== null) patch.speakingRate = sr;
        const ml = interaction.options.getInteger('max-length');
        if (ml !== null) patch.maxLength = ml;
        const rc = interaction.options.getInteger('repeated-chars');
        if (rc !== null) patch.repeatedChars = rc;
        const pf = interaction.options.getString('prefix');
        if (pf !== null) patch.requiredPrefix = pf.toLowerCase() === 'off' ? '' : pf;
        const tl = interaction.options.getString('translate-lang');
        if (tl !== null) patch.translateLang = tl;
        const clearRole = interaction.options.getBoolean('clear-role');
        const reqRole = interaction.options.getRole('required-role');
        if (clearRole) patch.requiredRoleId = null;
        else if (reqRole) patch.requiredRoleId = reqRole.id;

        if (!Object.keys(patch).length) {
          return interaction.reply({ content: '⚠️ Vui lòng chọn ít nhất một tuỳ chọn để cập nhật.', flags: MessageFlags.Ephemeral });
        }
        tts.saveGuildSettings(guildId, patch);
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW TTS • Đã Cập Nhật Cấu Hình',
            description: `✅ Đã cập nhật **${Object.keys(patch).length}** tuỳ chọn TTS cho máy chủ! Dùng \`/music tts settings\` để xem chi tiết.`
          })],
          flags: MessageFlags.Ephemeral
        });
      }
    }

    if (sub === 'play') {
      const query = interaction.options.getString('bai-hat', true);
      if (!interaction.member?.voice?.channel) {
        return interaction.reply({ content: '❌ Bạn cần vào một kênh thoại (Voice Channel) trước!', flags: MessageFlags.Ephemeral });
      }
      await interaction.deferReply();
      let tracks;
      try {
        tracks = await music.resolveTracks(query, interaction.user);
      } catch (err) {
        const msg = String(err?.stderr || err?.message || 'Lỗi không xác định').split('\n')[0].slice(0, 180);
        return interaction.editReply(`❌ Không thể tải bài hát từ nguồn này: \`${msg}\``);
      }
      if (!tracks.length) {
        return interaction.editReply('❌ Không tìm thấy bài hát hoặc playlist phù hợp.');
      }
      let res;
      try {
        res = await music.connectAndPlay(interaction, tracks);
      } catch (err) {
        const msg = String(err?.message || 'Lỗi không xác định').slice(0, 180);
        return interaction.editReply(`❌ Không thể phát bài hát: \`${msg}\``);
      }
      if (res.error) return interaction.editReply(res.error);

      const cloneBadge = res.cloneIndex ? ` *(🧬 Phân Thân #${res.cloneIndex}: **${res.cloneName}**)*` : '';
      if (res.started) {
        return interaction.editReply(
          tracks.length > 1
            ? `🎶 Đang phát **${res.track.title}** và đã thêm **${tracks.length - 1}** bài vào hàng chờ!${cloneBadge}`
            : `🎶 Đã bắt đầu phát **${res.track.title}** (\`${res.track.durationText}\`)!${cloneBadge}`
        );
      }

      const addedEmbed = gzwEmbed(interaction.client, {
        color: GZW_COLORS.success,
        section: res.cloneIndex ? `GZW Phân Thân #${res.cloneIndex} • Đã Thêm Vào Hàng Chờ` : 'Music System • Đã Thêm Vào Hàng Chờ',
        title: `➕ ${tracks.length > 1 ? `Đã thêm ${tracks.length} bài hát` : res.track.title}`.slice(0, 250),
        thumbnail: res.track.thumbnail || true,
        description: `> 🔗 **[${res.track.title}](${res.track.url})**`,
        fields: [
          { name: '⏱️ Thời lượng', value: `\`${res.track.durationText}\``, inline: true },
          { name: '📌 Vị trí chờ', value: `\`#${res.position}\``, inline: true },
          { name: '👤 Yêu cầu bởi', value: `<@${interaction.user.id}>`, inline: true }
        ]
      });
      return interaction.editReply({ embeds: [addedEmbed] });
    }

    if (sub === 'search') {
      const kw = interaction.options.getString('tu-khoa', true);
      if (!interaction.member?.voice?.channel) {
        return interaction.reply({ content: '❌ Bạn cần vào một kênh thoại trước!', flags: MessageFlags.Ephemeral });
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const results = await music.searchTracks(kw, 5);
      if (!results.length) {
        return interaction.editReply('❌ Không tìm thấy kết quả nào.');
      }
      const menu = new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`musicpick:${interaction.id}`)
          .setPlaceholder('🎵 Chọn 1 bài hát để phát ngay...')
          .addOptions(results.map((r, i) => ({
            label: `${i + 1}. ${r.title}`.slice(0, 100),
            description: `${r.author} • ${r.durationText}`.slice(0, 100),
            value: r.url
          })))
      );
      const msg = await interaction.editReply({
        content: `🔍 Kết quả tìm kiếm cho **${kw}**:`,
        components: [menu]
      });
      const picked = await msg.awaitMessageComponent({ time: 30_000 }).catch(() => null);
      if (!picked) {
        return interaction.editReply({ content: '⏳ Hết thời gian chọn bài.', components: [] }).catch(() => {});
      }
      await picked.deferUpdate();
      const tracks = await music.resolveTracks(picked.values[0], interaction.user);
      const res = await music.connectAndPlay(interaction, tracks);
      if (res.error) return interaction.editReply({ content: res.error, components: [] });
      return interaction.editReply({
        content: `🎶 Đã chọn và ${res.started ? 'bắt đầu phát' : 'thêm vào hàng chờ'}: **${res.track.title}**!`,
        components: []
      });
    }

    if (sub === 'summon') {
      const stay247 = interaction.options.getBoolean('treo-247');
      const voice247 = require('../../services/voice247');
      if (stay247 !== null) {
        if (!isTtsAdmin(interaction)) {
          return interaction.reply({ content: '❌ Chỉ Quản trị viên (Manage Server / Admin) mới được bật hoặc tắt chế độ **Treo Voice 24/7**!', flags: MessageFlags.Ephemeral });
        }
        if (stay247 === false) {
          const prev = voice247.getAnchorStatusSummary(client, guildId);
          voice247.disableAnchor(guildId, { leaveVoice: true });
          return interaction.reply({
            content: prev
              ? `🔴 Đã **TẮT** chế độ Treo Voice 24/7 tại <#${prev.channelId}> (tổng thời gian đã lưu: **\`${prev.totalStayText}\`**).`
              : 'ℹ️ Máy chủ hiện chưa bật chế độ Treo Voice 24/7.',
            flags: MessageFlags.Ephemeral
          });
        }
        const vc = interaction.member?.voice?.channel;
        if (!vc) {
          return interaction.reply({ content: '❌ Bạn cần vào một kênh thoại (Voice Channel) trước khi bật Treo Voice 24/7!', flags: MessageFlags.Ephemeral });
        }
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const r = await voice247.enableAnchor(client, guildId, vc.id, interaction.user.id);
        if (!r.ok) return interaction.editReply({ content: `❌ Không thể bật Treo Voice 24/7: ${r.error}` });
        const info = voice247.getAnchorStatusSummary(client, guildId);
        return interaction.editReply({
          content: `🟢 Đã kích hoạt **Treo Voice 24/7 Siêu Bền Bỉ** tại **${r.channelName}** (<#${vc.id}>)!\n> 🛡️ Bot sẽ tự giữ kết nối Opus Keepalive 24/7, tự nối lại nếu rớt mạng/restart và giữ nguyên tổng thời gian treo (**\`${info?.totalStayText || '0 giây'}\`**).`
        });
      }

      const anchor = voice247.getAnchor(guildId);
      const userVcId = interaction.member?.voice?.channelId;
      if (anchor && userVcId && String(anchor.channelId) !== String(userVcId)) {
        return interaction.reply({
          content: `🔒 Bot chính đang neo **Treo Voice 24/7** tại <#${anchor.channelId}>! Hãy dùng \`/music play\` để tự động gọi **Phân Thân** vào phòng của bạn, hoặc tắt neo bằng \`/music summon treo-247:False\`.`,
          flags: MessageFlags.Ephemeral
        });
      }

      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const res = await music.summonToVoice(interaction);
      if (!res.ok) return interaction.editReply({ content: res.error });
      return interaction.editReply({ content: `🎙️ Đã gọi bot vào kênh thoại **${res.channelName}**! Dùng \`/music play\` để phát nhạc.` });
    }

    if (sub === 'playskip' || sub === 'playtop') {
      if (!interaction.member?.voice?.channel) {
        return interaction.reply({ content: '❌ Bạn cần vào kênh thoại (Voice Channel) trước!', flags: MessageFlags.Ephemeral });
      }
      const query = interaction.options.getString('bai-hat', true);
      await interaction.deferReply();
      try {
        const tracks = await music.resolveTracks(query, interaction.user);
        if (!tracks.length) return interaction.editReply({ content: `❌ Không tìm thấy bài hát phù hợp cho \`${query}\`.` });
        const res = await music.connectAndPlay(interaction, tracks, { mode: sub });
        if (res.error) return interaction.editReply({ content: res.error });
        const cloneBadge = res.cloneIndex ? ` *(🧬 Phân Thân #${res.cloneIndex})*` : '';
        if (sub === 'playskip') {
          return interaction.editReply(`⚡ Đã bỏ qua bài cũ và phát ngay **${res.track.title}** (\`${res.track.durationText}\`)!${cloneBadge}`);
        }
        return interaction.editReply(res.started
          ? `🎶 Đã bắt đầu phát **${res.track.title}** (\`${res.track.durationText}\`)!${cloneBadge}`
          : `🔝 Đã chèn **${res.track.title}** lên vị trí **#1** của hàng chờ!${cloneBadge}`);
      } catch (err) {
        return interaction.editReply({ content: `❌ Lỗi phát nhạc: ${err.message}` });
      }
    }

    if (sub === 'like') {
      const action = interaction.options.getString('hanh-dong') || 'toggle';
      if (action === 'list') {
        const list = music.listLikedTracks(guildId, interaction.user.id, 20);
        const desc = list.length
          ? list.map((t, i) => `\`${i + 1}.\` **[${t.title}](${t.url})** — \`${t.durationText || music.formatDuration(t.durationSec)}\``).join('\n')
          : '*Bạn chưa thích bài hát nào. Khi đang nghe nhạc, dùng `/music like` để lưu!*';
        return interaction.reply({
          embeds: [gzwEmbed(interaction.client, {
            color: GZW_COLORS.primary,
            section: 'GZW Music • Bài Hát Yêu Thích',
            title: `❤️ Danh Sách Yêu Thích (${list.length} bài)`,
            description: desc
          })],
          flags: MessageFlags.Ephemeral
        });
      }
      if (action === 'playall') {
        if (!interaction.member?.voice?.channel) {
          return interaction.reply({ content: '❌ Bạn cần vào kênh thoại trước để phát danh sách yêu thích!', flags: MessageFlags.Ephemeral });
        }
        const list = music.listLikedTracks(guildId, interaction.user.id, 25);
        if (!list.length) return interaction.reply({ content: 'ℹ️ Danh sách yêu thích của bạn đang trống.', flags: MessageFlags.Ephemeral });
        await interaction.deferReply();
        const tracks = list.map((t) => ({ ...t, requesterId: interaction.user.id, requesterTag: interaction.user.username }));
        try {
          const res = await music.connectAndPlay(interaction, tracks);
          if (res.error) return interaction.editReply({ content: res.error });
          return interaction.editReply(`❤️ Đã nạp **${tracks.length} bài hát yêu thích** của bạn vào trình phát!`);
        } catch (err) {
          return interaction.editReply({ content: `❌ Không thể phát danh sách yêu thích: ${err.message}` });
        }
      }
      const userVcForLike = interaction.member?.voice?.channelId;
      const cloneForLike = userVcForLike ? require('../../services/musicClones').findCloneInChannel(guildId, userVcForLike) : null;
      const curTrackForLike = cloneForLike ? cloneForLike.queues.get(String(guildId))?.current : music.getQueue(guildId)?.current;
      if (!curTrackForLike) return interaction.reply({ content: 'ℹ️ Hiện không có bài hát nào đang phát để thích.', flags: MessageFlags.Ephemeral });
      const r = music.toggleLike(guildId, interaction.user.id, curTrackForLike);
      return interaction.reply({
        content: r.liked
          ? `❤️ Đã lưu **${r.track.title}** vào danh sách yêu thích của bạn!`
          : `💔 Đã bỏ thích **${r.track.title}** khỏi danh sách yêu thích.`,
        flags: MessageFlags.Ephemeral
      });
    }

    if (sub === 'doctor') {
      const d = music.getDiagnostics(guildId);
      const lvStatus = require('../../services/lavalink').getStatus();
      const v247 = require('../../services/voice247').getAnchorStatusSummary(client, guildId);
      const clonesList = require('../../services/musicClones').getCloneStatuses(guildId);
      const ok = (v) => (v ? '✅ Sẵn sàng' : '❌ Thiếu / Lỗi');
      return interaction.reply({
        embeds: [gzwEmbed(interaction.client, {
          color: (lvStatus.ready || (d.daveyInstalled && d.ffmpegAvailable)) ? GZW_COLORS.success : GZW_COLORS.warning,
          section: 'GZW Music • Chẩn Đoán Hệ Thống',
          title: '🩺 Music Audio Diagnostics',
          fields: [
            { name: '🚀 Lavalink v4 Remote', value: lvStatus.ready ? `✅ ${lvStatus.nodeName}` : '🟡 Đang tìm node', inline: true },
            { name: '🔐 DAVE E2EE (@snazzah/davey)', value: ok(d.daveyInstalled), inline: true },
            { name: '🎬 FFmpeg / yt-dlp', value: `${ok(d.ffmpegAvailable)} · ${ok(d.ytDlpAvailable)}`, inline: true },
            { name: '🎙️ Voice 24/7 Anchor', value: v247 ? `🟢 <#${v247.channelId}> (\`${v247.totalStayText}\`)` : '⚪ Tắt', inline: true },
            { name: '🧬 Phân Thân Music', value: `\`${clonesList.filter((c) => c.ready).length}/${clonesList.length}\` sẵn sàng`, inline: true },
            { name: '▶️ Audio Player', value: `\`${d.playerStatus}\``, inline: true }
          ],
          description: [
            d.currentTrack ? `🎶 **Đang phát:** ${d.currentTrack} *(Filter: \`${d.filter}\`)*` : '*Không có bài nào đang phát ở Bot Chính.*',
            d.lastError ? `⚠️ **Lỗi gần nhất:** \`${String(d.lastError).slice(0, 220)}\`` : ''
          ].filter(Boolean).join('\n')
        })],
        flags: MessageFlags.Ephemeral
      });
    }

    const userVcId = interaction.member?.voice?.channelId;
    const musicClones = require('../../services/musicClones');
    const activeClone = userVcId ? musicClones.findCloneInChannel(guildId, userVcId) : null;

    if (sub === 'nowplaying') {
      if (activeClone) return interaction.reply(musicClones.buildCloneNowPlayingPayload(activeClone, guildId, interaction.client));
      return interaction.reply(music.buildNowPlayingPayload(guildId, interaction.client));
    }

    if (sub === 'queue') {
      const page = interaction.options.getInteger('trang') ?? 1;
      if (activeClone) {
        return interaction.reply({ embeds: [musicClones.buildCloneQueueEmbed(activeClone, guildId, interaction.client, page)], allowedMentions: { parse: [] } });
      }
      return interaction.reply({ embeds: [music.buildQueueEmbed(guildId, interaction.client, page)], allowedMentions: { parse: [] } });
    }

    // Điều khiển trực tiếp Phân Thân nếu người dùng đang ngồi cùng phòng thoại với Phân Thân
    if (activeClone) {
      const cState = activeClone.queues.get(String(guildId));
      const tag = `[Phân Thân #${activeClone.index}]`;
      if (sub === 'pause') {
        const paused = musicClones.togglePauseOnClone(activeClone, guildId);
        return interaction.reply(paused ? `⏸️ ${tag} Đã tạm dừng phát nhạc.` : `▶️ ${tag} Đã tiếp tục phát nhạc.`);
      }
      if (sub === 'skip') {
        const skipped = await musicClones.skipOnClone(activeClone, guildId);
        return interaction.reply(skipped ? `⏭️ ${tag} Đã bỏ qua **${skipped.title}**.` : '⚠️ Không có bài nào đang phát.');
      }
      if (sub === 'previous') {
        const prev = await musicClones.previousOnClone(activeClone, guildId);
        return interaction.reply(prev ? `⏮️ ${tag} Đang phát lại **${prev.title}**.` : '⚠️ Không có bài hát nào trong lịch sử.');
      }
      if (sub === 'stop') {
        await musicClones.stopCloneInGuild(activeClone, guildId);
        return interaction.reply(`⏹️ ${tag} Đã dừng nhạc, xoá hàng chờ và rời kênh thoại.`);
      }
      if (sub === 'volume') {
        const vol = musicClones.setVolumeOnClone(activeClone, guildId, interaction.options.getInteger('muc', true));
        return interaction.reply(`🔊 ${tag} Đã chỉnh âm lượng thành **${vol}%**.`);
      }
      if (sub === 'loop') {
        const mode = musicClones.cycleLoopOnClone(activeClone, guildId, interaction.options.getString('che-do', true));
        const label = mode === 'track' ? '🔂 Lặp 1 bài' : mode === 'queue' ? '🔁 Lặp hàng chờ' : '➡️ Tắt lặp';
        return interaction.reply(`${tag} Chế độ lặp hiện tại: **${label}**.`);
      }
      if (sub === 'shuffle') {
        const ok = musicClones.shuffleOnClone(activeClone, guildId);
        return interaction.reply(ok ? `🔀 ${tag} Đã trộn ngẫu nhiên hàng chờ!` : '⚠️ Cần ít nhất 2 bài trong hàng chờ để trộn.');
      }
      if (sub === 'autoplay') {
        const on = interaction.options.getBoolean('kich-hoat', true);
        if (cState) cState.autoplay = on;
        return interaction.reply(on ? `♾️ ${tag} Đã **BẬT** Autoplay.` : `⚫ ${tag} Đã **TẮT** Autoplay.`);
      }
      if (sub === 'remove' && cState) {
        const pos = interaction.options.getInteger('vi-tri', true);
        if (pos > cState.queue.length) return interaction.reply({ content: `❌ Vị trí không hợp lệ (hàng chờ chỉ có ${cState.queue.length} bài).`, flags: MessageFlags.Ephemeral });
        const [removed] = cState.queue.splice(pos - 1, 1);
        return interaction.reply(`🗑️ ${tag} Đã xoá **${removed.title}** khỏi hàng chờ.`);
      }
      if (sub === 'clear' && cState) {
        const count = cState.queue.length;
        cState.queue = [];
        return interaction.reply(`🧹 ${tag} Đã xoá **${count}** bài khỏi hàng chờ.`);
      }
      if (sub === 'seek') {
        const sec = music.parseTimeToSeconds(interaction.options.getString('thoi-gian', true));
        if (sec === null) return interaction.reply({ content: '❌ Định dạng thời gian không hợp lệ (vd: `1:30` hoặc `90`).', flags: MessageFlags.Ephemeral });
        await interaction.deferReply();
        const res = await musicClones.seekOnClone(activeClone, guildId, sec);
        return interaction.editReply(res.ok ? `⏩ ${tag} Đã tua **${res.track.title}** tới **\`${music.formatDuration(res.positionSec)}\`**!` : `❌ ${res.error}`);
      }
      if (sub === 'jump' && cState?.current) {
        const delta = interaction.options.getInteger('giay', true);
        const cur = musicClones.getClonePositionSec(cState);
        const maxSec = cState.current.durationSec > 4 ? cState.current.durationSec - 2 : cur + Math.max(0, delta);
        const target = Math.max(0, Math.min(maxSec, cur + Math.round(Number(delta) || 0)));
        await interaction.deferReply();
        const res = await musicClones.seekOnClone(activeClone, guildId, target);
        return interaction.editReply(res.ok ? `⏩ ${tag} Đã tua **${res.track.title}** tới **\`${music.formatDuration(res.positionSec)}\`**!` : `❌ ${res.error}`);
      }
      if (sub === 'filter') {
        const key = interaction.options.getString('hieu-ung', true);
        await interaction.deferReply();
        const res = await musicClones.setFilterOnClone(activeClone, guildId, key);
        return interaction.editReply(res.ok ? `🎛️ ${tag} Đã chuyển hiệu ứng sang **${res.filter.emoji} ${res.filter.label}**!` : `❌ ${res.error}`);
      }
    }

    const state = music.getQueue(guildId);
    if (!state) {
      return interaction.reply({ content: 'ℹ️ Hiện không có trình phát nhạc nào đang chạy.', flags: MessageFlags.Ephemeral });
    }
    if (interaction.member?.voice?.channelId !== state.voiceChannelId) {
      return interaction.reply({ content: '❌ Bạn cần ở cùng kênh thoại với bot để điều khiển nhạc!', flags: MessageFlags.Ephemeral });
    }

    if (sub === 'pause') {
      const paused = music.togglePause(guildId);
      return interaction.reply(paused ? '⏸️ Đã tạm dừng phát nhạc.' : '▶️ Đã tiếp tục phát nhạc.');
    }

    if (sub === 'skip') {
      const skipped = await music.skipTrack(guildId);
      return interaction.reply(skipped ? `⏭️ Đã bỏ qua **${skipped.title}**.` : '⚠️ Không có bài nào đang phát.');
    }

    if (sub === 'previous') {
      const prev = await music.previousTrack(guildId);
      return interaction.reply(prev ? `⏮️ Đang phát lại **${prev.title}**.` : '⚠️ Không có bài hát nào trong lịch sử.');
    }

    if (sub === 'stop') {
      const anchored = require('../../services/voice247').isAnchored(guildId, state.voiceChannelId);
      music.destroyQueue(guildId);
      return interaction.reply(anchored
        ? '⏹️ Đã dừng nhạc & xoá hàng chờ (Bot chính vẫn giữ nguyên chế độ **Treo Voice 24/7** trong phòng!).'
        : '⏹️ Đã dừng nhạc, xoá hàng chờ và rời kênh thoại.');
    }

    if (sub === 'volume') {
      const vol = music.setVolume(guildId, interaction.options.getInteger('muc', true));
      return interaction.reply(`🔊 Đã chỉnh âm lượng thành **${vol}%**.`);
    }

    if (sub === 'loop') {
      const mode = music.cycleLoop(guildId, interaction.options.getString('che-do', true));
      const label = mode === 'track' ? '🔂 Lặp 1 bài' : mode === 'queue' ? '🔁 Lặp hàng chờ' : '➡️ Tắt lặp';
      return interaction.reply(`Chế độ lặp hiện tại: **${label}**.`);
    }

    if (sub === 'shuffle') {
      const ok = music.shuffleQueue(guildId);
      return interaction.reply(ok ? '🔀 Đã trộn ngẫu nhiên hàng chờ!' : '⚠️ Cần ít nhất 2 bài trong hàng chờ để trộn.');
    }

    if (sub === 'autoplay') {
      const on = interaction.options.getBoolean('kich-hoat', true);
      state.autoplay = on;
      return interaction.reply(on ? '♾️ Đã **BẬT** Autoplay (tự phát bài liên quan).' : '⚫ Đã **TẮT** Autoplay.');
    }

    if (sub === 'remove') {
      const pos = interaction.options.getInteger('vi-tri', true);
      if (pos > state.queue.length) {
        return interaction.reply({ content: `❌ Vị trí không hợp lệ (hàng chờ chỉ có ${state.queue.length} bài).`, flags: MessageFlags.Ephemeral });
      }
      const [removed] = state.queue.splice(pos - 1, 1);
      return interaction.reply(`🗑️ Đã xoá **${removed.title}** khỏi hàng chờ.`);
    }

    if (sub === 'clear') {
      const count = state.queue.length;
      state.queue = [];
      return interaction.reply(`🧹 Đã xoá **${count}** bài khỏi hàng chờ.`);
    }

    if (sub === 'seek') {
      const raw = interaction.options.getString('thoi-gian', true);
      const sec = music.parseTimeToSeconds(raw);
      if (sec === null) {
        return interaction.reply({ content: '❌ Định dạng thời gian không hợp lệ. Ví dụ đúng: `1:30`, `02:45` hoặc `90`.', flags: MessageFlags.Ephemeral });
      }
      await interaction.deferReply();
      try {
        const res = await music.seekTrack(guildId, sec);
        if (!res.ok) return interaction.editReply({ content: `❌ ${res.error}` });
        return interaction.editReply(`⏩ Đã tua **${res.track.title}** tới **\`${music.formatDuration(res.positionSec)}\`**!`);
      } catch (err) {
        return interaction.editReply({ content: `❌ Không thể tua bài hát: ${err.message}` });
      }
    }

    if (sub === 'filter') {
      const key = interaction.options.getString('hieu-ung', true);
      await interaction.deferReply();
      try {
        const res = await music.setFilter(guildId, key);
        if (!res.ok) return interaction.editReply({ content: `❌ ${res.error}` });
        return interaction.editReply(`🎛️ Đã chuyển hiệu ứng âm thanh sang **${res.filter.emoji} ${res.filter.label}**!`);
      } catch (err) {
        return interaction.editReply({ content: `❌ Không thể áp dụng hiệu ứng: ${err.message}` });
      }
    }

    if (sub === 'voteskip') {
      const res = await music.voteSkip(guildId, interaction.user.id, interaction.guild);
      if (!res.ok) return interaction.reply({ content: `❌ ${res.error}`, flags: MessageFlags.Ephemeral });
      if (res.skipped) {
        return interaction.reply(`🗳️ Đủ phiếu (\`${res.count}/${res.required}\`) — đã bỏ qua **${res.track?.title || 'bài hiện tại'}**!`);
      }
      return interaction.reply(res.already
        ? { content: `ℹ️ Bạn đã bỏ phiếu rồi (\`${res.count}/${res.required}\` phiếu để bỏ qua).`, flags: MessageFlags.Ephemeral }
        : `🗳️ <@${interaction.user.id}> bỏ phiếu bỏ qua (**\`${res.count}/${res.required}\`** phiếu cần thiết)!`);
    }

    if (sub === 'jump') {
      const delta = interaction.options.getInteger('giay', true);
      await interaction.deferReply();
      try {
        const res = await music.jumpTrack(guildId, delta);
        if (!res.ok) return interaction.editReply({ content: `❌ ${res.error}` });
        const verb = delta >= 0 ? `⏩ Tua tới \`+${delta}s\`` : `⏪ Lùi lại \`${delta}s\``;
        return interaction.editReply(`${verb} — **${res.track.title}** đang ở **\`${music.formatDuration(res.positionSec)}\`**!`);
      } catch (err) {
        return interaction.editReply({ content: `❌ Không thể tua: ${err.message}` });
      }
    }

    if (sub === 'leavecleanup') {
      const res = music.leaveCleanup(guildId, interaction.guild);
      return interaction.reply(res.removed > 0
        ? `🧹 Đã dọn **${res.removed} bài** của các thành viên đã rời kênh thoại (còn lại \`${res.remaining}\` bài trong hàng chờ).`
        : 'ℹ️ Tất cả người yêu cầu bài trong hàng chờ vẫn đang ở trong kênh thoại!');
    }
  }
};
