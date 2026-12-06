const {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  AttachmentBuilder,
  MessageFlags
} = require('discord.js');

const BANK_CFG = {
  bin: process.env.BANK_CODE || 'MB',
  name: process.env.BANK_NAME || 'MBBank',
  account: process.env.BANK_ACCOUNT || '7271708207',
  owner: process.env.BANK_OWNER || 'HOANG QUOC MINH THIEN'
};

const PRESET_AMOUNTS = [20000, 50000, 100000, 200000, 500000];

function fmtVnd(amount) {
  const n = Number(amount) || 0;
  return `${new Intl.NumberFormat('vi-VN').format(n)}₫`;
}

function sanitizeAddInfo(raw, fallback) {
  const base = String(raw || fallback || 'GZW').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9\s._-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 50);
  return base || 'GZW';
}

function buildQrUrl(amount, addInfo) {
  const params = new URLSearchParams();
  if (amount > 0) params.set('amount', String(amount));
  if (addInfo) params.set('addInfo', addInfo);
  params.set('accountName', BANK_CFG.owner);
  return `https://img.vietqr.io/image/${encodeURIComponent(BANK_CFG.bin)}-${encodeURIComponent(BANK_CFG.account)}-compact2.png?${params.toString()}`;
}

async function fetchQrAttachment(amount, addInfo) {
  const url = buildQrUrl(amount, addInfo);
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return { attachment: null, imageUrl: url };
    const buf = Buffer.from(await res.arrayBuffer());
    return {
      attachment: new AttachmentBuilder(buf, { name: 'gzw-payment-qr.png' }),
      imageUrl: 'attachment://gzw-payment-qr.png'
    };
  } catch {
    return { attachment: null, imageUrl: url };
  }
}

function buildQrEmbed(client, amount, addInfo, imageUrl) {
  const botAvatar = client?.user?.displayAvatarURL?.({ size: 256 }) || undefined;
  return new EmbedBuilder()
    .setColor(0x7c3aed)
    .setAuthor({ name: 'GZW Payment System • Chuyển Khoản Nhanh 24/7', iconURL: botAvatar })
    .setTitle('💳 Mã QR Thanh Toán Tự Động')
    .setDescription(
      'Quét mã QR bên dưới bằng **app ngân hàng** hoặc **ví điện tử** bất kỳ.\n' +
      'Hệ thống sẽ tự động ghi nhận giao dịch ngay khi nhận được tiền.'
    )
    .addFields(
      { name: '🏦 Ngân hàng', value: `\`${BANK_CFG.name}\``, inline: true },
      { name: '🔢 Số tài khoản', value: `\`${BANK_CFG.account}\``, inline: true },
      { name: '👤 Chủ tài khoản', value: `\`${BANK_CFG.owner}\``, inline: true },
      { name: '💰 Số tiền', value: amount > 0 ? `**\`${fmtVnd(amount)}\`**` : '`Tuỳ chọn (tự nhập)`', inline: true },
      { name: '📝 Nội dung CK', value: `\`${addInfo}\``, inline: true },
      { name: '⚡ Trạng thái', value: '`🟢 Tự động 24/7`', inline: true }
    )
    .setImage(imageUrl)
    .setFooter({ text: 'GZW Payment Gateway • An toàn & Chính xác', iconURL: botAvatar })
    .setTimestamp();
}

function buildQrComponents(activeAmount) {
  const row1 = new ActionRowBuilder().addComponents(
    PRESET_AMOUNTS.map((val) =>
      new ButtonBuilder()
        .setCustomId(`qr:amt:${val}`)
        .setLabel(`${val / 1000}K`)
        .setStyle(activeAmount === val ? ButtonStyle.Primary : ButtonStyle.Secondary)
    )
  );
  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('qr:amt:0')
      .setLabel('Không cố định số tiền')
      .setEmoji('🔄')
      .setStyle(activeAmount === 0 ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('qr:copy')
      .setLabel('Copy STK & Nội dung')
      .setEmoji('📋')
      .setStyle(ButtonStyle.Success)
  );
  return [row1, row2];
}

module.exports = {
  cooldown: 5,
  group: 'Tiện ích',
  data: new SlashCommandBuilder()
    .setName('qr')
    .setDescription('Tạo mã QR chuyển khoản MBBank tự động xác nhận')
    .addIntegerOption((opt) =>
      opt
        .setName('so_tien')
        .setDescription('Số tiền muốn chuyển (VNĐ), bỏ trống nếu muốn tự nhập')
        .setMinValue(1000)
        .setMaxValue(500000000)
        .setRequired(false)
    )
    .addStringOption((opt) =>
      opt
        .setName('noi_dung')
        .setDescription('Nội dung chuyển khoản (không dấu, tối đa 50 ký tự)')
        .setMaxLength(50)
        .setRequired(false)
    )
    .addBooleanOption((opt) =>
      opt
        .setName('rieng_tu')
        .setDescription('Chỉ hiển thị mã QR cho riêng bạn')
        .setRequired(false)
    ),

  async execute(interaction) {
    const isPrivate = interaction.options.getBoolean('rieng_tu') ?? false;
    let currentAmount = interaction.options.getInteger('so_tien') ?? 0;
    const defaultNote = `GZW ${interaction.user.username}`;
    const addInfo = sanitizeAddInfo(interaction.options.getString('noi_dung'), defaultNote);

    await interaction.deferReply({ flags: isPrivate ? MessageFlags.Ephemeral : undefined });

    const { attachment, imageUrl } = await fetchQrAttachment(currentAmount, addInfo);
    const embed = buildQrEmbed(interaction.client, currentAmount, addInfo, imageUrl);
    const components = buildQrComponents(currentAmount);

    const msg = await interaction.editReply({
      embeds: [embed],
      files: attachment ? [attachment] : [],
      components
    });

    const collector = msg.createMessageComponentCollector({ time: 5 * 60_000 });
    collector.on('collect', async (i) => {
      if (i.customId === 'qr:copy') {
        await i.reply({
          content: [
            `🏦 **Ngân hàng:** \`${BANK_CFG.name}\``,
            `🔢 **Số tài khoản:** \`${BANK_CFG.account}\``,
            `👤 **Chủ tài khoản:** \`${BANK_CFG.owner}\``,
            currentAmount > 0 ? `💰 **Số tiền:** \`${currentAmount}\`` : null,
            `📝 **Nội dung:** \`${addInfo}\``
          ].filter(Boolean).join('\n'),
          flags: MessageFlags.Ephemeral
        }).catch(() => {});
        return;
      }

      if (i.user.id !== interaction.user.id) {
        await i.reply({
          content: 'Chỉ người tạo mã QR mới có thể đổi mức tiền. Bạn có thể bấm **Copy STK & Nội dung** hoặc gõ `/qr` để tạo mã riêng!',
          flags: MessageFlags.Ephemeral
        }).catch(() => {});
        return;
      }

      if (i.customId.startsWith('qr:amt:')) {
        currentAmount = Number(i.customId.slice('qr:amt:'.length)) || 0;
        await i.deferUpdate();
        const nextQr = await fetchQrAttachment(currentAmount, addInfo);
        const nextEmbed = buildQrEmbed(interaction.client, currentAmount, addInfo, nextQr.imageUrl);
        await interaction.editReply({
          embeds: [nextEmbed],
          files: nextQr.attachment ? [nextQr.attachment] : [],
          components: buildQrComponents(currentAmount)
        }).catch(() => {});
      }
    });

    collector.on('end', async () => {
      await interaction.editReply({ components: [] }).catch(() => {});
    });
  }
};
