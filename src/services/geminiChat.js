'use strict';

const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const db = require('../database/db');
const { GZW_COLORS, gzwEmbed } = require('./theme');

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const MODEL_SYNC_INTERVAL_MS = 6 * 60 * 60_000; // Tự động đồng bộ phiên bản Gemini mới nhất mỗi 6 giờ
const MAX_HISTORY_TURNS = 10;
const PER_MODEL_TIMEOUT_MS = 12_000;  // Fail-over nhanh 12s/model để không bao giờ treo lâu
const MAX_ATTEMPTS_PER_REPLY = 5;     // Thử tối đa 5 tổ hợp (key × model) mỗi lượt
const JOB_WATCHDOG_MS = 40_000;       // Watchdog cứng 40s: hàng đợi KHÔNG BAO GIỜ bị kẹt vĩnh viễn
const COALESCE_WINDOW_MS = 1_400;     // Gộp tin nhắn liên tiếp của cùng 1 người trong 1.4s (vd: "bot oi" + "hello")
const MAX_QUEUE_PER_CHANNEL = 8;

const DEFAULT_PERSONA = [
  'Bạn là GZW AI — trợ lý trí tuệ nhân tạo chính thức của cộng đồng GZW Community (do HQMT • GZW Team phát triển).',
  'Phong cách trả lời: tự nhiên, thân thiện, thông minh, súc tích, trả lời bằng tiếng Việt (hoặc theo ngôn ngữ người dùng đang nhắn).',
  'Không bao giờ tự nhận là sản phẩm của bot khác. Giữ câu trả lời gọn gàng, dễ đọc trên Discord (hỗ trợ Markdown).'
].join(' ');

const FALLBACK_MODELS = {
  pro: ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-flash-latest'],
  flash: ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-flash-latest'],
  auto: ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-flash-latest', 'gemini-2.5-pro']
};

let syncedModelsState = {
  lastSyncedAt: 0,
  all: [],
  proChain: [...FALLBACK_MODELS.pro],
  flashChain: [...FALLBACK_MODELS.flash],
  autoChain: [...FALLBACK_MODELS.auto],
  latestPro: FALLBACK_MODELS.pro[0],
  latestFlash: FALLBACK_MODELS.flash[0],
  error: null
};

const modelCooldownUntil = new Map(); // `${keyIdx}:${modelId}` -> timestamp
const deadModels = new Set();         // modelId trả 404 -> bỏ qua luôn
const lastWorkingModelByTier = new Map(); // tier -> modelId vừa chạy mượt nhất
const channelQueues = new Map();      // `${guildId}:${channelId}` -> { running: boolean, items: [] }
const pendingCoalesce = new Map();    // `${guildId}:${channelId}:${userId}` -> { timer, message, prompts[], attachments[], settings }
let rrKeyCursor = 0;
let syncTimer = null;

setInterval(() => {
  const now = Date.now();
  for (const [k, until] of modelCooldownUntil) {
    if (until <= now) modelCooldownUntil.delete(k);
  }
}, 2 * 60_000).unref();

/**
 * Hỗ trợ 1 hoặc NHIỀU Gemini API Key cùng lúc để chịu tải server đông người:
 * - GEMINI_API_KEY=key1,key2,key3
 * - Hoặc GEMINI_API_KEY, GEMINI_API_KEY_2 ... GEMINI_API_KEY_10
 */
function getGeminiApiKeys() {
  const raw = [];
  const primary = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || process.env.GOOGLE_GEMINI_API_KEY || '';
  if (primary) raw.push(...String(primary).split(/[,\s;]+/));
  for (let i = 2; i <= 10; i++) {
    const extra = process.env[`GEMINI_API_KEY_${i}`] || process.env[`GOOGLE_API_KEY_${i}`];
    if (extra) raw.push(...String(extra).split(/[,\s;]+/));
  }
  return [...new Set(raw.map((s) => s.trim()).filter(Boolean))];
}

function getGeminiApiKey() {
  return getGeminiApiKeys()[0] || '';
}

function getSettings(guildId) {
  const row = db.prepare('SELECT * FROM ai_chat_settings WHERE guildId = ?').get(guildId);
  if (row) return row;
  return {
    guildId,
    enabled: 0,
    channelId: null,
    replyOnMention: 1,
    modelTier: 'auto',
    persona: '',
    totalReplies: 0,
    updatedAt: 0
  };
}

function saveSettings(guildId, patch) {
  const cur = getSettings(guildId);
  const next = {
    ...cur,
    ...patch,
    guildId,
    updatedAt: Date.now()
  };
  db.prepare(`
    INSERT INTO ai_chat_settings (guildId, enabled, channelId, replyOnMention, modelTier, persona, totalReplies, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(guildId) DO UPDATE SET
      enabled = excluded.enabled,
      channelId = excluded.channelId,
      replyOnMention = excluded.replyOnMention,
      modelTier = excluded.modelTier,
      persona = excluded.persona,
      totalReplies = excluded.totalReplies,
      updatedAt = excluded.updatedAt
  `).run(
    next.guildId,
    next.enabled ? 1 : 0,
    next.channelId || null,
    next.replyOnMention ? 1 : 0,
    ['auto', 'pro', 'flash'].includes(next.modelTier) ? next.modelTier : 'auto',
    String(next.persona || '').slice(0, 1200),
    Number(next.totalReplies) || 0,
    next.updatedAt
  );
  return next;
}

function parseGeminiVersionScore(modelId) {
  const id = String(modelId || '').toLowerCase();
  if (/(embedding|imagen|veo|aqa|bison|gecko|tts|audio|robotics|computer-use|deep-research|thinking-exp-01|learnlm)/i.test(id)) return -1;
  if (!id.startsWith('gemini-')) return -1;

  const verMatch = id.match(/^gemini-(\d+)(?:\.(\d+))?/);
  const major = verMatch ? Number(verMatch[1]) : 0;
  const minor = verMatch && verMatch[2] ? Number(verMatch[2]) : 0;
  let score = major * 1000 + minor * 100;

  if (id.includes('-latest')) score += 45;
  if (!/(exp|preview|001|002|\d{4})/.test(id)) score += 35;
  else if (id.includes('preview')) score += 20;
  if (id.includes('-lite')) score -= 12;
  return score;
}

async function syncLatestModels() {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    syncedModelsState.error = 'Chưa cấu hình GEMINI_API_KEY trong biến môi trường (.env)';
    return syncedModelsState;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    const res = await fetch(`${GEMINI_API_BASE}/models?pageSize=100&key=${encodeURIComponent(apiKey)}`, {
      signal: controller.signal
    });
    clearTimeout(timer);

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      syncedModelsState.error = `HTTP ${res.status}: ${txt.slice(0, 140)}`;
      return syncedModelsState;
    }

    const data = await res.json();
    const candidates = (data.models || [])
      .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
      .map((m) => String(m.name || '').replace(/^models\//, ''))
      .map((id) => ({ id, score: parseGeminiVersionScore(id) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score);

    deadModels.clear();

    const flashNormal = candidates.filter((x) => x.id.includes('flash') && !x.id.includes('lite')).map((x) => x.id);
    const flashLite = candidates.filter((x) => x.id.includes('flash') && x.id.includes('lite')).map((x) => x.id);
    const proList = candidates.filter((x) => x.id.includes('pro')).map((x) => x.id);
    const allLive = candidates.map((x) => x.id);

    const flashChain = [...new Set([...flashNormal, ...flashLite, ...proList])].slice(0, 8);
    const proChain = [...new Set([...proList, ...flashNormal, ...flashLite])].slice(0, 8);
    const autoChain = [...new Set([...flashNormal.slice(0, 4), ...flashLite.slice(0, 3), ...proList.slice(0, 2), ...allLive])].slice(0, 8);

    syncedModelsState = {
      lastSyncedAt: Date.now(),
      all: allLive,
      proChain: proChain.length ? proChain : [...FALLBACK_MODELS.pro],
      flashChain: flashChain.length ? flashChain : [...FALLBACK_MODELS.flash],
      autoChain: autoChain.length ? autoChain : [...FALLBACK_MODELS.auto],
      latestPro: proList[0] || flashNormal[0] || FALLBACK_MODELS.pro[0],
      latestFlash: flashNormal[0] || flashLite[0] || FALLBACK_MODELS.flash[0],
      error: null
    };
    return syncedModelsState;
  } catch (err) {
    syncedModelsState.error = err?.message || String(err);
    return syncedModelsState;
  }
}

function getSyncedModelState() {
  return syncedModelsState;
}

function startModelSyncScheduler() {
  if (syncTimer) clearInterval(syncTimer);
  if (getGeminiApiKey()) {
    setTimeout(() => {
      syncLatestModels().then((s) => {
        if (!s.error) {
          console.log(`🧠 [GZW AI] Đã đồng bộ Gemini mới nhất (${getGeminiApiKeys().length} API key): Flash=${s.latestFlash} | Pro=${s.latestPro}`);
        }
      }).catch(() => {});
    }, 5_000).unref();
  }
  syncTimer = setInterval(() => {
    if (getGeminiApiKey()) syncLatestModels().catch(() => {});
  }, MODEL_SYNC_INTERVAL_MS);
  if (typeof syncTimer.unref === 'function') syncTimer.unref();
}

function appendHistory(guildId, channelId, role, content, authorName = '') {
  db.prepare(`
    INSERT INTO ai_chat_history (guildId, channelId, role, content, authorName, createdAt)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(guildId, channelId, role, String(content || '').slice(0, 1500), String(authorName || '').slice(0, 60), Date.now());

  db.prepare(`
    DELETE FROM ai_chat_history
    WHERE guildId = ? AND channelId = ?
      AND id NOT IN (
        SELECT id FROM ai_chat_history
        WHERE guildId = ? AND channelId = ?
        ORDER BY id DESC LIMIT ?
      )
  `).run(guildId, channelId, guildId, channelId, MAX_HISTORY_TURNS * 2);
}

function getChannelHistory(guildId, channelId) {
  return db.prepare(`
    SELECT role, content, authorName FROM ai_chat_history
    WHERE guildId = ? AND channelId = ?
    ORDER BY id ASC
  `).all(guildId, channelId);
}

function clearChannelHistory(guildId, channelId) {
  return db.prepare('DELETE FROM ai_chat_history WHERE guildId = ? AND channelId = ?').run(guildId, channelId).changes || 0;
}

async function fetchImageInlinePart(attachment) {
  try {
    const mime = String(attachment.contentType || '').split(';')[0].trim().toLowerCase();
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(mime)) return null;
    if ((attachment.size || 0) > 6 * 1024 * 1024) return null;
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 8_000);
    const res = await fetch(attachment.url, { signal: controller.signal });
    clearTimeout(t);
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return { inline_data: { mime_type: mime, data: buf.toString('base64') } };
  } catch {
    return null;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function tryGeminiOnce({ apiKey, modelId, systemText, contents }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PER_MODEL_TIMEOUT_MS);
  try {
    const res = await fetch(`${GEMINI_API_BASE}/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemText }] },
        contents,
        generationConfig: {
          temperature: 0.75,
          maxOutputTokens: 1400
        }
      }),
      signal: controller.signal
    });
    clearTimeout(timer);

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      return { ok: false, status: res.status, error: errBody.slice(0, 180) };
    }

    const data = await res.json();
    const replyText = (data.candidates?.[0]?.content?.parts || [])
      .map((p) => p.text || '')
      .join('')
      .trim();
    if (!replyText) return { ok: false, status: 204, error: 'Empty candidate' };
    return { ok: true, text: replyText };
  } catch (err) {
    clearTimeout(timer);
    return { ok: false, status: 0, error: err?.name === 'AbortError' ? 'Timeout 12s' : (err?.message || String(err)) };
  }
}

async function generateGeminiReply({ guildId, channelId, userPrompt, authorName, attachments = [], settings }) {
  const apiKeys = getGeminiApiKeys();
  if (!apiKeys.length) {
    return {
      ok: false,
      error: '⚠️ Chưa cấu hình **`GEMINI_API_KEY`** trên máy chủ bot. Chủ server hãy thêm `GEMINI_API_KEY=...` vào file `.env` rồi khởi động lại bot!'
    };
  }

  if (!syncedModelsState.lastSyncedAt) {
    await syncLatestModels().catch(() => {});
  }

  const tier = settings.modelTier || 'auto';
  const rawChain = tier === 'pro'
    ? syncedModelsState.proChain
    : (tier === 'flash' ? syncedModelsState.flashChain : syncedModelsState.autoChain);

  // Đưa model vừa trả lời thành công lên ĐẦU chuỗi để phản hồi tức thì 1–2s (không mất thời gian thử lại các model đang chậm/429)
  const sticky = lastWorkingModelByTier.get(tier);
  const prioritized = sticky && rawChain.includes(sticky)
    ? [sticky, ...rawChain.filter((m) => m !== sticky)]
    : rawChain;
  const activeChain = prioritized.filter((m) => !deadModels.has(m));
  const chainToUse = activeChain.length ? activeChain : syncedModelsState.autoChain;

  const history = getChannelHistory(guildId, channelId);
  const contents = [];

  for (const h of history) {
    const text = h.role === 'user' && h.authorName ? `[${h.authorName}]: ${h.content}` : h.content;
    if (contents.length && contents[contents.length - 1].role === h.role) {
      contents[contents.length - 1].parts.push({ text });
    } else {
      contents.push({ role: h.role, parts: [{ text }] });
    }
  }

  const currentParts = [{ text: `[${authorName}]: ${userPrompt || 'Hãy xem và nhận xét ảnh này giúp mình.'}` }];
  for (const att of attachments.slice(0, 2)) {
    const imgPart = await fetchImageInlinePart(att);
    if (imgPart) currentParts.push(imgPart);
  }

  if (contents.length && contents[contents.length - 1].role === 'user') {
    contents[contents.length - 1].parts.push(...currentParts);
  } else {
    contents.push({ role: 'user', parts: currentParts });
  }

  const systemText = settings.persona?.trim()
    ? `${DEFAULT_PERSONA}\n\nYêu cầu tính cách riêng của server:\n${settings.persona.trim()}`
    : DEFAULT_PERSONA;

  const startKey = rrKeyCursor % apiKeys.length;
  rrKeyCursor = (rrKeyCursor + 1) % 100000;

  let lastReason = 'Máy chủ Gemini tạm bận';
  let attempts = 0;

  for (let pass = 0; pass < 2 && attempts < MAX_ATTEMPTS_PER_REPLY; pass++) {
    const now = Date.now();
    for (const modelId of chainToUse) {
      if (deadModels.has(modelId) || attempts >= MAX_ATTEMPTS_PER_REPLY) continue;
      for (let kOffset = 0; kOffset < apiKeys.length && attempts < MAX_ATTEMPTS_PER_REPLY; kOffset++) {
        const keyIdx = (startKey + kOffset) % apiKeys.length;
        const cdKey = `${keyIdx}:${modelId}`;
        if (pass === 0 && (modelCooldownUntil.get(cdKey) || 0) > now) continue;

        attempts += 1;
        const out = await tryGeminiOnce({
          apiKey: apiKeys[keyIdx],
          modelId,
          systemText,
          contents
        });

        if (out.ok) {
          lastWorkingModelByTier.set(tier, modelId);
          appendHistory(guildId, channelId, 'user', userPrompt || '[Gửi ảnh]', authorName);
          appendHistory(guildId, channelId, 'model', out.text, 'GZW AI');
          db.prepare('UPDATE ai_chat_settings SET totalReplies = totalReplies + 1 WHERE guildId = ?').run(guildId);
          return { ok: true, text: out.text, modelUsed: modelId };
        }

        if (out.status === 404) {
          deadModels.add(modelId);
          break;
        }
        if (out.status === 429) {
          modelCooldownUntil.set(cdKey, Date.now() + 45_000);
          lastReason = `Đang có nhiều người hỏi cùng lúc (${modelId})`;
          continue;
        }
        if (out.status === 500 || out.status === 503 || out.status === 0) {
          modelCooldownUntil.set(cdKey, Date.now() + 20_000);
          lastReason = `${modelId} phản hồi chậm (${out.error || 'bận'})`;
          continue;
        }
        if (out.status === 401 || out.status === 403) {
          modelCooldownUntil.set(cdKey, Date.now() + 10 * 60_000);
          lastReason = 'API Key chưa hợp lệ hoặc chưa bật quyền Gemini API';
          continue;
        }
      }
    }
    if (pass === 0 && attempts < MAX_ATTEMPTS_PER_REPLY) await sleep(1_000);
  }

  return {
    ok: false,
    error: `⏳ GZW AI đang hơi bận (${lastReason}). Bạn nhắn lại sau vài giây nhé!`
  };
}

function splitDiscordText(text, maxLen = 1900) {
  const str = String(text || '').trim();
  if (str.length <= maxLen) return [str];
  const chunks = [];
  let rest = str;
  while (rest.length > maxLen) {
    let cut = rest.lastIndexOf('\n', maxLen);
    if (cut < maxLen * 0.5) cut = rest.lastIndexOf(' ', maxLen);
    if (cut < maxLen * 0.5) cut = maxLen;
    chunks.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

async function safeSendReply(message, payload) {
  try {
    return await message.reply(payload);
  } catch {
    // Fallback gửi thẳng vào kênh nếu tin gốc bị xoá hoặc thiếu quyền reply
    const fallback = { ...payload };
    delete fallback.allowedMentions;
    return message.channel.send({ ...fallback, allowedMentions: { parse: [] } }).catch(() => {});
  }
}

async function processQueuedMessage(job) {
  const { message, prompt, attachments, settings } = job;

  // Giữ hiệu ứng "GZW is typing..." liên tục mỗi 7s cho tới khi trả lời xong
  message.channel.sendTyping().catch(() => {});
  const typingTimer = setInterval(() => {
    message.channel.sendTyping().catch(() => {});
  }, 7_000);
  if (typeof typingTimer.unref === 'function') typingTimer.unref();

  try {
    const result = await Promise.race([
      generateGeminiReply({
        guildId: message.guildId,
        channelId: message.channelId,
        userPrompt: prompt,
        authorName: message.member?.displayName || message.author.username,
        attachments,
        settings
      }),
      sleep(JOB_WATCHDOG_MS).then(() => ({
        ok: false,
        error: '⏳ GZW AI phản hồi quá chậm do mạng Google tạm nghẽn. Bạn thử nhắn lại ngay nhé!'
      }))
    ]);

    const resetRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('gzw_ai_reset')
        .setLabel('Làm mới hội thoại')
        .setEmoji('🔄')
        .setStyle(ButtonStyle.Secondary)
    );

    if (!result.ok) {
      await safeSendReply(message, { content: result.error, allowedMentions: { repliedUser: false } });
      return;
    }

    const chunks = splitDiscordText(result.text, 1900);
    for (let i = 0; i < chunks.length; i++) {
      const isLast = i === chunks.length - 1;
      const body = isLast
        ? `${chunks[i]}\n-# ✨ GZW AI • \`${result.modelUsed}\``
        : chunks[i];
      if (i === 0) {
        await safeSendReply(message, {
          content: body,
          components: isLast ? [resetRow] : [],
          allowedMentions: { repliedUser: false, parse: [] }
        });
      } else {
        await message.channel.send({
          content: body,
          components: isLast ? [resetRow] : [],
          allowedMentions: { parse: [] }
        }).catch(() => {});
      }
    }
  } finally {
    clearInterval(typingTimer);
  }
}

async function drainChannelQueue(queueKey) {
  const q = channelQueues.get(queueKey);
  if (!q || q.running) return;
  q.running = true;
  try {
    while (q.items.length > 0) {
      const job = q.items.shift();
      try {
        await processQueuedMessage(job);
      } catch (err) {
        console.error('⚠️ [GZW AI queue]', err?.message || err);
      }
      if (q.items.length > 0) await sleep(350);
    }
  } finally {
    q.running = false;
    if (!q.items.length) channelQueues.delete(queueKey);
  }
}

function enqueueJob(queueKey, job) {
  let q = channelQueues.get(queueKey);
  if (!q) {
    q = { running: false, items: [] };
    channelQueues.set(queueKey, q);
  }
  if (q.items.length >= MAX_QUEUE_PER_CHANNEL) {
    job.message.react('⏳').catch(() => {});
    return;
  }
  q.items.push(job);
  drainChannelQueue(queueKey).catch(() => {});
}

/**
 * Xử lý tự động trò chuyện AI trong messageCreate:
 * - Gộp tin nhắn liên tiếp của cùng 1 thành viên trong 1.4s (vd: "bot oi" + "ban co o do khong" + "hello") thay vì bỏ qua!
 * - Có hàng đợi FIFO theo kênh + watchdog cứng 40s nên bot KHÔNG BAO GIỜ bị treo hay "đi mất".
 */
async function handleMessage(message, client) {
  if (!message?.guild || message.author?.bot || message.system) return false;
  const settings = getSettings(message.guildId);
  if (!settings.enabled) return false;

  const isAutoChannel = Boolean(settings.channelId && message.channelId === settings.channelId);
  const botId = client?.user?.id;
  const isMentioned = Boolean(
    settings.replyOnMention
    && botId
    && message.mentions?.has?.(botId, { ignoreEveryone: true, ignoreRoles: true })
  );

  let isReplyToBot = false;
  if (settings.replyOnMention && message.reference?.messageId && !isAutoChannel && !isMentioned) {
    const refMsg = message.channel.messages.cache.get(message.reference.messageId)
      || await message.channel.messages.fetch(message.reference.messageId).catch(() => null);
    if (refMsg?.author?.id === botId) {
      const hasAiBtn = refMsg.components?.some((r) => r.components?.some((c) => c.customId === 'gzw_ai_reset'));
      if (hasAiBtn) isReplyToBot = true;
    }
  }

  if (!isAutoChannel && !isMentioned && !isReplyToBot) return false;

  const rawContent = String(message.content || '').trim();
  if (rawContent.startsWith('//') || rawContent.startsWith('!')) return false;

  if (!isAutoChannel && isMentioned && message.reference?.messageId && !isReplyToBot) {
    const cleanedCheck = rawContent.replace(new RegExp(`<@!?${botId}>`, 'g'), '').trim();
    if (!cleanedCheck) return false;
  }

  const prompt = rawContent.replace(new RegExp(`<@!?${botId}>`, 'g'), '').trim();
  const attachments = [...(message.attachments?.values?.() || [])];
  if (!prompt && !attachments.length) return false;

  // Gộp nhiều dòng nhắn nhanh liên tiếp của cùng 1 người trong 1.4s rồi đẩy vào hàng đợi
  const coalesceKey = `${message.guildId}:${message.channelId}:${message.author.id}`;
  const queueKey = `${message.guildId}:${message.channelId}`;
  const existing = pendingCoalesce.get(coalesceKey);

  if (existing) {
    clearTimeout(existing.timer);
    existing.message = message; // reply vào tin nhắn mới nhất của user
    if (prompt) existing.prompts.push(prompt);
    if (attachments.length) existing.attachments.push(...attachments);
    existing.timer = setTimeout(() => {
      pendingCoalesce.delete(coalesceKey);
      enqueueJob(queueKey, {
        message: existing.message,
        prompt: existing.prompts.join('\n').slice(0, 2000),
        attachments: existing.attachments.slice(0, 2),
        settings: existing.settings
      });
    }, COALESCE_WINDOW_MS);
    if (typeof existing.timer.unref === 'function') existing.timer.unref();
    return true;
  }

  const bucket = {
    message,
    prompts: prompt ? [prompt] : [],
    attachments: [...attachments],
    settings,
    timer: null
  };
  bucket.timer = setTimeout(() => {
    pendingCoalesce.delete(coalesceKey);
    enqueueJob(queueKey, {
      message: bucket.message,
      prompt: bucket.prompts.join('\n').slice(0, 2000),
      attachments: bucket.attachments.slice(0, 2),
      settings: bucket.settings
    });
  }, COALESCE_WINDOW_MS);
  if (typeof bucket.timer.unref === 'function') bucket.timer.unref();
  pendingCoalesce.set(coalesceKey, bucket);

  return true;
}

async function handleAiButton(interaction, client) {
  if (interaction.customId !== 'gzw_ai_reset') return false;
  const cleared = clearChannelHistory(interaction.guildId, interaction.channelId);
  await interaction.reply({
    embeds: [gzwEmbed(client, {
      color: GZW_COLORS.success,
      section: 'GZW AI • Trí Nhớ Hội Thoại',
      title: '🔄 Đã Làm Mới Cuộc Trò Chuyện',
      description: cleared > 0
        ? `Đã xoá **${cleared} lượt ghi nhớ** cũ trong kênh này. Bạn có thể bắt đầu chủ đề mới ngay bây giờ!`
        : 'Cuộc trò chuyện trong kênh này đang hoàn toàn mới, hãy nhắn gì đó để bắt đầu!'
    })],
    flags: 64
  });
  return true;
}

module.exports = {
  DEFAULT_PERSONA,
  getGeminiApiKeys,
  getGeminiApiKey,
  getSettings,
  saveSettings,
  syncLatestModels,
  getSyncedModelState,
  startModelSyncScheduler,
  clearChannelHistory,
  handleMessage,
  handleAiButton
};
