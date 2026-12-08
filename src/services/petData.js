'use strict';

const RARITIES = {
  common: { id: 'common', label: 'Thường', emoji: '⚪', color: 0x94a3b8, hex: '#94a3b8', mult: 1.0, weight: 46 },
  uncommon: { id: 'uncommon', label: 'Ít Gặp', emoji: '🟢', color: 0x22c55e, hex: '#22c55e', mult: 1.12, weight: 28 },
  rare: { id: 'rare', label: 'Hiếm', emoji: '🔵', color: 0x3b82f6, hex: '#3b82f6', mult: 1.25, weight: 15 },
  epic: { id: 'epic', label: 'Sử Thi', emoji: '🟣', color: 0xa855f7, hex: '#a855f7', mult: 1.42, weight: 8 },
  legendary: { id: 'legendary', label: 'Huyền Thoại', emoji: '🌟', color: 0xfacc15, hex: '#facc15', mult: 1.65, weight: 3 }
};

const ELEMENTS = {
  fire: { id: 'fire', name: 'Lửa', emoji: '🔥', beats: 'grass' },
  water: { id: 'water', name: 'Nước', emoji: '💧', beats: 'fire' },
  grass: { id: 'grass', name: 'Thảo', emoji: '🌿', beats: 'electric' },
  electric: { id: 'electric', name: 'Sấm', emoji: '⚡', beats: 'water' },
  light: { id: 'light', name: 'Ánh Sáng', emoji: '✨', beats: 'dark' },
  dark: { id: 'dark', name: 'Bóng Tối', emoji: '🌑', beats: 'light' }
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
  { id: 'celestial_cat', name: 'Mèo Ngân Hà', emoji: '🌌', rarity: 'legendary', element: 'light', starter: false, stages: ['Mèo Sao Băng', 'Linh Miêu Tinh Vân', 'Chúa Tể Vũ Trụ'], atk: 24, def: 22, spd: 24 }
];

const PET_SHOP_ITEMS = [
  { id: 'salmon', name: 'Cá Hồi Tươi', emoji: '🐟', price: 25, desc: '+40 Độ no, +10 Hạnh phúc, +5 Thân thiết', hunger: 40, happiness: 10, bond: 5 },
  { id: 'wagyu', name: 'Bít Tết Wagyu', emoji: '🥩', price: 60, desc: '+75 Độ no, +20 Hạnh phúc, +15 Năng lượng, +10 Thân thiết', hunger: 75, happiness: 20, energy: 15, bond: 10 },
  { id: 'magic_cookie', name: 'Bánh Quy EXP', emoji: '🍪', price: 80, desc: '+30 Độ no, +80 XP trực tiếp cho Pet!', hunger: 30, xp: 80, bond: 6 },
  { id: 'soap_spa', name: 'Bộ Spa Thảo Dược', emoji: '🧴', price: 35, desc: '+100 Vệ sinh, +20 Hạnh phúc, +15 Sức khoẻ', hygiene: 100, happiness: 20, health: 15 },
  { id: 'medkit', name: 'Thuốc Hồi Sinh', emoji: '💊', price: 50, desc: 'Hồi đầy 100 Sức khoẻ & +40 Năng lượng', health: 100, energy: 40 },
  { id: 'evo_stone', name: 'Đá Tiến Hoá', emoji: '💎', price: 250, desc: 'Dùng trong /pet evolve để tiến hoá sớm & +5 toàn chỉ số!', special: 'evolve' }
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
