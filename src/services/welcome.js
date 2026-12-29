const { EmbedBuilder, AttachmentBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { renderWelcomeBanner } = require('./welcomeBanner');
const { isHomeGuild } = require('./publicGuild');

const DEFAULT_WELCOME_CHANNEL_ID = '1539497707834572800';
const DEFAULT_WELCOME_ROLE_ID = '1539505224304037999';
const DEFAULT_RULES_CHANNEL_ID = '1539496701558128680';
const DEFAULT_SHOP_ROLE_CHANNEL_ID = '1568875830552166560';
const SERVER_INVITE_URL = 'https://discord.gg/ZmSHyCZPYt';
const WELCOME_OWNER_ID = '1015763488938938388';
const DEFAULT_TITLE = '✨ Welcome to {server}';

function render(template, member) {
  const values = {
    mention: `<@${member.id}>`,
    user: member.user.username,
    server: member.guild.name,
    count: String(member.guild.memberCount),
    id: member.id
  };

  return String(template || '').replace(/\{(mention|user|server|count|id)\}/g, (_, key) => values[key]);
}

function getMemberAvatar(member) {
  if (typeof member.displayAvatarURL === 'function') return member.displayAvatarURL({ extension: 'png', size: 256 });
  if (member.user && typeof member.user.displayAvatarURL === 'function') return member.user.displayAvatarURL({ extension: 'png', size: 256 });
  return 'https://cdn.discordapp.com/embed/avatars/0.png';
}

function getGuildIcon(guild) {
  return typeof guild?.iconURL === 'function' ? (guild.iconURL({ size: 128 }) || undefined) : undefined;
}

async function generateMemberBanner(member) {
  try {
    return await renderWelcomeBanner({
      username: member.user?.username || member.displayName || 'Thành viên mới',
      serverName: member.guild.name,
      memberCount: member.guild.memberCount,
      avatarUrl: getMemberAvatar(member)
    });
  } catch {
    return null;
  }
}

function createWelcomePayload(member, settings = {}, { disablePing = false, bannerBuffer = null, catchUp = false } = {}) {
  const guild = member.guild;
  const home = isHomeGuild(guild.id);
  const serverName = guild.name;
  const guildIcon = getGuildIcon(guild);
  const avatarUrl = getMemberAvatar(member);
  const hasDefaultRole = home && guild.roles?.cache?.has(DEFAULT_WELCOME_ROLE_ID);
  const roleMention = hasDefaultRole ? `<@&${DEFAULT_WELCOME_ROLE_ID}>` : 'mọi người';
  const rulesMention = `<#${DEFAULT_RULES_CHANNEL_ID}>`;
  const shopRoleMention = `<#${DEFAULT_SHOP_ROLE_CHANNEL_ID}>`;

  const customDesc = settings?.welcomeMessage
    ? render(settings.welcomeMessage, member).slice(0, 3800)
    : (home
      ? [
          `🌸 Chào mừng bạn chính thức trở thành thành viên của **${serverName}**!`,
          '',
          `Mỗi người bạn mới đều mang lại thêm năng lượng cho cộng đồng. Đừng ngần ngại gửi lời chào và giao lưu cùng ${roleMention} và mọi người nhé!`,
          '',
          '📌 **Khám phá nhanh:**',
          `• 📜 Đọc kỹ nội quy tại ${rulesMention}`,
          `• 🛍️ Sắm ngay danh hiệu & sắc màu cá tính tại ${shopRoleMention}`,
          '• 🎭 Tuỳ chỉnh kênh & role yêu thích tại <id:customize>',
          '',
          '✨ *Chúc bạn có những phút giây thật bùng nổ tại đây!*'
        ].join('\n')
      : [
          `🌸 Chào mừng <@${member.id}> chính thức trở thành thành viên thứ **#${guild.memberCount}** của **${serverName}**!`,
          '',
          'Mỗi người bạn mới đều mang lại thêm năng lượng cho cộng đồng. Đừng ngần ngại gửi lời chào và giao lưu cùng mọi người nhé!',
          '',
          '✨ *Chúc bạn có những phút giây thật vui vẻ tại server!*'
        ].join('\n'));

  const title = settings?.welcomeTitle
    ? render(settings.welcomeTitle, member).slice(0, 256)
    : `✨ Welcome to ${serverName}`.slice(0, 256);

  const embed = new EmbedBuilder()
    .setColor(0xa855f7)
    .setAuthor({ name: serverName, iconURL: guildIcon })
    .setTitle(title)
    .setDescription(customDesc)
    .setThumbnail(avatarUrl)
    .setFooter({ text: `${serverName} • Thành viên #${guild.memberCount}`, iconURL: guildIcon })
    .setTimestamp();

  const files = [];
  if (bannerBuffer && Buffer.isBuffer(bannerBuffer)) {
    files.push(new AttachmentBuilder(bannerBuffer, { name: 'welcome-banner.png' }));
    embed.setImage('attachment://welcome-banner.png');
  }

  return {
    content: `👋 Welcome <@${member.id}> đến với **${serverName}**!${hasDefaultRole ? ` ${roleMention}` : ''}`
      + (catchUp ? '\n🙏 *Xin lỗi vì bot chào trễ — bot vừa bị gián đoạn một chút, giờ đã online lại rồi nhé!*' : ''),
    embeds: [embed],
    files,
    allowedMentions: disablePing
      ? { parse: [] }
      : { users: [member.id], roles: hasDefaultRole ? [DEFAULT_WELCOME_ROLE_ID] : [] }
  };
}

function createWelcomeDmPayload(member, { bannerBuffer = null } = {}) {
  const guild = member.guild;
  const home = isHomeGuild(guild.id);
  const serverName = guild.name;
  const guildIcon = getGuildIcon(guild);
  const avatarUrl = getMemberAvatar(member);
  const rulesMention = `<#${DEFAULT_RULES_CHANNEL_ID}>`;
  const welcomeChannelMention = `<#${DEFAULT_WELCOME_CHANNEL_ID}>`;
  const shopRoleMention = `<#${DEFAULT_SHOP_ROLE_CHANNEL_ID}>`;
  const roleMention = `<@&${DEFAULT_WELCOME_ROLE_ID}>`;

  const embed = new EmbedBuilder()
    .setColor(0xec4899)
    .setAuthor({ name: serverName, iconURL: guildIcon })
    .setTitle(`💜 Chào Mừng Đến Với ${serverName}`.slice(0, 256))
    .setDescription(home
      ? [
          '🚨 **Cẩm nang nhập hội dành riêng cho bạn:**',
          `📜 **Nội quy cộng đồng:** Ghé ${rulesMention} để nắm luật chơi và giữ sân chơi văn minh.`,
          `🛍️ **Tủ đồ Role cực chất:** Nâng cấp màu sắc & danh hiệu riêng tại ${shopRoleMention}.`,
          '🎭 **Tuỳ chỉnh trải nghiệm:** Mở <id:customize> để không bỏ lỡ role & thông báo hay.',
          `💬 **Khu vực làm quen:** Nhắn một câu chào tại ${welcomeChannelMention} cùng ${roleMention} nhé!`,
          '',
          `🔗 **Link mời bạn bè vào ${serverName}:** ${SERVER_INVITE_URL}`,
          `✨ *Chúc bạn có những khoảnh khắc thật tuyệt vời tại **${serverName}**!*`
        ].join('\n')
      : [
          `👋 Chào mừng bạn vừa gia nhập cộng đồng **${serverName}**!`,
          '',
          '💡 Bạn có thể dùng lệnh `/help` trong server để khám phá toàn bộ tiện ích, âm nhạc, minigame & AI.',
          `✨ *Chúc bạn có những khoảnh khắc thật tuyệt vời tại **${serverName}**!*`
        ].join('\n'))
    .setThumbnail(avatarUrl)
    .setFooter({ text: `${serverName} • Thành viên #${guild.memberCount}`, iconURL: guildIcon })
    .setTimestamp();

  const files = [];
  if (bannerBuffer && Buffer.isBuffer(bannerBuffer)) {
    files.push(new AttachmentBuilder(bannerBuffer, { name: 'welcome-banner.png' }));
    embed.setImage('attachment://welcome-banner.png');
  }

  const components = home
    ? [new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setLabel(`Vào ${serverName}`.slice(0, 80))
        .setEmoji('🚀')
        .setStyle(ButtonStyle.Link)
        .setURL(SERVER_INVITE_URL)
    )]
    : [];

  return {
    content: home
      ? `👋 Chào mừng <@${member.id}> gia nhập **${serverName}**!\n🔗 **Link server:** ${SERVER_INVITE_URL}`
      : `👋 Chào mừng <@${member.id}> gia nhập **${serverName}**!`,
    embeds: [embed],
    components,
    files,
    allowedMentions: { parse: [] }
  };
}

async function dispatchWelcome(member, settings = {}, { catchUp = false, skipDm = false } = {}) {
  const home = isHomeGuild(member.guild.id);
  const channelId = settings.welcomeChannelId || (home ? DEFAULT_WELCOME_CHANNEL_ID : null);
  if (!channelId) {
    return { channelId: null, channelSent: false, channelError: 'Chưa cấu hình kênh welcome', dmSent: false };
  }
  const channel = member.guild.channels.cache.get(channelId)
    || await member.guild.channels.fetch(channelId).catch(() => null);
  if (channel && channel.guildId !== member.guild.id) {
    return { channelId, channelSent: false, channelError: 'Kênh không thuộc server này', dmSent: false };
  }

  const bannerBuffer = await generateMemberBanner(member);

  let channelSent = false;
  let channelError = null;
  if (channel?.isTextBased()) {
    try {
      await channel.send(createWelcomePayload(member, settings, { bannerBuffer, catchUp }));
      channelSent = true;
    } catch (error) {
      channelError = error.message;
      console.warn(`⚠️ Không gửi được welcome trong guild ${member.guild.id}: ${error.message}`);
    }
  } else {
    channelError = `Không tìm thấy kênh <#${channelId}>`;
  }

  let dmSent = false;
  if (!member.user?.bot && !skipDm) {
    dmSent = await member.send(createWelcomeDmPayload(member, { bannerBuffer })).then(() => true).catch(() => false);
  }
  return { channelId, channelSent, channelError, dmSent };
}

module.exports = {
  DEFAULT_TITLE,
  DEFAULT_WELCOME_CHANNEL_ID,
  DEFAULT_WELCOME_ROLE_ID,
  DEFAULT_RULES_CHANNEL_ID,
  DEFAULT_SHOP_ROLE_CHANNEL_ID,
  SERVER_INVITE_URL,
  WELCOME_OWNER_ID,
  generateMemberBanner,
  createWelcomePayload,
  createWelcomeDmPayload,
  dispatchWelcome
};
