'use strict';

/** Xuất đoạn chat của kênh ticket thành file HTML (nền đen, nhấn tím/hồng/xanh). */

const MAX_MESSAGES = 3000;
const MAX_BYTES = 7 * 1024 * 1024; // dưới giới hạn upload của Discord

const esc = (s) => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const timeVn = (ms) => new Date(ms || 0).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false });

/** Lấy toàn bộ tin nhắn (cũ -> mới). Ném lỗi nếu không đọc được kênh. */
async function fetchChannelMessages(channel, max = MAX_MESSAGES) {
  const all = [];
  let before;
  while (all.length < max) {
    const page = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    const list = [...page.values()];
    if (!list.length) break;
    all.push(...list);
    before = list.reduce((oldest, m) => (BigInt(m.id) < BigInt(oldest) ? m.id : oldest), list[0].id);
    if (list.length < 100) break;
  }
  return all.sort((a, b) => a.createdTimestamp - b.createdTimestamp);
}

function readableText(text, message) {
  const guild = message.guild;
  return String(text || '')
    .replace(/<@!?(\d+)>/g, (m, id) => {
      const u = message.mentions?.users?.get(id) || guild?.members?.cache?.get(id)?.user;
      return u ? `@${u.username}` : m;
    })
    .replace(/<@&(\d+)>/g, (m, id) => (guild?.roles?.cache?.get(id) ? `@${guild.roles.cache.get(id).name}` : m))
    .replace(/<#(\d+)>/g, (m, id) => (guild?.channels?.cache?.get(id) ? `#${guild.channels.cache.get(id).name}` : m))
    .replace(/<t:(\d+)(?::\w)?>/g, (m, sec) => timeVn(Number(sec) * 1000));
}

function renderMessage(message) {
  const author = message.author || {};
  const parts = [`<div class="head"><b class="${author.bot ? 'bot' : 'user'}">${esc(author.globalName || author.username || 'Không rõ')}</b>`
    + `${author.bot ? '<i>BOT</i>' : ''}<small>${esc(author.id)} • ${esc(timeVn(message.createdTimestamp))}</small></div>`];
  if (message.content) parts.push(`<div class="text">${esc(readableText(message.content, message))}</div>`);
  for (const embed of message.embeds || []) {
    const fields = (embed.fields || [])
      .map((f) => `<div class="field"><b>${esc(f.name)}</b><div class="text">${esc(readableText(f.value, message))}</div></div>`)
      .join('');
    parts.push(`<div class="embed">${embed.title ? `<b>${esc(readableText(embed.title, message))}</b>` : ''}`
      + `${embed.description ? `<div class="text">${esc(readableText(embed.description, message))}</div>` : ''}${fields}</div>`);
  }
  for (const file of message.attachments?.values?.() || []) {
    parts.push(`<div>📎 <a href="${esc(file.url)}">${esc(file.name || file.url)}</a></div>`);
  }
  for (const sticker of message.stickers?.values?.() || []) parts.push(`<div>🏷️ Sticker: ${esc(sticker.name)}</div>`);
  return `<div class="msg">${parts.join('')}</div>`;
}

/** @param {{title:string, info:Array<[string,string]>, messages:Array}} data */
function buildTranscriptHtml({ title, info = [], messages = [] }) {
  const head = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>
body{margin:0;padding:24px 16px;background:#07060d;color:#e8e6f5;font:15px/1.5 "Segoe UI",Arial,sans-serif}
main{max-width:860px;margin:auto}h1{margin:0 0 12px;color:#a855f7;font-size:22px}
.info{border:1px solid #2a2342;border-left:4px solid #ec4899;border-radius:10px;padding:12px 16px;background:#12101f;margin-bottom:20px}
.msg{padding:10px 0;border-top:1px solid #1d1930}.head small{color:#7f7a99;margin-left:8px}
.user{color:#38bdf8}.bot{color:#ec4899}i{font-size:10px;font-style:normal;background:#7c3aed;border-radius:4px;padding:1px 5px;margin-left:6px}
.text{white-space:pre-wrap;overflow-wrap:anywhere}.embed{border-left:4px solid #8b5cf6;background:#12101f;border-radius:8px;padding:10px 14px;margin-top:6px}
.field{margin-top:8px}a{color:#38bdf8}</style></head><body><main><h1>${esc(title)}</h1>
<div class="info">${info.map(([k, v]) => `<div><b>${esc(k)}:</b> ${esc(v)}</div>`).join('')}</div>`;
  const foot = '</main></body></html>';

  // Giữ các tin mới nhất nếu vượt giới hạn dung lượng.
  const blocks = [];
  let size = Buffer.byteLength(head + foot);
  let skipped = 0;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const block = renderMessage(messages[i]);
    size += Buffer.byteLength(block);
    if (size > MAX_BYTES) { skipped = i + 1; break; }
    blocks.unshift(block);
  }
  const note = skipped ? `<p>⚠️ Đã lược bỏ ${skipped} tin nhắn cũ nhất do file quá lớn.</p>` : '';
  return head + note + blocks.join('\n') + foot;
}

module.exports = { fetchChannelMessages, buildTranscriptHtml, MAX_MESSAGES };
