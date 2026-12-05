'use strict';

const {
  EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType
} = require('discord.js');
const db = require('../database/db');
const core = require('../config/core');

const INTENTS = [
  { name: 'Tình bạn', value: 'friendship' },
  { name: 'Hẹn hò', value: 'dating' },
  { name: 'Cả hai', value: 'both' }
];
const GENDERS = [
  { name: 'Nam', value: 'male' },
  { name: 'Nữ', value: 'female' },
  { name: 'Khác / Bảo mật', value: 'other' }
];
const PREFERENCES = [
  { name: 'Tất cả mọi người', value: 'all' },
  { name: 'Nam', value: 'male' },
  { name: 'Nữ', value: 'female' }
];

const intentLabels = Object.fromEntries(INTENTS.map((i) => [i.value, i.name]));
const genderLabels = Object.fromEntries(GENDERS.map((g) => [g.value, g.name]));
const prefLabels = Object.fromEntries(PREFERENCES.map((p) => [p.value, p.name]));

const CONFESSION_TOPICS = {
  general: { name: '💭 Tâm sự', color: 0x8b5cf6 },
  love: { name: '💘 Tình cảm', color: 0xec4899 },
  study_work: { name: '🎓 Học tập & Công việc', color: 0x3b82f6 },
  funny: { name: '😂 Hài hước', color: 0xf59e0b },
  question: { name: '❓ Hỏi đáp', color: 0x10b981 }
};

function getSocialSettings(guildId) {
  return db.prepare('SELECT confessionChannelId, tinderChannelId, feedbackChannelId FROM social_settings WHERE guildId = ?').get(guildId) || null;
}

async function resolveConfessionChannel(guild) {
  const settings = getSocialSettings(guild.id);
  const channelId = settings?.confessionChannelId;
  const fallbackName = core.community.confessionChannelName;
  const channel = channelId
    ? await guild.channels.fetch(channelId).catch(() => null)
    : guild.channels.cache.find((item) => item.name === fallbackName && item.isTextBased());
  return channel?.isTextBased() ? channel : null;
}

function buildConfessionEmbed(row) {
  const topicMeta = CONFESSION_TOPICS[row.topic] || CONFESSION_TOPICS.general;
  const embed = new EmbedBuilder()
    .setColor(topicMeta.color)
    .setAuthor({ name: `${topicMeta.name} • Confession #${row.seq}` })
    .setDescription(row.content)
    .setFooter({
      text: row.authorTag
        ? `Gửi bởi ${row.authorTag} • Bấm nút bên dưới để tương tác`
        : 'Ẩn danh hoàn toàn • Bấm nút bên dưới để đồng cảm hoặc trả lời ẩn danh'
    })
    .setTimestamp(row.createdAt);
  return embed;
}

function buildConfessionComponents(row) {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`confession:like:${row.id}`)
        .setLabel(`Đồng cảm (${row.likesCount || 0})`)
        .setEmoji('❤️')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`confession:reply:${row.id}`)
        .setLabel(`Trả lời ẩn danh (${row.repliesCount || 0})`)
        .setEmoji('💬')
        .setStyle(ButtonStyle.Primary)
    )
  ];
}

async function postConfession(guild, { content, topic = 'general', anonymous = true, authorUser = null, imageUrl = null }) {
  const channel = await resolveConfessionChannel(guild);
  if (!channel) return { error: 'NO_CHANNEL' };

  const cleanTopic = CONFESSION_TOPICS[topic] ? topic : 'general';
  const now = Date.now();
  const row = db.transaction(() => {
    const maxSeq = db.prepare('SELECT MAX(seq) AS m FROM confessions WHERE guildId = ?').get(guild.id)?.m || 0;
    const seq = maxSeq + 1;
    const authorTag = anonymous || !authorUser ? null : (authorUser.username || authorUser.tag);
    const info = db.prepare(`
      INSERT INTO confessions (guildId, seq, topic, content, authorTag, channelId, createdAt)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(guild.id, seq, cleanTopic, content.trim(), authorTag, channel.id, now);
    return db.prepare('SELECT * FROM confessions WHERE id = ?').get(info.lastInsertRowid);
  })();

  const embed = buildConfessionEmbed(row);
  if (imageUrl) embed.setImage(imageUrl);

  const sent = await channel.send({
    embeds: [embed],
    components: buildConfessionComponents(row),
    allowedMentions: { parse: [] }
  });
  db.prepare('UPDATE confessions SET messageId = ? WHERE id = ?').run(sent.id, row.id);
  return { confession: db.prepare('SELECT * FROM confessions WHERE id = ?').get(row.id), channel, message: sent };
}

function toggleConfessionLike(confessionId, userId) {
  return db.transaction(() => {
    const row = db.prepare('SELECT * FROM confessions WHERE id = ?').get(confessionId);
    if (!row) return null;
    const existed = db.prepare('SELECT 1 FROM confession_likes WHERE confessionId = ? AND userId = ?').get(confessionId, userId);
    if (existed) {
      db.prepare('DELETE FROM confession_likes WHERE confessionId = ? AND userId = ?').run(confessionId, userId);
    } else {
      db.prepare('INSERT INTO confession_likes (confessionId, userId, createdAt) VALUES (?, ?, ?)').run(confessionId, userId, Date.now());
    }
    const count = db.prepare('SELECT COUNT(*) AS n FROM confession_likes WHERE confessionId = ?').get(confessionId).n;
    db.prepare('UPDATE confessions SET likesCount = ? WHERE id = ?').run(count, confessionId);
    return { liked: !existed, confession: db.prepare('SELECT * FROM confessions WHERE id = ?').get(confessionId) };
  })();
}

async function postConfessionReply(guild, confessionOrSeq, replyContent, { bySeq = false } = {}) {
  const row = bySeq
    ? db.prepare('SELECT * FROM confessions WHERE guildId = ? AND seq = ?').get(guild.id, confessionOrSeq)
    : db.prepare('SELECT * FROM confessions WHERE id = ? AND guildId = ?').get(confessionOrSeq, guild.id);
  if (!row) return { error: 'NOT_FOUND' };

  const channel = await guild.channels.fetch(row.channelId).catch(() => null);
  const msg = channel?.messages && row.messageId
    ? await channel.messages.fetch(row.messageId).catch(() => null)
    : null;
  if (!channel || !msg) return { error: 'MESSAGE_MISSING' };

  let thread = row.threadId ? await guild.channels.fetch(row.threadId).catch(() => null) : null;
  if (!thread && msg.startThread) {
    thread = await msg.startThread({
      name: `💬 Thảo luận Confession #${row.seq}`.slice(0, 100),
      autoArchiveDuration: 1440
    }).catch(() => null);
    if (thread) db.prepare('UPDATE confessions SET threadId = ? WHERE id = ?').run(thread.id, row.id);
  }

  const nextReplyNum = (row.repliesCount || 0) + 1;
  const replyEmbed = new EmbedBuilder()
    .setColor(0x64748b)
    .setAuthor({ name: `💬 Phản hồi ẩn danh #${nextReplyNum} (Confession #${row.seq})` })
    .setDescription(replyContent.trim().slice(0, 1500))
    .setTimestamp();

  if (thread?.send) {
    await thread.send({ embeds: [replyEmbed], allowedMentions: { parse: [] } });
  } else {
    await msg.reply({ embeds: [replyEmbed], allowedMentions: { parse: [] } });
  }

  db.prepare('UPDATE confessions SET repliesCount = repliesCount + 1 WHERE id = ?').run(row.id);
  const updated = db.prepare('SELECT * FROM confessions WHERE id = ?').get(row.id);
  await msg.edit({ components: buildConfessionComponents(updated) }).catch(() => {});
  return { confession: updated, threadId: thread?.id || null };
}

function getConfessionStats(guildId) {
  const summary = db.prepare(`
    SELECT COUNT(*) AS total, COALESCE(SUM(likesCount), 0) AS likes, COALESCE(SUM(repliesCount), 0) AS replies
    FROM confessions WHERE guildId = ?
  `).get(guildId);
  const top = db.prepare('SELECT * FROM confessions WHERE guildId = ? ORDER BY likesCount DESC, repliesCount DESC, id DESC LIMIT 1').get(guildId);
  const byTopic = db.prepare('SELECT topic, COUNT(*) AS n FROM confessions WHERE guildId = ? GROUP BY topic ORDER BY n DESC').all(guildId);
  return { ...summary, top, byTopic };
}

/* ================= Tinder / Ghép đôi 18+ ================= */

function upsertDatingProfile(guildId, userId, { age, bio, lookingFor, gender = 'other', preference = 'all', interests = '', nickname = null }) {
  const now = Date.now();
  const cleanInterests = String(interests || '')
    .split(/[,;|]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 8)
    .join(', ');
  const cleanNick = nickname ? String(nickname).trim().slice(0, 40) : null;

  db.prepare(`
    INSERT INTO dating_profiles (guildId, userId, age, bio, lookingFor, gender, preference, interests, nickname, enabled, consentedAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    ON CONFLICT(guildId, userId) DO UPDATE SET
      age = excluded.age,
      bio = excluded.bio,
      lookingFor = excluded.lookingFor,
      gender = excluded.gender,
      preference = excluded.preference,
      interests = excluded.interests,
      nickname = excluded.nickname,
      enabled = 1,
      consentedAt = excluded.consentedAt,
      updatedAt = excluded.updatedAt
  `).run(guildId, userId, age, bio.trim(), lookingFor, gender, preference, cleanInterests, cleanNick, now, now);

  return db.prepare('SELECT * FROM dating_profiles WHERE guildId = ? AND userId = ?').get(guildId, userId);
}

function computeCompatibility(viewer, target) {
  let score = 68;
  if (viewer && target) {
    if (viewer.lookingFor === target.lookingFor || viewer.lookingFor === 'both' || target.lookingFor === 'both') {
      score += 10;
    }
    const ageDiff = Math.abs((viewer.age || 18) - (target.age || 18));
    if (ageDiff <= 3) score += 8;
    else if (ageDiff <= 6) score += 4;

    const a = new Set(String(viewer.interests || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean));
    const b = String(target.interests || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
    let shared = 0;
    for (const item of b) if (a.has(item)) shared++;
    score += Math.min(13, shared * 5);
  }
  return Math.min(99, score);
}

function nextProfile(guildId, userId) {
  const viewer = db.prepare('SELECT * FROM dating_profiles WHERE guildId = ? AND userId = ?').get(guildId, userId);
  const viewerPref = viewer?.preference || 'all';
  const viewerGender = viewer?.gender || 'other';

  return db.prepare(`
    SELECT profile.*,
      EXISTS (
        SELECT 1 FROM dating_swipes incoming
        WHERE incoming.guildId = profile.guildId AND incoming.fromUserId = profile.userId AND incoming.toUserId = ? AND incoming.action = 'like'
      ) AS likedViewer
    FROM dating_profiles AS profile
    WHERE profile.guildId = ?
      AND profile.enabled = 1
      AND profile.age >= 18
      AND profile.userId != ?
      AND (? = 'all' OR profile.gender = ?)
      AND (profile.preference = 'all' OR profile.preference = ?)
      AND NOT EXISTS (
        SELECT 1 FROM dating_swipes AS swipe
        WHERE swipe.guildId = profile.guildId AND swipe.fromUserId = ? AND swipe.toUserId = profile.userId
      )
    ORDER BY likedViewer DESC, RANDOM()
    LIMIT 1
  `).get(userId, guildId, userId, viewerPref, viewerPref, viewerGender, userId);
}

function likesReceivedCount(guildId, userId) {
  return db.prepare("SELECT COUNT(*) AS n FROM dating_swipes WHERE guildId = ? AND toUserId = ? AND action = 'like'").get(guildId, userId).n;
}

function profileEmbed(profile, user, { viewerProfile = null } = {}) {
  const displayName = profile.nickname || user.globalName || user.username;
  const likes = likesReceivedCount(profile.guildId, profile.userId);
  const compat = viewerProfile ? computeCompatibility(viewerProfile, profile) : null;

  const embed = new EmbedBuilder()
    .setColor(0xec4899)
    .setTitle(`💘 ${displayName}, ${profile.age}`)
    .setDescription(profile.bio)
    .addFields(
      { name: 'Giới tính', value: genderLabels[profile.gender] || 'Khác', inline: true },
      { name: 'Đang tìm', value: intentLabels[profile.lookingFor] || 'Cả hai', inline: true },
      { name: 'Lượt thích', value: `💖 ${likes}`, inline: true }
    );

  if (compat !== null) {
    embed.addFields({ name: '💞 Độ hợp gu', value: `**${compat}%**`, inline: true });
  }
  if (profile.interests) {
    embed.addFields({
      name: '✨ Sở thích',
      value: profile.interests.split(',').map((s) => `\`${s.trim()}\``).join(' · '),
      inline: false
    });
  }
  if (user.displayAvatarURL) embed.setThumbnail(user.displayAvatarURL({ size: 256 }));
  embed.setFooter({ text: 'Hồ sơ tự nguyện 18+ • Tuổi chỉ là tự xác nhận' });
  return embed;
}

async function browsePayload(interaction, client) {
  const viewer = db.prepare('SELECT * FROM dating_profiles WHERE guildId = ? AND userId = ?').get(interaction.guildId, interaction.user.id);
  const profile = nextProfile(interaction.guildId, interaction.user.id);
  if (!profile) {
    return {
      content: 'Chưa có hồ sơ mới phù hợp để xem. Dùng `/tinder reset-passes` nếu bạn muốn xem lại các hồ sơ đã bỏ qua!',
      embeds: [],
      components: []
    };
  }

  const user = await client.users.fetch(profile.userId).catch(() => null);
  if (!user) return { content: 'Không thể tải hồ sơ này. Hãy thử lại sau.', embeds: [], components: [] };

  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`dating:like:${profile.userId}`).setLabel('Thích').setEmoji('💚').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`dating:superlike:${profile.userId}`).setLabel('Super Like').setEmoji('⭐').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`dating:pass:${profile.userId}`).setLabel('Bỏ qua').setEmoji('➡️').setStyle(ButtonStyle.Secondary)
  );
  return { embeds: [profileEmbed(profile, user, { viewerProfile: viewer })], components: [buttons] };
}

function queueRandomMatch(guildId, userId) {
  const now = Date.now();
  return db.transaction(() => {
    db.prepare('DELETE FROM dating_match_queue WHERE guildId = ? AND queuedAt < ?').run(guildId, now - 30 * 60000);
    const queued = db.prepare('SELECT 1 FROM dating_match_queue WHERE guildId = ? AND userId = ?').get(guildId, userId);
    if (queued) {
      db.prepare('DELETE FROM dating_match_queue WHERE guildId = ? AND userId = ?').run(guildId, userId);
      return { state: 'cancelled' };
    }

    const candidate = db.prepare(`SELECT queue.userId FROM dating_match_queue AS queue
      JOIN dating_profiles AS profile ON profile.guildId = queue.guildId AND profile.userId = queue.userId
      WHERE queue.guildId = ? AND queue.userId != ? AND profile.enabled = 1 AND profile.age >= 18
      ORDER BY RANDOM() LIMIT 1`).get(guildId, userId);
    if (!candidate) {
      db.prepare('INSERT INTO dating_match_queue (guildId, userId, queuedAt) VALUES (?, ?, ?)').run(guildId, userId, now);
      return { state: 'queued' };
    }

    db.prepare('DELETE FROM dating_match_queue WHERE guildId = ? AND userId IN (?, ?)').run(guildId, userId, candidate.userId);
    const [userA, userB] = [userId, candidate.userId].sort();
    db.prepare('INSERT OR IGNORE INTO dating_matches (guildId, userA, userB, createdAt) VALUES (?, ?, ?, ?)').run(guildId, userA, userB, now);
    return { state: 'matched', otherUserId: candidate.userId };
  })();
}

async function createMatchChat(guildId, userId, otherUserId, client) {
  const [userA, userB] = [userId, otherUserId].sort();
  const matched = db.prepare('SELECT 1 FROM dating_matches WHERE guildId = ? AND userA = ? AND userB = ?').get(guildId, userA, userB);
  if (!matched) return { error: 'Chỉ có thể mở chat sau khi hai bạn đã match.' };

  const existing = db.prepare('SELECT * FROM dating_match_chats WHERE guildId = ? AND userA = ? AND userB = ?').get(guildId, userA, userB);
  if (existing?.status === 'active' && existing.threadId) {
    const thread = await client.channels.fetch(existing.threadId).catch(() => null);
    if (thread?.isThread()) return { threadId: thread.id };
    db.prepare("UPDATE dating_match_chats SET status = 'failed', updatedAt = ? WHERE guildId = ? AND userA = ? AND userB = ?")
      .run(Date.now(), guildId, userA, userB);
  }
  if (existing?.status === 'creating' && existing.updatedAt > Date.now() - 5 * 60000) {
    return { error: 'Bot đang tạo chat riêng cho hai bạn, hãy thử lại sau ít phút.' };
  }

  const now = Date.now();
  db.prepare(`INSERT INTO dating_match_chats (guildId, userA, userB, status, createdAt, updatedAt)
    VALUES (?, ?, ?, 'creating', ?, ?)
    ON CONFLICT (guildId, userA, userB) DO UPDATE SET threadId = NULL, status = 'creating', updatedAt = excluded.updatedAt`)
    .run(guildId, userA, userB, now, now);

  let thread;
  try {
    const guild = await client.guilds.fetch(guildId);
    const settings = getSocialSettings(guildId);
    const channel = settings
      ? guild.channels.cache.get(settings.tinderChannelId) || await guild.channels.fetch(settings.tinderChannelId).catch(() => null)
      : null;
    if (!channel?.threads) throw new Error('Kênh Tinder chưa được cấu hình hoặc không hỗ trợ private thread');
    thread = await channel.threads.create({
      name: `match-${userA.slice(-4)}-${userB.slice(-4)}`,
      type: ChannelType.PrivateThread,
      autoArchiveDuration: 1440,
      invitable: false,
      reason: 'Tạo chat riêng sau khi ghép đôi tự nguyện'
    });
    await thread.members.add(userA);
    await thread.members.add(userB);
    await thread.send({ content: '💚 Hai bạn đã được ghép đôi và có thể trò chuyện tại đây.', allowedMentions: { parse: [] } });
    db.prepare("UPDATE dating_match_chats SET threadId = ?, status = 'active', updatedAt = ? WHERE guildId = ? AND userA = ? AND userB = ?")
      .run(thread.id, Date.now(), guildId, userA, userB);
    return { threadId: thread.id };
  } catch (error) {
    if (thread) await thread.delete('Không thể hoàn tất chat sau ghép đôi').catch(() => {});
    db.prepare("UPDATE dating_match_chats SET status = 'failed', updatedAt = ? WHERE guildId = ? AND userA = ? AND userB = ?")
      .run(Date.now(), guildId, userA, userB);
    console.error('Không thể tạo chat sau ghép đôi:', error.message);
    return { error: 'Không tạo được private chat. Bot cần quyền Create Private Threads, Manage Threads và Send Messages in Threads.' };
  }
}

function chatLinkRow(guildId, threadId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setLabel('Mở chat riêng').setEmoji('💬').setStyle(ButtonStyle.Link)
      .setURL(`https://discord.com/channels/${guildId}/${threadId}`)
  );
}

function listMatches(guildId, userId) {
  return db.prepare(`
    SELECT m.*, c.threadId, c.status AS chatStatus
    FROM dating_matches m
    LEFT JOIN dating_match_chats c
      ON c.guildId = m.guildId AND c.userA = m.userA AND c.userB = m.userB
    WHERE m.guildId = ? AND (m.userA = ? OR m.userB = ?)
    ORDER BY m.createdAt DESC
    LIMIT 20
  `).all(guildId, userId, userId).map((r) => ({
    otherUserId: r.userA === userId ? r.userB : r.userA,
    createdAt: r.createdAt,
    threadId: r.chatStatus === 'active' ? r.threadId : null
  }));
}

function listIncomingLikeHints(guildId, userId) {
  return db.prepare(`
    SELECT s.isSuper, s.createdAt, p.age, p.gender, p.interests
    FROM dating_swipes s
    JOIN dating_profiles p ON p.guildId = s.guildId AND p.userId = s.fromUserId
    WHERE s.guildId = ? AND s.toUserId = ? AND s.action = 'like'
      AND NOT EXISTS (
        SELECT 1 FROM dating_matches m
        WHERE m.guildId = s.guildId
          AND ((m.userA = s.fromUserId AND m.userB = s.toUserId) OR (m.userA = s.toUserId AND m.userB = s.fromUserId))
      )
    ORDER BY s.isSuper DESC, s.createdAt DESC
    LIMIT 10
  `).all(guildId, userId);
}

function resetPasses(guildId, userId) {
  return db.prepare("DELETE FROM dating_swipes WHERE guildId = ? AND fromUserId = ? AND action = 'pass'").run(guildId, userId).changes;
}

function pauseProfile(guildId, userId) {
  db.prepare('DELETE FROM dating_match_queue WHERE guildId = ? AND userId = ?').run(guildId, userId);
  return db.prepare('UPDATE dating_profiles SET enabled = 0, updatedAt = ? WHERE guildId = ? AND userId = ?')
    .run(Date.now(), guildId, userId).changes;
}

function eraseProfile(guildId, userId) {
  return db.transaction(() => {
    db.prepare('DELETE FROM dating_match_queue WHERE guildId = ? AND userId = ?').run(guildId, userId);
    db.prepare('DELETE FROM dating_match_chats WHERE guildId = ? AND (userA = ? OR userB = ?)').run(guildId, userId, userId);
    db.prepare('DELETE FROM dating_swipes WHERE guildId = ? AND (fromUserId = ? OR toUserId = ?)').run(guildId, userId, userId);
    db.prepare('DELETE FROM dating_matches WHERE guildId = ? AND (userA = ? OR userB = ?)').run(guildId, userId, userId);
    return db.prepare('DELETE FROM dating_profiles WHERE guildId = ? AND userId = ?').run(guildId, userId).changes;
  })();
}

module.exports = {
  INTENTS,
  GENDERS,
  PREFERENCES,
  intentLabels,
  genderLabels,
  prefLabels,
  CONFESSION_TOPICS,
  getSocialSettings,
  resolveConfessionChannel,
  buildConfessionEmbed,
  buildConfessionComponents,
  postConfession,
  toggleConfessionLike,
  postConfessionReply,
  getConfessionStats,
  upsertDatingProfile,
  computeCompatibility,
  nextProfile,
  likesReceivedCount,
  profileEmbed,
  browsePayload,
  queueRandomMatch,
  createMatchChat,
  chatLinkRow,
  listMatches,
  listIncomingLikeHints,
  resetPasses,
  pauseProfile,
  eraseProfile
};
