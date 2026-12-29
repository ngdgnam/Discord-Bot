/**
 * GZW Island Adventure RPG — Hệ Thống Phiêu Lưu Quần Đảo GZW
 * Tích hợp vào /explore adventure (không tạo thêm lệnh gốc mới)
 * Copyright (c) HQMT • GZW Team
 */
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags
} = require('discord.js');
const db = require('../database/db');
const eco = require('../database/economy');
const gzw = require('../config/core');
const { gzwEmbed, GZW_COLORS } = require('./theme');

const fmt = (n) => Number(n || 0).toLocaleString('vi-VN');
const ENERGY_REGEN_MS = 10 * 60 * 1000; // +1 năng lượng mỗi 10 phút

const ISLANDS = [
  {
    idx: 0,
    emoji: '🌴',
    vi: {
      name: 'Đảo Khởi Nguyên',
      lore: 'Hòn đảo cát trắng bình yên nơi mọi Thuyền Trưởng GZW hạ thủy con tàu đầu tiên. Rừng dừa ẩn chứa nhiều rương gỗ cũ kỹ.',
      weather: '☀️ Nắng nhẹ • Gió Đông Nam êm dịu',
      boss: '🦀 Cua Đá Khổng Lồ'
    },
    en: {
      name: 'Origin Isle',
      lore: 'A peaceful white-sand island where every GZW Captain launches their first ship. Old wooden chests lie hidden in the palm groves.',
      weather: '☀️ Mild Sun • Calm Southeast Breeze',
      boss: '🦀 Giant Stone Crab'
    },
    reqLevel: 1,
    reqShip: 1,
    coinRange: [120, 260],
    xpRange: [25, 45],
    bossHp: 90,
    bossReward: 650,
    relic: '🐚 Vỏ Ốc Cổ Đại'
  },
  {
    idx: 1,
    emoji: '⚓',
    vi: {
      name: 'Vịnh Hải Tặc',
      lore: 'Cảng bỏ hoang của những băng hải tặc khét tiếng một thời. Tiếng va chạm của đồng vàng vọng ra từ hang động thủy triều.',
      weather: '⛅ Mây mù • Sóng vỗ mạnh',
      boss: '🏴‍☠️ Thuyền Phó Râu Đen'
    },
    en: {
      name: 'Corsair Bay',
      lore: 'An abandoned harbor of notorious pirate crews. The clink of gold echoes from the tidal caverns.',
      weather: '⛅ Overcast • Choppy Waves',
      boss: '🏴‍☠️ First Mate Blackbeard'
    },
    reqLevel: 2,
    reqShip: 1,
    coinRange: [200, 420],
    xpRange: [40, 70],
    bossHp: 140,
    bossReward: 1100,
    relic: '🧭 La Bàn Hải Tặc'
  },
  {
    idx: 2,
    emoji: '🌿',
    vi: {
      name: 'Đảo Rừng Sương Mù',
      lore: 'Khu rừng nguyên sinh phủ sương mù quanh năm với những ngôi đền rêu phong và cổ vật thất lạc của tộc cổ.',
      weather: '🌫️ Sương mù dày • Độ ẩm cao',
      boss: '🐍 Mãng Xà Ngọc Lục'
    },
    en: {
      name: 'Misty Jungle Isle',
      lore: 'An ancient rainforest shrouded in mist, hiding moss-covered temples and forgotten tribal relics.',
      weather: '🌫️ Dense Fog • High Humidity',
      boss: '🐍 Emerald Basilisk'
    },
    reqLevel: 4,
    reqShip: 2,
    coinRange: [320, 640],
    xpRange: [65, 110],
    bossHp: 210,
    bossReward: 1800,
    relic: '🗿 Tượng Ngọc Rừng Xanh'
  },
  {
    idx: 3,
    emoji: '🌋',
    vi: {
      name: 'Quần Đảo Dung Nham',
      lore: 'Mặt đất rực đỏ bởi nham thạch nóng chảy, nhưng sâu trong lòng núi lửa chứa đầy tinh thể hỏa ngọc quý giá.',
      weather: '🔥 Mưa tro bụi • Nóng rực',
      boss: '🐉 Hỏa Long Hộ Đảo'
    },
    en: {
      name: 'Magma Archipelago',
      lore: 'Scorched earth illuminated by molten lava, concealing rare fire-crystal veins deep within the caldera.',
      weather: '🔥 Ashfall • Blistering Heat',
      boss: '🐉 Magma Drake'
    },
    reqLevel: 6,
    reqShip: 3,
    coinRange: [500, 950],
    xpRange: [95, 160],
    bossHp: 300,
    bossReward: 2900,
    relic: '🔥 Tinh Thể Hỏa Ngọc'
  },
  {
    idx: 4,
    emoji: '❄️',
    vi: {
      name: 'Băng Đảo Bắc Cực',
      lore: 'Vùng biển đóng băng với những con tàu ma bị giam cầm hàng trăm năm dưới lớp băng trong suốt như pha lê.',
      weather: '❄️ Bão tuyết • Gió lạnh buốt',
      boss: '🐻‍❄️ Gấu Băng Cổ Thần'
    },
    en: {
      name: 'Frostbite Atoll',
      lore: 'A frozen sea trapping ghost ships for centuries beneath crystal-clear glaciers.',
      weather: '❄️ Blizzard • Freezing Gale',
      boss: '🐻‍❄️ Ancient Frost Bear'
    },
    reqLevel: 9,
    reqShip: 4,
    coinRange: [750, 1400],
    xpRange: [140, 220],
    bossHp: 420,
    bossReward: 4400,
    relic: '💎 Pha Lê Băng Vĩnh Cửu'
  },
  {
    idx: 5,
    emoji: '⚡',
    vi: {
      name: 'Đảo Sấm Sét Zeus',
      lore: 'Thánh địa của sấm chớp nơi Zeus Coin được rèn nên từ ánh sét. Chỉ những chiến thuyền kiên cố mới dám cập bến.',
      weather: '⛈️ Sấm chớp liên hồi • Bão điện từ',
      boss: '🦅 Lôi Ưng Thần Điện'
    },
    en: {
      name: 'Zeus Thunder Isle',
      lore: 'A tempestuous sanctuary where Zeus Coins are forged from lightning. Only reinforced vessels survive landfall.',
      weather: '⛈️ Relentless Thunder • Electric Storm',
      boss: '🦅 Stormfang Griffin'
    },
    reqLevel: 12,
    reqShip: 5,
    coinRange: [1100, 2100],
    xpRange: [200, 310],
    bossHp: 580,
    bossReward: 6800,
    relic: '⚡ Ấn Ký Lôi Thần'
  },
  {
    idx: 6,
    emoji: '👻',
    vi: {
      name: 'Tam Giác U Minh',
      lore: 'Vùng biển không xuất hiện trên hải đồ. Con tàu nào đi qua đều nghe thấy lời thì thầm của những kho báu bị nguyền rủa.',
      weather: '🌑 Nhật thực mờ ảo • Biển lặng kỳ dị',
      boss: '💀 Đô Đốc Tàu Ma'
    },
    en: {
      name: 'Phantom Triangle',
      lore: 'Uncharted waters where every passing ship hears whispers of cursed galleon gold.',
      weather: '🌑 Eerie Eclipse • Dead Calm',
      boss: '💀 Ghost Fleet Admiral'
    },
    reqLevel: 16,
    reqShip: 6,
    coinRange: [1600, 3000],
    xpRange: [280, 420],
    bossHp: 780,
    bossReward: 10000,
    relic: '🗝️ Chìa Khóa Hầm Ma'
  },
  {
    idx: 7,
    emoji: '🌌',
    vi: {
      name: 'Thiên Đảo Kosmos',
      lore: 'Hòn đảo nổi lơ lửng giữa tầng mây rực sáng dải ngân hà — điểm đến cuối cùng của những huyền thoại GZW.',
      weather: '✨ Cực quang vũ trụ • Gió sao',
      boss: '👑 Thần Rồng Kosmos'
    },
    en: {
      name: 'Kosmos Sky Island',
      lore: 'A floating island suspended above the clouds beneath a glowing nebula — the ultimate destination of GZW legends.',
      weather: '✨ Cosmic Aurora • Starlight Wind',
      boss: '👑 Kosmos Celestial Dragon'
    },
    reqLevel: 20,
    reqShip: 8,
    coinRange: [2500, 4800],
    xpRange: [400, 620],
    bossHp: 1100,
    bossReward: 16000,
    relic: '👑 Vương Miện Kosmos'
  }
];

function xpForNextLevel(level) {
  return Math.floor(100 * Math.pow(level, 1.35));
}

function getProfile(guildId, userId) {
  const row = db.prepare('SELECT * FROM adventure_profiles WHERE guildId = ? AND userId = ?').get(guildId, userId);
  if (!row) return null;
  // Auto-regen energy based on elapsed time
  const now = Date.now();
  if (row.energy < row.maxEnergy && row.lastEnergyAt > 0) {
    const gained = Math.floor((now - row.lastEnergyAt) / ENERGY_REGEN_MS);
    if (gained > 0) {
      const nextEnergy = Math.min(row.maxEnergy, row.energy + gained);
      const nextLast = nextEnergy >= row.maxEnergy ? now : row.lastEnergyAt + gained * ENERGY_REGEN_MS;
      db.prepare('UPDATE adventure_profiles SET energy = ?, lastEnergyAt = ?, updatedAt = ? WHERE guildId = ? AND userId = ?')
        .run(nextEnergy, nextLast, now, guildId, userId);
      row.energy = nextEnergy;
      row.lastEnergyAt = nextLast;
    }
  }
  return row;
}

function parseRelics(json) {
  try {
    const arr = JSON.parse(json || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function grantXpAndCheckLevel(profile, gainedXp) {
  let { level, xp, maxHp, hp, maxEnergy } = profile;
  xp += gainedXp;
  let leveledUp = 0;
  while (xp >= xpForNextLevel(level)) {
    xp -= xpForNextLevel(level);
    level += 1;
    leveledUp += 1;
    maxHp += 15;
    hp = maxHp;
    if (level % 3 === 0) maxEnergy = Math.min(25, maxEnergy + 1);
  }
  return { level, xp, maxHp, hp, maxEnergy, leveledUp };
}

function langText(profile, vi, en) {
  return (profile?.language || 'vi') === 'en' ? en : vi;
}

function buildContextPayload(client, guild, user, profile, statusNote = '') {
  const island = ISLANDS[profile.islandIndex] || ISLANDS[0];
  const loc = profile.language === 'en' ? island.en : island.vi;
  const relics = parseRelics(profile.relicsJson);
  const nextXp = xpForNextLevel(profile.level);
  const hpBar = `${profile.hp}/${profile.maxHp}`;
  const enBar = `${profile.energy}/${profile.maxEnergy}`;
  const isEn = profile.language === 'en';

  const embed = gzwEmbed(client, {
    color: GZW_COLORS.primary,
    section: `${guild.name} • GZW Island Adventure`,
    title: `${island.emoji} ${loc.name} — ${profile.captainName}`,
    thumbnail: user.displayAvatarURL({ size: 256 }),
    description: `${loc.lore}\n\n${statusNote ? `> ${statusNote}\n\n` : ''}**${isEn ? 'Weather' : 'Thời tiết'}:** ${loc.weather}\n**${isEn ? 'Island Boss' : 'Boss Hòn Đảo'}:** ${loc.boss} (\`${island.bossHp} HP\`)`,
    fields: [
      {
        name: isEn ? '👤 Captain Stats' : '👤 Chỉ Số Thuyền Trưởng',
        value: `🏅 Lv.**${profile.level}** (\`${profile.xp}/${nextXp} XP\`)\n❤️ HP: **${hpBar}**\n⚡ ${isEn ? 'Energy' : 'Năng lượng'}: **${enBar}**`,
        inline: true
      },
      {
        name: isEn ? '⛵ Ship & Wealth' : '⛵ Chiến Thuyền & Tài Sản',
        value: `🚢 ${isEn ? 'Ship Lv.' : 'Tàu Cấp '}**${profile.shipLevel}**\n🪙 ${isEn ? 'Island Gold' : 'Vàng Đảo'}: **${fmt(profile.gold)}**\n📦 ${isEn ? 'Treasures' : 'Kho báu'}: \`${profile.treasuresFound}\` • ☠️ Boss: \`${profile.bossesDefeated}\``,
        inline: true
      },
      {
        name: isEn ? `🏺 Relics (${relics.length}/${ISLANDS.length})` : `🏺 Cổ Vật Sưu Tầm (${relics.length}/${ISLANDS.length})`,
        value: relics.length ? relics.join(' • ') : (isEn ? '*None yet — defeat island bosses!*' : '*Chưa có — hãy đánh bại Boss hòn đảo!*'),
        inline: false
      }
    ],
    footerText: isEn
      ? 'HQMT • GZW Team | +1 Energy every 10 mins • Rewards go directly to Zeus Coin!'
      : 'HQMT • GZW Team | +1 Năng lượng mỗi 10 phút • Thưởng cộng thẳng ví Zeus Coin!'
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`gzw_adv:explore:${user.id}`)
      .setLabel(isEn ? 'Explore (-1⚡)' : 'Thám Hiểm (-1⚡)')
      .setEmoji('🧭')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(profile.energy < 1),
    new ButtonBuilder()
      .setCustomId(`gzw_adv:treasure:${user.id}`)
      .setLabel(isEn ? 'Hunt Chest (-2⚡)' : 'Săn Rương (-2⚡)')
      .setEmoji('🗺️')
      .setStyle(ButtonStyle.Success)
      .setDisabled(profile.energy < 2),
    new ButtonBuilder()
      .setCustomId(`gzw_adv:boss:${user.id}`)
      .setLabel(isEn ? 'Fight Boss (-3⚡)' : 'Đánh Boss (-3⚡)')
      .setEmoji('⚔️')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(profile.energy < 3 || profile.hp < 25),
    new ButtonBuilder()
      .setCustomId(`gzw_adv:rest:${user.id}`)
      .setLabel(isEn ? 'Rest & Heal' : 'Nghỉ Ngơi Hồi HP')
      .setEmoji('🏕️')
      .setStyle(ButtonStyle.Secondary)
  );

  return { embeds: [embed], components: [row] };
}

async function handleAdventureSubcommand(interaction, client) {
  const sub = interaction.options.getSubcommand();
  const guildId = interaction.guildId;
  const userId = interaction.user.id;
  const now = Date.now();

  // ==================== CREATE ====================
  if (sub === 'create') {
    const existing = getProfile(guildId, userId);
    if (existing) {
      return interaction.reply({
        content: `🌴 Bạn đã có hồ sơ Phiêu Lưu **${existing.captainName}** (Lv.${existing.level}) rồi! Dùng \`/explore adventure context\` để tiếp tục hành trình.`,
        flags: MessageFlags.Ephemeral
      });
    }
    const captainName = (interaction.options.getString('ten-thuyen-truong') || interaction.user.username).trim().slice(0, 32);
    const lang = interaction.options.getString('ngon-ngu') || 'vi';
    db.prepare(`
      INSERT INTO adventure_profiles (guildId, userId, captainName, islandIndex, maxIslandIndex, shipLevel, level, xp, hp, maxHp, energy, maxEnergy, lastEnergyAt, gold, language, createdAt, updatedAt)
      VALUES (?, ?, ?, 0, 0, 1, 1, 0, 100, 100, 10, 10, ?, 300, ?, ?, ?)
    `).run(guildId, userId, captainName, now, lang, now, now);

    const profile = getProfile(guildId, userId);
    const payload = buildContextPayload(
      client,
      interaction.guild,
      interaction.user,
      profile,
      lang === 'en'
        ? '🎉 Welcome aboard! Your GZW Island Adventure has officially begun with 300 starter Gold!'
        : '🎉 Chào mừng lên tàu! Hành trình Phiêu Lưu Đảo GZW chính thức khởi hành với 300 Vàng khởi nghiệp!'
    );
    await interaction.reply(payload);
    const msg = await interaction.fetchReply();
    attachContextCollector(msg, interaction, client);
    return;
  }

  // ==================== GUIDE ====================
  if (sub === 'guide') {
    const profile = getProfile(guildId, userId);
    const isEn = profile?.language === 'en';
    return interaction.reply({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.primary,
        section: 'GZW Island Adventure • Sổ Tay Thuyền Trưởng',
        title: isEn ? '📖 GZW Island Adventure Guide' : '📖 Hướng Dẫn Phiêu Lưu Quần Đảo GZW',
        description: isEn
          ? 'Sail across **8 mysterious GZW islands**, hunt hidden treasures, defeat Island Bosses, collect ancient relics, and earn **Zeus Coin**!'
          : 'Giong buồm chinh phục **8 hòn đảo bí ẩn của vũ trụ GZW**, săn rương kho báu, hạ gục Boss Hòn Đảo, sưu tầm cổ vật và nhận **Zeus Coin** trực tiếp vào ví!',
        fields: [
          {
            name: isEn ? '🚀 Getting Started' : '🚀 Bắt Đầu Hành Trình',
            value: isEn
              ? '1. `/explore adventure create` — Create your Captain profile.\n2. `/explore adventure context` — View your current island & play directly via buttons!\n3. `/explore adventure upgrade` — Upgrade your ship to unlock higher islands.'
              : '1. `/explore adventure create` — Tạo hồ sơ Thuyền Trưởng.\n2. `/explore adventure context` — Mở giao diện hòn đảo & bấm nút chơi trực tiếp!\n3. `/explore adventure upgrade` — Nâng cấp Chiến Thuyền để mở khóa đảo mới.',
            inline: false
          },
          {
            name: isEn ? '⚔️ Actions & Energy' : '⚔️ Hành Động & Năng Lượng',
            value: isEn
              ? '• **🧭 Explore (-1⚡):** Safe expedition for Gold, Zeus Coin & XP.\n• **🗺️ Hunt Chest (-2⚡):** Higher treasure chance & bonus rewards.\n• **⚔️ Fight Boss (-3⚡):** Defeat the Island Boss to earn massive Zeus Coin & unlock the island Relic!\n• **🏕️ Rest:** Restore HP for free.'
              : '• **🧭 Thám Hiểm (-1⚡):** Khám phá an toàn nhận Vàng, Zeus Coin & XP.\n• **🗺️ Săn Rương (-2⚡):** Tỷ lệ tìm thấy kho báu lớn & thưởng nhân đôi.\n• **⚔️ Đánh Boss (-3⚡):** Hạ Boss đảo để nhận thưởng Zeus Coin khủng & Cổ Vật!\n• **🏕️ Nghỉ Ngơi:** Hồi phục HP miễn phí.',
            inline: false
          },
          {
            name: isEn ? '🏝️ 8 Islands Progression' : '🏝️ Lộ Trình 8 Quần Đảo',
            value: ISLANDS.map((isl) => `${isl.emoji} **${isEn ? isl.en.name : isl.vi.name}** — Lv.${isl.reqLevel} · Tàu Lv.${isl.reqShip}`).join('\n'),
            inline: false
          }
        ]
      })]
    });
  }

  // ==================== RULES ====================
  if (sub === 'rules') {
    const profile = getProfile(guildId, userId);
    const isEn = profile?.language === 'en';
    return interaction.reply({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.gold,
        section: 'GZW Island Adventure • Luật Chơi',
        title: isEn ? '📜 Adventure Mode Rules' : '📜 Luật Chơi Chế Độ Phiêu Lưu Đảo',
        description: isEn
          ? [
              '1. **Fair Play:** Each player owns 1 Captain profile per server.',
              '2. **Energy System:** Energy regenerates automatically at **+1⚡ every 10 minutes**.',
              '3. **Boss Defeat:** Losing to a Boss drops your HP to 15 and costs energy — heal via **🏕️ Rest** before retrying.',
              '4. **Shared Economy:** All Zeus Coin rewards go straight to your server GZW Wallet.',
              '5. **Profile Reset:** Deleting your profile via `/explore adventure delete` permanently erases island progress (keeps your Zeus Coin).'
            ].join('\n')
          : [
              '1. **Công bằng:** Mỗi thành viên sở hữu 1 hồ sơ Thuyền Trưởng trên mỗi server.',
              '2. **Năng lượng:** Tự động hồi **+1⚡ mỗi 10 phút** (tối đa tăng theo cấp độ).',
              '3. **Đánh Boss:** Nếu thua Boss, HP tụt còn 15 — hãy bấm **🏕️ Nghỉ Ngơi** để hồi máu trước khi tái đấu.',
              '4. **Ví Zeus Coin chung:** Mọi phần thưởng Zeus Coin được cộng thẳng vào ví kinh tế GZW.',
              '5. **Xóa hồ sơ:** Dùng `/explore adventure delete` sẽ xóa vĩnh viễn tiến độ đảo (không ảnh hưởng số dư Zeus Coin).'
            ].join('\n')
      })]
    });
  }

  // ==================== TOP ====================
  if (sub === 'top') {
    const rows = db.prepare(`
      SELECT userId, captainName, level, xp, islandIndex, shipLevel, bossesDefeated
      FROM adventure_profiles
      WHERE guildId = ?
      ORDER BY level DESC, bossesDefeated DESC, xp DESC
      LIMIT 10
    `).all(guildId);
    const medals = ['🥇', '🥈', '🥉'];
    return interaction.reply({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.gold,
        section: `${interaction.guild.name} • GZW Island Adventure`,
        title: '🏆 Bảng Xếp Hạng Thuyền Trưởng Phiêu Lưu Đảo',
        description: rows.length
          ? rows.map((r, i) => {
              const isl = ISLANDS[r.islandIndex] || ISLANDS[0];
              return `${medals[i] || `**#${i + 1}**`} <@${r.userId}> (**${r.captainName}**) — Lv.**${r.level}** · ${isl.emoji} ${isl.vi.name} · 🚢 Tàu Lv.${r.shipLevel} · ☠️ \`${r.bossesDefeated}\` Boss`;
            }).join('\n')
          : '*Chưa có Thuyền Trưởng nào ra khơi! Dùng `/explore adventure create` để mở màn.*'
      })],
      allowedMentions: { parse: [] }
    });
  }

  // Commands below require an existing profile
  const profile = getProfile(guildId, userId);
  if (!profile) {
    return interaction.reply({
      content: '🌴 Bạn chưa có hồ sơ Phiêu Lưu Đảo! Hãy tạo ngay bằng lệnh `/explore adventure create`.',
      flags: MessageFlags.Ephemeral
    });
  }

  // ==================== CONTEXT ====================
  if (sub === 'context') {
    const payload = buildContextPayload(client, interaction.guild, interaction.user, profile);
    await interaction.reply(payload);
    const msg = await interaction.fetchReply();
    attachContextCollector(msg, interaction, client);
    return;
  }

  // ==================== SAIL ====================
  if (sub === 'sail') {
    const targetIdx = interaction.options.getInteger('dao', true);
    const target = ISLANDS[targetIdx];
    if (!target) {
      return interaction.reply({ content: '❌ Hòn đảo không hợp lệ!', flags: MessageFlags.Ephemeral });
    }
    if (profile.level < target.reqLevel || profile.shipLevel < target.reqShip) {
      return interaction.reply({
        content: langText(
          profile,
          `🔒 Chưa đủ điều kiện cập bến **${target.emoji} ${target.vi.name}**! Cần **Lv.${target.reqLevel}** & **Tàu Lv.${target.reqShip}** (hiện tại: Lv.${profile.level} · Tàu Lv.${profile.shipLevel}).`,
          `🔒 Cannot sail to **${target.emoji} ${target.en.name}** yet! Requires **Lv.${target.reqLevel}** & **Ship Lv.${target.reqShip}**.`
        ),
        flags: MessageFlags.Ephemeral
      });
    }
    const maxIsland = Math.max(profile.maxIslandIndex, targetIdx);
    db.prepare('UPDATE adventure_profiles SET islandIndex = ?, maxIslandIndex = ?, updatedAt = ? WHERE guildId = ? AND userId = ?')
      .run(targetIdx, maxIsland, now, guildId, userId);
    const updated = getProfile(guildId, userId);
    const payload = buildContextPayload(
      client,
      interaction.guild,
      interaction.user,
      updated,
      langText(
        updated,
        `⛵ Chiến thuyền đã cập bến **${target.emoji} ${target.vi.name}** thành công!`,
        `⛵ Your ship has docked at **${target.emoji} ${target.en.name}**!`
      )
    );
    await interaction.reply(payload);
    const msg = await interaction.fetchReply();
    attachContextCollector(msg, interaction, client);
    return;
  }

  // ==================== UPGRADE ====================
  if (sub === 'upgrade') {
    const costGold = profile.shipLevel * 450;
    if (profile.gold < costGold) {
      return interaction.reply({
        content: langText(
          profile,
          `🪙 Cần **${fmt(costGold)} Vàng Đảo** để nâng cấp Chiến Thuyền lên **Lv.${profile.shipLevel + 1}** (bạn đang có **${fmt(profile.gold)} Vàng**). Hãy đi thám hiểm hoặc đánh Boss để kiếm thêm Vàng!`,
          `🪙 You need **${fmt(costGold)} Island Gold** to upgrade your Ship to **Lv.${profile.shipLevel + 1}** (current: **${fmt(profile.gold)} Gold**).`
        ),
        flags: MessageFlags.Ephemeral
      });
    }
    const newShip = profile.shipLevel + 1;
    const newMaxHp = profile.maxHp + 20;
    const newMaxEnergy = Math.min(25, profile.maxEnergy + 1);
    db.prepare(`
      UPDATE adventure_profiles
      SET gold = gold - ?, shipLevel = ?, maxHp = ?, hp = ?, maxEnergy = ?, energy = ?, updatedAt = ?
      WHERE guildId = ? AND userId = ?
    `).run(costGold, newShip, newMaxHp, newMaxHp, newMaxEnergy, newMaxEnergy, now, guildId, userId);

    return interaction.reply({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.success,
        section: 'GZW Island Adventure • Xưởng Đóng Tàu',
        title: `⛵ Nâng Cấp Chiến Thuyền Thành Công — Lv.${newShip}!`,
        description: `Bạn đã chi **${fmt(costGold)} Vàng Đảo** để gia cố chiến thuyền:\n• 🚢 Cấp tàu: **Lv.${profile.shipLevel} → Lv.${newShip}**\n• ❤️ HP tối đa: **${profile.maxHp} → ${newMaxHp}** (đã hồi đầy)\n• ⚡ Năng lượng tối đa: **${profile.maxEnergy} → ${newMaxEnergy}** (đã hồi đầy)`
      })]
    });
  }

  // ==================== LANGUAGE ====================
  if (sub === 'language') {
    const lang = interaction.options.getString('ngon-ngu', true);
    db.prepare('UPDATE adventure_profiles SET language = ?, updatedAt = ? WHERE guildId = ? AND userId = ?')
      .run(lang, now, guildId, userId);
    return interaction.reply({
      content: lang === 'en'
        ? '🌐 Adventure language switched to **English**!'
        : '🌐 Đã chuyển ngôn ngữ Phiêu Lưu Đảo sang **Tiếng Việt**!',
      flags: MessageFlags.Ephemeral
    });
  }

  // ==================== NOTIFICATIONS ====================
  if (sub === 'notifications') {
    const dmOpt = interaction.options.getBoolean('dm-nang-luong');
    const eventOpt = interaction.options.getBoolean('su-kien-dao');
    const nextDm = dmOpt !== null ? (dmOpt ? 1 : 0) : profile.notifyDm;
    const nextEv = eventOpt !== null ? (eventOpt ? 1 : 0) : profile.notifyEvents;
    db.prepare('UPDATE adventure_profiles SET notifyDm = ?, notifyEvents = ?, updatedAt = ? WHERE guildId = ? AND userId = ?')
      .run(nextDm, nextEv, now, guildId, userId);

    return interaction.reply({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.primary,
        section: 'GZW Island Adventure • Thông Báo',
        title: '🔔 Cài Đặt Thông Báo Phiêu Lưu',
        fields: [
          { name: '📩 DM khi hồi đầy năng lượng', value: nextDm ? '🟢 Đang BẬT' : '🔴 Đang TẮT', inline: true },
          { name: '🌊 Sự kiện bất ngờ trên đảo', value: nextEv ? '🟢 Đang BẬT' : '🔴 Đang TẮT', inline: true }
        ]
      })],
      flags: MessageFlags.Ephemeral
    });
  }

  // ==================== REMINDERS ====================
  if (sub === 'reminders') {
    const enabled = interaction.options.getBoolean('bat');
    const mins = interaction.options.getInteger('so-phut');
    const nextEn = enabled !== null ? (enabled ? 1 : 0) : profile.reminderEnabled;
    const nextMins = mins !== null ? Math.max(15, Math.min(720, mins)) : profile.reminderMinutes;
    db.prepare('UPDATE adventure_profiles SET reminderEnabled = ?, reminderMinutes = ?, updatedAt = ? WHERE guildId = ? AND userId = ?')
      .run(nextEn, nextMins, now, guildId, userId);

    return interaction.reply({
      embeds: [gzwEmbed(client, {
        color: nextEn ? GZW_COLORS.success : GZW_COLORS.warning,
        section: 'GZW Island Adventure • Lịch Nhắc Nhở',
        title: '⏰ Quản Lý Nhắc Nhở Phiêu Lưu',
        description: nextEn
          ? `🟢 Đã **BẬT** nhắc nhở thám hiểm định kỳ mỗi **${nextMins} phút**.\nMỗi khi bạn hoàn thành chuyến đi, bot sẽ nhắc bạn quay lại săn kho báu!`
          : '🔴 Nhắc nhở Phiêu Lưu hiện đang **TẮT**. Bật lại bằng `bat: True`.'
      })],
      flags: MessageFlags.Ephemeral
    });
  }

  // ==================== DELETE ====================
  if (sub === 'delete') {
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`gzw_adv_del:confirm:${userId}`).setLabel('Xác nhận xóa vĩnh viễn').setEmoji('🗑️').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId(`gzw_adv_del:cancel:${userId}`).setLabel('Hủy bỏ').setStyle(ButtonStyle.Secondary)
    );
    await interaction.reply({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.danger,
        section: 'GZW Island Adventure • Cảnh Báo',
        title: '🗑️ Xóa Hồ Sơ Phiêu Lưu Đảo?',
        description: `Bạn có chắc muốn xóa hồ sơ **${profile.captainName}** (Lv.${profile.level} · Tàu Lv.${profile.shipLevel})?\n⚠️ Tiến độ đảo, Vàng Đảo và Cổ Vật sẽ bị xóa vĩnh viễn (Zeus Coin trong ví chung vẫn được giữ nguyên).`
      })],
      components: [row],
      flags: MessageFlags.Ephemeral
    });
    const msg = await interaction.fetchReply();
    const col = msg.createMessageComponentCollector({ time: 30_000 });
    col.on('collect', async (btn) => {
      if (btn.user.id !== userId) return btn.reply({ content: '❌ Không phải lệnh của bạn!', flags: MessageFlags.Ephemeral });
      col.stop();
      if (btn.customId.startsWith('gzw_adv_del:confirm:')) {
        db.prepare('DELETE FROM adventure_profiles WHERE guildId = ? AND userId = ?').run(guildId, userId);
        return btn.update({
          embeds: [gzwEmbed(client, {
            color: GZW_COLORS.warning,
            section: 'GZW Island Adventure',
            title: '✅ Đã xóa hồ sơ Phiêu Lưu Đảo',
            description: 'Bạn có thể bắt đầu hành trình mới bất cứ lúc nào bằng `/explore adventure create`.'
          })],
          components: []
        });
      }
      return btn.update({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.success,
          section: 'GZW Island Adventure',
          title: '🛡️ Đã hủy thao tác xóa',
          description: 'Hồ sơ Thuyền Trưởng của bạn vẫn an toàn!'
        })],
        components: []
      });
    });
    return;
  }
}

function attachContextCollector(msg, interaction, client) {
  const guildId = interaction.guildId;
  const userId = interaction.user.id;
  const col = msg.createMessageComponentCollector({ time: 180_000 });

  col.on('collect', async (btn) => {
    if (btn.user.id !== userId) {
      return btn.reply({ content: '❌ Chỉ chủ hành trình mới được bấm các nút này!', flags: MessageFlags.Ephemeral });
    }
    const action = btn.customId.split(':')[1];
    const profile = getProfile(guildId, userId);
    if (!profile) {
      col.stop();
      return btn.update({ content: '❌ Hồ sơ không còn tồn tại.', embeds: [], components: [] });
    }
    const island = ISLANDS[profile.islandIndex] || ISLANDS[0];
    const isEn = profile.language === 'en';
    const now = Date.now();
    let note = '';

    if (action === 'rest') {
      db.prepare('UPDATE adventure_profiles SET hp = maxHp, updatedAt = ? WHERE guildId = ? AND userId = ?')
        .run(now, guildId, userId);
      note = isEn
        ? `🏕️ You rested by the campfire and restored **HP to ${profile.maxHp}/${profile.maxHp}**!`
        : `🏕️ Bạn đã nghỉ ngơi bên lửa trại và hồi phục đầy **${profile.maxHp}/${profile.maxHp} HP**!`;
    } else if (action === 'explore') {
      if (profile.energy < 1) {
        return btn.reply({ content: '⚡ Hết năng lượng! Chờ 10 phút để hồi +1⚡.', flags: MessageFlags.Ephemeral });
      }
      const [minC, maxC] = island.coinRange;
      const [minX, maxX] = island.xpRange;
      const coinGain = Math.floor(minC + Math.random() * (maxC - minC + 1));
      const goldGain = Math.floor(coinGain * 0.6);
      const xpGain = Math.floor(minX + Math.random() * (maxX - minX + 1));
      const dmg = Math.floor(5 + Math.random() * 12);
      const nextHp = Math.max(10, profile.hp - dmg);
      const lvl = grantXpAndCheckLevel({ ...profile, hp: nextHp }, xpGain);

      db.prepare(`
        UPDATE adventure_profiles
        SET energy = energy - 1, lastEnergyAt = CASE WHEN energy = maxEnergy THEN ? ELSE lastEnergyAt END,
            gold = gold + ?, level = ?, xp = ?, hp = ?, maxHp = ?, maxEnergy = ?, updatedAt = ?
        WHERE guildId = ? AND userId = ?
      `).run(now, goldGain, lvl.level, lvl.xp, lvl.hp, lvl.maxHp, lvl.maxEnergy, now, guildId, userId);

      eco.addCoins(guildId, userId, coinGain, 'adventure_explore', `Thám hiểm ${island.vi.name}`);
      note = isEn
        ? `🧭 Explored **${island.en.name}**! Found **+${fmt(coinGain)} ${gzw.currency.emoji}**, **+${fmt(goldGain)} Gold**, **+${xpGain} XP** (-${dmg} HP)${lvl.leveledUp ? ` 🎉 **LEVEL UP → Lv.${lvl.level}!**` : ''}`
        : `🧭 Thám hiểm **${island.vi.name}** thành công! Nhận **+${fmt(coinGain)} ${gzw.currency.emoji}**, **+${fmt(goldGain)} Vàng**, **+${xpGain} XP** (-${dmg} HP)${lvl.leveledUp ? ` 🎉 **LÊN CẤP → Lv.${lvl.level}!**` : ''}`;
    } else if (action === 'treasure') {
      if (profile.energy < 2) {
        return btn.reply({ content: '⚡ Cần ít nhất 2⚡ để săn rương kho báu!', flags: MessageFlags.Ephemeral });
      }
      const lucky = Math.random() < 0.72;
      const [minC, maxC] = island.coinRange;
      const mult = lucky ? (1.8 + Math.random() * 1.1) : 0.6;
      const coinGain = Math.floor((minC + Math.random() * (maxC - minC)) * mult);
      const goldGain = Math.floor(coinGain * 0.8);
      const xpGain = Math.floor(island.xpRange[1] * (lucky ? 1.35 : 0.7));
      const lvl = grantXpAndCheckLevel(profile, xpGain);

      db.prepare(`
        UPDATE adventure_profiles
        SET energy = energy - 2, lastEnergyAt = CASE WHEN energy = maxEnergy THEN ? ELSE lastEnergyAt END,
            gold = gold + ?, treasuresFound = treasuresFound + ?, level = ?, xp = ?, hp = ?, maxHp = ?, maxEnergy = ?, updatedAt = ?
        WHERE guildId = ? AND userId = ?
      `).run(now, goldGain, lucky ? 1 : 0, lvl.level, lvl.xp, lvl.hp, lvl.maxHp, lvl.maxEnergy, now, guildId, userId);

      eco.addCoins(guildId, userId, coinGain, 'adventure_treasure', `Săn rương tại ${island.vi.name}`);
      note = lucky
        ? (isEn
          ? `🗺️ **JACKPOT CHEST!** You unearthed a treasure chest: **+${fmt(coinGain)} ${gzw.currency.emoji}**, **+${fmt(goldGain)} Gold**, **+${xpGain} XP**!`
          : `🗺️ **TRÚNG RƯƠNG KHO BÁU!** Bạn đào được rương vàng cổ: **+${fmt(coinGain)} ${gzw.currency.emoji}**, **+${fmt(goldGain)} Vàng**, **+${xpGain} XP**!`)
        : (isEn
          ? `🗺️ The map led to an old trap! You still salvaged **+${fmt(coinGain)} ${gzw.currency.emoji}** & **+${xpGain} XP**.`
          : `🗺️ Bản đồ dẫn tới bẫy cát cổ! Bạn vẫn thu được **+${fmt(coinGain)} ${gzw.currency.emoji}** & **+${xpGain} XP**.`);
    } else if (action === 'boss') {
      if (profile.energy < 3 || profile.hp < 25) {
        return btn.reply({ content: '⚠️ Cần tối thiểu **3⚡** và **25 HP** để khiêu chiến Boss!', flags: MessageFlags.Ephemeral });
      }
      const playerPower = profile.level * 18 + profile.shipLevel * 32 + Math.floor(Math.random() * 65);
      const bossPower = Math.floor(island.bossHp * 0.55 + Math.random() * 55);
      const win = playerPower >= bossPower;

      if (win) {
        const relics = parseRelics(profile.relicsJson);
        let relicNote = '';
        if (!relics.includes(island.relic)) {
          relics.push(island.relic);
          relicNote = isEn ? `\n🏺 **NEW RELIC UNLOCKED:** ${island.relic}!` : `\n🏺 **MỞ KHÓA CỔ VẬT MỚI:** ${island.relic}!`;
        }
        const coinGain = island.bossReward;
        const goldGain = Math.floor(island.bossReward * 0.75);
        const xpGain = Math.floor(island.xpRange[1] * 2.2);
        const dmg = Math.floor(18 + Math.random() * 20);
        const nextHp = Math.max(15, profile.hp - dmg);
        const lvl = grantXpAndCheckLevel({ ...profile, hp: nextHp }, xpGain);

        db.prepare(`
          UPDATE adventure_profiles
          SET energy = energy - 3, lastEnergyAt = CASE WHEN energy = maxEnergy THEN ? ELSE lastEnergyAt END,
              gold = gold + ?, bossesDefeated = bossesDefeated + 1, relicsJson = ?,
              level = ?, xp = ?, hp = ?, maxHp = ?, maxEnergy = ?, updatedAt = ?
          WHERE guildId = ? AND userId = ?
        `).run(now, goldGain, JSON.stringify(relics), lvl.level, lvl.xp, lvl.hp, lvl.maxHp, lvl.maxEnergy, now, guildId, userId);

        eco.addCoins(guildId, userId, coinGain, 'adventure_boss', `Hạ Boss ${island.vi.boss}`);
        note = isEn
          ? `⚔️ **VICTORY!** You defeated **${island.en.boss}**! Earned **+${fmt(coinGain)} ${gzw.currency.emoji}**, **+${fmt(goldGain)} Gold**, **+${xpGain} XP**!${relicNote}`
          : `⚔️ **CHIẾN THẮNG OANH LIỆT!** Bạn đã hạ gục **${island.vi.boss}**! Nhận **+${fmt(coinGain)} ${gzw.currency.emoji}**, **+${fmt(goldGain)} Vàng**, **+${xpGain} XP**!${relicNote}`;
      } else {
        db.prepare(`
          UPDATE adventure_profiles
          SET energy = energy - 3, lastEnergyAt = CASE WHEN energy = maxEnergy THEN ? ELSE lastEnergyAt END,
              hp = 15, updatedAt = ?
          WHERE guildId = ? AND userId = ?
        `).run(now, now, guildId, userId);
        note = isEn
          ? `💥 **${island.en.boss}** overpowered your ship! HP dropped to **15** — rest & upgrade your ship before challenging again!`
          : `💥 **${island.vi.boss}** quá mạnh! HP tụt xuống **15** — hãy bấm **Nghỉ Ngơi** và dùng \`/explore adventure upgrade\` nâng cấp tàu rồi tái đấu!`;
      }
    }

    const refreshed = getProfile(guildId, userId);
    const updatedPayload = buildContextPayload(client, interaction.guild, interaction.user, refreshed, note);
    await btn.update(updatedPayload);
  });

  col.on('end', async () => {
    try {
      await msg.edit({ components: [] });
    } catch {}
  });
}

module.exports = {
  ISLANDS,
  handleAdventureSubcommand
};
