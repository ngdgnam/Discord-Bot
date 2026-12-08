const {
  SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder,
  ButtonBuilder, ButtonStyle
} = require('discord.js');

const GROUP_META = {
  Minigame: { emoji: '🎮', label: 'Minigame', desc: 'Caro, Blackjack, Hangman, Memory, Câu cá, Ma Sói...' },
  'Âm nhạc': { emoji: '🎵', label: 'Âm nhạc & DJ', desc: 'Phát nhạc YouTube, Playlist, Queue, Loop, Autoplay' },
  'Giải trí': { emoji: '🎲', label: 'Giải trí', desc: 'Truth or Dare, Kéo búa bao và các lệnh vui nhộn' },
  'Cộng đồng': { emoji: '💘', label: 'Cộng đồng & Ghép đôi', desc: 'Tinder 18+, Confession, Sinh nhật, Giveaway, Welcome' },
  'Cộng đồng (Quản trị)': { emoji: '⚙️', label: 'Cộng đồng (Quản trị)', desc: 'Setup kênh, Reaction Role, Hoá đơn Store, Duyệt gợi ý' },
  'GZW CORE': { emoji: '🪙', label: 'GZW Core & Kinh tế', desc: 'Thám hiểm, Coin, Shop, Nhiệm vụ, Thành tích, Giải đấu' },
  'GZW CORE (Quản trị)': { emoji: '👑', label: 'GZW Core (Quản trị)', desc: 'Quản lý Coin, Booster, Giải đấu, Trao thành tích' },
  'Tiện ích': { emoji: '🛠️', label: 'Tiện ích & Thông tin', desc: 'Tóm tắt chat, Ping, Uptime, Level, Bảng xếp hạng, Poll' },
  'Quản trị': { emoji: '🛡️', label: 'Quản trị & Bảo vệ', desc: 'Ban, Kick, Timeout, Cảnh cáo, Guard, Dọn tin nhắn' }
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
  const map = getCommandMentionMap(client, guild);
  if (map.size === 0 && client?.application?.commands?.fetch) {
    await client.application.commands.fetch().catch(() => {});
    for (const [k, v] of getCommandMentionMap(client, guild)) map.set(k, v);
  }
  return map;
}

function formatCmdMention(name, idMap) {
  const id = idMap.get(name);
  return id ? `</${name}:${id}>` : `\`/${name}\``;
}

function groupCommands(client) {
  const groups = new Map();
  for (const [, cmd] of client.commands) {
    const rawGroup = cmd.group || 'Tiện ích';
    if (!groups.has(rawGroup)) groups.set(rawGroup, []);
    groups.get(rawGroup).push(cmd);
  }
  for (const list of groups.values()) {
    list.sort((a, b) => a.data.name.localeCompare(b.data.name));
  }
  const order = Object.keys(GROUP_META);
  const sortedEntries = [...groups.entries()].sort((a, b) => {
    const ia = order.indexOf(a[0]);
    const ib = order.indexOf(b[0]);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a[0].localeCompare(b[0]);
  });
  return sortedEntries;
}

function buildHelpComponents(sortedGroups, activeKey) {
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
    new ButtonBuilder().setCustomId('help:btn:Tiện ích').setLabel('Tiện ích').setEmoji('🛠️').setStyle(activeKey === 'Tiện ích' ? ButtonStyle.Primary : ButtonStyle.Secondary)
  );

  const linkRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel('Tham gia GZW Server')
      .setEmoji('🚀')
      .setStyle(ButtonStyle.Link)
      .setURL('https://discord.gg/ZmSHyCZPYt')
  );

  return [selectRow, quickRow, linkRow];
}

function buildHelpPayload(client, guild, activeKey = 'overview') {
  const sortedGroups = groupCommands(client);
  const idMap = getCommandMentionMap(client, guild);
  const botAvatar = client.user?.displayAvatarURL?.({ size: 256 }) || undefined;
  const botName = client.user?.username || 'GZW Bot';
  const totalCount = client.commands.size;

  const validGroup = sortedGroups.find(([k]) => k === activeKey);
  if (!validGroup) {
    const embed = new EmbedBuilder()
      .setColor(0xa855f7)
      .setAuthor({ name: `${botName} • Trung Tâm Hướng Dẫn Lệnh`, iconURL: botAvatar })
      .setThumbnail(botAvatar || null)
      .setTitle(`📖 Menu Lệnh Chuyên Nghiệp (${totalCount} lệnh)`)
      .setDescription([
        '💡 **Mẹo dùng nhanh:** Bấm trực tiếp vào tên lệnh màu xanh (ví dụ ' + `${formatCmdMention('tinder', idMap)}, ${formatCmdMention('caro', idMap)}, ${formatCmdMention('werewolf', idMap)}` + ') để **chạy ngay không cần gõ lại**!',
        'Chọn danh mục ở menu bên dưới hoặc bấm các nút nhanh để xem chi tiết từng mục.'
      ].join('\n'));

    for (const [key, list] of sortedGroups) {
      const meta = GROUP_META[key] || { emoji: '📁', label: key };
      const preview = list.slice(0, 6).map((c) => formatCmdMention(c.data.name, idMap)).join(' · ');
      const extra = list.length > 6 ? ` *+${list.length - 6} lệnh khác*` : '';
      embed.addFields({
        name: `${meta.emoji} ${meta.label} (${list.length})`,
        value: `${preview}${extra}`,
        inline: false
      });
    }
    embed.setFooter({ text: 'Dùng menu bên dưới để chuyển danh mục • Tất cả lệnh đều hỗ trợ bấm trực tiếp' });
    return { embeds: [embed], components: buildHelpComponents(sortedGroups, 'overview') };
  }

  const [groupKey, list] = validGroup;
  const meta = GROUP_META[groupKey] || { emoji: '📁', label: groupKey, desc: '' };
  const embed = new EmbedBuilder()
    .setColor(0xec4899)
    .setAuthor({ name: `${botName} • Danh Mục Lệnh`, iconURL: botAvatar })
    .setThumbnail(botAvatar || null)
    .setTitle(`${meta.emoji} ${meta.label} (${list.length} lệnh)`)
    .setDescription(meta.desc ? `*${meta.desc}*\n💡 Bấm thẳng vào tên lệnh màu xanh để sử dụng ngay!` : '💡 Bấm thẳng vào tên lệnh màu xanh để sử dụng ngay!');

  let chunk = '';
  let part = 1;
  for (const cmd of list) {
    const line = `• ${formatCmdMention(cmd.data.name, idMap)} — ${cmd.data.description}`;
    if (chunk.length + line.length + 1 > 1000) {
      embed.addFields({ name: part === 1 ? 'Danh sách lệnh' : 'Danh sách lệnh (tiếp)', value: chunk, inline: false });
      chunk = line;
      part++;
    } else {
      chunk = chunk ? `${chunk}\n${line}` : line;
    }
  }
  if (chunk) {
    embed.addFields({ name: part === 1 ? 'Danh sách lệnh' : 'Danh sách lệnh (tiếp)', value: chunk, inline: false });
  }
  embed.setFooter({ text: `Tổng hệ thống: ${totalCount} lệnh • Chọn danh mục khác ở menu bên dưới` });

  return { embeds: [embed], components: buildHelpComponents(sortedGroups, groupKey) };
}

module.exports = {
  group: 'Tiện ích',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('help')
    .setDescription('Mở menu danh sách lệnh chuyên nghiệp theo từng danh mục (bấm để chạy ngay)')
    .addStringOption((opt) =>
      opt.setName('danh-muc')
        .setDescription('Mở nhanh một danh mục cụ thể (tuỳ chọn)')
        .addChoices(
          { name: '🌟 Tổng quan', value: 'overview' },
          { name: '🎮 Minigame', value: 'Minigame' },
          { name: '💘 Cộng đồng & Ghép đôi', value: 'Cộng đồng' },
          { name: '🪙 GZW Core & Kinh tế', value: 'GZW CORE' },
          { name: '🛠️ Tiện ích', value: 'Tiện ích' },
          { name: '🛡️ Quản trị', value: 'Quản trị' }
        )
    ),
  buildHelpPayload,

  async execute(interaction, client) {
    await ensureCommandIds(client, interaction.guild);
    const cat = interaction.options?.getString('danh-muc') || 'overview';
    const payload = buildHelpPayload(client, interaction.guild, cat);
    return interaction.reply(payload);
  }
};
