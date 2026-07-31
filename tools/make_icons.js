#!/usr/bin/env node
/**
 * Genera icons/icon16.png, icon48.png e icon128.png sin dependencias.
 * Rasteriza el logo en coordenadas normalizadas con supermuestreo 4x
 * y escribe los PNG a mano (zlib nativo de Node + CRC32).
 *
 * Uso: node tools/make_icons.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const OUT_DIR = path.join(__dirname, '..', 'extension', 'icons');
const SIZES = [16, 48, 128];
const SS = 4; // factor de supermuestreo

/* ---------- Geometría (coordenadas normalizadas 0..1) ---------- */

function inRoundedRect(x, y, x0, y0, x1, y1, r) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.max(x0 + r, Math.min(x, x1 - r));
  const cy = Math.max(y0 + r, Math.min(y, y1 - r));
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r ||
    (x >= x0 + r && x <= x1 - r) || (y >= y0 + r && y <= y1 - r);
}

function inTriangle(px, py, ax, ay, bx, by, cx, cy) {
  const sign = (x1, y1, x2, y2, x3, y3) => (x1 - x3) * (y2 - y3) - (x2 - x3) * (y1 - y3);
  const d1 = sign(px, py, ax, ay, bx, by);
  const d2 = sign(px, py, bx, by, cx, cy);
  const d3 = sign(px, py, cx, cy, ax, ay);
  const neg = d1 < 0 || d2 < 0 || d3 < 0;
  const pos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(neg && pos);
}

const lerp = (a, b, t) => Math.round(a + (b - a) * t);

/** Color RGBA del logo en el punto (x, y) normalizado. */
function shade(x, y) {
  if (!inRoundedRect(x, y, 0.02, 0.02, 0.98, 0.98, 0.22)) return [0, 0, 0, 0];
  // Fondo: degradado índigo -> violeta
  const t = (x + y) / 2;
  let px = [lerp(0x63, 0x8b, t), lerp(0x66, 0x5c, t), lerp(0xf1, 0xf6, t), 255];
  // Marco de vídeo blanco
  if (inRoundedRect(x, y, 0.16, 0.20, 0.84, 0.66, 0.06)) {
    px = [255, 255, 255, 255];
    // Triángulo de play índigo dentro del marco
    if (inTriangle(x, y, 0.43, 0.30, 0.43, 0.56, 0.64, 0.43)) {
      px = [0x4f, 0x46, 0xe5, 255];
    }
  }
  // Dos "líneas de nota" blancas bajo el marco
  if (inRoundedRect(x, y, 0.16, 0.735, 0.84, 0.795, 0.03)) px = [255, 255, 255, 255];
  if (inRoundedRect(x, y, 0.16, 0.845, 0.60, 0.905, 0.03)) px = [255, 255, 255, 230];
  return px;
}

/* ---------- Rasterizado con supermuestreo ---------- */

function renderIcon(size) {
  const big = size * SS;
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const [pr, pg, pb, pa] = shade((x * SS + sx + 0.5) / big, (y * SS + sy + 0.5) / big);
          // Media ponderada por alfa (premultiplicado) para bordes limpios
          r += pr * pa; g += pg * pa; b += pb * pa; a += pa;
        }
      }
      const i = (y * size + x) * 4;
      rgba[i] = a ? Math.round(r / a) : 0;
      rgba[i + 1] = a ? Math.round(g / a) : 0;
      rgba[i + 2] = a ? Math.round(b / a) : 0;
      rgba[i + 3] = Math.round(a / (SS * SS));
    }
  }
  return rgba;
}

/* ---------- Escritura PNG ---------- */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function writePng(filePath, size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;  // profundidad de bit
  ihdr[9] = 6;  // color RGBA
  // Scanlines con byte de filtro 0
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  fs.writeFileSync(filePath, png);
  console.log(`✔ ${path.relative(process.cwd(), filePath)} (${png.length} bytes)`);
}

fs.mkdirSync(OUT_DIR, { recursive: true });
for (const size of SIZES) {
  writePng(path.join(OUT_DIR, `icon${size}.png`), size, renderIcon(size));
}
console.log('Iconos generados.');
