#!/usr/bin/env node
/**
 * Verifica notesnap.zip: lista sus entradas, comprueba que el manifest es
 * JSON válido y que cada archivo que referencia existe dentro del zip.
 * No usa dependencias: lee el directorio central del ZIP a mano.
 *
 * Uso: node tools/verificar_zip.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ZIP = path.join(__dirname, '..', 'notesnap.zip');
const buf = fs.readFileSync(ZIP);

// Localiza el End Of Central Directory (firma 0x06054b50)
let eocd = -1;
for (let i = buf.length - 22; i >= 0; i--) {
  if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
}
if (eocd < 0) throw new Error('ZIP corrupto: no hay EOCD');
const count = buf.readUInt16LE(eocd + 10);
let ptr = buf.readUInt32LE(eocd + 16);

const entries = new Map();
for (let i = 0; i < count; i++) {
  if (buf.readUInt32LE(ptr) !== 0x02014b50) throw new Error('Directorio central corrupto');
  const method = buf.readUInt16LE(ptr + 10);
  const compSize = buf.readUInt32LE(ptr + 20);
  const rawSize = buf.readUInt32LE(ptr + 24);
  const nameLen = buf.readUInt16LE(ptr + 28);
  const extraLen = buf.readUInt16LE(ptr + 30);
  const commentLen = buf.readUInt16LE(ptr + 32);
  const localOffset = buf.readUInt32LE(ptr + 42);
  const name = buf.toString('utf8', ptr + 46, ptr + 46 + nameLen);
  entries.set(name, { method, compSize, rawSize, localOffset });
  ptr += 46 + nameLen + extraLen + commentLen;
}

function readEntry(name) {
  const e = entries.get(name);
  if (!e) throw new Error(`No existe en el zip: ${name}`);
  const p = e.localOffset;
  if (buf.readUInt32LE(p) !== 0x04034b50) throw new Error('Cabecera local corrupta');
  const nameLen = buf.readUInt16LE(p + 26);
  const extraLen = buf.readUInt16LE(p + 28);
  const data = buf.subarray(p + 30 + nameLen + extraLen, p + 30 + nameLen + extraLen + e.compSize);
  return e.method === 8 ? zlib.inflateRawSync(data) : Buffer.from(data);
}

console.log(`Entradas del zip (${entries.size}):`);
for (const [name, e] of entries) {
  if (name.includes('\\')) throw new Error(`Separador inválido en: ${name}`);
  console.log(`  ${name}  (${e.rawSize} B)`);
}

const manifest = JSON.parse(readEntry('manifest.json').toString('utf8'));
const referenced = [
  manifest.background.service_worker,
  manifest.action.default_popup,
  ...Object.values(manifest.icons),
  ...Object.values(manifest.action.default_icon),
  ...(manifest.content_scripts || []).flatMap((cs) => cs.js),
];
for (const ref of referenced) {
  if (!entries.has(ref)) throw new Error(`El manifest referencia un archivo ausente: ${ref}`);
}

// Los recursos que el popup carga por ruta relativa también deben estar:
for (const extra of ['common.js', 'popup/popup.js', 'popup/popup.css', 'lib/gif.js', 'lib/gif.worker.js', 'lib/jspdf.umd.min.js', 'lib/pdf-fonts.js']) {
  if (!entries.has(extra)) throw new Error(`Falta recurso del popup: ${extra}`);
}

// La versión gratuita NO debe incluir ExtPay:
if (entries.has('lib/ExtPay.js')) throw new Error('El zip incluye lib/ExtPay.js (no debería en la versión gratuita)');

// Descomprime todo para validar CRC-menos-estricto (inflate no debe fallar)
for (const name of entries.keys()) readEntry(name);

console.log(`\n✔ manifest.json válido (v${manifest.version}, MV${manifest.manifest_version})`);
console.log('✔ Todos los archivos referenciados están en el zip');
console.log('✔ Todas las entradas se descomprimen sin errores');
