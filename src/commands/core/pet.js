const {
  SlashCommandBuilder, EmbedBuilder, AttachmentBuilder, MessageFlags
} = require('discord.js');
const db = require('../../database/db');
const eco = require('../../database/economy');
const gzw = require('../../config/core');
const { zodiacPets, sinPets, petById, zodiacById, sinById } = require('../../services/petCatalog');
const {
  FEED_COOLDOWN_MS, PLAY_COOLDOWN_MS, cooldownRemaining, getAssetPath, getPet, speciesFamily
} = require('../../services/pets');

const zodiacChoices = zodiacPets.map((pet) => ({
  name: `${pet.sign} ${pet.name} — ${pet.creature}`.slice(0, 100),
  value: pet.id
}));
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
      { name: 'Kinh nghiệm', value: `${pet.xp}/${pet.level * 100}`, inline: true },
      { name: 'No bụng', value: `${pet.hunger}/100`, inline: true },
      { name: 'Hạnh phúc', value: `${pet.happiness}/100`, inline: true },
      { name: family === 'zodiac' ? 'Cung hoàng đạo' : 'Hệ pet', value: family === 'zodiac' ? `${species.sign} ${species.name}` : 'Pet đồng hành cổ điển', inline: true },
      { name: 'Linh thú Đại Tội', value: sin ? `${sin.emoji} ${sin.name}` : 'Chưa kết nối · mở khóa khi đạt cấp 3', inline: true },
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

module.exports = {
  group: 'GZW CORE',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('pet')
    .setDescription('Nuôi linh thú hoàng đạo, Đại Tội và mở khóa Fusion')
    .setDMPermission(false)
    .addSubcommand((subcommand) => subcommand.setName('adopt').setDescription('Nhận một linh thú hoàng đạo')
      .addStringOption((option) => option.setName('loai').setDescription('Cung hoàng đạo').setRequired(true).addChoices(...zodiacChoices))
      .addStringOption((option) => option.setName('ten').setDescription('Tên pet').setRequired(true).setMinLength(1).setMaxLength(30)))
    .addSubcommand((subcommand) => subcommand.setName('status').setDescription('Xem pet và GIF hoạt ảnh'))
    .addSubcommand((subcommand) => subcommand.setName('feed').setDescription('Cho pet ăn (hồi no bụng, hồi phục mỗi 4 giờ)'))
    .addSubcommand((subcommand) => subcommand.setName('play').setDescription('Chơi với pet để tăng kinh nghiệm (20 coin, hồi chiêu 30 phút)'))
    .addSubcommand((subcommand) => subcommand.setName('evolve').setDescription('Chuyển pet cổ điển thành linh thú hoàng đạo, giữ cấp và chỉ số')
      .addStringOption((option) => option.setName('cung').setDescription('Cung hoàng đạo mới').setRequired(true).addChoices(...zodiacChoices)))
    .addSubcommand((subcommand) => subcommand.setName('sin').setDescription('Kết nối linh thú của một Đại Tội (mở ở cấp 3)')
      .addStringOption((option) => option.setName('linh-thu').setDescription('Linh thú Đại Tội').setRequired(true).addChoices(...sinChoices)))
    .addSubcommand((subcommand) => subcommand.setName('fuse').setDescription('Mở hình thái Fusion cung hoàng đạo × Đại Tội (cấp 5)')
    )
    .addSubcommand((subcommand) => subcommand.setName('unfuse').setDescription('Trở về hình thái linh thú cơ bản'))
    .addSubcommand((subcommand) => subcommand.setName('codex').setDescription('Xem 12 cung và 7 linh thú Đại Tội')),

  async execute(interaction) {
    const guildId = interaction.guildId;
    const userId = interaction.user.id;
    const subcommand = interaction.options.getSubcommand();

    if (subcommand === 'codex') {
      const zodiacText = zodiacPets.map((pet) => `${pet.sign} **${pet.name}** — ${pet.creature}`).join('\n');
      const sinText = sinPets.map((pet) => `${pet.emoji} **${pet.name}** — ${pet.creature}`).join('\n');
      const embed = new EmbedBuilder().setColor(gzw.brandColor)
        .setTitle('📖 Bộ sưu tập linh thú')
        .setDescription('Chọn một cung khi `/pet adopt`, sau đó kết nối một Đại Tội ở cấp 3 và mở Fusion ở cấp 5.')
        .addFields(
          { name: '12 linh thú hoàng đạo', value: zodiacText },
          { name: '7 linh thú Đại Tội', value: sinText }
        );
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    let pet = getPet(guildId, userId);
    if (subcommand === 'adopt') {
      if (pet) return interaction.reply({ content: 'Bạn đã có pet. Dùng `/pet status` hoặc `/pet evolve` nếu đang nuôi pet cổ điển.', flags: MessageFlags.Ephemeral });
      const species = interaction.options.getString('loai');
      const name = interaction.options.getString('ten').trim();
      if (!name) return interaction.reply({ content: 'Tên pet không được để trống.', flags: MessageFlags.Ephemeral });
      const now = Date.now();
      db.prepare(`INSERT INTO pets
        (guildId, userId, species, name, level, xp, hunger, happiness, lastTickAt, createdAt, sinSpecies, fused, lastFedAt, lastPlayedAt)
        VALUES (?, ?, ?, ?, 1, 0, 100, 100, ?, ?, NULL, 0, 0, 0)`)
        .run(guildId, userId, species, name, now, now);
      const zodiac = zodiacById.get(species);
      return interaction.reply({
        content: `${zodiac.sign} Bạn đã nhận **${name}**, linh thú ${zodiac.name} (${zodiac.creature})!`,
        flags: MessageFlags.Ephemeral
      });
    }

    if (subcommand === 'evolve') {
      if (!pet) return interaction.reply({ content: 'Bạn chưa có pet. Dùng `/pet adopt` trước.', flags: MessageFlags.Ephemeral });
      if (zodiacById.has(pet.species)) return interaction.reply({ content: 'Pet của bạn đã thuộc hệ hoàng đạo.', flags: MessageFlags.Ephemeral });
      const zodiac = zodiacById.get(interaction.options.getString('cung'));
      db.prepare('UPDATE pets SET species = ?, fused = 0 WHERE guildId = ? AND userId = ?')
        .run(zodiac.id, guildId, userId);
      pet = getPet(guildId, userId);
      return interaction.reply({ content: `✨ Pet đã tiến hóa thành linh thú ${zodiac.name}; cấp độ, tên và chỉ số được giữ nguyên.`, ...petResponse(pet) });
    }

    if (!pet) return interaction.reply({ content: 'Bạn chưa có pet. Dùng `/pet adopt` để nhận linh thú.', flags: MessageFlags.Ephemeral });

    if (subcommand === 'sin') {
      pet = getPet(guildId, userId);
      if (!zodiacById.has(pet.species)) return interaction.reply({ content: 'Cần tiến hóa pet thành cung hoàng đạo bằng `/pet evolve` trước.', flags: MessageFlags.Ephemeral });
      if (pet.level < 3) return interaction.reply({ content: 'Kết nối linh thú Đại Tội mở khóa ở cấp 3.', flags: MessageFlags.Ephemeral });
      const sin = sinById.get(interaction.options.getString('linh-thu'));
      db.prepare('UPDATE pets SET sinSpecies = ?, fused = 0 WHERE guildId = ? AND userId = ?')
        .run(sin.id, guildId, userId);
      pet = getPet(guildId, userId);
      return interaction.reply({ content: `🔗 **${pet.name}** đã kết nối với linh thú ${sin.name}. Đạt cấp 5 để mở Fusion.`, ...petResponse(pet) });
    }

    if (subcommand === 'fuse') {
      pet = getPet(guildId, userId);
      if (!zodiacById.has(pet.species) || !pet.sinSpecies) {
        return interaction.reply({ content: 'Fusion cần một linh thú hoàng đạo và một linh thú Đại Tội đã kết nối.', flags: MessageFlags.Ephemeral });
      }
      if (pet.level < 5) return interaction.reply({ content: 'Fusion mở khóa ở cấp 5; tiếp tục chơi cùng pet để lên cấp.', flags: MessageFlags.Ephemeral });
      db.prepare('UPDATE pets SET fused = 1 WHERE guildId = ? AND userId = ?').run(guildId, userId);
      pet = getPet(guildId, userId);
      return interaction.reply({ content: `✨ **${zodiacById.get(pet.species).name} × ${sinById.get(pet.sinSpecies).name}** đã Fusion!`, ...petResponse(pet) });
    }

    if (subcommand === 'unfuse') {
      db.prepare('UPDATE pets SET fused = 0 WHERE guildId = ? AND userId = ?').run(guildId, userId);
      pet = getPet(guildId, userId);
      return interaction.reply({ content: `Pet trở về hình thái cơ bản; linh thú Đại Tội vẫn được giữ.`, ...petResponse(pet) });
    }

    pet = getPet(guildId, userId);
    const now = Date.now();
    if (subcommand === 'feed') {
      const remaining = cooldownRemaining(pet.lastFedAt, FEED_COOLDOWN_MS, now);
      if (remaining > 0) return interaction.reply({ content: cooldownMessage('cho ăn', remaining), flags: MessageFlags.Ephemeral });
      db.prepare(`UPDATE pets SET hunger = MIN(100, hunger + 35), happiness = MIN(100, happiness + 5), lastFedAt = ?
        WHERE guildId = ? AND userId = ?`).run(now, guildId, userId);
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
      db.prepare(`UPDATE pets SET level = ?, xp = ?, happiness = MIN(100, happiness + 15),
        hunger = MAX(0, hunger - 10), lastPlayedAt = ? WHERE guildId = ? AND userId = ?`)
        .run(level, xp, now, guildId, userId);
      pet = getPet(guildId, userId);
      return interaction.reply({ content: `🎾 Chơi cùng **${pet.name}** (+25 XP, −20 coin).`, ...petResponse(pet) });
    }

    return interaction.reply(petResponse(pet));
  }
};
