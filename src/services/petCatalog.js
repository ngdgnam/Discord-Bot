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

const zodiacById = new Map(zodiacPets.map((pet) => [pet.id, pet]));
const sinById = new Map(sinPets.map((pet) => [pet.id, pet]));
const petById = new Map([...zodiacPets, ...sinPets, ...legacyPets].map((pet) => [pet.id, pet]));

module.exports = { zodiacPets, sinPets, legacyPets, zodiacById, sinById, petById };
