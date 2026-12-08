'use strict';

// Bộ bài Tarot Rider-Waite đầy đủ 78 lá (22 Ẩn Chính Major Arcana + 56 Ẩn Phụ Minor Arcana)

const MAJOR_ARCANA = [
  { id: 0, numeral: '0', en: 'The Fool', vi: 'Kẻ Khờ', element: 'Khí 🌬️', astro: 'Sao Thiên Vương', yesNo: 'yes', kw: 'Khởi đầu mới, tự do, mạo hiểm, thuần khiết', up: 'Một hành trình hoàn toàn mới đang mở ra trước mắt. Hãy tin vào trực giác và dám bước ra khỏi vùng an toàn.', rev: 'Bốc đồng, thiếu chuẩn bị hoặc sợ hãi thay đổi khiến bạn chần chừ trước cơ hội.', love: 'Tình cảm tươi mới, tự nhiên, không ràng buộc; hãy mở lòng đón nhận bất ngờ.', career: 'Thời điểm vàng để thử hướng đi mới, khởi nghiệp hoặc học kỹ năng mới.' },
  { id: 1, numeral: 'I', en: 'The Magician', vi: 'Pháp Sư', element: 'Khí 🌬️', astro: 'Sao Thủy', yesNo: 'yes', kw: 'Ý chí, tài năng, hiện thực hoá, chủ động', up: 'Bạn đã có đủ công cụ và năng lực để biến ý tưởng thành hiện thực. Hãy hành động ngay!', rev: 'Năng lượng phân tán, tự nghi ngờ bản thân hoặc có dấu hiệu bị thao túng lời nói.', love: 'Sức hút mạnh mẽ, hãy chủ động thể hiện tình cảm chân thành.', career: 'Đỉnh cao sáng tạo và đàm phán — dự án của bạn dễ ghi dấu ấn lớn.' },
  { id: 2, numeral: 'II', en: 'The High Priestess', vi: 'Nữ Tư Tế', element: 'Nước 💧', astro: 'Mặt Trăng', yesNo: 'maybe', kw: 'Trực giác, bí mật, tĩnh lặng, nội tâm', up: 'Câu trả lời nằm sâu bên trong bạn. Hãy lắng nghe trực giác, quan sát kỹ trước khi quyết định.', rev: 'Bỏ qua linh cảm của chính mình hoặc có bí mật chưa được hé lộ.', love: 'Mối quan hệ sâu sắc nhưng còn nhiều điều chưa nói hết — cần sự kiên nhẫn.', career: 'Đừng vội tiết lộ kế hoạch; hãy nghiên cứu âm thầm và tích luỹ tri thức.' },
  { id: 3, numeral: 'III', en: 'The Empress', vi: 'Nữ Hoàng', element: 'Đất 🌿', astro: 'Sao Kim', yesNo: 'yes', kw: 'Trù phú, yêu thương, sáng tạo, nuôi dưỡng', up: 'Giai đoạn viên mãn, dồi dào cả về cảm xúc lẫn vật chất. Mọi thứ bạn chăm chút đều đơm hoa kết trái.', rev: 'Chăm lo cho người khác quá mức mà quên bản thân, hoặc bế tắc sáng tạo.', love: 'Tình yêu ngọt ngào, ấm áp, gắn kết và tràn đầy sự quan tâm.', career: 'Tài lộc khởi sắc, môi trường làm việc thuận hoà và giàu cảm hứng.' },
  { id: 4, numeral: 'IV', en: 'The Emperor', vi: 'Hoàng Đế', element: 'Lửa 🔥', astro: 'Bạch Dương', yesNo: 'yes', kw: 'Kỷ luật, lãnh đạo, ổn định, bảo vệ', up: 'Sự vững chắc, tư duy chiến lược và kỷ luật sẽ mang lại thành công bền vững.', rev: 'Quá cứng nhắc, kiểm soát hoặc thiếu kế hoạch rõ ràng.', love: 'Mối quan hệ nghiêm túc, đáng tin cậy; cần thêm sự mềm mỏng lắng nghe.', career: 'Cơ hội thăng tiến, khẳng định vị thế lãnh đạo và xây nền tài chính vững.' },
  { id: 5, numeral: 'V', en: 'The Hierophant', vi: 'Giáo Hoàng', element: 'Đất 🌿', astro: 'Kim Ngưu', yesNo: 'maybe', kw: 'Truyền thống, cố vấn, học hỏi, cam kết', up: 'Lời khuyên từ người đi trước, chuẩn mực đúng đắn và sự cam kết lâu dài sẽ dẫn lối bạn.', rev: 'Muốn phá vỡ khuôn mẫu cũ, đi theo con đường riêng độc đáo hơn.', love: 'Hướng tới sự gắn bó chính thức, đồng điệu về giá trị sống.', career: 'Học hỏi từ mentor, chứng chỉ chuyên môn hoặc làm việc trong tổ chức uy tín.' },
  { id: 6, numeral: 'VI', en: 'The Lovers', vi: 'Đôi Tình Nhân', element: 'Khí 🌬️', astro: 'Song Tử', yesNo: 'yes', kw: 'Tình yêu, lựa chọn, hòa hợp, đồng điệu', up: 'Sự kết nối sâu sắc từ trái tim và một quyết định quan trọng phù hợp với giá trị thật của bạn.', rev: 'Do dự giữa hai ngả rẽ, lệch nhịp trong giao tiếp hoặc chưa thật lòng với bản thân.', love: 'Tình yêu nồng nàn, thấu hiểu — dấu hiệu tuyệt đẹp của duyên phận.', career: 'Hợp tác ăn ý hoặc cần chọn con đường đúng đam mê thay vì áp lực.' },
  { id: 7, numeral: 'VII', en: 'The Chariot', vi: 'Cỗ Xe Chiến Thắng', element: 'Nước 💧', astro: 'Cự Giải', yesNo: 'yes', kw: 'Quyết tâm, bứt tốc, chiến thắng, kiểm soát', up: 'Tiến lên mạnh mẽ! Ý chí kiên định giúp bạn vượt mọi chướng ngại và chạm đích sớm.', rev: 'Mất phương hướng tạm thời, nóng vội hoặc để cảm xúc chi phối tay lái.', love: 'Cần chủ động dẫn dắt mối quan hệ và cùng nhau vượt qua thử thách.', career: 'Thắng lớn trong dự án cạnh tranh, đi công tác hoặc bước nhảy vọt sự nghiệp.' },
  { id: 8, numeral: 'VIII', en: 'Strength', vi: 'Sức Mạnh', element: 'Lửa 🔥', astro: 'Sư Tử', yesNo: 'yes', kw: 'Bản lĩnh, dịu dàng, kiên trì, tự tin', up: 'Sức mạnh đích thực đến từ sự bình tĩnh, lòng trắc ẩn và khả năng làm chủ cảm xúc.', rev: 'Tự ti, kiệt sức tinh thần hoặc dễ nổi nóng trước áp lực.', love: 'Sự bao dung và chân thành giúp mối quan hệ ngày càng bền chặt.', career: 'Kiên nhẫn xử lý vấn đề khó sẽ khiến đồng nghiệp và cấp trên nể phục.' },
  { id: 9, numeral: 'IX', en: 'The Hermit', vi: 'Ẩn Sĩ', element: 'Đất 🌿', astro: 'Xử Nữ', yesNo: 'maybe', kw: 'Chiêm nghiệm, soi sáng, độc lập, trí tuệ', up: 'Hãy dành thời gian yên tĩnh để nhìn lại mình. Sự trưởng thành đến từ tĩnh lặng nội tâm.', rev: 'Tự cô lập quá mức, né tránh giao tiếp hoặc phớt lờ lời khuyên tốt.', love: 'Cần không gian riêng để hiểu rõ bản thân thực sự mong muốn điều gì.', career: 'Tập trung nghiên cứu chuyên sâu, làm việc độc lập mang lại kết quả xuất sắc.' },
  { id: 10, numeral: 'X', en: 'Wheel of Fortune', vi: 'Bánh Xe Vận Mệnh', element: 'Lửa 🔥', astro: 'Sao Mộc', yesNo: 'yes', kw: 'Bước ngoặt, may mắn, chu kỳ, định mệnh', up: 'Vận may đang xoay chuyển theo hướng tích cực! Một cơ hội bất ngờ sắp gõ cửa.', rev: 'Trì hoãn ngắn hạn hoặc kháng cự trước sự thay đổi tất yếu.', love: 'Gặp gỡ định mệnh hoặc bước chuyển mới mẻ trong chuyện tình cảm.', career: 'Cơ hội bất ngờ, thăng tiến hoặc bước ngoặt tài chính thuận lợi.' },
  { id: 11, numeral: 'XI', en: 'Justice', vi: 'Công Lý', element: 'Khí 🌬️', astro: 'Thiên Bình', yesNo: 'maybe', kw: 'Công bằng, sự thật, nhân quả, minh bạch', up: 'Mọi nỗ lực chân chính sẽ được đền đáp xứng đáng. Hãy đưa ra quyết định khách quan và công tâm.', rev: 'Thiếu công bằng, né tránh trách nhiệm hoặc nhìn nhận chưa đủ hai chiều.', love: 'Cần sự minh bạch, tôn trọng và cho đi — nhận lại cân bằng.', career: 'Hợp đồng, giấy tờ, kiểm tra hoặc đánh giá sẽ có kết quả rõ ràng, xứng đáng.' },
  { id: 12, numeral: 'XII', en: 'The Hanged Man', vi: 'Người Treo Ngược', element: 'Nước 💧', astro: 'Sao Hải Vương', yesNo: 'maybe', kw: 'Góc nhìn mới, tạm dừng, buông bỏ, kiên nhẫn', up: 'Tạm chậm lại để đổi góc nhìn. Điều tưởng chừng bế tắc sẽ mở ra lời giải bất ngờ khi bạn nhìn khác đi.', rev: 'Trì trệ kéo dài, cố chấp giữ điều không còn phù hợp.', love: 'Đừng ép buộc tiến độ; hãy lắng nghe và thấu hiểu từ vị trí của đối phương.', career: 'Tạm lùi một bước để tái cơ cấu kế hoạch — chậm mà chắc.' },
  { id: 13, numeral: 'XIII', en: 'Death', vi: 'Tử Thần (Tái Sinh)', element: 'Nước 💧', astro: 'Bọ Cạp', yesNo: 'no', kw: 'Khép lại, chuyển hoá, tái sinh, khởi sắc', up: 'Một chương cũ khép lại để nhường chỗ cho khởi đầu rực rỡ hơn. Đừng sợ sự thay đổi!', rev: 'Bám víu quá khứ, sợ buông bỏ những thói quen đã hết giá trị.', love: 'Chuyển hoá sâu sắc: buông bỏ tổn thương cũ hoặc nâng tầm mối quan hệ.', career: 'Kết thúc công việc/dự án cũ để bước sang giai đoạn hoàn toàn mới.' },
  { id: 14, numeral: 'XIV', en: 'Temperance', vi: 'Chừng Mực', element: 'Lửa 🔥', astro: 'Nhân Mã', yesNo: 'yes', kw: 'Cân bằng, chữa lành, kiên nhẫn, hài hoà', up: 'Sự hài hoà và bình an đang lan toả. Kết hợp khéo léo các nguồn lực sẽ tạo nên kỳ tích.', rev: 'Mất cân bằng công việc — cuộc sống, thiếu kiên nhẫn hoặc cực đoan.', love: 'Mối quan hệ êm dịu, chữa lành, đồng điệu về tâm hồn.', career: 'Làm việc nhóm ăn ý, tiến độ ổn định và tài chính giữ mức an toàn.' },
  { id: 15, numeral: 'XV', en: 'The Devil', vi: 'Ác Quỷ', element: 'Đất 🌿', astro: 'Ma Kết', yesNo: 'no', kw: 'Cám dỗ, ràng buộc, đam mê, tỉnh thức', up: 'Cẩn thận với thói quen xấu, sự phụ thuộc cảm xúc hoặc cám dỗ vật chất. Bạn hoàn toàn có quyền tự tháo xiềng.', rev: 'Giải thoát khỏi ràng buộc độc hại, lấy lại quyền làm chủ cuộc sống!', love: 'Đam mê mãnh liệt nhưng tránh kiểm soát, ghen tuông quá mức.', career: 'Kiểm tra kỹ điều khoản tài chính; tránh làm việc quá sức vì áp lực.' },
  { id: 16, numeral: 'XVI', en: 'The Tower', vi: 'Tòa Tháp', element: 'Lửa 🔥', astro: 'Sao Hỏa', yesNo: 'no', kw: 'Đột biến, thức tỉnh, phá vỡ ảo tưởng, sự thật', up: 'Một thay đổi đột ngột phá vỡ nền móng yếu kém để bạn xây dựng lại thứ thật sự vững chắc hơn.', rev: 'Tránh né sự thật hoặc giảm nhẹ cú sốc nhờ đã chuẩn bị tâm lý từ trước.', love: 'Cuộc trò chuyện thẳng thắn giúp tháo gỡ hiểu lầm lâu ngày.', career: 'Biến động bất ngờ nhưng lại là cú hích buộc bạn bứt phá lên tầm cao mới.' },
  { id: 17, numeral: 'XVII', en: 'The Star', vi: 'Ngôi Sao', element: 'Khí 🌬️', astro: 'Bảo Bình', yesNo: 'yes', kw: 'Hy vọng, cảm hứng, chữa lành, niềm tin', up: 'Ánh sáng hy vọng toả rạng sau cơn mưa! Vũ trụ đang nâng đỡ ước mơ của bạn.', rev: 'Tạm mất niềm tin vào bản thân — hãy nghỉ ngơi để nạp lại nguồn sáng nội tại.', love: 'Tình cảm trong sáng, chân thành và đầy triển vọng tươi đẹp.', career: 'Cảm hứng dồi dào, ước mơ sự nghiệp đang dần thành hình rõ nét.' },
  { id: 18, numeral: 'XVIII', en: 'The Moon', vi: 'Mặt Trăng', element: 'Nước 💧', astro: 'Song Ngư', yesNo: 'no', kw: 'Mơ hồ, tiềm thức, giấc mơ, thử thách trực giác', up: 'Mọi thứ chưa hoàn toàn rõ ràng dưới màn sương. Đừng tin vội tin đồn — hãy kiểm chứng kỹ.', rev: 'Sương mù tan biến, sự thật sáng tỏ và nỗi lo lắng dần qua đi.', love: 'Tránh suy diễn quá nhiều; hãy hỏi thẳng và chia sẻ nhẹ nhàng với nhau.', career: 'Đọc kỹ chi tiết trước khi ký kết; trực giác sẽ giúp bạn tránh bẫy.' },
  { id: 19, numeral: 'XIX', en: 'The Sun', vi: 'Mặt Trời', element: 'Lửa 🔥', astro: 'Mặt Trời', yesNo: 'yes', kw: 'Thành công, niềm vui, rạng rỡ, hạnh phúc', up: 'Lá bài rực rỡ nhất bộ Tarot! Niềm vui, thành tựu và năng lượng tích cực đang tràn ngập quanh bạn.', rev: 'Thành công đến chậm hơn dự kiến một chút hoặc bạn đang tự hạ thấp niềm vui của mình.', love: 'Hạnh phúc trọn vẹn, ấm áp, công khai và ngập tràn tiếng cười.', career: 'Thăng hoa rực rỡ, được ghi nhận công lao và tài chính dồi dào.' },
  { id: 20, numeral: 'XX', en: 'Judgement', vi: 'Phán Xét', element: 'Lửa 🔥', astro: 'Sao Diêm Vương', yesNo: 'yes', kw: 'Thức tỉnh, tiếng gọi, tha thứ, bước ngoặt', up: 'Thời khắc lắng nghe tiếng gọi bên trong, tha thứ cho quá khứ và bước lên phiên bản tốt hơn của chính mình.', rev: 'Tự phán xét bản thân quá khắt khe hoặc trì hoãn quyết định lớn.', love: 'Cơ hội làm mới mối quan hệ hoặc tái hợp sau khi đã trưởng thành hơn.', career: 'Bước ngoặt lớn: nhận lời mời quan trọng hoặc tìm ra sứ mệnh nghề nghiệp.' },
  { id: 21, numeral: 'XXI', en: 'The World', vi: 'Thế Giới', element: 'Đất 🌿', astro: 'Sao Thổ', yesNo: 'yes', kw: 'Hoàn thiện, viên mãn, thành tựu, chu kỳ mới', up: 'Vòng tròn hoàn mỹ! Bạn đã hoàn thành xuất sắc một chặng đường lớn và sẵn sàng chinh phục chân trời mới.', rev: 'Còn một mảnh ghép nhỏ cuối cùng cần hoàn tất trước khi ăn mừng trọn vẹn.', love: 'Cảm giác trọn vẹn, bình yên và đồng hành dài lâu cùng nhau.', career: 'Đạt mục tiêu lớn, mở rộng tầm ảnh hưởng quốc tế hoặc hoàn thành dự án để đời.' }
];

const SUITS = [
  { key: 'wands', en: 'Wands', vi: 'Gậy', element: 'Lửa 🔥', theme: 'đam mê, hành động và sáng tạo', color: '#f97316' },
  { key: 'cups', en: 'Cups', vi: 'Cốc', element: 'Nước 💧', theme: 'cảm xúc, tình yêu và trực giác', color: '#38bdf8' },
  { key: 'swords', en: 'Swords', vi: 'Kiếm', element: 'Khí 🌬️', theme: 'trí tuệ, sự thật và quyết định', color: '#94a3b8' },
  { key: 'pentacles', en: 'Pentacles', vi: 'Tiền', element: 'Đất 🌿', theme: 'tài chính, công việc và giá trị thực tế', color: '#eab308' }
];

const MINOR_RANKS = [
  { rank: 'Ace', viRank: 'Át', num: 'I', yesNo: 'yes', kw: 'Khởi nguồn tinh khiết, cơ hội mới, đột phá', up: 'Một hạt giống đầy tiềm năng vừa xuất hiện trong lĩnh vực {theme}. Hãy nắm bắt ngay!', rev: 'Cơ hội bị trì hoãn hoặc cần chuẩn bị kỹ nền tảng trước khi bắt đầu.' },
  { rank: 'Two', viRank: '2', num: 'II', yesNo: 'maybe', kw: 'Lựa chọn, cân bằng, hợp tác, hoạch định', up: 'Đứng trước hai hướng đi hoặc sự kết nối song hành trong {theme}. Lập kế hoạch sẽ giúp bạn thắng thế.', rev: 'Do dự quá lâu, mất cân bằng hoặc thiếu đồng thuận.' },
  { rank: 'Three', viRank: '3', num: 'III', yesNo: 'yes', kw: 'Mở rộng, cộng tác, kết quả bước đầu', up: 'Nỗ lực trong {theme} bắt đầu nở rộ; sự hợp tác mang lại niềm vui và tầm nhìn xa hơn.', rev: 'Cần rà soát lại phối hợp nhóm hoặc giải toả hiểu lầm nhỏ.' },
  { rank: 'Four', viRank: '4', num: 'IV', yesNo: 'yes', kw: 'Ổn định, nghỉ ngơi, củng cố nền tảng', up: 'Khoảng lặng vững chắc để tận hưởng thành quả và củng cố an toàn cho {theme}.', rev: 'Quá an toàn dẫn tới nhàm chán, hoặc cần thoát khỏi trạng thái trì trệ.' },
  { rank: 'Five', viRank: '5', num: 'V', yesNo: 'no', kw: 'Thử thách, cạnh tranh, bài học trưởng thành', up: 'Một thử thách ngắn hạn trong {theme} giúp bạn rèn bản lĩnh và nhận ra ai thật sự đồng hành.', rev: 'Căng thẳng dần lắng xuống; bạn đang học cách buông bỏ mâu thuẫn không đáng.' },
  { rank: 'Six', viRank: '6', num: 'VI', yesNo: 'yes', kw: 'Chiến thắng, sẻ chia, tiến bước, công nhận', up: 'Tin vui và sự ghi nhận đang tới trong {theme}! Bạn vượt qua giai đoạn khó một cách ngoạn mục.', rev: 'Đừng quá phụ thuộc vào lời khen từ người khác; hãy tự tin vào giá trị của mình.' },
  { rank: 'Seven', viRank: '7', num: 'VII', yesNo: 'maybe', kw: 'Kiên định, đánh giá, bảo vệ lập trường', up: 'Cần sự tỉnh táo, kiên trì và chiến lược thông minh để bảo vệ thành quả trong {theme}.', rev: 'Đừng ôm đồm quá nhiều lựa chọn cùng lúc; hãy tập trung vào điều quan trọng nhất.' },
  { rank: 'Eight', viRank: '8', num: 'VIII', yesNo: 'yes', kw: 'Tốc độ, rèn luyện, chuyển động mạnh mẽ', up: 'Tiến triển nhanh chóng và sự tập trung cao độ mang lại kết quả rõ rệt trong {theme}.', rev: 'Chậm lại một nhịp để tránh sai sót do vội vàng hoặc tự trói buộc suy nghĩ.' },
  { rank: 'Nine', viRank: '9', num: 'IX', yesNo: 'yes', kw: 'Bền bỉ, gần chạm đích, tự chủ', up: 'Bạn đã đi gần hết chặng đường trong {theme} — giữ vững niềm tin thêm chút nữa để hái quả ngọt.', rev: 'Mệt mỏi vì lo âu quá mức; hãy chia sẻ gánh nặng và nghỉ ngơi hợp lý.' },
  { rank: 'Ten', viRank: '10', num: 'X', yesNo: 'yes', kw: 'Đỉnh điểm, hoàn tất chu kỳ, thành quả trọn vẹn', up: 'Một chu kỳ trong {theme} đi tới hồi kết rõ rệt — mở ra chương mới viên mãn hoặc giải phóng gánh nặng.', rev: 'Đừng gánh vác mọi thứ một mình; học cách buông bớt để nhẹ nhàng tiến bước.' },
  { rank: 'Page', viRank: 'Tiểu Đồng', num: 'P', yesNo: 'yes', kw: 'Tin nhắn mới, tò mò, học hỏi, nhiệt huyết', up: 'Một tin tức thú vị hoặc nguồn cảm hứng mới mẻ sắp gõ cửa lĩnh vực {theme}.', rev: 'Thiếu kiên nhẫn hoặc tin tức đến chậm; cần kiểm chứng kỹ thông tin.' },
  { rank: 'Knight', viRank: 'Kỵ Sĩ', num: 'Kn', yesNo: 'yes', kw: 'Hành động, dấn thân, theo đuổi mục tiêu', up: 'Năng lượng tiến công mạnh mẽ và nhiệt huyết dẫn lối bạn trong {theme}.', rev: 'Cẩn thận sự hấp tấp hoặc đổi ý quá nhanh giữa chừng.' },
  { rank: 'Queen', viRank: 'Hoàng Hậu', num: 'Q', yesNo: 'yes', kw: 'Thấu cảm, tinh tế, làm chủ năng lượng', up: 'Sự trưởng thành, tinh tế và tự tin giúp bạn lan toả ảnh hưởng tích cực trong {theme}.', rev: 'Hãy chăm sóc cảm xúc cá nhân trước khi gồng gánh kỳ vọng của người khác.' },
  { rank: 'King', viRank: 'Quốc Vương', num: 'K', yesNo: 'yes', kw: 'Bậc thầy, bản lĩnh, tầm nhìn, quyền uy', up: 'Bạn nắm quyền làm chủ tối đa trong {theme} với tầm nhìn xa và sự điềm tĩnh đáng tin cậy.', rev: 'Tránh quá bảo thủ hoặc áp đặt; kết hợp lý trí với sự linh hoạt.' }
];

function buildFullDeck() {
  const deck = MAJOR_ARCANA.map((c) => ({
    ...c,
    arcana: 'major',
    suit: 'major',
    suitColor: '#a855f7'
  }));

  let nextId = 22;
  for (const suit of SUITS) {
    for (const r of MINOR_RANKS) {
      const en = `${r.rank} of ${suit.en}`;
      const vi = `${r.viRank} ${suit.vi}`;
      const up = r.up.replace('{theme}', suit.theme);
      const rev = r.rev.replace('{theme}', suit.theme);
      const love = suit.key === 'cups'
        ? `Tình cảm dạt dào (${r.kw.toLowerCase()}): hãy lắng nghe trái tim mình.`
        : suit.key === 'wands'
          ? `Tình cảm giàu năng lượng và chủ động — đừng ngại bày tỏ.`
          : suit.key === 'swords'
            ? `Cần giao tiếp thẳng thắn, rõ ràng để tránh hiểu lầm trong tình yêu.`
            : `Tình cảm thực tế, bền vững và quan tâm qua hành động cụ thể.`;
      const career = suit.key === 'pentacles'
        ? `Điểm sáng tài chính & sự nghiệp (${r.kw.toLowerCase()}): kiên trì sẽ sinh lời.`
        : suit.key === 'wands'
          ? `Nhiệt huyết và sáng tạo giúp dự án bứt phá nhanh.`
          : suit.key === 'swords'
            ? `Tư duy sắc bén và quyết đoán là chìa khoá giải quyết công việc.`
            : `Môi trường làm việc hài hoà, theo đuổi điều bạn yêu thích sẽ hiệu quả nhất.`;

      deck.push({
        id: nextId++,
        numeral: r.num,
        en,
        vi,
        arcana: 'minor',
        suit: suit.key,
        suitVi: suit.vi,
        suitColor: suit.color,
        element: suit.element,
        astro: `Bộ ${suit.vi} (${suit.en})`,
        yesNo: r.yesNo,
        kw: r.kw,
        up,
        rev,
        love,
        career
      });
    }
  }
  return deck;
}

const TAROT_DECK = buildFullDeck();

const SPREADS = {
  one: {
    id: 'one',
    name: '🔮 Trải Bài 1 Lá (Nhanh)',
    count: 1,
    positions: ['Thông Điệp Chính']
  },
  three: {
    id: 'three',
    name: '🌙 Quá Khứ • Hiện Tại • Tương Lai (3 Lá)',
    count: 3,
    positions: ['Quá Khứ', 'Hiện Tại', 'Tương Lai']
  },
  love: {
    id: 'love',
    name: '💘 Trải Bài Tình Yêu (3 Lá)',
    count: 3,
    positions: ['Năng Lượng Của Bạn', 'Năng Lượng Đối Phương', 'Tương Lai Mối Quan Hệ']
  },
  career: {
    id: 'career',
    name: '💼 Sự Nghiệp & Tài Chính (3 Lá)',
    count: 3,
    positions: ['Hiện Trạng', 'Thử Thách Cần Vượt', 'Cơ Hội & Hướng Đi']
  },
  celtic: {
    id: 'celtic',
    name: '✨ Ngôi Sao Định Mệnh (5 Lá)',
    count: 5,
    positions: ['Hiện Tại', 'Trở Ngại / Thử Thách', 'Cội Nguồn', 'Lời Khuyên Vũ Trụ', 'Kết Quả Dự Kiến']
  }
};

function findCardById(id) {
  return TAROT_DECK.find((c) => c.id === Number(id)) || null;
}

function searchCards(query = '', limit = 25) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return TAROT_DECK.slice(0, limit);
  return TAROT_DECK
    .filter((c) => c.en.toLowerCase().includes(q) || c.vi.toLowerCase().includes(q) || String(c.id) === q || c.numeral.toLowerCase() === q)
    .slice(0, limit);
}

module.exports = {
  TAROT_DECK,
  SPREADS,
  SUITS,
  findCardById,
  searchCards
};
