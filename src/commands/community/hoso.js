const {
  ActionRowBuilder, MessageFlags, ModalBuilder, SlashCommandBuilder,
  TextInputBuilder, TextInputStyle
} = require('discord.js');
const store = require('../../database/profileCards');
const { buildView } = require('../../services/profileCardView');

const MAX_MEDIA = 6;
const MAX_BYTES = 8 * 1024 * 1024;
const VIEW_TIMEOUT_MS = 5 * 60 * 1000;
const MODAL_TIMEOUT_MS = 5 * 60 * 1000;
const NO_PINGS = { parse: [] };

class UserError extends Error {}
const ephemeral = (content) => ({ content, flags: MessageFlags.Ephemeral });

function field(id, label, style, { required = true, max, value, placeholder } = {}) {
  const input = new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setRequired(required).setMaxLength(max);
  if (placeholder) input.setPlaceholder(placeholder);
  if (value) input.setValue(String(value));
  return new ActionRowBuilder().addComponents(input);
}

async function download(attachment) {
  const type = String(attachment.contentType || '').split(';')[0].trim().toLowerCase();
  const ext = store.TYPES[type];
  if (!ext) throw new UserError('Chỉ nhận ảnh png/jpg/webp/gif hoặc video mp4/webm.');
  if (attachment.size > MAX_BYTES) throw new UserError(`Tệp quá nặng, tối đa ${MAX_BYTES / 1024 / 1024} MB.`);
  if (!/(^|\.)discordapp\.(com|net)$/.test(new URL(attachment.url).hostname)) throw new UserError('Nguồn tệp không hợp lệ.');
  const res = await fetch(attachment.url, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new UserError('Không tải được tệp từ Discord, hãy thử lại.');
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length > MAX_BYTES) throw new UserError(`Tệp quá nặng, tối đa ${MAX_BYTES / 1024 / 1024} MB.`);
  return { buffer, ext };
}

async function createOrEdit(interaction) {
  const { guildId, user } = interaction;
  const old = store.get(guildId, user.id);
  const customId = `hoso_modal_${user.id}`;
  const modal = new ModalBuilder().setCustomId(customId).setTitle(old ? 'Sửa hồ sơ' : 'Tạo hồ sơ').addComponents(
    field('name', 'Tên', TextInputStyle.Short, { max: 40, value: old?.name }),
    field('nickname', 'Biệt danh', TextInputStyle.Short, { required: false, max: 40, value: old?.nickname }),
    field('age', 'Tuổi', TextInputStyle.Short, { max: 3, value: old?.age }),
    field('hobbies', 'Sở thích', TextInputStyle.Short, { required: false, max: 150, value: old?.hobbies, placeholder: 'Ví dụ: nghe nhạc, du lịch, nấu ăn' }),
    field('bio', 'Giới thiệu bản thân', TextInputStyle.Paragraph, { required: false, max: 400, value: old?.bio })
  );
  await interaction.showModal(modal);
  const submit = await interaction.awaitModalSubmit({ time: MODAL_TIMEOUT_MS, filter: (item) => item.customId === customId && item.user.id === user.id }).catch(() => null);
  if (!submit) return;
  const text = (id) => submit.fields.getTextInputValue(id).trim();
  const age = /^\d{1,3}$/.test(text('age')) ? Number.parseInt(text('age'), 10) : NaN;
  if (!Number.isInteger(age) || age < 1 || age > store.MAX_AGE) {
    return submit.reply(ephemeral(`❌ Tuổi phải là số từ 1 đến ${store.MAX_AGE}. Hãy chạy lại /hoso tao.`));
  }
  if (!text('name')) return submit.reply(ephemeral('❌ Tên không được để trống.'));
  store.save(guildId, user.id, { name: text('name'), nickname: text('nickname'), age, hobbies: text('hobbies'), bio: text('bio') });
  const hint = (old?.media.length ?? 0) === 0 ? '\nThêm ảnh bằng /hoso anh them, xem thẻ bằng /hoso xem.' : '\nXem thẻ bằng /hoso xem.';
  return submit.reply(ephemeral(`✅ Đã ${old ? 'cập nhật' : 'tạo'} hồ sơ.${hint}`));
}

async function view(interaction) {
  const { guildId } = interaction;
  const viewerId = interaction.user.id;
  const target = interaction.options.getUser('nguoi') ?? interaction.user;
  if (!store.get(guildId, target.id)) {
    return interaction.reply(ephemeral(target.id === viewerId ? 'Bạn chưa có hồ sơ. Dùng /hoso tao để tạo.' : `${target.username} chưa có hồ sơ.`));
  }
  let page = 0;
  const render = (disabled = false) => {
    const profile = store.get(guildId, target.id);
    if (!profile) return null;
    const v = buildView(profile, page, { likes: store.countLikes(guildId, target.id), liked: store.hasLiked(guildId, target.id, viewerId), canLike: target.id !== viewerId, disabled });
    page = v.page;
    return { components: [v.container], files: v.files, flags: MessageFlags.IsComponentsV2 };
  };
  await interaction.reply({ ...render(), allowedMentions: NO_PINGS });
  const message = await interaction.fetchReply();
  const collector = message.createMessageComponentCollector({ filter: (item) => item.customId.startsWith('hoso_') && item.customId !== 'hoso_page', time: VIEW_TIMEOUT_MS });
  collector.on('collect', async (item) => {
    if (item.user.id !== viewerId) return item.reply(ephemeral('Chỉ người mở thẻ mới thao tác được. Hãy dùng /hoso xem để tự xem.')).catch(() => {});
    if (item.customId === 'hoso_next') page += 1;
    else if (item.customId === 'hoso_prev') page -= 1;
    else if (item.customId === 'hoso_like' && target.id !== viewerId) store.toggleLike(guildId, target.id, viewerId);
    const payload = render();
    if (!payload) {
      collector.stop('deleted');
      return item.update({ components: [], files: [], attachments: [], content: 'Hồ sơ này không còn nữa.', flags: 0 }).catch(() => {});
    }
    await item.update({ ...payload, attachments: [] }).catch(() => {});
  });
  collector.on('end', () => {
    const payload = render(true);
    if (payload) interaction.editReply({ ...payload, attachments: [] }).catch(() => {});
  });
}

async function destroy(interaction) {
  if (!interaction.options.getBoolean('xacnhan')) return interaction.reply(ephemeral('Chọn xacnhan: True để xác nhận xoá.'));
  const ok = store.remove(interaction.guildId, interaction.user.id);
  return interaction.reply(ephemeral(ok ? '🗑️ Đã xoá hồ sơ và toàn bộ ảnh của bạn.' : 'Bạn chưa có hồ sơ.'));
}

async function photos(interaction, sub) {
  const { guildId, user } = interaction;
  const profile = store.get(guildId, user.id);
  if (!profile) return interaction.reply(ephemeral('Bạn chưa có hồ sơ. Dùng /hoso tao trước.'));
  const position = interaction.options.getInteger('vitri');
  if (sub !== 'them' && (position < 1 || position > profile.media.length)) return interaction.reply(ephemeral(`Vị trí không hợp lệ. Bạn đang có ${profile.media.length} ảnh/video.`));
  if (sub === 'xoa') {
    const [name] = profile.media.splice(position - 1, 1);
    store.setMedia(guildId, user.id, profile.media);
    store.removeFile(name);
    return interaction.reply(ephemeral(`🗑️ Đã xoá mục số ${position}. Còn ${profile.media.length}/${MAX_MEDIA}.`));
  }
  if (sub === 'them' && profile.media.length >= MAX_MEDIA) return interaction.reply(ephemeral(`Mỗi hồ sơ tối đa ${MAX_MEDIA} ảnh/video.`));
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    const { buffer, ext } = await download(interaction.options.getAttachment('tep', true));
    const name = store.saveFile(guildId, user.id, buffer, ext);
    const fresh = store.get(guildId, user.id);
    if (!fresh) { store.removeFile(name); return interaction.editReply('Hồ sơ không còn nữa.'); }
    if (sub === 'them') {
      if (fresh.media.length >= MAX_MEDIA) { store.removeFile(name); return interaction.editReply(`Đã đủ ${MAX_MEDIA} ảnh/video.`); }
      fresh.media.push(name);
      store.setMedia(guildId, user.id, fresh.media);
      return interaction.editReply(`✅ Đã thêm vào vị trí ${fresh.media.length}/${MAX_MEDIA}.`);
    }
    const index = Math.min(position, fresh.media.length) - 1;
    const [old] = fresh.media.splice(index, 1, name);
    store.setMedia(guildId, user.id, fresh.media);
    store.removeFile(old);
    return interaction.editReply(`✅ Đã thay mục số ${index + 1}.`);
  } catch (err) {
    if (err instanceof UserError) return interaction.editReply(`❌ ${err.message}`);
    throw err;
  }
}

async function handleCardButton(interaction) {
  const [, action, targetId] = interaction.customId.split(':');
  if (action === 'open') return createOrEdit(interaction);
  if (action !== 'view' || !targetId) return interaction.reply(ephemeral('Nút hồ sơ không hợp lệ.'));

  const guildId = interaction.guildId;
  const viewerId = interaction.user.id;
  const profile = store.get(guildId, targetId);
  if (!profile) return interaction.reply(ephemeral('Thành viên này chưa có thẻ hồ sơ.'));

  let page = 0;
  const render = (disabled = false) => {
    const fresh = store.get(guildId, targetId);
    if (!fresh) return null;
    const card = buildView(fresh, page, {
      likes: store.countLikes(guildId, targetId),
      liked: store.hasLiked(guildId, targetId, viewerId),
      canLike: targetId !== viewerId,
      disabled
    });
    page = card.page;
    return { components: [card.container], files: card.files, flags: MessageFlags.IsComponentsV2 };
  };

  await interaction.reply({ ...render(), allowedMentions: NO_PINGS });
  const message = await interaction.fetchReply();
  const collector = message.createMessageComponentCollector({
    filter: (item) => item.customId.startsWith('hoso_') && item.customId !== 'hoso_page',
    time: VIEW_TIMEOUT_MS
  });
  collector.on('collect', async (item) => {
    if (item.user.id !== viewerId) return item.reply(ephemeral('Chỉ người mở thẻ mới thao tác được.')).catch(() => {});
    if (item.customId === 'hoso_next') page += 1;
    else if (item.customId === 'hoso_prev') page -= 1;
    else if (item.customId === 'hoso_like' && targetId !== viewerId) store.toggleLike(guildId, targetId, viewerId);
    const payload = render();
    if (!payload) return collector.stop('deleted');
    await item.update({ ...payload, attachments: [] }).catch(() => {});
  });
  collector.on('end', () => {
    const payload = render(true);
    if (payload) interaction.editReply({ ...payload, attachments: [] }).catch(() => {});
  });
}

module.exports = {
  start: createOrEdit,
  handleCardButton,
  data: new SlashCommandBuilder().setName('hoso').setDescription('Hồ sơ cá nhân: tạo, sửa, thêm ảnh, xem thẻ')
    .addSubcommand((s) => s.setName('tao').setDescription('Tạo hồ sơ mới hoặc sửa hồ sơ của bạn'))
    .addSubcommand((s) => s.setName('xem').setDescription('Xem thẻ hồ sơ').addUserOption((o) => o.setName('nguoi').setDescription('Xem hồ sơ của ai').setRequired(false)))
    .addSubcommand((s) => s.setName('xoa').setDescription('Xoá hồ sơ và toàn bộ ảnh của bạn').addBooleanOption((o) => o.setName('xacnhan').setDescription('Chọn True để xác nhận xoá').setRequired(true)))
    .addSubcommandGroup((g) => g.setName('anh').setDescription('Quản lý ảnh/video trong hồ sơ')
      .addSubcommand((s) => s.setName('them').setDescription('Thêm ảnh hoặc video').addAttachmentOption((o) => o.setName('tep').setDescription('Ảnh hoặc video').setRequired(true)))
      .addSubcommand((s) => s.setName('xoa').setDescription('Xoá ảnh hoặc video').addIntegerOption((o) => o.setName('vitri').setDescription('Số thứ tự').setRequired(true).setMinValue(1).setMaxValue(MAX_MEDIA)))
      .addSubcommand((s) => s.setName('thay').setDescription('Thay ảnh hoặc video').addIntegerOption((o) => o.setName('vitri').setDescription('Số thứ tự').setRequired(true).setMinValue(1).setMaxValue(MAX_MEDIA)).addAttachmentOption((o) => o.setName('tep').setDescription('Tệp mới').setRequired(true)))),
  cooldown: 3,
  async execute(interaction) {
    const group = interaction.options.getSubcommandGroup(false);
    const sub = interaction.options.getSubcommand();
    if (group === 'anh') return photos(interaction, sub);
    if (sub === 'tao') return createOrEdit(interaction);
    if (sub === 'xem') return view(interaction);
    if (sub === 'xoa') return destroy(interaction);
  }
};
