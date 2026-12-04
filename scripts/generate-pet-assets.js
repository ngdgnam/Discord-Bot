const fs = require('node:fs');
const path = require('node:path');
const { createCanvas } = require('@napi-rs/canvas');
const { GIFEncoder, quantize, applyPalette } = require('gifenc');
const { zodiacPets, sinPets, legacyPets } = require('../src/services/petCatalog');

const ROOT = path.join(__dirname, '..', 'assets', 'pets');
const WIDTH = 320;
const HEIGHT = 240;
const FRAMES = 4;

function colorRgb(hex) {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function mixColors(first, second) {
  const a = colorRgb(first);
  const b = colorRgb(second);
  return `#${a.map((value, index) => Math.round((value + b[index]) / 2).toString(16).padStart(2, '0')).join('')}`;
}

function drawStar(ctx, x, y, radius, rotation, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let point = 0; point < 10; point += 1) {
    const r = point % 2 ? radius * 0.42 : radius;
    const angle = -Math.PI / 2 + point * Math.PI / 5;
    const px = Math.cos(angle) * r;
    const py = Math.sin(angle) * r;
    if (point === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawPet(ctx, pet, x, y, radius, color, offset) {
  const bob = Math.sin(offset) * 5;
  const cy = y + bob;
  ctx.save();
  ctx.translate(x, cy);

  if (pet.archetype === 'mane') {
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.arc(0, 0, radius + 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  if (pet.archetype === 'horns') {
    ctx.strokeStyle = color;
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    for (const direction of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(direction * radius * 0.55, -radius * 0.55);
      ctx.quadraticCurveTo(direction * radius * 1.08, -radius * 1.45, direction * radius * 0.48, -radius * 1.22);
      ctx.stroke();
    }
  } else if (pet.archetype === 'wings') {
    ctx.fillStyle = color;
    for (const direction of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(direction * radius * 0.96, -8, 24, 42, direction * -0.5, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (pet.archetype === 'twins') {
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.8;
    ctx.beginPath();
    ctx.arc(-radius * 0.9, 0, radius * 0.58, 0, Math.PI * 2);
    ctx.arc(radius * 0.9, 0, radius * 0.58, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  } else if (pet.archetype === 'crab') {
    ctx.strokeStyle = color;
    ctx.lineWidth = 10;
    for (const direction of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(direction * radius * 0.7, radius * 0.45);
      ctx.lineTo(direction * radius * 1.15, radius * 0.76);
      ctx.lineTo(direction * radius * 1.25, radius * 0.36);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(direction * radius * 1.2, -radius * 0.3, 12, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    }
  } else if (pet.archetype === 'tail') {
    ctx.strokeStyle = color;
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, radius * 0.75);
    ctx.quadraticCurveTo(radius * 1.3, radius * 1.1, radius * 0.9, -radius * 0.9);
    ctx.stroke();
    ctx.fillStyle = '#fff4bd';
    ctx.beginPath();
    ctx.arc(radius * 0.9, -radius * 0.9, 9, 0, Math.PI * 2);
    ctx.fill();
  } else if (pet.archetype === 'centaur') {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(0, radius * 0.67, radius * 1.05, radius * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fff4bd';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(0, radius * 0.95);
    ctx.lineTo(0, radius * 1.2);
    ctx.stroke();
  } else if (pet.archetype === 'water') {
    ctx.strokeStyle = '#d7f7ff';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(0, radius * 0.8, radius * 0.9, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, radius * 0.93, radius * 1.2, Math.PI * 1.12, Math.PI * 1.88);
    ctx.stroke();
  }

  const gradient = ctx.createRadialGradient(-radius * 0.35, -radius * 0.45, 5, 0, 0, radius);
  gradient.addColorStop(0, '#fff8d8');
  gradient.addColorStop(0.26, color);
  gradient.addColorStop(1, '#282747');
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.globalAlpha = 0.8;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.globalAlpha = 1;

  ctx.fillStyle = '#201c37';
  ctx.beginPath();
  ctx.ellipse(-radius * 0.32, -radius * 0.05, 5, 8, 0, 0, Math.PI * 2);
  ctx.ellipse(radius * 0.32, -radius * 0.05, 5, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#201c37';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, radius * 0.14, 8, 0.15, Math.PI - 0.15);
  ctx.stroke();
  ctx.restore();
}

function drawFrame(primary, secondary, frame) {
  const canvas = createCanvas(WIDTH, HEIGHT);
  const ctx = canvas.getContext('2d');
  const phase = frame * Math.PI / 2;
  const color = secondary ? mixColors(primary.color, secondary.color) : primary.color;
  const background = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
  background.addColorStop(0, '#17162d');
  background.addColorStop(1, '#30204a');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  for (let index = 0; index < 18; index += 1) {
    const x = (index * 71 + 19) % WIDTH;
    const y = (index * 43 + 17) % HEIGHT;
    drawStar(ctx, x, y, index % 4 === 0 ? 5 : 3, phase * 0.4 + index, '#fff3bb');
  }

  ctx.strokeStyle = `${color}88`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(WIDTH / 2, 101, 105, 35, -0.16, 0, Math.PI * 2);
  ctx.stroke();

  if (secondary) {
    drawPet(ctx, primary, 124, 101, 42, primary.color, phase);
    drawPet(ctx, secondary, 196, 101, 34, secondary.color, phase + Math.PI / 3);
    ctx.fillStyle = '#fff2bd';
    ctx.font = 'bold 24px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('✦', 160, 112);
  } else {
    drawPet(ctx, primary, 160, 99, 55, primary.color, phase);
  }

  ctx.fillStyle = '#fff8e4';
  ctx.textAlign = 'center';
  ctx.font = 'bold 20px sans-serif';
  const label = secondary
    ? `${primary.sign} ${primary.creature} × ${secondary.creature}`
    : `${primary.sign || '✦'} ${primary.creature}`;
  ctx.fillText(label.length > 30 ? `${label.slice(0, 28)}…` : label, WIDTH / 2, 207);
  ctx.fillStyle = color;
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText(secondary ? 'HÌNH THÁI FUSION' : (primary.sign ? primary.name : `ĐẠI TỘI · ${primary.name}`), WIDTH / 2, 229);
  return ctx.getImageData(0, 0, WIDTH, HEIGHT).data;
}

function encodeGif(primary, secondary, output) {
  const gif = GIFEncoder();
  for (let frame = 0; frame < FRAMES; frame += 1) {
    const rgba = drawFrame(primary, secondary, frame);
    const palette = quantize(rgba, 128, { format: 'rgb565' });
    const indexed = applyPalette(rgba, palette, 'rgb565');
    gif.writeFrame(indexed, WIDTH, HEIGHT, {
      palette,
      delay: 160,
      repeat: 0,
      dispose: 1
    });
  }
  gif.finish();
  fs.writeFileSync(output, Buffer.from(gif.bytes()));
}

fs.mkdirSync(ROOT, { recursive: true });
for (const pet of [...zodiacPets, ...sinPets, ...legacyPets]) {
  const output = path.join(ROOT, `${pet.id}.gif`);
  encodeGif(pet, null, output);
  console.log(`Created ${path.relative(process.cwd(), output)}`);
}

for (const zodiac of zodiacPets) {
  for (const sin of sinPets) {
    const output = path.join(ROOT, `${zodiac.id}__${sin.id}.gif`);
    encodeGif(zodiac, sin, output);
  }
}
console.log(`Created ${zodiacPets.length * sinPets.length} local fusion animations`);
