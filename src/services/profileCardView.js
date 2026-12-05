'use strict';

const fs = require('fs');
const {
  ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle,
  ContainerBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder,
  SectionBuilder, SeparatorBuilder, SeparatorSpacingSize,
  TextDisplayBuilder, ThumbnailBuilder
} = require('discord.js');
const store = require('../database/profileCards');

const ACCENT = 0xffffff;
const esc = (text) => String(text ?? '').replace(/([\\*_~`|>#[\]])/g, '\\$1');
const italic = (text) => String(text).split('\n').filter((line) => line.trim()).map((line) => `*${esc(line)}*`).join('\n');
const divider = () => new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);

function buildView(profile, page, { likes = 0, liked = false, canLike = true, disabled = false } = {}) {
  const items = profile.media.filter((name) => fs.existsSync(store.mediaPath(name)));
  const total = items.length;
  const current = total ? ((page % total) + total) % total : 0;
  const files = new Map();
  const attach = (name) => {
    if (!files.has(name)) files.set(name, new AttachmentBuilder(store.mediaPath(name), { name }));
    return `attachment://${name}`;
  };

  const container = new ContainerBuilder().setAccentColor(ACCENT);
  const headText = new TextDisplayBuilder().setContent(`${profile.nickname ? `-# ✦ ${esc(profile.nickname)} ✦\n` : ''}## ${esc(profile.name)}`);
  const thumb = items.find((name) => !store.isVideo(name));
  if (thumb) {
    container.addSectionComponents(new SectionBuilder().addTextDisplayComponents(headText).setThumbnailAccessory(new ThumbnailBuilder().setURL(attach(thumb))));
  } else {
    container.addTextDisplayComponents(headText);
  }

  container.addSeparatorComponents(divider());
  const lines = [`🎂 ${profile.age} tuổi`];
  if (profile.hobbies) lines.push(`🎯 Sở thích: ${profile.hobbies}`);
  if (profile.bio) lines.push(`💬 ${profile.bio}`);
  container.addTextDisplayComponents(new TextDisplayBuilder().setContent(italic(lines.join('\n'))));

  if (total) {
    container.addSeparatorComponents(divider());
    container.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(attach(items[current]))));
  }

  const buttons = [];
  if (total > 1) {
    buttons.push(
      new ButtonBuilder().setCustomId('hoso_prev').setEmoji('⬅️').setStyle(ButtonStyle.Secondary).setDisabled(disabled),
      new ButtonBuilder().setCustomId('hoso_page').setLabel(`${current + 1} / ${total}`).setStyle(ButtonStyle.Secondary).setDisabled(true),
      new ButtonBuilder().setCustomId('hoso_next').setEmoji('➡️').setStyle(ButtonStyle.Secondary).setDisabled(disabled)
    );
  }
  buttons.push(new ButtonBuilder().setCustomId('hoso_like').setEmoji('💖').setLabel(String(likes)).setStyle(liked ? ButtonStyle.Success : ButtonStyle.Secondary).setDisabled(disabled || !canLike));

  container.addSeparatorComponents(divider());
  container.addActionRowComponents(new ActionRowBuilder().addComponents(buttons));
  container.addTextDisplayComponents(new TextDisplayBuilder().setContent(`**${likes} lượt thích** · 🕒 cập nhật <t:${Math.floor(profile.updatedAt / 1000)}:R>`));
  return { container, files: [...files.values()], page: current };
}

module.exports = { buildView };
