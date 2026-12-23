'use strict';

const {
  SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType, MessageFlags
} = require('discord.js');
const petSvc = require('../../services/pet');
const petData = require('../../services/petData');
const petArena = require('../../services/gzwPetArena');
const eco = require('../../database/economy');
const core = require('../../config/core');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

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
    .addSubcommand((sub) => sub.setName('top').setDescription('Bảng xếp hạng Pet mạnh nhất & nhiều chiến thắng nhất server'))
    .addSubcommandGroup((grp) => grp
      .setName('manage')
      .setDescription('Quản lý Kho Box, Vật phẩm cầm tay, Khoá Linh Thú, 25 Tính cách, Preset đội hình & Mở rộng kho')
      .addSubcommand((sub) => sub.setName('box').setDescription('Xem toàn bộ Linh Thú trong Kho Box & sức chứa hiện tại'))
      .addSubcommand((sub) => sub.setName('take').setDescription('Trang bị hoặc tháo Vật phẩm cầm tay (box-all, box-pet, team-all, team-pet, equip)')
        .addStringOption((o) => o.setName('pham-vi').setDescription('Chọn phạm vi thao tác').setRequired(true).addChoices(
          { name: '📦 Tháo tất cả vật phẩm trong Box (box-all)', value: 'box-all' },
          { name: '🐾 Tháo vật phẩm từ 1 Linh Thú trong Box (box-pet)', value: 'box-pet' },
          { name: '⚔️ Tháo tất cả vật phẩm của Đội hình (team-all)', value: 'team-all' },
          { name: '🎯 Tháo vật phẩm từ 1 Linh Thú trong Đội hình (team-pet)', value: 'team-pet' },
          { name: '✨ Trang bị vật phẩm cầm tay cho Linh Thú (equip)', value: 'equip' }
        ))
        .addIntegerOption((o) => o.setName('id').setDescription('ID Linh Thú (bắt buộc với box-pet, team-pet, equip)').setMinValue(1))
        .addStringOption((o) => o.setName('vat-pham').setDescription('Vật phẩm muốn trang bị (dùng cho equip)').addChoices(
          ...petArena.HELD_ITEMS.map((i) => ({ name: i.name, value: i.name }))
        )))
      .addSubcommand((sub) => sub.setName('lock').setDescription('Khoá / Mở khoá bảo vệ Linh Thú khỏi bị thả nhầm hoặc thay đổi')
        .addIntegerOption((o) => o.setName('id').setDescription('ID Linh Thú trong /pet collection').setRequired(true).setMinValue(1)))
      .addSubcommand((sub) => sub.setName('info').setDescription('Xem hồ sơ chi tiết 1 Linh Thú (chỉ số, tính cách, vật phẩm, khoá)')
        .addIntegerOption((o) => o.setName('id').setDescription('ID Linh Thú (bỏ trống = Linh Thú đang đồng hành)').setMinValue(1)))
      .addSubcommand((sub) => sub.setName('natures').setDescription('Tra cứu bảng 25 Tính Cách (Natures) & hiệu ứng chỉ số Linh Thú GZW'))
      .addSubcommand((sub) => sub.setName('preset').setDescription('Lưu, tải hoặc xem danh sách Đội hình mẫu (Preset)')
        .addStringOption((o) => o.setName('hanh-dong').setDescription('Chọn thao tác Preset').setRequired(true).addChoices(
          { name: '📋 Xem danh sách Preset (list)', value: 'list' },
          { name: '💾 Lưu đội hình hiện tại (save)', value: 'save' },
          { name: '⚡ Tải đội hình đã lưu (load)', value: 'load' }
        ))
        .addStringOption((o) => o.setName('ten').setDescription('Tên Preset (dùng cho save / load)').setMaxLength(24)))
      .addSubcommand((sub) => sub.setName('expand').setDescription('Mở rộng sức chứa Túi (bag), Kho Box (box), Ô thuê (rent) hoặc mua GZW Orb')
        .addStringOption((o) => o.setName('loai').setDescription('Chọn gói mở rộng').setRequired(true).addChoices(
          { name: '🎒 Mở rộng Túi +10 ô (350 Coin)', value: 'bag' },
          { name: '📦 Mở rộng Kho Box +15 ô (400 Coin)', value: 'box' },
          { name: '🏷️ Mở rộng Ô Thuê +2 ô (500 Coin)', value: 'rent' },
          { name: '🔮 Gói 3 Orb Thường + 1 Orb Siêu Cấp (200 Coin)', value: 'orb' }
        ))))
    .addSubcommandGroup((grp) => grp
      .setName('arena')
      .setDescription('Đấu trường GZW Linh Thú: Ném Orb bắt thú, Daycare, Boss Raid Co-op, Hội Clan, Nhiệm vụ & Pass')
      .addSubcommand((sub) => sub.setName('throw').setDescription('Ném GZW Orb săn bắt Linh Thú hoang dã ngay lập tức!')
        .addStringOption((o) => o.setName('orb').setDescription('Loại GZW Orb muốn ném').addChoices(
          { name: '⚪ GZW Orb Thường (55% bắt)', value: 'normal' },
          { name: '🔵 GZW Orb Siêu Cấp (78% bắt)', value: 'super' },
          { name: '🟣 GZW Orb Tối Thượng (96% bắt)', value: 'ultra' }
        )))
      .addSubcommand((sub) => sub.setName('daycare').setDescription('Nhà trẻ Daycare — gửi 1–2 Linh Thú để tự luyện cấp & nhận thưởng')
        .addStringOption((o) => o.setName('hanh-dong').setDescription('Thao tác Daycare').setRequired(true).addChoices(
          { name: '🏠 Xem trạng thái Daycare (status)', value: 'status' },
          { name: '📥 Gửi Linh Thú vào Daycare (raise)', value: 'raise' },
          { name: '🎁 Nhận lại Linh Thú & EXP (collect)', value: 'collect' }
        ))
        .addIntegerOption((o) => o.setName('id1').setDescription('ID Linh Thú thứ 1 (khi gửi raise)').setMinValue(1))
        .addIntegerOption((o) => o.setName('id2').setDescription('ID Linh Thú thứ 2 (tuỳ chọn, gửi cặp nhận thêm Coin!)').setMinValue(1)))
      .addSubcommand((sub) => sub.setName('raid').setDescription('Triệu hồi Boss Linh Thú Huyền Thoại — cả server cùng hợp sức đánh nhận thưởng!'))
      .addSubcommand((sub) => sub.setName('clan').setDescription('Hội Huấn Luyện Viên GZW: lập hội, gia nhập, xem hội & đánh đợt quái cùng đồng đội')
        .addStringOption((o) => o.setName('hanh-dong').setDescription('Thao tác Hội Clan').setRequired(true).addChoices(
          { name: '🛡️ Xem thông tin Hội (view)', value: 'view' },
          { name: '✨ Lập Hội mới (create)', value: 'create' },
          { name: '🤝 Gia nhập Hội (join)', value: 'join' },
          { name: '⚔️ Xuất trận cùng Hội (battle)', value: 'battle' }
        ))
        .addStringOption((o) => o.setName('ten').setDescription('Tên Hội (dùng cho create / join)').setMaxLength(24)))
      .addSubcommand((sub) => sub.setName('quests').setDescription('Nhận thưởng Nhiệm vụ Huấn luyện viên (Ngày / Tuần / Tháng)')
        .addStringOption((o) => o.setName('loai').setDescription('Loại nhiệm vụ muốn nhận').addChoices(
          { name: '☀️ Nhiệm vụ Ngày (+120 Coin · +1 Orb)', value: 'daily' },
          { name: '📅 Nhiệm vụ Tuần (+420 Coin · +3 Orb)', value: 'weekly' },
          { name: '🌙 Nhiệm vụ Tháng (+1200 Coin · +8 Orb)', value: 'monthly' }
        )))
      .addSubcommand((sub) => sub.setName('tourteam').setDescription('Đăng ký hoặc xem Đội hình Giải đấu (Tournament Team) của bạn')
        .addBooleanOption((o) => o.setName('dang-ky').setDescription('Lưu đội hình hiện tại làm Đội hình Giải đấu?')))
      .addSubcommand((sub) => sub.setName('pass').setDescription('Xem GZW Linh Thú Pass, Quyền lợi (Perks), Kho Orb & Tiến độ Giới thiệu'))),

  async execute(interaction, client) {
    const guildId = interaction.guildId;
    const userId = interaction.user.id;
    const group = interaction.options.getSubcommandGroup(false);
    const sub = interaction.options.getSubcommand();

    // ==================== /pet manage ... (GZW Linh Thú Management) ====================
    if (group === 'manage') {
      if (sub === 'box') {
        const prof = petArena.getTrainerProfile(guildId, userId);
        const pets = petArena.listUserPets(guildId, userId);
        const teamSet = new Set(petArena.getTeamPetIds(guildId, userId));
        const boxPets = pets.filter((p) => !teamSet.has(p.id));
        const lines = boxPets.slice(0, 20).map((p) => {
          const sp = petData.getSpecies(p.species);
          const m = petArena.getPetMeta(p.id, guildId, userId);
          return `\`#${p.id}\` ${sp.emoji} **${p.name}** (Lv.${p.level}) · *${m.nature}*${m.locked ? ' 🔒' : ''}${m.heldItem ? ` · ${m.heldItem}` : ''}`;
        });
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.info,
            section: 'GZW Linh Thú • Kho Box',
            title: `📦 Kho Box Linh Thú (${boxPets.length}/${prof.boxCap})`,
            description: lines.length ? lines.join('\n') : '_Kho Box đang trống. Dùng `/pet arena throw` hoặc `/pet gacha` để thu phục thêm Linh Thú!_',
            footer: `Túi: ${prof.bagCap} ô • Ô thuê: ${prof.rentCap} • HQMT • GZW Team`
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'take') {
        const scope = interaction.options.getString('pham-vi', true);
        const petId = interaction.options.getInteger('id');
        const itemName = interaction.options.getString('vat-pham');
        const res = petArena.giveOrTakeHeldItem(guildId, userId, { scope, petId, itemName });
        if (!res.ok) {
          return interaction.reply({ content: '❌ Không tìm thấy Linh Thú phù hợp! Hãy kiểm tra lại ID bằng `/pet collection`.', flags: MessageFlags.Ephemeral });
        }
        if (res.action === 'equip') {
          return interaction.reply({ content: `✅ Đã trang bị **${res.items[0]}** cho Linh Thú **#${res.pet.id} ${res.pet.name}**!`, flags: MessageFlags.Ephemeral });
        }
        return interaction.reply({
          content: res.count > 0
            ? `🎒 Đã tháo **${res.count}** vật phẩm cầm tay về túi:\n${res.items.map((x) => `• ${x}`).join('\n')}`
            : 'ℹ️ Không có vật phẩm cầm tay nào trong phạm vi bạn chọn.',
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'lock') {
        const petId = interaction.options.getInteger('id', true);
        const res = petArena.togglePetLock(guildId, userId, petId);
        if (!res.ok) {
          return interaction.reply({ content: `❌ Không tìm thấy Linh Thú ID \`#${petId}\` trong bộ sưu tập của bạn!`, flags: MessageFlags.Ephemeral });
        }
        return interaction.reply({
          content: res.locked
            ? `🔒 Đã **KHOÁ BẢO VỆ** Linh Thú **#${res.pet.id} ${res.pet.name}** — không thể bị thả nhầm hay thay đổi ngoài ý muốn!`
            : `🔓 Đã **MỞ KHOÁ** Linh Thú **#${res.pet.id} ${res.pet.name}**.`,
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'info') {
        const petId = interaction.options.getInteger('id');
        const pets = petArena.listUserPets(guildId, userId);
        const target = petId ? pets.find((p) => p.id === petId) : pets[0];
        if (!target) {
          return interaction.reply({ content: '❌ Bạn chưa có Linh Thú nào hoặc ID không tồn tại! Dùng `/pet adopt` để nhận Linh Thú khởi đầu.', flags: MessageFlags.Ephemeral });
        }
        const sp = petData.getSpecies(target.species);
        const rar = petData.getRarity(target.rarity);
        const el = petData.getElement(sp.element);
        const m = petArena.getPetMeta(target.id, guildId, userId);
        const nat = petArena.PET_NATURES.find((n) => n.name === m.nature) || petArena.PET_NATURES[0];
        const power = target.atk * 2 + target.def * 2 + target.spd * 2 + target.level * 10;
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: rar.color || GZW_COLORS.primary,
            section: 'GZW Linh Thú • Hồ Sơ Chi Tiết',
            title: `${sp.emoji} #${target.id} ${target.name}${target.shiny ? ' ✨ SHINY' : ''}${m.locked ? ' 🔒' : ''}`,
            description: [
              `• **Loài:** ${sp.emoji} **${sp.name}** (${rar.emoji} ${rar.label}) · **Hệ:** ${el.emoji} ${el.name}`,
              `• **Cấp độ:** \`Lv.${target.level}\` · **Bậc tiến hoá:** \`Stage ${target.stage}\` · **Lực chiến:** \`${power}\``,
              `• **Chỉ số:** ⚔️ ATK \`${target.atk}\` · 🛡️ DEF \`${target.def}\` · ⚡ SPD \`${target.spd}\``,
              `• **Tính cách (Nature):** **${nat.name}** (\`+${nat.up}\` / \`-${nat.down}\`)`,
              `• **Vật phẩm cầm tay:** ${m.heldItem || '_Chưa trang bị_'}`,
              `• **Trạng thái khoá:** ${m.locked ? '🔒 Đang khoá bảo vệ' : '🔓 Chưa khoá'} · **Thành tích:** \`${target.wins}W / ${target.losses}L\``
            ].join('\n'),
            footer: 'Bản quyền thuộc về HQMT • GZW Team'
          })]
        });
      }

      if (sub === 'natures') {
        const lines = petArena.PET_NATURES.map((n, i) => `**${i + 1}. ${n.name}** (\`+${n.up}\` / \`-${n.down}\`)`);
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.info,
            section: 'GZW Linh Thú • Từ Điển Tính Cách',
            title: '🧬 Bảng 25 Tính Cách (Natures) Linh Thú GZW',
            description: lines.join('\n'),
            footer: 'Tính cách +10% chỉ số tăng và -10% chỉ số giảm • HQMT • GZW Team'
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'preset') {
        const act = interaction.options.getString('hanh-dong', true);
        const name = interaction.options.getString('ten') || '';
        if (act === 'list') {
          const list = petArena.listPresets(guildId, userId);
          return interaction.reply({
            embeds: [gzwEmbed(client, {
              color: GZW_COLORS.info,
              section: 'GZW Linh Thú • Đội Hình Mẫu',
              title: `📋 Danh Sách Preset Đội Hình (${list.length})`,
              description: list.length
                ? list.map((p) => `• **${p.presetName}** — ID Linh Thú: \`${JSON.parse(p.petIdsJson || '[]').map((id) => `#${id}`).join(', ')}\``).join('\n')
                : '_Bạn chưa lưu Preset nào. Dùng `/pet manage preset hanh-dong:save ten:...` để lưu!_',
              footer: 'Bản quyền thuộc về HQMT • GZW Team'
            })],
            flags: MessageFlags.Ephemeral
          });
        }
        if (act === 'save') {
          const res = petArena.savePreset(guildId, userId, name);
          if (!res.ok) return interaction.reply({ content: '❌ Cần nhập tên Preset và có ít nhất 1 Linh Thú trong đội hình!', flags: MessageFlags.Ephemeral });
          return interaction.reply({ content: `💾 Đã lưu Preset đội hình **${res.presetName}** (${res.teamIds.map((id) => `#${id}`).join(', ')})!`, flags: MessageFlags.Ephemeral });
        }
        const res = petArena.loadPreset(guildId, userId, name);
        if (!res.ok) return interaction.reply({ content: `❌ Không tìm thấy Preset tên **${name}**!`, flags: MessageFlags.Ephemeral });
        return interaction.reply({ content: `⚡ Đã nạp đội hình mẫu **${res.presetName}** (${res.ids.map((id) => `#${id}`).join(', ')})!`, flags: MessageFlags.Ephemeral });
      }

      if (sub === 'expand') {
        const type = interaction.options.getString('loai', true);
        const res = petArena.expandCapacity(guildId, userId, type);
        if (!res.ok) {
          return interaction.reply({ content: `❌ Bạn cần **${res.cost}** ${core.currency.emoji} để nâng cấp (hiện có **${res.balance}**).`, flags: MessageFlags.Ephemeral });
        }
        const p = res.profile;
        return interaction.reply({
          content: `✅ Nâng cấp thành công (-${res.cost} ${core.currency.emoji})!\n📦 Box: \`${p.boxCap}\` · 🎒 Túi: \`${p.bagCap}\` · 🏷️ Thuê: \`${p.rentCap}\` · 🔮 Orb: \`${p.orbsNormal}/${p.orbsSuper}/${p.orbsUltra}\``,
          flags: MessageFlags.Ephemeral
        });
      }
    }

    // ==================== /pet arena ... (GZW Linh Thú Arena) ====================
    if (group === 'arena') {
      if (sub === 'throw') {
        const orbType = interaction.options.getString('orb') || 'normal';
        const res = petArena.catchWildPet(guildId, userId, orbType);
        if (!res.ok) {
          return interaction.reply({
            content: '❌ Bạn đã hết loại GZW Orb này! Dùng `/pet manage expand loai:orb` hoặc `/pet arena quests` để nhận thêm Orb.',
            flags: MessageFlags.Ephemeral
          });
        }
        if (!res.caught) {
          return interaction.reply({
            embeds: [gzwEmbed(client, {
              color: GZW_COLORS.warning,
              section: 'GZW Linh Thú • Săn Bắt Hoang Dã',
              title: `💨 ${res.species.emoji} ${res.species.name} Đã Thoát Khỏi Orb!`,
              description: `Bạn đã ném **GZW Orb (${orbType})** nhưng ${res.species.emoji} **${res.species.name}** quá nhanh nhẹn và đã chạy mất! Hãy thử lại nhé.`,
              footer: 'Bản quyền thuộc về HQMT • GZW Team'
            })]
          });
        }
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW Linh Thú • Thu Phục Thành Công!',
            title: `🔮 Bắt Thành Công ${res.species.emoji} ${res.species.name}${res.shiny ? ' ✨ SHINY!' : ''}!`,
            description: [
              `• **ID Kho Box:** \`#${res.petId}\` · **Tính cách:** **${res.nature}**`,
              `• **Loại Orb:** \`${orbType.toUpperCase()}\` · **+25 GZW Pass XP**`,
              `👉 Dùng \`/pet manage info id:${res.petId}\` để xem chỉ số chi tiết!`
            ].join('\n'),
            footer: 'Bản quyền thuộc về HQMT • GZW Team'
          })]
        });
      }

      if (sub === 'daycare') {
        const act = interaction.options.getString('hanh-dong', true);
        if (act === 'status') {
          const dc = petArena.getDaycare(guildId, userId);
          if (!dc) {
            return interaction.reply({ content: '🏠 Nhà trẻ Daycare GZW đang trống. Dùng `/pet arena daycare hanh-dong:raise id1:<id>` để gửi Linh Thú luyện cấp!', flags: MessageFlags.Ephemeral });
          }
          const mins = Math.max(1, Math.floor((Date.now() - dc.startedAt) / 60_000));
          return interaction.reply({
            embeds: [gzwEmbed(client, {
              color: GZW_COLORS.info,
              section: 'GZW Linh Thú • Nhà Trẻ Daycare',
              title: '🏡 Trạng Thái Daycare GZW',
              description: `• **Linh Thú đang gửi:** \`#${dc.pet1Id}\`${dc.pet2Id ? ` & \`#${dc.pet2Id}\`` : ''}\n• **Thời gian gửi:** \`${mins} phút\` (ước tính **+${Math.min(500, mins * 8)} EXP**)\n👉 Dùng \`/pet arena daycare hanh-dong:collect\` để đón về & nhận thưởng!`,
              footer: 'Bản quyền thuộc về HQMT • GZW Team'
            })],
            flags: MessageFlags.Ephemeral
          });
        }
        if (act === 'raise') {
          const id1 = interaction.options.getInteger('id1');
          const id2 = interaction.options.getInteger('id2');
          if (!id1) return interaction.reply({ content: '❌ Vui lòng nhập `id1` (ID Linh Thú muốn gửi)!', flags: MessageFlags.Ephemeral });
          const res = petArena.depositDaycare(guildId, userId, id1, id2);
          if (!res.ok) {
            return interaction.reply({ content: res.error === 'BUSY' ? '⚠️ Bạn đang có Linh Thú trong Daycare rồi! Hãy nhận về trước.' : '❌ Không tìm thấy ID Linh Thú này!', flags: MessageFlags.Ephemeral });
          }
          return interaction.reply({
            content: `🏡 Đã gửi **#${res.p1.id} ${res.p1.name}**${res.p2 ? ` và **#${res.p2.id} ${res.p2.name}**` : ''} vào **GZW Daycare**! Càng gửi lâu càng nhận nhiều EXP & Coin.`,
            flags: MessageFlags.Ephemeral
          });
        }
        const res = petArena.collectDaycare(guildId, userId);
        if (!res.ok) return interaction.reply({ content: 'ℹ️ Hiện chưa có Linh Thú nào trong Daycare.', flags: MessageFlags.Ephemeral });
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW Linh Thú • Đón Về Từ Daycare',
            title: '🎉 Thu Hoạch Daycare Thành Công!',
            description: `• **Thời gian gửi:** \`${res.elapsedMin} phút\`\n• **Nhận được:** **+${res.xpGain} EXP**${res.lvGain > 0 ? ` (**+${res.lvGain} Cấp**)` : ''}${res.coinBonus > 0 ? ` · **+${res.coinBonus}** ${core.currency.emoji}` : ''}`,
            footer: 'Bản quyền thuộc về HQMT • GZW Team'
          })]
        });
      }

      if (sub === 'raid') {
        const boss = petArena.RAID_BOSSES[Math.floor(Math.random() * petArena.RAID_BOSSES.length)];
        let hp = boss.hp;
        const dmgMap = new Map();
        const atkBtn = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`gzwraid:atk:${Date.now()}`).setLabel('Tấn Công Boss!').setEmoji('⚔️').setStyle(ButtonStyle.Danger)
        );
        const buildRaidEmbed = (ended = false) => {
          const pct = Math.max(0, Math.round((hp / boss.hp) * 100));
          const barLen = 14;
          const filled = Math.round((pct / 100) * barLen);
          const bar = '🟥'.repeat(filled) + '⬛'.repeat(barLen - filled);
          const board = [...dmgMap.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6)
            .map(([u, d], i) => `**${i + 1}.** <@${u}> — \`${d}\` sát thương`).join('\n') || '_Chưa có huấn luyện viên nào ra đòn!_';
          return gzwEmbed(client, {
            color: ended ? (hp <= 0 ? GZW_COLORS.success : GZW_COLORS.warning) : GZW_COLORS.danger,
            section: 'GZW Linh Thú • Boss Raid Huyền Thoại',
            title: `${boss.emoji} RAID BOSS: ${boss.name.toUpperCase()}`,
            description: [
              `❤️ **HP Boss:** \`${Math.max(0, hp)} / ${boss.hp}\` (${pct}%)`,
              bar,
              '',
              '**⚔️ Bảng Sát Thương Co-op:**',
              board,
              '',
              ended
                ? (hp <= 0 ? `🏆 **BOSS ĐÃ BỊ TIÊU DIỆT!** Mọi người tham gia đều nhận **+${boss.rewardCoin}** ${core.currency.emoji}!` : '⌛ **Boss đã rút lui!** Người tham gia vẫn nhận thưởng khuyến khích.')
                : '⏳ *Cả server cùng bấm **⚔️ Tấn Công Boss!** trong 25 giây!*'
            ].join('\n'),
            footer: 'Bản quyền thuộc về HQMT • GZW Team'
          });
        };

        const msg = await interaction.reply({ embeds: [buildRaidEmbed(false)], components: [atkBtn], fetchReply: true });
        const collector = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 25000 });
        collector.on('collect', async (btn) => {
          const dmg = 140 + Math.floor(Math.random() * 190);
          hp = Math.max(0, hp - dmg);
          dmgMap.set(btn.user.id, (dmgMap.get(btn.user.id) || 0) + dmg);
          if (hp <= 0) collector.stop('killed');
          await btn.update({ embeds: [buildRaidEmbed(hp <= 0)], components: hp <= 0 ? [] : [atkBtn] }).catch(() => {});
        });
        collector.on('end', async () => {
          for (const [uid] of dmgMap.entries()) {
            const reward = hp <= 0 ? boss.rewardCoin : Math.round(boss.rewardCoin * 0.3);
            eco.addCoins(guildId, uid, reward, 'pet_raid', `Boss Raid ${boss.name}`, `raid:${Date.now()}:${uid}`);
          }
          await msg.edit({ embeds: [buildRaidEmbed(true)], components: [] }).catch(() => {});
        });
        return;
      }

      if (sub === 'clan') {
        const act = interaction.options.getString('hanh-dong', true);
        const name = interaction.options.getString('ten') || '';
        const res = petArena.manageClan(guildId, userId, act, name);
        if (!res.ok) {
          const errText = {
            ALREADY_IN_CLAN: `ℹ️ Bạn đã thuộc Hội **${res.clanName}** rồi!`,
            NEED_NAME: '❌ Vui lòng nhập tên Hội (`ten`)!',
            EXISTS: '❌ Tên Hội này đã tồn tại trong server!',
            NOT_FOUND: `❌ Không tìm thấy Hội tên **${name}**!`,
            NO_CLAN: 'ℹ️ Bạn chưa gia nhập Hội nào. Dùng `/pet arena clan hanh-dong:create ten:...` để lập Hội!'
          }[res.error] || '❌ Không thể thực hiện thao tác Hội lúc này.';
          return interaction.reply({ content: errText, flags: MessageFlags.Ephemeral });
        }
        if (res.action === 'create') return interaction.reply({ content: `🛡️ Chúc mừng! Bạn đã thành lập Hội Huấn Luyện Viên **${res.clanName}**!` });
        if (res.action === 'join') return interaction.reply({ content: `🤝 Bạn đã gia nhập Hội **${res.clanName}** thành công!` });
        if (res.action === 'battle') {
          return interaction.reply({
            embeds: [gzwEmbed(client, {
              color: res.won ? GZW_COLORS.success : GZW_COLORS.warning,
              section: `GZW Hội Clan • ${res.clanName}`,
              title: res.won ? '⚔️ Hội Chiến Thắng Đợt Quái!' : '💨 Hội Tạm Rút Lui!',
              description: `• **Hội:** **${res.clanName}**\n• **Phần thưởng:** **+${res.reward}** ${core.currency.emoji}`,
              footer: 'Bản quyền thuộc về HQMT • GZW Team'
            })]
          });
        }
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.primary,
            section: 'GZW Hội Huấn Luyện Viên',
            title: `🛡️ Hội ${res.clan.clanName} (Lv.${res.clan.level})`,
            description: [
              `• **Hội trưởng:** <@${res.clan.leaderId}>`,
              `• **Chiến thắng:** \`${res.clan.wins}\` trận`,
              `• **Thành viên (${res.members.length}):** ${res.members.map((id) => `<@${id}>`).join(', ')}`
            ].join('\n'),
            footer: 'Bản quyền thuộc về HQMT • GZW Team'
          })]
        });
      }

      if (sub === 'quests') {
        const tier = interaction.options.getString('loai') || 'daily';
        const res = petArena.claimTrainerQuest(guildId, userId, tier);
        if (!res.ok) {
          return interaction.reply({ content: `⏳ Bạn đã nhận **${res.label}** kỳ này rồi! Hãy quay lại ở chu kỳ tiếp theo nhé.`, flags: MessageFlags.Ephemeral });
        }
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.success,
            section: 'GZW Linh Thú • Nhiệm Vụ Huấn Luyện Viên',
            title: `🎁 Hoàn Thành ${res.label}!`,
            description: `• **+${res.coin}** ${core.currency.emoji}\n• **+${res.orb} GZW Orb Thường**\n• **+${res.xp} GZW Pass XP**`,
            footer: 'Bản quyền thuộc về HQMT • GZW Team'
          })]
        });
      }

      if (sub === 'tourteam') {
        const register = interaction.options.getBoolean('dang-ky') ?? false;
        if (register) {
          const res = petArena.setTourTeam(guildId, userId);
          if (!res.ok) return interaction.reply({ content: '❌ Bạn cần có ít nhất 1 Linh Thú để đăng ký Đội hình Giải đấu!', flags: MessageFlags.Ephemeral });
          return interaction.reply({ content: `🏆 Đã đăng ký Đội hình Giải đấu GZW gồm các Linh Thú: ${res.ids.map((id) => `\`#${id}\``).join(', ')}!`, flags: MessageFlags.Ephemeral });
        }
        const prof = petArena.getTrainerProfile(guildId, userId);
        const ids = JSON.parse(prof.tourTeamJson || '[]');
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.info,
            section: 'GZW Linh Thú • Đội Hình Giải Đấu',
            title: '🏆 Tournament Team GZW',
            description: ids.length
              ? `• **Đội hình đã đăng ký:** ${ids.map((id) => `\`#${id}\``).join(' · ')}\n👉 Dùng \`/pet arena tourteam dang-ky:True\` để cập nhật lại theo đội hiện tại.`
              : '_Bạn chưa đăng ký Đội hình Giải đấu. Dùng `/pet arena tourteam dang-ky:True` để chốt đội!_',
            footer: 'Bản quyền thuộc về HQMT • GZW Team'
          })],
          flags: MessageFlags.Ephemeral
        });
      }

      if (sub === 'pass') {
        const prof = petArena.getTrainerProfile(guildId, userId);
        const passLv = 1 + Math.floor((prof.passXp || 0) / 100);
        return interaction.reply({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.primary,
            section: 'GZW Linh Thú Pass • Perks & Giới Thiệu',
            title: `🎫 GZW Linh Thú Pass (${prof.passTier}) — Cấp ${passLv}`,
            description: [
              `• **Pass XP:** \`${prof.passXp}\` XP (mỗi 100 XP tăng 1 cấp Pass)`,
              `• **Kho GZW Orb:** ⚪ Thường \`${prof.orbsNormal}\` · 🔵 Siêu Cấp \`${prof.orbsSuper}\` · 🟣 Tối Thượng \`${prof.orbsUltra}\``,
              `• **Sức chứa:** 📦 Box \`${prof.boxCap}\` · 🎒 Túi \`${prof.bagCap}\` · 🏷️ Thuê \`${prof.rentCap}\``,
              `• **Lượt giới thiệu (Referrals):** \`${prof.referrals}\``,
              `• **Quyền lợi GZW Perks:** Tỉ lệ ra Shiny ✨ +5%, thưởng nhiệm vụ ngày/tuần/tháng & Boss Raid Co-op.`
            ].join('\n'),
            footer: 'Bản quyền thuộc về HQMT • GZW Team'
          })],
          flags: MessageFlags.Ephemeral
        });
      }
    }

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
