'use strict';

const {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle
} = require('discord.js');
const { isPrivateCommand, buildBotInviteUrl, isHomeGuild, BOT_OWNER_ID } = require('../../services/publicGuild');

const GROUP_META = {
  Minigame: { emoji: '🎮', label: 'Minigame', desc: 'Caro, Blackjack, Hangman, Memory, Câu cá, Ma Sói...' },
  'Nối Từ': { emoji: '🔗', label: 'Nối Từ', desc: 'Trò chơi Nối Từ 60.000+ từ, Blacklist, Gợi ý & BXH' },
  'Âm nhạc': { emoji: '🎵', label: 'Âm nhạc & DJ', desc: 'Phát nhạc 24/7, Queue, Filter, Autoplay & Đọc TTS' },
  'Giải trí': { emoji: '🎲', label: 'Giải trí & Roleplay', desc: '29 hành động Roleplay Anime, Tarot, 8ball, Oẳn tù tì...' },
  'Cộng đồng': { emoji: '💘', label: 'Cộng đồng & Ghép đôi', desc: 'Tinder, Confession, Love/Gia phả, Partner, Giveaway, Sinh nhật' },
  'Cộng đồng (Quản trị)': { emoji: '⚙️', label: 'Cộng đồng (Quản trị)', desc: 'Setup kênh, AI Chat, Quest Alert, Reaction Role, Rules' },
  'Khám phá & Thám hiểm': { emoji: '🗺️', label: 'Khám phá & Phiêu lưu', desc: 'Thám hiểm Cổ vật, Nông trại & Phiêu Lưu Quần Đảo RPG' },
  'THE LOST ARCANA': { emoji: '🔮', label: 'The Lost Arcana', desc: 'Sưu tầm cổ ấn, đồng điệu sức mạnh & đấu tay đôi Arcana' },
  'THE VEIL RPG': { emoji: '🌌', label: 'The Veil RPG', desc: 'Tu luyện cảnh giới, khám phá dị thường & chiến đấu phe phái' },
  'GZW Tournament': { emoji: '🏆', label: 'Giải Đấu GZW', desc: 'Đăng ký giải đấu, xem nhánh đấu, nộp kết quả & BXH' },
  'GZW CORE': { emoji: '🪙', label: 'GZW Core & Kinh tế', desc: 'Arcade Casino, Games 20+, Pet Arena, Coin, Shop, Market' },
  'GZW CORE (Quản trị)': { emoji: '👑', label: 'GZW Core (Quản trị)', desc: 'Quản lý kinh tế, Giải đấu, Audit & Trao thành tích' },
  'GZW (Quản trị)': { emoji: '🏛️', label: 'GZW (Quản trị)', desc: 'Điều hành tổng thể kinh tế, giải đấu & hệ thống lõi' },
  'GZW Owner (HQMT)': { emoji: '⚡', label: 'Đặc Quyền Chủ Sở Hữu', desc: 'Lệnh đặc quyền tối cao dành riêng cho Chủ Sở Hữu GZW' },
  Leveling: { emoji: '⭐', label: 'Leveling & Rank', desc: 'Thẻ Rank PNG, Bảng Xếp Hạng, Role thưởng & XP Booster' },
  'Tiện ích': { emoji: '🛠️', label: 'Tiện ích & Thông tin', desc: 'Tóm tắt chat, Ping, Poll, QR, Remind, Userinfo, AFK' },
  'Quản trị': { emoji: '🛡️', label: 'Quản trị & Bảo vệ', desc: 'Anti-Nuke, Guard, Welcome, Changelog, Clear tin nhắn' },
  'GZW Management': { emoji: '📋', label: 'Quản Lý Server & Ticket', desc: 'Mod/Warnings Pro, Staff/Lễ Tân/Tickets Pro, ServerStats, Emoji/Sticker, Member/Whois/Timezone' }
};

// Chọn subcommand tiêu biểu nhất làm đại diện màu xanh trên trang Tổng quan
const PRIMARY_SUB_PREFERENCE = {
  music: 'play',
  fishing: 'fish',
  werewolf: 'play',
  tinder: 'profile',
  confession: 'send',
  love: 'check',
  partner: 'apply',
  giveaway: 'start',
  birthday: 'view',
  social: 'profile',
  arcade: 'taixiu',
  games: 'connect4',
  explore: 'go',
  coin: 'work',
  pet: 'status',
  rank: 'view',
  mod: 'warn',
  staff: 'list',
  server: 'info',
  member: 'whois',
  fun: '8ball',
  avatar: 'view',
  tarot: 'daily',
  noitu: 'add',
  setup: 'ai',
  voice: 'interface'
};

function getCommandMentionMap(client, guild) {
  const map = new Map();
  const appCmds = client?.application?.commands?.cache;
  if (appCmds) {
    for (const [, cmd] of appCmds) map.set(cmd.name, cmd.id);
  }
  const guildCmds = guild?.commands?.cache;
  if (guildCmds) {
    for (const [, cmd] of guildCmds) map.set(cmd.name, cmd.id);
  }
  return map;
}

async function ensureCommandIds(client, guild) {
  const expected = client?.commands?.size || 0;
  let map = getCommandMentionMap(client, guild);
  if (map.size < expected) {
    await Promise.all([
      guild?.commands?.fetch?.().catch(() => {}),
      client?.application?.commands?.fetch?.().catch(() => {})
    ]);
    map = getCommandMentionMap(client, guild);
  }
  return map;
}

/**
 * Trích xuất toàn bộ lệnh lá (leaf commands) của một SlashCommand:
 * - Lệnh không có subcommand -> [{ path: 'caro', desc }] -> </caro:ID> (bấm được xanh)
 * - Lệnh có subcommand -> [{ path: 'music play', desc }, ...] -> </music play:ID> (bấm được xanh)
 * - Lệnh có subcommand group -> [{ path: 'games mini 2048', desc }, ...] -> </games mini 2048:ID> (bấm được xanh)
 */
function extractLeafCommands(cmd) {
  const json = typeof cmd?.data?.toJSON === 'function' ? cmd.data.toJSON() : cmd?.data;
  if (!json?.name) return [];
  const opts = Array.isArray(json.options) ? json.options : [];
  const leaves = [];

  for (const opt of opts) {
    if (opt.type === 1) {
      leaves.push({ path: `${json.name} ${opt.name}`, desc: opt.description || '' });
    } else if (opt.type === 2 && Array.isArray(opt.options)) {
      for (const sub of opt.options) {
        if (sub.type === 1) {
          leaves.push({ path: `${json.name} ${opt.name} ${sub.name}`, desc: sub.description || '' });
        }
      }
    }
  }

  if (!leaves.length) {
    leaves.push({ path: json.name, desc: json.description || '' });
  }
  return leaves;
}

function formatLeafMention(leafPath, idMap) {
  const rootName = String(leafPath || '').split(' ')[0];
  const id = idMap.get(rootName);
  return id ? `</${leafPath}:${id}>` : `\`/${leafPath}\``;
}

function getPrimaryLeafMention(cmd, idMap) {
  const leaves = extractLeafCommands(cmd);
  if (!leaves.length) return `\`/${cmd?.data?.name || 'unknown'}\``;
  const pref = PRIMARY_SUB_PREFERENCE[cmd.data.name];
  if (pref) {
    const matched = leaves.find((l) => l.path === `${cmd.data.name} ${pref}` || l.path.startsWith(`${cmd.data.name} ${pref} `));
    if (matched) return formatLeafMention(matched.path, idMap);
  }
  return formatLeafMention(leaves[0].path, idMap);
}

function groupCommands(client, { includePrivate = false } = {}) {
  const groups = new Map();
  for (const [, cmd] of client.commands) {
    if (!includePrivate && isPrivateCommand(cmd)) continue;
    const rawGroup = cmd.group || 'Tiện ích';
    if (!groups.has(rawGroup)) groups.set(rawGroup, []);
    groups.get(rawGroup).push(cmd);
  }
  for (const list of groups.values()) {
    list.sort((a, b) => a.data.name.localeCompare(b.data.name));
  }
  const order = Object.keys(GROUP_META);
  return [...groups.entries()].sort((a, b) => {
    const ia = order.indexOf(a[0]);
    const ib = order.indexOf(b[0]);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a[0].localeCompare(b[0]);
  });
}

function buildCategoryBlocks(list, idMap) {
  const blocks = [];
  for (const cmd of list) {
    const leaves = extractLeafCommands(cmd);
    if (leaves.length === 1) {
      const leaf = leaves[0];
      blocks.push(`• ${formatLeafMention(leaf.path, idMap)} — ${leaf.desc}`);
    } else if (leaves.length <= 4) {
      const lines = leaves.map((l) => `• ${formatLeafMention(l.path, idMap)} — ${l.desc}`);
      blocks.push(lines.join('\n'));
    } else {
      const mentions = leaves.map((l) => formatLeafMention(l.path, idMap));
      // Chia thành nhiều dòng nhỏ để mỗi khối luôn <= 900 ký tự, không bao giờ cắt cụt
      const header = `**▸ /${cmd.data.name}** *(${leaves.length} lệnh con — bấm trực tiếp):*`;
      let cur = header;
      for (const m of mentions) {
        const sep = cur === header ? '\n' : ' · ';
        if (cur.length + sep.length + m.length > 900) {
          blocks.push(cur);
          cur = m;
        } else {
          cur += sep + m;
        }
      }
      if (cur) blocks.push(cur);
    }
  }
  return blocks;
}

function paginateBlocks(blocks, maxCharsPerPage = 3200) {
  const pages = [];
  let curPage = [];
  let curLen = 0;

  for (const blk of blocks) {
    const addLen = blk.length + 2;
    if (curPage.length && curLen + addLen > maxCharsPerPage) {
      pages.push(curPage);
      curPage = [blk];
      curLen = blk.length;
    } else {
      curPage.push(blk);
      curLen += addLen;
    }
  }
  if (curPage.length) pages.push(curPage);
  return pages.length ? pages : [['*Không có lệnh nào trong danh mục này.*']];
}

function buildHelpComponents(client, sortedGroups, activeKey, pageInfo = null) {
  const selectOptions = [
    {
      label: '🌟 Tổng quan hệ thống',
      description: 'Xem toàn bộ danh mục & hướng dẫn nhanh',
      value: 'overview',
      default: activeKey === 'overview'
    },
    ...sortedGroups.slice(0, 24).map(([key, list]) => {
      const meta = GROUP_META[key] || { emoji: '📁', label: key, desc: 'Danh sách lệnh' };
      return {
        label: `${meta.emoji} ${meta.label} (${list.length})`.slice(0, 100),
        description: meta.desc.slice(0, 100),
        value: key,
        default: activeKey === key
      };
    })
  ];

  const selectRow = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId('help:cat')
      .setPlaceholder('📚 Chọn danh mục lệnh muốn xem...')
      .addOptions(selectOptions)
  );

  const quickRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('help:btn:overview').setLabel('Tổng quan').setEmoji('🏠').setStyle(activeKey === 'overview' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('help:btn:Minigame').setLabel('Minigame').setEmoji('🎮').setStyle(activeKey === 'Minigame' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('help:btn:Cộng đồng').setLabel('Cộng đồng').setEmoji('💘').setStyle(activeKey === 'Cộng đồng' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('help:btn:GZW CORE').setLabel('GZW Core').setEmoji('🪙').setStyle(activeKey === 'GZW CORE' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('help:btn:GZW Management').setLabel('Quản lý').setEmoji('📋').setStyle(activeKey === 'GZW Management' ? ButtonStyle.Primary : ButtonStyle.Secondary)
  );

  const rows = [selectRow, quickRow];

  if (pageInfo && pageInfo.totalPages > 1) {
    const prevPage = Math.max(0, pageInfo.page - 1);
    const nextPage = Math.min(pageInfo.totalPages - 1, pageInfo.page + 1);
    rows.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`help:page:${activeKey}:${prevPage}`)
        .setLabel('Trang trước')
        .setEmoji('◀️')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(pageInfo.page <= 0),
      new ButtonBuilder()
        .setCustomId('help:noop')
        .setLabel(`Trang ${pageInfo.page + 1} / ${pageInfo.totalPages}`)
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(true),
      new ButtonBuilder()
        .setCustomId(`help:page:${activeKey}:${nextPage}`)
        .setLabel('Trang sau')
        .setEmoji('▶️')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(pageInfo.page >= pageInfo.totalPages - 1)
    ));
  }

  rows.push(new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel('Mời GZW Bot')
      .setEmoji('➕')
      .setStyle(ButtonStyle.Link)
      .setURL(buildBotInviteUrl(client)),
    new ButtonBuilder()
      .setLabel('GZW Dashboard Web')
      .setEmoji('🌐')
      .setStyle(ButtonStyle.Link)
      .setURL('https://gzw.hqmt.io.vn/'),
    new ButtonBuilder()
      .setLabel('Support Server')
      .setEmoji('🚀')
      .setStyle(ButtonStyle.Link)
      .setURL('https://discord.gg/ZmSHyCZPYt')
  ));

  return rows;
}

function buildHelpPayload(client, guild, activeKey = 'overview', page = 0, userId = null) {
  const includePrivate = Boolean(userId === BOT_OWNER_ID || (guild && isHomeGuild(guild.id)));
  const sortedGroups = groupCommands(client, { includePrivate });
  const idMap = getCommandMentionMap(client, guild);
  const botAvatar = client.user?.displayAvatarURL?.({ size: 256 }) || undefined;
  const botName = client.user?.username || 'GZW Bot';
  const visibleCommands = [...client.commands.values()].filter((c) => includePrivate || !isPrivateCommand(c));
  const totalCount = visibleCommands.length;
  let totalLeafCount = 0;
  for (const c of visibleCommands) totalLeafCount += extractLeafCommands(c).length;

  const validGroup = sortedGroups.find(([k]) => k === activeKey);
  if (!validGroup) {
    const exTinder = formatLeafMention('tinder profile', idMap);
    const exCaro = formatLeafMention('caro', idMap);
    const exMusic = formatLeafMention('music play', idMap);

    const embed = new EmbedBuilder()
      .setColor(0xa855f7)
      .setAuthor({ name: `${botName} • Trung Tâm Hướng Dẫn Lệnh`, iconURL: botAvatar })
      .setThumbnail(botAvatar || null)
      .setTitle(`📖 Menu Lệnh Chuyên Nghiệp (${totalCount} nhóm • ${totalLeafCount} lệnh bấm trực tiếp)`)
      .setDescription([
        `💡 **100% lệnh đều màu xanh bấm trực tiếp được** (vd: ${exTinder}, ${exCaro}, ${exMusic}) — bấm vào để chạy ngay không cần gõ lại!`,
        'Chọn danh mục ở menu bên dưới để xem **toàn bộ lệnh & lệnh con màu xanh** của từng mục.'
      ].join('\n'));

    for (const [key, list] of sortedGroups) {
      const meta = GROUP_META[key] || { emoji: '📁', label: key };
      const preview = list.slice(0, 6).map((c) => getPrimaryLeafMention(c, idMap)).join(' · ');
      const extra = list.length > 6 ? ` *+${list.length - 6} mục khác*` : '';
      embed.addFields({
        name: `${meta.emoji} ${meta.label} (${list.length})`,
        value: `${preview}${extra}`.slice(0, 1024),
        inline: false
      });
    }
    embed.setFooter({ text: 'HQMT • GZW Team | Chọn danh mục bên dưới để bấm tất cả lệnh con màu xanh' });
    return { embeds: [embed], components: buildHelpComponents(client, sortedGroups, 'overview') };
  }

  const [groupKey, list] = validGroup;
  const meta = GROUP_META[groupKey] || { emoji: '📁', label: groupKey, desc: '' };
  const leafTotal = list.reduce((sum, c) => sum + extractLeafCommands(c).length, 0);
  const blocks = buildCategoryBlocks(list, idMap);
  const pages = paginateBlocks(blocks, 3200);
  const safePage = Math.max(0, Math.min(pages.length - 1, Number(page) || 0));
  const currentBlocks = pages[safePage];

  const embed = new EmbedBuilder()
    .setColor(0xec4899)
    .setAuthor({ name: `${botName} • Danh Mục Lệnh`, iconURL: botAvatar })
    .setThumbnail(botAvatar || null)
    .setTitle(`${meta.emoji} ${meta.label} (${list.length} lệnh gốc • ${leafTotal} lệnh con)`)
    .setDescription(
      meta.desc
        ? `*${meta.desc}*\n💡 **Tất cả lệnh & lệnh con màu xanh bên dưới đều bấm trực tiếp được!**`
        : '💡 **Tất cả lệnh & lệnh con màu xanh bên dưới đều bấm trực tiếp được!**'
    );

  let chunk = '';
  let part = 1;
  for (const blk of currentBlocks) {
    if (chunk.length + blk.length + 2 > 1020) {
      if (chunk) {
        embed.addFields({ name: part === 1 ? '📋 Danh sách lệnh (bấm trực tiếp)' : '📋 Danh sách lệnh (tiếp)', value: chunk, inline: false });
        part++;
      }
      chunk = blk;
    } else {
      chunk = chunk ? `${chunk}\n${blk}` : blk;
    }
  }
  if (chunk) {
    embed.addFields({ name: part === 1 ? '📋 Danh sách lệnh (bấm trực tiếp)' : '📋 Danh sách lệnh (tiếp)', value: chunk, inline: false });
  }
  embed.setFooter({
    text: `HQMT • GZW Team | Trang ${safePage + 1}/${pages.length} • Tổng hệ thống: ${totalCount} nhóm (${totalLeafCount} lệnh)`
  });

  return {
    embeds: [embed],
    components: buildHelpComponents(client, sortedGroups, groupKey, { page: safePage, totalPages: pages.length })
  };
}

module.exports = {
  group: 'Tiện ích',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('help')
    .setDescription('Mở menu danh sách lệnh chuyên nghiệp theo từng danh mục (100% lệnh màu xanh bấm ngay)')
    .addStringOption((opt) =>
      opt.setName('danh-muc')
        .setDescription('Mở nhanh một danh mục cụ thể (tuỳ chọn)')
        .addChoices(
          { name: '🌟 Tổng quan', value: 'overview' },
          { name: '🎮 Minigame', value: 'Minigame' },
          { name: '🎵 Âm nhạc & DJ', value: 'Âm nhạc' },
          { name: '🎲 Giải trí & Roleplay', value: 'Giải trí' },
          { name: '💘 Cộng đồng & Ghép đôi', value: 'Cộng đồng' },
          { name: '🗺️ Khám phá & Phiêu lưu', value: 'Khám phá & Thám hiểm' },
          { name: '🪙 GZW Core & Kinh tế', value: 'GZW CORE' },
          { name: '📋 Quản Lý Server & Ticket', value: 'GZW Management' },
          { name: '🛠️ Tiện ích', value: 'Tiện ích' },
          { name: '🛡️ Quản trị', value: 'Quản trị' }
        )
    ),
  extractLeafCommands,
  ensureCommandIds,
  buildHelpPayload,

  async execute(interaction, client) {
    await ensureCommandIds(client, interaction.guild);
    const cat = interaction.options?.getString('danh-muc') || 'overview';
    const payload = buildHelpPayload(client, interaction.guild, cat, 0, interaction.user?.id);
    return interaction.reply(payload);
  }
};
