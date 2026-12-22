'use strict';

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionFlagsBits
} = require('discord.js');
const { GZW_COLORS, gzwEmbed } = require('./theme');

const GZW_RULES_ITEMS = [
  {
    name: '01・🤝 TÔN TRỌNG LẪN NHAU',
    value: '> Tôn trọng mọi thành viên. Không xúc phạm, công kích cá nhân, gây war hay cố tình khiêu khích người khác.'
  },
  {
    name: '02・🔇 KHÔNG SPAM',
    value: '> Không spam tin nhắn, emoji, mention, gửi nội dung lặp lại hoặc quảng cáo khi chưa được cho phép.'
  },
  {
    name: '03・🛡️ AN TOÀN CỘNG ĐỒNG',
    value: '> Không chia sẻ nội dung độc hại, lừa đảo, liên kết nguy hiểm hoặc nội dung vi phạm pháp luật.'
  },
  {
    name: '04・📌 ĐÚNG KÊNH, ĐÚNG CHỦ ĐỀ',
    value: '> Sử dụng các kênh đúng mục đích. Hạn chế gửi nội dung sai chủ đề hoặc làm ảnh hưởng đến trải nghiệm chung.'
  },
  {
    name: '05・🎮 CHƠI GAME VĂN MINH',
    value: '> Không sử dụng, chia sẻ hoặc quảng bá cheat, hack và các hành vi gian lận gây ảnh hưởng đến người chơi khác.'
  },
  {
    name: '06・📖 TUÂN THỦ QUY ĐỊNH DISCORD',
    value: '> Tất cả thành viên phải tuân thủ **Discord Terms of Service** và **Community Guidelines**.'
  },
  {
    name: '07・⚖️ CHẤP HÀNH XỬ LÝ VI PHẠM',
    value: '> Tùy theo mức độ vi phạm, ban quản trị có thể **cảnh cáo, timeout, kick hoặc ban** khỏi server.'
  }
];

function parseColor(hex) {
  const raw = String(hex || '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(raw)) return parseInt(raw, 16);
  return GZW_COLORS.primary;
}

function isValidUrl(url) {
  if (!url) return false;
  try {
    const u = new URL(String(url).trim());
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Xây dựng Khung Nội Quy GZW Community thiết kế hiện đại, sắc nét trên cả PC & Mobile
 * (không còn khung ASCII bị vỡ dòng trên điện thoại).
 */
function buildRulesPanelPayload(client, guild, {
  title = '📜・NỘI QUY GZW COMMUNITY',
  color = null,
  bannerUrl = null,
  verifyRoleId = null
} = {}) {
  const sep = '┄・✦────────── ⇌ •• ⇌ ──────────・✦・┄';
  const guildIcon = guild?.iconURL?.({ size: 256 }) || true;

  const description = [
    '> 🐺 **WELCOME TO GZW COMMUNITY** ✦',
    '> *Một cộng đồng dành cho giao lưu, gaming và kết nối.*',
    '> *Hãy cùng nhau xây dựng GZW văn minh, thân thiện!*',
    sep
  ].join('\n');

  const closingField = {
    name: '✦・CAM KẾT CỘNG ĐỒNG',
    value: [
      sep,
      '✨ **TÔN TRỌNG • KẾT NỐI • PHÁT TRIỂN**',
      '🐺 *GZW COMMUNITY | Keep the pack strong.*',
      '',
      '💠 **Tham gia GZW đồng nghĩa với việc bạn đã đọc và đồng ý tuân thủ nội quy.**'
    ].join('\n'),
    inline: false
  };

  const embed = gzwEmbed(client, {
    color: parseColor(color),
    section: `${guild?.name || 'GZW Community'} • Nội Quy Chính Thức`,
    title,
    description,
    fields: [
      ...GZW_RULES_ITEMS.map((item) => ({ name: item.name, value: item.value, inline: false })),
      closingField
    ],
    thumbnail: guildIcon,
    image: isValidUrl(bannerUrl) ? bannerUrl : null,
    footer: `${guild?.name || 'GZW Community'} • Bấm nút bên dưới để xác nhận đã đọc nội quy • HQMT • GZW Team`,
    timestamp: false
  });

  const acceptCustomId = verifyRoleId ? `gzw_rules_accept_${verifyRoleId}` : 'gzw_rules_accept';
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(acceptCustomId)
      .setLabel('Đã đọc & Đồng ý Nội Quy')
      .setEmoji('✅')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setLabel('Discord Terms')
      .setEmoji('📖')
      .setStyle(ButtonStyle.Link)
      .setURL('https://discord.com/terms')
  );

  return { embeds: [embed], components: [row], allowedMentions: { parse: [] } };
}

/**
 * Xử lý nút "✅ Đã đọc & Đồng ý Nội Quy".
 */
async function handleRulesAcceptButton(interaction, client) {
  const id = String(interaction.customId || '');
  if (id !== 'gzw_rules_accept' && !id.startsWith('gzw_rules_accept_')) return false;

  const roleId = id.startsWith('gzw_rules_accept_') ? id.slice('gzw_rules_accept_'.length) : null;
  const guild = interaction.guild;
  const member = interaction.member;

  let roleNote = '';
  if (roleId && guild && member) {
    const role = guild.roles.cache.get(roleId);
    const me = guild.members.me;
    const safe = role && me && !role.managed
      && role.position < me.roles.highest.position
      && !role.permissions.has(PermissionFlagsBits.Administrator)
      && !role.permissions.has(PermissionFlagsBits.ManageGuild);

    if (safe) {
      if (member.roles.cache.has(roleId)) {
        roleNote = `\n🎖️ Bạn đã có sẵn vai trò xác nhận <@&${roleId}>.`;
      } else {
        const ok = await member.roles.add(role, 'GZW Rules accepted').then(() => true).catch(() => false);
        roleNote = ok
          ? `\n🎖️ Đã tự động cấp vai trò <@&${roleId}> cho bạn!`
          : '\n⚠️ Bot chưa đủ quyền cấp vai trò xác nhận, vui lòng báo Quản trị viên.';
      }
    }
  }

  await interaction.reply({
    embeds: [gzwEmbed(client, {
      color: GZW_COLORS.success,
      section: 'Xác Nhận Nội Quy',
      title: '✅ Cảm Ơn Bạn Đã Đồng Ý Nội Quy!',
      description: [
        `Chào mừng **${interaction.user.username}** đến với **${guild?.name || 'GZW Community'}** 🐺`,
        'Chúc bạn có những phút giây giao lưu và chơi game thật vui vẻ, văn minh cùng mọi người!',
        roleNote
      ].filter(Boolean).join('\n')
    })],
    allowedMentions: { parse: [] },
    flags: 64
  });
  return true;
}

module.exports = {
  GZW_RULES_ITEMS,
  buildRulesPanelPayload,
  handleRulesAcceptButton
};
