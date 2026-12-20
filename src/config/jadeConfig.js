'use strict';

/**
 * Cấu hình Đổ Ngọc – Vua Đổ Thạch (GZW Jade Cutting)
 */

const COOLDOWN_MS = 10_000; // 10 giây mỗi lượt

const STONES = {
  thoso: {
    id: 'thoso',
    name: 'Đá Thô Sơ',
    emoji: '🪨',
    price: 500,
    color: 0x94a3b8,
    desc: 'Phôi đá phổ thông vùng biên ải — vốn nhẹ, dễ thử vận may.'
  },
  phithuy: {
    id: 'phithuy',
    name: 'Đá Phỉ Thúy',
    emoji: '💚',
    price: 2000,
    color: 0x10b981,
    desc: 'Phôi ngọc có vân xanh mờ — cơ hội trúng Băng Chủng & Huyết Ngọc cao.'
  },
  hoanggia: {
    id: 'hoanggia',
    name: 'Đá Hoàng Gia',
    emoji: '👑',
    price: 10000,
    color: 0xf59e0b,
    desc: 'Phôi thượng hạng từ mỏ cổ — một nhát dao có thể đổi đời với Đế Vương Lục x10!'
  }
};

const OUTCOMES = {
  phe_thach_vo: {
    id: 'phe_thach_vo',
    name: 'Phế Thạch (Vỡ Vụn)',
    emoji: '💨',
    multiplier: 0,
    color: 0x64748b,
    rare: false,
    announceAll: false,
    flavor: 'Rắc! Phôi đá rỗng ruột vỡ tan thành bụi — mất trắng lượt này!'
  },
  phe_thach_hoan: {
    id: 'phe_thach_hoan',
    name: 'Phế Thạch (Mảnh Vụn)',
    emoji: '🪨',
    multiplier: 0.1,
    color: 0x94a3b8,
    rare: false,
    announceAll: false,
    flavor: 'Bên trong chỉ là đá tạp, thu hồi được ít mảnh vụn (hoàn 10% giá mua).'
  },
  bang_chung: {
    id: 'bang_chung',
    name: 'Băng Chủng',
    emoji: '🧊',
    multiplier: 1.5,
    color: 0x38bdf8,
    rare: false,
    announceAll: false,
    flavor: 'Ánh sáng trong veo toả ra! Bạn cắt trúng **Ngọc Băng Chủng** (x1.5 giá trị)!'
  },
  huyet_ngoc: {
    id: 'huyet_ngoc',
    name: 'Huyết Ngọc',
    emoji: '🩸',
    multiplier: 3,
    color: 0xef4444,
    rare: true,
    announceAll: false,
    flavor: 'Sắc đỏ rực rỡ bùng lên giữa xưởng đá! Trúng **Huyết Ngọc** thượng phẩm (x3 giá trị)!'
  },
  de_vuong_luc: {
    id: 'de_vuong_luc',
    name: 'Đế Vương Lục',
    emoji: '👑',
    multiplier: 10,
    color: 0x22c55e,
    rare: true,
    announceAll: true,
    flavor: '⚡ **ĐẠI BẠO ĐỔ THẠCH!** Ánh lục đế vương rực sáng cả máy chủ — **Đế Vương Lục x10 giá trị!**'
  }
};

/**
 * Tỷ lệ % theo 2 chế độ cắt (tổng = 100):
 * - gentle (🔪 Rạch Nhẹ): an toàn hơn, ít vỡ trắng, dễ ra Băng Chủng, ít nổ lớn.
 * - smash  (🔨 Bổ Mạnh): rủi ro vỡ cao hơn, nhưng tăng mạnh tỷ lệ Huyết Ngọc x3 & Đế Vương Lục x10.
 */
const CUT_MODES = {
  gentle: {
    id: 'gentle',
    label: 'Rạch Nhẹ',
    emoji: '🔪',
    desc: 'An toàn hơn, tỉ lệ hoàn & Băng Chủng cao, ít nổ lớn',
    weights: [
      { id: 'phe_thach_vo', chance: 22 },
      { id: 'phe_thach_hoan', chance: 30 },
      { id: 'bang_chung', chance: 38 },
      { id: 'huyet_ngoc', chance: 8.5 },
      { id: 'de_vuong_luc', chance: 1.5 }
    ]
  },
  smash: {
    id: 'smash',
    label: 'Bổ Mạnh',
    emoji: '🔨',
    desc: 'Dễ vỡ mất trắng, nhưng tăng mạnh tỷ lệ Huyết Ngọc & Đế Vương Lục',
    weights: [
      { id: 'phe_thach_vo', chance: 48 },
      { id: 'phe_thach_hoan', chance: 16 },
      { id: 'bang_chung', chance: 17 },
      { id: 'huyet_ngoc', chance: 14 },
      { id: 'de_vuong_luc', chance: 5 }
    ]
  }
};

module.exports = {
  COOLDOWN_MS,
  STONES,
  OUTCOMES,
  CUT_MODES
};
