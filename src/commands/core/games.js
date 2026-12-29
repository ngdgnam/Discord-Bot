const {
  SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType, PermissionFlagsBits, MessageFlags
} = require('discord.js');
const gm = require('../../database/games');
const safety = require('../../database/safety');
const { checkAutoAchievements, flashNotice } = require('../../services/coreLogic');
const { coin, fmt } = require('../../services/coreUi');
const gzw = require('../../config/core');
const expUi = require('../../services/gzwGamesExpansionUi');
const party = require('../../services/partyGames');
const jade = require('../../services/jadeCutting');
const jadeCfg = require('../../config/jadeConfig');
const walletAdapter = require('../../utils/walletAdapter');
const miniHub = require('../../services/gzwMiniGamesHub');
const { isSuper } = require('../../services/superAdmin');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

const G = gzw.games;
const LETTERS = ['A', 'B', 'C', 'D'];
const duelCooldown = new Map(); // userId -> timestamp (chống spam thách đấu)
const quizCooldown = new Map();

const shuffle = (arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function pickQuestions(n) {
  return shuffle(gzw.questions).slice(0, n).map((q) => {
    const opts = shuffle(q.o.map((text, i) => ({ text, correct: i === q.a })));
    return { q: q.q, opts, answer: opts.findIndex((o) => o.correct) };
  });
}
const answerRow = (disabled = false, ids = 'a') => new ActionRowBuilder().addComponents(
  LETTERS.map((L, i) => new ButtonBuilder().setCustomId(`${ids}_${i}`).setLabel(L).setStyle(ButtonStyle.Primary).setDisabled(disabled))
);
const questionText = (q) => `**${q.q}**\n${q.opts.map((o, i) => `**${LETTERS[i]}.** ${o.text}`).join('\n')}`;
const matchLink = (m) => (m.messageId ? `https://discord.com/channels/${m.guildId}/${m.channelId}/${m.messageId}` : null);

/* ======================= Quiz solo ======================= */
async function soloQuiz(interaction) {
  const gid = interaction.guild.id, uid = interaction.user.id;
  const blocked = safety.gate(gid, uid, 'games', true);
  if (blocked) return interaction.reply({ content: blocked, flags: MessageFlags.Ephemeral });
  const wait = (quizCooldown.get(uid) ?? 0) + G.soloCooldownSeconds * 1000 - Date.now();
  if (wait > 0) return interaction.reply({ content: `⏳ Chờ **${Math.ceil(wait / 1000)}s** nữa để chơi tiếp.`, flags: MessageFlags.Ephemeral });
  if (!gm.quizStatus(gid, uid).ok) return interaction.reply({ content: '🌙 Hôm nay bạn đã đạt trần coin từ quiz. Quay lại ngày mai nhé.', flags: MessageFlags.Ephemeral });

  quizCooldown.set(uid, Date.now());
  const [q] = pickQuestions(1);
  const embed = new EmbedBuilder().setColor(gzw.brandColor).setTitle('🧠 Quiz GZW')
    .setDescription(`${questionText(q)}\n\nThưởng **${coin(G.soloReward)}** nếu đúng · ${G.soloTimeSeconds}s · miễn phí, không mất coin`);
  await interaction.reply({ embeds: [embed], components: [answerRow(false, 'quiz')] });
  const message = await interaction.fetchReply();

  const collector = message.createMessageComponentCollector({
    componentType: ComponentType.Button, filter: (i) => i.user.id === uid, time: G.soloTimeSeconds * 1000, max: 1
  });
  collector.on('collect', async (btn) => {
    const pick = Number(btn.customId.split('_')[1]);
    if (pick !== q.answer) {
      return btn.update({ embeds: [embed.setColor(0xed4245).setDescription(`${questionText(q)}\n\n❌ Sai rồi! Đáp án đúng: **${LETTERS[q.answer]}. ${q.opts[q.answer].text}**`)], components: [answerRow(true, 'quiz')] });
    }
    const res = gm.awardQuiz(gid, uid);
    const note = res.ok ? `✅ Chính xác! +**${coin(res.reward)}** · Số dư ${coin(res.balance)}` : '✅ Chính xác! (đã đạt trần coin hôm nay)';
    await btn.update({ embeds: [embed.setColor(0x57f287).setDescription(`${questionText(q)}\n\n${note}`)], components: [answerRow(true, 'quiz')] });
  });
  collector.on('end', (c) => {
    if (c.size === 0) interaction.editReply({ embeds: [embed.setDescription(`${questionText(q)}\n\n⌛ Hết giờ.`)], components: [answerRow(true, 'quiz')] }).catch(() => {});
  });
}

/* ======================= Duel ======================= */
function matchEmbed(state, extra = {}) {
  const { m, scores, round, question, deadline, locked } = state;
  const stats = gm.spectatorStats(m.id);
  const e = new EmbedBuilder().setColor(gzw.brandColor)
    .setTitle(`⚔️ Duel #${m.id}`)
    .setDescription(`<@${m.p1}>  **${scores[0]}** — **${scores[1]}**  <@${m.p2}>`);
  if (question) {
    e.addFields({ name: `Câu ${round}/${G.duel.rounds}${deadline ? ` · hết giờ <t:${Math.floor(deadline / 1000)}:R>` : ''}`, value: questionText(question) });
  }
  if (extra.note) e.addFields({ name: 'Kết quả vòng', value: extra.note });
  e.addFields({
    name: '👀 Khán giả',
    value: `🔮 Dự đoán (miễn phí): <@${m.p1}> **${stats.p1}** · <@${m.p2}> **${stats.p2}**\n📣 Cổ vũ: **${stats.cheers}**`
  });
  e.setFooter({ text: `Duel không cược coin · dự đoán chỉ mở trước khi kết thúc câu 1${locked ? '' : ''}` });
  return e;
}
function matchComponents(state, disabled = false) {
  const rows = [answerRow(disabled, 'd_ans')];
  rows.push(new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('d_pred_1').setLabel('Dự đoán P1').setEmoji('🔮').setStyle(ButtonStyle.Secondary).setDisabled(disabled || state.roundsDone > 0),
    new ButtonBuilder().setCustomId('d_pred_2').setLabel('Dự đoán P2').setEmoji('🔮').setStyle(ButtonStyle.Secondary).setDisabled(disabled || state.roundsDone > 0),
    new ButtonBuilder().setCustomId('d_cheer_fire').setEmoji('🔥').setStyle(ButtonStyle.Secondary).setDisabled(disabled),
    new ButtonBuilder().setCustomId('d_cheer_clap').setEmoji('👏').setStyle(ButtonStyle.Secondary).setDisabled(disabled)
  ));
  return rows;
}

async function runDuel(interaction, message, m) {
  const gid = m.guildId;
  const questions = pickQuestions(G.duel.rounds);
  const state = { m, scores: [0, 0], round: 0, question: null, deadline: null, roundsDone: 0, locked: new Set(), open: false, roundResolve: null };
  const need = Math.floor(G.duel.rounds / 2) + 1;

  const render = (extra, disabled = false) =>
    message.edit({ embeds: [matchEmbed(state, extra)], components: matchComponents(state, disabled), allowedMentions: { parse: [] } }).catch(() => {});

  const collector = message.createMessageComponentCollector({ componentType: ComponentType.Button, time: (G.duel.rounds * (G.duel.roundSeconds + 6) + 30) * 1000 });

  collector.on('collect', async (btn) => {
    try {
      const id = btn.customId;
      const uid = btn.user.id;
      const isPlayer = uid === m.p1 || uid === m.p2;

      if (id.startsWith('d_ans_')) {
        if (!isPlayer) return btn.reply({ content: '👀 Bạn đang xem trận — hãy dùng nút Dự đoán / Cổ vũ nhé.', flags: MessageFlags.Ephemeral });
        if (!state.open) return btn.reply({ content: '⏳ Vòng này đã kết thúc.', flags: MessageFlags.Ephemeral });
        if (state.locked.has(uid)) return btn.reply({ content: '🔒 Bạn đã trả lời sai vòng này.', flags: MessageFlags.Ephemeral });
        const pick = Number(id.split('_')[2]);
        if (pick === state.question.answer) {
          await btn.deferUpdate();
          return state.roundResolve?.({ winner: uid === m.p1 ? 0 : 1 });
        }
        state.locked.add(uid);
        await btn.reply({ content: '❌ Sai rồi, bạn bị khoá trong vòng này.', flags: MessageFlags.Ephemeral });
        if (state.locked.has(m.p1) && state.locked.has(m.p2)) state.roundResolve?.({ winner: null });
        return;
      }

      if (id === 'd_pred_1' || id === 'd_pred_2') {
        const pickId = id === 'd_pred_1' ? m.p1 : m.p2;
        if (state.roundsDone > 0) return btn.reply({ content: '🔒 Dự đoán đã đóng (câu 1 đã kết thúc).', flags: MessageFlags.Ephemeral });
        const r = gm.addPrediction(m.id, gid, uid, pickId);
        const msg = r.ok ? `🔮 Đã ghi dự đoán: <@${pickId}> thắng. (Miễn phí, không đặt coin.)`
          : r.reason === 'player' ? '❌ Người chơi không thể dự đoán trận của mình.'
          : r.reason === 'duplicate' ? 'ℹ️ Bạn đã dự đoán trận này rồi.' : '❌ Dự đoán đã đóng.';
        return btn.reply({ content: msg, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
      }

      if (id === 'd_cheer_fire' || id === 'd_cheer_clap') {
        const r = gm.addCheer(m.id, gid, uid, id === 'd_cheer_fire' ? '🔥' : '👏');
        return btn.reply({ content: r.ok ? '📣 Đã cổ vũ!' : '⏳ Chờ vài giây rồi cổ vũ tiếp nhé.', flags: MessageFlags.Ephemeral });
      }

    } catch (err) {
      console.error('⚠️  Lỗi duel button:', err);
    }
  });

  try {
    for (let r = 0; r < questions.length; r++) {
      state.round = r + 1;
      state.question = questions[r];
      state.locked = new Set();
      state.deadline = Date.now() + G.duel.roundSeconds * 1000;
      let timer;
      const resultPromise = new Promise((resolve) => {
        state.roundResolve = resolve;
        timer = setTimeout(() => resolve({ winner: null, timeout: true }), G.duel.roundSeconds * 1000);
      });
      state.open = true;
      await render();
      const result = await resultPromise;
      clearTimeout(timer);
      state.open = false;
      state.roundResolve = null;
      state.roundsDone++;
      if (result.winner !== null) state.scores[result.winner]++;

      const q = state.question;
      const note = result.winner !== null
        ? `✅ <@${result.winner === 0 ? m.p1 : m.p2}> trả lời đúng: **${q.opts[q.answer].text}**`
        : `⌛ Không ai ghi điểm. Đáp án: **${q.opts[q.answer].text}**`;
      state.deadline = null;
      await render({ note });

      const remaining = questions.length - (r + 1);
      if (state.scores[0] >= need || state.scores[1] >= need || state.scores[0] + remaining < state.scores[1] || state.scores[1] + remaining < state.scores[0]) break;
      await new Promise((res) => setTimeout(res, 3500));
    }
  } catch (err) {
    console.error('❌ Duel lỗi, huỷ trận:', err);
    gm.abortMatch(m.id);
    collector.stop();
    return message.edit({ content: '⚠️ Trận bị huỷ do lỗi, không ai được thưởng.', components: [] }).catch(() => {});
  }

  collector.stop();
  const fin = gm.finishDuel(m.id, state.scores[0], state.scores[1]);
  if (!fin) return;

  const winnerLine = fin.winnerId ? `🏆 Người thắng: <@${fin.winnerId}>` : '🤝 Hoà!';
  const rewardLine = fin.pairLimited
    ? 'ℹ️ Cặp đấu này đã đạt giới hạn thưởng trong ngày — không có coin thưởng.'
    : `🎁 Thưởng hệ thống: <@${m.p1}> +${fmt(fin.rewards[m.p1])} · <@${m.p2}> +${fmt(fin.rewards[m.p2])} ${gzw.currency.emoji}`;
  const stats = gm.spectatorStats(m.id);
  const done = matchEmbed(state).setTitle(`⚔️ Duel #${m.id} — kết thúc`)
    .setColor(fin.winnerId ? 0x57f287 : 0xfee75c)
    .addFields({ name: 'Kết quả', value: `${winnerLine}\n${rewardLine}\n🔮 Dự đoán đúng: **${fin.correctUsers.length}** người · 📣 ${stats.cheers} cổ vũ` });
  await message.edit({ embeds: [done], components: [], allowedMentions: { parse: [] } }).catch(() => {});

  // Thành tích tự động (người chơi + người dự đoán đúng)
  for (const uid of new Set([m.p1, m.p2, ...fin.correctUsers.slice(0, 25)])) {
    const earned = await checkAutoAchievements(interaction.guild, uid).catch(() => []);
    for (const a of earned) flashNotice(message.channel, `🏅 <@${uid}> đạt thành tích **${a.name}**${a.reward ? ` · +${a.reward} ${gzw.currency.emoji}` : ''}`, 15000);
  }
}

async function duel(interaction) {
  const gid = interaction.guild.id, challenger = interaction.user, target = interaction.options.getUser('doi-thu');
  const blocked = safety.gate(gid, challenger.id, 'games', true);
  if (blocked) return interaction.reply({ content: blocked, flags: MessageFlags.Ephemeral });
  if (target.bot || target.id === challenger.id) return interaction.reply({ content: '❌ Hãy thách đấu một thành viên khác (không phải bot hay chính bạn).', flags: MessageFlags.Ephemeral });
  if (safety.gate(gid, target.id, 'games', true)) return interaction.reply({ content: '🌙 Đối thủ đang tạm dừng tham gia game.', flags: MessageFlags.Ephemeral });
  if (gm.isInActiveMatch(gid, challenger.id) || gm.isInActiveMatch(gid, target.id)) return interaction.reply({ content: '❌ Một trong hai người đang trong trận khác.', flags: MessageFlags.Ephemeral });
  const wait = (duelCooldown.get(challenger.id) ?? 0) + G.duel.cooldownSeconds * 1000 - Date.now();
  if (wait > 0) return interaction.reply({ content: `⏳ Chờ **${Math.ceil(wait / 1000)}s** nữa để thách đấu tiếp.`, flags: MessageFlags.Ephemeral });
  duelCooldown.set(challenger.id, Date.now());

  const invite = new EmbedBuilder().setColor(gzw.brandColor).setTitle('⚔️ Thách đấu Quiz')
    .setDescription(`${challenger} thách đấu ${target}!\n${G.duel.rounds} câu hỏi, ai trả lời đúng trước được điểm. **Không cược coin.**\nThưởng hệ thống: thắng +${G.duel.winnerReward}, thua +${G.duel.loserReward} ${gzw.currency.emoji} (có trần mỗi ngày).`);
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('duel_accept').setLabel('Chấp nhận').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('duel_decline').setLabel('Từ chối').setStyle(ButtonStyle.Danger)
  );
  await interaction.reply({ content: `${target}`, embeds: [invite], components: [row], allowedMentions: { users: [target.id] } });
  const message = await interaction.fetchReply();

  const collector = message.createMessageComponentCollector({
    componentType: ComponentType.Button, time: G.duel.acceptSeconds * 1000,
    filter: (i) => i.user.id === target.id || i.user.id === challenger.id
  });
  let started = false;
  collector.on('collect', async (btn) => {
    if (btn.customId === 'duel_decline' || (btn.customId === 'duel_accept' && btn.user.id === challenger.id)) {
      collector.stop('declined');
      return btn.update({ content: btn.user.id === challenger.id ? '🚫 Người thách đấu đã huỷ.' : '🚫 Lời thách đấu bị từ chối.', embeds: [], components: [] });
    }
    if (btn.customId !== 'duel_accept' || started) return;
    if (safety.gate(gid, challenger.id, 'games', true) || safety.gate(gid, target.id, 'games', true) ||
        gm.isInActiveMatch(gid, challenger.id) || gm.isInActiveMatch(gid, target.id)) {
      collector.stop('invalid');
      return btn.update({ content: '❌ Không thể bắt đầu trận lúc này.', embeds: [], components: [] });
    }
    started = true;
    collector.stop('accepted');
    const matchId = gm.createMatch(gid, interaction.channel.id, 'duel', challenger.id, target.id);
    await btn.update({ content: '', embeds: [new EmbedBuilder().setColor(gzw.brandColor).setDescription('⚔️ Chuẩn bị…')], components: [] });
    gm.setMatchMessage(matchId, message.id);
    const m = gm.getMatch(matchId);
    runDuel(interaction, message, m)
      .catch((err) => { console.error('❌ runDuel:', err); gm.abortMatch(matchId); });
  });
  collector.on('end', (_c, reason) => {
    if (!started && reason === 'time') interaction.editReply({ content: '⌛ Hết thời gian, lời thách đấu hết hạn.', embeds: [], components: [] }).catch(() => {});
  });
}

/* ======================= Xem trận / luật / lịch sử ======================= */
async function watch(interaction) {
  const list = gm.activeMatches(interaction.guild.id);
  const e = new EmbedBuilder().setColor(gzw.brandColor).setTitle('👀 Trận đang diễn ra');
  if (!list.length) e.setDescription('Hiện không có trận nào. Dùng `/games duel` để tạo trận!');
  else e.setDescription(list.map((m) => `**#${m.id}** · <@${m.p1}> vs <@${m.p2}> · [Xem trận](${matchLink(m)})`).join('\n'))
    .setFooter({ text: 'Trong trận: dự đoán miễn phí, cổ vũ, hoặc tặng coin cho người chơi' });
  await interaction.reply({ embeds: [e], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
}

async function rules(interaction) {
  const e = new EmbedBuilder().setColor(gzw.brandColor).setTitle('📜 Luật Game Hub').setDescription([
    '• **Không cược coin.** Chơi miễn phí; coin chỉ là thưởng từ hệ thống.',
    `• Quiz solo: +${G.soloReward} coin/lần đúng, chờ ${G.soloCooldownSeconds}s, trần ${G.soloDailyCap} coin/ngày.`,
    `• Duel ${G.duel.rounds} câu: thắng +${G.duel.winnerReward}, thua/hoà +${G.duel.loserReward}; trần ${G.duel.dailyRewardCap} coin/ngày; cùng một cặp chỉ được thưởng ${G.duel.pairRewardedPerDay} trận/ngày.`,
    '• Khán giả: dự đoán **miễn phí** (không đặt coin, chỉ tính thành tích Oracle Wolf), cổ vũ, hoặc tặng coin ảo từ ví của bạn.',
    '• Quà tặng không ảnh hưởng kết quả trận.',
    '• Muốn nghỉ: `/coin pause`. Admin có thể tạm dừng game khi phát hiện gian lận.'
  ].join('\n'));
  await interaction.reply({ embeds: [e], flags: MessageFlags.Ephemeral });
}

async function history(interaction) {
  const rows = gm.matchHistory(interaction.guild.id, interaction.user.id, 10);
  const e = new EmbedBuilder().setColor(gzw.brandColor).setTitle('📚 Lịch sử trận của bạn');
  e.setDescription(rows.length ? rows.map((m) => {
    const me = m.p1 === interaction.user.id ? 1 : 2;
    const res = !m.winnerId ? '🤝 Hoà' : m.winnerId === interaction.user.id ? '🏆 Thắng' : '❌ Thua';
    return `#${m.id} · ${res} · <@${m.p1}> ${m.score1}–${m.score2} <@${m.p2}> · <t:${Math.floor(m.endedAt / 1000)}:R>`;
  }).join('\n') : 'Bạn chưa có trận nào.');
  await interaction.reply({ embeds: [e], flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
}

module.exports = {
  group: 'GZW CORE',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('games')
    .setDescription('GZW Game Hub: Quiz, Duel, Bài Gâu Gâu, Mèo Chan, Tiến Lên, Mậu Binh & Cờ Tỷ Phú')
    .addSubcommand((s) => s.setName('play').setDescription('Quiz solo — trả lời đúng để nhận coin (miễn phí)'))
    .addSubcommand((s) => s.setName('duel').setDescription('Thách đấu quiz với thành viên khác (không cược)')
      .addUserOption((o) => o.setName('doi-thu').setDescription('Đối thủ').setRequired(true)))
    .addSubcommand((s) => s.setName('watch').setDescription('Xem các trận đang diễn ra'))
    .addSubcommand((s) => s.setName('rules').setDescription('Luật và giới hạn của Game Hub'))
    .addSubcommand((s) => s.setName('history').setDescription('Lịch sử trận của bạn'))
    .addSubcommand((s) => s.setName('baigaugau').setDescription('Mở bàn Bài Gâu Gâu (UNO GZW): đánh bài trùng màu trùng số, hết bài trước thắng'))
    .addSubcommand((s) => s.setName('meochan').setDescription('Mở bàn Mèo Chan: đánh bài mèo, đừng làm Đại Ca quạu quá 10!'))
    .addSubcommand((s) => s.setName('chocameo').setDescription('Mở phiên Chợ Cá Mèo: cùng úp lá cá, sạp đầy thì ôm cả sạp'))
    .addSubcommand((s) => s.setName('bangmeo').setDescription('Mở bàn Băng Mèo Phố: 2–6 người hợp sức xây băng mèo đánh trùm khu phố'))
    .addSubcommand((s) => s.setName('tienlen').setDescription('Mở bàn Tiến Lên GZW: Tiến Lên miền Nam 2–4 người'))
    .addSubcommand((s) => s.setName('maubinh').setDescription('Mở bàn Mậu Binh GZW: xếp 13 lá thành 3 chi so điểm 2–4 người'))
    .addSubcommand((s) => s.setName('xigau').setDescription('Mở bàn Xì Gâu (Xì Dách nhiều người 2–8 người)'))
    .addSubcommand((s) => s.setName('cotyphu').setDescription('Mở bàn Cờ Tỷ Phú GZW: du lịch Việt Nam, mua đất, xây Resort'))
    .addSubcommand((s) => s.setName('bxh').setDescription('Xem bảng xếp hạng Party Games & Minigame của server')
      .addStringOption((o) => o.setName('tro-choi').setDescription('Lọc theo trò chơi (bỏ trống = tổng hợp)').addChoices(
        { name: 'Tổng hợp tất cả', value: 'all' },
        { name: 'Bài Gâu Gâu', value: 'baigaugau' },
        { name: 'Mèo Chan', value: 'meochan' },
        { name: 'Chợ Cá Mèo', value: 'chocameo' },
        { name: 'Băng Mèo Phố', value: 'bangmeo' },
        { name: 'Tiến Lên GZW', value: 'tienlen' },
        { name: 'Mậu Binh GZW', value: 'maubinh' },
        { name: 'Xì Gâu', value: 'xigau' },
        { name: 'Cờ Tỷ Phú', value: 'cotyphu' }
      )))
    // ===== ĐỔ NGỌC – VUA ĐỔ THẠCH =====
    .addSubcommand((s) => s.setName('muaphoi').setDescription('💎 Đổ Ngọc: Mua phôi đá bằng Zeus Coin và chọn Rạch Nhẹ hoặc Bổ Mạnh!')
      .addStringOption((o) => o.setName('loai-da').setDescription('Chọn loại phôi đá muốn đổ thạch').setRequired(true)
        .addChoices(...Object.values(jadeCfg.STONES).map((st) => ({
          name: `${st.emoji} ${st.name} (${st.price.toLocaleString('vi-VN')} Coin)`,
          value: st.id
        })))))
    .addSubcommand((s) => s.setName('khongoc').setDescription('🎒 Xem số dư ví chung, kho phôi đá và lịch sử ngọc đã mở')
      .addUserOption((o) => o.setName('user').setDescription('Thành viên muốn xem (bỏ trống = bạn)')))
    .addSubcommand((s) => s.setName('topdothach').setDescription('🏆 Bảng xếp hạng Top 10 lãi ròng từ Đổ Ngọc – Vua Đổ Thạch'))
    .addSubcommand((s) => s.setName('admin-dothach').setDescription('(Quản trị) Bật/tắt Đổ Ngọc hoặc xem nhật ký giao dịch xu đối soát')
      .addBooleanOption((o) => o.setName('bat').setDescription('Bật (True) hoặc Tắt (False) trò chơi Đổ Ngọc'))
      .addBooleanOption((o) => o.setName('xem-log').setDescription('Xem 15 giao dịch biến động xu gần nhất để đối soát')))
    // ===== GZW GAMES EXPANSION (Connect 4, Tic-Tac-Toe, Wordle, Trivia Arena) =====
    .addSubcommand((s) => s.setName('connect4').setDescription('🔴🟡 Chơi Cờ Thả 4 (Connect 4) 7×6 đấu với Bot AI hoặc bạn bè nhận GZW Coin')
      .addUserOption((o) => o.setName('doi-thu').setDescription('Thách đấu người chơi khác (bỏ trống = đấu với GZW AI)')))
    .addSubcommand((s) => s.setName('tictactoe').setDescription('❌⭕ Chơi Cờ XO 3×3 (Tic-Tac-Toe) đấu với Bot AI hoặc bạn bè nhận GZW Coin')
      .addUserOption((o) => o.setName('doi-thu').setDescription('Thách đấu người chơi khác (bỏ trống = đấu với GZW AI)')))
    .addSubcommand((s) => s.setName('wordle').setDescription('🟩🟨⬛ Chơi GZW Wordle — đoán từ bí mật 5 chữ cái trong 6 lượt nhận +100 Coin')
      .addStringOption((o) => o.setName('ngon-ngu').setDescription('Ngôn ngữ từ bí mật').addChoices(
        { name: '🇬🇧 English (mặc định)', value: 'en' },
        { name: '🇻🇳 Tiếng Việt (không dấu)', value: 'vi' }
      )))
    .addSubcommand((s) => s.setName('trivia').setDescription('🧠 Đấu Trường Kiến Thức GZW Trivia theo chủ đề & độ khó nhận GZW Coin')
      .addStringOption((o) => o.setName('chu-de').setDescription('Chủ đề câu hỏi').addChoices(
        { name: '🌐 Tổng hợp tất cả', value: 'all' },
        { name: '💻 Công nghệ', value: 'tech' },
        { name: '🔬 Khoa học', value: 'science' },
        { name: '🏛️ Lịch sử & Địa lý', value: 'history' },
        { name: '🎮 Game & Văn hoá', value: 'gaming' },
        { name: '✨ Kiến thức chung', value: 'general' }
      ))
      .addStringOption((o) => o.setName('do-kho').setDescription('Độ khó câu hỏi').addChoices(
        { name: '🎲 Ngẫu nhiên', value: 'all' },
        { name: '🌱 Dễ (+40 Coin)', value: 'easy' },
        { name: '⚖️ Thường (+75 Coin)', value: 'normal' },
        { name: '🔥 Khó (+120 Coin)', value: 'hard' }
      )))
    // ===== GZW MINIGAMES & EXPLORATION HUB (20 MINIGAMES) =====
    .addSubcommandGroup((grp) => grp
      .setName('mini')
      .setDescription('🕹️ Kho 20 Minigame Tương Tác & Phiêu Lưu GZW nhận Zeus Coin!')
      .addSubcommand((s) => s.setName('2048').setDescription('🔢 Chơi GZW 2048 tương tác 4×4 bằng nút bấm nhận Zeus Coin'))
      .addSubcommand((s) => s.setName('minesweeper').setDescription('💣 Chơi Dò Mìn (Minesweeper) lưới ẩn nhận Zeus Coin')
        .addStringOption((o) => o.setName('do-kho').setDescription('Chọn độ khó').addChoices(
          { name: '🌱 Dễ (6×6 • 6 mìn)', value: 'easy' },
          { name: '⚖️ Thường (7×7 • 10 mìn)', value: 'medium' },
          { name: '🔥 Khó (8×8 • 14 mìn)', value: 'hard' }
        )))
      .addSubcommand((s) => s.setName('bingo').setDescription('🎱 Chơi GZW Bingo 5×5 rút bóng trực tiếp nhận thưởng lớn'))
      .addSubcommand((s) => s.setName('bombparty').setDescription('💣 Chơi BombParty: nối từ cực nhanh trước khi bom nổ!'))
      .addSubcommand((s) => s.setName('hangman').setDescription('🪢 Chơi Hangman: đoán chữ giải cứu trước khi hết 6 mạng'))
      .addSubcommand((s) => s.setName('guess').setDescription('🔍 Đoán Phim / Anime qua Emoji (Solo hoặc Đấu Trường Multiplayer)')
        .addStringOption((o) => o.setName('che-do').setDescription('Chế độ chơi').addChoices(
          { name: '🔍 Solo Play (1 vòng)', value: 'play' },
          { name: '🏁 Multiplayer Match (3 vòng đua tốc độ)', value: 'match' }
        )))
      .addSubcommand((s) => s.setName('album').setDescription('🎵 Đoán Album & Ca Sĩ âm nhạc nổi tiếng (V-Pop, US-UK, K-Pop)'))
      .addSubcommand((s) => s.setName('quiz').setDescription('🧠 Đấu Trường Quiz nhanh 3 câu hỏi nhận tới +450 Zeus Coin'))
      .addSubcommand((s) => s.setName('adventure-play').setDescription('🗺️ Chọn chơi 1 trong 12 Minigame Khám Phá & Phiêu Lưu GZW!')
        .addStringOption((o) => o.setName('tro-choi').setDescription('Chọn minigame phiêu lưu muốn chơi').setRequired(true)
          .addChoices(...miniHub.ADVENTURE_GAMES.map((g) => ({ name: g.name, value: g.id })))))
      .addSubcommand((s) => s.setName('crocodile').setDescription('🐊 Chơi Khám Răng Cá Sấu 12 răng — càng bấm sâu thưởng càng khủng!'))
      .addSubcommand((s) => s.setName('turbotac').setDescription('⚡ Chơi TurboTac 3×3 vô cực (chỉ giữ 3 quân, không bao giờ hòa!)')
        .addUserOption((o) => o.setName('doi-thu').setDescription('Thách đấu bạn bè (bỏ trống = đấu GZW AI)')))
      .addSubcommand((s) => s.setName('chance-dice').setDescription('🎲 Chơi Xúc Xắc May Rủi cược tới 1 Tỷ Zeus Coin (Đấu Dealer / Tài Xỉu / Số)')
        .addStringOption((o) => o.setName('cua').setDescription('Chọn cửa cược').addChoices(
          { name: '⚔️ Đấu điểm Dealer (x2)', value: 'duel' },
          { name: '📈 Tài 4–6 (x1.95)', value: 'high' },
          { name: '📉 Xỉu 1–3 (x1.95)', value: 'low' },
          { name: '⚀ Số 1 chính xác (x5)', value: '1' },
          { name: '⚁ Số 2 chính xác (x5)', value: '2' },
          { name: '⚂ Số 3 chính xác (x5)', value: '3' },
          { name: '⚃ Số 4 chính xác (x5)', value: '4' },
          { name: '⚄ Số 5 chính xác (x5)', value: '5' },
          { name: '⚅ Số 6 chính xác (x5)', value: '6' }
        ))
        .addIntegerOption((o) => o.setName('cuoc').setDescription('Số Zeus Coin cược (0 = chơi vui, tối đa 1 Tỷ)').setMinValue(0).setMaxValue(1000000000)))
      .addSubcommand((s) => s.setName('guess-number').setDescription('🔢 Chơi Đoán Số Bí Mật hoặc (Admin) cài đặt Kênh Đoán Số tự động')
        .addStringOption((o) => o.setName('che-do').setDescription('Chế độ chơi').addChoices(
          { name: '🎮 Chơi Solo ngay tại đây', value: 'solo' },
          { name: '📺 (Admin) Bật Kênh Đoán Số tự động', value: 'setup' },
          { name: '🔕 (Admin) Tắt Kênh Đoán Số tại kênh này', value: 'off' }
        ))
        .addIntegerOption((o) => o.setName('toi-da').setDescription('Số lớn nhất (mặc định 100)').setMinValue(10).setMaxValue(10000)))
      .addSubcommand((s) => s.setName('question').setDescription('❓ Đấu Trường Hỏi Đáp Chuyên Đề: Genshin Impact, Anime, Game & Khoa học')
        .addStringOption((o) => o.setName('chu-de').setDescription('Chọn chủ đề câu hỏi').addChoices(
          { name: '✨ Genshin Impact', value: 'genshin' },
          { name: '🎌 Anime & Manga', value: 'anime' },
          { name: '🎮 Thế Giới Game', value: 'gaming' },
          { name: '🔬 Khoa Học & Vũ Trụ', value: 'science' },
          { name: '🌐 Tổng hợp tất cả', value: 'all' },
          { name: '📚 Xem danh sách chủ đề', value: 'categories' }
        )))
      .addSubcommand((s) => s.setName('trivia-rank').setDescription('🏆 Xem Trivia Leaderboard, Trivia Rank cá nhân hoặc (Admin) Reset BXH')
        .addStringOption((o) => o.setName('hanh-dong').setDescription('Chọn chức năng').addChoices(
          { name: '🏆 Bảng Xếp Hạng Trivia Server', value: 'leaderboard' },
          { name: '🧠 Xem Hạng Trivia Cá Nhân', value: 'rank' },
          { name: '🧹 (Admin) Reset Bảng Xếp Hạng Trivia', value: 'reset' }
        ))
        .addUserOption((o) => o.setName('user').setDescription('Thành viên muốn xem hạng (khi chọn Xem Hạng)')))
      .addSubcommand((s) => s.setName('stats').setDescription('📊 Xem thống kê thành tích & Zeus Coin từ kho Minigames Hub')
        .addUserOption((o) => o.setName('user').setDescription('Thành viên muốn xem (bỏ trống = bạn)')))),

  async execute(interaction, client) {
    const group = interaction.options.getSubcommandGroup(false);
    if (group === 'mini') {
      return miniHub.handleMiniSubcommand(interaction, client);
    }
    const sub = interaction.options.getSubcommand();
    if (sub === 'play') return soloQuiz(interaction);
    if (sub === 'duel') return duel(interaction);
    if (sub === 'watch') return watch(interaction);
    if (sub === 'rules') return rules(interaction);
    if (sub === 'history') return history(interaction);
    if (sub === 'baigaugau') return party.runBaiGauGau(interaction, client);
    if (sub === 'meochan') return party.runMeoChan(interaction, client);
    if (sub === 'chocameo') return party.runChoCaMeo(interaction, client);
    if (sub === 'bangmeo') return party.runBangMeo(interaction, client);
    if (sub === 'tienlen') return party.runTienLen(interaction, client);
    if (sub === 'maubinh') return party.runMauBinh(interaction, client);
    if (sub === 'xigau') return party.runXiGau(interaction, client);
    if (sub === 'cotyphu') return party.runCoTyPhu(interaction, client);
    if (sub === 'connect4') return expUi.runConnect4(interaction, client);
    if (sub === 'tictactoe') return expUi.runTicTacToe(interaction, client);
    if (sub === 'wordle') return expUi.runWordle(interaction, client);
    if (sub === 'trivia') return expUi.runTrivia(interaction, client);
    if (sub === 'bxh') {
      const filter = interaction.options.getString('tro-choi') || 'all';
      const rows = party.getPartyLeaderboard(interaction.guildId, filter, 10);
      const medals = ['🥇', '🥈', '🥉'];
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: `${interaction.guild.name} • Bảng Xếp Hạng Party Games`,
          title: `🏆 Bảng Xếp Hạng Minigame (${filter === 'all' ? 'Tổng Hợp' : filter})`,
          description: rows.length
            ? rows.map((r, i) => `${medals[i] || `**#${i + 1}**`} <@${r.userId}> — **${r.points} PTS** (\`${r.wins}\` thắng / \`${r.played}\` ván)`).join('\n')
            : '*Chưa có dữ liệu xếp hạng Party Games trong server này.*'
        })],
        allowedMentions: { parse: [] }
      });
    }

    // ==================== ĐỔ NGỌC – VUA ĐỔ THẠCH ====================
    if (sub === 'muaphoi') {
      const stoneId = interaction.options.getString('loai-da', true);
      const res = await jade.buyStoneSession(interaction.guildId, interaction.user.id, stoneId);
      if (!res.ok) {
        return interaction.reply({ content: res.error, flags: MessageFlags.Ephemeral });
      }
      return interaction.reply(jade.buildCutSessionPayload(client, interaction.guild, res.session, res.stone, res.balanceAfter));
    }

    if (sub === 'khongoc') {
      const target = interaction.options.getUser('user') || interaction.user;
      const p = jade.getUserJadeProfile(interaction.guildId, target.id);
      const invText = p.invRows.length
        ? p.invRows.map((r) => {
            const st = jadeCfg.STONES[r.stoneId];
            return st ? `${st.emoji} **${st.name}** ×\`${r.qty}\`` : `\`${r.stoneId}\` ×${r.qty}`;
          }).join(' · ')
        : '*Không có phôi chưa cắt*';
      const histText = p.history.length
        ? p.history.map((h) => {
            const st = jadeCfg.STONES[h.stoneId];
            const out = jadeCfg.OUTCOMES[h.outcomeId];
            const sign = h.netProfit >= 0 ? '+' : '';
            return `${out?.emoji || '💎'} **${out?.name || h.outcomeId}** (${st?.name || h.stoneId}) · \`${sign}${fmt(h.netProfit)}\` · <t:${Math.floor(h.createdAt / 1000)}:R>`;
          }).join('\n')
        : '*Chưa có lịch sử đổ thạch — dùng `/games muaphoi` để bắt đầu!*';
      const netSign = p.stats.netProfit >= 0 ? '+' : '';

      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.primary,
          section: 'Đổ Ngọc • Kho Ngọc & Lịch Sử',
          title: `💎 Kho Ngọc — ${target.username}`,
          thumbnail: target.displayAvatarURL({ size: 256 }),
          fields: [
            { name: '👛 Ví Zeus Coin', value: `**${fmt(p.coins)}** ${gzw.currency.emoji}`, inline: true },
            { name: '⚒️ Tổng lượt đổ', value: `\`${p.stats.totalCuts}\` (👑 \`${p.stats.emperorHits}\` Đế Vương)`, inline: true },
            { name: '📈 Lãi ròng', value: `**${netSign}${fmt(p.stats.netProfit)}** ${gzw.currency.emoji}`, inline: true },
            { name: '🪨 Phôi đá trong kho', value: invText, inline: false },
            { name: '📜 10 Lần Đổ Ngọc Gần Nhất', value: histText.slice(0, 1000), inline: false }
          ]
        })],
        allowedMentions: { parse: [] }
      });
    }

    if (sub === 'topdothach') {
      const rows = jade.getTopJadeProfit(interaction.guildId, 10);
      const medals = ['🥇', '🥈', '🥉'];
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: GZW_COLORS.gold,
          section: `${interaction.guild.name} • Vua Đổ Thạch`,
          title: '🏆 Top 10 Lãi Ròng Đổ Ngọc',
          description: rows.length
            ? rows.map((r, i) => {
                const sign = r.netProfit >= 0 ? '+' : '';
                return `${medals[i] || `**#${i + 1}**`} <@${r.userId}> — **${sign}${fmt(r.netProfit)}** ${gzw.currency.emoji} (\`${r.totalCuts}\` lượt · 👑 \`${r.emperorHits}\`)`;
              }).join('\n')
            : '*Chưa có cao thủ nào tham gia Đổ Ngọc. Dùng `/games muaphoi` để lên bảng vàng!*'
        })],
        allowedMentions: { parse: [] }
      });
    }

    if (sub === 'admin-dothach') {
      const isAdmin = isSuper(interaction.user.id)
        || interaction.guild?.ownerId === interaction.user.id
        || interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
        || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
      if (!isAdmin) {
        return interaction.reply({ content: '❌ Chỉ Administrator / Bot Manager mới được dùng lệnh này!', flags: MessageFlags.Ephemeral });
      }

      const toggle = interaction.options.getBoolean('bat');
      const showLog = interaction.options.getBoolean('xem-log');
      const status = toggle !== null ? jade.setEnabled(interaction.guildId, toggle) : jade.isEnabled(interaction.guildId);

      const fields = [
        { name: 'Trạng thái trò chơi', value: status ? '🟢 Đang BẬT' : '🔴 Đang TẮT', inline: true }
      ];

      if (showLog) {
        const logs = walletAdapter.getTxLogs(interaction.guildId, 15);
        const logText = logs.length
          ? logs.map((l) => {
              const s = l.delta >= 0 ? '+' : '';
              return `\`#${l.id}\` <@${l.userId}> **${s}${fmt(l.delta)}** (\`${fmt(l.balanceBefore)}→${fmt(l.balanceAfter)}\`) · \`${l.action}\``;
            }).join('\n')
          : '*Chưa có giao dịch Đổ Ngọc nào.*';
        fields.push({ name: '🧾 15 Giao Dịch Đối Soát Gần Nhất', value: logText.slice(0, 1000), inline: false });
      }

      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: status ? GZW_COLORS.success : GZW_COLORS.warning,
          section: 'Admin • Quản Trị Đổ Ngọc',
          title: '⚙️ Bảng Điều Khiển Vua Đổ Thạch',
          fields
        })],
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] }
      });
    }
  }
};
