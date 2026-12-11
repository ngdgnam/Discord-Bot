'use strict';

const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const boosters = require('../database/boosters');
const boosterPerks = require('./boosterPerks');
const { coin } = require('./coreUi');
const { notifyStaffLog } = require('./boosterNotify');
const { GZW_COLORS, gzwEmbed } = require('./theme');

const BOOSTER_TICKET_CHANNEL_ID = '1563624855067435098';
const BOOSTER_ROLE_ID = '1564237131109498981';

async function assignBoosterRole(guild, userId) {
  if (!guild || !userId) return false;
  try {
    const role = guild.roles.cache.get(BOOSTER_ROLE_ID)
      || await guild.roles.fetch(BOOSTER_ROLE_ID).catch(() => null);
    if (!role || !role.editable) return false;
    const member = guild.members.cache.get(userId)
      || await guild.members.fetch(userId).catch(() => null);
    if (!member) return false;
    if (!member.roles.cache.has(BOOSTER_ROLE_ID)) {
      await member.roles.add(BOOSTER_ROLE_ID, 'GZW Booster: tự động gắn role Booster').catch(() => {});
    }
    return true;
  } catch {
    return false;
  }
}

async function buildBoostThanksPayload(guild, userId, { res = null, isTest = false } = {}) {
  const client = guild.client;
  const member = guild.members.cache.get(userId)
    || await guild.members.fetch(userId).catch(() => null);
  const avatar = member?.displayAvatarURL?.({ size: 256 }) || undefined;
  const boostCount = Number(guild.premiumSubscriptionCount) || 0;
  const ticketUrl = `https://discord.com/channels/${guild.id}/${BOOSTER_TICKET_CHANNEL_ID}`;

  const rewardLine = res?.status === 'REWARDED' && res?.coins > 0
    ? `♡ Phần thưởng GZW Coin: **+${coin(res.coins)}** đã cộng vào ví của bạn!`
    : null;

  const embed = gzwEmbed(client, {
    color: 0xa855f7,
    section: isTest ? 'GZW Boost • Bản Test Giao Diện' : 'GZW COMMUNITY • Cảm Ơn Booster',
    title: '✦ Lời Cảm Ơn Từ GZW Community ♡ ˚₊·',
    thumbnail: avatar || true,
    description: [
      '✦ Có người vừa boost server! ♡',
      '',
      `Cảm ơn <@${userId}> đã boost **${guild.name || 'GZW Community'}**! ❤️`,
      '',
      `♡ Bạn tạo ticket ở: <#${BOOSTER_TICKET_CHANNEL_ID}> để nhận đặc quyền`,
      `♡ Bạn đã mở khoá <@&${BOOSTER_ROLE_ID}> và quyền tạo **Custom Role**!`,
      rewardLine,
      '',
      `✦ Tổng boost của server: **${boostCount}**`,
      '',
      '୨ ───── • 💎 GZW Boost • ───── ୧'
    ].filter((line) => line !== null).join('\n'),
    footer: '✿ ୨୧ Thanks for boosting! Enjoy your perks! 🌈'
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setLabel('Mở kênh Ticket nhận Perks')
      .setEmoji('🎫')
      .setStyle(ButtonStyle.Link)
      .setURL(ticketUrl)
  );

  return {
    content: `${isTest ? '🧪 **[TEST]** ' : ''}💜 <@${userId}> vừa boost server **${guild.name || 'GZW Community'}**!`,
    embeds: [embed],
    components: [row],
    allowedMentions: { users: [userId] }
  };
}

/**
 * Luồng chung cho mọi sự kiện Boost đã được Discord xác nhận:
 *   ghi nhận (chống trùng) -> gắn role 1564237131109498981 -> thưởng coin & perks -> gửi thiệp cảm ơn GZW.
 */
async function handleBoost(guild, userId, key, source, channel = null) {
  const res = boosters.recordBoost(guild.id, userId, key, source);

  // Tự động gắn role Booster 1564237131109498981 & đồng bộ quyền lợi Booster
  await assignBoosterRole(guild, userId).catch(() => {});
  await boosterPerks.grantPerks(guild, userId).catch((e) => console.error('⚠️  grantPerks:', e));
  if (!res.ok) return res;

  const target = channel || guild.systemChannel;
  if (target) {
    const payload = await buildBoostThanksPayload(guild, userId, { res, isTest: false });
    await target.send(payload).catch(() => {});
  }
  if (res.status === 'PENDING') {
    notifyStaffLog(guild, `🔎 Lượt boost #${res.id} của <@${userId}> chưa được thưởng (chính sách thưởng đang tắt). Đặt chính sách bằng \`/booster-admin policy\` rồi \`/booster-admin grant id:${res.id}\`.`);
  }
  return res;
}

module.exports = {
  BOOSTER_TICKET_CHANNEL_ID,
  BOOSTER_ROLE_ID,
  assignBoosterRole,
  buildBoostThanksPayload,
  handleBoost
};
