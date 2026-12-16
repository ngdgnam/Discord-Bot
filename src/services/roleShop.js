'use strict';

const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { GZW_COLORS, gzwEmbed } = require('./theme');

const TICKET_CHANNEL_ID = '1563624855067435098';

const ZODIAC_ROLES = [
  { sign: 'Bạch Dương', symbol: '♈︎', label: '✦ ♈︎ ₊˚ Bạch Dương ˚₊ ✦', roleId: '1578307679619776553' },
  { sign: 'Kim Ngưu', symbol: '♉︎', label: '✦ ♉︎ ₊˚ Kim Ngưu ˚₊ ✦', roleId: '1578309155784097832' },
  { sign: 'Song Tử', symbol: '♊︎', label: '✦ ♊︎ ₊˚ Song Tử ˚₊ ✦', roleId: '1578310485579792465' },
  { sign: 'Cự Giải', symbol: '♋︎', label: '✦ ♋︎ ₊˚ Cự Giải ˚₊ ✦', roleId: '1578310539015364648' },
  { sign: 'Sư Tử', symbol: '♌︎', label: '✦ ♌︎ ₊˚ Sư Tử ˚₊ ✦', roleId: '1578309110204731392' },
  { sign: 'Xử Nữ', symbol: '♍︎', label: '✦ ♍︎ ₊˚ Xử Nữ ˚₊ ✦', roleId: '1578309174457008279' },
  { sign: 'Thiên Bình', symbol: '♎︎', label: '✦ ♎︎ ₊˚ Thiên Bình ˚₊ ✦', roleId: '1578310500889002054' },
  { sign: 'Bọ Cạp', symbol: '♏︎', label: '✦ ♏︎ ₊˚ Bọ Cạp ˚₊ ✦', roleId: '1578310556761198713' },
  { sign: 'Nhân Mã', symbol: '♐︎', label: '✦ ♐︎ ₊˚ Nhân Mã ˚₊ ✦', roleId: '1578309132769955850' },
  { sign: 'Ma Kết', symbol: '♑︎', label: '✦ ♑︎ ₊˚ Ma Kết ˚₊ ✦', roleId: '1578309198284988466' },
  { sign: 'Bảo Bình', symbol: '♒︎', label: '✦ ♒︎ ₊˚ Bảo Bình ˚₊ ✦', roleId: '1578310519390208081' },
  { sign: 'Song Ngư', symbol: '♓︎', label: '✦ ♓︎ ₊˚ Song Ngư ˚₊ ✦', roleId: '1578310573458727073' }
];

const CUSTOM_ROLE_TIERS = [
  {
    sku: 'CUSTOM-L1',
    name: 'Custom Role • Loại 1',
    priceVnd: 25000,
    perks: [
      'Tự chọn **Tên role** theo ý thích',
      'Tự chọn **Màu sắc** nổi bật'
    ]
  },
  {
    sku: 'CUSTOM-L2',
    name: 'Custom Role • Loại 2',
    priceVnd: 30000,
    perks: [
      'Bao gồm **Tên + Màu sắc** tuỳ chọn',
      'Kèm thêm **Ảnh / Icon** riêng cho role'
    ]
  }
];

const COUPLE_ROLES = [
  {
    sku: 'COUPLE-EROS',
    title: '💘 Eros & Psyche',
    subtitle: 'Tình yêu vượt qua thử thách để hóa bất tử',
    priceVnd: 35000,
    roleIds: ['1578649946964369458', '1578653143863001129'],
    story: 'Psyche là nàng công chúa phàm trần đẹp đến mức khiến nữ thần sắc đẹp Aphrodite ghen tị và sai con trai mình là thần Tình Ái Eros đến trừng phạt nàng. Thế nhưng, Eros lại trúng chính mũi tên tình yêu của mình và đem lòng si mê Psyche. Dù trải qua nhiều hiểu lầm và thử thách khắc nghiệt từ Aphrodite, tình yêu chân thành của cả hai đã khiến thần Zeus cảm động, ban cho Psyche sự bất tử để họ mãi ở bên nhau.'
  },
  {
    sku: 'COUPLE-APOLLO',
    title: '🌿 Apollo & Daphne',
    subtitle: 'Mối tình đơn phương và nhành nguyệt quế',
    priceVnd: 35000,
    roleIds: ['1578654854534930484', '1578654896906047528'],
    story: 'Sau một lần chế giễu tài bắn cung của thần Eros, thần Mặt Trời Apollo bị Eros bắn trúng mũi tên vàng khiến chàng yêu nàng tiên nữ Daphne điên cuồng, trong khi Daphne lại trúng mũi tên chì nên luôn trốn chạy tình yêu. Khi bị Apollo đuổi kịp bên bờ sông, Daphne cầu xin cha mình là thần sông cứu giúp và hóa thành cây nguyệt quế. Vì quá thương nhớ, Apollo đã lấy lá nguyệt quế kết thành vòng đội đầu, biến nó thành biểu tượng vinh quang bất diệt của riêng mình.'
  },
  {
    sku: 'COUPLE-SELENE',
    title: '🌙 Selene & Endymion',
    subtitle: 'Ánh trăng bạc và giấc ngủ vĩnh hằng',
    priceVnd: 35000,
    roleIds: ['1578662569621721108', '1578662622591451156'],
    story: 'Một đêm nọ, nữ thần Mặt Trăng Selene nhìn thấy chàng chăn cừu khôi ngô Endymion đang say ngủ trên sườn núi và đem lòng say đắm. Lo sợ thời gian sẽ cướp đi tuổi trẻ và sinh mạng của người phàm, Selene đã cầu xin thần Zeus ban cho Endymion một giấc ngủ vĩnh hằng, trẻ mãi không già. Từ đó, mỗi đêm khi trăng lên, Selene lại lặng lẽ sà xuống bên cạnh ngắm nhìn và hôn lên mái tóc chàng trong giấc mộng bất tận.'
  }
];

function buildOverviewEmbed(client) {
  return gzwEmbed(client, {
    color: GZW_COLORS.primary,
    section: 'GZW Server Shop • Gian Hàng Chính Thức',
    title: '╭・✦ ˚ ˳ ⊹ GZW ROLE SHOP ⊹ ˳ ˚ ✦・╮',
    description: [
      'Chào mừng bạn đến với **Gian Hàng Role GZW** — nơi sưu tầm những danh hiệu độc bản, mang đậm dấu ấn cá nhân và câu chuyện thần thoại! ✨',
      '',
      '### 🛍️ Danh Mục Đang Mở Bán',
      '> ♈︎ **Role Cung Hoàng Đạo (12 cung)** — Đồng giá **`20.000đ`**',
      '> ✨ **Custom Role Cá Nhân** — Loại 1: **`25.000đ`** · Loại 2 *(kèm Icon)*: **`30.000đ`**',
      '> 💞 **Role Đôi Thần Thoại (3 cặp)** — Đồng giá **`35.000đ`**',
      '',
      `📌 **Cách mua hàng:** Mở ticket tại <#${TICKET_CHANNEL_ID}> để được Staff hỗ trợ thanh toán & trao role nhanh nhất ♡♡`,
      '╰・・✦ ˚ ˳ ⊹ **THANK YOU** ⊹ ˳ ˚ ✦・・╯'
    ].join('\n'),
    footer: 'GZW Server Shop • Bấm các nút bên dưới để xem chi tiết từng gian hàng'
  });
}

function buildZodiacEmbed(client) {
  const col1 = ZODIAC_ROLES.slice(0, 6).map((z) => `${z.label} : <@&${z.roleId}>`).join('\n');
  const col2 = ZODIAC_ROLES.slice(6).map((z) => `${z.label} : <@&${z.roleId}>`).join('\n');
  return gzwEmbed(client, {
    color: 0xa78bfa,
    section: 'GZW Server Shop • Cung Hoàng Đạo',
    title: '✨ ROLE CUNG HOÀNG ĐẠO — ĐỒNG GIÁ 20.000đ ✨',
    description: 'Chọn đúng chòm sao đại diện cho cá tính của bạn trong 12 cung hoàng đạo lung linh dưới đây:',
    fields: [
      { name: '🌟 Nhóm 1 (Bạch Dương → Xử Nữ)', value: col1, inline: false },
      { name: '🌌 Nhóm 2 (Thiên Bình → Song Ngư)', value: col2, inline: false },
      { name: '🛒 Mua Hàng Ngay', value: `> 💰 Đồng giá: **\`20.000đ / role\`**\n> 🎫 Tạo ticket tại <#${TICKET_CHANNEL_ID}> để mua ♡♡`, inline: false }
    ],
    footer: 'GZW Role Shop • 12 Chòm Sao Hoàng Đạo'
  });
}

function buildCustomRoleEmbed(client) {
  return gzwEmbed(client, {
    color: 0xf472b6,
    section: 'GZW Server Shop • Custom Role',
    title: '╭・✦ ˚ ˳ ⊹ CUSTOM ROLE ⊹ ˳ ˚ ✦・╮',
    description: [
      '✨ **LOẠI 1: `25.000đ`**',
      '  ╰ ✧ Tự chọn *Tên role* theo ý thích',
      '  ╰ ✧ Tự chọn *Màu sắc* nổi bật',
      '',
      '💎 **LOẠI 2: `30.000đ`**',
      '  ╰ ✧ Bao gồm *Tên + Màu sắc*',
      '  ╰ ✧ Kèm thêm **Ảnh / Icon** riêng cho role',
      '',
      '📌 **LƯU Ý NHỎ:**',
      '  • Hỗ trợ đổi tên hoặc màu **2 lần miễn phí**',
      '  • Tên và ảnh role không vi phạm quy định của server.',
      `  • Mở <#${TICKET_CHANNEL_ID}> để mua ♡♡`,
      '',
      '╰・・✦ ˚ ˳ ⊹ **THANK YOU** ⊹ ˳ ˚ ✦・・╯'
    ].join('\n'),
    footer: 'GZW Role Shop • Thiết kế danh hiệu độc quyền của riêng bạn'
  });
}

function buildCoupleEmbed(client) {
  return gzwEmbed(client, {
    color: 0xfb7185,
    section: 'GZW Server Shop • Role Đôi Thần Thoại',
    title: '💞 ROLE ĐÔI THẦN THOẠI — ĐỒNG GIÁ 35.000đ 💞',
    description: 'Ba cặp role đôi mang dấu ấn tình yêu bất tử trong thần thoại Hy Lạp — đồng giá **`35.000đ / cặp`**:',
    fields: [
      ...COUPLE_ROLES.map((c) => ({
        name: `${c.title} — ${c.subtitle}`,
        value: [
          `🏷️ **Cặp Role:** <@&${c.roleIds[0]}>  ×  <@&${c.roleIds[1]}>`,
          `> 📖 **Câu chuyện:** ${c.story}`
        ].join('\n'),
        inline: false
      })),
      {
        name: '🛒 Sở Hữu Role Đôi Ngay',
        value: `> 💰 Đồng giá: **\`35.000đ / cặp\`**\n> 🎫 Tạo ticket tại <#${TICKET_CHANNEL_ID}> để mua ♡♡`,
        inline: false
      }
    ],
    footer: 'GZW Role Shop • Role Đôi Thần Thoại'
  });
}

function buildShowcaseComponents(activeTab = 'overview', guildId = null) {
  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('gzwshop:tab:overview')
      .setLabel('Tổng Quan')
      .setEmoji('🏠')
      .setStyle(activeTab === 'overview' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('gzwshop:tab:zodiac')
      .setLabel('Cung Hoàng Đạo • 20K')
      .setEmoji('♈')
      .setStyle(activeTab === 'zodiac' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('gzwshop:tab:custom')
      .setLabel('Custom Role • 25K/30K')
      .setEmoji('✨')
      .setStyle(activeTab === 'custom' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('gzwshop:tab:couple')
      .setLabel('Role Đôi • 35K')
      .setEmoji('💞')
      .setStyle(activeTab === 'couple' ? ButtonStyle.Primary : ButtonStyle.Secondary)
  );

  const ticketBtn = guildId
    ? new ButtonBuilder()
        .setLabel('Tạo Ticket Mua Hàng Ngay')
        .setEmoji('🛒')
        .setStyle(ButtonStyle.Link)
        .setURL(`https://discord.com/channels/${guildId}/${TICKET_CHANNEL_ID}`)
    : new ButtonBuilder()
        .setCustomId('gzwshop:buyguide')
        .setLabel('Hướng Dẫn Tạo Ticket Mua Hàng')
        .setEmoji('🛒')
        .setStyle(ButtonStyle.Success);

  const row2 = new ActionRowBuilder().addComponents(ticketBtn);
  return [row1, row2];
}

function buildShowcasePayload(client, mode = 'overview', guildId = null) {
  if (mode === 'full') {
    const ticketRow = new ActionRowBuilder().addComponents(
      guildId
        ? new ButtonBuilder()
            .setLabel('Mở Ticket Mua Hàng')
            .setEmoji('🛒')
            .setStyle(ButtonStyle.Link)
            .setURL(`https://discord.com/channels/${guildId}/${TICKET_CHANNEL_ID}`)
        : new ButtonBuilder()
            .setCustomId('gzwshop:buyguide')
            .setLabel('Mở Ticket Mua Hàng')
            .setEmoji('🛒')
            .setStyle(ButtonStyle.Success)
    );
    return {
      embeds: [
        buildZodiacEmbed(client),
        buildCustomRoleEmbed(client),
        buildCoupleEmbed(client)
      ],
      components: [ticketRow],
      allowedMentions: { parse: [] }
    };
  }

  const embed = mode === 'zodiac'
    ? buildZodiacEmbed(client)
    : mode === 'custom'
      ? buildCustomRoleEmbed(client)
      : mode === 'couple'
        ? buildCoupleEmbed(client)
        : buildOverviewEmbed(client);

  return {
    embeds: [embed],
    components: buildShowcaseComponents(mode, guildId),
    allowedMentions: { parse: [] }
  };
}

module.exports = {
  TICKET_CHANNEL_ID,
  ZODIAC_ROLES,
  CUSTOM_ROLE_TIERS,
  COUPLE_ROLES,
  buildOverviewEmbed,
  buildZodiacEmbed,
  buildCustomRoleEmbed,
  buildCoupleEmbed,
  buildShowcaseComponents,
  buildShowcasePayload
};
