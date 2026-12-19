#!/usr/bin/env node
/**
 * PWA icon generator.
 *
 * The pilot brand is the supplied Umuganda Management System mark, so when the
 * cropped brand assets are present this script copies them into `public/icons`.
 * The older procedural mark (blue/yellow) remains as a fallback so the script
 * still works in a checkout without the brand files.
 *
 * Chrome's installability criteria want raster icons at 192 and 512.
 *
 *   node scripts/make-icons.mjs
 */
import { deflateSync } from 'node:zlib';
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const OUT = join(PUBLIC, 'icons');

// Branded assets are cropped from the supplied logo; see public/logo-emblem*.
const BRANDED = [
  ['logo-emblem-192.png', 'icon-192.png'],
  ['logo-emblem-512.png', 'icon-512.png'],
  ['logo-emblem-180.png', 'apple-touch-icon.png'],
];

if (BRANDED.every(([src]) => existsSync(join(PUBLIC, src)))) {
  mkdirSync(OUT, { recursive: true });
  for (const [src, dest] of BRANDED) copyFileSync(join(PUBLIC, src), join(OUT, dest));
  console.log('Copied icons from the Umuganda Management System brand mark.');
  process.exit(0);
}

const BLUE = [0x1d, 0x4e, 0xd8];
const YELLOW = [0xfb, 0xbf, 0x24];
const WHITE = [0xff, 0xff, 0xff];

/* ---------- png encoding ---------- */

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const body = Buffer.concat([typeBuf, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePNG(width, height, rgba) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/* ---------- the mark ---------- */

function roundedRectContains(x, y, w, h, r) {
  if (x < 0 || y < 0 || x >= w || y >= h) return false;
  const cx = Math.min(Math.max(x, r), w - r);
  const cy = Math.min(Math.max(y, r), h - r);
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

/** Distance from (x,y) to the "U" stroke, in pixels of the given size. */
function onU(x, y, S, scale = 1, offset = 0) {
  // Centre the glyph and allow scaling for the maskable safe zone.
  const ox = (S - S * scale) / 2;
  const oy = (S - S * scale) / 2 + offset;
  const sx = (x - ox) / scale;
  const sy = (y - oy) / scale;

  const w = 0.105 * S; // stroke width
  const half = w / 2;
  const leftX = 0.345 * S;
  const rightX = 0.655 * S;
  const topY = 0.44 * S;
  const botY = 0.585 * S;
  const rOuter = 0.155 * S;

  // vertical stems
  if (sy >= topY - half && sy <= botY) {
    if (Math.abs(sx - leftX) <= half || Math.abs(sx - rightX) <= half) return true;
  }
  // semicircular base
  if (sy >= botY) {
    const dx = sx - 0.5 * S;
    const dy = sy - botY;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (Math.abs(d - rOuter) <= half) return true;
  }
  return false;
}

function render(size, { maskable = false } = {}) {
  const SS = 4;
  const N = size * SS;
  const buf = Buffer.alloc(size * size * 4);

  const radius = maskable ? 0 : N * 0.22;
  const bandH = N * 0.30;
  const scale = maskable ? 0.72 : 1;
  const offset = maskable ? 0 : 0;

  const acc = new Float64Array(size * size * 4);

  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let px = BLUE;
      let alpha = 255;

      if (maskable) {
        // Full bleed: maskable icons are cropped by the platform.
        px = y < bandH ? YELLOW : BLUE;
      } else {
        if (!roundedRectContains(x, y, N, N, radius)) {
          alpha = 0;
        } else {
          px = y < bandH ? YELLOW : BLUE;
        }
      }

      if (alpha && onU(x, y, N, scale, offset)) px = WHITE;

      const di = (Math.floor(y / SS) * size + Math.floor(x / SS)) * 4;
      acc[di] += px[0] * alpha;
      acc[di + 1] += px[1] * alpha;
      acc[di + 2] += px[2] * alpha;
      acc[di + 3] += alpha;
    }
  }

  const per = SS * SS;
  for (let i = 0; i < size * size; i++) {
    const a = acc[i * 4 + 3];
    const o = i * 4;
    if (a === 0) {
      buf[o] = buf[o + 1] = buf[o + 2] = buf[o + 3] = 0;
    } else {
      buf[o] = Math.round(acc[i * 4] / a);
      buf[o + 1] = Math.round(acc[i * 4 + 1] / a);
      buf[o + 2] = Math.round(acc[i * 4 + 2] / a);
      buf[o + 3] = Math.round(a / per);
    }
  }

  return encodePNG(size, size, buf);
}

mkdirSync(OUT, { recursive: true });

const outputs = [
  ['icon-192.png', 192, {}],
  ['icon-512.png', 512, {}],
  ['maskable-512.png', 512, { maskable: true }],
  ['apple-touch-icon.png', 180, {}],
];

for (const [name, size, opts] of outputs) {
  const png = render(size, opts);
  writeFileSync(join(OUT, name), png);
  console.log(`  ${name.padEnd(22)} ${size}x${size}  ${(png.length / 1024).toFixed(1)} KB`);
}
console.log('Icons written to public/icons/');
