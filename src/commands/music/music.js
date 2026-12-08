'use strict';

const {
  SlashCommandBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  MessageFlags
} = require('discord.js');
const music = require('../../services/music');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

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
      .setDescription('Xoá toàn bộ hàng chờ (giữ nguyên bài đang phát)')),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guildId;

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

      if (res.started) {
        return interaction.editReply(
          tracks.length > 1
            ? `🎶 Đang phát **${res.track.title}** và đã thêm **${tracks.length - 1}** bài vào hàng chờ!`
            : `🎶 Đã bắt đầu phát **${res.track.title}** (\`${res.track.durationText}\`)!`
        );
      }

      const addedEmbed = gzwEmbed(interaction.client, {
        color: GZW_COLORS.success,
        section: 'Music System • Đã Thêm Vào Hàng Chờ',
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

    if (sub === 'nowplaying') {
      return interaction.reply(music.buildNowPlayingPayload(guildId, interaction.client));
    }

    if (sub === 'queue') {
      const page = interaction.options.getInteger('trang') ?? 1;
      return interaction.reply({ embeds: [music.buildQueueEmbed(guildId, interaction.client, page)], allowedMentions: { parse: [] } });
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
      music.destroyQueue(guildId);
      return interaction.reply('⏹️ Đã dừng nhạc, xoá hàng chờ và rời kênh thoại.');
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
  }
};
