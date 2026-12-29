const config = require('../config/config');
const { addXp, canGainXp, xpForNextLevel } = require('../database/levels');
const eco = require('../database/economy');
const { checkAutoAchievements, flashNotice } = require('../services/coreLogic');
const gzw = require('../config/core');
const guard = require('../services/guard');
const { isInviteLink } = require('../services/guardRules');
const db = require('../database/db');
const { isSuper } = require('../services/superAdmin');
const ownerTools = require('../services/ownerTools');
const { recordChat } = require('../database/activity');
const antiScam = require('../services/antiScam');
const { getTicketByChannel } = require('../services/commerce');
const quote = require('../services/quote');
const statbot = require('../services/statbot');
const globalChat = require('../services/globalChat');
const counting = require('../services/counting');
const tts = require('../services/tts');
const autoresponder = require('../services/autoresponder');
const videoDownloader = require('../services/videoDownloader');
const botNukeGuard = require('../services/botNukeGuard');
const geminiChat = require('../services/geminiChat');
const levelingPro = require('../services/levelingPro');
const receptionist = require('../services/receptionist');
const partyExtras = require('../services/gzwPartyExtras');

// Theo dõi spam & cooldown quest chat gọn nhẹ (có dọn định kỳ tránh phình RAM)
const messageLog = new Map();
const questChatCooldown = new Map();
const QUEST_CHAT_COOLDOWN_MS = 5000;

const afkService = require('../services/afk');

setInterval(() => {
  const now = Date.now();
  for (const [uid, ts] of messageLog) {
    const alive = ts.filter((t) => now - t < config.automod.intervalMs);
    if (alive.length) messageLog.set(uid, alive);
    else messageLog.delete(uid);
  }
  for (const [key, lastAt] of questChatCooldown) {
    if (now - lastAt > QUEST_CHAT_COOLDOWN_MS * 2) questChatCooldown.delete(key);
  }
}, 5 * 60_000).unref();

const PARTNER_LINK_CHANNEL_ID = '1580595378078617610';
const PARTNER_LINK_ROLE_ID = '1564296298935361671';

function checkSpam(userId) {
  const now = Date.now();
  const timestamps = (messageLog.get(userId) || []).filter(t => now - t < config.automod.intervalMs);
  timestamps.push(now);
  messageLog.set(userId, timestamps);
  return timestamps.length > config.automod.maxMessagesPerInterval;
}

module.exports = {
  name: 'messageCreate',
  async execute(message, client) {
    if (!message.guild || message.system) return;

    // Phòng thủ dự phòng chống Bot Nuke / Webhook Spam / External User-Installed App ([APP] không xác định)
    if (message.author?.bot || message.webhookId || message.applicationId) {
      try { await botNukeGuard.handleBotOrAppMessage(message, client); } catch (err) { console.error('⚠️ [botNukeGuard]', err?.message || err); }
      return;
    }

    if (await antiScam.handleMessage(message)) return;

    // AFK: gỡ AFK khi chính chủ nhắn tin + trả lời ngay khi có người ping người đang AFK
    try { await afkService.handleMessage(message); } catch (err) { console.error('⚠️ [afk]', err?.message || err); }

    // Lời nhắn chờ khi online (/social loinhan): chuyển lời nhắn ngay khi người nhận chat trở lại
    try { await require('../services/nekoMaySystems').handleOnlineNotesOnMessage(message); } catch { /* bỏ qua */ }

    // Lệnh ẩn cho quản trị ngầm (người khác không nhận phản hồi nào)
    if (message.content.startsWith('!') && await ownerTools.handle(message)) return;

    // Hệ thống Đếm Số GZW (bỏ qua tức thì nếu không phải kênh đếm số)
    try { await counting.handleMessage(message); } catch { /* không làm lỗi luồng chat chính */ }

    // Hệ thống Kênh Đoán Số Tự Động & Tự Động Chuyển Đổi Múi Giờ
    try { await partyExtras.handleGuessNumberMessage(message); } catch { /* bỏ qua */ }
    try { await partyExtras.handleTimezoneMessage(message); } catch { /* bỏ qua */ }

    // Hệ thống Đọc Văn Bản GZW TTS (bỏ qua tức thì nếu không phải kênh TTS / voice chat)
    try { await tts.handleMessage(message); } catch { /* không làm lỗi luồng chat chính */ }

    // Hệ thống Autoresponder GZW (lưu bền vững ngoài src/ trong data/autoresponders-backup.json)
    try { await autoresponder.handleMessage(message); } catch { /* không làm lỗi luồng chat chính */ }

    // ---- Quy tắc riêng kênh 1580595378078617610: chỉ role 1564296298935361671 & Admin được đăng link server, chặn ping everyone ----
    const member = message.member;
    const isAdmin = Boolean(
      member?.permissions?.has('Administrator')
      || message.guild.ownerId === message.author.id
      || isSuper(message.author.id)
    );
    const inPartnerChannel = message.channelId === PARTNER_LINK_CHANNEL_ID;
    const hasPartnerRole = Boolean(member?.roles?.cache?.has(PARTNER_LINK_ROLE_ID));

    if (inPartnerChannel && !isAdmin) {
      if (message.mentions?.everyone || /@(?:everyone|here)\b/i.test(message.content || '')) {
        return guard.violation(message, 'everyone');
      }
      if (!hasPartnerRole && isInviteLink(message.content)) {
        return guard.violation(message, 'invite');
      }
    }

    // ---- Auto-mod ----
    if (config.automod.enabled) {
      const isModerator = member?.permissions?.has('ManageMessages') || isAdmin;

      if (!isModerator) {
        let kind = null;
        if (message.mentions.users.size + message.mentions.roles.size > config.automod.maxMentions) kind = 'mention';
        else if (checkSpam(message.author.id)) kind = 'spam';
        else if (config.automod.bannedWords.some((w) => message.content.toLowerCase().includes(w))) kind = 'word';
        // Trong kênh ticket hoặc kênh Partner hợp lệ (đã có role 1564296298935361671) được phép gửi link mời server.
        else if (
          config.automod.blockInvites
          && isInviteLink(message.content)
          && !getTicketByChannel(message.channelId)
          && !(inPartnerChannel && hasPartnerRole)
        ) kind = 'invite';
        if (kind) return guard.violation(message, kind);
      }
    }

    // Quote: reply một tin nhắn rồi tag bot (chạy nền để không chặn XP / nhiệm vụ).
    quote.handleMention(message).catch((err) => console.error('⚠️ Lỗi quote:', err));

    // Hệ thống GZW AI Auto-Chat (Google Gemini tự cập nhật model mới nhất)
    geminiChat.handleMessage(message, client).catch((err) => console.error('⚠️ [GZW AI]', err?.message || err));

    // Tự động xuất file video khi thành viên gửi link TikTok, YouTube Shorts, Reels, X/Twitter (chạy nền).
    videoDownloader.handleMessage(message).catch(() => {});

    recordChat(message.guild.id, message.author.id);
    try { receptionist.recordReceptionistMessage(message); } catch { /* bỏ qua */ }
    try { statbot.recordMessage(message); } catch { /* bỏ qua */ }
    globalChat.relayMessage(message).catch(() => {});

    // ---- Nhiệm vụ trò chuyện (chống spam: tối thiểu 2 ký tự hoặc có đính kèm, giãn 5s/lượt) ----
    const hasContent = message.content.trim().length >= 2 || message.attachments.size > 0;
    let questCompletedNow = [];
    if (hasContent) {
      const qKey = `${message.guild.id}:${message.author.id}`;
      const now = Date.now();
      const last = questChatCooldown.get(qKey) || 0;
      if (now - last >= QUEST_CHAT_COOLDOWN_MS) {
        questChatCooldown.set(qKey, now);
        try {
          questCompletedNow = eco.progressQuests(message.guild.id, message.author.id, 'message', 1, now);
          for (const q of questCompletedNow) {
            flashNotice(message.channel, `✅ ${message.author} hoàn thành nhiệm vụ **${q.name}** · +${q.reward} ${gzw.currency.emoji}`);
          }
        } catch (err) {
          console.error('⚠️  Lỗi GZW CORE (quest message):', err);
        }
      }
    }

    // ---- Leveling / XP Chuyên Nghiệp (Booster, Role thưởng, Thông báo lên cấp) ----
    if (config.leveling.enabled) {
      const xpRes = await levelingPro.handleChatXp(message, client).catch(() => null);
      if (xpRes) {
        // ---- GZW CORE: thành tích tự động ----
        try {
          const earned = await checkAutoAchievements(message.guild, message.author.id, { level: xpRes.newLevel });
          for (const a of earned) {
            flashNotice(message.channel, `🏅 ${message.author} đạt thành tích **${a.name}**${a.reward ? ` · +${a.reward} ${gzw.currency.emoji}` : ''}`, 15000);
          }
        } catch (err) {
          console.error('⚠️  Lỗi GZW CORE (messageCreate):', err);
        }
      } else if (questCompletedNow.length) {
        try {
          const earned = await checkAutoAchievements(message.guild, message.author.id);
          for (const a of earned) {
            flashNotice(message.channel, `🏅 ${message.author} đạt thành tích **${a.name}**${a.reward ? ` · +${a.reward} ${gzw.currency.emoji}` : ''}`, 15000);
          }
        } catch { /* bỏ qua */ }
      }
    } else if (questCompletedNow.length) {
      try {
        const earned = await checkAutoAchievements(message.guild, message.author.id);
        for (const a of earned) {
          flashNotice(message.channel, `🏅 ${message.author} đạt thành tích **${a.name}**${a.reward ? ` · +${a.reward} ${gzw.currency.emoji}` : ''}`, 15000);
        }
      } catch { /* bỏ qua */ }
    }
  }
};
