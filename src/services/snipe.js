'use strict';

// Lưu tin nhắn vừa xoá & vừa chỉnh sửa gần nhất theo từng kênh (dùng cho /social snipe)
const MAX_CHANNELS = 500;
const TTL_MS = 2 * 60 * 60_000; // 2 giờ

const deletedMap = new Map();
const editedMap = new Map();

function trimMap(map) {
  const now = Date.now();
  for (const [k, v] of map) {
    if (now - v.at > TTL_MS) map.delete(k);
  }
  while (map.size > MAX_CHANNELS) {
    const firstKey = map.keys().next().value;
    map.delete(firstKey);
  }
}

function recordDelete(message) {
  if (!message?.guild || !message.channelId || message.author?.bot) return;
  const content = String(message.content || '').trim();
  const attachmentUrl = message.attachments?.first?.()?.url || null;
  if (!content && !attachmentUrl) return;
  deletedMap.set(message.channelId, {
    type: 'delete',
    channelId: message.channelId,
    authorId: message.author?.id || null,
    authorTag: message.author?.tag || message.author?.username || 'Không rõ',
    authorAvatar: message.author?.displayAvatarURL?.({ size: 128 }) || null,
    content: content.slice(0, 1500),
    attachmentUrl,
    at: Date.now()
  });
  if (deletedMap.size > MAX_CHANNELS) trimMap(deletedMap);
}

function recordEdit(oldMessage, newMessage) {
  if (!newMessage?.guild || !newMessage.channelId || newMessage.author?.bot) return;
  const before = String(oldMessage?.content || '').trim();
  const after = String(newMessage?.content || '').trim();
  if (!before || before === after) return;
  editedMap.set(newMessage.channelId, {
    type: 'edit',
    channelId: newMessage.channelId,
    authorId: newMessage.author?.id || null,
    authorTag: newMessage.author?.tag || newMessage.author?.username || 'Không rõ',
    authorAvatar: newMessage.author?.displayAvatarURL?.({ size: 128 }) || null,
    before: before.slice(0, 900),
    after: after.slice(0, 900),
    at: Date.now()
  });
  if (editedMap.size > MAX_CHANNELS) trimMap(editedMap);
}

function getLatest(channelId) {
  const now = Date.now();
  const d = deletedMap.get(channelId);
  const e = editedMap.get(channelId);
  const validD = d && now - d.at <= TTL_MS ? d : null;
  const validE = e && now - e.at <= TTL_MS ? e : null;
  if (validD && validE) return validD.at >= validE.at ? validD : validE;
  return validD || validE || null;
}

module.exports = { recordDelete, recordEdit, getLatest };
