'use strict';

const {
  SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  PermissionFlagsBits, ChannelType, MessageFlags
} = require('discord.js');
const db = require('../../database/db');
const social = require('../../services/social');

module.exports = {
  group: 'Cộng đồng',
  cooldown: 4,
  data: new SlashCommandBuilder()
    .setName('tinder')
    .setDescription('Ghép đôi 18+: tạo hồ sơ, lọc giới tính, Super Like, xem Match & chat riêng')
    .setDMPermission(false)
    .addSubcommand((sub) => sub
      .setName('form')
      .setDescription('Mở biểu mẫu Hồ sơ Hẹn Duyên có sẵn 3 ô tải ảnh trực tiếp (Ảnh 1, Ảnh 2, Ảnh 3)'))
    .addSubcommand((sub) => sub
      .setName('profile')
      .setDescription('Tạo hồ sơ Tinder 18+ (mỗi tài khoản Discord chỉ được tạo 1 hồ sơ)')
      .addIntegerOption((o) => o.setName('tuoi').setDescription('Xác nhận tuổi của bạn (18+)').setRequired(true).setMinValue(18).setMaxValue(99))
      .addStringOption((o) => o.setName('gioi-thieu').setDescription('Giới thiệu bản thân ngắn gọn').setRequired(true).setMinLength(10).setMaxLength(300))
      .addStringOption((o) => o.setName('tim-kiem').setDescription('Bạn đang tìm kiếm điều gì?').setRequired(true).addChoices(...social.INTENTS))
      .addStringOption((o) => o.setName('gioi-tinh').setDescription('Giới tính của bạn').addChoices(...social.GENDERS))
      .addStringOption((o) => o.setName('uu-tien').setDescription('Bạn muốn xem hồ sơ của ai?').addChoices(...social.PREFERENCES))
      .addStringOption((o) => o.setName('so-thich').setDescription('Sở thích / game cách nhau bởi dấu phẩy (vd: tft, Nhạc, Cà phê)').setMaxLength(120))
      .addStringOption((o) => o.setName('khu-vuc').setDescription('Khu vực / Tỉnh thành (vd: Hà Nội, TP.HCM)').setMaxLength(40))
      .addStringOption((o) => o.setName('biet-danh').setDescription('Tên hiển thị trên thẻ Tinder (duy nhất, tuỳ chọn)').setMaxLength(40))
      .addAttachmentOption((o) => o.setName('anh').setDescription('Thêm ảnh đầu tiên vào album Tinder (≤ 8 MB)')))
    .addSubcommand((sub) => sub
      .setName('edit')
      .setDescription('Chỉnh sửa hồ sơ Tinder hiện tại của bạn')
      .addIntegerOption((o) => o.setName('tuoi').setDescription('Cập nhật tuổi (18+)').setMinValue(18).setMaxValue(99))
      .addStringOption((o) => o.setName('gioi-thieu').setDescription('Cập nhật giới thiệu bản thân').setMinLength(10).setMaxLength(300))
      .addStringOption((o) => o.setName('tim-kiem').setDescription('Cập nhật mục đích tìm kiếm').addChoices(...social.INTENTS))
      .addStringOption((o) => o.setName('gioi-tinh').setDescription('Cập nhật giới tính').addChoices(...social.GENDERS))
      .addStringOption((o) => o.setName('uu-tien').setDescription('Cập nhật đối tượng muốn xem').addChoices(...social.PREFERENCES))
      .addStringOption((o) => o.setName('so-thich').setDescription('Cập nhật sở thích / game').setMaxLength(120))
      .addStringOption((o) => o.setName('khu-vuc').setDescription('Cập nhật khu vực / tỉnh thành').setMaxLength(40))
      .addStringOption((o) => o.setName('biet-danh').setDescription('Đổi biệt danh hiển thị (duy nhất)').setMaxLength(40)))
    .addSubcommand((sub) => sub
      .setName('add-photo')
      .setDescription('Thêm từ 1 đến 3 ảnh vào cùng thẻ Tinder của bạn (tối đa 3 ảnh)')
      .addAttachmentOption((o) => o.setName('anh-1').setDescription('Ảnh 1 tải lên từ máy/điện thoại (tối thiểu 1 ảnh nếu không dán link, ≤ 8 MB)'))
      .addAttachmentOption((o) => o.setName('anh-2').setDescription('Ảnh 2 (tuỳ chọn, ≤ 8 MB)'))
      .addAttachmentOption((o) => o.setName('anh-3').setDescription('Ảnh 3 (tuỳ chọn, ≤ 8 MB)'))
      .addStringOption((o) => o.setName('link-anh').setDescription('Hoặc dán link ảnh https:// (tuỳ chọn)').setMaxLength(500))
      .addStringOption((o) => o.setName('mo-ta').setDescription('Chú thích ngắn cho ảnh (tuỳ chọn)').setMaxLength(100)))
    .addSubcommand((sub) => sub
      .setName('my-profile')
      .setDescription('Xem hồ sơ Tinder của chính bạn kèm nút chỉnh sửa, công khai & quản lý'))
    .addSubcommand((sub) => sub
      .setName('photos')
      .setDescription('Xem trước thẻ Tinder + công khai hồ sơ & quản lý album ảnh'))
    .addSubcommand((sub) => sub
      .setName('public')
      .setDescription('Xem danh sách các hồ sơ đã công khai hoặc sẵn sàng để công khai')
      .addStringOption((o) => o.setName('che-do')
        .setDescription('Chọn danh sách muốn xem')
        .addChoices(
          { name: '🌐 Hồ sơ đang công khai', value: 'published' },
          { name: '📝 Hồ sơ sẵn sàng công khai (chưa công khai)', value: 'ready' }
        )))
    .addSubcommand((sub) => sub
      .setName('del-photo')
      .setDescription('Xoá 1 ảnh khỏi album Tinder theo số thứ tự (1..3)')
      .addIntegerOption((o) => o.setName('so-thu-tu').setDescription('Số thứ tự ảnh muốn xoá (xem ở /tinder photos)').setRequired(true).setMinValue(1).setMaxValue(3)))
    .addSubcommand((sub) => sub
      .setName('discover')
      .setDescription('Lướt khám phá hồ sơ phù hợp trong kênh Tinder'))
    .addSubcommand((sub) => sub
      .setName('matches')
      .setDescription('Xem danh sách những người bạn đã Match & mở chat riêng'))
    .addSubcommand((sub) => sub
      .setName('likes')
      .setDescription('Xem có bao nhiêu người đang thầm thích / Super Like bạn'))
    .addSubcommand((sub) => sub
      .setName('random')
      .setDescription('Vào/rời hàng chờ ghép đôi ngẫu nhiên'))
    .addSubcommand((sub) => sub
      .setName('match-chat')
      .setDescription('Mở lại private chat với người bạn đã match')
      .addUserOption((o) => o.setName('nguoi').setDescription('Người đã match với bạn').setRequired(true)))
    .addSubcommand((sub) => sub
      .setName('reset-passes')
      .setDescription('Làm mới các hồ sơ bạn đã bỏ qua để lướt lại từ đầu'))
    .addSubcommand((sub) => sub
      .setName('pause')
      .setDescription('Tạm ẩn hồ sơ Tinder của bạn'))
    .addSubcommand((sub) => sub
      .setName('erase')
      .setDescription('Xoá toàn bộ hồ sơ, lượt thích và lịch sử ghép đôi của bạn'))
    .addSubcommand((sub) => sub
      .setName('setup')
      .setDescription('(Quản trị) Cấu hình kênh Tinder 18+, danh mục phòng Match & tự đăng bảng')
      .addChannelOption((o) => o.setName('kenh').setDescription('Kênh Tinder 18+ (mặc định: kênh hiện tại)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
      .addChannelOption((o) => o.setName('category-match').setDescription('Category chứa phòng chat Match riêng tư (tuỳ chọn)').addChannelTypes(ChannelType.GuildCategory))
      .addBooleanOption((o) => o.setName('dang-panel').setDescription('Đăng luôn bảng Tinder vào kênh? (mặc định: Có)')))
    .addSubcommand((sub) => sub
      .setName('stats')
      .setDescription('Xem thống kê Tinder 18+ & Top hồ sơ được yêu thích nhất'))
    .addSubcommand((sub) => sub
      .setName('panel')
      .setDescription('(Quản trị) Đăng bảng giới thiệu & nút lướt Tinder nhanh (tự lưu kênh Tinder)')),

  async execute(interaction, client) {
    const guildId = interaction.guildId;
    const userId = interaction.user.id;
    const sub = interaction.options.getSubcommand();
    const replyPrivate = (payload) => interaction.reply(
      typeof payload === 'string'
        ? { content: payload, flags: MessageFlags.Ephemeral }
        : { ...payload, flags: MessageFlags.Ephemeral }
    );

    if (sub === 'form') {
      const existing = social.getDatingProfile(guildId, userId);
      const customId = existing ? 'dating:editmodal' : 'dating:profilemodal';
      return interaction.showModal(social.buildDatingFormModal(customId, existing));
    }

    if (sub === 'profile') {
      const att = interaction.options.getAttachment('anh');
      const created = social.createDatingProfile(guildId, userId, {
        age: interaction.options.getInteger('tuoi', true),
        bio: interaction.options.getString('gioi-thieu', true),
        lookingFor: interaction.options.getString('tim-kiem', true),
        gender: interaction.options.getString('gioi-tinh') || 'other',
        preference: interaction.options.getString('uu-tien') || 'all',
        interests: interaction.options.getString('so-thich') || '',
        location: interaction.options.getString('khu-vuc') || '',
        nickname: interaction.options.getString('biet-danh')
      });

      if (created.error === 'ALREADY_EXISTS') {
        const dupBanner = `⚠️ **Tài khoản Discord của bạn đã có hồ sơ Tinder (#${created.profile.profileNo || 1}) rồi!**\nMỗi tài khoản chỉ được tạo **1 hồ sơ duy nhất**.\n• Dùng \`/tinder edit\` để chỉnh sửa thông tin.\n• Dùng \`/tinder erase\` nếu muốn xoá hẳn để tạo mới.`;
        const existingCard = social.profileCardPayload(created.profile, interaction.user, { mode: 'self', bannerText: dupBanner });
        return interaction.reply({ ...existingCard, flags: MessageFlags.Ephemeral | existingCard.flags });
      }
      if (created.error === 'DUPLICATE_NICKNAME') {
        return replyPrivate('❌ Biệt danh (`biet-danh`) này đã có thành viên khác sử dụng trong server. Hãy chọn một biệt danh khác!');
      }

      if (att) await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const profile = created.profile;
      let photoNote = '';
      if (att) {
        const ingested = await social.ingestAttachmentPhoto(att).catch(() => ({ error: 'FETCH_FAILED' }));
        if (ingested.error === 'NOT_IMAGE') photoNote = '\n⚠️ Tệp đính kèm không phải ảnh hợp lệ nên chưa thêm vào album.';
        else if (ingested.error === 'TOO_LARGE') photoNote = '\n⚠️ Ảnh vượt quá **8 MB**, hãy chọn ảnh nhẹ hơn hoặc dán `link-anh` qua `/tinder add-photo`.';
        else if (ingested.error) photoNote = '\n⚠️ Không tải được tệp ảnh lúc này, hãy thử lại bằng `/tinder add-photo`.';
        else {
          const added = social.addDatingPhoto(guildId, userId, ingested);
          if (added.error === 'LIMIT') photoNote = `\nℹ️ Album đã đủ tối đa **${added.max}** ảnh (dùng \`/tinder photos\` để quản lý).`;
          else photoNote = `\n📸 Đã thêm ảnh vào album (**${added.count}/${social.MAX_DATING_PHOTOS}** ảnh).`;
        }
      }

      const banner = `✅ **Hồ sơ Tinder #${profile.profileNo || 1} đã được tạo!** Bấm nút **📢 Công khai hồ sơ** bên dưới để đăng lên kênh Tinder cho mọi người thấy, hoặc dùng \`/tinder add-photo\` để thêm tối đa ${social.MAX_DATING_PHOTOS} ảnh!${photoNote}`;
      const preview = social.profileCardPayload(profile, interaction.user, { mode: 'self', bannerText: banner });
      return att
        ? interaction.editReply(preview)
        : interaction.reply({ ...preview, flags: MessageFlags.Ephemeral | preview.flags });
    }

    if (sub === 'edit') {
      const updated = social.updateDatingProfile(guildId, userId, {
        age: interaction.options.getInteger('tuoi'),
        bio: interaction.options.getString('gioi-thieu'),
        lookingFor: interaction.options.getString('tim-kiem'),
        gender: interaction.options.getString('gioi-tinh'),
        preference: interaction.options.getString('uu-tien'),
        interests: interaction.options.getString('so-thich'),
        location: interaction.options.getString('khu-vuc'),
        nickname: interaction.options.getString('biet-danh')
      });
      if (updated.error === 'NOT_FOUND') {
        return replyPrivate('ℹ️ Bạn chưa có hồ sơ Tinder nào. Hãy dùng `/tinder profile` để tạo (mỗi tài khoản tối đa **1 hồ sơ**).');
      }
      if (updated.error === 'DUPLICATE_NICKNAME') {
        return replyPrivate('❌ Biệt danh này đã có thành viên khác trong server sử dụng. Vui lòng chọn biệt danh khác!');
      }
      if (updated.profile.isPublished) {
        await social.publishDatingProfile(interaction.guild, interaction.user, { fallbackChannel: interaction.channel }).catch(() => {});
      }
      const preview = social.profileCardPayload(updated.profile, interaction.user, {
        mode: 'self',
        bannerText: `✅ **Đã cập nhật hồ sơ Tinder #${updated.profile.profileNo || 1}!**${updated.profile.isPublished ? ' (Bài công khai đã được tự đồng bộ.)' : ''}`
      });
      return interaction.reply({ ...preview, flags: MessageFlags.Ephemeral | preview.flags });
    }

    if (sub === 'add-photo') {
      const profile = db.prepare('SELECT * FROM dating_profiles WHERE guildId = ? AND userId = ?').get(guildId, userId);
      if (!profile) {
        return replyPrivate('Hãy tạo hồ sơ bằng `/tinder profile` trước khi thêm ảnh nhé!');
      }
      const existingCount = social.getDatingPhotos(guildId, userId).length;
      const remaining = social.MAX_DATING_PHOTOS - existingCount;
      if (remaining <= 0) {
        return replyPrivate(`❌ Album của bạn đã đạt tối đa **${social.MAX_DATING_PHOTOS}/${social.MAX_DATING_PHOTOS} ảnh**. Dùng \`/tinder photos\` hoặc \`/tinder del-photo\` để xoá bớt trước nhé!`);
      }

      const atts = [
        interaction.options.getAttachment('anh-1'),
        interaction.options.getAttachment('anh-2'),
        interaction.options.getAttachment('anh-3')
      ].filter(Boolean);
      const link = interaction.options.getString('link-anh');
      const caption = interaction.options.getString('mo-ta') || '';
      const totalInputs = atts.length + (link ? 1 : 0);

      if (totalInputs === 0) {
        return replyPrivate('❌ Vui lòng chọn ít nhất **1 ảnh** (`anh-1`..`anh-3`) hoặc dán `link-anh` (tối đa 3 ảnh)!');
      }

      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      const queue = [
        ...atts.map((att, i) => ({ kind: 'att', att, label: `Ảnh ${i + 1}` })),
        ...(link ? [{ kind: 'url', url: link, label: 'Link ảnh' }] : [])
      ];

      let addedCount = 0;
      let skippedOverLimit = 0;
      const errors = [];

      for (const item of queue) {
        if (addedCount >= remaining) {
          skippedOverLimit++;
          continue;
        }
        let photoPayload;
        if (item.kind === 'att') {
          const ingested = await social.ingestAttachmentPhoto(item.att).catch(() => ({ error: 'FETCH_FAILED' }));
          if (ingested.error === 'NOT_IMAGE') { errors.push(`${item.label}: không phải ảnh hợp lệ`); continue; }
          if (ingested.error === 'TOO_LARGE') { errors.push(`${item.label}: vượt quá **8 MB**`); continue; }
          if (ingested.error) { errors.push(`${item.label}: không tải được tệp`); continue; }
          photoPayload = { ...ingested, caption };
        } else {
          photoPayload = { url: item.url, caption };
        }

        const res = social.addDatingPhoto(guildId, userId, photoPayload);
        if (res.error === 'INVALID_IMAGE') { errors.push(`${item.label}: link ảnh không hợp lệ (cần \`https://\`)`); continue; }
        if (res.error === 'LIMIT') { skippedOverLimit++; continue; }
        addedCount++;
      }

      if (addedCount === 0) {
        return interaction.editReply(`❌ Không thêm được ảnh nào:\n• ${errors.join('\n• ')}`);
      }

      if (profile.isPublished) {
        await social.publishDatingProfile(interaction.guild, interaction.user, { fallbackChannel: interaction.channel }).catch(() => {});
      }

      const finalCount = social.getDatingPhotos(guildId, userId).length;
      const notes = [
        `📸 Đã thêm **${addedCount} ảnh** vào thẻ Tinder (**${finalCount}/${social.MAX_DATING_PHOTOS}** ảnh).${finalCount > 1 ? ' Dùng nút **⬅️ / ➡️** bên dưới để chuyển ảnh!' : ''}`,
        skippedOverLimit ? `⚠️ Bỏ qua **${skippedOverLimit}** ảnh vì album chỉ giữ tối đa **${social.MAX_DATING_PHOTOS} ảnh**.` : null,
        errors.length ? `⚠️ Lỗi: ${errors.join('; ')}` : null
      ].filter(Boolean).join('\n');

      const preview = social.profileCardPayload(profile, interaction.user, { photoIdx: 0, mode: 'self', bannerText: notes });
      return interaction.editReply(preview);
    }

    if (sub === 'my-profile') {
      const profile = social.getDatingProfile(guildId, userId);
      if (!profile) {
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('dating:create_profile_btn').setLabel('Tạo Profile ngay').setEmoji('📝').setStyle(ButtonStyle.Success)
        );
        return interaction.reply({
          content: 'ℹ️ Bạn chưa có hồ sơ Tinder nào trong server này. Bấm nút bên dưới để tạo ngay nhé!',
          components: [row],
          flags: MessageFlags.Ephemeral
        });
      }
      const count = social.getDatingPhotos(guildId, userId).length;
      const banner = `🪪 **Hồ sơ Tinder của bạn (#${profile.profileNo || 1}):** Dùng các nút bên dưới để chỉnh sửa, công khai/gỡ, tạm ẩn hoặc quản lý ảnh (**${count}/${social.MAX_DATING_PHOTOS}** ảnh).`;
      const preview = social.profileCardPayload(profile, interaction.user, { mode: 'self', bannerText: banner });
      return interaction.reply({ ...preview, flags: MessageFlags.Ephemeral | preview.flags });
    }

    if (sub === 'photos') {
      const profile = db.prepare('SELECT * FROM dating_profiles WHERE guildId = ? AND userId = ?').get(guildId, userId);
      if (!profile) {
        return replyPrivate('Bạn chưa có hồ sơ Tinder. Dùng `/tinder profile` để tạo nhé!');
      }
      const count = social.getDatingPhotos(guildId, userId).length;
      const banner = count
        ? `📸 **Album Tinder của bạn (${count}/${social.MAX_DATING_PHOTOS} ảnh):** Dùng nút ⬅️ / ➡️ để xem, **📢 Công khai** hoặc **🗑️ Xoá ảnh**.`
        : `📷 Bạn chưa có ảnh nào trong album. Dùng \`/tinder add-photo\` để thêm tối đa **${social.MAX_DATING_PHOTOS} ảnh** nhé!`;
      const preview = social.profileCardPayload(profile, interaction.user, { mode: 'self', bannerText: banner });
      return interaction.reply({ ...preview, flags: MessageFlags.Ephemeral | preview.flags });
    }

    if (sub === 'public') {
      const mode = interaction.options.getString('che-do') || 'published';
      const payload = social.buildPublicDirectoryPayload(guildId, userId, mode);
      return interaction.reply({ ...payload, flags: MessageFlags.Ephemeral | payload.flags });
    }

    if (sub === 'del-photo') {
      const idx = interaction.options.getInteger('so-thu-tu', true);
      const removed = social.deleteDatingPhotoByIndex(guildId, userId, idx);
      if (!removed) {
        return replyPrivate(`❌ Không tìm thấy ảnh số **${idx}**. Dùng \`/tinder photos\` để kiểm tra lại nhé.`);
      }
      const left = social.getDatingPhotos(guildId, userId).length;
      return replyPrivate(`🗑️ Đã xoá ảnh số **${idx}** khỏi album Tinder (còn **${left}/${social.MAX_DATING_PHOTOS}** ảnh).`);
    }

    if (sub === 'discover') {
      const settings = social.getSocialSettings(guildId);
      if (!settings) return replyPrivate('Quản trị viên cần cấu hình kênh bằng `/setup social` trước.');
      if (interaction.channelId !== settings.tinderChannelId) {
        return replyPrivate(`Hãy dùng lệnh này trong <#${settings.tinderChannelId}>.`);
      }
      const profile = db.prepare('SELECT 1 FROM dating_profiles WHERE guildId = ? AND userId = ? AND age >= 18 AND enabled = 1')
        .get(guildId, userId);
      if (!profile) return replyPrivate('Hãy tạo hoặc bật hồ sơ bằng `/tinder profile` trước khi khám phá.');
      const payload = await social.browsePayload(interaction, client);
      return interaction.reply({ ...payload, flags: MessageFlags.Ephemeral | payload.flags });
    }

    if (sub === 'matches') {
      const matches = social.listMatches(guildId, userId);
      if (!matches.length) {
        return replyPrivate('💔 Bạn chưa có lượt Match nào trong server. Hãy dùng `/tinder discover` hoặc `/tinder random` để tìm người phù hợp!');
      }
      const lines = matches.map((m, idx) => {
        const chatNote = m.threadId ? ` — [💬 Mở chat](https://discord.com/channels/${guildId}/${m.threadId})` : ' — _Chưa mở chat (`/tinder match-chat`)_';
        return `${idx + 1}. <@${m.otherUserId}> · match <t:${Math.floor(m.createdAt / 1000)}:R>${chatNote}`;
      });
      const embed = new EmbedBuilder()
        .setColor(0xec4899)
        .setTitle(`💘 Danh sách Match của bạn (${matches.length})`)
        .setDescription(lines.join('\n').slice(0, 4000));
      return replyPrivate({ embeds: [embed], allowedMentions: { parse: [] } });
    }

    if (sub === 'likes') {
      const hints = social.listIncomingLikeHints(guildId, userId);
      if (!hints.length) {
        return replyPrivate('💌 Chưa có ai đang chờ match với bạn lúc này. Hãy cập nhật `/tinder profile` thật cuốn hút nhé!');
      }
      const supers = hints.filter((h) => h.isSuper).length;
      const lines = hints.map((h, i) => {
        const tag = h.isSuper ? '⭐ **Super Like**' : '💚 Thích';
        const g = social.genderLabels[h.gender] || 'Khác';
        const ints = h.interests ? ` · ✨ ${h.interests}` : '';
        return `${i + 1}. ${tag} · ${g}, ${h.age} tuổi${ints}`;
      });
      const embed = new EmbedBuilder()
        .setColor(0xf43f5e)
        .setTitle(`💖 Có ${hints.length} người đang thầm thích bạn!`)
        .setDescription([
          supers ? `🌟 Trong đó có **${supers} Super Like** dành riêng cho bạn!` : null,
          'Danh tính được giữ bí mật cho đến khi bạn cũng thích lại họ qua `/tinder discover`:',
          '',
          ...lines
        ].filter((x) => x !== null).join('\n').slice(0, 4000));
      return replyPrivate({ embeds: [embed] });
    }

    if (sub === 'random') {
      const settings = social.getSocialSettings(guildId);
      if (!settings) return replyPrivate('Quản trị viên cần cấu hình kênh bằng `/setup social` trước.');
      if (interaction.channelId !== settings.tinderChannelId) return replyPrivate(`Hãy dùng lệnh này trong <#${settings.tinderChannelId}>.`);
      const profile = db.prepare('SELECT 1 FROM dating_profiles WHERE guildId = ? AND userId = ? AND age >= 18 AND enabled = 1')
        .get(guildId, userId);
      if (!profile) return replyPrivate('Tạo hoặc bật hồ sơ 18+ bằng `/tinder profile` trước khi tìm người.');

      const result = social.queueRandomMatch(guildId, userId);
      if (result.state === 'cancelled') return replyPrivate('Đã rời hàng chờ ghép đôi.');
      if (result.state === 'queued') return replyPrivate('Bạn đã vào hàng chờ. Khi có người khác cũng chủ động tìm, bot sẽ ghép hai bạn. Dùng `/tinder random` lần nữa để hủy.');

      const chat = await social.createMatchChat(guildId, userId, result.otherUserId, client);
      const other = await client.users.fetch(result.otherUserId).catch(() => null);
      if (chat.threadId) {
        const row = social.chatLinkRow(guildId, chat.threadId);
        await other?.send({ content: '💚 Bạn đã được ghép đôi với một thành viên đang tìm kết nối. Mở private chat trong server:', components: [row] }).catch(() => {});
        return replyPrivate({ content: `💚 Đã ghép đôi thành công${other ? ` với **${other.username}**` : ''}.`, components: [row] });
      }
      await other?.send('💚 Bạn đã được ghép đôi với một thành viên đang tìm kết nối. Chat riêng chưa mở được; hãy thử lại bằng `/tinder match-chat`.').catch(() => {});
      return replyPrivate(`💚 Đã ghép đôi${other ? ` với **${other.username}**` : ''}, nhưng ${chat.error || 'chat riêng chưa mở được'}`);
    }

    if (sub === 'match-chat') {
      const other = interaction.options.getUser('nguoi', true);
      if (other.id === userId) return replyPrivate('Hãy chọn người đã match với bạn.');
      const chat = await social.createMatchChat(guildId, userId, other.id, client);
      if (!chat.threadId) return replyPrivate(chat.error || 'Không thể mở chat riêng lúc này.');
      return replyPrivate({ content: 'Chat riêng của hai bạn đã sẵn sàng:', components: [social.chatLinkRow(guildId, chat.threadId)] });
    }

    if (sub === 'reset-passes') {
      const count = social.resetPasses(guildId, userId);
      return replyPrivate(count
        ? `🔄 Đã làm mới **${count}** hồ sơ bạn từng bỏ qua. Dùng \`/tinder discover\` để lướt lại nhé!`
        : 'ℹ️ Bạn chưa bỏ qua hồ sơ nào.');
    }

    if (sub === 'pause') {
      await social.unpublishDatingProfile(interaction.guild, guildId, userId);
      const changed = social.pauseProfile(guildId, userId);
      return replyPrivate(changed ? '✅ Hồ sơ Tinder đã được tạm ẩn (và gỡ khỏi bài công khai).' : 'Bạn chưa có hồ sơ Tinder.');
    }

    if (sub === 'erase') {
      await social.unpublishDatingProfile(interaction.guild, guildId, userId);
      const changed = social.eraseProfile(guildId, userId);
      return replyPrivate(changed ? '✅ Hồ sơ, ảnh, lượt thích/bỏ qua và bài công khai đã được xoá khỏi server này.' : 'Bạn chưa có hồ sơ Tinder.');
    }

    if (sub === 'setup') {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        return replyPrivate('❌ Bạn cần quyền **Quản lý máy chủ** để cấu hình Tinder.');
      }
      const targetChannel = interaction.options.getChannel('kenh') || interaction.channel;
      const matchCat = interaction.options.getChannel('category-match');
      const postPanel = interaction.options.getBoolean('dang-panel') ?? true;

      const me = interaction.guild.members.me || await interaction.guild.members.fetchMe().catch(() => null);
      const hasPerm = Boolean(
        me?.permissions?.has(PermissionFlagsBits.Administrator)
        || targetChannel?.permissionsFor?.(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])
      );
      if (!hasPerm) {
        return replyPrivate(`❌ Bot thiếu quyền **Xem kênh / Gửi tin nhắn / Nhúng liên kết** trong ${targetChannel}.`);
      }

      const patch = { tinderChannelId: targetChannel.id };
      if (matchCat) patch.tinderMatchCategoryId = matchCat.id;
      const saved = social.saveSocialSettings(interaction.guildId, patch);

      let panelPosted = false;
      if (postPanel) {
        panelPosted = await targetChannel.send(social.buildTinderPanelPayload()).then(() => true).catch(() => false);
      }

      return replyPrivate([
        '✅ **Đã cấu hình Tinder 18+ thành công!**',
        `• 💘 **Kênh Tinder:** <#${saved.tinderChannelId}>`,
        saved.tinderMatchCategoryId ? `• 📁 **Danh mục phòng Match:** <#${saved.tinderMatchCategoryId}>` : null,
        panelPosted ? `• 📌 Đã đăng bảng Tinder 18+ tại <#${targetChannel.id}>.` : null
      ].filter(Boolean).join('\n'));
    }

    if (sub === 'stats') {
      const st = social.getTinderStats(guildId);
      const topLines = st.topProfiles.length
        ? st.topProfiles.map((p, i) => `${i + 1}. **#${p.profileNo || '?'} ${p.nickname || `<@${p.userId}>`}** (${p.age}t) — 💖 **${p.likesCount}** thích`).join('\n')
        : '_Chưa có lượt thích nào._';
      const embed = new EmbedBuilder()
        .setColor(0xec4899)
        .setTitle('💘 Thống Kê Tinder 18+ Server')
        .addFields(
          { name: '🪪 Tổng hồ sơ', value: `**${st.totalProfiles}** (${st.activeProfiles} đang bật · ${st.publishedProfiles} công khai)`, inline: false },
          { name: '💚 Tổng Match', value: `**${st.totalMatches}** cặp`, inline: true },
          { name: '💖 Tổng lượt thích', value: `**${st.totalLikes}** (⭐ ${st.totalSuperLikes} Super Like)`, inline: true },
          { name: '🏆 Hồ sơ hot nhất', value: topLines, inline: false }
        )
        .setTimestamp();
      return interaction.reply({ embeds: [embed], allowedMentions: { parse: [] } });
    }

    if (sub === 'panel') {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        return replyPrivate('❌ Bạn cần quyền **Quản lý máy chủ** để đăng bảng Tinder.');
      }
      const settings = social.getSocialSettings(guildId);
      const target = settings?.tinderChannelId
        ? (await interaction.guild.channels.fetch(settings.tinderChannelId).catch(() => null)) || interaction.channel
        : interaction.channel;
      if (!settings?.tinderChannelId) {
        social.saveSocialSettings(guildId, { tinderChannelId: target.id });
      }
      await target.send(social.buildTinderPanelPayload());
      return replyPrivate(`✅ Đã đăng bảng Tinder tại ${target}${!settings?.tinderChannelId ? ' (và tự lưu làm kênh Tinder mặc định)' : ''}.`);
    }
  }
};
