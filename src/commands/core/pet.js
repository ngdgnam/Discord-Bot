'use strict';

const {
  SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags
} = require('discord.js');
const petSvc = require('../../services/pet');
const petData = require('../../services/petData');
const core = require('../../config/core');

const STARTER_CHOICES = petData.PET_SPECIES
  .filter((s) => s.starter)
  .map((s) => ({ name: `${s.emoji} ${s.name} (${petData.getElement(s.element).name})`, value: s.id }));

const SHOP_CHOICES = petData.PET_SHOP_ITEMS.map((i) => ({
  name: `${i.emoji} ${i.name} — ${i.price} Coin`,
  value: i.id
}));

const FOOD_CHOICES = petData.PET_SHOP_ITEMS
  .filter((i) => !i.special)
  .map((i) => ({ name: `${i.emoji} ${i.name}`, value: i.id }));

module.exports = {
  group: 'GZW CORE',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('pet')
    .setDescription('Hệ thống Pet RPG toàn diện: nuôi Tamagotchi, Gacha Shiny, Tiến hoá, Shop, Đánh quái & PvP')
    .setDMPermission(false)
    .addSubcommand((sub) => sub
      .setName('adopt')
      .setDescription('Nhận nuôi Pet khởi đầu miễn phí')
      .addStringOption((o) => o.setName('loai').setDescription('Chọn loài Pet khởi đầu').setRequired(true).addChoices(...STARTER_CHOICES))
      .addStringOption((o) => o.setName('ten').setDescription('Đặt tên cho Pet của bạn').setRequired(true).setMinLength(1).setMaxLength(30)))
    .addSubcommand((sub) => sub
      .setName('status')
      .setDescription('Mở bảng điều khiển Pet 3D Card với các nút chăm sóc, đi dạo, đánh quái nhanh')
      .addUserOption((o) => o.setName('nguoi').setDescription('Xem Pet của thành viên khác (tuỳ chọn)')))
    .addSubcommand((sub) => sub
      .setName('feed')
      .setDescription('Cho Pet ăn (miễn phí hoặc dùng thức ăn xịn từ Shop)')
      .addStringOption((o) => o.setName('mon-an').setDescription('Chọn vật phẩm trong túi đồ (bỏ trống = đồ ăn cơ bản)').addChoices(...FOOD_CHOICES)))
    .addSubcommand((sub) => sub.setName('play').setDescription('Chơi cùng Pet để tăng Hạnh phúc, Bond & EXP'))
    .addSubcommand((sub) => sub.setName('clean').setDescription('Tắm rửa cho Pet (hồi đầy Vệ sinh & Sức khoẻ)'))
    .addSubcommand((sub) => sub.setName('sleep').setDescription('Cho Pet đi ngủ hồi đầy Năng lượng & Sức khoẻ'))
    .addSubcommand((sub) => sub.setName('pet').setDescription('Vuốt ve, âu yếm Pet tăng độ Thân thiết (Bond)'))
    .addSubcommand((sub) => sub.setName('kick').setDescription('Chọc ghẹo / đá vui Pet (nhiều tình huống bất ngờ hài hước!)'))
    .addSubcommand((sub) => sub.setName('walk').setDescription('Dắt Pet đi dạo săn Coin, EXP & nhặt vật phẩm ngẫu nhiên'))
    .addSubcommand((sub) => sub.setName('train').setDescription('Huấn luyện Pet tăng vĩnh viễn chỉ số ATK / DEF / SPD'))
    .addSubcommand((sub) => sub
      .setName('evolve')
      .setDescription('Tiến hoá Pet lên bậc mới (Lv.10 / Lv.25 hoặc dùng Đá Tiến Hoá)'))
    .addSubcommand((sub) => sub
      .setName('awaken')
      .setDescription('Thức Tỉnh (Stage 3 + Lv.35/Tinh Thể) hoặc Siêu Việt Hóa Pet (Ấn Siêu Việt)'))
    .addSubcommand((sub) => sub
      .setName('team')
      .setDescription('Xem hoặc sắp xếp đội hình 3 Pet chiến đấu')
      .addIntegerOption((o) => o.setName('o').setDescription('Ô đội hình (1, 2, 3)').setMinValue(1).setMaxValue(3))
      .addIntegerOption((o) => o.setName('id').setDescription('ID Pet trong /pet collection').setMinValue(1)))
    .addSubcommand((sub) => sub
      .setName('gacha')
      .setDescription(`Ấp trứng Gacha triệu hồi Pet mới (${petSvc.GACHA_COST} Coin — cơ hội ra Huyền Thoại & Shiny ✨!)`)
      .addStringOption((o) => o.setName('ten').setDescription('Đặt tên sẵn cho Pet mới nở (tuỳ chọn)').setMaxLength(30)))
    .addSubcommand((sub) => sub.setName('collection').setDescription('Xem toàn bộ bộ sưu tập Pet & túi vật phẩm của bạn'))
    .addSubcommand((sub) => sub
      .setName('select')
      .setDescription('Đổi Pet đồng hành chính từ bộ sưu tập của bạn')
      .addIntegerOption((o) => o.setName('id').setDescription('ID Pet trong /pet collection').setRequired(true).setMinValue(1)))
    .addSubcommand((sub) => sub.setName('shop').setDescription('Xem cửa hàng thức ăn, Spa, Thuốc & Đá Tiến Hoá cho Pet'))
    .addSubcommand((sub) => sub
      .setName('buy')
      .setDescription('Mua vật phẩm trong Pet Shop bằng GZW Coin')
      .addStringOption((o) => o.setName('vat-pham').setDescription('Chọn vật phẩm muốn mua').setRequired(true).addChoices(...SHOP_CHOICES))
      .addIntegerOption((o) => o.setName('so-luong').setDescription('Số lượng (mặc định 1)').setMinValue(1).setMaxValue(20)))
    .addSubcommand((sub) => sub
      .setName('battle')
      .setDescription('Cho Pet đánh quái hoang dã (PvE) hoặc thách đấu Pet của người chơi khác (PvP)')
      .addUserOption((o) => o.setName('doi-thu').setDescription('Tag thành viên để thách đấu PvP (bỏ trống = đánh quái PvE)')))
    .addSubcommand((sub) => sub.setName('dex').setDescription(`Xem Bách khoa Pet Dex & tiến độ sưu tầm ${petData.PET_SPECIES.length} loài Pet`))
    .addSubcommand((sub) => sub
      .setName('rename')
      .setDescription('Đổi tên cho Pet đang đồng hành')
      .addStringOption((o) => o.setName('ten-moi').setDescription('Tên mới của Pet').setRequired(true).setMinLength(1).setMaxLength(30)))
    .addSubcommand((sub) => sub.setName('top').setDescription('Bảng xếp hạng Pet mạnh nhất & nhiều chiến thắng nhất server')),

  async execute(interaction) {
    const guildId = interaction.guildId;
    const userId = interaction.user.id;
    const sub = interaction.options.getSubcommand();

    if (sub === 'adopt') {
      const species = interaction.options.getString('loai', true);
      const name = interaction.options.getString('ten', true);
      const res = petSvc.adoptStarter(guildId, userId, species, name);
      if (res.error === 'ALREADY_HAS_PET') {
        return interaction.reply({ content: '🐾 Bạn đã có Pet rồi! Dùng `/pet status` để chăm sóc hoặc `/pet gacha` để sưu tầm thêm Pet mới.', flags: MessageFlags.Ephemeral });
      }
      await interaction.deferReply();
      const payload = petSvc.buildPetDashboardPayload(
        guildId, userId, interaction.user,
        `🎉 Chúc mừng bạn đã nhận nuôi **${res.pet.name}** (${res.species.emoji} ${res.species.name}${res.shiny ? ' ✨ SHINY SIÊU HIẾM!' : ''})!`
      );
      return interaction.editReply(payload);
    }

    if (sub === 'shop') {
      const bag = petSvc.getPetBag(guildId, userId);
      const bagLine = bag.length ? bag.map((b) => `${b.item.emoji} **${b.item.name}** ×${b.qty}`).join(' · ') : '_Túi đồ đang trống_';
      const embed = new EmbedBuilder()
        .setColor(0xf59e0b)
        .setTitle('🛒 Cửa Hàng Vật Phẩm Pet (GZW Pet Shop)')
        .setDescription(
          petData.PET_SHOP_ITEMS.map((i) => `• ${i.emoji} **${i.name}** — **${i.price}** ${core.currency.emoji}\n　└ _${i.desc}_`).join('\n\n')
        )
        .addFields({ name: '🎒 Túi đồ của bạn', value: bagLine, inline: false })
        .setFooter({ text: 'Dùng /pet buy để mua • Dùng /pet feed mon-an:... để cho Pet ăn đồ xịn!' });
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    if (sub === 'buy') {
      const itemId = interaction.options.getString('vat-pham', true);
      const qty = interaction.options.getInteger('so-luong') ?? 1;
      const res = petSvc.buyPetItem(guildId, userId, itemId, qty);
      if (res.error === 'NO_COINS') {
        return interaction.reply({ content: `❌ Bạn cần **${res.total}** ${core.currency.emoji} để mua (hiện có **${res.balance}**).`, flags: MessageFlags.Ephemeral });
      }
      return interaction.reply({
        content: `✅ Đã mua **${res.count}× ${res.item.emoji} ${res.item.name}** hết **${res.total}** ${core.currency.emoji} (số dư còn **${res.balance}**).`,
        flags: MessageFlags.Ephemeral
      });
    }

    if (sub === 'gacha') {
      const customName = interaction.options.getString('ten');
      const res = petSvc.summonPetGacha(guildId, userId, customName);
      if (res.error === 'NO_COINS') {
        return interaction.reply({ content: `🥚 Ấp trứng Gacha cần **${res.cost}** ${core.currency.emoji} (hiện có **${res.balance}**).`, flags: MessageFlags.Ephemeral });
      }
      const rar = petData.getRarity(res.entry.rarity);
      const embed = new EmbedBuilder()
        .setColor(res.shiny ? 0xfacc15 : rar.color)
        .setTitle(`🥚 Trứng Gacha Đã Nở! ${res.species.emoji} ${res.entry.name}${res.shiny ? ' ✨ SHINY!' : ''}`)
        .setDescription([
          `• **Loài:** ${res.species.emoji} **${res.species.name}** (ID bộ sưu tập: \`#${res.entry.id}\`)`,
          `• **Độ hiếm:** ${rar.emoji} **${rar.label}** · **Hệ:** ${petData.getElement(res.species.element).emoji} ${petData.getElement(res.species.element).name}`,
          `• **Chỉ số khởi đầu:** ⚔️ ATK \`${res.entry.atk}\` · 🛡️ DEF \`${res.entry.def}\` · ⚡ SPD \`${res.entry.spd}\``,
          res.setActive ? '✅ Đã tự đặt làm Pet đồng hành chính!' : `💡 Dùng \`/pet select id:${res.entry.id}\` để đổi sang nuôi Pet này!`
        ].join('\n'))
        .setFooter({ text: `Số dư còn lại: ${res.balance} ${core.currency.name}` });
      return interaction.reply({ embeds: [embed] });
    }

    if (sub === 'dex') {
      const dex = petSvc.getPetDex(guildId, userId);
      const lines = dex.entries.map(({ species: sp, owned }) => {
        const rar = petData.getRarity(sp.rarity);
        if (!owned) return `🔒 \`???\` — ${rar.emoji} ${rar.label}`;
        return `${sp.emoji} **${sp.name}** — ${rar.emoji} ${rar.label} · Lv.${owned.maxLv} (×${owned.cnt})${owned.hasShiny ? ' ✨' : ''}`;
      });
      const embed = new EmbedBuilder()
        .setColor(0x7c3aed)
        .setTitle(`📖 Pet Dex • Đã sưu tầm ${dex.unlocked}/${dex.total} loài (${Math.round((dex.unlocked / dex.total) * 100)}%)`)
        .setDescription(lines.join('\n').slice(0, 4000))
        .setFooter({ text: 'Ấp thêm trứng bằng /pet gacha để hoàn thiện bộ sưu tập & săn Shiny ✨!' });
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    if (sub === 'top') {
      const rows = petSvc.getPetLeaderboard(guildId, 10);
      if (!rows.length) return interaction.reply({ content: '📭 Server chưa có Pet nào. Dùng `/pet adopt` để mở hàng!', flags: MessageFlags.Ephemeral });
      const lines = rows.map((r, i) => {
        const sp = petData.getSpecies(r.species);
        return `**${i + 1}.** ${sp.emoji} **${r.name}**${r.shiny ? ' ✨' : ''} (Lv.${r.level} · Bậc ${r.stage}) — <@${r.userId}> · 🏆 ${r.wins}W/${r.losses}L · 💞 ${r.bond}`;
      });
      const embed = new EmbedBuilder()
        .setColor(0xfacc15)
        .setTitle('🏆 Bảng Xếp Hạng Pet Mạnh Nhất Server')
        .setDescription(lines.join('\n'))
        .setTimestamp();
      return interaction.reply({ embeds: [embed], allowedMentions: { parse: [] } });
    }

    if (sub === 'collection') {
      const list = petSvc.getPetCollection(guildId, userId);
      const bag = petSvc.getPetBag(guildId, userId);
      if (!list.length) {
        return interaction.reply({ content: '📭 Bạn chưa có Pet nào. Dùng `/pet adopt` để nhận Pet đầu tiên miễn phí!', flags: MessageFlags.Ephemeral });
      }
      const lines = list.slice(0, 20).map((p) => {
        const sp = petData.getSpecies(p.species);
        const rar = petData.getRarity(p.rarity);
        return `${p.isActive ? '⭐' : '•'} \`#${p.id}\` ${sp.emoji} **${p.name}**${p.shiny ? ' ✨' : ''} (${rar.emoji} ${rar.label}) — Lv.${p.level} · Bậc ${p.stage} · ⚔️${p.atk}/🛡️${p.def}/⚡${p.spd}`;
      });
      const bagText = bag.length ? bag.map((b) => `${b.item.emoji} ${b.item.name} ×${b.qty}`).join(' · ') : '_Trống_';
      const embed = new EmbedBuilder()
        .setColor(0x6366f1)
        .setTitle(`🐾 Bộ Sưu Tập Pet Của ${interaction.user.username} (${list.length})`)
        .setDescription(lines.join('\n').slice(0, 3800))
        .addFields({ name: '🎒 Túi vật phẩm Pet', value: bagText, inline: false })
        .setFooter({ text: 'Dùng /pet select id:<số> để đổi Pet đồng hành chính' });
      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    if (sub === 'select') {
      const colId = interaction.options.getInteger('id', true);
      const res = petSvc.switchActivePet(guildId, userId, colId);
      if (res.error) return interaction.reply({ content: `❌ Không tìm thấy Pet \`#${colId}\` trong bộ sưu tập của bạn.`, flags: MessageFlags.Ephemeral });
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      return interaction.editReply(petSvc.buildPetDashboardPayload(guildId, userId, interaction.user, `🔄 Đã chuyển sang đồng hành cùng **${res.pet.name}**!`));
    }

    if (sub === 'status') {
      const target = interaction.options.getUser('nguoi') || interaction.user;
      const pet = petSvc.getActivePet(guildId, target.id);
      if (!pet) {
        return interaction.reply({
          content: target.id === userId ? '🐾 Bạn chưa có Pet nào! Dùng `/pet adopt` để nhận miễn phí ngay.' : `ℹ️ <@${target.id}> chưa nhận nuôi Pet nào.`,
          flags: MessageFlags.Ephemeral,
          allowedMentions: { parse: [] }
        });
      }
      await interaction.deferReply();
      const payload = petSvc.buildPetDashboardPayload(guildId, target.id, target);
      if (target.id !== userId) payload.components = [];
      return interaction.editReply(payload);
    }

    if (sub === 'rename') {
      const newName = interaction.options.getString('ten-moi', true);
      const res = petSvc.renamePet(guildId, userId, newName);
      if (res.error) return interaction.reply({ content: '❌ Bạn chưa có Pet để đổi tên.', flags: MessageFlags.Ephemeral });
      return interaction.reply({ content: `✅ Đã đổi tên Pet thành **${res.pet.name}**!`, flags: MessageFlags.Ephemeral });
    }

    if (sub === 'battle') {
      const opponent = interaction.options.getUser('doi-thu');
      const myPet = petSvc.getActivePet(guildId, userId);
      if (!myPet) return interaction.reply({ content: '❌ Bạn chưa có Pet. Dùng `/pet adopt` trước nhé!', flags: MessageFlags.Ephemeral });

      if (opponent) {
        if (opponent.id === userId || opponent.bot) {
          return interaction.reply({ content: '❌ Hãy chọn một thành viên khác (không phải bot) để thách đấu PvP!', flags: MessageFlags.Ephemeral });
        }
        const foePet = petSvc.getActivePet(guildId, opponent.id);
        if (!foePet) {
          return interaction.reply({ content: `❌ <@${opponent.id}> chưa có Pet để thi đấu.`, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
        }
        const spA = petData.getSpecies(myPet.species);
        const spB = petData.getSpecies(foePet.species);
        const embed = new EmbedBuilder()
          .setColor(0xef4444)
          .setTitle('⚔️ Lời Thách Đấu Đấu Trường Pet PvP!')
          .setDescription(
            `<@${userId}> (${spA.emoji} **${myPet.name}** Lv.${myPet.level}) thách đấu <@${opponent.id}> (${spB.emoji} **${foePet.name}** Lv.${foePet.level})!\n` +
            `🏆 Người thắng nhận **+40** ${core.currency.emoji} & **+50 XP**!`
          );
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`pet:pvp_accept:${userId}:${opponent.id}`).setLabel('Chấp nhận chiến!').setEmoji('⚔️').setStyle(ButtonStyle.Danger),
          new ButtonBuilder().setCustomId(`pet:pvp_decline:${userId}:${opponent.id}`).setLabel('Từ chối').setEmoji('✖️').setStyle(ButtonStyle.Secondary)
        );
        return interaction.reply({ content: `<@${opponent.id}>`, embeds: [embed], components: [row], allowedMentions: { users: [opponent.id] } });
      }

      const res = petSvc.battlePve(guildId, userId);
      if (res.error === 'COOLDOWN') return interaction.reply({ content: `⏳ Pet cần nghỉ ngơi thêm **${res.waitSec} giây** trước trận tiếp theo.`, flags: MessageFlags.Ephemeral });
      if (res.error === 'TIRED') return interaction.reply({ content: '😴 Pet quá mệt (cần ≥ 20 Năng lượng). Hãy cho Pet ngủ bằng `/pet sleep`!', flags: MessageFlags.Ephemeral });
      if (res.error === 'LOW_HP') return interaction.reply({ content: '❤️ Sức khoẻ Pet đang yếu! Hãy cho Pet ngủ hoặc ăn để hồi phục trước.', flags: MessageFlags.Ephemeral });

      const embed = new EmbedBuilder()
        .setColor(res.won ? 0x22c55e : 0xef4444)
        .setTitle(res.won ? `🏆 Chiến Thắng ${res.foe.emoji} ${res.foe.name}!` : `💥 Thất Bại Trước ${res.foe.emoji} ${res.foe.name}`)
        .setDescription([
          res.sim.log.join('\n'),
          '',
          `🎁 **Phần thưởng:** **+${res.coins}** ${core.currency.emoji} · **+${res.xpGain} XP**${res.leveledUp ? ` · 🎉 **LÊN CẤP ${res.pet.level}!**` : ''}`
        ].join('\n'))
        .setFooter({ text: `Thành tích ${res.pet.name}: ${res.pet.wins}W/${res.pet.losses}L • Năng lượng còn ${res.pet.energy}/100` });
      return interaction.reply({ embeds: [embed] });
    }

    if (sub === 'team') {
      const slot = interaction.options.getInteger('o');
      const petId = interaction.options.getInteger('id');
      if (slot && petId) {
        const res = petSvc.setPetTeamSlot(guildId, userId, petId, slot);
        if (res.error === 'NOT_FOUND') return interaction.reply({ content: '❌ Không tìm thấy Pet có ID này trong bộ sưu tập của bạn.', flags: MessageFlags.Ephemeral });
        const sp = petData.getSpecies(res.pet.species);
        return interaction.reply({ content: `✅ Đã xếp ${sp.emoji} **${res.pet.name}** vào **Ô ${slot}** trong đội hình chiến đấu!` });
      }
      const team = petSvc.getPetTeam(guildId, userId);
      const embed = new EmbedBuilder()
        .setColor(core.brandColor)
        .setTitle(`⚔️ Đội Hình 3 Pet — ${interaction.user.username}`)
        .setDescription(
          [1, 2, 3].map((s) => {
            const p = team.find((m) => m.teamSlot === s);
            if (!p) return `**Ô ${s}:** _Trống_ (dùng \`/pet team o:${s} id:<ID>\`)`;
            const sp = petData.getSpecies(p.species);
            const tag = p.transcended ? '🌌 Siêu Việt' : p.awakened ? '🔮 Thức Tỉnh' : `Stage ${p.stage}`;
            return `**Ô ${s}:** ${sp.emoji} **${p.name}** (${tag}) — Lv.${p.level} · ATK ${p.atk} / DEF ${p.def} / SPD ${p.spd}`;
          }).join('\n')
        );
      return interaction.reply({ embeds: [embed] });
    }

    // Các hành động chăm sóc & nâng cấp trực tiếp: feed, play, clean, sleep, pet, kick, walk, train, evolve, awaken
    let res;
    if (sub === 'feed') res = petSvc.feedPet(guildId, userId, interaction.options.getString('mon-an'));
    else if (sub === 'play') res = petSvc.playWithPet(guildId, userId);
    else if (sub === 'clean') res = petSvc.cleanPet(guildId, userId);
    else if (sub === 'sleep') res = petSvc.sleepPet(guildId, userId);
    else if (sub === 'pet') res = petSvc.petAffection(guildId, userId);
    else if (sub === 'kick') res = petSvc.kickPetChaos(guildId, userId);
    else if (sub === 'walk') res = petSvc.walkPet(guildId, userId);
    else if (sub === 'train') res = petSvc.trainPet(guildId, userId);
    else if (sub === 'evolve') res = petSvc.evolvePet(guildId, userId);
    else if (sub === 'awaken') res = petSvc.awakenPet(guildId, userId);

    if (res?.error === 'NO_PET') return interaction.reply({ content: '🐾 Bạn chưa có Pet. Dùng `/pet adopt` để nhận miễn phí ngay!', flags: MessageFlags.Ephemeral });
    if (res?.error === 'TIRED') return interaction.reply({ content: '😴 Pet quá mệt rồi! Hãy bấm **😴 Ngủ** (`/pet sleep`) để hồi đầy Năng lượng.', flags: MessageFlags.Ephemeral });
    if (res?.error === 'HUNGRY') return interaction.reply({ content: '🍖 Pet đang đói bụng quá! Hãy cho Pet ăn bằng `/pet feed` trước nhé.', flags: MessageFlags.Ephemeral });
    if (res?.error === 'COOLDOWN') return interaction.reply({ content: `⏳ Hãy chờ thêm **${res.waitMin} phút** nữa để thực hiện lại hành động này.`, flags: MessageFlags.Ephemeral });
    if (res?.error === 'NO_ITEM') return interaction.reply({ content: `❌ Bạn chưa có **${res.item.emoji} ${res.item.name}** trong túi. Hãy mua tại \`/pet shop\`!`, flags: MessageFlags.Ephemeral });
    if (res?.error === 'MAX_STAGE') return interaction.reply({ content: '👑 Pet của bạn đã đạt **Bậc tiến hoá tối đa (Bậc 3)** rồi! Hãy thử `/pet awaken` để Thức Tỉnh!', flags: MessageFlags.Ephemeral });
    if (res?.error === 'NEED_LEVEL_OR_STONE') return interaction.reply({ content: `✨ Cần đạt **Level ${res.needLevel}** (hoặc mua 💎 **Đá Tiến Hoá** trong \`/pet shop\`) để tiến hoá lên bậc tiếp theo!`, flags: MessageFlags.Ephemeral });
    if (res?.error === 'NEED_STAGE_3') return interaction.reply({ content: '🔮 Pet cần đạt **Bậc tiến hoá 3** trước khi Thức Tỉnh!', flags: MessageFlags.Ephemeral });
    if (res?.error === 'NEED_AWAKEN_CRYSTAL') return interaction.reply({ content: `🔮 Cần đạt **Level ${res.needLevel}** hoặc sở hữu **🔮 Tinh Thể Thức Tỉnh** (\`/pet shop\`) để Thức Tỉnh!`, flags: MessageFlags.Ephemeral });
    if (res?.error === 'NEED_TRANSCEND_SEAL') return interaction.reply({ content: '🌌 Cần sở hữu **🌌 Ấn Siêu Việt** (\`/pet shop\`) để Siêu Việt Hóa Pet!', flags: MessageFlags.Ephemeral });
    if (res?.error === 'MAX_TRANSCENDED') return interaction.reply({ content: '🌌 Pet của bạn đã đạt cảnh giới **Siêu Việt (Transcendent)** tối thượng!', flags: MessageFlags.Ephemeral });

    await interaction.deferReply();
    const payload = petSvc.buildPetDashboardPayload(guildId, userId, interaction.user, res.message);
    return interaction.editReply(payload);
  }
};
