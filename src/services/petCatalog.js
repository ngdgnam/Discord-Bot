const zodiacPets = [
  { id: 'aries', sign: '♈', name: 'Bạch Dương', creature: 'Cừu lửa', emoji: '🐏', color: '#ff7043', archetype: 'horns', lore: 'Nhiệt huyết, can đảm và luôn tiên phong.' },
  { id: 'taurus', sign: '♉', name: 'Kim Ngưu', creature: 'Bò nhỏ', emoji: '🐂', color: '#66bb6a', archetype: 'horns', lore: 'Kiên định, dịu dàng và yêu sự bình yên.' },
  { id: 'gemini', sign: '♊', name: 'Song Tử', creature: 'Hai linh thú', emoji: '👯', color: '#ffd54f', archetype: 'twins', lore: 'Tò mò, lanh lợi và có hai luồng phép thuật.' },
  { id: 'cancer', sign: '♋', name: 'Cự Giải', creature: 'Cua biển', emoji: '🦀', color: '#4fc3f7', archetype: 'crab', lore: 'Ấm áp, biết chở che và mang sức mạnh thủy triều.' },
  { id: 'leo', sign: '♌', name: 'Sư Tử', creature: 'Sư tử', emoji: '🦁', color: '#ffca28', archetype: 'mane', lore: 'Rực rỡ, hào phóng và tự tin.' },
  { id: 'virgo', sign: '♍', name: 'Xử Nữ', creature: 'Tiên nhỏ', emoji: '🧚', color: '#ab80de', archetype: 'wings', lore: 'Tinh tế, tận tâm và khéo léo.' },
  { id: 'libra', sign: '♎', name: 'Thiên Bình', creature: 'Thiên nga', emoji: '🦢', color: '#f48fb1', archetype: 'wings', lore: 'Hòa nhã, công bằng và yêu cái đẹp.' },
  { id: 'scorpio', sign: '♏', name: 'Bọ Cạp', creature: 'Bọ cạp', emoji: '🦂', color: '#ba68c8', archetype: 'tail', lore: 'Sâu sắc, kiên cường và đầy bí ẩn.' },
  { id: 'sagittarius', sign: '♐', name: 'Nhân Mã', creature: 'Nhân mã', emoji: '🏹', color: '#ff8a65', archetype: 'centaur', lore: 'Tự do, lạc quan và thích khám phá.' },
  { id: 'capricorn', sign: '♑', name: 'Ma Kết', creature: 'Dê núi', emoji: '🐐', color: '#90a4ae', archetype: 'horns', lore: 'Bền bỉ, thực tế và leo lên từng đỉnh cao.' },
  { id: 'aquarius', sign: '♒', name: 'Bảo Bình', creature: 'Linh thú nước', emoji: '🌊', color: '#29b6f6', archetype: 'water', lore: 'Độc lập, sáng tạo và mang dòng nước nhiệm màu.' },
  { id: 'pisces', sign: '♓', name: 'Song Ngư', creature: 'Đôi cá mây', emoji: '🐟', color: '#7986cb', archetype: 'twins', lore: 'Mộng mơ, cảm thông và bơi giữa những vì sao.' }
];

const sinPets = [
  { id: 'pride', name: 'Kiêu Hãnh', creature: 'Sư tử thái dương', emoji: '🦁', color: '#ffb300', archetype: 'mane', lore: 'Ánh hào quang biến tự tin thành sức mạnh.' },
  { id: 'greed', name: 'Tham Lam', creature: 'Rồng vàng', emoji: '🐉', color: '#d4af37', archetype: 'horns', lore: 'Tích lũy ánh vàng và bảo vệ kho báu.' },
  { id: 'lust', name: 'Dục Vọng', creature: 'Xà linh hoa hồng', emoji: '🐍', color: '#ec407a', archetype: 'tail', lore: 'Mê hoặc bằng vẻ đẹp và sự quyến rũ.' },
  { id: 'envy', name: 'Ghen Tị', creature: 'Thằn lằn ngọc', emoji: '🦎', color: '#26a69a', archetype: 'tail', lore: 'Đôi mắt ngọc luôn tìm thấy điều kỳ diệu.' },
  { id: 'wrath', name: 'Thịnh Nộ', creature: 'Sói dung nham', emoji: '🐺', color: '#ef5350', archetype: 'mane', lore: 'Ngọn lửa nóng nảy được rèn thành dũng khí.' },
  { id: 'gluttony', name: 'Phàm Ăn', creature: 'Heo rừng mật ong', emoji: '🐗', color: '#ff8f00', archetype: 'round', lore: 'Yêu tiệc tùng và chia sẻ thức ăn.' },
  { id: 'sloth', name: 'Lười Biếng', creature: 'Rùa mộng', emoji: '🐢', color: '#7e57c2', archetype: 'round', lore: 'Chậm rãi, thư thái và biết quý trọng nghỉ ngơi.' }
];

const legacyPets = [
  { id: 'wolf', name: 'Sói', creature: 'Sói', emoji: '🐺', color: '#90a4ae', archetype: 'mane', lore: 'Người bạn đồng hành từ những ngày đầu.' },
  { id: 'cat', name: 'Mèo', creature: 'Mèo', emoji: '🐱', color: '#f48fb1', archetype: 'round', lore: 'Người bạn đồng hành từ những ngày đầu.' },
  { id: 'dragon', name: 'Rồng', creature: 'Rồng', emoji: '🐉', color: '#ef5350', archetype: 'horns', lore: 'Người bạn đồng hành từ những ngày đầu.' },
  { id: 'tiger', name: 'Hổ', creature: 'Hổ', emoji: '🐯', color: '#ff9800', archetype: 'mane', lore: 'Người bạn đồng hành từ những ngày đầu.' }
];

const zodiacDateRanges = [
  { id: 'aries', start: 321, end: 419 },
  { id: 'taurus', start: 420, end: 520 },
  { id: 'gemini', start: 521, end: 620 },
  { id: 'cancer', start: 621, end: 722 },
  { id: 'leo', start: 723, end: 822 },
  { id: 'virgo', start: 823, end: 922 },
  { id: 'libra', start: 923, end: 1022 },
  { id: 'scorpio', start: 1023, end: 1121 },
  { id: 'sagittarius', start: 1122, end: 1221 },
  { id: 'capricorn', start: 1222, end: 119 },
  { id: 'aquarius', start: 120, end: 218 },
  { id: 'pisces', start: 219, end: 320 }
];

const zodiacById = new Map(zodiacPets.map((pet) => [pet.id, pet]));
const sinById = new Map(sinPets.map((pet) => [pet.id, pet]));
const petById = new Map([...zodiacPets, ...sinPets, ...legacyPets].map((pet) => [pet.id, pet]));

function getZodiacForBirthday(day, month) {
  const date = new Date(Date.UTC(2000, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  const key = month * 100 + day;
  const range = zodiacDateRanges.find(({ start, end }) => (
    start > end ? key >= start || key <= end : key >= start && key <= end
  ));
  return range ? zodiacById.get(range.id) : null;
}

module.exports = {
  zodiacPets, sinPets, legacyPets, zodiacById, sinById, petById, zodiacDateRanges, getZodiacForBirthday
};
