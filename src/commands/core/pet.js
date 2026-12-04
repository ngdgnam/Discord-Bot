const {
  SlashCommandBuilder, EmbedBuilder, AttachmentBuilder, MessageFlags
} = require('discord.js');
const db = require('../../database/db');
const eco = require('../../database/economy');
const gzw = require('../../config/core');
const { zodiacPets, sinPets, petById, zodiacById, sinById } = require('../../services/petCatalog');
const {
  FEED_COOLDOWN_MS, PLAY_COOLDOWN_MS, cooldownRemaining, getAssetPath, getPet,
  getPetProfile, getUnlockedSins, listCollection, setActivePet, speciesFamily, startPet
} = require('../../services/pets');

const sinChoices = sinPets.map((pet) => ({
  name: `${pet.emoji} ${pet.name} — ${pet.creature}`.slice(0, 100),
  value: pet.id
}));

function petResponse(pet) {
  const species = petById.get(pet.species);
  const sin = pet.sinSpecies && sinById.get(pet.sinSpecies);
  const family = speciesFamily(pet.species);
  const image = new AttachmentBuilder(getAssetPath(pet), { name: 'pet.gif' });
  const embed = new EmbedBuilder()
    .setColor(pet.fused && sin ? Number.parseInt(species.color.slice(1), 16) : gzw.brandColor)
    .setTitle(`${species?.emoji || '🐾'} ${pet.name}`)
    .setDescription(pet.fused && sin
      ? `**Hình thái Fusion:** ${species.name} × ${sin.name}\n${species.lore}\n${sin.lore}`
      : species?.lore || 'Một người bạn đồng hành đang chờ bạn chăm sóc.')
    .addFields(
      { name: 'Loài', value: species?.name || pet.species, inline: true },
      { name: 'Cấp', value: String(pet.level), inline: true },
      { name: 'Mã pet', value: `#${pet.petId}`, inline: true },
      { name: 'Kinh nghiệm', value: `${pet.xp}/${pet.level * 100}`, inline: true },
      { name: 'No bụng', value: `${pet.hunger}/100`, inline: true },
      { name: 'Hạnh phúc', value: `${pet.happiness}/100`, inline: true },
      { name: family === 'zodiac' ? 'Cung hoàng đạo' : 'Hệ pet', value: family === 'zodiac' ? `${species.sign} ${species.name}` : 'Pet đồng hành cổ điển', inline: true },
      { name: 'Linh thú Đại Tội', value: sin ? `${sin.emoji} ${sin.name}` : 'Chưa kết nối · mở khóa qua nhiệm vụ/sự kiện', inline: true },
      { name: 'Hình thái', value: pet.fused && sin ? '✨ Fusion đang hoạt động' : 'Dạng linh thú cơ bản', inline: true }
    )
    .setImage('attachment://pet.gif')
    .setFooter({ text: 'Nhu cầu giảm dần theo thời gian; chăm sóc thường xuyên để giữ pet vui vẻ.' });
  return { embeds: [embed], files: [image], flags: MessageFlags.Ephemeral };
}

function cooldownMessage(action, remaining) {
  const nextAt = Math.ceil((Date.now() + remaining) / 1000);
  return `Pet cần nghỉ sau lần ${action} trước. Thử lại <t:${nextAt}:R>.`;
}

function codexEmbed(guildId, userId, showOnlySins) {
  const zodiacText = zodiacPets.map((pet) => `${pet.sign} **${pet.name}** — ${pet.creature}`).join('\n');
  const unlocked = new Set(getUnlockedSins(guildId, userId).map((row) => row.sinSpecies));
  const sinText = sinPets.map((sin) =>
    `${unlocked.has(sin.id) ? '✅' : '🔒'} ${sin.emoji} **${sin.name}** — ${sin.creature}`).join('\n');
  const embed = new EmbedBuilder().setColor(gzw.brandColor)
    .setTitle(showOnlySins ? '🔒 Tiến trình Đại Tội' : '📖 Bộ sưu tập linh thú')
    .setDescription(showOnlySins
      ? 'Linh thú Đại Tội được mở khóa qua nhiệm vụ và sự kiện; không chọn trực tiếp khi tạo pet.'
      : 'Dùng `/pet start` để nhận Zodiac theo ngày/tháng sinh. Sin mở qua nhiệm vụ và sự kiện; Fusion mở ở cấp 5.');
  if (!showOnlySins) embed.addFields({ name: '12 linh thú hoàng đạo', value: zodiacText });
  embed.addFields({ name: '7 linh thú Đại Tội', value: sinText });
  return embed;
}

async function handlePetButton(interaction) {
  const action = interaction.customId.split(':')[1];
  const guildId = interaction.guildId;
  const userId = interaction.user.id;

  if (action === 'start') {
    const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder } = require('discord.js');
    const modal = new ModalBuilder().setCustomId('pet:start:modal').setTitle('Nhận linh thú Zodiac');
    modal.addComponents(
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('ngay').setLabel('Ngày sinh').setStyle(TextInputStyle.Short).setRequired(true).setMinLength(1).setMaxLength(2).setPlaceholder('1 - 31')),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('thang').setLabel('Tháng sinh').setStyle(TextInputStyle.Short).setRequired(true).setMinLength(1).setMaxLength(2).setPlaceholder('1 - 12')),
      new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('ten').setLabel('Tên pet').setStyle(TextInputStyle.Short).setRequired(true).setMinLength(1).setMaxLength(30))
    );
    return interaction.showModal(modal);
  }

  if (action === 'status') {
    const pet = getPet(guildId, userId);
    if (!pet) return interaction.reply({ content: 'Bạn chưa có pet. Bấm **Nhận pet** để bắt đầu.', flags: MessageFlags.Ephemeral });
    return interaction.reply(petResponse(pet));
  }

  if (action === 'collection') {
    const collection = listCollection(guildId, userId);
    if (!collection.length) return interaction.reply({ content: 'Bộ sưu tập trống. Bấm **Nhận pet** để bắt đầu.', flags: MessageFlags.Ephemeral });
    const lines = collection.slice(0, 25).map((ownedPet) => {
      const species = petById.get(ownedPet.species);
      const sign = zodiacById.get(ownedPet.species)?.sign || species?.emoji || '🐾';
      return `${ownedPet.isActive ? '⭐' : '　'} \`#${ownedPet.petId}\` ${sign} **${ownedPet.name}** — ${species?.name || ownedPet.species}, cấp ${ownedPet.level}`;
    });
    const embed = new EmbedBuilder().setColor(gzw.brandColor).setTitle(`🐾 Bộ sưu tập (${collection.length})`).setDescription(lines.join('\n')).setFooter({ text: 'Dùng /pet active id:<mã pet> để đổi pet.' });
    return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  }

  if (action === 'feed' || action === 'play') {
    const pet = getPet(guildId, userId);
    if (!pet) return interaction.reply({ content: 'Bạn chưa có pet. Bấm **Nhận pet** để bắt đầu.', flags: MessageFlags.Ephemeral });
    const now = Date.now();
    if (action === 'feed') {
      const remaining = cooldownRemaining(pet.lastFedAt, FEED_COOLDOWN_MS, now);
      if (remaining > 0) return interaction.reply({ content: cooldownMessage('cho ăn', remaining), flags: MessageFlags.Ephemeral });
      db.prepare(`UPDATE pet_collection SET hunger = MIN(100, hunger + 35), happiness = MIN(100, happiness + 5), lastFedAt = ? WHERE petId = ? AND guildId = ? AND userId = ?`).run(now, pet.petId, guildId, userId);
      return interaction.reply({ content: `🍎 **${getPet(guildId, userId).name}** đã no hơn và vui hơn!`, ...petResponse(getPet(guildId, userId)) });
    }
    const remaining = cooldownRemaining(pet.lastPlayedAt, PLAY_COOLDOWN_MS, now);
    if (remaining > 0) return interaction.reply({ content: cooldownMessage('chơi', remaining), flags: MessageFlags.Ephemeral });
    const spent = eco.spendCoins(guildId, userId, 20, 'pet_play', `Chơi cùng pet ${pet.name}`);
    if (!spent.ok) return interaction.reply({ content: 'Chơi cùng pet cần 20 tiền ảo.', flags: MessageFlags.Ephemeral });
    let xp = pet.xp + 25;
    let level = pet.level;
    while (xp >= level * 100) { xp -= level * 100; level += 1; }
    db.prepare(`UPDATE pet_collection SET level = ?, xp = ?, happiness = MIN(100, happiness + 15), hunger = MAX(0, hunger - 10), lastPlayedAt = ? WHERE petId = ? AND guildId = ? AND userId = ?`).run(level, xp, now, pet.petId, guildId, userId);
    return interaction.reply({ content: `🎾 Chơi cùng **${pet.name}** (+25 XP, -20 tiền ảo).`, ...petResponse(getPet(guildId, userId)) });
  }

  if (action === 'sins') return interaction.reply({ embeds: [codexEmbed(guildId, userId, true)], flags: MessageFlags.Ephemeral });
  if (action === 'codex') return interaction.reply({ embeds: [codexEmbed(guildId, userId, false)], flags: MessageFlags.Ephemeral });

  const pet = getPet(guildId, userId);
  if (!pet) return interaction.reply({ content: 'Bạn chưa có pet. Bấm **Nhận pet** để bắt đầu.', flags: MessageFlags.Ephemeral });
  if (action === 'fuse') {
    if (!zodiacById.has(pet.species) || !pet.sinSpecies) return interaction.reply({ content: 'Fusion cần linh thú hoàng đạo và linh thú Đại Tội đã kết nối.', flags: MessageFlags.Ephemeral });
    if (pet.level < 5) return interaction.reply({ content: 'Fusion mở khóa ở cấp 5.', flags: MessageFlags.Ephemeral });
    db.prepare('UPDATE pet_collection SET fused = 1 WHERE petId = ? AND guildId = ? AND userId = ?').run(pet.petId, guildId, userId);
    return interaction.reply({ content: '✨ Đã mở hình thái Fusion.', ...petResponse(getPet(guildId, userId)) });
  }
  if (action === 'unfuse') {
    db.prepare('UPDATE pet_collection SET fused = 0 WHERE petId = ? AND guildId = ? AND userId = ?').run(pet.petId, guildId, userId);
    return interaction.reply({ content: 'Pet trở về hình thái cơ bản.', ...petResponse(getPet(guildId, userId)) });
  }
  return interaction.reply({ content: 'Nút Pet không hợp lệ.', flags: MessageFlags.Ephemeral });
}

async function handlePetModal(interaction) {
  if (interaction.customId !== 'pet:start:modal') return false;
  const guildId = interaction.guildId;
  const userId = interaction.user.id;
  if (getPetProfile(guildId, userId)) return interaction.reply({ content: 'Bạn đã bắt đầu hành trình pet rồi.', flags: MessageFlags.Ephemeral });
  const day = Number.parseInt(interaction.fields.getTextInputValue('ngay'), 10);
  const month = Number.parseInt(interaction.fields.getTextInputValue('thang'), 10);
  const name = interaction.fields.getTextInputValue('ten').trim();
  const result = startPet(guildId, userId, day, month, name);
  if (!result.ok) return interaction.reply({ content: 'Ngày/tháng sinh không hợp lệ.', flags: MessageFlags.Ephemeral });
  const zodiac = zodiacById.get(result.profile.zodiacSpecies);
  return interaction.reply({ content: `${zodiac.sign} Chào mừng **${name}**, linh thú ${zodiac.name}!`, ...petResponse(result.pet) });
}

module.exports = {
  handlePetButton,
  handlePetModal,
  group: 'GZW CORE',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('pet')
    .setDescription('Bắt đầu hành trình linh thú Zodiac và Đại Tội')
    .setDMPermission(false)
    .addSubcommand((subcommand) => subcommand.setName('start').setDescription('Nhận Zodiac tự động từ ngày/tháng sinh (không yêu cầu năm sinh)')
      .addIntegerOption((option) => option.setName('ngay').setDescription('Ngày sinh').setRequired(true).setMinValue(1).setMaxValue(31))
      .addIntegerOption((option) => option.setName('thang').setDescription('Tháng sinh').setRequired(true).setMinValue(1).setMaxValue(12))
      .addStringOption((option) => option.setName('ten').setDescription('Tên linh thú').setRequired(true).setMinLength(1).setMaxLength(30)))
    .addSubcommand((subcommand) => subcommand.setName('collection').setDescription('Xem các linh thú bạn đang sở hữu'))
    .addSubcommand((subcommand) => subcommand.setName('active').setDescription('Đổi linh thú đang hoạt động')
      .addIntegerOption((option) => option.setName('id').setDescription('Mã pet trong /pet collection').setRequired(true).setMinValue(1)))
    .addSubcommand((subcommand) => subcommand.setName('status').setDescription('Xem pet đang hoạt động và GIF'))
    .addSubcommand((subcommand) => subcommand.setName('feed').setDescription('Cho pet ăn (hồi chiêu 4 giờ)'))
    .addSubcommand((subcommand) => subcommand.setName('play').setDescription('Chơi với pet (+25 XP, 20 coin, hồi chiêu 30 phút)'))
    .addSubcommand((subcommand) => subcommand.setName('sins').setDescription('Xem tiến trình mở khóa linh thú Đại Tội'))
    .addSubcommand((subcommand) => subcommand.setName('sin').setDescription('Kết nối một linh thú Đại Tội đã mở khóa')
      .addStringOption((option) => option.setName('linh-thu').setDescription('Linh thú Đại Tội').setRequired(true).addChoices(...sinChoices)))
    .addSubcommand((subcommand) => subcommand.setName('fuse').setDescription('Mở hình thái Fusion cung hoàng đạo × Đại Tội (cấp 5)'))
    .addSubcommand((subcommand) => subcommand.setName('unfuse').setDescription('Trở về hình thái linh thú cơ bản'))
    .addSubcommand((subcommand) => subcommand.setName('codex').setDescription('Xem 12 cung và 7 linh thú Đại Tội')),

  async execute(interaction) {
    const guildId = interaction.guildId;
    const userId = interaction.user.id;
    const subcommand = interaction.options.getSubcommand();

    if (subcommand === 'codex' || subcommand === 'sins') {
      return interaction.reply({
        embeds: [codexEmbed(guildId, userId, subcommand === 'sins')],
        flags: MessageFlags.Ephemeral
      });
    }

    if (subcommand === 'start') {
      if (getPetProfile(guildId, userId)) {
        return interaction.reply({
          content: 'Bạn đã bắt đầu hành trình pet. Zodiac khởi đầu không thể đổi; xem pet bằng `/pet status` hoặc `/pet collection`.',
          flags: MessageFlags.Ephemeral
        });
      }
      const birthDay = interaction.options.getInteger('ngay');
      const birthMonth = interaction.options.getInteger('thang');
      const name = interaction.options.getString('ten').trim();
      if (!name) return interaction.reply({ content: 'Tên pet không được để trống.', flags: MessageFlags.Ephemeral });
      const result = startPet(guildId, userId, birthDay, birthMonth, name);
      if (!result.ok) {
        return interaction.reply({ content: 'Ngày/tháng sinh không hợp lệ.', flags: MessageFlags.Ephemeral });
      }
      const zodiac = zodiacById.get(result.profile.zodiacSpecies);
      return interaction.reply({
        content: `${zodiac.sign} Chào mừng **${name}**, linh thú ${zodiac.name} (${zodiac.creature})! Bot chỉ lưu ngày/tháng để xác định Zodiac; không lưu năm sinh.`,
        ...petResponse(result.pet)
      });
    }

    if (subcommand === 'collection') {
      const collection = listCollection(guildId, userId);
      if (!collection.length) {
        return interaction.reply({ content: 'Bộ sưu tập trống. Dùng `/pet start` để nhận linh thú Zodiac đầu tiên.', flags: MessageFlags.Ephemeral });
      }
      const lines = collection.slice(0, 25).map((ownedPet) => {
        const species = petById.get(ownedPet.species);
        const sign = zodiacById.get(ownedPet.species)?.sign || species?.emoji || '🐾';
        return `${ownedPet.isActive ? '⭐' : '　'} \`#${ownedPet.petId}\` ${sign} **${ownedPet.name}** — ${species?.name || ownedPet.species}, cấp ${ownedPet.level}`;
      });
      const embed = new EmbedBuilder().setColor(gzw.brandColor)
        .setTitle(`🐾 Bộ sưu tập (${collection.length})`)
        .setDescription(lines.join('\n'))
        .setFooter({ text: 'Dùng /pet active id:<mã pet> để đổi linh thú đang hoạt động.' });
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    if (subcommand === 'active') {
      const petId = interaction.options.getInteger('id');
      const result = setActivePet(guildId, userId, petId);
      if (!result.ok) return interaction.reply({ content: 'Mã pet không thuộc bộ sưu tập của bạn.', flags: MessageFlags.Ephemeral });
      return interaction.reply({ content: '⭐ Đã đổi linh thú hoạt động.', ...petResponse(getPet(guildId, userId)) });
    }

    let pet = getPet(guildId, userId);
    if (!pet) return interaction.reply({ content: 'Bạn chưa có pet. Dùng `/pet start` để nhận linh thú.', flags: MessageFlags.Ephemeral });

    if (subcommand === 'sin') {
      if (!zodiacById.has(pet.species)) return interaction.reply({ content: 'Pet hoạt động cần thuộc Zodiac để kết nối Đại Tội.', flags: MessageFlags.Ephemeral });
      if (pet.level < 3) return interaction.reply({ content: 'Kết nối linh thú Đại Tội mở khóa ở cấp 3.', flags: MessageFlags.Ephemeral });
      const sin = sinById.get(interaction.options.getString('linh-thu'));
      const unlocked = getUnlockedSins(guildId, userId).some((entry) => entry.sinSpecies === sin.id);
      if (!unlocked) return interaction.reply({ content: `🔒 ${sin.name} được mở qua nhiệm vụ hoặc sự kiện; bạn chưa mở khóa linh thú này.`, flags: MessageFlags.Ephemeral });
      db.prepare('UPDATE pet_collection SET sinSpecies = ?, fused = 0 WHERE petId = ? AND guildId = ? AND userId = ?')
        .run(sin.id, pet.petId, guildId, userId);
      pet = getPet(guildId, userId);
      return interaction.reply({ content: `🔗 **${pet.name}** đã kết nối với linh thú ${sin.name}. Đạt cấp 5 để mở Fusion.`, ...petResponse(pet) });
    }

    if (subcommand === 'fuse') {
      if (!zodiacById.has(pet.species) || !pet.sinSpecies) {
        return interaction.reply({ content: 'Fusion cần một linh thú hoàng đạo và một linh thú Đại Tội đã kết nối.', flags: MessageFlags.Ephemeral });
      }
      if (pet.level < 5) return interaction.reply({ content: 'Fusion mở khóa ở cấp 5; tiếp tục chơi cùng pet để lên cấp.', flags: MessageFlags.Ephemeral });
      db.prepare('UPDATE pet_collection SET fused = 1 WHERE petId = ? AND guildId = ? AND userId = ?')
        .run(pet.petId, guildId, userId);
      pet = getPet(guildId, userId);
      return interaction.reply({ content: `✨ **${zodiacById.get(pet.species).name} × ${sinById.get(pet.sinSpecies).name}** đã Fusion!`, ...petResponse(pet) });
    }

    if (subcommand === 'unfuse') {
      db.prepare('UPDATE pet_collection SET fused = 0 WHERE petId = ? AND guildId = ? AND userId = ?')
        .run(pet.petId, guildId, userId);
      pet = getPet(guildId, userId);
      return interaction.reply({ content: 'Pet trở về hình thái cơ bản; linh thú Đại Tội vẫn được giữ.', ...petResponse(pet) });
    }

    const now = Date.now();
    if (subcommand === 'feed') {
      const remaining = cooldownRemaining(pet.lastFedAt, FEED_COOLDOWN_MS, now);
      if (remaining > 0) return interaction.reply({ content: cooldownMessage('cho ăn', remaining), flags: MessageFlags.Ephemeral });
      db.prepare(`UPDATE pet_collection SET hunger = MIN(100, hunger + 35), happiness = MIN(100, happiness + 5), lastFedAt = ?
        WHERE petId = ? AND guildId = ? AND userId = ?`).run(now, pet.petId, guildId, userId);
      pet = getPet(guildId, userId);
      return interaction.reply({ content: `🍎 **${pet.name}** đã no hơn và vui hơn!`, ...petResponse(pet) });
    }

    if (subcommand === 'play') {
      const remaining = cooldownRemaining(pet.lastPlayedAt, PLAY_COOLDOWN_MS, now);
      if (remaining > 0) return interaction.reply({ content: cooldownMessage('chơi', remaining), flags: MessageFlags.Ephemeral });
      const spent = eco.spendCoins(guildId, userId, 20, 'pet_play', `Chơi cùng pet ${pet.name}`);
      if (!spent.ok) return interaction.reply({ content: 'Chơi cùng pet cần 20 tiền ảo.', flags: MessageFlags.Ephemeral });
      let xp = pet.xp + 25;
      let level = pet.level;
      while (xp >= level * 100) {
        xp -= level * 100;
        level += 1;
      }
      db.prepare(`UPDATE pet_collection SET level = ?, xp = ?, happiness = MIN(100, happiness + 15),
        hunger = MAX(0, hunger - 10), lastPlayedAt = ? WHERE petId = ? AND guildId = ? AND userId = ?`)
        .run(level, xp, now, pet.petId, guildId, userId);
      pet = getPet(guildId, userId);
      return interaction.reply({ content: `🎾 Chơi cùng **${pet.name}** (+25 XP, −20 coin).`, ...petResponse(pet) });
    }

    return interaction.reply(petResponse(pet));
  }
};
