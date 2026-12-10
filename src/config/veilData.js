'use strict';

/**
 * THE VEIL: KỶ NGUYÊN QUỶ DỊ — Bộ dữ liệu gốc (GDD 1.0)
 */

const ORIGINS = [
  { id: 'mortal', name: 'Người Phàm', emoji: '🧑', desc: 'Cân bằng mọi phương diện, thích nghi nhanh với biến cố Đêm Không Sao.', bonus: { hp: 20, atk: 2, def: 2, spd: 2, san: 5 } },
  { id: 'survivor', name: 'Kẻ Sống Sót', emoji: '🩸', desc: 'Từng thoát khỏi một Quỷ Vực. Ý chí và khả năng sinh tồn vượt trội.', bonus: { hp: 35, wil: 5, def: 3, san: 10 } },
  { id: 'ancient_blood', name: 'Hậu Duệ Cổ Tộc', emoji: '🏛️', desc: 'Mang huyết mạch cổ xưa từ Thời Đại Phong Ấn.', bonus: { sp: 20, atk: 4, ins: 4 } },
  { id: 'scholar', name: 'Học Giả', emoji: '📜', desc: 'Am hiểu cổ thư, nhạy bén trong điều tra manh mối và quy luật dị thường.', bonus: { intel: 6, ins: 5, sp: 15 } },
  { id: 'believer', name: 'Tín Đồ', emoji: '🕯️', desc: 'Có liên hệ với giáo hội cổ, tinh thần ổn định trước áp lực kinh dị.', bonus: { wil: 5, san: 15, def: 3 } },
  { id: 'nameless', name: 'Người Vô Danh', emoji: '🎭', desc: 'Ký ức bị xóa sau Đêm Không Sao. Mang nhiều bí mật và vận mệnh bất định.', bonus: { luk: 6, ins: 4, spd: 4, cor: 5 } }
];

const PATHS = [
  {
    id: 'nightwalker', name: 'Dạ Hành', role: 'Sát thủ', emoji: '🗡️',
    desc: 'Ẩn thân trong màn đêm, tốc độ cao và đòn chí mạng.',
    skill: { name: 'Ảnh Sát', cost: 15, mult: 1.75, effect: 'bleed', desc: 'Đánh chí mạng từ bóng tối (175% ATK).' },
    sideEffect: 'Dễ mất SAN khi ở một mình trong Quỷ Vực tối.'
  },
  {
    id: 'spirit_seer', name: 'Linh Tri', role: 'Pháp sư', emoji: '🔮',
    desc: 'Khai mở linh giác, tiên đoán quy luật và điều khiển năng lượng siêu phàm.',
    skill: { name: 'Linh Thị Phá Giải', cost: 18, mult: 1.65, effect: 'reveal', desc: 'Gây sát thương phép theo INT và hé lộ điểm yếu.' },
    sideEffect: 'Nhìn thấy quá nhiều chân tướng làm tăng tốc độ giảm SAN.'
  },
  {
    id: 'bloodline', name: 'Huyết Mạch', role: 'Đấu sĩ', emoji: '🩸',
    desc: 'Rèn luyện thể phách cực hạn, lấy máu đổi sức mạnh.',
    skill: { name: 'Huyết Bạo', cost: 14, mult: 1.85, effect: 'lifesteal', desc: 'Tấn công mạnh mẽ (185% ATK) và hồi 20% sát thương thành HP.' },
    sideEffect: 'Tăng nhẹ COR khi kích hoạt huyết khí quá mức.'
  },
  {
    id: 'heavenly_secret', name: 'Thiên Cơ', role: 'Chiến thuật', emoji: '☯️',
    desc: 'Thao túng vận mệnh, nhân quả và xác suất.',
    skill: { name: 'Nghịch Chuyển Nhân Quả', cost: 20, mult: 1.55, effect: 'shield', desc: 'Gây sát thương và tạo Khiên hộ mệnh.' },
    sideEffect: 'Can thiệp nhân quả gây phản phệ lên LUK nếu lạm dụng.'
  },
  {
    id: 'sword_dao', name: 'Kiếm Đạo', role: 'Kiếm sĩ', emoji: '⚔️',
    desc: 'Công thủ toàn diện, kiếm ý trảm phá tà ma.',
    skill: { name: 'Thanh Minh Kiếm Trảm', cost: 16, mult: 1.8, effect: 'pierce', desc: 'Xuyên 35% phòng thủ của Quỷ Dị.' },
    sideEffect: 'Yêu cầu kỷ luật tinh thần cao.'
  },
  {
    id: 'ghost_cult', name: 'Quỷ Tu', role: 'Dị năng', emoji: '👁️',
    desc: 'Lấy độc trị độc, trực tiếp khai thác sức mạnh của Quỷ Dị.',
    skill: { name: 'Quỷ Khí Phệ Hồn', cost: 18, mult: 2.0, effect: 'curse', desc: 'Gây sát thương cực lớn (200% ATK) nhưng tăng +3 COR.' },
    sideEffect: 'COR tăng nhanh, dễ kích hoạt nhiệm vụ biến dị.'
  },
  {
    id: 'talisman', name: 'Phù Đạo', role: 'Hỗ trợ', emoji: '🧿',
    desc: 'Chuyên gia phong ấn, kết giới và thanh tẩy ô nhiễm.',
    skill: { name: 'Thái Ất Phong Ma Phù', cost: 18, mult: 1.45, effect: 'seal_boost', desc: 'Làm suy yếu Quỷ Dị và tăng 25% tỉ lệ Phong Ấn.' },
    sideEffect: 'Tiêu hao nhiều SP trong giao tranh kéo dài.'
  },
  {
    id: 'dream_dao', name: 'Mộng Đạo', role: 'Khống chế', emoji: '🌙',
    desc: 'Thao túng giấc mơ, ảo giác và tinh thần đối thủ.',
    skill: { name: 'Mộng Yểm Triền Miên', cost: 17, mult: 1.5, effect: 'stun', desc: 'Có tỉ lệ làm choáng Quỷ Dị 1 lượt.' },
    sideEffect: 'Ranh giới giữa thực tại và giấc mơ dễ bị mờ nhạt.'
  },
  {
    id: 'spacetime', name: 'Thời Không', role: 'Đặc biệt', emoji: '⏳',
    desc: 'Con đường hiếm chạm tới quy luật không gian và thời gian.',
    skill: { name: 'Thời Gian Đình Trệ', cost: 24, mult: 1.75, effect: 'haste', desc: 'Tấn công xuyên không và giảm lượt hành động của địch.' },
    sideEffect: 'Áp lực cực lớn lên cả SAN lẫn SP.'
  },
  {
    id: 'void_dao', name: 'Vô Đạo', role: 'Bí ẩn', emoji: '🕳️',
    desc: 'Phát triển không theo quy tắc thông thường, dung nạp mọi dị thường.',
    skill: { name: 'Hư Vô Thôn Phệ', cost: 20, mult: 1.9, effect: 'burn', desc: 'Thiêu đốt bản chất mục tiêu bằng ngọn lửa hư vô.' },
    sideEffect: 'Không được các giáo hội chính thống tin tưởng.'
  }
];

const REALMS = [
  { level: 1, name: 'Phàm Nhân', xpNeed: 100, stonesNeed: 0, hpBonus: 0, atkBonus: 0, defBonus: 0 },
  { level: 2, name: 'Khai Mạch', xpNeed: 220, stonesNeed: 3, hpBonus: 40, atkBonus: 6, defBonus: 4 },
  { level: 3, name: 'Luyện Khí', xpNeed: 400, stonesNeed: 8, hpBonus: 60, atkBonus: 9, defBonus: 6 },
  { level: 4, name: 'Trúc Cơ', xpNeed: 680, stonesNeed: 15, hpBonus: 90, atkBonus: 14, defBonus: 10 },
  { level: 5, name: 'Kim Đan', xpNeed: 1100, stonesNeed: 25, hpBonus: 140, atkBonus: 20, defBonus: 14 },
  { level: 6, name: 'Nguyên Anh', xpNeed: 1700, stonesNeed: 40, hpBonus: 200, atkBonus: 28, defBonus: 20 },
  { level: 7, name: 'Hóa Thần', xpNeed: 2600, stonesNeed: 60, hpBonus: 280, atkBonus: 38, defBonus: 28 },
  { level: 8, name: 'Độ Kiếp', xpNeed: 3800, stonesNeed: 90, hpBonus: 380, atkBonus: 50, defBonus: 36 },
  { level: 9, name: 'Chân Nhân', xpNeed: 5500, stonesNeed: 130, hpBonus: 520, atkBonus: 66, defBonus: 48 },
  { level: 10, name: 'Đạo Chủ', xpNeed: 999999, stonesNeed: 999, hpBonus: 750, atkBonus: 90, defBonus: 65 }
];

const REGIONS = [
  { id: 'pham_thanh', name: 'Phàm Thành', emoji: '🏙️', minRealm: 1, danger: 1, theme: 'Thành phố trung tâm — khởi đầu, giao dịch, tổ chức.', anomalies: ['AN-001', 'AN-002'] },
  { id: 'co_thon', name: 'Cổ Thôn', emoji: '🏮', minRealm: 1, danger: 2, theme: 'Làng cổ phương Đông — tín ngưỡng và phong ấn cổ.', anomalies: ['AN-003', 'AN-004'] },
  { id: 'da_thanh', name: 'Dạ Thành', emoji: '🌃', minRealm: 2, danger: 3, theme: 'Thành phố vĩnh dạ — Quỷ Quy và bí mật thế giới ngầm.', anomalies: ['AN-005', 'AN-006'] },
  { id: 'van_cot_son', name: 'Vạn Cốt Sơn', emoji: '⛰️', minRealm: 3, danger: 4, theme: 'Núi cổ — bí cảnh, tu luyện và di tích thời Phong Ấn.', anomalies: ['AN-007', 'AN-008'] },
  { id: 'hac_hai', name: 'Hắc Hải', emoji: '🌊', minRealm: 4, danger: 5, theme: 'Biển dị thường — thám hiểm và sinh vật ngoài không gian.', anomalies: ['AN-009', 'AN-010'] },
  { id: 'thanh_do', name: 'Thánh Đô', emoji: '⛪', minRealm: 5, danger: 5, theme: 'Thành phố giáo hội — thần học và xung đột giáo phái.', anomalies: ['AN-011', 'AN-012'] },
  { id: 'vo_danh_thu_vien', name: 'Vô Danh Thư Viện', emoji: '📚', minRealm: 6, danger: 6, theme: 'Thư viện cổ — tri thức cấm và sự thật bị xóa.', anomalies: ['AN-013', 'AN-014'] },
  { id: 'tan_vuc', name: 'Tận Vực', emoji: '🕳️', minRealm: 8, danger: 7, theme: 'Vùng đất cuối cùng — Cấm Kỵ và chân tướng Đêm Không Sao.', anomalies: ['AN-015'] }
];

const ANOMALIES = [
  {
    id: 'AN-001', name: 'Tiếng Chuông Lúc 3 Giờ', type: 'Quỷ Quy', grade: 'I · Hung', region: 'pham_thanh',
    hp: 160, atk: 16, def: 10, sanDrain: 6, corGain: 2,
    sign: 'Âm thanh chuông đồng vang lên đúng 03:00 dù thành phố không có nhà thờ.',
    weakness: 'Bịt tai bằng sáp nến phong ấn hoặc dừng kim đồng hồ tháp cổ.',
    lore: 'Hồ sơ điều tra của Cục Dị Thường về thực thể này đều bị xóa trắng.',
    rulePuzzle: {
      prompt: 'Tại Tháp Đồng Hồ Phàm Thành, bạn tìm thấy 3 dòng ghi chép:',
      options: [
        { id: 'r1', text: 'Không đếm số tiếng chuông khi đồng hồ điểm 3 giờ.', correct: true },
        { id: 'r2', text: 'Mở cửa sổ nhìn thẳng xuống quảng trường để tìm người gõ.', correct: false },
        { id: 'r3', text: 'Đáp lại khi nghe thấy tiếng gọi tên mình sau tiếng chuông thứ 3.', correct: false }
      ],
      explanation: 'Đếm số tiếng chuông hoặc đáp lại lời gọi sẽ khiến bạn bị kéo vào Quỷ Vực của nó!'
    }
  },
  {
    id: 'AN-002', name: 'Khách Sạn Không Số', type: 'Quỷ Vực', grade: 'II · Oán', region: 'pham_thanh',
    hp: 220, atk: 20, def: 14, sanDrain: 9, corGain: 3,
    sign: 'Một khách sạn cổ xuất hiện giữa hai con hẻm vốn không có khoảng trống.',
    weakness: 'Tuân thủ đúng quy tắc trong cuốn sổ lễ tân và giữ chiếc chìa khóa đồng kín đáo.',
    lore: 'Những vị khách bước vào phòng số 13 chưa từng được thấy bước ra.',
    rulePuzzle: {
      prompt: 'Cuốn sổ tại quầy lễ tân Khách Sạn Không Số ghi 3 quy tắc. Quy tắc nào là CHÍNH XÁC?',
      options: [
        { id: 'r1', text: 'Không nhận phòng số 13 và không mở cửa khi có người gõ 3 lần.', correct: true },
        { id: 'r2', text: 'Dùng thang máy sau nửa đêm để lên thẳng tầng cao nhất.', correct: false },
        { id: 'r3', text: 'Đưa chiếc chìa khóa đồng cho nhân viên lễ tân giữ hộ.', correct: false }
      ],
      explanation: 'Tuyệt đối không dùng thang máy sau nửa đêm và không để lễ tân thấy chìa khóa đồng!'
    }
  },
  {
    id: 'AN-003', name: 'Miếu Bà Không Mặt', type: 'Quỷ Vật', grade: 'I · Hung', region: 'co_thon',
    hp: 190, atk: 19, def: 12, sanDrain: 7, corGain: 3,
    sign: 'Bức tượng gỗ trong miếu cổ quay đầu theo hướng người nhìn.',
    weakness: 'Thắp 3 nén hương tắt đầu để cắt đứt ánh nhìn.',
    lore: 'Người dân Cổ Thôn từng thờ phụng nó trước Thời Đại Sụp Đổ.',
    rulePuzzle: {
      prompt: 'Khi bước vào Miếu Bà ở Cổ Thôn lúc sương mù dày đặc:',
      options: [
        { id: 'r1', text: 'Cúi đầu nhìn xuống đất và dâng hương bằng tay trái.', correct: true },
        { id: 'r2', text: 'Chạm tay vào mặt tượng để kiểm tra chất liệu gỗ.', correct: false },
        { id: 'r3', text: 'Thổi tắt hết nến trong miếu.', correct: false }
      ],
      explanation: 'Không được nhìn thẳng vào khoảng trống trên khuôn mặt tượng.'
    }
  },
  {
    id: 'AN-004', name: 'Giếng Cạn Vọng Tiếng', type: 'Quỷ Quy', grade: 'II · Oán', region: 'co_thon',
    hp: 240, atk: 22, def: 15, sanDrain: 8, corGain: 4,
    sign: 'Tiếng nước bắn tung tóe phát ra từ chiếc giếng đá khô cạn hàng trăm năm.',
    weakness: 'Ném một đồng tiền cổ xuống giếng trước khi rời đi.',
    lore: 'Kẻ nào nghe thấy giọng nói của chính mình vọng lên sẽ mất một mảnh ký ức.',
    rulePuzzle: {
      prompt: 'Bạn nghe thấy giọng nói quen thuộc gọi từ đáy giếng cạn:',
      options: [
        { id: 'r1', text: 'Im lặng đặt một đồng xu lên thành giếng rồi quay lưng bước đi.', correct: true },
        { id: 'r2', text: 'Soi đèn pin xuống đáy giếng xem ai ở dưới.', correct: false },
        { id: 'r3', text: 'Gọi to tên mình để thử tiếng vang.', correct: false }
      ],
      explanation: 'Ánh sáng chiếu xuống giếng sẽ đánh thức thứ đang ẩn náu bên dưới.'
    }
  },
  {
    id: 'AN-005', name: 'Chuyến Tàu Điện Cuối Đêm', type: 'Quỷ Vực', grade: 'III · Tai', region: 'da_thanh',
    hp: 310, atk: 28, def: 18, sanDrain: 11, corGain: 5,
    sign: 'Đoàn tàu không có người lái dừng tại ga Dạ Thành lúc 00:00.',
    weakness: 'Xuống tàu đúng trạm thứ 4 dù bảng điện tử hiển thị sai.',
    lore: 'Hành khách trên tàu đều mặc trang phục từ Thời Đại Phong Ấn.',
    rulePuzzle: {
      prompt: 'Trên Chuyến Tàu Điện Cuối Đêm, hành khách bên cạnh hỏi bạn mấy giờ rồi:',
      options: [
        { id: 'r1', text: 'Không trả lời và nhìn vào vé tàu giấy của mình.', correct: true },
        { id: 'r2', text: 'Đưa đồng hồ cho họ xem.', correct: false },
        { id: 'r3', text: 'Hỏi lại họ điểm đến của chuyến tàu.', correct: false }
      ],
      explanation: 'Giao tiếp với hành khách vô diện sẽ khiến bạn mất khái niệm thời gian.'
    }
  },
  {
    id: 'AN-006', name: 'Gương Soi Đêm Không Trăng', type: 'Quỷ Khí', grade: 'II · Oán', region: 'da_thanh',
    hp: 260, atk: 25, def: 16, sanDrain: 10, corGain: 4,
    sign: 'Ảnh phản chiếu trong gương cử động chậm hơn bạn 1 giây.',
    weakness: 'Phủ vải đen lên gương và đọc chú phong ấn.',
    lore: 'Một mảnh vỡ của Vô Diện Kính thất lạc ở Chợ Đêm Dạ Thành.',
    rulePuzzle: {
      prompt: 'Khi phát hiện bóng mình trong gương mỉm cười trước khi bạn cười:',
      options: [
        { id: 'r1', text: 'Không đập vỡ gương; dùng vải đen che kín mặt gương ngay lập tức.', correct: true },
        { id: 'r2', text: 'Đập vỡ gương bằng tay không.', correct: false },
        { id: 'r3', text: 'Đứng yên nhìn xem nó làm gì tiếp theo.', correct: false }
      ],
      explanation: 'Đập vỡ gương sẽ giải phóng ảnh phản chiếu ra thế giới thực!'
    }
  },
  {
    id: 'AN-007', name: 'Bia Đá Vạn Cốt', type: 'Quỷ Vật', grade: 'III · Tai', region: 'van_cot_son',
    hp: 380, atk: 32, def: 24, sanDrain: 12, corGain: 5,
    sign: 'Những bộ xương cổ quanh núi tự xếp thành vòng tròn hướng về đỉnh.',
    weakness: 'Phá hủy ấn ký màu đỏ ở mặt sau bia đá.',
    lore: 'Di tích chiến trường của Thời Đại Sụp Đổ.',
    rulePuzzle: {
      prompt: 'Chữ khắc trên Bia Đá Vạn Cốt bắt đầu chảy máu:',
      options: [
        { id: 'r1', text: 'Dùng linh lực xóa chữ ở mặt sau bia đá thay vì đọc thành tiếng.', correct: true },
        { id: 'r2', text: 'Đọc to toàn bộ văn tự cổ trên bia.', correct: false },
        { id: 'r3', text: 'Lấy xương thú quanh bia làm vũ khí.', correct: false }
      ],
      explanation: 'Đọc thành tiếng văn tự cổ sẽ kích hoạt triệu hồi oán linh.'
    }
  },
  {
    id: 'AN-008', name: 'Kiếm Mộ Vô Chủ', type: 'Quỷ Khí', grade: 'III · Tai', region: 'van_cot_son',
    hp: 410, atk: 36, def: 20, sanDrain: 10, corGain: 6,
    sign: 'Hàng trăm thanh kiếm gỉ tự rung lên khi có người mang sát khí.',
    weakness: 'Thu kiếm khí vào vỏ và thi lễ trước mộ.',
    lore: 'Nơi an nghỉ của một Chân Nhân đã ngã xuống vì ô nhiễm.',
    rulePuzzle: {
      prompt: 'Khi đi ngang qua Kiếm Mộ Vô Chủ:',
      options: [
        { id: 'r1', text: 'Cất toàn bộ vũ khí và đi chậm qua cổng đá.', correct: true },
        { id: 'r2', text: 'Rút thanh kiếm sáng nhất cắm ở giữa mộ.', correct: false },
        { id: 'r3', text: 'Chạy thật nhanh qua khu mộ.', correct: false }
      ],
      explanation: 'Rút kiếm giữa mộ sẽ kích động kiếm ý tàn dư tấn công.'
    }
  },
  {
    id: 'AN-009', name: 'Ngọn Hải Đăng Mù Sương', type: 'Quỷ Vực', grade: 'IV · Quỷ', region: 'hac_hai',
    hp: 520, atk: 42, def: 28, sanDrain: 15, corGain: 7,
    sign: 'Ánh sáng đen phát ra từ ngọn hải đăng giữa vùng biển không có đảo.',
    weakness: 'Tắt ngọn lửa xanh ở tầng đỉnh bằng nước muối thánh.',
    lore: 'Dẫn dụ tàu thuyền vào vùng không gian gấp khúc.',
    rulePuzzle: {
      prompt: 'Tia sáng đen từ Hải Đăng quét qua boong tàu:',
      options: [
        { id: 'r1', text: 'Tắt hết đèn trên tàu và nấp sau mạn gỗ.', correct: true },
        { id: 'r2', text: 'Bật đèn pha chiếu thẳng lại ngọn hải đăng.', correct: false },
        { id: 'r3', text: 'Bẻ lái hướng thẳng về phía ánh sáng.', correct: false }
      ],
      explanation: 'Ánh sáng đen sẽ khóa mục tiêu vào bất kỳ nguồn sáng nào đáp trả.'
    }
  },
  {
    id: 'AN-010', name: 'Bản Hợp Xướng Thâm Uyên', type: 'Quỷ Thần', grade: 'IV · Quỷ', region: 'hac_hai',
    hp: 580, atk: 46, def: 30, sanDrain: 18, corGain: 8,
    sign: 'Tiếng hát đa âm phát ra từ dưới đáy Hắc Hải khiến thủy thủ mất phương hướng.',
    weakness: 'Đánh chuông đồng tần số thấp để phá vỡ cộng hưởng.',
    lore: 'Lời thì thầm của một thực thể cổ ngủ yên dưới đáy biển.',
    rulePuzzle: {
      prompt: 'Khi nghe thấy giai điệu êm ái từ dưới mặt nước đen:',
      options: [
        { id: 'r1', text: 'Gõ nhịp đều lên mạn thuyền để giữ tỉnh táo.', correct: true },
        { id: 'r2', text: 'Ngân nga theo giai điệu đó.', correct: false },
        { id: 'r3', text: 'Nhìn xuống mặt nước tìm nguồn phát.', correct: false }
      ],
      explanation: 'Hát theo sẽ tạo liên kết tinh thần trực tiếp với thực thể đáy biển.'
    }
  },
  {
    id: 'AN-011', name: 'Thiên Sứ Lệch Nhịp', type: 'Quỷ Thần', grade: 'IV · Quỷ', region: 'thanh_do',
    hp: 640, atk: 50, def: 34, sanDrain: 16, corGain: 7,
    sign: 'Bức tượng thiên sứ trong thánh đường nhỏ lệ máu vào đúng giờ cầu nguyện.',
    weakness: 'Đọc ngược kinh văn Bình Minh để đảo ngược kết giới.',
    lore: 'Bí mật bị Giáo Hội Bình Minh che giấu suốt 200 năm.',
    rulePuzzle: {
      prompt: 'Trong Thánh Đường Đổ Nát, tiếng cầu nguyện vang lên từ bức tượng rỗng:',
      options: [
        { id: 'r1', text: 'Không quỳ xuống; lùi ra ngoài qua cửa phụ bên trái.', correct: true },
        { id: 'r2', text: 'Quỳ xuống cầu nguyện cùng bức tượng.', correct: false },
        { id: 'r3', text: 'Lau giọt máu trên tượng bằng khăn tay.', correct: false }
      ],
      explanation: 'Quỳ xuống đồng nghĩa với việc ký khế ước hiến tế nhận thức.'
    }
  },
  {
    id: 'AN-012', name: 'Lò Luyện Tội Lỗi', type: 'Quỷ Vực', grade: 'V · Thần', region: 'thanh_do',
    hp: 750, atk: 56, def: 38, sanDrain: 20, corGain: 9,
    sign: 'Ngọn lửa trắng không tỏa nhiệt nhưng thiêu đốt ký ức.',
    weakness: 'Thừa nhận một sự thật giả hoặc dùng Phù Thanh Tẩy.',
    lore: 'Tàn tích quyền năng của một vị thần đã ngã xuống.',
    rulePuzzle: {
      prompt: 'Ngọn lửa trắng hỏi bạn về tội lỗi lớn nhất:',
      options: [
        { id: 'r1', text: 'Giữ im lặng và đặt viên Linh Thạch vào tâm lửa.', correct: true },
        { id: 'r2', text: 'Kể ra toàn bộ bí mật của bản thân.', correct: false },
        { id: 'r3', text: 'Chạm tay vào ngọn lửa để chứng minh vô tội.', correct: false }
      ],
      explanation: 'Ngọn lửa dùng lời thú tội để đốt cháy ký ức thật của bạn.'
    }
  },
  {
    id: 'AN-013', name: 'Cuốn Sách Tự Viết', type: 'Quỷ Khí', grade: 'V · Thần', region: 'vo_danh_thu_vien',
    hp: 820, atk: 60, def: 40, sanDrain: 22, corGain: 10,
    sign: 'Trang giấy tự động ghi lại mọi suy nghĩ của người đang cầm nó.',
    weakness: 'Đóng sách lại trước khi dòng chữ viết đến tên thật của bạn.',
    lore: 'Bản gốc của Vô Tự Thư được Elias Vane canh giữ.',
    rulePuzzle: {
      prompt: 'Cuốn sách cổ bắt đầu viết chính xác hành động tiếp theo của bạn:',
      options: [
        { id: 'r1', text: 'Gấp sách lại ngay và đặt lên kệ có ký hiệu Mắt Nhắm.', correct: true },
        { id: 'r2', text: 'Đọc tiếp đến trang cuối cùng.', correct: false },
        { id: 'r3', text: 'Xé trang giấy đang viết tên mình.', correct: false }
      ],
      explanation: 'Đọc đến trang cuối sẽ hoàn tất việc ghi đè số phận.'
    }
  },
  {
    id: 'AN-014', name: 'Thủ Thư Vô Diện', type: 'Quỷ Thần', grade: 'V · Thần', region: 'vo_danh_thu_vien',
    hp: 900, atk: 65, def: 44, sanDrain: 24, corGain: 10,
    sign: 'Bóng người cao lớn sắp xếp lại những cuốn sách không tồn tại.',
    weakness: 'Trả đúng cuốn sách có bìa màu xám tro.',
    lore: 'Người bảo vệ tri thức cấm của Vô Danh Thư Viện.',
    rulePuzzle: {
      prompt: 'Thủ Thư Vô Diện chìa tay đòi lại cuốn sách bạn chưa từng mượn:',
      options: [
        { id: 'r1', text: 'Đặt một tờ giấy trắng vào tay ông ta và cúi chào.', correct: true },
        { id: 'r2', text: 'Tranh cãi rằng bạn không mượn sách.', correct: false },
        { id: 'r3', text: 'Bỏ chạy khỏi dãy kệ.', correct: false }
      ],
      explanation: 'Tờ giấy trắng tượng trưng cho tri thức chưa được viết — đủ để đánh lừa Thủ Thư.'
    }
  },
  {
    id: 'AN-015', name: 'Kẻ Gõ Chuông Cuối Cùng', type: 'Cấm Kỵ', grade: 'VI · Cấm Kỵ', region: 'tan_vuc',
    hp: 1500, atk: 85, def: 55, sanDrain: 30, corGain: 15,
    sign: 'Bầu trời Tận Vực nứt ra một khe sáng đỏ mỗi khi tiếng chuông vang lên.',
    weakness: 'Cần tri thức tổng hợp từ cả 5 nhóm Tri Thức để phong ấn.',
    lore: 'Thực thể đứng sau sự kiện Đêm Không Sao — "Cánh màn đã được vén lên."',
    rulePuzzle: {
      prompt: 'Trước khe nứt của Tận Vực, tiếng chuông cuối cùng sắp điểm:',
      options: [
        { id: 'r1', text: 'Kích hoạt Phong Ấn Cổ và giữ vững SAN không nhìn vào khe nứt.', correct: true },
        { id: 'r2', text: 'Bước thẳng qua khe nứt để tìm sự thật.', correct: false },
        { id: 'r3', text: 'Đánh chuông thêm một lần nữa.', correct: false }
      ],
      explanation: 'Chỉ những Kẻ Bước Qua Màn mới đủ bản lĩnh giữ phong ấn trước khe nứt Tận Vực.'
    }
  }
];

const ARTIFACTS = [
  { id: 'vo_dien_kinh', name: 'Vô Diện Kính', tier: 4, tierName: 'Địa Khí', emoji: '🪞', effect: '+12 INS, tạo ảo ảnh né đòn (+10 SPD)', sideEffect: '-3 SAN mỗi lần dùng', atk: 4, def: 6, spd: 10, ins: 12 },
  { id: 'nghich_thoi_chung', name: 'Nghịch Thời Chung', tier: 6, tierName: 'Quỷ Khí', emoji: '🕰️', effect: 'Điều chỉnh lượt hành động (+18 SPD, +12 ATK)', sideEffect: '+4 COR mỗi trận', atk: 12, def: 5, spd: 18, ins: 6 },
  { id: 'hac_dang', name: 'Hắc Đăng', tier: 3, tierName: 'Huyền Khí', emoji: '🏮', effect: 'Nhận diện dấu vết Quỷ Dị (+15 INS, +8 INT)', sideEffect: 'Tăng tỉ lệ chạm trán Quỷ Dị', atk: 5, def: 4, spd: 4, ins: 15 },
  { id: 'vo_tu_thu', name: 'Vô Tự Thư', tier: 5, tierName: 'Thiên Khí', emoji: '📖', effect: 'Phát hiện manh mối (+16 INT, +12 INS)', sideEffect: 'Đôi khi hiển thị thông tin chưa kiểm chứng', atk: 6, def: 6, spd: 2, ins: 12 },
  { id: 'huyet_van_kiem', name: 'Huyết Văn Kiếm', tier: 5, tierName: 'Thiên Khí', emoji: '🗡️', effect: 'Tăng mạnh công kích (+24 ATK, +8 SPD)', sideEffect: 'Tiêu hao SP lớn hơn', atk: 24, def: 2, spd: 8, ins: 0 },
  { id: 'chuong_dong_co', name: 'Chuông Đồng Cổ', tier: 2, tierName: 'Linh Khí', emoji: '🔔', effect: 'Ổn định tinh thần (+8 WIL, +8 DEF)', sideEffect: 'Âm thanh có thể thu hút oán linh cấp thấp', atk: 4, def: 8, spd: 2, ins: 4 },
  { id: 'bu_ho_menh_pham', name: 'Bùa Hộ Mệnh Sờn', tier: 1, tierName: 'Phàm Khí', emoji: '🧿', effect: 'Bảo vệ cơ bản (+6 DEF, +4 ATK)', sideEffect: 'Không đáng kể', atk: 4, def: 6, spd: 2, ins: 2 },
  { id: 'an_cam_ky', name: 'Ấn Cấm Kỵ', tier: 7, tierName: 'Cấm Khí', emoji: '👁️‍🗨️', effect: 'Quyền năng tối thượng (+32 ATK, +20 DEF, +20 INS)', sideEffect: '+8 COR mỗi lần kích hoạt', atk: 32, def: 20, spd: 12, ins: 20 }
];

const KNOWLEDGE_CATEGORIES = [
  { id: 'theology', name: 'Thần Học', emoji: '⛪', desc: 'Thực thể cổ đại, thần linh và giáo điều.' },
  { id: 'anomaly_lore', name: 'Quỷ Học', emoji: '👁️', desc: 'Bản chất Quỷ Dị, Quỷ Quy và phương pháp phong ấn.' },
  { id: 'archaeology', name: 'Cổ Học', emoji: '🏺', desc: 'Lịch sử 5 thời đại và các nền văn minh đã mất.' },
  { id: 'cultivation', name: 'Tu Luyện', emoji: '☯️', desc: 'Con đường siêu phàm, cảnh giới và đột phá.' },
  { id: 'forbidden', name: 'Cấm Thư', emoji: '📕', desc: 'Tri thức cấm bị che giấu sau Đêm Không Sao.' }
];

const FACTIONS = [
  { id: 'dawn_church', name: 'Giáo Hội Bình Minh', emoji: '☀️', motto: 'Bảo vệ nhân loại · Thanh tẩy dị thường', perk: 'Giảm hao hụt SAN khi thám hiểm.' },
  { id: 'anomaly_bureau', name: 'Cục Điều Tra Dị Thường', emoji: '🕵️', motto: 'Khoa học · Kiểm soát & lưu trữ hồ sơ', perk: 'Tăng +15% tiến độ giải mã Hồ Sơ Quỷ Dị.' },
  { id: 'nameless_society', name: 'Vô Danh Hội', emoji: '🎭', motto: 'Tìm kiếm chân lý · Trao đổi bí mật', perk: 'Tăng tỉ lệ tìm thấy Ký Ức Phân Mảnh.' },
  { id: 'heavenly_pavilion', name: 'Thiên Cơ Các', emoji: '☯️', motto: 'Nghiên cứu nhân quả · Tiên tri vận mệnh', perk: 'Tăng LUK và tỉ lệ rơi Quỷ Khí.' },
  { id: 'dark_night_cult', name: 'Hắc Dạ Giáo Đoàn', emoji: '🌑', motto: 'Tiếp cận thực thể cổ · Sức mạnh từ bóng tối', perk: 'Tăng sát thương kỹ năng khi COR cao.' },
  { id: 'immortal_hall', name: 'Trường Sinh Điện', emoji: '🏯', motto: 'Theo đuổi bất tử · Tu luyện cảnh giới', perk: 'Tăng +15% Tu Vi (XP Cảnh Giới) khi tu luyện.' }
];

const MEMORIES = [
  { id: 'mem_01', title: 'Đêm Không Sao', desc: 'Khoảnh khắc toàn bộ bầu trời tắt lịm và tiếng nói vang lên: "Cánh màn đã được vén lên."' },
  { id: 'mem_02', title: 'Trang Sách Bị Xé', desc: 'Ghi chú của Elias Vane: "Tên của AN-001 đã tự biến mất khỏi trang giấy sau khi tôi đọc xong."' },
  { id: 'mem_03', title: 'Chìa Khóa Phòng 13', desc: 'Một chiếc chìa khóa đồng lạnh ngắt có khắc chữ: "Không dành cho người sống."' },
  { id: 'mem_04', title: 'Hồ Sơ Bỏ Trống', desc: 'Danh sách 7 điều tra viên Cục Dị Thường — không ai nhớ khuôn mặt của họ.' },
  { id: 'mem_05', title: 'Tiếng Chuông Thứ Tư', desc: 'Sự thật: tiếng chuông lúc 3 giờ không vang ở Phàm Thành, nó vang từ bên kia Tấm Màn.' }
];

const MAIN_QUEST_CH1 = {
  id: 'ch1_bell_3am',
  title: 'Chương 1: Tiếng Chuông Lúc 3 Giờ',
  location: 'Phàm Thành',
  steps: [
    '1. Thu thập lời khai cư dân Phàm Thành về tiếng chuông lúc 3 giờ sáng.',
    '2. Kiểm tra Tháp Đồng Hồ cổ và đối chiếu hồ sơ bỏ trống của Cục Dị Thường.',
    '3. Tìm kiếm tài liệu cũ từ Người Quản Lý Thư Viện Elias Vane.',
    '4. Xác định nguồn phát ra âm thanh và đưa ra quyết định cuối cùng (Kết thúc A/B/C/D).'
  ],
  endings: {
    A: { title: 'Kết thúc A: Niêm Phong Nguồn Dị Thường', rewardCoins: 250, rewardStones: 5, sanDelta: 10, corDelta: -5, desc: 'Bạn phong ấn thành công nguồn dị thường, bảo vệ sự yên bình cho Phàm Thành.' },
    B: { title: 'Kết thúc B: Giao Dị Thường Cho Phe Phái', rewardCoins: 350, rewardStones: 4, repBonus: 40, desc: 'Bạn bàn giao hồ sơ và nguồn dị thường cho tổ chức, nhận được sự tín nhiệm lớn.' },
    C: { title: 'Kết thúc C: Giữ Bí Mật Và Tự Nghiên Cứu', rewardCoins: 180, rewardStones: 6, knowledgeBonus: 25, desc: 'Bạn âm thầm giữ lại manh mối, mở khóa tri thức sâu hơn về Quỷ Quy.' },
    D: { title: 'Kết thúc D: Hé Lộ Bí Mật Đêm Không Sao', rewardCoins: 300, rewardStones: 8, memoryId: 'mem_05', desc: 'Bạn phát hiện tiếng chuông đến từ bên kia Tấm Màn — mở khóa mảnh ký ức ẩn!' }
  }
};

module.exports = {
  ORIGINS,
  PATHS,
  REALMS,
  REGIONS,
  ANOMALIES,
  ARTIFACTS,
  KNOWLEDGE_CATEGORIES,
  FACTIONS,
  MEMORIES,
  MAIN_QUEST_CH1,
  getOrigin: (id) => ORIGINS.find((o) => o.id === id) || ORIGINS[0],
  getPath: (id) => PATHS.find((p) => p.id === id) || PATHS[0],
  getRealm: (lv) => REALMS.find((r) => r.level === lv) || REALMS[0],
  getRegion: (id) => REGIONS.find((r) => r.id === id) || REGIONS[0],
  getAnomaly: (id) => ANOMALIES.find((a) => a.id === id) || ANOMALIES[0],
  getArtifact: (id) => ARTIFACTS.find((a) => a.id === id) || null,
  getFaction: (id) => FACTIONS.find((f) => f.id === id) || null
};
