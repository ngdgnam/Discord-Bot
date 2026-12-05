'use strict';

/**
 * Cấu hình hệ thống Thám Hiểm & Săn Kho Báu (/explore):
 * - 5 vùng đất (Biomes) mở khoá theo cấp nhà thám hiểm
 * - 20 cổ vật & bảo vật thuộc 4 độ hiếm (common, rare, epic, mythic)
 * - Câu đố cổ ngữ, rương bẫy, thương nhân lang thang & 5 World Boss cộng đồng
 */

const RARITIES = {
  common: { label: 'Thường', emoji: '⚪', color: 0x94a3b8, weight: 52 },
  rare: { label: 'Hiếm', emoji: '🔵', color: 0x3b82f6, weight: 28 },
  epic: { label: 'Sử Thi', emoji: '🟣', color: 0xa855f7, weight: 15 },
  mythic: { label: 'Thần Thoại', emoji: '🟡', color: 0xf59e0b, weight: 5 }
};

const BIOMES = [
  {
    id: 'mist_forest',
    name: 'Rừng Sương Mù',
    emoji: '🌲',
    minLevel: 1,
    coinRange: [25, 65],
    xpRange: [20, 40],
    color: 0x22c55e,
    desc: 'Khu rừng cổ thụ phủ sương quanh năm, nơi người mới tìm dấu tích đầu tiên.'
  },
  {
    id: 'ancient_ruins',
    name: 'Phế Tích Cổ Đại',
    emoji: '🏚️',
    minLevel: 3,
    coinRange: [55, 120],
    xpRange: [35, 65],
    color: 0xd97706,
    desc: 'Đền đài đổ nát chứa đầy bẫy đá và mật mã cổ ngữ.'
  },
  {
    id: 'lava_cavern',
    name: 'Hang Dung Nham',
    emoji: '🌋',
    minLevel: 6,
    coinRange: [95, 190],
    xpRange: [55, 95],
    color: 0xef4444,
    desc: 'Mạch núi lửa rực cháy ẩn giấu tinh thạch và long huyết cổ.'
  },
  {
    id: 'sunken_fleet',
    name: 'Hạm Đội Đắm Tàu',
    emoji: '🌊',
    minLevel: 10,
    coinRange: [150, 290],
    xpRange: [80, 130],
    color: 0x0ea5e9,
    desc: 'Nghĩa địa tàu hải tặc dưới đáy vịnh sâu với vô số rương vàng.'
  },
  {
    id: 'void_spire',
    name: 'Tháp Hư Không',
    emoji: '🌌',
    minLevel: 14,
    coinRange: [240, 450],
    xpRange: [120, 190],
    color: 0x8b5cf6,
    desc: 'Tòa tháp ngoài không gian lưu giữ cổ vật tối thượng.'
  }
];

const RELICS = [
  // Rừng Sương Mù
  { id: 'moss_feather', biomeId: 'mist_forest', rarity: 'common', emoji: '🪶', name: 'Lông Chim Rêu Xanh', value: 45, lore: 'Phát sáng nhẹ mỗi khi có người bước vào sương mù.' },
  { id: 'amber_acorn', biomeId: 'mist_forest', rarity: 'rare', emoji: '🌰', name: 'Quả Sồi Hổ Phách', value: 110, lore: 'Nhựa cây ngàn năm kết tinh thành viên ngọc ấm.' },
  { id: 'silver_antler', biomeId: 'mist_forest', rarity: 'epic', emoji: '🦌', name: 'Gạc Hươu Bạc', value: 240, lore: 'Di vật của vị thần bảo hộ khu rừng.' },
  { id: 'forest_heart', biomeId: 'mist_forest', rarity: 'mythic', emoji: '💚', name: 'Trái Tim Rừng Già', value: 650, lore: 'Hạt giống vĩnh cửu mang sinh khí nguyên thuỷ.' },

  // Phế Tích Cổ Đại
  { id: 'cracked_tablet', biomeId: 'ancient_ruins', rarity: 'common', emoji: '🪨', name: 'Phiến Đá Khắc Ký Tự', value: 70, lore: 'Ghi lại những mảnh sử thi bị lãng quên.' },
  { id: 'bronze_sun_dial', biomeId: 'ancient_ruins', rarity: 'rare', emoji: '🧭', name: 'Đồng Hồ Mặt Trời Đồng', value: 160, lore: 'Kim chỉ bóng luôn hướng về kho báu gần nhất.' },
  { id: 'pharaoh_scarab', biomeId: 'ancient_ruins', rarity: 'epic', emoji: '🪲', name: 'Bọ Hung Ngọc Lục Bảo', value: 360, lore: 'Bùa hộ mệnh của các nhà thám hiểm cổ.' },
  { id: 'crown_of_ashes', biomeId: 'ancient_ruins', rarity: 'mythic', emoji: '👑', name: 'Vương Miện Tro Tàn', value: 900, lore: 'Vương miện thất lạc của vương triều đầu tiên.' },

  // Hang Dung Nham
  { id: 'obsidian_shard', biomeId: 'lava_cavern', rarity: 'common', emoji: '🖤', name: 'Mảnh Hắc Diện Thạch', value: 110, lore: 'Sắc bén như lưỡi dao rèn từ tâm núi lửa.' },
  { id: 'magma_pearl', biomeId: 'lava_cavern', rarity: 'rare', emoji: '🔴', name: 'Ngọc Dung Nham', value: 240, lore: 'Viên ngọc luôn giữ nhiệt độ ấm áp dù dưới tuyết.' },
  { id: 'phoenix_ash_urn', biomeId: 'lava_cavern', rarity: 'epic', emoji: '🏺', name: 'Bình Tro Phượng Hoàng', value: 520, lore: 'Toả ra tia lửa vàng mỗi khi mở nắp.' },
  { id: 'dragon_scale', biomeId: 'lava_cavern', rarity: 'mythic', emoji: '🐉', name: 'Vảy Hỏa Long Cổ', value: 1350, lore: 'Chiếc vảy bất hoại rơi lại sau trận chiến ngàn năm.' },

  // Hạm Đội Đắm Tàu
  { id: 'rusty_doubloon', biomeId: 'sunken_fleet', rarity: 'common', emoji: '🪙', name: 'Đồng Vàng Hải Tặc', value: 170, lore: 'Tiền xu khắc hình đầu lâu của hạm đội cũ.' },
  { id: 'coral_spyglass', biomeId: 'sunken_fleet', rarity: 'rare', emoji: '🔭', name: 'Ống Nhòm San Hô', value: 360, lore: 'Nhìn xuyên màn sương biển tìm kho báu chìm.' },
  { id: 'siren_shell', biomeId: 'sunken_fleet', rarity: 'epic', emoji: '🐚', name: 'Vỏ Ốc Mỹ Nhân Ngư', value: 780, lore: 'Vang vọng tiếng hát dẫn đường trong đêm bão.' },
  { id: 'trident_crest', biomeId: 'sunken_fleet', rarity: 'mythic', emoji: '🔱', name: 'Ấn Ký Đinh Ba', value: 1950, lore: 'Bảo vật tối cao giúp làm chủ sóng biển sâu.' },

  // Tháp Hư Không
  { id: 'star_dust', biomeId: 'void_spire', rarity: 'common', emoji: '✨', name: 'Bụi Tinh Tú', value: 260, lore: 'Hạt sáng lơ lửng từ rìa ngân hà.' },
  { id: 'eclipse_prism', biomeId: 'void_spire', rarity: 'rare', emoji: '🔮', name: 'Lăng Kính Nhật Thực', value: 540, lore: 'Phản chiếu những dòng thời gian song song.' },
  { id: 'chrono_hourglass', biomeId: 'void_spire', rarity: 'epic', emoji: '⏳', name: 'Đồng Hồ Cát Thời Không', value: 1150, lore: 'Hạt cát bên trong chảy ngược lên trên.' },
  { id: 'astral_relic', biomeId: 'void_spire', rarity: 'mythic', emoji: '🌟', name: 'Thánh Tích Tinh Cầu', value: 2800, lore: 'Cổ vật huyền thoại chứa sức mạnh của cả vũ trụ.' }
];

const RIDDLES = [
  { q: 'Cái gì càng chia sẻ càng nhiều, càng giữ riêng càng mất?', options: ['Kiến thức', 'Vàng bạc', 'Bí mật'], answer: 0 },
  { q: 'Thứ gì có thành phố nhưng không có nhà, có sông nhưng không có nước?', options: ['Giấc mơ', 'Bản đồ', 'Sa mạc'], answer: 1 },
  { q: 'Cái gì đi khắp thế gian mà vẫn đứng yên một góc?', options: ['Con tem', 'Ngọn gió', 'Ánh trăng'], answer: 0 },
  { q: 'Thứ gì bạn bẻ gãy ngay khi chỉ cần gọi tên nó?', options: ['Lời hứa', 'Sự im lặng', 'Tảng băng'], answer: 1 },
  { q: 'Tôi có kim nhưng không biết may, tôi chỉ hướng mà không biết đi. Tôi là gì?', options: ['Cây xương rồng', 'La bàn', 'Đồng hồ cát'], answer: 1 },
  { q: 'Càng lấy đi bao nhiêu thì nó càng lớn ra bấy nhiêu. Đó là gì?', options: ['Cái hố', 'Đống cát', 'Ngọn lửa'], answer: 0 }
];

const WORLD_BOSSES = [
  { id: 'boss_wolf', biomeId: 'mist_forest', emoji: '🐺', name: 'Sói Đầu Đàn Sương Mù', maxHp: 1200, rewardPool: 800 },
  { id: 'boss_golem', biomeId: 'ancient_ruins', emoji: '🗿', name: 'Khổng Lồ Đá Cổ Đại', maxHp: 2500, rewardPool: 1600 },
  { id: 'boss_dragon', biomeId: 'lava_cavern', emoji: '🐉', name: 'Hỏa Long Hộ Kho', maxHp: 4500, rewardPool: 2800 },
  { id: 'boss_kraken', biomeId: 'sunken_fleet', emoji: '🦑', name: 'Thủy Quái Kraken', maxHp: 6800, rewardPool: 4200 },
  { id: 'boss_void', biomeId: 'void_spire', emoji: '👁️', name: 'Chúa Tể Hư Không', maxHp: 10000, rewardPool: 6500 }
];

const CODEX_MILESTONES = [
  { count: 5, title: 'Nhà Sưu Tầm Tập Sự', reward: 300 },
  { count: 10, title: 'Thợ Săn Di Tích', reward: 800 },
  { count: 15, title: 'Học Giả Cổ Vật', reward: 1800 },
  { count: 20, title: 'Huyền Thoại Bách Khoa', reward: 5000 }
];

const xpNeededForLevel = (level) => 100 + (Math.max(1, level) - 1) * 75;
const COOLDOWN_SECONDS = 45;
const MAP_COST = 4; // 4 mảnh bản đồ ghép thành 1 Kho Báu Đặc Biệt

module.exports = {
  RARITIES,
  BIOMES,
  RELICS,
  RIDDLES,
  WORLD_BOSSES,
  CODEX_MILESTONES,
  xpNeededForLevel,
  COOLDOWN_SECONDS,
  MAP_COST
};
