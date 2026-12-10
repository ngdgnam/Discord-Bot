'use strict';

const RARITIES = {
  common: { id: 'common', label: 'Thường', emoji: '⚪', color: 0x94a3b8, hex: '#94a3b8', mult: 1.0, weight: 42 },
  uncommon: { id: 'uncommon', label: 'Ít Gặp', emoji: '🟢', color: 0x22c55e, hex: '#22c55e', mult: 1.12, weight: 26 },
  rare: { id: 'rare', label: 'Hiếm', emoji: '🔵', color: 0x3b82f6, hex: '#3b82f6', mult: 1.25, weight: 15 },
  epic: { id: 'epic', label: 'Sử Thi', emoji: '🟣', color: 0xa855f7, hex: '#a855f7', mult: 1.42, weight: 9 },
  legendary: { id: 'legendary', label: 'Huyền Thoại', emoji: '🌟', color: 0xfacc15, hex: '#facc15', mult: 1.65, weight: 4.5 },
  mythic: { id: 'mythic', label: 'Thần Thoại', emoji: '🔴', color: 0xef4444, hex: '#ef4444', mult: 1.9, weight: 2.2 },
  divine: { id: 'divine', label: 'Thần Linh', emoji: '⚜️', color: 0xf59e0b, hex: '#f59e0b', mult: 2.2, weight: 1.0 },
  transcendent: { id: 'transcendent', label: 'Siêu Việt', emoji: '🌌', color: 0xec4899, hex: '#ec4899', mult: 2.55, weight: 0.3 }
};

const ELEMENTS = {
  fire: { id: 'fire', name: 'Lửa', emoji: '🔥', beats: ['grass', 'wind', 'ice'] },
  water: { id: 'water', name: 'Nước', emoji: '💧', beats: ['fire', 'earth'] },
  earth: { id: 'earth', name: 'Đất', emoji: '🪨', beats: ['electric'] },
  wind: { id: 'wind', name: 'Gió', emoji: '🌪️', beats: ['earth', 'grass'] },
  ice: { id: 'ice', name: 'Băng', emoji: '❄️', beats: ['wind', 'grass'] },
  grass: { id: 'grass', name: 'Thảo', emoji: '🌿', beats: ['electric', 'earth'] },
  electric: { id: 'electric', name: 'Sấm', emoji: '⚡', beats: ['water'] },
  light: { id: 'light', name: 'Ánh Sáng', emoji: '✨', beats: ['dark'] },
  dark: { id: 'dark', name: 'Bóng Tối', emoji: '🌑', beats: ['light'] }
};

const PET_SPECIES = [
  // Starter & Core (tương thích 100% pet cũ wolf, cat, dragon, tiger)
  { id: 'cat', name: 'Mèo Mun', emoji: '🐱', rarity: 'common', element: 'light', starter: true, stages: ['Mèo Con', 'Mèo Linh Miêu', 'Thần Miêu Tinh Tú'], atk: 12, def: 10, spd: 14 },
  { id: 'dog', name: 'Cún Shiba', emoji: '🐶', rarity: 'common', element: 'grass', starter: true, stages: ['Cún Con', 'Shiba Trung Thành', 'Hộ Vệ Khuyển Vương'], atk: 13, def: 12, spd: 12 },
  { id: 'wolf', name: 'Sói Bạc', emoji: '🐺', rarity: 'uncommon', element: 'dark', starter: true, stages: ['Sói Con', 'Sói Huyết Nguyệt', 'Lang Vương Fenrir'], atk: 16, def: 12, spd: 15 },
  { id: 'tiger', name: 'Hổ Vằn', emoji: '🐯', rarity: 'uncommon', element: 'fire', starter: true, stages: ['Hổ Con', 'Mãnh Hổ Sơn Lâm', 'Bạch Hổ Chiến Thần'], atk: 17, def: 13, spd: 14 },
  { id: 'bunny', name: 'Thỏ Ngọc', emoji: '🐰', rarity: 'common', element: 'grass', starter: true, stages: ['Thỏ Bông', 'Thỏ Nguyệt Quế', 'Thần Thỏ Cung Trăng'], atk: 10, def: 11, spd: 16 },
  { id: 'hamster', name: 'Hamster Mũm Mĩm', emoji: '🐹', rarity: 'common', element: 'electric', starter: true, stages: ['Hamster Bé', 'Hamster Tia Chớp', 'Siêu Chuột Sấm Sét'], atk: 11, def: 10, spd: 17 },
  { id: 'penguin', name: 'Chim Cánh Cụt', emoji: '🐧', rarity: 'common', element: 'water', starter: false, stages: ['Cánh Cụt Băng', 'Kỵ Sĩ Bắc Cực', 'Đế Vương Băng Giá'], atk: 12, def: 14, spd: 11 },
  { id: 'fox', name: 'Cáo Lửa', emoji: '🦊', rarity: 'uncommon', element: 'fire', starter: false, stages: ['Cáo Con', 'Hồ Ly Lửa', 'Cửu Vĩ Thiên Hồ'], atk: 15, def: 11, spd: 16 },
  { id: 'owl', name: 'Cú Trí Tuệ', emoji: '🦉', rarity: 'uncommon', element: 'light', starter: false, stages: ['Cú Đêm', 'Cú Tiên Tri', 'Hiền Giả Bầu Trời'], atk: 14, def: 13, spd: 14 },
  { id: 'panda', name: 'Gấu Trúc Kungfu', emoji: '🐼', rarity: 'rare', element: 'grass', starter: false, stages: ['Gấu Trúc Nhỏ', 'Võ Sư Gấu Trúc', 'Đại Sư Thái Cực'], atk: 18, def: 18, spd: 11 },
  { id: 'shiba', name: 'Shiba Hoàng Kim', emoji: '🐕', rarity: 'rare', element: 'electric', starter: false, stages: ['Doge Nhỏ', 'Shiba Lôi Thần', 'Hoàng Kim Khuyển Đế'], atk: 17, def: 15, spd: 16 },
  { id: 'dragon', name: 'Rồng Lửa', emoji: '🐉', rarity: 'epic', element: 'fire', starter: true, stages: ['Rồng Ấu Trùng', 'Hỏa Long Vương', 'Cổ Long Hủy Diệt'], atk: 21, def: 17, spd: 16 },
  { id: 'unicorn', name: 'Kỳ Lân Ánh Sáng', emoji: '🦄', rarity: 'epic', element: 'light', starter: false, stages: ['Kỳ Lân Nhỏ', 'Bạch Kỳ Lân', 'Thánh Thú Thiên Đàng'], atk: 19, def: 18, spd: 19 },
  { id: 'kitsune', name: 'Hồ Ly Chín Đuôi', emoji: '🦊', rarity: 'epic', element: 'dark', starter: false, stages: ['Tiểu Hồ Ly', 'Huyền Hồ Ly', 'Thần Hồ Cửu Vĩ'], atk: 22, def: 15, spd: 20 },
  { id: 'phoenix', name: 'Phượng Hoàng Bất Tử', emoji: '🔥', rarity: 'legendary', element: 'fire', starter: false, stages: ['Phượng Non', 'Hỏa Phượng Hoàng', 'Chu Tước Vĩnh Hằng'], atk: 25, def: 20, spd: 22 },
  { id: 'celestial_cat', name: 'Mèo Ngân Hà', emoji: '🌌', rarity: 'legendary', element: 'light', starter: false, stages: ['Mèo Sao Băng', 'Linh Miêu Tinh Vân', 'Chúa Tể Vũ Trụ'], atk: 24, def: 22, spd: 24 },

  // ===== 12 Pet Cung Hoàng Đạo (Zodiac — The Lost Arcana) =====
  { id: 'zodiac_aries', name: 'Hỏa Giác Dương', emoji: '♈', rarity: 'epic', element: 'fire', category: 'zodiac', zodiacSign: 'Aries', starter: false, stages: ['Dương Tinh Non', 'Hỏa Giác Chiến Dương', 'Bạch Dương Thần Hỏa'], atk: 23, def: 16, spd: 20 },
  { id: 'zodiac_taurus', name: 'Kim Ngưu', emoji: '♉', rarity: 'epic', element: 'earth', category: 'zodiac', zodiacSign: 'Taurus', starter: false, stages: ['Tiểu Kim Ngưu', 'Thiết Giáp Ngưu', 'Kim Ngưu Bất Hoại'], atk: 19, def: 25, spd: 13 },
  { id: 'zodiac_gemini', name: 'Song Sinh Linh', emoji: '♊', rarity: 'epic', element: 'wind', category: 'zodiac', zodiacSign: 'Gemini', starter: false, stages: ['Song Ảnh', 'Song Sinh Ảo Ảnh', 'Huyễn Linh Song Tử'], atk: 21, def: 15, spd: 25 },
  { id: 'zodiac_cancer', name: 'Nguyệt Giải', emoji: '♋', rarity: 'epic', element: 'water', category: 'zodiac', zodiacSign: 'Cancer', starter: false, stages: ['Cự Giải Con', 'Nguyệt Giáp Giải', 'Thủy Thần Cự Giải'], atk: 18, def: 24, spd: 16 },
  { id: 'zodiac_leo', name: 'Nhật Sư', emoji: '♌', rarity: 'legendary', element: 'light', category: 'zodiac', zodiacSign: 'Leo', starter: false, stages: ['Sư Tử Con', 'Hoàng Kim Nhật Sư', 'Thái Dương Sư Vương'], atk: 27, def: 21, spd: 22 },
  { id: 'zodiac_virgo', name: 'Thánh Linh', emoji: '♍', rarity: 'epic', element: 'light', category: 'zodiac', zodiacSign: 'Virgo', starter: false, stages: ['Tinh Linh Trắng', 'Thánh Nữ Linh', 'Thiên Sứ Thanh Tẩy'], atk: 20, def: 21, spd: 21 },
  { id: 'zodiac_libra', name: 'Thiên Bình Linh', emoji: '♎', rarity: 'epic', element: 'wind', category: 'zodiac', zodiacSign: 'Libra', starter: false, stages: ['Linh Cân Bằng', 'Phán Quyết Thiên Bình', 'Chủ Tể Nhân Quả'], atk: 21, def: 20, spd: 21 },
  { id: 'zodiac_scorpio', name: 'Độc Hạt', emoji: '♏', rarity: 'legendary', element: 'dark', category: 'zodiac', zodiacSign: 'Scorpio', starter: false, stages: ['Hạt Độc Nhỏ', 'Huyết Độc Thiên Hạt', 'Minh Vương Bọ Cạp'], atk: 28, def: 18, spd: 24 },
  { id: 'zodiac_sagittarius', name: 'Tinh Tiễn', emoji: '♐', rarity: 'epic', element: 'fire', category: 'zodiac', zodiacSign: 'Sagittarius', starter: false, stages: ['Xạ Thủ Tinh Linh', 'Hỏa Tiễn Nhân Mã', 'Thần Cung Tinh Tú'], atk: 25, def: 15, spd: 23 },
  { id: 'zodiac_capricorn', name: 'Hắc Sơn Dương', emoji: '♑', rarity: 'epic', element: 'earth', category: 'zodiac', zodiacSign: 'Capricorn', starter: false, stages: ['Sơn Dương Đá', 'Hắc Nham Sơn Dương', 'Ma Kết Cổ Thần'], atk: 22, def: 24, spd: 16 },
  { id: 'zodiac_aquarius', name: 'Lôi Thủy Linh', emoji: '♒', rarity: 'legendary', element: 'electric', category: 'zodiac', zodiacSign: 'Aquarius', starter: false, stages: ['Thủy Lôi Tinh', 'Lôi Triều Bảo Bình', 'Thần Bão Thái Cổ'], atk: 26, def: 20, spd: 25 },
  { id: 'zodiac_pisces', name: 'Mộng Ngư', emoji: '♓', rarity: 'mythic', element: 'ice', category: 'zodiac', zodiacSign: 'Pisces', starter: false, stages: ['Ngư Mộng Nhỏ', 'Huyễn Hải Song Ngư', 'Mộng Đế Thâm Uyên'], atk: 27, def: 23, spd: 27 },

  // ===== 7 Pet Đại Tội (Seven Sins — The Lost Arcana) =====
  { id: 'sin_pride', name: 'Solarius', emoji: '👑', rarity: 'divine', element: 'light', category: 'seven_sins', sinType: 'Pride (Kiêu Ngạo)', starter: false, stages: ['Ánh Dương Ngạo Mạn', 'Hoàng Đế Solarius', 'Chí Tôn Kiêu Ngạo'], atk: 32, def: 26, spd: 27 },
  { id: 'sin_greed', name: 'Mammon', emoji: '💰', rarity: 'mythic', element: 'earth', category: 'seven_sins', sinType: 'Greed (Tham Lam)', starter: false, stages: ['Quỷ Tham Lam', 'Hấp Tinh Mammon', 'Chúa Tể Kho Báu'], atk: 28, def: 28, spd: 22 },
  { id: 'sin_lust', name: 'Seraphine', emoji: '🥀', rarity: 'mythic', element: 'dark', category: 'seven_sins', sinType: 'Lust (Dục Vọng)', starter: false, stages: ['Mị Ảnh', 'Huyết Hồng Seraphine', 'Nữ Hoàng Mê Hoặc'], atk: 29, def: 22, spd: 28 },
  { id: 'sin_envy', name: 'Vesper', emoji: '🐍', rarity: 'mythic', element: 'water', category: 'seven_sins', sinType: 'Envy (Đố Kỵ)', starter: false, stages: ['Ảnh Xà', 'Huyễn Xà Vesper', 'Kẻ Sao Chép Vô Hình'], atk: 30, def: 22, spd: 27 },
  { id: 'sin_gluttony', name: 'Beelzebub', emoji: '🪲', rarity: 'mythic', element: 'grass', category: 'seven_sins', sinType: 'Gluttony (Phàm Ăn)', starter: false, stages: ['Ấu Trùng Hư Vô', 'Thôn Thiên Beelzebub', 'Vực Thẳm Nuốt Chửng'], atk: 29, def: 29, spd: 20 },
  { id: 'sin_wrath', name: 'Ignar', emoji: '💢', rarity: 'divine', element: 'fire', category: 'seven_sins', sinType: 'Wrath (Cuồng Nộ)', starter: false, stages: ['Hỏa Quỷ Cuồng Nộ', 'Ma Thần Ignar', 'Hủy Diệt Hỏa Ngục'], atk: 35, def: 24, spd: 26 },
  { id: 'sin_sloth', name: 'Morpheus', emoji: '💤', rarity: 'transcendent', element: 'ice', category: 'seven_sins', sinType: 'Sloth (Lười Biếng)', starter: false, stages: ['Mộng Mị', 'Phong Ấn Morpheus', 'Thần Ngủ Vĩnh Hằng'], atk: 34, def: 32, spd: 30 }
];

const PET_SHOP_ITEMS = [
  { id: 'salmon', name: 'Cá Hồi Tươi', emoji: '🐟', price: 25, desc: '+40 Độ no, +10 Hạnh phúc, +5 Thân thiết', hunger: 40, happiness: 10, bond: 5 },
  { id: 'wagyu', name: 'Bít Tết Wagyu', emoji: '🥩', price: 60, desc: '+75 Độ no, +20 Hạnh phúc, +15 Năng lượng, +10 Thân thiết', hunger: 75, happiness: 20, energy: 15, bond: 10 },
  { id: 'magic_cookie', name: 'Bánh Quy EXP', emoji: '🍪', price: 80, desc: '+30 Độ no, +80 XP trực tiếp cho Pet!', hunger: 30, xp: 80, bond: 6 },
  { id: 'soap_spa', name: 'Bộ Spa Thảo Dược', emoji: '🧴', price: 35, desc: '+100 Vệ sinh, +20 Hạnh phúc, +15 Sức khoẻ', hygiene: 100, happiness: 20, health: 15 },
  { id: 'medkit', name: 'Thuốc Hồi Sinh', emoji: '💊', price: 50, desc: 'Hồi đầy 100 Sức khoẻ & +40 Năng lượng', health: 100, energy: 40 },
  { id: 'evo_stone', name: 'Đá Tiến Hoá', emoji: '💎', price: 250, desc: 'Dùng trong /pet evolve để tiến hoá sớm & +5 toàn chỉ số!', special: 'evolve' },
  { id: 'awaken_crystal', name: 'Tinh Thể Thức Tỉnh', emoji: '🔮', price: 600, desc: 'Dùng trong /pet awaken để Thức Tỉnh Pet (yêu cầu Stage 3)!', special: 'awaken' },
  { id: 'transcend_seal', name: 'Ấn Siêu Việt', emoji: '🌌', price: 1500, desc: 'Dùng trong /pet awaken để Siêu Việt Hóa Pet đã Thức Tỉnh!', special: 'transcend' }
];

const WILD_MONSTERS = [
  { name: 'Slime Rừng Xanh', emoji: '🟢', element: 'grass', minLv: 1, power: 0.78, coinReward: [18, 32], xpReward: 30 },
  { name: 'Cua Đá Bãi Biển', emoji: '🦀', element: 'water', minLv: 2, power: 0.9, coinReward: [24, 42], xpReward: 42 },
  { name: 'Dơi Bóng Đêm', emoji: '🦇', element: 'dark', minLv: 4, power: 1.0, coinReward: [32, 55], xpReward: 55 },
  { name: 'Sói Sấm Sét', emoji: '⚡', element: 'electric', minLv: 7, power: 1.1, coinReward: [45, 75], xpReward: 75 },
  { name: 'Rồng Dung Nham', emoji: '🔥', element: 'fire', minLv: 12, power: 1.22, coinReward: [65, 110], xpReward: 110 }
];

const KICK_OUTCOMES = [
  { text: 'né pha chọc ghẹo siêu mượt rồi nhảy lên cào nhẹ vào mặt bạn! Bạn mất **-{loss}** Coin tiền băng cá nhân 😂', coinDelta: -5, happiness: -4, bond: 1 },
  { text: 'nhìn bạn với ánh mắt khinh bỉ cực mạnh 😒 rồi ngoảnh mông đi ngủ.', coinDelta: 0, happiness: -6, bond: 0 },
  { text: 'tưởng bạn đang chơi vật lộn! Nó phấn khích đào đất mang về **+{gain}** Coin lấp lánh ✨', coinDelta: 12, happiness: 8, bond: 3 },
  { text: 'phản đòn tung cú đá xoay 360° khiến cả kênh cười nghiêng ngả! **+{xp} XP** chiến đấu 🥋', coinDelta: 0, happiness: 4, xp: 15, bond: 2 },
  { text: 'chạy vòng quanh rồi dụi đầu làm hoà với bạn — quá dễ thương không nỡ chọc tiếp 🥹', coinDelta: 0, happiness: 10, bond: 4 }
];

function getSpecies(speciesId) {
  return PET_SPECIES.find((s) => s.id === speciesId) || PET_SPECIES[0];
}

function getShopItem(itemId) {
  return PET_SHOP_ITEMS.find((i) => i.id === itemId) || null;
}

function getRarity(rarityId) {
  return RARITIES[rarityId] || RARITIES.common;
}

function getElement(elementId) {
  return ELEMENTS[elementId] || ELEMENTS.light;
}

function rollGachaSpecies() {
  const totalW = Object.values(RARITIES).reduce((s, r) => s + r.weight, 0);
  let r = Math.random() * totalW;
  let pickedRarity = 'common';
  for (const rar of Object.values(RARITIES)) {
    r -= rar.weight;
    if (r <= 0) {
      pickedRarity = rar.id;
      break;
    }
  }
  const pool = PET_SPECIES.filter((s) => s.rarity === pickedRarity);
  const species = pool[Math.floor(Math.random() * pool.length)] || PET_SPECIES[0];
  const shiny = Math.random() < 0.04 ? 1 : 0;
  return { species, shiny };
}

module.exports = {
  RARITIES,
  ELEMENTS,
  PET_SPECIES,
  PET_SHOP_ITEMS,
  WILD_MONSTERS,
  KICK_OUTCOMES,
  getSpecies,
  getShopItem,
  getRarity,
  getElement,
  rollGachaSpecies
};
