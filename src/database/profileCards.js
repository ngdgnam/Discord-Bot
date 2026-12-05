'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('./db');

const MAX_AGE = 120;

 db.exec(`
  CREATE TABLE IF NOT EXISTS profile_cards (
    guildId TEXT NOT NULL,
    userId TEXT NOT NULL,
    name TEXT NOT NULL,
    nickname TEXT,
    age INTEGER NOT NULL CHECK (age >= 1 AND age <= ${MAX_AGE}),
    hobbies TEXT,
    bio TEXT,
    media TEXT NOT NULL DEFAULT '[]',
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, userId)
  );

  CREATE TABLE IF NOT EXISTS profile_card_likes (
    guildId TEXT NOT NULL,
    targetId TEXT NOT NULL,
    userId TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    PRIMARY KEY (guildId, targetId, userId)
  );
`);

const MEDIA_DIR = process.env.PROFILE_MEDIA_DIR || path.join(path.dirname(db.filePath), 'profile-media');
fs.mkdirSync(MEDIA_DIR, { recursive: true });

const TYPES = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'video/mp4': '.mp4',
  'video/webm': '.webm'
};
const isVideo = (name) => /\.(mp4|webm)$/i.test(name);
const mediaPath = (name) => path.join(MEDIA_DIR, path.basename(name));

function get(guildId, userId) {
  const row = db.prepare('SELECT * FROM profile_cards WHERE guildId = ? AND userId = ?').get(guildId, userId);
  if (!row) return null;
  let media = [];
  try { media = JSON.parse(row.media); } catch {}
  return { ...row, media: Array.isArray(media) ? media.filter((item) => typeof item === 'string') : [] };
}

function save(guildId, userId, { name, nickname, age, hobbies, bio }) {
  if (!Number.isInteger(age) || age < 1 || age > MAX_AGE) throw new Error('Age out of range');
  const now = Date.now();
  db.prepare(`INSERT INTO profile_cards (guildId, userId, name, nickname, age, hobbies, bio, createdAt, updatedAt)
    VALUES (@guildId, @userId, @name, @nickname, @age, @hobbies, @bio, @now, @now)
    ON CONFLICT(guildId, userId) DO UPDATE SET
      name = excluded.name, nickname = excluded.nickname, age = excluded.age,
      hobbies = excluded.hobbies, bio = excluded.bio, updatedAt = excluded.updatedAt`)
    .run({ guildId, userId, name, nickname: nickname || null, age, hobbies: hobbies || null, bio: bio || null, now });
}

function setMedia(guildId, userId, media) {
  db.prepare('UPDATE profile_cards SET media = ?, updatedAt = ? WHERE guildId = ? AND userId = ?')
    .run(JSON.stringify(media), Date.now(), guildId, userId);
}

function saveFile(guildId, userId, buffer, ext) {
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  const name = `${guildId}_${userId}_${crypto.randomBytes(6).toString('hex')}${ext}`;
  fs.writeFileSync(mediaPath(name), buffer);
  return name;
}

function removeFile(name) {
  try { fs.unlinkSync(mediaPath(name)); } catch {}
}

function remove(guildId, userId) {
  const profile = get(guildId, userId);
  if (!profile) return false;
  profile.media.forEach(removeFile);
  db.transaction(() => {
    db.prepare('DELETE FROM profile_cards WHERE guildId = ? AND userId = ?').run(guildId, userId);
    db.prepare('DELETE FROM profile_card_likes WHERE guildId = ? AND targetId = ?').run(guildId, userId);
  })();
  return true;
}

const toggleLike = db.transaction((guildId, targetId, userId) => {
  const removed = db.prepare('DELETE FROM profile_card_likes WHERE guildId = ? AND targetId = ? AND userId = ?')
    .run(guildId, targetId, userId).changes;
  if (removed) return false;
  db.prepare('INSERT INTO profile_card_likes (guildId, targetId, userId, createdAt) VALUES (?, ?, ?, ?)')
    .run(guildId, targetId, userId, Date.now());
  return true;
});

const countLikes = (guildId, targetId) =>
  db.prepare('SELECT COUNT(*) AS n FROM profile_card_likes WHERE guildId = ? AND targetId = ?').get(guildId, targetId).n;
const hasLiked = (guildId, targetId, userId) =>
  !!db.prepare('SELECT 1 FROM profile_card_likes WHERE guildId = ? AND targetId = ? AND userId = ?').get(guildId, targetId, userId);

module.exports = {
  TYPES, MEDIA_DIR, MAX_AGE, isVideo, mediaPath,
  get, save, setMedia, saveFile, removeFile, remove,
  toggleLike, countLikes, hasLiked
};
