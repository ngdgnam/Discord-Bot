'use strict';

const {
  EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, AttachmentBuilder,
  ContainerBuilder, SectionBuilder, TextDisplayBuilder, ThumbnailBuilder,
  MediaGalleryBuilder, MediaGalleryItemBuilder, SeparatorBuilder, SeparatorSpacingSize,
  StringSelectMenuBuilder, MessageFlags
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

const MAX_DATING_PHOTOS = 3;
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

function isValidImageUrl(raw) {
  try {
    const cleaned = String(raw || '').trim();
    if (!cleaned || cleaned.length > 500) return false;
    const u = new URL(cleaned);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function getDatingPhotos(guildId, userId) {
  return db.prepare(
    'SELECT id, guildId, userId, url, mimeType, fileName, imageData, caption, sortOrder, createdAt FROM dating_photos WHERE guildId = ? AND userId = ? ORDER BY sortOrder ASC, id ASC LIMIT 3'
  ).all(guildId, userId);
}

function addDatingPhoto(guildId, userId, { url = null, imageData = null, mimeType = null, fileName = null, caption = '' } = {}) {
  const existing = getDatingPhotos(guildId, userId);
  if (existing.length >= MAX_DATING_PHOTOS) {
    return { error: 'LIMIT', max: MAX_DATING_PHOTOS };
  }
  if (!imageData && !isValidImageUrl(url)) {
    return { error: 'INVALID_IMAGE' };
  }
  const cleanCaption = String(caption || '').trim().slice(0, 100);
  const nextOrder = existing.length ? Math.max(...existing.map((p) => p.sortOrder || 0)) + 1 : 0;
  const info = db.prepare(`
    INSERT INTO dating_photos (guildId, userId, url, mimeType, fileName, imageData, caption, sortOrder, createdAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    guildId,
    userId,
    imageData ? null : String(url).trim(),
    mimeType || null,
    fileName ? String(fileName).slice(0, 80) : null,
    imageData || null,
    cleanCaption,
    nextOrder,
    Date.now()
  );
  const photos = getDatingPhotos(guildId, userId);
  return { ok: true, id: info.lastInsertRowid, count: photos.length, photos };
}

function deleteDatingPhotoById(guildId, userId, photoId) {
  return db.prepare('DELETE FROM dating_photos WHERE guildId = ? AND userId = ? AND id = ?')
    .run(guildId, userId, photoId).changes;
}

function deleteDatingPhotoByIndex(guildId, userId, indexOneBased) {
  const photos = getDatingPhotos(guildId, userId);
  const idx = Number(indexOneBased) - 1;
  if (!Number.isInteger(idx) || idx < 0 || idx >= photos.length) return 0;
  return deleteDatingPhotoById(guildId, userId, photos[idx].id);
}

async function ingestAttachmentPhoto(att) {
  if (!att || !att.url || !String(att.contentType || '').startsWith('image/')) {
    return { error: 'NOT_IMAGE' };
  }
  if (Number(att.size) > MAX_PHOTO_BYTES) {
    return { error: 'TOO_LARGE' };
  }
  const res = await fetch(att.url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) return { error: 'FETCH_FAILED' };
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length || buf.length > MAX_PHOTO_BYTES) {
    return { error: 'TOO_LARGE' };
  }
  const mime = String(att.contentType || 'image/png').split(';')[0].trim();
  const extMap = { 'image/jpeg': '.jpg', 'image/jpg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };
  const ext = extMap[mime] || '.png';
  return {
    mimeType: mime,
    fileName: `photo${ext}`,
    imageData: buf
  };
}

function getDatingProfile(guildId, userId) {
  return db.prepare('SELECT * FROM dating_profiles WHERE guildId = ? AND userId = ?').get(guildId, userId) || null;
}

function isNicknameTaken(guildId, nickname, excludeUserId = null) {
  const clean = String(nickname || '').trim();
  if (!clean) return false;
  const row = db.prepare(`
    SELECT userId FROM dating_profiles
    WHERE guildId = ? AND nickname IS NOT NULL AND LOWER(TRIM(nickname)) = LOWER(?) AND (? IS NULL OR userId != ?)
    LIMIT 1
  `).get(guildId, clean, excludeUserId, excludeUserId);
  return Boolean(row);
}

function createDatingProfile(guildId, userId, fields) {
  const existing = getDatingProfile(guildId, userId);
  if (existing) {
    return { error: 'ALREADY_EXISTS', profile: existing };
  }
  if (fields.nickname && isNicknameTaken(guildId, fields.nickname, userId)) {
    return { error: 'DUPLICATE_NICKNAME' };
  }
  const profile = upsertDatingProfile(guildId, userId, fields);
  return { ok: true, profile };
}

function updateDatingProfile(guildId, userId, patch) {
  const existing = getDatingProfile(guildId, userId);
  if (!existing) {
    return { error: 'NOT_FOUND' };
  }
  if (patch.nickname && isNicknameTaken(guildId, patch.nickname, userId)) {
    return { error: 'DUPLICATE_NICKNAME' };
  }
  const merged = {
    age: patch.age ?? existing.age,
    bio: patch.bio !== undefined && patch.bio !== null ? patch.bio : existing.bio,
    lookingFor: patch.lookingFor || existing.lookingFor,
    gender: patch.gender || existing.gender,
    preference: patch.preference || existing.preference,
    interests: patch.interests !== undefined && patch.interests !== null ? patch.interests : existing.interests,
    nickname: patch.nickname !== undefined && patch.nickname !== null ? patch.nickname : existing.nickname,
    location: patch.location !== undefined && patch.location !== null ? patch.location : existing.location
  };
  const profile = upsertDatingProfile(guildId, userId, merged);
  return { ok: true, profile };
}

function upsertDatingProfile(guildId, userId, { age, bio, lookingFor, gender = 'other', preference = 'all', interests = '', nickname = null, location = '' }) {
  const now = Date.now();
  const cleanInterests = String(interests || '')
    .split(/[,;|]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 8)
    .join(', ');
  const cleanNick = nickname ? String(nickname).trim().slice(0, 40) : null;
  const cleanLocation = String(location || '').trim().slice(0, 40);
  const existing = db.prepare('SELECT profileNo FROM dating_profiles WHERE guildId = ? AND userId = ?').get(guildId, userId);
  const nextNo = existing?.profileNo
    || ((db.prepare('SELECT COALESCE(MAX(profileNo), 0) AS m FROM dating_profiles WHERE guildId = ?').get(guildId)?.m || 0) + 1);

  db.prepare(`
    INSERT INTO dating_profiles (guildId, userId, age, bio, lookingFor, gender, preference, interests, nickname, location, profileNo, enabled, consentedAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    ON CONFLICT(guildId, userId) DO UPDATE SET
      age = excluded.age,
      bio = excluded.bio,
      lookingFor = excluded.lookingFor,
      gender = excluded.gender,
      preference = excluded.preference,
      interests = excluded.interests,
      nickname = excluded.nickname,
      location = COALESCE(NULLIF(excluded.location, ''), dating_profiles.location),
      profileNo = COALESCE(dating_profiles.profileNo, excluded.profileNo),
      enabled = 1,
      consentedAt = excluded.consentedAt,
      updatedAt = excluded.updatedAt
  `).run(guildId, userId, age, bio.trim(), lookingFor, gender, preference, cleanInterests, cleanNick, cleanLocation, nextNo, now, now);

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

function superLikesReceivedCount(guildId, userId) {
  return db.prepare("SELECT COUNT(*) AS n FROM dating_swipes WHERE guildId = ? AND toUserId = ? AND action = 'like' AND isSuper = 1").get(guildId, userId).n;
}

function profileCardPayload(profile, user, { viewerProfile = null, photoIdx = 0, mode = 'browse', bannerText = null } = {}) {
  const displayName = profile.nickname || user.globalName || user.username || 'Thành viên';
  const likes = likesReceivedCount(profile.guildId, profile.userId);
  const supers = superLikesReceivedCount(profile.guildId, profile.userId);
  const compat = viewerProfile ? computeCompatibility(viewerProfile, profile) : null;
  const photos = getDatingPhotos(profile.guildId, profile.userId);
  const totalPhotos = photos.length;
  const safeIdx = totalPhotos ? ((photoIdx % totalPhotos) + totalPhotos) % totalPhotos : 0;
  const activePhoto = totalPhotos ? photos[safeIdx] : null;
  const avatarUrl = (typeof user.displayAvatarURL === 'function' && user.displayAvatarURL({ size: 256 }))
    || 'https://cdn.discordapp.com/embed/avatars/0.png';

  const headerLines = [
    `## 🎀 PROFILE #${profile.profileNo || 1} 🎀`,
    `### 💘 ${displayName} (${profile.age}t)`,
    profile.location ? `🤍 *Khu vực: ${profile.location}*` : null,
    `🤍 *Giới tính: ${genderLabels[profile.gender] || 'Khác'} · Tìm: ${intentLabels[profile.lookingFor] || 'Cả hai'}*`,
    profile.interests
      ? `🤍 *Game / Sở thích: ${profile.interests.split(',').map((s) => s.trim()).join(', ')}*`
      : null,
    `🤍 *Giới thiệu: ${profile.bio}*`
  ].filter(Boolean);

  const container = new ContainerBuilder()
    .setAccentColor(0xec4899)
    .addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(headerLines.join('\n')))
        .setThumbnailAccessory(new ThumbnailBuilder().setURL(avatarUrl).setDescription(displayName))
    );

  const files = [];
  if (activePhoto) {
    let mediaUrl = activePhoto.url;
    if (activePhoto.imageData && Buffer.isBuffer(activePhoto.imageData)) {
      const extMatch = String(activePhoto.fileName || '').match(/\.(jpg|jpeg|png|webp|gif)$/i);
      const ext = extMatch ? extMatch[0].toLowerCase() : '.png';
      const attachName = `tinder_${activePhoto.id}${ext}`;
      files.push(new AttachmentBuilder(activePhoto.imageData, { name: attachName }));
      mediaUrl = `attachment://${attachName}`;
    }

    if (mediaUrl) {
      container.addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small));
      container.addMediaGalleryComponents(
        new MediaGalleryBuilder().addItems(
          new MediaGalleryItemBuilder().setURL(mediaUrl).setDescription(activePhoto.caption || displayName)
        )
      );
      if (activePhoto.caption) {
        container.addTextDisplayComponents(new TextDisplayBuilder().setContent(`📸 *${activePhoto.caption}*`));
      }

      if (totalPhotos > 1) {
        container.addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small));
        const scope = mode === 'self' ? 'selfphoto' : mode === 'public' ? 'pubphoto' : 'photo';
        const prevId = mode === 'self' ? `dating:${scope}:prev:${safeIdx}` : `dating:${scope}:prev:${profile.userId}:${safeIdx}`;
        const nextId = mode === 'self' ? `dating:${scope}:next:${safeIdx}` : `dating:${scope}:next:${profile.userId}:${safeIdx}`;
        const countId = mode === 'self' ? 'dating:selfphoto:count' : `dating:${scope}:count:${profile.userId}`;

        container.addActionRowComponents(
          new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(prevId).setEmoji('⬅️').setStyle(ButtonStyle.Secondary),
            new ButtonBuilder().setCustomId(countId).setLabel(`${safeIdx + 1} / ${totalPhotos}`).setStyle(ButtonStyle.Secondary).setDisabled(true),
            new ButtonBuilder().setCustomId(nextId).setEmoji('➡️').setStyle(ButtonStyle.Secondary)
          )
        );
      }
    }
  }

  container.addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small));

  const statsParts = [
    `**💖 ${likes}** lượt thích`,
    supers ? `**⭐ ${supers}** Super Like` : null,
    compat !== null ? `**💞 ${compat}%** hợp gu` : null,
    totalPhotos ? `**📸 ${safeIdx + 1}/${totalPhotos}** ảnh` : '*Chưa thêm ảnh (`/tinder add-photo`)*',
    mode === 'self' ? (profile.enabled ? (profile.isPublished ? '🌐 *Đang công khai*' : '🔒 *Riêng tư*') : '⏸️ *Đang tạm ẩn*') : null
  ].filter(Boolean);
  container.addTextDisplayComponents(new TextDisplayBuilder().setContent(statsParts.join(' · ')));

  if (mode === 'browse') {
    container.addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`dating:like:${profile.userId}`).setLabel('Thích').setEmoji('💚').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`dating:superlike:${profile.userId}`).setLabel('Super Like').setEmoji('⭐').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`dating:pass:${profile.userId}`).setLabel('Bỏ qua').setEmoji('➡️').setStyle(ButtonStyle.Secondary)
      )
    );
  } else if (mode === 'public') {
    container.addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`dating:publike:${profile.userId}`).setLabel('Thích').setEmoji('💚').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`dating:pubsuper:${profile.userId}`).setLabel('Super Like').setEmoji('⭐').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`dating:pubpoke:${profile.userId}`).setLabel('Làm quen').setEmoji('💌').setStyle(ButtonStyle.Secondary)
      )
    );
  } else if (mode === 'self') {
    const ctrlRow1 = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('dating:selfphoto:edit')
        .setLabel('Chỉnh sửa')
        .setEmoji('✏️')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId('dating:selfphoto:publish')
        .setLabel(profile.isPublished ? 'Cập nhật công khai' : 'Công khai hồ sơ')
        .setEmoji(profile.isPublished ? '🔄' : '📢')
        .setStyle(ButtonStyle.Success)
    );
    if (profile.isPublished) {
      ctrlRow1.addComponents(
        new ButtonBuilder()
          .setCustomId('dating:selfphoto:unpublish')
          .setLabel('Gỡ công khai')
          .setEmoji('🙈')
          .setStyle(ButtonStyle.Secondary)
      );
    }
    ctrlRow1.addComponents(
      new ButtonBuilder()
        .setCustomId('dating:selfphoto:toggle')
        .setLabel(profile.enabled ? 'Tạm ẩn' : 'Bật lại')
        .setEmoji(profile.enabled ? '⏸️' : '▶️')
        .setStyle(ButtonStyle.Secondary)
    );
    container.addActionRowComponents(ctrlRow1);

    const ctrlRow2 = new ActionRowBuilder();
    if (activePhoto) {
      ctrlRow2.addComponents(
        new ButtonBuilder()
          .setCustomId(`dating:selfphoto:del:${activePhoto.id}`)
          .setLabel(`Xoá ảnh ${safeIdx + 1}`)
          .setEmoji('🗑️')
          .setStyle(ButtonStyle.Danger)
      );
    }
    ctrlRow2.addComponents(
      new ButtonBuilder()
        .setCustomId('dating:likes_btn')
        .setLabel('Ai thích mình?')
        .setEmoji('💖')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId('dating:matches_btn')
        .setLabel('Match')
        .setEmoji('💘')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId('dating:selfphoto:erase_confirm')
        .setLabel('Xoá hồ sơ')
        .setEmoji('⚠️')
        .setStyle(ButtonStyle.Danger)
    );
    container.addActionRowComponents(ctrlRow2);
  }

  const components = [];
  if (bannerText) components.push(new TextDisplayBuilder().setContent(bannerText));
  components.push(container);
  return { components, files, flags: MessageFlags.IsComponentsV2 };
}

function profileEmbed(profile, user, opts = {}) {
  const displayName = profile.nickname || user.globalName || user.username;
  const likes = likesReceivedCount(profile.guildId, profile.userId);
  const compat = opts.viewerProfile ? computeCompatibility(opts.viewerProfile, profile) : null;
  const embed = new EmbedBuilder()
    .setColor(0xec4899)
    .setTitle(`🎀 PROFILE #${profile.profileNo || 1} • ${displayName} (${profile.age}t)`)
    .setDescription(profile.bio)
    .addFields(
      { name: 'Giới tính', value: genderLabels[profile.gender] || 'Khác', inline: true },
      { name: 'Đang tìm', value: intentLabels[profile.lookingFor] || 'Cả hai', inline: true },
      { name: 'Lượt thích', value: `💖 ${likes}`, inline: true }
    );
  if (compat !== null) embed.addFields({ name: '💞 Độ hợp gu', value: `**${compat}%**`, inline: true });
  if (user.displayAvatarURL) embed.setThumbnail(user.displayAvatarURL({ size: 256 }));
  return embed;
}

async function browsePayload(interaction, client, bannerText = null) {
  const viewer = db.prepare('SELECT * FROM dating_profiles WHERE guildId = ? AND userId = ?').get(interaction.guildId, interaction.user.id);
  const profile = nextProfile(interaction.guildId, interaction.user.id);
  if (!profile) {
    const emptyBox = new ContainerBuilder()
      .setAccentColor(0xec4899)
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `${bannerText ? `${bannerText}\n\n` : ''}💔 **Chưa có hồ sơ mới phù hợp để xem.**\nDùng \`/tinder reset-passes\` để lướt lại các hồ sơ đã bỏ qua hoặc \`/tinder public\` để xem các hồ sơ đang công khai!`
        )
      );
    return { components: [emptyBox], files: [], flags: MessageFlags.IsComponentsV2 };
  }

  const user = await client.users.fetch(profile.userId).catch(() => null);
  if (!user) {
    return {
      components: [new TextDisplayBuilder().setContent('⚠️ Không thể tải hồ sơ này. Hãy thử lại sau.')],
      files: [],
      flags: MessageFlags.IsComponentsV2
    };
  }

  return profileCardPayload(profile, user, { viewerProfile: viewer, photoIdx: 0, mode: 'browse', bannerText });
}

async function photoSlidePayload(interaction, client, targetUserId, photoIdx, mode = 'browse') {
  const viewer = db.prepare('SELECT * FROM dating_profiles WHERE guildId = ? AND userId = ?').get(interaction.guildId, interaction.user.id);
  const pubCond = mode === 'public' ? 'AND COALESCE(isPublished, 0) = 1' : '';
  const profile = db.prepare(`SELECT * FROM dating_profiles WHERE guildId = ? AND userId = ? AND enabled = 1 AND age >= 18 ${pubCond}`)
    .get(interaction.guildId, targetUserId);
  if (!profile) {
    return {
      components: [new TextDisplayBuilder().setContent('💔 Hồ sơ này không còn khả dụng.')],
      files: [],
      flags: MessageFlags.IsComponentsV2
    };
  }
  const user = await client.users.fetch(profile.userId).catch(() => null);
  if (!user) {
    return {
      components: [new TextDisplayBuilder().setContent('⚠️ Không thể tải hồ sơ này.')],
      files: [],
      flags: MessageFlags.IsComponentsV2
    };
  }
  return profileCardPayload(profile, user, {
    viewerProfile: mode === 'public' ? null : viewer,
    photoIdx,
    mode
  });
}

const publishingLocks = new Set();

async function publishDatingProfile(guild, user, { photoIdx = 0, fallbackChannel = null } = {}) {
  const guildId = guild.id;
  const userId = user.id;
  const lockKey = `${guildId}:${userId}`;
  if (publishingLocks.has(lockKey)) return { error: 'BUSY' };
  publishingLocks.add(lockKey);

  try {
    const profile = db.prepare('SELECT * FROM dating_profiles WHERE guildId = ? AND userId = ? AND enabled = 1 AND age >= 18').get(guildId, userId);
    if (!profile) return { error: 'NO_PROFILE' };

    const settings = getSocialSettings(guildId);
    let channel = settings?.tinderChannelId
      ? await guild.channels.fetch(settings.tinderChannelId).catch(() => null)
      : null;
    if (!channel?.isTextBased()) channel = fallbackChannel?.isTextBased() ? fallbackChannel : null;
    if (!channel) return { error: 'NO_CHANNEL' };

    const payload = profileCardPayload(profile, user, { photoIdx, mode: 'public' });
    let msg = null;
    let updated = false;

    if (profile.isPublished && profile.publishedChannelId === channel.id && profile.publishedMessageId) {
      const existing = await channel.messages.fetch(profile.publishedMessageId).catch(() => null);
      if (existing) {
        msg = await existing.edit(payload).catch(() => null);
        if (msg) updated = true;
      }
    }
    if (!msg) {
      msg = await channel.send({ ...payload, allowedMentions: { parse: [] } });
    }

    const now = Date.now();
    db.prepare(`
      UPDATE dating_profiles
      SET isPublished = 1, publishedMessageId = ?, publishedChannelId = ?, publishedAt = COALESCE(publishedAt, ?), updatedAt = ?
      WHERE guildId = ? AND userId = ?
    `).run(msg.id, channel.id, now, now, guildId, userId);

    return { ok: true, channelId: channel.id, messageId: msg.id, updated };
  } finally {
    publishingLocks.delete(lockKey);
  }
}

async function unpublishDatingProfile(guild, guildId, userId) {
  const profile = db.prepare('SELECT isPublished, publishedChannelId, publishedMessageId FROM dating_profiles WHERE guildId = ? AND userId = ?').get(guildId, userId);
  if (!profile || !profile.isPublished) return 0;

  if (guild && profile.publishedChannelId && profile.publishedMessageId) {
    const ch = await guild.channels.fetch(profile.publishedChannelId).catch(() => null);
    if (ch?.isTextBased()) {
      await ch.messages.delete(profile.publishedMessageId).catch(() => {});
    }
  }
  return db.prepare(`
    UPDATE dating_profiles
    SET isPublished = 0, publishedMessageId = NULL, publishedChannelId = NULL, updatedAt = ?
    WHERE guildId = ? AND userId = ?
  `).run(Date.now(), guildId, userId).changes;
}

function listProfilesForPublic(guildId, filter = 'published') {
  const cond = filter === 'ready'
    ? 'AND COALESCE(p.isPublished, 0) = 0'
    : filter === 'all'
      ? ''
      : 'AND COALESCE(p.isPublished, 0) = 1';
  return db.prepare(`
    SELECT p.*,
      (SELECT COUNT(*) FROM dating_photos ph WHERE ph.guildId = p.guildId AND ph.userId = p.userId) AS photoCount,
      (SELECT COUNT(*) FROM dating_swipes sw WHERE sw.guildId = p.guildId AND sw.toUserId = p.userId AND sw.action = 'like') AS likesCount
    FROM dating_profiles p
    WHERE p.guildId = ? AND p.enabled = 1 AND p.age >= 18 ${cond}
    ORDER BY COALESCE(p.isPublished, 0) DESC, p.publishedAt DESC, p.updatedAt DESC
    LIMIT 25
  `).all(guildId);
}

function buildPublicDirectoryPayload(guildId, viewerUserId, filter = 'published') {
  const rows = listProfilesForPublic(guildId, filter);
  const viewer = db.prepare('SELECT * FROM dating_profiles WHERE guildId = ? AND userId = ?').get(guildId, viewerUserId);
  const viewerNeedsPublishButton = Boolean(viewer && viewer.enabled === 1 && !viewer.isPublished);

  const isReadyView = filter === 'ready';
  const title = isReadyView
    ? `📝 Hồ sơ sẵn sàng để công khai (${rows.length})`
    : `🌐 Hồ sơ Tinder đang công khai (${rows.length})`;

  const lines = rows.length
    ? rows.map((p) => {
        const name = p.nickname || `<@${p.userId}>`;
        const loc = p.location ? ` · 📍 ${p.location}` : '';
        const st = p.isPublished && p.publishedChannelId && p.publishedMessageId
          ? `[Xem bài](https://discord.com/channels/${guildId}/${p.publishedChannelId}/${p.publishedMessageId})`
          : (p.isPublished ? '🌐 Đã công khai' : '🔒 Chưa công khai');
        return `**#${p.profileNo || '?'} ${name}** (${p.age}t, ${genderLabels[p.gender] || 'Khác'}${loc}) — 📸 ${p.photoCount} · 💖 ${p.likesCount} · ${st}`;
      })
    : [
        isReadyView
          ? '✨ Tất cả hồ sơ đã bật hiện đều **đã được công khai** hết rồi (không còn hồ sơ nào chờ công khai)!'
          : '💔 Chưa có hồ sơ nào được công khai trong server. Hãy bấm nút **📢 Công khai hồ sơ** ngay sau khi tạo `/tinder profile`!'
      ];

  const container = new ContainerBuilder()
    .setAccentColor(0xec4899)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${title}\n${lines.join('\n').slice(0, 3600)}`));

  if (rows.length > 0) {
    container.addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small));
    const options = rows.slice(0, 25).map((p) => ({
      label: `#${p.profileNo || '?'} ${p.nickname || 'Thành viên'} (${p.age}t)`.slice(0, 95),
      description: `${genderLabels[p.gender] || 'Khác'}${p.location ? ` • ${p.location}` : ''} • ${p.photoCount} ảnh • ${p.likesCount} thích`.slice(0, 95),
      value: p.userId
    }));
    container.addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId('dating:viewpub')
          .setPlaceholder('Chọn 1 hồ sơ để xem thẻ đầy đủ & ảnh...')
          .addOptions(options)
      )
    );
  }

  // Nếu bản thân người dùng đã có hồ sơ nhưng CHƯA công khai -> hiện nút công khai ngay; nếu đã công khai rồi -> bỏ qua
  if (viewerNeedsPublishButton) {
    container.addActionRowComponents(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('dating:selfphoto:publish')
          .setLabel('Công khai hồ sơ của tôi ngay')
          .setEmoji('📢')
          .setStyle(ButtonStyle.Success)
      )
    );
  }

  return { components: [container], files: [], flags: MessageFlags.IsComponentsV2 };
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
    db.prepare('DELETE FROM dating_photos WHERE guildId = ? AND userId = ?').run(guildId, userId);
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
  MAX_DATING_PHOTOS,
  MAX_PHOTO_BYTES,
  getDatingPhotos,
  addDatingPhoto,
  deleteDatingPhotoById,
  deleteDatingPhotoByIndex,
  ingestAttachmentPhoto,
  getDatingProfile,
  isNicknameTaken,
  createDatingProfile,
  updateDatingProfile,
  upsertDatingProfile,
  computeCompatibility,
  nextProfile,
  likesReceivedCount,
  superLikesReceivedCount,
  profileEmbed,
  profileCardPayload,
  browsePayload,
  photoSlidePayload,
  publishDatingProfile,
  unpublishDatingProfile,
  listProfilesForPublic,
  buildPublicDirectoryPayload,
  queueRandomMatch,
  createMatchChat,
  chatLinkRow,
  listMatches,
  listIncomingLikeHints,
  resetPasses,
  pauseProfile,
  eraseProfile
};
