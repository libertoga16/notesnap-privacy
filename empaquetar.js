#!/usr/bin/env node
/**
 * Empaqueta la extensión en notesnap.zip, listo para el Chrome Web Store.
 *
 * Solo entra lo que hay en extension/ (manifest, JS, HTML, CSS, iconos y
 * librerías locales). README, PRIVACY, mockups, tools y este script quedan
 * fuera por diseño: viven fuera de extension/.
 *
 * Escribe el ZIP a mano (cabeceras locales + directorio central) con
 * zlib.deflateRawSync, sin dependencias y con separadores "/" siempre,
 * que es lo que espera el Web Store.
 *
 * Uso: node empaquetar.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const SRC_DIR = path.join(__dirname, 'extension');
const OUT_FILE = path.join(__dirname, 'notesnap.zip');

/* ---------- CRC32 ---------- */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

/* ---------- Utilidades ZIP ---------- */
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };

function dosDateTime(date) {
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    date: (((date.getFullYear() - 1980) & 0x7f) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

function listFiles(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory()
      ? listFiles(full, base)
      : [path.relative(base, full).split(path.sep).join('/')];
  }).sort();
}

/* ---------- Empaquetado ---------- */
if (!fs.existsSync(path.join(SRC_DIR, 'manifest.json'))) {
  console.error('✖ No se encuentra extension/manifest.json');
  process.exit(1);
}

const files = listFiles(SRC_DIR);
const now = dosDateTime(new Date());
const localParts = [];
const centralParts = [];
let offset = 0;

for (const name of files) {
  const data = fs.readFileSync(path.join(SRC_DIR, name));
  const deflated = zlib.deflateRawSync(data, { level: 9 });
  const useDeflate = deflated.length < data.length;
  const payload = useDeflate ? deflated : data;
  const method = useDeflate ? 8 : 0;
  const crc = crc32(data);
  const nameBuf = Buffer.from(name, 'utf8');

  const common = Buffer.concat([
    u16(20),            // versión necesaria
    u16(0x0800),        // flags: nombres UTF-8
    u16(method),
    u16(now.time), u16(now.date),
    u32(crc),
    u32(payload.length),
    u32(data.length),
    u16(nameBuf.length),
    u16(0),             // extra
  ]);

  localParts.push(Buffer.concat([u32(0x04034b50), common, nameBuf, payload]));
  centralParts.push(Buffer.concat([
    u32(0x02014b50), u16(20), common,
    u16(0), u16(0), u16(0), u32(0),      // comentario, disco, atributos int/ext
    u32(offset), nameBuf,
  ]));
  offset += 30 + nameBuf.length + payload.length;
  console.log(`  + ${name} (${data.length} B -> ${payload.length} B)`);
}

const centralDir = Buffer.concat(centralParts);
const eocd = Buffer.concat([
  u32(0x06054b50), u16(0), u16(0),
  u16(files.length), u16(files.length),
  u32(centralDir.length), u32(offset),
  u16(0),
]);

fs.writeFileSync(OUT_FILE, Buffer.concat([...localParts, centralDir, eocd]));
const size = fs.statSync(OUT_FILE).size;
console.log(`\n✔ ${path.relative(process.cwd(), OUT_FILE)} creado: ${files.length} archivos, ${(size / 1024).toFixed(1)} KB`);
