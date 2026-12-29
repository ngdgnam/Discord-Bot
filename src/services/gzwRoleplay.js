'use strict';

/**
 * GZW Roleplay & Social Actions — 29 Hành Động Tương Tác Anime & Biểu Cảm
 * Tích hợp vào /fun rp (không tạo thêm lệnh gốc mới)
 * Bản quyền: HQMT • GZW Team
 */
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const db = require('../database/db');
const { gzwEmbed, GZW_COLORS } = require('./theme');

const ACTIONS = {
  // === LOVE & AFFECTION ===
  hug: { group: 'love', label: '🤗 Ôm ấm áp (Hug)', endpoint: 'hug', self: (a) => `${a} tự ôm lấy chính mình thật ấm áp! 🤗`, text: (a, b) => `${a} đã dành cho ${b} một cái ôm thật ấm áp! 🤗` },
  embrace: { group: 'love', label: '💞 Ôm chặt chân thành (Embrace)', endpoint: 'hug', self: (a) => `${a} tự vỗ về trái tim mình thật dịu dàng 💞`, text: (a, b) => `${a} đã ôm chặt lấy ${b} đầy chân thành! 💞` },
  pat: { group: 'love', label: '🫳 Xoa đầu nhẹ nhàng (Pat)', endpoint: 'pat', self: (a) => `${a} tự xoa đầu khen thưởng bản thân! 🫳`, text: (a, b) => `${a} nhẹ nhàng xoa đầu ${b} ngoan lắm nè~ 🫳` },
  pet: { group: 'love', label: '🐾 Cưng nựng (Pet)', endpoint: 'pat', self: (a) => `${a} đang cần ai đó cưng nựng quá đi 🐾`, text: (a, b) => `${a} cưng nựng vuốt ve ${b} siêu đáng yêu! 🐾` },
  boop: { group: 'love', label: '👉 Chạm mũi (Boop)', endpoint: 'poke', self: (a) => `${a} tự chạm mũi mình *boop!* 👉`, text: (a, b) => `${a} bất ngờ *boop* nhẹ vào mũi ${b}! 👉✨` },
  iloveyou: { group: 'love', label: '❤️ Tỏ tình (I Love You)', endpoint: 'kiss', self: (a) => `${a} khẳng định: tự yêu bản thân là số 1! ❤️`, text: (a, b) => `${a} nhìn thẳng vào mắt ${b} và nói: **"I Love You!"** ❤️` },
  ily: { group: 'love', label: '💖 Nhắn yêu thương (ILY)', endpoint: 'cuddle', self: (a) => `${a} gửi ngàn trái tim tới cả server! 💖`, text: (a, b) => `${a} thì thầm với ${b}: **"ILY nhiều lắm!"** 💖` },
  feed: { group: 'love', label: '🍰 Đút ăn (Feed)', endpoint: 'feed', self: (a) => `${a} đang tự thưởng cho mình một bữa ngon! 🍰`, text: (a, b) => `${a} đút đồ ăn ngon lành cho ${b} nè~ Aaa nào! 🍰` },
  bow: { group: 'love', label: '🙇 Cúi chào lịch thiệp (Bow)', endpoint: 'smile', self: (a) => `${a} cúi chào thật thanh lịch trước mọi người! 🙇`, text: (a, b) => `${a} cúi chào đầy tôn trọng trước ${b}! 🙇` },
  blush: { group: 'love', label: '😳 Đỏ mặt ngượng ngùng (Blush)', endpoint: 'blush', self: (a) => `${a} đỏ bừng cả mặt lên rồi kìa~ 😳`, text: (a, b) => `${a} nhìn thấy ${b} là đỏ mặt ngượng ngùng ngay! 😳` },

  // === PLAYFUL & MOOD ===
  bite: { group: 'playful', label: '🦷 Cắn yêu (Bite)', endpoint: 'bite', self: (a) => `${a} tự cắn nhẹ tay mình vì quá phấn khích 🦷`, text: (a, b) => `${a} lao tới cắn nhẹ ${b} một cái *ngoạm!* 🦷` },
  bonk: { group: 'playful', label: '🔨 Gõ đầu (Bonk)', endpoint: 'bonk', self: (a) => `${a} tự gõ đầu mình tỉnh táo lại! 🔨`, text: (a, b) => `${a} cầm búa *BONK!* lên đầu ${b} cho bớt ngáo! 🔨` },
  poke: { group: 'playful', label: '👆 Chọc nhẹ (Poke)', endpoint: 'poke', self: (a) => `${a} đang tự chọc chọc cho đỡ chán 👆`, text: (a, b) => `${a} chọc chọc vào má ${b}: *"Ê, chú ý tui coi!"* 👆` },
  pout: { group: 'playful', label: '😤 Phồng má dỗi (Pout)', endpoint: 'pout', self: (a) => `${a} đang phồng má dỗi cả thế giới rồi! 😤`, text: (a, b) => `${a} phồng má dỗi ${b} rồi kìa, mau dỗ đi! 😤` },
  boolie: { group: 'playful', label: '😈 Bắt nạt kiểu dễ thương (Boolie)', endpoint: 'smug', self: (a) => `${a} đang bày trò tinh nghịch 😈`, text: (a, b) => `${a} trêu chọc bắt nạt ${b} theo kiểu cực kỳ dễ thương! 😈` },
  bully: { group: 'playful', label: '😜 Trêu chọc (Bully)', endpoint: 'tickle', self: (a) => `${a} tự cười một mình đầy bí hiểm 😜`, text: (a, b) => `${a} đang trêu chọc ${b} không tha luôn kìa! 😜` },
  kidnap: { group: 'playful', label: '🚐 Bắt cóc đi chơi (Kidnap)', endpoint: 'yeet', self: (a) => `${a} tự chui vào bao tải đi du lịch! 🚐`, text: (a, b) => `${a} bất ngờ bắt cóc ${b} lên chuyến du lịch bí mật! 🚐💨` },
  eat: { group: 'playful', label: '🍜 Ăn ngon lành (Eat)', endpoint: 'nom', self: (a) => `${a} đang thưởng thức món ăn cực kỳ ngon lành! 🍜`, text: (a, b) => `${a} chia sẻ món ngon ăn cùng ${b}! 🍜` },
  eep: { group: 'playful', label: '😴 Buồn ngủ nhẹ (Eep)', endpoint: 'sleep', self: (a) => `${a} hơi buồn ngủ rồi... *eep~* 😴`, text: (a, b) => `${a} dựa vai ${b} kêu *eep~* buồn ngủ quá! 😴` },
  eepy: { group: 'playful', label: '💤 Siêu buồn ngủ (Eepy)', endpoint: 'sleep', self: (a) => `${a} sắp sập nguồn đi ngủ tới nơi rồi... 💤`, text: (a, b) => `${a} cực kỳ *eepy* muốn rủ ${b} đi ngủ chung giấc! 💤` },
  hungry: { group: 'playful', label: '🍔 Đói bụng quá (Hungry)', endpoint: 'nom', self: (a) => `${a} bụng đang kêu ọc ọc, ai cho đồ ăn vặt với! 🍔`, text: (a, b) => `${a} nhìn ${b} đầy mong chờ: *"Cho tui ăn vặt đi, đói quá!"* 🍔` },
  huh: { group: 'playful', label: '❓ Ngơ ngác (Huh)', endpoint: 'think', self: (a) => `${a} đang ngơ ngác không hiểu chuyện gì vừa xảy ra... ❓`, text: (a, b) => `${a} nhìn ${b} đầy dấu chấm hỏi: *"Hả??? Ý gì vậy?"* ❓` },
  run: { group: 'playful', label: '🏃 Chạy ngay đi (Run)', endpoint: 'run', self: (a) => `${a} vắt chân lên cổ chạy bán sống bán chết! 🏃💨`, text: (a, b) => `${a} thấy ${b} là lập tức quay xe chạy ngay! 🏃💨` },
  flee: { group: 'playful', label: '💨 Bỏ trốn gấp (Flee)', endpoint: 'run', self: (a) => `${a} đã tàng hình bỏ trốn khỏi hiện trường! 💨`, text: (a, b) => `${a} nhanh chóng tháo chạy khỏi tầm ngắm của ${b}! 💨` },

  // === COMBAT & CHAOS ===
  punch: { group: 'combat', label: '👊 Tung cú đấm (Punch)', endpoint: 'punch', self: (a) => `${a} vung tay đấm gió tập thể lực! 👊`, text: (a, b) => `${a} tung một cú đấm trời giáng vào ${b}! 👊💥` },
  kick: { group: 'combat', label: '🦶 Tung cú đá (Kick)', endpoint: 'kick', self: (a) => `${a} múa quyền cước cực ngầu! 🦶`, text: (a, b) => `${a} tung cước đá bay ${b} ra ngoài vũ trụ! 🦶💫` },
  slap: { group: 'combat', label: '👋 Tát tỉnh mộng (Slap)', endpoint: 'slap', self: (a) => `${a} tự vỗ má mình cho tỉnh ngủ! 👋`, text: (a, b) => `${a} tặng cho ${b} một cái tát tỉnh mộng cực gắt! 👋💥` },
  rage: { group: 'combat', label: '💢 Bùng nổ cơn thịnh nộ (Rage)', endpoint: 'baka', self: (a) => `${a} đang bùng nổ sát khí ngập trời! 💢🔥`, text: (a, b) => `${a} nổi cơn thịnh nộ trút lửa giận lên ${b}! 💢🔥` },
  kill: { group: 'combat', label: '⚔️ Hạ đo ván (Kill)', endpoint: 'shoot', self: (a) => `${a} đã tự K.O chính mình trong truyền thuyết! 💀`, text: (a, b) => `${a} đã hạ đo ván ${b} trong nháy mắt (K.O)! ⚔️💀` }
};

function getChoicesByGroup(group) {
  return Object.entries(ACTIONS)
    .filter(([, meta]) => meta.group === group)
    .map(([key, meta]) => ({ name: meta.label, value: key }));
}

async function fetchActionGif(endpoint) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3000);
    const res = await fetch(`https://nekos.best/api/v2/${encodeURIComponent(endpoint)}`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const json = await res.json();
    return json?.results?.[0]?.url || null;
  } catch {
    return null;
  }
}

function incrementRoleplayStat(guildId, senderId, targetId, action) {
  const now = Date.now();
  db.prepare(`
    INSERT INTO roleplay_stats (guildId, senderId, targetId, action, count, updatedAt)
    VALUES (?, ?, ?, ?, 1, ?)
    ON CONFLICT(guildId, senderId, targetId, action) DO UPDATE SET
      count = count + 1,
      updatedAt = excluded.updatedAt
  `).run(guildId, senderId, targetId, action, now);
  const row = db.prepare('SELECT count FROM roleplay_stats WHERE guildId = ? AND senderId = ? AND targetId = ? AND action = ?')
    .get(guildId, senderId, targetId, action);
  return row?.count || 1;
}

async function executeAction(interaction, client, actionKey, targetUser, customNote = '') {
  const meta = ACTIONS[actionKey];
  if (!meta) return interaction.reply({ content: '❌ Hành động không hợp lệ!', flags: MessageFlags.Ephemeral });

  await interaction.deferReply();
  const gifUrl = await fetchActionGif(meta.endpoint);
  const sender = interaction.user;
  const isSelf = !targetUser || targetUser.id === sender.id;
  const targetId = isSelf ? sender.id : targetUser.id;
  const count = incrementRoleplayStat(interaction.guildId, sender.id, targetId, actionKey);

  const line = isSelf ? meta.self(`**${sender.username}**`) : meta.text(`**${sender.username}**`, `<@${targetUser.id}>`);
  const embed = gzwEmbed(client, {
    color: meta.group === 'combat' ? GZW_COLORS.danger : (meta.group === 'love' ? 0xf472b6 : GZW_COLORS.primary),
    section: `GZW Roleplay • /${actionKey}`,
    description: `${line}${customNote ? `\n> 💬 *"${customNote}"*` : ''}`,
    footerText: `HQMT • GZW Team | Tương tác ${actionKey} lần thứ #${count}`
  });
  if (gifUrl) embed.setImage(gifUrl);

  const components = [];
  if (!isSelf && !targetUser.bot) {
    components.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`gzw_rp_back:${actionKey}:${sender.id}:${targetUser.id}`)
        .setLabel('Đáp lại ngay!')
        .setEmoji('🔁')
        .setStyle(ButtonStyle.Secondary)
    ));
  }

  const msg = await interaction.editReply({
    embeds: [embed],
    components,
    allowedMentions: isSelf ? { parse: [] } : { users: [targetUser.id] }
  });

  if (components.length) {
    const col = msg.createMessageComponentCollector({ time: 90_000, max: 1 });
    col.on('collect', async (btn) => {
      if (btn.user.id !== targetUser.id) {
        return btn.reply({ content: '❌ Chỉ người được tương tác mới có thể bấm Đáp lại!', flags: MessageFlags.Ephemeral });
      }
      const gif2 = await fetchActionGif(meta.endpoint);
      const count2 = incrementRoleplayStat(interaction.guildId, btn.user.id, sender.id, actionKey);
      const embed2 = gzwEmbed(client, {
        color: meta.group === 'combat' ? GZW_COLORS.danger : (meta.group === 'love' ? 0xf472b6 : GZW_COLORS.primary),
        section: `GZW Roleplay • Đáp Lại /${actionKey}`,
        description: meta.text(`**${btn.user.username}**`, `<@${sender.id}>`),
        footerText: `HQMT • GZW Team | Tương tác ${actionKey} lần thứ #${count2}`
      });
      if (gif2) embed2.setImage(gif2);
      await btn.update({ components: [] }).catch(() => {});
      await btn.followUp({ embeds: [embed2], allowedMentions: { users: [sender.id] } });
    });
    col.on('end', async (_, reason) => {
      if (reason === 'time') {
        await msg.edit({ components: [] }).catch(() => {});
      }
    });
  }
}

async function handleRoleplayStats(interaction, client) {
  const target = interaction.options.getUser('user') || interaction.user;
  const sent = db.prepare(`
    SELECT action, SUM(count) AS total FROM roleplay_stats
    WHERE guildId = ? AND senderId = ?
    GROUP BY action ORDER BY total DESC LIMIT 8
  `).all(interaction.guildId, target.id);
  const received = db.prepare(`
    SELECT action, SUM(count) AS total FROM roleplay_stats
    WHERE guildId = ? AND targetId = ? AND senderId != targetId
    GROUP BY action ORDER BY total DESC LIMIT 8
  `).all(interaction.guildId, target.id);

  const fmtRows = (rows) => rows.length
    ? rows.map((r) => `• \`${r.action}\`: **${r.total}** lần`).join('\n')
    : '*Chưa có dữ liệu*';

  return interaction.reply({
    embeds: [gzwEmbed(client, {
      color: 0xf472b6,
      section: `${interaction.guild.name} • GZW Roleplay`,
      title: `🎭 Thống Kê Roleplay — ${target.username}`,
      thumbnail: target.displayAvatarURL({ size: 256 }),
      fields: [
        { name: '📤 Đã gửi nhiều nhất', value: fmtRows(sent), inline: true },
        { name: '📥 Đã nhận nhiều nhất', value: fmtRows(received), inline: true }
      ],
      footerText: 'Bản quyền thuộc về HQMT • GZW Team'
    })],
    allowedMentions: { parse: [] }
  });
}

async function handleRoleplaySubcommand(interaction, client) {
  const sub = interaction.options.getSubcommand();
  if (sub === 'stats') return handleRoleplayStats(interaction, client);
  const actionKey = interaction.options.getString('hanh-dong', true);
  const targetUser = interaction.options.getUser('user');
  const note = interaction.options.getString('loi-nhan') || '';
  return executeAction(interaction, client, actionKey, targetUser, note);
}

module.exports = {
  ACTIONS,
  getChoicesByGroup,
  handleRoleplaySubcommand
};
