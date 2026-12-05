const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const db = require('../database/db');

const refreshTimers = new Map();

function buildPanel(kind) {
  if (kind === 'tinder') {
    return {
      embeds: [new EmbedBuilder().setColor(0x8b5cf6)
        .setTitle('💚 Khu ghép đôi và làm quen')
        .setDescription('Tạo hồ sơ bằng `/social profile`, khám phá người phù hợp bằng nút bên dưới và ghép ngẫu nhiên khi cả hai đang tìm kiếm.')
        .addFields({ name: 'Độ tuổi', value: 'Không giới hạn độ tuổi trong hồ sơ.', inline: true })
        .setFooter({ text: 'GZW • Khu cộng đồng an toàn' })],
      components: [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('dating:discover').setLabel('Khám phá').setEmoji('🔎').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('dating:random').setLabel('Ghép ngẫu nhiên').setEmoji('💚').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId('hoso:open').setLabel('Tạo hồ sơ thẻ').setEmoji('🪪').setStyle(ButtonStyle.Secondary)
      )],
      allowedMentions: { parse: [] }
    };
  }
  if (kind === 'confession') {
    return {
      embeds: [new EmbedBuilder().setColor(0x8b5cf6)
        .setTitle('🕊️ Confession ẩn danh')
        .setDescription('Chia sẻ câu chuyện hoặc suy nghĩ ẩn danh. Nội dung được đăng công khai; bot không lưu tên người gửi trong tin nhắn.')
        .addFields({ name: 'Đang cần báo cáo?', value: 'Dùng nút 🚩 dưới mỗi confession để gửi báo cáo tới kênh quản trị.', inline: false })
        .setFooter({ text: 'GZW • Confession' })],
      components: [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('confession:open').setLabel('Gửi confession').setEmoji('✍️').setStyle(ButtonStyle.Primary)
      )],
      allowedMentions: { parse: [] }
    };
  }
  if (kind === 'tarot') {
    return {
      embeds: [new EmbedBuilder().setColor(0x8b5cf6)
        .setTitle('🔮 Bàn Tarot Rider-Waite-Smith')
        .setDescription('Rút bài để suy ngẫm như một góc nhìn biểu tượng. Chọn rút một lá hoặc trải ba lá quá khứ - hiện tại - tương lai.')
        .addFields({ name: 'Lưu ý', value: 'Tarot mang tính giải trí; không thay thế quyết định chuyên môn.', inline: false })
        .setFooter({ text: 'GZW • Tarot' })],
      components: [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('tarot:single').setLabel('Rút một lá').setEmoji('🔮').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('tarot:three').setLabel('Trải ba lá').setEmoji('🃏').setStyle(ButtonStyle.Secondary)
      )],
      allowedMentions: { parse: [] }
    };
  }
  if (kind === 'pet') {
    return {
      embeds: [new EmbedBuilder().setColor(0x8b5cf6)
        .setTitle('🐾 Trung tâm Linh thú Pet')
        .setDescription('Nhận linh thú từ cung hoàng đạo, nuôi dưỡng, xem bộ sưu tập, kết nối Đại Tội và mở Fusion.')
        .addFields(
          { name: 'Bắt đầu', value: 'Nhận Zodiac bằng ngày/tháng sinh', inline: true },
          { name: 'Chăm sóc', value: 'Cho ăn và chơi để lên cấp', inline: true },
          { name: 'Tiến trình', value: 'Sin cấp 3 · Fusion cấp 5', inline: true }
        )
        .setFooter({ text: 'GZW • Linh thú Pet' })],
      components: [
        new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('pet:start').setLabel('Nhận pet').setEmoji('🥚').setStyle(ButtonStyle.Success),
          new ButtonBuilder().setCustomId('pet:status').setLabel('Trạng thái').setEmoji('🐾').setStyle(ButtonStyle.Primary),
          new ButtonBuilder().setCustomId('pet:feed').setLabel('Cho ăn').setEmoji('🍎').setStyle(ButtonStyle.Secondary),
          new ButtonBuilder().setCustomId('pet:play').setLabel('Chơi').setEmoji('🎾').setStyle(ButtonStyle.Secondary),
          new ButtonBuilder().setCustomId('pet:collection').setLabel('Bộ sưu tập').setEmoji('📚').setStyle(ButtonStyle.Primary)
        ),
        new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('pet:sins').setLabel('Đại Tội').setEmoji('😈').setStyle(ButtonStyle.Secondary),
          new ButtonBuilder().setCustomId('pet:fuse').setLabel('Fusion').setEmoji('✨').setStyle(ButtonStyle.Secondary),
          new ButtonBuilder().setCustomId('pet:unfuse').setLabel('Hủy Fusion').setEmoji('🔁').setStyle(ButtonStyle.Secondary),
          new ButtonBuilder().setCustomId('pet:codex').setLabel('Codex').setEmoji('📖').setStyle(ButtonStyle.Primary)
        )
      ],
      allowedMentions: { parse: [] }
    };
  }
  if (kind === 'werewolf') {
    return require('./werewolf').buildSetupPanel();
  }
  return null;
}

async function placeStickyPanel(channel, guildId, kind) {
  const payload = buildPanel(kind);
  if (!payload) return null;

  const previous = db.prepare('SELECT panelMessageId FROM sticky_panels WHERE guildId = ? AND channelId = ? AND kind = ?')
    .get(guildId, channel.id, kind);
  if (previous?.panelMessageId) {
    await channel.messages.fetch(previous.panelMessageId).then((message) => message.delete().catch(() => {})).catch(() => {});
  }

  const panel = await channel.send(payload).catch(() => null);
  db.prepare(`INSERT INTO sticky_panels (guildId, channelId, kind, panelMessageId, updatedAt)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(guildId, channelId, kind) DO UPDATE SET panelMessageId = excluded.panelMessageId, updatedAt = excluded.updatedAt`)
    .run(guildId, channel.id, kind, panel?.id || null, Date.now());
  return panel;
}

async function removeStickyPanels(client, guildId, kind) {
  const rows = db.prepare('SELECT channelId, panelMessageId FROM sticky_panels WHERE guildId = ? AND kind = ?')
    .all(guildId, kind);
  for (const row of rows) {
    const timerKey = `${guildId}:${row.channelId}`;
    if (refreshTimers.has(timerKey)) {
      clearTimeout(refreshTimers.get(timerKey));
      refreshTimers.delete(timerKey);
    }
    const channel = await client.channels.fetch(row.channelId).catch(() => null);
    if (channel?.messages && row.panelMessageId) {
      await channel.messages.fetch(row.panelMessageId).then((message) => message.delete().catch(() => {})).catch(() => {});
    }
  }
  db.prepare('DELETE FROM sticky_panels WHERE guildId = ? AND kind = ?').run(guildId, kind);
}

async function refreshStickyPanels(message) {
  if (!message.guild || message.author?.bot) return;
  const channelId = message.channelId;
  const guildId = message.guild.id;
  const panels = db.prepare('SELECT kind, panelMessageId FROM sticky_panels WHERE guildId = ? AND channelId = ?')
    .all(guildId, channelId);
  if (!panels.length) return;

  const timerKey = `${guildId}:${channelId}`;
  if (refreshTimers.has(timerKey)) return;
  refreshTimers.set(timerKey, setTimeout(async () => {
    refreshTimers.delete(timerKey);
    for (const panel of panels) {
      await placeStickyPanel(message.channel, guildId, panel.kind);
    }
  }, 1200));
}

module.exports = { buildPanel, placeStickyPanel, removeStickyPanels, refreshStickyPanels };
