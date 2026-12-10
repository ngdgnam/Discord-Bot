'use strict';

/**
 * Vẽ thẻ Quote GZW (PNG 1200x630) bằng resvg. Font đi kèm trong src/assets/fonts nên hiển thị
 * giống nhau trên mọi hosting; emoji được chèn dưới dạng ảnh (resvg không vẽ được emoji màu).
 */

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

let renderAsync = null;
try {
  ({ renderAsync } = require('@resvg/resvg-js'));
} catch {
  renderAsync = null;
}

const W = 1200;
const H = 630;
const FONT_DIR = path.join(__dirname, '..', 'assets', 'fonts');
const TWEMOJI = 'https://cdn.jsdelivr.net/gh/jdecked/twemoji@15.1.0/assets/72x72';
const MAX_EMOJI_IMAGES = 24;

// Tối đa 25 mục mỗi danh sách (giới hạn menu chọn / choices của Discord).
const FONTS = {
  vietnam: { label: 'Be Vietnam Pro', family: 'Be Vietnam Pro', file: 'BeVietnamPro-Regular.ttf' },
  mplus: { label: 'M PLUS Rounded 1c', family: 'Rounded Mplus 1c', file: 'MPLUSRounded1c-Regular.ttf' },
  dela: { label: 'Dela Gothic One', family: 'Dela Gothic One', file: 'DelaGothicOne-Regular.ttf' },
  anton: { label: 'Anton', family: 'Anton', file: 'Anton-Regular.ttf' },
  vina: { label: 'Vina Sans', family: 'Vina Sans', file: 'VinaSans-Regular.ttf' },
  chakra: { label: 'Chakra Petch', family: 'Chakra Petch', file: 'ChakraPetch-Regular.ttf' },
  bangers: { label: 'Bangers', family: 'Bangers', file: 'Bangers-Regular.ttf' },
  comfortaa: { label: 'Comfortaa', family: 'Comfortaa', file: 'Comfortaa.ttf' },
  playfair: { label: 'Playfair Display', family: 'Playfair Display', file: 'PlayfairDisplay.ttf' },
  script: { label: 'Dancing Script', family: 'Dancing Script', file: 'DancingScript.ttf' },
  charm: { label: 'Charm', family: 'Charm', file: 'Charm-Regular.ttf' },
  pacifico: { label: 'Pacifico', family: 'Pacifico', file: 'Pacifico-Regular.ttf' },
  lobster: { label: 'Lobster', family: 'Lobster', file: 'Lobster-Regular.ttf' },
  pattaya: { label: 'Pattaya', family: 'Pattaya', file: 'Pattaya-Regular.ttf' },
  patrick: { label: 'Patrick Hand', family: 'Patrick Hand', file: 'PatrickHand-Regular.ttf' },
  itim: { label: 'Itim', family: 'Itim', file: 'Itim-Regular.ttf' }
};

const dark = (label, emoji, bg, accent) => ({ label, emoji, bg, accent, fg: '#f8fafc', sub: '#b6bfd0' });
const light = (label, emoji, bg, accent) => ({ label, emoji, bg, accent, fg: '#1b1430', sub: '#4b4563' });

const THEMES = {
  gzw: dark('GZW Neon (mặc định)', '💜', ['#05040b', '#130922', '#061224'], ['#38bdf8', '#a855f7', '#ec4899']),
  black: dark('Đen tuyền', '⚫', ['#000000', '#000000'], ['#e5e7eb', '#9ca3af', '#e5e7eb']),
  white: light('Trắng tinh', '⚪', ['#ffffff', '#f1f5f9'], ['#334155', '#64748b', '#334155']),
  midnight: dark('Midnight', '🌌', ['#020617', '#172554'], ['#60a5fa', '#818cf8', '#c084fc']),
  aurora: dark('Aurora', '🌠', ['#07145c', '#065f66', '#0f7a3d'], ['#67e8f9', '#34d399', '#a3e635']),
  ocean: dark('Đại dương', '🌊', ['#031a2e', '#075985'], ['#22d3ee', '#38bdf8', '#a5f3fc']),
  emerald: dark('Ngọc lục bảo', '🍀', ['#021a12', '#065f46'], ['#34d399', '#6ee7b7', '#fde68a']),
  crimson: dark('Đỏ thẫm', '🩸', ['#12030a', '#6b0f2a'], ['#fb7185', '#f43f5e', '#fdba74']),
  sunset: dark('Hoàng hôn', '🌇', ['#2a0a3d', '#9d174d', '#b45309'], ['#fbbf24', '#fb7185', '#c084fc']),
  sepia: dark('Sepia', '📜', ['#3b2507', '#8a5a10'], ['#fcd34d', '#f59e0b', '#fde68a']),
  sakura: light('Sakura', '🌸', ['#fff1f5', '#fbcfe8'], ['#db2777', '#f472b6', '#a855f7']),
  mint: light('Mint Apple', '🍏', ['#ecfdf5', '#d9f99d'], ['#059669', '#65a30d', '#0d9488']),
  citrus: light('Citrus Sherbet', '🍋', ['#fef9c3', '#fed7aa'], ['#ea580c', '#ca8a04', '#db2777']),
  raincloud: light('Retro Raincloud', '🌦️', ['#cffafe', '#fbd5d5'], ['#0e7490', '#7c3aed', '#be185d']),
  lavender: light('Lavender', '🪻', ['#f5f3ff', '#ddd6fe'], ['#7c3aed', '#6366f1', '#db2777'])
};

const DEFAULT_STYLE = Object.freeze({ font: 'vietnam', theme: 'gzw', bw: false, flip: false, bold: false, invert: false });

function normalizeStyle(style = {}) {
  const out = { ...DEFAULT_STYLE, ...style };
  if (!Object.hasOwn(FONTS, out.font)) out.font = DEFAULT_STYLE.font;
  if (!Object.hasOwn(THEMES, out.theme)) out.theme = DEFAULT_STYLE.theme;
  return out;
}

/** Màu thực tế của thẻ; "invert" đổi nền tối <-> sáng nhưng giữ màu nhấn của theme. */
function paletteFor(style) {
  const theme = THEMES[style.theme] || THEMES.gzw;
  if (!style.invert) return theme;
  return theme.fg === '#f8fafc'
    ? light(theme.label, theme.emoji, ['#ffffff', '#eceaf6'], theme.accent.map((c) => shade(c, 0.7)))
    : dark(theme.label, theme.emoji, ['#08060f', '#1a1130'], theme.accent);
}

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (shift) => Math.round(((n >> shift) & 255) * k).toString(16).padStart(2, '0');
  return `#${ch(16)}${ch(8)}${ch(0)}`;
}

// ---------------------------------------------------------------------------
// Đo bề rộng chữ: đọc cmap + hmtx trực tiếp từ file TTF để xuống dòng chính xác theo từng font.
// ---------------------------------------------------------------------------
const metricsCache = new Map();

function parseMetrics(buf) {
  const tables = {};
  for (let i = 0; i < buf.readUInt16BE(4); i++) {
    const rec = 12 + i * 16;
    tables[buf.toString('latin1', rec, rec + 4)] = buf.readUInt32BE(rec + 8);
  }
  const upm = buf.readUInt16BE(tables.head + 18);
  const numH = buf.readUInt16BE(tables.hhea + 34);
  const advance = (glyph) => buf.readUInt16BE(tables.hmtx + Math.min(glyph, numH - 1) * 4);

  const cmap = new Map();
  const base = tables.cmap;
  const subtables = [];
  for (let i = 0; i < buf.readUInt16BE(base + 2); i++) subtables.push(base + buf.readUInt32BE(base + 4 + i * 8 + 4));
  const format12 = subtables.find((o) => buf.readUInt16BE(o) === 12);
  const format4 = subtables.find((o) => buf.readUInt16BE(o) === 4);

  if (format12 !== undefined) {
    for (let g = 0; g < buf.readUInt32BE(format12 + 12); g++) {
      const rec = format12 + 16 + g * 12;
      const start = buf.readUInt32BE(rec);
      const end = buf.readUInt32BE(rec + 4);
      const glyph = buf.readUInt32BE(rec + 8);
      for (let cp = start; cp <= end; cp++) cmap.set(cp, glyph + cp - start);
    }
  } else if (format4 !== undefined) {
    const segX2 = buf.readUInt16BE(format4 + 6);
    const ends = format4 + 14;
    const starts = ends + segX2 + 2;
    const deltas = starts + segX2;
    const ranges = deltas + segX2;
    for (let s = 0; s < segX2; s += 2) {
      const end = buf.readUInt16BE(ends + s);
      const start = buf.readUInt16BE(starts + s);
      const delta = buf.readUInt16BE(deltas + s);
      const range = buf.readUInt16BE(ranges + s);
      for (let cp = start; cp <= end && cp !== 0xffff; cp++) {
        let glyph = range ? buf.readUInt16BE(ranges + s + range + (cp - start) * 2) : cp;
        if (!range || glyph) glyph = (glyph + delta) & 0xffff;
        if (glyph) cmap.set(cp, glyph);
      }
    }
  }
  return { upm, cmap, advance };
}

function metricsFor(fontKey) {
  if (!metricsCache.has(fontKey)) {
    metricsCache.set(fontKey, parseMetrics(fs.readFileSync(path.join(FONT_DIR, FONTS[fontKey].file))));
  }
  return metricsCache.get(fontKey);
}

function textWidth(text, fontKey, size) {
  const primary = metricsFor(fontKey);
  let total = 0;
  for (const char of text) {
    const cp = char.codePointAt(0);
    let m = primary;
    if (!m.cmap.has(cp)) m = metricsFor('mplus'); // font dự phòng (có cả tiếng Nhật)
    total += m.cmap.has(cp) ? (m.advance(m.cmap.get(cp)) / m.upm) * size : size;
  }
  return total;
}

// ---------------------------------------------------------------------------
// Tách chữ / emoji và xuống dòng
// ---------------------------------------------------------------------------
const segmenter = new Intl.Segmenter('vi', { granularity: 'grapheme' });
const CUSTOM_EMOJI = /<a?:(\w{2,32}):(\d{15,22})>/g;
const isEmoji = (g) => /\p{Emoji_Presentation}|\p{Regional_Indicator}|⃣|\p{Extended_Pictographic}️/u.test(g);

function twemojiUrl(grapheme) {
  const clean = grapheme.includes('‍') ? grapheme : grapheme.replace(/️/g, '');
  return `${TWEMOJI}/${[...clean].map((c) => c.codePointAt(0).toString(16)).join('-')}.png`;
}

/** Bỏ ký tự điều khiển / surrogate lẻ khiến XML không hợp lệ. */
function xmlSafe(str) {
  return String(str ?? '').toWellFormed().replace(/[\u0000-\u0008\u000b-\u001f\u007f￾￿]/g, '');
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Chuỗi -> danh sách "từ", mỗi từ gồm các mảnh { t: chữ } hoặc { url: ảnh emoji }. */
function tokenizeLine(line) {
  const words = [];
  let word = [];
  const flush = () => { if (word.length) words.push(word); word = []; };
  const pushText = (g) => {
    const last = word[word.length - 1];
    if (last && last.t !== undefined) last.t += g;
    else word.push({ t: g });
  };
  const pushPlain = (chunk) => {
    for (const { segment } of segmenter.segment(chunk)) {
      if (/^\s+$/u.test(segment)) flush();
      else if (isEmoji(segment)) word.push({ url: twemojiUrl(segment), alt: segment });
      else pushText(segment);
    }
  };
  let cursor = 0;
  for (const match of line.matchAll(CUSTOM_EMOJI)) {
    pushPlain(line.slice(cursor, match.index));
    word.push({ url: `https://cdn.discordapp.com/emojis/${match[2]}.png?size=96`, alt: `:${match[1]}:` });
    cursor = match.index + match[0].length;
  }
  pushPlain(line.slice(cursor));
  flush();
  return words;
}

const pieceWidth = (p, font, size) => (p.url ? size * 1.12 : textWidth(p.t, font, size));
const wordWidth = (word, font, size) => word.reduce((sum, p) => sum + pieceWidth(p, font, size), 0);

/** Từ dài hơn cả dòng (link, tiếng Nhật không dấu cách) thì cắt theo ký tự. */
function splitLongWord(word, font, size, maxWidth) {
  const parts = [[]];
  let width = 0;
  for (const piece of word) {
    const atoms = piece.url ? [piece] : [...segmenter.segment(piece.t)].map((s) => ({ t: s.segment }));
    for (const atom of atoms) {
      const w = pieceWidth(atom, font, size);
      if (width + w > maxWidth && parts[parts.length - 1].length) { parts.push([]); width = 0; }
      const current = parts[parts.length - 1];
      const last = current[current.length - 1];
      if (atom.t !== undefined && last?.t !== undefined) last.t += atom.t;
      else current.push({ ...atom });
      width += w;
    }
  }
  return parts;
}

/** Trả về các dòng; mỗi dòng là { pieces, width }. */
function wrapText(text, font, size, maxWidth) {
  const space = textWidth(' ', font, size);
  const lines = [];
  for (const raw of text.split('\n')) {
    let line = { pieces: [], width: 0 };
    const commit = () => { if (line.pieces.length) lines.push(line); line = { pieces: [], width: 0 }; };
    for (const word of tokenizeLine(raw)) {
      const chunks = wordWidth(word, font, size) > maxWidth ? splitLongWord(word, font, size, maxWidth) : [word];
      for (const chunk of chunks) {
        const w = wordWidth(chunk, font, size);
        if (line.pieces.length && line.width + space + w > maxWidth) commit();
        if (line.pieces.length) {
          line.width += space;
          const last = line.pieces[line.pieces.length - 1];
          if (last.t !== undefined) last.t += ' ';
          else line.pieces.push({ t: ' ' });
        }
        for (const p of chunk) {
          const last = line.pieces[line.pieces.length - 1];
          if (p.t !== undefined && last?.t !== undefined) last.t += p.t;
          else line.pieces.push({ ...p });
        }
        line.width += w;
      }
    }
    commit();
  }
  return lines;
}

/** Chọn cỡ chữ lớn nhất vừa khung; vẫn không vừa thì cắt bớt và thêm "…". */
function fitText(text, font, maxWidth, maxHeight, maxSize = 66, minSize = 26) {
  for (let size = maxSize; size >= minSize; size -= 2) {
    const lines = wrapText(text, font, size, maxWidth);
    if (lines.length * size * 1.4 <= maxHeight) return { size, lines };
  }
  const lines = wrapText(text, font, minSize, maxWidth);
  const max = Math.floor(maxHeight / (minSize * 1.4));
  const cut = lines.slice(0, max);
  if (lines.length > max) {
    cut[max - 1].pieces.push({ t: '…' });
    cut[max - 1].width += textWidth('…', font, minSize);
  }
  return { size: minSize, lines: cut };
}

// ---------------------------------------------------------------------------
// Ảnh ngoài (avatar, emoji)
// ---------------------------------------------------------------------------
const imageCache = new Map();

async function fetchImage(url, timeoutMs = 4500) {
  if (!url) return null;
  if (imageCache.has(url)) return imageCache.get(url);
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > 4 * 1024 * 1024) return null;
    const mime = buf[0] === 0xff ? 'image/jpeg' : buf[0] === 0x47 ? 'image/gif' : 'image/png';
    const uri = `data:${mime};base64,${buf.toString('base64')}`;
    if (buf.length <= 128 * 1024) {
      if (imageCache.size >= 200) imageCache.delete(imageCache.keys().next().value);
      imageCache.set(url, uri);
    }
    return uri;
  } catch {
    return null;
  }
}

async function loadEmoji(lines) {
  const urls = [...new Set(lines.flatMap((l) => l.pieces.filter((p) => p.url).map((p) => p.url)))].slice(0, MAX_EMOJI_IMAGES);
  const loaded = await Promise.all(urls.map((u) => fetchImage(u, 3500)));
  return new Map(urls.map((u, i) => [u, loaded[i]]));
}

/** Vẽ một dòng căn giữa tại cx. */
function lineSvg(line, { cx, y, size, font, fill, bold, emoji, opacity = 1 }) {
  const attrs = `y="${y}" fill="${fill}" fill-opacity="${opacity}" font-size="${size}" font-family="${FONTS[font].family}, Rounded Mplus 1c"`
    + (bold ? ` stroke="${fill}" stroke-width="${(size * 0.034).toFixed(2)}" stroke-linejoin="round"` : '');
  if (!line.pieces.some((p) => p.url)) {
    const text = line.pieces.map((p) => p.t).join('');
    return `<text x="${cx}" text-anchor="middle" ${attrs} xml:space="preserve">${esc(text)}</text>`;
  }
  let x = cx - line.width / 2;
  return line.pieces.map((p) => {
    const at = x;
    x += pieceWidth(p, font, size);
    if (!p.url) return `<text x="${at.toFixed(1)}" ${attrs} xml:space="preserve">${esc(p.t)}</text>`;
    const uri = emoji.get(p.url);
    if (!uri) return '';
    return `<image href="${uri}" x="${(at + size * 0.06).toFixed(1)}" y="${(y - size * 0.86).toFixed(1)}" width="${size}" height="${size}"/>`;
  }).join('');
}

function brackets(accent, pad = 20, len = 34) {
  const [a, b, c] = accent;
  const path_ = (d, color) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round"/>`;
  return path_(`M ${pad} ${pad + len} V ${pad} H ${pad + len}`, a)
    + path_(`M ${W - pad - len} ${pad} H ${W - pad} V ${pad + len}`, c)
    + path_(`M ${pad} ${H - pad - len} V ${H - pad} H ${pad + len}`, b)
    + path_(`M ${W - pad - len} ${H - pad} H ${W - pad} V ${H - pad - len}`, a);
}

async function buildQuoteSvg({ text, name, username, avatarUrl, id, style: rawStyle }) {
  const style = normalizeStyle(rawStyle);
  const p = paletteFor(style);
  const [a, b, c] = p.accent;
  const font = style.font;

  const avatarSize = H;
  const avatarX = style.flip ? W - avatarSize : 0;
  const cx = style.flip ? 330 : W - 330;
  const maxWidth = 500;

  const quote = fitText(xmlSafe(text), font, maxWidth, 330);
  const author = fitText(`— ${xmlSafe(name).normalize('NFKC')}`, font, maxWidth, 48, 32, 24);
  const handle = fitText(`@${xmlSafe(username)}`, 'vietnam', maxWidth, 32, 21, 18);
  const [avatar, emoji] = await Promise.all([
    fetchImage(avatarUrl),
    loadEmoji([...quote.lines, ...author.lines])
  ]);

  // Khối chữ (quote + tên) căn giữa theo chiều dọc.
  const lineHeight = quote.size * 1.4;
  const blockHeight = quote.lines.length * lineHeight + 110;
  let y = (H - blockHeight) / 2 + quote.size;
  const body = quote.lines.map((line) => {
    const out = lineSvg(line, { cx, y, size: quote.size, font, fill: p.fg, bold: style.bold, emoji });
    y += lineHeight;
    return out;
  }).join('');
  const dividerY = y - quote.size * 0.55;
  const authorY = dividerY + 54;
  const authorSvg = lineSvg(author.lines[0], { cx, y: authorY, size: author.size, font, fill: p.fg, emoji });
  const handleSvg = lineSvg(handle.lines[0], { cx, y: authorY + 34, size: handle.size, font: 'vietnam', fill: p.sub, emoji });

  const avatarLayer = avatar
    ? `<image href="${avatar}" x="${avatarX}" y="0" width="${avatarSize}" height="${avatarSize}" preserveAspectRatio="xMidYMid slice"${style.bw ? ' filter="url(#bw)"' : ''}/>`
    : `<rect x="${avatarX}" width="${avatarSize}" height="${H}" fill="${b}" fill-opacity="0.25"/>
       <text x="${avatarX + avatarSize / 2}" y="${H / 2 + 80}" text-anchor="middle" font-size="230" font-family="Dela Gothic One" fill="${p.fg}" fill-opacity="0.7">${esc((xmlSafe(name).trim()[0] || 'G').toUpperCase())}</text>`;

  const stops = p.bg.map((color, i) => `<stop offset="${(i / (p.bg.length - 1)) * 100}%" stop-color="${color}"/>`).join('');
  const [from, to] = style.flip ? ['100%', '0%'] : ['0%', '100%'];

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs>
  <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">${stops}</linearGradient>
  <linearGradient id="fade" x1="${from}" y1="0%" x2="${to}" y2="0%">
    <stop offset="0%" stop-color="#fff"/><stop offset="45%" stop-color="#fff"/><stop offset="100%" stop-color="#000"/>
  </linearGradient>
  <mask id="avatarMask" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}">
    <rect x="${avatarX}" width="${avatarSize}" height="${H}" fill="url(#fade)"/>
  </mask>
  <filter id="bw"><feColorMatrix type="saturate" values="0"/></filter>
  <radialGradient id="glowA" cx="${style.flip ? '10%' : '90%'}" cy="10%" r="48%">
    <stop offset="0%" stop-color="${b}" stop-opacity="0.30"/><stop offset="100%" stop-color="${b}" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="glowB" cx="${style.flip ? '35%' : '65%'}" cy="108%" r="48%">
    <stop offset="0%" stop-color="${c}" stop-opacity="0.24"/><stop offset="100%" stop-color="${c}" stop-opacity="0"/>
  </radialGradient>
  <linearGradient id="line" x1="0%" y1="0%" x2="100%" y2="0%">
    <stop offset="0%" stop-color="${a}"/><stop offset="50%" stop-color="${b}"/><stop offset="100%" stop-color="${c}"/>
  </linearGradient>
</defs>
<rect width="${W}" height="${H}" fill="url(#bg)"/>
<g mask="url(#avatarMask)">${avatarLayer}</g>
<rect width="${W}" height="${H}" fill="url(#glowA)"/>
<rect width="${W}" height="${H}" fill="url(#glowB)"/>
<text x="${cx}" y="116" text-anchor="middle" font-size="150" font-family="Playfair Display" fill="${b}" fill-opacity="0.35">“</text>
${body}
<rect x="${cx - 60}" y="${dividerY}" width="120" height="4" rx="2" fill="url(#line)"/>
${authorSvg}
${handleSvg}
${brackets(p.accent)}
<text x="${style.flip ? 66 : W - 66}" y="${H - 30}" text-anchor="${style.flip ? 'start' : 'end'}" font-size="16" letter-spacing="2" font-family="Chakra Petch" fill="${p.sub}">GZW • QUOTE${id ? ` #${Number(id)}` : ''}</text>
</svg>`;
}

const fontFiles = () => Object.values(FONTS).map((f) => path.join(FONT_DIR, f.file));

/** Trả về Buffer PNG, hoặc null nếu hosting thiếu @resvg/resvg-js. */
async function renderQuoteCard(card) {
  if (!renderAsync) return null;
  const svg = await buildQuoteSvg(card);
  const image = await renderAsync(svg, {
    font: { fontFiles: fontFiles(), loadSystemFonts: false, defaultFontFamily: 'Be Vietnam Pro' }
  });
  return image.asPng();
}

/** PNG -> GIF 1 khung hình (để lưu vào mục GIF yêu thích của Discord). */
function pngToGif(png, timeoutMs = 20_000) {
  let ffmpeg = process.env.FFMPEG_PATH;
  if (!ffmpeg) {
    try { ffmpeg = require('ffmpeg-static'); } catch { /* dùng ffmpeg hệ thống */ }
  }
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpeg || 'ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-f', 'png_pipe', '-i', 'pipe:0',
      '-vf', 'scale=800:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse',
      '-f', 'gif', 'pipe:1'
    ], { windowsHide: true });
    const chunks = [];
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', (d) => chunks.push(d));
    child.stderr.resume();
    child.stdin.on('error', () => {});
    child.on('error', (err) => { clearTimeout(timer); reject(err); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0 && chunks.length) resolve(Buffer.concat(chunks));
      else reject(new Error(`ffmpeg thoát mã ${code}`));
    });
    child.stdin.end(png);
  });
}

module.exports = {
  FONTS, THEMES, DEFAULT_STYLE, normalizeStyle, paletteFor,
  textWidth, wrapText, fitText, tokenizeLine, buildQuoteSvg, renderQuoteCard, pngToGif
};
