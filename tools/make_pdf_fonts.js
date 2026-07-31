#!/usr/bin/env node
/**
 * Genera extension/lib/pdf-fonts.js incrustando Roboto (Regular + Bold),
 * previamente subseteadas a Latín, en base64. Ese archivo expone
 * `registerNoteSnapFonts(doc)` que registra las fuentes en una instancia
 * de jsPDF para poder escribir tildes, ñ, ¿¡ y comillas tipográficas.
 *
 * Las .ttf viven en tools/fonts/ (build input) y NO entran en el zip;
 * solo se distribuye el pdf-fonts.js resultante.
 *
 * Uso: node tools/make_pdf_fonts.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const FONTS = path.join(__dirname, 'fonts');
const OUT = path.join(__dirname, '..', 'extension', 'lib', 'pdf-fonts.js');

const b64 = (name) => fs.readFileSync(path.join(FONTS, name)).toString('base64');
const regular = b64('Roboto-Regular.subset.ttf');
const bold = b64('Roboto-Bold.subset.ttf');

const out = `/**
 * NoteSnap – fuentes Roboto (subconjunto Latín) para jsPDF.
 * GENERADO por tools/make_pdf_fonts.js — no editar a mano.
 * Expone registerNoteSnapFonts(doc): registra Roboto normal/bold en el doc.
 */
(function () {
  'use strict';
  var ROBOTO_REGULAR = '${regular}';
  var ROBOTO_BOLD = '${bold}';
  function registerNoteSnapFonts(doc) {
    doc.addFileToVFS('Roboto-Regular.ttf', ROBOTO_REGULAR);
    doc.addFont('Roboto-Regular.ttf', 'Roboto', 'normal');
    doc.addFileToVFS('Roboto-Bold.ttf', ROBOTO_BOLD);
    doc.addFont('Roboto-Bold.ttf', 'Roboto', 'bold');
  }
  var g = typeof self !== 'undefined' ? self
        : typeof globalThis !== 'undefined' ? globalThis
        : this;
  g.registerNoteSnapFonts = registerNoteSnapFonts;
  if (typeof module !== 'undefined' && module.exports) module.exports = registerNoteSnapFonts;
})();
`;

fs.writeFileSync(OUT, out);
console.log(`✔ ${path.relative(process.cwd(), OUT)} generado (${(out.length / 1024).toFixed(1)} KB, fuentes ${((regular.length + bold.length) / 1024).toFixed(1)} KB base64)`);
