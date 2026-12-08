'use strict';

const {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder
} = require('discord.js');
const db = require('../database/db');
const eco = require('../database/economy');
const core = require('../config/core');
const { TAROT_DECK, SPREADS, findCardById, searchCards } = require('./tarotData');
const { renderTarotSpread } = require('./tarotArt');

const DAILY_TAROT_REWARD = 10;

function todayKeyUtc7(nowMs = Date.now()) {
  const d = new Date(nowMs + 7 * 3_600_000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

function drawCards(count = 1, { allowReversed = true, reversedChance = 0.28 } = {}) {
  const pool = [...TAROT_DECK];
  const picked = [];
  for (let i = 0; i < Math.min(count, pool.length); i++) {
    const idx = Math.floor(Math.random() * pool.length);
    const [card] = pool.splice(idx, 1);
    const reversed = allowReversed ? Math.random() < reversedChance : false;
    picked.push({ card, reversed });
  }
  return picked;
}

function saveReading(guildId, userId, { spread, question = null, draws }) {
  const compact = draws.map((d) => ({ id: d.card.id, reversed: Boolean(d.reversed), pos: d.positionLabel || '' }));
  const info = db.prepare(`
    INSERT INTO tarot_readings (guildId, userId, spread, question, cardsJson, createdAt)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(guildId, userId, spread, question ? String(question).slice(0, 200) : null, JSON.stringify(compact), Date.now());
  return info.lastInsertRowid;
}

function getReadingById(readingId) {
  const row = db.prepare('SELECT * FROM tarot_readings WHERE id = ?').get(readingId);
  if (!row) return null;
  let items = [];
  try { items = JSON.parse(row.cardsJson || '[]'); } catch { items = []; }
  const draws = items
    .map((x) => ({ card: findCardById(x.id), reversed: Boolean(x.reversed), positionLabel: x.pos || '' }))
    .filter((x) => x.card);
  return { ...row, draws };
}

function getUserHistory(guildId, userId, limit = 8) {
  return db.prepare(`
    SELECT * FROM tarot_readings
    WHERE guildId = ? AND userId = ?
    ORDER BY createdAt DESC, id DESC
    LIMIT ?
  `).all(guildId, userId, limit);
}

function getUserTarotStats(guildId, userId) {
  const rows = db.prepare('SELECT spread, cardsJson FROM tarot_readings WHERE guildId = ? AND userId = ?').all(guildId, userId);
  let totalCards = 0;
  let reversedCount = 0;
  let majorCount = 0;
  const freq = new Map();
  for (const r of rows) {
    let items = [];
    try { items = JSON.parse(r.cardsJson || '[]'); } catch { items = []; }
    for (const it of items) {
      totalCards++;
      if (it.reversed) reversedCount++;
      const card = findCardById(it.id);
      if (card?.arcana === 'major') majorCount++;
      freq.set(it.id, (freq.get(it.id) || 0) + 1);
    }
  }
  const topCardEntry = [...freq.entries()].sort((a, b) => b[1] - a[1])[0];
  const topCard = topCardEntry ? { card: findCardById(topCardEntry[0]), count: topCardEntry[1] } : null;
  return {
    totalReadings: rows.length,
    totalCards,
    reversedCount,
    uprightCount: totalCards - reversedCount,
    majorCount,
    topCard
  };
}

function drawDailyTarot(guildId, userId) {
  const dayKey = todayKeyUtc7();
  const existing = db.prepare('SELECT * FROM tarot_daily WHERE guildId = ? AND userId = ? AND dayKey = ?')
    .get(guildId, userId, dayKey);
  if (existing) {
    const card = findCardById(existing.cardId) || TAROT_DECK[0];
    return {
      isNew: false,
      dayKey,
      draw: { card, reversed: Boolean(existing.reversed), positionLabel: 'Lá Bài Hôm Nay' },
      rewardCoins: 0
    };
  }

  const [picked] = drawCards(1, { allowReversed: true, reversedChance: 0.25 });
  const now = Date.now();
  db.prepare(`
    INSERT INTO tarot_daily (guildId, userId, dayKey, cardId, reversed, createdAt)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(guildId, userId, dayKey, picked.card.id, picked.reversed ? 1 : 0, now);

  const draw = { ...picked, positionLabel: 'Lá Bài Hôm Nay' };
  const readingId = saveReading(guildId, userId, { spread: 'daily', question: `Thông điệp ngày ${dayKey}`, draws: [draw] });

  let rewardCoins = 0;
  try {
    const res = eco.addCoins(guildId, userId, DAILY_TAROT_REWARD, 'tarot_daily', `Tarot ngày ${dayKey}`, `tarot:${guildId}:${userId}:${dayKey}`);
    if (res.ok) rewardCoins = DAILY_TAROT_REWARD;
  } catch { /* bỏ qua lỗi economy */ }

  return { isNew: true, dayKey, draw, readingId, rewardCoins };
}

function computeYesNoVerdict(card, reversed) {
  let polarity = card.yesNo || 'maybe';
  if (reversed) {
    if (polarity === 'yes') polarity = 'maybe';
    else if (polarity === 'no') polarity = 'maybe';
    else polarity = 'no';
  }
  if (polarity === 'yes') return { label: '✅ CÓ (YES)', color: 0x22c55e, note: 'Năng lượng lá bài đang mở đường rất thuận lợi cho câu hỏi của bạn.' };
  if (polarity === 'no') return { label: '❌ KHÔNG / CHƯA NÊN (NO)', color: 0xef4444, note: 'Vũ trụ khuyên bạn nên dừng lại cân nhắc kỹ hoặc chờ thời điểm tốt hơn.' };
  return { label: '⚖️ CÂN NHẮC / CHƯA RÕ (MAYBE)', color: 0xf59e0b, note: 'Kết quả phụ thuộc lớn vào lựa chọn chủ động và góc nhìn của chính bạn.' };
}

function buildReadingPayload({
  readingId = null,
  spreadKey = 'three',
  title,
  question = null,
  draws = [],
  user = null,
  extraFooter = '',
  deepMode = false,
  yesNoVerdict = null
}) {
  const png = renderTarotSpread({
    title: title || (SPREADS[spreadKey]?.name || 'GZW TAROT'),
    subtitle: question ? `Câu hỏi: ${question}` : `${user?.username || 'Bạn'} • Bộ bài 78 lá Rider-Waite`,
    draws
  });
  const files = png ? [new AttachmentBuilder(png, { name: 'tarot-spread.png' })] : [];

  const embed = new EmbedBuilder()
    .setColor(yesNoVerdict?.color || 0x7c3aed)
    .setTitle(`🔮 ${title || SPREADS[spreadKey]?.name || 'Trải Bài Tarot'}`)
    .setAuthor({
      name: `${user?.globalName || user?.username || 'Người xem bài'} • GZW Tarot`,
      iconURL: user?.displayAvatarURL?.({ size: 128 }) || undefined
    });

  const descParts = [];
  if (question) descParts.push(`❓ **Câu hỏi:** _"${question}"_`);
  if (yesNoVerdict) descParts.push(`🎯 **Kết quả:** **${yesNoVerdict.label}** — ${yesNoVerdict.note}`);
  if (descParts.length) embed.setDescription(descParts.join('\n'));

  for (const d of draws) {
    const orient = d.reversed ? '🔄 Ngược' : '⬆️ Xuôi';
    const meaning = d.reversed ? d.card.rev : d.card.up;
    const lines = [
      `**${d.card.numeral} · ${d.card.vi}** _(${d.card.en})_ — \`${orient}\``,
      `✨ **Từ khoá:** ${d.card.kw}`,
      `📖 **Ý nghĩa:** ${meaning}`
    ];
    if (deepMode) {
      lines.push(`💘 **Tình cảm:** ${d.card.love}`);
      lines.push(`💼 **Sự nghiệp:** ${d.card.career}`);
      lines.push(`🌌 **Nguyên tố:** ${d.card.element} · **Chiêm tinh:** ${d.card.astro}`);
    }
    embed.addFields({
      name: d.positionLabel ? `✦ ${d.positionLabel}` : `✦ ${d.card.vi}`,
      value: lines.join('\n').slice(0, 1020),
      inline: false
    });
  }

  if (png) embed.setImage('attachment://tarot-spread.png');
  embed.setFooter({
    text: extraFooter || 'Bộ bài Tarot 78 lá Rider-Waite • Bấm nút bên dưới để xem luận giải sâu hoặc rút trải bài mới'
  }).setTimestamp();

  const components = [];
  if (readingId) {
    components.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`tarot:detail:${readingId}:${deepMode ? '0' : '1'}`)
          .setLabel(deepMode ? 'Thu gọn' : 'Luận giải sâu (Tình cảm & Sự nghiệp)')
          .setEmoji('📖')
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId(`tarot:redraw:${spreadKey}`)
          .setLabel('Rút trải bài mới')
          .setEmoji('🔄')
          .setStyle(ButtonStyle.Secondary)
      )
    );
  }

  return { embeds: [embed], files, components };
}

function buildCardEncyclopediaPayload(card) {
  const png = renderTarotSpread({
    title: `${card.numeral} • ${card.vi.toUpperCase()}`,
    subtitle: `${card.en} • ${card.element} • ${card.astro}`,
    draws: [{ card, reversed: false, positionLabel: card.arcana === 'major' ? 'Ẩn Chính (Major Arcana)' : `Ẩn Phụ • Bộ ${card.suitVi}` }]
  });
  const files = png ? [new AttachmentBuilder(png, { name: 'tarot-spread.png' })] : [];

  const embed = new EmbedBuilder()
    .setColor(0xa855f7)
    .setTitle(`📚 Bách Khoa Tarot • ${card.numeral}. ${card.vi} (${card.en})`)
    .setDescription(`✨ **Từ khoá:** ${card.kw}`)
    .addFields(
      { name: '🌌 Nguyên tố', value: card.element, inline: true },
      { name: '🪐 Chiêm tinh / Bộ', value: card.astro, inline: true },
      { name: '🎯 Năng lượng Yes/No', value: card.yesNo === 'yes' ? '✅ Thiên về Có' : card.yesNo === 'no' ? '❌ Thiên về Không' : '⚖️ Trung lập', inline: true },
      { name: '⬆️ Ý nghĩa Xuôi (Upright)', value: card.up, inline: false },
      { name: '🔄 Ý nghĩa Ngược (Reversed)', value: card.rev, inline: false },
      { name: '💘 Tình cảm', value: card.love, inline: false },
      { name: '💼 Sự nghiệp & Tài chính', value: card.career, inline: false }
    )
    .setFooter({ text: `Lá số #${card.id} / 78 • Rider-Waite Tarot Encyclopedia` });
  if (png) embed.setImage('attachment://tarot-spread.png');
  return { embeds: [embed], files };
}

module.exports = {
  TAROT_DECK,
  SPREADS,
  DAILY_TAROT_REWARD,
  todayKeyUtc7,
  findCardById,
  searchCards,
  drawCards,
  saveReading,
  getReadingById,
  getUserHistory,
  getUserTarotStats,
  drawDailyTarot,
  computeYesNoVerdict,
  buildReadingPayload,
  buildCardEncyclopediaPayload
};
